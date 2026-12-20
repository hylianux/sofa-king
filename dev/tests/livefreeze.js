require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Live TV and ad breaks: a pretend FastChannels-style channel (/play/roku/…) cuts to an "ad" with
// another picture size, other sound (44.1 kHz 5.1 after 48 kHz stereo) and its clock starting
// again, then back to the show. mpv used to freeze there for good. Checks: it plays through; the
// channel row says who provides it; the menu's top shows the channel (screenshot); a channel that
// stops moving is tuned in again by itself, and left alone after three tries. Real mpv, ffmpeg.
const path = require('path'); const fs = require('fs'); const http = require('http'); const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-livefreeze');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
process.env.SOFA_LIVE_STALL_MS = '6000';
const OUT = path.join(__dirname, 'out', 'livefreeze.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

// The pieces: the show (720p, stereo 48 kHz) and the ad (360p, 5.1 at 44.1 kHz), 2 s each.
const SEG = path.join(UD, 'seg'); fs.mkdirSync(SEG);
const ff = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25', '-f', 'lavfi', '-i', 'sine=f=440:sample_rate=48000', '-t', '40', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-sc_threshold', '0', '-c:a', 'aac', '-ac', '2', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(SEG, 'show%03d.ts'), path.join(SEG, 'show.m3u8')]);
ff(['-f', 'lavfi', '-i', 'smptehdbars=s=640x360:r=30', '-f', 'lavfi', '-i', 'sine=f=880:sample_rate=44100', '-t', '10', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '60', '-sc_threshold', '0', '-c:a', 'aac', '-ac', '6', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(SEG, 'ad%03d.ts'), path.join(SEG, 'ad.m3u8')]);
const show = fs.readdirSync(SEG).filter((f) => /^show\d+\.ts$/.test(f)).sort();
const ad = fs.readdirSync(SEG).filter((f) => /^ad\d+\.ts$/.test(f)).sort();
const timeline = [...show.slice(0, 6).map((f) => ({ f })), ...ad.map((f, i) => ({ f, disc: i === 0 })), ...show.slice(6).map((f, i) => ({ f, disc: i === 0 }))];

// A live playlist: a window of four pieces moving along in real time from the first ask.
let t0 = null; const WINDOW = 4;
const livePlaylist = () => {
  if (t0 == null) t0 = Date.now();
  const now = Math.min(timeline.length, WINDOW + Math.floor((Date.now() - t0) / 2000));
  const from = Math.max(0, now - WINDOW);
  let m = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:${from}\n`;
  for (let i = from; i < now; i++) { if (timeline[i].disc && i !== from) m += '#EXT-X-DISCONTINUITY\n'; m += `#EXTINF:2.0,\n/seg/${timeline[i].f}\n`; }
  if (now >= timeline.length) m += '#EXT-X-ENDLIST\n';
  return m;
};
// A channel that stops: the same three pieces forever, never more.
const stuckPlaylist = () => `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n${show.slice(0, 3).map((f) => `#EXTINF:2.0,\n/seg/${f}\n`).join('')}`;

const nowMs = Date.now(); const base = nowMs - (nowMs % 1800000);
const fmt = (t) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const m3u = '#EXTM3U\n'
  + '#EXTINF:-1 tvg-id="rk" tvg-chno="5549" group-title="Movies",Roku Movie Night\nhttp://127.0.0.1:5612/play/roku/rk1.m3u8\n'
  + '#EXTINF:-1 tvg-id="st" tvg-chno="5550" group-title="Movies",Plex Stuck\nhttp://127.0.0.1:5612/play/auto/plex/st1.m3u8\n'
  + '#EXTINF:-1 tvg-id="pl" tvg-chno="12" group-title="News",Plain News\nhttp://127.0.0.1:5612/s/plain.m3u8\n';
const xml = '<?xml version="1.0"?><tv>' + ['rk', 'st', 'pl'].map((id) => `<channel id="${id}"><display-name>${id}</display-name></channel>`
  + `<programme start="${fmt(base)}" stop="${fmt(base + 1800000)}" channel="${id}"><title>The Late Picture</title><sub-title>Part One</sub-title></programme>`
  + `<programme start="${fmt(base + 1800000)}" stop="${fmt(base + 3600000)}" channel="${id}"><title>Night Owls</title></programme>`).join('') + '</tv>';
let stuckAsks = 0;
http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/list.m3u') return res.end(m3u);
  if (u === '/guide.xml') return res.end(xml);
  if (u === '/play/roku/rk1.m3u8') { res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end(livePlaylist()); }
  if (u === '/play/auto/plex/st1.m3u8') { stuckAsks += 1; res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end(stuckPlaylist()); }
  const f = path.join(SEG, path.basename(u));
  if (u.startsWith('/seg/') && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'video/mp2t' }); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end();
}).listen(5612);

fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  debugLog: true, playback: { confirmStop: false, stillWatching: { mode: 'off', episodes: 3, minutes: 180 } },
  live: { iptvOrgAsked: true, useJellyfin: false, lists: [{ id: 'mine', name: 'My list', m3u: 'http://127.0.0.1:5612/list.m3u', guide: 'http://127.0.0.1:5612/guide.xml' }] },
}));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sock = () => { const dir = process.env.XDG_RUNTIME_DIR; const f = fs.readdirSync(dir).find((x) => /^tv-overlay-\d+-\d+\.sock$/.test(x) && x.includes(`-${process.pid}-`)); return f && path.join(dir, f); };
const ask = (cmd) => new Promise((resolve) => {
  const at = sock(); if (!at) return resolve(null);
  const s = require('net').createConnection(at); let buf = '';
  s.on('connect', () => s.write(JSON.stringify({ command: cmd, request_id: 7 }) + '\n'));
  s.on('data', (d) => { buf += d; for (const l of buf.split('\n')) { try { const m = JSON.parse(l); if (m.request_id === 7) { s.end(); resolve(m.data); } } catch { /* partial */ } } });
  s.on('error', () => resolve(null)); setTimeout(() => { s.destroy(); resolve(null); }, 3000);
});
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };
app.whenReady().then(async () => {
  session.defaultSession.protocol.handle('https', async () => new Response('', { status: 404 }));
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    await js("show('home'); setView('live'); 0");
    let ids = null;
    for (let i = 0; i < 30 && !ids; i++) { await wait(500); ids = await js("(() => { const c = (live.state && live.state.channels) || []; const r = c.find((x) => x.name === 'Roku Movie Night'); const s = c.find((x) => x.name === 'Plex Stuck'); return r && s ? [r.id, s.id] : null; })()"); }
    if (!ids) throw new Error('channels never arrived');
    await js("document.querySelector('#live-groups .pill')?.click(); 0"); await wait(1500);
    const from = await js("[...document.querySelectorAll('#live-list .live-row')].map((r) => r.querySelector('.ch-name').textContent + ': ' + r.querySelector('.ch-from').textContent).join(' | ')");
    check('the row says who provides it', /Roku Movie Night\w*: The Roku Channel · via My list/.test(from) && /Plex Stuck\w*: Plex · via My list/.test(from), from);
    await js("document.querySelector('#live-list .live-row .live-ch')?.focus(); 0"); await wait(500);
    const panel = await js("document.querySelector('#live-info .li-from')?.textContent || ''");
    check('the side panel names it too', /The Roku Channel via My list/.test(panel), panel);

    // The ad break.
    await js(`tv.livePlay(${JSON.stringify(ids)}, '${ids[0]}'); 0`);
    for (let i = 0; i < 40 && (await ask(['get_property', 'time-pos'])) == null; i++) await wait(500);
    const seen = [];
    for (let i = 0; i < 34; i++) { await wait(1000); seen.push([await ask(['get_property', 'time-pos']), await ask(['get_property', 'video-params/w'])]); }
    const widths = [...new Set(seen.map((x) => x[1]).filter(Boolean))];
    const lastPos = seen.slice(-4).map((x) => x[0]);
    const moving = lastPos.every((p, i) => i === 0 || (typeof p === 'number' && p > lastPos[i - 1]));
    check('plays through the ad and back to the show', widths.includes(640) && seen[seen.length - 1][1] === 1280 && moving, `sizes ${widths.join(', ')}; last times ${lastPos.map((p) => (typeof p === 'number' ? p.toFixed(1) : p)).join(', ')}`);
    check('no tuning in again was needed', !/the picture froze/.test(logText()));
    // The menu's top: the channel (looked at by eye in the screenshot).
    ipcMain.emit('pad-raw', { sender: wc }, 9, 'down'); await wait(60); ipcMain.emit('pad-raw', { sender: wc }, 9, 'up');
    await wait(900);
    await ask(['screenshot-to-file', path.join(__dirname, 'out', 'livefreeze-menu.png'), 'window']);
    ipcMain.emit('pad-raw', { sender: wc }, 1, 'down'); await wait(60); ipcMain.emit('pad-raw', { sender: wc }, 1, 'up'); await wait(500);

    // A channel that stops moving: tuned in again, then left alone.
    await ask(['playlist-next']);
    const before = stuckAsks;
    for (let i = 0; i < 70 && !/keeps freezing/.test(logText()); i++) await wait(1000);
    const lt = logText();
    const retunes = (lt.match(/Plex Stuck: the picture froze/g) || []).length;
    check('a stopped channel is tuned in again by itself', retunes >= 1, `${retunes} time(s); playlist asked ${stuckAsks - before} times`);
    check('…and left alone after three tries', retunes === 3 && /Plex Stuck keeps freezing/.test(lt));
    await ask(['screenshot-to-file', path.join(__dirname, 'out', 'livefreeze-gaveup.png'), 'window']);
    await ask(['quit']); await wait(1500);
  } catch (err) { check('no error', false, err.stack); }
  try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* none */ }
  app.exit(0);
});
