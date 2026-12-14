'use strict';

// Navidrome, and every other server that speaks the Subsonic language (Gonic, Airsonic-Advanced,
// Ampache, LMS, Supysonic, Nextcloud Music...).
//
// Subsonic normally puts the sign-in in the web address. We send it as a form (POST) instead, with
// the sign-in in the body, which Navidrome and other OpenSubsonic servers accept. A server that
// only reads the address (found when it's added: the form is refused, the address works) gets the
// standard Subsonic way, and is marked `get` so it's remembered. Either way the sign-in only ever
// goes to that server, it's never in the log, and mpv never sees it (songs go through the app's
// relay). We don't keep your password either: only a one-way scrambled form of it (a "token") and
// the random "salt" used to make it, which the server checks without needing the password again.

const crypto = require('crypto');
const { tidy } = require('./lyrics');

const API_VERSION = '1.16.1';
const CLIENT = 'SOFAKing';
const TIMEOUT = 12000;

function createSubsonic({ log = { debug() {} } } = {}) {
  // "my-server" -> "http://my-server:4533"; keeps an explicit scheme, port or path.
  function normalize(input) {
    let s = String(input || '').trim();
    if (!s) return null;
    const typedScheme = /^https?:\/\//i.test(s);
    if (!typedScheme) s = `http://${s}`;
    let u;
    try { u = new URL(s); } catch { return null; }
    if (!u.hostname || /\s/.test(u.hostname)) return null;
    if (!typedScheme && !u.port && (u.pathname === '/' || u.pathname === '')) u.port = '4533';
    return u.toString().replace(/\/+$/, '').replace(/\/app$/i, '');
  }

  const signIn = (password) => {
    const salt = crypto.randomBytes(8).toString('hex');
    return { salt, token: crypto.createHash('md5').update(String(password) + salt).digest('hex') };
  };

  function form(server, params) {
    const body = new URLSearchParams({ u: server.user, t: server.token, s: server.salt, v: API_VERSION, c: CLIENT, f: 'json' });
    for (const [k, v] of Object.entries(params || {})) {
      if (v == null) continue;
      if (Array.isArray(v)) for (const x of v) body.append(k, x);
      else body.set(k, String(v));
    }
    return body;
  }

  // The request itself: a form, or (for servers marked `get`) the same thing in the address.
  function send(server, method, params, headers, extra = {}) {
    if (server.get) return fetch(`${server.url}/rest/${method}?${form(server, params)}`, { headers, ...extra });
    return fetch(`${server.url}/rest/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: form(server, params), ...extra,
    });
  }

  // A request that answers with JSON.
  async function call(server, method, params = {}, { timeout = TIMEOUT } = {}) {
    const started = Date.now();
    let res;
    try {
      res = await send(server, method, params, { Accept: 'application/json' }, { signal: AbortSignal.timeout(timeout) });
    } catch (err) {
      log.debug(`[subsonic] ${method} at ${server.url} failed: ${err.name === 'TimeoutError' ? 'no answer' : err.message}`);
      throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
    }
    log.debug(`[subsonic] ${method} -> ${res.status} (${Date.now() - started} ms)`);
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: res.status === 404 ? 'not-subsonic' : 'failed' });
    let j;
    try { j = await res.json(); } catch { throw Object.assign(new Error('not json'), { code: 'not-subsonic' }); }
    const r = j && j['subsonic-response'];
    if (!r) throw Object.assign(new Error('not subsonic'), { code: 'not-subsonic' });
    if (r.status !== 'ok') {
      const code = r.error && r.error.code;
      // 10: something missing (a server that didn't read the form); 40: wrong name or password;
      // 41: this server can't check a scrambled sign-in (it wants the password itself, which we
      // don't keep); 50: not allowed.
      const why = code === 41 ? 'no-token' : code === 40 || code === 50 ? 'unauthorized' : 'failed';
      throw Object.assign(new Error((r.error && r.error.message) || 'failed'), { code: why, subsonicCode: code });
    }
    return r;
  }

  // Checks the address and sign-in. Answers the server's details, to be saved (without the password).
  async function connect(url, user, password) {
    const base = normalize(url);
    if (!base) throw Object.assign(new Error('bad address'), { code: 'bad-address' });
    const auth = signIn(password);
    const server = { url: base, user: String(user || '').trim(), ...auth };
    let r;
    try {
      r = await call(server, 'ping');
    } catch (err) {
      // Refused as a form: maybe it only reads the address (older Subsonic servers).
      if (err.code === 'unreachable') throw err;
      try { r = await call({ ...server, get: true }, 'ping'); } catch { throw err; }
      server.get = true;
      log.debug('[subsonic] this server reads the sign-in from the address only');
    }
    let host = base;
    try { host = new URL(base).hostname; } catch { /* keep the address */ }
    const kind = r.type ? r.type.charAt(0).toUpperCase() + r.type.slice(1) : 'Subsonic';
    return {
      id: `sub-${crypto.createHash('sha1').update(`${base}|${server.user}`).digest('hex').slice(0, 12)}`,
      type: 'subsonic', name: `${kind} on ${host}`, kind, version: r.serverVersion || r.version || '', ...server, get: Boolean(server.get),
    };
  }

  async function folders(server) {
    const r = await call(server, 'getMusicFolders');
    return ((r.musicFolders && r.musicFolders.musicFolder) || []).map((f) => ({ id: String(f.id), name: f.name || `Folder ${f.id}` }));
  }

  // The folders to look in: the ones you picked, or all of them.
  const folderIds = (server) => (Array.isArray(server.folders) && server.folders.length ? server.folders : [null]);

  const albumOf = (server, a) => ({
    kind: 'album', serverId: server.id, serverName: server.name, itemId: String(a.id), title: a.name || a.title || '', artist: a.artist || a.displayArtist || '',
    artists: [...new Set([...(a.artists || []), ...(a.albumArtists || [])].map((x) => x.name).filter(Boolean))],
    year: a.year ? String(a.year) : '', cover: a.coverArt ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(a.coverArt)}/Images/Primary` : '',
    releaseTypes: (a.releaseTypes || []).map((t) => String(t).toLowerCase()), compilation: Boolean(a.isCompilation), mbid: a.musicBrainzId || '',
    songs: a.songCount || 0, version: a.version || '', explicit: a.explicitStatus === 'explicit',
  });

  async function searchAlbums(server, query, count = 30) {
    const out = [];
    for (const folder of folderIds(server)) {
      const r = await call(server, 'search3', { query, albumCount: count, artistCount: 0, songCount: 0, musicFolderId: folder });
      out.push(...((r.searchResult3 && r.searchResult3.album) || []).map((a) => albumOf(server, a)));
    }
    return out;
  }

  // Every album an artist is on: their own, and ones that credit them (tributes tagged with the
  // artist among the album artists, for example).
  async function artistAlbums(server, name) {
    const out = new Map();
    for (const folder of folderIds(server)) {
      const r = await call(server, 'search3', { query: name, artistCount: 10, albumCount: 0, songCount: 0, musicFolderId: folder });
      const artists = ((r.searchResult3 && r.searchResult3.artist) || []).filter((a) => sameName(a.name, name));
      for (const a of artists) {
        const g = await call(server, 'getArtist', { id: a.id });
        for (const al of (g.artist && g.artist.album) || []) out.set(String(al.id), albumOf(server, al));
      }
    }
    return [...out.values()];
  }

  async function album(server, id) {
    const r = await call(server, 'getAlbum', { id });
    const a = r.album || {};
    return {
      ...albumOf(server, a),
      tracks: (a.song || []).map((s) => ({
        id: String(s.id), title: s.title || '', artist: s.artist || '', n: s.track || 0, disc: s.discNumber || 0, seconds: s.duration || 0, explicit: s.explicitStatus === 'explicit',
      })),
    };
  }

  // Songs by name (for playlists from elsewhere: which of these songs do you have?).
  async function searchSongs(server, query, count = 15) {
    const out = [];
    for (const folder of folderIds(server)) {
      const r = await call(server, 'search3', { query, songCount: count, albumCount: 0, artistCount: 0, musicFolderId: folder });
      out.push(...((r.searchResult3 && r.searchResult3.song) || []).map((s) => ({
        id: String(s.id), title: s.title || '', artist: s.artist || '', album: s.album || '', seconds: s.duration || 0, explicit: s.explicitStatus === 'explicit',
        cover: s.coverArt ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(s.coverArt)}/Images/Primary` : '',
      })));
    }
    return out;
  }

  // The search screen: artists, albums and songs matching some words, in one ask per folder.
  async function find(server, query) {
    const out = { artists: [], albums: [], songs: [] };
    const pic = (id) => (id ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(id)}/Images/Primary` : '');
    for (const folder of folderIds(server)) {
      const r = await call(server, 'search3', { query, artistCount: 10, albumCount: 20, songCount: 30, musicFolderId: folder });
      const res = r.searchResult3 || {};
      out.artists.push(...(res.artist || []).map((a) => ({ kind: 'artist', name: a.name || '', picture: pic(a.coverArt), serverId: server.id })));
      out.albums.push(...(res.album || []).map((a) => albumOf(server, a)));
      out.songs.push(...(res.song || []).map((x) => ({
        id: String(x.id), title: x.title || '', artist: x.artist || x.displayArtist || '', album: x.album || '', seconds: x.duration || 0, cover: pic(x.coverArt), explicit: x.explicitStatus === 'explicit',
      })));
    }
    return out;
  }

  async function recent(server, size = 30) {
    const out = [];
    for (const folder of folderIds(server)) {
      const r = await call(server, 'getAlbumList2', { type: 'newest', size, musicFolderId: folder });
      out.push(...((r.albumList2 && r.albumList2.album) || []).map((a) => albumOf(server, a)));
    }
    return out;
  }

  // Albums picked at random (the screen saver's covers).
  async function random(server, size = 60) {
    const out = [];
    for (const folder of folderIds(server)) {
      const r = await call(server, 'getAlbumList2', { type: 'random', size, musicFolderId: folder });
      out.push(...((r.albumList2 && r.albumList2.album) || []).map((a) => albumOf(server, a)));
    }
    return out;
  }

  // The Music Library: everything of one kind, for browsing A to Z (or by year).
  //   by: 'artists' (everyone on a song), 'albumartists', 'albums', 'years' (albums, oldest first),
  //   'genres'; with a genre, that genre's albums.
  // (Asked in pages of 500, up to 20,000; the app sorts them itself.)
  const LIB_PAGE = 500; const LIB_MAX = 20000;
  async function library(server, by, genre) {
    const pic = (id) => (id ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(id)}/Images/Primary` : '');
    const artistOf = (a) => ({ kind: 'artist', name: a.name || '', sortName: a.sortName || '', picture: pic(a.coverArt), serverId: server.id, albums: a.albumCount || 0 });
    const out = [];
    for (const folder of folderIds(server)) {
      if (by === 'genres' && !genre) {
        const r = await call(server, 'getGenres');
        for (const g of (r.genres && r.genres.genre) || []) {
          const name = g.value != null ? g.value : g.name;
          if (name && (g.albumCount || 0) > 0) out.push({ kind: 'genre', name: String(name), albums: g.albumCount || 0, serverId: server.id });
        }
        break; // (genres aren't per folder)
      }
      if (by === 'albumartists') {
        const r = await call(server, 'getArtists', { musicFolderId: folder });
        for (const ix of (r.artists && r.artists.index) || []) out.push(...(ix.artist || []).map(artistOf));
        continue;
      }
      for (let offset = 0; offset < LIB_MAX; offset += LIB_PAGE) {
        let got;
        if (by === 'artists') {
          // Everyone the server knows (an empty search lists them all; some servers only list
          // album artists here too).
          const r = await call(server, 'search3', { query: '', artistCount: LIB_PAGE, artistOffset: offset, albumCount: 0, songCount: 0, musicFolderId: folder });
          got = (r.searchResult3 && r.searchResult3.artist) || [];
          out.push(...got.map(artistOf));
        } else {
          const params = genre ? { type: 'byGenre', genre } : by === 'years' ? { type: 'byYear', fromYear: 0, toYear: 9999 } : { type: 'alphabeticalByName' };
          const r = await call(server, 'getAlbumList2', { ...params, size: LIB_PAGE, offset, musicFolderId: folder });
          got = (r.albumList2 && r.albumList2.album) || [];
          out.push(...got.map((a) => ({ ...albumOf(server, a), sortName: a.sortName || '' })));
        }
        if (got.length < LIB_PAGE) break;
      }
    }
    return out;
  }

  // The raw response for a song or a picture (for the app's own little relay; see main.js).
  const fetchRaw = (server, method, params, headers = {}) => send(server, method, params, headers);
  const cover = (server, id, size = 500) => fetchRaw(server, 'getCoverArt', { id, size }, { Accept: 'image/*' });
  const stream = (server, id, range) => fetchRaw(server, 'stream', { id, format: 'raw' }, range ? { Range: range } : {});

  // Tells the server what's playing (submission false) and what was played (true), for its
  // "now playing" and play counts.
  const scrobble = (server, id, submission) => call(server, 'scrobble', { id, submission: Boolean(submission), time: Date.now() }).catch(() => {});

  // A song's timed lyrics (OpenSubsonic's songLyrics: from its tags or a .lrc file beside it), as
  // [{ t, text }] in seconds, or null. Servers without it say so with an error: also null.
  async function lyrics(server, id) {
    let r;
    try { r = await call(server, 'getLyricsBySongId', { id }); } catch { return null; }
    const all = (r.lyricsList && r.lyricsList.structuredLyrics) || [];
    const timed = all.find((l) => l && l.synced && Array.isArray(l.line) && l.line.length);
    if (!timed) return null;
    const offset = Number(timed.offset) || 0; // (milliseconds; positive means the words come earlier)
    return tidy(timed.line.map((l) => ({ t: Math.max(0, ((Number(l.start) || 0) - offset) / 1000), text: l.value })));
  }

  return { normalize, connect, folders, searchAlbums, searchSongs, find, artistAlbums, album, recent, random, library, cover, stream, scrobble, lyrics };
}

const sameName = (a, b) => String(a || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === String(b || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

module.exports = { createSubsonic };
