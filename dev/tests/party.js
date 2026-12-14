require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A party (pretend Navidrome, a pretend yt-dlp, real mpv; guests are plain HTTP requests):
//   - the guests' page opens with its code; a wrong code doesn't; the guest's code can't use the
//     phone remote's typing and keys, or the host's controls;
//   - guests find songs on your server and add them: the first starts mpv at once;
//   - "play next" from a link goes before what was added earlier, and mpv's next song is swapped;
//   - songs per guest; songs waiting for the host's OK (OK'd from the host's phone);
//   - no explicit songs; the host takes one out from the TV;
//   - the next song plays when one ends (the link, through yt-dlp), with who added it;
//   - the TV's party screen; ending the party closes the guests' page and stops the music.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const UD = path.join(__dirname, 'out', 'userdata-party');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, playback: { confirmStop: false }, mpvVisual: 'off', debugLog: true }));
const OUT = path.join(__dirname, 'out', 'party.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);

const SND = path.join(UD, 'songs'); fs.mkdirSync(SND, { recursive: true });
for (const [n, f] of [['short', 220], ['long', 330], ['link', 440]]) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${f}:d=${n === 'short' ? 7 : 60}`, '-ac', '2', '-q:a', '9', path.join(SND, `${n}.mp3`)]);
const SONGS = [
  { id: 'm1', title: 'Marigold', artist: 'Nirvana', album: 'Heart-Shaped Box', file: 'short' },
  { id: 'b1', title: 'Breed', artist: 'Nirvana', album: 'Nevermind', file: 'long' },
  { id: 'b2', title: 'Blew', artist: 'Nirvana', album: 'Bleach', file: 'long' },
  { id: 'b3', title: 'Big Cheese', artist: 'Nirvana', album: 'Bleach', file: 'long' },
  { id: 'b4', title: 'Been a Son', artist: 'Nirvana', album: 'Incesticide', file: 'long' },
  { id: 'c1', title: 'Come as You Are', artist: 'Nirvana', album: 'Nevermind', file: 'long' },
  { id: 'e1', title: 'Rude Words', artist: 'Someone', album: 'Loud', file: 'long', explicitStatus: 'explicit' },
];
const streamed = [];
let ndPort = 0;
const nd = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = new URLSearchParams(body || u.search);
    const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
    const file = (name) => { streamed.push(name); const f = fs.readFileSync(path.join(SND, `${name}.mp3`)); res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(f.length) }); res.end(f); };
    if (u.pathname === '/link.mp3') return file('link');
    const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
    if (m === 'ping' || m === 'scrobble') return J({});
    if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
    if (m === 'getLyricsBySongId') return J({ lyricsList: { structuredLyrics: [] } });
    if (m === 'search3') {
      const q = String(p.get('query') || '').toLowerCase();
      return J({ searchResult3: { artist: [], album: [], song: SONGS.filter((s) => s.title.toLowerCase().includes(q) || s.artist.toLowerCase() === q).map((s) => ({ ...s, duration: 60 })) } });
    }
    if (m === 'stream') { const s = SONGS.find((x) => x.id === p.get('id')); streamed.push(s.id); const f = fs.readFileSync(path.join(SND, `${s.file}.mp3`)); res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(f.length) }); return res.end(f); }
    res.writeHead(404); res.end();
  });
});

// A pretend yt-dlp: whatever it's asked, a song at the pretend server.
const FAKE = path.join(UD, 'yt-dlp');
fs.writeFileSync(FAKE, `#!/bin/sh\ncat "${path.join(UD, 'link.json')}"\n`, { mode: 0o755 });
process.env.SOFA_YTDLP = FAKE;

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
const stopMpv = async () => { try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* already gone */ } await wait(1000); };

require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd.listen(0, '127.0.0.1', r));
    ndPort = nd.address().port;
    fs.writeFileSync(path.join(UD, 'link.json'), JSON.stringify({ title: 'Linked Song (Official Video)', track: 'Linked Song', artist: 'The Linkers', duration: 60, thumbnail: '', url: `http://127.0.0.1:${ndPort}/link.mp3`, ext: 'mp3', protocol: 'http', webpage_url: 'https://www.youtube.com/watch?v=abcdefghijk' }));
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    await js(`tv.musicAddServer('http://127.0.0.1:${ndPort}', 'me', 'pw')`);

    const started = await js('tv.partyStart()');
    check('the party starts, with codes for guests and the host', started.ok && /\/party\?p=/.test(started.ok.links.guest) && /\/party\?h=/.test(started.ok.links.host), JSON.stringify(started.error || ''));
    const gu = new URL(started.ok.links.guest); const hu = new URL(started.ok.links.host);
    const base = `http://127.0.0.1:${gu.port}`;
    const G = gu.searchParams.get('p'); const H = hu.searchParams.get('h');
    const call = async (p, token, body) => { const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'x-party': token, 'x-token': token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.clone().json(); } catch { /* not JSON */ } return { status: r.status, j, text: j ? '' : await r.text() }; };

    const page = await fetch(`${base}/party?p=${G}`);
    check('the guests\' page opens with its code', page.status === 200 && /Add a song/.test(await page.text()));
    check('a wrong code doesn\'t', (await fetch(`${base}/party?p=nope`)).status === 403);
    check('the guest\'s code can\'t type on the TV', (await call('/api/text', G, { text: 'hi' })).status === 403);
    check('…or use the host\'s controls', !(await call('/party/api/host', G, { action: 'remove', id: 'p1' })).j?.ok);

    const found = (await call('/party/api/search', G, { q: 'Marigold Nirvana' })).j;
    const key = (title) => (found.songs.find((x) => x.title === title) || {}).key;
    check('guests find songs on your server', Boolean(key('Marigold')), JSON.stringify(found).slice(0, 200));

    // Ann adds Marigold: it starts at once.
    let r = (await call('/party/api/add', G, { key: key('Marigold'), name: 'Ann' })).j;
    check('the first song plays at once', r.status === 'queued' && await until(() => streamed.includes('m1'), 30000), JSON.stringify(r));
    await until(async () => Number(await ask(['get_property', 'time-pos'])) > 0.5, 20000);

    // Bob adds two; then Ann's link to play next: it goes before Bob's, and mpv's next is swapped.
    const more = (await call('/party/api/search', G, { q: 'nirvana' })).j;
    const k2 = (t) => (more.songs.find((x) => x.title === t) || {}).key;
    await call('/party/api/add', G, { key: k2('Breed'), name: 'Bob' });
    await wait(800);
    const plBefore = await ask(['get_property', 'playlist']);
    r = (await call('/party/api/add', G, { url: 'https://www.youtube.com/watch?v=abcdefghijk', name: 'Ann', next: true })).j;
    check('a link, to play next', r.status === 'queued' && r.title === 'Linked Song' && r.ahead === 0, JSON.stringify(r));
    let st = (await call('/party/api/state?name=Bob', G)).j;
    check('it goes before what was added earlier', st.queue.map((x) => x.title).join(',') === 'Linked Song,Breed' && st.mine === 1, JSON.stringify(st.queue));
    await wait(800);
    const pl = await ask(['get_property', 'playlist']);
    check('mpv\'s next song is swapped for it', Array.isArray(plBefore) && plBefore.length === 2 && Array.isArray(pl) && pl.length === 2 && /youtube\.com/.test(pl[1].filename), JSON.stringify(pl));

    // Songs per guest: 3.
    await js('tv.partySet({ cap: 3 })');
    const a = (await call('/party/api/add', G, { key: k2('Blew'), name: 'Bob' })).j;
    const b = (await call('/party/api/add', G, { key: k2('Big Cheese'), name: 'Bob' })).j;
    const c = (await call('/party/api/add', G, { key: k2('Been a Son'), name: 'Bob' })).j;
    check('songs per guest', a.status === 'queued' && b.status === 'queued' && c.error === 'cap' && c.cap === 3, JSON.stringify([a, b, c]));

    // Waiting for the host's OK, from the host's phone.
    await js('tv.partySet({ approve: true })');
    r = (await call('/party/api/add', G, { key: k2('Come as You Are'), name: 'Cara' })).j;
    const hs = (await call('/party/api/state', H)).j;
    check('a guest\'s song waits for the OK', r.status === 'waiting' && hs.waiting.length === 1 && !hs.queue.some((x) => x.by === 'Cara'), JSON.stringify(r));
    const gs = (await call('/party/api/state?name=Cara', G)).j;
    check('the guest sees theirs waiting (not everyone\'s)', !gs.waiting && gs.waitingMine.length === 1);
    await call('/party/api/host', H, { action: 'approve', id: hs.waiting[0].id, yes: true });
    st = (await call('/party/api/state', H)).j;
    check('OK from the host\'s phone', st.waiting.length === 0 && st.queue.some((x) => x.by === 'Cara'), st.queue.map((x) => x.by).join(','));
    const hostAdd = (await call('/party/api/add', H, { key: k2('Been a Son'), name: '' })).j;
    check('the host\'s own songs don\'t wait', hostAdd.status === 'queued');

    // No explicit songs; the host takes one out from the TV.
    await js('tv.partySet({ clean: true, approve: false })');
    const ex = (await call('/party/api/search', G, { q: 'rude' })).j;
    check('no explicit songs (not even found)', !ex.songs.length, JSON.stringify(ex));
    const before = (await js('tv.partyState()')).queue.length;
    const breed = (await js('tv.partyState()')).queue.find((x) => x.title === 'Breed');
    const after = await js(`tv.partyHost('remove', '${breed.id}')`);
    check('the host takes one out on the TV', after.queue.length === before - 1 && !after.queue.some((x) => x.title === 'Breed'));

    // Marigold ends (7 s): the link plays next, through yt-dlp, with who added it.
    const linked = await until(() => streamed.includes('link'), 30000);
    st = (await call('/party/api/state', H)).j;
    check('the next song plays when one ends (the link)', linked && st.now && st.now.title === 'Linked Song' && st.now.by === 'Ann', JSON.stringify(st.now));

    // The TV's party screen.
    await js('openParty(); 0'); await wait(1500);
    const rows = await js("document.querySelectorAll('#pt-queue .pt-row').length");
    check('the TV\'s party screen lists what\'s next', rows === (await js('tv.partyState()')).queue.length && rows > 0 && /Linked Song/.test(await js("document.getElementById('pt-now').textContent")), String(rows));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'party-screen.png'), img.toPNG()));

    // Ending it.
    await js('tv.partyEnd()');
    await wait(1500);
    check('ending: the guests\' page closes', (await call('/party/api/state', G)).status === 403);
    check('…and the music stops', await until(async () => !sock() || (await ask(['get_property', 'pid'])) == null, 8000));
  } catch (err) {
    check('no crash', false, err.stack);
  }
  await stopMpv();
  app.exit(0);
});
