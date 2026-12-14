'use strict';

// Lyrics for the song playing in mpv, timed line by line so the words keep pace with the song.
//
// Where they come from, in order:
//   1. Your own server, when the song is from one that keeps lyrics: Navidrome (and other
//      OpenSubsonic servers) and Jellyfin read them from the song's tags or a .lrc file beside it.
//   2. LRCLIB (lrclib.net): a free, open collection of timed lyrics, no key needed. Asked by the
//      song's name, artist, album and length, so a live version doesn't get the studio words.
//
// Only timed lyrics are kept: words that aren't timed can't be shown at the right moment, and
// guessing would put the wrong line on screen.
//
// Every answer is { lines: [{ t, text }], source } (t in seconds, in order), or null for none.

const UA = 'SOFAKing/0.1 ( lyrics while music plays )';
const TIMEOUT = 8000;

// An LRC file's text ("[01:02.50]Words") as timed lines. A line can carry several times (a chorus
// written once); "[offset:+500]" moves everything (in milliseconds); other tags are skipped.
// Empty lines are kept: they're the gaps between verses, and clear the screen.
function parseLrc(text) {
  const out = [];
  let offset = 0;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const off = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw);
    if (off) { offset = Number(off[1]) / 1000; continue; }
    const times = [];
    let rest = raw.trim();
    let m;
    while ((m = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(rest))) {
      const frac = m[3] ? Number(m[3]) / 10 ** m[3].length : 0;
      times.push(Number(m[1]) * 60 + Number(m[2]) + frac);
      rest = rest.slice(m[0].length).trim();
    }
    // (Word-by-word timings, "<00:12.34>", aren't used: the line is enough.)
    rest = rest.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').replace(/\s+/g, ' ').trim();
    for (const t of times) out.push({ t, text: rest });
  }
  // (A positive offset means the words come earlier.)
  return tidy(out.map((l) => ({ t: Math.max(0, l.t - offset), text: l.text })));
}

// In time order, no two empty lines in a row, none at the start; null when there are no words.
function tidy(lines) {
  const sorted = lines.filter((l) => Number.isFinite(l.t)).sort((a, b) => a.t - b.t);
  const out = [];
  for (const l of sorted) {
    const text = String(l.text || '').trim();
    if (!text && (!out.length || !out[out.length - 1].text)) continue;
    out.push({ t: l.t, text });
  }
  while (out.length && !out[out.length - 1].text) out.pop();
  return out.some((l) => l.text) ? out : null;
}

// The line showing at a moment: its index, or -1 before the first.
function lineAt(lines, seconds) {
  if (!lines || !lines.length || !(seconds >= 0)) return -1;
  let lo = 0; let hi = lines.length - 1; let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= seconds) { at = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return at;
}

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

function createLyrics({ log = { debug() {} }, api: apiGiven } = {}) {
  // (SOFA_LRCLIB_API: a pretend LRCLIB, for tests only.)
  const API = () => apiGiven || process.env.SOFA_LRCLIB_API || 'https://lrclib.net';
  const cache = new Map(); // key -> promise of an answer

  async function getJson(url) {
    let r;
    try {
      r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
    } catch (err) {
      log.debug(`[lyrics] LRCLIB didn't answer (${err.name === 'TimeoutError' ? 'too slow' : err.message})`);
      return null;
    }
    if (r.status === 404) return null;
    if (!r.ok) { log.debug(`[lyrics] LRCLIB said ${r.status}`); return null; }
    try { return await r.json(); } catch { return null; }
  }

  // LRCLIB: the exact song first (name, artist, album, length within a couple of seconds); else
  // a search, keeping the closest length among songs of the same name and artist.
  async function lrclib({ title, artist, album, seconds }) {
    if (!title || !artist) return null;
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    if (album) q.set('album_name', album);
    if (seconds > 0) q.set('duration', String(Math.round(seconds)));
    const exact = await getJson(`${API()}/api/get?${q}`);
    if (exact && exact.syncedLyrics) return parseLrc(exact.syncedLyrics);
    if (exact && exact.instrumental) return null;
    const found = await getJson(`${API()}/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`);
    const t = plain(title); const a = plain(artist);
    const fits = (Array.isArray(found) ? found : [])
      .filter((x) => x && x.syncedLyrics && plain(x.trackName) === t && (plain(x.artistName) === a || plain(x.artistName).includes(a) || a.includes(plain(x.artistName))))
      .filter((x) => !(seconds > 0) || !(x.duration > 0) || Math.abs(x.duration - seconds) <= 3)
      .sort((x, y) => Math.abs((x.duration || 0) - seconds) - Math.abs((y.duration || 0) - seconds));
    return fits.length ? parseLrc(fits[0].syncedLyrics) : null;
  }

  // song: { title, artist, album, seconds }; own: () => promise of timed lines from your server
  // (or null). Kept for the rest of the session, so going back to a song doesn't ask again.
  function find(song, own, key) {
    const k = key || `${plain(song.title)}|${plain(song.artist)}|${Math.round(song.seconds || 0)}`;
    if (cache.has(k)) return cache.get(k);
    const p = (async () => {
      if (own) {
        try {
          const lines = await own();
          if (lines && lines.length) { log.debug(`[lyrics] "${song.title}": from your server (${lines.length} lines)`); return { lines, source: 'server' }; }
        } catch (err) { log.debug(`[lyrics] your server's lyrics: ${err.message}`); }
      }
      const lines = await lrclib(song);
      log.debug(`[lyrics] "${song.title}": ${lines ? `from LRCLIB (${lines.length} lines)` : 'none found'}`);
      return lines ? { lines, source: 'LRCLIB' } : null;
    })();
    cache.set(k, p);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    p.then((r) => { if (!r) setTimeout(() => cache.get(k) === p && cache.delete(k), 10 * 60 * 1000); }); // (none: ask again later)
    return p;
  }

  return { find, lrclib };
}

module.exports = { createLyrics, parseLrc, lineAt, tidy };
