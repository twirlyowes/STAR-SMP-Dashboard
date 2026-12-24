import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import express from "express";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { Server } from "socket.io";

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

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "star-smp-dashboard", timestamp: new Date().toISOString() });
});

app.get("/api/public/overview", (_req, res) => {
  res.json({
    configured: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64),
    server: { name: process.env.MC_SERVER_NAME || "STAR SMP", status: "unknown", online: 0, maxPlayers: 0 },
    activity: [],
    message: "Connect the Paper plugin to begin receiving live server activity."
  });
});

io.on("connection", (socket) => {
  socket.emit("dashboard:connected", { connected: true });
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(__dirname, "../dist");
  app.use(express.static(dist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(dist, "index.html"));
  });
}

const port = Number(process.env.PORT || 3000);
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`STAR SMP Dashboard listening on ${port}`);
});

export { app, httpServer, io };