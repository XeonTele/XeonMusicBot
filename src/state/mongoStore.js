"use strict";

// MongoDB persistence for queues and user-saved playlists.
//
// Fail-open by design: when MONGODB_URI is not set (or the connection
// fails), every operation becomes a no-op and the bot keeps its in-memory
// behaviour. Nothing here ever throws into callers. The driver is required
// lazily inside init() so the bot also boots when `mongodb` is not
// installed at all (persistence simply stays off).
//
// Collections:
//   queues    — one doc per chat: { _id: chatId, queue: [...], loop, updatedAt }
//   playlists — one doc per user: { _id: userId, playlists: [...], updatedAt }
//
// Env: MONGODB_URI (direct MongoDB — NOT YUKI-MONGODB), MONGODB_DB.

const config = require("../config");

const QUEUES_COLLECTION = "queues";
const PLAYLISTS_COLLECTION = "playlists";

let client = null;
let db = null;
let enabled = false;
let warnedNoUri = false;

function isEnabled() {
  return enabled;
}

function collection(name) {
  if (!enabled || !db) {
    return null;
  }
  return db.collection(name);
}

function logError(action, err) {
  console.error("[musicbot] MongoDB " + action + " failed, continuing in-memory: " + (err && err.message ? err.message : err));
}

// For tests only: inject a fake db object with a collection(name) method.
function setTestDb(fakeDb) {
  db = fakeDb || null;
  client = null;
  enabled = Boolean(fakeDb);
}

// For tests only: drop all state.
function reset() {
  if (client && typeof client.close === "function") {
    client.close().catch(function () {});
  }
  client = null;
  db = null;
  enabled = false;
  warnedNoUri = false;
}

async function init(deps) {
  if (enabled) {
    return true;
  }
  const uri = config.mongoUri;
  if (!uri) {
    if (!warnedNoUri) {
      warnedNoUri = true;
      console.log("[musicbot] MONGODB_URI is not set — queue and playlist persistence is off, in-memory only");
    }
    return false;
  }
  try {
    const createClient = (deps && deps.createClient) || require("mongodb").MongoClient;
    client = new createClient(uri, { serverSelectionTimeoutMS: 5000 });
    await client.connect();
    db = client.db(config.mongoDb);
    enabled = true;
    console.log("[musicbot] MongoDB connected, database \"" + config.mongoDb + "\"");
    return true;
  } catch (err) {
    logError("connect", err);
    client = null;
    db = null;
    enabled = false;
    return false;
  }
}

async function saveQueue(chatId, state) {
  const col = collection(QUEUES_COLLECTION);
  if (!col) {
    return false;
  }
  try {
    const doc = {
      _id: String(chatId),
      queue: Array.isArray(state && state.queue) ? state.queue.slice() : [],
      loop: state && state.loop && typeof state.loop === "object"
        ? {
          mode: state.loop.mode || "off",
          remaining: typeof state.loop.remaining === "number" ? state.loop.remaining : null,
          cycle: Array.isArray(state.loop.cycle) ? state.loop.cycle.slice() : []
        }
        : { mode: "off", remaining: null, cycle: [] },
      updatedAt: new Date()
    };
    await col.updateOne({ _id: doc._id }, { $set: doc }, { upsert: true });
    return true;
  } catch (err) {
    logError("saveQueue", err);
    return false;
  }
}

async function loadQueue(chatId) {
  const col = collection(QUEUES_COLLECTION);
  if (!col) {
    return null;
  }
  try {
    return await col.findOne({ _id: String(chatId) });
  } catch (err) {
    logError("loadQueue", err);
    return null;
  }
}

async function loadAllQueues() {
  const col = collection(QUEUES_COLLECTION);
  if (!col) {
    return [];
  }
  try {
    return await col.find({}).toArray();
  } catch (err) {
    logError("loadAllQueues", err);
    return [];
  }
}

async function deleteQueue(chatId) {
  const col = collection(QUEUES_COLLECTION);
  if (!col) {
    return false;
  }
  try {
    await col.deleteOne({ _id: String(chatId) });
    return true;
  } catch (err) {
    logError("deleteQueue", err);
    return false;
  }
}

async function savePlaylists(userId, playlists) {
  const col = collection(PLAYLISTS_COLLECTION);
  if (!col) {
    return false;
  }
  try {
    const clean = Array.isArray(playlists) ? playlists.slice() : [];
    await col.updateOne(
      { _id: String(userId) },
      { $set: { _id: String(userId), playlists: clean, updatedAt: new Date() } },
      { upsert: true }
    );
    return true;
  } catch (err) {
    logError("savePlaylists", err);
    return false;
  }
}

async function getPlaylists(userId) {
  const col = collection(PLAYLISTS_COLLECTION);
  if (!col) {
    return [];
  }
  try {
    const doc = await col.findOne({ _id: String(userId) });
    return doc && Array.isArray(doc.playlists) ? doc.playlists : [];
  } catch (err) {
    logError("getPlaylists", err);
    return [];
  }
}

async function loadAllPlaylists() {
  const col = collection(PLAYLISTS_COLLECTION);
  if (!col) {
    return [];
  }
  try {
    return await col.find({}).toArray();
  } catch (err) {
    logError("loadAllPlaylists", err);
    return [];
  }
}

async function close() {
  if (!client) {
    return;
  }
  const closing = client;
  client = null;
  db = null;
  enabled = false;
  try {
    await closing.close();
  } catch (err) {
    console.error("[musicbot] MongoDB close failed", err.message);
  }
}

module.exports = {
  init,
  isEnabled,
  saveQueue,
  loadQueue,
  loadAllQueues,
  deleteQueue,
  savePlaylists,
  getPlaylists,
  loadAllPlaylists,
  close,
  setTestDb,
  reset
};
