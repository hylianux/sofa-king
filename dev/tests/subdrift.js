// Subtitles that drift (plain node, real mpv, no window, no sound): an hour's film whose subtitles
// were made for 25 pictures a second when it has 23.976, so each line comes later and later. Matched
// once 1,000 s in, then Y: right near the start and near the end too, kept, and right when it's
// played again. Too early, or not matched first, changes nothing; B puts it back; X undoes it.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { execFileSync } = require('child_process');
const OUTDIR = path.join(__dirname, 'out'); fs.mkdirSync(OUTDIR, { recursive: true });
const OUT = path.join(OUTDIR, 'subdrift.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sofa-test-'));
process.env.XDG_RUNTIME_DIR = DIR; // (its own mpv socket: see quiet.js)
delete process.env.DISPLAY; delete process.env.WAYLAND_DISPLAY;
const player = require('../../player');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LATE = 25 / (24000 / 1001); // how far out: each line's time is this much too big
const stamp = (t) => { const ms = Math.round(t * 1000); const p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
// (Line n should show from n×10 to n×10 + 9.9 s.)
fs.writeFileSync(path.join(DIR, 'late.srt'), Array.from({ length: 360 }, (_, n) => `${n + 1}\n${stamp(n * 10 * LATE)} --> ${stamp((n * 10 + 9.9) * LATE)}\nline ${n}\n`).join('\n'));
const FILM = path.join(DIR, 'film.mkv');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=s=160x90:r=2:d=3600', '-i', path.join(DIR, 'late.srt'), '-map', '0', '-map', '1', '-t', '3600', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '20', '-c:s', 'srt', FILM]);
let kept = null;
const start = () => {
  const o = {}; o.ended = new Promise((r) => { o.done = r; });
  o.ctl = player.play({
    how: { cmd: 'mpv', args: ['--no-config', '--vo=null', '--ao=null', '--pause', '--sid=1'], via: 'path' },
    entries: [{ url: FILM, title: 'Film', start: 0 }], kind: 'video', autoplay: true, bindings: { menu: 9, back10: 14, fwd30: 15 }, seeks: player.SEEK_DEFAULTS, motion: false,
    subTimingOf: () => kept, onSubTiming: (i, m) => { kept = m; },
    onFileStart() {}, onFileEnd() {}, onState() {}, onMessage() {}, onPlaying() {}, onExit: o.done,
  });
  o.get = (p) => o.ctl.ask(['get_property', p]);
  o.tap = async (b, phase = 'down', ms = 120) => { o.ctl.press(b, phase); await wait(ms); };
  o.lineAt = async (t) => { o.ctl.command(['seek', t, 'absolute+exact']); await wait(700); return o.get('sub-text'); };
  // Start, along to Subtitles, A, up to Timing, A.
  o.timing = async () => { await o.tap(9, 'down', 300); for (let i = 0; i < 12; i++) await o.tap(14, 'down', 30); for (let i = 0; i < 5; i++) await o.tap(15, 'down', 30); await o.tap(0, 'down', 400); for (let i = 0; i < 4; i++) await o.tap(12, 'down', 30); await o.tap(0, 'down', 300); };
  return o;
};
const [A, B, X, Y, LEFT] = [0, 1, 2, 3, 14];
(async () => {
  const timer = setTimeout(() => { check('finished in time', false); process.exit(1); }, 55000);
  try {
    let m = start(); await wait(3000);
    const before = await m.lineAt(1005); check('at first the words are late', before === 'line 96', before);
    await m.lineAt(60); await m.timing(); for (let i = 0; i < 3; i++) await m.tap(LEFT, 'down', 40);
    await m.tap(Y, 'down', 300); check('a minute in is too early to tell', await m.get('sub-speed') === 1); await m.tap(B, 'down', 200);
    await m.lineAt(1005); await m.timing(); await m.tap(Y, 'down', 300);
    check('not matched yet: nothing changes', await m.get('sub-speed') === 1 && await m.get('sub-delay') === 0);
    // Matched by ear, a little off as an ear is: 42.9 s sooner, where 42.86 is exact.
    for (let i = 0; i < 400 && (await m.get('sub-delay')) > -42.85; i++) await m.tap(LEFT, (await m.get('sub-delay')) > -40 && i ? 'repeat' : 'down', 25);
    const by = await m.get('sub-delay'); await m.tap(Y, 'down', 400);
    const speed = await m.get('sub-speed'); check('Y finds the speed', Math.abs(speed - 1 / LATE) < 1e-5, `moved ${by}, speed ${speed}, delay ${await m.get('sub-delay')}`);
    await m.tap(A, 'down', 300);
    const near = [await m.lineAt(205), await m.lineAt(1005), await m.lineAt(3405)];
    check('right near the start, the middle and the end', near.join() === 'line 20,line 100,line 340', near.join(', '));
    check('kept for the film', kept && Math.abs(kept.speed - speed) < 1e-5, JSON.stringify(kept));
    m.ctl.command(['quit']); await m.ended;
    m = start(); await wait(3000);
    const again = await m.lineAt(2405); check('right when played again', again === 'line 240', again);
    await m.timing(); await m.tap(X, 'down', 300); const x = await m.get('sub-speed'); await m.tap(B, 'down', 300);
    check('X undoes it, B puts it back', x === 1 && Math.abs(await m.get('sub-speed') - speed) < 1e-6);
    m.ctl.command(['quit']); await m.ended;
  } catch (e) { check(`ERR ${e.message}`, false); }
  clearTimeout(timer); fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(0);
})();
