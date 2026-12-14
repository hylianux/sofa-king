'use strict';

// Parental controls: a PIN, and a level that decides which films and shows can be seen.
//
//   Young children: G and PG films; TV-Y, TV-Y7 and TV-G shows.
//   Early teens:    up to PG-13 films; up to TV-14 shows.
//
// Ratings are the US ones: TMDB's (a film's release certificates, a show's content ratings) and
// your server's own (Jellyfin's OfficialRating, Plex's contentRating). Anything without a rating
// is hidden. Music marked explicit is hidden too (unmarked music isn't: most has no mark).
// The PIN is kept only as a scrambled hash, never the digits.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const LEVELS = {
  kids: new Set(['G', 'PG', 'TV-Y', 'TV-Y7', 'TV-Y7-FV', 'TV-G']),
  teens: new Set(['G', 'PG', 'PG-13', 'TV-Y', 'TV-Y7', 'TV-Y7-FV', 'TV-G', 'TV-PG', 'TV-14']),
};
const LEVEL_NAMES = { kids: 'Young children', teens: 'Early teens' };
const RATING_AGE = 30 * 24 * 3600 * 1000; // a title's rating is looked up again after a month
const WRONG_LIMIT = 5;
const WRONG_WAIT = 60 * 1000;

// "us/pg-13", "US-PG-13", "pg13", "TV14" → "PG-13", "TV-14".
function normRating(r) {
  let s = String(r || '').trim().toUpperCase().replace(/^US[-/:\s]+/, '');
  s = s.replace(/^TV\s*-?\s*/, 'TV-').replace(/^PG\s*-?\s*13$/, 'PG-13').replace(/^NC\s*-?\s*17$/, 'NC-17').replace(/^TV-Y\s*-?\s*7/, 'TV-Y7');
  return s;
}
const allowedRating = (level, r) => Boolean(r) && (LEVELS[level] || LEVELS.kids).has(normRating(r));

const goodPin = (pin) => /^\d{4,8}$/.test(String(pin || ''));
function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
}
function pinMatches(p, pin) {
  if (!p || !p.salt || !p.hash || !goodPin(pin)) return false;
  const a = Buffer.from(hashPin(pin, p.salt).hash, 'hex');
  const b = Buffer.from(p.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function cleanParental(p) {
  const x = p && typeof p === 'object' ? p : {};
  const hasPin = typeof x.salt === 'string' && /^[0-9a-f]{64}$/.test(String(x.hash || ''));
  return {
    on: Boolean(x.on && hasPin),
    level: LEVELS[x.level] ? x.level : 'kids',
    salt: hasPin ? x.salt : '',
    hash: hasPin ? x.hash : '',
    pausedUntil: Number.isFinite(x.pausedUntil) ? x.pausedUntil : 0,
  };
}

function createParental({ getConfig, saveConfig, tmdb, userData, log = { debug() {} } }) {
  const conf = () => getConfig();
  const active = () => conf().on && Date.now() >= (conf().pausedUntil || 0);

  // ---- ratings, kept on disk so each title is only looked up once a month
  const file = path.join(userData, 'ratings.json');
  let ratings = new Map();
  try { ratings = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); } catch { /* none yet */ }
  let saveTimer = null;
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      while (ratings.size > 20000) ratings.delete(ratings.keys().next().value);
      fs.promises.writeFile(file, JSON.stringify(Object.fromEntries(ratings))).catch(() => {});
    }, 2000);
  };
  const asking = new Map();
  async function ratingOf(kind, id) {
    const key = `${kind}:${id}`;
    const have = ratings.get(key);
    if (have && Date.now() - have[1] < RATING_AGE) return have[0];
    if (asking.has(key)) return asking.get(key);
    const p = tmdb.certification(kind, id).then((r) => {
      ratings.set(key, [r || '', Date.now()]);
      saveSoon();
      return r || '';
    }, () => (have ? have[0] : '')).finally(() => asking.delete(key));
    asking.set(key, p);
    return p;
  }

  // Can this card be shown? A TMDB film or show, or one from your server (its own rating, else TMDB's).
  async function titleAllowed(c) {
    const level = conf().level;
    if (c.kind === 'jf') {
      const own = c.item && c.item.rating;
      if (own) return allowedRating(level, own);
      return c.tmdb ? allowedRating(level, await ratingOf(c.tmdb.kind, c.tmdb.id)) : false;
    }
    if (c.adult) return false;
    return allowedRating(level, await ratingOf(c.kind, c.id));
  }
  const isTitle = (x) => x && typeof x === 'object' && ((x.kind === 'movie' || x.kind === 'tv') && x.id != null || x.kind === 'jf');

  // Takes out of any answer (rows, pages, search results...) what the level hides: every list's
  // films and shows are checked, and music marked explicit goes.
  async function filter(value) {
    if (!active()) return value;
    const titles = [];
    const walk = (v, depth) => {
      if (!v || typeof v !== 'object' || depth > 6) return;
      if (Array.isArray(v)) { for (const x of v) { if (isTitle(x)) titles.push(x); else walk(x, depth + 1); } return; }
      for (const [k, x] of Object.entries(v)) if (k !== 'item') walk(x, depth + 1);
    };
    walk(value, 0);
    const verdict = new Map();
    let next = 0;
    const worker = async () => { while (next < titles.length) { const t = titles[next++]; verdict.set(t, await titleAllowed(t).catch(() => false)); } };
    await Promise.all(Array.from({ length: 8 }, worker));
    const prune = (v, depth) => {
      if (!v || typeof v !== 'object' || depth > 6) return v;
      if (Array.isArray(v)) return v.filter((x) => !(x && x.explicit === true) && (!isTitle(x) || verdict.get(x))).map((x) => (isTitle(x) ? x : prune(x, depth + 1)));
      const out = {};
      for (const [k, x] of Object.entries(v)) out[k] = k === 'item' ? x : prune(x, depth + 1);
      return out;
    };
    const kept = prune(value, 0);
    if (titles.length) log.debug(`[parental] ${titles.filter((t) => !verdict.get(t)).length} of ${titles.length} titles hidden`);
    return kept;
  }

  // ---- the PIN
  let wrong = 0;
  let waitUntil = 0;
  // 'ok', 'wrong', or 'wait' (too many wrong tries: a minute's wait).
  function check(pin) {
    if (Date.now() < waitUntil) return 'wait';
    if (pinMatches(conf(), pin)) { wrong = 0; return 'ok'; }
    if (++wrong >= WRONG_LIMIT) { wrong = 0; waitUntil = Date.now() + WRONG_WAIT; log.debug('[parental] too many wrong PINs: waiting a minute'); }
    return 'wrong';
  }
  function setPin(pin) {
    if (!goodPin(pin)) return false;
    Object.assign(conf(), hashPin(pin));
    saveConfig();
    return true;
  }

  return { active, filter, titleAllowed, ratingOf, check, setPin };
}

module.exports = { createParental, cleanParental, normRating, allowedRating, goodPin, LEVELS, LEVEL_NAMES };
