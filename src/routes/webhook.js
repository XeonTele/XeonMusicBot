"use strict";

const crypto = require("crypto");
const express = require("express");
const config = require("../config");

function createWebhookRouter(bot) {
  const router = express.Router();

  router.post("/" + config.webhookSecret, function (req, res) {
    // Telegram echoes the secret_token given to setWebHook in this header.
    // Verify it (timing-safe) so a leaked/guessed path alone is not enough
    // to inject forged updates.
    const header = req.get("x-telegram-bot-api-secret-token") || "";
    const expected = Buffer.from(config.webhookSecret);
    const given = Buffer.from(header);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      res.sendStatus(401);
      return;
    }
    try {
      bot.processUpdate(req.body);
      res.sendStatus(200);
    } catch (err) {
      console.error("[musicbot] webhook processing failed", err.message);
      res.sendStatus(200);
    }
  });

  return router;
}

module.exports = createWebhookRouter;
