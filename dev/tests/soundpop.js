require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Pops while scrolling: records a run of "move" sounds (as when you scroll along a row, slow and
// fast) for a mood's sound pack, offline, and looks for clicks in the wave: a sudden jump between
// two samples far bigger than the sound around it. Writes WAVs to listen to.
//   electron dev/tests/soundpop.js [--mood=christmas]
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const MOOD = (process.argv.find((x) => x.startsWith('--mood=')) || '--mood=christmas').slice(7);
const UD = path.join(__dirname, 'out', 'userdata-soundpop');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, look: { theme: MOOD, custom: null } }));
require(path.join(__dirname, '..', '..', 'main.js'));
const OUT = path.join(__dirname, 'out', `soundpop-${MOOD}.txt`); const log = [];
const say = (...a) => { log.push(a.join(' ')); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const wav = (file, ch, rate) => {
  const n = ch[0].length; const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(ch[c][i] * 32767))), 44 + i * 4 + c * 2);
  fs.writeFileSync(file, b);
};
app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 5000));
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  say('sound set:', JSON.stringify(await wc.executeJavaScript('tvSoundInfo()')));
  for (const [name, gap] of [['slow', 0.25], ['scroll', 0.12], ['held', 0.06]]) {
    const steps = Array.from({ length: 12 }, (_, i) => ['move', 0.1 + i * gap]);
    const r = await wc.executeJavaScript(`tvSoundRender(${JSON.stringify(steps)}, ${0.6 + 12 * gap + 1.5}).then((b) => ({ rate: b.sampleRate, ch: [Array.from(b.getChannelData(0)), Array.from(b.getChannelData(1))] }))`);
    wav(path.join(__dirname, 'out', `soundpop-${MOOD}-${name}.wav`), r.ch, r.rate);
    // Clicks: a jump between neighbouring samples many times the typical jump nearby.
    const x = r.ch[0]; let peak = 0; const jumps = [];
    for (let i = 1; i < x.length; i++) { peak = Math.max(peak, Math.abs(x[i])); jumps.push(Math.abs(x[i] - x[i - 1])); }
    const W = 441; const clicks = [];
    for (let i = W; i < jumps.length - W; i++) {
      let sum = 0; for (let k = i - W; k < i + W; k += 7) sum += jumps[k];
      const typical = sum / ((2 * W) / 7);
      if (jumps[i] > 0.02 && jumps[i] > typical * 8) { clicks.push(`${(i / r.rate).toFixed(3)}s (jump ${jumps[i].toFixed(3)}, typical ${typical.toFixed(4)})`); i += W; }
    }
    say(`${name} (a move every ${gap * 1000} ms): peak ${peak.toFixed(3)}, clicks: ${clicks.length ? clicks.slice(0, 6).join('; ') : 'none'}`);
  }
  app.exit(0);
});
