require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Music in mpv, from a pretend Navidrome album with very long names and a cover (real mpv):
//   - the song card fits: long names get smaller, then wrap, then are cut with "…" (screenshots);
//   - it says what's next and how many more;
//   - the menu has Queue: every song, the playing one ticked, A plays another;
//   - Picture → Album art on top / Song details switch off and on, and are remembered;
//   - Settings → Music → Pictures has the same two switches.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-musicmpv');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, mpvVisual: 'laser', playback: { confirmStop: false } }));
const OUT = path.join(__dirname, 'out', 'musicmpv.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

// Three songs with a beat (so the pictures move), and a cover.
const SND = path.join(UD, 'songs'); fs.mkdirSync(SND, { recursive: true });
for (const n of ['a', 'b', 'c']) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${n === 'a' ? 220 : n === 'b' ? 330 : 440}:d=40`, '-af', 'tremolo=f=3:d=0.8', '-ac', '2', '-q:a', '9', path.join(SND, `${n}.mp3`)]);
const COVER = path.join(UD, 'cover.png');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=500x500', '-frames:v', '1', COVER]);
const LONG_SONG = 'The Most Extraordinarily Long Song Title Anyone Has Ever Put On A Record (Extended Remastered Version)';
const LONG_ARTIST = 'Godspeed You! Black Emperor and The Very Long Named Chamber Orchestra of Somewhere';
const LONG_ALBUM = 'Lift Your Skinny Fists Like Antennas to Heaven: The Complete Sessions, Outtakes and Alternate Mixes (Deluxe)';
const SONGS = [
  { id: 'a', title: LONG_SONG, artist: LONG_ARTIST, track: 1, duration: 40 },
  { id: 'b', title: 'Short One', artist: LONG_ARTIST, track: 2, duration: 40 },
  { id: 'c', title: 'Third Song', artist: LONG_ARTIST, track: 3, duration: 40 },
];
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
    if (m === 'getAlbum') return J({ album: { id: 'al-1', name: LONG_ALBUM, artist: LONG_ARTIST, year: 2000, coverArt: 'al-1', song: SONGS.map((s) => ({ ...s, album: LONG_ALBUM, coverArt: 'al-1' })) } });
    if (m === 'getCoverArt') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(fs.readFileSync(COVER)); }
    if (m === 'stream') {
      const f = fs.readFileSync(path.join(SND, `${p.get('id')}.mp3`));
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(f.length) });
      return res.end(f);
    }
    res.writeHead(404); res.end();
  });
});

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(300); } return false; };
const sock = () => { const dir = process.env.XDG_RUNTIME_DIR; const f = fs.readdirSync(dir).find((x) => /^tv-overlay-\d+-\d+\.sock$/.test(x) && x.includes(`-${process.pid}-`)); return f && path.join(dir, f); };
const ask = (cmd) => new Promise((resolve) => {
  const at = sock(); if (!at) return resolve(null);
  const s = require('net').createConnection(at); let buf = '';
  s.on('connect', () => s.write(JSON.stringify({ command: cmd, request_id: 7 }) + '\n'));
  s.on('data', (d) => { buf += d; for (const l of buf.split('\n')) { try { const m = JSON.parse(l); if (m.request_id === 7) { s.end(); resolve(m.data); } } catch { /* partial */ } } });
  s.on('error', () => resolve(null)); setTimeout(() => { s.destroy(); resolve(null); }, 3000);
});
const A = 0; const B = 1; const UP = 12; const DOWN = 13; const LEFT = 14; const RIGHT = 15;
const stopMpv = async () => { try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* already gone */ } await wait(1500); };
const cfg = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));

app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd.listen(0, '127.0.0.1', r));
    const ND = `http://127.0.0.1:${nd.address().port}`;
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const pad = async (b, phase = 'down', ms = 250) => { ipcMain.emit('pad-raw', { sender: wc }, b, phase); await wait(ms); };
    const tap = async (b, ms = 300) => { await pad(b, 'down', 60); await pad(b, 'up', ms); };
    const shot = async (name) => { const f = path.join(__dirname, 'out', `musicmpv-${name}.png`); await ask(['screenshot-to-file', f, 'window']); return f; };

    const added = await js(`tv.musicAddServer('${ND}', 'me', 'pw')`);
    const sid = added.ok.servers[0].id;
    // Settings → Music → Pictures: both switches, on.
    await js("openSettings({ tab: 'music' }); 0"); await wait(800);
    check('Settings: both switches, on', await js("['mu-show-cover', 'mu-show-words'].every((id) => document.getElementById(id).classList.contains('on'))"));

    const r = await js(`tv.musicPlay('${sid}', 'al-1', 0)`);
    check('the album plays', r && r.ok && r.ok.app === 'mpv', JSON.stringify(r));
    await until(async () => (await ask(['get_property', 'time-pos'])) > 1.5, 40000);
    await wait(3000); // (the cover and the card)
    check('the queue has all three', (await ask(['get_property', 'playlist-count'])) === 3);
    await shot('card-long');

    // The menu: Queue is there; it lists the three, the first ticked.
    await tap(UP, 600);
    // Over to Queue: Playhead, Pause, Previous, Next, Queue.
    for (let i = 0; i < 4; i++) await tap(RIGHT, 200);
    await tap(A, 700);
    await shot('queue');
    await tap(DOWN); await tap(A, 2500);
    check('Queue → A on the second song plays it', (await ask(['get_property', 'playlist-pos'])) === 1, String(await ask(['get_property', 'playlist-pos'])));
    await wait(2500); await shot('card-second');

    // Picture → Album art on top: off, then Song details: off. (Choosing from a list leaves the
    // menu up, on Queue.)
    for (let i = 0; i < 2; i++) await tap(RIGHT, 200); // Speakers, then Picture
    await tap(A, 700);
    // (The pictures first, then the two switches.)
    const n = (await js('tv.musicSettings()')).ok.visuals.length;
    for (let i = 0; i < n + 3; i++) await tap(DOWN, 150); // (to the last, Lyrics)
    await tap(UP, 150); await tap(UP, 150); // (up past Song details to Album art on top)
    await shot('picture-list');
    await tap(A, 1500);
    check('Album art on top: off, and remembered', cfg().mpvShow && cfg().mpvShow.cover === false, JSON.stringify(cfg().mpvShow));
    const graph = await ask(['get_property', 'lavfi-complex']);
    check('…and the cover is gone from the picture', typeof graph === 'string' && !/overlay=x=150/.test(graph), String(graph).slice(-120));
    await wait(1200); await shot('no-cover');
    await tap(A, 700); // (still on Picture)
    for (let i = 0; i < n + 3; i++) await tap(DOWN, 150); // (the last, Lyrics)
    await tap(UP, 150); // (up to Song details)
    await tap(A, 1500);
    check('Song details: off, and remembered', cfg().mpvShow && cfg().mpvShow.words === false, JSON.stringify(cfg().mpvShow));
    await wait(1200); await shot('nothing-on-top');
    await stopMpv();

    // Settings shows them off, and switches them back on.
    await js("openSettings({ tab: 'music' }); 0"); await wait(800);
    check('Settings shows both off', await js("['mu-show-cover', 'mu-show-words'].every((id) => !document.getElementById(id).classList.contains('on'))"));
    await js("document.getElementById('mu-show-cover').click(); document.getElementById('mu-show-words').click(); 0"); await wait(800);
    check('Settings switches them back on', cfg().mpvShow.cover === true && cfg().mpvShow.words === true, JSON.stringify(cfg().mpvShow));
  } catch (err) { check('no error', false, err.stack); }
  await stopMpv();
  app.exit(0);
});
