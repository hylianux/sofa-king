require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// "… for you" rows on Home. Pretend Trakt history: true-crime documentaries (films and series,
// one series watched many episodes) and a few science-fiction action films. Home should get
// "True crime for you" (not a separate Documentary or Crime row: nearly the same titles) and
// "Science fiction for you", without what was already watched; More opens the genre's list; the
// Genres tab has True crime; the Settings switch takes the rows away. Pretend Trakt, pretend TMDB.
const path = require('path'); const fs = require('fs'); const http = require('http');
const UD = path.join(__dirname, 'out', 'userdata-tastes');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
const TR = 18099;
process.env.SOFA_TRAKT_API = `http://127.0.0.1:${TR}`;
const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'tastes.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', debugLog: true, trailers: { home: false, page: false },
  trakt: { clientId: 'client-pretend-0123456789', accessToken: 'access-SECRET-3333', refreshToken: 'refresh-SECRET-4444', expiresAt: Date.now() + 30 * 86400e3, username: 'someone', rows: false },
}));

// ---- what's been watched, and each title's genres (99 documentary, 80 crime, 878 sci-fi, 28 action, 18 drama)
const DAY = 86400e3;
const TITLES = {
  'movie:501': { title: 'The Case of the Missing Heir', genres: [99, 80] },
  'movie:502': { title: 'Cold Trail', genres: [99, 80] },
  'movie:503': { title: 'The Night Shift Murders', genres: [99, 80, 18] },
  'movie:504': { title: 'Verdict', genres: [99, 80] },
  'tv:601': { title: 'Small Town Secrets', genres: [99, 80] },
  'tv:602': { title: 'Unsolved Files', genres: [99, 80] },
  'movie:701': { title: 'Star Raiders', genres: [878, 28] },
  'movie:702': { title: 'Orbit Zero', genres: [878, 28] },
  'movie:703': { title: 'Planet Nine', genres: [878, 28, 18] },
  'movie:801': { title: 'A Quiet Family', genres: [18] },
};
const movieHistory = [501, 502, 503, 504, 701, 702, 703, 801].map((id, i) => ({ watched_at: new Date(Date.now() - (i + 1) * 3 * DAY).toISOString(), movie: { ids: { tmdb: id } } }));
const showHistory = [...Array(12)].map((_, i) => ({ watched_at: new Date(Date.now() - i * DAY).toISOString(), show: { ids: { tmdb: 601 } } }))
  .concat([{ watched_at: new Date(Date.now() - 5 * DAY).toISOString(), show: { ids: { tmdb: 602 } } }]);

// ---- pretend Trakt
const json = (res, o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
http.createServer((req, res) => {
  req.resume();
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/sync/history/movies') return json(res, movieHistory);
  if (p === '/sync/history/shows') return json(res, showHistory);
  return json(res, []);
}).listen(TR, '127.0.0.1');

// ---- pretend TMDB: each title's genres; discover answers by genre (one true-crime film already watched)
const discover = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const t = /^\/3\/(movie|tv)\/(\d+)$/.exec(u.pathname);
  if (t) {
    const info = TITLES[`${t[1]}:${t[2]}`] || { title: 'Something', genres: [] };
    return J({ id: +t[2], title: info.title, name: info.title, genres: info.genres.map((id) => ({ id, name: String(id) })), original_language: 'en', origin_country: ['US'],
      keywords: { keywords: [], results: [] }, credits: { cast: [], crew: [] }, videos: { results: [] }, overview: '' });
  }
  const d = /^\/3\/discover\/(movie|tv)$/.exec(u.pathname);
  if (d) {
    const g = u.searchParams.get('with_genres') || '';
    discover.push(`${d[1]} ${g}`);
    const make = (id, title) => ({ id, title, name: title, poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`, release_date: '2020-01-01', first_air_date: '2020-01-01', popularity: 1000 - id, vote_count: 99, vote_average: 7 });
    if (g === '99,80') return J({ page: 1, total_pages: 3, results: d[1] === 'movie' ? [make(501, 'The Case of the Missing Heir'), make(910, 'Deadly Alibi'), make(911, 'The Confession')] : [make(920, 'Murder in the Valley')] });
    if (g === '878') return J({ page: 1, total_pages: 2, results: d[1] === 'movie' ? [make(930, 'Nebula'), make(701, 'Star Raiders')] : [] });
    return J({ page: 1, total_pages: 1, results: [] });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const readConfig = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
const logText = () => { try { return fs.readdirSync(path.join(UD, 'logs')).map((f) => fs.readFileSync(path.join(UD, 'logs', f), 'utf8')).join('\n'); } catch { return ''; } };

app.whenReady().then(async () => {
  try {
    await wait(6000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const rowTitles = () => js("[...document.querySelectorAll('#rows .row')].map((r) => r.dataset.title)");
    const rowItems = (t) => js(`[...([...document.querySelectorAll('#rows .row')].find((r) => r.dataset.title === ${JSON.stringify(t)}) || document.createElement('i')).querySelectorAll('.card')].map((c) => c.textContent)`);
    let titles = [];
    for (let i = 0; i < 30 && !(titles = await rowTitles()).some((x) => /for you/.test(x)); i++) await wait(500);
    check('Home has "True crime for you"', titles.includes('True crime for you'), JSON.stringify(titles));
    check('and "Science fiction for you" (the other person\'s films)', titles.includes('Science fiction for you'), JSON.stringify(titles));
    check('no separate Documentary or Crime row (nearly the same titles)', !titles.some((x) => /^(Documentary|Crime) for you$/.test(x)), JSON.stringify(titles));
    check('no Drama row (broad genres count for less)', !titles.includes('Drama for you') && !/\[taste\].*Drama/.test(logText()), (logText().match(/\[taste\].*/) || [''])[0]);
    check('the "for you" rows come before Inspired / Trending', titles.indexOf('True crime for you') >= 0 && titles.indexOf('True crime for you') < Math.max(0, titles.indexOf('Trending this week')) + (titles.includes('Trending this week') ? 0 : 99));
    const tc = await rowItems('True crime for you');
    check('true-crime row has films and series', tc.some((x) => /Deadly Alibi/.test(x)) && tc.some((x) => /Murder in the Valley/.test(x)), JSON.stringify(tc));
    check('already-watched title left out', !tc.some((x) => /Missing Heir/.test(x)) && !(await rowItems('Science fiction for you')).some((x) => /Star Raiders/.test(x)));
    check('TMDB asked for documentaries that are also crime (99,80)', discover.includes('movie 99,80') && discover.includes('tv 99,80'), JSON.stringify(discover));
    check('each title\'s genres kept on disk (taste.json)', (() => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(UD, 'taste.json'), 'utf8'))).length >= 9; } catch { return false; } })());
    check('the log says what was picked', /\[taste\] from \d+ titles: .*True crime \(6\)/.test(logText()), (logText().match(/\[taste\].*/) || [''])[0]);

    // More on the row: the genre's list, with the genre's filters.
    await js("[...document.querySelectorAll('#rows .row')].find((r) => r.dataset.title === 'True crime for you').querySelector('.more-btn').click(); 0");
    await wait(2500);
    check('More opens the genre\'s list', (await js("document.getElementById('more-title').textContent")) === 'True crime for you');
    check('with the length filter (a genre\'s list)', (await js("!document.getElementById('more-length').hidden")) === true);
    await js('back(); 0'); await wait(800);

    // The Genres tab has True crime.
    const genres = await js('tv.genres()');
    check('Genres tab lists True crime among the popular ones', (genres.ok || []).some((g) => g.id === 'truecrime' && g.popular), '');

    // The switch in Settings → General → Screen.
    await js("document.getElementById('s-taste').click(); 0"); await wait(3000);
    titles = await rowTitles();
    check('switched off: no "for you" rows', !titles.some((x) => /for you/.test(x)), JSON.stringify(titles));
    check('switched off: saved', readConfig().tasteRows === false);
    await js("document.getElementById('s-taste').click(); 0");
    for (let i = 0; i < 20 && !(titles = await rowTitles()).includes('True crime for you'); i++) await wait(500);
    check('switched back on: the rows return', titles.includes('True crime for you'), JSON.stringify(titles));
    check('no Trakt codes in the log', !/SECRET/.test(logText()));
  } catch (err) {
    check('test ran', false, err.stack);
  }
  app.exit(0);
});
