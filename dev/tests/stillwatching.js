require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// "Are you still watching?" (set to ask after 2 episodes): going to the next episode and back asks;
// A (Keep watching) carries on and the card goes away; asked again later, B stops. Pretend
// Jellyfin with a short silent film for every episode; real mpv.
const path = require('path'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-stillwatching');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const FILM = path.join(UD, 'film.mkv');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'smptehdbars=s=640x360:r=24', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', '120', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', FILM]);
process.env.JF_VIDEO_FILE = FILM;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  live: { iptvOrgAsked: true }, jellyfinPlayer: 'mpv', debugLog: true,
  playback: { confirmStop: false, stillWatching: { mode: 'episodes', episodes: 2, minutes: 180 } },
}));
const OUT = path.join(__dirname, 'out', 'stillwatching.txt'); const results = [];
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
// How dark the picture is (the question dims it): the average of a screenshot, 0–255.
const shot = async (name) => {
  const f = path.join(__dirname, 'out', `stillwatching-${name}.png`);
  await ask(['screenshot-to-file', f, 'window']); await wait(300);
  try { return Number(execFileSync('magick', [f, '-colorspace', 'Gray', '-format', '%[fx:mean*255]', 'info:']).toString()); } catch { return -1; }
};
const A = 0; const B = 1;
app.whenReady().then(async () => {
  try {
    await wait(4500);
    for (let i = 0; i < 120 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500); // (a busy computer takes a while)
    await wait(2000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const pad = async (b, phase = 'down', ms = 250) => { ipcMain.emit('pad-raw', { sender: wc }, b, phase); await wait(ms); };
    const tap = async (b, ms = 400) => { await pad(b, 'down', 60); await pad(b, 'up', ms); };
    await js("tv.jfPlay('srv-living-room', 'ep-101', 'Episode', 'Pilot', false)");
    await wait(6000);
    const plain = await shot('playing');
    check('first episode plays, not asked', (await ask(['get_property', 'pause'])) === false, `brightness ${plain.toFixed(0)}`);

    // Next episode and back again: asked.
    await ask(['playlist-next']); await wait(3000);
    await ask(['playlist-prev']); await wait(4000);
    const asked = await shot('asked');
    check('asked: paused, picture dimmed', (await ask(['get_property', 'pause'])) === true && asked < plain * 0.85, `brightness ${asked.toFixed(0)}`);

    // A: carries on, and the card goes.
    await tap(A); await wait(2500);
    const after = await shot('after-a');
    check('A: playing again', (await ask(['get_property', 'pause'])) === false);
    check('A: the card is gone', after > plain * 0.85, `brightness ${after.toFixed(0)} (playing ${plain.toFixed(0)})`);

    // Next episode: not asked again straight away (the count started again).
    await ask(['playlist-next']); await wait(4000);
    check('next episode after answering: not asked', (await ask(['get_property', 'pause'])) === false);
    // The one after: asked; B stops.
    await ask(['playlist-next']); await wait(4000);
    check('asked again later', (await ask(['get_property', 'pause'])) === true);
    await tap(B); await wait(2500);
    check('B: stopped', !sock() || (await ask(['get_property', 'pause'])) === null, await js('screen'));
  } catch (err) { check('no error', false, err.stack); }
  require('./quiet').killMpv();
  app.exit(0);
});
