require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Live TV keeps enough in hand (owner, December 30, 2026: a hiccup every five or six seconds). Two pretend
// channels from a server that has only just started them, as Jellyfin does: each piece is there only
// once it has happened. One in 4 s pieces, one in 7 s ones (more than the usual reserve covers): after
// the start, neither may keep running dry. Real mpv, ffmpeg; about a minute and a half.
const path = require('path'); const fs = require('fs'); const http = require('http'); const { execFileSync } = require('child_process');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-livereserve');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'livereserve.txt'); const results = []; fs.rmSync(OUT, { force: true });
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SEG = path.join(UD, 'seg'); fs.mkdirSync(SEG);
const t0 = {};
for (const n of [4, 7]) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=24', '-f', 'lavfi', '-i', 'sine=f=440:sample_rate=48000', '-t', '98', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', String(n * 24), '-sc_threshold', '0', '-c:a', 'aac', '-ac', '2', '-f', 'hls', '-hls_time', String(n), '-hls_list_size', '0', '-hls_segment_filename', path.join(SEG, `s${n}-%02d.ts`), path.join(SEG, `${n}.m3u8`)]);
http.createServer(async (req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/list.m3u') return res.end('#EXTM3U\n#EXTINF:-1 tvg-id="four",Four\nhttp://127.0.0.1:5619/live4.m3u8\n#EXTINF:-1 tvg-id="seven",Seven\nhttp://127.0.0.1:5619/live7.m3u8\n');
  const m = /^\/live(\d)\.m3u8$/.exec(u);
  if (m) {
    const len = Number(m[1]); t0[len] = t0[len] || Date.now();
    const have = () => Math.floor((Date.now() - t0[len] - 300) / 1000 / len);
    while (have() < 1) await wait(100); // (nothing yet: the server makes it wait)
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    return res.end(`#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:${len}\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:EVENT\n${Array.from({ length: Math.min(have(), Math.floor(98 / len)) }, (_, i) => `#EXTINF:${len}.0,\n/s${len}-${String(i).padStart(2, '0')}.ts\n`).join('')}`);
  }
  const f = path.join(SEG, path.basename(u));
  if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'video/mp2t' }); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end();
}).listen(5619, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ debugLog: true, playback: { confirmStop: false }, live: { iptvOrgAsked: true, hideBroken: false, lists: [{ id: 'mine', name: 'My list', m3u: 'http://127.0.0.1:5619/list.m3u' }] } }));
const player = require('../../player'); let dry = []; const play = player.play; let ctl = null;
player.play = (o) => { const was = o.onDry; ctl = play({ ...o, onDry: () => { dry.push(Date.now()); if (was) was(); } }); return ctl; };
require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  session.defaultSession.protocol.handle('https', async () => new Response('', { status: 404 }));
  try {
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(1500);
    const js = (c) => BaseWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(c);
    await js("show('home'); setView('live'); 0");
    let ids = null;
    for (let i = 0; i < 60 && !ids; i++) { await wait(250); ids = await js("(() => { const c = (live.state && live.state.channels) || []; const f = (n) => (c.find((x) => x.name === n) || {}).id; return f('Four') && f('Seven') ? [f('Four'), f('Seven')] : null; })()"); }
    if (!ids) throw new Error('channels never arrived');
    const watch = async (len, ms) => {
      const from = Date.now(); let started = null;
      while (Date.now() - from < ms) { await wait(250); if (!started && t0[len] && (await ctl?.ask(['get_property', 'time-pos'])) > 0.3) started = Date.now(); }
      return { started: started && Math.round((started - t0[len]) / 100) / 10, late: dry.filter((t) => started && t > started).map((t) => Math.round((t - started) / 1000)) };
    };
    js(`tv.livePlay(${JSON.stringify(ids)}, '${ids[0]}'); 0`);
    const four = await watch(4, 42000);
    check('4 s pieces: never runs dry after the start', four.started && !four.late.length, JSON.stringify(four));
    check('...and starts within 11 s of the server starting the channel', four.started < 11, `${four.started} s`);
    dry = []; ctl.command(['playlist-next']);
    const seven = await watch(7, 50000);
    check('7 s pieces: two more waits at most, then steady', seven.started && seven.late.length <= 2 && seven.late.every((s) => s < 20), JSON.stringify(seven));
    check('nothing taken for a frozen picture', !/froze|tuning in again/.test(fs.readdirSync(path.join(UD, 'logs')).map((f) => fs.readFileSync(path.join(UD, 'logs', f), 'utf8')).join('')));
  } catch (e) { check('ran to the end', false, e.stack); }
  if (results.some((r) => r.startsWith('FAIL'))) for (const f of fs.readdirSync(process.env.XDG_RUNTIME_DIR)) if (/mpv.*\.log$/.test(f)) fs.copyFileSync(path.join(process.env.XDG_RUNTIME_DIR, f), path.join(__dirname, 'out', 'livereserve-mpv.log')); // (what mpv said)
  require('./quiet').killMpv();
  setTimeout(() => app.exit(0), 500);
});
