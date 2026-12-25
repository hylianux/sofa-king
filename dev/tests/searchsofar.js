require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Search fills in as titles come back (owner, December 25, 2026: "when search results are coming
// back, can you populate the ones that come back as they come in instead of waiting for
// everything?"). With "only your services" on, each title is checked (TMDB's where-to-watch, then
// your servers); the first titles now show while the rest are checked. Pretend TMDB: titles 101–104
// on Netflix (yours), 105's answer held back 5 s, 106–108 nowhere; and a Jellyfin server that never
// answers (the owner's case), which a second search no longer waits on.
const path = require('path'); const fs = require('fs'); const net = require('net');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-searchsofar');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'searchsofar.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const silent = net.createServer(() => {}).listen(18313, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  debugLog: true, tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, trailers: { home: false, page: false },
  myServices: ['netflix'], searchMine: true,
  jellyfinServers: [{ id: 'far', name: 'Far Away', url: 'http://127.0.0.1:18313', userId: 'u', userName: 'x', token: 'tok-far' }],
}));
const PROVIDERS = [{ provider_id: 8, provider_name: 'Netflix' }, { provider_id: 15, provider_name: 'Hulu' }];
const realFetch = globalThis.fetch;
let holdBack = 5000;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  if (/^\/watch\/providers\//.test(p)) return J({ results: PROVIDERS });
  if (p === '/search/multi') {
    const q = u.searchParams.get('query');
    const base = q === 'again' ? 200 : 100;
    return J({ page: 1, total_pages: 1, results: Array.from({ length: 8 }, (_, i) => ({ media_type: 'movie', id: base + i + 1, title: `${q} Film ${i + 1}`, release_date: '2001-01-01', vote_count: 50 - i, poster_path: '/p.jpg' })) });
  }
  const m = /^\/movie\/(\d+)\/watch\/providers$/.exec(p);
  if (m) {
    const n = Number(m[1]) % 100;
    if (n === 5 && holdBack) await new Promise((r) => setTimeout(r, holdBack));
    return J({ results: { US: n <= 5 ? { flatrate: [{ provider_name: 'Netflix' }] } : {} } });
  }
  return J({ results: [], genres: [], keywords: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 60 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500);
    await wait(3000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const names = () => js("[...document.querySelectorAll('#results > .card:not(.skeleton)')].map((c) => c.querySelector('.name')?.textContent || '').join(' | ')");
    const standIns = () => js("document.querySelectorAll('#results > .card.skeleton').length");

    await js("openSearch(); setSearchWhat('video'); setQuery('first'); 0");
    const t0 = Date.now();
    let early = '';
    for (let i = 0; i < 40; i++) { await wait(250); early = await names(); if (/first Film 4/.test(early)) break; }
    const earlyAt = Date.now() - t0;
    const earlyStandIns = await standIns();
    check('the first titles show while the rest are checked', /first Film 1.*first Film 4/.test(early) && !/first Film 5/.test(early) && earlyAt < 4500, `${earlyAt} ms: ${early}`);
    check('… with stand-ins after them', earlyStandIns > 0, `${earlyStandIns} stand-ins`);
    // Highlight a card meanwhile: kept when the whole list replaces them.
    await js("document.querySelectorAll('#results > .card:not(.skeleton)')[2].focus(); 0");
    let done = '';
    for (let i = 0; i < 80; i++) { await wait(250); done = await names(); if (/first Film 5/.test(done) && !(await standIns())) break; }
    check('then the whole first page', /first Film 1.*first Film 5/.test(done) && !/first Film 6/.test(done) && (await standIns()) === 0, done);
    check('… and the highlight stayed on the same title', /first Film 3/.test(await js("document.activeElement.querySelector('.name')?.textContent || ''")));
    check('the server that never answers was waited on once, then not', /Far Away|127\.0\.0\.1:18313 isn't answering/.test(logText()));

    // A second search: the silent server isn't waited on any more, nothing held back.
    holdBack = 0;
    const t1 = Date.now();
    await js("setQuery('again'); 0");
    let second = '';
    for (let i = 0; i < 40; i++) { await wait(250); second = await names(); if (/again Film 5/.test(second)) break; }
    const secondAt = Date.now() - t1;
    check('a second search doesn\'t wait on the silent server', /again Film 1.*again Film 5/.test(second) && secondAt < 4000, `${secondAt} ms`);
  } catch (e) {
    check('ran to the end', false, e.stack);
  }
  silent.close();
  setTimeout(() => app.exit(0), 300);
});
