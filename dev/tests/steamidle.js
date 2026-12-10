require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Settings → Advanced → Gamescope fixes → Steam's dimming never clobbers your own dim and sleep
// times: they're read from Steam's config.vdf just before, put back exactly, left alone when
// already Disabled or unreadable or changed in Steam meanwhile, and put back after a crash.
// A pretend Steam (a SharedJSContext page with a stand-in SteamClient on a debugging port), a
// pretend home folder, "in Game Mode"; real mpv plays a pretend Jellyfin film. The test writes
// config.vdf itself after each change, as Steam would.
//   electron dev/tests/steamidle.js                  playing, pausing, stopping (out/steamidle.txt)
//   electron dev/tests/steamidle.js --recover=saved   the app was killed mid-film: put back at start
//   electron dev/tests/steamidle.js --recover=changed  ...but changed in Steam since: left alone
//   electron dev/tests/steamidle.js --recover=old     an older version's leftover (nothing saved): left alone
const path = require('path'); const fs = require('fs'); const { execFileSync } = require('child_process');
const { app, BaseWindow, BrowserWindow } = require('electron');
const recover = (process.argv.find((a) => a.startsWith('--recover=')) || '').split('=')[1] || '';
const UD = path.join(__dirname, 'out', `userdata-steamidle${recover ? '-' + recover : ''}`);
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const HOME = path.join(UD, 'home');
const STEAM = path.join(HOME, '.local', 'share', 'Steam');
fs.mkdirSync(path.join(STEAM, 'config'), { recursive: true });
fs.mkdirSync(path.join(HOME, '.steam'), { recursive: true });
fs.symlinkSync(STEAM, path.join(HOME, '.steam', 'steam')); // (as on a real install: the same folder twice)
process.env.HOME = HOME; // (so the real Steam folder is never touched)
process.env.XDG_CURRENT_DESKTOP = 'gamescope';
process.env.SOFA_STEAM_CEF_PORT = '18081';
app.commandLine.appendSwitch('remote-debugging-port', '18081');

const VDF = path.join(STEAM, 'config', 'config.vdf');
const KEYS = { dimBattery: 'IdleBacklightDimBatterySeconds', dimAC: 'IdleBacklightDimACSeconds', sleepBattery: 'IdleSuspendBatterySeconds', sleepAC: 'IdleSuspendACSeconds' };
const writeVdf = (t, { skip } = {}) => fs.writeFileSync(VDF, `"InstallConfigStore"\n{\n\t"Software"\n\t{\n\t\t"Valve"\n\t\t{\n${Object.entries(KEYS).filter(([k]) => k !== skip).map(([k, key]) => `\t\t\t"${key}"\t\t"${t[k]}"\n`).join('')}\t\t}\n\t}\n}\n`);
const MINE = { dimBattery: 120, dimAC: 300, sleepBattery: 900, sleepAC: 0 };
const NEVER = { dimBattery: 0, dimAC: 0, sleepBattery: 0, sleepAC: 0 };

let FILM = '';
if (!recover) {
  FILM = path.join(UD, 'film.mkv');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'smptehdbars=s=640x360:r=24', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', '120', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', FILM]);
  process.env.JF_VIDEO_FILE = FILM;
}
const gs = { steamDim: true, person: false };
if (recover === 'saved' || recover === 'changed') gs.dimSaved = MINE;
if (recover === 'old') gs.dimmedOff = true;
if (recover === 'saved') writeVdf(NEVER);
if (recover === 'changed') writeVdf({ ...NEVER, dimAC: 600 });
if (recover === 'old') writeVdf(NEVER);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'someone', token: 'tok-123' }],
  live: { iptvOrgAsked: true }, jellyfinPlayer: 'mpv', playback: { confirmStop: false }, debugLog: true,
  gamescope: gs,
}));
const OUT = path.join(__dirname, 'out', `steamidle${recover ? '-' + recover : ''}.txt`); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
if (!recover) require('./mockjf').start();
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sock = () => { const dir = process.env.XDG_RUNTIME_DIR; const f = fs.readdirSync(dir).find((x) => /^tv-overlay-\d+-\d+\.sock$/.test(x) && x.includes(`-${process.pid}-`)); return f && path.join(dir, f); };
const mpv = (cmd) => new Promise((resolve) => { const s = require('net').createConnection(sock()); s.on('connect', () => { s.write(JSON.stringify({ command: cmd }) + '\n'); setTimeout(() => { s.end(); resolve(); }, 200); }); s.on('error', () => resolve()); });
// What the pretend Steam was told, as the four times (anything not sent: undefined).
const decode = (b64) => {
  const bytes = [...atob(b64)].map((c) => c.charCodeAt(0)); const out = {}; let i = 0;
  const varint = () => { let v = 0, s = 0, b; do { b = bytes[i++]; v |= (b & 0x7f) << s; s += 7; } while (b & 0x80); return v >>> 0; };
  while (i < bytes.length) { const key = varint(); const n = key >>> 3; if ((key & 7) === 5) { out[n] = Math.round(new Float32Array(new Uint8Array(bytes.slice(i, i + 4)).buffer)[0]); i += 4; } else out[n] = varint(); }
  return out;
};
const savedNow = () => { try { return JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).gamescope || {}; } catch { return {}; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

app.whenReady().then(async () => {
  try {
    const steam = new BrowserWindow({ show: false });
    await steam.loadURL('data:text/html,<title>SharedJSContext</title><script>window.calls=[];window.SteamClient={System:{UpdateSettings:async(b)=>calls.push(["System.UpdateSettings",b]),RegisterForOnSuspendRequest:null},Settings:{SetSetting:async(b)=>calls.push(["Settings.SetSetting",b])}};</script>');
    const told = async () => {
      const calls = await steam.webContents.executeJavaScript('calls.splice(0)');
      if (!calls.length) return null;
      const f = Object.assign({}, ...calls.map(([, b]) => decode(b)));
      return { dimBattery: f[1], dimAC: f[2], sleepBattery: f[24003], sleepAC: f[24004] };
    };

    if (recover) {
      await wait(7000);
      const t = await told();
      if (recover === 'saved') check('killed mid-film: the saved times are put back at the next start', same(t, MINE) && !savedNow().dimSaved, JSON.stringify(t));
      if (recover === 'changed') check('killed mid-film, then changed in Steam: left alone, nothing saved any more', t === null && !savedNow().dimSaved, JSON.stringify(t));
      if (recover === 'old') check('an older version\'s leftover (nothing saved): nothing sent, cleared', t === null && !savedNow().dimmedOff, JSON.stringify(t));
      app.exit(0);
      return;
    }

    await wait(4500);
    const wc = BaseWindow.getAllWindows().find((w) => w.contentView).contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const play = async () => { await js("tv.jfPlay('srv-living-room', 'item-other', 'Movie', 'Arrival', false); 0"); await wait(5000); };
    const quit = async () => { await mpv(['quit']); await wait(3000); };

    // 1. Already Disabled (the owner's case): nothing changed, nothing put back, ever.
    writeVdf(NEVER);
    await play();
    check('already Disabled: playing sends Steam nothing', (await told()) === null);
    await mpv(['set_property', 'pause', true]); await wait(5500);
    await mpv(['set_property', 'pause', false]); await wait(2000);
    check('already Disabled: pausing and carrying on sends nothing', (await told()) === null);
    await quit();
    check('already Disabled: stopping sends nothing (no 300/600)', (await told()) === null && !savedNow().dimSaved);

    // 2. Your own times: off while playing, back exactly after.
    writeVdf(MINE);
    await play();
    let t = await told();
    check('your own times: all four off while playing', same(t, NEVER), JSON.stringify(t));
    check('what was there is saved before', same(savedNow().dimSaved, MINE), JSON.stringify(savedNow().dimSaved));
    writeVdf(NEVER); // (Steam saves its file)
    await quit();
    t = await told();
    check('stopping puts back exactly what was there, each one', same(t, MINE) && !savedNow().dimSaved, JSON.stringify(t));

    // 3. Steam hasn't saved the put-back yet when the next film starts (file still says never).
    await play();
    t = await told();
    check('started again before Steam saved: still turned off, and your times kept (not the "never")', same(t, NEVER) && same(savedNow().dimSaved, MINE), JSON.stringify(savedNow().dimSaved));
    await wait(1100); writeVdf(NEVER);
    // A pause long enough to lift, then carry on: back, then off again, ending exact.
    await mpv(['set_property', 'pause', true]); await wait(5500);
    t = await told();
    check('a pause puts them back', same(t, MINE), JSON.stringify(t));
    await mpv(['set_property', 'pause', false]); await wait(2500);
    t = await told();
    check('carrying on turns them off again, your times still saved', same(t, NEVER) && same(savedNow().dimSaved, MINE), JSON.stringify(savedNow().dimSaved));
    await wait(1100); writeVdf(NEVER);
    await quit();
    t = await told();
    check('and stopping ends on exactly your times', same(t, MINE), JSON.stringify(t));
    await wait(1100); writeVdf(MINE);

    // 4. Changed in Steam during the film: left as you set it.
    await play();
    await told();
    await wait(1100); writeVdf({ ...NEVER, dimAC: 600 });
    await quit();
    check('changed in Steam meanwhile: nothing put back', (await told()) === null && !savedNow().dimSaved);

    // 5. Can't be read for certain (a time missing): left alone.
    writeVdf(MINE, { skip: 'sleepAC' });
    await play();
    check('a time missing from the file: nothing changed', (await told()) === null && !savedNow().dimSaved);
    await quit();
    check('...and nothing put back', (await told()) === null);

    // 6. mpv killed: put back as when it stops.
    writeVdf(MINE);
    await wait(1100);
    await play();
    await told();
    writeVdf(NEVER);
    const pid = fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x)).find((p) => { try { return fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').includes(`tv-overlay-${process.pid}-`); } catch { return false; } });
    if (pid) process.kill(Number(pid), 'SIGKILL');
    await wait(3000);
    t = await told();
    check('mpv killed: your times put back', Boolean(pid) && same(t, MINE), `${pid ? 'killed ' + pid : 'mpv not found'} ${JSON.stringify(t)}`);
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
