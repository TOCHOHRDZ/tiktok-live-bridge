import express from "express";
import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import {
  TikTokLiveConnection,
  WebcastEvent,
  ControlEvent
} from "tiktok-live-connector";

const app = express();
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: "/ws"
});

const PORT = process.env.PORT || 10000;
const BRIDGE_KEY = process.env.BRIDGE_KEY;

function broadcast(data) {
  const message = JSON.stringify(data);

  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

app.get("/", (req, res) => {
  res.json({
    status: "online",
    name: "TikTok Live Bridge",
    tiktok: process.env.TIKTOK_USERNAME || "not configured"
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

wss.on("connection", (socket) => {
  socket.send(JSON.stringify({
    type: "connected",
    message: "Bridge conectado"
  }));
});

app.post("/publish", (req, res) => {
  if (!BRIDGE_KEY ||
      req.headers["x-bridge-key"] !== BRIDGE_KEY) {
    return res.status(401).json({
      error: "No autorizado"
    });
  }

  const text = String(req.body.text || "").slice(0, 500);

  if (!text.trim()) {
    return res.status(400).json({
      error: "Comentario vacío"
    });
  }

  broadcast({
    type: "comment",
    username: String(req.body.username || "Usuario"),
    text
  });

  res.json({ success: true });
});

async function connectTikTok() {
  const username = process.env.TIKTOK_USERNAME;

  if (!username) {
    console.log("Falta configurar TIKTOK_USERNAME");
    return;
  }

  try {
    const connection = new TikTokLiveConnection(username, {
      processInitialData: true
    });

    connection.on(WebcastEvent.CHAT, (event) => {
      const comment = {
        type: "comment",
        username: event.user?.displayId || "Usuario",
        text: event.content || ""
      };

      console.log(comment);
      broadcast(comment);
    });

    connection.on(ControlEvent.ERROR, ({ info, exception }) => {
      console.error("TikTok:", info, exception);
    });

    const state = await connection.connect();
    console.log("TikTok conectado. Room:", state.roomId);
  } catch (error) {
    console.error("No se pudo conectar a TikTok:", error);
  }
}

server.listen(PORT, "0.0.0.0", () => {
  console.log("Bridge activo en puerto", PORT);
  connectTikTok();
});
