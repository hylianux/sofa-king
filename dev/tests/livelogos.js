require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Channel logos in the Live list (owner, December 28, 2026: Jellyfin's never showed). 300 channels
// from a pretend Jellyfin, each with a logo: the first ones have theirs, the ones further down get
// theirs as you reach them, and they're all still there after the list is redrawn further down.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-livelogos');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'livelogos.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  trailers: { home: false, page: false }, live: { iptvOrgAsked: true, lists: [] },
}));
const PNG = fs.readFileSync(path.join(__dirname, '..', '..', 'build', 'steam', 'icon-256.png'));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.pathname === '/LiveTv/Channels') return J({ Items: Array.from({ length: 300 }, (_, i) => ({ Id: `ch-${i + 1}`, Name: `Station ${i + 1}`, ChannelNumber: String(i + 1), ImageTags: { Primary: 'x' } })) });
  if (/^\/Items\/ch-\d+\/Images\/Primary$/.test(u.pathname)) return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  return u.hostname === 'localhost' ? realFetch(url, opts) : J({ results: [] });
};
require('./mockjf').start();
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 80 && !BaseWindow.getAllWindows()[0]; i++) await wait(250);
    await wait(3000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    await js("setView('live'); 0");
    for (let i = 0; i < 60 && (await js('liveRowCount()')) < 300; i++) await wait(250);
    check('all 300 channels are listed', (await js('liveRowCount()')) === 300);
    // The rows on screen, and how many of them show their logo.
    const seen = () => js("(() => { const b = $('live-list').getBoundingClientRect(); const on = [...document.querySelectorAll('.live-row')].filter((r) => { const q = r.getBoundingClientRect(); return q.bottom > b.top && q.top < b.bottom; }); return { from: on[0]?.querySelector('.num').textContent, rows: on.length, logos: on.filter((r) => r.querySelector('.logo img')?.naturalWidth).length }; })()");
    const good = async (name) => { await wait(1200); const s = await seen(); check(name, s.rows > 3 && s.logos === s.rows, JSON.stringify(s)); };
    const goTo = (i) => js(`document.querySelectorAll('.live-row .live-ch')[${i}].focus(); 0`);
    await good('the first channels have their logos');
    fs.writeFileSync(path.join(__dirname, 'out', 'livelogos.png'), (await wc.capturePage()).toPNG());
    await goTo(150); await good('…and the ones in the middle');
    await goTo(299); await good('…and the last ones');
    // Redrawn while you're well down the list (as when the guide is refreshed), then back up.
    await goTo(220); await wait(500);
    await js("live.sig = ''; live.sigParts = []; renderLive(live.state, { keep: true }); 0");
    await good('redrawn further down: the channels there keep their logos');
    await goTo(100); await good('…and so do the ones above');
    await goTo(0); await good('…up to the first');
  } catch (err) { check('no errors', false, err.stack); }
  app.exit(0);
});
