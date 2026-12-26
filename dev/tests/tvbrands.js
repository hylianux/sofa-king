'use strict';
// Other TV brands (tvbrands.js, through tvpower.js) and the wake helper's ways of turning them on,
// against pretend TVs that answer as each brand's published protocol says: LG (webOS WebSocket,
// pairing prompt, getPowerState, turnOff), Samsung (api/v2 and the remote-control WebSocket with a
// token), Roku (ECP), Vizio (SmartCast over https with a PIN), and a Wake-on-LAN listener.
// Plain node + Python:  node dev/tests/tvbrands.js
// (No real TV of these brands was available: this checks SOFA King says what the protocols expect.)

const http = require('http');
const https = require('https');
const dgram = require('dgram');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const lines = [];
let failed = 0;
const check = (name, ok, extra = '') => { lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : extra ? ` — ${extra}` : ''}`); if (!ok) failed++; console.log(lines[lines.length - 1]); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const P = { lgWs: 18361, lgWss: 18362, samsungHttp: 18363, samsungWss: 18364, samsungWs: 18363, roku: 18365, vizio: 18366, wol: 18367 };
process.env.SOFA_TV_PORTS = JSON.stringify({ lgWs: P.lgWs, lgWss: P.lgWss, samsungHttp: P.samsungHttp, samsungWss: P.samsungWss, samsungWs: P.samsungWs, roku: P.roku, vizio: [P.vizio] });
process.env.SOFA_WOL_TARGET = `127.0.0.1:${P.wol}`;
process.env.SOFA_TV_PAIR_MS = '3000';
process.env.SOFA_TV_SAMSUNG_GAP_MS = '300';
const MAC = 'a4:5e:60:12:34:56';

// ---- a tiny WebSocket server side (server frames unmasked)
function wsAccept(req, sock) {
  const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let buf = Buffer.alloc(0);
  const handlers = [];
  sock.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      let len = buf[1] & 0x7f; let at = 2;
      if (len === 126) { len = buf.readUInt16BE(2); at = 4; }
      const mask = buf.subarray(at, at + 4); at += 4;
      if (buf.length < at + len) return;
      const data = Buffer.from(buf.subarray(at, at + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      const op = buf[0] & 0x0f;
      buf = buf.subarray(at + len);
      if (op === 8) { sock.end(); return; }
      if (op === 1) for (const h of handlers) h(JSON.parse(data.toString()));
    }
  });
  sock.on('error', () => {});
  return {
    send(obj) {
      const p = Buffer.from(JSON.stringify(obj));
      const head = p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, p.length >> 8, p.length & 0xff]);
      if (!sock.destroyed) sock.write(Buffer.concat([head, p]));
    },
    on: (h) => handlers.push(h),
  };
}

// ---- the pretend TVs
const lg = { power: 'Active', key: 'lg-client-key-123', asked: [], allow: true, registered: [] };
const lgServer = http.createServer((q, r) => { r.writeHead(404); r.end(); });
lgServer.on('upgrade', (req, sock) => {
  const ws = wsAccept(req, sock);
  ws.on((m) => {
    if (m.type === 'register') {
      lg.registered.push(m.payload);
      const signedOk = m.payload.manifest && m.payload.manifest.signed && m.payload.manifest.signatures && m.payload.manifest.signatures[0].signature.length > 300;
      if (m.payload['client-key'] === lg.key) return ws.send({ type: 'registered', id: m.id, payload: { 'client-key': lg.key } });
      if (m.payload['client-key']) return ws.send({ type: 'error', id: m.id, error: '401 insufficient permissions' });
      ws.send({ type: 'response', id: m.id, payload: { pairingType: 'PROMPT', returnValue: true } });
      setTimeout(() => ws.send(lg.allow && signedOk ? { type: 'registered', id: m.id, payload: { 'client-key': lg.key } } : { type: 'error', id: m.id, error: 'cancelled' }), 300);
      return;
    }
    lg.asked.push(m.uri);
    if (m.uri === 'ssap://com.webos.service.tvpower/power/getPowerState') return ws.send({ type: 'response', id: m.id, payload: { returnValue: true, state: lg.power } });
    if (m.uri === 'ssap://system/turnOff') { lg.power = 'Suspend'; return ws.send({ type: 'response', id: m.id, payload: { returnValue: true } }); }
    ws.send({ type: 'error', id: m.id, error: '404 no such service' });
  });
});

const sam = { power: 'on', token: '87654321', urls: [], keys: [] };
const samServer = http.createServer((q, r) => {
  if (q.url === '/api/v2/') { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ device: { PowerState: sam.power, wifiMac: MAC.toUpperCase(), name: 'Samsung Q80' }, type: 'Samsung SmartTV' })); }
  r.writeHead(404); r.end();
});
samServer.on('upgrade', (req, sock) => {
  sam.urls.push(req.url);
  const ws = wsAccept(req, sock);
  const t = new URL(req.url, 'http://x').searchParams.get('token');
  setTimeout(() => ws.send({ event: 'ms.channel.connect', data: t === sam.token || !t ? { token: sam.token, clients: [] } : {} }), 100);
  ws.on((m) => { if (m.method === 'ms.remote.control') { sam.keys.push(m.params.DataOfCmd); if (m.params.DataOfCmd === 'KEY_POWER') sam.power = sam.power === 'on' ? 'standby' : 'on'; } });
});

const roku = { mode: 'PowerOn', keys: [], refuse: false };
const rokuServer = http.createServer((q, r) => {
  if (roku.refuse) { r.writeHead(403); return r.end('ECP command not allowed'); }
  if (q.method === 'GET' && q.url === '/query/device-info') return r.end(`<?xml version="1.0" encoding="UTF-8" ?>\n<device-info>\n<model-name>TCL Roku TV</model-name>\n<wifi-mac>${MAC}</wifi-mac>\n<power-mode>${roku.mode}</power-mode>\n</device-info>\n`);
  const k = q.method === 'POST' && q.url.match(/^\/keypress\/(\w+)$/);
  if (k) { roku.keys.push(k[1]); if (k[1] === 'PowerOn') roku.mode = 'PowerOn'; if (k[1] === 'PowerOff') roku.mode = 'DisplayOff'; return r.end(); }
  r.writeHead(404); r.end();
});

// Vizio needs https: a throwaway certificate.
const certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sofa-vizio-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=vizio', '-days', '1', '-keyout', path.join(certDir, 'k.pem'), '-out', path.join(certDir, 'c.pem')], { stdio: 'ignore' });
const viz = { power: 1, pin: '4321', token: 'Zviz123', asked: [] };
const vizServer = https.createServer({ key: fs.readFileSync(path.join(certDir, 'k.pem')), cert: fs.readFileSync(path.join(certDir, 'c.pem')) }, (q, r) => {
  let b = '';
  q.on('data', (c) => { b += c; });
  q.on('end', () => {
    const body = b ? JSON.parse(b) : {};
    viz.asked.push({ method: q.method, url: q.url, auth: q.headers.auth || '' });
    const ok = (item) => r.end(JSON.stringify({ STATUS: { RESULT: 'SUCCESS', DETAIL: 'Success' }, ...item }));
    if (q.url === '/pairing/start') return ok({ ITEM: { PAIRING_REQ_TOKEN: 777, CHALLENGE_TYPE: 1 } });
    if (q.url === '/pairing/pair') return body.RESPONSE_VALUE === viz.pin && body.PAIRING_REQ_TOKEN === 777 ? ok({ ITEM: { AUTH_TOKEN: viz.token } }) : r.end(JSON.stringify({ STATUS: { RESULT: 'INVALID_PIN' } }));
    if (q.headers.auth !== viz.token) return r.end(JSON.stringify({ STATUS: { RESULT: 'REQUIRES_PAIRING' } }));
    if (q.url === '/state/device/power_mode') return ok({ ITEMS: [{ VALUE: viz.power }] });
    if (q.url === '/key_command/') { viz.power = body.KEYLIST[0].CODE; return ok({}); }
    r.writeHead(404); r.end();
  });
});

const wol = [];
const wolSock = dgram.createSocket('udp4');
wolSock.on('message', (m) => wol.push(m));

const logLines = [];
const log = { info: (s) => logLines.push(s), warn: (s) => logLines.push(s), debug: (s) => logLines.push(s) };
const learned = [];
const { createTvPower } = require(path.join(ROOT, 'tvpower'));
const brands = require(path.join(ROOT, 'tvbrands'));
const tvp = createTvPower({ log, onLearn: (p) => learned.push(p) });
const goodPacket = (m) => m.length === 102 && m.subarray(0, 6).equals(Buffer.alloc(6, 0xff)) && m.subarray(6, 12).toString('hex') === MAC.replace(/:/g, '') && m.subarray(96).toString('hex') === MAC.replace(/:/g, '');

async function main() {
  await Promise.all([
    new Promise((r) => lgServer.listen(P.lgWs, '127.0.0.1', r)), new Promise((r) => samServer.listen(P.samsungHttp, '127.0.0.1', r)),
    new Promise((r) => rokuServer.listen(P.roku, '127.0.0.1', r)), new Promise((r) => vizServer.listen(P.vizio, '127.0.0.1', r)),
    new Promise((r) => wolSock.bind(P.wol, '127.0.0.1', r)),
  ]);

  // ---- LG
  let tv = { brand: 'lg', host: '127.0.0.1' };
  check('LG: off and status need pairing first; on needs its network address', brands.missing(tv, 'off') === 'no-pair' && brands.missing({ ...tv, key: 'k' }, 'on') === 'no-mac');
  const p = await tvp.pair(tv);
  check('LG: pairing (no secure port, so the plain one; signed registration, the prompt, then the key)', p.key === lg.key && lg.registered[0].pairingType === 'PROMPT' && !lg.registered[0]['client-key'] && lg.registered[0].manifest.signed.appId === 'com.lge.test', JSON.stringify(p));
  tv = { ...tv, key: p.key };
  check('LG: status on', await tvp.status(tv) === 'on');
  await tvp.off(tv);
  check('LG: off sends ssap://system/turnOff with the saved key', lg.asked.includes('ssap://system/turnOff') && lg.registered.slice(1).every((r) => r['client-key'] === lg.key) && lg.power === 'Suspend');
  check('LG: Suspend counts as off', await tvp.status(tv) === 'standby');
  lg.power = 'Active'; lg.allow = false;
  let e = await tvp.pair({ brand: 'lg', host: '127.0.0.1' }).catch((x) => x);
  check('LG: turned down on the TV → refused (tried signed then unsigned)', e.code === 'refused' && lg.registered.slice(-1)[0].manifest.signed === undefined, e.code);
  lg.allow = true;
  e = await tvp.status({ ...tv, key: 'wrong' }).catch((x) => x);
  check('LG: an old key → refused', e.code === 'refused', e.code);
  wol.length = 0;
  const r1 = await tvp.wake({ ...tv, mac: MAC });
  check('LG: on while it\'s on → already on, nothing sent', r1.already && wol.length === 0);
  lg.power = 'Suspend';
  await tvp.wake({ ...tv, mac: MAC }); await wait(200);
  check('LG: on from off → the Wake-on-LAN packet (6×ff, the MAC 16 times)', wol.length >= 1 && goodPacket(wol[0]), wol.length ? wol[0].toString('hex').slice(0, 40) : 'none');
  lgServer.close();
  check('LG: switched right off (nothing answers) counts as off', await tvp.status(tv) === 'standby');

  // ---- Samsung
  tv = { brand: 'samsung', host: '127.0.0.1' };
  learned.length = 0;
  check('Samsung: status from api/v2 (no pairing needed), and its network address learned', await tvp.status(tv) === 'on' && (await wait(100), learned.some((l) => l.mac === MAC)), JSON.stringify(learned));
  const sp = await tvp.pair(tv);
  check('Samsung: pairing gives the token; SOFA King named in the address', sp.token === sam.token && /name=U09GQSBLaW5n/.test(sam.urls[0]), JSON.stringify(sp));
  tv = { ...tv, token: sp.token, mac: MAC };
  await tvp.off(tv);
  check('Samsung: off presses KEY_POWER with the token', sam.keys.join() === 'KEY_POWER' && sam.urls.slice(-1)[0].includes(`token=${sam.token}`) && sam.power === 'standby');
  await tvp.off(tv);
  check('Samsung: off when already off sends nothing (its power key would turn it on)', sam.keys.length === 1);
  wol.length = 0;
  await tvp.wake(tv); await wait(800);
  check('Samsung: on → Wake-on-LAN, then the power key while it says standby', goodPacket(wol[0] || Buffer.alloc(0)) && sam.keys.join() === 'KEY_POWER,KEY_POWER' && sam.power === 'on', sam.keys.join());

  // ---- Roku
  tv = { brand: 'roku', host: '127.0.0.1' };
  check('Roku: needs only the address', !brands.missing(tv, 'on') && !brands.missing(tv, 'off'));
  check('Roku: status PowerOn → on', await tvp.status(tv) === 'on');
  await tvp.off(tv);
  check('Roku: off → keypress/PowerOff; DisplayOff counts as off', roku.keys.join() === 'PowerOff' && await tvp.status(tv) === 'standby');
  await tvp.wake(tv);
  check('Roku: on → keypress/PowerOn', roku.keys.join() === 'PowerOff,PowerOn' && roku.mode === 'PowerOn');
  roku.refuse = true;
  e = await tvp.status(tv).catch((x) => x);
  check('Roku: Control by mobile apps off (403) → refused', e.code === 'refused', e.code);
  roku.refuse = false;

  // ---- Vizio
  tv = { brand: 'vizio', host: '127.0.0.1' };
  check('Vizio: needs pairing for everything', brands.missing(tv, 'on') === 'no-pair');
  const vs = await tvp.pair(tv);
  e = await tvp.pair(tv, '0000', vs.pending).catch((x) => x);
  check('Vizio: a wrong PIN → refused', e.code === 'refused', e.code);
  const vp = await tvp.pair(tv, viz.pin, vs.pending);
  check('Vizio: pairing (start shows a PIN, then the PIN gives a token)', vs.pending && vp.token === viz.token && vp.port === P.vizio, JSON.stringify(vp));
  tv = { ...tv, token: vp.token };
  check('Vizio: status (https, its own certificate accepted, AUTH header)', await tvp.status(tv) === 'on' && viz.asked.slice(-1)[0].auth === viz.token);
  await tvp.off(tv);
  check('Vizio: off → key_command power off', viz.power === 0 && await tvp.status(tv) === 'standby');
  await tvp.wake(tv);
  check('Vizio: on → key_command power on', viz.power === 1);

  // ---- Plain Wake-on-LAN
  tv = { brand: 'wol', host: '', mac: 'A4-5E-60-12-34-56' };
  check('Other TV: can turn on (with a MAC), never off', !brands.missing(tv, 'on') && brands.missing(tv, 'off') === 'cannot' && brands.missing({ brand: 'wol' }, 'on') === 'no-mac');
  wol.length = 0;
  const wr = await tvp.wake(tv); await wait(200);
  check('Other TV: on just sends the packet (it can\'t be asked first)', wr.blind && goodPacket(wol[0] || Buffer.alloc(0)));
  check('nothing secret in the log (keys and tokens)', !logLines.some((l) => l.includes(lg.key) || l.includes(sam.token) || l.includes(viz.token)), logLines.find((l) => l.includes(lg.key) || l.includes(sam.token) || l.includes(viz.token)));

  // ---- The wake helper
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sofa-tvbrands-'));
  const pad = path.join(dir, 'pad');
  fs.writeFileSync(pad, '');
  const conf = path.join(dir, 'tv-wake.json');
  const ev = (type, code, value) => { const b = Buffer.alloc(24); b.writeBigInt64LE(0n, 0); b.writeBigInt64LE(0n, 8); b.writeUInt16LE(type, 16); b.writeUInt16LE(code, 18); b.writeInt32LE(value, 20); return b; };
  const press = () => fs.appendFileSync(pad, Buffer.concat([ev(1, 0x130, 1), ev(0, 0, 0), ev(1, 0x130, 0), ev(0, 0, 0)]));
  const out = [];
  const helper = spawn('python3', ['-I', path.join(ROOT, 'tv-wake.py')], {
    env: { ...process.env, SOFA_TVWAKE_CONFIG: conf, SOFA_TVWAKE_FILES: `evdev:${pad}`, SOFA_TVWAKE_QUIET: '0.5', SOFA_TVWAKE_POLL: '1000', SOFA_TVWAKE_CHECK: '2' },
  });
  helper.stdout.on('data', (d) => out.push(d.toString()));
  helper.stderr.on('data', (d) => out.push(d.toString()));
  const setTv = (t) => fs.writeFileSync(conf, JSON.stringify(t));
  try {
    await wait(800);
    setTv({ brand: 'roku', host: '127.0.0.1' });
    roku.mode = 'DisplayOff'; roku.keys.length = 0;
    press(); await wait(1500);
    check('helper, Roku: a press with it off → keypress/PowerOn, said in its log', roku.keys.join() === 'PowerOn' && /turned it on \(pressed PowerOn\)/.test(out.join('')), roku.keys.join() + ' | ' + out.join('').slice(-200));
    roku.keys.length = 0;
    press(); await wait(1000);
    check('helper, Roku: a press with it on → nothing', roku.keys.length === 0);

    setTv({ brand: 'vizio', host: '127.0.0.1', token: viz.token });
    viz.power = 0; await wait(700);
    press(); await wait(1500);
    check('helper, Vizio: a press with it off → key_command power on (its token)', viz.power === 1);

    setTv({ brand: 'samsung', host: '127.0.0.1', mac: MAC, token: sam.token });
    sam.power = 'standby'; wol.length = 0; await wait(700);
    press(); await wait(1200);
    check('helper, Samsung: a press with it in standby → the Wake-on-LAN packet', wol.length >= 1 && goodPacket(wol[0]));

    setTv({ brand: 'lg', host: '127.0.0.1', mac: MAC });
    wol.length = 0; await wait(2500); // (after the Samsung's 2 s after-wake check)
    press(); await wait(1000);
    check('helper, LG: a press → the packet (LG can\'t be asked here, so it\'s just sent)', wol.length >= 1 && goodPacket(wol[0]) && /sent the TV the wake-up packet/.test(out.join('')));
    const said = (out.join('').match(/wake-up packet/g) || []).length;
    wol.length = 0; await wait(700);
    press(); await wait(1000);
    check('helper, LG: sent again on the next press, quietly', wol.length >= 1 && (out.join('').match(/wake-up packet/g) || []).length === said);

    setTv({ brand: 'wol', mac: '' });
    wol.length = 0; await wait(700);
    press(); await wait(1000);
    check('helper: an Other TV with no network address → nothing sent, said', wol.length === 0 && /no TV is set up/.test(out.join('')));
    check('helper: no tokens printed', !out.join('').includes(viz.token) && !out.join('').includes(sam.token));
  } finally {
    helper.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

main().catch((err) => { check('ran without crashing', false, err.stack); }).finally(() => {
  for (const s of [samServer, rokuServer, vizServer]) s.close();
  try { lgServer.close(); } catch { /* (closed already) */ }
  wolSock.close();
  fs.rmSync(certDir, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, 'tvbrands.txt'), lines.join('\n') + '\n');
  console.log(`${lines.length - failed}/${lines.length} passed`);
  setTimeout(() => process.exit(failed ? 1 : 0), 100);
});
