require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests, and no real controllers: see quiet.js)
// Any number of controllers, of any kind, all at once: ten pretend ones, starting with exactly
// what was on the owner's TV when the Steam Controller stopped working (a remote desktop's
// pretend mouse, a Retro-bit pad, and Steam's pretend controller for each of the two).
const path = require('path'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-manypads');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, debugLog: true }));
const OUT = path.join(__dirname, 'out', 'manypads.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ROOT = process.env.SOFA_PADS_DIR;
fs.mkdirSync(path.join(ROOT, 'sys'), { recursive: true }); fs.mkdirSync(path.join(ROOT, 'dev'));
const lines = {};
const PADKEYS = '7cdb000000000000 0 0 0 0'; const PADAXES = '3003f';
function plug(n, name, ids, key, abs, rest = {}, driver = '') {
  const [bus, vendor, product, version] = ids.split(':');
  const dev = path.join(ROOT, 'dev', `js${n}`); const d = path.join(ROOT, 'sys', `js${n}`, 'device');
  execFileSync('mkfifo', [dev]);
  lines[n] = fs.openSync(dev, 'r+');
  const count = (h) => h.split(' ').reduce((s, w) => s + [...BigInt('0x' + w).toString(2)].filter((c) => c === '1').length, 0);
  for (let i = 0; i < count(key); i++) event(n, 0x81, i, 0);
  for (let i = 0; i < count(abs); i++) event(n, 0x82, i, rest[i] || 0);
  fs.mkdirSync(path.join(d, 'capabilities'), { recursive: true }); fs.mkdirSync(path.join(d, 'id'));
  const put = (f, v) => fs.writeFileSync(path.join(d, f), v + '\n');
  put('name', name); put('capabilities/key', key); put('capabilities/abs', abs);
  if (driver) { fs.mkdirSync(path.join(ROOT, 'drivers', driver), { recursive: true }); fs.mkdirSync(path.join(d, 'device')); fs.symlinkSync(path.join(ROOT, 'drivers', driver), path.join(d, 'device', 'driver')); }
  put('id/bustype', bus); put('id/vendor', vendor); put('id/product', product); put('id/version', version);
}
function unplug(n) {
  fs.rmSync(path.join(ROOT, 'sys', `js${n}`), { recursive: true }); fs.rmSync(path.join(ROOT, 'dev', `js${n}`));
  fs.closeSync(lines[n]); delete lines[n];
}
function event(n, type, which, value) { const b = Buffer.alloc(8); b.writeInt16LE(value, 4); b[6] = type; b[7] = which; fs.writeSync(lines[n], b); }
const TRIGGERS = { 2: -32767, 5: -32767 };
const steamSays = (list) => fs.writeFileSync(path.join(ROOT, 'steam.txt'), list.map(([name, v, p], i) => `[slot ${i}]\nname=${name}\nVID=0x${v}\nPID=0x${p}\n`).join(''));

plug(0, 'mouce-library-fake-mouse', '0006:2222:3333:0000', '70000 0 0 0 0', '3', { 0: -32767, 1: -32767 });
plug(1, 'SWITCH CO.,LTD. Retro-bit Controller', '0003:0079:0011:0111', '3ff00000000 0 0 0 0', '3');
plug(2, 'Microsoft X-Box 360 pad 0', '0003:28de:11ff:0001', PADKEYS, PADAXES, TRIGGERS);
plug(3, 'Microsoft X-Box 360 pad 1', '0003:28de:11ff:0001', PADKEYS, PADAXES, { ...TRIGGERS, 0: 257, 1: -232 });
steamSays([['Retrolink SNES Controller', '0079', '0011'], ['Steam Controller', '28de', '1302']]);
process.env.SOFA_PAD_WANTED_MS = '1000';
require(path.join(__dirname, '..', '..', 'main.js'));

const seen = [];
ipcMain.on('pad', (_e, action) => seen.push(action));
const did = async (fn, ms = 350) => { seen.length = 0; await fn(); await wait(ms); return seen.join(' '); };
const tap = async (n, b, ms = 90) => { event(n, 1, b, 1); await wait(ms); event(n, 1, b, 0); };
const push = async (n, a, v, back = 0) => { event(n, 2, a, v); await wait(90); event(n, 2, a, back); };

app.whenReady().then(async () => {
  try {
    let wc = null;
    for (let i = 0; i < 60 && !wc; i++) { await wait(500); wc = BaseWindow.getAllWindows()[0]?.contentView.children[0]?.webContents || null; }
    await wait(3000);
    wc.focus(); await wait(500);
    const is = async (name, fn, want) => { const got = await did(fn); check(name, got === want, got || '(nothing)'); };

    await is('Steam\'s first pretend controller (the Retro-bit): down', () => push(2, 7, 32767), 'down');
    await is('Steam\'s second one (the Steam Controller): up, at the same time', () => push(3, 7, -32767), 'up');
    await is('...and its stick', () => push(3, 1, 30000, -232), 'down');
    const model = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).padModel;
    check('the hints know it\'s the Steam Controller, not "Xbox 360 pad 1"', model === 'steam2026', model);
    await is('a pretend mouse resting in a corner moves nothing', () => wait(700), '');
    // The Retro-bit's own A (its button 1) and Steam's copy of it, as button X: only Steam's counts.
    await is('one press seen twice (the controller, and Steam\'s copy) counts once', async () => { event(1, 1, 1, 1); await wait(8); event(2, 1, 1, 1); await wait(90); event(1, 1, 1, 0); event(2, 1, 1, 0); }, 'back');
    await is('Steam\'s copy keeps quiet: the controller itself still works', () => push(1, 1, 32767), 'down');

    // Six more, past the four Chromium stops at.
    plug(4, 'Some Unheard-of Gamepad', '0003:f00d:0001:0100', PADKEYS, PADAXES);
    plug(5, 'DualSense Wireless Controller', '0005:054c:0ce6:8100', '7fdb000000000000 0 0 0 0', PADAXES, TRIGGERS);
    plug(6, 'Pro Controller', '0003:057e:2009:0111', '7fdb000000000000 0 0 0 0', '3001b', {}, 'nintendo');
    plug(7, 'Flight Stick With Throttle', '0003:f00d:0002:0100', 'fff00000000 0 0 0 0', '30047', { 0: 0, 1: 32767, 2: 32767 });
    plug(8, 'Arcade Stick', '0003:f00d:0003:0100', 'f00000000 0 0 0 0', '3');
    plug(9, 'DualSense Wireless Controller Motion Sensors', '0005:054c:0ce6:8100', PADKEYS, '3f', { 0: 32767 });
    await wait(1500);
    await is('six more plugged in: nothing moves by itself (a throttle at one end, motion sensors)', () => wait(800), '');
    await is('a pad nobody\'s heard of: A', () => tap(4, 0), 'ok');
    await is('...its D-pad', () => push(4, 6, -32767), 'left');
    await is('a DualSense: ○', () => tap(5, 1), 'back');
    await is('...its □ is the left button', () => tap(5, 3), 'delete');
    await is('a Nintendo pad: its bottom button', () => tap(6, 0), 'ok');
    await is('a flight stick: its hat', () => push(7, 5, 32767), 'down');
    await is('an arcade stick with four buttons', () => push(8, 0, 32767), 'right');
    await is('the Steam Controller still works with all of them in', () => push(3, 7, 32767), 'down');
    const all = await did(async () => { event(4, 2, 6, -32767); await wait(60); event(3, 2, 7, 32767); await wait(60); await tap(6, 0); event(4, 2, 6, 0); event(3, 2, 7, 0); });
    check('three used at once: each does its thing', all === 'left down ok', all);
    const slow = await did(async () => { wc.executeJavaScript('const t = performance.now(); while (performance.now() - t < 500); 0'); await wait(100); await tap(5, 0, 60); }, 1200);
    check('a quick tap while the page is busy isn\'t lost', slow === 'ok', slow || '(nothing)');

    // Coming and going.
    unplug(2); await wait(1200);
    await is('Steam\'s first one unplugged: the second still works', () => push(3, 7, 32767), 'down');
    plug(2, 'Another New Pad', '0003:f00d:0004:0100', PADKEYS, PADAXES); await wait(1500);
    await is('another plugged in where it was', () => tap(2, 1), 'back');

    // Your controllers, in Settings: each one listed once, and a switch that works.
    const list = async () => wc.executeJavaScript("[...document.querySelectorAll('#pad-list .pad-line')].map((b) => ({ key: b.dataset.key, text: b.innerText.replace(/\\n+/g, ' / '), on: b.classList.contains('on'), lit: b.classList.contains('pressed') }))");
    const flip = async (k) => { await wc.executeJavaScript(`document.querySelector('#pad-list [data-key="${k}"]').click(); 0`); await wait(500); };
    let L = await list(); const line = (k) => L.find((p) => p.key === k);
    check('every one seen is listed, once, by its own name; no mouse or motion sensors', L.length === 8 && /Steam Controller/.test(line('28de:1302')?.text) && !line('28de:11ff') && !line('2222:3333') && L.every((p) => p.on), JSON.stringify(L.map((p) => p.text)));
    await wc.executeJavaScript("openSettings(); setSettingsTab('controller'); 0"); await wait(900);
    await flip('054c:0ce6'); L = await list();
    check('switched off: it says so', line('054c:0ce6')?.on === false && /switched off/.test(line('054c:0ce6').text), line('054c:0ce6')?.text);
    await is('...and does nothing', () => tap(5, 1), '');
    L = await list(); check('...but its line still lights up when pressed', line('054c:0ce6').lit);
    await is('...while the others carry on', () => push(3, 7, 32767), 'down');
    const kept = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).pads;
    check('remembered', kept.off.join() === '054c:0ce6' && kept.known.length === 8, JSON.stringify(kept.off));
    // Both the controller itself and Steam's copy of it.
    unplug(2); await wait(900); plug(2, 'Microsoft X-Box 360 pad 0', '0003:28de:11ff:0001', PADKEYS, PADAXES, TRIGGERS); await wait(1500);
    await flip('0079:0011');
    await is('one that comes twice through Steam: both are off', async () => { await push(1, 1, 32767); await push(2, 7, 32767); }, '');
    await flip('0079:0011');
    await is('...and back on', () => push(2, 7, 32767), 'down');
    // The one in your hands: asked first, and Start held brings it back.
    await wait(700); await push(3, 7, 32767); await wait(300); await wc.executeJavaScript("document.querySelector('#pad-list [data-key=\"28de:1302\"]').focus(); document.activeElement.click(); 0"); await wait(500);
    const asked = await wc.executeJavaScript("[!$('screen-sure').hidden && $('screen-sure').getClientRects().length > 0, $('sure-title').textContent].join()");
    await wc.executeJavaScript("$('sure-yes').click(); 0"); await wait(600); L = await list();
    check('the one you\'re using: asked first', /^true,Switch off Steam Controller/.test(asked) && !line('28de:1302').on, asked);
    await wait(400);
    fs.writeFileSync(path.join(__dirname, 'out', 'manypads-list.png'), (await wc.capturePage()).toPNG());
    await is('Start pressed on it does nothing...', () => tap(3, 7), '');
    await is('...held, it\'s back, without that press opening the menu', async () => { event(3, 1, 7, 1); await wait(1500); event(3, 1, 7, 0); }, '');
    L = await list(); check('...and switched on in the list', line('28de:1302').on);
    await is('...and it moves things again', () => push(3, 7, -32767), 'up');

    // A remote control's own keys (they come as a keyboard's).
    const key = async (k) => { let stopped = false; wc.emit('before-input-event', { preventDefault: () => { stopped = true; } }, { type: 'keyDown', key: k }); await wait(500); return stopped; };
    await wc.executeJavaScript('openSettings(); 0'); await wait(900);
    const screen = () => wc.executeJavaScript(`[...document.querySelectorAll('[id^="screen-"]')].find((s) => s.offsetParent || s.getClientRects().length)?.id`);
    const inSettings = await screen();
    const took = await key('BrowserHome');
    check('a remote\'s Home key goes home', took && inSettings === 'screen-settings' && (await screen()) === 'screen-home', `${inSettings} → ${await screen()}`);
    check('a remote\'s OK and Back keys are taken too', (await key('GoBack')) && (await key('Select')));
    const said = fs.readdirSync(path.join(UD, 'logs')).map((f) => fs.readFileSync(path.join(UD, 'logs', f), 'utf8')).join('');
    check('the log says what\'s plugged in', /\[pads\] Steam Controller plugged in \(28de:11ff, through Steam, buttons known; \d+ controllers? now\)/.test(said));
  } catch (err) { check('the test ran', false, err.stack); }
  log.push('done'); fs.writeFileSync(OUT, log.join('\n') + '\n');
  app.exit(0);
});
