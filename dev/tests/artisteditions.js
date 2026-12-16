require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// An artist's page puts your extra editions of an album (remasters, anniversary editions, other
// pressings) on their own "Other editions on your servers" shelf: one card per album elsewhere
// (the catalogue's, marked as yours, or your main copy), the same edition on a second server left
// out. Checked with the catalogue answering (a stand-in artist) and without it (your servers only).
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, ipcMain } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-artisteditions');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true } }));
const OUT = path.join(__dirname, 'out', 'artisteditions.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(String(url)) ? realFetch(url, opts) : Promise.reject(new TypeError('fetch failed')));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const norm = (t) => require('../../music').norm(t);
const mine = (serverId, itemId, title, year, extra = {}) => ({ kind: 'album', serverId, serverName: serverId === 's1' ? 'Navidrome on nas' : 'Plex', itemId, title, artist: 'Nirvana', artists: [], year: String(year), cover: '', releaseTypes: [], songs: 14, version: '', norm: norm(title), credited: false, ...extra });
const LIBRARY = [
  mine('s1', 'mtv', 'MTV Unplugged in New York', 1994),
  mine('s2', 'mtv-b', 'MTV Unplugged in New York', 1994), // the same edition on another server
  mine('s1', 'mtv-25', 'MTV Unplugged in New York (25th Anniversary)', 2019, { songs: 19 }),
  mine('s1', 'mtv-jp', 'MTV Unplugged in New York (Japan, MVCG-163)', 1994),
  mine('s1', 'nm', 'Nevermind', 1991),
  mine('s1', 'nm-dx', 'Nevermind (Deluxe Edition)', 2011, { songs: 40 }),
  mine('s1', 'bl', 'Bleach', 1989), // only on your servers (not in the stand-in catalogue)
  mine('s1', 'bl-r', 'Bleach', 2009, { version: 'Remastered' }),
];
let catalogue = true;
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    ipcMain.removeHandler('music:artist');
    ipcMain.handle('music:artist', () => ({ ok: catalogue
      ? { name: 'Nirvana', about: '', picture: '', mbid: null, library: LIBRARY.map((x) => ({ ...x })),
        shelves: [{ id: 'album', title: 'Albums', items: [
          { kind: 'album', title: 'MTV Unplugged in New York', artist: 'Nirvana', year: '1994', mbid: 'rg-mtv', type: 'Album' },
          { kind: 'album', title: 'Nevermind', artist: 'Nirvana', year: '1991', mbid: 'rg-nm', type: 'Album' }] }] }
      : { name: 'Nirvana', about: '', picture: '', mbid: null, offline: true, shelves: [], library: LIBRARY.map((x) => ({ ...x })) } }));
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const page = () => js(`[...document.querySelectorAll('#ar-shelves .m-shelf')].map((s) => ({ title: s.querySelector('h2').textContent,
      cards: [...s.querySelectorAll('.card')].map((c) => c.querySelector('.name').textContent + (c.querySelector('.m-mine') ? ' ●' : '') + ' (' + c.querySelector('.sub').textContent + ')') }))`);
    const open = async () => { await js(`openArtist({ name: 'Nirvana' }); 0`); await wait(2500); return page(); };
    const shelfOf = (p, re) => p.find((s) => re.test(s.title)) || { title: '(none)', cards: [] };

    let p = await open();
    fs.writeFileSync(path.join(__dirname, 'out', 'artisteditions.txt.json'), JSON.stringify(p, null, 1));
    let albums = shelfOf(p, /^Albums/);
    let eds = shelfOf(p, /^Other editions on your servers/);
    check('catalogue: its albums once each, marked as yours', albums.cards.length === 2 && albums.cards.every((c) => c.includes('●')), JSON.stringify(albums.cards));
    check('only-yours: Bleach once', JSON.stringify(shelfOf(p, /Only on your servers/).cards).split('Bleach').length === 2, JSON.stringify(shelfOf(p, /Only on your servers/)));
    check('Other editions shelf: the four extra editions', eds.cards.length === 4 && /· 4$/.test(eds.title), `${eds.title}: ${JSON.stringify(eds.cards)}`);
    check('they are the anniversary, Japanese, deluxe and remastered ones', ['25th Anniversary', 'Japan, MVCG-163', 'Deluxe Edition'].every((w) => eds.cards.some((c) => c.includes(w))) && eds.cards.some((c) => /^Bleach .*2009/.test(c)), JSON.stringify(eds.cards));
    check('the same edition on a second server isn\'t another edition', !eds.cards.some((c) => /^MTV Unplugged in New York \(/.test(c) === false && c.startsWith('MTV')), JSON.stringify(eds.cards));
    check('Other editions comes last', p[p.length - 1].title.startsWith('Other editions'), p.map((s) => s.title).join(' / '));
    await js(`[...document.querySelectorAll('#ar-shelves .m-shelf')].pop().scrollIntoView(); 0`); await wait(400);
    fs.writeFileSync(path.join(__dirname, 'out', 'artisteditions.png'), (await wc.capturePage()).toPNG());

    catalogue = false;
    p = await open();
    albums = shelfOf(p, /^Albums/);
    eds = shelfOf(p, /^Other editions/);
    const live = shelfOf(p, /^Live/); // ("Unplugged" in the title: a live album)
    const plain = [...albums.cards, ...live.cards];
    check('no catalogue: one card per album (the originals)', plain.length === 3 && ['MTV Unplugged in New York (', 'Nevermind (', 'Bleach ('].every((w) => plain.some((c) => c.startsWith(w))), JSON.stringify(plain));
    check('no catalogue: the other editions on their shelf', eds.cards.length === 4, JSON.stringify(eds.cards));

    // A card there opens that edition's page.
    await js(`[...document.querySelectorAll('#ar-shelves [data-shelf="yours-editions"] .card')].find((c) => /25th/.test(c.textContent)).click(); 0`);
    await wait(800);
    check('a card opens that edition\'s page', await js(`screen === 'album' && musicState.albumItem.itemId === 'mtv-25'`));
  } catch (e) {
    check('test ran', false, String(e && e.stack || e));
  }
  app.exit(0);
});
