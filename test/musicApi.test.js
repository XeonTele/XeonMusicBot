"use strict";

process.env.MUSIC_API_BASE = "https://api.example.test/";

const test = require("node:test");
const assert = require("node:assert/strict");
const stubs = require("./support/stubs");

const routes = [];
const axiosStub = stubs.createAxiosStub(routes);
stubs.installStubs({ axios: axiosStub.module });

const musicApi = require("../src/clients/musicApi");
const config = require("../src/config");

function setRoutes() {
  routes.length = 0;
  Array.prototype.push.apply(routes, arguments);
}

test("download URLs use the configured base and encode ids", function () {
  assert.equal(musicApi.buildDownloadUrl("42"), "https://api.example.test/api/download/42");
  assert.equal(musicApi.buildDownloadUrl("a/b"), "https://api.example.test/api/download/a%2Fb");
});

test("health starts unknown", function () {
  assert.equal(musicApi.getHealth().status, "unknown");
});

test("search returns the bare array as items", async function () {
  setRoutes({ match: function (u) { return u === "/api/search"; }, respond: async function () { return { data: [{ id: 1, name: "A" }] }; } });
  const result = await musicApi.search("a");
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
});

test("search reads the songs list from the MusicAPI object shape", async function () {
  setRoutes({ match: function (u) { return u === "/api/search"; }, respond: async function () { return { data: { songs: [{ id: 1, name: "A" }], albums: [], artists: [], playlists: [], topQuery: [] } }; } });
  const result = await musicApi.search("a");
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].name, "A");
});

test("discover returns trending, new releases and top artists", async function () {
  setRoutes({ match: function (u) { return u === "/api/discover"; }, respond: async function () { return { data: { trending_songs: [{ id: 1 }], new_releases: [{ id: 2 }], top_artists: [{ id: 3 }] } }; } });
  const result = await musicApi.discover();
  assert.equal(result.ok, true);
  assert.equal(result.trending.length, 1);
  assert.equal(result.newReleases.length, 1);
  assert.equal(result.topArtists.length, 1);
});

test("discover reports failure on network errors", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { throw new Error("socket hang up"); } });
  const result = await musicApi.discover();
  assert.equal(result.ok, false);
  assert.deepEqual(result.trending, []);
});

test("recommendations returns the array and the songs object shape", async function () {
  setRoutes({ match: function (u) { return u.indexOf("/api/recommendations/") === 0; }, respond: async function () { return { data: [{ id: 7, name: "B" }] }; } });
  const result = await musicApi.recommendations("1");
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  setRoutes({ match: function (u) { return u.indexOf("/api/recommendations/") === 0; }, respond: async function () { return { data: { songs: [{ id: 8 }] } }; } });
  const shaped = await musicApi.recommendations("1");
  assert.equal(shaped.items.length, 1);
  assert.equal(shaped.items[0].id, 8);
});

test("search treats a non-array body as no results", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: { message: "nothing" } }; } });
  const result = await musicApi.search("a");
  assert.deepEqual(result, { ok: true, items: [] });
});

test("search falls back to the single RabbitAPI result when the standard API has no results", async function () {
  setRoutes(
    {
      match: function (url) { return url === "/api/search"; },
      respond: async function () { throw stubs.httpError(404); }
    },
    {
      match: function (url) { return url === "/api/play"; },
      respond: async function (url, options) {
        assert.deepEqual(options.params, { q: "starboy" });
        return {
          data: {
            status: true,
            result: {
              title: "Starboy",
              videoId: "starboy-1",
              duration: "3:51",
              thumbnail: "https://rabbitapi.zone.id/media/cover.jpg",
              url: "https://rabbitapi.zone.id/media/starboy.mp3",
              author: { name: "The Weeknd" }
            }
          }
        };
      }
    }
  );
  const result = await musicApi.search("starboy");
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "starboy-1");
  assert.equal(result.items[0].name, "Starboy");
  assert.equal(result.items[0].artist, "The Weeknd");
  assert.equal(musicApi.buildDownloadUrl("starboy-1"), "https://rabbitapi.zone.id/media/starboy.mp3");
});

test("YouTube search returns selectable results and resolves the exact selected URL", async function () {
  setRoutes(
    {
      match: function (url) { return url === "/search/youtube"; },
      respond: async function (url, options) {
        assert.deepEqual(options.params, { q: "starboy", limit: 15 });
        return {
          data: {
            response: {
              result: [{
                title: "Starboy",
                videoId: "starboy_123",
                duration: "3:51",
                thumbnail: "https://rabbitapi.zone.id/media/cover.jpg",
                url: "https://www.youtube.com/watch?v=starboy_123",
                author: { name: "The Weeknd" }
              }]
            }
          }
        };
      }
    },
    {
      match: function (url) { return url === "/api/play"; },
      respond: async function (url, options) {
        assert.deepEqual(options.params, { q: "https://www.youtube.com/watch?v=starboy_123" });
        return { data: { status: true, result: { url: "https://rabbitapi.zone.id/media/starboy.mp3" } } };
      }
    },
    {
      match: function (url) { return url === "https://rabbitapi.zone.id/media/starboy.mp3"; },
      respond: async function () { return { data: Buffer.from("audio"), headers: { "content-type": "audio/mpeg" } }; }
    }
  );
  const result = await musicApi.searchYoutube("starboy");
  assert.equal(result.ok, true);
  assert.equal(result.items[0].id, "starboy_123");
  assert.equal(result.items[0].name, "Starboy");
  const downloaded = await musicApi.downloadAudioBuffer("starboy_123");
  assert.equal(downloaded.ok, true);
  assert.equal(downloaded.buffer.toString(), "audio");
});

test("download retries with a refreshed RabbitAPI URL after a 404", async function () {
  let playCalls = 0;
  let oldUrlCalls = 0;
  setRoutes(
    {
      match: function (url) { return url === "/api/search"; },
      respond: async function () { throw stubs.httpError(404); }
    },
    {
      match: function (url) { return url === "/search/youtube"; },
      respond: async function () {
        return {
          data: {
            response: {
              result: [{
                title: "Starboy",
                videoId: "starboy_123",
                duration: "3:51",
                thumbnail: "https://rabbitapi.zone.id/media/cover.jpg",
                url: "https://www.youtube.com/watch?v=starboy_123",
                author: { name: "The Weeknd" }
              }]
            }
          }
        };
      }
    },
    {
      match: function (url) { return url === "/api/play"; },
      respond: async function () {
        playCalls += 1;
        return {
          data: {
            status: true,
            result: {
              url: playCalls === 1
                ? "https://rabbitapi.zone.id/media/stale.mp3"
                : "https://rabbitapi.zone.id/media/fresh.mp3"
            }
          }
        };
      }
    },
    {
      match: function (url) { return url === "https://rabbitapi.zone.id/media/stale.mp3"; },
      respond: async function () {
        oldUrlCalls += 1;
        throw stubs.httpError(404);
      }
    },
    {
      match: function (url) { return url === "https://rabbitapi.zone.id/media/fresh.mp3"; },
      respond: async function () {
        return { data: Buffer.from("audio"), headers: { "content-type": "audio/mpeg" } };
      }
    }
  );

  const searched = await musicApi.searchYoutube("starboy");
  assert.equal(searched.items[0].id, "starboy_123");
  const downloaded = await musicApi.downloadAudioBuffer("starboy_123");
  assert.equal(downloaded.ok, true);
  assert.equal(downloaded.buffer.toString(), "audio");
  assert.equal(playCalls, 2);
  assert.equal(oldUrlCalls, 1);
});

test("search maps a 404 to an empty successful result", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { throw stubs.httpError(404); } });
  const result = await musicApi.search("zzzz");
  assert.deepEqual(result, { ok: true, items: [] });
});

test("search reports failure on network errors and health degrades", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { throw new Error("socket hang up"); } });
  const result = await musicApi.search("a");
  assert.deepEqual(result, { ok: false, items: [] });
  assert.equal(musicApi.getHealth().status, "degraded");
});

test("health recovers after a success", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: [] }; } });
  await musicApi.search("a");
  assert.equal(musicApi.getHealth().status, "ok");
});

test("lyrics returns text, and null for blank or failing responses", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: { lyrics: "la la" } }; } });
  assert.equal(await musicApi.lyrics("A", "B"), "la la");
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: { lyrics: "   " } }; } });
  assert.equal(await musicApi.lyrics("A", "B"), null);
  setRoutes({ match: function () { return true; }, respond: async function () { throw stubs.httpError(404); } });
  assert.equal(await musicApi.lyrics("A", "B"), null);
});

test("download returns the audio buffer and content type", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: Buffer.from("audio"), headers: { "content-type": "audio/mpeg" } }; } });
  const result = await musicApi.downloadAudioBuffer("1");
  assert.equal(result.ok, true);
  assert.equal(result.buffer.toString(), "audio");
  assert.equal(result.contentType, "audio/mpeg");
});

test("download rejects JSON, HTML and empty payloads that only look like audio", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: Buffer.from("{}"), headers: { "content-type": "application/json" } }; } });
  assert.deepEqual(await musicApi.downloadAudioBuffer("1"), { ok: false, reason: "failed" });
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: Buffer.from("<html>"), headers: { "content-type": "text/html; charset=utf-8" } }; } });
  assert.deepEqual(await musicApi.downloadAudioBuffer("1"), { ok: false, reason: "failed" });
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: Buffer.alloc(0), headers: { "content-type": "audio/mpeg" } }; } });
  assert.deepEqual(await musicApi.downloadAudioBuffer("1"), { ok: false, reason: "failed" });
});

test("download distinguishes oversized files from other failures", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { throw new Error("maxContentLength size of 20971520 exceeded"); } });
  assert.deepEqual(await musicApi.downloadAudioBuffer("1"), { ok: false, reason: "too_large" });
  setRoutes({ match: function () { return true; }, respond: async function () { throw new Error("timeout of 60000ms exceeded"); } });
  assert.deepEqual(await musicApi.downloadAudioBuffer("1"), { ok: false, reason: "failed" });
});

test("download enforces the configured size cap through axios options", async function () {
  setRoutes({ match: function () { return true; }, respond: async function () { return { data: Buffer.from("x"), headers: { "content-type": "audio/mpeg" } }; } });
  await musicApi.downloadAudioBuffer("9");
  const last = axiosStub.calls[axiosStub.calls.length - 1];
  assert.equal(last.options.maxContentLength, 20 * 1048576);
  assert.equal(last.options.responseType, "arraybuffer");
});

test("RabbitAPI search maps its single result and serves its same-host audio URL", async function () {
  const originalMode = config.musicApiMode;
  const originalBase = config.apiBase;
  config.musicApiMode = "rabbitapi";
  config.apiBase = "https://rabbitapi.zone.id";
  setRoutes(
    {
      match: function (url) { return url === "/api/play"; },
      respond: async function (url, options) {
        assert.deepEqual(options.params, { q: "udi udi" });
        return {
          data: {
            status: true,
            result: {
              title: "Udi Udi",
              videoId: "video-1",
              duration: "2:36",
              thumbnail: "https://rabbitapi.zone.id/media/cover.jpg",
              url: "https://rabbitapi.zone.id/media/song.mp3",
              author: { name: "Artist" }
            }
          }
        };
      }
    },
    {
      match: function (url) { return url === "https://rabbitapi.zone.id/media/song.mp3"; },
      respond: async function () { return { data: Buffer.from("audio"), headers: { "content-type": "audio/mpeg" } }; }
    }
  );
  try {
    const result = await musicApi.search("udi udi");
    assert.equal(result.ok, true);
    assert.deepEqual(result.items[0], {
      id: "video-1",
      name: "Udi Udi",
      artist: "Artist",
      duration: "2:36",
      thumbnail: "https://rabbitapi.zone.id/media/cover.jpg"
    });
    assert.equal(musicApi.buildDownloadUrl("video-1"), "https://rabbitapi.zone.id/media/song.mp3");
    const downloaded = await musicApi.downloadAudioBuffer("video-1");
    assert.equal(downloaded.ok, true);
    assert.equal(downloaded.buffer.toString(), "audio");
  } finally {
    config.musicApiMode = originalMode;
    config.apiBase = originalBase;
  }
});

test("RabbitAPI search rejects media URLs on another origin", async function () {
  const originalMode = config.musicApiMode;
  const originalBase = config.apiBase;
  config.musicApiMode = "rabbitapi";
  config.apiBase = "https://rabbitapi.zone.id";
  setRoutes({
    match: function (url) { return url === "/api/play"; },
    respond: async function () {
      return { data: { status: true, result: { videoId: "unsafe", title: "Track", url: "https://other.example/song.mp3" } } };
    }
  });
  try {
    const result = await musicApi.search("track");
    assert.deepEqual(result, { ok: true, items: [] });
  } finally {
    config.musicApiMode = originalMode;
    config.apiBase = originalBase;
  }
});
