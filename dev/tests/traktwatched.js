require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A film from your Jellyfin watched to the end in mpv: Trakt is told (start, then stop past 80%),
// the app keeps it as watched itself, and its page says "✓ Watched" (straight away, and when opened
// again). A film stopped early isn't kept. Trakt refusing to renew the sign-in: the reason goes in
// the log, the app says on screen that Trakt signed you out, and no code ends up in the log.
// Pretend Jellyfin, pretend Trakt (SOFA_TRAKT_API), pretend TMDB, real mpv.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const UD = path.join(__dirname, 'out', 'userdata-traktwatched');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
const JF = 18097; const TR = 18098;
process.env.SOFA_TRAKT_API = `http://127.0.0.1:${TR}`;
const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'traktwatched.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

// An 8-second film.
const FILM = path.join(UD, 'film.mkv');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440',
  '-t', '8', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', FILM]);

fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', jellyfinPlayer: 'mpv', debugLog: true,
  playback: { confirmStop: false },
  jellyfinServers: [{ id: 'srv-basement', name: 'Basement', url: `http://127.0.0.1:${JF}`, userId: 'user-1', userName: 'someone', token: 'tok-jf' }],
  trakt: { clientId: 'client-pretend-0123456789', accessToken: 'access-SECRET-1111', refreshToken: 'refresh-SECRET-2222', expiresAt: Date.now() + 30 * 86400e3, username: 'someone', scrobble: true },
}));

// ---- pretend Jellyfin: two films, 8 s each.
const film = (Id, Name, tmdb) => ({ Id, Name, Type: 'Movie', ProductionYear: 1995, ProviderIds: { Tmdb: String(tmdb) }, RunTimeTicks: 8e7, UserData: {},
  MediaSources: [{ Id, Name, RunTimeTicks: 8e7, MediaStreams: [] }] });
const FILMS = { 'jf-toy': film('jf-toy', 'Toy Story', 862), 'jf-two': film('jf-two', 'Toy Story 2', 863) };
const asked = [];
const json = (res, o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
function serveFilm(req, res) {
  const size = fs.statSync(FILM).size;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const start = m ? Number(m[1]) : 0; const end = m && m[2] ? Number(m[2]) : size - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  fs.createReadStream(FILM, { start, end }).pipe(res);
}
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  req.resume();
  asked.push(`JF ${req.method} ${p}`);
  if (/^\/Videos\/[^/]+\/stream$/.test(p)) return serveFilm(req, res);
  let m;
  const term = u.searchParams.get('searchTerm');
  if (p === '/Items' && term) return json(res, { Items: Object.values(FILMS).filter((f) => f.Name === term) });
  if (p === '/Items' && u.searchParams.get('fields') === 'ProviderIds') return json(res, { Items: Object.values(FILMS) });
  if ((m = /^\/Items\/([^/]+)\/PlaybackInfo$/.exec(p))) return json(res, { PlaySessionId: 'ps', MediaSources: [{ Id: m[1], MediaStreams: [] }] });
  if ((m = /^\/Items\/([^/]+)$/.exec(p)) && FILMS[m[1]]) return json(res, FILMS[m[1]]);
  if (req.method === 'POST') { res.writeHead(204); return res.end(); }
  return json(res, { Items: [], TotalRecordCount: 0 });
}).listen(JF, '127.0.0.1');

// ---- pretend Trakt: takes scrobbles; once `refuse` is set, says the sign-in has run out and
// won't renew it (as Trakt does when the renewal code is no good).
const trakt = []; let refuse = false;
http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x'); const p = u.pathname;
    let b = null; try { b = JSON.parse(body); } catch { /* none */ }
    trakt.push({ method: req.method, path: p, body: b, auth: req.headers.authorization || '' });
    if (p === '/oauth/token') return json(res, { error: 'invalid_grant', error_description: 'The provided authorization grant is invalid' }, 401);
    if (refuse) return json(res, { error: 'invalid_token' }, 401);
    if (p.startsWith('/scrobble/')) return json(res, { action: p.split('/')[2], progress: b && b.progress }, 201);
    return json(res, []);
  });
}).listen(TR, '127.0.0.1');

// ---- pretend TMDB
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const mm = /^\/3\/movie\/(\d+)$/.exec(u.pathname);
  if (mm) {
    const title = { 862: 'Toy Story', 863: 'Toy Story 2' }[mm[1]] || 'Film';
    return J({ id: +mm[1], title, release_date: '1995-11-22', overview: 'Toys.', genres: [], runtime: 81, vote_count: 10, vote_average: 8,
      credits: { cast: [], crew: [] }, external_ids: {}, 'watch/providers': { results: {} }, production_companies: [], recommendations: { results: [] }, similar: { results: [] }, videos: { results: [] } });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ourMpv = () => {
  for (const pid of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (/mpv$/.test(cmd[0]) && cmd.some((a) => a.includes(`127.0.0.1:${JF}`))) return { pid: +pid, cmd };
    } catch { /* gone */ }
  }
  return null;
};
const readConfig = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
const logText = () => { try { return fs.readdirSync(path.join(UD, 'logs')).map((f) => fs.readFileSync(path.join(UD, 'logs', f), 'utf8')).join('\n'); } catch { return ''; } };

app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(450); };
    const seenText = () => js("document.getElementById('d-seen') ? document.getElementById('d-seen').textContent : '(none)'");
    const playBasement = async () => { await js("[...document.querySelectorAll('#d-watch .watch-btn.jellyfin')].find((b) => b.textContent === 'Basement').focus(); 0"); await key('Enter'); };
    const started = async () => { for (let i = 0; i < 60 && !(ourMpv() && asked.some((a) => a.includes('/Videos/'))); i++) await wait(250); return Boolean(ourMpv()); };
    const ended = async (ms) => { for (let i = 0; i < ms / 250 && ourMpv(); i++) await wait(250); await wait(1500); return !ourMpv(); };

    // ---- Watched to the end.
    await js("openDetail({ kind: 'movie', id: 862, title: 'Toy Story' }); 0"); await wait(4000);
    check('before: the page offers Mark as watched', (await seenText()) === 'Mark as watched', await seenText());
    asked.length = 0;
    await playBasement();
    check('the film plays in mpv', await started());
    check('mpv closes by itself at the end', await ended(30000));
    const starts = trakt.filter((t) => t.path === '/scrobble/start');
    const stop = trakt.find((t) => t.path === '/scrobble/stop');
    check('Trakt is told it started (TMDB id 862)', starts.length > 0 && starts[0].body.movie.ids.tmdb === 862, JSON.stringify(starts.map((t) => t.body)));
    check('Trakt is told it stopped past 80% (counts as watched)', Boolean(stop) && stop.body.movie.ids.tmdb === 862 && stop.body.progress >= 80, JSON.stringify(stop && stop.body));
    check('Trakt gets the sign-in as a header', Boolean(stop) && stop.auth === 'Bearer access-SECRET-1111');
    const marked = readConfig().marked || [];
    check('the app keeps it as watched itself', marked.some((m) => m.kind === 'movie' && m.id === 862), JSON.stringify(marked));
    check('its page (still open) now says ✓ Watched', (await seenText()) === '✓ Watched', await seenText());
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'movie', id: 862, title: 'Toy Story' }); 0"); await wait(3000);
    check('opened again: ✓ Watched', (await seenText()) === '✓ Watched', await seenText());
    check('the log says it was finished and Trakt was told', /\[watched\] finished movie:862 in mpv/.test(logText()) && /\[trakt\] stop movie 862 at \d+% \(counts as watched\)/.test(logText()));

    // ---- Trakt won't renew the sign-in; a film stopped early.
    refuse = true;
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'movie', id: 863, title: 'Toy Story 2' }); 0"); await wait(4000);
    check('another film: Mark as watched', (await seenText()) === 'Mark as watched', await seenText());
    asked.length = 0;
    await playBasement();
    check('it plays', await started());
    await wait(2500);
    process.kill(ourMpv().pid, 'SIGTERM');
    check('mpv stopped early', await ended(10000));
    await wait(2500);
    const cfg = readConfig();
    check('not kept as watched (stopped early)', !(cfg.marked || []).some((m) => m.id === 863));
    check('its page still offers Mark as watched', (await seenText()) === 'Mark as watched', await seenText());
    check('Trakt was asked to renew the sign-in', trakt.some((t) => t.path === '/oauth/token'));
    check('signed out (the codes forgotten)', !cfg.trakt.accessToken && !cfg.trakt.refreshToken && cfg.trakt.username === 'someone');
    const L = logText();
    check('the log has Trakt\'s reason', /couldn't renew the sign-in: HTTP 401 invalid_grant/.test(L), (L.match(/.*\[trakt\].*/g) || []).join(' | '));
    check('the log says Trakt signed you out', /\[trakt\] signed out by Trakt/.test(L));
    const t = await js("document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent");
    check('the screen says Trakt signed you out', /Trakt signed you out/.test(t), t);
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'traktwatched.png'), img.toPNG()));
    check('no Trakt or Jellyfin code in the log', !/SECRET|tok-jf/.test(L));
  } catch (err) { check('no error', false, err.stack); }
  const m = ourMpv(); if (m) process.kill(m.pid, 'SIGTERM');
  app.exit(0);
});
