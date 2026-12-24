import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import express from "express";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { Server } from "socket.io";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: process.env.NODE_ENV === "production" ? false : ["http://localhost:5173"] }
});

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(express.json({ limit: "32kb" }));
app.use(cookieParser());

const ingestLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
let db = null;
let firebaseError = null;

try {
  const encoded = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  if (encoded) {
    const serviceAccount = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    if (!getApps().length) initializeApp({ credential: cert(serviceAccount) });
    db = getFirestore();
  } else {
    firebaseError = "Firebase service account is not configured.";
  }
} catch (error) {
  firebaseError = "Firebase configuration could not be loaded.";
  console.error(firebaseError, error.message);
}

async function getPublicOverview() {
  const fallback = {
    configured: Boolean(db),
    server: { name: process.env.MC_SERVER_NAME || "STAR SMP", status: "unknown", online: 0, maxPlayers: 0, uptime: null },
    activity: [],
    message: db ? "The Paper plugin has not sent any server data yet." : firebaseError
  };
  if (!db) return fallback;

  try {
    const serverDoc = await db.collection("starSmp").doc("public").get();
    const activitySnapshot = await db.collection("starSmp").doc("public").collection("activity")
      .orderBy("createdAt", "desc").limit(20).get();
    const server = serverDoc.exists ? serverDoc.data() : {};
    return {
      configured: true,
      server: {
        name: server.name || process.env.MC_SERVER_NAME || "STAR SMP",
        status: server.status || "unknown",
        online: Number(server.online || 0),
        maxPlayers: Number(server.maxPlayers || 0),
        uptime: server.uptime ?? null
      },
      activity: activitySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })),
      message: activitySnapshot.empty ? "The server feed is waiting for its first event." : ""
    };
  } catch (error) {
    console.error("Firestore overview read failed:", error.message);
    return { ...fallback, message: "Server data is temporarily unavailable." };
  }
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "star-smp-dashboard", firebase: Boolean(db), timestamp: new Date().toISOString() });
});

app.get("/api/public/overview", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(await getPublicOverview());
});

function authenticateServer(req, res, next) {
  const expected = process.env.SERVER_INGEST_SECRET;
  const supplied = req.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!expected || !supplied || supplied.length !== expected.length ||
      !Buffer.from(supplied).equals(Buffer.from(expected))) {
    return res.status(401).json({ error: "Unauthorized server request." });
  }
  if (!db) return res.status(503).json({ error: "Database is not configured." });
  next();
}

app.post("/api/ingest/event", ingestLimiter, authenticateServer, async (req, res) => {
  const { type, player, description, title } = req.body || {};
  const allowedTypes = new Set(["join", "leave", "death", "kill", "advancement"]);
  if (!allowedTypes.has(type) || typeof player !== "string" || player.length < 1 || player.length > 32 ||
      (description != null && (typeof description !== "string" || description.length > 240)) ||
      (title != null && (typeof title !== "string" || title.length > 80))) {
    return res.status(400).json({ error: "Invalid event payload." });
  }
  try {
    const event = {
      type,
      player,
      title: title || ({ join: "Player joined", leave: "Player left", death: "Player died", kill: "PvP elimination", advancement: "Advancement earned" })[type],
      description: description || player,
      createdAt: FieldValue.serverTimestamp(),
      time: new Date().toISOString()
    };
    await db.collection("starSmp").doc("public").collection("activity").add(event);
    io.emit("dashboard:activity", { ...event, time: event.time });
    res.status(202).json({ accepted: true });
  } catch (error) {
    console.error("Event ingest failed:", error.message);
    res.status(500).json({ error: "Could not save event." });
  }
});

app.post("/api/ingest/status", ingestLimiter, authenticateServer, async (req, res) => {
  const { status, online, maxPlayers, uptime } = req.body || {};
  if (!["online", "offline"].includes(status) || !Number.isInteger(online) || online < 0 ||
      !Number.isInteger(maxPlayers) || maxPlayers < 1 || online > maxPlayers ||
      (uptime != null && (!Number.isFinite(uptime) || uptime < 0))) {
    return res.status(400).json({ error: "Invalid server status payload." });
  }
  try {
    const update = {
      name: process.env.MC_SERVER_NAME || "STAR SMP",
      status, online, maxPlayers, uptime: uptime ?? null,
      updatedAt: FieldValue.serverTimestamp()
    };
    await db.collection("starSmp").doc("public").set(update, { merge: true });
    io.emit("dashboard:status", { ...update, updatedAt: new Date().toISOString() });
    res.status(202).json({ accepted: true });
  } catch (error) {
    console.error("Status ingest failed:", error.message);
    res.status(500).json({ error: "Could not save server status." });
  }
});

io.on("connection", (socket) => {
  socket.emit("dashboard:connected", { connected: true });
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(__dirname, "../dist");
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(dist, "index.html"));
  });
}

const port = Number(process.env.PORT || 3000);
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`STAR SMP Dashboard listening on ${port}`);
});

export { app, httpServer, io };
