'use strict';

// Turning TVs other than Sony's on and off over your home network (Settings → Setup → Steam → Your
// TV → the brand). Each brand has its own way; none of these could be tried on a real TV when they
// were written (December 2026), so each one says in the log what it sent and what the TV answered.
// Built from each brand's published remote-control protocol, and the open-source projects that use
// them (Home Assistant's integrations among others):
//   LG (webOS):       a WebSocket on 3001 (wss) or 3000 (ws), paired once with a prompt on the TV;
//                     off by request, on by Wake-on-LAN (webOS can't be woken any other way).
//   Samsung (Tizen):  a WebSocket on 8002 (wss, 2018 on: a token from a prompt on the TV) or 8001;
//                     state from http://<tv>:8001/api/v2/; off by its power key, on by Wake-on-LAN.
//   Roku TV:          Roku's ECP, plain HTTP on 8060: /query/device-info, /keypress/PowerOn|PowerOff.
//   Vizio (SmartCast): HTTPS on 7345 (older 9000), paired once with a PIN shown on the TV.
//   Any other TV:     Wake-on-LAN only: it can be turned on, never off, and can't be asked.
// The TV's network (MAC) address, which Wake-on-LAN needs, is learned when the TV answers while it's
// on (from what it says about itself, or this computer's table of the addresses it has talked to).

const http = require('http');
const https = require('https');
const dgram = require('dgram');
const dns = require('dns');
const fs = require('fs');
const net = require('net');
const os = require('os');
const ws = require('./wsclient');

const BRANDS = ['sony', 'lg', 'samsung', 'roku', 'vizio', 'wol'];
const NAMES = { sony: 'Sony Bravia', lg: 'LG', samsung: 'Samsung', roku: 'Roku TV', vizio: 'Vizio', wol: 'TV' };
// What each can do from here.
const CAN = {
  sony: { on: true, off: true, status: true }, lg: { on: true, off: true, status: true },
  samsung: { on: true, off: true, status: true }, roku: { on: true, off: true, status: true },
  vizio: { on: true, off: true, status: true }, wol: { on: true, off: false, status: false },
};
// Ports (the tests point these at pretend TVs: SOFA_TV_PORTS, a JSON object).
const PORTS = {
  lgWss: 3001, lgWs: 3000, samsungHttp: 8001, samsungWss: 8002, samsungWs: 8001, roku: 8060, vizio: [7345, 9000],
  ...(() => { try { return JSON.parse(process.env.SOFA_TV_PORTS || '{}'); } catch { return {}; } })(),
};
const TIMEOUT = 4000;
const PAIR_WAIT = Number(process.env.SOFA_TV_PAIR_MS) || 60000; // (someone has to get up and press Allow)

// LG's registration, as LG's own remote app sends it: copied exactly (the signature must match)
// from aiowebostv (Home Assistant's LG library, Apache License 2.0), handshake.py.
const LG_SIGNATURE = 'eyJhbGdvcml0aG0iOiJSU0EtU0hBMjU2Iiwia2V5SWQiOiJ0ZXN0LXNpZ25pbmctY2VydCIsInNpZ25hdHVyZVZlcnNpb24iOjF9.hrVRgjCwXVvE2OOSpDZ58hR+59aFNwYDyjQgKk3auukd7pcegmE2CzPCa0bJ0ZsRAcKkCTJrWo5iDzNhMBWRyaMOv5zWSrthlf7G128qvIlpMT0YNY+n/FaOHE73uLrS/g7swl3/qH/BGFG2Hu4RlL48eb3lLKqTt2xKHdCs6Cd4RMfJPYnzgvI4BNrFUKsjkcu+WD4OO2A27Pq1n50cMchmcaXadJhGrOqH5YmHdOCj5NSHzJYrsW0HPlpuAx/ECMeIZYDh6RMqaFM2DXzdKX9NmmyqzJ3o/0lkk/N97gfVRLW5hA29yeAwaCViZNCP8iC9aO0q9fQojoa7NQnAtw==';
function lgRegistration(key, signed = true) {
  const signedPart = {
    appId: 'com.lge.test', created: '20140509',
    localizedAppNames: { '': 'LG Remote App', 'ko-KR': '리모컨 앱', 'zxx-XX': 'ЛГ Rэмotэ AПП' },
    localizedVendorNames: { '': 'LG Electronics' },
    permissions: ['TEST_SECURE', 'CONTROL_INPUT_TEXT', 'CONTROL_MOUSE_AND_KEYBOARD', 'READ_INSTALLED_APPS', 'READ_LGE_SDX', 'READ_NOTIFICATIONS', 'SEARCH', 'WRITE_SETTINGS', 'WRITE_NOTIFICATION_ALERT', 'CONTROL_POWER', 'READ_CURRENT_CHANNEL', 'READ_RUNNING_APPS', 'READ_UPDATE_INFO', 'UPDATE_FROM_REMOTE_APP', 'READ_LGE_TV_INPUT_EVENTS', 'READ_TV_CURRENT_TIME'],
    serial: '2f930e2d2cfe083771f68e4fe7bb07', vendorId: 'com.lge',
  };
  const permissions = ['LAUNCH', 'LAUNCH_WEBAPP', 'APP_TO_APP', 'CLOSE', 'TEST_OPEN', 'TEST_PROTECTED', 'CONTROL_AUDIO', 'CONTROL_DISPLAY', 'CONTROL_INPUT_JOYSTICK', 'CONTROL_INPUT_MEDIA_RECORDING', 'CONTROL_INPUT_MEDIA_PLAYBACK', 'CONTROL_INPUT_TV', 'CONTROL_POWER', 'CONTROL_TV_SCREEN', 'READ_APP_STATUS', 'READ_CURRENT_CHANNEL', 'READ_INPUT_DEVICE_LIST', 'READ_NETWORK_STATE', 'READ_RUNNING_APPS', 'READ_TV_CHANNEL_LIST', 'WRITE_NOTIFICATION_TOAST', 'READ_POWER_STATE', 'READ_COUNTRY_INFO', 'CONTROL_INPUT_TEXT', 'CONTROL_MOUSE_AND_KEYBOARD', 'READ_INSTALLED_APPS', 'READ_SETTINGS'];
  // (aiowebostv's fallback for a TV that turns the signed one down: everything unsigned.)
  const manifest = signed
    ? { appVersion: '1.1', manifestVersion: 1, permissions, signatures: [{ signature: LG_SIGNATURE, signatureVersion: 1 }], signed: signedPart }
    : { appVersion: '1.1', manifestVersion: 1, permissions: [...new Set([...permissions, ...signedPart.permissions])].sort() };
  const payload = { forcePairing: false, manifest, pairingType: 'PROMPT' };
  if (key) payload['client-key'] = key;
  return { type: 'register', id: 'register_0', payload };
}

const err = (code, message) => Object.assign(new Error(message || code), { code });
const hostOf = (tv) => String((tv && tv.host) || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
const hostName = (tv) => { const h = hostOf(tv); const m = h.match(/^\[(.+)\](?::\d+)?$/); return m ? m[1] : h.replace(/:\d+$/, ''); };
const cleanMac = (m) => { const hex = String(m || '').toLowerCase().replace(/[^0-9a-f]/g, ''); return hex.length === 12 && hex !== '000000000000' ? hex.match(/../g).join(':') : ''; };

// A plain request (http, or https accepting the TV's self-signed certificate): { status, body }.
function request(method, url, { body, headers = {}, timeout = TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const req = lib.request(u, {
      method, timeout, rejectUnauthorized: false,
      headers: { ...(data ? { 'content-type': typeof body === 'string' ? 'text/plain' : 'application/json', 'content-length': data.length } : {}), ...headers },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    req.on('timeout', () => req.destroy(err('unreachable', `no answer in ${timeout / 1000} s`)));
    req.on('error', (e) => reject(e.code === 'unreachable' ? e : err('unreachable', e.message)));
    if (data) req.write(data);
    req.end();
  });
}
const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const xmlTag = (xml, tag) => { const m = String(xml).match(new RegExp(`<${tag}>([^<]*)</${tag}>`)); return m ? m[1].trim() : ''; };

// This computer's table of addresses it has talked to (/proc/net/arp): the TV's network address.
async function macFromTable(tv) {
  try {
    let ip = hostName(tv);
    if (!net.isIP(ip)) ip = (await dns.promises.lookup(ip, { family: 4 })).address;
    const line = fs.readFileSync('/proc/net/arp', 'utf8').split('\n').find((l) => l.split(/\s+/)[0] === ip);
    return line ? cleanMac(line.split(/\s+/)[3]) : '';
  } catch { return ''; }
}

// The TV's network address from its IP: knock once (any answer, even a refusal, puts it in the
// table), then read the table. Empty when the TV is off or the address is another network's.
async function findMac(tv) {
  const ip = hostName(tv);
  if (!ip) return '';
  await new Promise((resolve) => {
    const s = net.connect({ host: ip, port: 80, timeout: 1500 });
    const done = () => { s.destroy(); resolve(); };
    s.on('connect', done); s.on('error', done); s.on('timeout', done);
  });
  return macFromTable(tv);
}

// Wake-on-LAN: the "magic packet" (six 0xff, then the MAC sixteen times) to everyone on the network
// and to the TV's own address, on the usual port 9. (SOFA_WOL_TARGET, host:port: the tests' listener.)
function wakeOnLan(mac, tv) {
  const m = cleanMac(mac);
  if (!m) return Promise.reject(err('no-mac'));
  const hex = m.replace(/:/g, '');
  const packet = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(Buffer.from(hex, 'hex'))]);
  const targets = process.env.SOFA_WOL_TARGET
    ? [process.env.SOFA_WOL_TARGET.split(':')]
    : [['255.255.255.255', '9'], ...(net.isIPv4(hostName(tv)) ? [[hostName(tv), '9']] : [])];
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    sock.on('error', () => {});
    sock.bind(() => {
      try { sock.setBroadcast(true); } catch { /* (some systems) */ }
      let left = targets.length;
      for (const [h, p] of targets) sock.send(packet, Number(p), h, () => { if (--left === 0) { sock.close(); resolve(); } });
    });
  });
}

function createDrivers({ log = { info() {}, warn() {}, debug() {} }, onLearn = () => {} } = {}) {
  // A MAC learned while the TV answered: handed back to be saved (Settings shows it).
  async function learn(tv, mac) {
    const m = cleanMac(mac) || await macFromTable(tv);
    if (m && m !== cleanMac(tv.mac)) { log.info(`[tv] learned the ${NAMES[tv.brand]}'s network address (for turning it on): ${m}`); onLearn({ mac: m }); }
  }

  // ---- LG (webOS)
  async function lgConnect(tv) {
    try { return await ws.connect(`wss://${hostName(tv)}:${PORTS.lgWss}`, { timeout: TIMEOUT }); } catch (e) {
      log.debug(`[tv] LG: no secure connection (${e.message}), trying the plain one`);
      return ws.connect(`ws://${hostName(tv)}:${PORTS.lgWs}`, { timeout: TIMEOUT });
    }
  }
  // Signs in with the saved key (or, pairing, asks: a prompt on the TV), then fn(ask) for requests.
  async function lgSession(tv, fn, { pairing = false } = {}) {
    let conn = await lgConnect(tv);
    try {
      for (const signed of [true, false]) {
        conn.send(lgRegistration(pairing ? '' : tv.key, signed));
        let reply;
        for (;;) {
          reply = await conn.next((m) => m && m.id === 'register_0', pairing ? PAIR_WAIT : TIMEOUT);
          if (reply.type === 'response' && reply.payload && reply.payload.pairingType === 'PROMPT') { log.info('[tv] LG: the TV is asking whether to allow SOFA King'); continue; }
          break;
        }
        if (reply.type === 'registered') return await fn(async (uri, payload) => {
          const id = `r${Math.random().toString(36).slice(2, 8)}`;
          conn.send({ type: 'request', id, uri, ...(payload ? { payload } : {}) });
          const r = await conn.next((m) => m && m.id === id, TIMEOUT);
          if (r.type === 'error') throw err('failed', r.error || 'the TV said no');
          return r.payload || {};
        }, reply.payload || {});
        log.info(`[tv] LG: the TV turned down the sign-in: ${reply.error || reply.type}${signed ? ' (trying again, unsigned)' : ''}`);
        if (!signed) break;
        conn.close();
        conn = await lgConnect(tv);
      }
      throw err('refused', 'the TV turned SOFA King down');
    } finally { conn.close(); }
  }
  const lg = {
    async pair(tv) {
      return lgSession(tv, async (_ask, payload) => {
        const key = payload['client-key'];
        if (!key) throw err('failed', 'the TV gave no key');
        log.info('[tv] LG: paired');
        learn(tv);
        return { key };
      }, { pairing: true });
    },
    async status(tv) {
      if (!tv.key) throw err('no-pair');
      try {
        return await lgSession(tv, async (ask) => {
          learn(tv);
          const p = await ask('ssap://com.webos.service.tvpower/power/getPowerState');
          const state = String(p.state || ''); const doing = String(p.processing || '').toLowerCase();
          log.debug(`[tv] LG: power state ${state}${doing ? ` (${doing})` : ''}`);
          if (!state || /^(power off|suspend|active standby)$/i.test(state) || /power off|active standby|suspend/.test(doing)) return 'standby';
          return 'on';
        });
      } catch (e) {
        if (e.code === 'unreachable') return 'standby'; // (switched right off: nothing answers)
        throw e;
      }
    },
    async off(tv) {
      if (!tv.key) throw err('no-pair');
      await lgSession(tv, (ask) => ask('ssap://system/turnOff'));
      log.info('[tv] LG: asked the TV to turn off');
    },
    async on(tv) {
      await wakeOnLan(tv.mac, tv);
      log.info(`[tv] LG: sent the wake-up packet to ${cleanMac(tv.mac)}`);
    },
  };

  // ---- Samsung (Tizen, 2016 on)
  const SAMSUNG_NAME = Buffer.from('SOFA King').toString('base64');
  async function samsungConnect(tv, token, wait) {
    const path = `/api/v2/channels/samsung.remote.control?name=${SAMSUNG_NAME}${token && token !== '-' ? `&token=${encodeURIComponent(token)}` : ''}`;
    let conn;
    try { conn = await ws.connect(`wss://${hostName(tv)}:${PORTS.samsungWss}${path}`, { timeout: TIMEOUT }); } catch (e) {
      log.debug(`[tv] Samsung: no secure connection (${e.message}), trying the plain one`);
      conn = await ws.connect(`ws://${hostName(tv)}:${PORTS.samsungWs}${path}`, { timeout: TIMEOUT });
    }
    const m = await conn.next((x) => x && /^ms\.channel\.(connect|unauthorized|timeOut)$/.test(x.event), wait).catch((e) => { conn.close(); throw e; });
    if (m.event !== 'ms.channel.connect') { conn.close(); throw err('refused', `the TV said ${m.event}`); }
    return { conn, token: (m.data && m.data.token) || '' };
  }
  async function samsungInfo(tv) {
    const r = await request('GET', `http://${hostName(tv)}:${PORTS.samsungHttp}/api/v2/`, { timeout: 3000 });
    const d = json(r.body);
    if (r.status !== 200 || !d || !d.device) throw err('wrong-kind', `not a Samsung TV's answer (HTTP ${r.status})`);
    return d.device;
  }
  async function samsungKey(tv, key) {
    const { conn } = await samsungConnect(tv, tv.token, TIMEOUT);
    try { conn.send({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: key, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }); await new Promise((r) => setTimeout(r, 400)); } finally { conn.close(); }
  }
  const samsung = {
    async pair(tv) {
      const { conn, token } = await samsungConnect(tv, tv.token, PAIR_WAIT);
      conn.close();
      log.info(`[tv] Samsung: paired${token ? '' : ' (this TV uses no token)'}`);
      samsungInfo(tv).then((d) => learn(tv, d.wifiMac), () => learn(tv));
      return { token: token || '-' };
    },
    async status(tv) {
      let d;
      try { d = await samsungInfo(tv); } catch (e) { if (e.code === 'unreachable') return 'standby'; throw e; }
      learn(tv, d.wifiMac);
      log.debug(`[tv] Samsung: PowerState ${d.PowerState || '(not said)'}`);
      return !d.PowerState || d.PowerState === 'on' ? 'on' : 'standby';
    },
    async off(tv) {
      if (!tv.token) throw err('no-pair');
      if (await samsung.status(tv) !== 'on') return; // (its power key turns it on as well as off)
      await samsungKey(tv, 'KEY_POWER');
      log.info('[tv] Samsung: pressed its power key (off)');
    },
    async on(tv) {
      await wakeOnLan(tv.mac, tv);
      log.info(`[tv] Samsung: sent the wake-up packet to ${cleanMac(tv.mac)}`);
      // Some answer in standby without waking: then the power key (it's off, so it turns it on).
      await new Promise((r) => setTimeout(r, Number(process.env.SOFA_TV_SAMSUNG_GAP_MS) || 4000));
      try {
        if (tv.token && await samsung.status(tv) === 'standby' && (await samsungInfo(tv)).PowerState === 'standby') {
          await samsungKey(tv, 'KEY_POWER');
          log.info('[tv] Samsung: still in standby, so pressed its power key (on)');
        }
      } catch { /* (not answering: the packet is all there is) */ }
    },
  };

  // ---- Roku TV (ECP)
  const rokuBase = (tv) => `http://${hostName(tv)}:${PORTS.roku}`;
  async function rokuKey(tv, key) {
    const r = await request('POST', `${rokuBase(tv)}/keypress/${key}`, { body: '' });
    if (r.status === 403) throw err('refused', 'the TV refused (Control by mobile apps is limited)');
    if (r.status >= 300) throw err('failed', `HTTP ${r.status}`);
  }
  const roku = {
    async status(tv) {
      let r;
      try { r = await request('GET', `${rokuBase(tv)}/query/device-info`, { timeout: 3000 }); } catch (e) { if (e.code === 'unreachable') return 'standby'; throw e; }
      if (r.status === 403) throw err('refused', 'the TV refused (Control by mobile apps is limited)');
      if (r.status !== 200 || !/<device-info>/.test(r.body)) throw err('wrong-kind', `not a Roku's answer (HTTP ${r.status})`);
      learn(tv, xmlTag(r.body, 'wifi-mac') || xmlTag(r.body, 'ethernet-mac'));
      const mode = xmlTag(r.body, 'power-mode');
      log.debug(`[tv] Roku: power-mode ${mode || '(not said)'}`);
      return !mode || mode === 'PowerOn' ? 'on' : 'standby';
    },
    async on(tv) {
      try { await rokuKey(tv, 'PowerOn'); log.info('[tv] Roku: pressed PowerOn'); } catch (e) {
        if (!cleanMac(tv.mac)) throw e;
        await wakeOnLan(tv.mac, tv);
        log.info(`[tv] Roku: didn't answer (${e.message}), so sent the wake-up packet to ${cleanMac(tv.mac)}`);
      }
    },
    async off(tv) { await rokuKey(tv, 'PowerOff'); log.info('[tv] Roku: pressed PowerOff'); },
  };

  // ---- Vizio (SmartCast)
  const VIZIO_ID = `sofa-king-${os.hostname().replace(/[^A-Za-z0-9-]/g, '').slice(0, 24) || 'pc'}`;
  async function vizio(tv, method, path, body, port) {
    const ports = port ? [port] : tv.port ? [tv.port] : [].concat(PORTS.vizio);
    let last;
    for (const p of ports) {
      try {
        const r = await request(method, `https://${hostName(tv)}:${p}${path}`, { body, headers: tv.token && tv.token !== '-' ? { AUTH: tv.token } : {} });
        const d = json(r.body) || {};
        const result = d.STATUS && d.STATUS.RESULT;
        if (result && !/^SUCCESS$/i.test(result)) throw err(/AUTH|PAIR|PIN/i.test(result) ? 'refused' : 'failed', `the TV said ${result}`);
        if (r.status >= 300 && !result) throw err('failed', `HTTP ${r.status}`);
        return { d, port: p };
      } catch (e) { last = e; if (e.code !== 'unreachable') throw e; }
    }
    throw last || err('unreachable');
  }
  const vizioKey = (tv, code) => vizio(tv, 'PUT', '/key_command/', { KEYLIST: [{ CODESET: 11, CODE: code, ACTION: 'KEYPRESS' }] });
  const vizioDriver = {
    // Two steps: start (the TV shows a PIN), then finish with that PIN.
    async pairStart(tv) {
      const { d, port } = await vizio(tv, 'PUT', '/pairing/start', { DEVICE_ID: VIZIO_ID, DEVICE_NAME: 'SOFA King' });
      const item = d.ITEM || {};
      if (!item.PAIRING_REQ_TOKEN && item.PAIRING_REQ_TOKEN !== 0) throw err('failed', 'the TV gave no pairing request');
      log.info('[tv] Vizio: the TV is showing a PIN');
      return { pending: { token: item.PAIRING_REQ_TOKEN, type: item.CHALLENGE_TYPE || 1, port } };
    },
    async pairFinish(tv, pending, pin) {
      const { d } = await vizio({ ...tv, token: '' }, 'PUT', '/pairing/pair', { DEVICE_ID: VIZIO_ID, CHALLENGE_TYPE: pending.type, RESPONSE_VALUE: String(pin), PAIRING_REQ_TOKEN: pending.token }, pending.port);
      const token = d.ITEM && d.ITEM.AUTH_TOKEN;
      if (!token) throw err('refused', 'the TV gave no key (a wrong PIN?)');
      log.info('[tv] Vizio: paired');
      return { token, port: pending.port };
    },
    async status(tv) {
      if (!tv.token) throw err('no-pair');
      let d;
      try { ({ d } = await vizio(tv, 'GET', '/state/device/power_mode')); } catch (e) { if (e.code === 'unreachable') return 'standby'; throw e; }
      learn(tv);
      const v = d.ITEMS && d.ITEMS[0] && d.ITEMS[0].VALUE;
      log.debug(`[tv] Vizio: power_mode ${v}`);
      return Number(v) === 1 ? 'on' : 'standby';
    },
    async on(tv) {
      if (!tv.token) throw err('no-pair');
      try { await vizioKey(tv, 1); log.info('[tv] Vizio: pressed power on'); } catch (e) {
        if (e.code !== 'unreachable' || !cleanMac(tv.mac)) throw e;
        await wakeOnLan(tv.mac, tv);
        log.info(`[tv] Vizio: didn't answer, so sent the wake-up packet to ${cleanMac(tv.mac)}`);
      }
    },
    async off(tv) { if (!tv.token) throw err('no-pair'); await vizioKey(tv, 0); log.info('[tv] Vizio: pressed power off'); },
  };

  // ---- Any other TV: Wake-on-LAN only
  const wol = {
    async status() { return null; },
    async on(tv) { await wakeOnLan(tv.mac, tv); log.info(`[tv] sent the wake-up packet to ${cleanMac(tv.mac)}`); },
    async off() { throw err('cannot'); },
  };

  return { lg, samsung, roku, vizio: vizioDriver, wol };
}

// What's missing before a TV of this brand can do `what` (on, off, status): null when nothing is.
// (Sony's own pieces are checked in tvpower.js.)
function missing(tv, what) {
  const b = (tv && tv.brand) || 'sony';
  if (b === 'sony') return !hostName(tv) ? 'no-address' : !tv.psk ? 'no-key' : null;
  if (b === 'wol') return what === 'off' ? 'cannot' : !cleanMac(tv.mac) ? 'no-mac' : null;
  if (!hostName(tv)) return 'no-address';
  if (b === 'lg') return what !== 'on' && !tv.key ? 'no-pair' : what === 'on' && !cleanMac(tv.mac) ? 'no-mac' : null;
  if (b === 'samsung') return what === 'off' && !tv.token ? 'no-pair' : what === 'on' && !cleanMac(tv.mac) ? 'no-mac' : null;
  if (b === 'vizio') return !tv.token ? 'no-pair' : null;
  return null; // (roku: the address is all)
}

module.exports = { findMac, createDrivers, BRANDS, NAMES, CAN, cleanMac, wakeOnLan, lgRegistration, missing, hostName };
