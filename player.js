'use strict';

// Plays Jellyfin files in mpv (Flatpak or regular install), full screen, as a playlist so episodes
// run one after another. The app talks to mpv through its JSON control socket: it hears where you
// are, which file is playing, and button presses mpv passes on; and it can tell mpv to seek, skip,
// pause or show a message.

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const visuals = require('./visuals');
const { createControls, timingWords } = require('./mpvcontrols');
const { lineAt } = require('./lyrics');

// Standard gamepad button numbers -> mpv's names for them.
const MPV_BUTTON = {
  0: 'GAMEPAD_ACTION_DOWN', 1: 'GAMEPAD_ACTION_RIGHT', 2: 'GAMEPAD_ACTION_LEFT', 3: 'GAMEPAD_ACTION_UP',
  4: 'GAMEPAD_LEFT_SHOULDER', 5: 'GAMEPAD_RIGHT_SHOULDER', 6: 'GAMEPAD_LEFT_TRIGGER', 7: 'GAMEPAD_RIGHT_TRIGGER',
  8: 'GAMEPAD_BACK', 9: 'GAMEPAD_START', 10: 'GAMEPAD_LEFT_STICK', 11: 'GAMEPAD_RIGHT_STICK',
  12: 'GAMEPAD_DPAD_UP', 13: 'GAMEPAD_DPAD_DOWN', 14: 'GAMEPAD_DPAD_LEFT', 15: 'GAMEPAD_DPAD_RIGHT', 16: 'GAMEPAD_GUIDE',
};

// What each mpv action does. "skip" is handled by the app (it knows where intros and credits are).
const MPV_COMMANDS = {
  pause: 'cycle pause',
  stop: 'script-message tv-overlay-stop', // the app asks "are you sure?" first
  subs: 'no-osd cycle sub; script-message tv-overlay-track sub', // (the app says which)
  audio: 'no-osd cycle audio; script-message tv-overlay-track audio',
  skip: 'script-message tv-overlay-skip',
  prev: 'playlist-prev',
  next: 'playlist-next',
  back10: 'seek -10',
  fwd30: 'seek 30',
  back60: 'seek -60',
  fwd60: 'seek 60',
  volup: 'no-osd add volume 5',
  voldown: 'no-osd add volume -5',
  time: 'script-message tv-overlay-time; script-message tv-overlay-help', // the time, and the buttons along the bottom
  sound: 'script-message tv-overlay-sound', // speakers: automatic, stereo, 5.1, 7.1
  visual: 'script-message tv-overlay-visual', // music and radio: the next picture (visualiser)
};

// The speaker layouts the sound button steps through (mpv's audio-channels).
const SOUND_CHOICES = [
  { value: 'auto-safe', name: 'Automatic' },
  { value: 'stereo', name: 'Stereo' },
  { value: '5.1', name: '5.1 surround' },
  { value: '7.1', name: '7.1 surround' },
];
const soundName = (v) => (SOUND_CHOICES.find((c) => c.value === v) || SOUND_CHOICES[0]).name;

// Can this mpv read a controller itself? Only builds made with SDL2 have --input-gamepad (Flathub's
// mpv doesn't, and mpv refuses to start at all when given an option it doesn't know). Asked once for
// each way of starting mpv, in the background. When it can't, the app reads the controller and
// passes each button on to mpv by name (see press() below), so your mpv buttons still work.
// (The options this mpv knows, asked once for each way of starting it: mpv --list-options.)
const optionLists = new Map();
function mpvOptions(how) {
  const key = [how.cmd, ...how.args].join(' ');
  if (!optionLists.has(key)) {
    optionLists.set(key, new Promise((resolve) => {
      let out = '';
      let child;
      try { child = spawn(how.cmd, [...how.args, '--list-options'], { stdio: ['ignore', 'pipe', 'ignore'], env: require('./apps').cleanEnv() }); } catch { resolve(''); return; }
      const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } resolve(out); }, 10000);
      child.stdout.on('data', (c) => { out += c; });
      child.on('error', () => { clearTimeout(timer); resolve(''); });
      child.on('close', () => { clearTimeout(timer); resolve(out); });
    }));
  }
  return optionLists.get(key);
}
// Signals that mean mpv crashed (a quit, ours or yours, ends without one, or with SIGTERM).
const CRASH_SIGNALS = ['SIGSEGV', 'SIGABRT', 'SIGBUS', 'SIGILL', 'SIGFPE', 'SIGTRAP'];
const canGamepad = (how) => mpvOptions(how).then((out) => /--input-gamepad\b/.test(out));

// The menus' lettering (Inter, in fonts/inter), for mpv's --osd-fonts-dir (mpv 0.38 and later).
// Flathub's mpv can't see the app's own folder, so it gets a copy in the folder they share.
const FONT_DIR = path.join(__dirname, 'fonts', 'inter');
function fontsFor(how) {
  if (how.via !== 'flatpak') return FONT_DIR;
  const dir = path.join(sharedDir(how.via), 'sofa-king-fonts');
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(FONT_DIR).filter((n) => n.endsWith('.ttf'))) {
      const to = path.join(dir, f);
      if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(path.join(FONT_DIR, f)).size) fs.copyFileSync(path.join(FONT_DIR, f), to);
    }
  } catch { return null; }
  return dir;
}

// How far each skip button goes, in seconds (Settings → Setup → Home servers → When playing in mpv).
const SEEK_DEFAULTS = { back10: 10, fwd30: 30, back60: 60, fwd60: 60 };
const SEEK_STEPS = [5, 10, 15, 20, 30, 45, 60, 120, 300, 600];
const seekCommand = (action, secs) => `seek ${action.startsWith('back') ? '-' : ''}${secs}`;

// mpv's own volume shortcuts, switched off: the volume keys (and mute) are the computer's volume,
// which Steam's "Steam button + stick" sends too, so mpv turned itself up or down as well; the
// wheel (a Steam Deck trackpad can scroll) the same. mpv's volume is the controller's (L2/R2 + ▲ ▼).
const NOT_MPV_VOLUME = ['VOLUME_UP', 'VOLUME_DOWN', 'MUTE', 'WHEEL_UP', 'WHEEL_DOWN', 'WHEEL_LEFT', 'WHEEL_RIGHT'];

// mpv's own overlays, switched off (owner, December 25, 2026: a key "made the old basic mpv overlay
// pop up and it won't auto close"): its keyboard shortcuts that put up its old control bar (Delete),
// the time in the corner (Shift+O), stats (I, ?, i), its command line (`), its pop-up menus (g and
// a letter, Ctrl+P, right-click, the menu key) or plain lists (F8, F9). Most stay until the same key
// is pressed again. o and P (the time, briefly) show the app's own time instead.
const NOT_MPV_OVERLAYS = ['DEL', 'O', 'I', 'i', '?', '`', 'F8', 'F9', 'Ctrl+p', 'MENU', 'Shift+F10', 'MBTN_RIGHT',
  ...'psSavtcelLdhwbrm'.split('').map((k) => `g-${k}`)];
const MPV_TIME_KEYS = ['o', 'P'];
// mpv's own keys for moving the subtitles (z sooner, x or Shift+Z later): the app says how far.
const MPV_TIMING_KEYS = { z: -0.1, Z: 0.1, x: 0.1 };

// The keyboard in mpv, when the app does the menus: each key is a controller button (mpvcontrols.js),
// so both work alike. (mpv's own Enter went to the next file, and its Escape only left full screen.)
const MPV_KEYS = { ENTER: 0, KP_ENTER: 0, ESC: 1, BS: 1, DEL: 2, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, TAB: 'menu', F10: 'menu', s: 'skip' };
function keyLines(bindings, kind) {
  const out = [];
  for (const [key, to] of Object.entries(MPV_KEYS)) {
    const b = to === 'menu' ? bindings.menu ?? bindings.menu2 : to === 'skip' ? bindings.skip : to;
    if (b != null) out.push(`${key} ${b >= 12 && b <= 15 ? 'repeatable ' : ''}script-message tv-overlay-key ${b}`);
  }
  if (kind === 'live') out.push('PGUP playlist-prev', 'PGDWN playlist-next'); // (as up and down the guide)
  return out;
}

function inputConf(bindings, seeks = {}, keys = null) {
  return Object.entries(bindings)
    .filter(([action, b]) => MPV_COMMANDS[action] && MPV_BUTTON[b])
    .map(([action, b]) => `${MPV_BUTTON[b]} ${action in SEEK_DEFAULTS ? seekCommand(action, SEEK_STEPS.includes(seeks[action]) ? seeks[action] : SEEK_DEFAULTS[action]) : MPV_COMMANDS[action]}`)
    .concat(NOT_MPV_VOLUME.map((k) => `${k} ignore`))
    .concat(NOT_MPV_OVERLAYS.map((k) => `${k} ignore`))
    .concat(keys ? keyLines(bindings, keys) : [])
    .concat(MPV_TIME_KEYS.map((k) => `${k} script-message tv-overlay-time`))
    .concat(Object.entries(MPV_TIMING_KEYS).map(([k, by]) => `${k} no-osd add sub-delay ${by}`))
    .join('\n') + '\n';
}

// A folder both we and mpv can see. Flatpak apps always share $XDG_RUNTIME_DIR/app/<id> with the host.
function sharedDir(via) {
  const runtime = process.env.XDG_RUNTIME_DIR || os.tmpdir();
  const dir = via === 'flatpak' ? path.join(runtime, 'app', 'io.mpv.Mpv') : runtime;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const { escapeAss, alpha, C, setColors, panel, scrimBottom, text, textWidth, badge, hints, icon, fill, roundRect, circle, ring, topBar, progress, seekPanel, FONT, DISPLAY } = require('./osd');

// ------------------------------------------------------------------ the buttons, as a grid
//
// Each button as a controller badge with what it does beside it, four to a line, on the darkening
// that rises from the bottom (osd.js). items: [{ keys: ['A'], label: 'Pause' }]. bottom: the grid's
// lowest line. k: 0..1, how far it has faded in.
function buttonGrid(items, bottom, k) {
  const COLS = 4; const CELL = 288; const LINE = 46;
  const rows = Math.ceil(items.length / COLS);
  const out = [];
  items.forEach((it, i) => {
    let x = 64 + (i % COLS) * CELL;
    const y = bottom - (rows - 1 - Math.floor(i / COLS)) * LINE;
    for (const key of it.keys) { const b = badge(key, x, y, k, 28); out.push(b.ass); x += b.w + 6; }
    out.push(text(it.label, { x: x + 6, y, an: 4, fs: 19, w: 500, a: alpha(0x00, k) }));
  });
  return { ass: out.join('\n'), top: bottom - (rows - 1) * LINE - 14 };
}

// The buttons along the bottom (when mpv reads the controller itself): the grid, and how to bring
// it back underneath. Rises a little as it fades in.
function helpPanel(items, footer, k) {
  const lift = Math.round((1 - k) * 10);
  const grid = buttonGrid(items, 640 + lift, k);
  const out = [scrimBottom(grid.top - 140, k), grid.ass];
  if (footer) out.push(text(footer, { x: 640, y: 690 + lift, an: 5, fs: 16, w: 500, color: C.dim, a: alpha(0x00, k) }));
  return out.join('\n');
}

// The trigger menu (while L2 or R2 is held): what's playing at the top, the progress at the
// bottom (as in the menu), and every button between, as a badge with what it does.
// info: { title, kind, position, duration }.
function triggerPanel(items, footer, info, k) {
  const hasBar = info.duration > 0 && info.kind !== 'live' && info.kind !== 'station';
  const grid = buttonGrid(items, hasBar ? 532 : 610, k);
  // (The whole picture dims a little behind it, as an info panel does in other players.)
  const out = [`{\\an7\\pos(0,0)\\bord0\\shad0\\1c&H000000&\\1a${alpha(0xA0, k)}\\p1}m -20 -20 l 1300 -20 l 1300 740 l -20 740{\\p0}`, topBar(info, k), scrimBottom(grid.top - 170, k), grid.ass];
  if (hasBar) out.push(progress(info, 584, k));
  if (footer) out.push(text(footer, { x: 640, y: 690, an: 5, fs: 16, w: 500, color: C.dim, a: alpha(0x00, k) }));
  return out.join('\n');
}

// A short note at the top (the speaker layout you just picked): a pill of dark glass.
function toastPanel(lines, k) {
  const widths = lines.map((l, i) => textWidth(l, i ? 17 : 22, i ? 500 : 600));
  const w = Math.min(1100, Math.max(240, ...widths) + 64);
  const h = lines.length > 1 ? 30 + lines.length * 27 : 54;
  const x0 = (1280 - w) / 2;
  const y0 = 36 - Math.round((1 - k) * 10);
  const out = [panel(x0, y0, w, h, lines.length > 1 ? 22 : 27, k, 0x14)];
  lines.forEach((l, i) => out.push(text(l, {
    x: 640, y: lines.length > 1 ? y0 + 29 + i * 27 : y0 + h / 2, an: 5, fs: i ? 17 : 22, w: i ? 500 : 600,
    color: i ? C.dim : C.white, a: alpha(0x00, k),
  })));
  return out.join('\n');
}

// A note while watching ("Stop watching?", "Skip the intro", a channel that won't play): a card of
// dark glass in the bottom-right corner (out of the way of subtitles), or, with center, in the
// middle over a dimmed picture ("Are you still watching?"). note: { title, sub (a line or lines),
// keys: [[['B'], 'Stop'], ...], center }. A plain string works too: its first line is the title.
function asNote(note) {
  if (typeof note !== 'string') return note || {};
  const [title, ...sub] = note.split('\n');
  return { title, sub };
}
const hintsWidth = (list, size) => list.reduce((s, [keys, label]) => s + keys.length * (size + 5) + 6 + textWidth(label, Math.round(size * 0.68), 500), 0) + (list.length - 1) * 26;
// A music video's card, as MTV had them: white lettering low in the bottom-left corner, nothing
// behind it. Artist, "song", album, lines too long for the screen made smaller. raised: above the
// menu or the seek line while one is up.
function songPanel({ artist, song, album }, k, raised = false) {
  const lines = [[artist, 30, 700], [`\u201c${song}\u201d`, 27, 600], ...(album ? [[album, 23, 500]] : [])]
    .map(([s, fs, w]) => { const wide = textWidth(s, fs, w); return { s, w, fs: wide > 1080 ? Math.max(15, Math.floor(fs * 1080 / wide)) : fs }; });
  let y = (raised ? 560 : 662) - lines.length * 36 + 18;
  const out = [];
  for (const l of lines) { out.push(text(l.s, { x: 72, y, an: 4, fs: l.fs, w: l.w, color: C.white, a: alpha(0x00, k) })); y += 36; }
  return out.join('\n');
}

function notePanel(raw, k) {
  const n = asNote(raw);
  if (n.center) return askPanel(n, k);
  const sub = [].concat(n.sub || []).filter(Boolean);
  const keys = n.keys || [];
  const ksz = 26;
  const lines = [];
  if (n.title) lines.push({ s: n.title, fs: 22, w: 600, color: C.white, h: 30 });
  for (const l of sub) lines.push({ s: l, fs: 17, w: 500, color: C.dim, h: 24 });
  const textW = Math.max(0, ...lines.map((l) => textWidth(l.s, l.fs, l.w)));
  const keysW = keys.length ? hintsWidth(keys, ksz) : 0;
  const pad = 24;
  const w = Math.min(620, Math.max(textW, keysW) + pad * 2);
  const h = lines.reduce((s, l) => s + l.h, 0) + (keys.length ? ksz + (lines.length ? 14 : 0) : 0) + 32;
  const x0 = 1280 - 48 - w + Math.round((1 - k) * 12);
  const y0 = 590 - h;
  const pill = !lines.length; // (just a button: "Y Skip the intro")
  const out = [panel(x0, y0, w, h, pill ? h / 2 : 20, k, 0x14)];
  // A thin line of the theme's colour down the left edge: it's a note, not part of the picture.
  if (!pill) out.push(fill(roundRect(x0 + 10, y0 + 14, 3, h - 28, 1.5), C.accent, alpha(0x10, k)));
  let y = y0 + 16;
  for (const l of lines) {
    out.push(text(l.s, { x: x0 + pad, y: y + l.h / 2, an: 4, fs: l.fs, w: l.w, color: l.color, a: alpha(0x00, k) }));
    y += l.h;
  }
  if (keys.length) {
    if (lines.length) y += 14;
    out.push(hints(keys, x0 + pad + keysW / 2, y + ksz / 2, k, ksz));
  }
  return out.join('\n');
}

// A question that stops the picture ("Are you still watching?"): the picture dims well down, and a
// big card in the middle says why it paused, with a large pause sign in the theme's colour and
// the buttons to answer. note: { title, eyebrow, sub, keys, icon }.
function askPanel(n, k) {
  const sub = [].concat(n.sub || []).filter(Boolean);
  const keys = n.keys || [];
  const ksz = 34;
  const keysW = keys.length ? hintsWidth(keys, ksz) : 0;
  const textW = Math.max(textWidth(n.title || '', 44, 700), ...sub.map((l) => textWidth(l, 21, 500)));
  const w = Math.min(980, Math.max(600, textW, keysW) + 112);
  const iconR = 40;
  const h = 44 + iconR * 2 + 26 + (n.eyebrow ? 30 : 0) + 56 + sub.length * 32 + (keys.length ? 34 + ksz : 0) + 44;
  const x0 = (1280 - w) / 2;
  const y0 = (720 - h) / 2 + Math.round((1 - k) * 14);
  const a = alpha(0x00, k);
  const out = [
    `{\\an7\\pos(0,0)\\bord0\\shad0\\1c&H000000&\\1a${alpha(0x48, k)}\\p1}m -20 -20 l 1300 -20 l 1300 740 l -20 740{\\p0}`,
    panel(x0, y0, w, h, 30, k, 0x08),
    // (A ring of the theme's colour round the card, so it doesn't read as part of the film.)
    fill(ring(x0 - 1, y0 - 1, w + 2, h + 2, 31, 2), C.accent, alpha(0x30, k)),
  ];
  let y = y0 + 44;
  const cx = 640;
  out.push(fill(circle(cx, y + iconR, iconR + 10), C.accent, alpha(0xC8, k), '\\blur6'));
  out.push(fill(circle(cx, y + iconR, iconR), C.accent, a));
  out.push(icon(n.icon || 'pause', cx - 22, y + iconR - 22, C.ink, a, 44));
  y += iconR * 2 + 26;
  if (n.eyebrow) { out.push(text(n.eyebrow.toUpperCase(), { x: cx, y: y + 12, an: 5, fs: 17, w: 700, color: C.accent, a, extra: '\\fsp3' })); y += 30; }
  out.push(text(n.title || '', { x: cx, y: y + 26, an: 5, fs: 44, w: 700, color: C.white, a, font: DISPLAY }));
  y += 56;
  for (const l of sub) { out.push(text(l, { x: cx, y: y + 16, an: 5, fs: 21, w: 500, color: C.dim, a })); y += 32; }
  if (keys.length) { y += 34; out.push(hints(keys, cx, y + ksz / 2, k, ksz)); }
  return out.join('\n');
}

// The volume, when it changes: a pill at the top with a speaker, a line filling up and the number.
function volumePanel(v, k) {
  const w = 300; const h = 54; const x0 = (1280 - w) / 2; const y0 = 36 - Math.round((1 - k) * 10);
  const a = alpha(0x00, k);
  const part = Math.max(0, Math.min(1, v / 100));
  const over = v > 100 ? Math.min(1, (v - 100) / 30) : 0;
  const bx = x0 + 62; const bw = w - 62 - 70; const cy = y0 + h / 2;
  return [
    panel(x0, y0, w, h, 27, k, 0x14),
    icon('speakers', x0 + 24, cy - 12, v <= 0 ? C.dim : C.white, a, 24),
    fill(roundRect(bx, cy - 2, bw, 4, 2), C.white, alpha(0xC8, k)),
    part > 0 ? fill(roundRect(bx, cy - 2, Math.max(4, bw * part), 4, 2), C.accent, a) : '',
    over > 0 ? fill(roundRect(bx + bw - bw * 0.3 * over, cy - 2, bw * 0.3 * over, 4, 2), C.white, a) : '',
    text(`${Math.round(v)}%`, { x: x0 + w - 24, y: cy, an: 6, fs: 20, w: 600, color: C.white, a }),
  ].join('\n');
}

function connect(socketPath, onMessage, watch = []) {
  let sock = null;
  let buffer = '';
  let closed = false;
  let nextId = 100;
  const queue = [];

  const waiting = new Map(); // request id -> resolve, for ask()
  // (A command as text, as in input.conf, is sent as a plain line: mpv reads it the same way, with
  // ${property} filled in. Those get no answer.)
  const send = (command) => {
    const id = nextId++;
    const line = typeof command === 'string' ? `${command.replace(/[\r\n]/g, ' ')}\n` : JSON.stringify({ command, request_id: id }) + '\n';
    if (sock) sock.write(line); else queue.push(line);
    return id;
  };
  // A question for mpv (a property's value, say): resolves with its answer, or null.
  const ask = (command) => new Promise((resolve) => {
    const id = send(command);
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve(null); }, 3000);
  });

  const attempt = (triesLeft) => {
    if (closed) return;
    const s = net.createConnection(socketPath);
    s.on('connect', () => {
      sock = s;
      ['time-pos', 'pause', 'duration', 'playlist-pos', 'height', ...watch].forEach((name, i) => {
        s.write(JSON.stringify({ command: ['observe_property', i + 1, name] }) + '\n');
      });
      while (queue.length) s.write(queue.shift());
    });
    s.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; /* not JSON */ }
        if (msg.request_id != null && waiting.has(msg.request_id)) {
          const resolve = waiting.get(msg.request_id);
          waiting.delete(msg.request_id);
          resolve(msg.error === 'success' ? msg.data : null);
          continue;
        }
        onMessage(msg);
      }
    });
    s.on('error', () => {
      // mpv creates the socket a moment after it starts.
      if (!sock && triesLeft > 0) setTimeout(() => attempt(triesLeft - 1), 300);
    });
  };
  attempt(60);
  return { send, ask, close: () => { closed = true; if (sock) sock.destroy(); } };
}

// entries: [{ url, title, start? }]. Callbacks:
//   onFileStart(index)                 a playlist entry started
//   onFileEnd(index, reason, position)  it ended ('eof' = played to the end)
//   onState({ position, paused, duration, index })
//   onMessage(args)                    a script-message from a button
//   onExit(error)                      mpv closed
//   onPlaying(index)                   it's open and starting (optional)
//   onSeam(position)                   one video ran into the next inside the same stream (optional)
//   onDry()                            it ran out of video and is waiting for more (optional)
//   loadingText(index)                 text under the loading animation (optional)
//   onMetadata(tags)                   the stream's tags changed: a radio station's "now playing" (optional)
//   onPadless()                        this mpv can't read the controller: the app should pass
//                                      buttons on with press() while it plays (optional)
//   onSound(value)                     the speaker layout was changed with the sound button (optional)
//   onVisual(id)                       the picture for music was changed with its button (optional)
//   onShow(show)                       album art / song details switched on or off in mpv's menu (optional)
// help: [{ keys: ['A'], label: 'Pause' }] for the panel of buttons, helpFooter: the line under it.
// sound: the speaker layout to start with ('auto-safe', 'stereo', '5.1', '7.1').
// motion: false when Animations are off (the panels appear and go without fading).
// seeks: { back10, fwd30, back60, fwd60 } seconds for the skip buttons. rewindOnResume: after a
// pause, carry on from a second earlier.
// kind: 'video', 'live', 'song' or 'station' (what the menu offers). links(index): a promise of the
// title's pages [{ name, url }] for the menu's QR codes (films and shows). appPad: the app reads the
// controller and drives mpv (the menu, the hold buttons); false lets mpv read it itself, if it can.
// volume: mpv's volume to start at (0–130; null: mpv's own). onVolume(v): it changed (to keep).
// subTimingOf(index): how that file's subtitles were moved before, { delay, speed } (seconds, and how
// fast they run), or null; each file starts there, not where the last one was left.
// onSubTiming(index, { delay, speed }): they were moved (to keep).
// visual: for music and radio, the picture to show (visuals.js: 'cover', 'bars', … 'off'); null
// for films. cover(index): a promise of the cover picture's path on disk for that entry, or null.
// show: { cover, words } the album art over the picture, and the song's details (both on by default).
function play({ how, entries, startIndex = 0, token, tokenHeader = 'X-Emby-Token', screenArgs = [], bindings, help = [], helpFooter = '', sound = 'auto-safe', motion = true, seeks, rewindOnResume = false, visual = null, cover, lyrics: lyricsFor, karaoke = false, show: showStart = null, onShow, kind = 'video', links, liveInfo = null, appPad = true, padHint = null, colors = null, volume = null, onVolume, keyboard = () => false, onKeys, subTimingOf = null, onSubTiming, autoplay, onFileStart, onFileEnd, onState, onMessage, onExit, onPlaying, onSeam, onDry, onMetadata, onPadless, onSound, onVisual, loadingText, logFile, log }) {
  setColors(colors); // (the theme's colours for the panels: Settings → Interface)
  const dir = sharedDir(how.via);
  const id = `tv-overlay-${process.pid}-${Date.now()}`;
  const socketPath = path.join(dir, `${id}.sock`);
  const confPath = path.join(dir, 'tv-overlay-input.conf');
  fs.writeFileSync(confPath, inputConf(bindings, seeks, appPad ? kind : null));

  const files = [];
  entries.forEach((e) => {
    // Per-file options: each episode gets its own title; the first one may start partway.
    files.push('--{', `--force-media-title=${e.title}`);
    if (e.start > 0) files.push(`--start=${Math.floor(e.start)}`);
    for (const o of e.opts || []) files.push(o);
    files.push(e.url, '--}');
  });

  const args = [
    ...how.args,
    '--fs',
    ...screenArgs, // the same screen as the TV app
    '--ontop', // above the TV app, which waits full screen underneath (and is there when mpv closes)
    '--force-window=immediate',
    '--osd-bar=no', // (mpv's own seek bar: the app draws its own, see showSeek)
    `--input-conf=${confPath}`,
    `--input-ipc-server=${socketPath}`,
    // Jellyfin needs its token on every request; live channels from other places must not get it.
    ...(token ? [`--http-header-fields=${tokenHeader}: ${token}`] : []),
    ...(SOUND_CHOICES.some((c) => c.value === sound) && sound !== 'auto-safe' ? [`--audio-channels=${sound}`] : []),
    ...(Number.isFinite(volume) && volume >= 0 && volume <= 130 ? [`--volume=${Math.round(volume)}`] : []),
    // Films, shows and clips whose files say how loud they are (ReplayGain tags) play at an even
    // loudness; files without the tags play as they are.
    ...(kind === 'video' ? ['--replaygain=track'] : []),
    // (Music: the picture is there from the start; see visualStart below.)
    `--playlist-start=${startIndex}`,
    // Autoplay off: stop (paused) at the end of each episode instead of moving on.
    ...(autoplay ? [] : ['--keep-open=always']),
    // Debug logging on: mpv writes its own detailed log (why a stream wouldn't open, and so on).
    ...(logFile ? [`--log-file=${logFile}`] : []),
    ...files,
  ];

  const state = { position: null, paused: false, duration: null, index: startIndex };
  let current = null; // index of the file playing now
  let again = false; // asked to play the entry it's on again (mpv's position won't change)
  let closedEarly = false; // the file before was closed off when the next one started (see playlist-pos)
  let started = false; // mpv got as far as talking to us (so a later error exit isn't "failed to start")

  // A file of the list starts (index i).
  let subTimingFrom = Infinity; // (changes before this are the file starting, not you)
  // Words shown much sooner have to be read from further on in the film than mpv usually reads
  // ahead (150 MB: under a minute of a big one), or nothing shows. Then it reads as far as needed,
  // up to 1 GB.
  let readAhead = false;
  async function readSubsAhead() {
    if (kind !== 'video') return;
    // (A film mpv opened before we were connected told us its length too early to be kept: ask.)
    const i = current;
    if (state.duration == null) { const v = await ipc.ask(['get_property', 'duration']); if (i === current && state.duration == null && v > 0) state.duration = v; }
    const d = state.duration;
    if (!(d > 0)) return;
    const own = (t) => (t - (state.subDelay || 0)) / (state.subSpeed || 1);
    const ahead = Math.max(own(0), own(d) - d);
    if (ahead < 10) { if (readAhead) { readAhead = false; ipc.send(['set_property', 'demuxer-max-bytes', 150 * 1024 ** 2]); } return; }
    const size = await ipc.ask(['get_property', 'file-size']);
    const want = size > 0 ? (size / d) * (ahead + 30) * 1.5 : 512 * 1024 ** 2;
    readAhead = true;
    ipc.send(['set_property', 'demuxer-max-bytes', Math.round(Math.min(1024 ** 3, Math.max(150 * 1024 ** 2, want)))]);
  }
  function beginFile(i) {
    current = i;
    state.position = null;
    state.duration = null;
    const { delay = 0, speed = 1 } = (subTimingOf && subTimingOf(i)) || {};
    if (delay !== (state.subDelay || 0)) ipc.send(['set_property', 'sub-delay', delay]);
    if (speed !== (state.subSpeed || 1)) ipc.send(['set_property', 'sub-speed', speed]);
    state.subDelay = delay; state.subSpeed = speed;
    subTimingFrom = Date.now() + 1000;
    if (controls) controls.newFile();
    readSubsAhead();
    startLoading(current);
    visualFile(current);
    lyricsFile(current);
    onFileStart(current);
  }

  let rate = null; let seamAt = 0; // (onSeam: the frame rate, and when it last moved)
  // A key on the keyboard, as the controller button it stands for. Held arrows repeat, no faster than
  // the D-pad does.
  let lastKey = { button: null, at: 0, sent: 0 };
  function keyPressed(button) {
    if (!controls || !Number.isInteger(button)) return;
    if (onKeys) onKeys();
    const now = Date.now();
    const again = button >= 12 && lastKey.button === button && now - lastKey.at < 260;
    if (again && now - lastKey.sent < 90) { lastKey.at = now; return; }
    lastKey = { button, at: now, sent: now };
    controls.input(button, again ? 'repeat' : 'down');
    controls.input(button, 'up');
  }
  const ipc = connect(socketPath, (msg) => {
    started = true;
    if (msg.event === 'property-change') {
      if (msg.name === 'time-pos' && typeof msg.data === 'number') { state.position = msg.data; lyricsTick(); }
      else if (msg.name === 'pause') {
        const was = state.paused;
        state.paused = Boolean(msg.data);
        // Paused: the buttons show (and stay until you carry on), so they're easy to look up.
        if (controls) controls.refresh();
        // (Not when the app reads the controller: there the trigger menu shows the buttons.)
        if (state.paused && !was && loadedOnce && !controls) showHelp(0);
        else if (!state.paused && was) {
          hideHelp();
          // (A second back, so you don't miss the words you paused on.)
          if (rewindOnResume) ipc.send(['seek', -1, 'relative+exact']);
        }
      }
      else if (msg.name === 'duration' && typeof msg.data === 'number') {
        const first = state.duration == null; state.duration = msg.data;
        if (first) readSubsAhead(); // (subtitles moved last time)
      }
      else if (msg.name === 'sub-delay') {
        // (Moved with the keyboard; the timing panel tells us itself, below.)
        if (typeof msg.data !== 'number' || Date.now() < subTimingFrom || current == null) return;
        const by = Math.round(msg.data * 1000) / 1000;
        if (by === (state.subDelay || 0)) return;
        state.subDelay = by;
        subsMoved();
        showPanel(TOAST_ID, (k) => toastPanel([`Subtitles: ${timingWords(by, state.subSpeed)}`], k), 2500);
      }
      else if (msg.name === 'volume') {
        if (typeof msg.data !== 'number') return;
        // (Not the first answer, which is just where it starts.)
        if (state.volume != null && Math.round(msg.data) !== Math.round(state.volume)) { const v = msg.data; showPanel(TOAST_ID, (k) => volumePanel(v, k), 1500); }
        state.volume = msg.data;
        if (onVolume) onVolume(Math.round(msg.data));
        return;
      }
      else if (msg.name === 'estimated-vf-fps') {
        // Steady all through a video; where two were joined into one stream, the frames don't quite
        // meet, and it moves.
        const v = msg.data; const now = Date.now();
        if (typeof v !== 'number' || !(v > 0)) { rate = null; return; }
        if (rate && Math.abs(v / rate.v - 1) <= 0.0015) return;
        const steady = rate && now - rate.at > 3000 && now - seamAt > 12000;
        rate = { v, at: now };
        if (steady && current != null && !state.paused) { seamAt = now; onSeam(state.position); }
        return;
      }
      else if (msg.name === 'paused-for-cache') { if (msg.data === true && current != null && onDry) onDry(); return; }
      else if (msg.name === 'media-title') { state.title = typeof msg.data === 'string' ? msg.data : ''; return; }
      else if (msg.name === 'chapter-list') { state.chapters = Array.isArray(msg.data) ? msg.data.map((c) => c && c.time).filter((t) => typeof t === 'number') : []; return; }
      else if (msg.name === 'height') state.height = typeof msg.data === 'number' ? msg.data : null;
      else if (msg.name === 'metadata') { if (onMetadata) onMetadata(msg.data && typeof msg.data === 'object' ? msg.data : {}); return; }
      else if (msg.name === 'playlist-pos' && typeof msg.data === 'number' && msg.data >= 0) {
        state.index = msg.data;
        if (current !== msg.data) {
          // Normally mpv reports the old file ending first; if not (skipping to another one), close
          // it off here, and the late "ended" that follows is about the old one, not this one.
          if (current != null) { onFileEnd(current, 'stop', state.position, state.duration); closedEarly = true; }
          beginFile(msg.data);
        }
        return;
      }
      if (current != null) onState({ ...state, index: current });
    } else if (msg.event === 'start-file') {
      closedEarly = false; // (from here on, an "ended" is about the file now playing)
      // The same entry started again (a live channel tuned in again, asked for by us): mpv's position
      // didn't change, so it said nothing; it's the one it was on. (Here, not only once it's loaded: one that
      // fails to open must still be reported as that file ending.)
      // (mpv may start the next entry for a blink before going back, so this stays until the one asked for
      // has loaded or failed: forgotten too soon, a channel that didn't open went unnoticed, and mpv
      // carried on to the next channel.)
      if (again && current == null && state.index != null) beginFile(state.index);
    } else if (msg.event === 'end-file') {
      if (log) log.debug(`[mpv] file ${closedEarly ? '(the one before)' : current} ended: ${msg.reason}${msg.file_error ? ` (${msg.file_error})` : ''}`);
      // "redirect": mpv read it as a list and is opening what's in it; the file isn't done yet.
      if (msg.reason === 'redirect') return;
      if (closedEarly) { closedEarly = false; return; }
      if (msg.reason === 'error') again = false;
      if (current != null) {
        onFileEnd(current, msg.reason, state.position, state.duration);
        current = null;
      }
    } else if (msg.event === 'seek') {
      showSeek(1800);
    } else if (msg.event === 'client-message') {
      const args = msg.args || [];
      if (args[0] === 'tv-overlay-key') return keyPressed(Number(args[1]));
      if (args[0] === 'tv-overlay-time') return showSeek(4000, true);
      if (args[0] === 'tv-overlay-help') return showHelp(state.paused ? 0 : HELP_MS);
      if (args[0] === 'tv-overlay-sound') return nextSound();
      if (args[0] === 'tv-overlay-visual') return nextVisual();
      if (args[0] === 'tv-overlay-track') return sayTrack(args[1]);
      onMessage(args);
    } else if (msg.event === 'file-loaded') {
      // The same entry played again (a live channel tuned in again): mpv's position didn't change,
      // so it said nothing about it; the file is the one it was on. (By now a real change of
      // position has always been reported.)
      if (current == null && state.index != null) { beginFile(state.index); closedEarly = false; }
      again = false;
      // The stream is open: pictures are about to appear.
      stopLoading();
      // The first time, the buttons show for a few seconds.
      // (When the app reads the controller, a short note on how to get at everything instead.)
      if (!loadedOnce) { loadedOnce = true; if (controls) { if (padHint) showPanel(TOAST_ID, (k) => toastPanel(padHint, k), 5000); } else showHelp(HELP_MS); }
      visualLoaded(current);
      if (current != null && onPlaying) onPlaying(current);
    }
  }, ['media-title', 'volume', 'chapter-list', 'sub-delay', ...(onMetadata ? ['metadata'] : []), ...(onSeam ? ['estimated-vf-fps'] : []), ...(onDry ? ['paused-for-cache'] : [])]);

  // While a file (or a live channel) is opening, a little animation, so you know it's coming.
  // Drawn with mpv's osd-overlay (styled text straight to the screen). show-text can't be used for
  // this: commands sent over the control socket don't expand ${osd-ass-cc}, so the styling codes
  // would show up as text.
  const OVERLAY_ID = 63;
  let spin = null;
  function startLoading(i) {
    stopLoading();
    if (!loadingText) return;
    const text = loadingText(i);
    if (!text) return;
    let frame = 0;
    const tick = () => {
      // Three dots, one lit at a time, big and centred, with what's loading underneath.
      // (In the theme's accent colour; the lit one glows.)
      const dots = [0, 1, 2].map((d) => (d === frame % 3 ? `{\\alpha&H00&\\1c&H${C.accent}&\\bord3\\3c&H${C.accent}&\\3a&HA0&\\blur4}●` : `{\\alpha&HB0&\\1c&H${C.text}&\\bord0\\blur0}●`)).join('{\\bord0}  ');
      ipc.send({
        name: 'osd-overlay', id: OVERLAY_ID, format: 'ass-events', res_x: 1280, res_y: 720,
        data: `{\\an5}{\\fs56}{\\bord0}{\\shad0}${dots}{\\alpha&H00&}\\N{\\fs30}${escapeAss(text)}`,
      });
      frame += 1;
    };
    tick();
    spin = setInterval(tick, 300);
  }
  function stopLoading() {
    if (!spin) return;
    clearInterval(spin);
    spin = null;
    ipc.send({ name: 'osd-overlay', id: OVERLAY_ID, format: 'none', data: '' });
  }

  // ---- panels that fade in and out: the buttons (along the bottom) and notes (at the top)
  const HELP_ID = 60;
  const TOAST_ID = 61;
  const NOTE_ID = 67;
  const HELP_MS = 7000;
  let loadedOnce = false;
  const panels = new Map(); // overlay id -> { k, draw, anim, hide }
  function drawPanel(id, p) {
    ipc.send({ name: 'osd-overlay', id, format: 'ass-events', res_x: 1280, res_y: 720, data: p.draw(p.k) });
  }
  function fadePanel(id, p, to, done) {
    clearInterval(p.anim);
    if (!motion) { p.k = to; if (to) drawPanel(id, p); if (done) done(); return; }
    p.anim = setInterval(() => {
      p.k = to > p.k ? Math.min(to, p.k + 0.25) : Math.max(to, p.k - 0.25); // about 160 ms
      if (p.k > 0) drawPanel(id, p);
      if (p.k === to) { clearInterval(p.anim); if (done) done(); }
    }, 40);
  }
  // ms: how long it stays (0: until hidden).
  function showPanel(id, draw, ms) {
    const p = panels.get(id) || { k: 0 };
    panels.set(id, p);
    p.draw = draw;
    clearTimeout(p.hide);
    if (p.k > 0) drawPanel(id, p); // (already showing: new contents straight away)
    fadePanel(id, p, 1);
    if (ms) p.hide = setTimeout(() => hidePanel(id), ms);
  }
  function hidePanel(id) {
    const p = panels.get(id);
    if (!p) return;
    clearTimeout(p.hide);
    fadePanel(id, p, 0, () => ipc.send({ name: 'osd-overlay', id, format: 'none', data: '' }));
  }
  function showHelp(ms) {
    if (!help.length) return;
    showPanel(HELP_ID, (k) => helpPanel(help, helpFooter, k), ms);
  }
  function hideHelp() { hidePanel(HELP_ID); }
  // After skipping (and the time button): the progress line for a moment, kept up to date, in
  // place of mpv's own bar. Not while the menu or the trigger menu already shows it.
  // Subtitles move up while controls are along the bottom (and back down after), so the two
  // don't sit on top of each other. who: what's showing ('seek', 'menu'). (Not the trigger menu: it leaves them room at the bottom.)
  const subLift = new Set(); let lifted = false; let subBase = null;
  async function liftSubs(who, on) {
    if (on) subLift.add(who); else subLift.delete(who);
    const want = subLift.size > 0;
    if (want === lifted) return;
    lifted = want;
    drawLyrics(true); // (the lyrics step aside while the controls are along the bottom)
    if (subBase == null) { const v = await ipc.ask(['get_property', 'sub-pos']); subBase = typeof v === 'number' ? v : 100; }
    ipc.send(['set_property', 'sub-pos', lifted ? Math.min(subBase, 74) : subBase]);
  }
  const SEEK_ID = 64;
  let seekTick = null; let seekEnd = 0;
  const seekInfo = () => ({ title: state.title, kind, position: state.position, duration: state.duration, chapters: state.chapters });
  function showSeek(ms, always = false) {
    if (kind === 'live' || kind === 'station' || !(state.duration > 0)) return;
    if (triggerTick || (controls && controls.mode !== 'normal')) return;
    if (!always && !controls && panels.get(HELP_ID) && panels.get(HELP_ID).k > 0) return;
    seekEnd = Date.now() + ms;
    showPanel(SEEK_ID, (k) => seekPanel(seekInfo(), k), ms);
    liftSubs('seek', true);
    clearInterval(seekTick);
    seekTick = setInterval(() => {
      if (Date.now() > seekEnd) { clearInterval(seekTick); seekTick = null; liftSubs('seek', false); return; }
      const p = panels.get(SEEK_ID); if (p && p.k >= 1) drawPanel(SEEK_ID, p);
    }, 250);
  }
  function hideSeek() { clearInterval(seekTick); seekTick = null; hidePanel(SEEK_ID); liftSubs('seek', false); }

  // The trigger menu: the same place as the button panel, kept up to date while it's showing.
  let triggerTick = null;
  function showTrigger(on) {
    clearInterval(triggerTick); triggerTick = null;
    if (!on) { hidePanel(HELP_ID); drawLyrics(true); return; }
    hidePanel(TOAST_ID); hideSeek();
    setTimeout(() => drawLyrics(true), 0); // (once triggerTick is set, below)
    const draw = () => showPanel(HELP_ID, (k) => triggerPanel(help, helpFooter, { title: state.title, kind, position: state.position, duration: kind === 'live' || kind === 'station' ? 0 : state.duration, chapters: state.chapters, live: liveInfo && current != null ? liveInfo(current) : null }, k), 0);
    draw();
    triggerTick = setInterval(draw, 1000);
  }

  // ---- speakers: the sound button steps through automatic, stereo, 5.1 and 7.1
  let soundNow = SOUND_CHOICES.some((c) => c.value === sound) ? sound : 'auto-safe';
  function nextSound() {
    const i = SOUND_CHOICES.findIndex((c) => c.value === soundNow);
    setSound(SOUND_CHOICES[(i + 1) % SOUND_CHOICES.length].value);
  }
  async function setSound(value) {
    soundNow = value;
    ipc.send(['set_property', 'audio-channels', soundNow]);
    if (onSound) onSound(soundNow);
    // Say what the title itself has, so "5.1" on a stereo film isn't a puzzle.
    const has = await ipc.ask(['get_property', 'audio-params/hr-channels']);
    const pretty = typeof has === 'string' ? has.replace(/\(.*\)/, '') : ''; // ("5.1(side)" is just 5.1)
    const lines = [`Speakers: ${soundName(soundNow)}`];
    if (soundNow === 'auto-safe') lines.push('Whatever your computer\'s sound settings use');
    if (pretty) lines.push(`This one's sound is ${pretty}`);
    showPanel(TOAST_ID, (k) => toastPanel(lines, k), 3000);
  }

  // ---- pictures for music: a visualiser (or the cover) drawn from the sound, by mpv itself
  // (visuals.js). Each file gets its cover when it arrives; a file with real pictures of its own
  // (a music video) is left alone.
  let visualNow = visual && visuals.visualIds.includes(visual) ? visual : null;
  const show = { cover: true, words: true, ...(lyricsFor ? { lyrics: true } : {}), ...(showStart || {}) };
  if (!lyricsFor) delete show.lyrics;
  const graphOf = (p) => visuals.graphFor(visualNow, p, show.cover);
  const covers = new Map(); // entry index -> path or null
  let graphNow = '';
  let hasVideo = false; // this file has its own moving pictures
  let loadedFile = null;
  const coverWait = new Map(); // entry index -> promise of the above
  function visualFile(i) {
    hasVideo = false;
    loadedFile = null;
    if (!visualNow || !cover || coverWait.has(i)) return;
    coverWait.set(i, Promise.resolve().then(() => cover(i)).catch(() => null).then((p) => {
      covers.set(i, p || null);
      if (loadedFile === i && graphNow !== graphOf(p)) applyVisual(); // (a late cover)
    }));
  }
  async function visualLoaded(i) {
    if (!visualNow) return;
    const tracks = await ipc.ask(['get_property', 'track-list']);
    hasVideo = Array.isArray(tracks) && tracks.some((t) => t.type === 'video' && !t.albumart && !t.image);
    // Wait a moment for the cover, so the picture is set up once rather than twice (each change
    // makes mpv catch its breath for a moment).
    if (coverWait.has(i)) await Promise.race([coverWait.get(i), new Promise((r) => setTimeout(r, 2500))]);
    loadedFile = i;
    applyVisual();
  }
  function applyVisual() {
    if (finished || !visualNow || loadedFile == null) return;
    const path = covers.get(loadedFile) || null;
    const graph = hasVideo ? '' : graphOf(path);
    redrawCard();
    if (graph === graphNow) return;
    if (log) log.debug(`[mpv] picture: ${hasVideo ? 'the file\'s own' : visualNow}${path ? ' with its cover' : ''}`);
    graphNow = graph;
    ipc.send(['set_property', 'lavfi-complex', graph]);
    // (Clearing it leaves mpv with no sound track chosen: choose it again, and the file's own
    // picture, if it has one.)
    if (!graph) { ipc.send(['set_property', 'aid', 1]); ipc.send(['set_property', 'vid', 'auto']); }
  }
  // After changing subtitles or the audio track with a button: which one it is now.
  function subsMoved() {
    if (onSubTiming && current != null) onSubTiming(current, { delay: state.subDelay || 0, speed: state.subSpeed || 1 });
    readSubsAhead();
  }
  async function sayTrack(type) {
    const tracks = (await ipc.ask(['get_property', 'track-list'])) || [];
    const on = tracks.find((t) => t.type === type && t.selected);
    const what = type === 'sub' ? 'Subtitles' : 'Audio';
    const name = on ? [on.title, on.lang && on.lang.toUpperCase()].filter(Boolean).join(' · ') || `Track ${on.id}` : 'Off';
    showPanel(TOAST_ID, (k) => toastPanel([`${what}: ${name}`], k), 2500);
  }
  function nextVisual() {
    if (visualNow) setVisual(visuals.nextVisual(visualNow));
  }
  function setVisual(id) {
    if (!visualNow || !visuals.visualIds.includes(id)) return;
    visualNow = id;
    if (onVisual) onVisual(visualNow);
    applyVisual();
    showPanel(TOAST_ID, (k) => toastPanel([`Picture: ${visuals.visualName(visualNow)}`], k), 2500);
  }
  // The album art on top of the picture, and the song's details: each on or off.
  function setShow(key, on) {
    if (!(key in show)) return;
    show[key] = Boolean(on);
    if (onShow) onShow({ ...show });
    applyVisual();
    redrawCard();
    drawLyrics(true);
    const name = { cover: 'Album art', words: 'Song details', lyrics: 'Lyrics' }[key];
    // (Lyrics switched on for a song that has none: say so, rather than leave you waiting.)
    const none = key === 'lyrics' && on && current != null && lyricsOf.has(current) && !lyricsOf.get(current);
    showPanel(TOAST_ID, (k) => toastPanel([`${name}: ${on ? 'on' : 'off'}`, ...(none ? ['None found for this song'] : [])], k), 2500);
  }

  // ---- the card: what's playing (a station and its song, or a song, its artist and album), and
  // what's next. Where it goes depends on the picture: beside the big cover, in the top-left corner
  // over a visualiser, or in the middle. A long name gets smaller, then goes over two lines, then
  // is cut short with "…": nothing runs off the screen.
  const CARD_ID = 62;
  let cardLines = null;
  let cardNext = null; // { title, left } the next song and how many after this one
  // A line of text fitted to a width: [lines, size].
  function fitLines(s, maxW, fs, minFs, w, maxLines = 2) {
    const str = String(s || '');
    for (let f = fs; f >= minFs; f -= 2) if (textWidth(str, f, w) <= maxW) return [[str], f];
    const words = str.split(' ');
    if (maxLines > 1 && words.length > 1) {
      // Two lines, broken where they come out most even.
      let best = null;
      for (let i = 1; i < words.length; i++) {
        const l1 = words.slice(0, i).join(' '); const l2 = words.slice(i).join(' ');
        const widest = Math.max(textWidth(l1, 1, w), textWidth(l2, 1, w));
        if (!best || widest < best.widest) best = { l1, l2, widest };
      }
      for (let f = fs; f >= minFs; f -= 2) if (best.widest * f <= maxW) return [[best.l1, best.l2], f];
      // Still too long: the first line as full as it'll go, the rest on the second, cut short.
      let i = 1;
      while (i < words.length - 1 && textWidth(words.slice(0, i + 1).join(' '), minFs, w) <= maxW) i++;
      return [[cut(words.slice(0, i).join(' '), maxW, minFs, w), cut(words.slice(i).join(' '), maxW, minFs, w)], minFs];
    }
    return [[cut(str, maxW, minFs, w)], minFs];
  }
  function cut(s, maxW, fs, w) {
    if (textWidth(s, fs, w) <= maxW) return s;
    let t = s;
    while (t.length > 1 && textWidth(`${t}…`, fs, w) > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }
  function redrawCard() {
    if (!cardLines || !cardLines.length || (visualNow && !show.words)) { ipc.send({ name: 'osd-overlay', id: CARD_ID, format: 'none', data: '' }); return; }
    const coverShown = Boolean(visualNow && !hasVideo && show.cover && loadedFile != null && covers.get(loadedFile));
    const spot = visualNow && !hasVideo ? visuals.cardSpot(visualNow, coverShown) : 'middle';
    const corner = spot === 'corner';
    const x = { beside: 660, corner: 56, middle: 640 }[spot];
    const maxW = { beside: 1280 - 660 - 56, corner: 760, middle: 1080 }[spot];
    const an = spot === 'middle' ? 8 : 7;
    const [first, ...rest] = cardLines;
    // Each part: its lines and size; the title biggest, then the artist, then the album.
    const parts = [{ ...fit(first, corner ? 34 : 46, corner ? 22 : 26, 700), a: '&H00&' }];
    rest.filter(Boolean).forEach((l, i) => parts.push({ ...fit(l, i ? (corner ? 18 : 22) : (corner ? 24 : 30), i ? 15 : 18, i ? 400 : 500, i ? 1 : 2), a: i ? '&H50&' : '&H18&' }));
    if (cardNext && cardNext.title) {
      const more = cardNext.left > 1 ? ` · ${cardNext.left - 1} more after` : '';
      parts.push({ ...fit(`Next: ${cardNext.title}${more}`, corner ? 16 : 19, 14, 500, 1), a: '&H60&', gap: corner ? 10 : 18 });
    }
    function fit(s, fs, minFs, w, lines = 2) { const [ls, f] = fitLines(s, maxW, fs, minFs, w, lines); return { lines: ls, fs: f, w }; }
    const height = parts.reduce((h, p) => h + (p.gap || 6) + p.lines.length * p.fs * 1.2, 0);
    let y = corner ? 40 : Math.round(360 - height / 2);
    const out = [];
    for (const p of parts) {
      y += p.gap || 6;
      for (const l of p.lines) { out.push(text(l, { x, y, an, fs: p.fs, w: p.w, a: p.a, font: p === parts[0] ? DISPLAY : FONT })); y += p.fs * 1.2; }
    }
    ipc.send({ name: 'osd-overlay', id: CARD_ID, format: 'ass-events', res_x: 1280, res_y: 720, data: out.join('\n') });
  }

  // ---- lyrics: the line being sung, big along the bottom, with the next one under it, dimmer.
  // Each song's lyrics are asked for as it starts (lyrics.js); a song without timed lyrics shows
  // none. Out of the way while the progress line, the menu or the trigger menu is up.
  const LYRICS_ID = 68;
  const lyricsOf = new Map(); // entry index -> { lines } or null (none); missing: still looking
  let lyricLine = null; // index of the line on screen (-1: before the first)
  let lyricShown = false;
  let lyricK = 1; let lyricAnim = null;
  function lyricsFile(i) {
    lyricLine = null;
    drawLyrics(true);
    if (!lyricsFor || lyricsOf.has(i)) return;
    Promise.resolve().then(() => lyricsFor(i)).catch(() => null).then((r) => {
      lyricsOf.set(i, r && r.lines && r.lines.length ? r : null);
      if (current === i) drawLyrics(true);
    });
  }
  function lyricsTick() {
    if (!lyricsFor || !show.lyrics || current == null) return;
    const l = lyricsOf.get(current);
    if (!l) return;
    const at = lineAt(l.lines, state.position);
    if (at === lyricLine) return;
    lyricLine = at;
    // (A new line comes up gently: from dim to full in about 160 ms.)
    clearInterval(lyricAnim);
    if (!motion) { lyricK = 1; drawLyrics(); return; }
    lyricK = 0.35;
    drawLyrics();
    lyricAnim = setInterval(() => { lyricK = Math.min(1, lyricK + 0.22); drawLyrics(); if (lyricK >= 1) clearInterval(lyricAnim); }, 40);
  }
  function drawLyrics(again = false) {
    const l = current != null ? lyricsOf.get(current) : null;
    const hidden = finished || !l || !show.lyrics || subLift.size > 0 || triggerTick;
    if (hidden) {
      if (lyricShown) ipc.send({ name: 'osd-overlay', id: LYRICS_ID, format: 'none', data: '' });
      lyricShown = false;
      return;
    }
    if (again) lyricLine = lineAt(l.lines, state.position);
    const now = lyricLine >= 0 ? l.lines[lyricLine].text : '';
    // (The next line with words in it: a gap between verses shows only what's coming.)
    const next = (l.lines.slice(lyricLine + 1).find((x) => x.text) || {}).text || '';
    const out = [];
    let y = 690;
    // (Karaoke, for a party: bigger, to sing along from across the room.)
    const big = karaoke ? 1.6 : 1;
    if (next) {
      const [ls, fs] = fitLines(next, 1080, Math.round(24 * big), 18, 500, 1);
      out.push(text(ls[0], { x: 640, y, an: 2, fs, w: 500, a: alpha(0x70, 1) }));
      y -= fs * 1.25 + 6;
    }
    if (now) {
      const [ls, fs] = fitLines(now, 1120, Math.round(38 * big), 24, 700, 2);
      for (const line of ls.slice().reverse()) {
        out.push(text(line, { x: 640, y, an: 2, fs, w: 700, font: DISPLAY, a: alpha(0x00, lyricK) }));
        y -= fs * 1.2;
      }
    }
    if (!out.length) { if (lyricShown) ipc.send({ name: 'osd-overlay', id: LYRICS_ID, format: 'none', data: '' }); lyricShown = false; return; }
    lyricShown = true;
    ipc.send({ name: 'osd-overlay', id: LYRICS_ID, format: 'ass-events', res_x: 1280, res_y: 720, data: out.join('\n') });
  }

  // ---- the queue: every entry, the one playing ticked (mpv's menu → Queue)
  function queueList() {
    const at = current != null ? current : state.index;
    return entries.map((e, i) => ({ label: `${i + 1}. ${String(e.label || e.title || '').replace(/ · /, ' — ')}`, on: i === at, choose: () => ipc.send(['playlist-play-index', i]) }));
  }

  // ---- the controller, read by the app: plain presses, the hold buttons, and the menu (mpvcontrols.js)
  const controls = appPad ? createControls({
    keyboard,
    send: (cmd) => ipc.send(cmd),
    ask: (cmd) => ipc.ask(cmd),
    state,
    kind,
    bindings,
    seeks: { ...SEEK_DEFAULTS, ...Object.fromEntries(Object.entries(seeks || {}).filter(([, v]) => SEEK_STEPS.includes(v))) },
    command: (action) => (action in SEEK_DEFAULTS
      ? seekCommand(action, SEEK_STEPS.includes((seeks || {})[action]) ? seeks[action] : SEEK_DEFAULTS[action])
      : MPV_COMMANDS[action] || null),
    run: (action) => {
      if (action === 'help') showHelp(state.paused ? 0 : HELP_MS);
      else if (action === 'sound') nextSound();
      else if (action === 'visual') nextVisual();
      else onMessage([`tv-overlay-${action}`]); // stop, skip: the app decides
    },
    sounds: SOUND_CHOICES,
    sound: () => soundNow,
    setSound,
    visuals: visualNow ? visuals.VISUALS.map((v) => ({ id: v.id, name: v.name })) : null,
    visual: () => visualNow,
    setVisual,
    setTiming: ({ delay, speed }) => {
      ipc.send(['set_property', 'sub-speed', speed]);
      ipc.send(['set_property', 'sub-delay', delay]);
      subsMoved();
    },
    show: () => ({ ...show }),
    setShow,
    queue: kind === 'song' && entries.length > 1 ? queueList : null,
    links: links ? () => links(current != null ? current : state.index) : null,
    hideHelp,
    hideSeek,
    liftSubs,
    showTrigger,
    motion,
    toast: (lines) => showPanel(TOAST_ID, (k) => toastPanel(lines, k), 3000),
    title: () => state.title || '',
    // Live TV: the channel playing now (number, name, provider, what's on), for the menu's top.
    liveInfo: liveInfo ? () => (current != null ? liveInfo(current) : null) : null,
  }) : null;

  let finished = false;
  let child = null;
  // Music: mpv starts with its picture already set, with the first cover if it comes quickly. (On
  // a radio stream, adding a picture once it's playing freezes the sound; changing one is fine.)
  async function visualStart() {
    if (!visualNow) return;
    let p = null;
    if (cover) {
      p = await Promise.race([Promise.resolve().then(() => cover(startIndex)).catch(() => null), new Promise((r) => setTimeout(() => r(undefined), 2500))]);
      if (p !== undefined) { covers.set(startIndex, p || null); coverWait.set(startIndex, Promise.resolve()); }
    }
    graphNow = graphOf(p || null);
    args.splice(args.indexOf(`--playlist-start=${startIndex}`), 0, `--lavfi-complex=${graphNow}`);
  }
  Promise.all([controls ? true : canGamepad(how), visualStart(), mpvOptions(how)]).then(([pad, , known]) => {
    if (finished) return;
    // The menus' lettering, when this mpv can be given fonts (older ones keep their own).
    const fonts = /--osd-fonts-dir\b/.test(known) ? fontsFor(how) : null;
    if (fonts) args.splice(how.args.length, 0, `--osd-fonts-dir=${fonts}`, `--osd-font=${FONT}`);
    // (Skipping shows the app's own progress line, not mpv's words.)
    if (/--osd-on-seek\b/.test(known)) args.splice(how.args.length, 0, '--osd-on-seek=no');
    if (controls) { if (onPadless) onPadless(); } // (the app reads the controller and drives mpv)
    else if (pad) args.splice(how.args.length, 0, '--input-gamepad=yes');
    else { if (log) log.debug('[mpv] this mpv can\'t read the controller itself: the app passes buttons on'); if (onPadless) onPadless(); }
    start();
  });
  function start() {
  if (log) log.debug('[mpv] starting:', how.cmd, args.filter((a) => !a.startsWith('--http-header-fields')).map((a) => (a.startsWith('--lavfi-complex=') ? '--lavfi-complex=(the picture)' : a)).join(' '));
  child = spawn(how.cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: require('./apps').cleanEnv() });
  // What mpv (or Flatpak) prints, the last few lines kept: when it quits without playing anything,
  // that's the only clue why, so it goes in the log. (Long codes hidden, like the relay's.)
  let said = '';
  const hear = (chunk) => { said = (said + chunk.toString()).slice(-3000); };
  child.stdout.on('data', hear);
  child.stderr.on('data', hear);
  child.on('error', () => finish('launch-failed'));
  child.on('exit', (code, signal) => {
    if (log) log.debug(`[mpv] closed (exit ${code}${signal ? `, ${signal}` : ''})`);
    // Quit with an error before anything played: say so (the app shows a message), with mpv's words.
    if (code && !started) {
      const words = said.replace(/[0-9a-f]{24,}/gi, '«hidden»').trim().split('\n').slice(-12).join('\n  ');
      if (log) log.warn(`[mpv] quit straight away (exit ${code}, started with ${how.via || how.cmd}). It said:\n  ${words || '(nothing)'}`);
      return finish('mpv-failed');
    }
    // mpv crashed (not closed by us or by you): say so, rather than back to the app as if you'd stopped.
    if (CRASH_SIGNALS.includes(signal)) {
      const words = said.replace(/[0-9a-f]{24,}/gi, '«hidden»').trim().split('\n').slice(-12).join('\n  ');
      if (log) log.warn(`[mpv] crashed (${signal}, ${started ? 'after it started' : 'while starting'}, ${how.via || how.cmd}). It said:\n  ${words || '(nothing)'}`);
      return finish('mpv-crashed');
    }
    finish(null);
  });
  }

  function finish(error) {
    if (finished) return;
    finished = true;
    clearInterval(spin);
    clearInterval(lyricAnim);
    for (const p of panels.values()) { clearInterval(p.anim); clearTimeout(p.hide); }
    if (controls) controls.stop();
    clearInterval(triggerTick);
    if (current != null) onFileEnd(current, 'quit', state.position, state.duration);
    current = null;
    ipc.close();
    try { fs.unlinkSync(socketPath); } catch { /* already gone */ }
    onExit(error || null);
  }

  // A party's queue changes while it plays: a song goes on the end, or the last one (not yet
  // started) comes off again. Only ever the end, so every earlier entry keeps its place.
  // (Per-file options as in entries above: --name=value.)
  const optString = (opts) => (opts || []).map((o) => /^--([^=]+)=(.*)$/s.exec(o)).filter(Boolean)
    .map(([, k, v]) => `${k}=%${Buffer.byteLength(v)}%${v}`).join(',');
  function append(e) {
    entries.push(e);
    ipc.send(['loadfile', e.url, 'append', -1, optString([`--force-media-title=${e.title}`, ...(e.opts || [])])]);
  }
  function dropLast() {
    const i = entries.length - 1;
    if (i < 0 || i === current || (current == null && i === state.index)) return false;
    ipc.send(['playlist-remove', i]);
    entries.pop();
    coverWait.delete(i); covers.delete(i); lyricsOf.delete(i);
    return true;
  }

  return {
    command: (cmd) => {
      // (Playing the entry it's on again: see start-file.)
      if (cmd[0] === 'playlist-play-index' && Number(cmd[1]) === state.index) again = true;
      ipc.send(cmd);
    },
    // (A question for mpv, a property's value say: its answer, or null.)
    ask: (cmd) => ipc.ask(cmd),
    append,
    dropLast,
    get count() { return entries.length; },
    // A controller button (standard number), passed on as if mpv had read it itself: its own
    // bindings (Settings → Controller → Buttons in mpv) decide what it does. For an mpv that can't read
    // the controller.
    // phase: 'down', 'repeat' (held D-pad) or 'up'.
    press: (button, phase = 'down') => {
      if (controls) controls.input(button, phase);
      else if (phase !== 'up' && MPV_BUTTON[button]) ipc.send(['keypress', MPV_BUTTON[button]]);
    },
    // Closing it from the app (if it never started, there's nothing to close).
    get running() { return Boolean(child) && !finished; },
    // A note (see notePanel): a string or { title, sub, keys, center }. Empty takes it away.
    // A page of help over the picture (see showInfo in mpvcontrols.js); B closes it.
    info: (page) => { if (controls) controls.showInfo(page); },
    // While a note shows, a button (standard number) that does something with nothing held.
    // Says whether it can (only when the app reads the controller).
    noteAction: (button, ms, run) => { if (controls) controls.noteAction(button, ms, run); return Boolean(controls); },
    say: (note, ms = 4000) => {
      const n = asNote(note);
      if (n.songCard) { showPanel(NOTE_ID, (k) => songPanel(n.songCard, k, subLift.size > 0), ms); return; }
      if (!n.title && !(n.sub && n.sub.length) && !(n.keys && n.keys.length)) { hidePanel(NOTE_ID); return; }
      showPanel(NOTE_ID, (k) => notePanel(n, k), ms);
    },
    // A card that stays on screen (for music and radio): a big first line, smaller ones under it.
    // Empty clears it.
    // lines: [title, by, album]; next: { title, left } what plays after this one (or null).
    card: (lines, next = null) => { cardLines = lines && lines.length ? lines : null; cardNext = next; redrawCard(); },
  };
}

module.exports = { play, canGamepad, MPV_COMMANDS, MPV_BUTTON, SOUND_CHOICES, SEEK_DEFAULTS, SEEK_STEPS, inputConf, sharedDir, helpPanel, toastPanel, notePanel, songPanel, volumePanel };
