"use strict";

const fs = require("fs");
const path = require("path");

const MAX_GROUPS = 100;
const MAX_USERS_PER_GROUP = 100;
let filePath = null;
let saveTimer = null;
const groups = new Map();

function isGroupId(id) {
  return (typeof id === "number" && Number.isSafeInteger(id) && id < 0) ||
    (typeof id === "string" && /^-\d{3,20}$/.test(id));
}

function normalizeGroup(raw) {
  if (!raw || typeof raw !== "object" || !isGroupId(raw.id) ||
      (raw.type !== "group" && raw.type !== "supergroup")) {
    return null;
  }
  const id = String(raw.id);
  return {
    id: id,
    title: typeof raw.title === "string" ? raw.title.trim().slice(0, 128) : "",
    type: raw.type,
    username: typeof raw.username === "string" ? raw.username.slice(0, 64) : "",
    users: Array.isArray(raw.users) ? raw.users.filter(function (userId) {
      return Number.isSafeInteger(userId) && userId > 0;
    }).slice(-MAX_USERS_PER_GROUP) : [],
    lastSeen: Number.isFinite(raw.lastSeen) ? raw.lastSeen : Date.now()
  };
}

function flush() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!filePath) {
    return false;
  }
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = filePath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(Array.from(groups.values())));
    fs.renameSync(tmp, filePath);
    return true;
  } catch (err) {
    console.error("[musicbot] could not save known groups", err.message);
    return false;
  }
}

function scheduleSave() {
  if (!filePath || saveTimer) {
    return;
  }
  saveTimer = setTimeout(flush, 3000);
  if (typeof saveTimer.unref === "function") {
    saveTimer.unref();
  }
}

function init(file) {
  filePath = file || null;
  groups.clear();
  if (!filePath || !fs.existsSync(filePath)) {
    return;
  }
  try {
    const loaded = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(loaded)) {
      throw new Error("known group data must be an array");
    }
    loaded.slice(-MAX_GROUPS).forEach(function (raw) {
      const group = normalizeGroup(raw);
      if (group) {
        groups.set(group.id, group);
      }
    });
  } catch (err) {
    console.error("[musicbot] could not read known groups, starting empty", err.message);
    groups.clear();
  }
}

function record(chat, userId) {
  if (!chat || (chat.type !== "group" && chat.type !== "supergroup") || !isGroupId(chat.id)) {
    return null;
  }
  const id = String(chat.id);
  const group = normalizeGroup(Object.assign({}, groups.get(id) || {}, chat, {
    users: groups.has(id) ? groups.get(id).users.slice() : [],
    lastSeen: Date.now()
  }));
  if (!group) {
    return null;
  }
  if (Number.isSafeInteger(userId) && userId > 0 && group.users.indexOf(userId) === -1) {
    group.users.push(userId);
    if (group.users.length > MAX_USERS_PER_GROUP) {
      group.users.shift();
    }
  }
  groups.delete(id);
  groups.set(id, group);
  while (groups.size > MAX_GROUPS) {
    groups.delete(groups.keys().next().value);
  }
  scheduleSave();
  return Object.assign({}, group, { users: group.users.slice() });
}

function remove(chatId) {
  const removed = groups.delete(String(chatId));
  if (removed) {
    scheduleSave();
  }
  return removed;
}

function listForUser(userId) {
  return Array.from(groups.values()).filter(function (group) {
    return group.users.indexOf(userId) !== -1;
  }).sort(function (a, b) {
    return b.lastSeen - a.lastSeen;
  }).map(function (group) {
    return { id: group.id, title: group.title, type: group.type, username: group.username };
  });
}

module.exports = {
  init,
  record,
  remove,
  listForUser,
  flush
};
