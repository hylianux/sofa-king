require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// How SOFA King names itself to websites (owner, December 31, 2026: Paramount+'s sign-in page said
// "403 Forbidden"): as Chrome does, with the short version number, and no Electron or SOFA King, in
// what's sent and in what the page reads. Pretend website.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow, session, webContents } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-browsername');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'browsername.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ live: { iptvOrgAsked: true }, trailers: { home: false, page: false } }));
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    let sent = '';
    session.fromPartition('persist:tv').protocol.handle('https', (req) => { sent = sent || req.headers.get('user-agent') || ''; return new Response('<!doctype html><title>x</title><body>x', { headers: { 'content-type': 'text/html' } }); });
    await wait(5000);
    await BaseWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript("tv.open('paramount', ''); 0"); await wait(2500);
    const page = webContents.getAllWebContents().find((w) => /paramountplus/.test(w.getURL()));
    const read = await page.executeJavaScript('navigator.userAgent');
    const want = new RegExp(`^Mozilla/5\\.0 \\(X11; Linux x86_64\\) AppleWebKit/537\\.36 \\(KHTML, like Gecko\\) Chrome/${process.versions.chrome.split('.')[0]}\\.0\\.0\\.0 Safari/537\\.36$`);
    check('what the page reads', want.test(read), read);
    check('what is sent', want.test(sent || session.fromPartition('persist:tv').getUserAgent()), sent || 'not in the pretend request; the session says ' + session.fromPartition('persist:tv').getUserAgent());
  } catch (err) { check('no error', false, err.stack); }
  app.exit(0);
});
