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
  FOLLOW: "follow",
  MEMBER: "member",
  SOCIAL: "social"
};
const ControlEvent = TikTokConnector.ControlEvent || {
  ERROR: "error",
  DISCONNECT: "disconnected"
};

const app = express();
app.use(cors());
app.use(express.json({ limit: "256kb" }));

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: "/ws"
});

const PORT = Number(process.env.PORT) || 10000;
const BRIDGE_KEY = process.env.BRIDGE_KEY || "";

function resolveSignApiKey() {
  const raw =
    process.env.SIGN_API_KEY ||
    process.env.EULERSTREAM_API_KEY ||
    process.env.TIKTOK_SIGN_API_KEY ||
    "";
  return String(raw).trim().replace(/^["']+|["']+$/g, "");
}

const SIGN_API_KEY = resolveSignApiKey();

if (!BRIDGE_KEY) {
  console.warn("[WARN] BRIDGE_KEY no está configurada; /publish devolverá 401.");
}
if (!SIGN_API_KEY) {
  console.warn(
    "[WARN] No se detectó API key de EulerStream en variables de entorno (SIGN_API_KEY / EULERSTREAM_API_KEY)."
  );
} else {
  console.log("[CONFIG] API key de EulerStream cargada correctamente.");
}

// Historial en memoria para el polling HTTP de la APK (/comments?after=...&liveId=...)
let recentComments = [];
let nextCommentId = 1;

// Acumulador de taps y datos de perfil por usuario
let userStats = new Map();

// Estado actual de la conexión hacia TikTok Live
let activeLiveId = process.env.TIKTOK_USERNAME
  ? String(process.env.TIKTOK_USERNAME).trim().replace(/^@+/, "")
  : "";
let activeConnection = null;
let isTikTokConnected = false;
let activeRoomId = null;
let lastTikTokError = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let manualDisconnect = false;
let switchQueue = Promise.resolve();

function normalizeUsername(raw) {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "");
}

function firstNonEmptyString(candidates) {
  for (const item of candidates) {
    if (typeof item === "string" && item.trim().startsWith("http")) {
      return item.trim();
    }
    if (typeof item === "string" && item.trim()) {
      return item.trim();
    }
  }
  return "";
}

function extractUniqueId(event) {
  return firstNonEmptyString([
    event?.user?.uniqueId,
    event?.user?.displayId,
    event?.sender?.uniqueId,
    event?.sender?.displayId,
    event?.uniqueId,
    event?.displayId
  ]);
}

function extractUsername(event) {
  return (
    firstNonEmptyString([
      event?.user?.uniqueId,
      event?.user?.displayId,
      event?.sender?.uniqueId,
      event?.sender?.displayId,
      event?.uniqueId,
      event?.displayId,
      event?.user?.nickname,
      event?.sender?.nickname,
      event?.nickname
    ]) || "Usuario"
  );
}

function extractAvatarUrlFromObject(obj) {
  if (!obj || typeof obj !== "object") return "";

  const fields = [
    obj.profilePictureUrl,
    obj.avatarUrl,
    obj.profilePicture?.url,
    obj.profilePicture?.urls,
    obj.profilePicture?.urlList,
    obj.profilePicture,
    obj.avatarThumb,
    obj.avatarThumb?.url,
    obj.avatarThumb?.urls,
    obj.avatarThumb?.urlList,
    obj.avatarMedium,
    obj.avatarMedium?.url,
    obj.avatarMedium?.urls,
    obj.avatarMedium?.urlList,
    obj.avatarLarge,
    obj.avatarLarge?.url,
    obj.avatarLarge?.urls,
    obj.avatarLarge?.urlList
  ];

  for (const field of fields) {
    if (Array.isArray(field)) {
      const found = firstNonEmptyString(field);
      if (found && found.startsWith("http")) return found;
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

function buildTtsText(kind, username, text = "", coins = 0) {
  const cleanUser = String(username || "Usuario")
    .replace(/[_.-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const cleanMsg = String(text || "")
    .replace(/https?:\/\/\S+/gi, "un enlace")
    .replace(/([!?.,])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);

  if (kind === "join") {
    return `${cleanUser} entró al live`;
  }
  if (kind === "follow") {
    return `${cleanUser} te empezó a seguir`;
  }
  if (kind === "gift" || kind === "baile") {
    const safeCoins = Number(coins) || 0;
    return safeCoins > 0
      ? `${cleanUser} envió ${cleanMsg || "un regalo"} de ${safeCoins} monedas`
      : `${cleanUser} envió ${cleanMsg || "un regalo"}`;
  }
  if (!cleanMsg) return "";
  return `${cleanUser} dice: ${cleanMsg}`;
}

function resetLiveSessionState(liveIdForLog = "") {
  recentComments = [];
  nextCommentId = 1;
  userStats = new Map();
  reconnectAttempts = 0;
  console.log(
    `[SESSION RESET] Historial, taps y perfiles limpiados${liveIdForLog ? ` para @${liveIdForLog}` : ""}.`
  );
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
  const ttsText = buildTtsText(cleanKind, finalUsername, cleanText, extra?.coins || 0);

  const entry = {
    id: nextCommentId++,
    liveId: liveId || activeLiveId || "",
    username: finalUsername,
    uniqueId: stat.uniqueId || finalUsername,
    displayId: stat.uniqueId || finalUsername,
    text: cleanText,
    ttsText,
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

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

async function disconnectCurrentTikTok() {
  clearReconnectTimer();
  isTikTokConnected = false;
  activeRoomId = null;

  const conn = activeConnection;
  activeConnection = null;

  if (conn) {
    try {
      conn.removeAllListeners();
    } catch {
      // Ignora errores al limpiar listeners
    }
    try {
      await conn.disconnect();
    } catch {
      // Ignora errores al desconectar
    }
  }
}

function scheduleReconnect(targetUser) {
  if (manualDisconnect || !targetUser || targetUser !== activeLiveId) return;
  clearReconnectTimer();

  reconnectAttempts += 1;
  const delayMs = Math.min(30000, 2000 * Math.pow(1.6, Math.min(reconnectAttempts - 1, 6)));

  console.log(
    `[RECONNECT] Reintentando conectar a @${targetUser} en ${Math.round(delayMs / 1000)}s (intento ${reconnectAttempts})`
  );

  reconnectTimer = setTimeout(() => {
    if (!manualDisconnect && targetUser === activeLiveId && !isTikTokConnected) {
      setActiveLive(targetUser, { forceReconnect: true, keepSession: true });
    }
  }, delayMs);
}

function emitFollowEvent(event, cleanUser) {
  const handleFollow = extractUniqueId(event);
  const usernameFollow = extractUsername(event);
  const avatarFollow = extractAvatarUrl(event);

  const stored = recordComment(
    usernameFollow,
    "Te siguió",
    cleanUser,
    "follow",
    avatarFollow,
    {
      uniqueId: handleFollow || usernameFollow,
      displayId: handleFollow || usernameFollow
    }
  );

  if (stored) {
    broadcast({
      type: "comment",
      id: stored.id,
      liveId: cleanUser,
      username: stored.username,
      uniqueId: stored.uniqueId,
      displayId: stored.displayId,
      text: "Te siguió",
      ttsText: stored.ttsText,
      kind: "follow",
      avatarUrl: stored.avatarUrl,
      taps: stored.taps,
      likeCount: stored.taps,
      tapCount: stored.taps
    });
  }
}

function emitJoinEvent(event, cleanUser) {
  const handleJoin = extractUniqueId(event);
  const usernameJoin = extractUsername(event);
  const avatarJoin = extractAvatarUrl(event);

  const stored = recordComment(
    usernameJoin,
    "Entró al Live",
    cleanUser,
    "join",
    avatarJoin,
    {
      uniqueId: handleJoin || usernameJoin,
      displayId: handleJoin || usernameJoin
    }
  );

  if (stored) {
    broadcast({
      type: "comment",
      id: stored.id,
      liveId: cleanUser,
      username: stored.username,
      uniqueId: stored.uniqueId,
      displayId: stored.displayId,
      text: "Entró al Live",
      ttsText: stored.ttsText,
      kind: "join",
      avatarUrl: stored.avatarUrl,
      taps: stored.taps,
      likeCount: stored.taps,
      tapCount: stored.taps
    });
  }
}

function setActiveLive(requestedUsername, options = {}) {
  const { forceReconnect = false, keepSession = false } = options;
  const cleanUser = normalizeUsername(requestedUsername);

  switchQueue = switchQueue.then(async () => {
    if (!cleanUser) {
      manualDisconnect = true;
      await disconnectCurrentTikTok();
      activeLiveId = "";
      lastTikTokError = "Falta ID del Live";
      return;
    }

    const isSameLive = cleanUser === activeLiveId;
    if (isSameLive && activeConnection && isTikTokConnected && !forceReconnect) {
      return;
    }

    manualDisconnect = false;
    await disconnectCurrentTikTok();

    if (!keepSession) {
      resetLiveSessionState(cleanUser);
      broadcast({
        type: "session_reset",
        liveId: cleanUser
      });
    }

    activeLiveId = cleanUser;
    lastTikTokError = null;

    try {
      const currentKey = resolveSignApiKey();
      const connectionOptions = {
        processInitialData: true,
        enableExtendedGiftInfo: false
      };

      if (currentKey) {
        connectionOptions.signApiKey = currentKey;
      }

      const connection = new TikTokLiveConnection(cleanUser, connectionOptions);
      activeConnection = connection;

      connection.on(WebcastEvent.LIKE, (event) => {
        if (activeConnection !== connection) return;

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
        const tapDelta =
          Number.isFinite(parsedCount) && parsedCount > 0 ? Math.floor(parsedCount) : 1;

        const stat = addUserTaps(usernameLike, tapDelta, avatarLike, handleLike);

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
        if (activeConnection !== connection) return;

        const handleChat = extractUniqueId(event);
        const usernameChat = extractUsername(event);
        const textChat = event?.comment || event?.content || event?.text || "";
        const avatarChat = extractAvatarUrl(event);

        const stored = recordComment(usernameChat, textChat, cleanUser, "comment", avatarChat, {
          uniqueId: handleChat || usernameChat,
          displayId: handleChat || usernameChat
        });

        if (stored) {
          broadcast({
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: stored.username,
            uniqueId: stored.uniqueId,
            displayId: stored.displayId,
            text: textChat,
            ttsText: stored.ttsText,
            kind: "comment",
            avatarUrl: stored.avatarUrl,
            taps: stored.taps,
            likeCount: stored.taps,
            tapCount: stored.taps
          });
        }
      });

      connection.on(WebcastEvent.GIFT, (event) => {
        if (activeConnection !== connection) return;

        if (event?.gift?.giftType === 1 && event?.repeatEnd === false) {
          return;
        }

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
          broadcast({
            type: "comment",
            id: stored.id,
            liveId: cleanUser,
            username: stored.username,
            uniqueId: stored.uniqueId,
            displayId: stored.displayId,
            text: giftName,
            ttsText: stored.ttsText,
            kind: effectiveKind,
            coins,
            diamondCount: coins,
            triggerDance,
            avatarUrl: stored.avatarUrl,
            taps: stored.taps,
            likeCount: stored.taps,
            tapCount: stored.taps
          });
        }
      });

      connection.on(WebcastEvent.FOLLOW, (event) => {
        if (activeConnection !== connection) return;
        emitFollowEvent(event, cleanUser);
      });

      const memberEventName = WebcastEvent.MEMBER || "member";
      connection.on(memberEventName, (event) => {
        if (activeConnection !== connection) return;
        emitJoinEvent(event, cleanUser);
      });

      const socialEventName = WebcastEvent.SOCIAL || "social";
      connection.on(socialEventName, (event) => {
        if (activeConnection !== connection) return;
        const displayType = String(event?.displayType || event?.label || "").toLowerCase();
        const textSocial = String(event?.comment || event?.content || event?.label || "").toLowerCase();
        if (
          displayType.includes("follow") ||
          textSocial.includes("follow") ||
          textSocial.includes("sigui")
        ) {
          emitFollowEvent(event, cleanUser);
        } else if (
          displayType.includes("join") ||
          displayType.includes("enter") ||
          displayType.includes("member") ||
          textSocial.includes("joined") ||
          textSocial.includes("entr")
        ) {
          emitJoinEvent(event, cleanUser);
        }
      });

      connection.on(ControlEvent.ERROR, (err) => {
        if (activeConnection !== connection) return;
        const msg = err?.info || err?.message || String(err || "Error de TikTok");
        lastTikTokError = msg;
        console.error("[TIKTOK ERROR]", msg);
      });

      connection.on(ControlEvent.DISCONNECT, () => {
        if (activeConnection !== connection) return;
        isTikTokConnected = false;
        activeRoomId = null;
        console.log("[TIKTOK DISCONNECT] Desconectado de @" + cleanUser);
        broadcast({
          type: "status",
          connected: false,
          liveId: cleanUser,
          roomId: null
        });
        scheduleReconnect(cleanUser);
      });

      const state = await connection.connect();
      if (activeConnection === connection) {
        isTikTokConnected = true;
        activeRoomId = state?.roomId || null;
        lastTikTokError = null;
        reconnectAttempts = 0;
      }

      console.log("[TIKTOK CONNECTED] @" + cleanUser + " | Room:", state?.roomId);
      broadcast({
        type: "status",
        connected: true,
        liveId: cleanUser,
        roomId: state?.roomId || null
      });
    } catch (error) {
      const msg = error?.message || String(error);
      if (activeConnection && activeConnection.username === cleanUser) {
        isTikTokConnected = false;
        activeRoomId = null;
      }
      lastTikTokError = msg;
      console.error("[TIKTOK CONNECT FAIL] @" + cleanUser + ":", msg);
      broadcast({
        type: "status",
        connected: false,
        liveId: cleanUser,
        error: msg
      });
      scheduleReconnect(cleanUser);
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
    hasSignApiKey: Boolean(resolveSignApiKey()),
    lastError: lastTikTokError
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.get("/avatar", async (req, res) => {
  const rawUrl = String(req.query.url || "").trim();
  if (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://")) {
    return res.status(400).send("URL inválida");
  }
  try {
    const response = await fetch(rawUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
        Referer: "https://www.tiktok.com/"
      }
    });
    if (!response.ok) {
      return res.status(response.status).send("Error descargando avatar");
    }
    const contentType = response.headers.get("content-type") || "image/jpeg";
    const arrayBuffer = await response.arrayBuffer();
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(Buffer.from(arrayBuffer));
  } catch (err) {
    res.status(502).send("Fallo en proxy de avatar");
  }
});

app.get("/tts", (req, res) => {
  res.type("html").send(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Chat de Voz TikTok Live</title>
  <style>
    body { font-family: sans-serif; background: #111; color: #fff; padding: 20px; }
    button { padding: 12px 18px; font-size: 16px; border-radius: 8px; border: 0; cursor: pointer; background: #00f2fe; color: #000; font-weight: bold; }
    #log { margin-top: 16px; display: flex; flex-direction: column; gap: 8px; }
    .item { background: #1e1e1e; padding: 10px 14px; border-radius: 8px; }
  </style>
</head>
<body>
  <h2>Chat de Voz Automático</h2>
  <button id="enableBtn">Activar Voz</button>
  <span id="status" style="margin-left:10px;">Esperando activar audio...</span>
  <div id="log"></div>
  <script>
    const logEl = document.getElementById("log");
    const statusEl = document.getElementById("status");
    const btn = document.getElementById("enableBtn");
    let voiceEnabled = false;
    let speaking = false;
    const queue = [];

    function pushLog(msg) {
      const div = document.createElement("div");
      div.className = "item";
      div.textContent = msg;
      logEl.prepend(div);
      if (logEl.children.length > 30) logEl.removeChild(logEl.lastChild);
    }

    function nextSpeak() {
      if (!voiceEnabled || speaking || queue.length === 0) return;
      speaking = true;
      const text = queue.shift();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "es-MX";
      utter.rate = 1.05;
      utter.onend = () => { speaking = false; nextSpeak(); };
      utter.onerror = () => { speaking = false; nextSpeak(); };
      window.speechSynthesis.speak(utter);
    }

    btn.addEventListener("click", () => {
      voiceEnabled = true;
      statusEl.textContent = "Voz activada";
      const warm = new SpeechSynthesisUtterance("Chat de voz activado");
      warm.lang = "es-MX";
      window.speechSynthesis.speak(warm);
      nextSpeak();
    });

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(proto + "//" + location.host + "/ws");
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.type === "comment" && data.ttsText) {
          pushLog(data.ttsText);
          if (queue.length > 15) queue.shift();
          queue.push(data.ttsText);
          nextSpeak();
        }
      } catch {}
    };
  </script>
</body>
</html>`);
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

app.get("/comments", (req, res) => {
  const requestedLiveId = normalizeUsername(req.query.liveId || "");
  if (requestedLiveId && requestedLiveId !== activeLiveId) {
    setActiveLive(requestedLiveId);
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

const wsHeartbeat = setInterval(() => {
  wss.clients.forEach((socket) => {
    if (socket.isAlive === false) {
      return socket.terminate();
    }
    socket.isAlive = false;
    try {
      socket.ping();
    } catch {
      socket.terminate();
    }
  });
}, 25000);

wss.on("close", () => {
  clearInterval(wsHeartbeat);
});

wss.on("connection", (socket) => {
  socket.isAlive = true;
  socket.on("pong", () => {
    socket.isAlive = true;
  });

  socket.send(
    JSON.stringify({
      type: "connected",
      message: "Bridge conectado",
      liveId: activeLiveId,
      connected: isTikTokConnected,
      roomId: activeRoomId,
      error: lastTikTokError
    })
  );

  socket.on("message", async (raw) => {
    try {
      const data = JSON.parse(raw.toString());
      if (data.type === "subscribe" && data.liveId) {
        await setActiveLive(data.liveId);
        socket.send(
          JSON.stringify({
            type: "subscribed",
            liveId: activeLiveId,
            connected: isTikTokConnected,
            roomId: activeRoomId,
            error: lastTikTokError
          })
        );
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
    ttsText: stored ? stored.ttsText : buildTtsText(effectiveKind, username, text, coins),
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
