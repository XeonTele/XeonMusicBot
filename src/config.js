"use strict";

const path = require("path");
const crypto = require("crypto");
const constants = require("./constants");

function readInt(name, fallback) {
  const parsed = parseInt(process.env[name], 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

function readBool(name, fallback) {
  const raw = process.env[name];
  if (typeof raw !== "string" || raw.length === 0) {
    return fallback;
  }
  return ["1", "true", "yes", "on"].indexOf(raw.toLowerCase()) !== -1;
}

function readIdList(name) {
  const raw = process.env[name];
  if (typeof raw !== "string") {
    return [];
  }
  return raw.split(",").map(function (part) {
    return parseInt(part.trim(), 10);
  }).filter(function (id) {
    return Number.isFinite(id) && id > 0;
  });
}

function trimTrailingSlashes(value) {
  return value.replace(/\/+$/, "");
}

function readPath(name, fallback) {
  const raw = process.env[name];
  if (typeof raw !== "string" || !/^\/[A-Za-z0-9_-][A-Za-z0-9/_-]*$/.test(raw)) {
    return fallback;
  }
  return trimTrailingSlashes(raw);
}

function readMusicApiMode() {
  const raw = (process.env.MUSIC_API_MODE || "standard").trim().toLowerCase();
  if (raw !== "standard" && raw !== "rabbitapi") {
    throw new Error("MUSIC_API_MODE must be 'standard' or 'rabbitapi'");
  }
  return raw;
}

const config = {
  botToken: process.env.BOT_TOKEN || "",
  botUsername: (process.env.BOT_USERNAME || "").replace(/^@/, ""),
  // Never fall back to a guessable secret: anyone who knows the webhook
  // path can POST forged Telegram updates (fake /start, admin commands).
  // Unset/short/"changeme" -> random per-boot secret; registerWebhook()
  // publishes it to Telegram, so the bot still works with zero config.
  webhookSecret: (function () {
    const raw = (process.env.WEBHOOK_SECRET || "").trim();
    return raw.length >= 16 && raw !== "changeme" ? raw : crypto.randomBytes(24).toString("hex");
  })(),
  publicUrl: trimTrailingSlashes(process.env.PUBLIC_URL || ""),
  port: readInt("PORT", 10000),
  miniAppPath: readPath("MINI_APP_PATH", "/app"),
  docsPath: readPath("DOCS_PATH", "/docs"),
  apiBase: trimTrailingSlashes(process.env.MUSIC_API_BASE || "https://musicapi-raihanrifat007.vercel.app/"),
  musicApiMode: readMusicApiMode(),
  rabbitApiBase: trimTrailingSlashes(process.env.RABBIT_API_BASE || "https://rabbitapi.zone.id"),
  pageSize: constants.LIMITS.PAGE_SIZE,
  cooldownMs: Math.max(0, readInt("COOLDOWN_MS", constants.LIMITS.COOLDOWN_MS)),
  maxConcurrentDownloads: Math.max(1, readInt("MAX_CONCURRENT_DOWNLOADS", constants.LIMITS.MAX_CONCURRENT_DOWNLOADS)),
  maxAudioBytes: Math.max(1, readInt("MAX_AUDIO_MB", constants.LIMITS.MAX_AUDIO_MB)) * 1048576,
  syncBotProfile: readBool("SYNC_BOT_PROFILE", true),
  adminIds: readIdList("ADMIN_IDS"),
  dataDir: process.env.DATA_DIR || path.join(process.cwd(), "data"),
  mongoUri: process.env.MONGODB_URI || "",
  mongoDb: (process.env.MONGODB_DB || "musifybot").trim() || "musifybot",
  miniRequireAuth: readBool("MINI_REQUIRE_AUTH", true),
  miniAppShortName: (process.env.MINI_APP_SHORT_NAME || "").replace(/[^A-Za-z0-9_]/g, ""),
  autoBackupHours: Math.max(0, readInt("AUTO_BACKUP_HOURS", 24)),
  webhookPrefix: "/webhook",
  startTime: Date.now()
};

config.webhookPath = config.webhookPrefix + "/" + config.webhookSecret;

module.exports = config;
