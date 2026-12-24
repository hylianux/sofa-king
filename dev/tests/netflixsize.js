require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The Big view (Netflix-like) layout's cards fill the room they have (owner, December 24, 2026,
// a photo of their TV: the cards "all seem pretty small", with an empty band under the row). On a
// 1920×1080, 1280×720, 1280×800 (Steam Deck) and 3840×2160 screen: how wide the cards are, and how
// much of the screen is left empty under the row, before the next row's name and the footer.
// Screenshots out/netflixsize-<w>x<h>.png. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-netflixsize');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'netflixsize.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const say = (...a) => { log.push(a.join(' ')); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, layout: 'netflix', trailers: { home: false, page: false }, searchMine: false, onlyMine: false, tasteRows: false,
  look: { theme: process.argv.find((x) => x.startsWith('--mood='))?.slice(7) || 'christmas', custom: null },
}));
let uid = 1000;
const names = ['Elf', 'Carol', 'Trading Places', 'You\'ve Got Mail', 'Die Hard', 'Cast Away', 'Love Actually', 'Klaus'];
const fake = (n) => Array.from({ length: n }, (_, i) => ({ id: ++uid, media_type: 'movie', title: names[i % 8], poster_path: `/p${uid}.jpg`, backdrop_path: `/b${uid}.jpg`, vote_average: 6.7, vote_count: 900, overview: 'When young Buddy falls into Santa\'s gift sack on Christmas Eve, he\'s transported back to the North Pole and raised as a toy-making elf.', release_date: '2003-10-09', popularity: 100 - i }));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return /deezer|musicbrainz|itunes|youtube/.test(u.hostname) ? new Response('{"data":[]}') : realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (/^\/(movie|tv)\/\d+$/.test(p)) return J({ id: 1, title: 'Elf', overview: 'An elf.', vote_average: 6.7, vote_count: 9, release_date: '2003-10-09', runtime: 97, genres: [], credits: { cast: [], crew: [] }, 'watch/providers': { results: {} }, videos: { results: [] }, release_dates: { results: [] } });
  if (p.startsWith('/trending') || p.startsWith('/discover') || /recommendations|popular|top_rated|now_playing/.test(p)) return J({ results: fake(16), page: 1, total_pages: 2 });
  return J({ results: [], genres: [] });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    let n = 0;
    const hues = ['#3a5f8a', '#8a3a5f', '#5f8a3a', '#8a6a3a', '#3a8a7a'];
    session.defaultSession.protocol.handle('https', async (req) => {
      const wide = /\/b|w780|w1280/.test(new URL(req.url).pathname);
      const c = hues[(n++) % hues.length];
      return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide ? 1280 : 300}" height="${wide ? 720 : 450}"><rect width="100%" height="100%" fill="${c}"/><circle cx="70%" cy="40%" r="${wide ? 160 : 60}" fill="rgba(255,255,255,.35)"/></svg>`, { headers: { 'content-type': 'image/svg+xml' } });
    });
    await wait(6000);
    const win = BaseWindow.getAllWindows()[0];
    const wc = win.contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    for (const [w, h] of [[1920, 1080], [1280, 720], [1280, 800], [3840, 2160]]) {
      win.setContentSize(w, h); await wait(2500);
      await js("document.querySelector('.row.active .card')?.focus(); 0"); await wait(1200);
      const m = await js(`(() => {
        const r = (e) => e && e.getBoundingClientRect();
        const row = document.querySelector('.row.active');
        const cards = [...row.querySelectorAll('.row-cards .card')];
        const plain = cards.find((c) => !c.classList.contains('wide'));
        const wide = cards.find((c) => c.classList.contains('wide'));
        const below = [...document.querySelectorAll('.row-hint, .rows-hint, .more-rows, [class*=hint]')].map(r).filter((x) => x && x.height && x.top > r(row).top).sort((a, b) => a.top - b.top)[0];
        const foot = r(document.querySelector('#footer, .footer, footer'));
        const rowBottom = Math.max(...cards.map((c) => r(c).bottom));
        return { vw: innerWidth, vh: innerHeight, zoom: devicePixelRatio, rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
          hero: r(document.getElementById('hero')).bottom, rowTop: r(row).top, rowBottom, plain: plain && r(plain).width, wide: wide && r(wide).width,
          below: below ? below.top : null, foot: foot ? foot.top : null, fits: cards.filter((c) => r(c).right <= innerWidth + 1).length };
      })()`);
      if (w === 1920) say('parts:', JSON.stringify(await js(`(() => {
        const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; };
        const row = document.querySelector('.row.active'); const wide = row.querySelector('.card.wide'); const plain = row.querySelector('.card:not(.wide)');
        return { top: r(document.querySelector('.top')), hero: r(document.getElementById('hero')), heroText: r(document.querySelector('.hero-text')), chips: r(document.getElementById('hero-chips')),
          up: r(document.getElementById('row-hint-up')), rows: r(document.getElementById('rows')), row: r(row), h2: r(row.querySelector('h2')), plain: r(plain), plainPoster: r(plain.querySelector('.poster')), plainName: r(plain.querySelector('.name')),
          wide: r(wide), wideName: r(wide.querySelector('.name')), wideSub: r(wide.querySelector('.sub')), down: r(document.getElementById('row-hint-down')), foot: r(document.querySelector('.footer, footer, #footer, .hints-bar')),
          rowsShown: document.querySelectorAll('#rows .row').length, upShow: document.getElementById('row-hint-up').className, downShow: document.getElementById('row-hint-down').className };
      })()`)));
      const gapTo = m.below || m.foot;
      const empty = (gapTo - m.rowBottom) / m.vh;
      say(`${w}x${h}: page ${m.vw}x${m.vh} rem ${m.rem}px; hero ends ${Math.round(m.hero)}, row ${Math.round(m.rowTop)}–${Math.round(m.rowBottom)}, next ${Math.round(gapTo)}; card ${Math.round(m.plain)} (${(m.plain / m.vw * 100).toFixed(1)}% wide), selected ${Math.round(m.wide)}; ${m.fits} cards on screen; empty under the row ${(empty * 100).toFixed(1)}% of the height`);
      await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', `netflixsize-${w}x${h}.png`), img.toPNG()));
      check(`${w}x${h}: little room left empty under the row`, empty < 0.06, `${(empty * 100).toFixed(1)}%`);
      check(`${w}x${h}: cards big enough (≥ 9% of the width)`, m.plain / m.vw >= 0.09, `${(m.plain / m.vw * 100).toFixed(1)}%`);
      check(`${w}x${h}: the row still fits above the next row's name`, m.rowBottom <= gapTo + 1);
    }
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
