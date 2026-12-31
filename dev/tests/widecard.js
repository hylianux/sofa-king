require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Big view's wide card at the front of a row (owner, December 31, 2026, a photo of their TV: it was
// shorter than the posters beside it, and its left edge was cut off). At four screen sizes: as tall
// as the posters, its ring whole on every side and clear of the next card; and still so after Home
// is redrawn while another screen shows. Screenshots out/widecard-<w>x<h>.png. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-widecard');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'widecard.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, layout: 'netflix', trailers: { home: false, page: false }, onlyMine: false, tasteRows: false,
  look: { theme: 'soft-focus', custom: null },
}));
let uid = 1000;
const fake = (n) => Array.from({ length: n }, (_, i) => ({ id: ++uid, media_type: 'movie', title: `Film ${uid}`, poster_path: `/p${uid}.jpg`, backdrop_path: `/b${uid}.jpg`, vote_average: 6.7, vote_count: 900, overview: 'A film.', release_date: '2003-10-09', popularity: 100 - i }));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return /deezer|musicbrainz|itunes|youtube/.test(u.hostname) ? new Response('{"data":[]}') : realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (/^\/(movie|tv)\/\d+$/.test(p)) return J({ id: 1, title: 'Film', overview: 'A film.', vote_average: 6.7, vote_count: 9, release_date: '2003-10-09', runtime: 97, genres: [], credits: { cast: [], crew: [] }, 'watch/providers': { results: {} }, videos: { results: [] }, release_dates: { results: [] } });
  if (p.startsWith('/trending') || p.startsWith('/discover') || /recommendations|popular|top_rated|now_playing/.test(p)) return J({ results: fake(16), page: 1, total_pages: 2 });
  return J({ results: [], genres: [] });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    session.defaultSession.protocol.handle('https', async (req) => {
      const wide = /\/b|w780|w1280/.test(new URL(req.url).pathname);
      return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide ? 1280 : 300}" height="${wide ? 720 : 450}"><rect width="100%" height="100%" fill="${wide ? '#8a6a3a' : '#3a5f8a'}"/></svg>`, { headers: { 'content-type': 'image/svg+xml' } });
    });
    await wait(6000);
    const win = BaseWindow.getAllWindows()[0];
    const wc = win.contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const look = async (name) => {
      await js("document.querySelector('.row.active .card.wide')?.focus(); 0"); await wait(700);
      const m = await js(`(() => {
        const cards = [...document.querySelectorAll('.row.active .row-cards .card:not(.ghost)')];
        const wide = cards.find((c) => c.classList.contains('wide')); const plain = cards.filter((c) => c !== wide)[0];
        const a = wide.querySelector('.poster').getBoundingClientRect(); const b = plain.querySelector('.poster').getBoundingClientRect();
        // How far the ring reaches, and how far anything outside the row's own box is cut off.
        const ring = Math.max(0, ...[...getComputedStyle(wide.querySelector('.poster')).boxShadow.matchAll(/ 0px 0px 0px (\\d+)px/g)].map((x) => +x[1]));
        let left = -1e9, top = -1e9;
        for (let e = wide.parentElement; e; e = e.parentElement) if (getComputedStyle(e).overflowX !== 'visible') { const r = e.getBoundingClientRect(); left = Math.max(left, r.left); top = Math.max(top, r.top); }
        return { wide: [a.width, a.height], plain: [b.width, b.height], top: a.top - b.top, ring, roomLeft: a.left - ring - left, roomTop: a.top - ring - top, gap: b.left - a.right - ring, focused: document.activeElement === wide };
      })()`);
      const say = JSON.stringify(m, (k, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v));
      check(`${name}: the wide card is as tall as the posters and level with them`, m.focused && Math.abs(m.wide[1] - m.plain[1]) <= 1.5 && Math.abs(m.top) <= 1.5, say);
      check(`${name}: its ring isn't cut off on the left or the top`, m.ring > 0 && m.roomLeft >= 0 && m.roomTop >= 0, `${m.roomLeft.toFixed(1)}, ${m.roomTop.toFixed(1)} px to spare`);
      check(`${name}: its ring stays clear of the next card`, m.gap >= 0, `${m.gap.toFixed(1)} px`);
    };
    for (const [w, h] of [[1280, 720], [1280, 800], [1920, 1080], [3840, 2160]]) {
      win.setContentSize(w, h); await wait(1500);
      await look(`${w}x${h}`);
      await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', `widecard-${w}x${h}.png`), img.toPNG()));
    }
    win.setContentSize(1280, 720); await wait(1500);
    // (The size of a poster, where the row ends, and where the next row's name starts.)
    const state = () => js("(() => { const r = document.querySelector('.row.active'); return { poster: r.querySelector('.card:not(.wide) .poster').offsetHeight, bottom: Math.max(...[...r.querySelectorAll('.card:not(.ghost)')].map((c) => c.getBoundingClientRect().bottom)), next: document.getElementById('row-hint-down').getBoundingClientRect().top }; })()");
    const was = await state();
    await js("show('settings'); 0"); await wait(500);
    await js('layoutRows(); 0'); await wait(500); // (what a refresh of Home does)
    await js("show('home'); 0"); await wait(900);
    const now = await state();
    check('Home redrawn while Settings showed: the cards are the size they were', Math.abs(now.poster - was.poster) <= 1, `${was.poster} → ${now.poster}`);
    check("Home redrawn while Settings showed: the row ends above the next row's name", now.next > 0 && now.bottom <= now.next + 1, JSON.stringify(now));
    await look('Home redrawn while Settings showed');
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'widecard-again.png'), img.toPNG()));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
