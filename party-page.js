'use strict';

// The party page on guests' phones (phone.js serves it): pick a name once, see what's playing
// and what's next, find a song on the host's music servers or paste a YouTube, SoundCloud or
// Bandcamp link, and add it (or ask for it to play next). The host's own link (?h=) adds: take
// songs out, move them up, play one next, and OK or turn down songs waiting for an OK.
// Everything is drawn with textContent: names and titles come from guests and the internet.

const PARTY_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>Party</title>
<style>
  :root { --bg:#0b0b10; --card:#17161f; --line:#2a2935; --text:#f4f2ee; --muted:#9b98a6; --good:#3ddc84; --bad:#ff6b6b; }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; background:var(--bg); color:var(--text);
    font: 17px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-text-size-adjust:100%;
    padding: max(18px, env(safe-area-inset-top)) 16px 40px; }
  h1 { margin:0 0 4px; font-size:26px; letter-spacing:-.01em; }
  h2 { margin:26px 0 8px; font-size:14px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); }
  p { margin:0 0 12px; color:var(--muted); }
  input { width:100%; padding:13px 15px; border-radius:14px; border:1px solid var(--line); background:var(--card);
    color:var(--text); font:inherit; font-size:17px; outline:none; }
  input:focus { border-color:#6b6880; }
  button { font:inherit; border:1px solid var(--line); border-radius:12px; padding:10px 14px; background:var(--card);
    color:var(--text); font-weight:600; }
  button.primary { background:#fff; color:#0b0b10; border-color:#fff; }
  button.small { padding:7px 11px; font-size:14px; }
  button:active { transform: scale(.98); }
  .row { display:flex; gap:8px; margin-top:10px; }
  .row > input { flex:1; }
  .now { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:14px 16px; }
  .now .t { font-size:20px; font-weight:700; }
  .song { display:flex; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--line); }
  .song .what { flex:1; min-width:0; }
  .song .t { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .song .s { color:var(--muted); font-size:14px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .song .btns { display:flex; gap:6px; }
  .status { min-height:1.4em; margin-top:10px; font-size:15px; }
  .status.good { color:var(--good); } .status.bad { color:var(--bad); }
  .me { color:var(--muted); font-size:14px; margin-bottom:14px; }
  .me button { background:none; border:0; color:#7cc4ff; padding:0 4px; font-weight:500; }
  [hidden] { display:none !important; }
</style>
</head>
<body>
  <h1>Party</h1>
  <section id="name-box" hidden>
    <p>What should the TV call you? It shows who added each song.</p>
    <form id="name-form" class="row" autocomplete="off"><input id="name" maxlength="24" placeholder="Your name" enterkeyhint="done"><button class="primary">OK</button></form>
  </section>
  <section id="main" hidden>
    <p class="me">You're <strong id="me"></strong><button id="rename" type="button">change</button><span id="host-note" hidden> · you're the host</span></p>
    <div class="now" id="now-box"><div class="s" id="now-label">Playing now</div><div class="t" id="now-title">Nothing yet</div><div class="s" id="now-sub"></div></div>

    <h2>Add a song</h2>
    <form id="find-form" class="row" autocomplete="off"><input id="find" placeholder="A song, an artist, or both" enterkeyhint="search"><button>Find</button></form>
    <div id="results"></div>
    <form id="link-form" class="row" autocomplete="off"><input id="link" inputmode="url" placeholder="Or paste a YouTube, SoundCloud or Bandcamp link"></form>
    <div class="row"><button type="button" id="link-add">Add the link</button><button type="button" id="link-next">Play it next</button></div>
    <div class="status" id="status"></div>

    <section id="waiting-box" hidden><h2>Waiting for your OK</h2><div id="waiting"></div></section>
    <h2 id="next-head">Up next</h2>
    <div id="queue"></div>
  </section>
<script>
  const qs = new URLSearchParams(location.search);
  const host = qs.has('h');
  const token = qs.get('h') || qs.get('p');
  const $ = (id) => document.getElementById(id);
  let name = localStorage.getItem('sofa-party-name') || '';
  let busy = false;

  async function api(path, body) {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'x-party': token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 403) throw new Error('over');
    return r.json();
  }
  function say(text, cls) { const s = $('status'); s.textContent = text || ''; s.className = 'status ' + (cls || ''); }
  const ERR = {
    cap: (r) => 'You have ' + r.cap + ' songs waiting to play already. Add more once one has played.',
    explicit: () => 'The host has asked for no explicit songs.',
    full: () => 'The queue is full for now.',
    'no-name': () => 'Pick a name first.',
    'bad-link': () => 'That link isn\\'t one the TV can play: YouTube, SoundCloud or Bandcamp.',
    'no-ytdlp': () => 'The TV can\\'t play links: yt-dlp isn\\'t installed there.',
    'link-failed': () => 'Couldn\\'t open that link. Is it a single song?',
    'too-long': () => 'That one is too long for the queue (over 20 minutes).',
    gone: () => 'That song isn\\'t on the server any more. Search again.',
    over: () => 'The party is over.',
  };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function songRow(x, buttons) {
    const row = el('div', 'song');
    const what = el('div', 'what');
    what.append(el('div', 't', x.title), el('div', 's', [x.artist, x.album, x.by ? 'added by ' + x.by : ''].filter(Boolean).join(' · ')));
    const btns = el('div', 'btns');
    for (const [label, fn, cls] of buttons) { const b = el('button', 'small ' + (cls || ''), label); b.type = 'button'; b.onclick = fn; btns.append(b); }
    row.append(what, btns);
    return row;
  }

  async function add(body, label) {
    if (busy) return;
    busy = true;
    say(body.url ? 'Checking the link…' : 'Adding…');
    try {
      const r = await api('/party/api/add', { ...body, name });
      if (r.error) say((ERR[r.error] || (() => 'Couldn\\'t add that.'))(r), 'bad');
      else if (r.status === 'waiting') say('Asked for ' + (r.title || label) + ': it plays once the host says OK.', 'good');
      else say('Added ' + (r.title || label) + (r.ahead ? ': ' + r.ahead + (r.ahead === 1 ? ' song' : ' songs') + ' before it.' : ': it plays next.'), 'good');
      refresh();
    } catch (e) { say(ERR.over(), 'bad'); }
    busy = false;
  }

  async function find(q) {
    $('results').replaceChildren(el('p', '', 'Looking…'));
    try {
      const r = await api('/party/api/search', { q });
      const list = r.songs || [];
      $('results').replaceChildren(...(list.length ? list.map((x) => songRow(x, [['Add', () => add({ key: x.key }, x.title), 'primary'], ['Next', () => add({ key: x.key, next: true }, x.title)]]))
        : [el('p', '', r.error === 'no-servers' ? 'The TV has no music servers to search. Paste a link instead.' : 'Nothing found on the TV\\'s music servers for that.')]));
    } catch { $('results').replaceChildren(el('p', '', ERR.over())); }
  }

  async function hostDo(action, id, yes) { try { await api('/party/api/host', { action, id, yes }); } catch {} refresh(); }

  async function refresh() {
    let st;
    try { st = await api('/party/api/state?name=' + encodeURIComponent(name)); } catch { say(ERR.over(), 'bad'); return; }
    $('now-title').textContent = st.now ? st.now.title : 'Nothing yet';
    $('now-sub').textContent = st.now ? [st.now.artist, 'added by ' + st.now.by].filter(Boolean).join(' · ') : 'Add a song to start the music.';
    $('queue').replaceChildren(...(st.queue.length ? st.queue.map((x, i) => songRow(x, host
      ? [...(i > 0 ? [['▲', () => hostDo('up', x.id)], ['Next', () => hostDo('next', x.id)]] : []), ['✕', () => hostDo('remove', x.id)]]
      : [])) : [el('p', '', 'Nothing yet.')]));
    $('next-head').textContent = st.queue.length ? 'Up next · ' + st.queue.length : 'Up next';
    const w = host ? st.waiting || [] : st.waitingMine || [];
    $('waiting-box').hidden = !w.length;
    $('waiting-box').querySelector('h2').textContent = host ? 'Waiting for your OK' : 'Waiting for the host\\'s OK';
    $('waiting').replaceChildren(...w.map((x) => songRow(x, host ? [['OK', () => hostDo('approve', x.id, true), 'primary'], ['No', () => hostDo('approve', x.id, false)]] : [])));
  }

  function showName() { $('name-box').hidden = false; $('main').hidden = true; $('name').value = name; $('name').focus(); }
  function showMain() { $('name-box').hidden = true; $('main').hidden = false; $('me').textContent = name; $('host-note').hidden = !host; refresh(); }
  $('name-form').onsubmit = (e) => { e.preventDefault(); const n = $('name').value.trim().slice(0, 24); if (!n) return; name = n; localStorage.setItem('sofa-party-name', n); showMain(); };
  $('rename').onclick = showName;
  $('find-form').onsubmit = (e) => { e.preventDefault(); const q = $('find').value.trim(); if (q.length > 1) find(q); };
  $('link-form').onsubmit = (e) => { e.preventDefault(); $('link-add').click(); };
  $('link-add').onclick = () => { const u = $('link').value.trim(); if (u) add({ url: u }, 'the link').then(() => { if ($('status').className.includes('good')) $('link').value = ''; }); };
  $('link-next').onclick = () => { const u = $('link').value.trim(); if (u) add({ url: u, next: true }, 'the link').then(() => { if ($('status').className.includes('good')) $('link').value = ''; }); };
  if (!name && host) { name = 'Host'; }
  if (name) showMain(); else showName();
  setInterval(() => { if (!$('main').hidden && !document.hidden) refresh(); }, 3000);
</script>
</body>
</html>`;

module.exports = { PARTY_PAGE };
