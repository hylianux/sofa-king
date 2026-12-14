require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Parental controls (pretend TMDB; websites never really load):
//   - ratings read the way servers write them; levels; unrated hidden; explicit music hidden;
//   - off: search shows everything; switching on sets the PIN (only its hash is kept, never logged);
//   - young children: only G/PG films and TV-Y/TV-Y7/TV-G shows; early teens: up to PG-13 / TV-14;
//   - a hidden title's page won't open;
//   - Settings asks for the PIN (a wrong one is refused, asked again), and locks again on leaving;
//   - a website asks; giving up opens nothing, the PIN opens it; YouTube doesn't ask;
//   - five wrong PINs: a minute's wait, even for the right one.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, ipcMain, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-parental');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'parental.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, youtube: { open: 'tv' }, debugLog: true,
}));

// ---- the rules on their own
const { normRating, allowedRating, createParental } = require('../../parental');
check('ratings read as servers write them', normRating('us/pg-13') === 'PG-13' && normRating('US-TV-14') === 'TV-14' && normRating('TV14') === 'TV-14' && normRating('tv-y7-fv') === 'TV-Y7-FV');
check('levels', allowedRating('kids', 'PG') && !allowedRating('kids', 'PG-13') && allowedRating('teens', 'PG-13') && allowedRating('teens', 'TV-14')
  && !allowedRating('teens', 'R') && !allowedRating('teens', 'TV-MA') && !allowedRating('kids', '') && !allowedRating('kids', 'NR'));
const unitDir = path.join(UD, 'unit'); fs.mkdirSync(unitDir);
const unit = createParental({
  getConfig: () => ({ on: true, level: 'kids', pausedUntil: 0 }), saveConfig() {}, userData: unitDir,
  tmdb: { certification: async (kind, id) => ({ 1: 'G', 3: 'R' }[id] || '') },
});

// ---- a pretend TMDB
const FILMS = { 1: 'G', 2: 'PG-13', 3: 'R', 4: '' };
const SHOWS = { 10: 'TV-Y', 11: 'TV-14', 12: 'TV-MA' };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  let m = /^\/movie\/(\d+)\/release_dates$/.exec(p);
  if (m) return J({ results: FILMS[m[1]] ? [{ iso_3166_1: 'GB', release_dates: [{ type: 3, certification: '18' }] }, { iso_3166_1: 'US', release_dates: [{ type: 4, certification: '' }, { type: 3, certification: FILMS[m[1]] }] }] : [] });
  m = /^\/tv\/(\d+)\/content_ratings$/.exec(p);
  if (m) return J({ results: SHOWS[m[1]] ? [{ iso_3166_1: 'US', rating: SHOWS[m[1]] }] : [] });
  if (p === '/search/multi') {
    return J({ page: 1, total_pages: 1, results: [
      ...Object.keys(FILMS).map((id) => ({ media_type: 'movie', id: +id, title: `Film ${id}`, release_date: '2000-01-01', vote_count: 50, vote_average: 7 })),
      ...Object.keys(SHOWS).map((id) => ({ media_type: 'tv', id: +id, name: `Show ${id}`, first_air_date: '2000-01-01', vote_count: 50, vote_average: 7 })),
    ] });
  }
  m = /^\/movie\/(\d+)$/.exec(p);
  if (m) return J({ id: +m[1], title: `Film ${m[1]}`, overview: '', genres: [], credits: { crew: [], cast: [] }, external_ids: {}, 'watch/providers': { results: {} }, videos: { results: [] } });
  return J({ results: [], page: 1, total_pages: 1 });
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(150); } return false; };
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };
const cfg = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));

require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    // Websites never load anything real here.
    session.fromPartition('persist:tv').webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }));
    const kept = await unit.filter({ rows: [{ items: [{ kind: 'movie', id: 1 }, { kind: 'movie', id: 3 }, { kind: 'person', id: 9 }] }], songs: [{ title: 'Rude', explicit: true }, { title: 'Nice' }] });
    check('filter: rows and explicit songs', JSON.stringify(kept) === JSON.stringify({ rows: [{ items: [{ kind: 'movie', id: 1 }, { kind: 'person', id: 9 }] }], songs: [{ title: 'Nice' }] }), JSON.stringify(kept));

    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(3000);
    const win = BaseWindow.getAllWindows()[0];
    const wc = win.contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const ids = async () => ((await js("tv.searchPage('film', 1)")).ok.items || []).map((x) => `${x.kind[0]}${x.id}`).sort().join(',');
    const views = () => win.contentView.children.length;
    const scr = () => js('screen');

    check('off: search shows everything', (await ids()) === 'm1,m2,m3,m4,t10,t11,t12', await ids());
    const bad = await js("tv.parentalSet({ on: true })");
    check('switching on needs a PIN first', bad.error === 'no-pin', JSON.stringify(bad));
    const on = await js("tv.parentalSet({ pin: '2468', on: true })");
    check('switched on with a PIN', on.ok && on.ok.on && on.ok.level === 'kids', JSON.stringify(on));
    const c = cfg().parental || {};
    check('only a scrambled hash is kept', /^[0-9a-f]{64}$/.test(c.hash) && !JSON.stringify(c).includes('2468'), JSON.stringify(c));
    check('young children: G film, TV-Y show', (await ids()) === 'm1,t10', await ids());
    await js("tv.parentalSet({ level: 'teens' })");
    check('early teens: up to PG-13 and TV-14', (await ids()) === 'm1,m2,t10,t11', await ids());
    const page = await js("tv.details('movie', 3)");
    check('a hidden title\'s page won\'t open', page.error === 'parental', JSON.stringify(page).slice(0, 100));

    // Settings: locked again once you leave, then the PIN opens it.
    await js("tv.parentalLeftSettings(); 0"); await wait(200);
    const locked = await js("tv.parentalSet({ on: false })");
    check('out of Settings, nothing can be changed', locked.error === 'locked', JSON.stringify(locked));
    await js("openSettings(); 0");
    check('Settings asks for the PIN', await until(async () => (await scr()) === 'ask'), await scr());
    await js("finishAsk('1111'); 0");
    check('a wrong PIN is asked again', await until(async () => (await scr()) === 'ask' && /isn't the PIN/.test(await js("document.getElementById('ask-hint').textContent"))));
    await js("finishAsk('2468'); 0");
    check('the PIN opens Settings', await until(async () => (await scr()) === 'settings'), await scr());
    await js("setSettingsTab('parental'); 0"); await wait(400);
    check('Settings: Parental controls shows it on', await js("document.getElementById('pc-on').classList.contains('on') && !document.getElementById('pc-more').hidden"),
      await js("document.getElementById('pc-status').textContent"));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'parental-settings.png'), img.toPNG()));
    await js("back(); back(); 0"); await wait(500);
    check('leaving Settings locks it again', (await js("tv.parentalSet({ level: 'kids' })")).error === 'locked');

    // A website: give up, then the PIN.
    const before = views();
    ipcMain.emit('ui:open', { sender: wc }, 'netflix');
    check('a website asks for the PIN', await until(async () => (await scr()) === 'ask' && /Websites/.test(await js("document.getElementById('ask-hint').textContent"))));
    await js("finishAsk(null); 0"); await wait(800);
    check('giving up opens nothing', views() === before, `${before} → ${views()}`);
    ipcMain.emit('ui:open', { sender: wc }, 'netflix');
    await until(async () => (await scr()) === 'ask');
    await js("finishAsk('2468'); 0");
    check('the PIN opens it', await until(() => views() > before), `${before} → ${views()}`);
    // Back home (as the menu's Home does), then YouTube: no PIN.
    ipcMain.emit('ui:action', { sender: wc }, 'home');
    await wait(800);
    const n = views();
    ipcMain.emit('ui:open', { sender: wc }, 'youtube');
    await wait(1500);
    check('YouTube doesn\'t ask', (await scr()) !== 'ask', `${await scr()}, views ${n} → ${views()}`);

    // Five wrong PINs: a minute's wait, even for the right one.
    ipcMain.emit('ui:action', { sender: wc }, 'home'); await wait(800);
    ipcMain.emit('ui:open', { sender: wc }, 'netflix');
    await until(async () => (await scr()) === 'ask');
    for (let i = 0; i < 5; i++) { await js("finishAsk('0000'); 0"); await wait(400); }
    await js("finishAsk('2468'); 0"); await wait(600);
    check('five wrong: even the right PIN waits', (await scr()) !== 'ask' && /Wait a minute/.test(await js("document.getElementById('toast') ? document.getElementById('toast').textContent : document.body.textContent")));

    const text = logText();
    check('the PIN and its hash never in the log', !text.includes('2468') && !text.includes(cfg().parental.hash), `${text.split('\n').filter((l) => /parental/.test(l)).slice(0, 4).join(' / ')}`);
  } catch (err) {
    check('no crash', false, err.stack);
  }
  app.exit(0);
});
