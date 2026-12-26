'use strict';

// Turning a Sony Bravia TV on and off over your home network (Settings → Setup → Steam → Your TV).
// A PC's graphics card can't send the TV the HDMI "on/off" signal (HDMI-CEC) the way a Shield or a
// games console does, but Sony's Android and Google TVs answer the same request over the network:
// Sony's IP control, `setPowerStatus` on http://<tv>/sony/system, with the Pre-Shared Key you set
// on the TV sent as the X-Auth-PSK header (only ever to the TV's own address). Turning it on from
// standby needs the TV's "Remote start" on (its network stays awake in standby).

const TIMEOUT = 4000;
// A TV turned back on while it's still shutting down can come up with its screen dark (sound, no
// picture, even its own menus: the owner's X90L needed a hard reset after being woken 6 s after
// going off). So it's only woken once it's been off this long; sooner, the rest is waited out.
const SETTLE = Number(process.env.SOFA_TV_SETTLE_MS) || 15000;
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

function createTvPower({ log = { info() {}, debug() {} }, fetchFn = (...a) => fetch(...a) } = {}) {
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

  // 'on' (active) or 'standby'. (quiet: the regular check, kept out of the log.)
  async function status(tv, { quiet = false } = {}) {
    const r = await call(tv, 'getPowerStatus', [], quiet);
    const s = r && r[0] && r[0].status;
    return s === 'active' ? 'on' : s === 'standby' ? 'standby' : String(s || 'unknown');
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

  // Turn it on only if it's off, and only once it's been off SETTLE ms (since: when it went off).
  async function wake(tv, { since = 0, settle = SETTLE, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    if (await status(tv) === 'on') return { ok: true, already: true };
    const wait = since + settle - Date.now();
    if (wait > 0) {
      log.info(`[tv] the TV only just turned off: waiting ${Math.round(wait / 1000)} s before turning it on (woken while it's still shutting down, its screen can stay dark)`);
      await sleep(wait);
      if (await status(tv) === 'on') return { ok: true, already: true, waited: wait };
    }
    await setPower(tv, true);
    return { ok: true, waited: Math.max(0, wait) };
  }

  return { status, setPower, wake, playing, checkWake, on: (tv) => setPower(tv, true), off: (tv) => setPower(tv, false) };
}

module.exports = { createTvPower, tvBase, SETTLE };
