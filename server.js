
const express = require("express");
const http = require("http");
const WebSocket = require("ws");

const app = express();
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocket.Server({
  server,
  path: "/ws"
});

const PORT = process.env.PORT || 10000;
const BRIDGE_KEY = process.env.BRIDGE_KEY;

app.get("/", (req, res) => {
  res.json({
    status: "online",
    name: "TikTok Live Bridge",
    websocket: "/ws"
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

wss.on("connection", (socket) => {
  console.log("APK conectada");

  socket.send(JSON.stringify({
    type: "connected",
    message: "Bridge conectado correctamente"
  }));

  socket.on("close", () => {
    console.log("APK desconectada");
  });
});

app.post("/publish", (req, res) => {
  if (!BRIDGE_KEY ||
      req.headers["x-bridge-key"] !== BRIDGE_KEY) {
    return res.status(401).json({
      error: "No autorizado"
    });
  }

  const message = {
    type: "comment",
    username: req.body.username || "Usuario",
    text: req.body.text || ""
  };

  if (!message.text) {
    return res.status(400).json({
      error: "Comentario vacío"
    });
  }

  let sent = 0;

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(message));
      sent++;
    }
  });

  res.json({
    success: true,
    delivered: sent
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Bridge activo en puerto " + PORT);
});
