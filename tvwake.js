'use strict';

// Installs and removes SOFA King's TV wake helper (tv-wake.py): a small background program that
// turns your TV on when a controller button is pressed, whether SOFA King is open or not.
//
// Everything goes in your home folder, so no admin password is needed and it works on systems whose
// own files can't be changed (SteamOS, Bazzite, Fedora Atomic…):
//   ~/.local/share/sofa-king/tv-wake.py           the helper (copied out of the app: an AppImage's
//                                                 files are only there while it runs)
//   ~/.config/sofa-king/tv-wake.json              the TV's address and key (only you can read it)
//   ~/.config/systemd/user/sofa-king-tv-wake.service   starts it when you log in (systemd's user
//                                                 services, which SteamOS's Game Mode uses too)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const UNIT = 'sofa-king-tv-wake.service';
const PYTHONS = ['/usr/bin/python3', '/bin/python3', '/usr/local/bin/python3'];

function createTvWake({ appDir, configDir, home = os.homedir(), env = process.env, log = { info() {}, warn() {} } }) {
  const dataHome = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const configHome = env.XDG_CONFIG_HOME || path.join(home, '.config');
  const script = path.join(dataHome, 'sofa-king', 'tv-wake.py');
  const settingsFile = path.join(configDir, 'tv-wake.json');
  const unitFile = path.join(configHome, 'systemd', 'user', UNIT);
  // (Tests: a pretend systemctl and Python, never the real ones.)
  const systemctlCmd = env.SOFA_SYSTEMCTL || 'systemctl';
  const python = () => env.SOFA_PYTHON || PYTHONS.find((p) => fs.existsSync(p)) || null;

  const systemctl = (...args) => {
    const r = spawnSync(systemctlCmd, ['--user', ...args], { encoding: 'utf8', timeout: 15000, env });
    return { ok: r.status === 0, out: String(r.stdout || '').trim(), err: String(r.stderr || (r.error && r.error.message) || '').trim() };
  };

  // The TV's address and key, for the helper (written whenever they change in SOFA King).
  function writeSettings(tv) {
    if (!fs.existsSync(script) && !fs.existsSync(unitFile)) return; // (not installed: nothing to keep up to date)
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    const tmp = settingsFile + '.new';
    fs.writeFileSync(tmp, JSON.stringify({ brand: tv.brand || 'sony', host: tv.host || '', psk: tv.psk || '', mac: tv.mac || '', token: tv.token || '', port: tv.port || null }), { mode: 0o600 });
    fs.renameSync(tmp, settingsFile);
    try { fs.chmodSync(settingsFile, 0o600); } catch { /* (a file system without permissions) */ }
  }

  function unitText(py) {
    return [
      '[Unit]',
      'Description=SOFA King: turn the TV on when a controller button is pressed',
      '',
      '[Service]',
      `ExecStart="${py}" -I "${script}"`, // (quoted: a home folder can have spaces)
      `Environment="SOFA_TVWAKE_CONFIG=${settingsFile}"`,
      'Restart=on-failure',
      'RestartSec=10',
      // (Small and quiet: it only waits for button presses.)
      'Nice=10',
      '',
      '[Install]',
      'WantedBy=default.target',
      '',
    ].join('\n');
  }

  // { installed, running, canInstall, why }
  function state() {
    const installed = fs.existsSync(unitFile) && fs.existsSync(script);
    const py = python();
    const sc = systemctl('--version');
    const canInstall = Boolean(py) && sc.ok;
    const why = !py ? 'no-python' : !sc.ok ? 'no-systemd' : '';
    const running = installed && systemctl('is-active', UNIT).out === 'active';
    return { installed, running, canInstall, why };
  }

  function install(tv) {
    const py = python();
    if (!py) return { error: 'no-python' };
    if (!systemctl('--version').ok) return { error: 'no-systemd' };
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.copyFileSync(path.join(appDir, 'tv-wake.py'), script);
    fs.chmodSync(script, 0o755);
    fs.mkdirSync(path.dirname(unitFile), { recursive: true });
    fs.writeFileSync(unitFile, unitText(py));
    writeSettings(tv);
    const reload = systemctl('daemon-reload');
    const start = systemctl('enable', '--now', UNIT);
    if (!reload.ok || !start.ok) {
      log.warn(`[tv-wake] couldn't start the helper: ${start.err || reload.err}`);
      return { error: 'failed', detail: start.err || reload.err };
    }
    // (Already running from before: start it again, so it runs this version.)
    systemctl('restart', UNIT);
    log.info('[tv-wake] helper installed and started');
    return { ok: true };
  }

  function remove() {
    systemctl('disable', '--now', UNIT);
    for (const f of [unitFile, script, settingsFile]) { try { fs.rmSync(f, { force: true }); } catch { /* gone */ } }
    systemctl('daemon-reload');
    log.info('[tv-wake] helper removed');
    return { ok: true };
  }

  // A new version of SOFA King with an installed helper: keep its copy of the helper up to date.
  function refresh() {
    if (!fs.existsSync(unitFile) || !fs.existsSync(script)) return false;
    const ours = fs.readFileSync(path.join(appDir, 'tv-wake.py'));
    if (fs.readFileSync(script).equals(ours)) return false;
    fs.copyFileSync(path.join(appDir, 'tv-wake.py'), script);
    systemctl('restart', UNIT);
    log.info('[tv-wake] helper updated to this version');
    return true;
  }

  return { state, install, remove, refresh, writeSettings, paths: { script, settingsFile, unitFile } };
}

module.exports = { createTvWake, UNIT };
