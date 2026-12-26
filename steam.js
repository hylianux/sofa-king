'use strict';

// Settings → Setup → Steam: SOFA King as a non-Steam game, with its pictures (library
// tile, wide tile, banner, logo, icon), the way you'd do it by hand in Steam.
//
// Steam keeps its non-Steam games in userdata/<account>/config/shortcuts.vdf (Valve's binary
// "KeyValues" format), reads it when it starts and writes it back when it closes, so a game can
// only be added while Steam is closed. Pictures are plain files in config/grid/, named after the
// game's number, and can be put there any time (Steam shows them after its next start). Every
// other game in the file is kept exactly as it was.

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const NAME = 'SOFA King';
const ART = path.join(__dirname, 'build', 'steam');
// Our pictures, and the name Steam looks for in grid/ (<number> + this).
const PICTURES = [
  ['library-600x900.png', 'p.png'],   // the tall library tile
  ['wide-920x430.png', '.png'],       // the wide tile (Recent games)
  ['hero-3840x1240.png', '_hero.png'], // the banner at the top of its page
  ['logo-1280x400.png', '_logo.png'], // the logo over the banner
  ['icon-256.png', '_icon.png'],      // the small icon (also named in the shortcut)
];

// ---------------------------------------------------------------- binary KeyValues

// A map is a list of [type, key, value] (order and types kept, so unknown entries survive):
// 0 map, 1 text, 2 32-bit number, 3 float, 7 64-bit number (kept as raw bytes), 8 end of map.
function readMap(buf, at) {
  const entries = [];
  const text = () => { const end = buf.indexOf(0, at); if (end < 0) throw new Error('bad vdf'); const s = buf.toString('utf8', at, end); at = end + 1; return s; };
  for (;;) {
    if (at >= buf.length) throw new Error('bad vdf');
    const type = buf[at++];
    if (type === 8) return [entries, at];
    const key = text();
    let value;
    if (type === 0) [value, at] = readMap(buf, at);
    else if (type === 1) value = text();
    else if (type === 2) { value = buf.readInt32LE(at); at += 4; }
    else if (type === 3) { value = buf.readFloatLE(at); at += 4; }
    else if (type === 7) { value = buf.subarray(at, at + 8); at += 8; }
    else throw new Error(`bad vdf (type ${type})`);
    entries.push([type, key, value]);
  }
}
function parseVdf(buf) {
  if (!buf || !buf.length) return [[0, 'shortcuts', []]];
  return readMap(buf, 0)[0];
}
function writeMap(entries, out) {
  for (const [type, key, value] of entries) {
    out.push(Buffer.from([type]), Buffer.from(key + '\0', 'utf8'));
    if (type === 0) writeMap(value, out);
    else if (type === 1) out.push(Buffer.from(String(value) + '\0', 'utf8'));
    else if (type === 2) { const b = Buffer.alloc(4); b.writeInt32LE(value | 0); out.push(b); }
    else if (type === 3) { const b = Buffer.alloc(4); b.writeFloatLE(value); out.push(b); }
    else if (type === 7) out.push(Buffer.from(value));
  }
  out.push(Buffer.from([8]));
}
function buildVdf(entries) { const out = []; writeMap(entries, out); return Buffer.concat(out); }
const get = (map, key) => { const e = map.find((x) => x[1].toLowerCase() === key.toLowerCase()); return e ? e[2] : undefined; };
function set(map, type, key, value) {
  const e = map.find((x) => x[1].toLowerCase() === key.toLowerCase());
  if (e) { e[0] = type; e[2] = value; } else map.push([type, key, value]);
}

// ---------------------------------------------------------------- Steam's folders

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
function steamRoots(home = os.homedir()) {
  const found = [path.join(home, '.steam', 'steam'), path.join(home, '.local', 'share', 'Steam'), path.join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam')]
    .map(real).filter((d) => d && fs.existsSync(path.join(d, 'userdata')));
  return [...new Set(found)];
}
// The Steam accounts on this computer: the one signed in most recently, if Steam says which.
function accounts(root) {
  let ids = [];
  try { ids = fs.readdirSync(path.join(root, 'userdata')).filter((d) => /^\d+$/.test(d) && d !== '0'); } catch { return []; }
  try {
    const users = fs.readFileSync(path.join(root, 'config', 'loginusers.vdf'), 'utf8');
    for (const m of users.matchAll(/"(\d{17})"\s*\{([^}]*)\}/g)) {
      if (/"MostRecent"\s*"1"/.test(m[2])) {
        const id = String(BigInt(m[1]) & 0xffffffffn);
        if (ids.includes(id)) return [id];
      }
    }
  } catch { /* no list: all of them */ }
  return ids;
}
// Is Steam running? (Any process called steam.)
function steamRunning() {
  if (process.env.SOFA_STEAM_RUNNING) return process.env.SOFA_STEAM_RUNNING === '1'; // (tests only)
  try {
    return fs.readdirSync('/proc').some((p) => /^\d+$/.test(p) && (() => { try { return fs.readFileSync(`/proc/${p}/comm`, 'utf8').trim() === 'steam'; } catch { return false; } })());
  } catch { return false; }
}

// ---------------------------------------------------------------- the shortcut

const quoted = (p) => `"${p}"`;
// The number Steam gives a non-Steam game (the same sum Steam and Steam ROM Manager use).
const shortcutId = (exe, name) => ((zlib.crc32(quoted(exe) + name) | 0x80000000) >>> 0);
// The tiles we add: SOFA King itself, and TV Off (Settings → Setup → Steam → Your TV), which runs the
// same AppImage with --tv-off, switches the TV off and closes straight away. (No TV On tile: with the
// TV off you can't see it to pick it. A controller button wakes it instead: tv-wake.py.)
const TILES = {
  app: { name: NAME, launch: '', art: ART },
  tvOff: { name: 'TV Off', launch: '--tv-off', art: path.join(ART, 'tv-off') },
};
const target = (sc) => String(get(sc, 'Exe') || '').replace(/^"|"$/g, '');
const ourAppImage = (sc, exe) => target(sc) === exe || /sofa-king[^/]*\.appimage$/i.test(target(sc));
// Ours: SOFA King is named SOFA King, or points at a SOFA King AppImage with no launch options (it may
// have been moved or renamed); a TV tile points at one with its own launch option.
const isOurs = (sc, exe, tile = TILES.app) => {
  const opts = String(get(sc, 'LaunchOptions') || '').trim();
  if (tile.launch) return ourAppImage(sc, exe) && opts === tile.launch;
  return get(sc, 'AppName') === NAME || (ourAppImage(sc, exe) && !/--tv-(on|off)/.test(opts));
};

// What's there for each account: { root, account, file, shortcuts, ours (the entry or null) }.
function look(exe, home, tile = TILES.app) {
  const out = [];
  for (const root of steamRoots(home)) {
    for (const account of accounts(root)) {
      const file = path.join(root, 'userdata', account, 'config', 'shortcuts.vdf');
      let tree;
      try { tree = parseVdf(fs.existsSync(file) ? fs.readFileSync(file) : null); } catch { tree = null; }
      const list = tree && get(tree, 'shortcuts');
      const ours = Array.isArray(list) ? (list.find((e) => e[0] === 0 && isOurs(e[2], exe, tile)) || null) : null;
      out.push({ root, account, file, tree, list, ours });
    }
  }
  return out;
}

// What Settings shows: is Steam here, running, and is SOFA King in it already?
function state({ exe, home } = {}) {
  const places = exe ? look(exe, home) : [];
  const added = (tile) => { const pl = exe ? look(exe, home, tile) : []; return pl.length > 0 && pl.every((p) => p.ours); };
  return {
    steam: steamRoots(home).length > 0,
    accounts: places.length,
    running: steamRunning(),
    added: places.length > 0 && places.every((p) => p.ours),
    tvAdded: added(TILES.tvOff),
    unreadable: places.some((p) => !p.tree),
  };
}

function copyPictures(dir, id, art = ART) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [from, to] of PICTURES) fs.copyFileSync(path.join(art, from), path.join(dir, `${id}${to}`));
  return path.join(dir, `${id}_icon.png`);
}

// Add SOFA King (or bring its entry up to date) and put the pictures in, for each account.
// Answers { ok, added, updated, pictures } or { error: 'no-steam' | 'running' | 'unreadable' }.
// With Steam running, a game that's already there still gets its pictures; adding one waits.
function add({ exe, home, tiles = ['app'] } = {}) {
  if (!exe) return { error: 'no-appimage' };
  const sum = { ok: true, added: 0, updated: 0, pictures: 0, waiting: 0 };
  for (const t of tiles) {
    const r = addTile({ exe, home, tile: TILES[t] });
    if (r.error) return r;
    for (const k of ['added', 'updated', 'pictures', 'waiting']) sum[k] += r[k];
  }
  return sum;
}
function addTile({ exe, home, tile }) {
  const places = look(exe, home, tile);
  if (!places.length) return { error: 'no-steam' };
  const running = steamRunning();
  let added = 0; let updated = 0; let pictures = 0; let waiting = 0;
  for (const p of places) {
    const grid = path.join(path.dirname(p.file), 'grid');
    if (p.ours) {
      const sc = p.ours[2];
      const old = get(sc, 'appid');
      const id = old != null ? (old >>> 0) : shortcutId(target(sc), String(get(sc, 'AppName') || tile.name));
      const icon = copyPictures(grid, id, tile.art); pictures++;
      if (!running && (get(sc, 'Exe') !== quoted(exe) || get(sc, 'icon') !== icon)) {
        // Moved, or added by hand: point it at this AppImage, with our icon.
        set(sc, 1, 'Exe', quoted(exe));
        set(sc, 1, 'StartDir', quoted(path.dirname(exe)));
        set(sc, 1, 'icon', icon);
        if (old == null) set(sc, 2, 'appid', id | 0);
        save(p); updated++;
      }
      continue;
    }
    if (!p.tree) return { error: 'unreadable' };
    if (running) { waiting++; continue; }
    // (Steam's number comes from the program and the name, so each tile has its own.)
    const id = shortcutId(exe, tile.name);
    const icon = copyPictures(grid, id, tile.art); pictures++;
    const index = String(p.list.length ? Math.max(...p.list.map((e) => Number(e[1]) || 0)) + 1 : 0);
    p.list.push([0, index, [
      [2, 'appid', id | 0],
      [1, 'AppName', tile.name],
      [1, 'Exe', quoted(exe)],
      [1, 'StartDir', quoted(path.dirname(exe))],
      [1, 'icon', icon],
      [1, 'ShortcutPath', ''],
      [1, 'LaunchOptions', tile.launch],
      [2, 'IsHidden', 0],
      [2, 'AllowDesktopConfig', 1],
      [2, 'AllowOverlay', 1],
      [2, 'OpenVR', 0],
      [2, 'Devkit', 0],
      [1, 'DevkitGameID', ''],
      [2, 'DevkitOverrideAppID', 0],
      [2, 'LastPlayTime', 0],
      [1, 'FlatpakAppID', ''],
      [0, 'tags', []],
    ]]);
    save(p); added++;
  }
  if (waiting && !added && !updated && !pictures) return { error: 'running' };
  return { ok: true, added, updated, pictures, waiting };
}

// Written beside it first, then swapped in, with the old one kept as shortcuts.vdf.sofa-king-backup.
function save(p) {
  fs.mkdirSync(path.dirname(p.file), { recursive: true });
  if (fs.existsSync(p.file)) fs.copyFileSync(p.file, p.file + '.sofa-king-backup');
  const tmp = p.file + '.sofa-king-new';
  fs.writeFileSync(tmp, buildVdf(p.tree));
  fs.renameSync(tmp, p.file);
}

module.exports = { state, add, steamRunning, parseVdf, buildVdf, shortcutId, NAME, TILES };
