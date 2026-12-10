require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Scrobbling to ListenBrainz, against a pretend ListenBrainz (checking the token header) and a
// pretend Navidrome playing real (silent) songs in mpv:
//   - Settings → Music → Scrobbling: Connect ListenBrainz asks for the token (a wrong one is
//     refused and not kept; a good one connects and fills in Made for you's name);
//   - playing: "now playing" for each song, a 10-second song never sent as a listen, a 34-second
//     one sent once played past half, with its start time;
//   - the server switched off: nothing sent; sending off: nothing sent; disconnecting;
//   - the token never in the log.
const path = require('path'); const fs = require('fs'); const http = require('http');
const { execFileSync } = require('child_process');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-lbscrobble');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, layout: 'netflix', debugLog: true }));
const OUT = path.join(__dirname, 'out', 'lbscrobble.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };

const TOKEN = '0b4c7d2e-1111-4a2b-9c3d-abcdefabcdef';
const WRONG = '99999999-2222-4a2b-9c3d-abcdefabcdef';

// Two silent songs: 10 seconds (too short to count) and 34 seconds.
const SND = path.join(__dirname, 'out', 'lastfm-songs'); fs.mkdirSync(SND, { recursive: true });
for (const [n, secs] of [['short', 10], ['long', 34]]) {
  const f = path.join(SND, `${n}.mp3`);
  if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', String(secs), '-q:a', '9', f]);
}

// ---- pretend ListenBrainz (reached through fetch, as the app's calls are)
const lb = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.listenbrainz.org') return realFetch(url, opts);
  const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const auth = (opts.headers && opts.headers.Authorization) || '';
  const body = opts.body ? JSON.parse(opts.body) : null;
  lb.push({ path: u.pathname, auth, body });
  if (u.pathname === '/1/validate-token') return J(auth === `Token ${TOKEN}` ? { code: 200, valid: true, user_name: 'testlistener' } : { code: 200, valid: false, message: 'Token invalid.' });
  if (auth !== `Token ${TOKEN}`) return J({ code: 401, error: 'Invalid authorization token.' }, 401);
  if (u.pathname === '/1/submit-listens') return J({ status: 'ok' });
  return J({ payload: { playlists: [] } }); // (Made for you)
};

// ---- pretend Navidrome
const nd = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const p = new URLSearchParams(body || u.search);
    const J = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.61.2', openSubsonic: true, ...o } })); };
    const m = u.pathname.replace(/^\/rest\//, '').replace(/\.view$/, '');
    if (m === 'ping' || m === 'scrobble') return J({});
    if (m === 'getMusicFolders') return J({ musicFolders: { musicFolder: [{ id: 1, name: 'Music' }] } });
    if (m === 'getAlbum') return J({ album: { id: 'al-1', name: 'Nevermind', artist: 'Nirvana', year: 1991, song: [{ id: 'short', title: 'Intro Bit', artist: 'Nirvana', track: 1, duration: 10 }, { id: 'long', title: 'In Bloom', artist: 'Nirvana', track: 2, duration: 34 }] } });
    if (m === 'stream') {
      const f = fs.readFileSync(path.join(SND, `${p.get('id')}.mp3`));
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(f.length) });
      return res.end(f);
    }
    res.writeHead(404); res.end();
  });
});

require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await wait(300); } return false; };
const sent = (type) => lb.filter((c) => c.path === '/1/submit-listens' && c.body.listen_type === type);
const stopMpv = async () => { try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* already gone */ } await wait(1500); };

app.whenReady().then(async () => {
  try {
    await new Promise((r) => nd.listen(0, '127.0.0.1', r));
    const ND = `http://127.0.0.1:${nd.address().port}`;
    for (let i = 0; i < 80 && !(BaseWindow.getAllWindows()[0] && BaseWindow.getAllWindows()[0].contentView.children[0]); i++) await wait(250);
    await wait(2500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const st = async () => (await js('tv.musicSettings()')).ok;
    const text = (id) => js(`document.getElementById('${id}').textContent`);

    const added = await js(`tv.musicAddServer('${ND}', 'me', 'pw')`);
    const sid = added.ok.servers[0].id;

    // Settings: ListenBrainz comes first, not connected.
    await js("openSettings({ tab: 'music' }); 0"); await wait(800);
    check('not connected to start', /Not connected/.test(await text('mu-lbs-status')) && await js("!document.getElementById('mu-lbs-connect').hidden && document.getElementById('mu-lbs-on').hidden"), await text('mu-lbs-status'));
    check('ListenBrainz above Last.fm', await js("Boolean(document.getElementById('mu-lbs-connect').compareDocumentPosition(document.getElementById('mu-sc-signin')) & Node.DOCUMENT_POSITION_FOLLOWING)"));

    // A wrong token: refused, nothing kept.
    await js("document.getElementById('mu-lbs-connect').click(); 0"); await wait(600);
    check('Connect asks for the token, hidden as typed', (await js('screen')) === 'ask' && await js('ask.secret === true'), await text('ask-label'));
    await js(`setAsk(${JSON.stringify(WRONG)}); finishAsk(ask.value); 0`); await wait(1500);
    check('a wrong token is refused', /didn't accept/.test(await text('mu-lbs-note')) && !(await st()).lbUser, await text('mu-lbs-note'));

    // The right one (with stray spaces, as pasted): connected.
    await js("document.getElementById('mu-lbs-connect').click(); 0"); await wait(600);
    await js(`setAsk(${JSON.stringify(`  ${TOKEN.toUpperCase()} `)}); finishAsk(ask.value); 0`); await wait(1500);
    const s1 = await st();
    check('the right token connects', s1.lbUser === 'testlistener' && s1.lbOn === true, await text('mu-lbs-status'));
    check('the switch shows, lit, with focus', await js("!document.getElementById('mu-lbs-on').hidden && document.getElementById('mu-lbs-on').classList.contains('on') && document.activeElement.id === 'mu-lbs-on'"));
    check('Made for you gets the same name', s1.listenbrainz === 'testlistener');
    check('per-server switches show', await js("document.querySelectorAll('#mu-sc-servers .pill').length === 1"));
    check('token sent only as a header', lb.every((c) => !JSON.stringify(c.body || '').includes(TOKEN)));
    await wc.capturePage().then((img) => fs.writeFileSync(path.join(__dirname, 'out', 'lbscrobble-settings.png'), img.toPNG()));

    // Playing: the 10-second song (never counts), then the 34-second one.
    const t0 = Math.floor(Date.now() / 1000);
    await js(`tv.musicPlay('${sid}', 'al-1', 0)`);
    await until(() => sent('single').length > 0, 70000);
    await wait(1000);
    const now = sent('playing_now').map((c) => c.body.payload[0].track_metadata);
    check('now playing for both songs', now.map((m) => m.track_name).join(',') === 'Intro Bit,In Bloom' && now.every((m) => m.artist_name === 'Nirvana' && m.release_name === 'Nevermind'), now.map((m) => m.track_name).join(','));
    const single = sent('single');
    const m = single[0] && single[0].body.payload[0];
    check('only the long song sent as a listen, with its details', single.length === 1 && m.track_metadata.track_name === 'In Bloom' && Math.abs(m.track_metadata.additional_info.duration_ms - 34000) < 500 && m.track_metadata.additional_info.tracknumber === 2,
      JSON.stringify(m && m.track_metadata.additional_info));
    check('with when it started (after the first song)', m && m.listened_at - t0 >= 9, m && `${m.listened_at - t0}s in`);
    check('says it came from SOFA King', m && m.track_metadata.additional_info.submission_client === 'SOFA King');
    await stopMpv();

    // The server switched off: nothing sent.
    await js(`document.querySelector('#mu-sc-servers [data-server="${sid}"]').click(); 0`); await wait(500);
    let n = lb.length;
    await js(`tv.musicPlay('${sid}', 'al-1', 0)`); await wait(5000);
    check('server switched off: nothing sent', lb.length === n, `${lb.length - n} sent`);
    await stopMpv();
    await js(`tv.lastfmServer('${sid}', true)`);

    // Sending off: nothing sent.
    await js("openSettings({ tab: 'music' }); 0"); await wait(500);
    await js("document.getElementById('mu-lbs-on').click(); 0"); await wait(500);
    check('switched off', (await st()).lbOn === false && /sending off/.test(await text('mu-lbs-status')), await text('mu-lbs-status'));
    n = lb.length;
    await js(`tv.musicPlay('${sid}', 'al-1', 0)`); await wait(5000);
    check('sending off: nothing sent', lb.length === n, `${lb.length - n} sent`);
    await stopMpv();

    // Disconnecting.
    await js("openSettings({ tab: 'music' }); 0"); await wait(500);
    await js("document.getElementById('mu-lbs-disconnect').click(); 0"); await wait(500);
    const conf = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8'));
    check('disconnected: token forgotten', !(await st()).lbUser && !conf.music.lbScrobble.token && /Not connected/.test(await text('mu-lbs-status')));

    const log = fs.readFileSync(path.join(UD, 'logs', 'sofa-king.log'), 'utf8');
    check('the token never in the log', !log.toLowerCase().includes(TOKEN));
    check('the log says what happened', /\[listenbrainz\] connected/.test(log) && /\[listenbrainz\] \/submit-listens -> 200/.test(log));
  } catch (err) { check('no error', false, err.stack); }
  try { execFileSync('pkill', ['-f', '[t]v-overlay-input.conf']); } catch { /* none */ }
  app.exit(0);
});
