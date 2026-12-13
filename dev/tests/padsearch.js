require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The search keyboards with a real (pretend) controller: X deletes a letter and Y types a space,
// wherever the highlight is, on the film search and the music search; a space at the end shows.
// Typing an address, the keyboard has : and :// keys.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-padsearch');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'padsearch.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A pretend pad in the preload's world: press(button) holds it for 150 ms.
const PAD = `(() => {
  const pad = { id: 'pretend', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true });
  window.__press = (b) => { pad.buttons[b] = { pressed: true, value: 1 }; setTimeout(() => { pad.buttons[b] = { pressed: false, value: 0 }; }, 150); };
  return 1;
})()`;
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const home = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    home.focus();
    await home.executeJavaScriptInIsolatedWorld(999, [{ code: PAD }]);
    const press = async (b) => { await home.executeJavaScriptInIsolatedWorld(999, [{ code: `window.__press(${b}); 1` }]); await wait(450); };
    for (const music of [false, true]) {
      const name = music ? 'music search' : 'search';
      await home.executeJavaScript(`openSearch({ music: ${music} }); setQuery('marigold'); 0`); await wait(600);
      await press(3); // Y: space
      let q = await home.executeJavaScript('search.query');
      check(`${name}: Y types a space`, q === 'marigold ', JSON.stringify(q));
      // ...and it shows: the caret moves on by a space's width.
      const caretAt = () => home.executeJavaScript("document.querySelector('#query .caret').getBoundingClientRect().left");
      const withSpace = await caretAt();
      await home.executeJavaScript(`setQuery('marigold'); 0`); await wait(150);
      check(`${name}: the space shows on screen`, withSpace - await caretAt() > 4, `${withSpace} vs ${await caretAt()}`);
      await press(3); await press(3);
      q = await home.executeJavaScript('search.query');
      check(`${name}: two presses make one space`, q === 'marigold ', JSON.stringify(q));
      await home.executeJavaScript(`type('n'); 0`); await wait(100);
      await press(2); // X: delete
      q = await home.executeJavaScript('search.query');
      check(`${name}: X deletes a letter`, q === 'marigold ', JSON.stringify(q));
      // On a result too (the highlight off the keys).
      await home.executeJavaScript(`setQuery('abc'); 0`); await wait(200);
      await press(2);
      q = await home.executeJavaScript('search.query');
      check(`${name}: X deletes with the highlight anywhere`, q === 'ab', JSON.stringify(q) + ' focus ' + await home.executeJavaScript('document.activeElement && document.activeElement.className'));
    }
    // An address being typed: : and :// keys; anything else: neither.
    const keysNow = () => home.executeJavaScript("[...document.querySelectorAll('#ask-keys .k')].map((k) => k.dataset.k)");
    await home.executeJavaScript("askFor({ label: 'Server address', address: true }); 0"); await wait(400);
    let ks = await keysNow();
    check('an address: : and :// keys', ks.includes(':') && ks.includes('://') && ks.includes('/'), ks.slice(-8).join(' '));
    await home.executeJavaScript("[...document.querySelectorAll('#ask-keys .k')].find((k) => k.dataset.k === '://').click(); 0"); await wait(200);
    check('the :// key types it', (await home.executeJavaScript('ask.value')) === '://', await home.executeJavaScript('ask.value'));
    await home.executeJavaScript("finishAsk(null); askFor({ label: 'Name' }); 0"); await wait(400);
    ks = await keysNow();
    check('not an address: no extra keys', !ks.includes('://'), ks.slice(-6).join(' '));
    await home.executeJavaScript("finishAsk(null); 0");
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
