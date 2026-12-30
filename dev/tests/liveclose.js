// A Jellyfin channel tuned in to again keeps playing (owner, December 30, 2026: it stopped about once a
// minute). A pretend Jellyfin that ends a copy nobody asks for any more after a while (1 s here, a
// minute there), and with it the channel's stream, as the real one does. Plain node, a few seconds.
const fs = require('fs'); const path = require('path'); const http = require('http');
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
const OUT = path.join(__dirname, 'out', 'liveclose.txt'); const results = []; fs.rmSync(OUT, { force: true });
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { createJellyfin } = require('../../jellyfin');
const calls = []; const jobs = new Map(); let users = 0; let n = 0; let slow = 0;
const close = () => { users = Math.max(0, users - 1); };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const q = u.searchParams;
  const say = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(body ? JSON.stringify(body) : ''); };
  if (/PlaybackInfo$/.test(u.pathname)) {
    const id = `ps${++n}`; users++; calls.push(`open ${id}`);
    return say(200, { PlaySessionId: id, MediaSources: [{ Id: 'm', LiveStreamId: 'live', TranscodingUrl: `/videos/x/live.m3u8?PlaySessionId=${id}` }] });
  }
  if (u.pathname === '/videos/x/live.m3u8') {
    const id = q.get('PlaySessionId');
    if (!users) return say(404);
    clearTimeout(jobs.get(id)); jobs.set(id, setTimeout(() => { jobs.delete(id); close(); }, 1000));
    return say(200, {});
  }
  if (req.method === 'DELETE' && u.pathname === '/Videos/ActiveEncodings') { await wait(slow); calls.push(`end ${q.get('playSessionId')} ${q.get('deviceId')}`); clearTimeout(jobs.get(q.get('playSessionId'))); jobs.delete(q.get('playSessionId')); return say(204); }
  if (u.pathname === '/LiveTv/LiveStreams/Close') { calls.push('close'); close(); return say(204); }
  say(404);
}).listen(5621, '127.0.0.1', async () => {
  const jf = createJellyfin({ deviceId: () => 'dev1', version: '1' });
  const server = { url: 'http://127.0.0.1:5621', token: 'secret-token', userId: 'u' };
  const plays = async (r, ms) => { let ok = 0; let bad = 0; for (let t = 0; t < ms; t += 200) { const a = await fetch(r.url); if (a.ok) ok++; else bad++; await wait(200); } return { ok, bad }; };
  try {
    const one = await jf.openLive(server, 'c'); await plays(one, 400);
    slow = 300; // (the server takes its time to end it)
    jf.closeLive(server, one.liveStreamId, one.playSessionId); // (not waited for, as when a channel stops by itself)
    const two = await jf.openLive(server, 'c');
    check('the old copy is ended, then its stream, before the channel is opened again', calls.join() === 'open ps1,end ps1 dev1,close,open ps2', calls.join());
    const seen = await plays(two, 2600);
    check('still playing once the old copy\'s time is up', seen.bad === 0 && seen.ok > 8, JSON.stringify(seen));
    await jf.closeLive(server, two.liveStreamId, two.playSessionId);
    check('nothing left running after stopping', jobs.size === 0 && users === 0);
  } catch (e) { check('ran to the end', false, e.stack); }
  process.exit(0);
});
