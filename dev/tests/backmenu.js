require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// B on a tab other than Home goes straight to Home. B where it has nothing to do (Home, nothing to
// step back to) opens the menu; B in the menu closes it. A on Quit asks "Quit SOFA King?"; B there
// drops the question, back on Quit. B somewhere with a step back (Settings) still steps back.
// Nothing is ever quit.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, webContents } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-backmenu');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'backmenu.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
let quitTried = false;
app.on('before-quit', (e) => { if (!quitTried) { quitTried = true; } });
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const home = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const ov = webContents.getAllWebContents().find((w) => /overlay\.html$/.test(w.getURL()));
    const key = async (wc, k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(500); };
    const menu = () => ov.executeJavaScript("({ open: !document.getElementById('menu').hidden, focus: document.activeElement && document.activeElement.id, asking: !document.getElementById('confirm-quit').hidden })");
    const shown = () => BaseWindow.getAllWindows()[0].contentView.children.some((v) => v.webContents === ov && v.getVisible());

    // Settings first: B steps back out of it, no menu.
    await home.executeJavaScript("openSettings(); 0"); await wait(1200);
    for (let i = 0; i < 3 && (await home.executeJavaScript('screen')) !== 'home'; i++) { await key(home, 'Escape'); await wait(300); }
    check('B out of Settings steps back to Home, no menu', (await home.executeJavaScript('screen')) === 'home' && !shown(), await home.executeJavaScript('screen'));

    // Any other tab: B goes straight back to Home (from deep in Live's channel list too).
    // (Each side's own Home: Video's tabs go to Home, the Music Library to Music's Home.)
    for (const [v, to] of [['live', 'home'], ['genres', 'home'], ['library', 'home'], ['musiclib', 'music']]) {
      await home.executeJavaScript(`setView('${v}'); 0`); await wait(700);
      await key(home, 'Escape');
      const st = await home.executeJavaScript("({ screen, view, tab: document.activeElement && document.activeElement.closest('#tabs') ? 1 : 0 })");
      check(`B on ${v} goes to its Home (${to})`, st.screen === 'home' && st.view === to && !shown(), JSON.stringify(st));
    }
    await home.executeJavaScript("setView('home'); 0"); await wait(500);

    // Home, nothing to step back to: B opens the menu.
    await key(home, 'Escape'); await wait(400);
    let m = await menu();
    check('B on Home opens the menu', shown() && m.open && !m.asking, JSON.stringify(m));
    // B in the menu: closed.
    await key(ov, 'Escape');
    check('B in the menu closes it', !shown());
    // A on Quit: asked; B drops the question, back on Quit; B again closes the menu.
    await key(home, 'Escape'); await wait(400);
    await ov.executeJavaScript("document.getElementById('quit').focus(); 0");
    ov.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); ov.sendInputEvent({ type: 'char', keyCode: '\r' }); ov.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
    await wait(500); m = await menu();
    check('A on Quit asks', m.asking && m.focus === 'cq-cancel', JSON.stringify(m));
    await key(ov, 'Escape'); m = await menu();
    check('B drops the question, back on Quit', shown() && !m.asking && m.focus === 'quit', JSON.stringify(m));
    await key(ov, 'Escape');
    check('B again closes the menu', !shown());
    check('never quit', !quitTried);
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
