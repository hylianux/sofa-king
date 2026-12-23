require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Library lists each server's own libraries (owner, December 23, 2026: "my jellyfin has movies and
// series (… TV Shows), and clips, and shorts"). A pretend Jellyfin with Movies, TV Shows, Clips
// (home videos), Shorts (mixed), Music and Collections; an older pretend Jellyfin that only knows
// /Users/{id}/Views; a pretend Plex with Films, Shows, Other videos and Music. Each video library
// gets a pill named as on the server, picking one lists only what's in it, the letters stay in it,
// and the one picked is remembered per server.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-libraries');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'libraries.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

const JF = 18196; const OLD = 18197; const PX = 32496;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', trailers: { home: false, page: false },
  jellyfinServers: [
    { id: 'srv-basement', name: 'Basement', url: `http://127.0.0.1:${JF}`, userId: 'user-1', userName: 'someone', token: 'tok-jf' },
    { id: 'srv-old', name: 'Old one', url: `http://127.0.0.1:${OLD}`, userId: 'user-2', userName: 'someone', token: 'tok-old' },
  ],
  plex: { clientId: 'c', accountToken: 'a', userName: 'someone', servers: [{ id: 'plex-attic', name: 'Attic', url: `http://127.0.0.1:${PX}`, token: 'tok-px', machineId: 'm', owned: true }] },
}));

const json = (res, o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// ---- the pretend Jellyfin
const VIEWS = [
  { Id: 'lib-movies', Name: 'Movies', CollectionType: 'movies' },
  { Id: 'lib-tv', Name: 'TV Shows', CollectionType: 'tvshows' },
  { Id: 'lib-clips', Name: 'Clips', CollectionType: 'homevideos' },
  { Id: 'lib-shorts', Name: 'Shorts' }, // (mixed: no CollectionType)
  { Id: 'lib-music', Name: 'Music', CollectionType: 'music' },
  { Id: 'lib-sets', Name: 'Collections', CollectionType: 'boxsets' },
];
const item = (Id, Name, Type) => ({ Id, Name, Type, SortName: Name, ProductionYear: 2020, UserData: {} });
const IN = {
  'lib-movies': [item('m1', 'Alien', 'Movie'), item('m2', 'Brazil', 'Movie')],
  'lib-tv': [item('t1', 'Columbo', 'Series')],
  'lib-clips': [item('c1', 'Bloopers 2019', 'Video'), item('c2', 'Cat on a piano', 'Video'), item('c3', 'Zoo trip', 'Video')],
  'lib-shorts': [item('s1', 'Paperman', 'Movie'), item('s2', 'Tiny tales', 'Series')],
};
const asked = [];
function jellyfin(withViews) {
  return (req, res) => {
    const u = new URL(req.url, 'http://x'); const p = u.pathname;
    req.resume();
    asked.push(`${withViews ? 'JF' : 'OLD'} ${p}${u.search}`);
    if (/\/Images\//.test(p)) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
    if (p === '/UserViews') return withViews ? json(res, { Items: VIEWS }) : json(res, {}, 404);
    if (p === '/Users/user-2/Views') return json(res, { Items: [VIEWS[0], VIEWS[2]] });
    if (p === '/Items' && u.searchParams.get('sortBy') === 'SortName') {
      const types = (u.searchParams.get('includeItemTypes') || '').split(',');
      const letter = u.searchParams.get('nameStartsWithOrGreater');
      const parent = u.searchParams.get('parentId');
      const all = (parent ? IN[parent] || [] : Object.values(IN).flat()).filter((x) => types.includes(x.Type) && (!letter || x.SortName.toUpperCase() >= letter));
      return json(res, { Items: all, TotalRecordCount: all.length });
    }
    return json(res, { Items: [], TotalRecordCount: 0 });
  };
}
http.createServer(jellyfin(true)).listen(JF, '127.0.0.1');
http.createServer(jellyfin(false)).listen(OLD, '127.0.0.1');

// ---- the pretend Plex
const pxAsked = [];
const meta = (ratingKey, title, type) => ({ ratingKey, title, type, titleSort: title, year: 2021 });
const SECTIONS = {
  1: [meta('101', 'Dune', 'movie')], 2: [meta('201', 'Taskmaster', 'show')],
  3: [meta('301', 'Birthday party', 'movie'), meta('302', 'Garden timelapse', 'movie')],
};
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  req.resume();
  if (req.headers['x-plex-token'] !== 'tok-px') { res.writeHead(401); return res.end(); }
  pxAsked.push(`${p}${u.search}`);
  const mc = (o) => json(res, { MediaContainer: o });
  if (p === '/library/sections') {
    return mc({ Directory: [{ key: '1', type: 'movie', title: 'Films' }, { key: '2', type: 'show', title: 'Shows' }, { key: '3', type: 'movie', title: 'Other videos' }, { key: '4', type: 'artist', title: 'Music' }] });
  }
  let m;
  if ((m = /^\/library\/sections\/(\d)\/all$/.exec(p))) { const list = SECTIONS[m[1]] || []; return mc({ Metadata: list, size: list.length, totalSize: list.length }); }
  if (/thumb|art/.test(p)) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
  return mc({});
}).listen(PX, '127.0.0.1');

// ---- pretend TMDB (nothing)
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org' && !/deezer|musicbrainz|itunes/.test(u.hostname)) return realFetch(url, opts);
  return new Response(JSON.stringify({ results: [], genres: [], page: 1, total_pages: 1, data: [] }), { headers: { 'content-type': 'application/json' } });
};

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const pills = () => js("[...document.querySelectorAll('#lib-type .pill')].map((b) => b.textContent + (b.classList.contains('chosen') ? '*' : ''))");
    const cards = (want) => js(`(async () => { for (let i = 0; i < 40; i++) { const n = document.querySelectorAll('#lib-grid .card').length; if (n === ${want}) break; await new Promise((r) => setTimeout(r, 150)); } return [...document.querySelectorAll('#lib-grid .card')].map((c) => c.textContent.replace(/\\s+/g, ' ').trim()); })()`);
    const click = (sel, text) => js(`[...document.querySelectorAll('${sel}')].find((b) => b.textContent === ${JSON.stringify(text)}).click(); 0`);

    await js("setView('library'); 0");
    for (let i = 0; i < 30 && !(await pills()).length; i++) await wait(250);
    check('Jellyfin: a pill per video library, named as on the server (music and collections left out)',
      JSON.stringify(await pills()) === JSON.stringify(['Movies*', 'TV Shows', 'Clips', 'Shorts']), JSON.stringify(await pills()));
    let shown = await cards(2);
    check('Movies lists only that library\'s films', shown.length === 2 && /Alien/.test(shown[0]) && /Brazil/.test(shown[1]), JSON.stringify(shown));
    check('… asked for by the library\'s id', asked.some((a) => /parentId=lib-movies/.test(a) && /includeItemTypes=Movie(&|$)/.test(a)));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'libraries-jellyfin.png'), img.toPNG()));

    await click('#lib-type .pill', 'Clips');
    shown = await cards(3);
    check('Clips: its home videos', shown.length === 3 && /Bloopers/.test(shown[0]), JSON.stringify(shown));
    check('… named as videos, not films', /Video/.test(shown[0]) && !/Film/.test(shown[0]), shown[0]);
    asked.length = 0;
    await js("jumpTo('C'); 0"); shown = await cards(2);
    check('a letter stays in the library', shown.length === 2 && /Cat on a piano/.test(shown[0]) && asked.some((a) => /parentId=lib-clips/.test(a) && /nameStartsWithOrGreater=C/.test(a)), JSON.stringify(shown));
    await click('#lib-type .pill', 'Shorts');
    shown = await cards(2);
    check('Shorts (mixed): films and series together', shown.length === 2 && /Paperman/.test(shown[0]) && /Tiny tales/.test(shown[1]), JSON.stringify(shown));
    await click('#lib-type .pill', 'Clips'); await cards(3);

    // With the controller: Right goes from the server pills along to the library pills.
    await js("document.querySelector('#lib-servers .pill.chosen').focus(); 0");
    for (let i = 0; i < 4 && !(await js("Boolean(document.activeElement.closest('#lib-type'))")); i++) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Right' }); await wait(250);
    }
    const at = await js("document.activeElement.closest('#lib-type') ? document.activeElement.textContent : document.activeElement.className");
    check('Right from the servers reaches the library pills', at === 'Movies', at);

    // ---- The older Jellyfin: its libraries from /Users/{id}/Views.
    await click('#lib-servers .pill', 'Old one');
    for (let i = 0; i < 30 && (await pills())[0] !== 'Movies*'; i++) await wait(200);
    check('an older Jellyfin: its libraries too', JSON.stringify(await pills()) === JSON.stringify(['Movies*', 'Clips']), JSON.stringify(await pills()));

    // ---- Plex.
    await click('#lib-servers .pill', 'Attic');
    for (let i = 0; i < 30 && (await pills())[0] !== 'Films*'; i++) await wait(200);
    check('Plex: Films, Shows and Other videos (music left out)', JSON.stringify(await pills()) === JSON.stringify(['Films*', 'Shows', 'Other videos']), JSON.stringify(await pills()));
    shown = await cards(1);
    check('Plex Films: only that library', shown.length === 1 && /Dune/.test(shown[0]), JSON.stringify(shown));
    pxAsked.length = 0;
    await click('#lib-type .pill', 'Other videos');
    shown = await cards(2);
    check('Plex Other videos: its own', shown.length === 2 && /Birthday party/.test(shown[0]) && pxAsked.some((a) => /^\/library\/sections\/3\/all/.test(a)), JSON.stringify(shown));
    await click('#lib-type .pill', 'Shows');
    shown = await cards(1);
    check('Plex Shows: shows asked for in that library', /Taskmaster/.test(shown[0] || '') && pxAsked.some((a) => /^\/library\/sections\/2\/all\?type=2/.test(a)), JSON.stringify(shown));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'libraries-plex.png'), img.toPNG()));

    // ---- Back to the first: Clips still picked.
    await click('#lib-servers .pill', 'Basement');
    for (let i = 0; i < 30 && !(await pills()).includes('Clips*'); i++) await wait(200);
    shown = await cards(3);
    check('back on a server, the library picked there before', (await pills()).includes('Clips*') && /Bloopers/.test(shown[0] || ''), JSON.stringify(await pills()));
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
