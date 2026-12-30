require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Button hints follow what you're using: a keyboard key press shows keys (Enter, F10, Tab…);
// a pretend PlayStation, Nintendo or Xbox controller shows its own button names (✕, B, LB…),
// kept for next time and used for mpv's panels; the keys the app sends for a controller's D-pad
// don't count as the keyboard; Tab changes tab; Settings → Controller says what's in use.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-padkind');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'padkind.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAD = `(() => {
  const pad = { id: 'pretend', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true });
  window.__pad = (id) => { pad.id = id; };
  window.__press = (b) => { pad.buttons[b] = { pressed: true, value: 1 }; setTimeout(() => { pad.buttons[b] = { pressed: false, value: 0 }; }, 150); };
  return 1;
})()`;
const readConfig = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    wc.focus();
    const js = (c) => wc.executeJavaScript(c);
    await wc.executeJavaScriptInIsolatedWorld(999, [{ code: PAD }]);
    const pad = async (id, b = 13) => { await wc.executeJavaScriptInIsolatedWorld(999, [{ code: `window.__pad(${JSON.stringify(id)}); window.__press(${b}); 1` }]); await wait(700); };
    const hint = (a) => js(`(() => { const k = document.querySelector('#screen-home [data-bind="${a}"]'); return k ? (k.querySelector('svg') ? k.dataset.glyph : k.textContent) : '(none)'; })()`); // (a picture: its token, ☰ for Menu)
    const tabKey = () => js(`document.querySelector('#tabs [data-bind="scrollup"]').textContent`);

    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); await wait(600);
    check('a key press: hints show keys (Enter, Tab, Ctrl ◀)', (await hint('ok')) === 'Enter' && (await hint('menu')) === 'Tab' && (await tabKey()) === 'Ctrl ◀', `${await hint('ok')} ${await hint('menu')} ${await tabKey()}`);
    check('kept as keyboard', readConfig().inputKind === 'keyboard');

    await pad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
    check('PlayStation controller: ✕ and Options', (await hint('ok')) === '✕' && (await hint('menu')) === 'Options', `${await hint('ok')} ${await hint('menu')}`);
    check('kept, for next time and mpv', readConfig().padFamily === 'playstation' && readConfig().inputKind === 'playstation');
    check('the D-pad\'s own key presses don\'t count as the keyboard', (await hint('ok')) === '✕');

    await pad('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)');
    check('Nintendo controller: the bottom button is B, + for the menu', (await hint('ok')) === 'B' && (await hint('menu')) === '+', `${await hint('ok')} ${await hint('menu')}`);
    await pad('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)');
    check('Xbox controller: A, Menu, LB', (await hint('ok')) === 'A' && (await hint('menu')) === '☰' && (await tabKey()) === 'LB', `${await hint('ok')} ${await hint('menu')} ${await tabKey()}`);
    await pad('Steam Virtual Gamepad (STANDARD GAMEPAD Vendor: 28de Product: 11ff)');
    check('Steam controller: A, Menu, L1', (await hint('ok')) === 'A' && (await hint('menu')) === '☰' && (await tabKey()) === 'L1');
    await pad('8BitDo Something (STANDARD GAMEPAD Vendor: 2dc8 Product: 6001)');
    check('any other controller: A, Start, L1', (await hint('ok')) === 'A' && (await hint('menu')) === 'Start');

    // Ctrl+Right changes tab (as R1 does).
    await js("setView('home'); document.querySelector('#tabs .tab.chosen').focus(); 0"); await wait(300);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right', modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Right', modifiers: ['control'] }); await wait(700);
    check('Ctrl+Right goes to the next tab', (await js('view')) !== 'home', await js('view'));
    check('...and the hints are keys again', (await hint('ok')) === 'Enter');
    await js("setView('home'); 0");
    await js("openSettings({ focus: 'input-now' }); setSettingsTab('controller'); 0"); await wait(600);
    check('Settings → Controller says the keyboard is in use', /keyboard/.test(await js("document.getElementById('input-now').textContent")), await js("document.getElementById('input-now').textContent"));
    await pad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 12);
    check('...then the PlayStation controller, and the button list uses its names', /DualSense|PlayStation/.test(await js("document.getElementById('input-now').textContent")) && /✕/.test(await js("document.getElementById('bindings').textContent")));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
