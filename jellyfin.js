'use strict';

// Talks to your Jellyfin servers: finds them on the network, signs in (Quick Connect or
// username/password), checks whether a title is in a library, and asks Jellyfin Desktop to
// show it. Tokens are kept in the app's own config file.

const dgram = require('dgram');
const os = require('os');
const { tidy } = require('./lyrics');
const { seasonOfPath, fileSort } = require('./extraseason');
const { isMusic } = require('./livetv');

const CLIENT = 'SOFA King';
const TIMEOUT = 8000;

// A server that doesn't answer is left alone for a while (DOWN_FOR, growing to DOWN_MAX), so every
// screen that asks all your servers doesn't wait 8 s on it each time; it's asked again quietly in
// the background, and is back as soon as it answers.
const DOWN_FOR = 60 * 1000;
const DOWN_MAX = 10 * 60 * 1000;

// onAnswer(origin, state): how each server answered ('ok', 'unreachable', 'unauthorized'), for the
// connection indicator (Home and Settings).
function createJellyfin({ deviceId, version, log = { debug() {}, info() {} }, indexFile = null, onAnswer = () => {} }) {
  const deviceName = os.hostname() || 'TV';

  const authHeader = (token) =>
    `MediaBrowser Client="${CLIENT}", Device="${deviceName}", DeviceId="${deviceId()}", Version="${version}"` +
    (token ? `, Token="${token}"` : '');

  const down = new Map(); // address -> { until, wait, checking }
  function stillDown(origin) {
    const d = down.get(origin);
    if (!d) return false;
    if (Date.now() >= d.until && !d.checking) {
      // Time to look again, in the background (nobody waits on it).
      d.checking = true;
      fetch(`${origin}/System/Info/Public`, { signal: AbortSignal.timeout(5000) })
        .then((r) => { if (r.ok || r.status < 500) { down.delete(origin); log.info(`[jellyfin] ${new URL(origin).host} is answering again`); onAnswer(origin, 'answered'); } else throw new Error(); })
        .catch(() => { d.wait = Math.min(DOWN_MAX, d.wait * 2); d.until = Date.now() + d.wait; })
        .finally(() => { d.checking = false; });
    }
    return true;
  }

  async function req(base, pathname, { method = 'GET', token, body, query, timeout = TIMEOUT, always = false } = {}) {
    const url = new URL(base.replace(/\/+$/, '') + pathname);
    // (Not answering lately: don't wait on it. "always": adding or checking a server, which must try.)
    if (!always && stillDown(url.origin)) throw Object.assign(new Error('unreachable'), { code: 'unreachable', skipped: true });
    for (const [k, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(k, v);
    const headers = { Authorization: authHeader(token), 'X-Emby-Authorization': authHeader(token), Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    let res;
    const started = Date.now();
    try {
      res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeout) });
    } catch (err) {
      log.debug(`[jellyfin] ${method} ${url.origin}${url.pathname} failed after ${Date.now() - started} ms: ${err.name === 'TimeoutError' ? `no answer in ${timeout / 1000} s` : err.message}`);
      if (!down.has(url.origin)) {
        down.set(url.origin, { until: Date.now() + DOWN_FOR, wait: DOWN_FOR, checking: false });
        log.info(`[jellyfin] ${url.host} isn't answering: not waiting on it for now (it's checked again in the background)`);
      }
      onAnswer(url.origin, 'unreachable');
      throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
    }
    if (down.delete(url.origin)) log.info(`[jellyfin] ${url.host} is answering again`);
    // (Refused only for live TV: signed in all right, but the account isn't allowed to watch it there.)
    const notAllowed = token && res.status === 403 && /^\/LiveTv\//i.test(pathname);
    onAnswer(url.origin, notAllowed ? 'ok' : !token ? 'answered' : res.status === 401 || res.status === 403 ? 'unauthorized' : 'ok');
    log.debug(`[jellyfin] ${method} ${url.origin}${url.pathname} -> ${res.status} (${Date.now() - started} ms)`);
    if (notAllowed) throw Object.assign(new Error('not allowed'), { code: 'not-allowed', status: 403 });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('unauthorized'), { code: 'unauthorized', status: res.status });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: 'failed', status: res.status });
    const text = await res.text();
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  }

  // "192.168.1.5" -> "http://192.168.1.5:8096"; keeps an explicit scheme, port or path.
  function normalize(input) {
    let s = String(input || '').trim();
    if (!s) return null;
    const typedScheme = /^https?:\/\//i.test(s);
    if (!typedScheme) s = `http://${s}`;
    let u;
    try { u = new URL(s); } catch { return null; }
    if (/\s/.test(u.hostname) || !u.hostname) return null;
    // A bare address gets Jellyfin's usual port; "http://..." typed in full is taken as given.
    if (!typedScheme && !u.port && (u.pathname === '/' || u.pathname === '')) u.port = '8096';
    return u.toString().replace(/\/+$/, '').replace(/\/web$/i, '');
  }

  async function publicInfo(url) {
    const base = normalize(url);
    if (!base) throw Object.assign(new Error('bad address'), { code: 'bad-address' });
    const info = await req(base, '/System/Info/Public', { always: true });
    if (!info || !info.Id) throw Object.assign(new Error('not jellyfin'), { code: 'not-jellyfin' });
    return { id: info.Id, name: info.ServerName || 'Jellyfin', version: info.Version || '', url: base };
  }

  // Servers on this network answer a UDP broadcast on port 7359. Also try this computer itself.
  async function discover() {
    const found = new Map();
    const add = (s) => { if (s && s.id && !found.has(s.id)) found.set(s.id, s); };

    const udp = new Promise((resolve) => {
      let sock;
      try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { return resolve(); }
      sock.on('error', () => { try { sock.close(); } catch { /* closed */ } resolve(); });
      sock.on('message', (msg) => {
        try {
          const j = JSON.parse(msg.toString('utf8'));
          if (j.Id && j.Address) add({ id: j.Id, name: j.Name || 'Jellyfin', url: normalize(j.Address) });
        } catch { /* not for us */ }
      });
      sock.bind(0, () => {
        try {
          sock.setBroadcast(true);
          sock.send('who is JellyfinServer?', 7359, '255.255.255.255');
        } catch { /* no broadcast here */ }
        setTimeout(() => { try { sock.close(); } catch { /* closed */ } resolve(); }, 2500);
      });
    });
    const local = publicInfo('http://localhost:8096').then(add, () => {});
    await Promise.all([udp, local]);
    return [...found.values()];
  }

  // ---------------------------------------------------------------- signing in

  async function quickConnectStart(url) {
    const base = normalize(url);
    const enabled = await req(base, '/QuickConnect/Enabled', { always: true }).catch(() => false);
    if (enabled !== true) return { error: 'qc-off' };
    const r = await req(base, '/QuickConnect/Initiate', { method: 'POST', always: true });
    return { code: r.Code, secret: r.Secret };
  }

  async function quickConnectCheck(url, secret) {
    const r = await req(normalize(url), '/QuickConnect/Connect', { query: { secret }, always: true });
    return Boolean(r && r.Authenticated);
  }

  const session = (r) => ({ token: r.AccessToken, userId: r.User && r.User.Id, userName: r.User && r.User.Name });

  async function quickConnectFinish(url, secret) {
    return session(await req(normalize(url), '/Users/AuthenticateWithQuickConnect', { method: 'POST', body: { Secret: secret } }));
  }

  async function signIn(url, username, password) {
    return session(await req(normalize(url), '/Users/AuthenticateByName', { method: 'POST', body: { Username: username, Pw: password }, always: true }));
  }

  // ---------------------------------------------------------------- finding a title

  const simplify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  async function itemsQuery(server, query) {
    try {
      return await req(server.url, '/Items', { token: server.token, query: { ...query, userId: server.userId } });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
      return req(server.url, `/Users/${server.userId}/Items`, { token: server.token, query }); // older servers
    }
  }

  // Which TMDB ids each server has, for titles a name search can't find: your copy's name can
  // differ from TMDB's ("Christmas Vacation" on the server, "National Lampoon's Christmas
  // Vacation" on TMDB) even when it was identified with TMDB. Read in one go (names and ids only,
  // about 1.5 MB for 3,000 titles), saved to indexFile, and read again in the background once it's
  // half an hour old: after a restart the saved one is used straight away.
  const ID_INDEX_AGE = 30 * 60 * 1000;
  const idIndexes = new Map(); // server id -> { at, ready: Promise<Map("movie:5825" -> item)>, refreshing }
  let saved = null; // server id -> { at, items: [[key, Id, Type, Name]] }, from indexFile
  const fs = require('fs');
  function savedIndexes() {
    if (saved) return saved;
    saved = {};
    if (indexFile) { try { saved = JSON.parse(fs.readFileSync(indexFile, 'utf8')) || {}; } catch { /* none yet */ } }
    return saved;
  }
  let saveTimer = null;
  function saveIndexes() {
    if (!indexFile) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const tmp = `${indexFile}.tmp`;
      fs.promises.writeFile(tmp, JSON.stringify(saved)).then(() => fs.promises.rename(tmp, indexFile)).catch(() => {});
    }, 2000);
  }
  const mapOf = (rows) => new Map(rows.map(([key, Id, Type, Name]) => [key, { Id, Type, Name }]));
  function readIndex(server) {
    return itemsQuery(server, {
      includeItemTypes: 'Movie,Series', recursive: 'true', fields: 'ProviderIds', enableImages: 'false', enableUserData: 'false',
    }).then((r) => {
      const rows = [];
      for (const it of (r && r.Items) || []) {
        const ids = it.ProviderIds || {};
        const id = ids.Tmdb || ids.tmdb || ids.TMDB;
        if (id) rows.push([`${it.Type === 'Series' ? 'tv' : 'movie'}:${id}`, it.Id, it.Type, it.Name]);
      }
      savedIndexes()[server.id] = { at: Date.now(), items: rows };
      saveIndexes();
      return mapOf(rows);
    });
  }
  function idIndex(server) {
    const have = idIndexes.get(server.id);
    if (have && Date.now() - have.at < ID_INDEX_AGE) return have.ready;
    // Old (or from an earlier run): use it now, and read a fresh one in the background.
    const old = have || (savedIndexes()[server.id] && { at: savedIndexes()[server.id].at, ready: Promise.resolve(mapOf(savedIndexes()[server.id].items || [])) });
    if (old) {
      idIndexes.set(server.id, old);
      if (Date.now() - old.at < ID_INDEX_AGE) return old.ready; // (saved recently: as good as new)
      if (!old.refreshing) {
        old.refreshing = true;
        readIndex(server).then((map) => idIndexes.set(server.id, { at: Date.now(), ready: Promise.resolve(map) }))
          .catch(() => {}).finally(() => { old.refreshing = false; });
      }
      return old.ready;
    }
    const ready = readIndex(server);
    idIndexes.set(server.id, { at: Date.now(), ready });
    ready.catch(() => idIndexes.delete(server.id)); // (try again next time)
    return ready;
  }

  // Is this TMDB title on the server, by its TMDB id alone? (For search's "your services" filter.)
  async function hasTmdb(server, kind, tmdbId) {
    return (await idIndex(server)).has(`${kind === 'tv' ? 'tv' : 'movie'}:${tmdbId}`);
  }

  // Is this TMDB title in this server's libraries? Matches the TMDB id, or failing that name + year.
  async function findOn(server, { kind, tmdbId, title, year }) {
    const r = await itemsQuery(server, {
      searchTerm: title,
      includeItemTypes: kind === 'tv' ? 'Series' : 'Movie',
      recursive: 'true',
      fields: 'ProviderIds,ProductionYear',
      limit: '25',
    });
    const items = (r && r.Items) || [];
    const tmdb = (it) => {
      const ids = it.ProviderIds || {};
      return String(ids.Tmdb || ids.tmdb || ids.TMDB || '');
    };
    let hit = items.find((it) => tmdb(it) === String(tmdbId));
    if (!hit && tmdbId) hit = (await idIndex(server).catch(() => new Map())).get(`${kind === 'tv' ? 'tv' : 'movie'}:${tmdbId}`);
    if (!hit) hit = items.find((it) => simplify(it.Name) === simplify(title) && (!year || !it.ProductionYear || String(it.ProductionYear) === String(year)));
    return hit ? { serverId: server.id, serverName: server.name, itemId: hit.Id, itemType: hit.Type, name: hit.Name } : null;
  }

  async function find(servers, item) {
    const results = await Promise.allSettled(servers.filter((s) => s.token).map((s) => findOn(s, item)));
    const matches = [];
    const problems = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) matches.push(r.value);
      if (r.status === 'rejected') problems.push({ serverId: servers[i].id, code: r.reason.code });
    });
    return { matches, problems };
  }

  // ---------------------------------------------------------------- showing it in Jellyfin Desktop

  const DESKTOP_CLIENT = /jellyfin (desktop|media player)/i;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Jellyfin's remote control: find this computer's Jellyfin Desktop session and tell it to
  // show the title. Keeps trying while the app starts up.
  async function showInDesktop(server, { itemId, itemType, name }, waitMs = 25000) {
    const until = Date.now() + waitMs;
    while (Date.now() < until) {
      let sessions = [];
      try {
        sessions = await req(server.url, '/Sessions', { token: server.token, query: { controllableByUserId: server.userId, activeWithinSeconds: '120' } }) || [];
      } catch { /* server busy */ }
      const mine = sessions
        .filter((s) => DESKTOP_CLIENT.test(s.Client || '') && s.SupportsRemoteControl !== false)
        .sort((a, b) => (b.DeviceName === deviceName) - (a.DeviceName === deviceName) ||
          new Date(b.LastActivityDate || 0) - new Date(a.LastActivityDate || 0));
      if (mine.length) {
        await req(server.url, `/Sessions/${mine[0].Id}/Viewing`, {
          method: 'POST', token: server.token, query: { itemType, itemId, itemName: name },
        });
        return true;
      }
      await sleep(1500);
    }
    return false;
  }

  // For the web player: sign it in with our token so it opens straight to the title.
  function webSignInScript(server) {
    const J = JSON.stringify;
    return `(() => { try {
      const key = 'jellyfin_credentials';
      const creds = JSON.parse(localStorage.getItem(key) || '{"Servers":[]}');
      creds.Servers = creds.Servers || [];
      let s = creds.Servers.find((x) => x.Id === ${J(server.id)});
      if (s && s.AccessToken) return false;
      if (!s) { s = { Id: ${J(server.id)} }; creds.Servers.push(s); }
      Object.assign(s, { Name: ${J(server.name)}, ManualAddress: ${J(server.url)}, LastConnectionMode: 2,
        UserId: ${J(server.userId)}, AccessToken: ${J(server.token)}, DateLastAccessed: Date.now() });
      localStorage.setItem(key, JSON.stringify(creds));
      return true;
    } catch (e) { return false; } })()`;
  }

  const webUrl = (server, itemId) => `${server.url}/web/#/details?id=${encodeURIComponent(itemId)}&serverId=${encodeURIComponent(server.id)}`;

  // ---------------------------------------------------------------- library and playback

  const TICKS = 10_000_000; // Jellyfin counts time in 100-nanosecond ticks

  // One shape for movies and episodes, with where the person got to.
  function playable(it) {
    const ud = it.UserData || {};
    return {
      id: it.Id,
      type: it.Type,
      name: it.Name,
      series: it.SeriesName || null,
      seriesId: it.SeriesId || null,
      season: it.ParentIndexNumber ?? null,
      episode: it.IndexNumber ?? null,
      overview: it.Overview || '',
      runtime: it.RunTimeTicks ? Math.round(it.RunTimeTicks / TICKS) : null,
      position: ud.PlaybackPositionTicks ? Math.round(ud.PlaybackPositionTicks / TICKS) : 0,
      played: Boolean(ud.Played),
      lastPlayed: ud.LastPlayedDate || null,
      year: it.ProductionYear || null,
      sortName: it.SortName || it.Name || '',
      tmdbId: Number((it.ProviderIds || {}).Tmdb || (it.ProviderIds || {}).tmdb) || null,
      imdbId: /^tt\d+$/.test((it.ProviderIds || {}).Imdb || '') ? it.ProviderIds.Imdb : null,
      rating: it.OfficialRating || null, // (for parental controls)
      // Which item's poster to show: a show's poster for its episodes.
      poster: it.Type === 'Episode'
        ? (it.SeriesPrimaryImageTag && it.SeriesId ? it.SeriesId : null)
        : ((it.ImageTags && it.ImageTags.Primary) ? it.Id : null),
    };
  }

  async function getItem(server, itemId) {
    let it;
    try {
      it = await req(server.url, `/Items/${itemId}`, { token: server.token, query: { userId: server.userId } });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
      it = await req(server.url, `/Users/${server.userId}/Items/${itemId}`, { token: server.token }); // older servers
    }
    return playable(it);
  }

  async function seasons(server, seriesId) {
    const r = await req(server.url, `/Shows/${seriesId}/Seasons`, { token: server.token, query: { userId: server.userId } });
    return ((r && r.Items) || []).map((s) => ({
      id: s.Id, name: s.Name, index: s.IndexNumber ?? null,
      unplayed: s.UserData ? s.UserData.UnplayedItemCount ?? null : null,
    }));
  }

  async function episodes(server, seriesId, seasonId) {
    const r = await req(server.url, `/Shows/${seriesId}/Episodes`, {
      token: server.token, query: { userId: server.userId, seasonId, fields: 'Overview' },
    });
    return ((r && r.Items) || []).map(playable);
  }

  // ---------------------------------------------------------------- home rows and library

  const ROW_FIELDS = 'PrimaryImageAspectRatio,ProductionYear,SortName,ProviderIds,Overview';

  // "Jump back in": things you stopped partway through.
  async function resumeItems(server, limit = 24) {
    const query = { userId: server.userId, limit: String(limit), mediaTypes: 'Video', fields: ROW_FIELDS, enableImageTypes: 'Primary' };
    let r;
    try {
      r = await req(server.url, '/UserItems/Resume', { token: server.token, query });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
      r = await req(server.url, `/Users/${server.userId}/Items/Resume`, { token: server.token, query }); // older servers
    }
    return ((r && r.Items) || []).map(playable);
  }

  // "Up next": the next episode of shows you're watching (not ones already in "Jump back in").
  async function nextUpItems(server, limit = 24) {
    const r = await req(server.url, '/Shows/NextUp', {
      token: server.token, query: { userId: server.userId, limit: String(limit), fields: ROW_FIELDS, enableResumable: 'false' },
    });
    return ((r && r.Items) || []).map(playable);
  }

  // The newest films or series on the server, newest first (each with when it was added).
  async function newest(server, { type, limit = 24 }) {
    const r = await itemsQuery(server, {
      recursive: 'true', includeItemTypes: type === 'tv' ? 'Series' : 'Movie',
      sortBy: 'DateCreated', sortOrder: 'Descending', limit: String(limit), fields: `${ROW_FIELDS},DateCreated`,
    });
    return ((r && r.Items) || []).map((it) => ({ ...playable(it), added: it.DateCreated || null }));
  }

  // What you've watched lately, as TMDB ids: seeds for "Inspired by what you've watched".
  // Films watched since a moment (ms), with when: [{ kind: 'movie', id (TMDB), at (ms) }].
  // ("Jump back in" keeps a title you tried until you've watched it since.)
  async function watchedMoviesSince(server, since, limit = 60) {
    const r = await itemsQuery(server, {
      recursive: 'true', includeItemTypes: 'Movie', filters: 'IsPlayed',
      sortBy: 'DatePlayed', sortOrder: 'Descending', limit: String(limit), fields: 'ProviderIds',
    });
    const out = [];
    for (const it of (r && r.Items) || []) {
      const ids = it.ProviderIds || {};
      const id = Number(ids.Tmdb || ids.tmdb || ids.TMDB) || null;
      const at = Date.parse((it.UserData && it.UserData.LastPlayedDate) || '');
      if (id && at >= since) out.push({ kind: 'movie', id, at });
    }
    return out;
  }

  // Series with an episode played since then (by the series' TMDB id).
  async function watchedShowsSince(server, since, limit = 300) {
    const r = await itemsQuery(server, {
      recursive: 'true', includeItemTypes: 'Episode', filters: 'IsPlayed',
      sortBy: 'DatePlayed', sortOrder: 'Descending', limit: String(limit),
    });
    const when = new Map(); // series id -> newest play
    for (const it of (r && r.Items) || []) {
      const at = Date.parse((it.UserData && it.UserData.LastPlayedDate) || '');
      if (it.SeriesId && at >= since && !when.has(it.SeriesId)) when.set(it.SeriesId, at);
    }
    if (!when.size) return [];
    const sr = await itemsQuery(server, { ids: [...when.keys()].join(','), fields: 'ProviderIds' }).catch(() => null);
    const out = [];
    for (const show of (sr && sr.Items) || []) {
      const ids = show.ProviderIds || {};
      const id = Number(ids.Tmdb || ids.tmdb || ids.TMDB) || null;
      if (id) out.push({ kind: 'tv', id, at: when.get(show.Id) });
    }
    return out;
  }

  async function recentlyPlayedTmdb(server, limit = 12) {
    const r = await itemsQuery(server, {
      recursive: 'true', includeItemTypes: 'Movie,Episode', filters: 'IsPlayed',
      sortBy: 'DatePlayed', sortOrder: 'Descending', limit: String(limit * 2), fields: 'ProviderIds',
    });
    const items = (r && r.Items) || [];
    const tmdbOf = (it) => { const ids = it.ProviderIds || {}; return Number(ids.Tmdb || ids.tmdb || ids.TMDB) || null; };
    const seeds = [];
    const seriesIds = [...new Set(items.filter((it) => it.Type === 'Episode' && it.SeriesId).map((it) => it.SeriesId))];
    let series = [];
    if (seriesIds.length) {
      const sr = await itemsQuery(server, { ids: seriesIds.join(','), fields: 'ProviderIds' }).catch(() => null);
      series = (sr && sr.Items) || [];
    }
    for (const it of items) {
      if (it.Type === 'Movie' && tmdbOf(it)) seeds.push({ kind: 'movie', id: tmdbOf(it) });
      if (it.Type === 'Episode') {
        const show = series.find((x) => x.Id === it.SeriesId);
        if (show && tmdbOf(show)) seeds.push({ kind: 'tv', id: tmdbOf(show) });
      }
    }
    const seen = new Set();
    return seeds.filter((x) => !seen.has(x.kind + x.id) && seen.add(x.kind + x.id)).slice(0, limit);
  }

  // The libraries this account can see, as the server names them ("Movies", "TV Shows", "Clips"…).
  // Music, live TV, playlists, books, photos and collections are left out: Library is for videos.
  const LIBRARY_KINDS = { movies: 'movie', tvshows: 'tv', homevideos: 'video', musicvideos: 'musicvideo', '': 'mixed', mixed: 'mixed' };
  async function libraries(server) {
    let r;
    try {
      r = await req(server.url, '/UserViews', { token: server.token, query: { userId: server.userId } });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
      r = await req(server.url, `/Users/${server.userId}/Views`, { token: server.token }); // older servers
    }
    return ((r && r.Items) || [])
      .map((v) => ({ id: String(v.Id), name: v.Name || '', type: LIBRARY_KINDS[String(v.CollectionType || '').toLowerCase()] }))
      .filter((v) => v.id && v.type);
  }
  // What to list in each kind of library (folders themselves aren't listed: their videos are).
  const LIBRARY_ITEMS = { movie: 'Movie', tv: 'Series', video: 'Video,Movie', musicvideo: 'MusicVideo', mixed: 'Movie,Series,Video,MusicVideo' };

  // Your whole library, alphabetically, a page at a time. letter jumps to that letter and carries on from there.
  // With libraryId, just that library (type is then its kind from libraries()).
  async function library(server, { type, libraryId = null, start = 0, limit = 60, letter = null }) {
    const query = {
      recursive: 'true', includeItemTypes: libraryId ? (LIBRARY_ITEMS[type] || LIBRARY_ITEMS.mixed) : type === 'tv' ? 'Series' : 'Movie',
      sortBy: 'SortName', sortOrder: 'Ascending', startIndex: String(start), limit: String(limit), fields: ROW_FIELDS,
    };
    if (libraryId) query.parentId = libraryId;
    if (letter && /^[A-Z]$/.test(letter)) query.nameStartsWithOrGreater = letter;
    const r = await itemsQuery(server, query);
    const items = ((r && r.Items) || []).map(playable);
    const total = (r && r.TotalRecordCount) || 0;
    return { items, more: start + items.length < total };
  }

  // ---------------------------------------------------------------- Live TV

  // The server's live channels (none if it has no Live TV set up).
  async function liveChannels(server) {
    let r;
    try {
      r = await req(server.url, '/LiveTv/Channels', {
        token: server.token,
        query: { userId: server.userId, enableImageTypes: 'Primary', enableUserData: 'false', sortBy: 'SortName', limit: '5000' },
      });
    } catch (err) {
      if (err.code === 'unauthorized' || err.code === 'not-allowed') throw err;
      return []; // Live TV not set up (servers answer with an error)
    }
    return ((r && r.Items) || []).map((c) => ({
      id: c.Id, name: c.Name || '', number: c.ChannelNumber || c.Number || '',
      logo: c.ImageTags && c.ImageTags.Primary ? c.Id : null,
    }));
  }

  // What's on, from `from` to `to` (ms), for those channels.
  async function livePrograms(server, channelIds, from, to) {
    const out = {};
    for (let i = 0; i < channelIds.length; i += 100) {
      const chunk = channelIds.slice(i, i + 100);
      let r;
      try {
        r = await req(server.url, '/LiveTv/Programs', {
          token: server.token,
          query: {
            userId: server.userId, channelIds: chunk.join(','), minEndDate: new Date(from).toISOString(),
            maxStartDate: new Date(to).toISOString(), fields: 'Overview,Genres', enableImages: 'false', enableUserData: 'false', limit: '10000',
          },
        });
      } catch { continue; }
      for (const p of (r && r.Items) || []) {
        (out[p.ChannelId] = out[p.ChannelId] || []).push({
          start: Date.parse(p.StartDate), stop: Date.parse(p.EndDate),
          title: p.Name || '', sub: p.EpisodeTitle || '', desc: (p.Overview || '').slice(0, 400),
          ...(isMusic(p.Genres) ? { music: true } : {}), // (a guide's categories, as Jellyfin keeps them)
        });
      }
    }
    for (const list of Object.values(out)) list.sort((a, b) => a.start - b.start);
    return out;
  }

  // Start a live channel: the server opens its tuner (or stream) and hands back where to watch.
  const closing = new Map(); // server address -> the copies of channels it's still ending
  async function openLive(server, channelId) {
    // (An old copy still being ended would take the new one with it.)
    await closing.get(server.url);
    // Opening a tuner can take a while (Tunarr starts a stream from scratch; an antenna tuner has
    // to lock on), and the server only answers once it's open.
    const r = await req(server.url, `/Items/${channelId}/PlaybackInfo`, {
      method: 'POST', token: server.token, timeout: 60000,
      query: { userId: server.userId, autoOpenLiveStream: 'true', isPlayback: 'true', startTimeTicks: '0' },
      body: {
        UserId: server.userId,
        // mpv plays anything, so: the stream as it is if the server can pass it on; otherwise
        // repackaged into a stream mpv reads (with the same picture and sound where possible, so
        // usually no re-encoding). Without the second part, a server can't send channels it gets
        // as HLS (Tunarr's, FastChannels'): it has nothing to turn them into.
        DeviceProfile: {
          MaxStreamingBitrate: 200000000,
          DirectPlayProfiles: [{ Type: 'Video' }, { Type: 'Audio' }],
          TranscodingProfiles: [{
            Type: 'Video', Container: 'ts', Protocol: 'hls', Context: 'Streaming',
            VideoCodec: 'h264,hevc,mpeg2video', AudioCodec: 'aac,ac3,eac3,mp3,mp2',
            MaxAudioChannels: '6', MinSegments: 1, BreakOnNonKeyFrames: true,
          }],
        },
      },
    });
    const src = r && r.MediaSources && r.MediaSources[0];
    // What the server offers for this channel: the first thing to look at when one won't play.
    log.debug('[jellyfin] live channel', channelId, 'offers', JSON.stringify((r && r.MediaSources || []).map((m) => ({
      Id: m.Id, Protocol: m.Protocol, Path: m.Path, Container: m.Container, IsRemote: m.IsRemote, IsInfiniteStream: m.IsInfiniteStream,
      SupportsDirectPlay: m.SupportsDirectPlay, SupportsDirectStream: m.SupportsDirectStream, SupportsTranscoding: m.SupportsTranscoding,
      TranscodingUrl: m.TranscodingUrl ? m.TranscodingUrl.split('?')[0] : null, LiveStreamId: m.LiveStreamId, RequiresOpening: m.RequiresOpening,
      Streams: (m.MediaStreams || []).map((x) => `${x.Type}:${x.Codec || '?'}${x.Height ? ` ${x.Width}x${x.Height}` : ''}`),
      ErrorCode: r.ErrorCode,
    }))));
    if (!src) throw Object.assign(new Error(`no stream${r && r.ErrorCode ? ` (${r.ErrorCode})` : ''}`), { code: 'no-media' });
    const key = new URLSearchParams({ api_key: server.token });
    let url;
    if (src.TranscodingUrl) {
      url = `${server.url}${src.TranscodingUrl}${src.TranscodingUrl.includes('?') ? '&' : '?'}${key}`;
    } else {
      const q = new URLSearchParams({ static: 'true', mediaSourceId: src.Id, playSessionId: r.PlaySessionId || '', api_key: server.token });
      if (src.LiveStreamId) q.set('liveStreamId', src.LiveStreamId);
      url = `${server.url}/Videos/${channelId}/stream?${q}`;
    }
    // Where the server itself gets the channel (Tunarr, FastChannels, an IPTV address...), if it says.
    const direct = typeof src.Path === 'string' && /^https?:\/\//i.test(src.Path) ? src.Path : null;
    // When the server says it can't pass this stream on as it is (no direct stream, nothing to
    // transcode to: typical for HLS channels from Tunarr), go straight to where it gets it, and keep
    // the server's address as the second try. Otherwise the other way round.
    const serverCanPass = Boolean(src.SupportsDirectStream || src.SupportsDirectPlay || src.TranscodingUrl);
    // Also straight there first when it's on the same machine as the server (so this TV can surely
    // reach it): no work for the server, and it starts sooner.
    // Jellyfin's own stream comes first whenever it offers one: it works from anywhere (the
    // channel's own address, like a Tunarr or tuner box on the server's network, often only works
    // at home), and Jellyfin repackages it into something mpv reads reliably. The channel's own
    // address is only tried first if Jellyfin can't pass the stream on at all.
    if (direct && !serverCanPass) return { url: direct, liveStreamId: src.LiveStreamId || null, alt: url, directFirst: true, why: 'server-cannot' };
    return { url, liveStreamId: src.LiveStreamId || null, playSessionId: r.PlaySessionId || null, alt: direct };
  }

  // Done with a channel: the copy the server was making for us ends first, then its stream. Left
  // running, that copy ends by itself a minute later and closes the channel's stream as it goes,
  // even when we've tuned in to the same channel again meanwhile: it then stopped every minute.
  function closeLive(server, liveStreamId, playSessionId) {
    if (!liveStreamId) return Promise.resolve();
    const before = closing.get(server.url);
    const done = (async () => {
      await before;
      if (playSessionId) await req(server.url, '/Videos/ActiveEncodings', { method: 'DELETE', token: server.token, query: { deviceId: deviceId(), playSessionId } }).catch(() => {});
      await req(server.url, '/LiveTv/LiveStreams/Close', { method: 'POST', token: server.token, query: { liveStreamId } }).catch(() => {});
    })();
    closing.set(server.url, done);
    done.then(() => { if (closing.get(server.url) === done) closing.delete(server.url); });
    return done;
  }

  // A show's TMDB id, for filling in episode titles and plots the server doesn't have.
  async function seriesTmdbId(server, seriesId) {
    const r = await itemsQuery(server, { ids: seriesId, fields: 'ProviderIds' });
    const it = r && r.Items && r.Items[0];
    const ids = (it && it.ProviderIds) || {};
    return Number(ids.Tmdb || ids.tmdb || ids.TMDB) || null;
  }

  // Every episode of a show, in order (all seasons): the playlist for mpv.
  async function allEpisodes(server, seriesId) {
    const r = await req(server.url, `/Shows/${seriesId}/Episodes`, { token: server.token, query: { userId: server.userId, fields: 'Overview' } });
    return ((r && r.Items) || []).map(playable);
  }

  // The original file, straight from the server (mpv sends the login as a header).
  // (sourceId: one of its versions, from extras() below; none: the first.)
  const streamUrl = (server, itemId, _item, sourceId) => `${server.url}/Videos/${itemId}/stream?${new URLSearchParams({ static: 'true', ...(sourceId ? { mediaSourceId: sourceId } : {}) })}`;

  // Where the intro and end credits are, if the server knows (Jellyfin 10.10+ media segments).
  async function segments(server, itemId) {
    try {
      const url = `/MediaSegments/${itemId}?includeSegmentTypes=Intro&includeSegmentTypes=Outro`;
      const r = await req(server.url, url, { token: server.token });
      return ((r && r.Items) || [])
        .filter((g) => g.Type === 'Intro' || g.Type === 'Outro')
        .map((g) => ({ type: g.Type === 'Intro' ? 'intro' : 'credits', start: g.StartTicks / TICKS, end: g.EndTicks / TICKS }))
        .filter((g) => g.end > g.start);
    } catch {
      return []; // older server, or nothing marked
    }
  }

  async function nextUp(server, seriesId) {
    const r = await req(server.url, '/Shows/NextUp', {
      token: server.token, query: { userId: server.userId, seriesId, limit: '1', fields: 'Overview' },
    });
    const it = r && r.Items && r.Items[0];
    return it ? playable(it) : null;
  }

  // What to stream: the original file (no transcoding), its external subtitles, and a session id.
  async function playbackInfo(server, itemId, sourceId) {
    const r = await req(server.url, `/Items/${itemId}/PlaybackInfo`, {
      method: 'POST', token: server.token, query: { userId: server.userId, ...(sourceId ? { mediaSourceId: sourceId } : {}) },
      body: { UserId: server.userId, ...(sourceId ? { MediaSourceId: sourceId } : {}) },
    });
    const sources = (r && r.MediaSources) || [];
    const source = sources.find((x) => sourceId && x.Id === sourceId) || sources[0];
    if (!source) throw Object.assign(new Error('no media'), { code: 'no-media' });
    const q = (extra) => new URLSearchParams({ ...extra, api_key: server.token }).toString();
    const subtitles = (source.MediaStreams || [])
      .filter((s) => s.Type === 'Subtitle' && s.IsExternal && Number.isInteger(s.Index))
      .map((s) => `${server.url}/Videos/${itemId}/${source.Id}/Subtitles/${s.Index}/0/Stream.${(s.Codec || 'srt').toLowerCase()}?${q({})}`);
    return {
      playSessionId: r.PlaySessionId || '',
      mediaSourceId: source.Id,
      url: `${server.url}/Videos/${itemId}/stream?${new URLSearchParams({ static: 'true', mediaSourceId: source.Id })}`,
      subtitles,
    };
  }

  // ---------------------------------------------------------------- versions, sound tracks and extras
  //
  // Versions: other copies filed with the film ("Toy Story (1995) - RiffTrax.mkv" beside "Toy Story
  // (1995).mkv"), which Jellyfin names after what follows the dash. Each with its sound tracks, in
  // the order mpv numbers them (1, 2…; tracks in separate files aren't counted: mpv doesn't get them).
  // Extras: featurettes, deleted scenes, its own trailers and so on (an extras/ folder or a
  // "-featurette" name). Theme songs and videos are left out.
  const EXTRA_KINDS = {
    Trailer: 'Trailer', BehindTheScenes: 'Behind the scenes', DeletedScene: 'Deleted scene', Featurette: 'Featurette',
    Interview: 'Interview', Scene: 'Scene', Short: 'Short', Clip: 'Clip', Sample: 'Sample',
  };
  const NOT_EXTRAS = new Set(['ThemeSong', 'ThemeVideo']);
  // "Toy Story (1995) [imdbid-tt0114709]" -> "Toy Story"
  const plainName = (n) => String(n || '').replace(/\s*[[({][^\])}]*[\])}]/g, ' ').replace(/\s+/g, ' ').trim();
  const soundTracks = (streams) => (streams || [])
    .filter((x) => x.Type === 'Audio' && !x.IsExternal)
    .sort((a, b) => (a.Index ?? 0) - (b.Index ?? 0))
    .map((x, i) => ({
      aid: i + 1,
      label: String(x.DisplayTitle || [x.Title, x.Language && x.Language.toUpperCase(), x.Codec && x.Codec.toUpperCase()].filter(Boolean).join(' · ') || `Track ${i + 1}`).replace(/\s*-\s*Default$/i, ''),
      isDefault: Boolean(x.IsDefault),
    }));
  async function userGet(server, path, query = {}) {
    try {
      return await req(server.url, `/Items/${path}`, { token: server.token, query: { ...query, userId: server.userId } });
    } catch (err) {
      if (err.status !== 404 && err.status !== 400) throw err;
      return req(server.url, `/Users/${server.userId}/Items/${path}`, { token: server.token, query }); // older servers
    }
  }
  async function extras(server, itemId) {
    const id = encodeURIComponent(itemId);
    const [it, special, trailers] = await Promise.all([
      userGet(server, id),
      userGet(server, `${id}/SpecialFeatures`).catch(() => []),
      userGet(server, `${id}/LocalTrailers`).catch(() => []),
    ]);
    const versions = ((it && it.MediaSources) || []).map((src, i) => ({
      itemId: String(itemId),
      sourceId: src.Id,
      name: plainName(src.Name) || `Version ${i + 1}`,
      minutes: src.RunTimeTicks ? Math.round(src.RunTimeTicks / TICKS / 60) : null,
      audio: soundTracks(src.MediaStreams),
    }));
    const seen = new Set();
    let list = [...(Array.isArray(special) ? special : []), ...(Array.isArray(trailers) ? trailers : [])]
      .filter((x) => x && x.Id && !NOT_EXTRAS.has(x.ExtraType) && !seen.has(x.Id) && seen.add(x.Id))
      .map((x) => extraOf(server, x));
    // A show's page: only the extras for the whole show (each season's are with its episodes).
    let inSeasons = 0;
    if (it && it.Type === 'Series') {
      const g = await seriesExtras(server, itemId).catch(() => null);
      if (g) { list = g.series; inSeasons = Object.values(g.seasons).reduce((n, l) => n + l.length, 0); }
    }
    return { versions, extras: list, inSeasons };
  }
  function extraOf(server, x) {
    return {
      itemId: x.Id,
      name: x.Name || 'Extra',
      kind: EXTRA_KINDS[x.ExtraType] || (x.Type === 'Trailer' ? 'Trailer' : 'Extra'),
      trailer: x.ExtraType === 'Trailer' || x.Type === 'Trailer',
      minutes: x.RunTimeTicks ? Math.max(1, Math.round(x.RunTimeTicks / TICKS / 60)) : null,
      seconds: x.RunTimeTicks ? Math.round(x.RunTimeTicks / TICKS) : null,
      picture: x.ImageTags && x.ImageTags.Primary ? `jfimg://${server.id}/Items/${x.Id}/Images/Primary` : null,
      file: typeof x.Path === 'string' ? x.Path : '',
    };
  }

  // A show's extras by season: { series: [...], seasons: { <number>: [...] } }. A season's own
  // extras (an extras folder inside its folder, when the server files them under the season), plus
  // the show's that sit in a season's folder or are named "S02 …" (extraseason.js).
  async function seriesExtras(server, seriesId) {
    const id = encodeURIComponent(seriesId);
    const [special, trailers, seasonList] = await Promise.all([
      userGet(server, `${id}/SpecialFeatures`).catch(() => []),
      userGet(server, `${id}/LocalTrailers`).catch(() => []),
      seasons(server, seriesId).catch(() => []),
    ]);
    const out = { series: [], seasons: {} };
    const seen = new Set();
    const put = (x, season) => {
      if (!x || !x.Id || NOT_EXTRAS.has(x.ExtraType) || seen.has(x.Id)) return;
      seen.add(x.Id);
      const e = { ...extraOf(server, x), season };
      if (season == null) out.series.push(e); else (out.seasons[season] = out.seasons[season] || []).push(e);
    };
    const numbers = new Set(seasonList.map((s) => s.index).filter((n) => n != null));
    // (Each season asked for its own, a few at a time.)
    for (let i = 0; i < seasonList.length; i += 6) {
      const got = await Promise.all(seasonList.slice(i, i + 6).map((s) => userGet(server, `${encodeURIComponent(s.id)}/SpecialFeatures`).catch(() => [])));
      got.forEach((list, j) => { const n = seasonList[i + j].index; for (const x of Array.isArray(list) ? list : []) put(x, n ?? null); });
    }
    for (const x of [...(Array.isArray(special) ? special : []), ...(Array.isArray(trailers) ? trailers : [])]) {
      const n = seasonOfPath(x && x.Path);
      put(x, n != null && numbers.has(n) ? n : null);
    }
    out.series.sort(fileSort);
    for (const l of Object.values(out.seasons)) l.sort(fileSort);
    return out;
  }

  // Playback reports keep Jellyfin's "continue watching" and watched marks in step.
  function report(server, stage, { itemId, mediaSourceId, playSessionId, seconds, paused }) {
    const path = stage === 'start' ? '/Sessions/Playing' : stage === 'progress' ? '/Sessions/Playing/Progress' : '/Sessions/Playing/Stopped';
    return req(server.url, path, {
      method: 'POST', token: server.token,
      body: {
        ItemId: itemId, MediaSourceId: mediaSourceId, PlaySessionId: playSessionId,
        PositionTicks: Math.max(0, Math.round((seconds || 0) * TICKS)),
        IsPaused: Boolean(paused), CanSeek: true, PlayMethod: 'DirectPlay',
      },
    }).catch(() => {}); // a missed report isn't worth interrupting playback for
  }

  // ---------------------------------------------------------------- music
  //
  // Albums in your music libraries, in the same shape as subsonic.js. Songs play in mpv from
  // /Audio/<id>/stream (the original file), with the token as a header.

  const albumOf = (server, it) => {
    const ids = it.ProviderIds || {};
    return {
      kind: 'album', serverId: server.id, serverName: server.name, itemId: it.Id, title: it.Name || '',
      artist: it.AlbumArtist || (it.AlbumArtists && it.AlbumArtists[0] && it.AlbumArtists[0].Name) || '',
      artists: [...new Set([...(it.AlbumArtists || []), ...(it.ArtistItems || [])].map((x) => x.Name).filter(Boolean))],
      year: it.ProductionYear ? String(it.ProductionYear) : '',
      cover: it.ImageTags && it.ImageTags.Primary ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(it.Id)}/Images/Primary?fillHeight=500&quality=85` : '',
      releaseTypes: [], compilation: false, mbid: ids.MusicBrainzAlbum || '', releaseGroup: ids.MusicBrainzReleaseGroup || '', songs: it.ChildCount || 0,
    };
  };
  const ALBUM_FIELDS = 'ProviderIds,ProductionYear,ChildCount';
  async function musicAlbums(server, { title, artist } = {}, limit = 30) {
    const q = { includeItemTypes: 'MusicAlbum', recursive: 'true', fields: ALBUM_FIELDS, limit: String(limit) };
    if (title) q.searchTerm = title;
    else if (artist) {
      // An artist's albums: theirs, and ones that credit them.
      const a = await itemsQuery(server, { searchTerm: artist, includeItemTypes: 'MusicArtist', recursive: 'true', limit: '10' });
      const ids = ((a && a.Items) || []).filter((x) => simplify(x.Name) === simplify(artist)).map((x) => x.Id);
      if (!ids.length) return [];
      q.artistIds = ids.join(',');
      q.limit = '200';
    }
    const r = await itemsQuery(server, q);
    return ((r && r.Items) || []).map((it) => albumOf(server, it));
  }
  async function musicAlbum(server, id) {
    const [a, t] = await Promise.all([
      itemsQuery(server, { ids: id, fields: ALBUM_FIELDS }),
      itemsQuery(server, { parentId: id, includeItemTypes: 'Audio', recursive: 'true', sortBy: 'ParentIndexNumber,IndexNumber,SortName' }),
    ]);
    const it = ((a && a.Items) || [])[0];
    if (!it) throw Object.assign(new Error('gone'), { code: 'gone' });
    return {
      ...albumOf(server, it),
      tracks: ((t && t.Items) || []).map((x) => ({
        id: x.Id, title: x.Name || '', artist: (x.Artists || []).join(', '), n: x.IndexNumber || 0, disc: x.ParentIndexNumber || 0,
        seconds: Math.round((x.RunTimeTicks || 0) / 1e7), url: `${server.url}/Audio/${x.Id}/stream?static=true`,
      })),
    };
  }
  // Songs by name (for playlists from elsewhere).
  async function musicSongs(server, title, limit = 15) {
    const r = await itemsQuery(server, { searchTerm: title, includeItemTypes: 'Audio', recursive: 'true', limit: String(limit) });
    return ((r && r.Items) || []).map((x) => ({
      id: x.Id, title: x.Name || '', artist: (x.Artists || []).join(', ') || x.AlbumArtist || '', album: x.Album || '',
      seconds: Math.round((x.RunTimeTicks || 0) / 1e7), url: `${server.url}/Audio/${x.Id}/stream?static=true`,
      cover: x.AlbumId && x.AlbumPrimaryImageTag ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(x.AlbumId)}/Images/Primary?fillHeight=500&quality=85` : '',
    }));
  }
  // The search screen: artists, albums and songs whose names match some words.
  async function musicFind(server, query) {
    const pic = (id) => `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(id)}/Images/Primary?fillHeight=500&quality=85`;
    const [a, b, songs] = await Promise.all([
      itemsQuery(server, { searchTerm: query, includeItemTypes: 'MusicArtist', recursive: 'true', limit: '10' }),
      itemsQuery(server, { searchTerm: query, includeItemTypes: 'MusicAlbum', recursive: 'true', fields: ALBUM_FIELDS, limit: '20' }),
      musicSongs(server, query, 30),
    ]);
    return {
      artists: ((a && a.Items) || []).map((x) => ({ kind: 'artist', name: x.Name || '', picture: x.ImageTags && x.ImageTags.Primary ? pic(x.Id) : '', serverId: server.id })),
      albums: ((b && b.Items) || []).map((it) => albumOf(server, it)),
      songs,
    };
  }
  async function musicRecent(server, limit = 30) {
    const r = await itemsQuery(server, { includeItemTypes: 'MusicAlbum', recursive: 'true', fields: ALBUM_FIELDS, sortBy: 'DateCreated', sortOrder: 'Descending', limit: String(limit) });
    return ((r && r.Items) || []).map((it) => albumOf(server, it));
  }

  // Albums picked at random (the screen saver's covers).
  async function musicRandom(server, limit = 60) {
    const r = await itemsQuery(server, { includeItemTypes: 'MusicAlbum', recursive: 'true', fields: ALBUM_FIELDS, sortBy: 'Random', imageTypes: 'Primary', limit: String(limit) });
    return ((r && r.Items) || []).map((it) => albumOf(server, it));
  }

  // The Music Library: everything of one kind (see subsonic.js's library for the kinds).
  async function musicLibrary(server, by, genre) {
    const pic = (x) => (x.ImageTags && x.ImageTags.Primary ? `jfimg://${encodeURIComponent(server.id)}/Items/${encodeURIComponent(x.Id)}/Images/Primary?fillHeight=500&quality=85` : '');
    const q = { userId: server.userId, recursive: 'true', enableUserData: 'false' };
    if (by === 'artists' || by === 'albumartists') {
      const r = await req(server.url, by === 'artists' ? '/Artists' : '/Artists/AlbumArtists', { token: server.token, query: { ...q, fields: 'SortName' } });
      return ((r && r.Items) || []).map((x) => ({ kind: 'artist', name: x.Name || '', sortName: x.SortName || '', picture: pic(x), serverId: server.id }));
    }
    if (by === 'genres' && !genre) {
      const r = await req(server.url, '/MusicGenres', { token: server.token, query: { ...q, fields: 'ItemCounts' } });
      return ((r && r.Items) || []).map((x) => ({ kind: 'genre', name: x.Name || '', id: x.Id, albums: x.AlbumCount || 0, serverId: server.id })).filter((g) => g.name);
    }
    const r = await itemsQuery(server, {
      includeItemTypes: 'MusicAlbum', recursive: 'true', fields: `${ALBUM_FIELDS},SortName`, sortBy: by === 'years' ? 'ProductionYear,SortName' : 'SortName',
      ...(genre ? { genres: genre } : {}),
    });
    return ((r && r.Items) || []).map((it) => ({ ...albumOf(server, it), sortName: it.SortName || '' }));
  }

  // A song's timed lyrics (Jellyfin 10.9 and later, from its tags or a .lrc file beside it), as
  // [{ t, text }] in seconds, or null (none, untimed, or an older server).
  async function musicLyrics(server, id) {
    let r;
    try { r = await req(server.url, `/Audio/${encodeURIComponent(id)}/Lyrics`, { token: server.token }); } catch { return null; }
    const lines = (r && Array.isArray(r.Lyrics) && r.Lyrics) || [];
    if (!lines.length || !lines.every((l) => typeof l.Start === 'number')) return null;
    return tidy(lines.map((l) => ({ t: l.Start / 1e7, text: l.Text })));
  }

  return {
    musicAlbums, musicAlbum, musicRecent, musicRandom, musicSongs, musicFind, musicLyrics, musicLibrary,
    normalize, publicInfo, discover, quickConnectStart, quickConnectCheck, quickConnectFinish, signIn, find, hasTmdb,
    showInDesktop, webSignInScript, webUrl, getItem, seasons, episodes, nextUp, playbackInfo, report, extras, seriesExtras,
    allEpisodes, streamUrl, segments, resumeItems, nextUpItems, newest, recentlyPlayedTmdb, watchedMoviesSince, watchedShowsSince, library, libraries, seriesTmdbId, liveChannels, livePrograms, openLive, closeLive,
  };
}

module.exports = { createJellyfin };
