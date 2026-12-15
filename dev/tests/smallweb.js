require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Sharper websites in Game Mode (Settings → Advanced → Gamescope fixes): a website opens in its own
// 1280×720 window (gamescope enlarges it, with FSR when Steam says so), the menu goes with it,
// Settings from the menu shows the app's window again, Home closes the small window.
// Run INSIDE a headless gamescope (it's what decides which window shows):
//   gamescope --backend headless -W 1920 -H 1080 -w 1920 -h 1080 -F fsr -- \
//     env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11 node_modules/.bin/electron dev/tests/smallweb.js --ozone-platform=x11
// Every https address on the website side is answered here by a pretend page.
const path = require('path'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { app, BaseWindow, ipcMain, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-smallweb');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ debugLog: true, live: { iptvOrgAsked: true }, gamescope: { webSize: 720 } }));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = path.join(__dirname, 'out', 'smallweb.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n')); };
// What gamescope shows: its screenshot is the shown window, before enlarging.
const shown = (name) => {
  const f = path.join(__dirname, 'out', `smallweb-${name}.png`);
  try { fs.rmSync(f, { force: true }); execFileSync('gamescopectl', ['screenshot', f], { stdio: 'ignore' }); } catch { return null; }
  for (let i = 0; i < 20 && !fs.existsSync(f); i++) execFileSync('sleep', ['0.1']);
  try { const b = fs.readFileSync(f); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; } catch { return null; }
};
app.whenReady().then(async () => {
  if (!process.env.GAMESCOPE_WAYLAND_DISPLAY) { check('running inside gamescope', false, 'see the top of this file'); app.exit(1); return; }
  session.fromPartition('persist:tv').protocol.handle('https', () => new Response(
    '<body style="background:#420;color:#fff;font:40px sans-serif"><h1>Pretend Hulu</h1><p id=s></p><script>s.textContent=innerWidth+"x"+innerHeight;setInterval(()=>document.title=Date.now(),200)</script>',
    { headers: { 'content-type': 'text/html' } }));
  await wait(4000);
  const main = BaseWindow.getAllWindows()[0];
  const homeWc = main.contentView.children[0].webContents;
  // Whether the home page is still drawing (it shouldn't be, behind a website: it takes frames
  // from the video).
  const homeDrawing = () => homeWc.executeJavaScript('document.visibilityState');
  await homeWc.executeJavaScript("document.body.classList.add('with-snow'); 0"); // (something moving)
  const act = (name, arg) => ipcMain.emit('ui:action', { sender: homeWc }, name, arg);
  check('app shown full size at the start', shown('1-home') === '1920x1080', shown('1-home'));

  ipcMain.emit('ui:open', { sender: homeWc }, 'hulu');
  await wait(3500);
  const wins = BaseWindow.getAllWindows();
  const small = wins.find((w) => w !== main);
  const svc = small && small.contentView.children.map((v) => v.webContents).find((w) => /hulu\.com/.test(w.getURL()));
  check('website in its own window', Boolean(small && svc), `${wins.length} windows`);
  check('that window is 1280×720', small && small.getContentSize().join('x') === '1280x720', small && small.getContentSize().join('x'));
  check('the website sees 1280×720', svc && (await svc.executeJavaScript('innerWidth+"x"+innerHeight')) === '1280x720');
  check('gamescope shows the website window', shown('2-web') === '1280x720', shown('2-web'));
  check('the menu and hints moved with it', small && small.contentView.children.length === 3 && main.contentView.children.length === 1);
  check('the website has the keyboard focus', svc && svc.isFocused());
  check('the home page stops drawing behind the website window', (await homeDrawing()) === 'hidden', await homeDrawing());

  // Start: the menu, over the website in its window.
  svc.sendInputEvent({ type: 'keyDown', keyCode: 'F10' }); await wait(1200);
  const over = small.contentView.children.find((v) => /overlay\.html/.test(v.webContents.getURL()));
  check('the menu opens in the website window', over && over.getVisible() && over.webContents.isFocused() && shown('3-menu') === '1280x720');

  // Settings from the menu: the app's own window, full size; Start goes back to the website.
  act('settings'); await wait(1500);
  check('Settings shows the app\'s window, full size', shown('4-settings') === '1920x1080' && homeWc.isFocused(), shown('4-settings'));
  check('Settings over the website: the home page draws again', (await homeDrawing()) === 'visible');
  act('return-to-service'); await wait(1500);
  check('back to the website', shown('5-back') === '1280x720' && svc.isFocused(), shown('5-back'));
  check('back to the website: the home page stops drawing again', (await homeDrawing()) === 'hidden', await homeDrawing());

  // Another website straight from the menu: the same small window.
  act('switch', 'netflix'); await wait(2500);
  check('a second website reuses the window', BaseWindow.getAllWindows().length === 2 && small.contentView.children.some((v) => /netflix\.com/.test(v.webContents.getURL())));

  // Home: the small window goes, our layers come back.
  act('home'); await wait(2000);
  check('Home closes the small window', BaseWindow.getAllWindows().length === 1 && main.contentView.children.length === 3, `${BaseWindow.getAllWindows().length} windows`);
  check('gamescope shows the app again', shown('6-home') === '1920x1080' && homeWc.isFocused(), shown('6-home'));
  check('Home: the home page draws again', (await homeDrawing()) === 'visible');

  // The Settings button: each press, the next size; full size is off.
  const sizes = [];
  for (let i = 0; i < 4; i++) sizes.push(await homeWc.executeJavaScript("tv.gamescopeSet('webSize', [0, 720, 900, 1080][(" + i + " + 2) % 4]).then((g) => g.webSize)"));
  check('sizes are kept as chosen', sizes.join(',') === '900,1080,0,720', sizes.join(','));
  // Off: websites open in the app's window, as before.
  await homeWc.executeJavaScript("tv.gamescopeSet('webSize', 0).then(() => 0)");
  ipcMain.emit('ui:open', { sender: homeWc }, 'hulu'); await wait(2500);
  check('off: no second window', BaseWindow.getAllWindows().length === 1 && main.contentView.children.length === 4);
  act('home'); await wait(1000);
  const logText = fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8');
  check('logged', /website in its own 1280×720 window/.test(logText));
  app.exit(0);
});
