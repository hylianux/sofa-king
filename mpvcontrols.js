'use strict';

// The controller in mpv: the app reads it and tells mpv what to do (mpv doesn't read it itself),
// which makes these possible:
//
//   - A, B, ◀ and ▶ always do what Settings → Controller → Buttons in mpv says (pause, stop, back and
//     ahead), held trigger or not; ▲ and Start (menu, menu2) open the menu.
//   - The trigger menu: while L2 or R2 is held, a panel shows every button, and they all do what
//     they're set to (subtitles, skip and so on); ▲ ▼ change the volume. Letting go hides it.
//     Pressing both together is the trigger lock: the buttons keep working that way with nothing
//     held and no panel; both again turns it off.
//   - The menu along the bottom: ◀ ▶ choose (and only choose: nothing skips behind it), A picks,
//     B closes. Its
//     Playhead moves through the film with ◀ ▶ (A jumps there, B puts it back); Subtitles, Audio,
//     Speakers and Picture open a short list (▲ ▼, A); QR codes shows the title's TMDB and IMDb pages.
//     Subtitles' list has Timing: a small panel at the top, the film playing on underneath, where
//     ◀ ▶ show the words sooner or later (A keeps it, B puts it back, X is no change at all); for
//     words that drift further out as the film goes on, Y works out the speed they should run at.
//
// Everything is drawn with mpv's osd-overlay on a 1280×720 canvas, with osd.js's parts (a modern
// player's look: the title at the top, the progress bar and round buttons at the bottom).

const QRCode = require('qrcode');
const { roundRect, roundRectBack, circle, fill, text, textWidth, C, panel, scrimBottom, icon, hints, topBar, progress, DISPLAY } = require('./osd');

const MENU_H = 180; // the menu's height (its bottom edge 40 above the screen's)
const MENU_ID = 65;
const POP_ID = 66;
const DPAD = { up: 12, down: 13, left: 14, right: 15 };
// How long the menu stays up without a press.
const MENU_IDLE_MS = Number(process.env.SOFA_MENU_IDLE_MS) || 5000;
// The subtitle timing panel stays much longer: you're waiting for someone to speak.
const TIMING_IDLE_MS = Number(process.env.SOFA_TIMING_IDLE_MS) || 60000;
const A = 0;
const B = 1;
const X = 2;
const Y = 3;
// Buttons that work without a trigger held (as they're set in Settings).
const ALWAYS = [A, B, DPAD.left, DPAD.right];
// Actions whose button works without a trigger too, wherever it's set: skip ("Y Skip the intro";
// with nothing to skip it just says so).
const ALWAYS_ACTIONS = ['skip'];


// How far the subtitles are moved, in words (mpv's sub-delay: seconds, more is later).
// speed: how fast they run (mpv's sub-speed: their times × this), when a drift was fixed.
const timingWords = (s, speed = 1) => {
  const moved = Math.abs(s || 0) < 0.05 ? '' : `${Math.abs(s).toFixed(1)} s ${s > 0 ? 'later' : 'sooner'}`;
  return [moved, speed && speed !== 1 ? 'drift fixed' : ''].filter(Boolean).join(', ') || 'not moved';
};
// The usual reasons subtitles drift: made for a version running at another speed (pictures a second).
const RATES = [24000 / 1001, 24, 25];
const USUAL_SPEEDS = RATES.flatMap((a) => RATES.filter((b) => b !== a).map((b) => a / b));
const DRIFT_APART = Number(process.env.SOFA_DRIFT_APART) || 180; // seconds between two matched moments, to tell the speed

// What the menu offers, by what's playing.
const MENU_ITEMS = {
  video: ['playhead', 'pause', 'skip', 'prev', 'next', 'subs', 'audio', 'speakers', 'qr', 'stop'],
  live: ['pause', 'prev', 'next', 'whatson', 'subs', 'audio', 'speakers', 'stop'],
  song: ['playhead', 'pause', 'prev', 'next', 'queue', 'speakers', 'picture', 'stop'],
  station: ['pause', 'prev', 'next', 'speakers', 'picture', 'stop'],
};

// opts:
//   send(cmd)        an mpv command: an array, or a line as in input.conf
//   ask(cmd)         an mpv question (resolves with the answer, or null)
//   state            { position, duration, paused, subDelay, subSpeed } as mpv last said
//   setTiming({ delay, speed })  move the subtitles (kept for this film)
//   kind             'video', 'live', 'song' or 'station'
//   bindings         { action: button } (Settings → Controller → Buttons in mpv)
//   seeks            { back10, fwd30, back60, fwd60 } seconds
//   command(action)  what a plain press of an action's button does (an input.conf line), or null
//   run(action)      for actions the player does itself: 'stop', 'skip', 'sound', 'visual', 'help'
//   sounds, sound()  the speaker choices [{ value, name }] and the one in use; setSound(value)
//   visuals, visual() the pictures [{ id, name }] (music only) and the one in use; setVisual(id)
//   show(), setShow(key, on)  album art on top ('cover'), the song's details ('words') and its lyrics
//                    ('lyrics', songs only), on or off
//   queue()          music: every song in the queue [{ label, on, choose }] (null: one song)
//   links()          promise of [{ name, url }] for the QR codes (or none)
//   hideHelp()       the button panel goes while the menu's up
//   showTrigger(on)  the trigger menu's panel: show it (true) or hide it (false)
//   toast(lines)     a short note at the top
//   title()          what's playing, for the menu's top line
//   motion           false: nothing slides (Settings → Interface → Screen → Animations off)
function createControls(opts) {
  // The panels' button hints, as keys when the keyboard is what you're using.
  const AS_KEYS = { A: 'Enter', B: 'Esc', X: 'Del', Y: 'S' };
  const hintsFor = (list, ...rest) => hints(opts.keyboard && opts.keyboard() ? list.map(([ks, label]) => [ks.map((k) => AS_KEYS[k] || k), label]) : list, ...rest);
  const { send, ask, state, kind, bindings } = opts;
  const seeks = opts.seeks || {};
  const items = (MENU_ITEMS[kind] || MENU_ITEMS.video).filter((x) => x !== 'qr' || opts.links)
    .filter((x) => x !== 'picture' || (opts.visuals && opts.visuals.length))
    .filter((x) => x !== 'queue' || opts.queue);
  const actionOf = (button) => Object.keys(bindings).find((a) => bindings[a] === button) || null;
  const metaButtons = () => [bindings.meta, bindings.meta2].filter((b) => b != null);

  let mode = 'normal'; // normal | menu | playhead | list | timing | qr | info
  const held = new Set(); // hold buttons down now
  let locked = false;
  let pick = 0; // the menu item highlighted
  let target = null; // playhead: where you'd jump to
  let list = null; // { title, options: [{ label, on, choose }], at }
  let qr = null; // drawing of the QR codes
  let repeats = 0; // playhead: how long ◀ / ▶ has been held, for going faster
  let timer = null;
  let lastPress = 0; // (the menu goes after MENU_IDLE_MS without a press)

  const triggerOn = () => locked || held.size > 0;
  let shown = false; // the trigger menu's panel is up
  function updateTrigger() {
    const show = held.size > 0 && !locked && mode === 'normal';
    if (show === shown) return;
    shown = show;
    if (opts.showTrigger) opts.showTrigger(show);
  }
  const draw = (id, data) => send(data ? { name: 'osd-overlay', id, format: 'ass-events', res_x: 1280, res_y: 720, data } : { name: 'osd-overlay', id, format: 'none', data: '' });
  const say = (text) => { if (opts.toast) opts.toast([text]); };

  // ---- the menu along the bottom
  const LABEL = {
    playhead: 'Playhead', skip: 'Skip intro', whatson: 'What\'s on', prev: 'Previous', next: 'Next', subs: 'Subtitles',
    audio: 'Audio', speakers: 'Speakers', picture: 'Picture', qr: 'QR codes', stop: 'Stop', queue: 'Queue',
  };
  const labelOf = (id) => (id === 'pause' ? (state.paused ? 'Play' : 'Pause') : LABEL[id]);
  // The highlight slides from button to button (unless Animations is off): where it's drawn now.
  let glide = null; // { x, r } of the highlight as drawn
  let glideTimer = null;
  const ICON_OF = { playhead: 'playhead', pause: null, skip: 'skip', whatson: 'whatson', prev: 'prev', next: 'next', subs: 'subs', audio: 'audio', speakers: 'speakers', picture: 'picture', qr: 'qr', stop: 'stop', queue: 'queue' };
  // Buttons come in groups, a little apart: getting around, the picture and sound, stopping.
  const GROUP = { playhead: 0, pause: 1, skip: 1, prev: 1, next: 1, whatson: 1, queue: 1, subs: 2, audio: 2, speakers: 2, picture: 2, qr: 2, stop: 3 };
  const circleBack = (cx, cy, r) => roundRectBack(cx - r, cy - r, 2 * r, 2 * r, r);
  const BAR_Y = 584; const ROW = 646;
  const info = () => ({ title: opts.title(), kind, position: state.position, duration: state.duration, chapters: state.chapters, live: opts.liveInfo ? opts.liveInfo() : null });
  const MENU_HINTS = { // (the plain menu needs none: the lit button says what it is)
    playhead: [[['◀', '▶'], 'Move (hold to go faster)'], [['A'], 'Jump there'], [['B'], 'Put it back']],
    qr: [[['B'], 'Back']],
  };
  function drawMenu(fromGlide = false) {
    if (mode === 'normal' || mode === 'timing') { draw(MENU_ID, null); glide = null; return; }
    const i0 = info();
    const out = [topBar(i0), scrimBottom(360, 1)];
    const hasBar = i0.duration > 0 && kind !== 'live' && kind !== 'station';
    out.push(progress(i0, BAR_Y, 1, { target: mode === 'playhead' ? target : null, big: mode === 'playhead' }));
    if (MENU_HINTS[mode]) out.push(hintsFor(MENU_HINTS[mode], 640, hasBar ? BAR_Y + 24 : BAR_Y + 8, 1, 22));
    // The buttons: round, icon only; the chosen one solid white with its name under it.
    const iconOf = (id) => (id === 'pause' ? (state.paused ? 'play' : 'pause') : ICON_OF[id]);
    const radius = (id) => (id === 'pause' ? 29 : 24);
    const xs = []; let x = 0;
    items.forEach((id, i) => {
      if (i) x += (GROUP[id] !== GROUP[items[i - 1]] ? 34 : 14) + radius(items[i - 1]);
      x += radius(id); xs.push(x);
    });
    // (Centred: the row's middle on the screen's.)
    const left = xs[0] - radius(items[0]); const right = xs[xs.length - 1] + radius(items[items.length - 1]);
    const centreBy = 640 - (left + right) / 2;
    for (let i = 0; i < xs.length; i++) xs[i] += centreBy;
    items.x = xs;
    const want = { x: xs[pick], r: radius(items[pick]) + 3 };
    if (!glide || opts.motion === false) glide = { ...want };
    else if (!fromGlide && (glide.x !== want.x || glide.r !== want.r)) {
      clearInterval(glideTimer);
      const from = { ...glide }; let f = 0;
      glideTimer = setInterval(() => {
        f += 1; const t = 1 - (1 - f / 5) ** 3; // (eases out)
        glide = { x: from.x + (want.x - from.x) * t, r: from.r + (want.r - from.r) * t };
        if (f >= 5) { clearInterval(glideTimer); glide = { ...want }; }
        if (mode !== 'normal') drawMenu(true);
      }, 24);
    }
    const dimAll = mode !== 'menu';
    // Unlit: dark glass with a hairline edge, so they show on any picture.
    items.forEach((id, i) => {
      out.push(fill(circle(xs[i], ROW, radius(id)), '000000', dimAll ? '&HA8&' : '&H80&'));
      out.push(fill(`${circle(xs[i], ROW, radius(id))} ${circleBack(xs[i], ROW, radius(id) - 1)}`, C.white, dimAll ? '&HE8&' : '&HD0&'));
    });
    // The light: a soft glow, then the solid circle.
    if (!dimAll || mode === 'playhead') {
      out.push(fill(circle(glide.x, ROW, glide.r + 4), C.white, '&HC8&', '\\blur8'));
      out.push(fill(circle(glide.x, ROW, glide.r), C.white));
    }
    items.forEach((id, i) => {
      const on = i === pick && (!dimAll || mode === 'playhead');
      const size = id === 'pause' ? 26 : 22;
      out.push(icon(iconOf(id), xs[i] - size / 2, ROW - size / 2, on ? C.ink : C.white, on ? '&H00&' : (dimAll ? '&HA0&' : '&H18&'), size));
    });
    if (!dimAll || mode === 'playhead') out.push(text(labelOf(items[pick]), { x: glide.x, y: ROW + radius(items[pick]) + 17, an: 5, fs: 17, w: 600 }));
    draw(MENU_ID, out.join('\n'));
  }

  // ---- a list sliding in from the right (subtitles, audio, speakers, picture)
  const SHOW_ROWS = 8;
  function drawList() {
    if (mode !== 'list' || !list) { if (mode !== 'qr') draw(POP_ID, null); return; }
    const W = 440; const x0 = 1280 - W; const ROWH = 58; const y0 = 150;
    const out = [fill(roundRect(x0 - 40, -20, 60, 760, 0), '000000', '&H70&', '\\blur24'),
      fill(roundRect(x0, -20, W + 20, 760, 0), C.glass, '&H04&'),
      fill(roundRect(x0, -20, 1, 760, 0), C.white, '&HE0&')];
    out.push(text(list.title, { x: x0 + 44, y: 96, an: 4, fs: 30, w: 700, font: DISPLAY }));
    // (A long list scrolls: the chosen one stays in view.)
    const first = Math.max(0, Math.min(list.at - Math.floor(SHOW_ROWS / 2), list.options.length - SHOW_ROWS));
    list.options.slice(first, first + SHOW_ROWS).forEach((o, j) => {
      const i = first + j; const y = y0 + j * ROWH; const on = i === list.at;
      if (on) out.push(fill(roundRect(x0 + 24, y, W - 48, ROWH - 8, 14), C.white));
      const maxW = W - 48 - 80;
      let label = o.label; while (label.length > 4 && textWidth(label, 21, on ? 600 : 500) > maxW) label = label.slice(0, -2);
      if (label !== o.label) label = `${label.trimEnd()}…`;
      out.push(text(label, { halo: !on, x: x0 + 46, y: y + (ROWH - 8) / 2, an: 4, fs: 21, w: on ? 600 : 500, color: on ? C.ink : C.white, a: on ? '&H00&' : '&H20&' }));
      // The one in use: a tick.
      if (o.on) out.push(icon('check', x0 + W - 24 - 44, y + (ROWH - 8) / 2 - 12, on ? C.ink : C.accent, '&H00&', 24));
    });
    if (first > 0) out.push(icon('up', x0 + W / 2 - 9, y0 - 26, C.white, '&H80&', 18));
    if (first + SHOW_ROWS < list.options.length) out.push(icon('down', x0 + W / 2 - 9, y0 + SHOW_ROWS * ROWH - 2, C.white, '&H80&', 18));
    out.push(hintsFor([[['▲', '▼'], 'Choose'], [['A'], 'Select'], [['B'], 'Back']], x0 + W / 2, 676, 1, 22));
    draw(POP_ID, out.join('\n'));
  }

  // ---- subtitle timing: the menu goes, so you can see the words where they always are
  let timingFrom = null; // what it was, for B
  let points = []; // moments the words were right: { t: the film's time, e: the subtitles' own time }
  const timing = () => ({ delay: state.subDelay || 0, speed: state.subSpeed || 1 });
  // The subtitles' own time showing at a moment of the film (mpv: film time = own time × speed + delay).
  const ownTime = (t, m) => (t - m.delay) / m.speed;
  function drawTiming(note = '') {
    const W = 700; const H = note ? 160 : 128; const x0 = (1280 - W) / 2; const y0 = 36;
    draw(POP_ID, [panel(x0, y0, W, H, 24, 1, 0x0C),
      text(`Subtitles: ${timingWords(state.subDelay, state.subSpeed)}`, { x: 640, y: y0 + 44, an: 5, fs: 28, w: 700, font: DISPLAY }),
      note ? text(note, { x: 640, y: y0 + 80, an: 5, fs: 18, w: 500, color: C.soft }) : '',
      hintsFor([[['◀'], 'Sooner'], [['▶'], 'Later'], [['Y'], 'Fix drift'], [['A'], 'Keep'], [['B'], 'Put it back'], [['X'], 'Reset']], 640, y0 + H - 36, 1, 24)].filter(Boolean).join('\n'));
  }
  function setTiming(delay, speed, note) {
    state.subDelay = Math.round(Math.max(-600, Math.min(600, delay)) * 1000) / 1000;
    state.subSpeed = speed;
    opts.setTiming({ delay: state.subDelay, speed });
    drawTiming(note);
  }
  // Drifting: they start right and get further and further out. They match now (you moved them);
  // with the last moment they matched (the start, unless you kept a change since), that says how
  // fast they should run for the whole film. Nearly one of the usual mix-ups (made for 25 pictures
  // a second, say, and this one has 24): exactly that.
  async function fixDrift() {
    const now = await ask(['get_property', 'time-pos']);
    const tracks = (await ask(['get_property', 'track-list'])) || [];
    if (mode !== 'timing' || typeof now !== 'number') return;
    const sub = tracks.find((x) => x.type === 'sub' && x.selected);
    if (sub && /pgs|dvd_sub|dvb_sub|xsub|vobsub/i.test(sub.codec || '')) { drawTiming('These subtitles are pictures: they can only be moved. Try another track.'); return; }
    const m = timing(); const e = ownTime(now, m);
    const p = [...points].reverse().find((x) => now - x.t >= DRIFT_APART);
    if (!p) { drawTiming('Too early to tell: watch a few minutes more, then try again.'); return; }
    if (Math.abs(p.t - (p.e * m.speed + m.delay)) < 0.05) { drawTiming('First match them to the voices with ◀ ▶, then press Y.'); return; }
    let speed = (now - p.t) / (e - p.e);
    if (!(speed > 0.9 && speed < 1.1)) { drawTiming('That\'s too far out for a drift: they may be for another film.'); return; }
    const usual = USUAL_SPEEDS.filter((r) => Math.abs((r - speed) * (e - p.e)) < 0.5).sort((a, b) => Math.abs(a - speed) - Math.abs(b - speed))[0];
    if (usual) speed = usual;
    // (Right now stays right: that's the moment you matched by ear.)
    setTiming(now - e * speed, speed, 'Matched for the whole film. A keeps it.');
  }
  // A keeps it: a moment the words were right, for a later Fix drift.
  function keepPoint() {
    const m = timing();
    if (m.delay === timingFrom.delay && m.speed === timingFrom.speed) return;
    const t = state.position || 0;
    points.push({ t, e: ownTime(t, m) });
  }
  function openTiming() {
    mode = 'timing'; list = null; repeats = 0;
    timingFrom = timing();
    clearInterval(glideTimer);
    drawMenu();
    if (opts.liftSubs) opts.liftSubs('menu', false);
    drawTiming();
  }

  // ---- QR codes: squares drawn as runs along each line of the code
  function qrDrawing(url, x0, y0, size) {
    const q = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const n = q.modules.size; const data = q.modules.data;
    const cell = Math.floor((size - 28) / n); const off = (size - cell * n) / 2;
    const parts = [];
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!data[r * n + c]) { c++; continue; }
        let e = c; while (e < n && data[r * n + e]) e++;
        const x = x0 + off + c * cell; const y = y0 + off + r * cell; const x2 = x0 + off + e * cell; const y2 = y + cell;
        parts.push(`m ${x} ${y} l ${x2} ${y} l ${x2} ${y2} l ${x} ${y2}`);
        c = e;
      }
    }
    return [fill(roundRect(x0, y0, size, size, 18), 'FFFFFF'), fill(parts.join(' '), '100B0B')].join('\n');
  }
  async function showQr() {
    const links = (await Promise.resolve(opts.links()).catch(() => [])) || [];
    if (mode !== 'menu') return;
    if (!links.length) { say('No TMDB or IMDb page known for this one'); return; }
    const SIZE = 240; const GAP = 56;
    const w = links.length * SIZE + (links.length - 1) * GAP + 112; const h = SIZE + 190;
    const x0 = (1280 - w) / 2; const y0 = Math.round((560 - h) / 2) + 10;
    const out = [fill('m -20 -20 l 1300 -20 l 1300 740 l -20 740', '000000', '&H70&'), panel(x0, y0, w, h, 28, 1, 0x0C)];
    out.push(text('Open on your phone', { x: 640, y: y0 + 48, an: 5, fs: 28, w: 700, font: DISPLAY }));
    out.push(text('Point your phone\'s camera at a code', { x: 640, y: y0 + 82, an: 5, fs: 18, w: 500, color: C.dim }));
    links.forEach((l, i) => {
      const x = x0 + 56 + i * (SIZE + GAP);
      out.push(qrDrawing(l.url, x, y0 + 112, SIZE));
      out.push(text(l.name, { x: x + SIZE / 2, y: y0 + 112 + SIZE + 30, an: 5, fs: 21, w: 600 }));
    });
    qr = out.join('\n');
    mode = 'qr';
    draw(POP_ID, qr);
    drawMenu();
  }

  // ---- a page of help over the picture ("Learn more"): { title, sections: [{ heading, lines }] }.
  // B or A closes it.
  function wrapText(s, fs, w, max) {
    const out = []; let line = '';
    for (const word of String(s).split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, fs, w) > max) { out.push(line); line = word; } else line = next;
    }
    if (line) out.push(line);
    return out;
  }
  function showInfo(page) {
    if (mode !== 'normal') close();
    // (With a QR code: a column on the right for it, the writing beside it.)
    const QR = page.qr && page.qr.url ? 210 : 0; const QR_COL = QR ? QR + 44 : 0;
    const W = 1060 + (QR ? 120 : 0); const x0 = (1280 - W) / 2; const inner = W - 96 - QR_COL;
    let fs = 18; let rows; let h;
    // (Smaller writing until it fits the screen.)
    for (; fs >= 13; fs -= 1) {
      rows = [];
      for (const sec of page.sections || []) {
        if (sec.heading) rows.push({ kind: 'head', text: sec.heading, h: fs + 18 });
        for (const l of sec.lines || []) wrapText(l, fs, 500, (inner - 22) * (QR ? 0.84 : 1)).forEach((t, i) => rows.push({ kind: 'line', text: t, first: i === 0, h: fs + 8 }));
        rows.push({ kind: 'gap', h: 10 });
      }
      h = Math.max(96 + rows.reduce((n, r) => n + r.h, 0) + 56, QR ? QR + 200 : 0);
      if (h <= 680) break;
    }
    const y0 = Math.max(20, Math.round((720 - h) / 2));
    const out = [fill('m -20 -20 l 1300 -20 l 1300 740 l -20 740', '000000', '&H60&'), panel(x0, y0, W, h, 28, 1, 0x0C)];
    out.push(text(page.title || '', { x: x0 + 48, y: y0 + 50, an: 4, fs: 28, w: 700, font: DISPLAY }));
    let y = y0 + 88;
    for (const r of rows) {
      if (r.kind === 'head') out.push(text(r.text, { x: x0 + 48, y: y + r.h / 2 + 4, an: 4, fs: fs + 2, w: 700, color: C.accent }));
      if (r.kind === 'line') {
        if (r.first) out.push(text('•', { x: x0 + 52, y: y + r.h / 2, an: 4, fs, w: 700, color: C.dim }));
        out.push(text(r.text, { x: x0 + 70, y: y + r.h / 2, an: 4, fs, w: 500, color: C.soft }));
      }
      y += r.h;
    }
    if (QR) {
      const qx = x0 + W - 48 - QR; const qy = y0 + 88;
      out.push(qrDrawing(page.qr.url, qx, qy, QR));
      out.push(text(page.qr.label || 'Scan for more', { x: qx + QR / 2, y: qy + QR + 26, an: 5, fs: 15, w: 600, color: C.soft }));
      out.push(text('Point your phone\'s camera at it', { x: qx + QR / 2, y: qy + QR + 48, an: 5, fs: 13, w: 400, color: C.dim }));
    }
    out.push(hintsFor([[['B'], 'Close']], 640, y0 + h - 30, 1, 22));
    mode = 'info';
    draw(POP_ID, out.join('\n'));
  }

  // A button that does something while a note offers it ("X Learn more"), with nothing held.
  let noteAction = null; // { button, until, run }

  // ---- opening lists
  async function openList(id) {
    let title = ''; let options = [];
    if (id === 'subs' || id === 'audio') {
      const tracks = (await ask(['get_property', 'track-list'])) || [];
      const type = id === 'subs' ? 'sub' : 'audio';
      const mine = tracks.filter((t) => t.type === type);
      const name = (t) => [t.title, t.lang && t.lang.toUpperCase(), t.codec && !t.title ? t.codec : ''].filter(Boolean).join(' · ') || `Track ${t.id}`;
      title = id === 'subs' ? 'Subtitles' : 'Audio track';
      if (id === 'subs' && mine.some((t) => t.selected)) options.push({ label: `Timing: ${timingWords(state.subDelay, state.subSpeed)}`, on: false, opens: true, choose: openTiming });
      if (id === 'subs') options.push({ label: 'Off', on: !mine.some((t) => t.selected), choose: () => send(['set_property', 'sid', 'no']) });
      options.push(...mine.map((t) => ({ label: name(t), on: Boolean(t.selected), choose: () => send(['set_property', id === 'subs' ? 'sid' : 'aid', t.id]) })));
      if (!mine.length && id === 'audio') { say('Only one audio track'); return; }
    } else if (id === 'speakers') {
      title = 'Speakers';
      options = opts.sounds.map((c) => ({ label: c.name, on: c.value === opts.sound(), choose: () => opts.setSound(c.value) }));
    } else if (id === 'picture') {
      title = 'Picture';
      options = opts.visuals.map((v) => ({ label: v.name, on: v.id === opts.visual(), choose: () => opts.setVisual(v.id) }));
      // Then what goes on top of it, each a switch.
      if (opts.show) {
        const sh = opts.show();
        options.push({ label: `Album art on top: ${sh.cover ? 'on' : 'off'}`, on: false, gap: true, choose: () => opts.setShow('cover', !sh.cover) });
        options.push({ label: `Song details: ${sh.words ? 'on' : 'off'}`, on: false, choose: () => opts.setShow('words', !sh.words) });
        if ('lyrics' in sh) options.push({ label: `Lyrics: ${sh.lyrics ? 'on' : 'off'}`, on: false, choose: () => opts.setShow('lyrics', !sh.lyrics) });
      }
    } else if (id === 'queue') {
      options = opts.queue();
      title = `Queue · ${options.length} songs`;
    }
    if (mode !== 'menu') return;
    list = { title, options, at: Math.max(0, options.findIndex((o) => o.on)) };
    mode = 'list';
    drawList(); drawMenu();
  }

  // ---- choosing a menu item
  function choose(id) {
    if (id === 'playhead') {
      if (!(state.duration > 0)) { say('Can\'t move through this one'); return; }
      target = state.position || 0; repeats = 0; mode = 'playhead'; drawMenu(); return;
    }
    if (id === 'pause') { send('cycle pause'); setTimeout(drawMenu, 150); return; }
    if (id === 'prev' || id === 'next') { send(id === 'prev' ? 'playlist-prev' : 'playlist-next'); return; }
    if (id === 'skip' || id === 'whatson') { close(); opts.run('skip'); return; }
    if (id === 'stop') { close(); opts.run('stop'); return; }
    if (id === 'qr') { showQr(); return; }
    openList(id);
  }

  function open() {
    if (opts.hideSeek) opts.hideSeek(); // (the menu has its own progress line)
    if (opts.liftSubs) opts.liftSubs('menu', true);
    mode = 'menu';
    pick = Math.min(pick, items.length - 1);
    if (opts.hideHelp) opts.hideHelp();
    drawMenu();
    lastPress = Date.now();
    // (The time moves along while it's up.) Left alone for a few seconds, it goes by itself
    // (not while QR codes are up: scanning one takes a moment).
    clearInterval(timer);
    timer = setInterval(() => {
      if (mode !== 'qr' && Date.now() - lastPress >= (mode === 'timing' ? TIMING_IDLE_MS : MENU_IDLE_MS)) { close(); return; }
      if (mode === 'menu' || mode === 'playhead') drawMenu();
    }, 1000);
  }
  function close() {
    mode = 'normal'; list = null; qr = null; target = null;
    clearInterval(timer); timer = null; clearInterval(glideTimer); glide = null;
    draw(MENU_ID, null); draw(POP_ID, null);
    if (opts.liftSubs) opts.liftSubs('menu', false);
  }

  // A button's action, as set in Settings → Controller → Buttons in mpv.
  function act(action, phase) {
    if (phase === 'repeat' && !/^(back|fwd|vol)/.test(action)) return; // (only skipping and volume repeat)
    if (action === 'time') { send('script-message tv-overlay-time'); return; }
    if (['stop', 'skip', 'sound', 'visual'].includes(action)) { opts.run(action); return; }
    const cmd = opts.command(action);
    if (cmd) send(cmd);
  }

  // ---- a button: phase 'down' (just pressed), 'repeat' (held: the D-pad repeats) or 'up'
  function input(button, phase) {
    if (mode !== 'normal' && phase !== 'up') lastPress = Date.now();
    if (metaButtons().includes(button)) {
      if (phase === 'down') {
        held.add(button);
        if (mode !== 'normal') close(); // (a trigger while the menu's up: the trigger menu instead)
        // Both together: the trigger lock, on or off.
        if (held.size === 2) {
          locked = !locked;
          if (opts.toast) opts.toast(locked ? ['Trigger lock on', 'The buttons work as if L2 or R2 were held · both again to turn it off'] : ['Trigger lock off']);
        }
      } else if (phase === 'up') {
        held.delete(button);
      }
      updateTrigger();
      return;
    }
    if (phase === 'up') return;

    if (mode === 'info') {
      if (phase === 'down' && (button === B || button === A)) { mode = 'normal'; draw(POP_ID, null); }
      return;
    }
    if (mode === 'normal' && !triggerOn() && noteAction && phase === 'down' && button === noteAction.button && Date.now() < noteAction.until) {
      const { run } = noteAction; noteAction = null; run(); return;
    }

    if (mode === 'normal') {
      const action = actionOf(button);
      // Nothing held: A, B, ◀ ▶ and skip do what they're set to; the menu buttons open the menu;
      // the rest need a trigger.
      if (!triggerOn()) {
        if (action === 'menu' || action === 'menu2') { if (phase === 'down') open(); return; }
        if (action && (ALWAYS.includes(button) || ALWAYS_ACTIONS.includes(action))) act(action, phase);
        return;
      }
      // The trigger menu: each button does what it's set to. ▲ and ▼ (unless set to something
      // else) change the volume.
      if ((button === DPAD.up || button === DPAD.down) && (!action || ['menu', 'menu2', 'time'].includes(action))) {
        send(`no-osd add volume ${button === DPAD.up ? 5 : -5}`); // (the app shows the volume)
        return;
      }
      if (!action || action === 'menu' || action === 'menu2') return;
      act(action, phase);
      return;
    }

    // In the menu.
    const pressed = actionOf(button);
    if (mode === 'menu') {
      if (button === DPAD.left || button === DPAD.right) {
        pick = Math.max(0, Math.min(items.length - 1, pick + (button === DPAD.right ? 1 : -1)));
        drawMenu();
      } else if (button === A && phase === 'down') choose(items[pick]);
      else if (phase === 'down' && (button === B || pressed === 'menu' || pressed === 'menu2')) close();
      return;
    }
    if (mode === 'playhead') {
      if (button === DPAD.left || button === DPAD.right) {
        repeats = phase === 'repeat' ? repeats + 1 : 0;
        const step = repeats > 30 ? 300 : repeats > 15 ? 60 : repeats > 5 ? 30 : 10;
        target = Math.max(0, Math.min((state.duration || 0) - 1, target + (button === DPAD.right ? step : -step)));
        drawMenu();
      } else if (button === A && phase === 'down') {
        send(['seek', target, 'absolute+exact']);
        mode = 'menu'; target = null; setTimeout(drawMenu, 200);
      } else if (button === B && phase === 'down') { mode = 'menu'; target = null; drawMenu(); }
      return;
    }
    if (mode === 'list') {
      if (button === DPAD.up || button === DPAD.down) {
        list.at = Math.max(0, Math.min(list.options.length - 1, list.at + (button === DPAD.down ? 1 : -1)));
        drawList();
      } else if (button === A && phase === 'down') {
        if (list.options[list.at].opens) { list.options[list.at].choose(); return; }
        list.options[list.at].choose();
        mode = 'menu'; list = null; drawList(); drawMenu();
      } else if (button === B && phase === 'down') { mode = 'menu'; list = null; drawList(); drawMenu(); }
      return;
    }
    if (mode === 'timing') {
      if (button === DPAD.left || button === DPAD.right) {
        // (A tenth of a second a press; held, it goes faster.)
        repeats = phase === 'repeat' ? repeats + 1 : 0;
        const step = repeats > 20 ? 1 : repeats > 5 ? 0.5 : 0.1;
        setTiming((state.subDelay || 0) + (button === DPAD.right ? step : -step), state.subSpeed || 1);
      } else if (phase !== 'down') return;
      else if (button === Y) fixDrift();
      else if (button === X) setTiming(0, 1);
      else if (button === B) { setTiming(timingFrom.delay, timingFrom.speed); close(); } else if (button === A) { keepPoint(); close(); }
      return;
    }
    if (mode === 'qr' && phase === 'down' && (button === B || button === A)) { mode = 'menu'; qr = null; draw(POP_ID, null); drawMenu(); }
  }

  return {
    input,
    get mode() { return mode; },
    get trigger() { return triggerOn(); },
    open,
    close,
    showInfo,
    noteAction: (button, ms, run) => { noteAction = ms > 0 ? { button, until: Date.now() + ms, run } : null; },
    // Another file: its subtitles are taken to be right at its start, as they're set.
    newFile: () => { points = [{ t: 0, e: ownTime(0, timing()) }]; if (mode === 'timing') close(); },
    // Pause changed: the menu's Pause / Play follows.
    refresh: () => { if (mode !== 'normal') drawMenu(); },
    stop: () => { clearInterval(timer); clearInterval(glideTimer); },
  };
}

module.exports = { createControls, MENU_ITEMS, timingWords };
