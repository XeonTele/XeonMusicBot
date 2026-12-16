"use strict";

const general = require("./general");
const play = require("./play");
const search = require("./search");
const recent = require("./recent");
const lyrics = require("./lyrics");
const trending = require("./trending");
const queue = require("./queue");
const admin = require("./admin");

module.exports = {
  handleStart: general.handleStart,
  handleHelp: general.handleHelp,
  handleApp: general.handleApp,
  handlePlay: play.handlePlay,
  handleSearch: search.handleSearch,
  handleRecent: recent.handleRecent,
  handleLyrics: lyrics.handleLyrics,
  handleTrending: trending.handleTrending,
  handleQueue: queue.handleQueue,
  handleShuffle: queue.handleShuffle,
  handleLoop: queue.handleLoop,
  handleSkip: queue.handleSkip,
  handleStop: queue.handleStop,
  handlePing: queue.handlePing,
  handleBroadcast: admin.handleBroadcast,
  handleStats: admin.handleStats,
  handleBackup: admin.handleBackup,
  handleRestoreDocument: admin.handleRestoreDocument
};
