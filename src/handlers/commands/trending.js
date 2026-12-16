"use strict";

const constants = require("../../constants");
const messages = require("../../copy/messages");
const musicApi = require("../../clients/musicApi");
const listing = require("../../services/listing");

async function handleTrending(bot, msg) {
  const chatId = msg.chat.id;
  try {
    const result = await musicApi.discover();
    if (!result.ok || result.trending.length === 0) {
      await bot.sendMessage(chatId, messages.serviceUnavailable());
      return;
    }
    await listing.presentList(bot, chatId, result.trending, { kind: constants.LIST_KIND.TRENDING });
  } catch (err) {
    console.error("[musicbot] handleTrending failed", err.message);
    try { await bot.sendMessage(chatId, messages.genericError()); } catch (_) {}
  }
}

module.exports = { handleTrending };
