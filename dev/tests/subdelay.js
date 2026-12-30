// Moved subtitles are kept per episode (plain node, real mpv, no window, no sound): moved in the
// first, the next one starts unmoved, one moved before starts where it was left, and going back to
// the first finds it as you left it.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { execFileSync } = require('child_process');
const OUTDIR = path.join(__dirname, 'out'); fs.mkdirSync(OUTDIR, { recursive: true });
const OUT = path.join(OUTDIR, 'subdelay.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sofa-test-'));
process.env.XDG_RUNTIME_DIR = DIR; // (its own mpv socket: see quiet.js)
delete process.env.DISPLAY; delete process.env.WAYLAND_DISPLAY;
const player = require('../../player');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const file = path.join(DIR, 'clip.mkv');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=10:d=60', '-c:v', 'libx264', '-preset', 'ultrafast', file]);
  const kept = { 2: { delay: 1.5, speed: 1 } }; let done;
  const ended = new Promise((r) => { done = r; });
  const ctl = player.play({
    how: { cmd: 'mpv', args: ['--no-config', '--vo=null', '--ao=null'], via: 'path' },
    entries: [0, 1, 2].map((i) => ({ url: file, title: `Episode ${i + 1}`, start: 0 })), kind: 'video', autoplay: true, bindings: {}, seeks: player.SEEK_DEFAULTS,
    subTimingOf: (i) => kept[i] || null, onSubTiming: (i, s) => { kept[i] = s; },
    onFileStart() {}, onFileEnd() {}, onState() {}, onMessage() {}, onPlaying() {}, onExit: done,
  });
  const timer = setTimeout(() => { check('finished in time', false); process.exit(1); }, 45000);
  const delay = () => ctl.ask(['get_property', 'sub-delay']);
  try {
    await wait(3500); check('the first starts unmoved', await delay() === 0);
    ctl.command(['set_property', 'sub-delay', -0.7]); await wait(500);
    check('moving it is told', kept[0]?.delay === -0.7, JSON.stringify(kept));
    ctl.command(['playlist-next']); await wait(2000);
    check('the next starts unmoved', await delay() === 0 && !kept[1], `${await delay()} ${JSON.stringify(kept)}`);
    ctl.command(['playlist-next']); await wait(2000);
    check('one moved before starts where it was', await delay() === 1.5 && kept[2].delay === 1.5, String(await delay()));
    ctl.command(['playlist-play-index', 0]); await wait(2000);
    check('back to the first, as you left it', await delay() === -0.7, String(await delay()));
  } catch (e) { check(`ERR ${e.message}`, false); }
  ctl.command(['quit']); await ended; clearTimeout(timer);
  fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(0);
})();
