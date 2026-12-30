// A channel tuned in to again that doesn't open must be noticed (owner, December 30, 2026: from the
// middle of a Daria episode to the next channel's music video). A pretend mpv says exactly what the
// owner's did: the channel ends, the next one starts for a blink, the first starts again and fails.
// Unnoticed, mpv carries on to the next channel. Plain node, a couple of seconds.
const fs = require('fs'); const path = require('path'); const os = require('os'); const net = require('net');
if (process.argv[2] === 'pretend-mpv') {
  const at = process.argv.find((a) => a.startsWith('--input-ipc-server='));
  if (!at) process.exit(0); // (asked which options it has)
  net.createServer((s) => {
    const say = (o) => s.write(JSON.stringify(o) + '\n');
    say({ event: 'property-change', id: 4, name: 'playlist-pos', data: 0 }); say({ event: 'start-file' }); say({ event: 'file-loaded' });
    setTimeout(() => { say({ event: 'end-file', reason: 'eof' }); }, 300);
    let back = 0;
    s.on('data', (d) => {
      if (/"quit"/.test(d)) process.exit(0);
      if (!/playlist-play-index/.test(d)) return;
      back += 1;
      if (back === 1) for (const o of [{ event: 'start-file' }, { event: 'end-file', reason: 'stop' }, { event: 'start-file' }, { event: 'end-file', reason: 'error', file_error: 'unrecognized file format' }]) say(o);
      else { say({ event: 'start-file' }); say({ event: 'file-loaded' }); }
    });
    s.on('error', () => {});
  }).listen(at.split('=')[1]);
} else {
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  const OUT = path.join(__dirname, 'out', 'liveagain.txt'); const results = [];
  const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
  const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sofa-test-')); process.env.XDG_RUNTIME_DIR = DIR;
  const player = require('../../player');
  const ends = []; let playing = 0;
  const ctl = player.play({
    how: { cmd: process.execPath, args: [__filename, 'pretend-mpv'], via: 'path' }, entries: [{ url: 'a', title: 'Daria' }, { url: 'b', title: 'Next channel' }], kind: 'live', autoplay: true, bindings: {}, seeks: player.SEEK_DEFAULTS,
    onFileStart() {}, onState() {}, onMessage() {}, onExit() {}, onPlaying: () => { playing += 1; },
    onFileEnd: (i, why) => { ends.push(`${i} ${why}`); if (why === 'eof' || why === 'error') ctl.command(['playlist-play-index', '0']); },
  });
  setTimeout(() => {
    check('the channel that didn\'t open is noticed, and tried again', ends.includes('0 eof') && ends.includes('0 error'), ends.join(', '));
    check('...and it plays', playing === 2, String(playing));
    ctl.command(['quit']);
    setTimeout(() => { fs.rmSync(DIR, { recursive: true, force: true }); process.exit(0); }, 300);
  }, 2500);
}
