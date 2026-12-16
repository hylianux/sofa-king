require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// X on a Jump back in card takes it out, after "are you sure?" (No keeps it). A film from your
// (pretend) Jellyfin is hidden here only: nothing is sent to the server, and it comes back once
// it's played again. A title tried on a website leaves the tried list. The Remove prompt shows
// only on Jump back in cards.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-jumpremove');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  tried: [{ kind: 'movie', id: 101, title: 'Miracle on 34th Street', at: Date.now() - 3600e3, year: '1994', where: 'Hulu' }],
  live: { iptvOrgAsked: true },
}));
const OUT = path.join(__dirname, 'out', 'jumpremove.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const jf = require('./mockjf');
jf.start();
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const readConfig = () => JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
app.whenReady().then(async () => {
  try {
    await wait(6000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    wc.focus();
    const js = (c) => wc.executeJavaScript(c);
    const jump = () => js(`(() => { const r = [...document.querySelectorAll('#rows .row')].find((x) => x.dataset.title === 'Jump back in');
      return r ? [...r.querySelectorAll('.card .name')].map((n) => n.textContent).join(' | ') : '(no row)'; })()`);
    const focusCard = (name) => js(`(() => { const r = [...document.querySelectorAll('#rows .row')].find((x) => x.dataset.title === 'Jump back in');
      const c = r && [...r.querySelectorAll('.card')].find((k) => k.querySelector('.name').textContent === ${JSON.stringify(name)}); if (c) c.focus(); return Boolean(c); })()`);
    const X = async () => { ipcMain.emit('pad', { sender: wc }, 'delete'); await wait(600); };
    const state = () => js(`({ screen, title: document.getElementById('sure-title').textContent, fine: document.getElementById('sure-fine').textContent,
      on: document.activeElement && (document.activeElement.id || (document.activeElement.querySelector('.name') || {}).textContent || ''), hint: !document.getElementById('hint-jump').hidden })`);

    const before = await jump();
    check('Jump back in has the server film, the episode and the tried film', /Arrival/.test(before) && /Severance/.test(before) && /Miracle on 34th Street/.test(before), before);
    await js(`document.querySelector('#tabs .tab.chosen').focus(); 0`); await wait(200);
    check('no Remove prompt away from Jump back in', !(await state()).hint);
    await focusCard('Arrival'); await wait(200);
    check('X Remove prompt shows on a Jump back in card', (await state()).hint);

    await X();
    let s = await state();
    check('X asks first, starting on Keep it', s.screen === 'sure' && /Take “Arrival” out of Jump back in\?/.test(s.title) && s.on === 'sure-no', JSON.stringify(s));
    check('it says nothing changes on your server', /Nothing changes on your server/.test(s.fine), s.fine);
    fs.writeFileSync(path.join(__dirname, 'out', 'jumpremove-ask.png'), (await wc.capturePage()).toPNG());
    await js(`document.getElementById('sure-no').click(); 0`); await wait(800);
    s = await state();
    check('Keep it: still there, back on the card', /Arrival/.test(await jump()) && s.screen === 'home' && s.on === 'Arrival', JSON.stringify(s));

    const asked = jf.log.length;
    await X();
    await js(`document.getElementById('sure-yes').click(); 0`); await wait(2500);
    const after = await jump();
    s = await state();
    check('Take it out: Arrival leaves Jump back in', !/Arrival/.test(after) && /Severance/.test(after), after);
    check('the selection lands on the card beside it', s.screen === 'home' && s.on && s.on !== 'Arrival' && s.on !== 'open-search', JSON.stringify(s));
    const sent = jf.log.slice(asked).filter((l) => !l.startsWith('GET'));
    check('nothing was sent to change the server', sent.length === 0, sent.join(', '));
    check('kept in the settings', (readConfig().jumpHidden || []).some((h) => h.itemId === 'item-arrival'), JSON.stringify(readConfig().jumpHidden));

    await focusCard('Miracle on 34th Street'); await wait(200);
    await X();
    s = await state();
    check('a tried title asks too', s.screen === 'sure' && /Miracle on 34th Street/.test(s.title) && /go to watch it again/.test(s.fine), JSON.stringify(s));
    await js(`document.getElementById('sure-yes').click(); 0`); await wait(2500);
    check('the tried title leaves Jump back in and the tried list', !/Miracle/.test(await jump()) && readConfig().tried.length === 0, await jump());

    jf.state.arrivalLastPlayed = new Date().toISOString(); // played again
    await js('loadRows(); 0'); await wait(2500);
    check('played again: Arrival comes back', /Arrival/.test(await jump()), await jump());

    // X anywhere else on Home does nothing.
    await js(`document.querySelector('#tabs .tab.chosen').focus(); 0`); await wait(200);
    await X();
    check('X away from Jump back in asks nothing', (await state()).screen === 'home');
  } catch (e) {
    check('test ran', false, String(e && e.stack || e));
  }
  app.exit(0);
});
