require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// "More like this" on a title's page: the rest of its series, more from a small studio (Rudolph
// beside Santa Claus Is Comin' to Town), TMDB's recommendations, then "similar"; a big studio
// adds nothing. Picking one opens its page; B comes back with that card lit. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-morelike');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'morelike.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true },
}));
const T = (id, title, date) => ({ id, title, release_date: date, poster_path: null, vote_count: 50, vote_average: 7 });
const FILMS = {
  13400: { ...T(13400, 'Santa Claus Is Comin\' to Town', '1970-12-13'), production_companies: [{ id: 1, name: 'Big Studio' }, { id: 2541, name: 'Rankin/Bass Productions' }],
    recommendations: { results: [T(9279, 'Jingle All the Way', '1996-11-16'), T(10719, 'Elf', '2003-10-09'), T(13400, 'Santa Claus Is Comin\' to Town', '1970-12-13')] },
    similar: { results: [T(771, 'Home Alone', '1990-11-16')] } },
  13382: { ...T(13382, 'Rudolph the Red-Nosed Reindeer', '1964-12-06'), production_companies: [{ id: 2541, name: 'Rankin/Bass Productions' }], recommendations: { results: [] }, similar: { results: [] } },
  501: { ...T(501, 'Middle Part', '2005-01-01'), belongs_to_collection: { id: 900 }, production_companies: [], recommendations: { results: [T(601, 'Unrelated Pick', '2010-01-01')] }, similar: { results: [] } },
};
const DISCOVER = {
  2541: { total_results: 38, results: [T(13382, 'Rudolph the Red-Nosed Reindeer', '1964-12-06'), T(13400, 'Santa Claus Is Comin\' to Town', '1970-12-13'), T(13654, 'Frosty the Snowman', '1969-12-07')] },
  1: { total_results: 5200, results: [T(1, 'Blockbuster One', '2001-01-01'), T(2, 'Blockbuster Two', '2002-01-01')] },
};
const asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  asked.push(p + u.search);
  let m = /^\/movie\/(\d+)$/.exec(p);
  if (m) {
    const f = FILMS[m[1]] || T(+m[1], 'Something', '2000-01-01');
    return J({ overview: 'About it.', genres: [], credits: { crew: [], cast: [] }, external_ids: {}, 'watch/providers': { results: {} }, runtime: 50, ...f });
  }
  m = /^\/collection\/(\d+)$/.exec(p);
  if (m) return J({ id: 900, parts: [T(502, 'Last Part', '2008-01-01'), T(500, 'First Part', '2001-01-01'), T(501, 'Middle Part', '2005-01-01')] });
  if (p === '/discover/movie' && u.searchParams.get('with_companies')) return J({ page: 1, total_pages: 1, ...DISCOVER[u.searchParams.get('with_companies')] });
  return J({ results: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  await wait(5000);
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  const js = (c) => wc.executeJavaScript(c);
  const row = () => js("[...document.querySelectorAll('#d-like .like')].map((b) => b.querySelector('.p-name').textContent + ' (' + b.querySelector('.p-role').textContent + ')').join(' | ')");
  const key = (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); };

  await js("openDetail({ kind: 'movie', id: 13400, title: 'Santa Claus Is Comin\\' to Town' }); 0"); await wait(3000);
  const r = await row();
  log.push(`row: ${r}`);
  check('the row shows', await js("!document.getElementById('d-like-box').hidden"));
  check('Rudolph first, saying why', /^Rudolph the Red-Nosed Reindeer \(1964 · Rankin\/Bass\)/.test(r));
  check('studio and recommendations in turn, then similar', r.split(' | ').map((x) => x.replace(/ \(.*/, '')).join(',') === 'Rudolph the Red-Nosed Reindeer,Jingle All the Way,Frosty the Snowman,Elf,Home Alone');
  check('not itself, nothing from the big studio', !/Santa Claus|Blockbuster/.test(r));
  await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'morelike-santa.png'), img.toPNG()));

  // The controller gets there: Down from the watch buttons, through the side column.
  let reached = false;
  for (let i = 0; i < 25 && !reached; i++) { key(i < 3 ? 'Right' : 'Down'); await wait(150); reached = await js("Boolean(document.activeElement && document.activeElement.closest('#d-like'))"); }
  check('reachable with the controller', reached);
  if (reached) { key('Right'); await wait(200); key('Left'); await wait(200); }
  check('◀ ▶ stay in the row', await js("Boolean(document.activeElement && document.activeElement.closest('#d-like'))"));

  // Pick Rudolph: its page. B: back to Santa Claus, Rudolph lit. B again: back where we started.
  await js("document.querySelector('#d-like .like').click(); 0"); await wait(2500);
  check('picking one opens its page', (await js("document.getElementById('d-title').textContent")) === 'Rudolph the Red-Nosed Reindeer');
  check('its own row (from the same studio)', /Santa Claus Is Comin' to Town/.test(await row()));
  await js("back(); 0"); await wait(2500);
  check('B: back to Santa Claus, Rudolph lit', (await js("document.getElementById('d-title').textContent")) === 'Santa Claus Is Comin\' to Town'
    && (await js("document.activeElement && document.activeElement.dataset.like")) === 'movie:13382');
  await js("back(); 0"); await wait(800);
  check('B again: leaves the title pages', (await js('screen')) !== 'detail', await js('screen'));

  // A film in a series: the other parts first, in order.
  await js("openDetail({ kind: 'movie', id: 501, title: 'Middle Part' }); 0"); await wait(3000);
  const s = await row();
  log.push(`series: ${s}`);
  check('series: the other parts first, in order', /^First Part \(2001 · Same series\) \| Last Part \(2008 · Same series\) \| Unrelated Pick/.test(s));
  check('the studio check only asked TMDB about its studios', asked.filter((a) => a.includes('with_companies')).every((a) => /with_companies=(1|2541)&|with_companies=(1|2541)$/.test(a)));
  app.exit(0);
});
