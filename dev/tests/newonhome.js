require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Home's rows from your own servers: "New films" and "New series on your servers" (a pretend
// Jellyfin and Plex joined, newest first, a film on both once), before TMDB's rows; More lists them
// all; the Up next row only with its switch on; and in Big view the first card of every row is wide
// before you get to it, and stays wide when you leave the row. Pretend TMDB.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-newonhome');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'newonhome.txt'); const log = []; fs.writeFileSync(OUT, '');
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const JF = 18197; const PX = 32598;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', layout: 'netflix', trailers: { home: false, page: false }, tasteRows: false,
  jellyfinServers: [{ id: 'srv-basement', name: 'Basement', url: `http://127.0.0.1:${JF}`, userId: 'user-1', userName: 'someone', token: 'tok-jf' }],
  plex: { clientId: 'c', accountToken: 'a', userName: 'someone', servers: [{ id: 'plex-attic', name: 'Attic', url: `http://127.0.0.1:${PX}`, token: 'tok-px', machineId: 'm', owned: true }] },
}));
const json = (res, o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
// 70 films a day apart (Film 1 the newest, December 20) and two series; Plex adds one newer film, one it shares, and a series in between.
const day = (n) => new Date(Date.UTC(2026, 11, 20) - n * 864e5).toISOString();
const FILMS = Array.from({ length: 70 }, (_, i) => ({ Id: `f${i + 1}`, Name: `Film ${i + 1}`, Type: 'Movie', ProductionYear: 2000, ProviderIds: { Tmdb: String(5001 + i) }, ImageTags: { Primary: 'x' }, DateCreated: day(i), UserData: {} }));
const SHOWS = [1, 2].map((n) => ({ Id: `s${n}`, Name: `Show ${n}`, Type: 'Series', ProductionYear: 2010, ProviderIds: { Tmdb: String(7000 + n) }, ImageTags: { Primary: 'x' }, DateCreated: day(n * 10), UserData: {} }));
const NEXT = { Id: 'e2', Name: 'Second', Type: 'Episode', SeriesName: 'Show 1', SeriesId: 's1', SeriesPrimaryImageTag: 'x', ParentIndexNumber: 1, IndexNumber: 2, UserData: {} };
let nextAsked = 0;
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname; const q = u.searchParams; req.resume();
  if (/\/Images\//.test(p)) { if (/Backdrop/.test(p)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
  if (p === '/UserItems/Resume') return json(res, { Items: [{ ...FILMS[2], RunTimeTicks: 6e10, UserData: { PlaybackPositionTicks: 2e10, LastPlayedDate: day(0) } }] });
  if (p === '/Shows/NextUp') { nextAsked += 1; return json(res, { Items: [NEXT] }); }
  if (p === '/Items' && q.get('sortBy') === 'DateCreated') return json(res, { Items: (q.get('includeItemTypes') === 'Series' ? SHOWS : FILMS).slice(0, Number(q.get('limit'))) });
  return json(res, { Items: [], TotalRecordCount: 0 });
}).listen(JF, '127.0.0.1');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname; req.resume();
  const mc = (o) => json(res, { MediaContainer: o });
  const it = (k, type, title, tmdb, n) => ({ ratingKey: String(k), type, title, year: 2005, addedAt: Date.parse(day(n)) / 1000, Guid: [{ id: `tmdb://${tmdb}` }] });
  if (p === '/library/sections') return mc({ Directory: [{ key: '1', type: 'movie', title: 'Movies' }, { key: '2', type: 'show', title: 'Shows' }] });
  if (u.searchParams.get('sort') === 'addedAt:desc') return mc({ Metadata: p === '/library/sections/2/all' ? [it(30, 'show', 'Plex Show', 7100, 15)] : [it(10, 'movie', 'Plex Film', 6000, -1), it(11, 'movie', 'Film 2', 5002, 5)] });
  return mc({});
}).listen(PX, '127.0.0.1');
let uid = 1000;
const fake = () => Array.from({ length: 12 }, () => ({ id: ++uid, media_type: 'movie', title: `Trend ${uid}`, poster_path: `/p${uid}.jpg`, backdrop_path: `/b${uid}.jpg`, overview: 'x', release_date: '2003-10-09', popularity: 9 }));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname !== 'api.themoviedb.org') return new Response('{}', { status: 401 });
  return J(/trending|discover|popular|recommendations/.test(u.pathname) ? { results: fake(), page: 1, total_pages: 2 } : { results: [], genres: [] });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    session.defaultSession.protocol.handle('https', () => new Response(PNG, { headers: { 'content-type': 'image/png' } }));
    let wc; for (let i = 0; i < 60 && !wc; i++) { await wait(250); wc = BaseWindow.getAllWindows()[0]?.contentView.children[0]?.webContents; }
    const js = (c) => wc.executeJavaScript(c);
    const until = async (c) => { for (let i = 0; i < 60; i++) { if (await js(c).catch(() => false)) return true; await wait(250); } return false; };
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(700); };
    const titles = () => js("[...document.querySelectorAll('#rows .row:not(.ghost)')].map((r) => r.dataset.title)");
    const names = (t) => js(`[...document.querySelectorAll('#rows .row')].find((r) => r.dataset.title === ${JSON.stringify(t)}) ? [...[...document.querySelectorAll('#rows .row')].find((r) => r.dataset.title === ${JSON.stringify(t)}).querySelectorAll('.card .name')].map((n) => n.textContent) : []`);
    await until("document.querySelectorAll('#rows .card:not(.skeleton)').length > 0"); await wait(1200);

    // ---- The rows
    const rows = await titles();
    check('your servers\' rows come first, films then series, no Up next', rows.slice(0, 3).join('|') === 'Jump back in|New films on your servers|New series on your servers' && rows.length > 3 && !rows.includes('Up next'), rows.join('|'));
    check('Up next isn\'t even asked for while it\'s off', nextAsked === 0, String(nextAsked));
    const films = await names('New films on your servers');
    check('films from both servers, newest first, 24 of them', films.slice(0, 4).join('|') === 'Plex Film|Film 1|Film 2|Film 3' && films.length === 24, films.slice(0, 5).join('|'));
    check('a film on both servers shows once', films.filter((n) => n === 'Film 2').length === 1);
    const shows = await names('New series on your servers');
    check('series from both, newest first', shows.join('|') === 'Show 1|Plex Show|Show 2', shows.join('|'));

    // ---- Big view: always wide at the front
    const wides = () => js(`[...document.querySelectorAll('#rows .row:not(.ghost)')].map((r) => { const c = [...r.querySelectorAll('.row-cards .card:not(.ghost)')]; return c.filter((x) => x.classList.contains('wide')).length === 1 && c[0].classList.contains('wide'); })`);
    const all = (x) => x.length > 3 && x.every(Boolean);
    check('the first card of every row is wide (and only that one)', all(await wides()), JSON.stringify(await wides()));
    const size = () => js(`(() => { const c = document.querySelector('.row.active .card.wide'); const b = c.getBoundingClientRect(); const p = c.querySelector(".poster"); return [Math.round(b.left), Math.round(b.width), p.offsetWidth, p.offsetHeight].join(','); })()`);
    await js("document.querySelector('.row.active .card').focus(); 0"); await wait(500);
    const lone = await js("(() => { const c = document.querySelector('.row.active .card'); return c.parentElement.querySelectorAll('.card').length + ':' + document.getElementById('fit-css').textContent.length; })()");
    check('a row with one title is still sized to the screen', /^1:[1-9]/.test(lone), lone);
    await key('Down');
    const on = await size();
    // (What the row looks like as it arrives, before anything in it is selected.)
    await js("document.querySelector('#tabs .tab').focus(); 0"); await wait(400);
    check('selected or not, it\'s the same size and place', await size() === on, `${on} / ${await size()}`);
    check('… still wide on every row with the tabs selected', all(await wides()));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'newonhome-unselected.png'), img.toPNG()));
    await js("document.querySelector('.row.active .card').focus(); 0"); await wait(400);
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'newonhome-selected.png'), img.toPNG()));
    await key('Right');
    check('Right: the next title is the wide one', all(await wides()) && await js("document.activeElement.querySelector('.name').textContent") === 'Film 1');
    await key('Up');
    check('on More, the row keeps its wide title', await js("document.activeElement.classList.contains('more-btn')") && all(await wides()));
    check('no wide picture on the server: the poster shows instead', await js("(() => { const i = document.querySelector('.row.active .card.wide .poster img'); return Boolean(i && /Primary/.test(i.src)); })()"));

    // ---- More
    await key('Return'); await js("document.activeElement.classList.contains('more-btn') && document.activeElement.click(); 0");
    await until("document.querySelectorAll('#more-grid .card:not(.skeleton)').length >= 60");
    await js("document.getElementById('more-grid').scrollTop = 1e6; 0");
    await until("document.querySelectorAll('#more-grid .card:not(.skeleton)').length >= 71"); await wait(500);
    const more = await js("[...document.querySelectorAll('#more-grid .card:not(.skeleton) .name')].map((n) => n.textContent)");
    check('More lists them all, still newest first', more.length === 71 && more[0] === 'Plex Film' && more[70] === 'Film 70', `${more.length}: ${more[0]} … ${more[more.length - 1]}`);
    await js("back(); 0"); await wait(700);

    // ---- Up next, switched on; the other layouts
    check('Settings → Interface has the switch, off', await js("!document.getElementById('s-up-next').classList.contains('on')"));
    await js("document.getElementById('s-up-next').click(); 0");
    await until("[...document.querySelectorAll('#rows .row')].some((r) => r.dataset.title === 'Up next')");
    const now = await titles();
    check('switched on: Up next under Jump back in, saved', now.slice(0, 3).join('|') === 'Jump back in|Up next|New films on your servers' && JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).upNext === true, now.join('|'));
    await js("document.getElementById('s-up-next').click(); 0"); await wait(1500);
    check('switched off again: gone', !(await titles()).includes('Up next'));
    await js("applyLayout({ id: 'rows', behavior: {}, css: '' }); 0"); await wait(500);
    check('other layouts: no card left wide', await js("document.querySelectorAll('#rows .card.wide').length") === 0);
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
