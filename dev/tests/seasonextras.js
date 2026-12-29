require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A show's extras by season: on a pretend Jellyfin, an extra in "Season 01/extras" (filed under the
// show), one the server files under season 2 itself, a season 2 trailer and one for the whole show.
// The show's page lists only the whole show's (with a note about the rest); the Episodes screen
// shows each season's under its episodes; playing from the first episode in real mpv plays each
// season's extras after its last episode and the whole show's at the end, trailers left out; with
// Settings → Playback's switch off, just the episodes. Plex: its lists sorted the same way.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-seasonextras');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'seasonextras.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

// Every episode and extra is the same 2-second clip.
const CLIP = path.join(UD, 'clip.mkv');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440',
  '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', CLIP]);

const JF = 18097; const PX = 32498;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', jellyfinPlayer: 'mpv', debugLog: true,
  playback: { confirmStop: false, stillWatching: { mode: 'off' } },
  jellyfinServers: [{ id: 'srv-basement', name: 'Basement', url: `http://127.0.0.1:${JF}`, userId: 'user-1', userName: 'someone', token: 'tok-jf' }],
  plex: { clientId: 'c', accountToken: 'a', userName: 'someone', servers: [{ id: 'plex-attic', name: 'Attic', url: `http://127.0.0.1:${PX}`, token: 'tok-px', machineId: 'm', owned: true }] },
}));

// ---- the pretend Jellyfin
const asked = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SHOW = { Id: 'jf-show', Name: 'Pretend Show', Type: 'Series', ProductionYear: 2001, ProviderIds: { Tmdb: '9100' }, UserData: {}, Path: '/tv/Pretend Show (2001)' };
const ep = (id, season, n) => ({ Id: id, Name: `Episode ${n}`, Type: 'Episode', SeriesName: 'Pretend Show', SeriesId: 'jf-show', SeasonId: `jf-s${season}`, ParentIndexNumber: season, IndexNumber: n, RunTimeTicks: 2e7, UserData: {} });
const EPS = [ep('jf-e11', 1, 1), ep('jf-e12', 1, 2), ep('jf-e21', 2, 1)];
const SEASONS = [{ Id: 'jf-s1', Name: 'Season 1', IndexNumber: 1, UserData: {} }, { Id: 'jf-s2', Name: 'Season 2', IndexNumber: 2, UserData: {} }];
const extra = (id, name, type, file, trailer) => ({ Id: id, Name: name, Type: trailer ? 'Trailer' : 'Video', ExtraType: type, RunTimeTicks: 2e7, UserData: {}, Path: `/tv/Pretend Show (2001)/${file}` });
const SHOW_EXTRAS = [
  extra('jf-making', 'Making the show', 'BehindTheScenes', 'extras/Making the show.mkv'),
  extra('jf-gag', 'Gag reel', 'Featurette', 'Season 01/extras/Gag reel.mkv'),
  extra('jf-theme', 'Theme', 'ThemeSong', 'theme.mp3'),
];
const SHOW_TRAILERS = [extra('jf-trl2', 'Season 2 trailer', 'Trailer', 'Season 02/trailers/Season 2 trailer.mkv', true)];
const S2_EXTRAS = [extra('jf-cast', 'Cast interview', 'Interview', 'Season 02/interviews/Cast interview.mkv')];
const ALL = [SHOW, ...EPS, ...SHOW_EXTRAS, ...SHOW_TRAILERS, ...S2_EXTRAS];
const json = (res, o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
function serveClip(req, res) {
  const size = fs.statSync(CLIP).size;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const start = m ? Number(m[1]) : 0; const end = m && m[2] ? Number(m[2]) : size - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  fs.createReadStream(CLIP, { start, end }).pipe(res);
}
const played = []; // the files mpv asked for, in order (each once)
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  req.resume();
  asked.push(`JF ${req.method} ${p}${u.search}`);
  if (/\/Images\//.test(p)) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
  let m;
  if ((m = /^\/Videos\/([^/]+)\/stream$/.exec(p))) { if (played[played.length - 1] !== m[1]) played.push(m[1]); return serveClip(req, res); }
  if (p === '/Items' && (u.searchParams.get('searchTerm') || '').startsWith('Pretend')) return json(res, { Items: [SHOW] });
  if (p === '/Items' && u.searchParams.get('fields') === 'ProviderIds') return json(res, { Items: [SHOW] });
  if (p === '/Items' && u.searchParams.get('ids') === 'jf-show') return json(res, { Items: [SHOW] });
  if (p === '/Shows/jf-show/Seasons') return json(res, { Items: SEASONS });
  if (p === '/Shows/jf-show/Episodes') { const s = u.searchParams.get('seasonId'); return json(res, { Items: s ? EPS.filter((e) => e.SeasonId === s) : EPS }); }
  if (p === '/Shows/NextUp') return json(res, { Items: [] });
  if ((m = /^\/Items\/([^/]+)\/SpecialFeatures$/.exec(p))) return json(res, m[1] === 'jf-show' ? SHOW_EXTRAS : m[1] === 'jf-s2' ? S2_EXTRAS : []);
  if ((m = /^\/Items\/([^/]+)\/LocalTrailers$/.exec(p))) return json(res, m[1] === 'jf-show' ? SHOW_TRAILERS : []);
  if ((m = /^\/Items\/([^/]+)\/PlaybackInfo$/.exec(p))) return json(res, { PlaySessionId: 'ps', MediaSources: [{ Id: m[1], MediaStreams: [] }] });
  if ((m = /^\/Items\/([^/]+)$/.exec(p)) && ALL.find((x) => x.Id === m[1])) return json(res, { ...ALL.find((x) => x.Id === m[1]), MediaSources: [{ Id: m[1], MediaStreams: [] }] });
  if (req.method === 'POST' || /^\/MediaSegments/.test(p)) { res.writeHead(req.method === 'POST' ? 204 : 200); return res.end(req.method === 'POST' ? '' : '{"Items":[]}'); }
  return json(res, { Items: [], TotalRecordCount: 0 });
}).listen(JF, '127.0.0.1');

// ---- the pretend Plex: a show with two seasons, extras on the show and on season 1.
const clip = (key, title, subtype, file) => ({ ratingKey: key, type: 'clip', subtype, title, duration: 2000, Media: [{ id: Number(key) + 1000, Part: [{ key: `/library/parts/${key}/file.mkv`, file: `/tv/Plex Show/${file}` }] }] });
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  req.resume();
  if (req.headers['x-plex-token'] !== 'tok-px') { res.writeHead(401); return res.end(); }
  const mc = (o) => json(res, { MediaContainer: o });
  if (p === '/library/sections') return mc({ Directory: [] });
  if (p === '/library/metadata/700/children') return mc({ Metadata: [{ ratingKey: '701', type: 'season', title: 'Season 1', index: 1 }, { ratingKey: '702', type: 'season', title: 'Season 2', index: 2 }] });
  if (p === '/library/metadata/700/extras') return mc({ Metadata: [clip('810', 'Bloopers', 'behindTheScenes', 'Season 2/Behind The Scenes/Bloopers.mkv'), clip('811', 'Making of', 'featurette', 'Featurettes/Making of.mkv'), clip('812', 'Season 10 tease', 'featurette', 'Season 10/Featurettes/Tease.mkv')] });
  if (p === '/library/metadata/701/extras') return mc({ Metadata: [clip('820', '10 Deleted scene', 'deletedScene', 'Season 1/Deleted Scenes/10 Deleted scene.mkv'), clip('821', '2 Deleted scene', 'deletedScene', 'Season 1/Deleted Scenes/2 Deleted scene.mkv')] });
  if (p === '/library/metadata/702/extras') return mc({ Metadata: [] });
  return mc({});
}).listen(PX, '127.0.0.1');

// ---- pretend TMDB
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (/^\/3\/tv\/9100$/.test(u.pathname)) {
    return J({ id: 9100, name: 'Pretend Show', first_air_date: '2001-01-01', overview: 'A show.', genres: [], episode_run_time: [30], vote_count: 10, vote_average: 8, number_of_seasons: 2,
      seasons: [{ season_number: 1, name: 'Season 1' }, { season_number: 2, name: 'Season 2' }],
      credits: { cast: [], crew: [] }, aggregate_credits: { cast: [], crew: [] }, external_ids: {}, 'watch/providers': { results: {} }, production_companies: [], recommendations: { results: [] }, similar: { results: [] }, videos: { results: [] }, content_ratings: { results: [] } });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1, episodes: [] });
};

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Our mpv (the one fetching from the pretend Jellyfin), and stopping it.
const ourMpv = () => {
  for (const pid of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (/mpv$/.test(cmd[0]) && cmd.some((a) => a.includes(`127.0.0.1:${JF}`))) return { pid: +pid, cmd };
    } catch { /* gone */ }
  }
  return null;
};
const stopMpv = async () => { const m = ourMpv(); if (m) process.kill(m.pid, 'SIGTERM'); for (let i = 0; i < 20 && ourMpv(); i++) await wait(250); await wait(1500); };

app.whenReady().then(async () => {
  try {
    await wait(5000);
    for (let i = 0; i < 120 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500); // (a busy computer takes a while)
    await wait(2000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);

    // ---- The show's page: only the whole show's extras, and a note.
    await js("openDetail({ kind: 'tv', id: 9100, title: 'Pretend Show' }); 0");
    for (let i = 0; i < 30 && await js("document.getElementById('d-extras-box').hidden"); i++) await wait(300);
    const page = await js("[...document.querySelectorAll('#d-extras .extra .p-name')].map((n) => n.textContent)");
    check('the show\'s page lists only the whole show\'s extras', JSON.stringify(page) === JSON.stringify(['Making the show']), JSON.stringify(page));
    const note = await js("document.getElementById('d-extras-seasons').hidden ? '' : document.getElementById('d-extras-seasons').textContent");
    check('… and says the rest are with their seasons', note === '3 more are with their seasons, under Episodes.', note);
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'seasonextras-page.png'), img.toPNG()));

    // ---- The Episodes screen: each season's under its episodes.
    await js("openEpisodes({ serverId: 'srv-basement', itemId: 'jf-show', serverName: 'Basement', name: 'Pretend Show' }); 0");
    const extrasShown = async (season = 'Season 1') => {
      for (let i = 0; i < 20 && (await js("document.querySelector('.ep-extras-head')?.textContent || ''")) !== `Extras for ${season}`; i++) await wait(250);
      return js("[document.querySelector('.ep-extras-head')?.textContent, ...[...document.querySelectorAll('#ep-list .ep-extras .p-name')].map((n) => n.textContent)]");
    };
    let shown = await extrasShown();
    check('Season 1: its extra (from Season 01/extras) under its episodes', JSON.stringify(shown) === JSON.stringify(['Extras for Season 1', 'Gag reel']), JSON.stringify(shown));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'seasonextras-episodes.png'), img.toPNG()));
    // With the controller: Down from the last episode reaches the extra.
    await js("[...document.querySelectorAll('#ep-list .ep-row')].pop().focus(); 0");
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); await wait(500);
    check('Down from the last episode reaches the season\'s extra', await js("Boolean(document.activeElement.closest('.ep-extras'))"), await js('document.activeElement.textContent'));
    await js("stepSeason(1); 0");
    shown = await extrasShown('Season 2');
    check('Season 2: the server\'s own and the one in its trailers folder, by file name', JSON.stringify(shown) === JSON.stringify(['Extras for Season 2', 'Cast interview', 'Season 2 trailer']), JSON.stringify(shown));

    // ---- Playing from the first episode: extras after their seasons, the show's at the end.
    const playFirst = async () => {
      played.length = 0;
      await js("playJellyfin('srv-basement', { id: 'jf-e11', type: 'Episode', name: 'Episode 1', position: 0, played: false }, epStatus); 0");
      for (let i = 0; i < 160 && !(played.length && !ourMpv()); i++) await wait(250); // (mpv quits after the last one)
      await stopMpv();
      return [...played];
    };
    let order = await playFirst();
    check('plays each season\'s extras after its last episode and the show\'s at the end, no trailers',
      JSON.stringify(order) === JSON.stringify(['jf-e11', 'jf-e12', 'jf-gag', 'jf-e21', 'jf-cast', 'jf-making']), JSON.stringify(order));
    const logText = fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8');
    check('the log says how many were put in', /\[mpv\] 3 extras put after their seasons/.test(logText));

    // ---- The switch off: just the episodes.
    await js("tv.setPlayback({ seasonExtras: false }); 0"); await wait(300);
    check('the switch is saved', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).playback.seasonExtras === false);
    order = await playFirst();
    check('switched off: just the episodes', JSON.stringify(order) === JSON.stringify(['jf-e11', 'jf-e12', 'jf-e21']), JSON.stringify(order));

    // ---- Plex: the show's extras sorted the same way; each season's own sorted by number.
    const px = await js("tv.jfSeasonExtras('plex-attic', '700')");
    const names = (l) => (l || []).map((e) => e.name);
    const g = px && px.ok;
    check('Plex: a season\'s own extras, by number', g && JSON.stringify(names(g.seasons[1])) === JSON.stringify(['2 Deleted scene', '10 Deleted scene']), JSON.stringify(g && g.seasons));
    check('Plex: one in Season 2/Behind The Scenes goes with season 2', g && JSON.stringify(names(g.seasons[2])) === JSON.stringify(['Bloopers']));
    check('Plex: the rest (and a season the show doesn\'t have) are the whole show\'s', g && JSON.stringify(names(g.series)) === JSON.stringify(['Making of', 'Season 10 tease']), JSON.stringify(g && names(g.series)));
    check('Plex: each extra keeps its file to play', g && g.seasons[2][0].partKey === '/library/parts/810/file.mkv');
  } catch (err) { check('no error', false, err.stack); }
  const m = ourMpv(); if (m) process.kill(m.pid, 'SIGTERM');
  app.exit(0);
});
