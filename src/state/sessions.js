"use strict";

const constants = require("../constants");

const store = new Map();
let prunerHandle = null;

// Optional persistence hook, set once at startup (see src/state/mongoStore.js).
// Called as hook(chatId, "save" | "remove") after queue/loop changes. The
// hook must never throw into callers; sessions swallows its errors.
let persistHook = null;

function setPersistHook(fn) {
  persistHook = typeof fn === "function" ? fn : null;
}

function notifyPersist(chatId, kind) {
  if (!persistHook) {
    return;
  }
  try {
    const result = persistHook(chatId, kind || "save");
    if (result && typeof result.catch === "function") {
      result.catch(function (err) {
        console.error("[musicbot] queue persist failed", err.message);
      });
    }
  } catch (err) {
    console.error("[musicbot] queue persist failed", err.message);
  }
}

const LOOP_MODES = ["off", "track", "queue"];

function createSession(now) {
  return {
    activeList: null,
    queue: [],
    loopMode: "off",
    // Extra repeats left after the current play/pass. null = repeat until changed.
    loopRemaining: null,
    // Queue-loop snapshot: the tracks one queue pass replays (the track
    // playing when /loop queue ran, if any, plus the queue at that time).
    loopCycle: [],
    lastTrack: null,
    awaitingIntent: null,
    recent: [],
    trackByMessage: new Map(),
    lastDownloadAt: 0,
    busySince: 0,
    lastSeenAt: now,
    createdAt: now
  };
}

function getSession(chatId) {
  const now = Date.now();
  let session = store.get(chatId);
  if (!session) {
    session = createSession(now);
    store.set(chatId, session);
  }
  session.lastSeenAt = now;
  return session;
}

function getQueue(chatId) {
  const session = getSession(chatId);
  if (!Array.isArray(session.queue)) session.queue = [];
  return session.queue;
}

function queueTrack(chatId, track) {
  getQueue(chatId).push(track);
  notifyPersist(chatId, "save");
}

function shiftQueue(chatId) {
  const track = getQueue(chatId).shift() || null;
  if (track) {
    notifyPersist(chatId, "save");
  }
  return track;
}

function clearQueue(chatId) {
  getSession(chatId).queue = [];
  notifyPersist(chatId, "save");
}

// Fisher-Yates shuffle of the Up Next queue, in place. Returns a copy.
function shuffleQueue(chatId) {
  const queue = getQueue(chatId);
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = queue[i];
    queue[i] = queue[j];
    queue[j] = tmp;
  }
  if (queue.length > 0) {
    notifyPersist(chatId, "save");
  }
  return queue.slice();
}

// Loop mode: "off" | "track" | "queue".
// count = total plays (track) or total passes (queue); null = until changed.
// Returns the stored state as { mode, remaining } where remaining is the
// total plays/passes left including the current one, or null for endless.
function setLoopMode(chatId, mode, count) {
  const session = getSession(chatId);
  if (LOOP_MODES.indexOf(mode) === -1) {
    return getLoop(chatId);
  }
  const total = typeof count === "number" && Number.isFinite(count) && count >= 1 ? Math.floor(count) : null;
  session.loopMode = mode;
  session.loopRemaining = mode === "off" ? null : (total === null ? null : total - 1);
  if (mode === "queue") {
    // Snapshot one pass: the track playing right now (if any) + the queue.
    // Tracks added later play once in the current pass but do not join the
    // cycle; run /loop queue again to include them.
    const cycle = [];
    if (session.busySince > 0 && session.lastTrack) {
      cycle.push(session.lastTrack);
    }
    session.loopCycle = cycle.concat(session.queue);
  } else {
    session.loopCycle = [];
  }
  notifyPersist(chatId, "save");
  return getLoop(chatId);
}

function getLoop(chatId) {
  const session = getSession(chatId);
  return {
    mode: LOOP_MODES.indexOf(session.loopMode) !== -1 ? session.loopMode : "off",
    remaining: session.loopRemaining === null || session.loopRemaining === undefined
      ? null
      : session.loopRemaining + 1
  };
}

function clearLoop(chatId) {
  return setLoopMode(chatId, "off", null);
}

// Track loop: called after a track finishes. Returns true when the same
// track should play again (and consumes one repeat).
function consumeLoopReplay(chatId) {
  const session = getSession(chatId);
  if (session.loopMode !== "track") {
    return false;
  }
  if (session.loopRemaining === null) {
    return true;
  }
  if (session.loopRemaining > 0) {
    session.loopRemaining -= 1;
    notifyPersist(chatId, "save");
    return true;
  }
  session.loopMode = "off";
  session.loopRemaining = null;
  notifyPersist(chatId, "save");
  return false;
}

// Queue loop: called when the queue has run dry after a track finishes.
// Refills the queue from the activation snapshot for one more pass.
// Returns true when a pass was refilled, false when the counted passes are
// done (loop turns off) or the loop is not in queue mode.
function refillLoopQueue(chatId) {
  const session = getSession(chatId);
  if (session.loopMode !== "queue") {
    return false;
  }
  if (session.loopCycle.length === 0) {
    session.loopMode = "off";
    session.loopRemaining = null;
    notifyPersist(chatId, "save");
    return false;
  }
  if (session.loopRemaining === null) {
    session.queue = session.loopCycle.slice();
    notifyPersist(chatId, "save");
    return true;
  }
  if (session.loopRemaining > 0) {
    session.loopRemaining -= 1;
    session.queue = session.loopCycle.slice();
    notifyPersist(chatId, "save");
    return true;
  }
  session.loopMode = "off";
  session.loopRemaining = null;
  session.loopCycle = [];
  notifyPersist(chatId, "save");
  return false;
}

// Raw loop state for persistence (remaining = extra repeats after current).
function getLoopState(chatId) {
  const session = getSession(chatId);
  return {
    mode: LOOP_MODES.indexOf(session.loopMode) !== -1 ? session.loopMode : "off",
    remaining: typeof session.loopRemaining === "number" ? session.loopRemaining : null,
    cycle: Array.isArray(session.loopCycle) ? session.loopCycle.slice() : []
  };
}

// Restore a persisted queue + loop state (startup only). Does not persist.
function restoreQueue(chatId, queue, loop) {
  const session = getSession(chatId);
  const clean = Array.isArray(queue) ? queue : [];
  session.queue = clean.map(function (item) {
    return {
      id: item && item.id !== null && item.id !== undefined ? String(item.id) : null,
      name: typeof item.name === "string" ? item.name : "Unknown title",
      artist: typeof item.artist === "string" ? item.artist : "Unknown artist",
      duration: typeof item.duration === "string" ? item.duration : null,
      thumbnail: typeof item.thumbnail === "string" ? item.thumbnail : null
    };
  }).filter(function (track) {
    return track.id !== null;
  });
  if (loop && typeof loop === "object" && LOOP_MODES.indexOf(loop.mode) !== -1) {
    session.loopMode = loop.mode;
    session.loopRemaining = typeof loop.remaining === "number" && loop.remaining >= 0 ? loop.remaining : null;
    session.loopCycle = Array.isArray(loop.cycle) ? loop.cycle.filter(function (item) {
      return item && item.id !== null && item.id !== undefined;
    }).map(function (item) {
      return {
        id: String(item.id),
        name: typeof item.name === "string" ? item.name : "Unknown title",
        artist: typeof item.artist === "string" ? item.artist : "Unknown artist",
        duration: typeof item.duration === "string" ? item.duration : null,
        thumbnail: typeof item.thumbnail === "string" ? item.thumbnail : null
      };
    }) : [];
  }
  return session.queue.slice();
}

function setActiveList(chatId, list) {
  getSession(chatId).activeList = list;
}

function getActiveList(chatId) {
  return getSession(chatId).activeList;
}

function clearActiveList(chatId) {
  getSession(chatId).activeList = null;
}

function setLastTrack(chatId, track) {
  getSession(chatId).lastTrack = track;
}

function getLastTrack(chatId) {
  return getSession(chatId).lastTrack;
}

function setAwaitingIntent(chatId, intent) {
  getSession(chatId).awaitingIntent = intent;
}

function getAwaitingIntent(chatId) {
  return getSession(chatId).awaitingIntent;
}

function pushRecent(chatId, track) {
  if (!track || !track.id) {
    return getRecent(chatId);
  }
  const session = getSession(chatId);
  const id = String(track.id);
  session.recent = session.recent.filter(function (entry) {
    return String(entry.id) !== id;
  });
  session.recent.unshift({ id: id, name: track.name, artist: track.artist, duration: track.duration || null });
  if (session.recent.length > constants.LIMITS.RECENT_HISTORY) {
    session.recent.length = constants.LIMITS.RECENT_HISTORY;
  }
  return session.recent.slice();
}

function getRecent(chatId) {
  return getSession(chatId).recent.slice();
}

function rememberTrackMessage(chatId, messageId, track) {
  const memory = getSession(chatId).trackByMessage;
  memory.set(messageId, track);
  while (memory.size > constants.LIMITS.TRACK_MESSAGE_MEMORY) {
    memory.delete(memory.keys().next().value);
  }
}

function getTrackForMessage(chatId, messageId) {
  return getSession(chatId).trackByMessage.get(messageId) || null;
}

function isLocked(chatId, now) {
  const at = typeof now === "number" ? now : Date.now();
  const session = getSession(chatId);
  return session.busySince > 0 && at - session.busySince < constants.LIMITS.LOCK_STALE_MS;
}

function lock(chatId, now) {
  getSession(chatId).busySince = typeof now === "number" ? now : Date.now();
}

function unlock(chatId) {
  getSession(chatId).busySince = 0;
}

function getLastDownloadAt(chatId) {
  return getSession(chatId).lastDownloadAt;
}

function stampDownload(chatId, now) {
  getSession(chatId).lastDownloadAt = typeof now === "number" ? now : Date.now();
}

function sessionCount() {
  return store.size;
}

function pruneIdle(now, maxIdleMs) {
  const at = typeof now === "number" ? now : Date.now();
  const limit = typeof maxIdleMs === "number" ? maxIdleMs : constants.LIMITS.SESSION_IDLE_MS;
  let removed = 0;
  store.forEach(function (session, chatId) {
    if (at - session.lastSeenAt > limit) {
      store.delete(chatId);
      removed++;
      notifyPersist(chatId, "remove");
    }
  });
  return removed;
}

function startPruner() {
  if (prunerHandle) {
    return;
  }
  prunerHandle = setInterval(function () {
    const removed = pruneIdle();
    if (removed > 0) {
      console.log("[musicbot] pruned " + removed + " idle sessions");
    }
  }, constants.LIMITS.SESSION_PRUNE_INTERVAL_MS);
  prunerHandle.unref();
}

function stopPruner() {
  if (prunerHandle) {
    clearInterval(prunerHandle);
    prunerHandle = null;
  }
}

function clearAll() {
  store.clear();
}

module.exports = {
  getQueue,
  queueTrack,
  shiftQueue,
  clearQueue,
  shuffleQueue,
  setLoopMode,
  getLoop,
  clearLoop,
  consumeLoopReplay,
  refillLoopQueue,
  getLoopState,
  restoreQueue,
  setPersistHook,
  getSession,
  setActiveList,
  getActiveList,
  clearActiveList,
  setLastTrack,
  getLastTrack,
  setAwaitingIntent,
  getAwaitingIntent,
  pushRecent,
  getRecent,
  rememberTrackMessage,
  getTrackForMessage,
  isLocked,
  lock,
  unlock,
  getLastDownloadAt,
  stampDownload,
  sessionCount,
  pruneIdle,
  startPruner,
  stopPruner,
  clearAll
};
