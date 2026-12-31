require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A service's button on a title's page opens that service (owner, December 31, 2026: Paramount+
// opened Amazon). Watchmode also lists it as sold through others, "Paramount+ (Via Amazon Prime)"
// first: those links never go on the service's own button; they're under the other places to watch,
// and open where they're sold. Pretend TMDB, Watchmode and websites; the real buttons are pressed.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-servicelinks');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'servicelinks.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', watchmodeKey: 'pretendwatchmodekey123456', live: { iptvOrgAsked: true }, trailers: { home: false, page: false } }));
const src = (name, web_url, type = 'sub') => ({ name, web_url, type, region: 'US' });
// 31: as the owner's TV got it for Survivor. 32: Hulu, Disney's copy first. 33: only through Amazon.
const SOURCES = {
  31: [src('Paramount+ (Via Amazon Prime)', 'https://watch.amazon.com/detail?gti=1'), src('Paramount+ (Via Apple TV)', 'https://tv.apple.com/show/1'), src('Paramount Plus', 'https://www.paramountplus.com/shows/one/'), src('Paramount+ Roku Channel', 'https://therokuchannel.roku.com/details/1')],
  32: [src('Hulu on Disney+', 'https://www.disneyplus.com/browse/1'), src('Hulu', 'https://www.hulu.com/series/1')],
  33: [src('Paramount+ (Via Amazon Prime)', 'https://watch.amazon.com/detail?gti=3')],
};
const FLAT = { 31: ['Paramount Plus Essential', 'Paramount+ Amazon Channel'], 32: ['Hulu'], 33: ['Paramount+ Amazon Channel'] };
const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.watchmode.com') { const m = u.pathname.match(/movie-(\d+)\/sources/); return J(m ? SOURCES[m[1]] || [] : {}); }
  const m = u.pathname.match(/^\/3\/movie\/(\d+)$/);
  if (m) return J({ id: +m[1], title: `Film ${m[1]}`, release_date: '2001-01-01', runtime: 90, vote_count: 0, 'watch/providers': { results: { US: { flatrate: (FLAT[m[1]] || []).map((n) => ({ provider_name: n })) } } } });
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    const opened = [];
    session.fromPartition('persist:tv').protocol.handle('https', (req) => { opened.push(req.url); return new Response('<!doctype html><title>x</title><body>x', { headers: { 'content-type': 'text/html' } }); });
    await wait(6000);
    const win = BaseWindow.getAllWindows()[0];
    const home = win.contentView.children[0].webContents;
    const js = (c) => home.executeJavaScript(c);
    const press = async (id, box, name) => {
      await js(`openDetail({ kind: 'movie', id: ${id}, title: 'Film ${id}' }); 0`); await wait(1200);
      opened.length = 0;
      const ok = await js(`(() => { const b = [...document.querySelectorAll('#${box} button')].find((x) => x.textContent.startsWith(${JSON.stringify(name)})); if (b) b.click(); return Boolean(b); })()`);
      await wait(1500);
      const at = opened[0] ? new URL(opened[0]) : null;
      return ok ? (at ? at.hostname + at.pathname : 'nothing opened') : 'no such button';
    };
    let r = await press(31, 'd-watch', 'Paramount+'); check('Paramount+ opens Paramount+, at the title', r === 'www.paramountplus.com/shows/one/', r);
    r = await press(32, 'd-watch', 'Hulu'); check('Hulu opens Hulu, not Disney+', r === 'www.hulu.com/series/1', r);
    r = await press(33, 'd-watch', 'Paramount+'); check("only Amazon's link is known: Paramount+ still opens Paramount+ (its search)", r === 'www.paramountplus.com/search/', r);
    r = await press(31, 'd-other-row', 'Paramount+ (Via Amazon Prime)'); check('having it through Prime: that one is listed too, and opens Amazon', r === 'watch.amazon.com/detail', r);
    r = await press(31, 'd-other-row', 'Paramount+ (Via Apple TV)'); check('… and through Apple TV opens Apple TV', r === 'tv.apple.com/show/1', r);
    r = await press(31, 'd-other-row', 'Paramount Plus'); check("the service itself isn't listed twice", r === 'no such button', r);
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
