require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Marking films watched, without Trakt or a server: the title page's "Mark as watched" drops the
// film from a genre's list hiding what you've watched straight away (B lands next to where it
// was); going to watch a film somewhere and coming back a while later asks "Did you watch it?"
// (back quickly: not asked); and a title's cast and "More like this" rows start at the left for
// each title. Pretend TMDB; "a while" is 3 seconds here (SOFA_AWAY_MS).
const path = require('path'); const fs = require('fs');
process.env.SOFA_AWAY_MS = '3000';
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-watchask');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'watchask.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true },
}));
const T = (id) => ({ id, title: `Film ${id}`, release_date: '2001-01-01', vote_count: 100, vote_average: 6, poster_path: null });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  const page = Number(u.searchParams.get('page') || 1);
  if (p === '/discover/movie') return J({ page, total_pages: 2, results: Array.from({ length: 20 }, (_, i) => T((page - 1) * 20 + i + 1)) });
  if (p === '/discover/tv') return J({ page: 1, total_pages: 1, results: [] });
  const m = /^\/movie\/(\d+)$/.exec(p);
  if (m) {
    const cast = Array.from({ length: 30 }, (_, i) => ({ id: 1000 + i, name: `Actor ${i}`, character: `Part ${i}`, profile_path: null }));
    return J({ ...T(+m[1]), overview: 'About it.', genres: [], runtime: 90, credits: { cast, crew: [] }, external_ids: {}, 'watch/providers': { results: {} },
      production_companies: [], recommendations: { results: Array.from({ length: 20 }, (_, i) => T(500 + i)) }, similar: { results: [] } });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(5000);
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  const js = (c) => wc.executeJavaScript(c);
  const titles = () => js("[...document.querySelectorAll('#more-grid .card')].map((c) => c.dataset.key)");
  const conf = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));

  // A genre's list, hiding what you've watched (offered now even with no Trakt or server).
  await js("openMore({ title: 'Action', spec: { source: 'genre', genre: 'action' } }, { eyebrow: 'Genre' }); 0"); await wait(2500);
  check('the switch is offered without Trakt or a server', await js("!document.getElementById('more-hide').hidden"));
  await js("document.getElementById('more-hide').click(); 0"); await wait(2000);
  check('switched on', await js("document.getElementById('more-hide').classList.contains('on')"));

  // Film 5's page: Mark as watched. B: it's gone from the list, and the highlight is next door.
  await js("document.querySelector('#more-grid .card[data-key=\"movie:5\"]').focus(); document.activeElement.click(); 0"); await wait(2500);
  check('the title page offers Mark as watched', await js("!document.getElementById('d-trakt').hidden && /Mark as watched/.test(document.getElementById('d-trakt-row').textContent)"),
    await js("document.getElementById('d-trakt-head').textContent"));
  await js("[...document.querySelectorAll('#d-trakt-row button')].find((b) => /Mark as watched/.test(b.textContent)).click(); 0"); await wait(800);
  check('marked, kept by the app', conf().marked && conf().marked.some((m) => m.kind === 'movie' && m.id === 5));
  await js('back(); 0'); await wait(800);
  const t = await titles();
  check('back in the list: Film 5 gone straight away', !t.includes('movie:5') && t.includes('movie:4') && t.includes('movie:6'));
  check('the highlight is on its neighbour', ['movie:6', 'movie:4'].includes(await js('document.activeElement.dataset.key')), await js('document.activeElement.dataset.key'));
  check('the note counts it', /Hiding 1 /.test(await js("document.getElementById('more-hidden-note').textContent")));
  await js('back(); 0'); await wait(500);
  await js("openMore({ title: 'Action', spec: { source: 'genre', genre: 'action' } }, { eyebrow: 'Genre' }); 0"); await wait(2500);
  check('next visit: still hidden', !(await titles()).includes('movie:5'));
  await js('back(); 0'); await wait(500);

  // Went to watch Film 7 (a watch button), back quickly: not asked.
  await js("remember({ kind: 'movie', id: 7, title: 'Film 7', year: '2001' }, 'Netflix'); 0");
  await wait(500); await js("tv.action('home'); 0"); await wait(1500);
  check('back within a short while: not asked', (await js('screen')) !== 'sure', await js('screen'));

  // Went to watch Film 8, back after "a while": asked. Leave it alone: nothing marked.
  await js("remember({ kind: 'movie', id: 8, title: 'Film 8', year: '2001' }, 'Netflix'); 0");
  await wait(3500); await js("tv.action('home'); 0"); await wait(1500);
  check('back after a while: asked', (await js('screen')) === 'sure' && /Did you watch Film 8\?/.test(await js("document.getElementById('sure-title').textContent")),
    await js("document.getElementById('sure-eyebrow').textContent"));
  await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'watchask-ask.png'), img.toPNG()));
  check('starts on Leave it alone', await js("document.activeElement.id === 'sure-no'"));
  await js("document.getElementById('sure-no').click(); 0"); await wait(800);
  check('left alone: not marked, still in Jump back in', !conf().marked.some((m) => m.id === 8) && conf().tried.some((x) => x.id === 8));
  await js("tv.action('home'); 0"); await wait(1500);
  check('asked only once', (await js('screen')) !== 'sure');

  // Film 9: asked, Mark it as watched: marked, and out of Jump back in.
  await js("remember({ kind: 'movie', id: 9, title: 'Film 9', year: '2001' }, 'YouTube'); 0");
  await wait(3500); await js("tv.action('home'); 0"); await wait(1500);
  check('asked about Film 9', (await js('screen')) === 'sure');
  await js("document.getElementById('sure-yes').click(); 0"); await wait(1000);
  check('marked: kept, out of Jump back in', conf().marked.some((m) => m.id === 9) && !conf().tried.some((x) => x.id === 9));
  check('and hidden from the genre list', (await js('tv.watchedRecent()')).keys.includes('movie:9'));

  // A title's rows start at the left each time.
  await js("openDetail({ kind: 'movie', id: 30, title: 'Film 30' }); 0"); await wait(2500);
  await js("document.getElementById('d-people').scrollLeft = 2000; document.getElementById('d-like').scrollLeft = 2000; 0"); await wait(200);
  const before = await js("[document.getElementById('d-people').scrollLeft, document.getElementById('d-like').scrollLeft]");
  await js('back(); 0'); await wait(500);
  await js("openDetail({ kind: 'movie', id: 31, title: 'Film 31' }); 0"); await wait(2500);
  const after = await js("[document.getElementById('d-people').scrollLeft, document.getElementById('d-like').scrollLeft]");
  check('cast and More like this start at the left for the next title', before[0] > 0 && before[1] > 0 && after[0] === 0 && after[1] === 0, `${before} → ${after}`);
  app.exit(0);
});
