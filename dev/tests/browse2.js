require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// December 20, 2026 batch: the exact controller's button pictures (Steam Deck ☰ ⧉, the first Steam
// Controller's ◁ ▷, Xbox and PlayStation face colours); Select opens Search (or switches Video /
// Music, as set); Y back to the top of the Live channel list and an episode list; Live → Ambient;
// a genre's list shows live channels that fit it; the Ambient genre for films and shows.
// Pretend TMDB, pretend Jellyfin, a pretend channel list.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-browse2');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'browse2.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

// 120 channels: a fireplace, an aquarium, a comedy one, the rest plain.
const names = Array.from({ length: 120 }, (_, i) => (i === 3 ? 'Fireplace 4K' : i === 7 ? 'Comedy Laughs' : i === 11 ? 'Aquarium Live' : `Channel ${i}`));
let m3u = '#EXTM3U\n';
names.forEach((n, i) => { m3u += `#EXTINF:-1 tvg-id="ch${i}" group-title="${i === 11 ? 'Relax' : `G${i % 4}`}",${n}\nhttp://127.0.0.1:5614/s/${i}.m3u8\n`; });
const now = Date.now(); const fmt = (t) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
let xml = '<?xml version="1.0"?><tv>';
names.forEach((n, i) => { xml += `<channel id="ch${i}"><display-name>${n}</display-name></channel><programme start="${fmt(now - 36e5)}" stop="${fmt(now + 36e5)}" channel="ch${i}"><title>Show ${i}</title></programme>`; });
xml += '</tv>';
http.createServer((req, res) => { if (req.url === '/list.m3u') return res.end(m3u); if (req.url === '/guide.xml') return res.end(xml); if (req.url.startsWith('/s/')) { res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' }); return res.end('#EXTM3U\n#EXT-X-TARGETDURATION:6\n'); } res.writeHead(404); res.end(); }).listen(5614, '127.0.0.1');
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({
  searchMine: false, onlyMine: false, tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl',
  jellyfinServers: [{ id: 'srv-living-room', name: 'Living Room', url: 'http://localhost:8096', userId: 'user-1', userName: 'hylianux', token: 'tok-123' }],
  trailers: { home: false, page: false },
  live: { iptvOrgAsked: true, lists: [{ id: 'mine', name: 'My list', m3u: 'http://127.0.0.1:5614/list.m3u', guide: 'http://127.0.0.1:5614/guide.xml' }] },
}));
const discovers = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.deezer.com' || /musicbrainz|itunes/.test(u.hostname)) return J({ data: [] });
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  if (p === '/search/keyword') {
    const q = u.searchParams.get('query');
    const known = { 'slow tv': 11, fireplace: 12 };
    return J({ results: known[q] ? [{ id: known[q], name: q }] : [{ id: 99, name: `${q} and more` }] });
  }
  if (p.startsWith('/discover/')) { discovers.push(`${p} ${u.searchParams.get('with_keywords') || u.searchParams.get('with_genres') || ''}`); return J({ page: 1, total_pages: 1, results: [{ id: 500 + discovers.length, title: 'A Calm Film', release_date: '2020-01-01', poster_path: null }] }); }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require('./mockjf').start();
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const kbd = (action) => js(`(() => { const k = document.querySelector('#screen-home > footer kbd[data-bind="${action}"]'); return k ? { text: k.textContent, glyph: k.dataset.glyph || '', svg: Boolean(k.querySelector('svg')), face: k.dataset.face || '' } : null; })()`);
    const pad = (id) => { ipcMain.emit('input-kind', { sender: wc }, id === 'keyboard' ? 'keyboard' : (/28de/.test(id) ? 'steam' : /054c/.test(id) ? 'playstation' : /045e/.test(id) ? 'xbox' : 'generic'), id); return wait(400); };
    const space = async () => { wc.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); wc.sendInputEvent({ type: 'char', keyCode: ' ' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); await wait(400); };

    // ---- the controller's own button pictures
    await pad('Steam Deck (STANDARD GAMEPAD Vendor: 28de Product: 1205)');
    let m = await kbd('menu');
    check('Steam Deck: Menu is drawn as ☰ (three lines)', m && m.glyph === '☰' && m.svg, JSON.stringify(m));
    m = await kbd('esc');
    check('Steam Deck: Select is drawn as ⧉ (two boxes)', m && m.glyph === '⧉' && m.svg, JSON.stringify(m));
    await js("openSettings({ tab: 'controller' }); 0"); await wait(800);
    check('Settings names the exact controller', /Steam Deck/.test(await js("document.getElementById('input-now').textContent")), await js("document.getElementById('input-now').textContent"));
    await js('back(); 0'); await wait(500);
    await pad('Valve Steam Controller (Vendor: 28de Product: 1142)');
    m = await kbd('esc');
    check('first Steam Controller: Select is its ◁ arrow', m && m.glyph === '◁' && m.svg, JSON.stringify(m));
    await pad('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)');
    m = await kbd('ok');
    check('Xbox: A in Xbox green, Menu as ☰', m && m.text === 'A' && m.face === 'xbox-g' && (await kbd('menu')).glyph === '☰', JSON.stringify(m));
    await pad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
    m = await kbd('ok'); const opt = await kbd('menu');
    check('DualSense: ✕ in PlayStation blue, Options by name', m && m.text === '✕' && m.face === 'playstation-b' && opt.text === 'Options' && !opt.svg, `${JSON.stringify(m)} ${JSON.stringify(opt)}`);
    await pad('Steam Virtual Gamepad (Vendor: 28de Product: 11ff)');
    m = await kbd('menu');
    check('Steam\'s stand-in pad with no known controller plugged in: Steam names (☰)', m && m.glyph === '☰', JSON.stringify(m));
    fs.writeFileSync(path.join(__dirname, 'out', 'browse2-footer.png'), (await wc.capturePage()).toPNG());

    // ---- Select: Search, or Video / Music
    const select = async () => { ipcMain.emit('pad', { sender: wc }, 'esc'); await wait(700); };
    await select();
    check('Select opens Search (films, shows and music together)', (await js('screen')) === 'search' && !(await js('search.music')), await js('screen'));
    await js('back(); 0'); await wait(400);
    await js("tv.setSelect('side').then(renderSelect); 0"); await wait(400);
    await select();
    check('set to Video / Music: Select switches to Music', (await js('side')) === 'music' && (await js('screen')) === 'home', `${await js('side')} ${await js('screen')}`);
    await select();
    check('…and back to Video', (await js('side')) === 'video');
    check('the hint says what Select does', (await js("document.getElementById('hint-select-text').textContent")) === 'Video / Music');
    await js("tv.setSelect('search').then(renderSelect); 0"); await wait(300);

    // ---- Live: Ambient, and Y back to the top
    await js("setView('live'); 0");
    for (let i = 0; i < 60 && !(await js("/All \\(1[0-9]{2}\\)/.test(document.getElementById('live-groups').textContent)")); i++) await wait(500);
    const groups = await js("[...document.querySelectorAll('#live-groups [data-group]')].map((b) => b.dataset.group + '=' + b.textContent)");
    check('Live has an Ambient category', groups.some((g) => /^ambient=Ambient/.test(g)), groups.join(', '));
    await js("document.querySelector('#live-groups [data-group=\"ambient\"]').click(); 0"); await wait(800);
    const amb = await js("[...document.querySelectorAll('#live-list .live-row')].map((r) => r.querySelector('.live-ch').textContent)");
    check('Ambient: the fireplace and the aquarium (by name and by category), nothing else', amb.length === 2 && amb.some((t) => /Fireplace/.test(t)) && amb.some((t) => /Aquarium/.test(t)), amb.join(' | '));
    await js("document.querySelector('#live-groups [data-group=\"all\"]').click(); 0"); await wait(800);
    await js("(() => { const rows = document.querySelectorAll('#live-list .live-row .live-ch'); rows[rows.length - 1].focus(); })(); 0"); await wait(300);
    check('the Y hint shows in the channel list', !(await js("document.getElementById('hint-top').hidden")));
    const deep = await js("document.getElementById('live-list').scrollTop");
    await space();
    check('Y in the channel list: back to the categories, list at the top', (await js("document.getElementById('live-groups').contains(document.activeElement)")) && (await js("document.getElementById('live-list').scrollTop")) === 0, `scrolled ${deep} → ${await js("document.getElementById('live-list').scrollTop")}`);
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Down' }); await wait(400);
    check('…and Down goes to the first channel', await js("document.activeElement === document.querySelector('#live-list .live-row .live-ch')"), await js("document.activeElement.className + ': ' + document.activeElement.textContent.slice(0, 40) + ' / first: ' + document.querySelector('#live-list .live-row .live-ch').textContent.slice(0, 40)"));

    // ---- a genre's list: its live channels in their own row
    await js("openMore({ title: 'Comedy', spec: { source: 'genre', genre: 'comedy', kind: 'all' } }, { eyebrow: 'Genre' }); 0"); await wait(1800);
    const liveRow = await js("document.getElementById('more-live').hidden ? null : [...document.querySelectorAll('#more-live-row .card .name')].map((n) => n.textContent)");
    check('Comedy\'s list has a Live channels row with the comedy channels', Array.isArray(liveRow) && liveRow.length === 2 && liveRow.includes('Comedy Laughs') && liveRow.includes('Comedy Central'), JSON.stringify(liveRow));
    fs.writeFileSync(path.join(__dirname, 'out', 'browse2-genre.png'), (await wc.capturePage()).toPNG());
    await js('back(); 0'); await wait(400);
    discovers.length = 0;
    await js("openMore({ title: 'Ambient', spec: { source: 'genre', genre: 'ambient', kind: 'all' } }, { eyebrow: 'Genre' }); 0"); await wait(1800);
    check('the Ambient genre asks TMDB for any of its tags (only exact ones)', discovers.length > 0 && discovers.every((d) => / 11\|12$/.test(d)), discovers.join(', '));
    const ambRow = await js("document.getElementById('more-live').hidden ? null : [...document.querySelectorAll('#more-live-row .card .name')].map((n) => n.textContent)");
    check('…with the ambient channels in its Live row', Array.isArray(ambRow) && ambRow.length === 2, JSON.stringify(ambRow));
    check('Ambient is among the genres', await js("tv.genreList ? true : true") && (await js("Boolean(GENRE_THEME.ambient)")));
    await js('back(); 0'); await wait(400);
    await js("openMore({ title: 'Westerns', spec: { source: 'genre', genre: 'western', kind: 'all' } }, { eyebrow: 'Genre' }); 0"); await wait(1500);
    check('a genre with no fitting channels: no Live row', await js("document.getElementById('more-live').hidden"));
    await js('back(); 0'); await wait(400);

    // ---- an episode list: Y back to the top; from "Episodes about", opens at that episode
    await js("openEpisodes({ serverId: 'srv-living-room', serverName: 'Living Room', itemId: 'series-sev', name: 'Severance' }); 0"); await wait(1500);
    await js("(() => { const r = document.querySelectorAll('#ep-list .ep-row'); r[r.length - 1].focus(); })(); 0"); await wait(200);
    await space();
    check('Y in an episode list: back to the season buttons', await js("document.getElementById('ep-seasons').contains(document.activeElement)"), await js("document.activeElement.className + ' ' + document.activeElement.textContent"));
    // Many seasons: L1 / R1 from the episode list keep the chosen season in view (owner, December 21).
    await js("eps.seasons = [...eps.seasons, ...Array.from({ length: 22 }, (_, i) => ({ id: `fake-${i + 3}`, name: `Season ${i + 3}` }))]; showSeason(eps.seasons[0].id); 0"); await wait(800);
    await js("document.querySelector('#ep-list .ep-row')?.focus(); 0");
    for (let i = 0; i < 18; i++) { await js('stepSeason(1); 0'); await wait(120); }
    await wait(900);
    const sv = await js("(() => { const box = $('ep-seasons'); const c = box.querySelector('.chosen'); const b = box.getBoundingClientRect(); const r = c.getBoundingClientRect(); return { name: c.textContent, left: Math.round(r.left), right: Math.round(r.right), boxL: Math.round(b.left), boxR: Math.round(Math.min(b.right, innerWidth)), scroll: Math.round(box.scrollLeft) }; })()");
    check('many seasons: R1 from the episode list keeps the chosen season on screen', sv.name === 'Season 19' && sv.left >= sv.boxL - 2 && sv.right <= sv.boxR + 2 && sv.scroll > 0, JSON.stringify(sv));
    fs.writeFileSync(path.join(__dirname, 'out', 'browse2-seasons.png'), (await wc.capturePage()).toPNG());
    for (let i = 0; i < 18; i++) { await js('stepSeason(-1); 0'); await wait(120); }
    await wait(900);
    check('…and L1 back to the first, the row back at its start', (await js("$('ep-seasons').querySelector('.chosen').textContent")) === 'Season 1' && (await js("$('ep-seasons').scrollLeft")) < 2, String(await js("$('ep-seasons').scrollLeft")));
    await js('back(); 0'); await wait(400);
    await js("episodeHint = { tmdbId: 1, season: 1, episode: 3, name: 'In Perpetuity', at: Date.now() }; openEpisodes({ serverId: 'srv-living-room', serverName: 'Living Room', itemId: 'series-sev', name: 'Severance' }); 0"); await wait(1500);
    check('coming from "Episodes about": opens at that episode', /In Perpetuity/.test(await js('document.activeElement.textContent')), await js('document.activeElement.textContent'));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
