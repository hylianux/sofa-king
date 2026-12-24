require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Pops when a sound starts late (owner, December 23, 2026: the Christmas sounds still pop, on
// several devices). The page plays a sound, then moves the highlight and scrolls in the same step,
// so the sound reaches the speakers' clock a few milliseconds after the time it was given. Each
// sound is recorded offline started on time and started late (by 3, 8 and 20 ms), and the start of
// the wave is checked for a jump: a sound that fades in has none.
//   dev/tests/run.sh soundlate [--mood=christmas] [--instrument=bell]
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const MOOD = (process.argv.find((x) => x.startsWith('--mood=')) || '--mood=christmas').slice(7);
const INSTRUMENT = (process.argv.find((x) => x.startsWith('--instrument=')) || '--instrument=').slice(13);
const NAME = INSTRUMENT ? `${MOOD}-${INSTRUMENT}` : MOOD;
const UD = path.join(__dirname, 'out', 'userdata-soundlate');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, look: { theme: MOOD, custom: null } }));
require(path.join(__dirname, '..', '..', 'main.js'));
const OUT = path.join(__dirname, 'out', `soundlate-${NAME}.txt`); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const say = (...a) => { log.push(a.join(' ')); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

app.whenReady().then(async () => {
  try {
    await new Promise((r) => setTimeout(r, 5000));
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    if (INSTRUMENT) {
      await wc.executeJavaScript(`setPart({ instrument: '${INSTRUMENT}' }); 0`);
      for (let i = 0; i < 40 && (await wc.executeJavaScript('tvSoundInfo().baked.length')) < 8; i++) await new Promise((r) => setTimeout(r, 250));
    }
    say('sound set:', JSON.stringify(await wc.executeJavaScript('tvSoundInfo()')));
    // How loud the sound's first millisecond is, against its loudest millisecond: a sound that
    // fades in starts quiet; one that starts at full volume clicks.
    const firstMs = (name, late) => wc.executeJavaScript(`tvSoundRender([[${JSON.stringify(name)}, 0.1, ${late}]], 0.8).then((b) => {
      const x = b.getChannelData(0); const W = Math.round(b.sampleRate / 1000);
      let first = 0; while (first < x.length && Math.abs(x[first]) < 1e-5) first++;
      const rms = (from) => { let s = 0; for (let i = from; i < from + W && i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / W); };
      let loudest = 0; for (let i = first; i < x.length - W; i += W / 2) loudest = Math.max(loudest, rms(i));
      return { ratio: rms(first) / Math.max(loudest, 1e-9), first: first / b.sampleRate };
    })`);
    for (const name of ['move', 'select', 'back', 'edge', 'open', 'close', 'type', 'screen']) {
      const rows = [];
      let worst = 0;
      for (const late of [0, 0.004, 0.008, 0.02, 0.05]) {
        const r = await firstMs(name, late);
        rows.push(`${late ? `${late * 1000} ms late` : 'on time'} ${(r.ratio * 100).toFixed(0)}%`);
        worst = Math.max(worst, r.ratio);
      }
      // However late, the first millisecond stays well under the loudest.
      check(`${name}: fades in, even when it starts late`, worst < 0.35, rows.join(', '));
    }
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
