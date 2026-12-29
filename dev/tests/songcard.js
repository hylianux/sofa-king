require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The artist and song as each music video starts (owner, December 28, 2026). Pretend channels with a
// live picture: "Videos" (its guide reads "Artist - Song", a new one every 8 s) and "Talk" (the odd
// title with a dash). Checks: which guides count as music, no card for the video you tuned in to, one per
// video after that, after the wait for the stream's delay, none on Talk, none when switched off. Real mpv, ffmpeg.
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

const SEG = path.join(UD, 'seg'); fs.mkdirSync(SEG);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x180:r=10', '-f', 'lavfi', '-i', 'sine=f=440:sample_rate=48000', '-t', '100', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '20', '-sc_threshold', '0', '-c:a', 'aac', '-ac', '2', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(SEG, 'p%03d.ts'), path.join(SEG, 'p.m3u8')]);
const pieces = fs.readdirSync(SEG).filter((f) => /^p\d+\.ts$/.test(f)).sort();
let t0 = null; // (the live window starts moving when it's first asked for)
const going = () => { if (t0 == null) t0 = Date.now(); const n = Math.min(pieces.length - 4, Math.floor((Date.now() - t0) / 2000)); return `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:${n}\n${[0, 1, 2, 3].map((k) => `#EXTINF:2.0,\n/seg/${pieces[n + k]}\n`).join('')}`; };
const LEN = 8000; const guide0 = Math.ceil(Date.now() / 1000) * 1000;
const fmt = (t) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
let xml = '<?xml version="1.0"?><tv>';
for (let i = 0; i < 40; i++) for (const [ch, title] of [['mv', `Artist ${i} - Song ${i}`], ['tk', i % 5 ? `Talk ${i}` : `Italy - Rome ${i}`]]) xml += `<programme start="${fmt(guide0 + i * LEN)}" stop="${fmt(guide0 + (i + 1) * LEN)}" channel="${ch}"><title>${title}</title></programme>`;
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
player.play = (o) => { ctl = play(o); const say = ctl.say; ctl.say = (n, ms) => { said.push({ at: Date.now(), n, ms }); return say(n, ms); }; return ctl; };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cards = () => said.filter((s) => s.n && s.n.left);
app.whenReady().then(async () => {
  session.defaultSession.protocol.handle('https', async () => new Response('', { status: 404 }));
  try {
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(1500);
    const js = (c) => BaseWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(c);
    await js("show('home'); setView('live'); 0");
    let ids = null;
    for (let i = 0; i < 60 && !ids; i++) { await wait(250); ids = await js("(() => { const c = (live.state && live.state.channels) || []; const f = (n) => (c.find((x) => x.name === n && x.programmes.length) || {}).id; return f('Videos') && f('Talk') ? [f('Videos'), f('Talk')] : null; })()"); }
    if (!ids) throw new Error('channels never arrived');
    await js(`tv.livePlay(${JSON.stringify(ids)}, '${ids[0]}'); 0`);
    for (let i = 0; i < 80 && !said.length; i++) await wait(250);
    const tuned = Date.now();
    for (let i = 0; i < 100 && cards().length < 2; i++) await wait(250);
    await wait(700);
    await ctl.ask(['screenshot-to-file', path.join(__dirname, 'out', 'songcard.png'), 'window']);
    const got = cards();
    const n = got.map((s) => Number(/Song (\d+)/.exec(s.n.title)[1]));
    const late = got.map((s, i) => Math.round((s.at - (guide0 + n[i] * LEN)) / 100) / 10);
    check('each new video gets one card: the song, the artist, 5 seconds', got.length === 2 && n[1] === n[0] + 1 && got.every((s, i) => s.n.sub === `Artist ${n[i]}` && s.ms === 5000), JSON.stringify(got.map((s) => [s.n.title, s.n.sub, s.ms])));
    check('not for the one on when you tuned in', got.length > 0 && got[0].at - tuned > 1000 && typeof said[0].n === 'string', `first card ${got[0] && got[0].at - tuned} ms after tuning in`);
    check('it waits for the stream\'s delay behind the guide', late.length > 0 && late.every((s) => s >= 2 && s <= 12), `${late.join(', ')} s after the guide's time`);
    // Switched off, then on again on the talk channel: nothing.
    await js('setPlayback({ songCards: false }); 0');
    const before = cards().length; await wait(9500);
    check('switched off: no card', cards().length === before && await js("!$('pb-songs').classList.contains('on')"));
    await js('setPlayback({ songCards: true }); 0');
    ctl.command(['playlist-next']); await wait(11000);
    check('none on a channel that isn\'t music', cards().length === before && /Talk/.test(said[said.length - 1].n), JSON.stringify(said[said.length - 1].n));
  } catch (e) { check('ran to the end', false, e.stack); }
  require('./quiet').killMpv();
  setTimeout(() => app.exit(0), 500);
});
