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

// Historial en memoria para el polling HTTP de la APK (/comments?after=...&liveId=...)
const recentComments = [];
let nextCommentId = 1;

// Estado actual de la conexión hacia TikTok Live
let activeLiveId = process.env.TIKTOK_USERNAME
  ? String(process.env.TIKTOK_USERNAME).trim().replace(/^@+/, "")
  : "";
let activeConnection = null;
let isTikTokConnected = false;
let activeRoomId = null;
let lastTikTokError = null;
let switchQueue = Promise.resolve();

function normalizeUsername(raw) {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "");
}

function firstNonEmptyString(candidates) {
  for (const item of candidates) {
    if (typeof item === "string" && item.trim()) {
      return item.trim();
    }
  }
  return "";
}

function extractUsername(event) {
  const candidates = [
    event?.user?.nickname,
    event?.user?.uniqueId,
    event?.user?.displayId,
    event?.sender?.nickname,
    event?.sender?.uniqueId,
    event?.nickname,
    event?.uniqueId,
    event?.displayId
  ];
  return firstNonEmptyString(candidates) || "Usuario";
}

function extractAvatarUrlFromObject(obj) {
  if (!obj || typeof obj !== "object") return "";

  const fields = [
    obj.profilePictureUrl,
    obj.profilePicture?.url,
    obj.profilePicture?.urls,
    obj.profilePicture,
    obj.avatarThumb,
    obj.avatarThumb?.url,
    obj.avatarThumb?.urls,
    obj.avatarMedium,
    obj.avatarMedium?.url,
    obj.avatarLarge,
    obj.avatarLarge?.url
  ];

  for (const field of fields) {
    if (Array.isArray(field)) {
      const found = firstNonEmptyString(field);
      if (found) return found;
    } else if (typeof field === "string" && field.trim().startsWith("http")) {
      return field.trim();
    }
  }

  return "";
}

function extractAvatarUrl(event) {
  return (
    extractAvatarUrlFromObject(event?.user) ||
    extractAvatarUrlFromObject(event?.sender) ||
    extractAvatarUrlFromObject(event) ||
    ""
  );
}

function recordComment(username, text, liveId, kind = "comment", avatarUrl = "") {
  const cleanText = String(text || "");
  const cleanKind = String(kind || "comment");
  if (!cleanText.trim() && cleanKind === "comment") return null;

  const entry = {
    id: nextCommentId++,
    liveId: liveId || activeLiveId || "",
    username: String(username || "Usuario"),
    text: cleanText,
    kind: cleanKind,
    avatarUrl: String(avatarUrl || "")
  };

  recentComments.push(entry);
  if (recentComments.length > 200) {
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

async function disconnectCurrentTikTok() {
  isTikTokConnected = false;
  activeRoomId = null;

  if (activeConnection) {
    try {
      activeConnection.removeAllListeners();
    } catch {
      // Ignora errores al limpiar listeners
    }
    try {
      await activeConnection.disconnect();
    } catch {
      // Ignora errores al desconectar
    }
    activeConnection = null;
  }
}

function setActiveLive(requestedUsername) {
  const cleanUser = normalizeUsername(requestedUsername);

  switchQueue = switchQueue.then(async () => {
    if (!cleanUser) {
      await disconnectCurrentTikTok();
      activeLiveId = "";
      lastTikTokError = "Falta ID del Live";
      return;
    }

    if (cleanUser === activeLiveId && activeConnection && isTikTokConnected) {
      return;
    }

    await disconnectCurrentTikTok();
    activeLiveId = cleanUser;
    lastTikTokError = null;

    try {
      const connection = new TikTokLiveConnection(cleanUser, {
        processInitialData: true
      });
      activeConnection = connection;

      connection.on(WebcastEvent.CHAT, (event) => {
        const usernameChat = extractUsername(event);
        const textChat = event?.comment || event?.content || "";
        const avatarChat = extractAvatarUrl(event);
        const stored = recordComment(usernameChat, textChat, cleanUser, "comment", avatarChat);

        if (stored) {
          const payload = {
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: usernameChat,
            text: textChat,
            kind: "comment",
            avatarUrl: avatarChat
          };

          console.log("[CHAT]", {
            id: payload.id,
            username: payload.username,
            text: payload.text
          });
          broadcast(payload);
        }
      });

      connection.on(WebcastEvent.GIFT, (event) => {
        const usernameGift = extractUsername(event);
        const giftName =
          event?.giftName ||
          event?.extendedGiftInfo?.name ||
          event?.gift?.name ||
          "Regalo";
        const avatarGift = extractAvatarUrl(event);
        const stored = recordComment(usernameGift, giftName, cleanUser, "gift", avatarGift);

        if (stored) {
          const payload = {
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: usernameGift,
            text: giftName,
            kind: "gift",
            avatarUrl: avatarGift
          };

          console.log("[GIFT]", {
            id: payload.id,
            username: payload.username,
            text: payload.text,
            hasAvatar: Boolean(payload.avatarUrl)
          });
          broadcast(payload);
        }
      });

      connection.on(WebcastEvent.FOLLOW, (event) => {
        const usernameFollow = extractUsername(event);
        const avatarFollow = extractAvatarUrl(event);

        if (usernameFollow === "Usuario" || !avatarFollow) {
          try {
            console.log("[FOLLOW_RAW]", JSON.stringify(event).slice(0, 800));
          } catch {
            // Ignora si hay referencias circulares
          }
        }

        const stored = recordComment(usernameFollow, "Te siguió", cleanUser, "follow", avatarFollow);

        if (stored) {
          const payload = {
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: usernameFollow,
            text: "Te siguió",
            kind: "follow",
            avatarUrl: avatarFollow
          };

          console.log("[FOLLOW]", {
            id: payload.id,
            username: payload.username,
            avatarUrl: payload.avatarUrl || "(sin avatar)"
          });
          broadcast(payload);
        }
      });

      connection.on(ControlEvent.ERROR, (err) => {
        const msg = err?.info || err?.message || String(err || "Error de TikTok");
        lastTikTokError = msg;
        console.error("TikTok event error:", msg);
      });

      connection.on(ControlEvent.DISCONNECT, () => {
        if (activeConnection === connection) {
          isTikTokConnected = false;
          activeRoomId = null;
        }
        console.log("Desconectado de TikTok Live:", cleanUser);
      });

      const state = await connection.connect();
      if (activeConnection === connection) {
        isTikTokConnected = true;
        activeRoomId = state?.roomId || null;
        lastTikTokError = null;
      }
      console.log("TikTok conectado a @" + cleanUser + ". Room:", state?.roomId);
      broadcast({
        type: "status",
        connected: true,
        liveId: cleanUser,
        roomId: state?.roomId || null
      });
    } catch (error) {
      const msg = error?.message || String(error);
      isTikTokConnected = false;
      activeRoomId = null;
      lastTikTokError = msg;
      console.error("No se pudo conectar a TikTok (@" + cleanUser + "):", msg);
      broadcast({
        type: "status",
        connected: false,
        liveId: cleanUser,
        error: msg
      });
    }
  });

  return switchQueue;
}

app.get("/", (req, res) => {
  res.json({
    status: "online",
    name: "TikTok Live Bridge",
    tiktok: activeLiveId || "not configured",
    connected: isTikTokConnected,
    roomId: activeRoomId,
    lastError: lastTikTokError
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// Endpoint para que la APK consulte eventos nuevos y sincronice el ID del Live
app.get("/comments", async (req, res) => {
  const requestedLiveId = normalizeUsername(req.query.liveId || "");
  if (requestedLiveId && requestedLiveId !== activeLiveId) {
    await setActiveLive(requestedLiveId);
  }

  const afterRaw = Number(req.query.after ?? 0);
  const afterId = Number.isFinite(afterRaw) && afterRaw >= 0 ? afterRaw : 0;
  const items = recentComments.filter((c) => c.id > afterId);

  res.json({
    lastId: nextCommentId - 1,
    liveId: activeLiveId,
    connected: isTikTokConnected,
    roomId: activeRoomId,
    error: lastTikTokError,
    comments: items
  });
});

wss.on("connection", (socket) => {
  socket.send(JSON.stringify({
    type: "connected",
    message: "Bridge conectado",
    liveId: activeLiveId,
    connected: isTikTokConnected
  }));

  socket.on("message", async (raw) => {
    try {
      const data = JSON.parse(raw.toString());
      if (data.type === "subscribe" && data.liveId) {
        await setActiveLive(data.liveId);
        socket.send(JSON.stringify({
          type: "subscribed",
          liveId: activeLiveId,
          connected: isTikTokConnected,
          roomId: activeRoomId,
          error: lastTikTokError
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

  const kind = String(req.body?.kind || "comment").trim() || "comment";
  const text = String(req.body?.text || "").slice(0, 500);
  if (!text.trim() && kind === "comment") {
    return res.status(400).json({
      error: "Comentario vacío"
    });
  }

  const username = String(req.body?.username || "Usuario");
  const avatarUrl = String(req.body?.avatarUrl || "");
  const targetLive = normalizeUsername(req.body?.liveId || activeLiveId);
  const stored = recordComment(username, text, targetLive, kind, avatarUrl);

  broadcast({
    type: "comment",
    id: stored ? stored.id : undefined,
    liveId: targetLive,
    username,
    text,
    kind,
    avatarUrl
  });

  res.json({ success: true });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("Bridge activo en puerto", PORT);
  if (activeLiveId) {
    setActiveLive(activeLiveId);
  } else {
    console.log("Esperando liveId desde la APK o variable TIKTOK_USERNAME");
  }
});
