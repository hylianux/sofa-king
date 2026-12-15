require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A genre's list: "Hide what I've watched this month" leaves out films and series Trakt says you
// watched in the past 30 days (not older ones), says how many, is remembered, and can be turned
// off again. Without Trakt or a server it isn't offered. Pretend TMDB and Trakt.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-hidewatched');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'hidewatched.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  trakt: { clientId: 'cid', clientSecret: 'csec', accessToken: 'trakt-at', refreshToken: 'trakt-rt', expiresAt: Date.now() + 864e5, username: 'tester', rows: false },
  live: { iptvOrgAsked: true },
}));
const day = 864e5;
const ago = (d) => new Date(Date.now() - d * day).toISOString();
const MOVIES = [{ watched_at: ago(3), movie: { ids: { tmdb: 2 } } }, { watched_at: ago(10), movie: { ids: { tmdb: 5 } } }, { watched_at: ago(45), movie: { ids: { tmdb: 7 } } }];
const SHOWS = [{ watched_at: ago(1), show: { ids: { tmdb: 900 } } }];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.trakt.tv') {
    const since = Date.parse(u.searchParams.get('start_at') || 0);
    if (u.pathname === '/sync/history/movies') return J(MOVIES.filter((h) => Date.parse(h.watched_at) >= since));
    if (u.pathname === '/sync/history/shows') return J(SHOWS.filter((h) => Date.parse(h.watched_at) >= since));
    return J(u.pathname.startsWith('/sync/watchlist') ? [] : {});
  }
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const page = Number(u.searchParams.get('page') || 1);
  if (p === '/discover/movie') return J({ page, total_pages: 3, results: Array.from({ length: 20 }, (_, i) => ({ id: (page - 1) * 20 + i + 1, title: `Film ${(page - 1) * 20 + i + 1}`, release_date: '2001-01-01', vote_count: 100, vote_average: 6 })) });
  if (p === '/discover/tv') return J({ page, total_pages: 1, results: page === 1 ? [{ id: 900, name: 'Watched Show', first_air_date: '2020-01-01', vote_count: 100 }, { id: 901, name: 'Other Show', first_air_date: '2020-01-01', vote_count: 100 }] : [] });
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(5000);
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  const js = (c) => wc.executeJavaScript(c);
  const titles = () => js("[...document.querySelectorAll('#more-grid .card')].map((c) => c.querySelector('.name, .title, h3')?.textContent || c.textContent.trim())");
  const has = (list, t) => list.some((x) => new RegExp(t + '(?!\\d)').test(x)); // (Film 2, not Film 20)
  const open = async () => { await js("openMore({ title: 'Action', spec: { source: 'genre', genre: 'action' } }, { eyebrow: 'Genre' }); 0"); await wait(2500); };
  const key = (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); };

  await open();
  check('the switch is offered (Trakt connected), off to start', await js("!document.getElementById('more-hide').hidden && !document.getElementById('more-hide').classList.contains('on')"));
  let t = await titles();
  check('off: everything listed', has(t, 'Film 2') && has(t, 'Film 5') && has(t, 'Watched Show'), `${t.length} cards`);

  // The controller reaches it: Up from the first card, then along the line.
  await js("document.querySelector('#more-grid .card').focus(); 0");
  let at = '';
  for (let i = 0; i < 6 && at !== 'more-hide'; i++) { key(i ? 'Right' : 'Up'); await wait(200); at = await js('document.activeElement.id || document.activeElement.dataset.kind || ""'); }
  log.push('     header: ' + await js("[...document.querySelectorAll('#screen-more header [data-nav]')].filter((b) => b.offsetParent).map((b) => (b.id || b.dataset.kind || b.dataset.length) + '@' + Math.round(b.getBoundingClientRect().left) + ',' + Math.round(b.getBoundingClientRect().top)).join(' ')"));
  check('reachable with the controller', at === 'more-hide', at);
  wc.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); await wait(2500); // (A, as the app presses it)
  t = await titles();
  check('on: watched this month gone (films and series)', !has(t, 'Film 2') && !has(t, 'Film 5') && !has(t, 'Watched Show'), t.slice(0, 8).join(', '));
  check('watched longer ago stays', has(t, 'Film 7') && has(t, 'Other Show'));
  check('says how many', /Hiding 3 you've watched this month/.test(await js("document.getElementById('more-hidden-note').textContent")) && await js("!document.getElementById('more-hidden-note').hidden"));
  check('the switch stays lit', await js("document.activeElement.id === 'more-hide' && document.activeElement.classList.contains('on')"));
  await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'hidewatched-on.png'), img.toPNG()));
  check('remembered in the settings', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).hideWatched === true);

  // Movies only: still hidden there.
  await js("document.querySelector('#more-kind [data-kind=movie]').click(); 0"); await wait(2500);
  t = await titles();
  check('Movies only: still hidden', !has(t, 'Film 5') && has(t, 'Film 7'));

  // Leave and come back: still on.
  await js('back(); 0'); await wait(500); await open();
  t = await titles();
  check('next visit: still on', await js("document.getElementById('more-hide').classList.contains('on')") && !has(t, 'Film 5'));

  // Off again: all back.
  await js("document.getElementById('more-hide').click(); 0"); await wait(2500);
  t = await titles();
  check('off again: all back, no note', has(t, 'Film 5') && has(t, 'Watched Show') && await js("document.getElementById('more-hidden-note').hidden"));

  // A list that isn't a genre (a Home row's More): not offered.
  await js('back(); 0'); await wait(500);
  await js("openMore({ title: 'Some row', items: [{ kind: 'movie', id: 5, title: 'Film 5' }] }); 0"); await wait(1500);
  check('not offered outside genres', await js("document.getElementById('more-hide').hidden"));
  app.exit(0);
});
