require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The website keyboard and a PIN split into one box per digit (Hulu's profile PIN): a pretend Hulu
// page (nothing reaches Hulu) moves to the next box after each digit. The keyboard's line must keep
// every digit (as dots for a password), Backspace takes one off, and Next (Tab) still starts afresh.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, ipcMain, session } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-pinboxes');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'pinboxes.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGE = (type) => `<!doctype html><title>Hulu</title><body style="background:#111;color:#fff">
<p>Enter your PIN</p>
${[1, 2, 3, 4].map((i) => `<input id=p${i} type=${type} maxlength=1 inputmode=numeric aria-label="PIN digit ${i}" style="width:2em">`).join('')}
<input id=after type=text aria-label="Something else">
<script>
const boxes = [...document.querySelectorAll('input[maxlength]')];
boxes.forEach((b, i) => {
  b.addEventListener('input', () => { if (b.value && boxes[i + 1]) boxes[i + 1].focus(); });
  b.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !b.value && boxes[i - 1]) { e.preventDefault(); boxes[i - 1].focus(); boxes[i - 1].value = ''; } });
});
</script>`;
let pageType = 'password';
app.whenReady().then(async () => {
  try {
    session.fromPartition('persist:tv').protocol.handle('https', () => new Response(PAGE(pageType), { headers: { 'content-type': 'text/html' } }));
    await wait(4000);
    const win = BaseWindow.getAllWindows()[0];
    const kids = () => win.contentView.children.map((v) => v.webContents);
    const home = kids()[0];
    for (const type of ['password', 'tel']) {
      pageType = type;
      ipcMain.emit('ui:open', { sender: home }, 'hulu');
      await wait(3000);
      const svc = kids().find((w) => /hulu\.com/.test(w.getURL()));
      if (!svc) throw new Error('no pretend Hulu page');
      const overlay = kids().find((w) => /overlay\.html/.test(w.getURL()));
      svc.focus();
      await svc.executeJavaScript(`document.getElementById('p1').focus(); 1`);
      await wait(500);
      ipcMain.emit('pad', { sender: svc }, 'ok'); // A on the field: the keyboard
      await wait(1200);
      const line = () => overlay.executeJavaScript(`document.getElementById('kb-text').textContent`);
      const values = () => svc.executeJavaScript(`[...document.querySelectorAll('input[maxlength]')].map((b) => b.value).join('')`);
      for (const d of ['4', '7', '1']) { await overlay.executeJavaScript(`type(${JSON.stringify(d)}); 1`); await wait(350); }
      const want = type === 'password' ? '•••' : '471';
      check(`${type}: the site got the digits in its boxes`, (await values()) === '471', await values());
      check(`${type}: the keyboard's line keeps them all`, (await line()) === want, await line());
      await overlay.executeJavaScript(`erase(); 1`); await wait(400);
      check(`${type}: Backspace takes one off the line`, (await line()) === want.slice(0, 2), `${await line()} / boxes ${await values()}`);
      await overlay.executeJavaScript(`type('9'); 1`); await wait(350);
      await overlay.executeJavaScript(`type('2'); 1`); await wait(350);
      check(`${type}: all four, on the line too`, (await values()) === '4792' && (await line()) === (type === 'password' ? '••••' : '4792'), `${await values()} / ${await line()}`);
      await wait(800);
      fs.writeFileSync(path.join(__dirname, 'out', `pinboxes-${type}.png`), (await overlay.capturePage()).toPNG());
      // Moving on by hand (Next) is a new field: the line starts empty.
      await svc.executeJavaScript(`document.getElementById('after').focus(); 1`); // stands in for Tab, long after typing
      await wait(1500);
      await overlay.executeJavaScript(`kb.typedAt = 0; 1`);
      await svc.executeJavaScript(`document.getElementById('p1').focus(); document.getElementById('after').focus(); 1`);
      await wait(500);
      check(`${type}: another field focused later starts empty`, (await line()) === '', await line());
      ipcMain.emit('pad', { sender: svc }, 'keyboard'); // close it
      await wait(400);
      await overlay.executeJavaScript(`window.tv.kbClose(false); 1`).catch(() => {});
      await wait(600);
    }
  } catch (e) {
    check('test ran', false, String(e && e.stack || e));
  }
  app.exit(0);
});
