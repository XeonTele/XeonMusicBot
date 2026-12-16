<!-- ==================== HEADER ==================== -->

<p align="center">
  <img src="docs/banner.png" alt="MusifyBot banner" width="640">
</p>

<h1 align="center">MusifyBot</h1>

<p align="center">
  <strong>Type a song name and get the track back.</strong>
</p>

<p align="center">
  A webhook-based Telegram bot with a Mini App. Instant play, pick-list search, recent history, inline mode, lyrics, trending, and a library — served by one Express process, with optional MongoDB persistence for queues and playlists.
</p>

<p align="center">
  <a href="https://github.com/raihan-rifat07/MusifyBot">
    <img src="https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github" alt="GitHub">
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/stars/raihan-rifat07/MusifyBot?style=for-the-badge&logo=github&label=Stars" alt="Stars">
  <img src="https://img.shields.io/github/forks/raihan-rifat07/MusifyBot?style=for-the-badge&logo=github&label=Forks" alt="Forks">
  <img src="https://img.shields.io/github/issues/raihan-rifat07/MusifyBot?style=for-the-badge&label=Issues" alt="Issues">
  <img src="https://img.shields.io/github/last-commit/raihan-rifat07/MusifyBot?style=for-the-badge&label=Last Commit" alt="Last Commit">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.2.1-10131a?style=flat-square" alt="Version">
  <img src="https://img.shields.io/badge/node-%3E%3D18-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node">
  <img src="https://img.shields.io/badge/express-4.x-000000?style=flat-square&logo=express&logoColor=white" alt="Express">
  <img src="https://img.shields.io/badge/Telegram_Bot_API-webhook-26A5E4?style=flat-square&logo=telegram&logoColor=white" alt="Telegram Bot API">
  <img src="https://img.shields.io/badge/deploy-render-46E3B7?style=flat-square&logo=render&logoColor=white" alt="Render">
  <img src="https://img.shields.io/badge/license-AGPL--3.0-blue?style=flat-square" alt="License">
</p>

<p align="center">
  <a href="#overview">Overview</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#command-reference">Commands</a> ·
  <a href="#api-reference">API Reference</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#deployment">Deployment</a>
</p>

---

> **Live demo:** none linked. The Render service URL for this repo (`musicapi-telegram-bot.onrender.com`) returned 404 on 2026-12-01, including `/` and `/health`, and still returns 404 when re-checked on 2026-12-05 — so no live demo is claimed here. Deploy it yourself with [Render deployment](#deployment) and the button can come back once the URL answers 200.

## Screenshots

Mini App (v2.2.0) — soft UI with a floating glass header and floating action bar. Covers load straight from the music API; if a cover fails to load the card falls back to a letter tile.

| Home | Trending |
|:---:|:---:|
| ![Home](docs/screenshots/01-home.png) | ![Trending](docs/screenshots/02-trending.png) |
| Player | Similar |
| ![Player](docs/screenshots/03-player.png) | ![Similar](docs/screenshots/04-similar.png) |

## Overview

**MusifyBot** is a Telegram bot plus a Mini App and a public docs page, all served by one Express process on Node 20.19+ with no build step and an optional MongoDB for queue/playlist persistence. It talks to one music API (`MUSIC_API_BASE`, default `https://musicapi-raihanrifat007.vercel.app`) for search, lyrics, download, trending, and recommendations, and delivers audio to the chat as a named buffer with real title, performer, and an `Artist - Title` filename.

### Project Highlights

| Fact | Detail |
|:---|:---|
| Runtime | Node.js 20.19+, CommonJS, no build step |
| State | In memory, plus one JSON file for user data (`DATA_DIR/musify-data.json`); queues and saved playlists also persist to MongoDB when `MONGODB_URI` is set, and are restored on startup |
| Music source | Five endpoints of one music API — see [Music API contract](#music-api-contract) |
| Tests | Built-in `node:test` runner, 19 test files, no test dependencies; CI on Node 20, 22 |
| Deploy target | Render (Docker or Blueprint), works on any host that runs Node and exposes HTTPS |

## Features

### Bot

| Feature | Detail |
|:---|:---|
| Instant play | `/play`, `play <song>`, or `p <song>` downloads the best match |
| Pick-list search | `/search`, `search <song>`, or `find <song>` — 10 results per page, tap a row or reply with its number |
| Self-editing search | The "Searching..." message edits itself into the list, so the chat stays tidy |
| Recent history | `/recent`, `recent`, or `history` — last 10 tracks per chat, newest first, one tap to replay |
| Trending | `/trending` — today's tracks from the API's discover feed |
| Similar tracks | A Similar button under every sent track, powered by the API's recommendations |
| Up Next queue | A second pick queues instead of being refused; `/queue`, `/skip`, `/stop` |
| Shuffle & loop | `/shuffle` mixes Up Next; `/loop off | track [n] | queue [n]` repeats one track or the whole queue (`n` = times, leave out to repeat until changed) |
| Provider links | Apple Music, Spotify and SoundCloud links answer "not supported yet" until the music API can resolve them |
| Inline mode | Type the bot's username and a song in any chat — up to 20 audio results |
| Lyrics | `/lyrics <artist> - <title>` or the Lyrics button under a track, resolved for the message you tapped |
| Typo tolerance | `plya`, `serach`, `fnid` still work, with a visible notice; ordinary words are never rewritten |
| Personalised welcome | Addressed by Telegram first name |
| Group-safe | Slash commands work; bare numbers and unrecognised text stay silent in groups |
| Native status | "Sending audio" status while a download is running |

### Mini App

| Feature | Detail |
|:---|:---|
| Search | 15 results from the RabbitAPI YouTube list; the server prepares them in batches, each card shows Preparing, Ready, or Unavailable |
| Streaming | Playback streams through the bot server (`/api/mini/stream/<id>`) with `Range` support, so seeking works |
| Player | Browser play/pause, stop, previous/next, repeat, an editable Up Next list, download, lock-screen controls (Media Session), artwork, lyrics sheet |
| Trending and moods | Trending tile and mood chips load the real trending feed — Trending, Romance, Party, Chill and Lo-Fi, Workout, Devotional, Sad and Soulful, Bangla, English |
| Similar and autoplay | A Similar button loads tracks like the one playing; autoplay uses real recommendations first |
| Library | Liked songs, recently played, and playlists, stored per user on the server |
| Share | Share a track or playlist with a link; the receiver opens it in the Mini App and can save it |
| Telegram sync | Starting a track sends it to the selected private chat or eligible group and mirrors current/Up Next/paused/stopped status in one message. Group destinations are shown only for groups the bot has seen where the user is an admin and the bot can send audio. Telegram cannot remotely stop audio already sent |
| Auth | Telegram `initData` is verified and a 12-hour session token is issued; all `/api/mini/*` routes except `/config` and `/session` need it |
| Truthful status | Live uptime and upstream health derived from recent calls, not a hardcoded claim |

### Docs page

| Feature | Detail |
|:---|:---|
| Public page | Shown to browsers at the service URL (`/`) and at `DOCS_PATH`, describing commands, shortcuts, inline mode, and how the bot works |
| Content negotiation | Browsers get the docs page; `curl`, uptime monitors, and other API clients get status JSON — the response varies on the `Accept` header |
| Buttons | Open in Telegram (needs `BOT_USERNAME`) and Open the Mini App |

### Reliability and safety

| Feature | Detail |
|:---|:---|
| Per-chat cooldown | 3000 ms by default, `0` disables it |
| Per-chat lock | One download at a time, with stale-lock recovery after 120 seconds |
| Global cap | 3 concurrent downloads by default, each held in memory up to `MAX_AUDIO_MB` (20 MB) |
| Payload validation | Downloads that return JSON or HTML with a 200 status are rejected, not sent as audio |
| Handler guard | A crashing handler is logged, never an unhandled rejection |
| Search cache | 60 seconds, up to 200 distinct queries, LRU eviction; failed searches are never cached |
| Graceful shutdown | SIGTERM handling |
| Container | Runs as the non-root `node` user; Render health check is `/health` |

### Admin tools

| Feature | Detail |
|:---|:---|
| `/broadcast` | Preview, confirm, and stop buttons; works with text or by replying to any message to copy it; about 18 messages per second, respects Telegram 429s |
| `/stats` | Users, activity, searches, plays, top searches, cache, and API health |
| `/backup` and `/restore` | Send the user-data file, or restore it by sending the file back with the caption `/restore`; automatic daily backup to the first admin |

## User experience

### Everyday flows

```text
You:  play perfect ed sheeran
Bot:  [audio  Ed Sheeran - Perfect.mp3  caption "Perfect / Ed Sheeran"  button "Lyrics"]

You:  search shape of you
Bot:  🔍 Searching shape of you on the music library...
Bot:  (same message, edited)
      Results for "shape of you"
      1-10 of 14
      Tap a track to download it, or reply with its number.
      [1. Shape of You — Ed Sheeran] ... [10. ...]
      [Next ▶]
      [🗑 Delete list]

You:  3
Bot:  [audio for result 3]

You:  recent
Bot:  🕘 Recently played  (newest first, tap to replay)

You:  plya despacito
Bot:  Assuming you meant "play".
Bot:  [audio]
```

### Inline mode in use

```text
In any chat:  @YourBot shape of you
Telegram:     shows up to 20 audio results while you type
You:          tap one, Telegram sends it to that chat
```

### Inline mode

Inline results are URL based: Telegram downloads the audio from the music API itself. That is a Telegram platform rule, not a bot setting, and it means the clean `Artist - Title` filename used inside the bot chat cannot be applied here. Telegram may show the source file's own name. Telegram's own fetch also has time and size limits, so a slow API can produce results that fail to send. Inline mode is best effort; normal chat is the reliable path.

Requirements:

1. Enable inline mode in BotFather with `/setinline`, see [Telegram setup](#telegram-setup). Without it Telegram never sends inline queries and the feature silently does nothing.
2. `BOT_USERNAME` should be set so `/help` can show the inline hint.
3. Queries shorter than two characters get an empty answer.

### Every situation and what the user sees

| Situation | Response |
|:---|:---|
| `/start` | Welcome addressed by first name, with the play, search, and recent shortcuts |
| `/play` or `/search` with no query | A short prompt, and your **next plain message** becomes the query |
| Play succeeds | One audio message and a **Lyrics** button. No intermediate messages |
| Search succeeds | The searching message becomes the list, up to 10 rows plus Previous, Next, and Delete |
| Reply with a number | Picks that item, but only numbers on the currently visible page |
| Typo in a shortcut word | `Assuming you meant "play".` then the normal result |
| `/recent` with history | `🕘 Recently played` list |
| `/recent` with no history | `Nothing played yet. Try: play shape of you` |
| Second request inside the cooldown | `⏳ Easy there — try again in Ns.` |
| Request while your last track is still sending | `⏳ Still sending your last track. One at a time!` |
| Bot at its global download cap | `🔥 The bot is busy with other downloads right now. Try again in a few seconds.` |
| Music service down or unreachable | `The music service isn't responding right now. Try again in a moment.` |
| Search finds nothing | `No results found for "<query>". Try a different search.` |
| Track larger than the size cap | `That track is bigger than the 20 MB limit this bot allows.` |
| Download failed or was not audio | `Download failed for <track>. Try again in a moment.` |
| Telegram rejected the upload | `Couldn't send <track> through Telegram.` followed by a direct link |
| Lyrics not found | `Couldn't find lyrics for that song. Double-check the artist and title.` |
| Tapped a list that was deleted or expired | `That list has expired. Start a new search with /search.` |
| Unrecognised text in a private chat | `Type play <song> to download instantly, or search <song> to see a list of matches.` |
| Unrecognised text in a group | Nothing. The bot stays quiet |

## Command reference

| Command | No-slash form | Arguments | Description |
|:---|:---|:---|:---|
| `/start` | — | — | Personalised welcome |
| `/help` | — | — | Commands, shortcuts, and the inline hint |
| `/play` | `play`, `p` | `<query>` | Download the best match |
| `/search` | `search`, `find` | `<query>` | Show a pick-list |
| `/trending` | — | — | Today's trending tracks |
| `/queue` | — | — | Show your Up Next queue |
| `/shuffle` | `shuffle` | — | Mix up your Up Next queue |
| `/loop` | `loop` | `off | track [n] | queue [n]` | Repeat one track or the whole queue |
| `/skip` | — | — | Skip to the next queued track |
| `/stop` | — | — | Clear the queue |
| `/recent` | `recent`, `history` | — | Replay recently played tracks |
| `/lyrics` | — | `<artist> - <title>` | Fetch lyrics |
| `/app` | — | — | Open the Mini App |
| `/broadcast` | — | `<message>` or reply | Admin only. Preview, confirm, then send to every user |
| `/stats` | — | none | Admin only. Users, activity, top searches, health |
| `/backup` | — | none | Admin only. Sends the user data file |
| `/restore` | — | send the backup file with this caption | Admin only. Replaces data from a backup |

If you send `/play` or `/search` with no query, the bot remembers which one you meant and treats your next plain message as the query.

## Architecture

```text
                   ┌───────────────────────┐
                   │    Telegram servers    │
                   └───────────┬───────────┘
                               │ webhook POST /webhook/<secret>
                               ▼
                   ┌───────────────────────┐
                   │   Express  (app.js)    │
                   └───────────┬───────────┘
        ┌───────────┬──────────┴─┬──────────────┐
        ▼           ▼            ▼              ▼
  routes/webhook  routes/mini  routes/status  routes/docs
        │           │
        ▼           │
   bot.processUpdate│
        │           │
        ▼           │
  bot.js  (guarded event handlers)
        │           │
        ▼           │
  handlers/ ───────►│
   commands/*       │
   callbacks        │
   plainText        │
   inline           │
        │           │
        ▼           ▼
  services/  ◄──────┘
   catalog ─── cache ───┐
   listing              │
   playback             ▼
   lyrics        clients/musicApi ───► Music API
        │
        ▼
  state/sessions    lib/*    copy/messages    constants
```

### Play flow

```mermaid
sequenceDiagram
    participant U as User
    participant B as Bot
    participant C as Catalog
    participant A as Music API
    U->>B: play shape of you
    B->>B: gate check for cooldown, lock and capacity
    B->>C: searchTracks
    C->>A: GET /api/search
    A-->>C: results
    C-->>B: results, cached for 60 seconds
    B->>B: lock chat and start sending audio status
    B->>A: GET /api/download/id
    A-->>B: audio bytes
    B-->>U: sendAudio with title, performer and filename
    B->>B: save to recent and remember message for Lyrics
```

### Plain text routing

Every non-command text message is routed in this order: bare number → pick from the active list; first word is `play`, `p`, `search`, `find`, or a close typo → run it (with a notice if corrected); `recent` or `history` → show recent list; waiting for a query → use the whole text as the query; private chat → usage hint; group → ignore.

### Module responsibilities

| Layer | Files | Responsibility |
|:---|:---|:---|
| Entry | `index.js`, `app.js`, `bot.js` | Bootstrap, HTTP app factory, event wiring with a crash guard |
| Handlers | `handlers/commands/*`, `callbacks.js`, `plainText.js`, `inline.js` | Translate Telegram events into service calls |
| Services | `catalog`, `listing`, `playback`, `lyrics`, `docsPage` | Business rules: caching, list rendering, admission gate, download and upload, docs page rendering |
| Clients | `clients/musicApi.js` | The only file that talks to the music API, with health tracking |
| State | `state/sessions.js`, `state/users.js` | Per-chat memory and persisted user/library data |
| Lib | `commandParser`, `typoTolerance`, `rateLimit`, `ttlCache`, `track`, `format`, `negotiate`, `telegramAuth`, `library` | Pure functions with no I/O |
| Copy | `copy/messages.js`, `copy/adminMessages.js` | Every user-facing string |
| Constants | `constants/index.js` | Callback IDs, limits, command menu, profile text |

## API Reference

### Server

| Method | Path | Purpose |
|:---|:---|:---|
| GET | `/` | Docs page for browsers; status JSON (`status`, `bot`, `version`, `time`) for everything else. Varies on `Accept` |
| GET | `/health` | Uptime JSON, used by the Render health check |
| GET | `/api/status` | `status`, `bot`, `version`, `uptime`, `uptimeMs`, `memory`, `sessions`, `upstream` |
| POST | `/webhook/<WEBHOOK_SECRET>` | Telegram update receiver |
| GET | `MINI_APP_PATH` (`/app`) | Mini App |
| GET | `DOCS_PATH` (`/docs`) | Docs page |

### Mini App proxy

| Method | Path | Purpose |
|:---|:---|:---|
| GET | `/api/mini/config` | Public. Returns `authRequired` and the bot username |
| POST | `/api/mini/session` | Public. Body `{ initData }`. Verifies Telegram data and returns a session token |
| GET | `/api/mini/groups` | Lists previously seen groups where the caller is an admin and the bot can send audio |
| GET | `/api/mini/search?q=` | Proxied search. `502` with `upstream_unavailable` when the music API is down |
| GET | `/api/mini/trending` | Proxied trending feed |
| GET | `/api/mini/similar/:id` | Tracks similar to one track |
| GET | `/api/mini/lyrics?artist=&title=` | Proxied lyrics |
| GET | `/api/mini/prepare?ids=a,b,c` | Starts server-side downloads for up to 5 track IDs; returns `{ states: { id: "loading" \| "ready" \| "failed" } }`. Safe to poll |
| GET | `/api/mini/stream/<id>` | Same-origin audio stream from the server cache with `Range` support. Waits for an in-flight download, `502` when it failed, `413` when over the size limit. `?download=1&name=&artist=` adds a download filename |
| POST | `/api/mini/send` | Sends the selected track to the caller's private chat by default; optional `chatId` selects a group and is revalidated for every request |
| POST | `/api/mini/status` | Updates the selected destination's status message to playing or paused |
| POST | `/api/mini/stop` | Updates the selected destination's status message after website playback stops; cannot stop audio already sent by Telegram |
| GET, PUT | `/api/mini/library` | Liked songs, history, and playlists of the caller |
| POST | `/api/mini/share` | Creates a share link for a track list |
| GET | `/api/mini/share/<code>` | Reads a shared list |

Every route below `/session` needs the token in the `X-Mini-Token` header or the `t` query parameter (audio and downloads use the query form). That is 16 Mini App route handlers and 6 server routes.

Example:

```bash
# Status JSON (curl gets JSON, a browser gets the docs page)
curl https://<your-service>/api/status

# Mini App search (needs a session token)
curl "https://<your-service>/api/mini/search?q=shape%20of%20you" \
  -H "X-Mini-Token: <token>"
```

## Music API contract

The ground truth this bot is built against, traced from a working reference implementation's request and response handling.

| Endpoint | Method | Response | Notes |
|:---|:---|:---|:---|
| `/api/search?query=` | GET | Bare JSON array of song objects | Each song `{ id, name, artist }`. A `404` is treated as "no results" |
| `/api/lyrics?artist=&title=` | GET | `{ lyrics: "..." }` | Blank or missing lyrics count as not found |
| `/api/download/<songId>` | GET | Raw audio bytes | The endpoint is the audio stream, there is no JSON wrapper |
| `/api/discover` | GET | Trending feed with `trending_songs` | Used by `/trending` and the Mini App |
| `/api/recommendations/<id>` | GET | Similar tracks | Used by Similar and autoplay |

Behaviours layered on top:

- The download client refuses payloads whose content type is JSON, HTML, or text, and empty bodies
- Downloads larger than `MAX_AUDIO_MB` are aborted and reported with a specific message
- If the first search result has no usable `id`, one diagnostic line listing the fields present is logged, which is the fastest way to confirm the `song.id` assumption
- Upstream health (`ok`, `degraded`, `unknown`) is derived from the most recent call and shown in the Mini App

> `song.id` from the search response is assumed to be the same ID the download endpoint expects. This was traced from a working reference module and could not be verified against the live API from the build environment. If audio never arrives after you tap a result, start with [Troubleshooting #3](#troubleshooting).

To point the bot at a different standard-compatible host, set `MUSIC_API_BASE`. It must expose the endpoints above.

The Mini App uses RabbitAPI's `GET /search/youtube?q=&limit=15` list. It keeps each result's YouTube video ID and resolves the selected video through `GET /api/play?q=<YouTube URL>` before downloading and streaming the returned audio URL. The audio URL must use HTTPS and the same host as `RABBIT_API_BASE`. Telegram command search continues to use the standard MusicAPI and its existing single-result fallback.

For RabbitAPI-only mode, set `MUSIC_API_MODE=rabbitapi` and `MUSIC_API_BASE=https://rabbitapi.zone.id` (or your own compatible API base). This mode calls `GET /api/play?q=`, maps its single `result` to a playable track, and downloads the returned `result.url`. This mode supports search and playback only; lyrics, trending, recommendations, and similar tracks are unavailable unless your API adds those endpoints.

RabbitAPI media URLs are cached in memory (up to 500 track IDs). Search for a track again after a bot restart if its URL is no longer cached.

## Configuration

| Variable | Required | Default | Description |
|:---|:---|:---|:---|
| `BOT_TOKEN` | Yes | none | Token from BotFather |
| `WEBHOOK_SECRET` | Recommended | random per boot | Secret path segment of the webhook URL, also sent to Telegram as `secret_token` and verified on every update. If unset, shorter than 16 chars, or `changeme`, a random secret is generated at boot (webhook re-registers automatically) |
| `PUBLIC_URL` | Yes | none | Public HTTPS base URL, no trailing slash |
| `BOT_USERNAME` | Recommended | none | Username with or without `@`. Used for the inline hint and status |
| `PORT` | No | `10000` | Listening port |
| `MINI_APP_PATH` | No | `/app` | Mini App route. Simple paths only (letters, digits, `-`, `_`, `/`), anything else falls back to the default |
| `DOCS_PATH` | No | `/docs` | Docs page route. Same path rules as `MINI_APP_PATH` |
| `MUSIC_API_BASE` | No | `https://musicapi-raihanrifat007.vercel.app` | Music API host |
| `MUSIC_API_MODE` | No | `standard` | `standard` for the documented MusicAPI routes; `rabbitapi` for `/api/play?q=` and its single-result response |
| `RABBIT_API_BASE` | No | `https://rabbitapi.zone.id` | Mini App search list, selected YouTube audio resolver, and media host |
| `COOLDOWN_MS` | No | `3000` | Per-chat cooldown, `0` disables |
| `MAX_CONCURRENT_DOWNLOADS` | No | `3` | Global download cap, minimum 1 |
| `MAX_AUDIO_MB` | No | `20` | Largest file the bot will download. Telegram bots can upload up to 50 MB |
| `SYNC_BOT_PROFILE` | No | `true` | Register command menu and descriptions on startup |
| `ADMIN_IDS` | For admin tools | none | Comma separated Telegram user IDs allowed to use `/broadcast`, `/stats`, `/backup`, `/restore`. Get yours from @userinfobot |
| `DATA_DIR` | No | `./data` | Folder for `musify-data.json` (users, library, shares, stats) |
| `MONGODB_URI` | No | none | Direct MongoDB connection string for queue + playlist persistence. Leave empty for in-memory only; set it in the Render dashboard (not YUKI-MONGODB) |
| `MONGODB_DB` | No | `musifybot` | MongoDB database name |
| `MINI_REQUIRE_AUTH` | No | `true` | Require Telegram login for the Mini App API |
| `AUTO_BACKUP_HOURS` | No | `24` | Send a backup file to the first admin every N hours, `0` disables |

Fixed limits live in `src/constants/index.js`:

| Limit | Value |
|:---|:---|
| Results per page | 10 |
| Recent history size | 10 |
| Track-per-message memory | 30 |
| Stale lock threshold | 120 s |
| Idle session lifetime | 24 h, pruned hourly |
| Search cache | 60 s, 200 entries |
| Message chunk size | 4000 characters |
| Inline results / minimum query / cache | 20 / 2 characters / 300 s |
| Sending-audio status refresh | every 4 s |

## Installation

### Requirements

- Node.js 20.19+
- npm
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/raihan-rifat07/MusifyBot.git
cd MusifyBot
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Create Your Environment File

```bash
cp .env.example .env
```

Fill in `BOT_TOKEN`, `WEBHOOK_SECRET`, `PUBLIC_URL`, and `BOT_USERNAME`. For local testing expose the server with a tunnel such as ngrok or Cloudflare Tunnel and use its HTTPS URL as `PUBLIC_URL`.

### 4. Start the Server

The app reads real environment variables and does not load `.env` by itself. Export them and start:

```bash
set -a && . ./.env && set +a
npm start
```

On Node 20.6 or newer you can use `node --env-file=.env src/index.js` instead.

### 5. Check It Works

Watch the log for `webhook registered at ...` and, if profile sync is on, `synced command menu`.

Open the service URL in a browser for the docs page, `/app` for the Mini App, and run `curl` against the URL to see the status JSON.

Message the bot: `/start`, then `play shape of you` with no slash.

### Testing

```bash
npm test
```

The suite uses Node's built-in runner, so there is nothing extra to install. It covers the pure libraries, configuration parsing, session state, the music API client, every user flow through a recording mock bot, the admission gate, the global cap, inline mode, the docs page template and its Mini App forwarding script, and a smoke test that loads every module and checks command patterns and route mounting. Network and Telegram are never touched — `test/support/stubs.js` intercepts `axios`, `express`, and `node-telegram-bot-api` at module load.

## Deployment

1. Push the project to GitHub or GitLab.
2. In the Render dashboard choose **New** then **Blueprint** and connect the repository.
3. Render reads `render.yaml` and finds the `musicapi-telegram-bot` web service, including its `/health` check.
4. Fill in the variables marked `sync: false`: `BOT_TOKEN`, `BOT_USERNAME`, `WEBHOOK_SECRET`, `PUBLIC_URL`.
5. Deploy once to learn the service URL, set `PUBLIC_URL` to it (no trailing slash), then redeploy.
6. Check the logs for `webhook registered at ...`.
7. Open `PUBLIC_URL + MINI_APP_PATH` and `PUBLIC_URL + DOCS_PATH` in a browser.
8. Complete the [Telegram setup](#telegram-setup) steps that need BotFather.

> Render's free tier sleeps after inactivity and has limited memory. The first message after a quiet period is slow while the instance wakes, and every session, list, and recent history is lost when it restarts. Keep `MAX_CONCURRENT_DOWNLOADS` and `MAX_AUDIO_MB` modest on the free tier.

The container runs as the unprivileged `node` user and only copies `src`, `public`, and the package files.

## Telegram setup

### 1. Create the bot

Open **@BotFather** and send `/newbot`, or `/mybots` to pick an existing bot. Copy the token into `BOT_TOKEN`.

### 2. Enable inline mode

Send `/setinline` and choose your bot. BotFather asks for the placeholder text shown in the input field. Something like `song name` works.

### 3. Mini App menu button

1. `/mybots`, choose the bot, then **Bot Settings**, then **Menu Button**.
2. Set the URL to `PUBLIC_URL + MINI_APP_PATH`, for example `https://your-service.onrender.com/app`, and choose a button title. Use the `/app` URL, not the bare service URL, which is the docs page.
3. The URL must be HTTPS and match your `PUBLIC_URL` domain. The `/app` command opens the same Mini App with an inline button.

### 4. Groups (optional)

Under **Bot Settings** then **Group Privacy**, turn privacy off if you want shortcuts and number replies to work in groups. Leave it on if the bot should only respond to slash commands there.

To select a group in the Mini App, add the bot to the group or run `/app` there so the bot can associate your Telegram account with that group. You must be a group administrator, and the bot must be able to send audio. The Mini App rechecks both permissions before every send or status update.

### 5. Profile text

With `SYNC_BOT_PROFILE=true` the bot fills these itself at startup. If you prefer to set them manually, or the sync logs show errors, paste the following.

**About** (`/setabouttext`, max 120 characters):

```text
Play, search and download music in Telegram. Try: play shape of you
```

**Description** (`/setdescription`, max 512 characters):

```text
Finds songs, sends the audio straight to your chat, and pulls up lyrics.

Just type a song name, no slash needed:
▶️ play shape of you
🔍 search shape of you
🕘 recent

Tap Start to begin, or use /help to see every command.
```

**Commands** (`/setcommands`):

```text
play - Instantly download the best match
search - Pick from a list of results
recent - Replay your recently played tracks
lyrics - Get lyrics: /lyrics artist - title
app - Open the mini app
help - Show all commands
start - Welcome message
```

## Admin and broadcast

1. Find your numeric ID with @userinfobot and set `ADMIN_IDS=123456789` (several IDs separated by commas). Redeploy.
2. Open the bot. Admins get `/broadcast`, `/stats`, and `/backup` in their command menu.
3. Send `/broadcast New features are coming soon`. The bot shows a preview and two buttons.
4. Press the send button. Progress updates live and there is a Stop button. The result shows sent, blocked, and failed counts.
5. To send a photo, audio, or a message with buttons, send it to the bot first, then reply to it with `/broadcast`.

How it behaves:

- Only users who messaged the bot or opened the Mini App are recipients. Users who block the bot are marked and skipped next time.
- Sends about 18 messages per second and waits when Telegram asks for it (HTTP 429).
- Only one broadcast runs at a time.

**Keeping data on the free Render plan.** The user list lives in `DATA_DIR/musify-data.json`, and Render's free disk is wiped on every deploy. Three options:

- Set `MONGODB_URI` in the Render dashboard: queues and saved playlists persist in MongoDB and are restored on startup, even after a deploy or restart. Without it the bot runs in-memory only and queues are lost on restart.
- Add a Render Disk, mount it at `/var/data`, and set `DATA_DIR=/var/data`.
- Stay free: the bot sends you a backup file every `AUTO_BACKUP_HOURS` hours. After a deploy, send that file back to the bot with the caption `/restore`.

## Technical internals

| Area | How it works |
|:---|:---|
| Admission gate | `/play` checks cooldown, per-chat lock, and the global cap before it searches, so a spammer does not cost search calls either |
| Audio delivery | Chat audio is uploaded as a named buffer, the only way to guarantee title, performer, and filename; memory cost is bounded by the size cap and concurrency cap |
| Stream cache | The Mini App stream serves from an in-memory server cache with `Range` support; it empties on restart |
| Typo tolerance | Conservative by design: substitutions and short words are excluded, because `plan`, `fine`, and `kind` are real words one edit away from `play` and `find`; a correction is always announced, never silent |
| One cache, many callers | Bot search, inline mode, and the Mini App all go through `services/catalog`, so one query costs one API call |
| Captions | Always track name and artist. A third line, `⏱ m:ss`, is added only if the API's song object has a `duration` field that is a positive number of seconds or an `m:ss` / `h:mm:ss` string — the reference module never read a duration field, so on the current API the line most likely does not appear |
| Lyrics | `/lyrics` splits on the first ` - ` (space, dash, space), so `Jay-Z - 99 Problems` works; text over 4000 characters is split at line boundaries |
| Inline mode | URL-based by Telegram platform rule: Telegram downloads the audio from the music API itself, so the clean `Artist - Title` filename cannot be applied there, and a slow API can produce results that fail to send |
| Content negotiation | The root route serves the docs page to browsers and status JSON to API clients, varying on `Accept` |
| Result objects | `{ ok: false }` lets the UI say "service down" instead of "no results" |

## Limits and honest notes

| Limit | Detail |
|:---|:---|
| No verified live deployment | The Render service URL returned 404 on 2026-12-01, and still returns 404 when re-checked on 2026-12-05; verify your own deploy before sharing a demo link |
| `song.id` assumption | Search-result IDs are assumed to match the download endpoint's IDs; see [Troubleshooting #3](#troubleshooting) if audio never arrives |
| No `download-url` endpoint | Earlier docs listed `GET /api/mini/download-url`; it does not exist in the code — use `/api/mini/stream/<id>` with `?download=1` instead |
| In-memory state | Sessions, lists, and recent history are lost on restart, redeploy, or free-tier sleep — except queues and saved playlists, which persist when `MONGODB_URI` is set |
| Inline mode is best effort | Telegram fetches inline audio itself, with its own time and size limits; normal chat delivery is the reliable path |
| Audio quality | The music API website offers 320, 160, 96, 48, and 12 kbps, but the parameter name of that option is not known to the bot |
| Lyrics are plain text | No synced lyrics |
| Free-tier sleep | The first request after a quiet period wakes the instance; Telegram retries the webhook, so the first reply is late but not lost |

### Responsible use

Make sure your use of the music API, and of the content it serves, complies with that service's terms and with copyright law where you operate. This project relays whatever the configured API returns. Do not use the broadcast tool to message people who did not start the bot — Telegram only delivers to users who messaged the bot or opened the Mini App, and blocked users are skipped.

## Changelog

### 2.2.1

Shuffle and loop (`/shuffle`, `/loop`), MongoDB persistence for queues and saved playlists (`MONGODB_URI`, fail-open to in-memory), and an "unsupported yet" reply for Apple Music, Spotify and SoundCloud links until the music API can resolve them. Search is JioSaavn-only and lyrics read the plain/synced fields; the bot now points at the working Vercel MusicAPI.

### 2.2.0

Search fix, trending, similar tracks, queue, and the soft UI. Mini App screenshots added to the README.

### 2.1.0

- Mini App fixes: playback streams through the bot server instead of the music API URL (the old way needed CORS headers the music API does not send); search shows 5 results with background pre-download and Preparing/Ready/Unavailable states; `Range` seeking; HTML entities decoded on the server.
- Better list and player: thumbnails on every card and in the player, duration, status badge, download button, buffered bar, repeat, lock-screen controls, artwork.
- Download and send: Telegram native `downloadFile` with a browser fallback; **Send to chat** delivers the track to the user's own bot chat.
- Security: Telegram `initData` verification with a 12-hour session token; per-user rate limits on search, send, and general calls.
- Library: liked songs, recently played, playlists, share links, mood chips, lyrics sheet, autoplay from real recommendations.
- Admin tools: `/broadcast` with preview/confirm/stop, `/stats`, `/backup` and `/restore`, automatic daily backup.

### 2.0.1

- The root URL showed raw status JSON to browsers; it now shows the docs page to browsers and status JSON to API clients.
- A Mini App configured with the bare service URL now forwards to `/app` automatically, keeping Telegram's launch parameters.
- Docs page gained **Open in Telegram** and **Open the Mini App** buttons; `MINI_APP_PATH` and `DOCS_PATH` are validated.

### 2.0.0

- Recently played (`/recent`, 10 tracks per chat), inline mode, richer captions, rate limiting (cooldown, per-chat lock, global cap), typo tolerance, bot profile sync, tests and CI (Node 18, 20, 22), configuration via environment variables.
- Fixed: `GET /` serving the Mini App instead of status JSON, lyrics over the message limit, `/lyrics` splitting on hyphens inside artist names, `constructor` treated as a command, the Lyrics button returning the wrong track, search failures reported as "no results", bare numbers replying in groups, the Mini App status row claiming reachability without checking, JSON/HTML downloads sent as audio, missing `.env.example` and `.gitignore`.
- Layered source tree, non-root container user, `/health` as the Render health check, `GET /api/status` gains `version` and `upstream`.

## Roadmap

| Status | Feature |
|:---|:---|
| Shipped | Instant play, pick-list search, recent history, inline mode |
| Shipped | Mini App with library, send to chat, `initData` auth |
| Shipped | Admin broadcast, stats, backup and restore |
| Shipped (optional) | MongoDB queue/playlist persistence — set `MONGODB_URI` and queues plus saved playlists survive restarts; without it the bot runs in-memory only |
| Not built | Audio quality selector — the music API offers 320/160/96/48/12 kbps, but the parameter name is not known to the bot; one line in `musicApi.buildDownloadUrl` adds it once known |
| Not built | Disk cache for audio — the stream cache is memory only, so it empties on restart |
| Not built | Telegram Stars payments — needs a payment setup in BotFather and a decision on what to charge for |
| Not built | Synced lyrics — lyrics are plain text |
| Not built | Full database for users/history — user data is still a JSON file; only queues and saved playlists use MongoDB so far |

## Troubleshooting

<details>
<summary><b>Click to expand: 17 common issues</b></summary>

**1. Webhook registration fails on startup (`setWebHook failed` in the logs)**
Confirm `PUBLIC_URL` is a valid HTTPS URL with no trailing slash and that the service is reachable at that URL before the bot registers.

**2. The bot never responds**
Check `BOT_TOKEN`, then open `https://api.telegram.org/bot<TOKEN>/getWebhookInfo` and compare the registered URL and `last_error_message` with the URL logged at startup.

**3. Search works but tapping a result never sends audio**
Almost always the `song.id` assumption. Check the log for `first search result has no usable id, keys present: ...`. If the API names its identifier differently, adjust `pickId` in `src/lib/track.js`. If ids exist but downloads fail, request `/api/download/<id>` directly and inspect the response.

**4. Inline mode does nothing**
Inline mode must be enabled with `/setinline` in BotFather. Also make sure you type at least two characters after the username.

**5. Inline results show a strange filename or fail to send**
Telegram fetches inline audio from the API itself, so the clean filename cannot be applied and a slow or large file can time out. This is a platform limit, see [Inline mode](#inline-mode). Normal chat delivery is unaffected.

**6. "Easy there, try again in Ns" appears too often**
Lower `COOLDOWN_MS`, or set it to `0` to disable the cooldown.

**7. "The bot is busy with other downloads"**
The global cap was reached. Raise `MAX_CONCURRENT_DOWNLOADS` if your host has memory to spare. On Render's free tier keep it low.

**8. Recent history or lists disappeared**
State is in memory. A restart, a redeploy, a free-tier sleep, or 24 hours of inactivity clears it. Queues and saved playlists survive restarts when `MONGODB_URI` is set; persistent history for the rest is on the [Roadmap](#roadmap).

**9. Profile sync logs "could not sync" or "is not available in this library version"**
The call is best effort and the bot works without it. Set the texts manually in BotFather using [Telegram setup](#telegram-setup), and set `SYNC_BOT_PROFILE=false` to silence the log.

**10. The typo notice appeared on a normal sentence**
A shortcut is only recognised when the first word is `play`, `p`, `search`, `find`, or a near typo of the last three, followed by more text. Rephrase, or send the sentence with a different first word.

**11. Plain messages are ignored in a group**
Telegram does not deliver plain group messages to bots while Group Privacy is on. Use slash commands, or turn privacy off in BotFather.

**12. Lyrics come back empty**
Check the ` - ` separator (space, dash, space) between artist and title. The API may also simply not have that song.

**13. Sent audio shows a hash-like filename**
The bot uploads a buffer with an explicit `Artist - Title` filename to avoid this. If it regresses, confirm `playTrack` in `src/services/playback.js` still passes a buffer and not a URL to `sendAudio`.

**14. The delete button leaves the message in place**
The bot calls `deleteMessage`, which is wrapped in a try/catch. Telegram only lets bots delete messages sent less than 48 hours ago, and a failure is logged and ignored. The list is cleared from memory either way, so stale numbers no longer work.

**15. The Mini App shows a blank screen**
Open the URL in a normal browser and check the console. Confirm `MINI_APP_PATH` matches the URL configured in BotFather.

**16. Render free tier is slow after a quiet period**
The instance sleeps when idle. The first request wakes it and Telegram retries the webhook, so the first reply is late but not lost.

**17. The service URL or the Mini App shows raw JSON**
That JSON (`status`, `bot`, `version`, `time`) is the status endpoint at `/`, meant for API clients and health checks. Browsers get the docs page there instead, and the Mini App lives at `/app`. If you still see JSON:
- You are running 2.0.0. Redeploy 2.0.1, which added the docs page at `/`.
- Your client does not ask for HTML (`curl` and some monitors do not). Open `/docs` directly.
- The BotFather menu button points at the bare service URL. Since 2.0.1 that page forwards to the Mini App by itself, but set the URL to `https://<your-service>.onrender.com/app` to skip the extra hop.
- `MINI_APP_PATH` on Render is set to something other than `/app`. Open that path instead.

</details>

---

## Contributing

1. Keep the conventions: `"use strict"` first, CommonJS, no comments, one responsibility per file
2. Put user-facing text in `src/copy/messages.js` and tunables in `src/constants/index.js`
3. Add or update tests, then run `npm test`
4. Keep pull requests focused and avoid new dependencies without discussion

---

## License
Copyright (C) 2026 Raihan A. (raihan-rifat07).
Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0). See LICENSE for the full text.

---

<p align="center">
  <strong>MusifyBot</strong>
  <br>
  A Telegram music bot with a Mini App — instant play, pick-list search, recent history, inline mode, lyrics, trending, and a library.
  <br><br>
  <a href="https://github.com/raihan-rifat07/MusifyBot">GitHub Repository</a>
  <br>
  <sub>Built with Node.js · Express · Telegram Bot API</sub>
</p>
