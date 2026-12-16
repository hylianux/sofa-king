require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Select on a website turns a video's full screen on and off. Pretend pages (nothing reaches the real
// sites): one that goes full screen on F itself, one that ignores F (the player is put full screen
// for it, subtitles included, not the whole page), one with no video (a plain Escape), and a video
// page with a text box focused (no F typed into it).
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, ipcMain, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-selectfull');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'selectfull.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGES = {
  ownF: `<header>Site header</header><div id=player style="position:relative;width:800px;height:450px"><video id=v style="width:800px;height:450px;background:#000"></video><div id=subs style="position:absolute;bottom:10px">subtitles</div></div>
    <script>window.keys = []; document.addEventListener('keydown', (e) => { keys.push(e.key); if (e.key === 'f') document.getElementById('player').requestFullscreen(); });</script>`,
  noF: `<header>Site header</header><div id=page><div id=player style="position:relative;width:800px;height:450px"><video id=v style="width:800px;height:450px;background:#000"></video><div id=subs style="position:absolute;bottom:10px">subtitles</div></div><p>More below</p></div>
    <script>window.keys = []; document.addEventListener('keydown', (e) => keys.push(e.key));</script>`,
  none: `<p>A list of shows, no video</p><script>window.keys = []; document.addEventListener('keydown', (e) => keys.push(e.key));</script>`,
  field: `<input id=q aria-label="Search"><div id=player style="width:800px;height:450px"><video style="width:800px;height:450px;background:#000"></video></div>
    <script>window.keys = []; document.addEventListener('keydown', (e) => keys.push(e.key));</script>`,
};
let page = 'ownF';
app.whenReady().then(async () => {
  try {
    session.fromPartition('persist:tv').protocol.handle('https', () => new Response(`<!doctype html><title>Hulu</title><body style="margin:0">${PAGES[page]}`, { headers: { 'content-type': 'text/html' } }));
    await wait(4000);
    const win = BaseWindow.getAllWindows()[0];
    const kids = () => win.contentView.children.map((v) => v.webContents);
    const home = kids()[0];
    const open = async (which) => {
      page = which;
      ipcMain.emit('ui:open', { sender: home }, 'hulu');
      await wait(2500);
      const svc = kids().find((w) => /hulu\.com/.test(w.getURL()));
      await svc.loadURL('https://www.hulu.com/watch/' + which); // a fresh page each time
      await wait(1200);
      svc.focus();
      return svc;
    };
    const select = async (svc) => { ipcMain.emit('pad', { sender: svc }, 'esc'); await wait(1300); };
    const full = (svc) => svc.executeJavaScript(`document.fullscreenElement ? document.fullscreenElement.id || document.fullscreenElement.tagName : ''`);
    const keys = (svc) => svc.executeJavaScript('window.keys.join(",")');

    let svc = await open('ownF');
    await select(svc);
    check('site with its own F: Select puts it full screen its own way', (await full(svc)) === 'player' && (await keys(svc)) === 'f', `${await full(svc)} keys ${await keys(svc)}`);
    await select(svc);
    check('Select again leaves full screen', (await full(svc)) === '', await full(svc));

    svc = await open('noF');
    await select(svc);
    check('site ignoring F: the player goes full screen (subtitles too, not the page)', (await full(svc)) === 'player', await full(svc));
    await select(svc);
    check('and Select leaves it again', (await full(svc)) === '', await full(svc));

    svc = await open('none');
    await select(svc);
    check('no video: no full screen, a plain Escape', (await full(svc)) === '' && (await keys(svc)) === 'Escape', `${await full(svc)} keys ${await keys(svc)}`);

    svc = await open('field');
    await svc.executeJavaScript(`document.getElementById('q').focus(); 1`);
    await wait(500);
    await select(svc);
    const typed = await svc.executeJavaScript(`document.getElementById('q').value`);
    check('text box focused: nothing typed, the player still goes full screen', typed === '' && (await full(svc)) === 'player', `typed "${typed}" full ${await full(svc)}`);
  } catch (e) {
    check('test ran', false, String(e && e.stack || e));
  }
  app.exit(0);
});
