// Jellyfin: the saved index and servers that don't answer (owner, December 25, 2026: "lately it
// seems to be very slow when pulling in data from my jellyfin server … Didn't this thing keep …
// a local index"; their log: a second server, jellyfin.nicknero.org, never answered, and every
// search, Continue watching and Next up waited 8 s on it). Plain node, pretend servers:
//   node dev/tests/jfindex.js
const path = require('path'); const fs = require('fs'); const http = require('http'); const net = require('net');
const { createJellyfin } = require(path.join(__dirname, '..', '..', 'jellyfin.js'));
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
const OUT = path.join(__dirname, 'out', 'jfindex.txt'); const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, results.join('\n') + '\n'); };
const INDEX = path.join(__dirname, 'out', 'jfindex-index.json');
fs.rmSync(INDEX, { force: true });
const lines = [];
const log = { debug() {}, info: (...a) => lines.push(a.join(' ')) };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // A server with two films (one known to TMDB as 5825).
  let asks = 0;
  const good = http.createServer((req, res) => {
    asks += 1;
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/System/Info/Public')) return res.end(JSON.stringify({ Id: 'srv' }));
    res.end(JSON.stringify({ Items: [{ Id: 'a1', Type: 'Movie', Name: 'Christmas Vacation', ProviderIds: { Tmdb: '5825' } }, { Id: 'a2', Type: 'Series', Name: 'A Show', ProviderIds: { Tmdb: '77' } }] }));
  });
  await new Promise((r) => good.listen(18311, '127.0.0.1', r));
  const server = { id: 'good', url: 'http://127.0.0.1:18311', token: 't', userId: 'u' };
  const jf1 = createJellyfin({ deviceId: () => 'd', version: '1', log, indexFile: INDEX });
  check('the index finds a title by its TMDB id', await jf1.hasTmdb(server, 'movie', 5825) && await jf1.hasTmdb(server, 'tv', 77) && !(await jf1.hasTmdb(server, 'movie', 1)));
  await wait(2600); // (saved a moment later)
  const saved = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : {};
  check('it\'s saved to disk (ids, types and names only)', saved.good && saved.good.items.length === 2 && saved.good.items[0].length === 4, fs.existsSync(INDEX) ? `${fs.statSync(INDEX).size} bytes` : 'no file');

  // "Restart" with the server gone: the saved index answers straight away.
  good.close();
  const jf2 = createJellyfin({ deviceId: () => 'd', version: '1', log, indexFile: INDEX });
  const t0 = Date.now();
  const has = await jf2.hasTmdb(server, 'movie', 5825);
  check('after a restart, the saved index answers at once', has && Date.now() - t0 < 200, `${Date.now() - t0} ms`);

  // A server that never answers (takes the connection, says nothing).
  const silent = net.createServer(() => {});
  await new Promise((r) => silent.listen(18312, '127.0.0.1', r));
  const dead = { id: 'dead', url: 'http://127.0.0.1:18312', token: 't', userId: 'u' };
  const jf3 = createJellyfin({ deviceId: () => 'd', version: '1', log });
  let t = Date.now();
  await jf3.resumeItems(dead).catch(() => {});
  const first = Date.now() - t;
  t = Date.now();
  const errs = [];
  for (let i = 0; i < 5; i++) await jf3.resumeItems(dead).catch((e) => errs.push(e.code));
  const after = Date.now() - t;
  check('the first ask waits for it (8 s)', first >= 7500, `${first} ms`);
  check('after that it isn\'t waited on', after < 200 && errs.length === 5 && errs.every((c) => c === 'unreachable'), `5 asks in ${after} ms (${errs.join(',')})`);
  check('the log says so once', lines.filter((l) => /isn't answering/.test(l)).length === 1, lines.join(' | '));
  check('signing in still tries it', await (async () => { const t1 = Date.now(); await jf3.publicInfo('http://127.0.0.1:18312').catch(() => {}); return Date.now() - t1 >= 7500; })());
  silent.close();
  process.exit(0);
})().catch((e) => { check('ran to the end', false, e.stack); process.exit(1); });
