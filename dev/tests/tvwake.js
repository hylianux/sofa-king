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
let power = 'standby'; const asked = [];
const server = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    const m = JSON.parse(b || '{}'); asked.push({ method: m.method, key: req.headers['x-auth-psk'] });
    res.setHeader('content-type', 'application/json');
    if (req.headers['x-auth-psk'] !== KEY) { res.writeHead(403); return res.end(JSON.stringify({ error: [403, 'Forbidden'] })); }
    if (m.method === 'getPowerStatus') return res.end(JSON.stringify({ result: [{ status: power === 'on' ? 'active' : 'standby' }] }));
    if (m.method === 'setPowerStatus') { power = m.params[0].status ? 'on' : 'standby'; return res.end(JSON.stringify({ result: [] })); }
    res.end('{}');
  });
}).listen(18341, '127.0.0.1');
const conf = path.join(DIR, 'tv-wake.json');
const pad = path.join(DIR, 'pad'); const sc = path.join(DIR, 'steamcontroller'); const deck = path.join(DIR, 'deck');
for (const f of [pad, sc, deck]) fs.writeFileSync(f, '');
// struct input_event (64-bit): seconds, microseconds, type, code, value.
const ev = (type, code, value) => { const b = Buffer.alloc(24); b.writeBigInt64LE(0n, 0); b.writeBigInt64LE(0n, 8); b.writeUInt16LE(type, 16); b.writeUInt16LE(code, 18); b.writeInt32LE(value, 20); return b; };
// Valve reports: byte 2 the kind, 4-7 a counter, buttons from byte 8.
let seq = 0;
const valve = (kind, buttons, len) => { const b = Buffer.alloc(64); b[0] = 1; b[2] = kind; b[3] = 60; b.writeUInt32LE(++seq * 7919, 4); b.writeUIntLE(buttons, 8, Math.min(len, 6)); return b; };
const feed = (f, buf) => fs.appendFileSync(f, buf);

let py = null;
(async () => {
  py = spawn('python3', ['-I', path.join(__dirname, '..', '..', 'tv-wake.py')], {
    env: { ...process.env, SOFA_TVWAKE_CONFIG: conf, SOFA_TVWAKE_QUIET: '0.5', SOFA_TVWAKE_FILES: `evdev:${pad},valve:1142:${sc},valve:1205:${deck}` },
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
  check('a pad\'s button with the TV in standby: turned on', power === 'on' && asked.map((a) => a.method).join() === 'getPowerStatus,setPowerStatus' && asked.every((a) => a.key === KEY), asked.map((a) => a.method).join());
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
  // A burst of presses asks once.
  power = 'standby'; asked.length = 0; await wait(700);
  for (let i = 0; i < 8; i++) { feed(pad, Buffer.concat([ev(1, 0x131, 1), ev(0, 0, 0), ev(1, 0x131, 0), ev(0, 0, 0)])); await wait(15); }
  await wait(1200);
  check('a burst of presses asks the TV once', asked.filter((a) => a.method === 'getPowerStatus').length === 1, asked.map((a) => a.method).join());
  // A wrong key: said, nothing turned on, the key never printed.
  power = 'standby'; asked.length = 0;
  fs.writeFileSync(conf, JSON.stringify({ host: '127.0.0.1:18341', psk: 'wrong' })); await wait(700);
  feed(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0)])); await wait(1200);
  check('a wrong key: nothing turned on, said so', power === 'standby' && /couldn't reach the TV|refused/.test(said));
  check('the key never printed', !said.includes(KEY) && !said.includes('wrong'));
  py.kill(); server.close();
  fs.writeFileSync(path.join(OUTDIR, 'tvwake-said.txt'), said);
  process.exit(0);
})().catch((e) => { check('ran to the end', false, e.stack); if (py) py.kill(); process.exit(1); });
