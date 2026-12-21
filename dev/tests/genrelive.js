require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A genre's list with many fitting live channels (owner, December 21, 2026: in Ambient, Right
// wouldn't go further along). 18 fireplace channels: Right goes along the Live channels row to the
// last one, the row scrolling with it, Left comes back, Down reaches the films. Pretend TMDB and a
// pretend channel list.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-genrelive');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'genrelive.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

// 120 channels: a fireplace, an aquarium, a comedy one, the rest plain.
const names = Array.from({ length: 120 }, (_, i) => (i < 18 ? `Fireplace ${i + 1}` : `Channel ${i}`));
let m3u = '#EXTM3U\n';
names.forEach((n, i) => { m3u += `#EXTINF:-1 tvg-id="ch${i}" group-title="${i === 11 ? 'Relax' : `G${i % 4}`}",${n}\nhttp://127.0.0.1:5615/s/${i}.m3u8\n`; });
const now = Date.now(); const fmt = (t) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
let xml = '<?xml version="1.0"?><tv>';
names.forEach((n, i) => { xml += `<channel id="ch${i}"><display-name>${n}</display-name></channel><programme start="${fmt(now - 36e5)}" stop="${fmt(now + 36e5)}" channel="ch${i}"><title>Show ${i}</title></programme>`; });
xml += '</tv>';
http.createServer((req, res) => { if (req.url === '/list.m3u') return res.end(m3u); if (req.url === '/guide.xml') return res.end(xml); if (req.url.startsWith('/s/')) { res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end('#EXTM3U\n#EXT-X-TARGETDURATION:6\n'); } res.writeHead(404); res.end(); }).listen(5615, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  searchMine: false, onlyMine: false, tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  trailers: { home: false, page: false },
  live: { iptvOrgAsked: true, lists: [{ id: 'mine', name: 'My list', m3u: 'http://127.0.0.1:5615/list.m3u', guide: 'http://127.0.0.1:5615/guide.xml' }] },
}));
const discovers = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.deezer.com' || /musicbrainz|itunes/.test(u.hostname)) return J({ data: [] });
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  if (p === '/search/keyword') {
    const q = u.searchParams.get('query');
    const known = { 'slow tv': 11, fireplace: 12 };
    return J({ results: known[q] ? [{ id: known[q], name: q }] : [{ id: 99, name: `${q} and more` }] });
  }
  if (p.startsWith('/discover/')) { discovers.push(`${p} ${u.searchParams.get('with_keywords') || u.searchParams.get('with_genres') || ''}`); return J({ page: 1, total_pages: 1, results: Array.from({ length: 20 }, (_, i) => ({ id: 500 + discovers.length * 100 + i, title: `Calm Film ${discovers.length}-${i + 1}`, name: `Calm Show ${i + 1}`, release_date: '2020-01-01', poster_path: null, popularity: 50 - i })) }); }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require('./mockjf').start();
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 40 && !BaseWindow.getAllWindows()[0]; i++) await wait(500); // (the window can take a while)
    await wait(4000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(350); };
    await js("setView('live'); 0");
    for (let i = 0; i < 60 && !(await js("/All \\(1[0-9]{2}\\)/.test(document.getElementById('live-groups').textContent)")); i++) await wait(500);
    await js("setView('genres'); 0"); await wait(1500);
    await js("document.querySelector('#genre-grid [data-genre=\"ambient\"]') ? document.querySelector('#genre-grid [data-genre=\"ambient\"]').click() : openMore({ title: 'Ambient', spec: { source: 'genre', genre: 'ambient', kind: 'all' } }, { eyebrow: 'Genre' }); 0"); await wait(2500);
    const n = await js("document.querySelectorAll('#more-live-row .card').length");
    check('the Live channels row has the fireplaces', n === 18, String(n));
    const where = () => js("(() => { const a = document.activeElement; const row = $('more-live-row'); const r = a.getBoundingClientRect(); const b = row.getBoundingClientRect(); return { inRow: row.contains(a), name: a.querySelector?.('.name')?.textContent || a.textContent.trim().slice(0, 30), cls: a.className, scroll: Math.round(row.scrollLeft), seen: r.left >= Math.max(0, b.left - 12) && r.right <= Math.min(innerWidth, b.right + 12), rowRight: Math.round(b.right) }; })()");
    log.push('     start: ' + JSON.stringify(await where()));
    // From wherever the page starts, up into the row.
    for (let i = 0; i < 6 && !(await where()).inRow; i++) await key('Up');
    let at = await where();
    log.push('     after Up: ' + JSON.stringify(at));
    check('Up reaches the Live channels row', at.inRow, JSON.stringify(at));
    const names = [at.name]; let unseen = [];
    for (let i = 0; i < 20; i++) { await key('Right'); at = await where(); if (!at.inRow) break; if (!at.seen) unseen.push(at.name); if (names[names.length - 1] === at.name) break; names.push(at.name); }
    log.push('     along: ' + names.join(', '));
    check('Right goes along to the last channel (every one, no repeats)', names.length === 18 && new Set(names).size === 18 && names[names.length - 1] === 'Fireplace 9', names.join(', ')); // (sorted by name: 1, 10, 11… 9)
    check('…the row scrolling with it, each one on screen', at.scroll > 100 && unseen.length === 0 && at.rowRight <= 1280, `scroll ${at.scroll}, row ends at ${at.rowRight}, off screen: ${unseen.join(', ')}`);
    fs.writeFileSync(path.join(__dirname, 'out', 'genrelive.png'), (await wc.capturePage()).toPNG());
    for (let i = 0; i < 20; i++) await key('Left');
    at = await where();
    check('Left comes back to the first', at.name === 'Fireplace 1' && at.scroll < 5, JSON.stringify(at));
    await key('Down');
    check('Down goes to the films', await js("$('more-grid').contains(document.activeElement)"), JSON.stringify(await where()));
    // Down the films: the Live channels row folds away; back at their top, it's back.
    const fold = () => js("({ away: $('more-live').classList.contains('away'), h: Math.round($('more-live').getBoundingClientRect().height), gridTop: Math.round($('more-grid').getBoundingClientRect().top), scroll: Math.round($('more-grid').scrollTop) })");
    const top0 = (await fold()).gridTop;
    for (let i = 0; i < 4; i++) await key('Down');
    await wait(600);
    let f = await fold();
    check('down the films: the Live channels row folds away and the films get the room', f.away && f.h < 4 && f.gridTop < top0 - 100, `${JSON.stringify(f)} (films started at ${top0})`);
    await wait(1000); fs.writeFileSync(path.join(__dirname, 'out', 'genrelive-away.png'), (await wc.capturePage()).toPNG());
    for (let i = 0; i < 4; i++) await key('Up');
    await wait(600);
    f = await fold();
    check('back at the top of the films: the row is back', !f.away && f.h > 100, JSON.stringify(f));
    await key('Up');
    check('…and Up goes into it', (await where()).inRow, JSON.stringify(await where()));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
