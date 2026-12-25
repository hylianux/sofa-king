require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Is each server still there? (owner, December 25, 2026: "some kind of indicator to let me know if
// I'm still connected to a jellyfin or a plex server, or if maybe I've lost authentication or if
// the server can't be reached"). Three pretend Jellyfin servers: Home answers, Far Away never
// answers, Strict refuses the sign-in (401). Checks: the states; Home's notice names the trouble;
// Settings says it under each server; the notice opens Settings at that server; a server that
// starts answering again takes its trouble away.
const path = require('path'); const fs = require('fs'); const http = require('http'); const net = require('net');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-serverstatus');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'serverstatus.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const answer = (req, res) => { res.setHeader('content-type', 'application/json'); res.end(req.url.startsWith('/System/Info/Public') ? JSON.stringify({ Id: 'x' }) : JSON.stringify({ Items: [], TotalRecordCount: 0 })); };
http.createServer(answer).listen(18321, '127.0.0.1');
net.createServer(() => {}).listen(18322, '127.0.0.1');
let strictRefuses = true;
http.createServer((req, res) => { if (strictRefuses) { res.writeHead(401); return res.end(); } answer(req, res); }).listen(18323, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  debugLog: true, live: { iptvOrgAsked: true }, trailers: { home: false, page: false },
  jellyfinServers: [
    { id: 'home1', name: 'Home', url: 'http://127.0.0.1:18321', userId: 'u', userName: 'me', token: 'a' },
    { id: 'far1', name: 'Far Away', url: 'http://127.0.0.1:18322', userId: 'u', userName: 'me', token: 'b' },
    { id: 'strict1', name: 'Strict', url: 'http://127.0.0.1:18323', userId: 'u', userName: 'me', token: 'c' },
  ],
}));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const logText = () => { try { return fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8'); } catch { return ''; } };
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 60 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    // (Home asks every server for Continue watching and Next up; Far Away takes 8 s to give up.)
    let states = '';
    for (let i = 0; i < 40; i++) { await wait(500); states = await js("serverHealth.map((h) => h.name + ':' + h.state).join(' ')"); if (/Far Away:unreachable/.test(states) && /Strict:signed-out/.test(states)) break; }
    check('each server\'s state', /Home:ok/.test(states) && /Far Away:unreachable/.test(states) && /Strict:signed-out/.test(states), states);
    await js("show('home'); setView('home'); 0"); await wait(600);
    const notice = await js("(() => { const b = document.getElementById('server-trouble'); return b.hidden ? '(hidden)' : b.textContent; })()");
    check('Home\'s top bar says servers have trouble', /2 servers have trouble/.test(notice), notice);
    fs.writeFileSync(path.join(__dirname, 'out', 'serverstatus-home.png'), (await wc.capturePage()).toPNG());
    check('the log says what happened', /\[servers\] Far Away: can't be reached/.test(logText()) && /\[servers\] Strict: signed out/.test(logText()));

    // Pressing it: Settings, at the first server with trouble.
    await js("document.getElementById('server-trouble').click(); 0"); await wait(1200);
    const at = await js("document.activeElement.id + ' / ' + (document.activeElement.closest('.server')?.querySelector('.server-name')?.textContent || '')");
    check('pressing it opens Settings at that server (Try again, not Remove)', /^srv-far1 \/ Far Away$/.test(at) && /Try again/.test(await js('document.activeElement.textContent')), at);
    const lines = await js("[...document.querySelectorAll('#jf-servers .server')].map((r) => r.querySelector('.server-name').textContent + ': ' + (r.querySelector('.server-health')?.textContent || '')).join(' | ')");
    check('Settings says it under each server', /Home: ● Connected · answered/.test(lines) && /Far Away: ● Can't be reached since/.test(lines) && /Strict: ● Signed out/.test(lines), lines);
    check('a signed-out server offers Sign in', await js("[...document.querySelectorAll('#jf-servers .server')].find((r) => /Strict/.test(r.textContent))?.textContent.includes('Sign in')"));
    // Try again on the silent one: it's asked (8 s), still can't be reached, said so.
    await js("document.activeElement.click(); 0");
    let said = '';
    for (let i = 0; i < 24; i++) { await wait(500); said = await js("document.getElementById('jf-note')?.textContent || ''"); if (/still isn't answering/.test(said)) break; }
    check('Try again asks it and says it still isn\'t answering', /Far Away still isn't answering/.test(said), said);
    await js("document.querySelector('#jf-servers').scrollIntoView(); 0"); await wait(300);
    fs.writeFileSync(path.join(__dirname, 'out', 'serverstatus-settings.png'), (await wc.capturePage()).toPNG());

    // Strict lets the app in again: its trouble goes, and the notice names the one left.
    strictRefuses = false;
    await js("show('home'); setView('home'); loadRows(); 0");
    let after = '';
    for (let i = 0; i < 20; i++) { await wait(500); after = await js("(() => { const b = document.getElementById('server-trouble'); return b.hidden ? '(hidden)' : b.textContent; })()"); if (/Far Away can't be reached/.test(after)) break; }
    check('a server that answers again loses its trouble', /^Far Away can't be reached$/.test(after) && /Strict:ok/.test(await js("serverHealth.map((h) => h.name + ':' + h.state).join(' ')")), after);
  } catch (e) {
    check('ran to the end', false, e.stack);
  }
  setTimeout(() => app.exit(0), 300);
});
