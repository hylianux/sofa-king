require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A title's page: a long description shows "See more" (A opens all of it, "See less" closes it;
// reachable with Up from Watch on); a short one has no button; the next title starts closed.
// Cast & crew: the cast first in billing order (TMDB's `order`, sent here shuffled), then the
// creator, director and writer at the end. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-detailmore');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'detailmore.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US',
}));
const LONG = Array.from({ length: 14 }, (_, i) => `Sentence ${i + 1} of a long description that keeps going well past what fits.`).join(' ');
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  const m = /^\/movie\/(\d+)$/.exec(p);
  if (m) {
    const long = m[1] === '1';
    // Billing order 0–5, sent out of order.
    const cast = [3, 0, 5, 1, 4, 2].map((o) => ({ id: 100 + o, name: `Actor ${o}`, character: o === 0 ? 'The Lead' : `Part ${o}`, order: o, profile_path: null }));
    const crew = [{ id: 900, name: 'Dee Rector', job: 'Director' }, { id: 901, name: 'Rita Writer', job: 'Screenplay' }];
    return J({ id: +m[1], title: long ? 'Long Story' : 'Short Story', release_date: '2001-01-01', overview: long ? LONG : 'Brief.', genres: [], runtime: 90, vote_count: 100, vote_average: 7,
      credits: { cast, crew }, external_ids: {}, 'watch/providers': { results: { US: { flatrate: [{ provider_id: 8, provider_name: 'Netflix' }] } } },
      production_companies: [], recommendations: { results: [] }, similar: { results: [] } });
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
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(450); };
    const btn = () => js("({ shown: !document.getElementById('d-more-text').hidden, text: document.getElementById('d-more-text').textContent, h: document.getElementById('d-overview').clientHeight, full: document.getElementById('d-overview').scrollHeight })");

    await js("openDetail({ kind: 'movie', id: 1, title: 'Long Story' }); 0"); await wait(3000);
    let b = await btn();
    check('a long description is cut off, with See more', b.shown && b.text === 'See more' && b.full > b.h + 2, JSON.stringify(b));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'detailmore-closed.png'), img.toPNG()));

    // Up from Watch on reaches it.
    await js("document.querySelector('#d-watch [data-nav]').focus(); 0");
    await key('Up');
    check('Up from Watch on reaches See more', await js("document.activeElement.id === 'd-more-text'"), await js('document.activeElement.id || document.activeElement.className'));
    const closedH = b.h;
    await key('Enter'); await wait(300);
    b = await btn();
    check('A opens all of it: See less', b.text === 'See less' && b.h >= b.full - 2 && b.h > closedH, JSON.stringify(b));
    check('the button stays on screen and focused', await js("(() => { const r = document.activeElement.getBoundingClientRect(); return document.activeElement.id === 'd-more-text' && r.top >= 0 && r.bottom <= innerHeight; })()"));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'detailmore-open.png'), img.toPNG()));
    await key('Enter'); await wait(300);
    b = await btn();
    check('A again closes it: See more', b.text === 'See more' && b.h === closedH, JSON.stringify(b));

    // Cast & crew order.
    const people = await js("[...document.querySelectorAll('#d-people .person .p-name')].map((n) => n.textContent)");
    check('cast first, stars first, then director and writer', people.join(',') === 'Actor 0,Actor 1,Actor 2,Actor 3,Actor 4,Actor 5,Dee Rector,Rita Writer', people.join(','));

    // Open it, leave, a short one: no button; the long one again: closed.
    await key('Enter'); await wait(200);
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'movie', id: 2, title: 'Short Story' }); 0"); await wait(2500);
    b = await btn();
    check('a short description: no See more', !b.shown, JSON.stringify(b));
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'movie', id: 1, title: 'Long Story' }); 0"); await wait(2500);
    b = await btn();
    check('the next visit starts closed', b.shown && b.text === 'See more' && b.full > b.h + 2, JSON.stringify(b));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
