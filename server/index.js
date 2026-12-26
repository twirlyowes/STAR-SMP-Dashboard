import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { createHash } from "node:crypto";
import express from "express";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { Server } from "socket.io";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { registerAdminRoutes } from "./admin.js";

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

async function getPublicSetting(key) {
  if (!db) return true;
  try { const snap = await db.collection("starSmp").doc("settings").get(); return snap.exists ? snap.data()[key] !== false : true; }
  catch { return true; }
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
    const settingsSnapshot = await db.collection("starSmp").doc("settings").get();
    const visibility = settingsSnapshot.exists ? settingsSnapshot.data() : {};
    const serverDoc = await db.collection("starSmp").doc("public").get();
    const activitySnapshot = await db.collection("starSmp").doc("public").collection("activity")
      .orderBy("createdAt", "desc").limit(20).get();
    const server = serverDoc.exists ? serverDoc.data() : {};
    return {
      configured: true,
      server: visibility.publicStatus === false ? { name: process.env.MC_SERVER_NAME || "STAR SMP", status: "hidden", online: 0, maxPlayers: 0, uptime: null } : {
        name: server.name || process.env.MC_SERVER_NAME || "STAR SMP",
        status: server.status || "unknown",
        online: Number(server.online || 0),
        maxPlayers: Number(server.maxPlayers || 0),
        uptime: server.uptime ?? null
      },
      activity: visibility.publicActivity === false ? [] : activitySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })),
      message: activitySnapshot.empty ? "The server feed is waiting for its first event." : ""
    };
  } catch (error) {
    console.error("Firestore overview read failed:", error.message);
    return { ...fallback, message: "Server data is temporarily unavailable." };
  }
}

registerAdminRoutes(app, { db });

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
    const playerId = createHash("sha256").update(player.trim().toLowerCase()).digest("hex");
    const playerRef = db.collection("starSmp").doc("public").collection("players").doc(playerId);
    const dayKey = new Date().toISOString().slice(0, 10);
    const hourKey = String(new Date().getUTCHours()).padStart(2, "0");
    const dayRef = db.collection("starSmp").doc("public").collection("dailyStats").doc(dayKey);
    const increments = { joins: 0, leaves: 0, deaths: 0, kills: 0, advancements: 0 };
    const statKey = type === "advancement" ? "advancements" : type + "s";
    increments[statKey] = 1;
    const playerUpdate = { name: player.trim(), lastSeen: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), joins: FieldValue.increment(type === "join" ? 1 : 0), leaves: FieldValue.increment(type === "leave" ? 1 : 0), deaths: FieldValue.increment(type === "death" ? 1 : 0), kills: FieldValue.increment(type === "kill" ? 1 : 0), advancements: FieldValue.increment(type === "advancement" ? 1 : 0) };
    await db.runTransaction(async transaction => {
      const existingPlayer = await transaction.get(playerRef);
      const existing = existingPlayer.exists ? existingPlayer.data() : {};
      if (type === "join" && !existing.firstSeen) playerUpdate.firstSeen = FieldValue.serverTimestamp();
      if (type === "join" && !existing.online) {
        playerUpdate.online = true;
        playerUpdate.sessionStartedAt = FieldValue.serverTimestamp();
      } else if (type === "leave") {
        playerUpdate.online = false;
        if (existing.online && existing.sessionStartedAt?.toDate) {
          const seconds = Math.max(0, Math.floor((Date.now() - existing.sessionStartedAt.toDate().getTime()) / 1000));
          playerUpdate.totalPlaytimeSeconds = FieldValue.increment(seconds);
          playerUpdate.lastSessionSeconds = seconds;
          playerUpdate.sessions = FieldValue.increment(1);
        }
        playerUpdate.sessionStartedAt = FieldValue.delete();
      }
      transaction.set(playerRef, playerUpdate, { merge: true });
      transaction.set(dayRef, {
        date: dayKey,
        joins: FieldValue.increment(increments.joins),
        leaves: FieldValue.increment(increments.leaves),
        deaths: FieldValue.increment(increments.deaths),
        kills: FieldValue.increment(increments.kills),
        advancements: FieldValue.increment(increments.advancements),
        hours: { [hourKey]: FieldValue.increment(1) },
        activePlayers: FieldValue.arrayUnion(playerId)
      }, { merge: true });
    });
    io.emit("dashboard:activity", { ...event, time: event.time });
    io.emit("dashboard:player-updated", { id: playerId, name: player.trim() });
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

// Public player directory and profile statistics.
app.get("/api/public/players", async (req, res) => {
  if (!(await getPublicSetting("publicPlayers"))) return res.json({ players: [] });
  if (!db) return res.json({ players: [] });
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const snapshot = await db.collection("starSmp").doc("public").collection("players").orderBy("lastSeen", "desc").limit(limit).get();
    res.json({ players: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), firstSeen: doc.data().firstSeen?.toDate?.()?.toISOString() || null, lastSeen: doc.data().lastSeen?.toDate?.()?.toISOString() || null })) });
  } catch (error) { console.error("Player directory read failed:", error.message); res.status(500).json({ error: "Player directory unavailable." }); }
});
app.get("/api/public/players/:id", async (req, res) => {
  if (!(await getPublicSetting("publicPlayers"))) return res.status(404).json({ error: "Player profiles are hidden." });
  if (!db) return res.status(503).json({ error: "Database is not configured." });
  if (!/^[a-f0-9]{64}$/.test(req.params.id)) return res.status(400).json({ error: "Invalid player ID." });
  try {
    const snapshot = await db.collection("starSmp").doc("public").collection("players").doc(req.params.id).get();
    if (!snapshot.exists) return res.status(404).json({ error: "Player not found." });
    const player = snapshot.data();
    res.json({ player: { id: snapshot.id, ...player, firstSeen: player.firstSeen?.toDate?.()?.toISOString() || null, lastSeen: player.lastSeen?.toDate?.()?.toISOString() || null } });
  } catch (error) { console.error("Player profile read failed:", error.message); res.status(500).json({ error: "Player profile unavailable." }); }
});
app.get("/api/public/leaderboard", async (req, res) => {
  if (!(await getPublicSetting("publicLeaderboards"))) return res.json({ metric: "kills", players: [] });
  if (!db) return res.json({ metric: "kills", players: [] });
  const allowedMetrics = new Set(["kills", "joins", "deaths", "advancements", "totalPlaytimeSeconds"]);
  const metric = allowedMetrics.has(req.query.metric) ? req.query.metric : "kills";
  try {
    const snapshot = await db.collection("starSmp").doc("public").collection("players").orderBy(metric, "desc").limit(10).get();
    res.json({ metric, players: snapshot.docs.map(doc => ({ id: doc.id, name: doc.data().name || "Unknown player", score: Number(doc.data()[metric] || 0), online: Boolean(doc.data().online) })) });
  } catch (error) {
    console.error("Leaderboard read failed:", error.message);
    res.status(500).json({ error: "Leaderboard unavailable." });
  }
});

app.get("/api/public/analytics", async (_req, res) => {
  if (!(await getPublicSetting("publicActivity"))) return res.json({ days: [] });
  if (!db) return res.json({ days: [] });
  try {
    const snapshot = await db.collection("starSmp").doc("public").collection("dailyStats").orderBy("date", "desc").limit(14).get();
    const days = snapshot.docs.map(doc => ({ date: doc.id, ...doc.data(), activePlayers: Array.isArray(doc.data().activePlayers) ? doc.data().activePlayers.length : 0 })).reverse();
    res.json({ days });
  } catch (error) { console.error("Analytics read failed:", error.message); res.status(500).json({ error: "Analytics unavailable." }); }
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
