'use strict';

// Every controller plugged in works, however many there are and whatever they are (Linux).
//
// The pages used to read controllers through Chromium alone, which has two limits on Linux: it
// takes every pretend controller (the ones Steam makes, one for each real controller) for a
// single device and keeps only the newest, so plugging in a second controller switched the first
// one off; and it stops at four. So the app reads them itself, straight from the system's
// joystick devices, and sends the pages what's pressed. Chromium is still used for anything not
// found here (and on other systems).
//
// Which button is which comes from data/gamepads-linux.txt (the list many games use), then from
// what the system says each button is, then from the order they come in.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const STICK = 0.6; // (as in preload.js: how far a stick goes before it counts)
const ECHO_MS = 60; // Steam's copy of a press comes within this
const STUCK_MS = 60000; // held this long without a change: something's lying on it
const SEND_MS = 8;
const WANTED_MS = Number(process.env.SOFA_PAD_WANTED_MS) || 5000; // Start held this long on one that's switched off

// The standard layout's numbers (preload.js).
const BUTTON = {
  a: 0, b: 1, x: 2, y: 3, leftshoulder: 4, rightshoulder: 5, lefttrigger: 6, righttrigger: 7,
  back: 8, start: 9, leftstick: 10, rightstick: 11, dpup: 12, dpdown: 13, dpleft: 14, dpright: 15, guide: 16,
};
const AXIS = { leftx: 0, lefty: 1, rightx: 2, righty: 3 };

// The system's lists of what a device has: hex words, the highest first.
function bitsOf(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).reverse();
  const out = [];
  words.forEach((w, i) => {
    const n = BigInt(`0x${w}`);
    for (let b = 0; b < 64; b++) if ((n >> BigInt(b)) & 1n) out.push(i * 64 + b);
  });
  return out;
}

// What a device has, in the order its joystick device numbers them. null: not a controller (a
// pretend mouse, a tablet, a controller's motion sensors…).
function shapeOf({ name, key, abs }) {
  if (/motion sensors|touchpad|accelerometer/i.test(name || '')) return null;
  const keys = bitsOf(key);
  const axes = bitsOf(abs);
  // (0x120–0x13f: joystick and gamepad buttons; 0x220–0x223: a D-pad; 0x2c0 on: extra ones.)
  if (!keys.some((k) => (k >= 0x120 && k <= 0x13f) || (k >= 0x220 && k <= 0x223) || (k >= 0x2c0 && k <= 0x2e7))) return null;
  return { buttons: [...keys.filter((k) => k >= 0x120), ...keys.filter((k) => k >= 0x100 && k < 0x120)], axes };
}

let known = null; // the list, read the first time a controller is found
function knownPads() {
  if (known) return known;
  known = { exact: new Map(), any: new Map() };
  let text = '';
  try { text = fs.readFileSync(path.join(__dirname, 'data', 'gamepads-linux.txt'), 'utf8'); } catch { /* the guesses below, then */ }
  for (const line of text.split('\n')) {
    const m = /^([0-9a-f]{32}),[^,]*,(.*)$/i.exec(line);
    if (!m) continue;
    const id = m[1].toLowerCase();
    known.exact.set(id, m[2]);
    const loose = id.slice(0, 24); // (without the version)
    if (!known.any.has(loose)) known.any.set(loose, m[2]);
  }
  return known;
}
const swapped = (hex) => { const h = String(hex || '0').padStart(4, '0').toLowerCase(); return `${h.slice(2)}${h.slice(0, 2)}0000`; };

// What moves each button and stick: { to, half, from: { button } | { axis, half, flip } | { hat axis, sign } }.
function fromList(text, shape) {
  const plainAxes = shape.axes.map((code, i) => ({ code, i })).filter((a) => a.code < 0x10 || a.code > 0x17);
  const hats = [];
  for (let c = 0x10; c < 0x18; c += 2) if (shape.axes.includes(c) || shape.axes.includes(c + 1)) hats.push([shape.axes.indexOf(c), shape.axes.indexOf(c + 1)]);
  const out = [];
  for (const part of text.split(',')) {
    const m = /^([+-]?)([a-z0-9]+):([+-]?)([abh])(\d+)(?:\.(\d+))?(~?)$/.exec(part.trim());
    if (!m || !(m[2] in BUTTON || m[2] in AXIS)) continue;
    const half = m[1] === '+' ? 1 : m[1] === '-' ? -1 : 0;
    const n = Number(m[5]);
    if (m[4] === 'b') out.push({ to: m[2], half, button: n });
    else if (m[4] === 'a' && plainAxes[n]) out.push({ to: m[2], half, axis: plainAxes[n].i, side: m[3] === '+' ? 1 : m[3] === '-' ? -1 : 0, flip: m[7] === '~' });
    else if (m[4] === 'h' && hats[n]) {
      const [x, y] = hats[n];
      const [axis, side] = { 1: [y, -1], 2: [x, 1], 4: [y, 1], 8: [x, -1] }[m[6]] || [-1, 0];
      if (axis >= 0) out.push({ to: m[2], half, axis, side });
    }
  }
  return out;
}

function guess(shape, info) {
  const out = [];
  const b = (code) => shape.buttons.indexOf(code);
  const a = (code) => shape.axes.indexOf(code);
  const button = (to, code) => { if (b(code) >= 0) { out.push({ to, half: 0, button: b(code) }); return true; } return false; };
  const axis = (to, code, side = 0) => { if (a(code) >= 0) out.push({ to, half: 0, axis: a(code), side }); };
  const pad = b(0x130) >= 0; // (it says which button is at the bottom, so it says the rest too)
  if (pad) {
    // Xbox-style drivers name X and Y by their letters, the others by their places.
    const letters = info.driver === 'xpad' || /x-?box/i.test(info.name || '');
    button('a', 0x130); button('b', 0x131);
    button(letters ? 'x' : 'y', 0x133); button(letters ? 'y' : 'x', 0x134);
    button('leftshoulder', 0x136); button('rightshoulder', 0x137);
    button('back', 0x13a); button('start', 0x13b); button('guide', 0x13c);
    button('leftstick', 0x13d); button('rightstick', 0x13e);
  } else {
    // Nothing says which is which: in the order they come (Settings → Controller changes them),
    // keeping clear of the D-pad's numbers.
    shape.buttons.forEach((code, i) => { if (code < 0x220 || code > 0x223) out.push({ index: i < 12 ? i : i + 4, half: 0, button: i }); });
  }
  button('dpup', 0x220); button('dpdown', 0x221); button('dpleft', 0x222); button('dpright', 0x223);
  axis('dpleft', 0x10, -1); axis('dpright', 0x10, 1); axis('dpup', 0x11, -1); axis('dpdown', 0x11, 1);
  axis('leftx', 0); axis('lefty', 1);
  if (a(3) >= 0 && a(4) >= 0) {
    axis('rightx', 3); axis('righty', 4);
    if (pad && !button('lefttrigger', 0x138)) axis('lefttrigger', 2);
    if (pad && !button('righttrigger', 0x139)) axis('righttrigger', 5);
  } else {
    if (pad) { axis('rightx', 2); axis('righty', 5); button('lefttrigger', 0x138); button('righttrigger', 0x139); }
  }
  return out;
}

// info: { name, bus, vendor, product, version, driver, key, abs } → { how, moves } or null.
function mapFor(info) {
  const shape = shapeOf(info);
  if (!shape) return null;
  if (info.driver !== 'nintendo') { // (Nintendo's own driver says each button's place, and the list goes by its letters)
    const id = swapped(info.bus) + swapped(info.vendor) + swapped(info.product) + swapped(info.version);
    const text = knownPads().exact.get(id) || knownPads().any.get(id.slice(0, 24));
    const moves = text ? fromList(text, shape) : [];
    if (moves.length > 3) return { how: 'known', moves };
  }
  return { how: 'guessed', moves: guess(shape, info) };
}

// The standard layout's buttons held down, and its four stick positions.
function layOut(moves, buttons, axes) {
  const down = new Set();
  const sticks = [0, 0, 0, 0];
  for (const m of moves) {
    let v; let whole = false;
    if (m.button != null) v = buttons[m.button] ? 1 : 0;
    else {
      v = axes[m.axis];
      if (v == null) continue;
      if (m.flip) v = -v;
      if (m.side) v = Math.max(0, v * m.side); else whole = true;
    }
    if (m.to in AXIS) {
      const s = m.half ? v * m.half : v;
      if (Math.abs(s) > Math.abs(sticks[AXIS[m.to]])) sticks[AXIS[m.to]] = s;
    } else if ((whole ? (v + 1) / 2 : v) > 0.5) down.add(m.index != null ? m.index : BUTTON[m.to]);
  }
  return { down, sticks };
}

// Steam's note of which real controller is behind each of its pretend ones ("[slot 1] name=…").
function steamSlots(text) {
  const out = {};
  let at = null;
  for (const line of String(text || '').split('\n')) {
    const s = /^\s*\[slot (\d+)\]/.exec(line);
    if (s) { at = out[s[1]] = {}; continue; }
    const m = /^\s*(name|VID|PID)\s*=\s*(.*?)\s*$/.exec(line);
    if (at && m) at[m[1].toLowerCase()] = m[1] === 'name' ? m[2] : m[2].replace(/^0x/i, '').toLowerCase().padStart(4, '0');
  }
  return out;
}

function createPads({ log, onState, onList = () => {}, onPress = () => {}, onWanted = () => {}, env = process.env, childEnv = env, home = require('os').homedir() }) {
  // (Tests: a folder of pretend controllers instead of the system's.)
  const root = env.SOFA_PADS_DIR || null;
  const SYS = root ? path.join(root, 'sys') : '/sys/class/input';
  const DEV = root ? path.join(root, 'dev') : '/dev/input';
  const SLOTS = root ? [path.join(root, 'steam.txt')]
    : ['.local/share/Steam', '.steam/steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam'].map((d) => path.join(home, d, 'config', 'virtualgamepadinfo.txt'));

  const pads = new Map(); // js number → what's plugged in there
  let stopped = false; let sendTimer = null; let watcher = null; let lastSent = ''; let lastList = '';
  let off = new Set(); // switched off in Settings (keyOf)
  const keyOf = (p) => `${p.shown.vendor}:${p.shown.product}`;

  const read = (...p) => { try { return fs.readFileSync(path.join(...p), 'utf8').trim(); } catch { return ''; } };
  function look(n) {
    const d = path.join(SYS, `js${n}`, 'device');
    let driver = '';
    try { driver = path.basename(fs.realpathSync(path.join(d, 'device', 'driver'))); } catch { /* a pretend one has none */ }
    return {
      name: read(d, 'name'), driver, key: read(d, 'capabilities', 'key'), abs: read(d, 'capabilities', 'abs'),
      bus: read(d, 'id', 'bustype'), vendor: read(d, 'id', 'vendor'), product: read(d, 'id', 'product'), version: read(d, 'id', 'version'),
    };
  }

  // What each pad has held, leaving out whatever was already on when it was plugged in (a
  // throttle resting at one end) until it's been let go once.
  function heldBy(p) {
    const { down, sticks } = layOut(p.map.moves, p.buttons, p.axes);
    sticks.forEach((v, i) => { if (Math.abs(v) < 0.3) p.resting.delete(`s${i}`); else if (p.resting.has(`s${i}`)) sticks[i] = 0; });
    for (const k of [...p.resting]) if (k[0] === 'b' && !down.has(Number(k.slice(1)))) p.resting.delete(k);
    for (const b of [...down]) if (p.resting.has(`b${b}`)) down.delete(b);
    return { down, sticks };
  }
  const rest = (p) => {
    const { down, sticks } = layOut(p.map.moves, p.buttons, p.axes);
    p.resting = new Set([...down].map((b) => `b${b}`));
    sticks.forEach((v, i) => { if (Math.abs(v) >= 0.3) p.resting.add(`s${i}`); });
  };

  function send() {
    sendTimer = null;
    if (stopped) return;
    const names = JSON.stringify(api.list());
    if (names !== lastList) { lastList = names; onList(); }
    const list = [];
    for (const p of pads.values()) {
      if (!p.ready || !p.free || off.has(keyOf(p))) continue;
      list.push({ id: `${p.shown.name} (Vendor: ${p.shown.vendor} Product: ${p.shown.product})`, down: [...p.now.down], sticks: p.now.sticks.map((v) => Math.round(v * 100) / 100) });
    }
    const state = { pads: list, ids: [...new Set([...pads.values()].filter((p) => p.ready).map((p) => `${p.info.vendor}:${p.info.product}`))], off: [...off] };
    const text = JSON.stringify(state);
    if (text === lastSent) return;
    lastSent = text;
    api.state = state;
    onState(state);
  }
  const sendSoon = () => { if (!sendTimer && !stopped) sendTimer = setTimeout(send, SEND_MS); };

  // Through Steam, a controller can turn up twice: itself, and Steam's pretend one, perhaps with
  // other buttons. A press then has to count once: the real one is only listened to when Steam's
  // stays quiet (Steam open on the desktop, or Steam Input off for that controller).
  const twinsOf = (p) => (p.slot != null ? [] : [...pads.values()].filter((q) => q.slot != null && q.shown.vendor === p.info.vendor && q.shown.product === p.info.product));
  function pressed(p) {
    p.pressedAt = Date.now();
    const twins = twinsOf(p);
    if (!twins.length) { p.free = true; return; }
    const at = p.pressedAt;
    setTimeout(() => {
      const free = !twinsOf(p).some((q) => Math.abs((q.pressedAt || 0) - at) <= ECHO_MS);
      if (free !== p.free) { p.free = free; sendSoon(); }
    }, ECHO_MS);
  }

  function changed(p) {
    const was = p.now;
    p.now = heldBy(p);
    const on = (s, i) => Math.abs(s.sticks[i]) > STICK;
    if ([...p.now.down].some((b) => !was.down.has(b)) || [0, 1].some((i) => on(p.now, i) && !on(was, i))) { pressed(p); onPress(keyOf(p)); }
    clearTimeout(p.wanted);
    if (off.has(keyOf(p)) && p.now.down.size === 1 && p.now.down.has(BUTTON.start)) p.wanted = setTimeout(() => onWanted(keyOf(p)), WANTED_MS);
    clearTimeout(p.stuck);
    if (p.now.down.size || p.now.sticks.some((v) => Math.abs(v) > 0.3)) {
      p.stuck = setTimeout(() => {
        log.debug(`[pads] ${p.shown.name}: held for a minute without a change, ignored until it's let go`);
        rest(p); p.now = heldBy(p); sendSoon();
      }, STUCK_MS);
      p.stuck.unref?.();
    }
    sendSoon();
  }

  function gone(n, p) {
    clearTimeout(p.stuck); clearTimeout(p.settle); clearTimeout(p.wanted);
    if (pads.get(n) !== p) return;
    pads.delete(n);
    if (p.ready) { log.info(`[pads] ${p.shown.name} unplugged (${count()})`); sendSoon(); }
  }
  const count = () => { const n = [...pads.values()].filter((p) => p.ready).length; return `${n} controller${n === 1 ? '' : 's'} now`; };

  function open(n, info, map) {
    const p = { info, map, shown: info, slot: null, buttons: [], axes: [], now: { down: new Set(), sticks: [0, 0, 0, 0] }, resting: new Set(), ready: false, free: true };
    pads.set(n, p);
    // (cat waits for the controller so the app never does.)
    p.child = spawn('cat', [path.join(DEV, `js${n}`)], { stdio: ['ignore', 'pipe', 'ignore'], env: childEnv });
    let left = Buffer.alloc(0);
    p.child.stdout.on('data', (d) => {
      left = left.length ? Buffer.concat([left, d]) : d;
      let i = 0;
      // Each event: when (4 bytes), how far (2), button or stick (1; 0x80 as well: how it was when opened), which (1).
      for (; i + 8 <= left.length; i += 8) {
        const v = left.readInt16LE(i + 4); const type = left[i + 6]; const which = left[i + 7];
        if (type & 1) p.buttons[which] = v; else if (type & 2) p.axes[which] = v / 32767;
        if (p.ready && !(type & 0x80)) changed(p);
      }
      left = left.subarray(i);
      if (!p.ready && !p.settle) {
        p.settle = setTimeout(() => { // (its first words are how it's resting)
          rest(p); p.ready = true; p.now = heldBy(p);
          readSlots();
          p.free = !twinsOf(p).length;
          for (const q of pads.values()) if (twinsOf(q).includes(p)) q.free = false; // (Steam just took it on)
          log.info(`[pads] ${p.shown.name} plugged in (${p.info.vendor}:${p.info.product}${p.slot != null ? ', through Steam' : ''}, buttons ${map.how}; ${count()})`);
          sendSoon();
        }, 50);
      }
    });
    p.child.on('error', () => gone(n, p));
    p.child.on('exit', () => { gone(n, p); scanSoon(); });
  }

  let slotsText = null;
  function readSlots() {
    const text = SLOTS.map((f) => read(f)).find(Boolean) || '';
    const fresh = text !== slotsText;
    slotsText = text;
    const slots = steamSlots(text);
    for (const p of pads.values()) {
      if (`${p.info.vendor}:${p.info.product}` !== '28de:11ff') continue;
      const slot = (/pad (\d+)$/.exec(p.info.name) || [])[1];
      const real = slots[slot];
      p.slot = slot != null ? Number(slot) : -1;
      p.shown = real && real.vid && real.pid ? { name: real.name || 'Controller', vendor: real.vid, product: real.pid } : p.info;
    }
    if (fresh) sendSoon();
  }

  function scan() {
    if (stopped) return;
    let names = [];
    try { names = fs.readdirSync(SYS); } catch { return; }
    for (const name of names) {
      const n = (/^js(\d+)$/.exec(name) || [])[1];
      if (n == null || pads.has(n)) continue;
      const info = look(n);
      const map = info.key ? mapFor(info) : null;
      if (!map) continue;
      try { fs.accessSync(path.join(DEV, `js${n}`), fs.constants.R_OK); } catch { continue; } // (just plugged in, or not ours to read: asked again soon)
      open(n, info, map);
    }
    readSlots();
  }
  let scanTimer = null;
  function scanSoon() { if (!stopped && !scanTimer) scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 300); }

  const api = {
    state: { pads: [], ids: [], off: [] },
    // What's plugged in, each kind once (a controller and Steam's copy of it are one).
    list() {
      const out = new Map();
      for (const p of pads.values()) if (p.ready && (!out.has(keyOf(p)) || p.slot != null)) out.set(keyOf(p), { key: keyOf(p), name: p.shown.name || 'Controller' });
      return [...out.values()];
    },
    setOff(keys) {
      const was = off;
      off = new Set(keys);
      // (Just switched on: whatever is held down now doesn't count until it's let go.)
      for (const p of pads.values()) if (p.ready && was.has(keyOf(p)) && !off.has(keyOf(p))) { rest(p); p.now = heldBy(p); }
      sendSoon();
    },
    start() {
      if (process.platform !== 'linux') return;
      scan();
      try { watcher = fs.watch(DEV, scanSoon); watcher.on('error', () => { watcher = null; }); } catch { /* looked at every few seconds anyway */ }
      api.timer = setInterval(scan, 5000);
      api.timer.unref?.();
    },
    stop() {
      stopped = true;
      clearInterval(api.timer);
      try { watcher?.close(); } catch { /* fine */ }
      for (const p of pads.values()) { clearTimeout(p.stuck); clearTimeout(p.wanted); try { p.child.kill(); } catch { /* gone */ } }
    },
  };
  return api;
}

module.exports = { createPads, mapFor, layOut, steamSlots, shapeOf };
