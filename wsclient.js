'use strict';

// A small WebSocket client, only what the TVs need (LG's and Samsung's remote-control connections):
// ws:// and wss:// (a TV's own self-signed certificate is accepted: it's on your home network and
// has no other kind), text messages, ping/pong. Node's own WebSocket can't skip the certificate
// check, which the TVs' secure ports need.

const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

// Resolves to { send(textOrObject), next(test, ms), close() } once the TV has accepted the
// connection; next() waits for the first message (parsed JSON when it is JSON) that test() accepts.
function connect(url, { timeout = 5000, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const secure = u.protocol === 'wss:';
    const port = Number(u.port) || (secure ? 443 : 80);
    const sock = secure
      ? tls.connect({ host: u.hostname, port, rejectUnauthorized: false, servername: net.isIP(u.hostname) ? undefined : u.hostname })
      : net.connect({ host: u.hostname, port });
    let buf = Buffer.alloc(0);
    let open = false;
    let settled = false;
    let closed = false;
    let parts = [];
    const queue = [];   // messages nobody has asked for yet
    const waiting = []; // { test, resolve, reject, timer }
    const timer = setTimeout(() => fail(Object.assign(new Error(`no answer in ${timeout / 1000} s`), { code: 'unreachable' })), timeout);

    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      reject(Object.assign(err, { code: err.code || 'unreachable' }));
    }
    function ended() {
      if (closed) return;
      closed = true;
      for (const w of waiting.splice(0)) { clearTimeout(w.timer); w.reject(Object.assign(new Error('the TV closed the connection'), { code: 'closed' })); }
    }
    sock.on('error', (err) => { if (!open) fail(Object.assign(new Error(err.message), { code: 'unreachable' })); else ended(); });
    sock.on('close', () => { if (!open) fail(new Error('closed')); else ended(); });
    sock.once(secure ? 'secureConnect' : 'connect', () => {
      sock.write([
        `GET ${u.pathname || '/'}${u.search} HTTP/1.1`, `Host: ${u.host}`, 'Upgrade: websocket', 'Connection: Upgrade',
        `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13',
        ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), '', '',
      ].join('\r\n'));
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!open) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        const head = buf.subarray(0, end).toString();
        buf = buf.subarray(end + 4);
        if (!/^HTTP\/1\.1 101/.test(head)) return fail(Object.assign(new Error(head.split('\r\n')[0]), { code: 'refused' }));
        open = true;
        settled = true;
        clearTimeout(timer);
        resolve(ws);
      }
      readFrames();
    });

    function readFrames() {
      for (;;) {
        if (buf.length < 2) return;
        const fin = buf[0] & 0x80;
        const op = buf[0] & 0x0f;
        const masked = buf[1] & 0x80;
        let len = buf[1] & 0x7f;
        let at = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
        const maskAt = at;
        if (masked) at += 4;
        if (buf.length < at + len) return;
        let data = Buffer.from(buf.subarray(at, at + len));
        if (masked) for (let i = 0; i < data.length; i++) data[i] ^= buf[maskAt + (i % 4)];
        buf = buf.subarray(at + len);
        if (op === 8) { frame(Buffer.alloc(0), 8); sock.end(); ended(); return; }
        if (op === 9) { frame(data, 10); continue; }
        if (op === 10) continue;
        parts.push(data);
        if (!fin) continue;
        const text = Buffer.concat(parts).toString();
        parts = [];
        let msg = text;
        try { msg = JSON.parse(text); } catch { /* (plain text) */ }
        const w = waiting.findIndex((x) => x.test(msg));
        if (w >= 0) { const [x] = waiting.splice(w, 1); clearTimeout(x.timer); x.resolve(msg); } else queue.push(msg);
      }
    }
    function frame(payload, op = 1) {
      const p = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
      const mask = crypto.randomBytes(4);
      let head;
      if (p.length < 126) { head = Buffer.alloc(2); head[1] = 0x80 | p.length; } else if (p.length < 65536) { head = Buffer.alloc(4); head[1] = 0x80 | 126; head.writeUInt16BE(p.length, 2); } else { head = Buffer.alloc(10); head[1] = 0x80 | 127; head.writeBigUInt64BE(BigInt(p.length), 2); }
      head[0] = 0x80 | op;
      const body = Buffer.from(p);
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i % 4];
      if (!sock.destroyed) sock.write(Buffer.concat([head, mask, body]));
    }

    const ws = {
      send: (m) => frame(typeof m === 'string' ? m : JSON.stringify(m)),
      next: (test = () => true, ms = 5000) => {
        const i = queue.findIndex((m) => test(m));
        if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
        if (closed) return Promise.reject(Object.assign(new Error('the TV closed the connection'), { code: 'closed' }));
        return new Promise((res, rej) => {
          const w = { test, resolve: res, reject: rej, timer: setTimeout(() => { waiting.splice(waiting.indexOf(w), 1); rej(Object.assign(new Error(`no answer in ${ms / 1000} s`), { code: 'timeout' })); }, ms) };
          waiting.push(w);
        });
      },
      close: () => { try { frame(Buffer.alloc(0), 8); sock.end(); } catch { /* (already gone) */ } setTimeout(() => sock.destroy(), 300).unref(); ended(); },
    };
  });
}

module.exports = { connect };
