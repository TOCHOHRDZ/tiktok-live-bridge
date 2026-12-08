import express from "express";
import cors from "cors";
import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import * as TikTokConnector from "tiktok-live-connector";

const TikTokLiveConnection =
  TikTokConnector.TikTokLiveConnection || TikTokConnector.WebcastPushConnection;
const WebcastEvent = TikTokConnector.WebcastEvent || {
  CHAT: "chat",
  LIKE: "like",
  GIFT: "gift",
  FOLLOW: "follow"
};
const ControlEvent = TikTokConnector.ControlEvent || {
  ERROR: "error",
  DISCONNECT: "disconnected"
};

const app = express();
app.use(cors());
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

// Acumulador de taps y datos de perfil por usuario
const userStats = new Map();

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

function extractUniqueId(event) {
  const candidates = [
    event?.user?.uniqueId,
    event?.user?.displayId,
    event?.sender?.uniqueId,
    event?.sender?.displayId,
    event?.uniqueId,
    event?.displayId
  ];
  return firstNonEmptyString(candidates);
}

function extractUsername(event) {
  const candidates = [
    event?.user?.uniqueId,
    event?.user?.displayId,
    event?.sender?.uniqueId,
    event?.sender?.displayId,
    event?.uniqueId,
    event?.displayId,
    event?.user?.nickname,
    event?.sender?.nickname,
    event?.nickname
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

function extractGiftCoins(event) {
  const rawUnitCoins =
    event?.gift?.diamondCount ??
    event?.diamondCount ??
    event?.extendedGiftInfo?.diamondCount ??
    event?.giftCoins ??
    event?.coins ??
    0;
  const unitCoins = Number(rawUnitCoins);
  const safeUnit = Number.isFinite(unitCoins) && unitCoins > 0 ? unitCoins : 0;

  const rawRepeat = event?.repeatCount ?? 1;
  const repeat = Number(rawRepeat);
  const safeRepeat = Number.isFinite(repeat) && repeat > 0 ? Math.floor(repeat) : 1;

  const totalCoins = safeUnit * safeRepeat;
  return Math.max(0, Math.floor(totalCoins || safeUnit));
}

function shouldTriggerDanceGift(giftName, coins) {
  const lower = String(giftName || "").toLowerCase();
  const isCapibara = lower.includes("capibara") || lower.includes("capybara");
  const isOver30Coins = Number(coins || 0) > 30;
  return isCapibara || isOver30Coins;
}

function getOrCreateUserStat(username, avatarUrl = "", uniqueId = "") {
  const cleanHandle = String(uniqueId || "").trim();
  const cleanName = cleanHandle || String(username || "").trim() || "Usuario";
  const key = cleanName.toLowerCase();

  let stat = userStats.get(key);
  if (!stat) {
    stat = {
      username: cleanName,
      uniqueId: cleanHandle || cleanName,
      avatarUrl: "",
      taps: 0
    };
    userStats.set(key, stat);
  }

  if (cleanHandle) {
    stat.uniqueId = cleanHandle;
    stat.username = cleanHandle;
  } else if (cleanName && cleanName.toLowerCase() !== "usuario") {
    stat.username = cleanName;
  }
  if (avatarUrl && String(avatarUrl).trim().startsWith("http")) {
    stat.avatarUrl = String(avatarUrl).trim();
  }

  return stat;
}

function addUserTaps(username, count = 1, avatarUrl = "", uniqueId = "") {
  const stat = getOrCreateUserStat(username, avatarUrl, uniqueId);
  const parsed = Number(count);
  const delta = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 1;
  stat.taps = Number(stat.taps || 0) + delta;
  return stat;
}

function recordComment(username, text, liveId, kind = "comment", avatarUrl = "", extra = {}) {
  const cleanText = String(text || "");
  const cleanKind = String(kind || "comment");
  if (!cleanText.trim() && cleanKind === "comment") return null;

  const handle = String(extra?.uniqueId || extra?.displayId || "").trim();
  const stat = getOrCreateUserStat(username, avatarUrl, handle);
  const finalUsername = stat.uniqueId || stat.username || String(username || "Usuario");
  const finalAvatar = stat.avatarUrl || String(avatarUrl || "");
  const currentTaps = Number(stat.taps || 0);

  const entry = {
    id: nextCommentId++,
    liveId: liveId || activeLiveId || "",
    username: finalUsername,
    uniqueId: stat.uniqueId || finalUsername,
    displayId: stat.uniqueId || finalUsername,
    text: cleanText,
    kind: cleanKind,
    avatarUrl: finalAvatar,
    taps: currentTaps,
    likeCount: currentTaps,
    tapCount: currentTaps,
    ...extra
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
      const connectionOptions = {
        processInitialData: true,
        enableExtendedGiftInfo: false
      };
      if (process.env.SIGN_API_KEY && String(process.env.SIGN_API_KEY).trim()) {
        connectionOptions.signApiKey = String(process.env.SIGN_API_KEY).trim();
      }

      const connection = new TikTokLiveConnection(cleanUser, connectionOptions);
      activeConnection = connection;

      connection.on(WebcastEvent.LIKE, (event) => {
        const handleLike = extractUniqueId(event);
        const usernameLike = extractUsername(event);
        const avatarLike = extractAvatarUrl(event);
        const rawCount =
          event?.likeCount ??
          event?.totalLikeCount ??
          event?.tapCount ??
          event?.repeatCount ??
          event?.count ??
          1;
        const parsedCount = Number(rawCount);
        const tapDelta = Number.isFinite(parsedCount) && parsedCount > 0 ? Math.floor(parsedCount) : 1;

        const stat = addUserTaps(usernameLike, tapDelta, avatarLike, handleLike);

        console.log("[LIKE/TAP]", {
          username: stat.username,
          added: tapDelta,
          totalTaps: stat.taps
        });

        broadcast({
          type: "like",
          liveId: cleanUser,
          username: stat.username,
          uniqueId: stat.uniqueId,
          displayId: stat.uniqueId,
          avatarUrl: stat.avatarUrl,
          likeCount: tapDelta,
          tapCount: tapDelta,
          taps: stat.taps
        });
      });

      connection.on(WebcastEvent.CHAT, (event) => {
        const handleChat = extractUniqueId(event);
        const usernameChat = extractUsername(event);
        const textChat = event?.comment || event?.content || event?.text || "";
        const avatarChat = extractAvatarUrl(event);
        const stored = recordComment(usernameChat, textChat, cleanUser, "comment", avatarChat, {
          uniqueId: handleChat || usernameChat,
          displayId: handleChat || usernameChat
        });

        if (stored) {
          const payload = {
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: stored.username,
            uniqueId: stored.uniqueId,
            displayId: stored.displayId,
            text: textChat,
            kind: "comment",
            avatarUrl: stored.avatarUrl,
            taps: stored.taps,
            likeCount: stored.taps,
            tapCount: stored.taps
          };

          console.log("[CHAT]", {
            id: payload.id,
            username: payload.username,
            text: payload.text,
            taps: payload.taps
          });
          broadcast(payload);
        }
      });

      connection.on(WebcastEvent.GIFT, (event) => {
        const handleGift = extractUniqueId(event);
        const usernameGift = extractUsername(event);
        const giftName =
          event?.giftName ||
          event?.extendedGiftInfo?.name ||
          event?.gift?.name ||
          "Regalo";
        const avatarGift = extractAvatarUrl(event);
        const coins = extractGiftCoins(event);
        const triggerDance = shouldTriggerDanceGift(giftName, coins);
        const effectiveKind = triggerDance ? "baile" : "gift";

        const stored = recordComment(
          usernameGift,
          giftName,
          cleanUser,
          effectiveKind,
          avatarGift,
          {
            uniqueId: handleGift || usernameGift,
            displayId: handleGift || usernameGift,
            coins,
            diamondCount: coins,
            triggerDance
          }
        );

        if (stored) {
          const payload = {
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: stored.username,
            uniqueId: stored.uniqueId,
            displayId: stored.displayId,
            text: giftName,
            kind: effectiveKind,
            coins,
            diamondCount: coins,
            triggerDance,
            avatarUrl: stored.avatarUrl,
            taps: stored.taps,
            likeCount: stored.taps,
            tapCount: stored.taps
          };

          console.log("[GIFT]", {
            id: payload.id,
            username: payload.username,
            text: payload.text,
            coins: payload.coins,
            triggerDance: payload.triggerDance,
            hasAvatar: Boolean(payload.avatarUrl)
          });
          broadcast(payload);
        }
      });

      connection.on(WebcastEvent.FOLLOW, (event) => {
        const handleFollow = extractUniqueId(event);
        const usernameFollow = extractUsername(event);
        const avatarFollow = extractAvatarUrl(event);

        const stored = recordComment(usernameFollow, "Te siguió", cleanUser, "follow", avatarFollow, {
          uniqueId: handleFollow || usernameFollow,
          displayId: handleFollow || usernameFollow
        });

        if (stored) {
          const payload = {
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: stored.username,
            uniqueId: stored.uniqueId,
            displayId: stored.displayId,
            text: "Te siguió",
            kind: "follow",
            avatarUrl: stored.avatarUrl,
            taps: stored.taps,
            likeCount: stored.taps,
            tapCount: stored.taps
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

app.get("/info", (req, res) => {
  const rawUser = normalizeUsername(req.query.username || "");
  const key = rawUser.toLowerCase();
  const stat = key ? userStats.get(key) : null;

  res.json({
    found: Boolean(stat),
    username: stat?.username || rawUser || "Usuario",
    uniqueId: stat?.uniqueId || stat?.username || rawUser || "Usuario",
    avatarUrl: stat?.avatarUrl || "",
    taps: Number(stat?.taps || 0)
  });
});

app.get("/comments", async (req, res) => {
  const requestedLiveId = normalizeUsername(req.query.liveId || "");
  if (requestedLiveId && requestedLiveId !== activeLiveId) {
    await setActiveLive(requestedLiveId);
  }

  const afterRaw = Number(req.query.after ?? 0);
  const afterId = Number.isFinite(afterRaw) && afterRaw >= 0 ? afterRaw : 0;
  const items = recentComments
    .filter((c) => c.id > afterId)
    .map((c) => {
      const candidateName = String(
        c.uniqueId || c.displayId || c.username || "Usuario"
      ).trim();
      const key = candidateName.toLowerCase();
      const stat = userStats.get(key);
      const currentTaps = stat ? Number(stat.taps || 0) : Number(c.taps || 0);
      const currentAvatar = (stat && stat.avatarUrl) || c.avatarUrl || "";
      const currentUsername =
        (stat && (stat.uniqueId || stat.username)) || candidateName || "Usuario";

      return {
        ...c,
        username: currentUsername,
        uniqueId: currentUsername,
        displayId: currentUsername,
        avatarUrl: currentAvatar,
        taps: currentTaps,
        likeCount: currentTaps,
        tapCount: currentTaps
      };
    });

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

  const rawHandle = String(req.body?.uniqueId || req.body?.displayId || "").trim();
  const username = rawHandle || String(req.body?.username || "Usuario");
  const avatarUrl = String(req.body?.avatarUrl || "");
  const targetLive = normalizeUsername(req.body?.liveId || activeLiveId);

  if (kind === "like" || kind === "tap") {
    const stat = addUserTaps(
      username,
      req.body?.likeCount ?? req.body?.tapCount ?? req.body?.count ?? 1,
      avatarUrl,
      rawHandle || username
    );
    broadcast({
      type: "like",
      liveId: targetLive,
      username: stat.username,
      uniqueId: stat.uniqueId,
      displayId: stat.uniqueId,
      avatarUrl: stat.avatarUrl,
      taps: stat.taps
    });
    return res.json({ success: true, taps: stat.taps });
  }

  const coins = Number(req.body?.coins ?? req.body?.diamondCount ?? 0) || 0;
  const triggerDance =
    kind === "baile" ||
    Boolean(req.body?.triggerDance) ||
    shouldTriggerDanceGift(text, coins);
  const effectiveKind = triggerDance && kind === "gift" ? "baile" : kind;

  const stored = recordComment(username, text, targetLive, effectiveKind, avatarUrl, {
    uniqueId: rawHandle || username,
    displayId: rawHandle || username,
    coins,
    diamondCount: coins,
    triggerDance
  });

  broadcast({
    type: "comment",
    id: stored ? stored.id : undefined,
    liveId: targetLive,
    username: stored ? stored.username : username,
    uniqueId: stored ? stored.uniqueId : username,
    displayId: stored ? stored.displayId : username,
    text,
    kind: effectiveKind,
    coins,
    diamondCount: coins,
    triggerDance,
    avatarUrl: stored ? stored.avatarUrl : avatarUrl,
    taps: stored ? stored.taps : 0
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
