require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A list that's still loading shows stand-in cards (owner, December 24, 2026: "When I click a
// genres or view more type list and it's loading … everything just looks blank"). A genre's list
// and a row's More, with a pretend TMDB that takes 3 s to answer and a slow "what you watched"
// check: stand-ins show at once, the real cards replace them, and the next page's stand-ins show at
// the end while it loads. Screenshot out/listloading.png.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-listloading');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'listloading.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, trailers: { home: false, page: false }, searchMine: false, onlyMine: false, tasteRows: false,
}));
let uid = 1000; let slow = false;
const fake = (n) => Array.from({ length: n }, (_, i) => ({ id: ++uid, media_type: 'movie', title: `Film ${uid}`, poster_path: null, vote_average: 7, vote_count: 900, release_date: '2003-10-09', popularity: 100 - i }));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return /deezer|musicbrainz|itunes|youtube/.test(u.hostname) ? new Response('{"data":[]}') : realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (slow && (p.startsWith('/discover') || p.startsWith('/trending'))) await new Promise((r) => setTimeout(r, 3000));
  if (p.startsWith('/trending') || p.startsWith('/discover') || /recommendations|popular|top_rated|now_playing/.test(p)) return J({ results: fake(20), page: Number(u.searchParams.get('page') || 1), total_pages: 5, total_results: 100 });
  return J({ results: [], genres: [] });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    await wait(6000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const count = () => js("({ standIns: document.querySelectorAll('#more-grid .card.skeleton').length, cards: document.querySelectorAll('#more-grid .card:not(.skeleton)').length, text: document.getElementById('more-grid').innerText.trim().slice(0, 40) })");
    slow = true;
    await js("openMore({ title: 'Comedy', spec: { source: 'genre', genre: 'comedy', kind: 'movie' } }, { eyebrow: 'Genre' }); 0");
    await wait(300);
    let c = await count();
    check('a genre\'s list: stand-in cards at once, before anything has loaded', c.standIns >= 12 && c.cards === 0, JSON.stringify(c));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'listloading.png'), img.toPNG()));
    for (let i = 0; i < 40 && !(await count()).cards; i++) await wait(250);
    c = await count();
    check('… replaced by the titles once they\'re in', c.cards >= 18, JSON.stringify(c));
    // Scrolling to the end: a few stand-ins at the end while the next page loads.
    await js("const g = document.getElementById('more-grid'); g.scrollTop = g.scrollHeight; 0");
    await wait(400);
    c = await count();
    check('the next page: a few stand-ins at the end, the titles kept', c.standIns > 0 && c.standIns <= 8 && c.cards >= 18, JSON.stringify(c));
    for (let i = 0; i < 40 && (await count()).standIns; i++) await wait(250);
    c = await count();
    check('… gone once that page is in', c.standIns === 0 && c.cards > 20, JSON.stringify(c));
    // A row's More (not a genre): the same.
    await js("openMore({ title: 'Something', spec: { source: 'trending' } }); 0");
    await wait(300);
    c = await count();
    check('a row\'s More: never blank (titles it already has, stand-ins for the rest)', c.standIns > 0 && c.standIns + c.cards >= 12, JSON.stringify(c));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
