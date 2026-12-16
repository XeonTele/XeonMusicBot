"use strict";

const constants = require("../../constants");
const messages = require("../../copy/messages");
const listing = require("../../services/listing");
const playback = require("../../services/playback");
const sessions = require("../../state/sessions");

async function handleQueue(bot, msg) {
  const chatId = msg.chat.id;
  try {
    const queue = sessions.getQueue(chatId);
    if (queue.length === 0) {
      await bot.sendMessage(chatId, messages.queueEmpty());
      return;
    }
    await listing.presentList(bot, chatId, queue.slice(), { kind: constants.LIST_KIND.QUEUE, query: "Up Next" });
  } catch (err) {
    console.error("[musicbot] handleQueue failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

async function handleShuffle(bot, msg) {
  const chatId = msg.chat.id;
  try {
    const queue = sessions.getQueue(chatId);
    if (queue.length === 0) {
      await bot.sendMessage(chatId, messages.shuffleEmpty());
      return;
    }
    const shuffled = sessions.shuffleQueue(chatId);
    await bot.sendMessage(chatId, messages.shuffleDone(shuffled.length));
  } catch (err) {
    console.error("[musicbot] handleShuffle failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

// Parses "/loop ..." args. Returns one of:
// { ok: true, status: true }            — "/loop" alone, show current mode
// { ok: true, mode, count }             — mode "off" | "track" | "queue" | "current"
// { ok: false }                         — anything else
function parseLoopArgs(raw) {
  const parts = typeof raw === "string" ? raw.trim().split(/\s+/).filter(Boolean) : [];
  if (parts.length === 0) {
    return { ok: true, status: true };
  }
  const first = parts[0].toLowerCase();
  if (first === "off") {
    return parts.length === 1 ? { ok: true, mode: "off", count: null } : { ok: false };
  }
  if (first === "track" || first === "queue") {
    if (parts.length === 1) {
      return { ok: true, mode: first, count: null };
    }
    if (parts.length === 2 && /^\d+$/.test(parts[1])) {
      const count = parseInt(parts[1], 10);
      return count >= 1 ? { ok: true, mode: first, count: count } : { ok: false };
    }
    return { ok: false };
  }
  if (parts.length === 1 && /^\d+$/.test(first)) {
    const count = parseInt(first, 10);
    return count >= 1 ? { ok: true, mode: "current", count: count } : { ok: false };
  }
  return { ok: false };
}

async function handleLoop(bot, msg, raw) {
  const chatId = msg.chat.id;
  try {
    const parsed = parseLoopArgs(raw);
    if (!parsed.ok) {
      await bot.sendMessage(chatId, messages.loopInvalid());
      return;
    }
    if (parsed.status) {
      const loop = sessions.getLoop(chatId);
      await bot.sendMessage(chatId, messages.loopStatus(loop.mode, loop.remaining));
      return;
    }
    let mode = parsed.mode;
    if (mode === "current") {
      const current = sessions.getLoop(chatId);
      if (current.mode === "off") {
        await bot.sendMessage(chatId, messages.loopInvalid());
        return;
      }
      mode = current.mode;
    }
    const loop = sessions.setLoopMode(chatId, mode, parsed.count);
    await bot.sendMessage(chatId, messages.loopSet(loop.mode, loop.remaining));
  } catch (err) {
    console.error("[musicbot] handleLoop failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

async function handleSkip(bot, msg) {
  const chatId = msg.chat.id;
  try {
    const next = sessions.shiftQueue(chatId);
    if (!next) {
      await bot.sendMessage(chatId, messages.queueEmpty());
      return;
    }
    await playback.playTrack(bot, chatId, next);
  } catch (err) {
    console.error("[musicbot] handleSkip failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

async function handleStop(bot, msg) {
  const chatId = msg.chat.id;
  try {
    sessions.clearQueue(chatId);
    sessions.clearLoop(chatId);
    sessions.clearActiveList(chatId);
    await bot.sendMessage(chatId, messages.queueCleared());
  } catch (err) {
    console.error("[musicbot] handleStop failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

async function handlePing(bot, msg) {
  const chatId = msg.chat.id;
  try {
    const started = Date.now();
    const musicApi = require("../../clients/musicApi");
    await musicApi.discover();
    const apiStatus = musicApi.getHealth().status;
    await bot.sendMessage(chatId, messages.pingResult(Date.now() - started, apiStatus));
  } catch (err) {
    console.error("[musicbot] handlePing failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

module.exports = { handleQueue, handleShuffle, handleLoop, parseLoopArgs, handleSkip, handleStop, handlePing };
