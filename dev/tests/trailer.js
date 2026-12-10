require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Trailers in the top picture on Home: stop on a card for 2 s and its trailer plays (YouTube's
// embedded player, real YouTube: an open-licence film, Big Buck Bunny, stands in for the trailer),
// muted, YouTube's buttons hidden, the picture changing only once it plays; moving on, the menu or
// a title's page stops it; a title without a trailer plays nothing; With sound and Off. A title's
// page: the box at the top of the right side plays the whole trailer with sound at once, stops on
// leaving, no box without a trailer; muted and off there. Pretend TMDB.
const path = require('path'); const fs = require('fs');
// --layout=ps5 (or ps3-xmb) for another layout's top picture; the screenshot is named after it.
const LAYOUT = (process.argv.find((a) => a.startsWith('--layout=')) || '--layout=netflix').slice(9);
const { app, BaseWindow, webContents } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-trailer');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', `trailer-${(process.argv.find((a) => a.startsWith('--layout=')) || '--layout=netflix').slice(9)}.txt`); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', layout: LAYOUT,
}));
const BUNNY = 'aqz-KE-bpKQ';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  const m = /^\/movie\/(\d+)$/.exec(p);
  if (m) {
    const id = +m[1];
    // Film 2 has no trailer; the others have a teaser, a featurette and the trailer (picked).
    const videos = id === 2 ? [] : [
      { site: 'YouTube', key: 'teaserteas1', type: 'Teaser', official: true, iso_639_1: 'en' },
      { site: 'YouTube', key: 'featurette1', type: 'Featurette', official: true, iso_639_1: 'en' },
      { site: 'YouTube', key: BUNNY, type: 'Trailer', official: true, iso_639_1: 'en' },
    ];
    return J({ id, title: `Film ${id}`, release_date: '2001-01-01', overview: 'A film.', genres: [], runtime: 90, vote_count: 100, vote_average: 7,
      credits: { cast: [], crew: [] }, external_ids: {}, 'watch/providers': { results: {} }, videos: { results: videos } });
  }
  if (p.startsWith('/trending') || p.startsWith('/discover')) {
    return J({ page: 1, total_pages: 1, results: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, media_type: 'movie', title: `Film ${i + 1}`, release_date: '2001-01-01', vote_count: 100, vote_average: 7, poster_path: null, backdrop_path: null, popularity: 100 - i })) });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(6000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    // (In the Netflix-like layout it plays inside the selected card; in the others, in the big picture.)
    const state = () => js("(() => { const f = document.querySelector('#hero-trailer iframe, #rows .card-trailer iframe'); const layer = document.querySelector('#rows .card-trailer'); return { frame: f ? f.src : null, inCard: Boolean(layer && layer.closest('.card') === document.activeElement), shown: Boolean(document.querySelector('#hero-trailer.shown, #rows .card-trailer.shown')), trailing: document.getElementById('hero').classList.contains('trailing') }; })()");
    const IN_CARD = LAYOUT === 'netflix';
    const player = () => { const f = wc.mainFrame.framesInSubtree.find((x) => /youtube(-nocookie)?\.com\/embed\//.test(x.url) && x.parent === wc.mainFrame); return f ? f.executeJavaScript("(() => { const v = document.querySelector('video'); const c = document.querySelector('.ytp-chrome-bottom'); return { t: v && v.currentTime, paused: v && v.paused, muted: v && v.muted, chrome: c ? getComputedStyle(c).display : 'none' }; })()") : null; };
    const onCard = async (id) => { await js(`document.querySelector('#rows .card[data-key="movie:${id}"]').focus(); 0`); };
    const playing = async (ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const s = await state(); if (s.shown && (IN_CARD ? s.inCard && !s.trailing : s.trailing)) return true; await wait(250); } return false; };

    const sw = () => js("['s-tr-home', 's-tr-home-sound', 's-tr-page', 's-tr-page-sound'].map((id) => { const b = document.getElementById(id); return b.hidden ? '-' : b.classList.contains('on') ? '1' : '0'; }).join('')");
    check('Settings switches: Home on, its sound off; title page on, its sound on', (await sw()) === '1011', await sw());
    check('the first card is there', await js("Boolean(document.querySelector('#rows .card[data-key=\"movie:1\"]'))"), await js("[...document.querySelectorAll('#rows .card')].slice(0, 4).map((c) => c.dataset.key).join(',')"));
    await onCard(2); await wait(500); await onCard(1); await wait(1000);
    check('not straight away (waits on the card)', !(await state()).frame);
    const ok = await playing();
    let s = await state();
    check(IN_CARD ? 'after a moment the trailer plays inside the selected card (the big picture stays)' : 'after a moment the trailer plays in the top picture', ok, JSON.stringify(s));
    check('the trailer, not the teaser or featurette, muted', (s.frame || '').includes(`/embed/${BUNNY}?`) && /mute=1/.test(s.frame || ''), s.frame);
    await wait(1500);
    let pl = await player();
    check('YouTube plays it (no Error 153), muted, with its buttons hidden', pl && pl.t > 0.5 && !pl.paused && pl.muted && pl.chrome === 'none', JSON.stringify(pl));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', `trailer-playing-${LAYOUT}.png`), img.toPNG()));

    // Moving on stops it at once; a film without a trailer plays nothing.
    await onCard(2); await wait(200);
    s = await state();
    check('moving to another card stops it at once', !s.trailing && !s.shown, JSON.stringify(s));
    await wait(4500);
    check('a film without a trailer: nothing plays', !(await state()).frame && !(await player()));

    // The menu stops it.
    await onCard(3);
    check('the next one plays too', await playing());
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'F10' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'F10' }); await wait(800);
    s = await state();
    check('opening the menu stops it', !s.trailing && !s.shown, JSON.stringify(s));
    const ov = webContents.getAllWebContents().find((w) => /overlay\.html$/.test(w.getURL()));
    await ov.executeJavaScript("document.getElementById('resume').click(); 0"); await wait(800);

    // With sound.
    await js("document.getElementById('s-tr-home-sound').click(); 0"); await wait(500);
    check('the sound switch for Home goes on', (await sw()) === '1111', await sw());
    await onCard(4);
    check('with sound: it plays', await playing());
    await wait(1000);
    pl = await player();
    check('with sound: not muted', /mute=0/.test((await state()).frame || '') && pl && !pl.muted, JSON.stringify(pl));

    // A opens the title's page: Home's stops, the page's own plays (with sound), in the box at the top right.
    await js("document.querySelector('#rows .card[data-key=\"movie:4\"]').click(); 0"); await wait(1200);
    s = await state();
    check("opening the title's page stops Home's", !s.frame || (!s.trailing && !s.shown), JSON.stringify(s));
    const page = () => js("(() => { const b = document.getElementById('d-trailer'); const f = b.querySelector('iframe'); const r = b.getBoundingClientRect(); const side = document.querySelector('#screen-detail .d-side'); return { box: !b.hidden, first: side.firstElementChild === b || [...side.children].find((c) => !c.hidden) === b, frame: f ? f.src : null, shown: document.getElementById('d-trailer-play').classList.contains('shown'), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }; })()");
    const pagePlaying = async (ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const p = await page(); if (p.shown) return true; await wait(250); } return false; };
    check("the title's page plays it at once, at the top of the right side", await pagePlaying(), JSON.stringify(await page()));
    let pg = await page();
    check('a 16:9 box, first on the right, with sound', pg.box && pg.first && Math.abs(pg.w / pg.h - 16 / 9) < 0.03 && /mute=0/.test(pg.frame || ''), JSON.stringify(pg));
    await wait(1000);
    pl = await player();
    check('the page\'s trailer plays, not muted', pl && pl.t > 0.5 && !pl.paused && !pl.muted, JSON.stringify(pl));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', `trailer-page-${LAYOUT}.png`), img.toPNG()));
    await js('back(); 0'); await wait(800);
    check("leaving the page stops it", !(await page()).frame && !(await player()));
    await js("openDetail({ kind: 'movie', id: 2, title: 'Film 2' }); 0"); await wait(2500);
    check('a title without a trailer: no box', !(await page()).box);
    await js('back(); 0'); await wait(800);
    await js("document.getElementById('s-tr-page-sound').click(); 0"); await wait(500);
    check("the page's sound switch goes off", (await sw()) === '1110', await sw());
    await js("openDetail({ kind: 'movie', id: 6, title: 'Film 6' }); 0");
    check('muted on the page: plays muted', (await pagePlaying()) && /mute=1/.test((await page()).frame || ''));
    await js('back(); 0'); await wait(800);
    await js("document.getElementById('s-tr-page').click(); 0"); await wait(500);
    check("the page's switch goes off, and its sound switch goes away", (await sw()) === '110-', await sw());
    await js("openDetail({ kind: 'movie', id: 6, title: 'Film 6' }); 0"); await wait(3000);
    check("off on the page: no box", !(await page()).box && !(await page()).frame);
    await js('back(); 0'); await wait(800);

    // Off.
    await js("document.getElementById('s-tr-home').click(); 0"); await wait(500);
    check("Home's switch goes off, and its sound switch goes away", (await sw()) === '0-0-', await sw());
    await onCard(5); await wait(5000);
    check('off: nothing plays', !(await state()).frame);
    const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
    check('the choices are saved', saved.trailers && saved.trailers.home === false && saved.trailers.page === false && saved.trailers.homeSound === true && saved.trailers.pageSound === false, JSON.stringify(saved.trailers));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
