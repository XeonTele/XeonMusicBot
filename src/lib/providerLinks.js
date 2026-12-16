"use strict";

// Detects Apple Music / Spotify / SoundCloud links in a play/search query.
// Those providers need a resolver in MusicAPI first (separate task); until
// then the bot answers "unsupported yet" instead of searching the URL as
// text or crashing. Returns the provider name, or null.

const PROVIDERS = [
  { name: "Apple Music", patterns: [/music\.apple\.com/i, /itunes\.apple\.com/i] },
  { name: "Spotify", patterns: [/open\.spotify\.com/i, /(^|\s)spotify:/i] },
  { name: "SoundCloud", patterns: [/soundcloud\.com/i, /on\.soundcloud\.com/i] }
];

function detectProviderLink(query) {
  if (typeof query !== "string") {
    return null;
  }
  const text = query.trim();
  if (text.length === 0) {
    return null;
  }
  for (let i = 0; i < PROVIDERS.length; i++) {
    const provider = PROVIDERS[i];
    for (let j = 0; j < provider.patterns.length; j++) {
      if (provider.patterns[j].test(text)) {
        return provider.name;
      }
    }
  }
  return null;
}

module.exports = {
  detectProviderLink
};
