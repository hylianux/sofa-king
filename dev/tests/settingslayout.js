require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Settings as rearranged (December 15, 2026): the tabs (Setup, Interface, Playback, Apps,
// Controller, Advanced), each menu with its headings, every section placed, old tab names still
// opening the right place, Up from the top of a section reaching the tabs, the Game Mode wording.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-settingslayout');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'settingslayout.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
const warnings = [];
app.on('web-contents-created', (e, wc) => wc.on('console-message', (ev) => { const m = ev.message || ''; if (/\[settings\]/.test(m)) warnings.push(m); }));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(4500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k, n = 1) => { for (let i = 0; i < n; i++) { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(300); } };
    await js('openSettings(); 0'); await wait(1200);
    const tabs = await js("[...document.querySelectorAll('#screen-settings .s-tabs .tab')].map((t) => t.textContent)");
    check('tabs: Search, Setup, Interface, Playback, Apps, Controller, Advanced', JSON.stringify(tabs) === JSON.stringify(['Search', 'Setup', 'Interface', 'Playback', 'Apps', 'Controller', 'Advanced']), JSON.stringify(tabs));
    const rail = (t) => js(`[...document.querySelectorAll('#screen-settings .s-panel[data-tab="${t}"] .s-rail > *')].map((x) => (x.matches('.rail-label') ? '# ' : '') + x.textContent)`);
    const out = {};
    for (const t of ['setup', 'look', 'playback', 'apps', 'controller', 'advanced']) { out[t] = await rail(t); log.push(`     ${t}: ${out[t].join(' | ')}`); }
    check('Setup starts with Updates, then the wizard', out.setup[0] === 'Updates' && out.setup[1] === 'Setup wizard');
    check('Setup: Search, Tracking (Trakt, Scrobbling, recommendations), Servers (Home servers, TV, Radio), Apps, Steam, Parental controls',
      ['Search', '# Tracking', 'Trakt', 'Scrobbling', 'Music recommendations', '# Servers', 'Home servers', 'TV stations', 'Radio stations', 'Apps', 'Steam', 'Parental controls'].every((x) => out.setup.includes(x)));
    check('Home servers holds Jellyfin, Plex and Subsonic', await js("(() => { const g = [...document.querySelectorAll('.s-group')].find((x) => x.dataset.name === 'Home servers'); return Boolean(g && g.contains(document.getElementById('jf-add')) && g.contains(document.getElementById('plex-signin')) && g.contains(document.getElementById('mu-add')) && g.contains(document.getElementById('mu-folders'))); })()"));
    check('Search holds TMDB and Watchmode', await js("(() => { const g = [...document.querySelectorAll('.s-group')].find((x) => x.dataset.name === 'Search'); return Boolean(g && g.contains(document.getElementById('s-phone')) && g.contains(document.getElementById('wm-setup'))); })()"));
    check('Interface starts with Screen, then Layout and Mood', out.look[0] === 'Screen' && out.look[1] === 'Layout' && out.look.includes('# Advanced theming'));
    check('Playback: Video (Playing, Skipping, Still watching?, Default display) and Music (Pictures, Music services, Artist pages)',
      JSON.stringify(out.playback) === JSON.stringify(['# Video', 'Playing', 'Skipping', 'Still watching?', 'Default display', '# Music', 'Pictures', 'Music services', 'Artist pages']), out.playback.join('|'));
    check('Apps: YouTube', JSON.stringify(out.apps) === JSON.stringify(['# YouTube', 'Where it opens', 'Extras', 'SponsorBlock']));
    check('Advanced: Game Mode parts and Developer', JSON.stringify(out.advanced) === JSON.stringify(['# Steam\'s Game Mode', 'Staying awake', 'Dimming fixes', 'Sharper websites', '# Developer', 'Debug logging', 'Get the log', 'Test as a new user']), out.advanced.join('|'));
    check('every section placed (none left over)', warnings.length === 0, warnings.join(' / '));
    check('Default display text covers other apps', /other app/.test(await js("document.getElementById('mpv-screen').closest('.s-group').textContent")));
    // Old tab names still land in the right place.
    await js("openSettings({ tab: 'music' }); 0"); await wait(600);
    check('old tab "music" opens Playback', (await js('settingsTab')) === 'playback');
    await js("openSettings({ focus: 'dev-debug' }); 0"); await wait(600);
    check('a Developer option opens Advanced', (await js('settingsTab')) === 'advanced' && (await js('document.activeElement.id')) === 'dev-debug');
    // Up from the top of a section: the tabs.
    await js("setSettingsTab('advanced'); 0"); await wait(400);
    await key('Right'); await key('Up', 3);
    check('Up from the top of an Advanced section reaches the tabs', await js("Boolean(document.activeElement.closest('.s-tabs'))"), await js('document.activeElement.textContent'));
    check('Game Mode wording', !/only do anything there/.test(await js('document.body.innerHTML')));
    // Settings → Search, typed on a keyboard.
    await js("setSettingsTab('find'); 0"); await wait(400);
    check('the Search tab opens on its box', (await js('document.activeElement.id')) === 'sf-type');
    for (const ch of 'trailers') { wc.sendInputEvent({ type: 'char', keyCode: ch }); wc.sendInputEvent({ type: 'keyDown', keyCode: ch }); wc.sendInputEvent({ type: 'keyUp', keyCode: ch }); await wait(60); }
    await wait(400);
    const hits = await js("[...document.querySelectorAll('#sf-results .sf-result')].map((b) => b.textContent)");
    log.push(`     trailers: ${hits.slice(0, 6).join(' | ')}`);
    check('typing "trailers" finds Trailers on Home, under Interface → Screen', hits.some((h) => /Trailers on Home.*Interface → Screen/.test(h)), hits.length + ' found');
    await js("[...document.querySelectorAll('#sf-results .sf-result')].find((b) => /Trailers on Home/.test(b.textContent)).focus(); 0");
    await key('Enter'); await wait(500);
    check('A goes straight to it', (await js('settingsTab')) === 'look' && (await js('document.activeElement.id')) === 's-tr-home');
    await js("settingsFind.query = 'plex sign'; renderSettingsFind(); 0");
    check('"plex sign" finds Sign in to Plex under Setup → Home servers', /Sign in to Plex.*Setup → Home servers/.test(await js("document.querySelector('#sf-results .sf-result')?.textContent || ''")));
    await js("settingsFind.query = 'zzqx'; renderSettingsFind(); 0");
    check('nothing found says so', /Nothing in Settings matches/.test(await js("document.getElementById('sf-note').textContent")));
    await js("setSettingsTab('setup'); 0");
    fs.writeFileSync(path.join(__dirname, 'out', 'settingslayout-setup.png'), (await (async () => { await js("setSettingsTab('setup'); 0"); await wait(500); return wc.capturePage(); })()).toPNG());
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
