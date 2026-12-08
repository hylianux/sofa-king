require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
// Trailers in the top picture on Home: stop on a card for 2 s and its trailer plays (YouTube's
// embedded player, real YouTube: an open-licence film, Big Buck Bunny, stands in for the trailer),
// muted, YouTube's buttons hidden, the picture changing only once it plays; moving on, the menu or
// a title's page stops it; a title without a trailer plays nothing; With sound and Off. Pretend TMDB.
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
    const state = () => js("(() => { const f = document.querySelector('#hero-trailer iframe'); return { frame: f ? f.src : null, shown: document.getElementById('hero-trailer').classList.contains('shown'), trailing: document.getElementById('hero').classList.contains('trailing') }; })()");
    const player = () => { const f = wc.mainFrame.framesInSubtree.find((x) => /youtube(-nocookie)?\.com\/embed\//.test(x.url)); return f ? f.executeJavaScript("(() => { const v = document.querySelector('video'); const c = document.querySelector('.ytp-chrome-bottom'); return { t: v && v.currentTime, paused: v && v.paused, muted: v && v.muted, chrome: c ? getComputedStyle(c).display : 'none' }; })()") : null; };
    const onCard = async (id) => { await js(`document.querySelector('#rows .card[data-key="movie:${id}"]').focus(); 0`); };
    const playing = async (ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const s = await state(); if (s.shown && s.trailing) return true; await wait(250); } return false; };

    check('Settings says Trailers: muted to start', (await js("document.getElementById('s-trailers').textContent")) === 'Trailers: muted');
    check('the first card is there', await js("Boolean(document.querySelector('#rows .card[data-key=\"movie:1\"]'))"), await js("[...document.querySelectorAll('#rows .card')].slice(0, 4).map((c) => c.dataset.key).join(',')"));
    await onCard(2); await wait(500); await onCard(1); await wait(1000);
    check('not straight away (waits on the card)', !(await state()).frame);
    const ok = await playing();
    let s = await state();
    check('after a moment the trailer plays in the top picture', ok, JSON.stringify(s));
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
    await js("document.getElementById('s-trailers').click(); 0"); await wait(500);
    check('the setting goes to With sound', (await js("document.getElementById('s-trailers').textContent")) === 'Trailers: with sound');
    await onCard(4);
    check('with sound: it plays', await playing());
    await wait(1000);
    pl = await player();
    check('with sound: not muted', /mute=0/.test((await state()).frame || '') && pl && !pl.muted, JSON.stringify(pl));

    // A opens the title's page: stopped.
    await js("document.querySelector('#rows .card[data-key=\"movie:4\"]').click(); 0"); await wait(1200);
    s = await state();
    check("opening the title's page stops it", !s.frame || (!s.trailing && !s.shown), JSON.stringify(s));
    await js('back(); 0'); await wait(800);

    // Off.
    await js("document.getElementById('s-trailers').click(); 0"); await wait(500);
    check('the setting goes to Off', (await js("document.getElementById('s-trailers').textContent")) === 'Trailers: off');
    await onCard(5); await wait(5000);
    check('off: nothing plays', !(await state()).frame);
    const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
    check('the choice is saved', saved.trailers === 'off', String(saved.trailers));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
