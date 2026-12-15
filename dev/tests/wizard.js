require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Nothing set up: Home welcomes you and offers the setup wizard. The wizard goes through Settings
// a section at a time (search, servers, live TV, radio, Trakt, scrobbling, recommendations, mood,
// layout, apps, Steam), each with instructions at the top and Back / Next at the bottom, then
// "All set" and back to Home with the wizard's boxes gone.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-wizard');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, trailers: { home: false, page: false } }));
const OUT = path.join(__dirname, 'out', 'wizard.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const shot = async (name) => fs.writeFileSync(path.join(__dirname, 'out', `wizard-${name}.png`), (await wc.capturePage()).toPNG());
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (k === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(500); };
    check('Home says welcome', (await js("document.getElementById('home-empty-title').textContent")) === 'Welcome to SOFA King' && !(await js("document.getElementById('home-empty').hidden")));
    check('...and its button is lit, ready for A', (await js('document.activeElement.id')) === 'home-setup' && /get set up/.test(await js("document.getElementById('home-setup').textContent")), await js('document.activeElement.id'));
    await shot('welcome');
    await key('Enter'); await wait(1200);
    const step = () => js("(() => { const i = document.querySelector('#screen-settings .wiz-intro'); const g = i && i.closest('.s-group'); return i ? { tab: settingsTab, group: g.dataset.name, eyebrow: i.querySelector('.eyebrow').textContent, focus: document.activeElement.id || document.activeElement.textContent.trim().slice(0, 30) } : null; })()");
    let s = await step();
    check('A starts the wizard on Search, in Settings → Setup', s && s.tab === 'setup' && s.group === 'Search' && /Step 1 of 12/.test(s.eyebrow), JSON.stringify(s));
    check('...with the first thing to do lit (Paste it from my phone)', s && s.focus === 's-phone', s && s.focus);
    check('the instructions say how to get the key', /API Read Access Token/.test(await js("document.querySelector('.wiz-intro').textContent")));
    await shot('step1');
    const order = [];
    for (let i = 0; i < 14; i++) {
      s = await step();
      if (!s) break;
      order.push(`${s.tab}/${s.group}`);
      if (/Done/.test(s.eyebrow)) break;
      await js("document.getElementById('wiz-next').focus(); 0");
      await key('Enter'); await wait(300);
      if (i === 7) await shot('mood');
    }
    log.push(`     ${order.join(' → ')}`);
    check('the steps in order', order.join(',') === 'setup/Search,setup/Your services,setup/Home servers,setup/TV stations,setup/Radio stations,setup/Trakt,setup/Scrobbling,setup/Music recommendations,look/Mood,look/Layout,setup/Apps,setup/Steam,setup/Setup wizard', order.join(','));
    check('Home servers comes before TV stations', order.indexOf('setup/Home servers') < order.indexOf('setup/TV stations'));
    check('Apps and Steam at the end', order.slice(-3, -1).join(',') === 'setup/Apps,setup/Steam');
    s = await step();
    check('the last step: All set, with Go to Home lit', s && /Done/.test(s.eyebrow) && /Go to Home/.test(await js('document.activeElement.textContent')), JSON.stringify(s));
    check('...without the Start button showing', await js("!document.getElementById('wiz-start').offsetParent"));
    // Back from a step goes to the one before.
    await js('wizardStep(5); 0'); await wait(300);
    await js("[...document.querySelectorAll('.wiz-nav button')].find((b) => /Back/.test(b.textContent)).focus(); 0"); await key('Enter');
    check('Back goes a step back', (await step()).group === 'Radio stations');
    // Settings search doesn't list the wizard's own buttons.
    check('Settings search leaves out Next and Back', !(await js("findSettings('next').some((h) => h.target && h.target.closest('.wiz-nav'))")));
    await js('wizardStep(12); 0'); await wait(300);
    await key('Enter'); await wait(1000);
    check('Go to Home: back on Home, the wizard\'s boxes gone', (await js('screen')) === 'home' && (await js("document.querySelectorAll('.wiz-intro, .wiz-nav').length")) === 0);
    check('the wizard\'s section has its Start button again', await js("!document.getElementById('wiz-start').hidden"));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
