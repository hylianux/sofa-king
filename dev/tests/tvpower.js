require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Your TV on and off (owner, December 26, 2026: "build it into sofa king and then add under the
// Steam section the ability to add TV on and TV off buttons … include instructions … a little
// password box … for the pre-shared key"). A PRETEND Sony TV (IP control: /sony/system, the key in
// X-Auth-PSK) and a PRETEND Steam in a pretend home folder. Checks: Settings' steps and boxes, the
// key typed as dots and never shown or logged, Check / Turn on / Turn off, a wrong key and no TV
// said plainly, on at start, TV On and TV Off added to Steam with their pictures and launch options
// (SOFA King's own entry untouched), and the app run as `--tv-off` (what the tile does) switching
// the TV off without opening a window.
// Run as a child with --tv-off by the test itself (the tile's way in).
const QUICK = process.argv.includes('--tv-off');
const path = require('path'); const fs = require('fs'); const http = require('http');
const OUTDIR = path.join(__dirname, 'out');
const HOME = path.join(OUTDIR, 'home-tvpower');
const UD = path.join(OUTDIR, 'userdata-tvpower');
const { app, BaseWindow } = require('electron');
if (QUICK) {
  app.setPath('userData', UD);
  require(path.join(__dirname, '..', '..', 'main.js'));
  return;
}
fs.rmSync(HOME, { recursive: true, force: true });
process.env.HOME = HOME;
process.env.SOFA_STEAM_RUNNING = '0';
process.env.SOFA_STEAM_CEF_PORT = '18098'; // (nothing there: never the real Steam)
// The regular "is the TV on?" check every 1.5 s (30 s really), and the TV only woken once it's been
// off 4 s (15 s really).
process.env.SOFA_TV_POLL_MS = '1500';
// A pretend Roku TV too (the brand picker: tvbrands.js has its own test, dev/tests/tvbrands.js).
const ROKU_PORT = 18338;
process.env.SOFA_TV_PORTS = JSON.stringify({ roku: ROKU_PORT });
const rokuKeys = []; let rokuMode = 'DisplayOff';
require('http').createServer((q, r) => {
  if (q.url === '/query/device-info') return r.end(`<device-info><power-mode>${rokuMode}</power-mode></device-info>`);
  const k = q.method === 'POST' && q.url.match(/^\/keypress\/(\w+)$/);
  if (k) { rokuKeys.push(k[1]); rokuMode = k[1] === 'PowerOn' ? 'PowerOn' : 'DisplayOff'; return r.end(); }
  r.writeHead(404); r.end();
}).listen(ROKU_PORT, '127.0.0.1');
process.env.SOFA_TV_SETTLE_MS = '4000';
process.env.SOFA_TV_CHECK_MS = '3500'; // (watching for the TV showing its input after a wake: 20 s really)
const SETTLE = 4000;
// The wake helper's install goes into the pretend home, with a pretend systemctl (never the real one).
process.env.XDG_DATA_HOME = path.join(HOME, '.local', 'share');
process.env.XDG_CONFIG_HOME = path.join(HOME, '.config');
const SYSTEMCTL_LOG = path.join(OUTDIR, 'tvpower-systemctl.txt');
const FAKE_SYSTEMCTL = path.join(OUTDIR, 'tvpower-systemctl.sh');
fs.writeFileSync(FAKE_SYSTEMCTL, `#!/bin/sh\necho "$*" >> "${SYSTEMCTL_LOG}"\ncase "$*" in *is-active*) echo active;; esac\nexit 0\n`, { mode: 0o755 });
fs.rmSync(SYSTEMCTL_LOG, { force: true });
process.env.SOFA_SYSTEMCTL = FAKE_SYSTEMCTL;
process.env.SOFA_PYTHON = '/usr/bin/python3';
process.env.APPIMAGE = path.join(HOME, 'Applications', 'SOFA-King-1.2.6-x86_64.AppImage');
delete process.env.GAMESCOPE_WAYLAND_DISPLAY;
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const KEY = 'pretend-key-4417';
const PORT = 18331;
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, debugLog: true, tv: { onAtStart: true } }));

// The pretend Steam (one account), SOFA King already in it.
const ROOT = path.join(HOME, '.local', 'share', 'Steam');
fs.mkdirSync(path.join(ROOT, 'userdata', '12345', 'config'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'config'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'config', 'loginusers.vdf'), `"users"\n{\n\t"${String(76561197960265728n + 12345n)}"\n\t{\n\t\t"AccountName"\t\t"me"\n\t\t"MostRecent"\t\t"1"\n\t}\n}\n`);
fs.mkdirSync(path.join(HOME, '.steam'), { recursive: true });
fs.symlinkSync(ROOT, path.join(HOME, '.steam', 'steam'));
fs.mkdirSync(path.dirname(process.env.APPIMAGE), { recursive: true }); fs.writeFileSync(process.env.APPIMAGE, '');
const VDF = path.join(ROOT, 'userdata', '12345', 'config', 'shortcuts.vdf');

// The pretend TV: answers only with the right key; remembers what it was asked.
const tvAsked = []; let power = 'standby'; let tvDark = false; let onAt = 0; let noIrcc = false;
http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let m = {}; try { m = JSON.parse(body); } catch {}
    tvAsked.push({ url: req.url, key: req.headers['x-auth-psk'] || '', method: req.url === '/sony/IRCC' ? 'WakeUp' : m.method, params: m.params });
    // The remote's WakeUp button (Sony's IRCC), as the real TV takes it; refused when noIrcc.
    if (req.url === '/sony/IRCC') {
      if (req.headers['x-auth-psk'] !== KEY || noIrcc) { res.writeHead(noIrcc ? 404 : 403); return res.end(''); }
      if (/AAAAAQAAAAEAAAAuAw==/.test(body) && power !== 'on') { power = 'on'; onAt = Date.now(); }
      res.setHeader('content-type', 'text/xml'); return res.end('<ok/>');
    }
    res.setHeader('content-type', 'application/json');
    if (req.url !== '/sony/system' && req.url !== '/sony/avContent') { res.writeHead(404); return res.end('{}'); }
    if (req.headers['x-auth-psk'] !== KEY) { res.writeHead(403); return res.end(JSON.stringify({ error: [403, 'Forbidden'], id: m.id })); }
    // What's playing: Illegal State for 1.5 s after it comes on (as the real one), then HDMI 3; dark: never.
    if (m.method === 'getPlayingContentInfo') {
      if (power !== 'on') return res.end(JSON.stringify({ error: [40005, 'Display Is Turned off'], id: m.id }));
      if (tvDark || Date.now() - onAt < 1500) return res.end(JSON.stringify({ error: [7, 'Illegal State'], id: m.id }));
      return res.end(JSON.stringify({ result: [{ uri: 'extInput:hdmi?port=3', source: 'extInput:hdmi', title: 'HDMI 3 (eARC/ARC)' }], id: m.id }));
    }
    if (m.method === 'getPowerStatus') return res.end(JSON.stringify({ result: [{ status: power === 'on' ? 'active' : 'standby' }], id: m.id }));
    if (m.method === 'setPowerStatus') { power = m.params[0].status ? 'on' : 'standby'; if (power === 'on') onAt = Date.now(); return res.end(JSON.stringify({ result: [], id: m.id })); }
    res.end(JSON.stringify({ error: [12, 'No Such Method'], id: m.id }));
  });
}).listen(PORT, '127.0.0.1');

require(path.join(__dirname, '..', '..', 'main.js'));
const steam = require(path.join(__dirname, '..', '..', 'steam.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.join(OUTDIR, 'tvpower.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };
const field = (sc, k) => (sc[2].find((x) => x[1] === k) || [])[2];

app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 60 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500);
    await wait(3000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    check('on at start does nothing without a TV set up', tvAsked.length === 0);
    await js("openSettings({ tab: 'setup' }).then(() => 0)"); await wait(600);
    await js("(() => { const t = document.getElementById('tv-host'); goToSetting({ tab: 'setup', group: t.closest('.s-group'), target: t }); })(); 0"); await wait(700);
    check('the steps are there (IP control, Pre-Shared Key, Remote start)', await js("(() => { const t = document.getElementById('tv-steps').textContent; return /IP control/.test(t) && /Normal and Pre-Shared Key/.test(t) && /Remote start/.test(t); })()"));
    check('nothing to try until it\'s set up', await js("document.getElementById('tv-on').disabled && /Type the TV's address/.test(document.getElementById('tv-status').textContent)"));

    // The address, then the key through the password box.
    await js(`document.getElementById('tv-host').click(); 0`); await wait(500);
    await js(`finishAsk('127.0.0.1:${PORT}'); 0`); await wait(600);
    check('the address shows', (await js("document.getElementById('tv-host-value').textContent")) === `127.0.0.1:${PORT}`);
    await js(`document.getElementById('tv-key').click(); 0`); await wait(500);
    await js(`setAsk(${JSON.stringify(KEY)}); 0`); await wait(200);
    const typing = await js("document.getElementById('ask-text').textContent");
    check('the key is typed as dots', /^•+$/.test(typing) && typing.length === KEY.length, typing);
    await js('finishAsk(ask.value); 0'); await wait(600);
    const keyShown = await js("document.getElementById('tv-key-value').textContent");
    check('saved, and shown only as dots', keyShown === '••••••' && JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).tv.psk === KEY, keyShown);
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(OUTDIR, 'tvpower-settings.png'), img.toPNG()));

    // Check, Turn on, Turn off.
    await js("document.getElementById('tv-check').click(); 0"); await wait(800);
    check('Check: connected, in standby', /Connected: the TV is in standby/.test(await js("document.getElementById('tv-status').textContent")));
    await js("document.getElementById('tv-on').click(); 0"); await wait(800);
    check('Turn on: the TV is on', power === 'on' && /asked to turn on/.test(await js("document.getElementById('tv-status').textContent")));
    await js("document.getElementById('tv-off').click(); 0"); await wait(800);
    check('Turn off: the TV is in standby', power === 'standby');
    check('every request carried the key as a header, to the TV only', tvAsked.length >= 4 && tvAsked.filter((a) => a.method === 'setPowerStatus').length === 1 && tvAsked.filter((a) => a.method === 'WakeUp').length === 1 && tvAsked.every((a) => a.key === KEY && /^\/sony\/(system|avContent|IRCC)$/.test(a.url)), JSON.stringify(tvAsked.map((a) => a.method)));
    // Turn on straight after Turn off: waits until it's been off 4 s.
    const tOn = Date.now();
    await js("document.getElementById('tv-on').click(); 0"); await wait(1500);
    const stillOff = power === 'standby' && /Turning the TV on/.test(await js("document.getElementById('tv-status').textContent"));
    for (let i = 0; i < 20 && power !== 'on'; i++) await wait(250);
    check('Turn on straight after Turn off waits until the TV has been off a while', stillOff && power === 'on' && Date.now() - tOn >= SETTLE - 1500 && /only just turned off: waiting/.test(logText()), `${Date.now() - tOn} ms`);
    await wait(600);
    await js("document.getElementById('tv-on').click(); 0"); await wait(800);
    check('Turn on with the TV already on: said, nothing sent', /already on/.test(await js("document.getElementById('tv-status').textContent")) && power === 'on');
    check('it\'s turned on with the remote\'s WakeUp button (not setPowerStatus, which left a real one dark)', tvAsked.filter((a) => a.method === 'WakeUp').length === 2 && !tvAsked.some((a) => a.method === 'setPowerStatus' && a.params && a.params[0] && a.params[0].status === true) && /its WakeUp button/.test(logText()));
    // A TV that won't take remote codes: setPowerStatus instead.
    await js("document.getElementById('tv-off').click(); 0"); await wait(800);
    noIrcc = true; tvAsked.length = 0;
    await js("document.getElementById('tv-on').click(); 0");
    for (let i = 0; i < 30 && power !== 'on'; i++) await wait(250);
    check('a TV that won\'t take the WakeUp button is turned on the other way', power === 'on' && tvAsked.some((a) => a.method === 'setPowerStatus' && a.params[0].status === true), tvAsked.map((a) => a.method).join());
    noIrcc = false; await wait(400);
    await js("document.getElementById('tv-off').click(); 0"); await wait(800);

    // A wrong key, and no TV at the address: said plainly.
    await js("tv.tvSet('psk', 'wrong').then(() => document.getElementById('tv-check').click()); 0"); await wait(900);
    check('a wrong key: says the TV refused it', /refused the key/.test(await js("document.getElementById('tv-status').textContent")));
    await js(`tv.tvSet('host', '127.0.0.1:18339').then(() => document.getElementById('tv-check').click()); 0`); await wait(1500);
    check('nothing there: says it didn\'t answer', /didn't answer/.test(await js("document.getElementById('tv-status').textContent")));
    await js(`tv.tvSet('host', '127.0.0.1:${PORT}').then(() => tv.tvSet('psk', ${JSON.stringify(KEY)})).then((r) => renderTvPower(r.state)); 0`); await wait(500);
    check('the key never in the log', !logText().includes(KEY) && /\[tv\] asked the TV to turn on/.test(logText()));

    // TV Off in Steam: one tile with its launch option and pictures (no TV On: you couldn't see it).
    await js("document.getElementById('st-add').click(); 0"); await wait(1500);
    await js("document.getElementById('tv-steam').click(); 0"); await wait(1500);
    const list = steam.parseVdf(fs.readFileSync(VDF))[0][2];
    const byName = (n) => list.find((e) => field(e, 'AppName') === n);
    const off = byName('TV Off'); const sofa = byName('SOFA King');
    check('two tiles: SOFA King and TV Off (no TV On)', list.length === 2 && off && sofa && !byName('TV On'), list.map((e) => field(e, 'AppName')).join(', '));
    check('TV Off runs the AppImage with --tv-off; SOFA King with nothing', off && field(off, 'LaunchOptions') === '--tv-off' && field(sofa, 'LaunchOptions') === '' && field(off, 'Exe') === `"${process.env.APPIMAGE}"`);
    const grid = path.join(ROOT, 'userdata', '12345', 'config', 'grid');
    const pics = (e) => { const id = field(e, 'appid') >>> 0; return ['p.png', '.png', '_hero.png', '_logo.png', '_icon.png'].every((x) => fs.existsSync(path.join(grid, `${id}${x}`))); };
    const same = (a, b) => fs.readFileSync(path.join(grid, `${field(a, 'appid') >>> 0}p.png`)).equals(fs.readFileSync(path.join(grid, `${field(b, 'appid') >>> 0}p.png`)));
    check('each has its own five pictures', off && pics(off) && pics(sofa) && !same(off, sofa));
    await js("document.getElementById('tv-steam').click(); 0"); await wait(1200);
    check('again: no second copy', steam.parseVdf(fs.readFileSync(VDF))[0][2].length === 2);
    check('Settings says it\'s there', /again/.test(await js("document.getElementById('tv-steam').textContent")));

    // The wake helper: installed into the home folder, a user service started; the key passed to it
    // in a file only you can read, kept up to date; removed again.
    await js("document.getElementById('tv-wake').click(); 0"); await wait(1500);
    const script = path.join(HOME, '.local', 'share', 'sofa-king', 'tv-wake.py');
    const unit = path.join(HOME, '.config', 'systemd', 'user', 'sofa-king-tv-wake.service');
    const wakeConf = path.join(UD, 'tv-wake.json');
    const calls = () => (fs.existsSync(SYSTEMCTL_LOG) ? fs.readFileSync(SYSTEMCTL_LOG, 'utf8') : '');
    check('helper installed: its copy, a user service, enabled and started', fs.existsSync(script) && fs.readFileSync(script).equals(fs.readFileSync(path.join(__dirname, '..', '..', 'tv-wake.py'))) && fs.existsSync(unit) && /--user daemon-reload/.test(calls()) && /--user enable --now sofa-king-tv-wake\.service/.test(calls()), calls().replace(/\n/g, ' | '));
    const unitText = fs.existsSync(unit) ? fs.readFileSync(unit, 'utf8') : '';
    check('the service runs it with Python, starts at log-in, nothing outside the home folder', /ExecStart="\/usr\/bin\/python3" -I ".*tv-wake\.py"/.test(unitText) && /WantedBy=default\.target/.test(unitText) && /SOFA_TVWAKE_CONFIG=/.test(unitText));
    const wc0 = fs.existsSync(wakeConf) ? JSON.parse(fs.readFileSync(wakeConf, 'utf8')) : {};
    check('its settings file has the TV and key, readable only by you', wc0.psk === KEY && wc0.host === `127.0.0.1:${PORT}` && (fs.statSync(wakeConf).mode & 0o077) === 0, (fs.statSync(wakeConf).mode & 0o777).toString(8));
    check('the switch shows it on, running', await js("document.getElementById('tv-wake').classList.contains('on') && /running now/.test(document.getElementById('tv-wake-note').textContent)"));
    await js("tv.tvSet('psk', 'changed-key'); 0"); await wait(500);
    check('a new key reaches the helper', JSON.parse(fs.readFileSync(wakeConf, 'utf8')).psk === 'changed-key');
    await js(`tv.tvSet('psk', ${JSON.stringify(KEY)}); 0`); await wait(400);
    await js("document.getElementById('tv-wake').click(); 0"); await wait(1200);
    check('switched off: stopped, disabled and removed', !fs.existsSync(script) && !fs.existsSync(unit) && !fs.existsSync(wakeConf) && /--user disable --now sofa-king-tv-wake\.service/.test(calls()));
    await js("document.getElementById('tv-wake').click(); 0"); await wait(1200); // (back on, for the log check below)
    check('the key never in the log (helper too)', !logText().includes(KEY) && !logText().includes('changed-key'));
    await js("document.getElementById('tv-wake').click(); 0"); await wait(800);

    // The Start menu: Turn TV off above Quit, no question, the menu closes; the next press turns
    // it back on and does nothing else.
    const { ipcMain } = require('electron');
    const views = BaseWindow.getAllWindows()[0].contentView.children.map((v) => v.webContents).filter(Boolean);
    const overlayWc = views.find((w) => /overlay\.html/.test(w.getURL()));
    power = 'on'; await wait(2200); // (turned on with its remote: the regular check sees it)
    ipcMain.emit('pad', { sender: wc }, 'menu'); await wait(700);
    const items = await overlayWc.executeJavaScript("[...document.querySelectorAll('.quit-area .item')].filter((b) => !b.hidden).map((b) => b.textContent.trim()).join(' | ')");
    check('the menu has Turn TV off just above Quit', /^Turn TV off \| Quit SOFA King$/.test(items), items);
    await overlayWc.capturePage().then((img) => fs.writeFileSync(path.join(OUTDIR, 'tvpower-menu.png'), img.toPNG()));
    await overlayWc.executeJavaScript("document.getElementById('tv-off').click(); 0"); await wait(800);
    const tOff = Date.now() - 800;
    const menuGone = await overlayWc.executeJavaScript("document.getElementById('confirm-quit').hidden");
    check('Turn TV off: the TV goes off at once, no question, menu closed', power === 'standby' && menuGone && !(await js('document.hidden === false && 0')));
    await wait(1200);
    const focusOf = () => js("document.activeElement && document.activeElement.id + '|' + (document.activeElement.textContent || '').slice(0, 20)");
    const focusBefore = await focusOf();
    ipcMain.emit('pad', { sender: wc }, 'ok'); await wait(800);
    const offStill = power === 'standby';
    for (let i = 0; i < 30 && power !== 'on'; i++) await wait(250);
    const focusAfter = await focusOf();
    for (let i = 0; i < 20 && !/after waking, the TV is showing/.test(logText()); i++) await wait(250);
    check('after waking it, it checks the TV got back to its input (HDMI 3, after its first moments)', /after waking, the TV is showing HDMI 3 \(eARC\/ARC\) \([12]\.\d s\)/.test(logText()));
    check('the next press turns the TV back on, once it has been off a while, and does nothing else', offStill && power === 'on' && Date.now() - tOff >= SETTLE && focusBefore === focusAfter, `${power} after ${Date.now() - tOff} ms; ${focusBefore} → ${focusAfter}`);
    ipcMain.emit('pad', { sender: wc }, 'down'); await wait(400);
    check('… after that, presses work as usual', power === 'on' && (await focusOf()) !== focusAfter);

    // Turned off with the TV's own remote: the regular check notices, and a press turns it on.
    ipcMain.emit('pad', { sender: wc }, 'up'); await wait(400);
    power = 'standby'; await wait(2500);
    check('the regular check notices the TV was turned off with its remote', /\[tv\] the TV is off/.test(logText()));
    const f2 = await focusOf();
    ipcMain.emit('pad', { sender: wc }, 'down'); await wait(300);
    for (let i = 0; i < 30 && power !== 'on'; i++) await wait(250);
    check('… and a press turns it back on (no cursor moved)', power === 'on' && (await focusOf()) === f2);
    // A wake that leaves the screen dark (on, never back on an input): said in the log.
    await wait(4000); // (the last wake's check is done)
    tvDark = true; power = 'standby'; await wait(2500);
    ipcMain.emit('pad', { sender: wc }, 'down'); await wait(300);
    for (let i = 0; i < 50 && !/hasn't shown any input/.test(logText()); i++) await wait(250);
    check('a wake where the TV never shows its input is said in the log (its screen may be dark)', power === 'on' && /hasn't shown any input in 4 s/.test(logText()));
    tvDark = false;
    const polls = tvAsked.length; const logged = (logText().match(/getPowerStatus -> /g) || []).length;
    await wait(3200);
    check('it keeps checking, quietly (not in the log)', tvAsked.length >= polls + 2 && (logText().match(/getPowerStatus -> /g) || []).length === logged, `${tvAsked.length - polls} checks`);

    // The tile's way in: the app run with --tv-off switches the TV off and closes, no window.
    power = 'on'; tvAsked.length = 0;
    const { spawn } = require('child_process');
    const t0 = Date.now();
    const errOut = fs.openSync(path.join(OUTDIR, 'tvpower-quick.log'), 'w');
    // (Electron sets these for itself; a copy started from inside it with them crashes at once.)
    const env = { ...process.env }; for (const k of ['CHROME_DESKTOP', 'ELECTRON_PA_APP_NAME', 'GOOGLE_API_KEY', 'ELECTRON_RUN_AS_NODE']) delete env[k];
    const child = spawn(process.execPath, [__filename, '--tv-off'], { env, stdio: ['ignore', errOut, errOut] });
    const code = await new Promise((r) => { child.on('exit', r); setTimeout(() => { child.kill(); r('timeout'); }, 20000); });
    check('run as --tv-off: the TV goes off and it closes by itself', code === 0 && power === 'standby' && tvAsked.filter((x) => x.method === 'setPowerStatus').length === 1, `exit ${code} in ${Date.now() - t0} ms, ${tvAsked.map((x) => x.method).join()}`); // (the running copy's regular check may land meanwhile)
    check('… without opening the app (no "starting" of the window)', !/\[tv\] TV off failed/.test(logText()));
    const offFile = path.join(UD, 'tv-off.json');
    check('… and notes when it turned it off, for the wake helper', fs.existsSync(offFile) && Date.now() - JSON.parse(fs.readFileSync(offFile, 'utf8')).at < 25000);

    // Other brands: the picker shows each brand's steps and boxes.
    const shown = (id) => js(`!document.getElementById('${id}').hidden`);
    await js("document.querySelector('#tv-brand [data-brand=lg]').click(); 0"); await wait(600);
    check('LG picked: its steps, Pair, the network address box, the not-yet-tried note; no Pre-Shared Key', await js("(() => { const ol = document.querySelector('ol.steps[data-brand=lg]'); return !ol.hidden && /TV On With Mobile/.test(ol.textContent) && document.getElementById('tv-steps').hidden; })()")
      && await shown('tv-pair') && await shown('tv-mac') && await shown('tv-untried') && !(await shown('tv-key')) && /Press Pair/.test(await js("document.getElementById('tv-status').textContent")));
    check('… saved, without the Sony key being forgotten', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).tv.brand === 'lg' && JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).tv.psk === KEY);
    await js("document.querySelector('#tv-brand [data-brand=roku]').click(); 0"); await wait(400);
    await js(`document.getElementById('tv-host').click(); 0`); await wait(500);
    await js(`finishAsk('127.0.0.1'); 0`); await wait(2200); // (it looks for the TV's network address)
    await js("document.getElementById('tv-check').click(); 0"); await wait(800);
    check('Roku: no Pair; Check says standby', !(await shown('tv-pair')) && /in standby/.test(await js("document.getElementById('tv-status').textContent")), await js("document.getElementById('tv-status').textContent"));
    await js("document.getElementById('tv-on').click(); 0"); await wait(1500);
    await js("document.getElementById('tv-off').click(); 0"); await wait(800);
    check('Roku: Turn on and Turn off press PowerOn and PowerOff', rokuKeys.join() === 'PowerOn,PowerOff', rokuKeys.join());
    await js("document.querySelector('#tv-brand [data-brand=wol]').click(); 0"); await wait(500);
    check('Other: no Check, Turn off, off at quit or TV Off tile; Turn on waits for a network address', !(await shown('tv-check')) && !(await shown('tv-off')) && !(await shown('tv-quit')) && !(await shown('tv-steam')) && await js("document.getElementById('tv-on').disabled"));
    await js(`document.getElementById('tv-mac').click(); 0`); await wait(500);
    await js(`finishAsk('not a mac'); 0`); await wait(500);
    check('Other: nonsense refused as a network address', /isn't a network address/.test(await js("document.getElementById('tv-status').textContent")));
    await js(`document.getElementById('tv-mac').click(); 0`); await wait(500);
    await js(`finishAsk('A4-5E-60-12-34-56'); 0`); await wait(500);
    check('Other: a network address typed → shown tidied, Turn on ready', (await js("document.getElementById('tv-mac-value').textContent")) === 'a4:5e:60:12:34:56' && !(await js("document.getElementById('tv-on').disabled")));
    await js("document.querySelector('#tv-brand [data-brand=sony]').click(); 0"); await wait(500);
    check('back to Sony: its steps and the key (still dots)', !(await js("document.getElementById('tv-steps').hidden")) && await shown('tv-key') && (await js("document.getElementById('tv-key-value').textContent")) === '••••••');
  } catch (e) {
    check('ran to the end', false, e.stack);
  }
  setTimeout(() => app.exit(0), 300);
});
