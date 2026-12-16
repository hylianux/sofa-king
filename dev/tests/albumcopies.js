require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// An album's page with several copies on your servers (pretend Navidromes; the music catalogue is
// kept offline): one Play for the album itself, on each server that has that same version, and
// remasters / other pressings under "Other versions on your servers", each named. Opened from a
// reissue, that reissue is the main one. Without a picked copy: the plain original from the
// catalogue's year wins.
const path = require('path'); const fs = require('fs'); const http = require('http');
const UD = path.join(__dirname, 'out', 'userdata-albumcopies');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'albumcopies.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);
// The catalogue (MusicBrainz, Deezer, Apple…) is offline: only the pretend servers answer.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(String(url)) ? realFetch(url, opts) : Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })));

const T = 'MTV Unplugged in New York';
const COPIES1 = [
  { id: 'orig', name: T, year: 1994, songCount: 14 },
  { id: 'anniv', name: `${T} (25th Anniversary)`, year: 2019, songCount: 19 },
  { id: 'jp1', name: `${T} (Japan, MVCG-163)`, year: 1994, songCount: 14 },
  { id: 'jp2', name: `${T} [Japan, UICY-25010]`, year: 2011, songCount: 14 },
];
const COPIES2 = [{ id: 'orig-b', name: T, year: 1994, songCount: 14 }];
const calls = [];
function pretend(albums) {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      const p = new URLSearchParams(body || u.search);
      const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
      const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
      calls.push(m);
      if (m === 'ping') return J({});
      if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
      const full = (a) => ({ ...a, artist: 'Nirvana', song: Array.from({ length: a.songCount }, (_, i) => ({ id: `${a.id}-${i}`, title: i >= 14 ? `Rehearsal ${i - 13}` : `Song ${i + 1}`, track: i + 1, duration: 200 })) });
      if (m === 'search3') {
        const q = String(p.get('query') || '').toLowerCase();
        return J({ searchResult3: { album: albums.filter((a) => a.name.toLowerCase().includes(q)).map((a) => ({ ...a, artist: 'Nirvana' })), artist: [], song: [] } });
      }
      if (m === 'getAlbum') { const a = albums.find((x) => x.id === p.get('id')); return J({ album: a ? full(a) : {} }); }
      res.writeHead(404); res.end();
    });
  });
}
const nd1 = pretend(COPIES1); const nd2 = pretend(COPIES2);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(200); } return false; };

require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd1.listen(0, '127.0.0.1', r));
    await new Promise((r) => nd2.listen(0, '127.0.0.1', r));
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const a1 = await js(`tv.musicAddServer('http://127.0.0.1:${nd1.address().port}', 'me', 'pw')`);
    const a2 = await js(`tv.musicAddServer('http://localhost:${nd2.address().port}', 'me', 'pw')`);
    const servers = (a2.ok && a2.ok.servers) || [];
    check('two pretend servers added', a1.ok && servers.length === 2, JSON.stringify(servers.map((s) => s.name)));
    const s1 = servers.find((s) => /127\.0\.0\.1/.test(s.name)).id;

    const page = () => js(`({
      label: document.getElementById('al-yours-label').textContent,
      main: [...document.querySelectorAll('#al-yours .watch-btn')].map((b) => b.textContent),
      othersShown: !document.getElementById('al-others-label').hidden,
      others: [...document.querySelectorAll('#al-others .watch-btn')].map((b) => b.textContent),
      focus: document.activeElement && document.activeElement.closest('#al-yours') ? 'main play' : (document.activeElement && document.activeElement.textContent),
    })`);
    const open = async (itemId) => {
      await js(`openAlbum({ title: ${JSON.stringify(T)}, artist: 'Nirvana', serverId: ${JSON.stringify(s1)}, itemId: ${JSON.stringify(itemId)} }); 0`);
      await until(() => js(`document.querySelectorAll('#al-yours .watch-btn').length > 0`));
      await wait(500);
      return page();
    };

    let p = await open('orig');
    check('from the original: one Play per server with that version (two)', p.main.length === 2 && p.main.every((t) => /Play the album/.test(t)), JSON.stringify(p.main));
    check('heading says servers (two have it)', p.label === 'Play from your servers', p.label);
    check('the other three versions are in their own section', p.othersShown && p.others.length === 3, JSON.stringify(p.others));
    check('each other version says which it is', p.others.some((t) => /25th Anniversary · 2019/.test(t)) && p.others.some((t) => /Japan, MVCG-163/.test(t)) && p.others.some((t) => /UICY-25010/.test(t)), JSON.stringify(p.others));
    check('starts on the main Play', p.focus === 'main play', p.focus);
    fs.writeFileSync(path.join(__dirname, 'out', 'albumcopies.png'), (await wc.capturePage()).toPNG());
    // Down from the bottom streaming button reaches the other versions, scrolled into view.
    for (let i = 0; i < 6; i++) { wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); await wait(300); }
    await wait(500);
    const seen = await js(`(() => { const b = document.activeElement; const r = b.getBoundingClientRect(); return { inOthers: Boolean(b.closest('#al-others')), inView: r.top >= 0 && r.bottom <= innerHeight }; })()`);
    check('Down reaches the other versions, on screen', seen.inOthers && seen.inView, JSON.stringify(seen));
    fs.writeFileSync(path.join(__dirname, 'out', 'albumcopies-others.png'), (await wc.capturePage()).toPNG());

    // Another version opens its own page (its own tracks) and plays nothing; B comes back.
    calls.length = 0;
    await js(`[...document.querySelectorAll('#al-others .watch-btn')].find((b) => /25th Anniversary/.test(b.textContent)).click(); 0`);
    await until(() => js(`/25th Anniversary/.test(document.getElementById('al-title').textContent) && document.querySelectorAll('#al-tracks .al-track:not(.ghost)').length > 0`));
    await wait(600);
    const v = await js(`({ title: document.getElementById('al-title').textContent, tracks: document.querySelectorAll('#al-tracks .al-track').length,
      last: [...document.querySelectorAll('#al-tracks .al-track .t')].pop().textContent, meta: document.getElementById('al-meta').textContent })`);
    check('another version opens its own page with its own tracks', v.tracks === 19 && v.last === 'Rehearsal 5' && /2019/.test(v.meta), JSON.stringify(v));
    check('and nothing started playing', !calls.includes('stream'), calls.join(','));
    fs.writeFileSync(path.join(__dirname, 'out', 'albumcopies-version.png'), (await wc.capturePage()).toPNG());
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    await until(() => js(`!/Anniversary/.test(document.getElementById('al-title').textContent) && document.querySelectorAll('#al-others .watch-btn').length > 0`));
    await wait(600);
    const b = await js(`({ title: document.getElementById('al-title').textContent, tracks: document.querySelectorAll('#al-tracks .al-track').length,
      on: document.activeElement.closest('#al-others') ? document.activeElement.textContent : '(elsewhere)' })`);
    check('B: back on the original, the anniversary button lit', b.tracks === 14 && /25th Anniversary/.test(b.on), JSON.stringify(b));

    // Left from a song (nothing level with it on the left) goes back to where you were; Right returns.
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(350); };
    const where = () => js(`(() => { const a = document.activeElement; return a.closest('.al-tracks') ? 'track ' + a.querySelector('.t').textContent : a.closest('#al-yours') ? 'main play' : a.closest('#al-listen') ? 'listen ' + a.querySelector('.wb-name').textContent : a.closest('#al-others') ? 'other' : (a.id || a.textContent); })()`);
    await open('orig');
    await js(`document.querySelectorAll('#al-tracks .al-track')[11].focus(); 0`); await wait(300);
    await key('Left');
    check('Left from a song with nothing level: back to the Play button', (await where()) === 'main play', await where());
    await js(`document.querySelector('#al-listen .watch-btn').focus(); 0`); await wait(200);
    await js(`document.querySelectorAll('#al-tracks .al-track')[11].focus(); 0`); await wait(200);
    await key('Left');
    check('Left again: the last thing you had on the left', /^listen /.test(await where()), await where());
    await key('Right');
    check('Right along a line of buttons still goes to the next button', (await where()) === 'listen Spotify', await where());
    await js(`document.querySelector('#al-yours .watch-btn').focus(); 0`); await wait(200);
    await key('Right');
    check('Right with nothing beside it: back to the song you were on', (await where()) === 'track Song 12', await where());

    p = await open('anniv');
    check('from the 25th anniversary edition: that one is the main Play', p.main.length === 1 && /25th Anniversary/.test(p.main[0]), JSON.stringify(p.main));
    check('the original (both servers) is among the other versions', p.others.filter((t) => /^Original · 1994Navidrome/.test(t)).length === 2, JSON.stringify(p.others));

    // No picked copy (opened from the catalogue): the plain original from the catalogue's year.
    const pick = await js(`(() => { const l = [
      { title: '${T} (25th Anniversary)', year: '2019', songs: 19 }, { title: '${T} [Japan]', year: '1994', songs: 14 },
      { title: '${T}', year: '1994', songs: 14 }, { title: '${T}', year: '2011', songs: 14, version: 'Remaster' }];
      return mainCopy(l, { year: '1994', tracks: Array(14) }, {}).title + ' ' + mainCopy(l, { year: '1994', tracks: Array(14) }, {}).year; })()`);
    check('without a picked copy: the plain original wins', pick === `${T} 1994`, pick);
  } catch (e) {
    check('test ran', false, String(e && e.stack || e));
  }
  app.exit(0);
});
