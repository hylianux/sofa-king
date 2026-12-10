require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A title's page with your server's copy: Version (a Jaboody Dubs copy filed beside the film on a
// pretend Jellyfin; a RiffTrax file and a Plex edition on a pretend Plex), Sound (two tracks in one
// file), and Extras (theme songs and online trailers left out). Picking a version and a track plays
// that file with that track in real mpv (the address asked for and mpv's --aid are checked); an
// extra plays on A; a title with no choices shows none of it. Pretend TMDB.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-extras');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'extras.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

// A short film with two sound tracks: the film's own and a "RiffTrax" one.
const FILM = path.join(UD, 'film.mkv');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440', '-f', 'lavfi', '-i', 'sine=frequency=660',
  '-t', '60', '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac',
  '-metadata:s:a:0', 'title=Film', '-metadata:s:a:1', 'title=RiffTrax', FILM]);

const JF = 18096; const PX = 32499;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  live: { iptvOrgAsked: true }, region: 'US', jellyfinPlayer: 'mpv', debugLog: true,
  playback: { confirmStop: false },
  jellyfinServers: [{ id: 'srv-basement', name: 'Basement', url: `http://127.0.0.1:${JF}`, userId: 'user-1', userName: 'someone', token: 'tok-jf' }],
  plex: { clientId: 'c', accountToken: 'a', userName: 'someone', servers: [{ id: 'plex-attic', name: 'Attic', url: `http://127.0.0.1:${PX}`, token: 'tok-px', machineId: 'm', owned: true }] },
}));

// ---- the pretend servers
const asked = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const audio = (i, title, def) => ({ Type: 'Audio', Index: i, Title: title, Language: 'eng', Codec: 'aac', DisplayTitle: `${title} - English - AAC - Stereo${def ? ' - Default' : ''}`, IsDefault: def });
const JF_TOY = {
  Id: 'jf-toy', Name: 'Toy Story', Type: 'Movie', ProductionYear: 1995, ProviderIds: { Tmdb: '862' }, RunTimeTicks: 6e8, UserData: {},
  MediaSources: [
    { Id: 'jf-toy', Name: 'Toy Story (1995)', RunTimeTicks: 6e8, MediaStreams: [{ Type: 'Video', Index: 0 }, audio(1, 'Film', true), audio(2, 'RiffTrax', false), { Type: 'Audio', Index: 3, IsExternal: true, DisplayTitle: 'outside' }] },
    { Id: 'jf-toy-jd', Name: 'Jaboody Dubs', RunTimeTicks: 6e8, MediaStreams: [{ Type: 'Video', Index: 0 }, audio(1, 'Dub', true)] },
  ],
};
const JF_EXTRAS = [
  { Id: 'jf-feat', Name: 'Behind the Pixels', Type: 'Video', ExtraType: 'BehindTheScenes', RunTimeTicks: 3.6e9, ImageTags: { Primary: 'x' }, UserData: {} },
  { Id: 'jf-theme', Name: 'Theme', Type: 'Audio', ExtraType: 'ThemeSong' },
];
const JF_TRAILERS = [{ Id: 'jf-trl', Name: 'Original Trailer', Type: 'Trailer', ExtraType: 'Trailer', RunTimeTicks: 1.2e9, UserData: {} }];
const jfItem = (id) => (id === 'jf-toy' ? JF_TOY : [...JF_EXTRAS, ...JF_TRAILERS].find((x) => x.Id === id));

const part = (key, file, streams) => ({ key, file, Stream: streams });
const pxAudio = (title, def) => ({ streamType: 2, displayTitle: title, extendedDisplayTitle: `${title} (English AAC Stereo)`, default: def });
const PX_MAIN = {
  ratingKey: '500', type: 'movie', title: 'Toy Story 2', year: 1999, Guid: [{ id: 'tmdb://863' }], duration: 60000,
  Media: [
    { id: 9001, videoResolution: '1080', duration: 60000, Part: [part('/library/parts/1/file.mkv', '/m/Toy Story 2 (1999)/Toy Story 2 (1999).mkv', [pxAudio('Film', true), pxAudio('Commentary', false)])] },
    { id: 9002, videoResolution: '1080', duration: 60000, Part: [part('/library/parts/2/file.mkv', '/m/Toy Story 2 (1999)/Toy Story 2 (1999) - RiffTrax.mkv', [pxAudio('RiffTrax', true)])] },
  ],
};
const PX_EDITION = {
  ratingKey: '501', type: 'movie', title: 'Toy Story 2', editionTitle: 'Jaboody Dubs', year: 1999, Guid: [{ id: 'tmdb://863' }], duration: 60000,
  Media: [{ id: 9003, videoResolution: '720', duration: 60000, Part: [part('/library/parts/3/file.mkv', '/m/Toy Story 2 (1999) {edition-Jaboody Dubs}/Toy Story 2 (1999) {edition-Jaboody Dubs}.mkv', [pxAudio('Dub', true)])] }],
};
const PX_EXTRA = { ratingKey: '600', type: 'clip', subtype: 'featurette', title: 'Making Toy Story 2', duration: 240000, thumb: '/t', Media: [{ id: 9100, Part: [{ key: '/library/parts/9/file.mkv', file: '/m/x.mkv' }] }] };
const PX_ONLINE = { ratingKey: '601', type: 'clip', subtype: 'trailer', title: 'Online trailer', Media: [{ Part: [{ key: 'https://elsewhere/x.mp4' }] }] };

function serveFilm(req, res) {
  const size = fs.statSync(FILM).size;
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  const start = m ? Number(m[1]) : 0; const end = m && m[2] ? Number(m[2]) : size - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(m ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  fs.createReadStream(FILM, { start, end }).pipe(res);
}
const json = (res, o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  req.resume();
  if (!/Images|MediaSegments|Sessions/.test(p)) asked.push(`JF ${req.method} ${p}${u.search}`);
  if (/\/Images\//.test(p)) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
  if (/^\/Videos\/[^/]+\/stream$/.test(p)) return serveFilm(req, res);
  let m;
  if (p === '/Items' && u.searchParams.get('searchTerm') === 'Toy Story') return json(res, { Items: [JF_TOY] });
  if (p === '/Items' && !u.searchParams.get('searchTerm') && u.searchParams.get('fields') === 'ProviderIds') return json(res, { Items: [JF_TOY] });
  if ((m = /^\/Items\/([^/]+)\/SpecialFeatures$/.exec(p))) return json(res, m[1] === 'jf-toy' ? JF_EXTRAS : []);
  if ((m = /^\/Items\/([^/]+)\/LocalTrailers$/.exec(p))) return json(res, m[1] === 'jf-toy' ? JF_TRAILERS : []);
  if ((m = /^\/Items\/([^/]+)\/PlaybackInfo$/.exec(p))) return json(res, { PlaySessionId: 'ps', MediaSources: [{ Id: u.searchParams.get('mediaSourceId') || m[1], MediaStreams: [] }] });
  if ((m = /^\/Items\/([^/]+)$/.exec(p)) && jfItem(m[1])) return json(res, jfItem(m[1]));
  if (req.method === 'POST') { res.writeHead(204); return res.end(); }
  return json(res, { Items: [], TotalRecordCount: 0 });
}).listen(JF, '127.0.0.1');

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  req.resume();
  if (req.headers['x-plex-token'] !== 'tok-px') { res.writeHead(401); return res.end(); }
  if (!/transcode|timeline/.test(p)) asked.push(`PX ${req.method} ${p}${u.search}`);
  if (/^\/photo\//.test(p)) { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
  if (/^\/library\/parts\//.test(p)) return serveFilm(req, res);
  const mc = (o) => json(res, { MediaContainer: o });
  if (p === '/library/sections') return mc({ Directory: [{ key: '1', type: 'movie', title: 'Films' }] });
  if (p === '/library/sections/1/all') {
    const t = u.searchParams.get('title');
    return mc({ Metadata: !t || t === 'Toy Story 2' ? [PX_MAIN, PX_EDITION] : [] });
  }
  if (p === '/library/metadata/500') return mc({ Metadata: [PX_MAIN] });
  if (p === '/library/metadata/501') return mc({ Metadata: [PX_EDITION] });
  if (p === '/library/metadata/600') return mc({ Metadata: [PX_EXTRA] });
  if (p === '/library/metadata/500/extras') return mc({ Metadata: [PX_EXTRA, PX_ONLINE] });
  if (p === '/library/metadata/501/extras') return mc({ Metadata: [] });
  return mc({});
}).listen(PX, '127.0.0.1');

// ---- pretend TMDB
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const mm = /^\/3\/movie\/(\d+)$/.exec(u.pathname);
  if (mm) {
    const title = { 862: 'Toy Story', 863: 'Toy Story 2', 864: 'Plain Film' }[mm[1]] || 'Film';
    return J({ id: +mm[1], title, release_date: mm[1] === '863' ? '1999-11-24' : '1995-11-22', overview: 'Toys.', genres: [], runtime: 81, vote_count: 10, vote_average: 8,
      credits: { cast: [], crew: [] }, external_ids: {}, 'watch/providers': { results: {} }, production_companies: [], recommendations: { results: [] }, similar: { results: [] }, videos: { results: [] } });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Our mpv (the one fetching from the pretend servers): its command line, and stopping it.
const ourMpv = () => {
  for (const pid of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x))) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (/mpv$/.test(cmd[0]) && cmd.some((a) => a.includes(`127.0.0.1:${JF}`) || a.includes(`127.0.0.1:${PX}`))) return { pid: +pid, cmd };
    } catch { /* gone */ }
  }
  return null;
};
const stopMpv = async () => { const m = ourMpv(); if (m) process.kill(m.pid, 'SIGTERM'); for (let i = 0; i < 20 && ourMpv(); i++) await wait(250); await wait(1500); };

app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(450); };
    const pills = (id) => js(`[...document.querySelectorAll('#${id} .pill')].map((b) => (b.classList.contains('chosen') ? '*' : '') + b.textContent)`);
    const shown = (id) => js(`!document.getElementById('${id}').hidden`);
    const focusPill = (id, text) => js(`[...document.querySelectorAll('#${id} .pill')].find((b) => b.textContent === ${JSON.stringify(text)}).focus(); 0`);
    const playBtn = (server) => js(`[...document.querySelectorAll('#d-watch .watch-btn.jellyfin')].find((b) => b.textContent === ${JSON.stringify(server)}).focus(); 0`);
    // (mpv can take a few seconds to find a way to draw on the test's pretend screen: wait until
    // it actually asks for the file, up to 15 s.)
    const played = async (what) => {
      for (let i = 0; i < 60 && !(ourMpv() && asked.some((a) => a.includes(what))); i++) await wait(250);
      await wait(500);
      return { mpv: ourMpv(), asked: asked.filter((a) => a.includes(what)) };
    };

    // ---- On Jellyfin: two versions, two sound tracks, extras.
    await js("openDetail({ kind: 'movie', id: 862, title: 'Toy Story' }); 0"); await wait(4000);
    check('Version shows the versions, the first chosen',
      JSON.stringify(await pills('d-version')) === JSON.stringify(['*Toy Story', 'Jaboody Dubs']) && (await js("document.getElementById('d-version-label').textContent")) === 'Version',
      JSON.stringify(await pills('d-version')) + ' ' + await js("document.getElementById('d-version-label').textContent"));
    check('Sound shows the two tracks in the file (not the one in a separate file), its own chosen',
      JSON.stringify(await pills('d-sound')) === JSON.stringify(['*Film - English - AAC - Stereo', 'RiffTrax - English - AAC - Stereo']), JSON.stringify(await pills('d-sound')));
    const extras = await js("[...document.querySelectorAll('#d-extras .extra')].map((b) => b.querySelector('.p-name').textContent + ' / ' + b.querySelector('.p-role').textContent)");
    check('Extras and its trailer, theme songs left out', await shown('d-extras-box') &&
      JSON.stringify(extras) === JSON.stringify(['Behind the Pixels / Behind the scenes · 6 min', 'Original Trailer / Trailer · 2 min']), JSON.stringify(extras));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'extras-page.png'), img.toPNG()));

    // With the controller: Down from the Basement button reaches Version, Down again Sound.
    await playBtn('Basement');
    await key('Down');
    check('Down from Watch on reaches Version', await js("Boolean(document.activeElement.closest('#d-version'))"), await js('document.activeElement.textContent'));
    await key('Down');
    check('Down again reaches Sound', await js("Boolean(document.activeElement.closest('#d-sound'))"), await js('document.activeElement.textContent'));
    await focusPill('d-sound', 'RiffTrax - English - AAC - Stereo'); await key('Enter');
    check('A picks the RiffTrax track (and the highlight stays on it)', (await pills('d-sound'))[1].startsWith('*') && (await js("document.activeElement.textContent")).startsWith('RiffTrax'));

    // Play it: the first version's file, with sound track 2.
    asked.length = 0;
    await playBtn('Basement'); await key('Enter');
    let r = await played('/Videos/');
    check('plays the chosen version from Jellyfin', r.asked.some((a) => a.includes('/Videos/jf-toy/stream?static=true&mediaSourceId=jf-toy')), JSON.stringify(r.asked));
    check('mpv is told sound track 2', Boolean(r.mpv) && r.mpv.cmd.includes('--aid=2'), r.mpv ? r.mpv.cmd.filter((a) => /aid|127/.test(a)).join(' ') : 'no mpv');
    check('Jellyfin is told which version plays', asked.some((a) => a.includes('/Items/jf-toy/PlaybackInfo?') && a.includes('mediaSourceId=jf-toy')), asked.filter((a) => a.includes('PlaybackInfo')).join(' | '));
    await stopMpv();

    // The Jaboody Dubs version: one sound track, so no Sound; plays its own file, no track forced.
    await focusPill('d-version', 'Jaboody Dubs'); await key('Enter');
    check('another version: its own tracks (one: Sound hidden)', !(await shown('d-sound-box')) && (await pills('d-version'))[1] === '*Jaboody Dubs');
    asked.length = 0;
    await playBtn('Basement'); await key('Enter');
    r = await played('/Videos/');
    check('plays that version, no track forced', r.asked.some((a) => a.includes('mediaSourceId=jf-toy-jd')) && Boolean(r.mpv) && !r.mpv.cmd.some((a) => a.startsWith('--aid')), JSON.stringify(r.asked));
    await stopMpv();

    // Back to the first version: its own track is chosen again.
    await focusPill('d-version', 'Toy Story'); await key('Enter');
    check('back on the first version, Sound starts on its own track again', (await pills('d-sound'))[0].startsWith('*'), JSON.stringify(await pills('d-sound')));

    // An extra plays on A.
    asked.length = 0;
    await js("document.querySelector('#d-extras .extra').focus(); 0"); await key('Enter');
    r = await played('/Videos/');
    check('an extra plays on A', r.asked.some((a) => a.includes('/Videos/jf-feat/stream')), JSON.stringify(r.asked));
    await stopMpv();

    // ---- Plex only: a RiffTrax file in the same title, and a Jaboody Dubs edition.
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'movie', id: 863, title: 'Toy Story 2' }); 0"); await wait(4000);
    check('Plex: the file beside the film named by what it adds, the edition by its name', JSON.stringify(await pills('d-version')) === JSON.stringify(['*Toy Story 2', 'RiffTrax', 'Jaboody Dubs']) &&
      (await js("document.getElementById('d-version-label').textContent")) === 'Version', JSON.stringify(await pills('d-version')));
    check('Plex: the sound tracks', JSON.stringify(await pills('d-sound')) === JSON.stringify(['*Film (English AAC Stereo)', 'Commentary (English AAC Stereo)']), JSON.stringify(await pills('d-sound')));
    const pxExtras = await js("[...document.querySelectorAll('#d-extras .extra .p-name')].map((n) => n.textContent)");
    check('Plex: its own extras only (not the online trailer)', JSON.stringify(pxExtras) === JSON.stringify(['Making Toy Story 2']), JSON.stringify(pxExtras));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'extras-plex.png'), img.toPNG()));
    await focusPill('d-version', 'RiffTrax'); await key('Enter');
    asked.length = 0;
    await playBtn('Attic'); await key('Enter');
    r = await played('/library/parts/');
    check('Plex: the RiffTrax file plays', r.asked.some((a) => a.startsWith('PX GET /library/parts/2/')) && !r.asked.some((a) => /parts\/[13]\//.test(a)), JSON.stringify(r.asked));
    await stopMpv();
    await focusPill('d-version', 'Jaboody Dubs'); await key('Enter');
    asked.length = 0;
    await playBtn('Attic'); await key('Enter');
    r = await played('/library/parts/');
    check('Plex: the edition plays (its own title)', r.asked.some((a) => a.startsWith('PX GET /library/parts/3/')) && asked.some((a) => a.startsWith('PX GET /library/metadata/501')), JSON.stringify(r.asked));
    await stopMpv();

    // ---- Nothing to choose: none of it shows.
    await js('back(); 0'); await wait(500);
    await js("openDetail({ kind: 'movie', id: 864, title: 'Plain Film' }); 0"); await wait(3000);
    check('a title not on your servers: no Version, Sound or Extras', !(await shown('d-pick')) && !(await shown('d-extras-box')));
  } catch (err) { check('no error', false, err.stack); }
  const m = ourMpv(); if (m) process.kill(m.pid, 'SIGTERM');
  app.exit(0);
});
