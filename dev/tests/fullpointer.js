require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The controller's pointer over a website's full-screen video (Prime Video lost it): a pretend
// Prime page (nothing reaches Amazon) puts a red box full screen; the right stick must still show
// the white pointer on top, the site must get mouse moves, and it still shows after leaving full screen.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, ipcMain, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-fullpointer');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'fullpointer.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAD = `(() => {
  const pad = { id: 'pretend', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true });
  window.__stick = (x, y) => { pad.axes[2] = x; pad.axes[3] = y; };
  return 1;
})()`;
const PAGE = `<!doctype html><title>Amazon Prime Video</title><body style="margin:0;background:#123">
<div id=player style="width:300px;height:200px;background:#f00"></div>
<script>window.moves = 0; document.addEventListener('mousemove', () => { window.moves++; });</script>`;
app.whenReady().then(async () => {
  try {
    session.fromPartition('persist:tv').protocol.handle('https', () => new Response(PAGE, { headers: { 'content-type': 'text/html' } }));
    await wait(4000);
    const win = BaseWindow.getAllWindows()[0];
    const home = win.contentView.children[0].webContents;
    ipcMain.emit('ui:open', { sender: home }, 'prime');
    await wait(3000);
    const svc = win.contentView.children.map((v) => v.webContents).find((w) => /amazon\.com/.test(w.getURL()));
    if (!svc) throw new Error('no pretend Prime page');
    svc.focus();
    await svc.executeJavaScriptInIsolatedWorld(999, [{ code: PAD }]);
    await svc.executeJavaScript(`document.getElementById('player').requestFullscreen().then(() => 1, (e) => String(e))`, true);
    await wait(1200);
    check('the pretend player went full screen', await svc.executeJavaScript(`document.fullscreenElement && document.fullscreenElement.id === 'player'`));
    const stick = async (x, y, ms) => {
      await svc.executeJavaScriptInIsolatedWorld(999, [{ code: `window.__stick(${x}, ${y}); 1` }]);
      await wait(ms);
      await svc.executeJavaScriptInIsolatedWorld(999, [{ code: `window.__stick(0, 0); 1` }]);
      await wait(400);
    };
    await stick(0.9, 0.9, 250);
    // Where is it? Read the pointer's place from its style, then look at the screen there.
    const where = async () => svc.executeJavaScript(`(() => { const s = [...document.querySelectorAll('[data-sofa-pointer]')][0]; if (!s) return null;
      return { x: parseFloat(s.style.left), y: parseFloat(s.style.top), open: s.matches(':popover-open'), shown: getComputedStyle(s).display !== 'none' }; })()`);
    const white = async (p) => {
      const img = await svc.capturePage();
      const { width } = img.getSize();
      const bmp = img.toBitmap(); // BGRA
      const sx = width / (await svc.executeJavaScript('innerWidth'));
      // a few pixels inside the arrow's body (it points up-left from its spot)
      let best = 0;
      for (let dx = 3; dx <= 9; dx++) for (let dy = 8; dy <= 16; dy++) {
        const i = (Math.round((p.y + dy) * sx) * width + Math.round((p.x + dx) * sx)) * 4;
        const v = Math.min(bmp[i], bmp[i + 1], bmp[i + 2]);
        if (v > best) best = v;
      }
      return best;
    };
    const p = await where();
    check('pointer shown and on top (a popover)', p && p.open && p.shown, JSON.stringify(p));
    const w1 = p ? await white(p) : 0;
    check('white pointer seen over the full-screen picture', w1 > 220, `brightest ${w1}`);
    const moves = await svc.executeJavaScript('window.moves');
    check('the site got mouse moves (its controls come up)', moves > 0, `${moves}`);
    fs.writeFileSync(path.join(__dirname, 'out', 'fullpointer.png'), (await svc.capturePage()).toPNG());
    await svc.executeJavaScript(`document.exitFullscreen().then(() => 1)`, true);
    await wait(1000);
    await stick(-0.9, 0, 150);
    const p2 = await where();
    const w2 = p2 ? await white(p2) : 0;
    check('still seen after leaving full screen', p2 && p2.shown && w2 > 220, `${JSON.stringify(p2)} brightest ${w2}`);
    await svc.executeJavaScript(`document.getElementById('player').requestFullscreen().then(() => 1)`, true);
    await wait(1200);
    await stick(0, -0.9, 150);
    const p3 = await where();
    const w3 = p3 ? await white(p3) : 0;
    check('seen again in full screen a second time', p3 && p3.open && w3 > 220, `brightest ${w3}`);
  } catch (e) {
    check('test ran', false, String(e && e.stack || e));
  }
  app.exit(0);
});
