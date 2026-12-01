'use strict';

// Drawing on mpv's screen: styled text and shapes in ASS (the subtitle format mpv's osd-overlay
// takes), on a 1280×720 canvas.
//
// The look is a modern player's (Netflix, Plex, YouTube on a TV): no boxes over the picture, just
// a soft darkening rising from the bottom and falling from the top, the title large at the top
// left, the clock at the top right, a slim progress bar across the bottom with round icon
// buttons under it. Lettering in Inter (bundled in fonts/inter, given to mpv with
// --osd-fonts-dir; mpv's own font if that can't be used). Neutral whites and darks, with the
// theme's highlight colour (Settings → Look) on the progress bar.

// Text inside mpv's styled messages: braces and backslashes would be read as styling.
const escapeAss = (s) => String(s).replace(/\\/g, '\\\\').replace(/[{}]/g, (c) => `\\${c}`);

const FONT = 'Inter';
const DISPLAY = 'Inter Display'; // (Inter's cut for big lettering: the title)

// ---- shapes (ASS drawings). Curves use the usual circle constant, so corners are truly round.
const K = 0.5523;
const R1 = (n) => Math.round(n * 10) / 10;
function roundRect(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = r * (1 - K);
  const P = (...n) => n.map(R1).join(' ');
  return `m ${P(x + r, y)} l ${P(x + w - r, y)} b ${P(x + w - k, y, x + w, y + k, x + w, y + r)} ` +
    `l ${P(x + w, y + h - r)} b ${P(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h)} ` +
    `l ${P(x + r, y + h)} b ${P(x + k, y + h, x, y + h - k, x, y + h - r)} ` +
    `l ${P(x, y + r)} b ${P(x, y + k, x + k, y, x + r, y)}`;
}
// The same, drawn the other way round: inside another shape it cuts a hole (for outlines).
function roundRectBack(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = r * (1 - K);
  const P = (...n) => n.map(R1).join(' ');
  return `m ${P(x + r, y)} b ${P(x + k, y, x, y + k, x, y + r)} l ${P(x, y + h - r)} ` +
    `b ${P(x, y + h - k, x + k, y + h, x + r, y + h)} l ${P(x + w - r, y + h)} ` +
    `b ${P(x + w - k, y + h, x + w, y + h - k, x + w, y + h - r)} l ${P(x + w, y + r)} ` +
    `b ${P(x + w, y + k, x + w - k, y, x + w - r, y)}`;
}
const circle = (cx, cy, r) => roundRect(cx - r, cy - r, 2 * r, 2 * r, r);
const ring = (x, y, w, h, r, t) => `${roundRect(x, y, w, h, r)} ${roundRectBack(x + t, y + t, w - 2 * t, h - 2 * t, Math.max(0, r - t))}`;

// An ASS alpha (00 solid, FF invisible), part-way faded in.
const alpha = (base, k = 1) => {
  const a = Math.max(0, Math.min(255, Math.round(255 - (255 - base) * k)));
  return `&H${a.toString(16).padStart(2, '0').toUpperCase()}&`;
};
// A filled shape.
const fill = (path, color, a = '&H00&', extra = '') => `{\\an7\\pos(0,0)\\bord0\\shad0${extra}\\1c&H${color}&\\1a${a}\\p1}${path}{\\p0}`;
// A line of text. an: where (x, y) is on it (7 top left, 4 middle left, 5 centre, 6 middle right…).
// w: weight (400 regular, 500 medium, 600 semi-bold, 700 bold).
// A faint soft halo keeps it readable over a bright picture (fading with the text).
function text(s, { x, y, an = 4, fs = 20, w = 400, color, a = '&H00&', font = FONT, extra = '', halo: withHalo = true }) {
  if (!withHalo) return `{\\an${an}\\pos(${R1(x)},${R1(y)})\\fn${font}\\fs${fs}\\b${w}\\bord0\\shad0${extra}\\1c&H${color || C.text}&\\alpha${a}}${escapeAss(s)}`;
  const shown = 1 - parseInt(String(a).replace(/[^0-9A-F]/gi, '').slice(-2) || '0', 16) / 255;
  const halo = alpha(0x90, shown);
  return `{\\an${an}\\pos(${R1(x)},${R1(y)})\\fn${font}\\fs${fs}\\b${w}\\bord${(fs / 14).toFixed(1)}\\blur${(fs / 10).toFixed(1)}\\shad0\\3c&H000000&${extra}\\1c&H${color || C.text}&\\alpha${a}\\3a${halo}}${escapeAss(s)}`;
}
// Roughly how wide a line of text is at a size (ASS can't measure): Inter's letters on average.
const textWidth = (t, fs, w = 400) => [...String(t)].reduce((s, ch) => s + (/[MW@%]/.test(ch) ? 0.86 : /[A-Z0-9#&]/.test(ch) ? 0.68 : /[il.,:;'|!· ]/.test(ch) ? 0.28 : /[ftrj()\-]/.test(ch) ? 0.38 : 0.56), 0) * fs * (w >= 600 ? 1.05 : 1);
// Roughly how wide a keycap's name is (kept for older callers).
const capWidth = (name) => Math.max(34, 18 + [...name].reduce((w, ch) => w + (/[▲▼◀▶]/.test(ch) ? 13 : /[A-Z0-9]/.test(ch) ? 11.5 : 9.5), 0));

// ---- colours. Neutral chrome (white text and lines, dark glass), and the theme's colours for
// the highlight (Settings → Look). ASS writes colours blue-green-red: #RRGGBB becomes &HBBGGRR&.
const bgr = (hex) => { const h = String(hex || '').replace('#', ''); return /^[0-9a-f]{6}$/i.test(h) ? (h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2)).toUpperCase() : null; };
const DEFAULT = { bg: '#14181e', surface: '#2c303a', line: '#484e5a', text: '#ffffff', muted: '#aab0be', focus: '#eceef2', onFocus: '#14161c', accent: '#7cc4ff', gold: '#f2c66d' };
const C = {};
function setColors(colors) {
  const c = { ...DEFAULT, ...(colors || {}) };
  for (const k of Object.keys(DEFAULT)) C[k] = bgr(c[k]) || bgr(DEFAULT[k]);
  // The chrome itself stays neutral, whatever the theme: white on dark glass.
  C.white = 'FFFFFF'; C.dim = 'C4C4C4'; C.faint = '9A9A9A'; C.ink = '1A1612'; C.glass = '120E0B'; C.soft = 'E6E2DE';
}
setColors();

// ---- the darkening behind everything (in many thin strips, softened together, easing in).
function gradient(y0, y1, darkest, k, fromTop) {
  const out = []; const N = 26; const h = (y1 - y0) / N;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N; // 0 at y0 .. 1 at y1
    const near = fromTop ? 1 - t : t; // how close to the screen's edge
    const eased = near * near * (3 - 2 * near);
    const a = Math.round(255 - darkest * eased * k);
    const top = Math.round(y0 + i * h) - 1; const bottom = Math.round(y0 + (i + 1) * h) + 1;
    out.push(`{\\an7\\pos(0,0)\\bord0\\shad0\\blur6\\1c&H000000&\\1a&H${Math.max(0, Math.min(255, a)).toString(16).padStart(2, '0').toUpperCase()}&\\p1}m -20 ${top} l 1300 ${top} l 1300 ${bottom} l -20 ${bottom}{\\p0}`);
  }
  return out.join('\n');
}
const scrimBottom = (from, k, darkest = 232) => gradient(from, 740, darkest, k, false);
const scrimTop = (to, k, darkest = 200) => gradient(-20, to, darkest, k, true);
// (Older name: the bottom darkening.)
const scrim = (from, k) => scrimBottom(from, k, 165);

// A soft shadow under a panel (a dark shape, blurred), as it fades in (k 0..1).
const shadow = (x, y, w, h, r, k) => fill(roundRect(x - 6, y + 12, w + 12, h + 6, r + 6), '000000', alpha(0x50, k), '\\blur20');
// A panel of dark glass, with a hairline edge.
const panel = (x, y, w, h, r, k, base = 0x18) => [
  shadow(x, y, w, h, r, k),
  fill(roundRect(x, y, w, h, r), C.glass, alpha(base, k)),
  fill(ring(x, y, w, h, r, 1), C.white, alpha(0xE4, k)),
].join('\n');

// ---- icons, drawn on a 24×24 grid (shapes made from the pieces above)
const tri = (...p) => `m ${p[0]} ${p[1]} l ${p.slice(2).join(' ')}`;
const ICONS = {
  play: () => 'm 8 4.6 b 8 3.8 8.9 3.3 9.6 3.8 l 19.6 10.9 b 20.3 11.4 20.3 12.6 19.6 13.1 l 9.6 20.2 b 8.9 20.7 8 20.2 8 19.4',
  pause: () => `${roundRect(6, 4, 4.4, 16, 1.4)} ${roundRect(13.6, 4, 4.4, 16, 1.4)}`,
  prev: () => `${roundRect(4.5, 5, 2.6, 14, 1.2)} ${tri(19.5, 5.2, 19.5, 18.8, 9, 12)}`,
  next: () => `${roundRect(16.9, 5, 2.6, 14, 1.2)} ${tri(4.5, 5.2, 15, 12, 4.5, 18.8)}`,
  skip: () => `${tri(3, 6, 11.5, 12, 3, 18)} ${tri(11.5, 6, 20, 12, 11.5, 18)}`,
  stop: () => roundRect(5.5, 5.5, 13, 13, 2.6),
  playhead: () => `${roundRect(2.5, 11, 19, 2, 1)} ${circle(9, 12, 4.2)}`,
  subs: () => `${ring(2.5, 5, 19, 14, 3.2, 1.9)} ${roundRect(6, 13, 5, 2, 1)} ${roundRect(12.5, 13, 5.5, 2, 1)} ${roundRect(6, 9.4, 8, 2, 1)}`,
  audio: () => [[4, 9, 6], [8, 6, 12], [12, 3.5, 17], [16, 7, 10], [20, 9.5, 5]].map(([x, , h]) => roundRect(x - 1.1, 12 - h / 2, 2.2, h, 1.1)).join(' '),
  speakers: () => `${roundRect(3, 9, 4.5, 6, 1)} ${tri(7, 9, 12.5, 4.5, 12.5, 19.5, 7, 15)} m 15 8.2 b 17.2 10.4 17.2 13.6 15 15.8 l 16.3 17.1 b 19.2 14.2 19.2 9.8 16.3 6.9 m 17.8 5.4 b 21.8 9.4 21.8 14.6 17.8 18.6 l 19 19.8 b 23.6 15.2 23.6 8.8 19 4.2`,
  picture: () => `${ring(2.5, 4.5, 19, 15, 3, 1.9)} ${tri(5, 17, 10, 10.5, 13.5, 14.5, 15.5, 12.5, 19, 17)} ${circle(16, 8.6, 1.6)}`,
  qr: () => [[3, 3], [14, 3], [3, 14]].map(([x, y]) => `${ring(x, y, 7, 7, 1.6, 1.8)} ${roundRect(x + 2.4, y + 2.4, 2.2, 2.2, 0.6)}`).join(' ') + ` ${roundRect(14, 14, 3, 3, 0.7)} ${roundRect(18, 18, 3, 3, 0.7)} ${roundRect(18, 14, 3, 2.4, 0.7)}`,
  whatson: () => `${ring(2.5, 2.5, 19, 19, 9.5, 1.9)} ${circle(12, 7.8, 1.4)} ${roundRect(10.9, 10.4, 2.2, 7.6, 1.1)}`,
  check: () => 'm 4.5 12.6 l 6.3 10.8 l 9.8 14.3 l 17.7 6.4 l 19.5 8.2 l 9.8 17.9',
  up: () => tri(12, 6, 19, 16, 5, 16),
  down: () => tri(5, 8, 19, 8, 12, 18),
  left: () => tri(16, 5, 16, 19, 6, 12),
  right: () => tri(8, 5, 18, 12, 8, 19),
};
// The icon at x, y (its top left), size pixels square.
function icon(name, x, y, color, a = '&H00&', size = 24) {
  const make = ICONS[name];
  if (!make) return '';
  const s = size / 24;
  const moved = make().replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, px, py) => `${R1(x + px * s)} ${R1(y + py * s)}`);
  return fill(moved, color, a);
}

// ---- a controller button, as a small badge: round for A, B, X, Y and the D-pad, a pill for the
// rest (L1, Select…). Light, with dark lettering, like the prompts in console menus. Returns
// { ass, w } with (x, cy) its left edge and middle.
const ARROWS = { '▲': 'up', '▼': 'down', '◀': 'left', '▶': 'right' };
function badge(key, x, cy, k = 1, size = 26) {
  const a = alpha(0x00, k);
  const round = /^[ABXY]$/.test(key) || ARROWS[key];
  const fs = Math.round(size * 0.56);
  const w = round ? size : Math.max(size, textWidth(key, fs, 700) + size * 0.62);
  const out = [fill(roundRect(x, cy - size / 2, w, size, size / 2), C.soft, a)];
  if (ARROWS[key]) out.push(icon(ARROWS[key], x + size * 0.2, cy - size * 0.3, C.ink, a, size * 0.6));
  else out.push(text(key, { x: x + w / 2, y: cy + 0.5, an: 5, fs, w: 700, color: C.ink, a, halo: false }));
  return { ass: out.join('\n'), w };
}
// A row of hints, centred on cx: [[keys, label], ...], e.g. [[['A'], 'Select'], [['B'], 'Back']].
function hints(list, cx, cy, k = 1, size = 24) {
  const fs = Math.round(size * 0.68);
  const widthOf = ([keys, label]) => keys.length * (size + 5) + 6 + textWidth(label, fs, 500);
  const total = list.reduce((s, h) => s + widthOf(h), 0) + (list.length - 1) * 26;
  let x = cx - total / 2; const out = [];
  for (const h of list) {
    for (const key of h[0]) { const b = badge(key, x, cy, k, size); out.push(b.ass); x += b.w + 5; }
    out.push(text(h[1], { x: x + 1, y: cy, an: 4, fs, w: 500, color: C.soft, a: alpha(0x00, k) }));
    x += 6 + textWidth(h[1], fs, 500) + 26;
  }
  return out.join('\n');
}

// ---- the parts every player screen shares: what's playing at the top, the progress at the bottom

// Seconds as 1:05:30 or 4:07.
const clock = (s) => {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};
const timeOfDay = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// The title split for its two lines: an episode's show big, "S1E3 · Name" under it.
function titleLines(title, kind) {
  const t = String(title || '');
  if (kind === 'live' || kind === 'station') return [t, ''];
  const i = t.indexOf(' · ');
  return i > 0 ? [t.slice(0, i), t.slice(i + 3)] : [t, ''];
}

// The top: title (and its second line) on the left, the time and when it ends on the right.
function topBar(info, k = 1) {
  const [big, small] = titleLines(info.title, info.kind);
  const fit = (s, fs, max) => { let out = s; while (out.length > 4 && textWidth(out, fs, 700) > max) out = out.slice(0, -2); return out === s ? s : `${out.trimEnd()}…`; };
  const out = [scrimTop(small ? 220 : 190, k)];
  out.push(text(fit(big, 34, 860), { x: 64, y: 58, an: 4, fs: 34, w: 700, font: DISPLAY, a: alpha(0x00, k) }));
  if (small) out.push(text(fit(small, 20, 860), { x: 65, y: 92, an: 4, fs: 20, w: 500, color: C.dim, a: alpha(0x00, k) }));
  const now = new Date();
  out.push(text(timeOfDay(now), { x: 1216, y: 58, an: 6, fs: 24, w: 600, a: alpha(0x00, k) }));
  const left = info.duration > 0 ? (info.duration - (info.position || 0)) / (info.speed || 1) : 0;
  if (left > 0 && info.kind !== 'live' && info.kind !== 'station') {
    out.push(text(`Ends at ${timeOfDay(new Date(now.getTime() + left * 1000))}`, { x: 1216, y: 88, an: 6, fs: 17, w: 500, color: C.dim, a: alpha(0x00, k) }));
  }
  return out.join('\n');
}

// The progress bar across the bottom, with the time so far and the time left under it.
// y: the bar's middle. target: Playhead's marker (seconds), or null. big: drawn thicker (Playhead).
const BAR = { x: 64, w: 1152 };
function progress(info, y, k = 1, { target = null, big = false } = {}) {
  const dur = info.duration || 0;
  if (!(dur > 0) || info.kind === 'live' || info.kind === 'station') return '';
  const a = alpha(0x00, k);
  const h = big ? 8 : 5; const { x, w } = BAR;
  const f = Math.max(0, Math.min(1, (info.position || 0) / dur));
  const out = [];
  out.push(fill(roundRect(x, y - h / 2, w, h, h / 2), C.white, alpha(0xB0, k)));
  out.push(fill(roundRect(x, y - h / 2, Math.max(h, w * f), h, h / 2), C.accent, a));
  // The knob: where it's got to.
  const kx = x + w * f;
  out.push(fill(circle(kx, y + 1.5, big ? 9 : 7.5), '000000', alpha(0x90, k), '\\blur3'));
  out.push(fill(circle(kx, y, big ? 8 : 6.5), C.white, a));
  // Times: so far on the left, left to go on the right.
  const shown = target != null ? target : (info.position || 0);
  out.push(text(clock(shown), { x, y: y + 24, an: 4, fs: 18, w: 600, a }));
  out.push(text(`−${clock(dur - shown)}`, { x: x + w, y: y + 24, an: 6, fs: 18, w: 600, color: C.dim, a }));
  if (target != null) {
    // Playhead: a marker where you'd land, and a bubble saying when (and how far from now).
    const tx = x + w * Math.max(0, Math.min(1, target / dur));
    out.push(fill(roundRect(Math.min(kx, tx), y - h / 2, Math.abs(tx - kx), h, h / 2), C.white, alpha(0x60, k)));
    out.push(fill(circle(tx, y + 2, 13), '000000', alpha(0x80, k), '\\blur4'));
    out.push(fill(circle(tx, y, 12), C.white, a));
    out.push(fill(circle(tx, y, 6), C.accent, a));
    const d = target - (info.position || 0);
    const main = clock(target); const diff = `${d >= 0 ? '+' : '−'}${clock(Math.abs(d))}`;
    const bw = textWidth(main, 22, 700) + textWidth(diff, 17, 500) + 44;
    const bx = Math.max(x, Math.min(x + w - bw, tx - bw / 2)); const by = y - 58;
    out.push(fill(roundRect(bx, by, bw, 38, 19), C.glass, alpha(0x18, k)));
    out.push(fill(ring(bx, by, bw, 38, 19, 1), C.white, alpha(0xD8, k)));
    out.push(text(main, { halo: false, x: bx + 16, y: by + 19, an: 4, fs: 22, w: 700, a }));
    out.push(text(diff, { halo: false, x: bx + bw - 16, y: by + 19.5, an: 6, fs: 17, w: 500, color: C.dim, a }));
  }
  return out.join('\n');
}

module.exports = {
  escapeAss, roundRect, roundRectBack, circle, ring, alpha, fill, text, textWidth, capWidth, C, setColors,
  shadow, panel, scrim, scrimTop, scrimBottom, icon, ICONS, badge, hints, clock, titleLines, topBar, progress, BAR, FONT, DISPLAY,
};
