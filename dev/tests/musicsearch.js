require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Music search across your servers (two pretend Navidromes that, like Jellyfin and Plex, only
// match names, so "Marigold Nirvana" as a whole finds nothing there):
//   - the words are tried split in two, and Nirvana's Marigold comes first, every copy listed
//     (each album, each server), then songs with the same name by someone else;
//   - songs that don't fit the words are left out; Nirvana is one artist card, not two;
//   - the Search screen shows "Songs on your servers" first, naming the server when there are two;
//   - a song there plays straight away (the server is asked for that song).
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const UD = path.join(__dirname, 'out', 'userdata-musicsearch');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, playback: { confirmStop: false }, debugLog: true }));
const OUT = path.join(__dirname, 'out', 'musicsearch.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

const { app, BaseWindow } = require('electron');
app.setPath('userData', UD);

const SND = path.join(UD, 'song.mp3');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=220:d=20', '-ac', '2', '-q:a', '9', SND]);
const SONGS = [
  { id: 'm1', title: 'Marigold', artist: 'Nirvana', album: 'Heart-Shaped Box', albumId: 'al-hsb' },
  { id: 'm2', title: 'Marigold', artist: 'Nirvana', album: 'With the Lights Out', albumId: 'al-wtlo' },
  { id: 'm3', title: 'Marigold', artist: 'Someone Else', album: 'Flowers', albumId: 'al-fl' },
  { id: 's1', title: 'Smells Like Teen Spirit', artist: 'Nirvana', album: 'Nevermind', albumId: 'al-nm' },
  { id: 'g1', title: 'Golden Hour', artist: 'Marigold Lane', album: 'Hours', albumId: 'al-h' },
];
const ALBUMS = [...new Map(SONGS.map((s) => [s.albumId, { id: s.albumId, name: s.album, artist: s.artist, year: 1993 }])).values()];
const ARTISTS = [{ id: 'ar-n', name: 'Nirvana' }, { id: 'ar-s', name: 'Someone Else' }, { id: 'ar-m', name: 'Marigold Lane' }];

// A pretend Navidrome whose search only matches names (the whole query inside one name).
function pretend(asked, streamed) {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      const p = new URLSearchParams(body || u.search);
      const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
      const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
      if (m === 'ping' || m === 'scrobble') return J({});
      if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
      if (m === 'getLyricsBySongId') return J({ lyricsList: { structuredLyrics: [] } });
      if (m === 'search3') {
        const q = String(p.get('query') || '').toLowerCase();
        asked.push(q);
        const has = (name) => name.toLowerCase().includes(q);
        return J({
          searchResult3: {
            artist: ARTISTS.filter((a) => has(a.name)).slice(0, Number(p.get('artistCount')) || 0),
            album: ALBUMS.filter((a) => has(a.name)).slice(0, Number(p.get('albumCount')) || 0),
            song: SONGS.filter((s) => has(s.title)).slice(0, Number(p.get('songCount')) || 0).map((s) => ({ ...s, duration: 20 })),
          },
        });
      }
      if (m === 'stream') {
        streamed.push(p.get('id'));
        const f = fs.readFileSync(SND);
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(f.length) });
        return res.end(f);
      }
      res.writeHead(404); res.end();
    });
  });
}
const asked1 = []; const streamed1 = []; const asked2 = []; const streamed2 = [];
const nd1 = pretend(asked1, streamed1); const nd2 = pretend(asked2, streamed2);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(200); } return false; };
const stopMpv = async () => { try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* already gone */ } await wait(1500); };

require(path.join(__dirname, '..', '..', 'main.js'));
app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd1.listen(0, '127.0.0.1', r));
    await new Promise((r) => nd2.listen(0, '127.0.0.1', r));
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);

    await js(`tv.musicAddServer('http://127.0.0.1:${nd1.address().port}', 'me', 'pw')`);
    const added = await js(`tv.musicAddServer('http://localhost:${nd2.address().port}', 'me', 'pw')`);
    check('two pretend servers added', added.ok && added.ok.servers.length === 2, JSON.stringify(added.ok && added.ok.servers.map((s) => s.name)));

    const r = await js("tv.musicSearchServers('Marigold Nirvana')");
    const songs = (r.ok && r.ok.songs) || [];
    const line = songs.map((x) => `${x.title}/${x.artist}/${x.album}@${x.serverName}`).join(' | ');
    check('the words were tried split in two', asked1.includes('marigold') && asked1.includes('nirvana') && asked1.includes('marigold nirvana'), asked1.join(', '));
    check('every copy of Nirvana\'s Marigold, on both servers', songs.filter((x) => x.title === 'Marigold' && x.artist === 'Nirvana').length === 4, line);
    check('Nirvana\'s come first, then the same name by someone else', songs.slice(0, 4).every((x) => x.artist === 'Nirvana') && songs.slice(4).some((x) => x.artist === 'Someone Else'), line);
    check('songs that don\'t fit are left out', !songs.some((x) => /Teen Spirit|Golden Hour/.test(x.title)), line);
    const artists = (r.ok && r.ok.artists) || [];
    check('Nirvana is one artist card', artists.filter((a) => a.name === 'Nirvana').length === 1, artists.map((a) => a.name).join(', '));

    const one = await js("tv.musicSearchServers('nirvana')");
    check('one word: the artist (their page has the rest)', ((one.ok && one.ok.artists) || []).some((a) => a.name === 'Nirvana') && !one.ok.songs.length, JSON.stringify(one.ok));

    // The Search screen, music mode.
    await js("openSearch({ music: true }); setQuery('Marigold Nirvana'); 0");
    await until(() => js("[...document.querySelectorAll('#results .results-head')].length > 0"), 30000);
    await wait(500);
    const heads = await js("[...document.querySelectorAll('#results .results-head')].map((h) => h.textContent)");
    check('Search screen: "Songs on your servers" first', heads[0] === 'Songs on your servers', heads.join(', '));
    const sub = await js("document.querySelector('#results .m-card .sub').textContent");
    check('a song names its album and server', /Nirvana · Heart-Shaped Box · \S+ on (127\.0\.0\.1|localhost)/.test(sub), sub);
    check('your songs are marked as on your servers', await js("Boolean(document.querySelector('#results .m-card .m-mine'))"));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'musicsearch-results.png'), img.toPNG()));

    // A press on the first one plays it.
    await js("document.querySelector('#results .m-card').click(); 0");
    const played = await until(() => streamed1.includes('m1') || streamed2.includes('m1'), 30000);
    check('the song plays straight away', played, `${streamed1.join(',')} / ${streamed2.join(',')}`);
    await stopMpv();
  } catch (err) {
    check('no crash', false, err.stack);
  }
  app.exit(0);
});
