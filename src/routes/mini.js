"use strict";

const express = require("express");
const config = require("../config");
const musicApi = require("../clients/musicApi");
const catalog = require("../services/catalog");
const trackLib = require("../lib/track");
const streamCache = require("../services/streamCache");
const byteRange = require("../lib/byteRange");
const telegramAuth = require("../lib/telegramAuth");
const librarySanitizer = require("../lib/library");
const groupChats = require("../state/groupChats");
const users = require("../state/users");
const TtlCache = require("../lib/ttlCache");
const { createLimiter } = require("../lib/limiter");

const ID_PATTERN = librarySanitizer.ID_PATTERN;
const MAX_PREPARE_IDS = 5;
const MAX_GROUP_OPTIONS = 20;
const SESSION_TTL_MS = 12 * 3600 * 1000;

function serializeItem(item) {
  return {
    id: trackLib.pickId(item),
    name: trackLib.pickName(item),
    artist: trackLib.pickArtist(item),
    thumbnail: trackLib.pickThumbnail(item),
    duration: trackLib.pickDuration(item)
  };
}

function createMiniRouter(bot) {
  const router = express.Router();

  const sessionLimiter = createLimiter({ windowMs: 60000, max: 20 });
  const generalLimiter = createLimiter({ windowMs: 60000, max: 300 });
  const searchLimiter = createLimiter({ windowMs: 60000, max: 40 });
  const sendLimiter = createLimiter({ windowMs: 60000, max: 8 });
  const statusLimiter = createLimiter({ windowMs: 60000, max: 60 });
  const lyricsCache = new TtlCache({ ttlMs: 600000, maxEntries: 100 });
  const playbackStatusMessages = new Map();

  function isAdminMember(member) {
    return member && (member.status === "creator" || member.status === "administrator");
  }

  function canBotPost(member) {
    if (!member || member.status === "left" || member.status === "kicked") {
      return false;
    }
    return member.status !== "restricted" ||
      (member.can_send_messages === true && member.can_send_audios === true);
  }

  async function resolveDestination(userId, requestedChatId) {
    if (requestedChatId === null || requestedChatId === undefined || requestedChatId === "") {
      return { ok: true, chatId: userId };
    }
    const id = String(requestedChatId);
    if (!/^-\d{3,20}$/.test(id)) {
      return { ok: false, status: 400, error: "bad_destination" };
    }
    const group = groupChats.listForUser(userId).filter(function (entry) {
      return entry.id === id;
    })[0];
    if (!group) {
      return { ok: false, status: 403, error: "group_not_available" };
    }
    if (typeof bot.getMe !== "function" || typeof bot.getChatMember !== "function") {
      console.error("[musicbot-mini] Telegram group membership checks are unavailable");
      return { ok: false, status: 502, error: "group_check_unavailable" };
    }
    try {
      const me = await bot.getMe();
      const userMember = await bot.getChatMember(id, userId);
      if (!isAdminMember(userMember)) {
        return { ok: false, status: 403, error: "group_admin_required" };
      }
      const botMember = await bot.getChatMember(id, me.id);
      if (!canBotPost(botMember)) {
        return { ok: false, status: 409, error: "bot_cannot_post" };
      }
      return { ok: true, chatId: id, group: group };
    } catch (err) {
      console.error("[musicbot-mini] group access check failed", err.message);
      return { ok: false, status: 502, error: "group_check_failed" };
    }
  }

  function rateLimited(limiter) {
    return function (req, res, next) {
      const key = req.miniUser && req.miniUser.id ? "u" + req.miniUser.id : "ip" + req.ip;
      const verdict = limiter.hit(key);
      if (!verdict.ok) {
        res.set("Retry-After", String(Math.ceil(verdict.retryAfterMs / 1000)));
        res.status(429).json({ error: "rate_limited" });
        return;
      }
      next();
    };
  }

  function authenticate(req, res, next) {
    const header = req.get("x-mini-token");
    const token = header || (typeof req.query.t === "string" ? req.query.t : "");
    const userId = telegramAuth.verifyToken(token, config.botToken);
    if (userId) {
      req.miniUser = { id: userId, guest: false };
      next();
      return;
    }
    if (!config.miniRequireAuth) {
      req.miniUser = { id: 0, guest: true };
      next();
      return;
    }
    res.status(401).json({ error: "unauthorized" });
  }

  async function updatePlaybackStatus(chatId, item, queue, state) {
    const lines = state === "stopped"
      ? ["⏹ Website player stopped.", "The Telegram audio already sent cannot be stopped remotely."]
      : [
        state === "paused" ? "⏸ Website player paused." : "🎵 Website player playing.",
        "",
        (state === "paused" ? "Paused: " : "Now playing: ") + item.name + (item.artist ? " — " + item.artist : "")
      ];
    if (state !== "stopped" && queue.length > 0) {
      lines.push("", "Up next:");
      queue.forEach(function (track, index) {
        lines.push((index + 1) + ". " + track.name + (track.artist ? " — " + track.artist : ""));
      });
    }
    const text = lines.join("\n");
    const messageId = playbackStatusMessages.get(chatId);
    if (messageId) {
      try {
        await bot.editMessageText(text, { chat_id: chatId, message_id: messageId });
        return;
      } catch (err) {
        if (err && /message is not modified/i.test(err.message)) {
          return;
        }
        console.error("[musicbot-mini] playback status edit failed", err.message);
        playbackStatusMessages.delete(chatId);
      }
    }
    const message = await bot.sendMessage(chatId, text);
    if (message && message.message_id) {
      playbackStatusMessages.set(chatId, message.message_id);
    }
  }

  router.get("/config", function (req, res) {
    res.json({
      authRequired: config.miniRequireAuth,
      botUsername: config.botUsername || null
    });
  });

  router.post("/session", rateLimited(sessionLimiter), function (req, res) {
    const initData = req.body && typeof req.body.initData === "string" ? req.body.initData : "";
    const verified = telegramAuth.verifyInitData(initData, config.botToken);
    if (!verified.ok) {
      if (!config.miniRequireAuth) {
        res.json({ token: null, guest: true });
        return;
      }
      res.status(401).json({ error: "unauthorized", reason: verified.reason });
      return;
    }
    users.touch({ id: verified.user.id, first_name: verified.user.first_name, username: verified.user.username, is_bot: false });
    res.json({
      token: telegramAuth.signToken(verified.user.id, SESSION_TTL_MS, config.botToken),
      expiresAt: Date.now() + SESSION_TTL_MS,
      user: { id: verified.user.id, firstName: verified.user.first_name || "" },
      startParam: verified.startParam
    });
  });

  router.use(authenticate);
  router.use(rateLimited(generalLimiter));

  router.get("/groups", async function (req, res) {
    if (!req.miniUser.id) {
      res.status(403).json({ groups: [], error: "login_required" });
      return;
    }
    try {
      const knownGroups = groupChats.listForUser(req.miniUser.id).slice(0, MAX_GROUP_OPTIONS);
      if (knownGroups.length === 0) {
        res.json({ groups: [] });
        return;
      }
      const me = typeof bot.getMe === "function" ? await bot.getMe() : null;
      if (!me || typeof bot.getChatMember !== "function") {
        console.error("[musicbot-mini] Telegram group membership checks are unavailable");
        res.status(502).json({ groups: [], error: "group_check_unavailable" });
        return;
      }
      const eligible = [];
      for (let i = 0; i < knownGroups.length; i++) {
        const group = knownGroups[i];
        const userMember = await bot.getChatMember(group.id, req.miniUser.id);
        const botMember = await bot.getChatMember(group.id, me.id);
        if (isAdminMember(userMember) && canBotPost(botMember)) {
          eligible.push(group);
        }
      }
      res.json({ groups: eligible });
    } catch (err) {
      console.error("[musicbot-mini] group list failed", err.message);
      res.status(502).json({ groups: [], error: "group_list_failed" });
    }
  });

  router.get("/search", rateLimited(searchLimiter), async function (req, res) {
    try {
      const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
      if (!q) {
        res.json({ items: [] });
        return;
      }
      const result = await catalog.searchYoutubeTracks(q);
      if (!result.ok) {
        res.status(502).json({ items: [], error: "upstream_unavailable" });
        return;
      }
      res.json({ items: result.items.map(serializeItem) });
    } catch (err) {
      console.error("[musicbot-mini] search proxy failed", err.message);
      res.status(500).json({ items: [], error: "search_failed" });
    }
  });

  router.get("/trending", rateLimited(searchLimiter), async function (req, res) {
    try {
      const result = await musicApi.discover();
      if (!result.ok) {
        res.status(502).json({ items: [], error: "upstream_unavailable" });
        return;
      }
      res.json({ items: result.trending.map(serializeItem) });
    } catch (err) {
      console.error("[musicbot-mini] trending proxy failed", err.message);
      res.status(500).json({ items: [], error: "trending_failed" });
    }
  });

  router.get("/similar/:id", rateLimited(searchLimiter), async function (req, res) {
    try {
      const id = String(req.params.id || "").slice(0, 100);
      if (!ID_PATTERN.test(id)) {
        res.json({ items: [] });
        return;
      }
      const result = await musicApi.recommendations(id);
      if (!result.ok) {
        res.status(502).json({ items: [], error: "upstream_unavailable" });
        return;
      }
      res.json({ items: result.items.map(serializeItem) });
    } catch (err) {
      console.error("[musicbot-mini] similar proxy failed", err.message);
      res.status(500).json({ items: [], error: "similar_failed" });
    }
  });

  router.get("/lyrics", async function (req, res) {
    try {
      const artistName = typeof req.query.artist === "string" ? req.query.artist.slice(0, 150) : "";
      const title = typeof req.query.title === "string" ? req.query.title.slice(0, 150) : "";
      if (!title) {
        res.json({ lyrics: null });
        return;
      }
      const key = (artistName + "|" + title).toLowerCase();
      const cached = lyricsCache.get(key);
      if (cached !== undefined && cached !== null) {
        res.json({ lyrics: cached.text });
        return;
      }
      const lyricsText = await musicApi.lyrics(artistName, title);
      if (lyricsText) {
        lyricsCache.set(key, { text: lyricsText });
      }
      res.json({ lyrics: lyricsText || null });
    } catch (err) {
      console.error("[musicbot-mini] lyrics proxy failed", err.message);
      res.status(500).json({ lyrics: null, error: "lyrics_failed" });
    }
  });

  router.get("/prepare", function (req, res) {
    const raw = typeof req.query.ids === "string" ? req.query.ids : "";
    const ids = [];
    raw.split(",").forEach(function (part) {
      const id = part.trim();
      if (ID_PATTERN.test(id) && ids.indexOf(id) === -1 && ids.length < MAX_PREPARE_IDS) {
        ids.push(id);
      }
    });
    const states = {};
    ids.forEach(function (id) {
      states[id] = streamCache.prepare(id);
    });
    res.set("Cache-Control", "no-store");
    res.json({ states: states });
  });

  router.get("/stream/:id", async function (req, res) {
    const id = typeof req.params.id === "string" ? req.params.id : "";
    if (!ID_PATTERN.test(id)) {
      res.status(400).json({ error: "bad_id" });
      return;
    }
    try {
      const audio = await streamCache.getAudio(id);
      if (!audio.ok) {
        res.status(audio.reason === "too_large" ? 413 : 502).json({ error: audio.reason });
        return;
      }
      let filename = null;
      if (req.query.download === "1") {
        const name = typeof req.query.name === "string" ? req.query.name.slice(0, 200) : "";
        const artist = typeof req.query.artist === "string" ? req.query.artist.slice(0, 200) : "";
        filename = trackLib.buildTrackFilename(name, artist, trackLib.extensionForContentType(audio.contentType));
      }
      byteRange.sendBuffer(req, res, audio.buffer, audio.contentType, filename);
    } catch (err) {
      console.error("[musicbot-mini] stream failed", err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: "stream_failed" });
      }
    }
  });

  router.post("/send", rateLimited(sendLimiter), async function (req, res) {
    if (!req.miniUser.id) {
      res.status(403).json({ error: "login_required" });
      return;
    }
    const item = librarySanitizer.cleanItem(req.body && req.body.item ? req.body.item : req.body);
    if (!item) {
      res.status(400).json({ error: "bad_track" });
      return;
    }
    const queue = librarySanitizer.cleanItems(req.body && req.body.queue, 10);
    try {
      const destination = await resolveDestination(req.miniUser.id, req.body && req.body.chatId);
      if (!destination.ok) {
        res.status(destination.status).json({ error: destination.error });
        return;
      }
      const audio = await streamCache.getAudio(item.id);
      if (!audio.ok) {
        res.status(audio.reason === "too_large" ? 413 : 502).json({ error: audio.reason });
        return;
      }
      const filename = trackLib.buildTrackFilename(item.name, item.artist, trackLib.extensionForContentType(audio.contentType));
      await bot.sendAudio(
        destination.chatId,
        audio.buffer,
        { title: item.name, performer: item.artist },
        { filename: filename, contentType: audio.contentType }
      );
      users.recordPlay();
      await updatePlaybackStatus(destination.chatId, item, queue, "playing");
      res.json({ ok: true });
    } catch (err) {
      const code = err && err.response && err.response.body ? err.response.body.error_code : 0;
      console.error("[musicbot-mini] send to chat failed", err.message);
      if (!res.headersSent) {
        res.status(code === 403 ? 409 : 502).json({ error: code === 403 ? "bot_blocked" : "send_failed" });
      }
    }
  });

  router.post("/stop", rateLimited(statusLimiter), async function (req, res) {
    if (!req.miniUser.id) {
      res.status(403).json({ error: "login_required" });
      return;
    }
    try {
      const destination = await resolveDestination(req.miniUser.id, req.body && req.body.chatId);
      if (!destination.ok) {
        res.status(destination.status).json({ error: destination.error });
        return;
      }
      await updatePlaybackStatus(destination.chatId, null, [], "stopped");
      res.json({ ok: true });
    } catch (err) {
      console.error("[musicbot-mini] playback stop status failed", err.message);
      if (!res.headersSent) {
        res.status(502).json({ error: "status_update_failed" });
      }
    }
  });

  router.post("/status", rateLimited(statusLimiter), async function (req, res) {
    if (!req.miniUser.id) {
      res.status(403).json({ error: "login_required" });
      return;
    }
    const state = req.body && req.body.state;
    const item = librarySanitizer.cleanItem(req.body && req.body.item);
    if ((state !== "playing" && state !== "paused") || !item) {
      res.status(400).json({ error: "bad_status" });
      return;
    }
    const queue = librarySanitizer.cleanItems(req.body && req.body.queue, 10);
    try {
      const destination = await resolveDestination(req.miniUser.id, req.body && req.body.chatId);
      if (!destination.ok) {
        res.status(destination.status).json({ error: destination.error });
        return;
      }
      await updatePlaybackStatus(destination.chatId, item, queue, state);
      res.json({ ok: true });
    } catch (err) {
      console.error("[musicbot-mini] playback status update failed", err.message);
      if (!res.headersSent) {
        res.status(502).json({ error: "status_update_failed" });
      }
    }
  });

  router.get("/library", function (req, res) {
    res.set("Cache-Control", "no-store");
    res.json(req.miniUser.id ? users.getLibrary(req.miniUser.id) : librarySanitizer.sanitizeLibrary(null));
  });

  router.put("/library", function (req, res) {
    if (!req.miniUser.id) {
      res.status(403).json({ error: "login_required" });
      return;
    }
    res.json(users.setLibrary(req.miniUser.id, req.body));
  });

  router.post("/share", function (req, res) {
    if (!req.miniUser.id) {
      res.status(403).json({ error: "login_required" });
      return;
    }
    const items = librarySanitizer.cleanItems(req.body && req.body.items, librarySanitizer.LIMITS.PLAYLIST_ITEMS);
    if (items.length === 0) {
      res.status(400).json({ error: "empty" });
      return;
    }
    const name = req.body && typeof req.body.name === "string" && req.body.name.trim() ? req.body.name : "Shared";
    const code = users.createShare(req.miniUser.id, { name: name, items: items });
    res.json({
      code: code,
      link: config.botUsername ? "https://t.me/" + config.botUsername + "?start=s_" + code : null
    });
  });

  router.get("/share/:code", function (req, res) {
    const share = users.getShare(req.params.code);
    if (!share) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json(share);
  });

  return router;
}

module.exports = createMiniRouter;
module.exports.serializeItem = serializeItem;
