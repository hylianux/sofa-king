require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// "Jump back in" keeps titles you went to watch on a service: a film until Trakt (or your server)
// says you've watched it since, and back again if you try it again later (a rewatch); a series
// until you take it out on its page. Pretend TMDB and Trakt; websites answered by a blank page.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, session, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-tried');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'tried.txt'); const log = []; const say = (...a) => { log.push(a.join(' ')); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const check = (name, ok, extra = '') => say(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  trakt: { clientId: 'cid', clientSecret: 'csec', accessToken: 'trakt-at', refreshToken: 'trakt-rt', expiresAt: Date.now() + 864e5, username: 'tester', rows: false },
  live: { iptvOrgAsked: true },
}));
// Trakt's film history: what the test says has been watched, and when.
let history = [];
const realFetch = globalThis.fetch;
const TITLES = { 'movie:101': 'Miracle on 34th Street', 'tv:202': 'Severance' };
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.trakt.tv') {
    if (u.pathname === '/sync/history/movies') return J(history.filter((h) => Date.parse(h.watched_at) >= Date.parse(u.searchParams.get('start_at'))));
    return J(u.pathname.startsWith('/sync/watchlist') ? [] : {});
  }
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const m = /^\/(movie|tv)\/(\d+)$/.exec(p);
  if (m) {
    const t = TITLES[`${m[1]}:${m[2]}`] || 'Something';
    return J({ id: +m[2], title: t, name: t, overview: 'About it.', vote_average: 7, vote_count: 900, release_date: '1994-11-18', first_air_date: '2022-02-18', runtime: 114,
      poster_path: '/poster.jpg', backdrop_path: '/back.jpg', genres: [], credits: { crew: [], cast: [] }, external_ids: {},
      'watch/providers': { results: { US: { flatrate: [{ provider_name: 'Hulu' }] } } } });
  }
  return J({ results: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  session.fromPartition('persist:tv').protocol.handle('https', async () => new Response('<body>pretend site</body>', { headers: { 'content-type': 'text/html' } }));
  await wait(5000);
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  const js = (c) => wc.executeJavaScript(c);
  const jump = () => js("(() => { const r = [...document.querySelectorAll('#rows .row')].find((x) => x.dataset.title === 'Jump back in' || /Jump back in/.test(x.querySelector('h2') ? x.querySelector('h2').textContent : '')); return r ? [...r.querySelectorAll('.card')].map((c) => c.textContent.replace(/\\s+/g, ' ').trim()).join(' | ') : '(no row)'; })()");
  const tryOn = async (kind, id) => {
    await js(`openDetail({ kind: '${kind}', id: ${id}, title: ${JSON.stringify(TITLES[kind + ':' + id])} }); 0`); await wait(2500);
    const btn = await js("(() => { const b = document.querySelector('#d-watch .watch-btn'); if (!b) return 'none'; const t = b.textContent; b.click(); return t; })()");
    await wait(3000);
    return btn;
  };
  const home = async () => { ipcMain.emit('ui:action', { sender: wc }, 'home', null); await wait(500); await js("go('home'); loadRows(); 0"); await wait(2500); };

  say('pressed:', await tryOn('movie', 101));
  await home();
  let j = await jump(); say('after trying the film:', j);
  check('film tried on Hulu is in Jump back in', /Miracle on 34th Street.*Tried on Hulu/.test(j));

  // Watched on Trakt after trying it: it leaves (once something else is tried, the check runs again).
  history = [{ watched_at: new Date(Date.now() + 1000).toISOString(), movie: { ids: { tmdb: 101 } } }];
  await wait(1200);
  say('pressed:', await tryOn('tv', 202));
  await home();
  j = await jump(); say('after watching it and trying a series:', j);
  check('watched since: the film is out', !/Miracle/.test(j));
  check('the series is in', /Severance.*Tried on Hulu/.test(j));

  // A rewatch: trying the film again puts it back (the watch was before this try).
  await tryOn('movie', 101);
  await home();
  j = await jump(); say('after trying the film again:', j);
  check('rewatch: the film is back, newest first', /^.*Miracle on 34th Street.*\|.*Severance/.test(j));

  // The series: taken out by hand on its page.
  await js("openDetail({ kind: 'tv', id: 202, title: 'Severance' }); 0"); await wait(2500);
  const shown = await js("!document.getElementById('d-tried').hidden");
  check('the title page offers to take it out', shown);
  await js("document.getElementById('d-tried-out').click(); 0"); await wait(1500);
  await home();
  j = await jump(); say('after taking the series out:', j);
  check('series taken out', !/Severance/.test(j) && /Miracle/.test(j));
  const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).tried || [];
  check('saved for next time', saved.length === 1 && saved[0].id === 101 && saved[0].where === 'Hulu');
  say('screen at the end:', await js("screen + ' / home hidden: ' + document.getElementById('screen-home').hidden + ' / detail hidden: ' + document.getElementById('screen-detail').hidden"));
  await wc.capturePage().then((i) => fs.writeFileSync(path.join(__dirname, 'out', 'tried-home.png'), i.toPNG()));
  app.exit(0);
});
