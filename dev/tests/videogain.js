// Videos with ReplayGain tags (plain node, real mpv, no window and no sound: mpv writes what it
// would have played to a file, and ffmpeg says how loud that is). A clip tagged 9 dB too loud plays
// 9 dB quieter, as MKV and as MP4; one without tags plays as it is; live TV is left alone.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const OUTDIR = path.join(__dirname, 'out'); fs.mkdirSync(OUTDIR, { recursive: true });
const OUT = path.join(OUTDIR, 'videogain.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sofa-test-'));
process.env.XDG_RUNTIME_DIR = DIR; // (its own mpv socket: see quiet.js)
delete process.env.DISPLAY; delete process.env.WAYLAND_DISPLAY;
const player = require('../../player');

const clip = (name, tags) => {
  const file = path.join(DIR, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=10:d=2', '-f', 'lavfi', '-i', 'sine=f=440:d=2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', ...(name.endsWith('.mp4') ? ['-movflags', 'use_metadata_tags'] : []),
    ...(tags ? ['-metadata', 'replaygain_track_gain=-9.00 dB', '-metadata', 'replaygain_track_peak=0.5'] : []), file]);
  return file;
};
const loudness = (file, kind) => new Promise((resolve) => {
  const wav = path.join(DIR, 'heard.wav'); fs.rmSync(wav, { force: true });
  const timer = setTimeout(() => { ctl.stop?.(); resolve(null); }, 20000);
  const ctl = player.play({
    how: { cmd: 'mpv', args: ['--no-config', '--vo=null', '--ao=pcm', `--ao-pcm-file=${wav}`], via: 'path' },
    entries: [{ url: file, title: 'clip', start: 0 }], kind, autoplay: true, bindings: {}, seeks: player.SEEK_DEFAULTS,
    onFileStart() {}, onFileEnd() {}, onState() {}, onMessage() {}, onPlaying() {},
    onExit() {
      clearTimeout(timer);
      const said = spawnSync('ffmpeg', ['-hide_banner', '-i', wav, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      const m = /mean_volume: (-?[\d.]+) dB/.exec(said); resolve(m ? Number(m[1]) : null);
    },
  });
});
(async () => {
  try {
    const plain = await loudness(clip('plain.mkv', false), 'video');
    const near = (v, want) => v != null && plain != null && Math.abs(v - plain - want) < 0.5;
    check('a clip without tags plays', plain != null, `${plain} dB`);
    const mkv = clip('loud.mkv', true);
    const a = await loudness(mkv, 'video'); check('a tagged MKV plays 9 dB quieter', near(a, -9), `${a} dB`);
    const b = await loudness(clip('loud.mp4', true), 'video'); check('a tagged MP4 too', near(b, -9), `${b} dB`);
    const c = await loudness(mkv, 'live'); check('live TV is left alone', near(c, 0), `${c} dB`);
  } catch (e) { check('ERR ' + e.message, false); }
  fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(0);
})();
