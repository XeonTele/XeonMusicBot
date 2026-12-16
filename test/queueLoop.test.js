"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const sessions = require("../src/state/sessions");
const queueCommands = require("../src/handlers/commands/queue");
const createMockBot = require("./support/mockBot");

function track(id) {
  return { id: String(id), name: "Song " + id, artist: "Artist" };
}

function ids(list) {
  return list.map(function (entry) { return entry.id; }).sort();
}

test.beforeEach(function () {
  sessions.clearAll();
});

test("shuffle keeps every track and returns them in a new order-agnostic set", function () {
  const chatId = 1;
  sessions.queueTrack(chatId, track("a"));
  sessions.queueTrack(chatId, track("b"));
  sessions.queueTrack(chatId, track("c"));
  sessions.queueTrack(chatId, track("d"));
  sessions.queueTrack(chatId, track("e"));
  const shuffled = sessions.shuffleQueue(chatId);
  assert.equal(shuffled.length, 5);
  assert.deepEqual(ids(shuffled), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(ids(sessions.getQueue(chatId)), ["a", "b", "c", "d", "e"]);
});

test("shuffle of an empty queue is a no-op", function () {
  assert.deepEqual(sessions.shuffleQueue(2), []);
});

test("loop track repeats without a count until changed", function () {
  const chatId = 3;
  const loop = sessions.setLoopMode(chatId, "track", null);
  assert.deepEqual(loop, { mode: "track", remaining: null });
  assert.equal(sessions.consumeLoopReplay(chatId), true);
  assert.equal(sessions.consumeLoopReplay(chatId), true);
  assert.equal(sessions.consumeLoopReplay(chatId), true);
  assert.equal(sessions.getLoop(chatId).mode, "track");
});

test("loop track with a count replays exactly that many times in total", function () {
  const chatId = 4;
  const loop = sessions.setLoopMode(chatId, "track", 3);
  assert.deepEqual(loop, { mode: "track", remaining: 3 });
  assert.equal(sessions.consumeLoopReplay(chatId), true);
  assert.equal(sessions.getLoop(chatId).remaining, 2);
  assert.equal(sessions.consumeLoopReplay(chatId), true);
  assert.equal(sessions.getLoop(chatId).remaining, 1);
  assert.equal(sessions.consumeLoopReplay(chatId), false);
  assert.equal(sessions.getLoop(chatId).mode, "off");
});

test("loop track with count 1 never replays", function () {
  const chatId = 5;
  sessions.setLoopMode(chatId, "track", 1);
  assert.equal(sessions.consumeLoopReplay(chatId), false);
  assert.equal(sessions.getLoop(chatId).mode, "off");
});

test("loop queue with a count replays exactly that many passes", function () {
  const chatId = 6;
  sessions.queueTrack(chatId, track("a"));
  sessions.queueTrack(chatId, track("b"));
  sessions.setLoopMode(chatId, "queue", 2);

  const played = [];
  for (let i = 0; i < 10; i++) {
    let next = sessions.shiftQueue(chatId);
    if (!next) {
      if (!sessions.refillLoopQueue(chatId)) {
        break;
      }
      next = sessions.shiftQueue(chatId);
    }
    if (!next) {
      break;
    }
    played.push(next.id);
  }
  assert.deepEqual(played, ["a", "b", "a", "b"]);
  assert.equal(sessions.getLoop(chatId).mode, "off");
  assert.deepEqual(sessions.getQueue(chatId), []);
});

test("loop queue without a count refills forever", function () {
  const chatId = 7;
  sessions.queueTrack(chatId, track("a"));
  sessions.setLoopMode(chatId, "queue", null);
  sessions.shiftQueue(chatId);
  assert.equal(sessions.refillLoopQueue(chatId), true);
  assert.deepEqual(ids(sessions.getQueue(chatId)), ["a"]);
  sessions.shiftQueue(chatId);
  assert.equal(sessions.refillLoopQueue(chatId), true);
  assert.equal(sessions.getLoop(chatId).mode, "queue");
});

test("loop queue snapshots the track playing when it is set", function () {
  const chatId = 8;
  sessions.lock(chatId);
  sessions.setLastTrack(chatId, track("now"));
  sessions.queueTrack(chatId, track("a"));
  sessions.queueTrack(chatId, track("b"));
  sessions.setLoopMode(chatId, "queue", null);
  assert.deepEqual(sessions.getLoopState(chatId).cycle.map(function (entry) { return entry.id; }), ["now", "a", "b"]);
  sessions.unlock(chatId);
});

test("loop queue with an empty snapshot turns itself off", function () {
  const chatId = 9;
  sessions.setLoopMode(chatId, "queue", null);
  assert.equal(sessions.refillLoopQueue(chatId), false);
  assert.equal(sessions.getLoop(chatId).mode, "off");
});

test("loop state survives a restore round trip", function () {
  const chatId = 10;
  sessions.queueTrack(chatId, track("a"));
  sessions.queueTrack(chatId, track("b"));
  sessions.setLoopMode(chatId, "track", 3);
  const state = { queue: sessions.getQueue(chatId), loop: sessions.getLoopState(chatId) };
  sessions.clearAll();
  sessions.restoreQueue(chatId, state.queue, state.loop);
  assert.deepEqual(ids(sessions.getQueue(chatId)), ["a", "b"]);
  assert.deepEqual(sessions.getLoop(chatId), { mode: "track", remaining: 3 });
  assert.equal(sessions.consumeLoopReplay(chatId), true);
});

test("setLoopMode rejects unknown modes", function () {
  const chatId = 11;
  assert.deepEqual(sessions.setLoopMode(chatId, "bogus", null), { mode: "off", remaining: null });
});

test("parseLoopArgs accepts status, modes, counts and bare counts", function () {
  const parse = queueCommands.parseLoopArgs;
  assert.deepEqual(parse(""), { ok: true, status: true });
  assert.deepEqual(parse("off"), { ok: true, mode: "off", count: null });
  assert.deepEqual(parse("track"), { ok: true, mode: "track", count: null });
  assert.deepEqual(parse("queue 3"), { ok: true, mode: "queue", count: 3 });
  assert.deepEqual(parse("TRACK 2"), { ok: true, mode: "track", count: 2 });
  assert.deepEqual(parse("2"), { ok: true, mode: "current", count: 2 });
  assert.equal(parse("bogus").ok, false);
  assert.equal(parse("track 0").ok, false);
  assert.equal(parse("track x").ok, false);
  assert.equal(parse("off 2").ok, false);
  assert.equal(parse("track 2 3").ok, false);
});

test("handleShuffle reports empty and shuffled queues", async function () {
  const bot = createMockBot();
  await queueCommands.handleShuffle(bot, { chat: { id: 20 } });
  assert.match(bot.named("sendMessage")[0].args[1], /Nothing to shuffle/);

  sessions.queueTrack(21, track("a"));
  sessions.queueTrack(21, track("b"));
  sessions.queueTrack(21, track("c"));
  await queueCommands.handleShuffle(bot, { chat: { id: 21 } });
  const text = bot.named("sendMessage")[1].args[1];
  assert.match(text, /Shuffled 3 tracks/);
  assert.deepEqual(ids(sessions.getQueue(21)), ["a", "b", "c"]);
});

test("handleLoop reports status, sets modes and rejects bad input", async function () {
  const bot = createMockBot();
  await queueCommands.handleLoop(bot, { chat: { id: 30 } }, "");
  assert.match(bot.named("sendMessage")[0].args[1], /Loop is off/);

  await queueCommands.handleLoop(bot, { chat: { id: 30 } }, "track 2");
  assert.match(bot.named("sendMessage")[1].args[1], /Looping the current track — 2 times/);
  assert.deepEqual(sessions.getLoop(30), { mode: "track", remaining: 2 });

  await queueCommands.handleLoop(bot, { chat: { id: 30 } }, "bogus");
  assert.match(bot.named("sendMessage")[2].args[1], /Use it like this/);

  await queueCommands.handleLoop(bot, { chat: { id: 30 } }, "off");
  assert.match(bot.named("sendMessage")[3].args[1], /Loop off/);
  assert.equal(sessions.getLoop(30).mode, "off");
});

test("handleLoop with a bare count applies to the current mode", async function () {
  const bot = createMockBot();
  sessions.setLoopMode(31, "queue", null);
  await queueCommands.handleLoop(bot, { chat: { id: 31 } }, "2");
  assert.match(bot.named("sendMessage")[0].args[1], /Looping the whole queue — 2 times/);
  assert.deepEqual(sessions.getLoop(31), { mode: "queue", remaining: 2 });
});

test("handleStop clears the queue and the loop", async function () {
  const bot = createMockBot();
  sessions.queueTrack(32, track("a"));
  sessions.setLoopMode(32, "track", null);
  await queueCommands.handleStop(bot, { chat: { id: 32 } });
  assert.deepEqual(sessions.getQueue(32), []);
  assert.equal(sessions.getLoop(32).mode, "off");
  assert.match(bot.named("sendMessage")[0].args[1], /Queue cleared/);
});
