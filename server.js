import express from "express";
import cors from "cors";
import { TikTokLiveConnection, WebcastEvent } from "tiktok-live-connector";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;
const rooms = new Map();

function getRoom(liveId) {
  const key = String(liveId || "").trim();
  if (!rooms.has(key)) {
    rooms.set(key, {
      liveId: key,
      connected: false,
      error: "",
      lastId: 0,
      comments: [],
      connection: null,
      connecting: false
    });
  }
  return rooms.get(key);
}

function pushEvent(room, payload) {
  room.lastId += 1;
  const entry = {
    id: room.lastId,
    kind: payload.kind || "comment",
    text: payload.text || "",
    uniqueId: payload.uniqueId || "",
    displayId: payload.displayId || "",
    nickname: payload.nickname || "Usuario",
    avatarUrl: payload.avatarUrl || "",
    likeCount: Number(payload.likeCount || 1),
    coins: Number(payload.coins || 0),
    triggerDance: Boolean(payload.triggerDance || false)
  };
  room.comments.push(entry);
  if (room.comments.length > 500) {
    room.comments.splice(0, room.comments.length - 500);
  }
}

function connectToLive(liveId) {
  const cleanId = String(liveId || "").trim().replace(/^@+/, "");
  if (!cleanId) return;

  const room = getRoom(cleanId);
  if (room.connecting || room.connected) return;

  room.connecting = true;
  room.error = "";

  const connection = new TikTokLiveConnection(cleanId, {
    processInitialData: true,
    enableExtendedGiftInfo: true
  });

  room.connection = connection;

  connection
    .connect()
    .then((state) => {
      room.connecting = false;
      room.connected = true;
      room.error = "";
      console.log(`Conectado a ${cleanId} (roomId: ${state.roomId})`);
    })
    .catch((err) => {
      room.connecting = false;
      room.connected = false;
      room.error = err && err.message ? err.message : String(err);
      console.error(`Error conectando a ${cleanId}:`, room.error);
    });

  connection.on(WebcastEvent.CHAT, (data) => {
    const userObj = data?.user || data?.sender || {};
    const uniqueId = data?.uniqueId || userObj?.uniqueId || "";
    const nickname = data?.nickname || userObj?.nickname || uniqueId || "Usuario";
    const commentText = data?.comment || data?.text || data?.message || "";
    const avatarUrl =
      data?.profilePictureUrl ||
      userObj?.profilePictureUrl ||
      userObj?.avatarThumb?.urlList?.[0] ||
      "";

    pushEvent(room, {
      kind: "comment",
      text: commentText,
      uniqueId,
      displayId: uniqueId,
      nickname,
      avatarUrl
    });
  });

  connection.on(WebcastEvent.LIKE, (data) => {
    const userObj = data?.user || {};
    const uniqueId = data?.uniqueId || userObj?.uniqueId || "";
    const nickname = data?.nickname || userObj?.nickname || uniqueId || "Usuario";
    const avatarUrl = data?.profilePictureUrl || userObj?.profilePictureUrl || "";
    pushEvent(room, {
      kind: "like",
      text: "like",
      uniqueId,
      displayId: uniqueId,
      nickname,
      avatarUrl,
      likeCount: data?.likeCount || 1
    });
  });

  connection.on(WebcastEvent.FOLLOW, (data) => {
    const userObj = data?.user || {};
    const uniqueId = data?.uniqueId || userObj?.uniqueId || "";
    const nickname = data?.nickname || userObj?.nickname || uniqueId || "Seguidor";
    const avatarUrl = data?.profilePictureUrl || userObj?.profilePictureUrl || "";
    pushEvent(room, {
      kind: "follow",
      text: "siguió el live",
      uniqueId,
      displayId: uniqueId,
      nickname,
      avatarUrl
    });
  });

  connection.on(WebcastEvent.GIFT, (data) => {
    const userObj = data?.user || {};
    const uniqueId = data?.uniqueId || userObj?.uniqueId || "";
    const nickname = data?.nickname || userObj?.nickname || uniqueId || "Usuario";
    const avatarUrl = data?.profilePictureUrl || userObj?.profilePictureUrl || "";
    const giftName = data?.giftName || data?.giftDetails?.giftName || "Regalo";
    const coins =
      Number(data?.diamondCount || data?.giftDetails?.diamondCount || 0) *
      Number(data?.repeatCount || 1);
    const lowerName = String(giftName).toLowerCase();
    const isDance =
      lowerName.includes("capibara") ||
      lowerName.includes("capybara") ||
      coins > 30;

    if (data?.giftType === 1 && !data?.repeatEnd) {
      return;
    }

    pushEvent(room, {
      kind: isDance ? "baile" : "gift",
      text: giftName,
      uniqueId,
      displayId: uniqueId,
      nickname,
      avatarUrl,
      coins,
      triggerDance: isDance
    });
  });

  connection.on("disconnected", () => {
    room.connected = false;
    room.connecting = false;
    console.log(`Desconectado de ${cleanId}`);
  });

  connection.on("error", (err) => {
    room.error = err && err.message ? err.message : String(err);
  });
}

app.get("/", (req, res) => {
  res.json({ ok: true, service: "tiktok-live-bridge" });
});

app.get("/comments", (req, res) => {
  const after = Number(req.query.after || 0);
  const liveId = String(req.query.liveId || "").trim().replace(/^@+/, "");

  if (!liveId) {
    return res.status(400).json({
      connected: false,
      error: "Falta liveId",
      lastId: 0,
      comments: []
    });
  }

  const room = getRoom(liveId);
  if (!room.connected && !room.connecting) {
    connectToLive(liveId);
  }

  const filtered = room.comments.filter((c) => c.id > after);

  res.json({
    connected: room.connected,
    error: room.error,
    lastId: room.lastId,
    comments: filtered
  });
});

app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});
