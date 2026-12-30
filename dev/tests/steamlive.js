require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Add TV Off to Steam from Game Mode, with Steam open (owner, December 30, 2026). A pretend Steam (a
// SharedJSContext page with a stand-in SteamClient, on a debugging port) in a pretend home: the tile
// goes in at once with its launch option and pictures, once only; a tile that can't be finished is
// taken out again; and with Steam not listening, Settings offers to make it listen. Never the real Steam.
const path = require('path'); const fs = require('fs');
const UD = path.join(__dirname, 'out', 'userdata-steamlive');
fs.rmSync(UD, { recursive: true, force: true });
const HOME = path.join(UD, 'home'); const ROOT = path.join(HOME, '.steam', 'steam');
const CFG = path.join(ROOT, 'userdata', '12345', 'config');
fs.mkdirSync(CFG, { recursive: true });
const EXE = path.join(HOME, 'My Apps', 'SOFA-King-x86_64.AppImage');
fs.mkdirSync(path.dirname(EXE)); fs.writeFileSync(EXE, '');
Object.assign(process.env, { HOME, APPIMAGE: EXE, SOFA_STEAM_RUNNING: '1', SOFA_STEAM_CEF_PORT: '18082', XDG_CURRENT_DESKTOP: 'gamescope' });
const { app, BaseWindow, BrowserWindow } = require('electron');
app.setPath('userData', UD);
app.commandLine.appendSwitch('remote-debugging-port', '18082');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, trailers: { home: false, page: false }, tv: { host: '127.0.0.1:18399', psk: 'pretend' } }));
const OUT = path.join(__dirname, 'out', 'steamlive.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const FLAG = path.join(ROOT, '.cef-enable-remote-debugging');
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(150); } return false; };
const PAGE = `<title>Something else</title><script>
  window.fail = false; window.apps = {}; window.appStore = { get allApps() { return Object.values(apps); } };
  SteamClient = { Apps: {
    AddShortcut: async (name, exe) => { const id = 3000000000 + Object.keys(apps).length; setTimeout(() => { apps[id] = { appid: id, app_type: 1073741824, display_name: exe.split('/').pop(), art: {} }; }, 300); return id; },
    SetShortcutName: async (id, v) => { apps[id].display_name = v; }, SetShortcutExe: async (id, v) => { if (fail) throw new Error('no'); apps[id].exe = v; },
    SetShortcutStartDir: async (id, v) => { apps[id].dir = v; }, SetAppLaunchOptions: async (id, v) => { apps[id].launch = v; },
    SetShortcutIcon: (id, v) => { apps[id].icon = v; }, RemoveShortcut: (id) => { delete apps[id]; },
    SetCustomArtworkForApp: async (id, data, ext, kind) => { apps[id].art[kind] = data.length; } } };
</script>`;
app.whenReady().then(async () => {
  try {
    const steam = new BrowserWindow({ show: false });
    await steam.loadURL('data:text/html,' + encodeURIComponent(PAGE));
    const sjs = (c) => steam.webContents.executeJavaScript(c);
    await wait(4500);
    const wc = BaseWindow.getAllWindows().find((w) => w !== steam && w.contentView && w.contentView.children[0]).contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const toastText = () => js("document.getElementById('toast').textContent");
    await js("openSettings({ tab: 'general' }); 0"); await wait(1000);

    // Steam not listening (no SharedJSContext page): offered, nothing done without a yes.
    await js("document.getElementById('tv-steam').click(); 0");
    await until(() => js("screen === 'sure'"));
    check('Game Mode, Steam not listening: asks to let SOFA King talk to it', /talk to Steam/.test(await js("document.getElementById('sure-title').textContent")));
    await js("document.getElementById('sure-no').click(); 0"); await wait(500);
    check('No: nothing changed', !fs.existsSync(FLAG));
    await js("document.getElementById('tv-steam').click(); 0"); await until(() => js("screen === 'sure'"));
    await js("document.getElementById('sure-yes').click(); 0"); await until(() => fs.existsSync(FLAG));
    await wait(300);
    check('Yes: Steam listens from its next start, and says to restart it', fs.existsSync(FLAG) && /restart Steam once/i.test(await toastText()), await toastText());

    // Steam "restarted": listening now.
    await sjs("document.title = 'SharedJSContext'; 0"); await wait(500);
    // One that can't be finished is taken out again.
    await sjs('fail = true; 0');
    await js("document.getElementById('tv-steam').click(); 0"); await until(async () => /log says why/.test(await toastText()));
    check('a tile Steam refuses halfway is taken out again, and said', (await sjs('Object.keys(apps).length')) === 0 && /log says why/.test(await toastText()));
    await sjs('fail = false; 0');

    await js("document.getElementById('tv-steam').click(); 0");
    await until(async () => (await sjs('Object.values(apps).some((a) => a.icon)')));
    await wait(400);
    const [t] = await sjs('Object.values(apps)');
    check('TV Off added with Steam open', Boolean(t) && t.display_name === 'TV Off' && t.launch === '--tv-off', JSON.stringify(t && [t.display_name, t.launch]));
    check('it starts this AppImage (a folder with a space too)', t.exe === `"${EXE}"` && t.dir === `"${path.dirname(EXE)}"`, t.exe);
    check('all four pictures, whole, and the icon', [0, 1, 2, 3].every((k) => t.art[k] > 100000) && fs.existsSync(t.icon), JSON.stringify(t.art));
    check('it says so, and the button changes', /in your Steam library now/.test(await toastText()) && /again/.test(await js("document.getElementById('tv-steam').textContent")), await toastText());
    check('the way in is closed again', !fs.existsSync(FLAG));
    await js("document.getElementById('tv-steam').click(); 0"); await wait(2500);
    check('pressed again: no second tile', (await sjs('Object.keys(apps).length')) === 1);
    check('Steam\'s own list was never written by us', !fs.existsSync(path.join(CFG, 'shortcuts.vdf')));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
