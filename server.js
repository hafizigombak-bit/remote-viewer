const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const path = require("path");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const rooms = new Map();

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true }));
app.use((req, res, next) => {
  if (req.method !== "GET") return next();
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}
function roomSet(room) {
  if (!rooms.has(room)) rooms.set(room, new Set());
  return rooms.get(room);
}
wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === "join" && typeof msg.room === "string" && /^[A-Za-z0-9-]{6,40}$/.test(msg.room)) {
      ws.room = msg.room;
      ws.role = msg.role === "phone" ? "phone" : "viewer";
      roomSet(ws.room).add(ws);
      send(ws, { type: "joined", room: ws.room, role: ws.role });
      for (const peer of roomSet(ws.room)) {
        if (peer !== ws) send(peer, { type: "peer-joined", role: ws.role });
      }
      return;
    }
    if (!ws.room) return;
    if (!["offer", "answer", "ice", "status", "hangup", "request"].includes(msg.type)) return;
    for (const peer of roomSet(ws.room)) {
      if (peer !== ws) send(peer, { ...msg, from: ws.role });
    }
  });
  ws.on("close", () => {
    if (!ws.room || !rooms.has(ws.room)) return;
    for (const peer of rooms.get(ws.room)) {
      if (peer !== ws) send(peer, { type: "peer-left" });
    }
    rooms.get(ws.room).delete(ws);
    if (rooms.get(ws.room).size === 0) rooms.delete(ws.room);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Remote Viewer running on http://localhost:${port}`));
