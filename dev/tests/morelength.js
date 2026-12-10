require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A genre's full list: All lengths / Half length / Full length. All lengths to start (and each time
// a list opens); Half length asks TMDB for films under an hour and half-hour shows; Full length for
// the rest; another kind of list (Trending) has no length buttons. Pretend TMDB, which answers by
// the runtime asked for.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-morelength');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'morelength.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true },
}));
// Films 1–10 run 45 minutes, 11–20 run 100; shows 1–10 have 22-minute episodes, 11–20 have 50.
const asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  const d = /^\/discover\/(movie|tv)$/.exec(p);
  if (d) {
    const k = d[1];
    const gte = Number(u.searchParams.get('with_runtime.gte') || 0); const lte = Number(u.searchParams.get('with_runtime.lte') || 0);
    asked.push({ k, gte, lte });
    const len = (i) => (k === 'movie' ? (i <= 10 ? 45 : 100) : (i <= 10 ? 22 : 50));
    const ids = Array.from({ length: 20 }, (_, i) => i + 1).filter((i) => (!gte || len(i) >= gte) && (!lte || len(i) <= lte));
    return J({ page: 1, total_pages: 1, results: ids.map((i) => (k === 'movie'
      ? { id: i, title: `Film ${i}`, release_date: '2001-01-01', vote_count: 100, poster_path: null, popularity: 100 - i }
      : { id: 500 + i, name: `Show ${i}`, first_air_date: '2001-01-01', vote_count: 100, poster_path: null, popularity: 100 - i })) });
  }
  if (p === '/trending/all/week') return J({ page: 1, total_pages: 1, results: [{ id: 1, media_type: 'movie', title: 'Film 1', release_date: '2001-01-01', poster_path: null }] });
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(400); };
    const titles = () => js("[...document.querySelectorAll('#more-grid .card')].map((c) => c.dataset.key).sort().join(',')");
    const chosen = () => js("document.querySelector('#more-length .chosen').dataset.length");
    const pick = async (len) => { await js(`document.querySelector('#more-length [data-length="${len}"]').click(); 0`); await wait(1500); };
    const open = async () => { await js("openMore({ title: 'Comedy', spec: { source: 'genre', genre: 'comedy' } }, { eyebrow: 'Genre' }); 0"); await wait(2000); };
    const films = (t) => t.split(',').filter((x) => x.startsWith('movie:')).map((x) => +x.split(':')[1]);
    const shows = (t) => t.split(',').filter((x) => x.startsWith('tv:')).map((x) => +x.split(':')[1] - 500);

    await open();
    check('the length buttons show, All lengths chosen', await js("!document.getElementById('more-length').hidden") && (await chosen()) === 'all');
    let t = await titles();
    check('All lengths: everything, no length asked for', films(t).length === 20 && shows(t).length === 20 && asked.every((a) => !a.gte && !a.lte), `${films(t).length} films, ${shows(t).length} shows`);
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'morelength-all.png'), img.toPNG()));

    asked.length = 0; await pick('short');
    t = await titles();
    check('Half length asks for films under an hour and half-hour shows', asked.some((a) => a.k === 'movie' && a.gte === 1 && a.lte === 59) && asked.some((a) => a.k === 'tv' && a.gte === 1 && a.lte === 35), JSON.stringify(asked));
    check('Half length: only the short ones', films(t).every((i) => i <= 10) && shows(t).every((i) => i <= 10) && films(t).length === 10 && shows(t).length === 10, t);
    check('Half length chosen', (await chosen()) === 'short');
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'morelength-half.png'), img.toPNG()));

    asked.length = 0; await pick('full');
    t = await titles();
    check('Full length asks for an hour or more (and longer shows), no upper limit', asked.some((a) => a.k === 'movie' && a.gte === 60 && !a.lte) && asked.some((a) => a.k === 'tv' && a.gte === 36 && !a.lte), JSON.stringify(asked));
    check('Full length: only the long ones', films(t).every((i) => i > 10) && shows(t).every((i) => i > 10) && films(t).length === 10, t);

    // Movies only, still Full length.
    await js("document.querySelector('#more-kind [data-kind=\"movie\"]').click(); 0"); await wait(1500);
    t = await titles();
    check('Movies with Full length: long films only', shows(t).length === 0 && films(t).length === 10 && films(t).every((i) => i > 10), t);

    // Getting there with the controller: Up from the first card reaches the lengths; ◀ ▶ along them.
    await js("document.querySelector('#more-grid .card').focus(); 0");
    await key('Up');
    let at = await js("document.activeElement.closest('#more-length, #more-kind, #more-hide') ? document.activeElement.closest('[id]').id + ':' + (document.activeElement.dataset.length || document.activeElement.dataset.kind || '') : document.activeElement.className");
    check('Up from the list reaches the length buttons', /^more-length:/.test(at), at);
    const before = at; await key('Right');
    at = await js("(document.activeElement.closest('#more-length') ? 'more-length:' : 'elsewhere:') + (document.activeElement.dataset.length || '')");
    check('▶ moves along the lengths', /^more-length:/.test(at) && at !== before, `${before} → ${at}`);
    await key('Up');
    at = await js("document.activeElement.closest('#more-kind') ? 'kind' : 'elsewhere'");
    check('Up again: Movies / Shows', at === 'kind', at);

    // Back out and in again: All lengths again.
    await js('back(); 0'); await wait(500);
    asked.length = 0; await open();
    check('opening it again starts on All lengths', (await chosen()) === 'all' && asked.every((a) => !a.gte && !a.lte));

    // Trending's whole list: no length buttons.
    await js('back(); 0'); await wait(500);
    await js("openMore({ title: 'Trending this week', spec: { source: 'trending' } }); 0"); await wait(1500);
    check('not on other lists (Trending)', await js("document.getElementById('more-length').hidden"));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
