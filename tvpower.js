'use strict';

// Turning a Sony Bravia TV on and off over your home network (Settings → Setup → Steam → Your TV).
// A PC's graphics card can't send the TV the HDMI "on/off" signal (HDMI-CEC) the way a Shield or a
// games console does, but Sony's Android and Google TVs answer the same request over the network:
// Sony's IP control, `setPowerStatus` on http://<tv>/sony/system, with the Pre-Shared Key you set
// on the TV sent as the X-Auth-PSK header (only ever to the TV's own address). Turning it on from
// standby needs the TV's "Remote start" on (its network stays awake in standby).

const TIMEOUT = 4000;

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
  async function call(tv, method, params = []) {
    const base = tvBase(tv && tv.host);
    if (!base) throw Object.assign(new Error('no address'), { code: 'no-address' });
    if (!tv.psk) throw Object.assign(new Error('no key'), { code: 'no-key' });
    const started = Date.now();
    let res;
    try {
      res = await fetchFn(`${base}/sony/system`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Auth-PSK': String(tv.psk) },
        body: JSON.stringify({ method, id: 55, params, version: '1.0' }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (err) {
      log.info(`[tv] ${method}: no answer from ${new URL(base).host} (${err.name === 'TimeoutError' ? `nothing in ${TIMEOUT / 1000} s` : err.message})`);
      throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
    }
    log.debug(`[tv] ${method} -> ${res.status} (${Date.now() - started} ms)`);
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

  // 'on' (active) or 'standby'.
  async function status(tv) {
    const r = await call(tv, 'getPowerStatus');
    const s = r && r[0] && r[0].status;
    return s === 'active' ? 'on' : s === 'standby' ? 'standby' : String(s || 'unknown');
  }

  async function setPower(tv, on) {
    await call(tv, 'setPowerStatus', [{ status: Boolean(on) }]);
    log.info(`[tv] asked the TV to turn ${on ? 'on' : 'off'}`);
    return { ok: true };
  }

  return { status, setPower, on: (tv) => setPower(tv, true), off: (tv) => setPower(tv, false) };
}

module.exports = { createTvPower, tvBase };
