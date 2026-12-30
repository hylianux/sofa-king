require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The song, artist and album on a music video, as it starts and for its last 5 seconds (owner,
// December 28, 2026). Pretend channels with a live picture: "Videos" (its guide reads "Artist - Song",
// marked Music, a new one every 14 to 26 s) and "Talk" (the odd title with a dash). The videos are joined as
// Tunarr joins them, and the picture runs about half a minute ahead of the guide, as Tunarr's does (owner,
// December 30, 2026: the last band's card came up over the next video). Checks: what counts as a music
// video, the marker read from both kinds of guide, which album is picked, how the guide is lined up with
// the picture, each card over its own video, none on Talk, a switch for each. Real mpv, ffmpeg, a pretend Deezer.
const path = require('path'); const fs = require('fs'); const http = require('http'); const { execFileSync } = require('child_process');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-songcard');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'songcard.txt'); const results = []; fs.rmSync(OUT, { force: true });
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

process.on('uncaughtException', (e) => { check('no errors', false, e.stack); app.exit(1); });
const livetv = require('../../livetv');
const P = (title, min = 4, sub = '') => ({ title, sub, start: 0, stop: min * 60000 });
const song = livetv.songOf(P('Korn - Another Brick in the Wall, Pt. 1 - Live'));
check('"Artist - Song" is split at the first dash', song && song.artist === 'Korn' && song.song === 'Another Brick in the Wall, Pt. 1 - Live', JSON.stringify(song));
check('a hyphenated name, a long programme or an episode isn\'t one', !livetv.songOf(P('Spider-Man')) && !livetv.songOf(P('Rugby - Final', 90)) && !livetv.songOf(P('Show - Part 1', 4, 'An episode')));
check('a few such titles don\'t make a music channel', !livetv.playsVideos({ programmes: [P('News'), P('Italy - Rome'), P('Weather'), P('Sport')] }) && livetv.playsVideos({ programmes: [P('Back soon'), P('A - B'), P('C - D'), P('E - F')] }));

const marked = { ...P('A - B'), music: true };
check('one marked as music is a music video on any channel; unmarked, only among others like it', livetv.videoOf({ programmes: [P('News'), P('Weather'), marked] }, marked) && !livetv.videoOf({ programmes: [P('News'), P('Weather'), P('A - B')] }, P('A - B')));

// A pretend Deezer: Song 1 to 40, each on a best-of, a single, a later album, a tour's live one, and two editions of its own album. And a pretend
// Jellyfin guide with categories.
const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, o) => {
  const u = new URL(String(url));
  if (u.hostname === '127.0.0.1') return realFetch(url, o);
  if (u.pathname === '/LiveTv/Programs') return J({ Items: [['m', ['Music']], ['n', ['News']], ['x', undefined]].map(([ChannelId, Genres]) => ({ ChannelId, Name: 'A - B', StartDate: new Date().toISOString(), EndDate: new Date(Date.now() + 9e4).toISOString(), Genres })) });
  if (u.hostname !== 'api.deezer.com') return J({ data: [] });
  const q = /^(Artist \d+|Nobody) (.*)$/.exec(u.searchParams.get('q') || '');
  const al = (id, title) => ({ title: q[2], artist: { name: q[1] }, album: { id: Number(/\d+/.exec(q[1])[0]) * 10 + id, title } }); // (its number carries the artist's)
  if (u.pathname === '/search/track' && q) return J({ data: /^Artist/.test(q[1]) ? [al(1, 'Greatest Hits'), al(2, q[2]), al(3, 'Later Album'), al(4, 'First Album (Deluxe Edition)'), al(5, 'First Album'), { ...al(6, 'On Tour'), title: `${q[2]} (Live)` }] : [] });
  const a = { 2: ['Single', 'single', '1990'], 3: ['Later Album', 'album', '2010'], 4: ['First Album (Deluxe Edition)', 'album', '2016'], 5: ['First Album', 'album', '2011'], 6: ['On Tour', 'album', '1980'] }[Number(u.pathname.slice(7)) % 10];
  return J(a ? { title: a[0], record_type: a[1], release_date: a[2], artist: { name: `Artist ${Math.floor(Number(u.pathname.slice(7)) / 10)}` } } : { data: [] });
};

// Lining up the guide: videos of 200, 240, 180… s, the picture 43 s ahead, a pause, a mid-video hiccup.
{
  const T = 1e12; let t = T - 300000; const progs = [300, 200, 240, 180, 220, 200].map((n) => { const p = { title: 'A - B', start: t, stop: t + n * 1000 }; t = p.stop; return p; });
  const clock = livetv.createGuideClock(); const lead = 43000; const base = T + 100000 - lead; // tuned in 100 s into the 200 s one, by the picture
  clock.tick(0, base); const early = clock.time(50);
  clock.seam(100, progs, base + 100000); const first = clock.time(100) - progs[2].start;
  clock.tick(150, base + 190000); // (paused 40 s on the way)
  clock.seam(180, progs, base + 220000); const glitch = clock.time(180) - progs[2].start - 80000;
  clock.seam(340.4, progs, base + 380400); const second = clock.time(340.4) - progs[3].start;
  check('the guide lined up with the picture: unknown at first, right from the first change, still right after a pause and a hiccup', early === null && Math.abs(first) < 10 && Math.abs(glitch) < 10 && Math.abs(second) < 10, [early, first, glitch, second].join());
  const even = Array.from({ length: 12 }, (_, k) => ({ title: 'A - B', start: T + k * 60000, stop: T + (k + 1) * 60000 }));
  const c2 = livetv.createGuideClock(); c2.tick(0, T + 200000); c2.seam(20, even, T + 220000);
  check('several starts fit equally well: not guessed', !c2.known());
}

const SEG = path.join(UD, 'seg'); fs.mkdirSync(SEG);
const LENS = [14, 20, 16, 26, 18, 22, 15, 24, 17, 21]; const STARTS = []; let len = 0;
LENS.forEach((n, i) => {
  STARTS.push(len);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=s=320x180:r=24000/1001,hue=h=${i * 50}`, '-f', 'lavfi', '-i', 'sine=f=440:sample_rate=48000', '-t', String(n - 0.1), '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-c:a', 'aac', '-ac', '2', '-output_ts_offset', String(len), '-muxdelay', '0', '-f', 'mpegts', path.join(SEG, `v${i}.mts`)]);
  len += n;
});
fs.writeFileSync(path.join(SEG, 'all.mts'), Buffer.concat(LENS.map((_, i) => fs.readFileSync(path.join(SEG, `v${i}.mts`)))));
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-copyts', '-i', path.join(SEG, 'all.mts'), '-c', 'copy', '-muxdelay', '0', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(SEG, 'p%03d.ts'), path.join(SEG, 'p.m3u8')]);
const pieces = fs.readdirSync(SEG).filter((f) => /^p\d+\.ts$/.test(f)).sort();
const long = fs.readFileSync(path.join(SEG, 'p.m3u8'), 'utf8').match(/#EXTINF:[\d.]+/g).map((l) => Number(l.slice(8)));
let t0 = null; // (the live window starts moving when it's first asked for)
const going = () => { if (t0 == null) t0 = Date.now(); let n = 0; for (let s = 0; n < pieces.length - 4 && s + long[n] <= (Date.now() - t0) / 1000; n++) s += long[n]; return `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:3\n#EXT-X-MEDIA-SEQUENCE:${n}\n${[0, 1, 2, 3].map((k) => `#EXTINF:${long[n + k]},\n/seg/${pieces[n + k]}\n`).join('')}`; };
const guide0 = Math.ceil(Date.now() / 1000) * 1000 + 40000; // the first video, by the guide: it's on screen well before that
const fmt = (t) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
let xml = '<?xml version="1.0"?><tv>';
for (let i = -1; i < LENS.length; i++) for (const [ch, title] of [['mv', i < 0 ? 'Artist 90 - Song 90' : `Artist ${i} - Song ${i}`], ['tk', i % 5 ? `Talk ${i}` : `Italy - Rome ${i}`]]) xml += `<programme start="${fmt(guide0 + (i < 0 ? -200 : STARTS[i]) * 1000)}" stop="${fmt(guide0 + (i < 0 ? 0 : STARTS[i] + LENS[i]) * 1000)}" channel="${ch}"><title>${title}</title>${ch === 'mv' ? '<category>Music</category>' : ''}</programme>`;
xml += '</tv>';
http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/list.m3u') return res.end('#EXTM3U\n#EXTINF:-1 tvg-id="mv",Videos\nhttp://127.0.0.1:5617/a.m3u8\n#EXTINF:-1 tvg-id="tk",Talk\nhttp://127.0.0.1:5617/b.m3u8\n');
  if (u === '/guide.xml') return res.end(xml);
  if (/^\/[ab]\.m3u8$/.test(u)) { res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end(going()); }
  const f = path.join(SEG, path.basename(u));
  if (u.startsWith('/seg/') && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'video/mp2t' }); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end();
}).listen(5617, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  debugLog: true, playback: { confirmStop: false, stillWatching: { mode: 'off', episodes: 3, minutes: 180 } },
  live: { iptvOrgAsked: true, hideBroken: false, lists: [{ id: 'mine', name: 'My list', m3u: 'http://127.0.0.1:5617/list.m3u', guide: 'http://127.0.0.1:5617/guide.xml' }] },
}));
// Every note mpv is given, and when.
const player = require('../../player'); const said = []; let ctl = null;
const play = player.play;
player.play = (o) => { ctl = play(o); const say = ctl.say; ctl.say = (n, ms) => { const s = { at: Date.now(), n, ms, pos: null }; said.push(s); Promise.all(['time-pos', 'demuxer-start-time'].map((p) => ctl.ask(['get_property', p]))).then(([a, b]) => { s.pos = a + (b || 0); }); return say(n, ms); }; return ctl; };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cards = () => said.filter((s) => s.n && s.n.songCard);
app.whenReady().then(async () => {
  session.defaultSession.protocol.handle('https', async () => new Response('', { status: 404 }));
  try {
    const progs = await require('../../jellyfin').createJellyfin({ log: { debug() {}, info() {}, warn() {} }, deviceId: () => 'd', version: '1' }).livePrograms({ url: 'http://jf.test', userId: 'u', token: 't' }, ['m', 'n', 'x'], 0, 1);
    check('Jellyfin\'s guide: the music marker is read', progs.m[0].music === true && !progs.n[0].music && !progs.x[0].music);
    const music = require('../../music').createMusic({ getRegion: () => 'US', getServices: () => [], log: { debug() {}, info() {}, warn() {} } });
    const albums = [await music.albumOfSong('Artist 1', 'Song 1 (Official Video) feat. Someone'), await music.albumOfSong('Artist 1', 'Song 1 (Live 2004)'),
      await music.albumOfSong('Nobody', 'Tune', async () => [{ title: 'Tune', artist: 'Nobody', album: 'Best of Nobody' }, { title: 'Tune', artist: 'Nobody', album: 'Mine' }])];
    check('the album: its first real one; none for a live version; your own server when Deezer doesn\'t know', JSON.stringify(albums) === '["First Album","","Mine"]', JSON.stringify(albums));
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(1500);
    const js = (c) => BaseWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(c);
    await js("show('home'); setView('live'); 0");
    let ids = null;
    for (let i = 0; i < 60 && !ids; i++) { await wait(250); ids = await js("(() => { const c = (live.state && live.state.channels) || []; const f = (n) => (c.find((x) => x.name === n && x.programmes.length) || {}).id; return f('Videos') && f('Talk') ? [f('Videos'), f('Talk')] : null; })()"); }
    if (!ids) throw new Error('channels never arrived');
    await js(`tv.livePlay(${JSON.stringify(ids)}, '${ids[0]}'); 0`);
    for (let i = 0; i < 80 && !said.length; i++) await wait(250);
    const at = (s) => Math.round((s.pos - STARTS[num(s)]) * 10) / 10; // seconds into that video, by the picture
    const left = (s) => Math.round((LENS[num(s)] - at(s)) * 10) / 10;
    const num = (s) => Number(/Song (\d+)/.exec(s.n.songCard.song)[1]);
    const done = () => { const n = cards().map(num); return n.length > 1 && n[n.length - 1] === n[n.length - 2]; }; // (one video's both)
    for (let i = 0; i < 440 && !done(); i++) await wait(250); // (short videos all alike: it takes a few changes to be sure which is which)
    await wait(700);
    await ctl.ask(['screenshot-to-file', path.join(__dirname, 'out', 'songcard.png'), 'window']);
    const got = cards(); const [begin, end] = got.slice(-2); const seen = JSON.stringify(got.map((s) => [Object.values(s.n.songCard), s.ms, `${at(s)} s in`]));
    check('a card as a video starts and another at its end: song, artist, album', got.length >= 2 && num(begin) === num(end) && [begin, end].every((s) => s.n.songCard.artist === `Artist ${num(s)}` && s.n.songCard.album === 'First Album'), seen);
    check('none before a change of video has been seen', got.length > 0 && typeof said[0].n === 'string' && num(got[0]) >= 1, seen);
    const ahead = (guide0 + STARTS[num(begin)] * 1000 + at(begin) * 1000 - begin.at) / 1000;
    check('the picture really is well ahead of the guide here', ahead > 10, `${Math.round(ahead)} s`);
    check('every card is over its own video: in its first seconds, or its last 5', got.every((s) => (at(s) >= 0 && at(s) < 3) || (left(s) > 3.5 && left(s) < 6.5)) && at(begin) < 3 && left(end) < 6.5 && end.ms <= 5000 && end.ms > 4000, seen);
    // The start's switch off: only the end one comes. Both off: nothing.
    await js("tv.settings().then((s) => { renderPlayback(s.playback); $('pb-song-start').click(); })");
    await wait(300);
    let before = cards().length;
    for (let i = 0; i < 180 && cards().length === before; i++) await wait(250);
    await wait(300); const only = cards()[before];
    check('the start switched off: the next card is a video\'s last 5 seconds', only && left(only) > 3.5 && left(only) < 6.5, only && `${left(only)} s left`);
    const off = await js("[$('pb-song-start').classList.contains('on'), $('pb-song-end').classList.contains('on')].join()");
    await js("$('pb-song-end').click(); $('pb-song-start').click(); 0"); // (now the end off, the start on)
    before = cards().length;
    for (let i = 0; i < 150 && cards().length === before; i++) await wait(250);
    await wait(400); const start = cards()[before]; before = cards().length;
    ctl.command(['playlist-next']); await wait(9000);
    check('the end switched off: the next is a start; each switch is its own', off === 'false,true' && start && at(start) >= 0 && at(start) < 3, `${off}; ${start && at(start)} s in`);
    check('none on a channel that isn\'t music', cards().length === before && /Talk/.test(said[said.length - 1].n), JSON.stringify(said[said.length - 1].n));
  } catch (e) { check('ran to the end', false, e.stack); }
  require('./quiet').killMpv();
  setTimeout(() => app.exit(0), 500);
});
