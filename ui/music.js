'use strict';

// The Music tab, an artist's page and an album's page (loaded after home.js, and using its
// helpers: el, $, go, back, toast, tvNav...).
//
// Find it first, then see where it's streaming: the catalogue (MusicBrainz and Deezer, in the main
// process) answers what exists; the album's page shows your music services and your own servers.
// An artist's page sorts the catalogue onto shelves (albums, EPs, singles, live, compilations...,
// then unofficial releases and tributes), and puts in what's on your servers too: albums that match
// get a mark, ones that credit the artist go with the tributes, and the rest get their own shelf.

screens.artist = $('screen-artist');
screens.album = $('screen-album');
screens.playlist = $('screen-playlist');
screens.party = $('screen-party');

const musicState = { loaded: false, loading: false, artistSeq: 0, albumSeq: 0, settings: null };

// ------------------------------------------------------------ cards

function musicInitials(text) {
  return String(text || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

// A square picture (round for an artist), or the first letters until (or unless) it loads.
function musicArt(src, label, round = false) {
  const box = el('span', { class: `m-art${round ? ' round' : ''}` }, el('span', { class: 'm-initials', textContent: musicInitials(label) }));
  if (src) {
    const img = el('img', { alt: '', loading: 'lazy', src });
    img.addEventListener('error', () => img.remove());
    box.append(img);
  }
  return box;
}

function musicCard(item, { onServers = false, server = false } = {}) {
  const artist = item.kind === 'artist';
  const sub = artist ? 'Artist'
    : item.kind === 'playlist' ? (item.date ? `Made ${item.date}` : 'Playlist')
    : item.kind === 'song' ? [item.artist, item.album, server ? item.serverName : ''].filter(Boolean).join(' · ')
      : [item.artist, item.year, item.serverId ? '' : item.type].filter(Boolean).join(' · ');
  const art = musicArt(artist ? item.picture : item.cover, artist ? item.name : item.title, artist);
  if (onServers) art.append(el('span', { class: 'm-mine', title: 'On your servers', textContent: '●' }));
  if (item.unofficial) art.append(el('span', { class: 'm-tag', textContent: 'Unofficial' }));
  const card = el('button', {
    class: `card m-card${artist ? ' artist' : ''}`, nav: true,
    onclick: () => openMusicItem(item),
  }, art, el('span', { class: 'name', textContent: artist ? item.name : item.title }), el('span', { class: 'sub', textContent: sub }));
  card.dataset.key = musicKey(item);
  return card;
}

const musicKey = (item) => [item.kind, item.mbid || '', item.deezerId || '', item.serverId || '', item.itemId || item.id || '', item.name || item.title || ''].join('|');

function openMusicItem(item) {
  if (item.kind === 'artist') return openArtist(item);
  if (item.kind === 'playlist') return openPlaylist(item);
  if (item.kind === 'song' && item.serverId) return playServerSong(item);
  if (item.kind === 'song') return openAlbum({ deezerId: item.albumDeezerId, title: item.album, artist: item.artist, song: item.title });
  return openAlbum(item);
}

// A shelf: its name, then a line of cards (left and right along it; up and down between shelves).
function shelf(title, items, { id = '', count = true, library = null } = {}) {
  const box = el('section', { class: 'm-shelf' });
  if (id) box.dataset.shelf = id;
  box.append(el('h2', { class: 'eyebrow', textContent: count && items.length > 1 ? `${title} · ${items.length}` : title }));
  const line = el('div', { class: 'm-line' });
  for (const it of items) line.append(musicCard(it, { onServers: Boolean(library && library(it)) }));
  box.append(line);
  return box;
}

// Placeholders while a shelf is on its way.
function shelfLoading(title, n = 6) {
  const cards = Array.from({ length: n }, () => el('span', { class: 'card m-card ghost' }, el('span', { class: 'm-art skeleton-block' }), el('span', { class: 'skeleton-line', style: { width: '70%' } })));
  return el('section', { class: 'm-shelf loading' }, el('h2', { class: 'eyebrow', textContent: title }), el('div', { class: 'm-line' }, ...cards));
}

// Moving onto a shelf shows the whole of it, its name included.
for (const box of [$('ar-shelves'), $('music-rows')]) {
  box.addEventListener('focusin', (e) => {
    const sh = e.target.closest('.m-shelf');
    if (sh) sh.scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
  });
}

// ------------------------------------------------------------ the Music tab

async function showMusic(focus) {
  const rows = $('music-rows');
  if (!musicState.loaded && !musicState.loading) {
    musicState.loading = true;
    rows.replaceChildren(shelfLoading('Popular albums'), shelfLoading('Popular artists'));
    const res = await tv.musicCharts();
    musicState.loading = false;
    if (res.error) {
      rows.replaceChildren();
      $('music-empty').hidden = false;
      $('music-empty-text').textContent = res.error === 'unreachable' ? 'The music catalogue isn\'t answering. Check your internet connection and try again.' : ERRORS.failed;
      if (view === 'music' && focus) $('open-music-search').focus();
      return;
    }
    $('music-empty').hidden = true;
    musicState.loaded = true;
    rows.replaceChildren(...res.ok.map((r) => shelf(r.title, r.items, { id: r.id, count: false })));
    await addRadioShelf();
    await addMadeForShelf();
  }
  if (focus && view === 'music') $('open-music-search').focus();
}
$('open-music-search').addEventListener('click', () => openSearch({ music: true }));

// ------------------------------------------------------------ search (the Search screen, music mode)

// The catalogue's artists, albums and songs, and under "On your servers" what your own servers
// have: songs there play straight away (every copy is listed: each album it's on, each server).
async function runMusicSearch() {
  const q = search.query.trim();
  const seq = ++search.seq;
  // Your servers and the catalogue each draw as they come back, with a pill each saying whether
  // it's still looking (as on the Video side).
  search.parts = { servers: 'looking', catalogue: 'looking' };
  search.hidden = 0; // (the Video side's count of hidden titles doesn't apply)
  search.nothing = `Nothing found for “${q}”`;
  startLooking(q);
  const list = $('results');
  const got = { servers: null, catalogue: null };
  let cleared = false;
  const draw = (id, groups) => {
    if (!cleared) { // (the first part back: stand-ins for the other in its place)
      cleared = true;
      list.replaceChildren();
      list.scrollTop = 0;
      const other = id === 'servers' ? 'catalogue' : 'servers';
      if (search.parts[other] === 'looking') {
        list.append(el('h3', { class: `results-head busy mus-${other}`, textContent: other === 'servers' ? 'Looking on your servers…' : 'Looking in the music catalogue…' }), ...standIns(4, `mus-${other}`));
      }
    }
    list.querySelectorAll(`.mus-${id}`).forEach((n) => n.remove());
    const nodes = [];
    let i = 0;
    for (const [title, items, how] of groups) {
      if (!items.length) continue;
      nodes.push(el('h3', { class: `results-head mus-${id}`, textContent: title }));
      for (const it of items) { const c = musicCard(it, how); c.classList.add(`mus-${id}`); c.style.setProperty('--i', String(i++)); nodes.push(c); }
    }
    // (Your servers first, the catalogue after.)
    const at = id === 'servers' ? list.querySelector('.mus-catalogue') : null;
    for (const n of nodes) list.insertBefore(n, at);
    return i;
  };
  const finish = () => {
    if (got.servers === null || got.catalogue === null) return;
    const yours = got.servers; const cat = got.catalogue.ok || { artists: [], albums: [], songs: [] };
    if (got.catalogue.error && !(yours.artists.length + yours.albums.length + yours.songs.length)) {
      search.parts = null; showParts();
      list.replaceChildren();
      $('results-label').textContent = 'Search';
      $('results-message-text').textContent = got.catalogue.error === 'unreachable' ? 'The music catalogue isn\'t answering. Check your internet connection.' : ERRORS.failed;
      $('results-setup').hidden = true;
      $('results-message').hidden = false;
      return;
    }
    // Their names for the suggestions above the keys.
    searchSugg.titles = [...new Set([...yours.songs.map((x) => x.title), ...yours.artists.map((a) => a.name), ...cat.artists.map((a) => a.name), ...cat.albums.map((a) => a.title), ...cat.songs.map((x) => x.title)])];
    searchSuggestSoon(0);
  };
  tv.musicSearchServers(q).catch(() => ({})).then((mine) => {
    if (seq !== search.seq || !search.music) return;
    const yours = mine.ok || { artists: [], albums: [], songs: [] };
    got.servers = yours;
    const manyServers = new Set(yours.songs.map((x) => x.serverId)).size > 1;
    const n = draw('servers', [
      ['Songs on your servers', yours.songs, { onServers: true, server: manyServers }],
      ['Albums on your servers', yours.albums, { onServers: true }],
      ['Artists on your servers', yours.artists, { onServers: true }],
    ]);
    partDone('servers', n, seq);
    finish();
  });
  tv.musicSearch(q).catch(() => ({ error: 'failed' })).then((res) => {
    if (seq !== search.seq || !search.music) return;
    got.catalogue = res || {};
    const { artists, albums, songs } = res.ok || { artists: [], albums: [], songs: [] };
    const n = draw('catalogue', [['Artists', artists], ['Albums', albums], ['Songs', songs]]);
    partDone('catalogue', n, seq);
    finish();
  });
}

// Music in the main search (films, series and live TV): your servers' songs, albums and artists,
// then a few from the catalogue, last in the list under their own headings. (Search from the
// Music home still shows music alone.)
async function addMusicResults(q, seq) {
  const [res, mine] = await Promise.all([tv.musicSearch(q).catch(() => ({})), tv.musicSearchServers(q).catch(() => ({}))]);
  if (seq !== search.seq || search.music || search.person) return 0;
  const yours = mine.ok || { artists: [], albums: [], songs: [] };
  const cat = res.ok || { artists: [], albums: [], songs: [] };
  const manyServers = new Set(yours.songs.map((x) => x.serverId)).size > 1;
  const groups = [
    ['Music · songs on your servers', yours.songs.slice(0, 12), { onServers: true, server: manyServers }],
    ['Music · albums on your servers', yours.albums.slice(0, 12), { onServers: true }],
    ['Music · artists on your servers', yours.artists.slice(0, 8), { onServers: true }],
    ['Music · artists', cat.artists.slice(0, 6)], ['Music · albums', cat.albums.slice(0, 8)],
  ];
  const list = $('results');
  list.querySelectorAll('.music-part').forEach((n) => n.remove());
  let i = 0;
  for (const [title, items, how] of groups) {
    if (!items.length) continue;
    list.append(el('h3', { class: `results-head music music-part${i ? '' : ' music-first'}`, textContent: title }));
    for (const it of items) { const c = musicCard(it, how); c.classList.add('music-part'); c.style.setProperty('--i', String(i++)); list.append(c); }
  }
  if (i) $('results-message').hidden = true;
  return i;
}

// A song found on your servers: it plays at once.
function playServerSong(item) {
  toast(`Playing ${item.title}…`, 3000);
  tv.musicPlaySongs([{ serverId: item.serverId, id: item.id }], 0).then((r) => {
    if (r.error) toast(r.error === 'no-mpv' ? 'Playing music needs mpv. Install it from your package manager (Settings → Setup → Apps shows whether it\'s found).' : r.error === 'busy' ? 'Something is already playing.' : 'Couldn\'t play that song from your server.', 6000);
  });
}

// ------------------------------------------------------------ an artist's page

async function openArtist(item) {
  const seq = ++musicState.artistSeq;
  go('artist');
  const name = item.name || item.artist || '';
  $('ar-name').textContent = name;
  $('ar-about').textContent = '';
  $('ar-picture').replaceChildren(musicArt(item.picture, name, true));
  $('ar-backdrop').style.backgroundImage = item.picture ? `url("${item.picture}")` : '';
  const shelves = $('ar-shelves');
  shelves.replaceChildren(shelfLoading('Albums'), shelfLoading('Singles'));
  $('ar-page').scrollTop = 0;
  // Something to stand on while it loads (B still goes back).
  const holder = el('button', { class: 'pill', nav: true, textContent: 'Loading…', onclick: back });
  shelves.prepend(holder);
  holder.focus();

  const res = await tv.musicArtist({ name, mbid: item.artistMbid || item.mbid || undefined, deezerId: item.deezerId || undefined });
  if (screen !== 'artist' || seq !== musicState.artistSeq) return;
  if (res.error) {
    shelves.replaceChildren(el('p', { class: 'message', textContent: res.error === 'unreachable' ? 'The music catalogue isn\'t answering. Check your internet connection and try again.' : ERRORS.failed }),
      el('button', { class: 'pill', nav: true, textContent: 'Back', onclick: back }));
    shelves.lastChild.focus();
    return;
  }
  const a = res.ok;
  $('ar-name').textContent = a.name;
  $('ar-about').textContent = a.offline ? 'The music catalogue isn\'t answering, so this is what your servers have.' : a.about;
  if (a.picture) {
    $('ar-picture').replaceChildren(musicArt(a.picture, a.name, true));
    $('ar-backdrop').style.backgroundImage = `url("${a.picture}")`;
  }

  // Your albums, by title: the ones that match the catalogue get a mark on their card.
  // Matched first by MusicBrainz id (when your tags have one), then by title, then by title
  // without volume numbers ("Outcesticide I: In Memory of Kurt Cobain" is "Outcesticide: In
  // Memory of Kurt Cobain" in the catalogue), as long as only one of yours fits.
  const lib = a.library || [];
  const used = new Set();
  const normOf = (t) => String(t || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+(single|ep)$/, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const looseOf = (t) => normOf(t).replace(/\b(vol(ume)?\s*)?([ivx]+|\d+)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const index = (key) => {
    const m = new Map();
    for (const x of lib) { const k = key(x); if (k) { if (!m.has(k)) m.set(k, []); m.get(k).push(x); } }
    return m;
  };
  const byTitle = index((x) => x.norm);
  const byLoose = index((x) => looseOf(x.title));
  const byGroup = () => index((x) => x.releaseGroup || '');
  let groups = byGroup();
  const shown = []; // every catalogue item on the page, to mark later when more is known
  const onServers = (it) => {
    if (!shown.includes(it)) shown.push(it);
    let hits = (it.mbid && groups.get(it.mbid)) || byTitle.get(normOf(it.title));
    if (!hits) {
      const loose = (byLoose.get(looseOf(it.title)) || []).filter((x) => !used.has(x));
      if (loose.length === 1 && looseOf(it.title).length > 3) hits = loose;
    }
    if (!hits) return false;
    for (const h of hits) used.add(h);
    it.yours = hits;
    return true;
  };
  const markCard = (it) => {
    const card = shelves.querySelector(`.card[data-key="${CSS.escape(musicKey(it))}"] .m-art`);
    if (card && !card.querySelector('.m-mine')) card.append(el('span', { class: 'm-mine', title: 'On your servers', textContent: '●' }));
  };
  const showShelf = (id) => !(musicState.settings && musicState.settings.shelves && musicState.settings.shelves[id] === false);

  shelves.replaceChildren(...a.shelves.map((s) => shelf(s.title, s.items, { id: s.id, library: onServers })));
  // The rest of what's on your servers: theirs (but not in the catalogue), and albums by others
  // that credit them (tributes, covers, compilations), which join the tributes shelf below.
  // One edition of an album: its whole name (brackets and all), year and version tag. The same
  // edition on two servers isn't "another edition".
  const editionOf = (x) => [String(x.title || '').toLowerCase().replace(/\s+/g, ' ').trim(), x.year || '', String(x.version || '').toLowerCase()].join('|');
  // The editions beside the main copy of each album (see mainCopy): remasters, anniversary
  // editions, other pressings.
  const extraEditions = (copies, year) => {
    const main = mainCopy(copies, { year: year || '', tracks: [] }, null);
    return copies.filter((y) => y !== main && editionOf(y) !== editionOf(main));
  };
  const placeLibrary = () => {
    const left = lib.filter((x) => !used.has(x));
    const credited = left.filter((x) => x.credited);
    let own = left.filter((x) => !x.credited);
    for (const old of shelves.querySelectorAll('[data-shelf^="yours-"]')) old.remove();
    const editions = [];
    const addEdition = (y) => { if (!y.credited && !editions.includes(y)) editions.push(y); };
    // Albums the catalogue has: the other editions you have of each.
    for (const it of shown) if (it.yours && it.yours.length > 1) extraEditions(it.yours, it.year).forEach(addEdition);
    // Albums only on your servers: one card each (the main copy), the rest are other editions.
    const sameAlbum = new Map();
    for (const x of own) { const k = normOf(x.title); if (!sameAlbum.has(k)) sameAlbum.set(k, []); sameAlbum.get(k).push(x); }
    const twins = new Set(); // (the main copy's edition on another server: its page plays from both)
    for (const copies of sameAlbum.values()) {
      if (copies.length < 2) continue;
      extraEditions(copies).forEach(addEdition);
      const main = mainCopy(copies, { year: '', tracks: [] }, null);
      for (const y of copies) if (y !== main && editionOf(y) === editionOf(main)) twins.add(y);
    }
    own = own.filter((x) => !editions.includes(x) && !twins.has(x));
    const kinds = new Map(YOUR_KINDS.map(([k]) => [k, []]));
    for (const x of own) kinds.get(releaseKind(x)).push(x);
    // When the catalogue has shelves, these are "only on your servers"; otherwise they're the page.
    const lead = a.shelves.length ? 'Only on your servers: ' : '';
    for (const [k, title] of YOUR_KINDS) {
      const items = kinds.get(k);
      if (items.length) shelves.append(shelf(lead ? `${lead}${title.toLowerCase()}` : title, items, { id: `yours-${k}` }));
    }
    if (editions.length) {
      editions.sort((x, y) => normOf(x.title).localeCompare(normOf(y.title)) || (Number(x.year) || 0) - (Number(y.year) || 0));
      shelves.append(shelf('Other editions on your servers', editions, { id: 'yours-editions' }));
    }
    return credited;
  };
  let credited = placeLibrary();
  const first = shelves.querySelector('.card');
  if (first) first.focus(); else shelves.append(el('button', { class: 'pill', nav: true, textContent: 'Back', onclick: back }));
  if (!shelves.querySelector('.card')) shelves.lastChild.focus();

  // Your tagged albums whose edition isn't matched yet: which album they are, then mark them.
  const unknown = lib.filter((x) => !used.has(x) && x.mbid && !x.releaseGroup).slice(0, 20);
  const placeGroups = async () => {
    if (!unknown.length) return;
    const r = await tv.musicGroups(unknown.map((x) => x.mbid));
    if (screen !== 'artist' || seq !== musicState.artistSeq || !r.ok) return;
    for (const x of unknown) if (r.ok[x.mbid]) x.releaseGroup = r.ok[x.mbid];
    groups = byGroup();
    for (const it of shown) if (!it.yours && groups.get(it.mbid) && onServers(it)) markCard(it);
    credited = placeLibrary();
  };

  // Then the slower shelves, one after another, added at the bottom (nothing above moves).
  if (!a.mbid) {
    if (credited.length) shelves.append(shelf('Tributes and covers', credited, { id: 'tribute' }));
    await relatedShelf(a, shelves, seq);
    return;
  }
  await placeGroups();
  for (const which of ['unofficial', 'unofficial-live', 'tribute', 'appears']) {
    if (!showShelf(which === 'unofficial-live' ? 'unofficial' : which)) continue;
    const title = { unofficial: 'Unofficial', 'unofficial-live': 'Unofficial live recordings', tribute: 'Tributes and covers', appears: 'Appears on' }[which];
    if (screen !== 'artist' || seq !== musicState.artistSeq) return;
    const ghost = shelfLoading(title, 5);
    const yoursOnly = shelves.querySelector('[data-shelf^="yours-"]');
    shelves.insertBefore(ghost, yoursOnly);
    const r = await tv.musicExtra(a.mbid, which);
    if (screen !== 'artist' || seq !== musicState.artistSeq) return;
    let items = r.ok || [];
    if (which === 'tribute') {
      // Tributes on your servers that the catalogue doesn't list.
      const have = new Set(items.map((x) => normOf(x.title)));
      for (const x of items) onServers(x);
      items = [...items, ...credited.filter((x) => !have.has(x.norm))];
    }
    const box = items.length ? shelf(title, items, { id: which, library: onServers }) : null;
    const hadFocus = ghost.contains(document.activeElement);
    if (box) ghost.replaceWith(box); else ghost.remove();
    if (hadFocus) (box ? box.querySelector('.card') : shelves.querySelector('.card'))?.focus();
    credited = placeLibrary();
  }
  // Tributes switched off: albums crediting them still have a place.
  if (!showShelf('tribute') && credited.length) shelves.insertBefore(shelf('Credits them', credited, { id: 'tribute' }), shelves.querySelector('[data-shelf^="yours-"]'));
  await relatedShelf(a, shelves, seq);
}

// Your own albums, sorted the way your tags say (OpenSubsonic's release types, which come from the
// RELEASETYPE tag, or Plex's album kind); without tags, words in the title ("Live at…", "Demos",
// "- EP"), else an album. A live compilation counts as live: the first kind here that fits wins.
const YOUR_KINDS = [
  ['album', 'Albums'], ['ep', 'EPs'], ['single', 'Singles'], ['live', 'Live'], ['compilation', 'Compilations'],
  ['soundtrack', 'Soundtracks'], ['remix', 'Remixes'], ['demo', 'Demos'], ['bootleg', 'Bootlegs'], ['other', 'Other releases'],
];
const KIND_ORDER = ['bootleg', 'demo', 'live', 'soundtrack', 'remix', 'compilation', 'ep', 'single', 'album'];
const KIND_WORDS = [
  ['bootleg', /\bbootlegs?\b/], ['demo', /\bdemos?\b/], ['live', /\b(live|unplugged)\b/], ['soundtrack', /\b(soundtrack|ost)\b/],
  ['remix', /\bremix(es)?\b/], ['compilation', /\b(best of|greatest hits|collection|anthology)\b/], ['ep', /(\s-\s|[([])\s*ep\s*[)\]]?$|\bep$/], ['single', /(\s-\s|[([])\s*single\s*[)\]]?$/],
];
const KIND_ALIASES = { 'dj-mix': 'remix', mixtape: 'compilation', 'mixtape/street': 'compilation', 'spokenword': 'other', 'audiobook': 'other', interview: 'other', 'audio drama': 'other', broadcast: 'other' };
function releaseKind(x) {
  const tags = (x.releaseTypes || []).map((t) => KIND_ALIASES[t] || t);
  const k = KIND_ORDER.find((t) => tags.includes(t));
  if (k) return k;
  if (x.compilation) return 'compilation';
  const title = String(x.title || '').toLowerCase();
  const w = KIND_WORDS.find(([, re]) => re.test(title));
  if (w) return w[0];
  return tags.includes('other') ? 'other' : 'album';
}

// Artists like this one, last on the page.
async function relatedShelf(a, shelves, seq) {
  if (musicState.settings && musicState.settings.shelves && musicState.settings.shelves.related === false) return;
  const ghost = shelfLoading('Related artists', 6);
  shelves.append(ghost);
  const r = await tv.musicRelated({ mbid: a.mbid || '', name: a.name });
  if (screen !== 'artist' || seq !== musicState.artistSeq) return;
  const items = (r.ok || []).filter((x) => x.name);
  const hadFocus = ghost.contains(document.activeElement);
  if (items.length) {
    const box = shelf('Related artists', items, { id: 'related', count: false });
    ghost.replaceWith(box);
    if (hadFocus) box.querySelector('.card')?.focus();
  } else {
    ghost.remove();
    if (hadFocus) shelves.querySelector('.card')?.focus();
  }
}

// ------------------------------------------------------------ an album's page

const mmss = (sec) => (sec > 0 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');

async function openAlbum(item, opts = {}) {
  const seq = ++musicState.albumSeq;
  musicState.albumItem = item;
  sideMemory.main = null; sideMemory.track = null;
  if (opts.again) show('album'); else go('album');
  const bar = (w) => el('span', { class: 'skeleton-line', style: { width: w } });
  $('al-kind').textContent = item.type || 'Album';
  $('al-title').textContent = item.title || '';
  $('al-artist').textContent = item.artist || '';
  $('al-artist').hidden = !item.artist;
  $('al-meta').replaceChildren(bar('10rem'));
  $('al-cover').replaceChildren(musicArt(item.cover, item.title));
  $('al-backdrop').style.backgroundImage = item.cover ? `url("${item.cover}")` : '';
  $('al-yours-label').hidden = true;
  $('al-yours').replaceChildren();
  $('al-others-label').hidden = true;
  $('al-others').replaceChildren();
  $('al-listen-label').hidden = false;
  $('al-listen-label').textContent = 'Listen on';
  $('al-listen').replaceChildren(el('button', { class: 'watch-btn plain loading', nav: true, onclick: back }, el('span', { class: 'wb-name', textContent: 'Finding where it\'s streaming…' }), bar('8rem')));
  $('al-note').textContent = '';
  $('al-tracks').replaceChildren(...Array.from({ length: 8 }, () => el('div', { class: 'al-track ghost' }, bar('60%'))));
  $('al-listen').firstElementChild.focus();

  const res = await tv.musicAlbum({ mbid: item.mbid, deezerId: item.deezerId, title: item.title, artist: item.artist, serverId: item.serverId, itemId: item.itemId });
  if (screen !== 'album' || seq !== musicState.albumSeq) return;
  if (res.error) {
    $('al-meta').textContent = '';
    $('al-tracks').replaceChildren();
    $('al-note').textContent = res.error === 'unreachable' ? 'The music catalogue isn\'t answering. Check your internet connection and try again.' : ERRORS.failed;
    $('al-listen').replaceChildren(el('button', { class: 'watch-btn plain', nav: true, textContent: 'Back', onclick: back }));
    $('al-listen').firstElementChild.focus();
    return;
  }
  const a = res.ok;
  $('al-kind').textContent = [a.type || 'Album', a.status].filter(Boolean).join(' · ');
  $('al-title').textContent = a.title;
  $('al-artist').textContent = a.artist;
  $('al-artist').hidden = !a.artist;
  $('al-artist').onclick = () => openArtist({ name: a.artist, artistMbid: a.artistMbid });
  const minutes = Math.round(a.tracks.reduce((n, t) => n + (t.seconds || 0), 0) / 60);
  $('al-meta').textContent = [a.year, a.tracks.length ? `${a.tracks.length} ${a.tracks.length === 1 ? 'track' : 'tracks'}` : '', minutes ? `${minutes} min` : '', a.label].filter(Boolean).join('  ·  ');
  if (a.cover) {
    $('al-cover').replaceChildren(musicArt(a.cover, a.title));
    $('al-backdrop').style.backgroundImage = `url("${a.cover}")`;
  }

  // Your servers first: one Play for the album itself (the copy you picked, else the plain
  // original), on each server that has that same version. Remasters, anniversary editions and other
  // pressings go under "Other versions on your servers", each saying which it is.
  const all = a.yours || [];
  const labels = all.length > 1 ? copyLabels(all) : [];
  const main = mainCopy(all, a, item);
  const sameVersion = (y) => y === main || labels[all.indexOf(y)] === labels[all.indexOf(main)];
  const yours = main ? [main, ...all.filter((y) => y !== main && sameVersion(y))] : [];
  const others = all.filter((y) => !yours.includes(y));
  const special = (y) => all.length > 1 && (/[([][^)\]]+[)\]]/.test(String(y.title || '')) || Boolean(y.version)); // (a picked reissue says so)
  $('al-yours-label').hidden = !yours.length;
  $('al-yours-label').textContent = yours.length > 1 ? 'Play from your servers' : 'Play from your server';
  $('al-yours').replaceChildren(...yours.map((y) => el('button', {
    class: 'watch-btn mine', nav: true, onclick: () => playAlbum(y, 0),
  }, el('span', { class: 'wb-name', textContent: y.serverName }), el('small', { textContent: special(y) ? labels[all.indexOf(y)] : 'Play the album' }))));
  $('al-others-label').hidden = !others.length;
  // Another version opens its own page (its own track list), rather than playing; B comes back here.
  $('al-others').replaceChildren(...others.map((y) => {
    const b = el('button', {
      class: 'watch-btn plain', nav: true, onclick: () => {
        const from = musicState.albumItem;
        openAlbum({ title: y.title, artist: a.artist, cover: y.cover || a.cover, serverId: y.serverId, itemId: y.itemId });
        Object.assign(trail[trail.length - 1], { reopenAlbum: from, reopenAlbumFocus: `${y.serverId}|${y.itemId}` });
      },
    }, el('span', { class: 'wb-name', textContent: labels[all.indexOf(y)] }), el('small', { textContent: `${y.serverName} · see its tracks` }));
    b.dataset.copy = `${y.serverId}|${y.itemId}`;
    return b;
  }));

  // The music services you use: straight to the album, or their search when we don't know where.
  const listen = $('al-listen');
  // (YouTube Music is found when you press it, and plays where YouTube opens: VacuumTube, say.)
  const viaYouTube = (l) => l.service === 'youtube-music';
  listen.replaceChildren(...a.links.map((l) => el('button', {
    class: `watch-btn${l.direct || viaYouTube(l) ? '' : ' sells'}`, nav: true,
    style: { '--svc': l.color, '--svc-text': textFor(l.color) },
    onclick: () => (viaYouTube(l) ? playOnYouTube('album', a.title, a.artist) : tv.openLink(l.url, l.service)),
  }, el('span', { class: 'wb-name', textContent: l.name }), el('small', { textContent: viaYouTube(l) ? 'Play the album' : l.direct ? 'Open the album' : 'Search for it' }))));
  $('al-listen-label').hidden = !a.links.length;
  $('al-note').textContent = !a.links.length && !yours.length
    ? (a.status === 'Unofficial' ? 'Unofficial releases aren\'t on the music services.' : 'Not found on your music services or your servers.')
    : a.links.some((l) => !l.direct && l.service !== 'youtube-music') ? 'Outlined buttons open that service\'s search for this album.' : '';

  // The tracks: OK on one plays from there (from your servers).
  const playable = main || null;
  let disc = 0;
  const rows = [];
  for (const t of a.tracks) {
    if (t.disc && t.disc !== disc && a.tracks.some((x) => x.disc && x.disc !== t.disc)) { disc = t.disc; rows.push(el('p', { class: 'al-disc', textContent: `Disc ${disc}` })); }
    const row = el('button', {
      class: `al-track${item.song && normSong(t.title) === normSong(item.song) ? ' picked' : ''}`, nav: true,
      // (Not on your servers: the song on YouTube Music instead.)
      onclick: () => (playable ? playAlbum(playable, a.tracks.indexOf(t)) : playOnYouTube('song', t.title, t.artist || a.artist)),
    }, el('span', { class: 'n', textContent: String(t.n) }), el('span', { class: 't', textContent: t.title }), el('span', { class: 'd', textContent: mmss(t.seconds) }));
    rows.push(row);
  }
  $('al-tracks').replaceChildren(...rows);
  $('al-tracks').classList.toggle('playable', Boolean(playable));
  // Where to start: the song you picked, or the first way to listen.
  const picked = $('al-tracks').querySelector('.picked');
  // (Back from another version: that version's button again.)
  const cameBack = opts.focusCopy && [...$('al-others').children].find((b) => b.dataset.copy === opts.focusCopy);
  if (cameBack) cameBack.focus();
  else if (picked) { picked.focus(); picked.scrollIntoView({ block: 'center' }); } else ($('al-yours').firstElementChild || listen.firstElementChild || $('al-tracks').querySelector('.al-track') || $('al-artist')).focus();
}
// Which of your copies is "the album": the one you came from (picked in your library or a
// search), else one with nothing extra in its name ("(25th Anniversary)", "[Japan]") from the
// catalogue's year, else the oldest; the catalogue's number of tracks settles a tie.
function mainCopy(list, a, item) {
  if (!list.length) return null;
  const picked = item && item.serverId && list.find((y) => y.serverId === item.serverId && y.itemId === item.itemId);
  if (picked) return picked;
  const plain = (y) => !/[([][^)\]]+[)\]]/.test(String(y.title || '')) && !y.version;
  const year = (y) => Number(y.year) || 9999;
  const score = (y) => (plain(y) ? 0 : 2) + (a.year && String(y.year) === String(a.year) ? 0 : 1);
  const tracks = (y) => (a.tracks.length && y.songs === a.tracks.length ? 0 : 1);
  return [...list].sort((x, y) => score(x) - score(y) || year(x) - year(y) || tracks(x) - tracks(y))[0];
}
// An album's (or playlist's) two columns: Left from the songs goes back to what you last had
// selected on the left (else the Play button), and Right from the left column to the song you were
// on (else the first one), even when nothing sits level with it on the other side.
const sideMemory = { main: null, track: null };
document.addEventListener('focusin', (e) => {
  if (screen !== 'album' && screen !== 'playlist') return;
  if (e.target.closest('.al-tracks')) sideMemory.track = e.target;
  else if (e.target.closest('.al-main')) sideMemory.main = e.target;
});
document.addEventListener('keydown', (e) => {
  if ((screen !== 'album' && screen !== 'playlist') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  const page = $(`screen-${screen}`);
  const at = document.activeElement;
  if (!at || !page.contains(at)) return;
  const usable = (x) => x && x.isConnected && x.offsetParent && page.contains(x);
  let to = null;
  if (e.key === 'ArrowLeft' && at.closest('.al-tracks')) {
    to = usable(sideMemory.main) ? sideMemory.main
      : page.querySelector('#al-yours [data-nav], #pl-play [data-nav]') || page.querySelector('.al-main [data-nav]');
  } else if (e.key === 'ArrowRight' && at.closest('.al-main')) {
    // (Something further along the same line on the left side goes first.)
    const r = at.getBoundingClientRect();
    const further = [...page.querySelectorAll('.al-main [data-nav]')].some((x) => {
      const q = x.getBoundingClientRect();
      return x !== at && x.offsetParent && q.left > r.left + 2 && q.top < r.bottom && q.bottom > r.top;
    });
    if (further) return;
    to = usable(sideMemory.track) ? sideMemory.track
      : page.querySelector('.al-tracks .picked') || page.querySelector('.al-tracks [data-nav]');
  }
  if (!usable(to)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  to.focus();
  if (window.tvSound) window.tvSound('move');
}, true);

// What tells your copies of one album apart: what's in brackets in its name ("25th Anniversary",
// "Japan, MVCG-163"), else its version tag, and the year; the number of tracks when that's not enough.
function copyLabels(list) {
  const inBrackets = (t) => (String(t || '').match(/[([][^)\]]+[)\]]/g) || []).map((s) => s.slice(1, -1).trim()).join(' · ');
  const extra = (y) => inBrackets(y.title) || y.version || '';
  const someSpecial = list.some((y) => extra(y));
  // (A copy with nothing extra in its name is the original, when others are reissues.)
  const labels = list.map((y) => [extra(y) || (someSpecial ? 'Original' : ''), y.year].filter(Boolean).join(' · '));
  return labels.map((l, i) => {
    // (Copies on different servers are told apart by the server's name.)
    const alike = list.filter((y, j) => labels[j] === l && y.serverId === list[i].serverId).length > 1;
    return [l, alike && list[i].songs ? `${list[i].songs} tracks` : ''].filter(Boolean).join(' · ') || 'Play the album';
  });
}
const normSong = (s) => String(s || '').toLowerCase().replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/[^a-z0-9]+/g, '');

async function playOnYouTube(kind, title, artist) {
  toast(`Looking for ${title} on YouTube Music…`, 3000);
  const r = await tv.musicYouTube(kind, title, artist);
  if (r && r.ok === false && !r.error) toast('Not found on YouTube Music, so it\'s a YouTube search instead.', 4000);
}

async function playAlbum(y, start) {
  toast(`Opening ${y.title || 'the album'} from ${y.serverName}…`, 3000);
  const r = await tv.musicPlay(y.serverId, y.itemId, start);
  if (r.error) toast(r.error === 'no-mpv' ? 'Playing music needs mpv. Install it from your package manager (Settings → Setup → Apps shows whether it\'s found).' : r.error === 'busy' ? 'Something is already playing.' : 'Couldn\'t play that album from your server.', 6000);
}
tv.onMusicPlayed((info) => { if (info && info.error) toast(info.error === 'mpv-crashed' ? 'mpv crashed. The log (Settings → Advanced → Developer) has what it said.' : info.error === 'mpv-failed' ? 'mpv quit straight away. The log (Settings → Advanced → Developer) has what it said.' : 'mpv closed with a problem. Settings → Advanced → Developer → the log has the details.', 6000); });

// ------------------------------------------------------------ made for you (ListenBrainz)

// The Music tab's "Made for you" shelf, after Radio (when you've given your ListenBrainz name).
async function addMadeForShelf() {
  const r = await tv.musicMadeFor();
  const rows = $('music-rows');
  rows.querySelector('[data-shelf="made-for"]')?.remove();
  if (!r.ok || !r.ok.length) return;
  const box = shelf('Made for you', r.ok, { id: 'made-for', count: false });
  const after = rows.querySelector('[data-shelf="radio"]') || rows.querySelector('[data-shelf="yours"]');
  if (after) after.after(box); else rows.prepend(box);
}

// A playlist: its songs, matched on your servers. Play plays the ones you have, in order; a song
// you don't have plays on YouTube Music.
const playlistState = { seq: 0, tracks: [], found: [] };
async function openPlaylist(item) {
  sideMemory.main = null; sideMemory.track = null;
  const seq = ++playlistState.seq;
  go('playlist');
  $('pl-title').textContent = item.title || 'Playlist';
  $('pl-meta').textContent = '';
  $('pl-about').textContent = item.about || '';
  $('pl-cover').replaceChildren(musicArt('', item.title));
  $('pl-backdrop').style.backgroundImage = '';
  $('pl-tracks').replaceChildren();
  const holder = el('button', { class: 'watch-btn plain loading', nav: true, onclick: back }, el('span', { class: 'wb-name', textContent: 'Loading the playlist…' }));
  $('pl-play').replaceChildren(holder);
  holder.focus();
  const r = await tv.musicPlaylist(item.id);
  if (screen !== 'playlist' || seq !== playlistState.seq) return;
  if (r.error) {
    $('pl-play').replaceChildren(el('button', { class: 'watch-btn plain', nav: true, textContent: 'Back', onclick: back }));
    $('pl-meta').textContent = r.error === 'unreachable' ? 'ListenBrainz isn\'t answering. Check your internet connection.' : 'Couldn\'t open this playlist.';
    $('pl-play').firstElementChild.focus();
    return;
  }
  const pl = r.ok;
  playlistState.tracks = pl.tracks;
  playlistState.found = [];
  const cover = (pl.tracks.find((t) => t.cover) || {}).cover || '';
  $('pl-cover').replaceChildren(musicArt(cover, pl.title));
  $('pl-backdrop').style.backgroundImage = cover ? `url("${cover}")` : '';
  const mins = Math.round(pl.tracks.reduce((n, t) => n + (t.seconds || 0), 0) / 60);
  $('pl-meta').textContent = `${pl.tracks.length} songs${mins ? `  ·  ${mins} min` : ''}`;
  if (pl.about) $('pl-about').textContent = pl.about;
  $('pl-tracks').replaceChildren(...pl.tracks.map((t, i) => el('button', { class: 'al-track', nav: true, onclick: () => playFromPlaylist(i) },
    el('span', { class: 'n', textContent: String(i + 1) }),
    el('span', { class: 't' }, t.title, el('small', { textContent: `  ·  ${t.artist}` })),
    el('span', { class: 'd', textContent: mmss(t.seconds) }))));
  $('pl-play').firstElementChild.querySelector('.wb-name').textContent = 'Looking for these on your servers…';
  const f = await tv.musicFindSongs(pl.tracks.map((t) => ({ title: t.title, artist: t.artist })));
  if (screen !== 'playlist' || seq !== playlistState.seq) return;
  playlistState.found = f.ok || [];
  const have = playlistState.found.filter(Boolean).length;
  [...$('pl-tracks').children].forEach((row, i) => row.classList.toggle('on-servers', Boolean(playlistState.found[i])));
  const focusWasHere = $('pl-play').contains(document.activeElement);
  $('pl-play').replaceChildren(have
    ? el('button', { class: 'watch-btn mine', nav: true, onclick: () => playFromPlaylist(playlistState.found.findIndex(Boolean)) },
      el('span', { class: 'wb-name', textContent: 'Play from your servers' }), el('small', { textContent: `${have} of ${pl.tracks.length} songs` }))
    : el('button', { class: 'watch-btn plain', nav: true, onclick: () => playFromPlaylist(0) },
      el('span', { class: 'wb-name', textContent: 'Play the first song on YouTube Music' })));
  $('pl-about').textContent = `${pl.about ? `${pl.about}  ` : ''}${have < pl.tracks.length ? 'Songs with a dot are on your servers; the others play on YouTube Music.' : ''}`;
  if (focusWasHere) $('pl-play').firstElementChild.focus();
}

function playFromPlaylist(i) {
  const t = playlistState.tracks[i];
  if (!t) return;
  const found = playlistState.found;
  if (!found[i]) return playOnYouTube('song', t.title, t.artist);
  const list = found.filter(Boolean);
  toast(`Playing ${t.title}…`, 3000);
  tv.musicPlaySongs(list, list.indexOf(found[i])).then((r) => {
    if (r.error) toast(r.error === 'no-mpv' ? 'Playing music needs mpv. Install it from your package manager (Settings → Setup → Apps shows whether it\'s found).' : r.error === 'busy' ? 'Something is already playing.' : 'Couldn\'t play those songs from your servers.', 6000);
  });
}

// ------------------------------------------------------------ Settings → Playback → Music, and the music parts of Setup

function renderMusicSettings(st) {
  musicState.settings = st;
  const list = $('mu-servers');
  list.replaceChildren(...st.servers.map((s) => el('div', { class: 'server' },
    el('div', {}, el('p', { class: 'server-name', textContent: s.name }), el('p', { class: 'server-meta', textContent: `${s.url} · ${s.user}` })),
    el('div', { class: 'server-actions' }, el('button', { class: 'pill quiet', nav: true, textContent: 'Remove', onclick: () => removeMusicServer(s) })))));
  $('mu-services').replaceChildren(...st.services.map((s) => {
    const b = el('button', { class: `pill toggle${s.on ? ' on' : ''}`, nav: true, onclick: async () => { const r = await tv.musicSetService(s.id, !s.on); if (r.ok) renderMusicSettings(r.ok); focusLater(`#mu-services [data-service="${s.id}"]`); } },
      el('span', { textContent: s.name }), el('span', { class: 'switch', 'aria-hidden': 'true' }));
    b.dataset.service = s.id;
    return b;
  }));
  // The picture while music plays.
  const had = document.activeElement && document.activeElement.closest('#mu-visual') ? document.activeElement.dataset.visual : null;
  $('mu-visual').replaceChildren(...(st.visuals || []).map((v) => {
    const b = el('button', { class: `pill${v.id === st.visual ? ' chosen' : ''}`, nav: true, textContent: v.name, onclick: async () => { const r = await tv.musicSetVisual(v.id); if (r.ok) renderMusicSettings(r.ok); } });
    b.dataset.visual = v.id;
    return b;
  }));
  if (had) $('mu-visual').querySelector(`[data-visual="${had}"]`)?.focus();
  $('mu-visual-how').hidden = !st.visualButton;
  $('mu-visual-button').textContent = st.visualButton || '';
  $('mu-show-cover').classList.toggle('on', !st.show || st.show.cover !== false);
  $('mu-show-words').classList.toggle('on', !st.show || st.show.words !== false);
  $('mu-show-lyrics').classList.toggle('on', !st.show || st.show.lyrics !== false);
  $('mu-use-jellyfin').classList.toggle('on', st.useJellyfin);
  $('mu-use-plex').classList.toggle('on', st.usePlex);
  $('mu-use-jellyfin').hidden = !st.jellyfin;
  $('mu-use-plex').hidden = !st.plex;
  $('mu-lb-status').className = `status ${st.listenbrainz ? 'good' : 'none'}`;
  $('mu-lb-status').textContent = st.listenbrainz ? `On · ${st.listenbrainz}` : 'Off';
  $('mu-lb-set').textContent = st.listenbrainz ? 'Change your name' : 'Add your ListenBrainz name';
  $('mu-lb-clear').hidden = !st.listenbrainz;
  $('mu-lf-status').className = `status ${st.lastfm ? 'good' : 'none'}`;
  $('mu-lf-status').textContent = st.lastfm ? `Last.fm · key ${st.lastfm}` : 'ListenBrainz (no key needed)';
  $('mu-lf-setup').textContent = st.lastfm ? 'Change key' : 'Set up Last.fm';
  $('mu-lf-remove').hidden = !st.lastfm;
  // Scrobbling.
  const signedIn = Boolean(st.lastfmUser);
  $('mu-sc-status').className = `status ${signedIn && st.scrobble ? 'good' : 'none'}`;
  $('mu-sc-status').textContent = !st.lastfm ? 'Needs your Last.fm key first'
    : signedIn ? (st.scrobble ? `Scrobbling as ${st.lastfmUser}` : `Signed in as ${st.lastfmUser} · scrobbling off`)
      : st.lastfmSigningIn ? 'Waiting for you to press Allow on Last.fm…' : 'Not signed in';
  $('mu-sc-signin').hidden = signedIn;
  $('mu-sc-signin').textContent = st.lastfm ? 'Sign in to Last.fm' : 'Set up Last.fm';
  $('mu-sc-signout').hidden = !signedIn;
  $('mu-sc-on').hidden = !signedIn;
  $('mu-sc-on').classList.toggle('on', st.scrobble !== false);
  // ListenBrainz.
  $('mu-lbs-status').className = `status ${st.lbUser && st.lbOn ? 'good' : 'none'}`;
  $('mu-lbs-status').textContent = !st.lbUser ? 'Not connected' : st.lbOn ? `Sending your plays to ${st.lbUser}` : `Connected as ${st.lbUser} · sending off`;
  $('mu-lbs-connect').textContent = st.lbUser ? 'Use another token' : 'Connect ListenBrainz';
  $('mu-lbs-disconnect').hidden = !st.lbUser;
  $('mu-lbs-on').hidden = !st.lbUser;
  $('mu-lbs-on').classList.toggle('on', st.lbOn !== false);
  // One switch per server, once either is sending.
  const perServer = ((signedIn && st.scrobble !== false) || (st.lbUser && st.lbOn !== false)) && st.scrobbleServers.length > 0;
  $('mu-sc-servers-label').hidden = !perServer;
  $('mu-sc-servers').hidden = !perServer;
  $('mu-sc-servers').replaceChildren(...(perServer ? st.scrobbleServers : []).map((s) => {
    const b = el('button', {
      class: `pill toggle${s.on ? ' on' : ''}`, nav: true,
      onclick: async () => { const r = await tv.lastfmServer(s.id, !s.on); if (r.ok) renderMusicSettings(r.ok); focusLater(`#mu-sc-servers [data-server="${CSS.escape(s.id)}"]`); },
    }, el('span', { textContent: s.name.includes(s.kind) ? s.name : `${s.name} (${s.kind})` }), el('span', { class: 'switch', 'aria-hidden': 'true' }));
    b.dataset.server = s.id;
    return b;
  }));
  for (const k of ['unofficial', 'tribute', 'appears', 'related']) $(`mu-shelf-${k}`).classList.toggle('on', st.shelves[k] !== false);
  renderMusicFolders();
}
const focusLater = (sel) => requestAnimationFrame(() => document.querySelector(sel)?.focus());

async function renderMusicFolders() {
  const box = $('mu-folders');
  const servers = (musicState.settings && musicState.settings.servers) || [];
  if (!servers.length) { box.replaceChildren(el('p', { class: 'fine', textContent: 'Add a server first.' })); return; }
  const parts = [];
  for (const s of servers) {
    const r = await tv.musicFolders(s.id);
    parts.push(el('p', { class: 'fine', textContent: s.name }));
    if (r.error) { parts.push(el('p', { class: 'note bad', textContent: 'Couldn\'t ask the server for its folders.' })); continue; }
    for (const f of r.ok.all) {
      const on = r.ok.picked.includes(f.id);
      const b = el('button', { class: `pill toggle${on ? ' on' : ''}`, nav: true, onclick: async () => { await tv.musicSetFolder(s.id, f.id, !on); await renderMusicFolders(); focusLater(`#mu-folders [data-folder="${s.id}:${f.id}"]`); } },
        el('span', { textContent: f.name }), el('span', { class: 'switch', 'aria-hidden': 'true' }));
      b.dataset.folder = `${s.id}:${f.id}`;
      parts.push(b);
    }
  }
  box.replaceChildren(...parts);
}

async function addMusicServer() {
  const note = (t, good) => { $('mu-note').textContent = t; $('mu-note').classList.toggle('good', Boolean(good)); };
  const url = await askFor({ label: 'Your server\'s address', eyebrow: 'Music · Add a server', address: true, hint: 'For example my-server:4533 or http://192.168.1.10:4533', placeholder: 'my-server:4533' });
  if (!url) return focusLater('#mu-add');
  const user = await askFor({ label: 'Your user name on it', eyebrow: 'Music · Add a server' });
  if (!user) return focusLater('#mu-add');
  const password = await askFor({ label: `The password for ${user}`, eyebrow: 'Music · Add a server', secret: true });
  if (!password) return focusLater('#mu-add');
  note('Checking…');
  const r = await tv.musicAddServer(url, user, password);
  if (r.error) {
    note({ unauthorized: 'The server didn\'t accept that user name and password.', unreachable: 'Nothing answered at that address.', 'bad-address': 'That doesn\'t look like an address.', 'not-subsonic': 'Something answered, but it isn\'t a Subsonic server (check the address and port).', 'no-token': 'That server can\'t check a scrambled sign-in, only a plain password, which the app doesn\'t keep. If the server can make an app password or API key, use that as the password.' }[r.error] || 'Couldn\'t add the server.');
  } else {
    note('Added. Its albums now show up in the Music tab.', true);
    renderMusicSettings(r.ok);
    musicState.loaded = false; // "New on your servers" next time
  }
  focusLater('#mu-add');
}
async function removeMusicServer(s) {
  const r = await tv.musicRemoveServer(s.id);
  if (r.ok) renderMusicSettings(r.ok);
  musicState.loaded = false;
  focusLater('#mu-add');
}
$('mu-add').addEventListener('click', addMusicServer);
for (const kind of ['jellyfin', 'plex']) {
  $(`mu-use-${kind}`).addEventListener('click', async () => {
    const on = !$(`mu-use-${kind}`).classList.contains('on');
    const r = await tv.musicUse(kind, on);
    if (r.ok) renderMusicSettings(r.ok);
    musicState.loaded = false;
  });
}
$('mu-lb-set').addEventListener('click', async () => {
  const name = await askFor({ label: 'Your ListenBrainz user name', eyebrow: 'Music · Recommendations', value: (musicState.settings && musicState.settings.listenbrainz) || '', hint: 'As it shows on listenbrainz.org (your profile\'s address works too).' });
  if (name == null || !name.trim()) return focusLater('#mu-lb-set');
  $('mu-lb-note').textContent = 'Checking with ListenBrainz…';
  const r = await tv.musicListenBrainz(name);
  $('mu-lb-note').textContent = r.ok ? 'Done. Your playlists are on the Music tab.' : r.error === 'no-user' ? 'ListenBrainz doesn\'t know that name. Check the spelling.' : r.error === 'bad-user' ? 'That doesn\'t look like a ListenBrainz name.' : 'ListenBrainz isn\'t answering. Try again in a moment.';
  $('mu-lb-note').classList.toggle('good', Boolean(r.ok));
  if (r.ok) { renderMusicSettings(r.ok); musicState.loaded = false; }
  focusLater('#mu-lb-set');
});
$('mu-lb-clear').addEventListener('click', async () => {
  const r = await tv.musicListenBrainz('');
  if (r.ok) renderMusicSettings(r.ok);
  $('mu-lb-note').textContent = '';
  musicState.loaded = false;
  focusLater('#mu-lb-set');
});
$('mu-lf-setup').addEventListener('click', () => openSetup('lastfm'));

// ---- Scrobbling to ListenBrainz: the user token, typed (or pasted on the phone) and checked.
const LB_ERRORS = {
  'not-a-token': 'That doesn\'t look like a user token (it\'s 36 letters, numbers and dashes, from your ListenBrainz settings page).',
  'bad-token': 'ListenBrainz didn\'t accept that token. Copy it again from your settings page there.',
  'signed-out': 'ListenBrainz didn\'t accept that token. Copy it again from your settings page there.',
  unreachable: 'Couldn\'t reach ListenBrainz. Check your internet connection.',
  busy: 'ListenBrainz is busy. Try again in a minute.',
};
$('mu-lbs-connect').addEventListener('click', async () => {
  const token = await askFor({ label: 'Your ListenBrainz user token', eyebrow: 'Music · Scrobbling', secret: true, hint: 'On listenbrainz.org: Settings (under your name) → User token. Easiest to paste on your phone.' });
  if (!token || !token.trim()) return focusLater('#mu-lbs-connect');
  $('mu-lbs-note').textContent = 'Checking with ListenBrainz…';
  $('mu-lbs-note').classList.remove('good');
  const r = await tv.lbConnect(token);
  $('mu-lbs-note').textContent = r.ok ? 'Connected. Songs you play from now on go on your ListenBrainz profile.' : LB_ERRORS[r.error] || 'Couldn\'t connect. Try again.';
  $('mu-lbs-note').classList.toggle('good', Boolean(r.ok));
  if (r.ok) { renderMusicSettings(r.ok); musicState.loaded = false; }
  focusLater(r.ok ? '#mu-lbs-on' : '#mu-lbs-connect');
});
$('mu-lbs-on').addEventListener('click', async () => {
  const r = await tv.lbOn(!$('mu-lbs-on').classList.contains('on'));
  if (r.ok) renderMusicSettings(r.ok);
  focusLater('#mu-lbs-on');
});
$('mu-lbs-disconnect').addEventListener('click', async () => {
  const r = await tv.lbDisconnect();
  if (r.ok) renderMusicSettings(r.ok);
  $('mu-lbs-note').textContent = '';
  focusLater('#mu-lbs-connect');
});

// ---- Scrobbling to Last.fm
const LASTFM_ERRORS = {
  'bad-secret': 'Last.fm didn\'t accept that secret. It\'s the "Shared secret" just below your API key, not the key itself.',
  'not-a-key': 'That doesn\'t look like a shared secret (32 letters and numbers).',
  'bad-key': 'Last.fm didn\'t accept your key. Set it up again.',
  unreachable: 'Couldn\'t reach Last.fm. Check your internet connection.',
  busy: 'Last.fm is busy. Try again in a minute.',
};
// Sign in: the shared secret first if it wasn't picked up with the key, then Last.fm's "allow
// access" page opens here; once you press Allow, you're brought back by yourself.
async function lastfmSignIn() {
  const note = (t) => { if ($('mu-sc-note')) $('mu-sc-note').textContent = t || ''; };
  let st = await tv.musicSettings();
  if (!st.ok || !st.ok.lastfm) { openSetup('lastfm'); return; }
  // No secret: the setup explains where it is (shown only once, when the key was made) and how to
  // get one (a new key). Once it's in, Sign in to scrobble works.
  if (!st.ok.lastfmSecret) { openSetup('lastfm', 'secret'); return; }
  note('');
  const r = await tv.lastfmSignIn();
  if (r.error) { note(LASTFM_ERRORS[r.error] || ERRORS.failed); focusLater('#mu-sc-signin'); return; }
  renderMusicSettings(r.ok);
  note('Last.fm\'s page is open: sign in there if it asks, then press Allow. You\'ll come back here by yourself.');
}
$('mu-sc-signin').addEventListener('click', lastfmSignIn);
$('mu-sc-signout').addEventListener('click', async () => {
  const r = await tv.lastfmSignOut();
  if (r.ok) renderMusicSettings(r.ok);
  $('mu-sc-note').textContent = '';
  focusLater('#mu-sc-signin');
});
$('mu-sc-on').addEventListener('click', async () => {
  const r = await tv.lastfmScrobble(!$('mu-sc-on').classList.contains('on'));
  if (r.ok) renderMusicSettings(r.ok);
});
tv.onLastfmSignedIn(async (user) => {
  $('mu-sc-note').textContent = '';
  const st = await tv.musicSettings();
  if (st.ok) renderMusicSettings(st.ok);
  toast(`Signed in to Last.fm as ${user}. Scrobbling is on.`);
  if (screen === 'settings') focusLater('#mu-sc-on');
});
$('mu-lf-remove').addEventListener('click', async () => {
  await tv.setAnyKey('lastfm', '');
  const r = await tv.musicSettings();
  if (r.ok) renderMusicSettings(r.ok);
  focusLater('#mu-lf-setup');
});
for (const k of ['unofficial', 'tribute', 'appears', 'related']) {
  $(`mu-shelf-${k}`).addEventListener('click', async () => {
    const r = await tv.musicShelf(k, !$(`mu-shelf-${k}`).classList.contains('on'));
    if (r.ok) renderMusicSettings(r.ok);
  });
}
// Album art over the picture, the song's details, and lyrics, while music plays.
for (const k of ['cover', 'words', 'lyrics']) {
  $(`mu-show-${k}`).addEventListener('click', async () => {
    const r = await tv.musicSetShow(k, !$(`mu-show-${k}`).classList.contains('on'));
    if (r.ok) renderMusicSettings(r.ok);
  });
}
tv.onMusicChanged((st) => renderMusicSettings(st));
tv.musicSettings().then((r) => { if (r.ok) renderMusicSettings(r.ok); });

// ------------------------------------------------------------ radio

screens.radio = $('screen-radio');
const radio = { tab: 'favorites', list: [], state: null, seq: 0, search: '' };

// A station as a card on the Music tab: OK plays it (next / previous in mpv move along the shelf).
function stationCard(st, list) {
  const card = el('button', { class: 'card m-card station', nav: true, onclick: () => playStation(list, list.indexOf(st)) },
    musicArt(st.logo, st.name), el('span', { class: 'name', textContent: st.name }), el('span', { class: 'sub', textContent: st.about || 'Radio' }));
  card.dataset.key = `station|${st.id}`;
  return card;
}
function radioShelf(state) {
  const list = [...state.favorites, ...state.mine.filter((m) => !state.favorites.some((f) => f.id === m.id))];
  const box = el('section', { class: 'm-shelf' });
  box.dataset.shelf = 'radio';
  box.append(el('h2', { class: 'eyebrow', textContent: 'Radio' }));
  const line = el('div', { class: 'm-line' });
  line.append(el('button', { class: 'card m-card radio-more', nav: true, onclick: () => openRadio(list.length ? 'favorites' : 'popular') },
    el('span', { class: 'm-art' }, el('span', { class: 'm-initials', textContent: '📻' })),
    el('span', { class: 'name', textContent: list.length ? 'All stations' : 'Find stations' }),
    el('span', { class: 'sub', textContent: 'Popular here, SomaFM, search' })));
  for (const st of list) line.append(stationCard(st, list));
  box.append(line);
  return box;
}
// (Put in the Music tab after "New on your servers", or first.)
async function addRadioShelf() {
  const r = await tv.radioState();
  if (!r.ok) return;
  radio.state = r.ok;
  const rows = $('music-rows');
  rows.querySelector('[data-shelf="radio"]')?.remove();
  const yours = rows.querySelector('[data-shelf="yours"]');
  const shelfEl = radioShelf(r.ok);
  if (yours) yours.after(shelfEl); else rows.prepend(shelfEl);
}

const RADIO_TABS = [
  { id: 'favorites', name: '★ Favourites' },
  { id: 'mine', name: 'Your stations' },
  { id: 'recent', name: 'Recently played' },
  { id: 'popular', name: 'Popular' },
  { id: 'ambient', name: 'Ambient' },
  { id: 'somafm', name: 'SomaFM' },
  { id: 'search', name: 'Search' },
  { id: 'countries', name: 'Country' },
];

async function openRadio(tab = 'favorites') {
  const r = await tv.radioState();
  if (r.ok) radio.state = r.ok;
  go('radio');
  renderRadioTabs();
  showRadioTab(tab);
}
function renderRadioTabs() {
  const st = radio.state || {};
  $('radio-tabs').replaceChildren(...RADIO_TABS.filter((t) => t.id !== 'somafm' || st.somafm).map((t) => {
    const b = el('button', { class: `pill${t.id === radio.tab ? ' chosen' : ''}`, nav: true, textContent: t.id === 'popular' && st.country ? `Popular in ${st.country}` : t.name, onclick: () => showRadioTab(t.id, { focusList: true }) });
    b.dataset.tab = t.id;
    return b;
  }));
}

// L1 / R1: the tab before or after, stopping at the ends. (Search is passed over: landing on it
// would ask you to type.)
function stepRadioTab(dir) {
  const tabs = [...$('radio-tabs').children].map((b) => b.dataset.tab).filter((t) => t !== 'search');
  const i = tabs.indexOf(radio.tab);
  const to = tabs[Math.max(0, Math.min(tabs.length - 1, (i < 0 ? 0 : i) + dir))];
  if (to && to !== radio.tab) { if (window.tvSound) window.tvSound('move'); showRadioTab(to); }
}

async function showRadioTab(tab, { focusList = false } = {}) {
  const seq = ++radio.seq;
  radio.tab = tab;
  for (const b of $('radio-tabs').children) b.classList.toggle('chosen', b.dataset.tab === tab);
  const listBox = $('radio-list');
  const note = $('radio-note');
  if (tab === 'search') {
    const q = await askFor({ label: 'Search for a station', eyebrow: 'Radio', value: radio.search, placeholder: 'jazz, BBC, KEXP…', suggest: 'radio' });
    if (seq !== radio.seq) return;
    if (!q) { $('radio-tabs').querySelector('[data-tab="search"]')?.focus(); return; }
    radio.search = q;
  }
  note.textContent = tab === 'countries' ? 'Pick the country for "Popular".' : 'Loading…';
  listBox.replaceChildren();
  $('radio-tabs').querySelector(`[data-tab="${tab}"]`)?.focus();
  if (tab === 'countries') {
    const r = await tv.radioCountries();
    if (seq !== radio.seq) return;
    if (r.error) { note.textContent = 'Radio Browser isn\'t answering. Check your internet connection.'; return; }
    listBox.replaceChildren(el('div', { class: 'iptv-grid radio-countries' }, ...r.ok.map((c) => el('button', {
      class: `pill${radio.state && radio.state.country === c.code ? ' chosen' : ''}`, nav: true,
      onclick: async () => { const s = await tv.radioSetCountry(c.code); if (s.ok) radio.state = s.ok; renderRadioTabs(); showRadioTab('popular', { focusList: true }); },
    }, el('span', { textContent: c.name }), el('small', { textContent: ` ${c.count}` })))));
    if (focusList) listBox.querySelector('.chosen, .pill')?.focus();
    return;
  }
  const r = await tv.radioList(tab, tab === 'search' ? radio.search : null);
  if (seq !== radio.seq) return;
  if (r.error) { note.textContent = 'The station list isn\'t answering. Check your internet connection.'; return; }
  radio.list = r.ok;
  note.textContent = r.ok.length ? ({ favorites: 'Your favourite stations. ☆ beside any station adds it here.', mine: 'Stations you added (Settings → Setup → Radio stations).', recent: 'The stations you\'ve listened to lately, newest first.', popular: `The most played stations in ${(radio.state && radio.state.country) || 'your country'}.`, somafm: 'Listener-supported, ad-free channels from San Francisco.', ambient: 'Calm stations: ambient, drone and chill.', search: `Stations matching “${radio.search}”.` }[tab] || '')
    : ({ favorites: 'No favourites yet. Press ☆ beside a station to add it.', mine: 'Add your own in Settings → Setup → Radio stations.', recent: 'Nothing yet: stations you listen to show up here.', search: `Nothing found for “${radio.search}”.` }[tab] || 'Nothing here.');
  listBox.replaceChildren(...r.ok.map((st, i) => radioRow(st, i, { removable: tab === 'recent' })));
  // Recently played: a way to clear the lot (after asking).
  if (tab === 'recent' && r.ok.length) {
    listBox.prepend(el('div', { class: 'radio-tools' }, el('button', { class: 'pill quiet', nav: true, textContent: 'Clear all', onclick: clearRecentRadio })));
  }
  if (focusList || tab === 'search') listBox.querySelector('.radio-st')?.focus();
}

async function clearRecentRadio() {
  const ok = await askSure({ eyebrow: 'Radio', title: 'Clear your recently played stations?', yes: 'Yes, clear them', no: 'No, keep them', fine: 'Your favourites and your own stations stay as they are.' });
  if (!ok) return;
  const r = await tv.radioRecentClear();
  if (r.error) { toast('Couldn\'t clear them. Try again.', 3000); return; }
  toast('Cleared your recently played stations.', 3000);
  showRadioTab('recent');
  $('radio-tabs').querySelector('[data-tab="recent"]')?.focus();
}

// A station: ☆ to make it a favourite, then the station itself (OK plays it). In Recently played,
// ✕ after it takes it off the list.
function radioRow(st, i, { removable = false } = {}) {
  const fav = el('button', { class: `live-fav${st.favorite ? ' on' : ''}`, nav: true, textContent: st.favorite ? '★' : '☆', title: st.favorite ? 'Remove from favourites' : 'Add to favourites' });
  fav.addEventListener('click', async () => {
    const r = await tv.radioFavorite(st, !st.favorite);
    if (!r.ok) return;
    radio.state = r.ok;
    st.favorite = !st.favorite;
    fav.classList.toggle('on', st.favorite);
    fav.textContent = st.favorite ? '★' : '☆';
    toast(st.favorite ? `Added ${st.name} to your favourites.` : `Took ${st.name} out of your favourites.`, 3000);
    musicState.loaded = false; // the Music tab's Radio shelf, next time
  });
  const logo = el('span', { class: 'logo' }, el('span', { textContent: musicInitials(st.name) }));
  if (st.logo) { const img = el('img', { alt: '', loading: 'lazy', src: st.logo }); img.addEventListener('error', () => img.remove()); logo.append(img); }
  const btn = el('button', { class: 'radio-st', nav: true, onclick: () => playStation(radio.list, i) },
    logo, el('span', { class: 'st-name', textContent: st.name }), el('span', { class: 'st-about', textContent: st.about || '' }));
  const row = el('div', { class: 'radio-row' }, fav, btn);
  if (removable) {
    const x = el('button', { class: 'live-fav radio-x', nav: true, textContent: '✕', title: 'Take it off this list', 'aria-label': `Take ${st.name} off this list` });
    x.addEventListener('click', async () => {
      const r = await tv.radioRecentRemove(st.id);
      if (r.error) return;
      // Stay where you were: the next row's ✕, or the one before.
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      radio.list = r.ok;
      // (Each row plays from the list as it now is.)
      showRadioTab('recent').then(() => {
        const rows = [...$('radio-list').querySelectorAll('.radio-row')];
        const at = next && next.dataset.key ? rows.find((x) => x.dataset.key === next.dataset.key) : null;
        (at ? at.querySelector('.radio-x') : $('radio-list').querySelector('.radio-tools .pill') || $('radio-tabs').querySelector('[data-tab="recent"]'))?.focus();
      });
      toast(`Took ${st.name} off Recently played.`, 3000);
    });
    row.append(x);
  }
  row.dataset.key = st.id;
  return row;
}

async function playStation(list, index) {
  const st = list[index];
  if (!st) return;
  toast(`Tuning in to ${st.name}…`, 3000);
  const r = await tv.radioPlay(list, index);
  if (r.error === 'parental') { toast(''); return; } // (the PIN wasn't given)
  if (r.error) toast(r.error === 'no-mpv' ? 'Radio plays in mpv. Install it from your package manager (Settings → Setup → Apps shows whether it\'s found).' : r.error === 'busy' ? 'Something is already playing.' : 'Couldn\'t play that station.', 6000);
}

// Settings → Setup → Radio stations.
function renderRadioSettings(st) {
  radio.state = st;
  $('ra-mine').replaceChildren(...st.mine.map((s) => el('div', { class: 'server' },
    el('div', {}, el('p', { class: 'server-name', textContent: s.name }), el('p', { class: 'server-meta', textContent: s.url })),
    el('div', { class: 'server-actions' }, el('button', { class: 'pill quiet', nav: true, textContent: 'Remove', onclick: async () => { const r = await tv.radioRemove(s.id); if (r.ok) renderRadioSettings(r.ok); musicState.loaded = false; focusLater('#ra-add'); } })))));
  $('ra-somafm').classList.toggle('on', st.somafm);
}
$('ra-add').addEventListener('click', async () => {
  const url = await askFor({ label: 'The station\'s address', eyebrow: 'Radio · Add a station', address: true, hint: 'A stream, or an M3U or PLS playlist. Paste it from your phone.', placeholder: 'https://…' });
  if (!url) return focusLater('#ra-add');
  const name = await askFor({ label: 'What to call it', eyebrow: 'Radio · Add a station', suggest: 'words' });
  const r = await tv.radioAdd(name || '', url);
  $('ra-note').textContent = r.ok ? 'Added. It\'s on the Music tab\'s Radio shelf.' : r.error === 'bad-address' ? 'That needs to be a web address starting with http:// or https://.' : 'Couldn\'t add the station.';
  $('ra-note').classList.toggle('good', Boolean(r.ok));
  if (r.ok) { renderRadioSettings(r.ok); musicState.loaded = false; }
  focusLater('#ra-add');
});
$('ra-somafm').addEventListener('click', async () => {
  const r = await tv.radioSomafm(!$('ra-somafm').classList.contains('on'));
  if (r.ok) renderRadioSettings(r.ok);
});
tv.radioState().then((r) => { if (r.ok) renderRadioSettings(r.ok); });
// (Fresh each time you open those Settings: stations and favourites change on the Radio page.)
document.addEventListener('focusin', (e) => {
  if (screen !== 'settings' || !e.target.closest('.s-panel[data-tab="music"] .s-rail')) return;
  tv.radioState().then((r) => { if (r.ok) renderRadioSettings(r.ok); });
});

// ------------------------------------------------------------ a party (Music tab → Start a party)
//
// Guests scan the big code and add songs from their phones; the small code is the host's own,
// to run the queue from a phone while mpv is in front. Here: what's playing, songs waiting for
// an OK, what's next (▲ moves one up, Next plays it next, ✕ takes it out) and the rules. B leaves
// this screen with the party still going; only End the party ends it.
const partyUi = { st: null };

async function openParty() {
  go('party');
  const r = await tv.partyStart();
  if (r.error) {
    toast(r.error === 'no-network' ? 'A party needs this computer on your Wi-Fi, so phones can reach it.' : 'Couldn\'t start the phones\' page.', 6000);
  } else {
    $('pt-qr').innerHTML = r.ok.links.guestQr; // (SVGs the app made itself from its own addresses)
    $('pt-host-qr').innerHTML = r.ok.links.hostQr;
    $('pt-address').textContent = 'Phones need the same Wi-Fi as this computer.';
  }
  renderParty(r.ok || r.state);
  focusLater(partyUi.st && partyUi.st.queue.length ? '#pt-queue .pill' : '#pt-end');
}
$('open-party').addEventListener('click', openParty);

function partyRow(x, buttons) {
  const row = el('div', { class: 'pt-row' },
    el('div', { class: 'what' }, el('div', { class: 't', textContent: x.title }), el('div', { class: 's', textContent: [x.artist, `for ${x.by}`].filter(Boolean).join(' · ') })));
  for (const [label, action, yes] of buttons) {
    const b = el('button', { class: 'pill', nav: true, textContent: label, onclick: async () => renderParty(await tv.partyHost(action, x.id, yes)) });
    b.dataset.k = `${action}:${x.id}:${yes ? 1 : 0}`;
    row.append(b);
  }
  return row;
}

function renderParty(st) {
  if (!st) return;
  partyUi.st = st;
  $('open-party').textContent = st.on ? 'Party: who\'s next' : 'Start a party';
  if (screen !== 'party') return;
  // Keep the highlight on the same button (or near it) as the lists change.
  const was = document.activeElement && document.activeElement.dataset.k;
  const wasList = document.activeElement && document.activeElement.closest('.pt-list');
  $('pt-now').textContent = st.now ? st.now.title : 'Nothing yet';
  $('pt-now-sub').textContent = st.now ? [st.now.artist, `added by ${st.now.by}`].filter(Boolean).join('  ·  ') : 'Songs start as soon as someone adds one.';
  $('pt-play').hidden = !(st.held && st.queue.length && !st.playing);
  const waiting = st.waiting || [];
  $('pt-waiting-head').hidden = !waiting.length;
  $('pt-waiting').replaceChildren(...waiting.map((x) => partyRow(x, [['OK', 'approve', true], ['No', 'approve', false]])));
  $('pt-next-head').textContent = st.queue.length ? `Up next · ${st.queue.length}` : 'Up next';
  $('pt-queue').replaceChildren(...(st.queue.length
    ? st.queue.map((x, i) => partyRow(x, [...(i > 0 ? [['▲', 'up'], ['Next', 'next']] : []), ['✕', 'remove']]))
    : [el('p', { class: 'pt-empty', textContent: 'Nothing yet: scan the code to add a song.' })]));
  for (const b of $('pt-cap').children) b.classList.toggle('chosen', Number(b.dataset.cap) === st.settings.cap);
  $('pt-approve').classList.toggle('on', st.settings.approve);
  $('pt-clean').classList.toggle('on', st.settings.clean);
  $('pt-karaoke').classList.toggle('on', st.settings.karaoke);
  if (was && !document.activeElement.isConnected) {
    const same = document.querySelector(`#screen-party [data-k="${CSS.escape(was)}"]`);
    (same || (wasList && wasList.querySelector('.pill')) || $('pt-end')).focus();
  }
}
tv.onPartyChanged(renderParty);
tv.partyState().then(renderParty);
$('pt-play').addEventListener('click', async () => renderParty(await tv.partyPlay()));
$('pt-end').addEventListener('click', async () => {
  if (!(await askSure({ eyebrow: 'Party', title: 'End the party?', yes: 'End it', no: 'Keep going', fine: 'The queue is emptied, the music stops, and the guests\' page closes.' }))) return focusLater('#pt-end');
  renderParty(await tv.partyEnd());
  back();
});
$('pt-cap').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cap]');
  if (b) renderParty(await tv.partySet({ cap: Number(b.dataset.cap) }));
});
for (const k of ['approve', 'clean', 'karaoke']) {
  $(`pt-${k}`).addEventListener('click', async () => renderParty(await tv.partySet({ [k]: !partyUi.st.settings[k] })));
}

// ------------------------------------------------------------ the Music Library tab
//
// Everything on one of your music servers: artists, album artists, albums, albums by year, or
// genres (then a genre's albums). Down the left, A–Z (or the decades, for years) jumps there. The
// whole list comes at once (sorted by main); cards are added 60 at a time as you go down, so a
// big library never makes the page wait.
const ml = { servers: [], serverId: null, by: 'albums', genre: null, items: [], shown: 0, lastHead: null, seq: 0, genreCard: null };
const ML_CHUNK = 60;
const ML_LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const mlYears = () => ml.by === 'years' && !ml.genre;
// Which button down the side a card belongs to, and the heading over it in the grid.
function mlRailOf(x) {
  if (mlYears()) { const y = Number(x.year); return y ? `${Math.floor(y / 10) * 10}s` : 'No year'; }
  const ch = (x.key || '').charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}
const mlHeadOf = (x) => (mlYears() ? (x.year || 'No year') : mlRailOf(x));

function mlCard(x) {
  if (x.kind !== 'genre') return musicCard(x);
  const card = el('button', { class: 'card m-card ml-genre', nav: true, onclick: () => openMlGenre(x.name, card) },
    musicArt(null, x.name), el('span', { class: 'name', textContent: x.name }),
    el('span', { class: 'sub', textContent: x.albums ? `${x.albums} album${x.albums === 1 ? '' : 's'}` : 'Genre' }));
  card.dataset.key = `genre|${x.name}`;
  return card;
}

// The next cards, with a heading wherever the letter (or year) changes.
function mlMore() {
  const grid = $('ml-grid');
  const stop = Math.min(ml.items.length, ml.shown + ML_CHUNK);
  for (let i = ml.shown; i < stop; i++) {
    const x = ml.items[i];
    const head = mlHeadOf(x);
    if (head !== ml.lastHead) { ml.lastHead = head; grid.append(el('h3', { class: 'letter-head', textContent: head })); }
    const card = mlCard(x);
    card.dataset.rail = mlRailOf(x);
    grid.append(card);
  }
  ml.shown = stop;
}
// Cards from the nth one on (where a letter starts), the grid back at the top.
function mlFrom(n) {
  const grid = $('ml-grid');
  grid.replaceChildren();
  grid.scrollTop = 0;
  ml.shown = n; ml.lastHead = null;
  mlMore();
  while (ml.shown < ml.items.length && grid.scrollHeight <= grid.clientHeight + 300) mlMore();
}
$('ml-grid').addEventListener('focusin', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  for (const b of $('ml-rail').children) b.classList.toggle('here', b.dataset.rail === card.dataset.rail);
  const cards = $('ml-grid').querySelectorAll('.card');
  if ([...cards].indexOf(card) > cards.length - 25) mlMore();
});
$('ml-grid').addEventListener('scroll', () => {
  const g = $('ml-grid');
  if (g.scrollTop + g.clientHeight > g.scrollHeight - 600) mlMore();
});

// Down the side: A–Z (every letter, as in the Video Library), or the decades the albums are from.
function mlRail() {
  const keys = mlYears() ? [...new Set(ml.items.map(mlRailOf))] : ML_LETTERS;
  $('ml-rail').classList.toggle('years', mlYears());
  $('ml-rail').replaceChildren(...keys.map((k) => {
    const b = el('button', { nav: true, textContent: k === 'No year' ? '?' : k, onclick: () => mlJump(k) });
    b.dataset.rail = k;
    if (mlYears()) b.title = k;
    return b;
  }));
}
// Jump to a letter: its first card, or the next letter that has one.
function mlJump(k) {
  const order = mlYears() ? [...$('ml-rail').children].map((b) => b.dataset.rail) : ML_LETTERS;
  const from = order.indexOf(k);
  let n = -1;
  for (let j = from; j < order.length && n < 0; j++) n = ml.items.findIndex((x) => mlRailOf(x) === order[j]);
  if (n < 0) return;
  mlFrom(n);
  $('ml-grid').querySelector('.card')?.focus();
}

async function loadMusicLibrary(focus) {
  const seq = ++ml.seq;
  $('ml-genre').hidden = !ml.genre;
  $('ml-genre').textContent = ml.genre ? `‹ All genres · ${ml.genre}` : '';
  for (const b of $('ml-by').children) b.classList.toggle('chosen', b.dataset.by === ml.by);
  ml.items = []; ml.shown = 0;
  $('ml-rail').replaceChildren();
  $('ml-grid').replaceChildren(el('p', { class: 'grid-note', textContent: 'Loading…' }));
  const r = await tv.musicLibrary({ serverId: ml.serverId, by: ml.by, genre: ml.genre });
  if (seq !== ml.seq) return;
  if (r.error) {
    $('ml-grid').replaceChildren(el('p', { class: 'grid-note', textContent: r.error === 'unreachable' ? 'Your server isn\'t answering.' : ERRORS[r.error] || ERRORS.failed }));
    return;
  }
  ml.items = r.ok;
  mlRail();
  mlFrom(0);
  if (!ml.items.length) $('ml-grid').append(el('p', { class: 'grid-note', textContent: 'Nothing here.' }));
  if (focus) ($('ml-grid').querySelector('.card') || $('ml-by').querySelector('.chosen')).focus();
}

async function showMusicLibrary(focus) {
  const servers = await tv.musicLibraryServers();
  if (view !== 'musiclib') return;
  const none = !servers.length;
  $('ml-empty').hidden = !none;
  for (const part of $('view-musiclib').querySelectorAll('.lib-bar, .lib-body')) part.hidden = none;
  if (none) { ml.servers = []; if (focus) $('ml-setup').focus(); return; }
  const changed = servers.map((x) => x.id).join() !== ml.servers.map((x) => x.id).join();
  ml.servers = servers;
  if (!servers.some((x) => x.id === ml.serverId)) ml.serverId = servers[0].id;
  if (changed) {
    $('ml-servers').replaceChildren(...servers.map((x) => {
      const b = el('button', { class: `pill${x.id === ml.serverId ? ' chosen' : ''}`, nav: true, textContent: x.name });
      b.addEventListener('click', () => {
        ml.serverId = x.id; ml.genre = null;
        for (const y of $('ml-servers').children) y.classList.toggle('chosen', y === b);
        loadMusicLibrary(false);
      });
      return b;
    }));
    await loadMusicLibrary(focus);
  } else if (focus) {
    ($('ml-grid').querySelector('.card') || $('ml-by').querySelector('.chosen')).focus();
  }
}

for (const b of $('ml-by').children) {
  b.addEventListener('click', () => { ml.by = b.dataset.by; ml.genre = null; loadMusicLibrary(false); });
}
function openMlGenre(name, card) {
  ml.genre = name; ml.genreCard = card && card.dataset.key;
  loadMusicLibrary(true);
}
// Back from a genre's albums to the genres, with the genre lit.
async function leaveMlGenre() {
  const was = ml.genreCard;
  ml.genre = null;
  await loadMusicLibrary(false);
  const at = ml.items.findIndex((x) => `genre|${x.name}` === was);
  while (at >= ml.shown && ml.shown < ml.items.length) mlMore(); // (the whole list, down to it)
  ($('ml-grid').querySelector(`.card[data-key="${CSS.escape(was || '')}"]`) || $('ml-grid').querySelector('.card') || $('ml-by').querySelector('.chosen'))?.focus();
}
$('ml-genre').addEventListener('click', leaveMlGenre);
$('ml-setup').addEventListener('click', () => openSettings({ focus: 'mu-add' }));
