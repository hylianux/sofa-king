// Tests run out of sight (required by every test, first thing): unless SOFA_TEST_SCREEN=1, a test
// started anywhere starts itself again on a hidden screen (xvfb-run), with your desktop's Wayland
// address and the Claude app's Electron settings taken away, so neither the app nor mpv can open
// a window on your real screen. (Electron picks its screen before any of this runs, so it has to
// be a fresh start, not a change made here.)
if (process.env.SOFA_TEST_SCREEN !== '1' && process.env.SOFA_TEST_HIDDEN !== '1') {
  const { spawnSync } = require('child_process');
  const env = { ...process.env, SOFA_TEST_HIDDEN: '1', XDG_SESSION_TYPE: 'x11' };
  for (const k of ['WAYLAND_DISPLAY', 'CHROME_DESKTOP', 'ELECTRON_PA_APP_NAME', 'DISPLAY']) delete env[k];
  const r = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1920x1080x24', process.execPath, ...process.argv.slice(1)], { env, stdio: 'inherit' });
  if (r.error) { console.error('Tests need xvfb-run (the xorg-server-xvfb package) to run out of sight; SOFA_TEST_SCREEN=1 to run on your screen.'); process.exit(1); }
  process.exit(r.status == null ? 1 : r.status);
}
if (process.env.SOFA_TEST_HIDDEN === '1') delete process.env.WAYLAND_DISPLAY; // (mpv too)

// Tests make no sound (required by every test, first thing): the app's pages are muted (button
// sounds, trailers, websites) and mpv plays to nowhere (it still plays in real time, so
// positions, resume points and scrobble timings behave as usual). mpv reads its settings from
// out/mpv-quiet instead of your own ~/.config/mpv, so your mpv settings don't change test
// results either. SOFA_TEST_SOUND=1 to hear everything.
const path = require('path'); const fs = require('fs');
if (process.env.SOFA_TEST_SOUND !== '1') {
  require('electron').app.commandLine.appendSwitch('mute-audio');
  require('electron').app.commandLine.appendSwitch('disable-audio-output'); // (no sound stream at all, not just a silent one)
  const dir = path.join(__dirname, 'out', 'mpv-quiet');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'mpv.conf'), 'ao=null\n');
  process.env.MPV_HOME = dir;
}

// Tests keep mpv's files to themselves (owner, December 20, 2026: a test closed the mpv they were
// watching). mpv's control file, socket, log and covers go in out/runtime instead of the shared
// folder your own SOFA King uses, and killMpv() closes only an mpv started from there. (A short
// folder of its own for each run, in the temp folder: mpv's socket can't have a long path.)
const runtime = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sofa-test-'));
process.env.XDG_RUNTIME_DIR = runtime;
process.on('exit', () => { try { fs.rmSync(runtime, { recursive: true, force: true }); } catch { /* fine */ } });
// Tests don't listen to your real controllers: only to pretend ones (pads.js) a test makes here.
process.env.SOFA_PADS_DIR = path.join(runtime, 'pads');
const MPV_MARK = path.join(runtime, 'tv-overlay-input.conf').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
module.exports.killMpv = () => { try { require('child_process').execFileSync('pkill', ['-f', MPV_MARK]); } catch { /* none running */ } };
