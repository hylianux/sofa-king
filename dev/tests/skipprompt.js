require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// "Y Skip the intro": Y skips with nothing held (no L2/R2), while the prompt shows and after it
// has faded (still in the intro); outside an intro, Y on its own doesn't jump; after skipping, the
// prompt goes. Pretend Jellyfin (an intro
// from 0:05 to 0:20 on episode 2), real mpv.
const path = require('path'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-skipprompt');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const FILM = path.join(UD, 'film.mkv');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'smptehdbars=s=640x360:r=24', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', '90', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', FILM]);
process.env.JF_VIDEO_FILE = FILM;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  live: { iptvOrgAsked: true }, jellyfinPlayer: 'mpv', playback: { confirmStop: false, skipIntro: false, stillWatching: { mode: 'off', episodes: 3, minutes: 180 } },
}));
const OUT = path.join(__dirname, 'out', 'skipprompt.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
require('./mockjf').start();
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
const Y = 3;
app.whenReady().then(async () => {
  try {
    await wait(4500);
    for (let i = 0; i < 120 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500); // (a busy computer takes a while)
    await wait(2000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const pad = async (b, phase = 'down', ms = 250) => { ipcMain.emit('pad-raw', { sender: wc }, b, phase); await wait(ms); };
    const tap = async (b, ms = 400) => { await pad(b, 'down', 60); await pad(b, 'up', ms); };
    const pos = async () => Number(await ask(['get_property', 'time-pos'])) || 0;
    await js("tv.jfPlay('srv-living-room', 'ep-102', 'Episode', 'Half Loop', false)");
    for (let i = 0; i < 40 && !sock(); i++) await wait(250);
    await wait(1500);
    await ask(['seek', 1, 'absolute']); await wait(800);
    // Before the intro: no prompt, Y alone does nothing.
    const p0 = await pos(); await tap(Y); await wait(800); const p1 = await pos();
    check('before the intro: Y alone doesn\'t jump', p1 - p0 < 3 && p1 < 5, `${p0.toFixed(1)} → ${p1.toFixed(1)}`);
    // In the intro: the prompt; Y alone skips to its end.
    while ((await pos()) < 6.5) await wait(300);
    await wc.capturePage();
    await ask(['screenshot-to-file', path.join(__dirname, 'out', 'skipprompt-prompt.png'), 'window']);
    await tap(Y); await wait(1200);
    const p2 = await pos();
    check('with the prompt showing: Y alone skips the intro', p2 >= 19.5, `now at ${p2.toFixed(1)}s`);
    await wait(300);
    await ask(['screenshot-to-file', path.join(__dirname, 'out', 'skipprompt-after.png'), 'window']);
    // In the intro again, after the prompt has faded (6 s): Y alone still skips.
    await ask(['seek', 1, 'absolute']); await wait(800);
    while ((await pos()) < 12.5) await wait(300);
    await tap(Y); await wait(1200);
    const p5 = await pos();
    check('prompt faded, still in the intro: Y alone skips', p5 >= 19.5, `now at ${p5.toFixed(1)}s`);
    // Later, outside any intro or credits: Y alone doesn't jump.
    await ask(['seek', 30, 'absolute']); await wait(7000);
    const p3 = await pos(); await tap(Y); await wait(800); const p4 = await pos();
    check('after the intro: Y alone doesn\'t jump', p4 - p3 < 3, `${p3.toFixed(1)} → ${p4.toFixed(1)}`);
  } catch (err) { check('no error', false, err.stack); }
  require('./quiet').killMpv();
  app.exit(0);
});
