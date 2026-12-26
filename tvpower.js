'use strict';

// Turning a Sony Bravia TV on and off over your home network (Settings → Setup → Steam → Your TV).
// A PC's graphics card can't send the TV the HDMI "on/off" signal (HDMI-CEC) the way a Shield or a
// games console does, but Sony's Android and Google TVs answer the same request over the network:
// Sony's IP control, `setPowerStatus` on http://<tv>/sony/system, with the Pre-Shared Key you set
// on the TV sent as the X-Auth-PSK header (only ever to the TV's own address). Turning it on from
// standby needs the TV's "Remote start" on (its network stays awake in standby).
// Other brands (LG, Samsung, Roku TVs, Vizio, any TV by Wake-on-LAN) are in tvbrands.js: CONFIG.tv
// .brand picks which, and the functions below hand them over.

const brands = require('./tvbrands');

const TIMEOUT = 4000;
// Turning it on: the remote's WakeUp button, sent over the network (Sony's IRCC), not setPowerStatus.
// On the owner's X90L, setPowerStatus 6 s after going off left the screen dark (sound, no picture, a
// hard reset), while WakeUp brought it straight back to its input 3, 5 and 8 s after going off.
// setPowerStatus is only the fallback, for a TV that won't take remote codes.
const WAKE_UP = 'AAAAAQAAAAEAAAAuAw==';
// How long it must have been off before it's woken: none now. (Kept to be raised again if a dark
// screen ever comes back.)
const SETTLE = Number(process.env.SOFA_TV_SETTLE_MS) || 0;
// After waking it, how long to watch for the TV getting back to showing an input. (Seen on the
// owner's X90L: it says "on" at once, "what's playing" answers Illegal State for about 2 s, then
// names the HDMI input. During a wake that left its screen dark it said Illegal State too.)
const CHECK = Number(process.env.SOFA_TV_CHECK_MS) || 20000;

// The TV's address as typed: a name or IP, with or without http:// and a port.
function tvBase(host) {
  let h = String(host || '').trim();
  if (!h) return null;
  if (!/^https?:\/\//i.test(h)) h = 'http://' + h;
  try {
    const u = new URL(h);
    if (!u.hostname || u.username || u.password) return null;
    return `${u.protocol}//${u.host}`;
  } catch { return null; }
}

function createTvPower({ log = { info() {}, debug() {}, warn() {} }, fetchFn = (...a) => fetch(...a), onLearn = () => {} } = {}) {
  const drivers = brands.createDrivers({ log, onLearn });
  const other = (tv) => (tv && tv.brand && tv.brand !== 'sony' ? drivers[tv.brand] : null);
  async function call(tv, method, params = [], quiet = false, service = 'system') {
    const base = tvBase(tv && tv.host);
    if (!base) throw Object.assign(new Error('no address'), { code: 'no-address' });
    if (!tv.psk) throw Object.assign(new Error('no key'), { code: 'no-key' });
    const started = Date.now();
    let res;
    try {
      res = await fetchFn(`${base}/sony/${service}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Auth-PSK': String(tv.psk) },
        body: JSON.stringify({ method, id: 55, params, version: '1.0' }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (err) {
      if (!quiet) log.info(`[tv] ${method}: no answer from ${new URL(base).host} (${err.name === 'TimeoutError' ? `nothing in ${TIMEOUT / 1000} s` : err.message})`);
      throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
    }
    if (!quiet) log.debug(`[tv] ${method} -> ${res.status} (${Date.now() - started} ms)`);
    if (res.status === 403 || res.status === 401) throw Object.assign(new Error('refused'), { code: 'refused' });
    if (res.status === 404) throw Object.assign(new Error('not sony'), { code: 'not-sony' });
    let body = null;
    try { body = await res.json(); } catch { throw Object.assign(new Error('not sony'), { code: 'not-sony' }); }
    // Sony answers errors as { error: [code, message] }: 403 / 40005 a wrong key, 40000 off-limits.
    if (body && Array.isArray(body.error)) {
      const n = Number(body.error[0]);
      throw Object.assign(new Error(String(body.error[1] || n)), { code: n === 403 || n === 401 || n === 40005 ? 'refused' : 'failed', sony: n });
    }
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: 'failed' });
    return body && body.result;
  }

  // 'on' (active) or 'standby'; null for a TV that can't be asked. (quiet: the regular check, kept out of the log.)
  async function status(tv, { quiet = false } = {}) {
    const d = other(tv);
    if (d) { needs(tv, 'status'); return d.status(tv); }
    const r = await call(tv, 'getPowerStatus', [], quiet);
    const s = r && r[0] && r[0].status;
    return s === 'active' ? 'on' : s === 'standby' ? 'standby' : String(s || 'unknown');
  }

  // The remote's WakeUp button over the network; false if the TV won't take it.
  async function wakeUpButton(tv) {
    const base = tvBase(tv && tv.host);
    const body = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">'
      + `<s:Body><u:X_SendIRCC xmlns:u="urn:schemas-sony-com:service:IRCC:1"><IRCCCode>${WAKE_UP}</IRCCCode></u:X_SendIRCC></s:Body></s:Envelope>`;
    try {
      const res = await fetchFn(`${base}/sony/IRCC`, {
        method: 'POST',
        headers: { 'content-type': 'text/xml; charset=UTF-8', SOAPACTION: '"urn:schemas-sony-com:service:IRCC:1#X_SendIRCC"', 'X-Auth-PSK': String(tv.psk) },
        body,
        signal: AbortSignal.timeout(TIMEOUT),
      });
      log.debug(`[tv] WakeUp button -> ${res.status}`);
      return res.ok;
    } catch { return false; }
  }

  // What each brand needs before it can be asked; throws with the missing piece.
  function needs(tv, what) {
    const miss = brands.missing(tv, what);
    if (miss) throw Object.assign(new Error(miss), { code: miss });
  }

  // On: the WakeUp button, else setPowerStatus.
  async function turnOn(tv) {
    const d = other(tv);
    if (d) { needs(tv, 'on'); await d.on(tv); return { ok: true }; }
    if (await wakeUpButton(tv)) { log.info('[tv] asked the TV to turn on (its WakeUp button)'); return { ok: true }; }
    return setPower(tv, true);
  }

  async function turnOff(tv) {
    const d = other(tv);
    if (d) { needs(tv, 'off'); await d.off(tv); return { ok: true }; }
    return setPower(tv, false);
  }

  async function setPower(tv, on) {
    await call(tv, 'setPowerStatus', [{ status: Boolean(on) }]);
    log.info(`[tv] asked the TV to turn ${on ? 'on' : 'off'}`);
    return { ok: true };
  }

  // What the TV is showing: { title, uri } for an input (HDMI 3…), { off: true } when it's off
  // (Sony: 40005 Display Is Turned off), or null (its own apps or home screen, a dark screen:
  // Illegal State).
  async function playing(tv) {
    try {
      const r = await call(tv, 'getPlayingContentInfo', [], true, 'avContent');
      const p = r && r[0];
      return p && p.uri ? { title: p.title || p.uri, uri: p.uri } : null;
    } catch (err) {
      if (err.sony === 40005) return { off: true };
      if (err.code === 'failed') return null; // (Illegal State)
      throw err;
    }
  }

  // After a wake: watch for the TV showing an input again, and say how it went in the log.
  async function checkWake(tv, { within = CHECK, every = 1000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    if (other(tv)) return checkOther(tv, { within, sleep }); // (only Sony says what it's showing)
    const started = Date.now();
    let last = null;
    while (Date.now() - started < within) {
      try {
        last = await playing(tv);
        if (last && last.off && Date.now() - started > 3000) { // (turned off again meanwhile: nothing to say)
          log.info('[tv] after waking, the TV was turned off again');
          return { showing: null, off: true, after: Date.now() - started };
        }
        if (last && !last.off) {
          log.info(`[tv] after waking, the TV is showing ${last.title} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
          return { showing: last, after: Date.now() - started };
        }
      } catch { /* (no answer for a moment: keep watching) */ }
      await sleep(every);
    }
    log.warn(`[tv] after waking, the TV says it's on but hasn't shown any input in ${Math.round(within / 1000)} s: it may be on one of its own apps, or its screen may be dark`);
    return { showing: null, after: Date.now() - started };
  }

  // Another brand: did it come on? (Wake-on-LAN gets no answer from a TV that's off.)
  async function checkOther(tv, { within, sleep }) {
    if (!brands.CAN[tv.brand].status) return { showing: null };
    const started = Date.now();
    while (Date.now() - started < within) {
      try { if (await status(tv) === 'on') { log.info(`[tv] after waking, the ${brands.NAMES[tv.brand]} says it's on (${((Date.now() - started) / 1000).toFixed(1)} s)`); return { showing: null, on: true, after: Date.now() - started }; } } catch { /* (not answering yet) */ }
      await sleep(1000);
    }
    log.warn(`[tv] after waking, the ${brands.NAMES[tv.brand]} still hasn't said it's on in ${Math.round(within / 1000)} s`);
    return { showing: null, after: Date.now() - started };
  }

  // Turn it on only if it's off, and only once it's been off SETTLE ms (since: when it went off).
  async function wake(tv, { since = 0, settle = SETTLE, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    const was = await status(tv);
    if (was === 'on') return { ok: true, already: true };
    if (was == null) { await turnOn(tv); return { ok: true, blind: true }; } // (Wake-on-LAN only: just send it)
    const wait = since + settle - Date.now();
    if (wait > 0) {
      log.info(`[tv] the TV only just turned off: waiting ${Math.round(wait / 1000)} s before turning it on (woken while it's still shutting down, its screen can stay dark)`);
      await sleep(wait);
      if (await status(tv) === 'on') return { ok: true, already: true, waited: wait };
    }
    await turnOn(tv);
    return { ok: true, waited: Math.max(0, wait) };
  }

  // Pairing, for the brands that need it: LG and Samsung (a prompt on the TV) → { key } / { token };
  // Vizio in two steps (start shows a PIN; finish with it).
  async function pair(tv, pin, pending) {
    const d = other(tv);
    if (!d) throw Object.assign(new Error('no pairing'), { code: 'failed' });
    if (!brands.hostName(tv)) throw Object.assign(new Error('no address'), { code: 'no-address' });
    if (tv.brand === 'vizio') return pending ? d.pairFinish(tv, pending, pin) : d.pairStart(tv);
    if (!d.pair) return {};
    return d.pair(tv);
  }

  return { status, setPower, wake, playing, checkWake, on: turnOn, off: turnOff, pair };
}

module.exports = { createTvPower, tvBase, SETTLE };
