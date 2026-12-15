require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// The Music Library tab (pretend Navidrome): the tabs' names; albums A to Z ("The Bends" under B,
// accents ignored, numbers first), added a few at a time; A–Z down the side jumps (to the next
// letter that has something); Album artists vs Artists; Years (oldest first, the decades down the
// side, no year last); Genres (empty ones left out), a genre's albums, B back to the genres with
// it lit, B again to Home; an album opens its page. Also: Done on the typing screen sends
// without "Send it?", while cancelling still asks.
const path = require('path'); const fs = require('fs'); const http = require('http');
const UD = path.join(__dirname, 'out', 'userdata-musiclib');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, debugLog: true }));
const OUT = path.join(__dirname, 'out', 'musiclib.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);

const ALBUMS = [
  { id: 'a1', name: 'The Bends', artist: 'Radiohead', year: 1995, genre: 'Rock' },
  { id: 'a2', name: 'Nevermind', artist: 'Nirvana', year: 1991, genre: 'Grunge' },
  { id: 'a3', name: 'Abbey Road', artist: 'The Beatles', year: 1969, genre: 'Rock' },
  { id: 'a4', name: 'Ágætis byrjun', artist: 'Sigur Rós', year: 1999, genre: 'Post-rock' },
  { id: 'a5', name: '1999', artist: 'Prince', year: 1982, genre: 'Funk' },
  { id: 'a6', name: 'Zooropa', artist: 'U2', year: 1993, genre: 'Rock' },
  { id: 'a7', name: 'Untitled demos', artist: 'Nirvana', year: 0, genre: 'Grunge' },
  ...Array.from({ length: 120 }, (_, i) => ({ id: `f${i}`, name: `Filler ${String(i + 1).padStart(3, '0')}`, artist: 'Various Artists', year: 2005, genre: 'Pop' })),
];
const ALBUM_ARTISTS = ['Radiohead', 'Nirvana', 'The Beatles', 'Sigur Rós', 'Prince', 'U2', 'Various Artists'];
const ALL_ARTISTS = [...ALBUM_ARTISTS, 'Dave Grohl'];
const asked = [];
const nd = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = new URLSearchParams(body || u.search);
    const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
    const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
    asked.push(m);
    const al = (a) => ({ id: a.id, name: a.name, artist: a.artist, year: a.year || undefined, genre: a.genre, songCount: 1 });
    if (m === 'ping') return J({});
    if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
    if (m === 'getArtists') return J({ artists: { index: [{ name: 'A–Z', artist: ALBUM_ARTISTS.map((n, i) => ({ id: `r${i}`, name: n, albumCount: 1 })) }] } });
    if (m === 'search3') {
      const off = Number(p.get('artistOffset') || 0);
      return J({ searchResult3: { artist: ALL_ARTISTS.slice(off, off + Number(p.get('artistCount') || 20)).map((n, i) => ({ id: `r${i}`, name: n })), album: [], song: [] } });
    }
    if (m === 'getGenres') {
      const names = [...new Set(ALBUMS.map((a) => a.genre))];
      return J({ genres: { genre: [...names.map((g) => ({ value: g, albumCount: ALBUMS.filter((a) => a.genre === g).length, songCount: 1 })), { value: 'Empty', albumCount: 0, songCount: 0 }] } });
    }
    if (m === 'getAlbumList2') {
      let list = ALBUMS;
      if (p.get('type') === 'byGenre') list = list.filter((a) => a.genre === p.get('genre'));
      const off = Number(p.get('offset') || 0);
      return J({ albumList2: { album: list.slice(off, off + Number(p.get('size') || 10)).map(al) } });
    }
    if (m === 'getAlbum') { const a = ALBUMS.find((x) => x.id === p.get('id')) || ALBUMS[0]; return J({ album: { ...al(a), song: [{ id: 's1', title: 'Song', artist: a.artist, track: 1, duration: 60 }] } }); }
    if (m === 'getLyricsBySongId') return J({ lyricsList: { structuredLyrics: [] } });
    res.writeHead(404); res.end();
  });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(150); } return false; };
require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd.listen(0, '127.0.0.1', r));
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(400); };
    const focused = () => js("(() => { const a = document.activeElement; return a ? (a.querySelector('.name') || a).textContent.trim() : '' })()");
    const names = () => js("[...document.querySelectorAll('#ml-grid .card .name')].map((x) => x.textContent)");
    const loaded = () => until(() => js("!document.querySelector('#ml-grid .grid-note') && document.querySelectorAll('#ml-grid .card').length > 0"));
    await js(`tv.musicAddServer('http://127.0.0.1:${nd.address().port}', 'me', 'pw')`);

    const tabs = () => js("[...document.querySelectorAll('#tabs .tab')].filter((t) => !t.hidden).map((t) => t.textContent).join(', ')");
    check('Video: Home, Live TV, Genres, Library', (await tabs()) === 'Home, Live TV, Genres, Library', await tabs());
    await js("document.querySelector('#side-switch [data-side=\"music\"]').click(); 0"); await wait(400);
    check('the Music switch: its own Home and Library', (await tabs()) === 'Home, Library' && (await js('view')) === 'music', await tabs());

    // Albums, A to Z.
    await js("setView('musiclib'); 0");
    await loaded(); await wait(300);
    let n = await names();
    const order = n.slice(0, 7).join(' | ');
    check('albums A to Z: numbers first, accents and "The" ignored', /^1999 \| Abbey Road \| Ágætis byrjun \| The Bends \| Filler 001/.test(order), order);
    const heads = await js("[...document.querySelectorAll('#ml-grid .letter-head')].map((h) => h.textContent).join('')");
    check('a heading where the letter changes', heads.startsWith('#ABF'), heads);
    check('added a few at a time (not all 127 at once)', n.length < 127 && n.length >= 60, String(n.length));
    check('A to Z down the side', (await js("[...document.querySelectorAll('#ml-rail button')].map((b) => b.textContent).join('')")) === '#ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    await js("document.querySelector('#ml-rail [data-rail=\"N\"]').click(); 0"); await wait(400);
    check('N jumps to Nevermind', (await focused()) === 'Nevermind', await focused());
    await js("document.querySelector('#ml-rail [data-rail=\"V\"]').click(); 0"); await wait(400);
    check('a letter with nothing jumps to the next one that has something', (await focused()) === 'Zooropa', await focused());
    await js("document.querySelector('#ml-rail [data-rail=\"F\"]').click(); 0"); await wait(400);
    const before = (await names()).length;
    for (let i = 0; i < 14; i++) await key('Down');
    check('more come as you go down', (await names()).length > before, `${before} → ${(await names()).length}`);

    // Album artists and artists.
    await js("document.querySelector('#ml-by [data-by=\"albumartists\"]').click(); 0"); await loaded();
    n = await names();
    check('album artists (A to Z, The Beatles under B)', n.join(',') === 'The Beatles,Nirvana,Prince,Radiohead,Sigur Rós,U2,Various Artists', n.join(','));
    await js("document.querySelector('#ml-by [data-by=\"artists\"]').click(); 0"); await loaded();
    n = await names();
    check('artists: everyone, album artist or not', n.includes('Dave Grohl') && n.length === 8, n.join(','));

    // Years.
    await js("document.querySelector('#ml-by [data-by=\"years\"]').click(); 0"); await loaded();
    const years = await js("ml.items.map((x) => x.title)");
    check('years: oldest first, no year last', years[0] === 'Abbey Road' && years[1] === '1999' && years[years.length - 1] === 'Untitled demos', `${years.slice(0, 3)} … ${years[years.length - 1]}`);
    const rail = await js("[...document.querySelectorAll('#ml-rail button')].map((b) => b.textContent).join(',')");
    check('the decades down the side', rail === '1960s,1980s,1990s,2000s,?', rail);
    await js("document.querySelector('#ml-rail [data-rail=\"1990s\"]').click(); 0"); await wait(400);
    check('1990s jumps to Nevermind (1991), headed by its year', (await focused()) === 'Nevermind' && (await js("document.querySelector('#ml-grid .letter-head').textContent")) === '1991', await focused());

    // Genres.
    await js("document.querySelector('#ml-by [data-by=\"genres\"]').click(); 0"); await loaded();
    n = await names();
    check('genres A to Z, empty ones left out', n.join(',') === 'Funk,Grunge,Pop,Post-rock,Rock', n.join(','));
    await js("[...document.querySelectorAll('#ml-grid .card')].find((c) => c.textContent.includes('Rock') && !c.textContent.includes('Post')).click(); 0");
    await until(() => js("ml.genre === 'Rock' && document.querySelectorAll('#ml-grid .card').length > 0"));
    n = await names();
    check('a genre\'s albums', n.join(',') === 'Abbey Road,The Bends,Zooropa' && !(await js("document.getElementById('ml-genre').hidden")), n.join(','));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'musiclib-genre.png'), img.toPNG()));
    await key('Escape'); await wait(600);
    check('B: back to the genres, Rock lit', (await js('ml.genre')) == null && (await focused()) === 'Rock' && (await js('view')) === 'musiclib', await focused());
    check('…with the whole list showing', (await names()).join(',') === 'Funk,Grunge,Pop,Post-rock,Rock');
    await key('Escape');
    check('B again: Music\'s Home', (await js('view')) === 'music' && (await js('screen')) === 'home');

    // An album opens its page.
    await js("setView('musiclib'); 0"); await wait(400);
    await js("document.querySelector('#ml-by [data-by=\"albums\"]').click(); 0"); await wait(300); await loaded();
    const top = await js("({ tight: document.querySelector('#screen-home .top').classList.contains('tight'), fits: document.querySelector('#tabs').getBoundingClientRect().right <= document.querySelector('#screen-home .top-right').getBoundingClientRect().left, oneLine: [...document.querySelectorAll('#tabs .tab')].every((t) => t.getBoundingClientRect().height < 50) })");
    check('the top bar fits on one line', top.fits && top.oneLine, JSON.stringify(top));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'musiclib.png'), img.toPNG()));
    await js("document.querySelector('#ml-rail [data-rail=\"N\"]').click(); 0"); await wait(400);
    await js("document.activeElement.click(); 0");
    await wait(800);
    check('an album opens its page', (await js('screen')) === 'album' && (await js("document.getElementById('al-title').textContent")) === 'Nevermind');
    await key('Escape'); await wait(500);
    check('B from it: back in the Music Library', (await js('screen')) === 'home' && (await js('view')) === 'musiclib');

    // The typing screen: Done sends at once; B still asks.
    await js("window.__sent = 'none'; askFor({ label: 'Your server\\'s address', address: true }).then((v) => { window.__sent = v; }); setAsk('my-server:4533'); 0"); await wait(300);
    await js("askKeys.handle('menu'); 0"); await wait(300);
    check('Done sends without "Send it?"', (await js('window.__sent')) === 'my-server:4533' && !(await js("document.querySelector('.kb-dialog')")), String(await js('window.__sent')));
    await js("window.__sent = 'none'; askFor({ label: 'Password', secret: true }).then((v) => { window.__sent = v; }); setAsk('pw'); 0"); await wait(300);
    await js("askKeys.handle('back'); 0"); await wait(300);
    check('B on the typing screen still asks first', (await js("Boolean(document.querySelector('.kb-dialog'))")) && (await js('window.__sent')) === 'none');
    await js("askKeys.handle('ok'); 0"); await wait(300);

    const logText = fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8');
    check('the server\'s token isn\'t in the log', !/[?&]t=[0-9a-f]{32}/.test(logText));
  } catch (err) {
    check('no crash', false, err.stack);
  }
  app.exit(0);
});
