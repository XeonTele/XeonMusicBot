"use strict";

const axios = require("axios");
const config = require("../config");

const http = axios.create({
  baseURL: config.apiBase,
  timeout: 30000
});

// discover / recommendations fan out to several JioSaavn calls upstream,
// so they can take much longer than a plain search (cold starts included).
const longHttp = axios.create({
  baseURL: config.apiBase,
  timeout: 60000
});

const health = { lastOkAt: 0, lastErrorAt: 0, lastOutcome: null };

function markOk() {
  health.lastOkAt = Date.now();
  health.lastOutcome = "ok";
}

function markFailure(err) {
  if (err && err.response && err.response.status < 500) {
    markOk();
    return;
  }
  health.lastErrorAt = Date.now();
  health.lastOutcome = "error";
}

function getHealth() {
  let status = "unknown";
  if (health.lastOutcome === "ok") {
    status = "ok";
  } else if (health.lastOutcome === "error") {
    status = "degraded";
  }
  return {
    status: status,
    lastOkAt: health.lastOkAt || null,
    lastErrorAt: health.lastErrorAt || null
  };
}

function extractSongs(data) {
  // MusicAPI /api/search returns an object { songs: [...], albums, artists,
  // playlists, topQuery } — older upstreams returned a bare array. Accept both.
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.songs)) return data.songs;
  return [];
}

async function search(query) {
  try {
    // JioSaavn-only: MusicAPI merges Spotify + Gaana by default, but
    // /api/download 404s for sp:/ga: tracks (no downloadable stream),
    // so only JioSaavn results are playable in the bot.
    const res = await http.get("/api/search", { params: { query: query, source: "jiosaavn" } });
    markOk();
    return { ok: true, items: extractSongs(res.data) };
  } catch (err) {
    if (err && err.response && err.response.status === 404) {
      markOk();
      return { ok: true, items: [] };
    }
    markFailure(err);
    console.error("[musicbot] search failed", err.message);
    return { ok: false, items: [] };
  }
}

async function discover() {
  try {
    const res = await longHttp.get("/api/discover");
    markOk();
    const data = res.data || {};
    return {
      ok: true,
      trending: Array.isArray(data.trending_songs) ? data.trending_songs : [],
      newReleases: Array.isArray(data.new_releases) ? data.new_releases : [],
      topArtists: Array.isArray(data.top_artists) ? data.top_artists : []
    };
  } catch (err) {
    markFailure(err);
    console.error("[musicbot] discover failed", err.message);
    return { ok: false, trending: [], newReleases: [], topArtists: [] };
  }
}

async function recommendations(trackId) {
  try {
    const res = await longHttp.get("/api/recommendations/" + encodeURIComponent(trackId));
    markOk();
    const data = res.data;
    return { ok: true, items: Array.isArray(data) ? data : (data && Array.isArray(data.songs) ? data.songs : []) };
  } catch (err) {
    markFailure(err);
    console.error("[musicbot] recommendations failed", err.message);
    return { ok: false, items: [] };
  }
}

async function lyrics(artistName, title) {
  try {
    const res = await http.get("/api/lyrics", { params: { artist: artistName, title: title } });
    markOk();
    const data = res.data;
    if (data && typeof data.lyrics === "string" && data.lyrics.trim().length > 0) {
      return data.lyrics;
    }
    // MusicAPI /api/lyrics returns {success, synced: [{t, text}], plain} —
    // no `lyrics` field. Prefer the plain text, else join the synced lines.
    if (data && typeof data.plain === "string" && data.plain.trim().length > 0) {
      return data.plain;
    }
    if (data && Array.isArray(data.synced) && data.synced.length > 0) {
      const text = data.synced.map(function (line) {
        return line && line.text ? line.text : "";
      }).filter(Boolean).join("\n");
      if (text.trim().length > 0) {
        return text;
      }
    }
    return null;
  } catch (err) {
    markFailure(err);
    console.error("[musicbot] lyrics failed", err.message);
    return null;
  }
}

function buildDownloadUrl(songId) {
  return config.apiBase + "/api/download/" + encodeURIComponent(songId);
}

async function downloadAudioBuffer(songId) {
  try {
    const res = await axios.get(buildDownloadUrl(songId), {
      responseType: "arraybuffer",
      timeout: 60000,
      maxContentLength: config.maxAudioBytes,
      maxBodyLength: config.maxAudioBytes
    });
    const contentType = res.headers && res.headers["content-type"] ? res.headers["content-type"] : "audio/mpeg";
    const buffer = Buffer.isBuffer(res.data) ? res.data : Buffer.from(res.data);
    if (buffer.length === 0 || /json|html|text/i.test(contentType)) {
      markFailure(null);
      console.error("[musicbot] download returned a non-audio payload", contentType);
      return { ok: false, reason: "failed" };
    }
    markOk();
    return { ok: true, buffer: buffer, contentType: contentType };
  } catch (err) {
    markFailure(err);
    const tooLarge = typeof err.message === "string" && err.message.indexOf("maxContentLength") !== -1;
    console.error("[musicbot] download failed", err.message);
    return { ok: false, reason: tooLarge ? "too_large" : "failed" };
  }
}

module.exports = {
  search,
  discover,
  recommendations,
  lyrics,
  buildDownloadUrl,
  downloadAudioBuffer,
  getHealth
};
