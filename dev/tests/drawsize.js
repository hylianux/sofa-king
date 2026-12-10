require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Settings → General → Screen → Screen size: the note says what size the app sees; Automatic leaves
// a 1280×720 window as it is; 1080p lays the screens out 1920 wide and shrinks them to fit; 720p
// back to as they are; Custom (typed) 1600×900; a size that makes no sense is refused; the choice
// is saved and comes back on the next start; ◀ ▶ move along the choices. (Test window: 1280×720.)
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-drawsize');
const again = process.argv.includes('--again'); // (second run: the saved choice comes back)
if (!again) { fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true }); fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } })); }
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', again ? 'drawsize-again.txt' : 'drawsize.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const [W, H] = BaseWindow.getAllWindows()[0].getContentSize();
    const now = async () => ({ zoom: Math.round(wc.getZoomFactor() * 1000) / 1000, inner: await js('innerWidth'), chosen: await js("document.querySelector('#s-size .chosen') && document.querySelector('#s-size .chosen').textContent") });
    await js("openSettings(); 0"); await wait(1000);
    if (again) {
      const n = await now();
      check('the saved size comes back after a restart', n.chosen === 'Custom: 1600 × 900' && Math.abs(n.zoom - Math.min(W / 1600, H / 900)) < 0.01, JSON.stringify(n));
    } else {
      check('the note says what size the app sees', (await js("document.getElementById('s-size-note').textContent")).includes(`sees a ${W} × ${H} screen`), await js("document.getElementById('s-size-note').textContent"));
      let n = await now();
      check('Automatic to start: a small window left as it is', n.chosen === 'Automatic' && n.zoom === 1 && n.inner === W, JSON.stringify(n));
      await js("document.querySelector('#s-size [data-size=\"1920x1080\"]').click(); 0"); await wait(800);
      n = await now();
      check('1080p: laid out 1920 wide, shrunk to fit', n.chosen === '1080p' && Math.abs(n.zoom - W / 1920) < 0.01 && Math.abs(n.inner - 1920) <= 2, JSON.stringify(n));
      await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'drawsize-1080.png'), img.toPNG()));
      await js("document.querySelector('#s-size [data-size=\"1280x720\"]').click(); 0"); await wait(800);
      n = await now();
      check('720p: as they are again', n.chosen === '720p' && Math.abs(n.zoom - W / 1280) < 0.01, JSON.stringify(n));
      // Custom: typed on the typing screen.
      await js("document.querySelector('#s-size [data-size=\"custom\"]').click(); 0"); await wait(800);
      check('Custom asks for a size', (await js('screen')) === 'ask');
      await js("finishAsk('1600 x 900'); 0"); await wait(900);
      n = await now();
      check('Custom 1600 × 900', n.chosen === 'Custom: 1600 × 900' && Math.abs(n.zoom - Math.min(W / 1600, H / 900)) < 0.01 && (await js('screen')) === 'settings', JSON.stringify(n));
      await js("document.querySelector('#s-size [data-size=\"custom\"]').click(); 0"); await wait(800);
      await js("finishAsk('hello'); 0"); await wait(900);
      n = await now();
      check('nonsense is refused, the size stays', n.chosen === 'Custom: 1600 × 900', JSON.stringify(n));
      // ◀ ▶ along the choices.
      await js("document.querySelector('#s-size [data-size=\"auto\"]').focus(); 0");
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Right' }); await wait(400);
      await wait(400); await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'drawsize-settings.png'), img.toPNG()));
      check('▶ moves along the sizes', (await js('document.activeElement.dataset.size')) === '1280x720', await js('document.activeElement.dataset.size || document.activeElement.id'));
      const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
      check('saved', saved.drawSize && saved.drawSize.w === 1600 && saved.drawSize.h === 900, JSON.stringify(saved.drawSize));
    }
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
