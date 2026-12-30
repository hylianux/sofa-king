require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The controller in mpv, read by the app: holding L2 or R2 is the trigger menu (the buttons do what
// they're set to, ▲ ▼ volume), both together lock it; with nothing held A, B, ◀ ▶ still work and
// ▲ / Start open the menu
// (playhead, subtitles list, QR codes).
// Buttons saved before the menu make way for it. Needs mpv and ffmpeg (a test film, no sound).
const path = require('path'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-mpvmenu');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'mpvmenu.txt'); const log = []; const say = (...a) => { log.push(a.join(' ')); fs.writeFileSync(OUT, log.join('\n')); };
const FILM = path.join(UD, 'film.mkv');
fs.writeFileSync(path.join(UD, 'en.srt'), '1\n00:00:00,000 --> 00:09:00,000\nHello\n');
fs.writeFileSync(path.join(UD, 'fr.srt'), '1\n00:00:00,000 --> 00:09:00,000\nBonjour\n');
// (Chapters, so the progress line shows its gaps: at 1:30, 4:00 and 7:20.)
fs.writeFileSync(path.join(UD, 'chapters.txt'), ';FFMETADATA1\n' + [[0, 90], [90, 240], [240, 440], [440, 600]].map(([a, b], i) => `[CHAPTER]\nTIMEBASE=1/1\nSTART=${a}\nEND=${b}\ntitle=Part ${i + 1}\n`).join(''));
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'smptehdbars=s=640x360:r=24', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
  '-i', path.join(UD, 'en.srt'), '-i', path.join(UD, 'fr.srt'), '-f', 'ffmetadata', '-i', path.join(UD, 'chapters.txt'), '-map', '0', '-map', '1', '-map', '2', '-map', '3', '-map_chapters', '4', '-metadata:s:s:0', 'language=eng', '-metadata:s:s:1', 'language=fra',
  '-t', '600', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '24', '-c:a', 'aac', '-c:s', 'srt', '-shortest', FILM]);
process.env.JF_VIDEO_FILE = FILM;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  live: { iptvOrgAsked: true }, jellyfinPlayer: 'mpv', playback: { confirmStop: false },
  // (--mood=<id>: to see the panels in another theme's colours.)
  ...(process.argv.find((x) => x.startsWith('--mood=')) ? { look: { theme: process.argv.find((x) => x.startsWith('--mood=')).slice(7), custom: null } } : {}),
  // As saved before the menu: L2/R2 skipped a minute, ▲ ▼ volume, Start the time.
  mpvBindings: { pause: 0, stop: 1, subs: 2, skip: 3, prev: 4, next: 5, back60: 6, fwd60: 7, audio: 8, time: 9, sound: 10, visual: 11, volup: 12, voldown: 13, back10: 14, fwd30: 15 },
}));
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
const A = 0; const B = 1; const X = 2; const L2 = 6; const R2 = 7; const START = 9; const UP = 12; const DOWN = 13; const LEFT = 14; const RIGHT = 15;
app.whenReady().then(async () => {
  await wait(4500);
  for (let i = 0; i < 120 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500); // (a busy computer takes a while)
  await wait(2000);
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  const js = (c) => wc.executeJavaScript(c);
  const pad = async (b, phase = 'down', ms = 250) => { ipcMain.emit('pad-raw', { sender: wc }, b, phase); await wait(ms); };
  const tap = async (b, ms = 250) => { await pad(b, 'down', 60); await pad(b, 'up', ms); };
  const pos = async () => Math.round(await ask(['get_property', 'time-pos']));
  const shot = async (name) => { await ask(['screenshot-to-file', path.join(__dirname, 'out', `mpvmenu-${name}.png`), 'window']); };

  const b = await js('tv.mpvBindings()');
  say('saved buttons moved over:', JSON.stringify(b));
  say('  ', b.meta === 6 && b.meta2 === 7 && b.menu === 9 && b.menu2 === 12 && b.time === 13 && b.back60 == null && b.volup == null && b.pause === 0 ? 'PASS' : 'FAIL');

  say('play:', JSON.stringify(await js("tv.jfPlay('srv-living-room', 'item-other', 'Movie', 'Arrival', false)")));
  for (let i = 0; i < 30 && !(await ask(['get_property', 'time-pos'])); i++) await wait(500);
  await wait(1500);
  await ask(['set_property', 'pause', true]); await wait(400);
  await ask(['seek', 120, 'absolute+exact']); await wait(500);
  await ask(['set_property', 'volume', 50]);

  // Holding L2: the trigger menu. ▶ goes ahead 30 s (as set), ▲ turns it up. Let go: ▶ still
  // goes ahead 30 s (A, B, ◀ ▶ always work).
  let p0 = await pos();
  await pad(L2, 'down', 700); await shot('trigger');
  await tap(RIGHT, 600); const p1 = await pos();
  await tap(UP); const v1 = await ask(['get_property', 'volume']);
  await pad(L2, 'up', 500);
  await tap(RIGHT, 600); const p2 = await pos(); await shot('plain'); const subSeek = await ask(['get_property', 'sub-pos']);
  await new Promise((r) => setTimeout(r, 2500)); const subAfter = await ask(['get_property', 'sub-pos']);
  say(`skipping: mpv's own bar off (${await ask(['get_property', 'osd-bar'])}), subtitles up ${subSeek} then back ${subAfter}`, (await ask(['get_property', 'osd-bar'])) === false && subSeek < 100 && subAfter === 100 ? 'PASS' : 'FAIL');
  say(`holding L2: ▶ ${p0}→${p1}, ▲ volume 50→${v1}; let go, ▶ ${p1}→${p2} (still ahead 30)`, p1 - p0 === 30 && v1 === 55 && p2 - p1 >= 30 && p2 - p1 < 33 ? 'PASS' : 'FAIL');
  // ▲ opens the menu; while it's up ◀ ▶ only choose (nothing skips), and B only closes it.
  await tap(UP, 500); const q0 = await pos();
  await tap(RIGHT); await tap(LEFT); await tap(LEFT, 500); const q1 = await pos(); // (back on Playhead)
  await tap(B, 600); const q2 = await pos(); const alive = await ask(['get_property', 'path']);
  say(`menu up: ◀ ▶ ${q0}→${q1}, B closed it and kept playing (${alive ? 'still playing' : 'stopped'}, ${q2})`, q1 - q0 < 3 && alive && q2 >= q1 ? 'PASS' : 'FAIL');

  // Both together: the trigger lock. With nothing held: ◀ goes back 10 s, ▼ turns it down, A pauses.
  // Both again: back to normal (◀ still goes back 10 s; ▼ needs a trigger again).
  await pad(L2, 'down', 40); await pad(R2, 'down', 40); await pad(L2, 'up', 40); await pad(R2, 'up', 600);
  p0 = await pos(); await tap(LEFT, 600); const p3 = await pos();
  await tap(DOWN); const v2 = await ask(['get_property', 'volume']);
  await shot('locked');
  const pz = await ask(['get_property', 'pause']); await tap(A, 500); const pz2 = await ask(['get_property', 'pause']); await tap(A, 500);
  await pad(L2, 'down', 40); await pad(R2, 'down', 40); await pad(L2, 'up', 40); await pad(R2, 'up', 600);
  await tap(LEFT, 600); const p4 = await pos(); await tap(DOWN, 400); const v3 = await ask(['get_property', 'volume']);
  say(`locked: ◀ ${p0}→${p3}, ▼ volume →${v2}, A: paused ${pz}→${pz2}; unlocked, ◀ ${p3}→${p4}, ▼ volume ${v3}`, p0 - p3 === 10 && v2 === 50 && pz !== pz2 && p3 - p4 > 7 && p3 - p4 <= 10 && v3 === 50 ? 'PASS' : 'FAIL');

  // The menu (▲): Playhead first. A, ▶ three times, A: half a minute on.
  await tap(UP, 500); await shot('menu');
  say(`menu: subtitles lifted to ${await ask(['get_property', 'sub-pos'])}`, (await ask(['get_property', 'sub-pos'])) < 100 ? 'PASS' : 'FAIL');
  p0 = await pos();
  await tap(A); await tap(RIGHT); await tap(RIGHT); await tap(RIGHT, 400); await shot('playhead');
  const stayed = await pos();
  await tap(A, 800); const p5 = await pos();
  say(`playhead: from ${p0}, stayed at ${stayed} while choosing, then jumped to ${p5}`, stayed === p0 && p5 - p0 === 30 ? 'PASS' : 'FAIL');
  // B there puts it back.
  await tap(A); await tap(LEFT); await tap(LEFT); await tap(B, 600);
  say('playhead, B:', await pos() === p5 ? 'PASS' : 'FAIL');

  // Subtitles: a list. Five along from Playhead; ▼ to the second track, A.
  for (let i = 0; i < 5; i++) await tap(RIGHT, 120);
  const sid0 = await ask(['get_property', 'sid']);
  await tap(A, 600); await shot('subs');
  await tap(DOWN); await tap(DOWN); await tap(A, 600);
  const sid1 = await ask(['get_property', 'sid']);
  say(`subtitles: ${sid0} → ${sid1}`, sid1 === 2 ? 'PASS' : 'FAIL');

  // Subtitle timing: the top of the same list (now that a subtitle is on). ▶ later, ◀ sooner, B puts
  // it back, A keeps it, X no change; the words stay where they are; it's still up after the menu
  // would have gone; the keyboard's z too; and it's kept for this film (checked at the end).
  const delay = async () => Math.round((await ask(['get_property', 'sub-delay'])) * 10) / 10;
  const toTiming = async () => { await tap(A, 600); for (let i = 0; i < 6; i++) await tap(UP, 80); await tap(A, 500); };
  await toTiming(); await tap(RIGHT); await tap(RIGHT); await tap(RIGHT, 400);
  const d1 = await delay(); const spos = await ask(['get_property', 'sub-pos']); await shot('timing');
  await wait(5500); await tap(RIGHT, 400); const d2 = await delay();
  for (let i = 0; i < 10; i++) await pad(RIGHT, i ? 'repeat' : 'down', 40);
  await wait(300); const d3 = await delay();
  await tap(B, 500); const d4 = await delay();
  say(`timing: ▶ x3 ${d1}, subtitles at ${spos}, still up later ${d2}, held ${d3}, B put back ${d4}`, d1 === 0.3 && spos === 100 && d2 === 0.4 && d3 > 2 && d4 === 0 ? 'PASS' : 'FAIL');
  await tap(UP, 500); await toTiming(); await tap(RIGHT); await tap(RIGHT); await tap(X, 300); const d5 = await delay();
  await tap(LEFT); await tap(LEFT, 300); await tap(A, 400); const d6 = await delay(); const n0 = await pos(); await tap(RIGHT, 600); const n1 = await pos();
  await ask(['keypress', 'z']); await wait(400); const d7 = await delay(); await shot('timing-key');
  await tap(UP, 500); await tap(A, 600); await shot('timing-list'); await tap(B, 300);
  say(`timing: X ${d5}, ◀ x2 then A ${d6}, ▶ skips again ${n0}→${n1}, z ${d7}`, d5 === 0 && d6 === -0.2 && n1 - n0 >= 30 && d7 === -0.3 ? 'PASS' : 'FAIL');

  // QR codes (three further along): TMDB's page for this film.
  for (let i = 0; i < 3; i++) await tap(RIGHT, 120);
  await tap(A, 1500); await shot('qr');
  // B: back to the menu; B again closes it. Then A (nothing held) pauses, and again carries on.
  // Start opens the menu too, and closes it.
  await tap(B); await tap(B, 500);
  const paused0 = await ask(['get_property', 'pause']);
  await tap(A, 500); await shot('a-plain'); const paused1 = await ask(['get_property', 'pause']); await tap(A, 400);
  await tap(START, 400); await shot('start'); await tap(START, 400);
  say(`menu closed, A pauses: ${paused0} → ${paused1}, A again and Start twice: ${await ask(['get_property', 'pause'])}`, paused0 !== paused1 && (await ask(['get_property', 'pause'])) === paused0 ? 'PASS' : 'FAIL');
  // The computer's volume keys (Steam's Steam button + stick sends them) and the wheel leave mpv's
  // volume alone: only the controller (L2/R2 + ▲ ▼) changes it.
  const vk0 = await ask(['get_property', 'volume']);
  for (const k of ['VOLUME_UP', 'VOLUME_UP', 'WHEEL_UP', 'VOLUME_DOWN', 'VOLUME_DOWN', 'VOLUME_DOWN', 'WHEEL_DOWN', 'MUTE']) { await ask(['keypress', k]); await wait(120); }
  const vk1 = await ask(['get_property', 'volume']); const mute = await ask(['get_property', 'mute']);
  say(`volume keys and wheel: volume ${vk0} → ${vk1}, mute ${mute}`, vk0 === vk1 && mute === false ? 'PASS' : 'FAIL');
  // A real keyboard: arrows skip, Space and Enter pause, Tab opens and closes the menu, where the arrows
  // choose and Escape or Backspace steps out without stopping the film.
  const type = async (k, ms = 350) => { await ask(['keypress', k]); await wait(ms); };
  const up = async () => (await ask(['get_property', 'sub-pos'])) < 100;
  await wait(2300); // (the seek line has gone)
  const k0 = await pos(); await type('RIGHT', 600); const k1 = await pos(); await type('LEFT', 600); const k2 = await pos();
  const kp0 = await ask(['get_property', 'pause']); await type('ENTER'); const kp1 = await ask(['get_property', 'pause']); await type('SPACE'); const kp2 = await ask(['get_property', 'pause']);
  say(`keys: ▶ ${k0}→${k1}, ◀ →${k2}, Enter and Space ${kp0}→${kp1}→${kp2}`, k1 - k0 >= 30 && k1 - k0 < 34 && k1 - k2 > 6 && kp0 !== kp1 && kp0 === kp2 ? 'PASS' : 'FAIL');
  await wait(2300);
  const m0 = await up(); await type('TAB'); const m1 = await up(); const t0 = await pos(); await type('RIGHT'); await type('LEFT'); const t1 = await pos(); await shot('keys');
  await type('BS', 500); const m2 = await up(); await type('TAB'); const m3 = await up(); await type('ESC', 500); const m4 = await up(); await type('TAB'); await type('TAB', 500); const m5 = await up();
  const kAlive = await ask(['get_property', 'path']);
  say(`keys: Tab opened it (${m0}→${m1}), arrows only chose (${t0}→${t1}), Backspace closed (${m2}), Escape closed (${m3}→${m4}), Tab twice (${m5}), still playing: ${Boolean(kAlive)}`, !m0 && m1 && t1 - t0 < 4 && !m2 && m3 && !m4 && !m5 && kAlive ? 'PASS' : 'FAIL');
  // mpv's own overlays stay off (owner: a key "made the old basic mpv overlay pop up and it won't
  // auto close"): Shift+O leaves the corner time off; each overlay key's winning binding is ours.
  const lvl0 = await ask(['get_property', 'osd-level']);
  for (const k of ['O', 'DEL', 'I', '`']) { await ask(['keypress', k]); await wait(150); }
  const lvl1 = await ask(['get_property', 'osd-level']);
  const binds = (await ask(['get_property', 'input-bindings'])) || [];
  const wins = (key) => binds.filter((b) => b.key === key).sort((a, b) => (b.priority || 0) - (a.priority || 0))[0]?.cmd || '';
  const keys = { DEL: 'script-message tv-overlay-key 2', O: 'ignore', I: 'ignore', '?': 'ignore', '`': 'ignore', 'g-m': 'ignore', 'Ctrl+p': 'ignore', MBTN_RIGHT: 'ignore', o: 'script-message tv-overlay-time' };
  const wrong = Object.entries(keys).filter(([k, c]) => wins(k) !== c).map(([k]) => `${k}=${wins(k)}`);
  say(`mpv's own overlay keys: osd-level ${lvl0} → ${lvl1}; not ours: ${wrong.join(', ') || 'none'}`, lvl0 === lvl1 && !wrong.length ? 'PASS' : 'FAIL');
  await ask(['quit']); await wait(1500);
  // The volume carries over to the next thing played.
  const vol = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).mpvVolume;
  say('volume saved:', vol, vol === 50 ? 'PASS' : 'FAIL');
  await js("tv.jfPlay('srv-living-room', 'item-other', 'Movie', 'Arrival', false)");
  for (let i = 0; i < 30 && (await ask(['get_property', 'volume'])) == null; i++) await wait(500);
  const vNext = await ask(['get_property', 'volume']);
  say('next film starts at:', vNext, vNext === 50 ? 'PASS' : 'FAIL');
  await wait(1500); const dKept = await delay(); const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).subDelays;
  say(`the same film again: subtitles ${dKept}, saved ${JSON.stringify(saved)}`, dKept === -0.3 && saved.length === 1 ? 'PASS' : 'FAIL');
  await ask(['quit']); await wait(1500);
  await js("tv.jfPlay('srv-living-room', 'item-arrival', 'Movie', 'Another', false)");
  for (let i = 0; i < 30 && (await ask(['get_property', 'time-pos'])) == null; i++) await wait(500);
  await wait(1200); const other = await ask(['get_property', 'path']);
  say(`another film: subtitles ${await delay()}`, other && !other.includes('item-other') && (await delay()) === 0 ? 'PASS' : 'FAIL');
  await ask(['quit']); await wait(1500);
  app.exit(0);
});
