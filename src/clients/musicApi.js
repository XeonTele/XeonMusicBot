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

const rabbitHttp = axios.create({
  baseURL: config.rabbitApiBase,
  timeout: 30000
});

const health = { lastOkAt: 0, lastErrorAt: 0, lastOutcome: null };
const playUrls = new Map();
const playQueries = new Map();
const PLAY_URL_MAX_ENTRIES = 500;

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

function validatePlayUrl(raw, baseUrl) {
  if (typeof raw !== "string" || raw.length === 0) {
    return null;
  }
  try {
    const url = new URL(raw);
    const apiOrigin = new URL(baseUrl || config.apiBase);
    if (url.protocol !== "https:" || url.origin !== apiOrigin.origin || url.username || url.password) {
      return null;
    }
    return url.toString();
  } catch (err) {
    return null;
  }
}

function rememberPlayUrl(id, url) {
  playUrls.delete(id);
  playUrls.set(id, url);
  while (playUrls.size > PLAY_URL_MAX_ENTRIES) {
    playUrls.delete(playUrls.keys().next().value);
  }
}

function rememberPlayQuery(id, query) {
  playQueries.delete(id);
  playQueries.set(id, query);
  while (playQueries.size > PLAY_URL_MAX_ENTRIES) {
    playQueries.delete(playQueries.keys().next().value);
  }
}

function rememberYoutubeQuery(id, url) {
  playUrls.delete(id);
  rememberPlayQuery(id, { kind: "youtube", query: url, baseUrl: config.rabbitApiBase });
}

function getPlayUrl(id) {
  const key = String(id);
  const url = playUrls.get(key);
  if (!url) {
    return null;
  }
  playUrls.delete(key);
  playUrls.set(key, url);
  return url;
}

function extractSongs(data) {
  // MusicAPI /api/search returns an object { songs: [...], albums, artists,
  // playlists, topQuery } — older upstreams returned a bare array. Accept both.
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.songs)) return data.songs;
  return [];
}

function extractYoutubeResults(data) {
  if (data && data.response && Array.isArray(data.response.result)) {
    return data.response.result;
  }
  if (data && Array.isArray(data.result)) {
    return data.result;
  }
  return [];
}

async function searchRabbitYoutube(query) {
  let res;
  try {
    res = await rabbitHttp.get("/search/youtube", { params: { q: query, limit: 15 } });
  } catch (err) {
    if (err && err.response && err.response.status === 404) {
      return { ok: true, items: [] };
    }
    throw err;
  }
  const items = extractYoutubeResults(res.data).map(function (item) {
    if (!item || typeof item !== "object" || item.videoId === null || item.videoId === undefined) {
      return null;
    }
    const id = String(item.videoId).trim();
    const name = typeof item.title === "string" ? item.title.trim() : "";
    if (!id || !name || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) {
      return null;
    }
    rememberYoutubeQuery(id, "https://www.youtube.com/watch?v=" + encodeURIComponent(id));
    return {
      id: id,
      name: name,
      artist: item.author && typeof item.author.name === "string" ? item.author.name : "",
      duration: item.duration,
      thumbnail: item.thumbnail
    };
  }).filter(Boolean);
  return { ok: true, items: items };
}

async function searchRabbitApi(query, httpClient, baseUrl) {
  let res;
  try {
    res = await httpClient.get("/api/play", { params: { q: query } });
  } catch (err) {
    if (err && err.response && err.response.status === 404) {
      return { ok: true, items: [] };
    }
    throw err;
  }
  const data = res.data || {};
  const result = data.status === true && data.result && typeof data.result === "object" ? data.result : null;
  if (!result) {
    if (data.status === true) {
      console.error("[musicbot] RabbitAPI response is missing its result object");
    }
    return { ok: true, items: [] };
  }
  const id = result.videoId === null || result.videoId === undefined ? "" : String(result.videoId).trim();
  const name = typeof result.title === "string" ? result.title.trim() : "";
  const url = validatePlayUrl(result.url, baseUrl);
  if (!id || !name || !url) {
    console.error("[musicbot] RabbitAPI result is missing a usable videoId, title, or same-host HTTPS audio URL");
    return { ok: true, items: [] };
  }
  rememberPlayUrl(id, url);
  rememberPlayQuery(id, { kind: "search", query: query, baseUrl: baseUrl });
  return {
    ok: true,
    items: [{
      id: id,
      name: name,
      artist: result.author && typeof result.author.name === "string" ? result.author.name : "",
      duration: result.duration,
      thumbnail: result.thumbnail
    }]
  };
}

async function resolveRabbitAudio(query, baseUrl) {
  const res = await rabbitHttp.get("/api/play", { params: { q: query } });
  const result = res.data && res.data.status === true && res.data.result && typeof res.data.result === "object"
    ? res.data.result
    : null;
  const url = result ? validatePlayUrl(result.url, baseUrl) : null;
  if (!url) {
    throw new Error("RabbitAPI did not return a usable audio URL");
  }
  return url;
}

async function search(query) {
  try {
    if (config.musicApiMode === "rabbitapi") {
      const result = await searchRabbitApi(query, http, config.apiBase);
      markOk();
      return result;
    }
    // JioSaavn-only: MusicAPI merges Spotify + Gaana by default, but
    // /api/download 404s for sp:/ga: tracks (no downloadable stream),
    // so only JioSaavn results are playable in the bot.
    const res = await http.get("/api/search", { params: { query: query, source: "jiosaavn" } });
    const primaryItems = extractSongs(res.data);
    if (primaryItems.length > 0) {
      markOk();
      return { ok: true, items: primaryItems };
    }
    const fallback = await searchRabbitApi(query, rabbitHttp, config.rabbitApiBase);
    markOk();
    return fallback;
  } catch (err) {
    try {
      const fallback = await searchRabbitApi(query, rabbitHttp, config.rabbitApiBase);
      if (fallback.items.length === 0 &&
          !(err && err.response && err.response.status === 404)) {
        markFailure(err);
        console.error("[musicbot] search failed", err.message);
        return { ok: false, items: [] };
      }
      markOk();
      return fallback;
    } catch (fallbackErr) {
      markFailure(fallbackErr);
      console.error("[musicbot] search failed", fallbackErr.message);
      return { ok: false, items: [] };
    }
  }
}

async function searchYoutube(query) {
  try {
    const result = await searchRabbitYoutube(query);
    markOk();
    return result;
  } catch (err) {
    markFailure(err);
    console.error("[musicbot] YouTube search failed", err.message);
    return { ok: false, items: [] };
  }
}

async function discover() {
  if (config.musicApiMode === "rabbitapi") {
    return { ok: true, trending: [], newReleases: [], topArtists: [] };
  }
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
  if (config.musicApiMode === "rabbitapi") {
    return { ok: true, items: [] };
  }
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
  if (config.musicApiMode === "rabbitapi") {
    return null;
  }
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
  const cachedUrl = getPlayUrl(songId);
  if (cachedUrl) {
    return cachedUrl;
  }
  if (config.musicApiMode === "rabbitapi") {
    return "";
  }
  return config.apiBase + "/api/download/" + encodeURIComponent(songId);
}

async function downloadAudioBuffer(songId) {
  try {
    const queryInfo = playQueries.get(String(songId));
    if (queryInfo && queryInfo.kind === "youtube" && !playUrls.has(String(songId))) {
      rememberPlayUrl(String(songId), await resolveRabbitAudio(queryInfo.query, queryInfo.baseUrl));
    }
    let url = buildDownloadUrl(songId);
    if (!url) {
      console.error("[musicbot] RabbitAPI audio URL is not cached; search for the track again");
      return { ok: false, reason: "failed" };
    }
    let res;
    try {
      res = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 60000,
        maxContentLength: config.maxAudioBytes,
        maxBodyLength: config.maxAudioBytes
      });
    } catch (err) {
      const is404 = err && err.response && err.response.status === 404;
      if (!is404 || !queryInfo) {
        throw err;
      }
      if (queryInfo.kind === "youtube") {
        url = await resolveRabbitAudio(queryInfo.query, queryInfo.baseUrl);
        rememberPlayUrl(String(songId), url);
      } else {
        const baseUrl = queryInfo.baseUrl || config.apiBase;
        const httpClient = config.musicApiMode === "rabbitapi" ? http : rabbitHttp;
        const refreshed = await searchRabbitApi(queryInfo.query, httpClient, baseUrl);
        url = refreshed.items.length > 0 ? getPlayUrl(String(songId)) : "";
      }
      if (!url) {
        throw err;
      }
      res = await axios.get(url, {
        responseType: "arraybuffer",
        timeout: 60000,
        maxContentLength: config.maxAudioBytes,
        maxBodyLength: config.maxAudioBytes
      });
    }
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
  searchYoutube,
  discover,
  recommendations,
  lyrics,
  buildDownloadUrl,
  downloadAudioBuffer,
  getHealth
};
