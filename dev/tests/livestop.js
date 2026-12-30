require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A live channel that stops by itself (owner, December 24, 2026: Santa Tracker LIVE "worked for a
// while, then eventually errored around one of the ad-breaks, which forced it to skip ahead" to the
// next channel). mpv moves on to the next entry when one ends, and live channels are a list.
// Pretend channels: "Santa Stops" plays 6 s then says that's the end (#EXT-X-ENDLIST); "Next Door"
// is after it in the list; "Gone" never opens. Checks: Santa is tuned in again and the next channel
// is never asked for; three stops in two minutes → back to the guide, saying so; a channel that
// won't open → back to the guide, not on to the next one. Real mpv, ffmpeg.
const path = require('path'); const fs = require('fs'); const http = require('http'); const { execFileSync } = require('child_process');
const { app, BaseWindow, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-livestop');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'livestop.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

const SEG = path.join(UD, 'seg'); fs.mkdirSync(SEG);
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-f', 'lavfi', '-i', 'sine=f=440:sample_rate=48000', '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-sc_threshold', '0', '-c:a', 'aac', '-ac', '2', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '0', '-hls_segment_filename', path.join(SEG, 'p%03d.ts'), path.join(SEG, 'p.m3u8')]);
const pieces = fs.readdirSync(SEG).filter((f) => /^p\d+\.ts$/.test(f)).sort();
const ended = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n${pieces.map((f) => `#EXTINF:2.0,\n/seg/${f}\n`).join('')}#EXT-X-ENDLIST\n`;
// Next Door: a live window that keeps going.
let t0 = null;
const going = () => { if (t0 == null) t0 = Date.now(); const n = Math.floor((Date.now() - t0) / 2000); return `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:${n}\n${[0, 1, 2].map((k) => `#EXTINF:2.0,\n/seg/${pieces[(n + k) % pieces.length]}\n`).join('')}`; };

const m3u = '#EXTM3U\n'
  + '#EXTINF:-1 tvg-id="sa" tvg-chno="5094" group-title="Holiday",Santa Stops\nhttp://127.0.0.1:5613/play/plex/santa.m3u8\n'
  + '#EXTINF:-1 tvg-id="nd" tvg-chno="5095" group-title="Holiday",Next Door\nhttp://127.0.0.1:5613/play/roku/next.m3u8\n'
  + '#EXTINF:-1 tvg-id="go" tvg-chno="5096" group-title="Holiday",Gone\nhttp://127.0.0.1:5613/play/roku/gone.m3u8\n'
  + '#EXTINF:-1 tvg-id="tr" tvg-chno="5097" group-title="Holiday",Trips Once\nhttp://127.0.0.1:5613/play/plex/trips.m3u8\n';
let tripsAt = null; let tripped = false; // (Trips Once: stops, doesn't open the first time it's tried again, then plays)
const asks = { santa: 0, next: 0, gone: 0 };
http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/list.m3u') return res.end(m3u);
  if (u === '/guide.xml') return res.end('<?xml version="1.0"?><tv></tv>');
  if (u === '/play/plex/santa.m3u8') { asks.santa += 1; res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end(ended); }
  if (u === '/play/plex/trips.m3u8') {
    if (tripsAt == null) tripsAt = Date.now();
    const again = Date.now() - tripsAt > 4500;
    if (again && !tripped) { tripped = true; return res.end('not a playlist'); }
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end(again ? going() : ended);
  }
  if (u === '/play/roku/next.m3u8') { asks.next += 1; res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end(going()); }
  if (u === '/play/roku/gone.m3u8') { asks.gone += 1; res.writeHead(404); return res.end(); }
  const f = path.join(SEG, path.basename(u));
  if (u.startsWith('/seg/') && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'video/mp2t' }); return fs.createReadStream(f).pipe(res); }
  res.writeHead(404); res.end();
}).listen(5613);

fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  debugLog: true, playback: { confirmStop: false, stillWatching: { mode: 'off', episodes: 3, minutes: 180 } },
  live: { iptvOrgAsked: true, hideBroken: false, lists: [{ id: 'mine', name: 'My list', m3u: 'http://127.0.0.1:5613/list.m3u', guide: 'http://127.0.0.1:5613/guide.xml' }] },
}));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };
const count = (re) => (logText().match(re) || []).length;
app.whenReady().then(async () => {
  session.defaultSession.protocol.handle('https', async () => new Response('', { status: 404 }));
  try {
    // (Wait for the window, however long it takes to open.)
    for (let i = 0; i < 60 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500);
    await wait(2000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    // (The toast the guide shows, caught as it's set.)
    await js("window.__toasts = []; const t0 = toast; toast = (m, ms) => { if (m) __toasts.push(m); return t0(m, ms); }; 0");
    await js("show('home'); setView('live'); 0");
    let ids = null;
    for (let i = 0; i < 40 && !ids; i++) { await wait(500); ids = await js("(() => { const c = (live.state && live.state.channels) || []; const f = (n) => (c.find((x) => x.name === n) || {}).id; return f('Santa Stops') && f('Next Door') && f('Gone') ? [f('Santa Stops'), f('Next Door'), f('Gone'), f('Trips Once')] : null; })()"); }
    if (!ids) throw new Error('channels never arrived');

    // One that stops, and doesn't open the first time it's tried again (owner, December 30, 2026: from
    // the middle of a Daria episode to the next channel's music video).
    await js(`tv.livePlay(${JSON.stringify([ids[3], ids[1]])}, '${ids[3]}'); 0`);
    for (let i = 0; i < 50 && !tripped; i++) await wait(500);
    await wait(6000);
    check('one that stops, then won\'t open at first: tried again, not on to the next channel', tripped && asks.next === 0 && /Trips Once: the stream broke/.test(logText()), `Next Door asked ${asks.next}×; ${(logText().match(/Trips Once: the stream.*/g) || []).join(' / ')}`);
    require('./quiet').killMpv(); await wait(2500); asks.next = 0;

    // Santa, with Next Door after it in the list.
    await js(`tv.livePlay(${JSON.stringify(ids.slice(0, 2))}, '${ids[0]}'); 0`);
    for (let i = 0; i < 60 && !/Santa Stops: the stream stopped by itself/.test(logText()); i++) await wait(500);
    await wait(5000);
    check('a channel that stops is tuned in again', count(/Santa Stops: the stream stopped by itself/g) >= 1 && asks.santa >= 2, `santa asked ${asks.santa}×`);
    check('… and the next channel in the list is never started', asks.next === 0, `Next Door asked ${asks.next}×`);
    // Three stops in two minutes: back to the guide.
    for (let i = 0; i < 120 && !/Santa Stops keeps stopping/.test(logText()); i++) await wait(500);
    await wait(3000);
    const toasts1 = await js('__toasts.slice()');
    check('stopping again and again: back to the guide, saying so', /Santa Stops keeps stopping: back to the guide/.test(logText()) && toasts1.some((t) => /Santa Stops keeps stopping/.test(t)), `toasts: ${JSON.stringify(toasts1)}`);
    check('… still never on to the next channel', asks.next === 0, `Next Door asked ${asks.next}×`);
    const mpvGone = !fs.readdirSync(process.env.XDG_RUNTIME_DIR).some((x) => x.includes(`-${process.pid}-`) && x.endsWith('.sock'));
    check('… mpv closed', mpvGone);

    // A channel that won't open, with Next Door after it.
    await js('__toasts.length = 0; 0');
    await js(`tv.livePlay(${JSON.stringify([ids[2], ids[1]])}, '${ids[2]}'); 0`);
    for (let i = 0; i < 60 && !/Gone isn't working right now/.test(await js("__toasts.join(' ')")); i++) await wait(500);
    await wait(2000);
    const toasts2 = await js('__toasts.slice()');
    check('a channel that won\'t open: back to the guide, saying so', toasts2.some((t) => /Gone isn't working right now/.test(t)) && asks.gone >= 1, `toasts: ${JSON.stringify(toasts2)}, gone asked ${asks.gone}×`);
    check('… not on to the next channel', asks.next === 0, `Next Door asked ${asks.next}×`);

    // mpv crashing (as on the owner's kids' computer: SIGSEGV two seconds in): said on the guide and
    // in the log, not back to the guide as if you'd stopped. A stand-in that crashes itself.
    const crasher = path.join(UD, 'mpv-crasher.sh');
    fs.writeFileSync(crasher, '#!/bin/bash\ncase "$*" in *--list-options*|*--version*) exec mpv "$@";; esac\nsleep 1\nkill -SEGV $$\n', { mode: 0o755 });
    require(path.join(__dirname, '..', '..', 'apps.js')).setCustomPath('mpv', crasher);
    await js('__toasts.length = 0; 0');
    await js(`tv.livePlay(${JSON.stringify(ids.slice(0, 2))}, '${ids[1]}'); 0`);
    for (let i = 0; i < 30 && !/mpv crashed/.test(await js("__toasts.join(' ')")); i++) await wait(500);
    const toasts3 = await js('__toasts.slice()');
    check('mpv crashing: said on the guide', toasts3.some((t) => /mpv crashed/.test(t)), `toasts: ${JSON.stringify(toasts3)}`);
    check('… and in the log', /\[mpv\] crashed \(SIGSEGV/.test(logText()) && /\[live\] mpv crashed/.test(logText()));
  } catch (e) {
    check('ran to the end', false, e.stack);
  }
  require('./quiet').killMpv();
  setTimeout(() => app.exit(0), 500);
});
