require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Settings → Advanced → Test as a new user. First run: the switch is on (its mark in the real
// folder), so the app starts on an empty test folder: the welcome shows, the corner tag shows,
// the real config is untouched; switching off asks, takes the mark away and starts again (a
// pretend restart here). Then run with --again: the real settings are back and the test folder
// has gone.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const again = process.argv.includes('--again');
const UD = path.join(__dirname, 'out', 'userdata-freshstart');
const REAL = { tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, debugLog: true, marked: [{ kind: 'movie', id: 862, at: Date.now() }] };
if (!again) {
  fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
  fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify(REAL));
  fs.writeFileSync(path.join(UD, 'test-as-new-user.json'), '{}');
}
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'freshstart.txt'); const log = again ? fs.readFileSync(OUT, 'utf8').trim().split('\n') : [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${again ? '(again) ' : ''}${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
// (No real restart in a test.)
let restarted = false;
app.relaunch = () => { restarted = true; };
const realQuit = app.quit.bind(app);
let quitAsked = false;
app.quit = () => { quitAsked = true; };
// Pretend TMDB, so the real key's Home has something.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  return new Response(JSON.stringify({ results: [], genres: [], page: 1, total_pages: 1 }), { headers: { 'content-type': 'application/json' } });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const welcome = () => js("!document.getElementById('home-empty').hidden && document.getElementById('home-empty-title').textContent");
    if (!again) {
      check('the app runs on the test folder', app.getPath('userData') === path.join(UD, 'test-as-new-user'));
      check('nothing set up: the welcome shows', (await welcome()) === 'Welcome to SOFA King', String(await welcome()));
      check('the corner tag says it\'s testing', await js("!document.getElementById('fresh-tag').hidden"));
      await js("openSettings({ focus: 'dev-fresh' }); 0"); await wait(800);
      check('the switch shows on', await js("document.getElementById('dev-fresh').classList.contains('on')"));
      // Doing something while testing: it lands in the test folder only.
      await js("tv.setTasteRows(false)"); await wait(300);
      check('changes go in the test folder', JSON.parse(fs.readFileSync(path.join(UD, 'test-as-new-user', 'config.json'), 'utf8')).tasteRows === false);
      check('the real settings are untouched', JSON.stringify(JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'))) === JSON.stringify(REAL));
      await js("document.getElementById('dev-fresh').click(); 0"); await wait(600);
      check('switching off asks first', (await js('screen')) === 'sure', await js('screen'));
      await js("document.getElementById('sure-yes').click(); 0"); await wait(1200);
      check('...then the mark is gone and the app starts again', !fs.existsSync(path.join(UD, 'test-as-new-user.json')) && restarted && quitAsked);
    } else {
      check('back on the real folder', app.getPath('userData') === UD);
      check('the test folder has been thrown away', !fs.existsSync(path.join(UD, 'test-as-new-user')));
      check('the real settings are as they were', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).marked.length === 1 && JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).tasteRows !== false);
      check('no welcome (search is set up)', (await welcome()) !== 'Welcome to SOFA King');
      check('no corner tag', await js("document.getElementById('fresh-tag').hidden"));
    }
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
