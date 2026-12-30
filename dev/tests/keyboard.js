require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// A real keyboard (owner, December 30, 2026: arrows move, Enter accepts, Backspace and Escape go
// back, Escape and Tab open the menu): on Home, in Settings, while typing, in Search and on a website
// (pretend pages; a text box there keeps its keys). The controller's X and B keep their jobs. Also: Up
// from Live's categories goes to the tabs, and a server that only refuses live TV isn't "signed out".
const path = require('path'); const fs = require('fs'); const http = require('http');
const { app, BaseWindow, ipcMain, session, webContents } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-keyboard');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
http.createServer((req, res) => {
  if (req.url.startsWith('/LiveTv/')) { res.writeHead(403); return res.end(); }
  res.setHeader('content-type', 'application/json');
  return res.end(JSON.stringify(req.url.startsWith('/System/Info/Public') ? { Id: 'x' } : { Items: [], TotalRecordCount: 0 }));
}).listen(18341, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  live: { iptvOrgAsked: true, useJellyfin: true }, trailers: { home: false, page: false },
  jellyfinServers: [{ id: 'far1', name: 'Friend', url: 'http://127.0.0.1:18341', userId: 'u', userName: 'me', token: 'a' }],
}));
const OUT = path.join(__dirname, 'out', 'keyboard.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
const SITE = '<!doctype html><title>Hulu</title><body><input id=q aria-label="Search"><button id=b>b</button><script>window.keys=[];document.addEventListener("keydown",(e)=>keys.push(e.key))</script>';
app.whenReady().then(async () => {
  try {
    session.fromPartition('persist:tv').protocol.handle('https', () => new Response(SITE, { headers: { 'content-type': 'text/html' } }));
    await wait(5000);
    const win = BaseWindow.getAllWindows()[0];
    const kids = () => win.contentView.children.map((v) => v.webContents);
    const wc = kids()[0];
    const ov = webContents.getAllWebContents().find((w) => /overlay\.html$/.test(w.getURL()));
    const js = (c) => wc.executeJavaScript(c);
    const press = async (w, keyCode, modifiers = [], char = '') => {
      w.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (char) w.sendInputEvent({ type: 'char', keyCode: char });
      w.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(450);
    };
    const pad = async (w, action) => { ipcMain.emit('pad', { sender: w }, action); await wait(450); };
    const menu = () => win.contentView.children.some((v) => v.webContents === ov && v.getVisible());
    const screen = () => js('screen');
    wc.focus();

    // Home.
    await js("show('home'); setView('home'); document.querySelector('#tabs .tab.chosen').focus(); 0"); await wait(400);
    await press(wc, 'Tab');
    check('Tab opens the menu', menu());
    await press(ov, 'Tab');
    check('Tab again closes it', !menu() && (await js('view')) === 'home');
    await press(wc, 'Backspace');
    check('Backspace on Home (nothing to go back to) opens the menu', menu());
    await press(ov, 'Backspace');
    check('Backspace in the menu closes it', !menu());
    await press(wc, 'Escape');
    check('Escape opens it too', menu());
    await press(ov, 'Escape');
    check('...and closes it', !menu());
    await press(wc, 'Right', ['control']);
    const second = await js('view');
    check('Ctrl+Right goes to the next tab', second !== 'home', second);
    await press(wc, 'Left', ['control']);
    check('Ctrl+Left goes back to it', (await js('view')) === 'home');
    await js("document.querySelector('#tabs .tab.chosen').focus(); 0");
    const was = await js("document.activeElement.textContent");
    await press(wc, 'Right');
    check('a plain arrow only moves', (await js("document.activeElement.textContent")) !== was);

    // Settings.
    await js("openSettings(); 0"); await wait(900);
    await press(wc, 'Backspace');
    if ((await screen()) !== 'home') await press(wc, 'Backspace');
    check('Backspace steps back out of Settings', (await screen()) === 'home' && !menu(), await screen());

    // Search: / opens it; Backspace takes letters off, then goes back; Enter goes to the results.
    await press(wc, '/', [], '/');
    check('/ opens Search', (await screen()) === 'search', await screen());
    await press(wc, 'a', [], 'a'); await press(wc, 'b', [], 'b');
    check('letters type', (await js('search.query')) === 'ab', await js('search.query'));
    await press(wc, 'Backspace');
    check('Backspace takes one off', (await js('search.query')) === 'a' && (await screen()) === 'search');
    await press(wc, 'Return', [], '\r');
    check('Enter after typing doesn\'t press the lit key', (await js('search.query')) === 'a', await js('search.query'));
    await js("document.querySelector('#screen-search [data-nav]').focus(); setQuery('a'); 0");
    await press(wc, 'Backspace');
    check('the last letter off, still in Search', (await js('search.query')) === '' && (await screen()) === 'search');
    await press(wc, 'Backspace');
    check('with nothing typed, Backspace goes back', (await screen()) === 'home', await screen());

    // The typing screen.
    await js("window.__said = null; askFor({ label: 'Name' }).then((v) => { window.__said = v; }); 0"); await wait(500);
    await press(wc, 'h', [], 'h'); await press(wc, 'i', [], 'i'); await press(wc, 'x', [], 'x'); await press(wc, 'Backspace');
    check('typing screen: Backspace deletes, no menu', (await js('ask.value')) === 'hi' && (await screen()) === 'ask' && !menu(), await js('ask.value'));
    await pad(wc, 'delete');
    check('...and so does the controller\'s X', (await js('ask.value')) === 'h', await js('ask.value'));
    await press(wc, 'i', [], 'i');
    await press(wc, 'Return', [], '\r'); await wait(300);
    check('Enter after typing is Done', (await js('window.__said')) === 'hi', String(await js('window.__said')));
    if ((await screen()) !== 'home') { await js("show('home'); 0"); await wait(300); }

    // The controller on Home.
    await js("setView('home'); document.querySelector('#tabs .tab.chosen').focus(); 0"); await wait(300);
    await pad(wc, 'delete');
    check('the controller\'s X on Home doesn\'t go back or open the menu', !menu() && (await screen()) === 'home');
    await pad(wc, 'back');
    check('the controller\'s B still opens it', menu());
    await pad(ov, 'back');
    check('...and closes it', !menu());

    // Live: refused for live TV only, and Up from the categories.
    await js("openSetup('live'); 0");
    const line = () => js("document.getElementById('live-sources').textContent");
    await until(async () => /allowed/.test(await line()), 15000);
    const health = await js("serverHealth.map((h) => h.name + ':' + h.state).join(' ')");
    check('TV stations says the account isn\'t allowed Live TV', /signed in, but this account isn't allowed/.test(await line()) && !/signing in/.test(await line()), await line());
    check('...and the server still counts as connected', /Friend:ok/.test(health), health);
    await js("show('home'); setView('live'); 0"); await wait(900);
    await js("(() => { const g = document.getElementById('live-groups'); g.hidden = false; if (!g.children.length) { const b = document.createElement('button'); b.dataset.nav = ''; b.textContent = 'News'; g.append(b); } for (let n = g; n && n !== document.body; n = n.parentElement) n.hidden = false; g.children[0].focus(); return 0; })()");
    const on = await js("document.activeElement.parentElement.id");
    await press(wc, 'Up');
    check('Up from Live\'s categories goes to the tabs', on === 'live-groups' && (await js("document.activeElement.closest('#tabs') ? document.activeElement.dataset.view : document.activeElement.id")) === 'live', on);

    // A website.
    ipcMain.emit('ui:open', { sender: wc }, 'hulu'); await wait(2500);
    const svc = kids().find((w) => /hulu\.com/.test(w.getURL()));
    await svc.loadURL('https://www.hulu.com/watch/two'); await wait(1000); svc.focus();
    await svc.executeJavaScript("document.getElementById('q').focus(); 1"); await wait(300);
    await press(svc, 'z', [], 'z'); await press(svc, 'Backspace');
    check('website text box: Backspace deletes there', (await svc.executeJavaScript("document.getElementById('q').value + '|' + keys.join()")) === '|z,Backspace' && !menu(), await svc.executeJavaScript("document.getElementById('q').value + '|' + keys.join()"));
    await press(svc, 'Tab');
    check('...and Tab goes to the next box', !menu() && (await svc.executeJavaScript('document.activeElement.id')) === 'b');
    await wait(300);
    await press(svc, 'Tab');
    check('outside a box, Tab opens the menu', menu());
    await press(ov, 'Tab');
    check('...and closes it', !menu());
    await svc.executeJavaScript('history.pushState({}, "", "/watch/three"); 1'); await wait(400);
    await press(svc, 'Backspace'); await wait(500);
    check('Backspace goes back a page', /two$/.test(svc.getURL()), svc.getURL());
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
