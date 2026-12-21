require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The screen saver: comes up after the wait with nothing pressed (seconds here, SOFA_SAVER_MS),
// shows album covers from a pretend Jellyfin's music with the album and artist, moves on to the
// next (SOFA_SAVER_SLIDE_MS); a press wakes it and does nothing else (the highlight stays put);
// pressing keeps it away; not over the menu; Off keeps it away; the wait is saved; Show it now.
const path = require('path'); const fs = require('fs'); const http = require('http'); const zlib = require('zlib');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-saver');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
process.env.SOFA_SAVER_MS = '6000';
process.env.SOFA_SAVER_SLIDE_MS = '3000';
const OUT = path.join(__dirname, 'out', 'saver.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const JF = 18097;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', trailers: { home: false, homeSound: false, page: false, pageSound: false },
  jellyfinServers: [{ id: 'srv-basement', name: 'Basement', url: `http://127.0.0.1:${JF}`, userId: 'user-1', userName: 'someone', token: 'tok-jf' }],
}));

// A square picture of one colour (a PNG), as each album's cover.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
function png([r, g, b], size = 64) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3).map((_, i) => [r, g, b][i % 3])]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const ALBUMS = [
  { Id: 'al-1', Name: 'Nevermind', AlbumArtist: 'Nirvana', ProductionYear: 1991, color: [200, 60, 60] },
  { Id: 'al-2', Name: 'Follow the Leader', AlbumArtist: 'Korn', ProductionYear: 1998, color: [60, 160, 60] },
  { Id: 'al-3', Name: 'In Utero', AlbumArtist: 'Nirvana', ProductionYear: 1993, color: [60, 60, 200] },
  { Id: 'al-4', Name: 'No Cover', AlbumArtist: 'Nobody', ProductionYear: 2000 },
];
const asked = [];
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname; req.resume();
  const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let m;
  if ((m = /^\/Items\/([^/]+)\/Images\/Primary$/.exec(p))) {
    asked.push(`picture ${m[1]} fillHeight=${u.searchParams.get('fillHeight')}`);
    const a = ALBUMS.find((x) => x.Id === m[1]);
    if (!a || !a.color) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'image/png' }); return res.end(png(a.color));
  }
  if (p === '/Items' && u.searchParams.get('includeItemTypes') === 'MusicAlbum' && u.searchParams.get('sortBy') === 'Random') {
    asked.push('random albums');
    return json({ Items: ALBUMS.map((a) => ({ Id: a.Id, Name: a.Name, AlbumArtist: a.AlbumArtist, ProductionYear: a.ProductionYear, Type: 'MusicAlbum', ImageTags: a.color ? { Primary: 'x' } : {} })) });
  }
  return json({ Items: [], TotalRecordCount: 0 });
}).listen(JF, '127.0.0.1');

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const results = Array.from({ length: 8 }, (_, i) => ({ id: 100 + i, media_type: 'movie', title: `Film ${i + 1}`, release_date: '2001-01-01', poster_path: null, backdrop_path: null, vote_count: 10 }));
  return new Response(JSON.stringify({ results, genres: [], page: 1, total_pages: 1 }), { headers: { 'content-type': 'application/json' } });
};

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(450); };
    const state = () => js("({ shown: !document.getElementById('saver').hidden, title: document.getElementById('saver').dataset.title || '', sub: [...document.querySelectorAll('.saver-slide.shown .saver-sub')].map((x) => x.textContent).join(), focus: document.activeElement && (document.activeElement.dataset.key || document.activeElement.id || document.activeElement.className) })");
    const TITLES = ['Nevermind', 'Follow the Leader', 'In Utero'];

    // Nothing pressed: it comes up (the wait is 6 s here, checked every 5 s).
    await js("document.querySelector('#rows .card') && document.querySelector('#rows .card').focus(); 0");
    const before = (await state()).focus;
    await wait(13000);
    let s = await state();
    check('nothing pressed for the wait: the screen saver comes up', s.shown, JSON.stringify(s));
    check('an album cover from your server, the album and artist along the bottom', TITLES.includes(s.title) && /^(Nirvana|Korn) · 19\d\d$/.test(s.sub), `${s.title} / ${s.sub}`);
    check('covers asked for big enough for a TV', asked.some((a) => /^picture al-\d fillHeight=1000$/.test(a)), asked.filter((a) => a.startsWith('picture')).join(', '));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'saver.png'), img.toPNG()));
    const first = s.title;
    await wait(3600);
    s = await state();
    check('moves on to the next album', s.shown && s.title !== first && TITLES.includes(s.title), `${first} → ${s.title}`);
    const seen = new Set([first, s.title]);
    for (let i = 0; i < 4; i++) { await wait(3200); seen.add((await state()).title); }
    check('an album without a cover is never shown', !seen.has('No Cover') && [...seen].every((t) => TITLES.includes(t)), [...seen].join(', '));

    // A press wakes it, and does nothing else.
    await key('Down');
    s = await state();
    check('a press wakes it', !s.shown);
    check('...and does nothing else (the highlight stayed put)', s.focus === before, `${before} → ${s.focus}`);
    await key('Enter');
    check('the next press works as usual (and doesn\'t bring it back)', !(await state()).shown);
    await js('back(); 0'); await wait(800);

    // Pressing now and then keeps it away.
    for (let i = 0; i < 6; i++) { await wait(2000); await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' })); 0"); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' }); }
    check('pressing now and then keeps it away', !(await state()).shown);

    // Not over the menu.
    ipcMain.emit('pad', { sender: wc }, 'menu');
    await wait(14000);
    check('not while the menu is open', !(await state()).shown);
    ipcMain.emit('pad', { sender: wc }, 'menu');
    await wait(1000);
    s = await state();
    check('menu closed: the wait starts again (not straight away)', !s.shown);
    await wait(12000);
    check('...and it comes up after the wait', (await state()).shown);
    await key('Escape');

    // Settings: Off keeps it away; the wait is saved; Show it now.
    await js("openSettings({ tab: 'general' }); 0"); await wait(1500);
    await js("document.querySelector('#s-saver-wait [data-minutes=\"30\"]').click(); 0"); await wait(500);
    const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).saver;
    check('the wait picked is saved', saved && saved.minutes === 30 && saved.on === true, JSON.stringify(saved));
    await js("document.getElementById('s-saver-try').focus(); 0"); await key('Enter'); await wait(1500);
    s = await state();
    check('Show it now shows it', s.shown && TITLES.includes(s.title), JSON.stringify(s));
    await key('Down');
    s = await state();
    check('woken, the highlight still on Show it now', !s.shown && s.focus === 's-saver-try', s.focus);
    // Films and shows too (owner, December 21: "why does the screensaver only show music?").
    // (A Home card given a picture from the pretend server, so nothing is fetched from TMDB.)
    await js("(() => { const c = document.querySelector('#rows .card'); c.tvItem = { ...c.tvItem, title: 'A Film With A Picture', year: 2001, backdrop: null, image: 'jfimg://srv-basement/Items/al-2/Images/Primary' }; })(); 0");
    await js("document.querySelector('#s-saver-what [data-what=\"video\"]').click(); 0"); await wait(500);
    await wait(600); check('Shows: Films and shows is saved', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).saver.what === 'video', JSON.stringify(JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).saver));
    await js("document.getElementById('s-saver-try').focus(); 0"); await key('Enter'); await wait(1500);
    s = await state();
    check('Films and shows: a film\'s picture and name', s.shown && s.title === 'A Film With A Picture' && s.sub === '2001', JSON.stringify(s));
    await key('Down');
    await js("document.querySelector('#s-saver-what [data-what=\"both\"]').click(); 0"); await wait(500);
    await js("document.getElementById('s-saver-try').focus(); 0"); await key('Enter');
    const both = new Set();
    for (let i = 0; i < 4; i++) { await wait(3100); both.add((await state()).title); }
    check('Films, shows and music: both, taken in turn', both.has('A Film With A Picture') && [...both].some((t) => TITLES.includes(t)), [...both].join(', '));
    await key('Down');
    const logText = () => { try { return fs.readdirSync(path.join(UD, 'logs')).map((f) => fs.readFileSync(path.join(UD, 'logs', f), 'utf8')).join(''); } catch { return ''; } };
    check('on SOFA King\'s screens it stands in for the system\'s screen saver', /\[saver\] standing in for the system's screen saver/.test(logText()));
    await js("document.getElementById('s-saver').click(); 0"); await wait(500);
    check('Off: its choices hide', await js("document.getElementById('s-saver-more').hidden"));
    await js('back(); 0'); await js('back(); 0'); await wait(14000);
    check('Off: it doesn\'t come up', !(await state()).shown);
    check('Off: the system\'s screen saver is back', /\[saver\] the system's screen saver is back/.test(fs.readdirSync(path.join(UD, 'logs')).map((f) => fs.readFileSync(path.join(UD, 'logs', f), 'utf8')).join('')));
    check('Off is saved', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).saver.on === false);
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
