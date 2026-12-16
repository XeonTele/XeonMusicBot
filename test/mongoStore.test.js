"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const mongoStore = require("../src/state/mongoStore");
const providerLinks = require("../src/lib/providerLinks");

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

// Minimal in-memory stand-in for a MongoDB collection.
function createFakeCollection() {
  const docs = new Map();
  return {
    updateOne: async function (filter, update, options) {
      const id = filter._id;
      let doc = docs.get(id);
      if (!doc) {
        if (!options || !options.upsert) {
          return { matchedCount: 0 };
        }
        doc = { _id: id };
        docs.set(id, doc);
      }
      const set = (update && update.$set) || {};
      Object.keys(set).forEach(function (key) {
        if (key.indexOf(".") === -1) {
          doc[key] = clone(set[key]);
          return;
        }
        const parts = key.split(".");
        let target = doc;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!target[parts[i]] || typeof target[parts[i]] !== "object") {
            target[parts[i]] = {};
          }
          target = target[parts[i]];
        }
        target[parts[parts.length - 1]] = clone(set[key]);
      });
      return { matchedCount: 1 };
    },
    findOne: async function (filter) {
      const doc = docs.get(filter._id);
      return doc ? clone(doc) : null;
    },
    find: function () {
      return {
        toArray: async function () {
          return Array.from(docs.values()).map(function (doc) { return clone(doc); });
        }
      };
    },
    deleteOne: async function (filter) {
      return { deletedCount: docs.delete(filter._id) ? 1 : 0 };
    }
  };
}

function createFakeDb() {
  const collections = new Map();
  return {
    collection: function (name) {
      if (!collections.has(name)) {
        collections.set(name, createFakeCollection());
      }
      return collections.get(name);
    }
  };
}

test.beforeEach(function () {
  mongoStore.reset();
});

test.afterEach(function () {
  mongoStore.reset();
});

test("disabled store is a no-op and never throws", async function () {
  assert.equal(mongoStore.isEnabled(), false);
  assert.equal(await mongoStore.saveQueue(1, { queue: [], loop: { mode: "off" } }), false);
  assert.equal(await mongoStore.loadQueue(1), null);
  assert.deepEqual(await mongoStore.loadAllQueues(), []);
  assert.equal(await mongoStore.deleteQueue(1), false);
  assert.equal(await mongoStore.savePlaylists(1, []), false);
  assert.deepEqual(await mongoStore.getPlaylists(1), []);
  assert.deepEqual(await mongoStore.loadAllPlaylists(), []);
});

test("init without MONGODB_URI stays disabled", async function () {
  if (process.env.MONGODB_URI) {
    return;
  }
  assert.equal(await mongoStore.init(), false);
  assert.equal(mongoStore.isEnabled(), false);
});

test("queues round trip with loop state, including remaining 0", async function () {
  mongoStore.setTestDb(createFakeDb());
  assert.equal(mongoStore.isEnabled(), true);

  const queue = [{ id: "a", name: "Song A", artist: "X", duration: "3:00", thumbnail: null }];
  assert.equal(await mongoStore.saveQueue(7, {
    queue: queue,
    loop: { mode: "track", remaining: 0, cycle: [] }
  }), true);
  const loaded = await mongoStore.loadQueue(7);
  assert.equal(loaded._id, "7");
  assert.deepEqual(loaded.queue, queue);
  assert.equal(loaded.loop.mode, "track");
  assert.equal(loaded.loop.remaining, 0);

  await mongoStore.saveQueue(8, { queue: [], loop: { mode: "queue", remaining: 1, cycle: queue } });
  const all = await mongoStore.loadAllQueues();
  assert.equal(all.length, 2);
  assert.deepEqual(all.map(function (doc) { return doc._id; }).sort(), ["7", "8"]);

  assert.equal(await mongoStore.deleteQueue(7), true);
  assert.equal(await mongoStore.loadQueue(7), null);
  assert.equal((await mongoStore.loadAllQueues()).length, 1);
});

test("playlists round trip per user", async function () {
  mongoStore.setTestDb(createFakeDb());
  const playlists = [{ name: "Mix", items: [{ id: "a", name: "Song A" }] }];
  assert.equal(await mongoStore.savePlaylists(5, playlists), true);
  assert.deepEqual(await mongoStore.getPlaylists(5), playlists);
  assert.deepEqual(await mongoStore.getPlaylists(6), []);
  assert.equal((await mongoStore.loadAllPlaylists()).length, 1);
  assert.equal((await mongoStore.loadAllPlaylists())[0]._id, "5");
});

test("sessions persist hook saves on change and restores on startup", async function () {
  const sessions = require("../src/state/sessions");
  mongoStore.setTestDb(createFakeDb());
  sessions.clearAll();
  sessions.setPersistHook(function (chatId, kind) {
    if (kind === "remove") {
      return mongoStore.deleteQueue(chatId);
    }
    return mongoStore.saveQueue(chatId, {
      queue: sessions.getQueue(chatId),
      loop: sessions.getLoopState(chatId)
    });
  });
  try {
    sessions.queueTrack(42, { id: "a", name: "Song A", artist: "X" });
    sessions.queueTrack(42, { id: "b", name: "Song B", artist: "X" });
    sessions.setLoopMode(42, "track", 2);
    await new Promise(function (resolve) { setTimeout(resolve, 20); });
    const saved = await mongoStore.loadQueue(42);
    assert.equal(saved.queue.length, 2);
    assert.equal(saved.loop.mode, "track");
    assert.equal(saved.loop.remaining, 1);

    // Simulate a restart: drop memory, restore from Mongo.
    sessions.clearAll();
    const all = await mongoStore.loadAllQueues();
    all.forEach(function (doc) {
      const chatId = /^-?\d+$/.test(String(doc._id)) ? parseInt(doc._id, 10) : doc._id;
      sessions.restoreQueue(chatId, doc.queue, doc.loop);
    });
    assert.deepEqual(sessions.getQueue(42).map(function (entry) { return entry.id; }), ["a", "b"]);
    assert.deepEqual(sessions.getLoop(42), { mode: "track", remaining: 2 });
  } finally {
    sessions.setPersistHook(null);
    sessions.clearAll();
  }
});

test("a failing collection fails open", async function () {
  const failing = {
    collection: function () {
      return {
        updateOne: async function () { throw new Error("boom"); },
        findOne: async function () { throw new Error("boom"); },
        find: function () { return { toArray: async function () { throw new Error("boom"); } }; },
        deleteOne: async function () { throw new Error("boom"); }
      };
    }
  };
  mongoStore.setTestDb(failing);
  assert.equal(await mongoStore.saveQueue(1, { queue: [] }), false);
  assert.equal(await mongoStore.loadQueue(1), null);
  assert.deepEqual(await mongoStore.loadAllQueues(), []);
  assert.equal(await mongoStore.deleteQueue(1), false);
  assert.deepEqual(await mongoStore.getPlaylists(1), []);
});

test("provider links are detected, plain names and other hosts are not", function () {
  const detect = providerLinks.detectProviderLink;
  assert.equal(detect("https://music.apple.com/us/album/shape-of-you/123"), "Apple Music");
  assert.equal(detect("https://open.spotify.com/track/abc123"), "Spotify");
  assert.equal(detect("spotify:track:abc123"), "Spotify");
  assert.equal(detect("https://soundcloud.com/artist/song"), "SoundCloud");
  assert.equal(detect("https://on.soundcloud.com/xyz"), "SoundCloud");
  assert.equal(detect("shape of you"), null);
  assert.equal(detect("https://www.youtube.com/watch?v=abc"), null);
  assert.equal(detect(""), null);
  assert.equal(detect(null), null);
});
