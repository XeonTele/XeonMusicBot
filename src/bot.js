"use strict";

const TelegramBot = require("node-telegram-bot-api");
const config = require("./config");
const commands = require("./handlers/commands");
const callbacks = require("./handlers/callbacks");
const plainText = require("./handlers/plainText");
const inline = require("./handlers/inline");
const users = require("./state/users");
const groupChats = require("./state/groupChats");

function guard(handler) {
  return function () {
    const args = arguments;
    Promise.resolve()
      .then(function () {
        return handler.apply(null, args);
      })
      .catch(function (err) {
        console.error("[musicbot] handler crashed", err.message);
      });
  };
}

function queryFrom(match) {
  return match && match[1] ? match[1].trim() : "";
}

function createBot() {
  const bot = new TelegramBot(config.botToken, { webHook: false });

  bot.onText(/^\/start(?:@\S+)?(?:\s|$)/, guard(function (msg) {
    return commands.handleStart(bot, msg);
  }));

  bot.onText(/^\/help(?:@\S+)?(?:\s|$)/, guard(function (msg) {
    return commands.handleHelp(bot, msg);
  }));

  bot.onText(/^\/play(?:@\S+)?(?:\s+([\s\S]+))?$/, guard(function (msg, match) {
    return commands.handlePlay(bot, msg, queryFrom(match));
  }));

  bot.onText(/^\/search(?:@\S+)?(?:\s+([\s\S]+))?$/, guard(function (msg, match) {
    return commands.handleSearch(bot, msg, queryFrom(match));
  }));

  bot.onText(/^\/recent(?:@\S+)?\s*$/, guard(function (msg) {
    return commands.handleRecent(bot, msg);
  }));

  bot.onText(/^\/trending(?:@\S+)?\s*$/, guard(function (msg) {
    return commands.handleTrending(bot, msg);
  }));

  bot.onText(/^\/(queue|skip|next|stop|ping)(?:@\S+)?\s*$/, guard(function (msg, match) {
    const cmd = match[1];
    if (cmd === "queue") return commands.handleQueue(bot, msg);
    if (cmd === "skip" || cmd === "next") return commands.handleSkip(bot, msg);
    if (cmd === "stop") return commands.handleStop(bot, msg);
    return commands.handlePing(bot, msg);
  }));

  bot.onText(/^\/shuffle(?:@\S+)?\s*$/, guard(function (msg) {
    return commands.handleShuffle(bot, msg);
  }));

  bot.onText(/^\/loop(?:@\S+)?(?:\s+([\s\S]+))?$/, guard(function (msg, match) {
    return commands.handleLoop(bot, msg, queryFrom(match));
  }));

  bot.onText(/^\/lyrics(?:@\S+)?(?:\s+([\s\S]+))?$/, guard(function (msg, match) {
    return commands.handleLyrics(bot, msg, queryFrom(match));
  }));

  bot.onText(/^\/app(?:@\S+)?(?:\s|$)/, guard(function (msg) {
    return commands.handleApp(bot, msg);
  }));

  bot.onText(/^\/broadcast(?:@\S+)?(?:\s+([\s\S]+))?$/, guard(function (msg, match) {
    return commands.handleBroadcast(bot, msg, queryFrom(match));
  }));

  bot.onText(/^\/stats(?:@\S+)?\s*$/, guard(function (msg) {
    return commands.handleStats(bot, msg);
  }));

  bot.onText(/^\/backup(?:@\S+)?\s*$/, guard(function (msg) {
    return commands.handleBackup(bot, msg);
  }));

  bot.on("document", guard(function (msg) {
    return commands.handleRestoreDocument(bot, msg);
  }));

  bot.on("message", guard(function (msg) {
    if (msg.chat && (msg.chat.type === "group" || msg.chat.type === "supergroup")) {
      groupChats.record(msg.chat, msg.from && msg.from.id);
    } else if (msg.chat && msg.chat.type === "private") {
      users.touch(msg.from);
    }
  }));

  bot.on("my_chat_member", guard(function (update) {
    if (!update || !update.chat || !update.new_chat_member) {
      return;
    }
    if (update.chat.type === "group" || update.chat.type === "supergroup") {
      if (update.new_chat_member.status === "kicked" || update.new_chat_member.status === "left") {
        groupChats.remove(update.chat.id);
      } else {
        groupChats.record(update.chat, update.from && update.from.id);
      }
      return;
    }
    if (update.chat.type !== "private") {
      return;
    }
    if (update.new_chat_member.status === "kicked") {
      users.markBlocked(update.chat.id);
    } else if (update.new_chat_member.status === "member") {
      users.touch(update.from);
    }
  }));

  bot.on("message", guard(function (msg) {
    if (typeof msg.text !== "string" || msg.text.indexOf("/") === 0) {
      return undefined;
    }
    return plainText.handlePlainMessage(bot, msg);
  }));

  bot.on("callback_query", guard(function (query) {
    if (query.message && query.message.chat && query.message.chat.type === "private") {
      users.touch(query.from);
    }
    return callbacks.handleCallbackQuery(bot, query);
  }));

  bot.on("inline_query", guard(function (query) {
    return inline.handleInlineQuery(bot, query);
  }));

  bot.on("webhook_error", function (err) {
    console.error("[musicbot] webhook_error", err.message);
  });

  return bot;
}

module.exports = createBot;
