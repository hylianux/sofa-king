require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Lyrics while music plays in mpv (real mpv, a pretend Navidrome and a pretend LRCLIB):
//   - the parser: several times on a line, an offset, word timings, gaps between verses;
//   - Settings → Music → Pictures has the Lyrics switch, on;
//   - a song with lyrics on your server uses those (LRCLIB isn't asked);
//   - a song without asks LRCLIB with its name, artist, album and length, and uses its timed words;
//   - a song nowhere: nothing drawn, and switching lyrics on says "None found for this song";
//   - the menu's Picture → Lyrics switches them off, remembered; Settings switches them back on;
//   - screenshots of the lines at known moments (lyrics-*.png), to look at.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const UD = path.join(__dirname, 'out', 'userdata-lyrics');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, mpvVisual: 'laser', playback: { confirmStop: false }, debugLog: true }));
const OUT = path.join(__dirname, 'out', 'lyrics.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

// ---- the parser, on its own
const { parseLrc, lineAt } = require('../../lyrics');
const parsed = parseLrc('[ar:Someone]\n[offset:+500]\n[00:01.00]Hello\n[00:05.50][00:20.00]Chorus <00:05.80>line\n[00:10]\n[00:11.2]Again\n');
check('parser: times, repeats, offset, word timings, gaps', JSON.stringify(parsed) === JSON.stringify([
  { t: 0.5, text: 'Hello' }, { t: 5, text: 'Chorus line' }, { t: 9.5, text: '' }, { t: 10.7, text: 'Again' }, { t: 19.5, text: 'Chorus line' },
]), JSON.stringify(parsed));
check('parser: the line at a moment', lineAt(parsed, 0.2) === -1 && lineAt(parsed, 6) === 1 && lineAt(parsed, 30) === 4);
check('parser: nothing timed is none', parseLrc('Just words\nwith no times') === null);

const { app, BaseWindow, ipcMain } = require('electron');
app.setPath('userData', UD);

// Three 40-second songs: "a" has lyrics on the server, "b" only on LRCLIB, "c" nowhere.
const SND = path.join(UD, 'songs'); fs.mkdirSync(SND, { recursive: true });
for (const n of ['a', 'b', 'c']) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${n === 'a' ? 220 : n === 'b' ? 330 : 440}:d=40`, '-af', 'tremolo=f=3:d=0.8', '-ac', '2', '-q:a', '9', path.join(SND, `${n}.mp3`)]);
const ALBUM = 'Pretend Album';
const SONGS = [
  { id: 'a', title: 'Server Song', artist: 'The Testers', track: 1, duration: 40 },
  { id: 'b', title: 'Catalogue Song', artist: 'The Testers', track: 2, duration: 40 },
  { id: 'c', title: 'Silent Song', artist: 'The Testers', track: 3, duration: 40 },
];
const SERVER_LINES = [[0, 'First line from your server'], [4000, 'Second line from your server'], [8000, ''], [9000, 'A line so long it has to go over two lines on the screen because nobody would ever sing this many words at once'], [14000, 'Last server line']];
const LRC = '[00:00.50]First line from LRCLIB\n[00:04.00]Second line from LRCLIB\n[00:30.00]Near the end';
const lrclibAsked = [];
const lrclib = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  lrclibAsked.push(`${u.pathname}?${u.searchParams}`);
  const J = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/get' && u.searchParams.get('track_name') === 'Catalogue Song') return J(200, { trackName: 'Catalogue Song', artistName: 'The Testers', duration: 40, syncedLyrics: LRC, plainLyrics: 'x' });
  if (u.pathname === '/api/search') return J(200, []);
  return J(404, { message: 'not found' });
});
const nd = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = new URLSearchParams(body || u.search);
    const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
    const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
    if (m === 'ping' || m === 'scrobble') return J({});
    if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
    if (m === 'getAlbum') return J({ album: { id: 'al-1', name: ALBUM, artist: 'The Testers', year: 2000, song: SONGS.map((s) => ({ ...s, album: ALBUM })) } });
    if (m === 'getLyricsBySongId') {
      const id = p.get('id');
      return J({ lyricsList: { structuredLyrics: id === 'a' ? [{ lang: 'eng', synced: true, line: SERVER_LINES.map(([start, value]) => ({ start, value })) }] : id === 'b' ? [{ lang: 'eng', synced: false, line: [{ value: 'untimed words' }] }] : [] } });
    }
    if (m === 'stream') {
      const f = fs.readFileSync(path.join(SND, `${p.get('id')}.mp3`));
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(f.length) });
      return res.end(f);
    }
    res.writeHead(404); res.end();
  });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(200); } return false; };
const sock = () => { const dir = process.env.XDG_RUNTIME_DIR; const f = fs.readdirSync(dir).find((x) => /^tv-overlay-\d+-\d+\.sock$/.test(x) && x.includes(`-${process.pid}-`)); return f && path.join(dir, f); };
const ask = (cmd) => new Promise((resolve) => {
  const at = sock(); if (!at) return resolve(null);
  const s = require('net').createConnection(at); let buf = '';
  s.on('connect', () => s.write(JSON.stringify({ command: cmd, request_id: 7 }) + '\n'));
  s.on('data', (d) => { buf += d; for (const l of buf.split('\n')) { try { const m = JSON.parse(l); if (m.request_id === 7) { s.end(); resolve(m.data); } } catch { /* partial */ } } });
  s.on('error', () => resolve(null)); setTimeout(() => { s.destroy(); resolve(null); }, 3000);
});
const A = 0; const UP = 12; const DOWN = 13; const RIGHT = 15;
const stopMpv = async () => { try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* already gone */ } await wait(1500); };
const cfg = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };

require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    await new Promise((r) => lrclib.listen(0, '127.0.0.1', r));
    process.env.SOFA_LRCLIB_API = `http://127.0.0.1:${lrclib.address().port}`; // (read when LRCLIB is asked)
    await new Promise((r) => nd.listen(0, '127.0.0.1', r));
    const ND = `http://127.0.0.1:${nd.address().port}`;
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const pad = async (b, phase = 'down', ms = 250) => { ipcMain.emit('pad-raw', { sender: wc }, b, phase); await wait(ms); };
    const tap = async (b, ms = 300) => { await pad(b, 'down', 60); await pad(b, 'up', ms); };
    const shot = async (name) => { const f = path.join(__dirname, 'out', `lyrics-${name}.png`); await ask(['screenshot-to-file', f, 'window']); return f; };
    const pos = async () => Number(await ask(['get_property', 'time-pos'])) || 0;
    const seekTo = async (t) => { await ask(['seek', t, 'absolute+exact']); await until(async () => Math.abs((await pos()) - t) < 1.5, 5000); };

    const added = await js(`tv.musicAddServer('${ND}', 'me', 'pw')`);
    const sid = added.ok.servers[0].id;
    await js("openSettings({ tab: 'music' }); 0"); await wait(800);
    check('Settings: the Lyrics switch is there, on', await js("document.getElementById('mu-show-lyrics') && document.getElementById('mu-show-lyrics').classList.contains('on')"));

    // Song a: your server's lyrics.
    const r = await js(`tv.musicPlay('${sid}', 'al-1', 0)`);
    check('the album plays', r && r.ok && r.ok.app === 'mpv', JSON.stringify(r));
    await until(async () => (await pos()) > 1.0, 40000);
    check('song a: lyrics from your server', await until(() => /"Server Song": from your server \(5 lines\)/.test(logText()), 8000));
    await ask(['set_property', 'pause', true]);
    await wait(800); await shot('server-first');
    await seekTo(10); await wait(1800); // (after the progress line goes)
    await shot('server-long');
    check('song a: LRCLIB not asked', !lrclibAsked.some((x) => /Server/.test(x)), lrclibAsked.join(' | '));

    // Song b: the server's lyrics aren't timed, so LRCLIB.
    await ask(['playlist-play-index', 1]); await ask(['set_property', 'pause', false]);
    check('song b: lyrics from LRCLIB', await until(() => /"Catalogue Song": from LRCLIB \(3 lines\)/.test(logText()), 10000));
    const q = lrclibAsked.find((x) => x.startsWith('/api/get') && /Catalogue/.test(x)) || '';
    check('song b: LRCLIB asked with name, artist, album and length', /track_name=Catalogue\+Song/.test(q) && /artist_name=The\+Testers/.test(q) && /album_name=Pretend\+Album/.test(q) && /duration=40/.test(q), q);
    await until(async () => (await pos()) > 4.5, 10000);
    await ask(['set_property', 'pause', true]); await wait(800);
    await shot('lrclib-second');

    // The menu: Picture → Lyrics off.
    await tap(UP, 600);
    for (let i = 0; i < 6; i++) await tap(RIGHT, 200); // Playhead, Pause, Previous, Next, Queue, Speakers, Picture
    await tap(A, 700);
    const n = (await js('tv.musicSettings()')).ok.visuals.length;
    for (let i = 0; i < n + 3; i++) await tap(DOWN, 150); // (the last: Lyrics)
    await shot('picture-list');
    await tap(A, 1500);
    check('menu: Lyrics off, and remembered', cfg().mpvShow && cfg().mpvShow.lyrics === false, JSON.stringify(cfg().mpvShow));
    await tap(UP, 600); // (the menu button again closes it)
    await wait(1500); await shot('lrclib-off');

    // Song c: none anywhere; switching lyrics on says so.
    await ask(['playlist-play-index', 2]); await ask(['set_property', 'pause', false]);
    check('song c: none found', await until(() => /"Silent Song": none found/.test(logText()), 10000));
    await wait(1000);
    await tap(UP, 600);
    await tap(A, 700); // (the menu opens where it was left: Picture)
    for (let i = 0; i < n + 3; i++) await tap(DOWN, 150);
    await tap(A, 400);
    await shot('none-toast');
    await tap(UP, 600);
    check('song c: Lyrics back on from the menu', cfg().mpvShow.lyrics === true, JSON.stringify(cfg().mpvShow));
    await stopMpv();

    // Settings follows, and its switch works.
    await js("openSettings({ tab: 'music' }); 0"); await wait(800);
    await js("document.getElementById('mu-show-lyrics').click(); 0"); await wait(800);
    check('Settings switches Lyrics off', cfg().mpvShow.lyrics === false && await js("!document.getElementById('mu-show-lyrics').classList.contains('on')"));
    await js("document.getElementById('mu-show-lyrics').click(); 0"); await wait(800);
    check('…and back on', cfg().mpvShow.lyrics === true);
  } catch (err) { check('no error', false, err.stack); }
  await stopMpv();
  app.exit(0);
});
