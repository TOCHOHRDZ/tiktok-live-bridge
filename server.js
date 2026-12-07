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

// Historial en memoria para el polling HTTP de la APK (/comments?after=...)
const recentComments = [];
let nextCommentId = 1;

function recordComment(username, text) {
  const cleanText = String(text || "");
  if (!cleanText.trim()) return null;

  const entry = {
    id: nextCommentId++,
    username: String(username || "Usuario"),
    text: cleanText
  };

  recentComments.push(entry);
  if (recentComments.length > 150) {
    recentComments.shift();
  }

  return entry;
}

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

// Endpoint para que la APK consulte comentarios nuevos sin WebSocket
app.get("/comments", (req, res) => {
  const afterRaw = Number(req.query.after ?? 0);
  const afterId = Number.isFinite(afterRaw) && afterRaw >= 0 ? afterRaw : 0;
  const items = recentComments.filter((c) => c.id > afterId);

  res.json({
    lastId: nextCommentId - 1,
    comments: items
  });
});

wss.on("connection", (socket) => {
  socket.send(JSON.stringify({
    type: "connected",
    message: "Bridge conectado"
  }));

  socket.on("message", (raw) => {
    try {
      const data = JSON.parse(raw.toString());
      if (data.type === "subscribe" && data.liveId) {
        socket.send(JSON.stringify({
          status: "subscribed",
          liveId: String(data.liveId)
        }));
      }
    } catch {
      // Ignora mensajes que no sean JSON válido
    }
  });
});

app.post("/publish", (req, res) => {
  if (!BRIDGE_KEY || req.headers["x-bridge-key"] !== BRIDGE_KEY) {
    return res.status(401).json({
      error: "No autorizado"
    });
  }

  const text = String(req.body?.text || "").slice(0, 500);
  if (!text.trim()) {
    return res.status(400).json({
      error: "Comentario vacío"
    });
  }

  const username = String(req.body?.username || "Usuario");
  recordComment(username, text);

  broadcast({
    type: "comment",
    username,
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
      const usernameChat = event?.user?.displayId || event?.user?.uniqueId || "Usuario";
      const textChat = event?.comment || event?.content || "";
      const stored = recordComment(usernameChat, textChat);

      const payload = {
        type: "comment",
        id: stored ? stored.id : undefined,
        username: usernameChat,
        text: textChat
      };

      console.log(payload);
      broadcast(payload);
    });

    connection.on(ControlEvent.ERROR, (err) => {
      console.error("TikTok event error:", err?.info || err);
    });

    const state = await connection.connect();
    console.log("TikTok conectado. Room:", state?.roomId);
  } catch (error) {
    console.error("No se pudo conectar a TikTok:", error);
  }
}

server.listen(PORT, "0.0.0.0", () => {
  console.log("Bridge activo en puerto", PORT);
  connectTikTok();
});
