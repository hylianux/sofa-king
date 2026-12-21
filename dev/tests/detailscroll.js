require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A title's page with a very long right-hand side (lots of places to watch, cast, More like this,
// as for Roseanne): the right side scrolls by itself, the title on the left stays put, every
// highlighted button is fully on screen, the next title starts at the top, and a short page
// doesn't scroll at all. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-detailscroll');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'detailscroll.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US',
}));
const P = (names) => names.map((n, i) => ({ provider_id: 100 + i, provider_name: n, logo_path: null }));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  const tv = /^\/tv\/(\d+)$/.exec(p);
  if (tv) {
    const long = tv[1] === '1876';
    const cast = Array.from({ length: long ? 30 : 0 }, (_, i) => ({ id: 1000 + i, name: `Actor ${i}`, character: `Part ${i}`, profile_path: null }));
    return J({
      id: +tv[1], name: long ? 'Roseanne' : 'Short Show', first_air_date: '1988-10-18', overview: 'A working-class family.', genres: [], vote_count: 500, vote_average: 7.5,
      number_of_seasons: 10, episode_run_time: [22], credits: { cast, crew: [] }, external_ids: { imdb_id: 'tt0094540' }, production_companies: [],
      'watch/providers': { results: { US: long ? {
        flatrate: P(['Peacock', 'Philo', 'fuboTV', 'Sling TV', 'Hoopla', 'DIRECTV', 'Spectrum On Demand', 'Frndly TV']),
        free: P(['Pluto TV', 'Tubi TV', 'The Roku Channel', 'Freevee', 'Plex', 'Crackle']),
        rent: P(['Amazon Video', 'Apple TV', 'Google Play Movies', 'Vudu', 'Microsoft Store']),
        buy: P(['Amazon Video', 'Apple TV', 'Google Play Movies', 'Vudu', 'Microsoft Store']),
      } : {} } },
      recommendations: { results: long ? Array.from({ length: 16 }, (_, i) => ({ id: 3000 + i, name: `Sitcom ${i}`, first_air_date: '1990-01-01', poster_path: null, vote_count: 50 })) : [] },
      similar: { results: [] },
    });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); };
    const titleTop = () => js("Math.round(document.getElementById('d-title').getBoundingClientRect().top)");
    const where = () => js(`(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); const s = document.querySelector('#screen-detail .d-side').getBoundingClientRect();
      return { inSide: Boolean(a.closest('.d-side')), text: (a.textContent || '').trim().slice(0, 30), visible: r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && r.top >= 0 && r.bottom <= innerHeight,
        sideTop: document.querySelector('#screen-detail .d-side').scrollTop }; })()`);

    await js("openDetail({ kind: 'tv', id: 1876, title: 'Roseanne' }); 0"); await wait(3500);
    const side = await js("(() => { const s = document.querySelector('#screen-detail .d-side'); return { tall: s.scrollHeight, shown: s.clientHeight, page: document.querySelector('#screen-detail .detail').scrollHeight - document.querySelector('#screen-detail .detail').clientHeight }; })()");
    check('the right side is taller than the screen, and scrolls by itself', side.tall > side.shown + 100 && side.page <= 1, JSON.stringify(side));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'detailscroll-top.png'), img.toPNG()));
    const top0 = await titleTop();

    // Into the right side, then down it to the end.
    let at = await where();
    for (let i = 0; i < 6 && !at.inSide; i++) { key('Right'); await wait(350); at = await where(); }
    check('Right reaches the right side', at.inSide, at.text);
    const tops = new Set([await titleTop()]); let hidden = []; let maxScroll = 0; let last = '';
    for (let i = 0; i < 40; i++) {
      key('Down'); await wait(380);
      at = await where();
      tops.add(await titleTop());
      if (!at.visible) hidden.push(at.text);
      maxScroll = Math.max(maxScroll, at.sideTop);
      if (at.text === last && !at.inSide) break;
      last = at.text;
    }
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'detailscroll-bottom.png'), img.toPNG()));
    check('the title on the left never moved', tops.size === 1 && tops.has(top0), [...tops].join(','));
    check('the right side scrolled', maxScroll > 100, `${Math.round(maxScroll)}px`);
    check('every highlighted button fully on screen', hidden.length === 0, hidden.slice(0, 4).join(' | '));
    check('fades show while there is more', await js("document.querySelector('#screen-detail .d-side').className"), await js("document.querySelector('#screen-detail .d-side').className"));
    // Back up to the top.
    for (let i = 0; i < 40; i++) { key('Up'); await wait(250); }
    await wait(500);
    check('Up all the way: back at the top', (await js("document.querySelector('#screen-detail .d-side').scrollTop")) < 2, String(await js("document.querySelector('#screen-detail .d-side').scrollTop")));

    // With the trailer showing at the top (owner, December 20, 2026: down the right side and back up,
    // the trailer stayed out of sight): back up to the first button shows the trailer whole again.
    await js("$('d-trailer').hidden = false; document.querySelector('#screen-detail .d-side').scrollTop = 0; 0"); await wait(300);
    at = await where();
    for (let i = 0; i < 6 && !at.inSide; i++) { key('Right'); await wait(350); at = await where(); }
    for (let i = 0; i < 8; i++) { key('Down'); await wait(350); }
    const down = await js("document.querySelector('#screen-detail .d-side').scrollTop");
    for (let i = 0; i < 40 && (await where()).inSide; i++) { const before = (await where()).text; key('Up'); await wait(300); if ((await where()).text === before) break; }
    await wait(600);
    const tr = await js("(() => { const t = $('d-trailer').getBoundingClientRect(); const s = document.querySelector('#screen-detail .d-side').getBoundingClientRect(); return { top: Math.round(t.top - s.top), scroll: document.querySelector('#screen-detail .d-side').scrollTop }; })()");
    check('with a trailer: down the right side and back up, the trailer shows again', down > 100 && tr.scroll < 2 && tr.top >= 0, `down ${Math.round(down)}px, back ${JSON.stringify(tr)}`);
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'detailscroll-trailer.png'), img.toPNG()));
    await js("$('d-trailer').hidden = true; 0");

    // Scroll down, leave, open a short title: starts at the top, nothing to scroll.
    await js("document.querySelector('#screen-detail .d-side').scrollTop = 800; 0");
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'tv', id: 42, title: 'Short Show' }); 0"); await wait(3000);
    const short = await js("(() => { const s = document.querySelector('#screen-detail .d-side'); return { top: s.scrollTop, fits: s.scrollHeight <= s.clientHeight + 1, cls: s.className }; })()");
    check('the next title starts at the top; a short one has nothing to scroll and no fades', short.top === 0 && short.fits && !/more-/.test(short.cls), JSON.stringify(short));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'detailscroll-short.png'), img.toPNG()));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
