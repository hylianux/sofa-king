require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// An artist's page sorts your own albums by release type (a pretend Navidrome; the artist is one
// the catalogue doesn't know, so the page is only what your server has):
//   - the release-type tags decide (a live compilation is Live), Navidrome's compilation flag too;
//   - without tags, words in the title ("Demos", "- Single", "Live at…"), else Albums;
//   - the shelves come in order: Albums, EPs, Singles, Live, Compilations, Demos, Bootlegs;
//   - an unknown artist still gets a page (it used to be an error).
const path = require('path'); const fs = require('fs'); const http = require('http');
const UD = path.join(__dirname, 'out', 'userdata-artisttypes');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, debugLog: true }));
const OUT = path.join(__dirname, 'out', 'artisttypes.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);

const ARTIST = 'Zzqx Pretend Testers';
const ALBUMS = [
  { id: 'a1', name: 'First Record', releaseTypes: ['Album'] },
  { id: 'a2', name: 'Plain Record', releaseTypes: [] },
  { id: 'e1', name: 'Small One', releaseTypes: ['EP'] },
  { id: 's1', name: 'Hit Song - Single', releaseTypes: [] },
  { id: 'l1', name: 'Tour Tapes', releaseTypes: ['album', 'live'] },
  { id: 'l2', name: 'Live Hits Collected', releaseTypes: ['compilation', 'live'] },
  { id: 'l3', name: 'Live at the Pretend Hall', releaseTypes: [] },
  { id: 'c1', name: 'Everything So Far', releaseTypes: [], isCompilation: true },
  { id: 'd1', name: 'Demos 1999', releaseTypes: [] },
  { id: 'b1', name: 'Taped Off the Radio', releaseTypes: ['bootleg'] },
].map((a) => ({ ...a, artist: ARTIST, year: 2000, songCount: 3 }));

const nd = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = new URLSearchParams(body || u.search);
    const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
    const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
    if (m === 'ping') return J({});
    if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
    if (m === 'search3') return J({ searchResult3: { artist: String(p.get('query')).toLowerCase().includes('zzqx') ? [{ id: 'ar-1', name: ARTIST }] : [], album: [], song: [] } });
    if (m === 'getArtist') return J({ artist: { id: 'ar-1', name: ARTIST, album: ALBUMS } });
    if (m === 'getAlbumList2') return J({ albumList2: { album: [] } });
    res.writeHead(404); res.end();
  });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(200); } return false; };

require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd.listen(0, '127.0.0.1', r));
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    await js(`tv.musicAddServer('http://127.0.0.1:${nd.address().port}', 'me', 'pw')`);
    await js(`tv.musicSettings().then((r) => renderMusicSettings(r.ok)); 0`);
    await js(`openArtist({ kind: 'artist', name: '${ARTIST}' }); 0`);
    const ok = await until(() => js("document.querySelectorAll('#ar-shelves [data-shelf^=\"yours-\"]').length > 0"), 40000);
    check('an artist the catalogue doesn\'t know gets a page', ok, await js("document.getElementById('ar-shelves').textContent.slice(0, 200)"));
    await wait(1500);
    const shelves = await js(`[...document.querySelectorAll('#ar-shelves [data-shelf^="yours-"]')].map((s) => ({
      id: s.dataset.shelf, title: s.querySelector('h2').textContent, names: [...s.querySelectorAll('.name')].map((n) => n.textContent) }))`);
    const of = (id) => (shelves.find((s) => s.id === `yours-${id}`) || { names: [] }).names.slice().sort().join(', ');
    const line = shelves.map((s) => `${s.title}: ${s.names.join(', ')}`).join(' | ');
    check('the shelves in order', shelves.map((s) => s.id).join(',') === 'yours-album,yours-ep,yours-single,yours-live,yours-compilation,yours-demo,yours-bootleg', line);
    check('shelf names (no "only on your servers" when that\'s all there is)', shelves[0] && shelves[0].title === 'Albums · 2', line);
    check('albums: tagged Album, and untagged', of('album') === 'First Record, Plain Record', line);
    check('EPs by tag, singles by title', of('ep') === 'Small One' && of('single') === 'Hit Song - Single', line);
    check('live: tagged live (even a compilation), and "Live at…"', of('live') === 'Live Hits Collected, Live at the Pretend Hall, Tour Tapes', line);
    check('compilations by Navidrome\'s flag', of('compilation') === 'Everything So Far', line);
    check('demos by title, bootlegs by tag', of('demo') === 'Demos 1999' && of('bootleg') === 'Taped Off the Radio', line);
    check('the first card has the highlight', await js("document.activeElement && document.activeElement.classList.contains('m-card')"));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'artisttypes.png'), img.toPNG()));
  } catch (err) {
    check('no crash', false, err.stack);
  }
  app.exit(0);
});
