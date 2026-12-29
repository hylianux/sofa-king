'use strict';

// Plex: signing in with a code (plex.tv/link), finding your servers, and the same things we do
// with Jellyfin servers (Jump back in / Up next, "is it on my server?", the library, episodes,
// and playing in mpv with resume points and watched marks kept in step).
//
// Every function that takes a server returns things in the same shape as jellyfin.js, so the rest
// of the app doesn't need to know which kind of server it's talking to. A Plex server here is
// { id: 'plex-<machine id>', type: 'plex', name, url, token, userId: 'plex', machineId, owned }.
//
// The server's token is only ever sent to that server (as the X-Plex-Token header, never in an
// address), and the account's token only to plex.tv.

const os = require('os');
const { seasonOfPath, fileSort } = require('./extraseason');

const PLEX_TV = 'https://plex.tv';
const TIMEOUT = 10_000;
const MS = 1000;

const simplify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').replace(/^(the|a|an) /, '').trim();

function createPlex({ clientId, version, log = { debug() {} }, onAnswer = () => {} }) {
  const headers = (token) => ({
    Accept: 'application/json',
    'X-Plex-Product': 'SOFA King',
    'X-Plex-Version': version,
    'X-Plex-Client-Identifier': clientId(),
    'X-Plex-Device-Name': os.hostname() || 'TV',
    'X-Plex-Platform': 'Linux',
    'X-Plex-Device': 'TV',
    ...(token ? { 'X-Plex-Token': token } : {}),
  });

  async function req(base, pathname, { method = 'GET', token, query, timeout = TIMEOUT } = {}) {
    const url = new URL(base.replace(/\/+$/, '') + pathname);
    for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, v);
    const started = Date.now();
    let res;
    try {
      res = await fetch(url, { method, headers: headers(token), signal: AbortSignal.timeout(timeout) });
    } catch (err) {
      log.debug(`[plex] ${method} ${url.origin}${url.pathname} failed after ${Date.now() - started} ms: ${err.name === 'TimeoutError' ? `no answer in ${timeout / 1000} s` : err.message}`);
      onAnswer(url.origin, 'unreachable');
      throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
    }
    log.debug(`[plex] ${method} ${url.origin}${url.pathname} -> ${res.status} (${Date.now() - started} ms)`);
    onAnswer(url.origin, !token ? 'answered' : res.status === 401 || res.status === 403 ? 'unauthorized' : 'ok');
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('unauthorized'), { code: 'unauthorized', status: res.status });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: 'failed', status: res.status });
    const text = await res.text();
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  }
  const mc = (r) => (r && r.MediaContainer) || {};
  const get = (server, pathname, query) => req(server.url, pathname, { token: server.token, query });

  // ---------------------------------------------------------------- signing in (plex.tv/link)

  // A 4-character code for the person to enter at plex.tv/link.
  async function pinStart() {
    const r = await req(PLEX_TV, '/api/v2/pins', { method: 'POST' });
    if (!r || !r.id || !r.code) throw Object.assign(new Error('no code'), { code: 'failed' });
    return { id: r.id, code: r.code, expiresAt: Date.now() + (r.expiresIn || 900) * 1000 };
  }
  // null until the code has been entered; then the account's token.
  async function pinCheck(id) {
    const r = await req(PLEX_TV, `/api/v2/pins/${encodeURIComponent(id)}`);
    return (r && r.authToken) || null;
  }
  async function account(token) {
    const r = await req(PLEX_TV, '/api/v2/user', { token });
    return { userName: (r && (r.title || r.username)) || 'Plex', id: r && r.id };
  }

  // Your servers (yours and ones shared with you), each with the address that answers best:
  // on your network first, then over the internet, then through Plex's relay.
  async function servers(accountToken) {
    const r = await req(PLEX_TV, '/api/v2/resources', { token: accountToken, query: { includeHttps: '1', includeRelay: '1' } });
    const list = (Array.isArray(r) ? r : []).filter((d) => String(d.provides || '').split(',').includes('server'));
    return Promise.all(list.map(async (d) => {
      const conns = (d.connections || []).slice().sort((a, b) => rank(a) - rank(b));
      const url = await firstAnswering(conns.map((c) => c.uri), d.accessToken);
      return {
        id: `plex-${d.clientIdentifier}`, type: 'plex', name: d.name || 'Plex', machineId: d.clientIdentifier,
        token: d.accessToken || accountToken, userId: 'plex', owned: Boolean(d.owned),
        url: url || (conns[0] && conns[0].uri) || '', reachable: Boolean(url),
        addresses: conns.map((c) => c.uri).slice(0, 8),
      };
    }));
  }
  const rank = (c) => (c.relay ? 3 : c.local ? 0 : 1) + (c.protocol === 'https' ? 0 : 0.5);
  async function firstAnswering(uris, token) {
    for (const uri of uris) {
      try {
        await req(uri, '/identity', { token, timeout: 3500 });
        return uri;
      } catch { /* try the next */ }
    }
    return null;
  }
  // The server moved (a new address on your network, say)? Find one that answers.
  async function reconnect(server) {
    const url = await firstAnswering([server.url, ...(server.addresses || []).filter((u) => u !== server.url)], server.token);
    return url;
  }

  // ---------------------------------------------------------------- items, in Jellyfin's shape

  const TYPE = { movie: 'Movie', episode: 'Episode', show: 'Series', season: 'Season' };
  const tmdbOf = (it) => {
    for (const g of it.Guid || []) { const m = /^tmdb:\/\/(\d+)/.exec(g.id || ''); if (m) return Number(m[1]); }
    const m = /themoviedb:\/\/(\d+)/.exec(it.guid || '');
    return m ? Number(m[1]) : null;
  };
  function playable(it) {
    const ep = it.type === 'episode';
    const part = it.Media && it.Media[0] && it.Media[0].Part && it.Media[0].Part[0];
    return {
      id: String(it.ratingKey),
      type: TYPE[it.type] || it.type,
      name: it.title || '',
      series: ep ? it.grandparentTitle || null : null,
      seriesId: ep && it.grandparentRatingKey ? String(it.grandparentRatingKey) : null,
      season: ep ? it.parentIndex ?? null : null,
      episode: ep ? it.index ?? null : null,
      overview: it.summary || '',
      runtime: it.duration ? Math.round(it.duration / MS) : null,
      position: it.viewOffset ? Math.round(it.viewOffset / MS) : 0,
      played: (it.viewCount || 0) > 0 && !it.viewOffset,
      lastPlayed: it.lastViewedAt ? new Date(it.lastViewedAt * 1000).toISOString() : null,
      year: it.year || null,
      sortName: it.titleSort || it.title || '',
      tmdbId: tmdbOf(it),
      imdbId: ((it.Guid || []).map((g) => /^imdb:\/\/(tt\d+)/.exec(g.id || '')).find(Boolean) || [])[1] || null,
      rating: it.contentRating || null, // (for parental controls)
      // Which item's picture: a show's for its episodes.
      poster: ep ? (it.grandparentRatingKey ? String(it.grandparentRatingKey) : null) : String(it.ratingKey),
      partKey: part ? part.key : null,
      // (Every version's file, by Plex's id for it: see extras() below.)
      parts: Object.fromEntries((it.Media || []).filter((m) => m.Part && m.Part[0] && m.Part[0].key).map((m) => [String(m.id), m.Part[0].key])),
    };
  }

  async function sections(server, type) {
    const r = await get(server, '/library/sections');
    return (mc(r).Directory || []).filter((d) => !type || d.type === type);
  }

  // Which TMDB ids each server has, for titles a name search can't find (your copy's name can
  // differ from TMDB's). Read the first time it's needed, kept for half an hour.
  const ID_INDEX_AGE = 30 * 60 * 1000;
  const idIndexes = new Map(); // server id + kind -> { at, ready: Promise<Map(tmdbId -> item)> }
  function idIndex(server, type, libs) {
    const key = `${server.id}:${type}`;
    const have = idIndexes.get(key);
    if (have && Date.now() - have.at < ID_INDEX_AGE) return have.ready;
    const ready = Promise.all(libs.map((d) => get(server, `/library/sections/${d.key}/all`, { type: type === 'show' ? '2' : '1', includeGuids: '1' })))
      .then((all) => {
        const map = new Map();
        for (const r of all) for (const it of mc(r).Metadata || []) { const id = tmdbOf(it); if (id) map.set(id, it); }
        return map;
      });
    idIndexes.set(key, { at: Date.now(), ready });
    ready.catch(() => idIndexes.delete(key)); // (try again next time)
    return ready;
  }

  // Is this TMDB title on the server, by its TMDB id alone? (For search's "your services" filter.)
  async function hasTmdb(server, kind, tmdbId) {
    const type = kind === 'tv' ? 'show' : 'movie';
    const libs = await sections(server, type);
    return libs.length ? (await idIndex(server, type, libs)).has(Number(tmdbId)) : false;
  }

  // Is this TMDB title on this server? The TMDB id, or failing that name + year.
  async function findOn(server, { kind, tmdbId, title, year }) {
    const type = kind === 'tv' ? 'show' : 'movie';
    const libs = await sections(server, type);
    const found = [];
    await Promise.all(libs.map(async (d) => {
      const r = await get(server, `/library/sections/${d.key}/all`, { type: type === 'show' ? '2' : '1', title, includeGuids: '1' }).catch(() => null);
      found.push(...(mc(r).Metadata || []));
    }));
    let hit = found.find((it) => tmdbId && tmdbOf(it) === Number(tmdbId));
    if (!hit && tmdbId && libs.length) hit = (await idIndex(server, type, libs).catch(() => new Map())).get(Number(tmdbId));
    if (!hit) hit = found.find((it) => simplify(it.title) === simplify(title) && (!year || !it.year || String(it.year) === String(year)));
    if (!hit) return null;
    // Editions ("Toy Story {edition-RiffTrax}") are titles of their own with the same TMDB id.
    const id = tmdbOf(hit);
    const editions = id ? found.filter((it) => it !== hit && tmdbOf(it) === id && String(it.ratingKey) !== String(hit.ratingKey)).map((it) => String(it.ratingKey)) : [];
    return { serverId: server.id, serverName: server.name, itemId: String(hit.ratingKey), itemType: TYPE[hit.type], name: hit.title, ...(editions.length ? { editions } : {}) };
  }
  async function find(list, item) {
    const results = await Promise.allSettled(list.filter((s) => s.token && s.url).map((s) => findOn(s, item)));
    const matches = [];
    const problems = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) matches.push(r.value);
      if (r.status === 'rejected') problems.push({ serverId: list[i].id, code: r.reason.code });
    });
    return { matches, problems };
  }

  async function getItem(server, itemId) {
    const r = await get(server, `/library/metadata/${encodeURIComponent(itemId)}`, { includeGuids: '1' });
    const it = (mc(r).Metadata || [])[0];
    if (!it) throw Object.assign(new Error('gone'), { code: 'gone' });
    return playable(it);
  }

  async function seasons(server, seriesId) {
    const r = await get(server, `/library/metadata/${encodeURIComponent(seriesId)}/children`);
    return (mc(r).Metadata || []).filter((s) => s.type === 'season').map((s) => ({
      id: String(s.ratingKey), name: s.title, index: s.index ?? null,
      unplayed: s.leafCount != null ? s.leafCount - (s.viewedLeafCount || 0) : null,
    }));
  }
  async function episodes(server, seriesId, seasonId) {
    const r = await get(server, `/library/metadata/${encodeURIComponent(seasonId)}/children`);
    return (mc(r).Metadata || []).filter((e) => e.type === 'episode').map(playable);
  }
  async function allEpisodes(server, seriesId) {
    const r = await get(server, `/library/metadata/${encodeURIComponent(seriesId)}/allLeaves`);
    return (mc(r).Metadata || []).filter((e) => e.type === 'episode').map(playable);
  }
  // The next one to watch: partway through, or the first unwatched after the last one watched.
  async function nextUp(server, seriesId) {
    const all = await allEpisodes(server, seriesId);
    const partway = all.find((e) => e.position > 0);
    if (partway) return partway;
    let last = -1;
    all.forEach((e, i) => { if (e.played) last = i; });
    return all[last + 1] || null;
  }
  async function seriesTmdbId(server, seriesId) {
    const r = await get(server, `/library/metadata/${encodeURIComponent(seriesId)}`, { includeGuids: '1' });
    const it = (mc(r).Metadata || [])[0];
    return it ? tmdbOf(it) : null;
  }

  // "Continue watching": Plex's On Deck has both what you're partway through and the next episodes.
  async function onDeck(server, limit) {
    const r = await get(server, '/library/onDeck', { 'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit * 2), includeGuids: '1' });
    return (mc(r).Metadata || []).filter((it) => it.type === 'movie' || it.type === 'episode');
  }
  async function resumeItems(server, limit = 24) {
    return (await onDeck(server, limit)).filter((it) => it.viewOffset > 0).slice(0, limit).map(playable);
  }
  async function nextUpItems(server, limit = 24) {
    return (await onDeck(server, limit)).filter((it) => !it.viewOffset && it.type === 'episode').slice(0, limit).map(playable);
  }
  // The newest films or series on the server, newest first (each with when it was added).
  async function newest(server, { type, limit = 24 }) {
    const lists = await Promise.all((await sections(server, type === 'tv' ? 'show' : 'movie')).map((d) => get(server, `/library/sections/${d.key}/all`, {
      type: type === 'tv' ? '2' : '1', sort: 'addedAt:desc', includeGuids: '1',
      'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit),
    }).then((r) => mc(r).Metadata || [], () => [])));
    return lists.flat().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, limit)
      .map((it) => ({ ...playable(it), added: it.addedAt ? new Date(it.addedAt * 1000).toISOString() : null }));
  }
  // (Seeds for "Inspired by what you've watched": the films and shows you're watching now.)
  // Films watched since a moment (ms), with when (Plex's lastViewedAt is in seconds).
  async function watchedMoviesSince(server, since, limit = 60) {
    const out = [];
    for (const d of await sections(server, 'movie')) {
      const r = await get(server, `/library/sections/${d.key}/all`, {
        type: '1', sort: 'lastViewedAt:desc', 'viewCount>>': '0', includeGuids: '1',
        'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit),
      }).catch(() => null);
      for (const it of mc(r).Metadata || []) {
        const id = tmdbOf(it); const at = Number(it.lastViewedAt) * 1000;
        if (id && at >= since) out.push({ kind: 'movie', id, at });
      }
    }
    return out;
  }

  // Series watched since then (Plex keeps when a show was last watched on the show itself).
  async function watchedShowsSince(server, since, limit = 100) {
    const out = [];
    for (const d of await sections(server, 'show')) {
      const r = await get(server, `/library/sections/${d.key}/all`, {
        type: '2', sort: 'lastViewedAt:desc', includeGuids: '1',
        'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit),
      }).catch(() => null);
      for (const it of mc(r).Metadata || []) {
        const id = tmdbOf(it); const at = Number(it.lastViewedAt) * 1000;
        if (id && at >= since) out.push({ kind: 'tv', id, at });
      }
    }
    return out;
  }

  async function recentlyPlayedTmdb(server, limit = 12) {
    const items = await onDeck(server, limit);
    const seeds = [];
    for (const it of items) {
      if (it.type === 'movie' && tmdbOf(it)) seeds.push({ kind: 'movie', id: tmdbOf(it) });
      if (it.type === 'episode' && it.grandparentRatingKey) {
        const id = await seriesTmdbId(server, it.grandparentRatingKey).catch(() => null);
        if (id) seeds.push({ kind: 'tv', id });
      }
      if (seeds.length >= limit) break;
    }
    const seen = new Set();
    return seeds.filter((x) => !seen.has(x.kind + x.id) && seen.add(x.kind + x.id));
  }

  // Your whole library, alphabetically, a page at a time, across every library of that kind.
  // letter jumps to that letter (in the first library) and carries on from there.
  // With libraryId, just that library (one of libraries() below).
  async function library(server, { type, libraryId = null, start = 0, limit = 60, letter = null }) {
    const libs = libraryId ? (await sections(server)).filter((d) => String(d.key) === String(libraryId)) : await sections(server, type === 'tv' ? 'show' : 'movie');
    const ptype = libraryId && libs[0] ? libs[0].type : type === 'tv' ? 'show' : 'movie';
    let skip = start;
    const items = [];
    let total = 0;
    for (const d of libs) {
      let offset = 0;
      if (letter && /^[A-Z]$/.test(letter) && d === libs[0]) {
        const chars = mc(await get(server, `/library/sections/${d.key}/firstCharacter`, { type: ptype === 'show' ? '2' : '1' }).catch(() => null)).Directory || [];
        for (const c of chars) { if (String(c.title).toUpperCase() >= letter) break; offset += c.size || 0; }
      }
      const want = limit - items.length;
      const r = await get(server, `/library/sections/${d.key}/all`, {
        type: ptype === 'show' ? '2' : '1', sort: 'titleSort', includeGuids: '1',
        'X-Plex-Container-Start': String(offset + skip), 'X-Plex-Container-Size': String(Math.max(0, want)),
      });
      const size = (mc(r).totalSize ?? mc(r).size ?? 0) - offset;
      total += size;
      if (want > 0) items.push(...(mc(r).Metadata || []).map(playable));
      skip = Math.max(0, skip - size);
    }
    return { items, more: start + items.length < total };
  }

  // The libraries this account can see, by the names given on the server (films, shows and
  // "Other videos" ones, which Plex counts as film libraries). Music and photos are left out.
  async function libraries(server) {
    return (await sections(server)).filter((d) => d.type === 'movie' || d.type === 'show')
      .map((d) => ({ id: String(d.key), name: d.title || '', type: d.type === 'show' ? 'tv' : 'movie' }));
  }

  // ---------------------------------------------------------------- playing (in mpv)

  // The original file, straight from the server (mpv sends the token as a header).
  const streamUrl = (server, itemId, item, sourceId) => {
    const key = item && ((sourceId && item.parts && item.parts[sourceId]) || item.partKey);
    return key ? `${server.url}${key}` : null;
  };

  // ---------------------------------------------------------------- versions, sound tracks and extras
  //
  // The same shapes as jellyfin.js. Versions: the files in one title ("Toy Story (1995) - RiffTrax.mkv"
  // beside the film), named by what their file name adds, and its editions (titles of their own,
  // from findOn). Sound tracks in mpv's order. Extras: Plex's own list of the local ones.
  const EXTRA_KINDS = {
    trailer: 'Trailer', behindTheScenes: 'Behind the scenes', deletedScene: 'Deleted scene', featurette: 'Featurette',
    interview: 'Interview', sceneOrSample: 'Scene', short: 'Short', clip: 'Clip',
  };
  const plainName = (n) => String(n || '').replace(/\s*[[({][^\])}]*[\])}]/g, ' ').replace(/\s+/g, ' ').trim();
  const fileName = (f) => String(f || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  function versionsOf(it) {
    const media = (it.Media || []).filter((m) => m.Part && m.Part[0] && m.Part[0].key);
    const title = simplify(plainName(it.title));
    return media.map((m, i) => {
      const part = m.Part[0];
      // What the file name adds after the title ("RiffTrax"), else the edition's name, else the title.
      const plain = plainName(fileName(part.file));
      const words = plain.split(/\s+-\s+/);
      const added = media.length > 1 && words.length > 1 && simplify(words[0]) === title ? words.slice(1).join(' - ') : '';
      const res = m.videoResolution ? (/^\d+$/.test(m.videoResolution) ? `${m.videoResolution}p` : String(m.videoResolution).toUpperCase()) : '';
      return {
        itemId: String(it.ratingKey),
        sourceId: String(m.id),
        name: added || it.editionTitle || plainName(it.title) || `Version ${i + 1}`,
        res,
        minutes: m.duration ? Math.round(m.duration / MS / 60) : null,
        audio: (part.Stream || []).filter((x) => x.streamType === 2).map((x, j) => ({
          aid: j + 1,
          label: x.extendedDisplayTitle || x.displayTitle || x.title || `Track ${j + 1}`,
          isDefault: Boolean(x.default || x.selected),
        })),
      };
    });
  }
  async function extras(server, itemId, editions = []) {
    const [it, ex, ...others] = await Promise.all([
      details(server, itemId),
      get(server, `/library/metadata/${encodeURIComponent(itemId)}/extras`).catch(() => null),
      ...editions.slice(0, 8).map((id) => details(server, id).catch(() => null)),
    ]);
    const versions = [it, ...others].filter(Boolean).flatMap(versionsOf);
    // Two with the same name ("Toy Story" twice): their picture size tells them apart.
    for (const v of versions) if (v.res && versions.some((w) => w !== v && w.name === v.name)) v.name = `${v.name} · ${v.res}`;
    let list = localExtras(server, ex);
    // A show's page: only the extras for the whole show (each season's are with its episodes).
    let inSeasons = 0;
    if (it && it.type === 'show') {
      const g = await seriesExtras(server, itemId).catch(() => null);
      if (g) { list = g.series; inSeasons = Object.values(g.seasons).reduce((n, l) => n + l.length, 0); }
    }
    return { versions, extras: list, inSeasons };
  }
  // Plex's list of a title's extras, the local ones (files of your own) only.
  const localExtras = (server, ex) => (mc(ex).Metadata || [])
    .filter((x) => x.ratingKey && x.Media && x.Media[0] && x.Media[0].Part && x.Media[0].Part[0] && /^\/library\/parts\//.test(x.Media[0].Part[0].key || ''))
    .map((x) => ({
      itemId: String(x.ratingKey),
      name: x.title || 'Extra',
      kind: EXTRA_KINDS[x.subtype] || 'Extra',
      trailer: x.subtype === 'trailer',
      minutes: x.duration ? Math.max(1, Math.round(x.duration / MS / 60)) : null,
      seconds: x.duration ? Math.round(x.duration / MS) : null,
      picture: x.thumb ? `jfimg://${server.id}/Items/${x.ratingKey}/Images/Primary` : null,
      file: x.Media[0].Part[0].file || '',
      partKey: x.Media[0].Part[0].key,
    }));
  // A show's extras by season, as in jellyfin.js: each season's own list, plus the show's that sit
  // in a season's folder or are named "S02 …".
  async function seriesExtras(server, seriesId) {
    const extrasOf = (id) => get(server, `/library/metadata/${encodeURIComponent(id)}/extras`).catch(() => null);
    const [ex, seasonList] = await Promise.all([extrasOf(seriesId), seasons(server, seriesId).catch(() => [])]);
    const out = { series: [], seasons: {} };
    const seen = new Set();
    const put = (e, season) => {
      if (seen.has(e.itemId)) return;
      seen.add(e.itemId);
      e.season = season;
      if (season == null) out.series.push(e); else (out.seasons[season] = out.seasons[season] || []).push(e);
    };
    const numbers = new Set(seasonList.map((s) => s.index).filter((n) => n != null));
    for (let i = 0; i < seasonList.length; i += 6) {
      const got = await Promise.all(seasonList.slice(i, i + 6).map((s) => extrasOf(s.id)));
      got.forEach((r, j) => { const n = seasonList[i + j].index; for (const e of localExtras(server, r)) put(e, n ?? null); });
    }
    for (const e of localExtras(server, ex)) {
      const n = seasonOfPath(e.file);
      put(e, n != null && numbers.has(n) ? n : null);
    }
    out.series.sort(fileSort);
    for (const l of Object.values(out.seasons)) l.sort(fileSort);
    return out;
  }

  async function details(server, itemId) {
    const r = await get(server, `/library/metadata/${encodeURIComponent(itemId)}`, { includeMarkers: '1' });
    return (mc(r).Metadata || [])[0] || null;
  }
  // Intros and credits, when the server has found them (Plex Pass).
  async function segments(server, itemId) {
    try {
      const it = await details(server, itemId);
      return ((it && it.Marker) || [])
        .filter((m) => m.type === 'intro' || m.type === 'credits')
        .map((m) => ({ type: m.type, start: m.startTimeOffset / MS, end: m.endTimeOffset / MS }))
        .filter((g) => g.end > g.start);
    } catch { return []; }
  }
  async function playbackInfo(server, itemId, sourceId) {
    const it = await details(server, itemId);
    const media = (it && it.Media) || [];
    const m = media.find((x) => sourceId && String(x.id) === String(sourceId)) || media[0];
    const part = m && m.Part && m.Part[0];
    if (!part) throw Object.assign(new Error('no media'), { code: 'no-media' });
    const subtitles = (part.Stream || []).filter((s) => s.streamType === 3 && s.key).map((s) => `${server.url}${s.key}`);
    return { playSessionId: '', mediaSourceId: String(part.id), url: `${server.url}${part.key}`, subtitles, duration: it.duration || 0 };
  }
  // Tells Plex where you are, so its "continue watching" and watched marks stay right.
  function report(server, stage, { itemId, seconds, paused, duration }) {
    const state = stage === 'stopped' ? 'stopped' : paused ? 'paused' : 'playing';
    const time = Math.max(0, Math.round((seconds || 0) * MS));
    const p = get(server, '/:/timeline', {
      ratingKey: itemId, key: `/library/metadata/${itemId}`, state, time: String(time),
      ...(duration ? { duration: String(Math.round(duration)) } : {}),
    }).catch(() => {});
    // Most of the way through when it stops: mark it watched.
    if (stage === 'stopped' && duration && time >= duration * 0.9) {
      get(server, '/:/scrobble', { identifier: 'com.plexapp.plugins.library', key: itemId }).catch(() => {});
    }
    return p;
  }

  // ---------------------------------------------------------------- music
  //
  // Albums in your music libraries, in the same shape as subsonic.js (the Music tab's
  // "Your servers" buttons and shelves). Songs play in mpv with the token as a header.

  const albumOf = (server, it) => ({
    kind: 'album', serverId: server.id, serverName: server.name, itemId: String(it.ratingKey), title: it.title || '',
    artist: it.parentTitle || '', artists: [it.parentTitle].filter(Boolean), year: it.year ? String(it.year) : '',
    cover: `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(it.ratingKey)}/Images/Primary`,
    releaseTypes: [it.subtype || ''].filter(Boolean).map((t) => String(t).toLowerCase()), compilation: false, mbid: '', songs: it.leafCount || 0,
  });
  async function musicAlbums(server, { title, artist } = {}, limit = 30) {
    const libs = await sections(server, 'artist');
    const out = [];
    await Promise.all(libs.map(async (d) => {
      if (artist && !title) {
        // An artist's albums: find the artist, then their albums.
        const r = await get(server, `/library/sections/${d.key}/all`, { type: '8', title: artist }).catch(() => null);
        for (const a of (mc(r).Metadata || []).filter((x) => simplify(x.title) === simplify(artist))) {
          const c = await get(server, `/library/metadata/${a.ratingKey}/children`).catch(() => null);
          out.push(...(mc(c).Metadata || []).filter((x) => x.type === 'album').map((x) => albumOf(server, x)));
        }
        return;
      }
      const r = await get(server, `/library/sections/${d.key}/all`, { type: '9', title, 'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit) }).catch(() => null);
      out.push(...(mc(r).Metadata || []).map((x) => albumOf(server, x)));
    }));
    return out;
  }
  async function musicAlbum(server, id) {
    const [m, c] = await Promise.all([
      get(server, `/library/metadata/${encodeURIComponent(id)}`),
      get(server, `/library/metadata/${encodeURIComponent(id)}/children`),
    ]);
    const a = (mc(m).Metadata || [])[0];
    if (!a) throw Object.assign(new Error('gone'), { code: 'gone' });
    return {
      ...albumOf(server, a),
      tracks: (mc(c).Metadata || []).map((t) => {
        const part = t.Media && t.Media[0] && t.Media[0].Part && t.Media[0].Part[0];
        return { id: String(t.ratingKey), title: t.title || '', artist: t.originalTitle || t.grandparentTitle || '', n: t.index || 0, disc: t.parentIndex || 0, seconds: Math.round((t.duration || 0) / MS), url: part ? `${server.url}${part.key}` : null };
      }),
    };
  }
  // Songs by name (for playlists from elsewhere).
  async function musicSongs(server, title, limit = 15) {
    const libs = await sections(server, 'artist');
    const out = [];
    await Promise.all(libs.map(async (d) => {
      const r = await get(server, `/library/sections/${d.key}/all`, { type: '10', title, 'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit) }).catch(() => null);
      for (const t of mc(r).Metadata || []) {
        const part = t.Media && t.Media[0] && t.Media[0].Part && t.Media[0].Part[0];
        if (part) out.push({ id: String(t.ratingKey), title: t.title || '', artist: t.originalTitle || t.grandparentTitle || '', album: t.parentTitle || '', seconds: Math.round((t.duration || 0) / MS), url: `${server.url}${part.key}`, cover: t.parentRatingKey ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(t.parentRatingKey)}/Images/Primary` : '' });
      }
    }));
    return out;
  }
  // The search screen: artists, albums and songs whose names match some words.
  async function musicFind(server, query) {
    const libs = await sections(server, 'artist');
    const artists = [];
    await Promise.all(libs.map(async (d) => {
      const r = await get(server, `/library/sections/${d.key}/all`, { type: '8', title: query, 'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': '10' }).catch(() => null);
      artists.push(...(mc(r).Metadata || []).map((x) => ({
        kind: 'artist', name: x.title || '', picture: x.thumb ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(x.ratingKey)}/Images/Primary` : '', serverId: server.id,
      })));
    }));
    const [albums, songs] = await Promise.all([musicAlbums(server, { title: query }, 20), musicSongs(server, query, 30)]);
    return { artists, albums, songs };
  }
  async function musicRecent(server, limit = 30) {
    const libs = await sections(server, 'artist');
    const out = [];
    for (const d of libs) {
      const r = await get(server, `/library/sections/${d.key}/recentlyAdded`, { type: '9', 'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit) }).catch(() => null);
      out.push(...(mc(r).Metadata || []).filter((x) => x.type === 'album').map((x) => albumOf(server, x)));
    }
    return out;
  }

  // The Music Library: everything of one kind (see subsonic.js's library for the kinds). Plex
  // lists album artists only, so Artists and Album artists are the same here.
  async function musicLibrary(server, by, genre) {
    const libs = await sections(server, 'artist');
    const out = [];
    await Promise.all(libs.map(async (d) => {
      if (by === 'artists' || by === 'albumartists') {
        const r = await get(server, `/library/sections/${d.key}/all`, { type: '8' }).catch(() => null);
        out.push(...(mc(r).Metadata || []).map((x) => ({
          kind: 'artist', name: x.title || '', sortName: x.titleSort || '', serverId: server.id,
          picture: x.thumb ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(x.ratingKey)}/Images/Primary` : '',
        })));
      } else if (by === 'genres' && !genre) {
        const r = await get(server, `/library/sections/${d.key}/genre`, { type: '9' }).catch(() => null);
        out.push(...(mc(r).Directory || []).map((g) => ({ kind: 'genre', name: g.title || '', serverId: server.id })).filter((g) => g.name));
      } else {
        const q = { type: '9', sort: by === 'years' ? 'year,titleSort' : 'titleSort' };
        if (genre) {
          const gl = await get(server, `/library/sections/${d.key}/genre`, { type: '9' }).catch(() => null);
          const g = (mc(gl).Directory || []).find((x) => x.title === genre);
          if (!g) return;
          // (Its id: the key, or the genre= part of an address.)
          const m = /[?&]genre=([^&]+)/.exec(String(g.fastKey || g.key || ''));
          q.genre = m ? decodeURIComponent(m[1]) : String(g.key).replace(/^.*\//, '');
        }
        const r = await get(server, `/library/sections/${d.key}/all`, q).catch(() => null);
        out.push(...(mc(r).Metadata || []).filter((x) => x.type === 'album').map((x) => ({ ...albumOf(server, x), sortName: x.titleSort || '' })));
      }
    }));
    // (The same genre in two music libraries: once.)
    return by === 'genres' && !genre ? [...new Map(out.map((g) => [g.name, g])).values()] : out;
  }

  // Albums picked at random (the screen saver's covers).
  async function musicRandom(server, limit = 60) {
    const libs = await sections(server, 'artist');
    const out = [];
    for (const d of libs) {
      const r = await get(server, `/library/sections/${d.key}/all`, { type: '9', sort: 'random', 'X-Plex-Container-Start': '0', 'X-Plex-Container-Size': String(limit) }).catch(() => null);
      out.push(...(mc(r).Metadata || []).filter((x) => x.type === 'album').map((x) => albumOf(server, x)));
    }
    return out;
  }

  // Plex's own web app, at this title (when mpv isn't there to play it).
  const webUrl = (server, itemId) =>
    `https://app.plex.tv/desktop/#!/server/${encodeURIComponent(server.machineId)}/details?key=${encodeURIComponent(`/library/metadata/${itemId}`)}`;

  // A picture from the server, sized for us: a poster or a wide backdrop.
  // (size: a square that big instead, for the screen saver's album covers)
  const imagePath = (itemId, kind, size = 0) => {
    const src = `/library/metadata/${itemId}/${kind === 'Backdrop' ? 'art' : 'thumb'}`;
    const [w, h] = size ? [size, size] : kind === 'Backdrop' ? [1280, 720] : kind === 'Logo' ? [240, 120] : [300, 450];
    return `/photo/:/transcode?${new URLSearchParams({ url: src, width: String(w), height: String(h), minSize: '1', upscale: '1' })}`;
  };

  return {
    pinStart, pinCheck, account, servers, reconnect, find, hasTmdb, getItem, seasons, episodes, allEpisodes, nextUp, seriesTmdbId,
    musicRandom, resumeItems, nextUpItems, newest, recentlyPlayedTmdb, watchedMoviesSince, watchedShowsSince, library, libraries, streamUrl, segments, playbackInfo, report, webUrl, imagePath, extras, seriesExtras,
    headers, musicAlbums, musicAlbum, musicRecent, musicSongs, musicFind, musicLibrary,
  };
}

module.exports = { createPlex, simplify };
