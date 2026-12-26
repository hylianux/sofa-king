// The TV wake helper on its own (tv-wake.py; owner, December 26, 2026: "build the helper … this
// helper also needs to work on immutable OSs like steam deck, bazzite"). Plain node + Python 3, a
// PRETEND Sony TV and PRETEND controllers (plain files the helper reads as devices, fed with real
// input_event records and Valve HID reports):
//   node dev/tests/tvwake.js
const path = require('path'); const fs = require('fs'); const http = require('http'); const { spawn } = require('child_process');
const OUTDIR = path.join(__dirname, 'out'); fs.mkdirSync(OUTDIR, { recursive: true });
const OUT = path.join(OUTDIR, 'tvwake.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const DIR = path.join(OUTDIR, 'tvwake'); fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = 'pretend-key-77';
let power = 'standby'; const asked = []; let dark = false; let playingAsked = 0; let noIrcc = false;
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    let m = {}; try { m = JSON.parse(b || '{}'); } catch {}
    res.setHeader('content-type', 'application/json');
    // What's playing (the after-wake check; kept apart from 'asked'): HDMI 3, or Illegal State when dark.
    if (req.url === '/sony/avContent') {
      playingAsked++;
      if (req.headers['x-auth-psk'] !== KEY) { res.writeHead(403); return res.end('{}'); }
      if (power !== 'on') return res.end(JSON.stringify({ error: [40005, 'Display Is Turned off'] }));
      if (dark) return res.end(JSON.stringify({ error: [7, 'Illegal State'] }));
      return res.end(JSON.stringify({ result: [{ uri: 'extInput:hdmi?port=3', source: 'extInput:hdmi', title: 'HDMI 3 (eARC/ARC)' }] }));
    }
    // The remote's WakeUp button (Sony's IRCC), as the real TV takes it; refused when noIrcc.
    if (req.url === '/sony/IRCC') {
      asked.push({ method: 'WakeUp', key: req.headers['x-auth-psk'] });
      if (req.headers['x-auth-psk'] !== KEY || noIrcc) { res.writeHead(noIrcc ? 404 : 403); return res.end(''); }
      if (/AAAAAQAAAAEAAAAuAw==/.test(b)) power = 'on';
      res.setHeader('content-type', 'text/xml'); return res.end('<ok/>');
    }
    asked.push({ method: m.method, key: req.headers['x-auth-psk'] });
    if (req.headers['x-auth-psk'] !== KEY) { res.writeHead(403); return res.end(JSON.stringify({ error: [403, 'Forbidden'] })); }
    if (m.method === 'getPowerStatus') return res.end(JSON.stringify({ result: [{ status: power === 'on' ? 'active' : 'standby' }] }));
    if (m.method === 'setPowerStatus') { power = m.params[0].status ? 'on' : 'standby'; return res.end(JSON.stringify({ result: [] })); }
    res.end('{}');
  });
}).listen(18341, '127.0.0.1');
const conf = path.join(DIR, 'tv-wake.json');
const pad = path.join(DIR, 'pad'); const sc = path.join(DIR, 'steamcontroller'); const deck = path.join(DIR, 'deck'); const sc26 = path.join(DIR, 'steamcontroller2026');
for (const f of [pad, sc, deck, sc26]) fs.writeFileSync(f, '');
// The 2026 Steam Controller's puck (as recorded from the owner's): kind 0x42 in byte 0, a counter in
// byte 1, buttons bytes 2-4, byte 5 touch sensors (0x10, 0x20), triggers 6-9, sticks 10-17, motion 30-53.
const puck = (b2 = 0, b3 = 0, b4 = 0, b5 = 0) => { const b = Buffer.alloc(54); b[0] = 0x42; b[1] = ++seq & 0xff; b[2] = b2; b[3] = b3; b[4] = b4; b[5] = b5; b.writeInt16LE(((seq * 37) % 300) - 150, 10); b.writeInt16LE(((seq * 91) % 2000) - 1000, 30); return b; };
// struct input_event (64-bit): seconds, microseconds, type, code, value.
const ev = (type, code, value) => { const b = Buffer.alloc(24); b.writeBigInt64LE(0n, 0); b.writeBigInt64LE(0n, 8); b.writeUInt16LE(type, 16); b.writeUInt16LE(code, 18); b.writeInt32LE(value, 20); return b; };
// Valve reports: byte 2 the kind, 4-7 a counter, buttons from byte 8.
let seq = 0;
const valve = (kind, buttons, len) => { const b = Buffer.alloc(64); b[0] = 1; b[2] = kind; b[3] = 60; b.writeUInt32LE(++seq * 7919, 4); b.writeUIntLE(buttons, 8, Math.min(len, 6)); return b; };
const feed = (f, buf) => fs.appendFileSync(f, buf);

let py = null;
(async () => {
  py = spawn('python3', ['-I', path.join(__dirname, '..', '..', 'tv-wake.py')], {
    env: { ...process.env, SOFA_TVWAKE_CONFIG: conf, SOFA_TVWAKE_QUIET: '0.5', SOFA_TVWAKE_POLL: '1000', SOFA_TVWAKE_SETTLE: '0.3', SOFA_TVWAKE_CHECK: '2', SOFA_TVWAKE_FILES: `evdev:${pad},valve:1142:${sc},valve:1205:${deck},valve:1304:${sc26}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = ''; py.stdout.on('data', (d) => { said += d; }); py.stderr.on('data', (d) => { said += d; });
  await wait(1500);
  // No TV set up yet: a press asks nobody.
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)])); await wait(1200);
  check('no TV set up: a press asks nobody', asked.length === 0 && /no TV is set up/.test(said), said.trim().split('\n').pop());
  fs.writeFileSync(conf, JSON.stringify({ host: '127.0.0.1:18341', psk: KEY }));
  await wait(700);
  // Steam Controller reports with the counter changing and no button: never a press.
  for (let i = 0; i < 30; i++) { feed(sc, valve(0x01, 0, 3)); await wait(20); }
  feed(sc, valve(0x04, 0xffffff, 3)); // (a battery report: other kind, ignored)
  await wait(1200);
  check('Steam Controller reports with no button pressed (counter changing) wake nothing', asked.length === 0 && power === 'standby', `${asked.length} asked`);
  // A keyboard-ish key on the pad's device: not a gamepad button.
  feed(pad, Buffer.concat([ev(1, 30, 1), ev(0, 0, 0)])); await wait(1000);
  check('a key that isn\'t a gamepad button wakes nothing', asked.length === 0);
  // A pad's A button: the TV is asked, it's in standby, so it's turned on.
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0), ev(1, 0x130, 0), ev(0, 0, 0)])); await wait(1200);
  check('a pad\'s button with the TV in standby: turned on', power === 'on' && asked.map((a) => a.method).join() === 'getPowerStatus,WakeUp' && asked.every((a) => a.key === KEY), asked.map((a) => a.method).join());
  // TV already on: only asked, nothing sent.
  asked.length = 0; await wait(700);
  feed(pad, Buffer.concat([ev(3, 0x11, -1), ev(0, 0, 0)])); await wait(1200);
  check('TV already on: the D-pad only asks, sends nothing', asked.map((a) => a.method).join() === 'getPowerStatus' && power === 'on', asked.map((a) => a.method).join());
  // Steam Controller: a button bit appears → press (TV off again first).
  power = 'standby'; asked.length = 0; await wait(700);
  feed(sc, valve(0x01, 0x000080, 3)); await wait(1200);
  check('a Steam Controller button (raw report): turned on', power === 'on', asked.map((a) => a.method).join());
  // Held: the same bits again aren't a new press.
  power = 'standby'; asked.length = 0; await wait(700);
  for (let i = 0; i < 10; i++) { feed(sc, valve(0x01, 0x000080, 3)); await wait(30); }
  await wait(1000);
  check('a button held down isn\'t pressed again', asked.length === 0, `${asked.length} asked`);
  // Steam Deck's report.
  feed(deck, valve(0x09, 0, 8)); await wait(300);
  feed(deck, valve(0x09, 0x10, 8)); await wait(1200);
  check('a Steam Deck button (raw report): turned on', power === 'on');
  // The 2026 Steam Controller (its puck): idle reports (sticks and motion jittering) and the touch
  // sensors coming and going wake nothing; a button does.
  power = 'standby'; asked.length = 0; await wait(700);
  for (let i = 0; i < 40; i++) { const r = puck(0, 0, 0, i % 3 === 0 ? 0x20 : i % 3 === 1 ? 0x30 : 0x10); r.writeUInt16LE(i % 5 ? 0 : 300 + i, 6); feed(sc26, r); await wait(15); } // (and a finger resting on a trigger)
  await wait(1000);
  check('2026 Steam Controller: lying still or just held (touch sensors) wakes nothing', asked.length === 0 && power === 'standby', `${asked.length} asked`);
  feed(sc26, puck(0x01, 0, 0, 0x30)); await wait(1200);
  check('2026 Steam Controller: A (raw report from its puck) turns the TV on', power === 'on', asked.map((a) => a.method).join());
  feed(sc26, puck(0, 0, 0, 0x30)); await wait(300);
  power = 'standby'; asked.length = 0; await wait(700);
  feed(sc26, puck(0, 0, 0x08, 0)); await wait(1200);
  check('2026 Steam Controller: a bumper turns it on too', power === 'on');
  feed(sc26, puck()); await wait(300);

  // A TV that won't take remote codes: turned on with setPowerStatus instead.
  noIrcc = true; power = 'standby'; asked.length = 0; await wait(700);
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)])); await wait(1500);
  check('a TV that won\'t take the WakeUp button is turned on the other way', power === 'on' && /WakeUp,setPowerStatus$/.test(asked.map((a) => a.method).join()), asked.map((a) => a.method).join());
  noIrcc = false;

  // A burst of presses asks once.
  power = 'standby'; asked.length = 0; await wait(700);
  for (let i = 0; i < 8; i++) { feed(pad, Buffer.concat([ev(1, 0x131, 1), ev(0, 0, 0), ev(1, 0x131, 0), ev(0, 0, 0)])); await wait(15); }
  await wait(1200);
  check('a burst of presses turns the TV on once', asked.filter((a) => a.method === 'WakeUp').length === 1 && asked.filter((a) => a.method === 'getPowerStatus').length <= 2, asked.map((a) => a.method).join());
  // A wrong key: said, nothing turned on, the key never printed.
  power = 'standby'; asked.length = 0;
  fs.writeFileSync(conf, JSON.stringify({ host: '127.0.0.1:18341', psk: 'wrong' })); await wait(700);
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)])); await wait(1200);
  check('a wrong key: nothing turned on, said so', power === 'standby' && /couldn't reach the TV|refused/.test(said));
  check('the key never printed', !said.includes(KEY) && !said.includes('wrong'));
  py.kill();
  fs.writeFileSync(path.join(OUTDIR, 'tvwake-said.txt'), said);

  // The regular check (every 0.5 s here, 30 s really) and the wait before waking a TV that only just
  // went off (2 s here, 15 s really).
  fs.writeFileSync(conf, JSON.stringify({ host: '127.0.0.1:18341', psk: KEY }));
  const offFile = path.join(DIR, 'tv-off.json');
  power = 'on';
  py = spawn('python3', ['-I', path.join(__dirname, '..', '..', 'tv-wake.py')], {
    env: { ...process.env, SOFA_TVWAKE_CONFIG: conf, SOFA_TVWAKE_QUIET: '0.2', SOFA_TVWAKE_POLL: '0.5', SOFA_TVWAKE_SETTLE: '2', SOFA_TVWAKE_CHECK: '2.5', SOFA_TVWAKE_FILES: `evdev:${pad}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said2 = ''; py.stdout.on('data', (d) => { said2 += d; }); py.stderr.on('data', (d) => { said2 += d; });
  await wait(1500);
  asked.length = 0; await wait(1600);
  check('it asks the TV every so often whether it\'s on', asked.filter((a) => a.method === 'getPowerStatus').length >= 2 && !asked.some((a) => a.method === 'WakeUp' || a.method === 'setPowerStatus'));
  // Turned off with its remote, then a button straight away: waits until it's been off 2 s.
  power = 'standby'; await wait(700);
  check('… and notices the TV was turned off with its remote', /the TV is off/.test(said2));
  const t1 = Date.now();
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)])); await wait(900);
  const early = power;
  for (let i = 0; i < 20 && power !== 'on'; i++) await wait(200);
  check('a button just after the TV went off: waits, then turns it on', early === 'standby' && power === 'on' && /waiting \d+ s/.test(said2), `${Date.now() - t1} ms`);
  // Off for a good while: at once.
  power = 'standby'; await wait(2600);
  const t2 = Date.now();
  feed(pad, Buffer.concat([ev(1, 0x131, 1), ev(0, 0, 0)]));
  for (let i = 0; i < 20 && power !== 'on'; i++) await wait(100);
  check('a button when the TV has been off a while: on at once', power === 'on' && Date.now() - t2 < 1200, `${Date.now() - t2} ms`);
  // SOFA King turned it off just now (its note), though the helper saw it off long before: waits.
  power = 'standby'; await wait(2600);
  fs.writeFileSync(offFile, JSON.stringify({ at: Date.now() }));
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)])); await wait(900);
  const early3 = power;
  for (let i = 0; i < 20 && power !== 'on'; i++) await wait(200);
  check('SOFA King turned it off just now: the helper waits too', early3 === 'standby' && power === 'on');
  check('after a wake it checks the TV is showing its input again, and says so', playingAsked > 0 && /after waking, the TV is showing HDMI 3/.test(said2));
  // A wake that leaves the screen dark (on, but never back on an input): said.
  dark = true; power = 'standby'; await wait(2600);
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)]));
  for (let i = 0; i < 30 && !/hasn't shown any input/.test(said2); i++) await wait(200);
  check('a wake where the TV never shows its input: said (its screen may be dark)', power === 'on' && /hasn't shown any input in \d+ s/.test(said2));
  dark = false;
  check('still never printed the key', !said2.includes(KEY));
  py.kill(); server.close();
  fs.appendFileSync(path.join(OUTDIR, 'tvwake-said.txt'), '\n--- second helper ---\n' + said2);
  process.exit(0);
})().catch((e) => { check('ran to the end', false, e.stack); if (py) py.kill(); process.exit(1); });
