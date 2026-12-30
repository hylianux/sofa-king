require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Settings → General → Add to Steam, against a PRETEND home folder with a pretend Steam in it (two
// accounts, the newest signed in; a game already in the list). Steam being open is pretended with
// SOFA_STEAM_RUNNING, which also stops the app from running the real steam command.
const path = require('path'); const fs = require('fs'); const zlib = require('zlib');
const OUTDIR = path.join(__dirname, 'out');
const HOME = path.join(OUTDIR, 'home-steam');
fs.rmSync(HOME, { recursive: true, force: true });
process.env.HOME = HOME; // (before anything asks where home is)
process.env.SOFA_STEAM_RUNNING = '1';
process.env.SOFA_STEAM_CEF_PORT = '18099'; // (nothing there: never the real Steam)
process.env.APPIMAGE = path.join(HOME, 'Applications', 'SOFA-King-0.1.0-beta.22-x86_64.AppImage');
delete process.env.GAMESCOPE_WAYLAND_DISPLAY;
const { app, BaseWindow } = require('electron');
const UD = path.join(OUTDIR, 'userdata-steam');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));

// The pretend Steam: ~/.steam/steam is a link to ~/.local/share/Steam (as on most installs).
const ROOT = path.join(HOME, '.local', 'share', 'Steam');
const ME = '12345'; const OTHER = '99999';
for (const a of [ME, OTHER]) fs.mkdirSync(path.join(ROOT, 'userdata', a, 'config'), { recursive: true });
fs.mkdirSync(path.join(HOME, '.steam'), { recursive: true });
fs.symlinkSync(ROOT, path.join(HOME, '.steam', 'steam'));
fs.mkdirSync(path.join(ROOT, 'config'), { recursive: true });
const sid = (a) => String(76561197960265728n + BigInt(a));
fs.writeFileSync(path.join(ROOT, 'config', 'loginusers.vdf'), `"users"\n{\n\t"${sid(OTHER)}"\n\t{\n\t\t"AccountName"\t\t"other"\n\t\t"MostRecent"\t\t"0"\n\t}\n\t"${sid(ME)}"\n\t{\n\t\t"AccountName"\t\t"me"\n\t\t"MostRecent"\t\t"1"\n\t}\n}\n`);
fs.mkdirSync(path.dirname(process.env.APPIMAGE), { recursive: true }); fs.writeFileSync(process.env.APPIMAGE, '');
// A game already there, written byte by byte (a 64-bit field and a tag too, which must survive).
const B = (...parts) => Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : typeof p === 'number' ? Buffer.from([p]) : Buffer.from(p + '\0'))));
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
const otherGame = B(0, '0', 2, 'appid', i32(-123456789), 1, 'AppName', 'Other Game', 1, 'Exe', '"/opt/other/game"', 7, 'SomeBigNumber', Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]), 0, 'tags', 1, '0', 'favourite', 8, 8);
const VDF = path.join(ROOT, 'userdata', ME, 'config', 'shortcuts.vdf');
fs.writeFileSync(VDF, B(0, 'shortcuts', otherGame, 8, 8));
const otherVdf = path.join(ROOT, 'userdata', OTHER, 'config', 'shortcuts.vdf');
fs.writeFileSync(otherVdf, B(0, 'shortcuts', 8, 8));

require(path.join(__dirname, '..', '..', 'main.js'));
const steam = require(path.join(__dirname, '..', '..', 'steam.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.join(OUTDIR, 'steam.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n')); };
const ours = () => {
  const tree = steam.parseVdf(fs.readFileSync(VDF));
  const list = tree[0][2];
  return { list, sofa: list.filter((e) => e[2].some((x) => x[1] === 'AppName' && x[2] === 'SOFA King')) };
};
const field = (sc, k) => (sc[2].find((x) => x[1] === k) || [])[2];

app.whenReady().then(async () => {
  await wait(4000);
  const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
  const js = (c) => wc.executeJavaScript(c);
  await js("openSettings({ tab: 'general' }).then(() => 0)"); await wait(800);
  await js("document.getElementById('st-add').focus(); 0"); await wait(600);
  check('Steam open, not added: says so', /Not in your Steam library yet\. Steam is open/.test(await js("document.getElementById('st-status').textContent")));

  // Press it with Steam open: asked to close Steam. No: nothing changes.
  const before = fs.readFileSync(VDF);
  await js("document.getElementById('st-add').click(); 0"); await wait(800);
  check('asks before closing Steam', /Close Steam for a moment\?/.test(await js("document.getElementById('sure-title').textContent")));
  await wc.capturePage().then((img) => fs.writeFileSync(path.join(OUTDIR, 'steam-ask.png'), img.toPNG()));
  await js("document.getElementById('sure-no').click(); 0"); await wait(500);
  check('No: Steam\'s list untouched', fs.readFileSync(VDF).equals(before));

  // Yes: Steam "closes" a second later, SOFA King goes in, Steam is started again.
  await js("document.getElementById('st-add').click(); 0"); await wait(800);
  await js("document.getElementById('sure-yes').click(); 0");
  await wait(1000); process.env.SOFA_STEAM_RUNNING = '0';
  await wait(4000);
  const { list, sofa } = ours();
  const exe = process.env.APPIMAGE;
  const id = ((zlib.crc32(`"${exe}"SOFA King`) | 0x80000000) >>> 0);
  check('added once, after the other game', list.length === 2 && sofa.length === 1 && list[0][2].some((x) => x[2] === 'Other Game'));
  check('its number, address and folder', field(sofa[0], 'appid') >>> 0 === id && field(sofa[0], 'Exe') === `"${exe}"` && field(sofa[0], 'StartDir') === `"${path.dirname(exe)}"`, String(field(sofa[0], 'appid') >>> 0));
  check('the other game kept byte for byte', fs.readFileSync(VDF).includes(otherGame));
  check('the old list kept as a backup', fs.readFileSync(VDF + '.sofa-king-backup').equals(before));
  const grid = path.join(ROOT, 'userdata', ME, 'config', 'grid');
  const want = [`${id}p.png`, `${id}.png`, `${id}_hero.png`, `${id}_logo.png`, `${id}_icon.png`];
  check('all five pictures in grid/', want.every((f) => fs.existsSync(path.join(grid, f))), fs.existsSync(grid) ? fs.readdirSync(grid).join(' ') : 'no grid');
  check('the icon named in the shortcut', field(sofa[0], 'icon') === path.join(fs.realpathSync(grid), `${id}_icon.png`), field(sofa[0], 'icon'));
  check('only the newest account touched', fs.readFileSync(otherVdf).length === 13 && !fs.existsSync(path.join(ROOT, 'userdata', OTHER, 'config', 'grid')));
  const logText = fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8');
  check('Steam closed and started again (pretend)', /would run steam -shutdown/.test(logText) && /would run steam\s*$/m.test(logText));
  check('Settings says it\'s there', /is in your Steam library/.test(await js("document.getElementById('st-status').textContent")));
  await wc.capturePage().then((img) => fs.writeFileSync(path.join(OUTDIR, 'steam-added.png'), img.toPNG()));

  // Again, with Steam open: no second copy; the pictures are put back.
  process.env.SOFA_STEAM_RUNNING = '1';
  fs.rmSync(path.join(grid, `${id}_hero.png`));
  await js("document.getElementById('st-add').click(); 0"); await wait(1200);
  check('again: no second copy, banner back', ours().sofa.length === 1 && fs.existsSync(path.join(grid, `${id}_hero.png`)));

  // Added by hand, with another name and an older AppImage: found, pictures under its own number;
  // pointed at this AppImage once Steam is closed.
  const handId = -987654321;
  fs.writeFileSync(VDF, B(0, 'shortcuts', otherGame, 0, '1', 2, 'appid', i32(handId), 1, 'AppName', 'SOFA', 1, 'Exe', '"/home/x/Downloads/SOFA-King-0.1.0-beta.9-x86_64.AppImage"', 8, 8, 8));
  await js("document.getElementById('st-add').click(); 0"); await wait(1200);
  const hand = handId >>> 0;
  check('added by hand: its pictures, Steam open so the entry waits', fs.existsSync(path.join(grid, `${hand}p.png`)) && /beta\.9/.test(field(ours().list[1], 'Exe')));
  process.env.SOFA_STEAM_RUNNING = '0';
  await js("document.getElementById('st-add').click(); 0"); await wait(1200);
  const h = ours().list;
  check('then pointed at this AppImage, same number', h.length === 2 && field(h[1], 'Exe') === `"${exe}"` && field(h[1], 'appid') === handId && field(h[1], 'AppName') === 'SOFA');

  // A broken list is left alone.
  fs.writeFileSync(VDF, Buffer.from([0, 0x73, 0x68]));
  const r = await js('tv.steamAdd()');
  check('a broken list is left alone', r.error === 'unreadable' && fs.readFileSync(VDF).length === 3);
  app.exit(0);
});
