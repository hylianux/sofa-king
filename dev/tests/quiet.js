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
