'use strict';

const $ = (id) => document.getElementById(id);
const IMG = 'https://image.tmdb.org/t/p/';

let services = [];

// ------------------------------------------------------------ helpers

// Readable text on any brand colour: dark text on light colours, white on dark ones.
function textFor(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0b0b10' : '#ffffff';
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') for (const [p, val] of Object.entries(v)) node.style.setProperty(p, val);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'nav') node.dataset.nav = '';
    else node[k] = v;
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

const ERRORS = {
  'no-key': 'Search needs a free key from TMDB. Set it up once in Settings; you can paste it in from your phone.',
  'bad-key': 'TMDB stopped accepting your saved key. Set a new one in Settings.',
  'not-a-key': 'That doesn\'t look like a TMDB key. Copy the API Read Access Token, the long one.',
  failed: 'Couldn\'t reach TMDB. Check your connection and try again.',
  parental: 'Parental controls hide this title.',
};

// ------------------------------------------------------------ screens

const screens = {
  home: $('screen-home'), search: $('screen-search'), detail: $('screen-detail'),
  settings: $('screen-settings'), ask: $('screen-ask'),
  qr: $('screen-qr'), sure: $('screen-sure'), episodes: $('screen-episodes'), epfound: $('screen-epfound'), choose: $('screen-choose'), update: $('screen-update'), slots: $('screen-slots'), more: $('screen-more'), setup: $('screen-setup'), allgenres: $('screen-allgenres'), iptv: $('screen-iptv'),
};
let screen = 'home';
const trail = []; // { screen, focus } to step back through

// Fewer animations: Settings → Interface → Screen → Animations off, or the system's "reduce motion".
const lessMotion = () => document.body.classList.contains('less-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;

// Trailers on Home and on a title's page (see playTrailer); leaving the screen stops its one.
const trailer = { how: 'muted', page: 'sound', wait: null, spots: { hero: { frame: null, giveUp: null, layer: null }, detail: { frame: null, giveUp: null, layer: null } } };
const updateOffer = { pending: null }; // a new version waiting to be offered (see offerUpdate)
// Screens that open from Settings without leaving it (typing, setups, questions).
const SETTINGS_SIDE = new Set(['settings', 'ask', 'setup', 'slots', 'sure', 'qr', 'choose', 'update']);
function show(name) {
  // Leaving Settings locks it again (with parental controls on, the PIN opens it each time).
  if (screen === 'settings' && !SETTINGS_SIDE.has(name)) tv.parentalLeftSettings();
  if (name !== 'home') stopTrailer('hero');
  if (name !== 'detail') stopTrailer('detail');
  for (const [key, node] of Object.entries(screens)) node.hidden = key !== name;
  if (updateOffer.pending) setTimeout(offerUpdate, 400); // (after typing or a setup, say)
  // A new screen gets the theme's "screen" sound (the keyboard has its own sounds).
  if (name !== screen && name !== 'ask' && window.tvSound) window.tvSound('screen');
  screen = name;
  if (name === 'home') fitTop();
}

function go(name) {
  trail.push({ screen, focus: document.activeElement });
  show(name);
}

function back() {
  if (screen === 'ask') { askKeys.handle('back'); return true; }
  if (screen === 'choose') { finishChoose(null); return true; }
  if (screen === 'sure') { finishSure(false); return true; }
  if (screen === 'update') { finishUpdateOffer(false); return true; }
  if (screen === 'slots') { finishSlots(0); return true; }
  if (screen === 'search' && search.person) {
    // Leave a person's filmography, back to the plain results.
    const from = search.personCard;
    search.person = null;
    renderResults(search.results, labelFor(search.query), search.onLive);
    if (from && from.isConnected) from.focus();
    else tvNav.focusFirst();
    return true;
  }
  if (screen === 'settings') {
    // B steps back: from a section's options to the section menu, then out of Settings.
    const a = document.activeElement;
    const panel = document.querySelector(`#screen-settings .s-panel[data-tab="${settingsTab}"]`);
    if (a && a.closest('.s-group') && !panel.classList.contains('single')) {
      panel.querySelector('.rail-item.chosen')?.focus();
      return true;
    }
    rememberSettingsPlace();
  }
  // Any tab but its side's Home: B goes straight back to that Home (from a genre's albums in the
  // Music Library, first back to the genres).
  if (screen === 'home' && view !== SIDES[side][0]) {
    if (view === 'musiclib' && ml.genre) { leaveMlGenre(); return true; }
    setView(SIDES[side][0]);
    return true;
  }
  const prev = trail.pop();
  if (!prev) return false;
  if (screen === 'settings') leaveSettings();
  if (screen === 'setup') leaveSetup();
  // Back from a title opened from another title's More like this: that title again, its card lit.
  if (prev.reopen) { likeFocus = prev.reopenCard; openDetail(prev.reopen, { again: true }); return true; }
  // Back from another version of an album: the version you were on, that button lit.
  if (prev.reopenAlbum) { openAlbum(prev.reopenAlbum, { again: true, focusCopy: prev.reopenAlbumFocus }); return true; }
  show(prev.screen);
  if (settings.overService) {
    // Opened from the menu while watching: back to the menu (B again closes it).
    settings.overService = false;
    tv.action('settings-to-menu');
    return true;
  }
  if (prev.focus && prev.focus.isConnected) prev.focus.focus();
  else tvNav.focusFirst();
  return true;
}

document.addEventListener('tvback', (e) => {
  if (back()) e.preventDefault();
});

// ------------------------------------------------------------ home

function tick() {
  const now = new Date();
  $('clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const h = now.getHours();
  $('greeting').textContent = h < 5 ? 'Up late?' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  fitTop();
}
// The greeting only shows when it fits beside the tabs and the clock.
function fitTop() {
  const top = document.querySelector('#screen-home .top');
  if (!top || !top.offsetParent) return;
  top.classList.remove('tight');
  const left = top.querySelector('.top-left');
  if (top.scrollWidth > top.clientWidth + 1 || (left && left.scrollWidth > left.clientWidth + 1)) top.classList.add('tight');
}
window.addEventListener('resize', fitTop);
document.fonts.ready.then(() => fitTop());
// (Also whenever the tabs change width: other names on the Music side, key names on a keyboard.)
if (window.ResizeObserver) new ResizeObserver(() => fitTop()).observe($('tabs'));

async function renderHome() {
  services = await tv.services(); // still needed: which "Watch on" buttons a title gets
  $('open-search').addEventListener('click', openSearch);
  $('open-settings').addEventListener('click', openSettings);
  // "Set up …" goes straight to the setting that does it, not wherever Settings was left.
  const setUpSearch = () => openSettings({ focus: 's-phone' });
  $('results-setup').addEventListener('click', setUpSearch);
  $('home-setup').addEventListener('click', () => ($('home-empty').classList.contains('welcome') ? startWizard() : setUpSearch()));
  $('genres-setup').addEventListener('click', setUpSearch);
  $('lib-setup').addEventListener('click', () => openSettings({ focus: 'jf-add' }));
  $('open-search').focus();
  await loadRows();
}

// A message that shows for a few seconds at the bottom of the screen.
let toastTimer = null;
tv.onToast((text) => toast(String(text || ''), 9000));
function toast(text, ms = 6000) {
  clearTimeout(toastTimer);
  $('toast').textContent = text || '';
  $('toast').hidden = !text;
  if (text) toastTimer = setTimeout(() => { $('toast').hidden = true; }, ms);
}

const cardKey = (item) => (item.kind === 'jf' ? `jf:${item.serverId}:${item.item.id}` : `${item.kind}:${item.id}`);

const ARROW_RIGHT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const ARROW_BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>';

// Rows of things to watch: your servers' (Jump back in, Up next if it's on, new films and series),
// then suggestions from TMDB.
// Each row ends in a card with "More" (the whole list, as a big grid) and "Back to the start".
let rowsSeq = 0;
// While Home loads: placeholder rows (and a placeholder big panel), shaped by the layout like real
// ones. They can't be selected, so you can still move around the tabs, search and Settings.
let skeletonFocus = null;
function showSkeleton() {
  const rows = $('rows');
  if (rows.querySelector('.card') || rows.querySelector('.skeleton')) return;
  const line = (w) => el('span', { class: 'skeleton-line', style: { width: w } });
  const titles = ['Jump back in', 'New films', 'Trending', 'Popular'];
  rows.replaceChildren(...titles.slice(0, 3).map((t, r) => {
    const cards = el('div', { class: 'row-cards' });
    for (let i = 0; i < 10; i++) {
      cards.append(el('div', { class: 'card skeleton', style: { 'animation-delay': `${(r * 10 + i) * 40}ms` } },
        el('span', { class: 'poster' }), line(`${60 + ((i * 37) % 30)}%`), line(`${35 + ((i * 23) % 25)}%`)));
    }
    const section = el('section', { class: 'row skeleton' }, el('h2', { class: 'eyebrow' }, line(`${7 + r * 2}rem`)), cards);
    section.dataset.title = t;
    return section;
  }));
  if (heroOn() && !heroKey) {
    $('hero').classList.add('loading');
    $('hero-row').replaceChildren(line('8rem'));
    $('hero-title').replaceChildren(line('18rem'));
    $('hero-meta').replaceChildren(line('12rem'));
    $('hero-overview').replaceChildren(line('28rem'), el('br'), line('22rem'));
    $('hero-chips').replaceChildren(line('6rem'), line('7rem'), line('5rem'));
  }
  layoutRows();
  const nowhere = !document.activeElement || document.activeElement === document.body || !document.activeElement.offsetParent;
  if (screen === 'home' && view === 'home' && nowhere) {
    const tab = document.querySelector('#tabs .tab.chosen') || document.querySelector('#tabs .tab');
    if (tab) { tab.focus(); skeletonFocus = tab; }
  }
}

async function loadRows() {
  const seq = ++rowsSeq;
  showSkeleton();
  const res = await tv.browseHome();
  if (seq !== rowsSeq) return;
  const rows = $('rows');
  const focused = rows.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focused && focused.dataset.key;
  const focusRow = focused && focused.closest('.row') && focused.closest('.row').dataset.title;
  const scroll = rows.scrollTop;
  rows.replaceChildren();
  $('hero').classList.remove('loading');
  const list = (res.ok && res.ok.rows) || [];
  const problem = res.error || (res.ok && res.ok.tmdbError);
  tmdbWorks = !problem || !['no-key', 'bad-key'].includes(problem);
  for (const row of list) rows.append(renderRow(row));
  const empty = $('home-empty');
  empty.hidden = !problem;
  if (problem) {
    // Nothing set up at all yet: a welcome, and the setup wizard.
    const fresh = problem === 'no-key' && !list.length;
    $('home-empty').classList.toggle('welcome', fresh);
    $('home-empty-title').textContent = fresh ? 'Welcome to SOFA King' : 'Find something to watch';
    $('home-empty-text').textContent = fresh
      ? 'Let\'s get you set up. The setup wizard goes one step at a time, with instructions for each: search, your own servers, live TV, radio and music, and how the app looks. Your phone can do the typing: just scan a code. Anything you don\'t use, skip.'
      : ERRORS[problem] || ERRORS.failed;
    $('home-setup').textContent = fresh ? 'Let\'s get set up' : 'Set up search';
    $('home-setup').hidden = problem !== 'no-key' && problem !== 'bad-key';
    if (fresh && screen === 'home' && view === 'home' && (document.activeElement === document.body || document.activeElement === $('open-search') || (skeletonFocus && document.activeElement === skeletonFocus))) $('home-setup').focus();
  }
  rows.scrollTop = scroll;
  layoutRows();
  if (heroOn()) {
    // Big view: something in it from the start, and the first card selected (the search box
    // is the magnifier at the top in this layout).
    const first = rows.querySelector('.card');
    if (first && !heroKey) showHero(first.tvItem, first.closest('.row').dataset.title);
    const untouched = document.activeElement === document.body || document.activeElement === $('open-search') || (skeletonFocus && document.activeElement === skeletonFocus);
    if (first && !focused && untouched && screen === 'home' && view === 'home') first.focus();
  }
  skeletonFocus = null;
  if (focused) {
    // Keep your place after a refresh (e.g. back from mpv).
    // (The same row first: a new film you're partway through is in two of them.)
    const sameRow = focusRow && [...rows.querySelectorAll('.row:not(.ghost)')].find((r) => r.dataset.title === focusRow);
    const find = (box) => box && focusKey && box.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
    const same = find(sameRow) || find(rows);
    (same || (sameRow && sameRow.querySelector('[data-nav]')) || $('open-search')).focus();
  }
}

function renderRow(row) {
  const cards = el('div', { class: 'row-cards' });
  cards.dataset.row = '';
  for (const item of row.items) cards.append(resultCard(item));
  if (row.items.length) {
    // More is the last stop in a row; one more step and the row loops back to its first title.
    const more = el('button', { class: 'more-btn', nav: true, title: 'More', onclick: () => openMore(row) });
    more.innerHTML = ARROW_RIGHT;
    more.append(el('span', { class: 'tip', textContent: 'More' }));
    cards.append(el('div', { class: 'row-end' }, more));
  }
  const section = el('section', { class: 'row' }, el('h2', { class: 'eyebrow', textContent: row.title }), cards);
  section.dataset.title = row.title;
  return section;
}

// A Jellyfin card: a show opens its episodes; anything else plays (asking first if you're partway in).
let tmdbWorks = true;

// A Jellyfin card opens its title's page, with a Resume (or Play next) button at the front.
// Without a TMDB match (or key), it goes straight to the episodes, or plays.
function openJfCard(c) {
  const it = c.item;
  if (c.tmdb && tmdbWorks) {
    const partway = it.position > 30 && !it.played;
    const resume = it.type === 'Episode' || (it.type === 'Movie' && partway) ? c : null;
    return openDetail({ kind: c.tmdb.kind, id: c.tmdb.id, title: c.title, resume });
  }
  if (it.type === 'Series') {
    return openEpisodes({ serverId: c.serverId, serverName: c.serverName, itemId: it.id, name: it.name });
  }
  playJellyfin(c.serverId, it, toast);
}

// ------------------------------------------------------------ views (L1 / R1)

const VIEWS = ['home', 'live', 'music', 'genres', 'library', 'musiclib'];
let view = 'home';
// Video and Music: two homes, each with its own tabs; the switch at the start of the tab bar
// goes between them (back to the tab you were on there), and the app opens on the one you used last.
const SIDES = { video: ['home', 'live', 'genres', 'library'], music: ['music', 'musiclib'] };
const sideOf = (v) => (SIDES.music.includes(v) ? 'music' : 'video');
let side = 'video';
const sideLast = { video: 'home', music: 'music' };
function setSide(s) {
  if (!SIDES[s] || s === side) return;
  setView(sideLast[s], { focus: false });
  document.querySelector(`#side-switch [data-side="${s}"]`)?.focus();
}
for (const b of document.querySelectorAll('#side-switch .side')) b.addEventListener('click', () => setSide(b.dataset.side));
// (Opening on Music when that's where you were: once everything below has loaded.)
setTimeout(() => { let s0 = null; try { s0 = localStorage.getItem('side'); } catch { /* fine */ } if (s0 === 'music' && screen === 'home') setView('music'); }, 0);

let viewSeq = 0;
function setView(name, { focus = true } = {}) {
  if (name !== 'home') stopTrailer('hero');
  if (name !== view && window.tvSound) window.tvSound('screen');
  view = name;
  side = sideOf(name);
  sideLast[side] = name;
  try { localStorage.setItem('side', side); } catch { /* fine */ }
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== name;
  for (const t of document.querySelectorAll('#tabs .tab')) { t.classList.toggle('chosen', t.dataset.view === name); t.hidden = !SIDES[side].includes(t.dataset.view); }
  for (const b of document.querySelectorAll('#side-switch .side')) b.classList.toggle('chosen', b.dataset.side === side);
  fitTop();
  if (name === 'live') showLive(focus);
  else if (name === 'genres' || name === 'library' || name === 'music' || name === 'musiclib') {
    // (Loaded once you've stopped on the tab for a moment, so flicking past it never waits.)
    const seq = (viewSeq += 1);
    if (focus) $('tabs').querySelector('.tab.chosen')?.focus({ preventScroll: true });
    setTimeout(() => {
      if (view !== name || seq !== viewSeq) return;
      const onTabs = $('tabs').contains(document.activeElement) || document.activeElement === document.body;
      ({ genres: showGenres, library: showLibrary, music: showMusic, musiclib: showMusicLibrary })[name](focus && onTabs);
    }, 160);
  }
  else if (focus) {
    const first = $('rows').querySelector('.card');
    (first || $('open-search')).focus();
  }
}

for (const t of document.querySelectorAll('#tabs .tab')) t.addEventListener('click', () => setView(t.dataset.view));

// On a keyboard: Ctrl with ◀ ▶ (or Ctrl+Tab) does what L1 and R1 do, / what Select does. (Tab opens
// the menu: main.js.)
document.addEventListener('keydown', (e) => {
  if (e.altKey || e.metaKey) return;
  const tab = e.key === 'Tab';
  if (tab || (e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.ctrlKey && screen !== 'ask') viewStep(tab ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.key === '/' && !e.ctrlKey && !['ask', 'search'].includes(screen) && !(screen === 'settings' && settingsTab === 'find')) {
    e.preventDefault();
    tv.action('select');
  }
}, true);
// Whether Backspace takes a letter off here (else it's Back: nav.js).
window.tvTypes = () => {
  const a = document.activeElement;
  if (screen === 'ask' || (a && a.closest('input, textarea'))) return true;
  if (screen === 'search') return Boolean(search.query) && !search.person && !(a && a.closest('#results'));
  return screen === 'settings' && settingsTab === 'find' && Boolean(settingsFind.query);
};
tv.onViewStep((dir) => viewStep(dir));
function viewStep(dir) {
  if (screen === 'episodes') return stepSeason(dir);
  if (screen === 'settings') return stepSettingsTab(dir);
  if (screen === 'radio' && typeof stepRadioTab === 'function') return stepRadioTab(dir);
  if (screen !== 'home') return;
  const list = SIDES[side];
  const i = Math.max(0, Math.min(list.length - 1, list.indexOf(view) + dir));
  if (list[i] !== view) setView(list[i]);
}

// ------------------------------------------------------------ endless grids
//
// A grid that loads the next page when you get near the bottom. fetchPage(n) -> { ok: { items, more } }.

// skip(item): leave it out (counted in f.skipped); more pages load to make up for it.
function makeFeed(grid, fetchPage, { letters = false, onLetter = null, skip = null } = {}) {
  const f = { page: 0, more: true, loading: false, gen: 0, last: null, seen: new Set(), count: 0, skipped: 0 };
  const letterOf = (item) => {
    const ch = ((item.item && item.item.sortName) || item.title || '').trim().charAt(0).toUpperCase();
    return /[A-Z]/.test(ch) ? ch : '#';
  };
  f.reset = () => {
    Object.assign(f, { page: 0, more: true, loading: false, last: null, seen: new Set(), count: 0, skipped: 0, kinds: null });
    f.gen += 1;
    grid.replaceChildren();
    grid.scrollTop = 0;
  };
  // Shimmering stand-in cards while a page loads: a screenful for the first, a few at the end
  // after that (owner: an opening list just looked blank).
  f.waiting = () => {
    if (grid.querySelector('.feed-wait')) return;
    grid.append(...standIns(grid.querySelector('.card:not(.skeleton)') ? 6 : 18, 'feed-wait'));
  };
  const stopWaiting = () => { for (const x of grid.querySelectorAll('.feed-wait')) x.remove(); };
  f.load = async () => {
    if (f.loading || !f.more) return;
    f.loading = true;
    const gen = f.gen;
    f.waiting();
    const res = await fetchPage(f.page + 1);
    if (gen !== f.gen) return;
    stopWaiting();
    f.loading = false;
    if (res.error) {
      f.more = false;
      grid.append(el('p', { class: 'grid-note', textContent: ERRORS[res.error] || 'Couldn’t load more.' }));
      return;
    }
    f.page += 1;
    f.more = res.ok.more;
    if (res.ok.kinds) f.kinds = res.ok.kinds;
    let nth = 0;
    for (const item of res.ok.items) {
      const key = cardKey(item);
      if (f.seen.has(key)) continue; // lists shift a little between pages
      f.seen.add(key);
      if (skip && skip(item)) { f.skipped += 1; continue; }
      const card = resultCard(item);
      card.style.setProperty('--i', String(nth++)); // (each page's pictures rise in one after another)
      if (letters) {
        const l = letterOf(item);
        card.dataset.letter = l;
        if (l !== f.last) { f.last = l; grid.append(el('h3', { class: 'letter-head', textContent: l })); }
      }
      grid.append(card);
      f.count += 1;
    }
    if (f.onLoaded) f.onLoaded();
    if (!f.count && !f.more) grid.append(el('p', { class: 'grid-note', textContent: f.skipped ? 'You\'ve watched everything here this month.' : 'Nothing here.' }));
    // Not enough to scroll yet? Keep going.
    if (f.more && grid.scrollHeight <= grid.clientHeight + 300) f.load();
  };
  grid.addEventListener('focusin', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    if (letters && onLetter) onLetter(card.dataset.letter);
    const cards = grid.querySelectorAll('.card');
    if ([...cards].indexOf(card) > cards.length - 25) f.load();
  });
  grid.addEventListener('scroll', () => {
    if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 600) f.load();
  });
  return f;
}

// ------------------------------------------------------------ More: a whole row as a big grid

// A genre's list can leave out what you've watched in the past month (Trakt, your servers):
// the switch at the top, remembered between visits.
const more = { row: null, kind: 'all', length: 'all', hide: false, watched: new Set(), mine: true };
const moreFeed = makeFeed($('more-grid'), (n) => {
  if (!more.row.spec) return Promise.resolve({ ok: { items: n === 1 ? more.row.items : [], more: false } });
  const spec = more.row.spec.source === 'genre' ? { ...more.row.spec, kind: more.kind, length: more.length, mine: more.mine } : more.row.spec;
  return tv.browsePage(spec, n);
}, { skip: (item) => more.hide && more.watched.has(cardKey(item)) });
moreFeed.onLoaded = () => {
  const n = moreFeed.skipped;
  $('more-hidden-note').textContent = `Hiding ${n} you've watched this month`;
  $('more-hidden-note').hidden = !(more.hide && n);
};
function setMoreWatched(w) {
  more.hide = Boolean(w && w.on);
  more.watched = new Set((w && w.keys) || []);
  $('more-hide').classList.toggle('on', more.hide);
}
$('more-hide').addEventListener('click', async () => {
  const w = await tv.hideWatched(!more.hide);
  setMoreWatched(w);
  moreFeed.reset();
  moreFeed.onLoaded();
  await moreFeed.load();
});

// Only what's on your services (Settings → Setup → Your services, and the free ones): on to start,
// remembered when switched.
$('more-mine').addEventListener('click', async () => {
  more.mine = !more.mine;
  $('more-mine').classList.toggle('on', more.mine);
  tv.setOnlyMine(more.mine);
  moreFeed.reset();
  moreFeed.onLoaded();
  await moreFeed.load();
});

async function openMore(row, { eyebrow = 'More like this' } = {}) {
  go('more');
  more.row = row;
  more.kind = 'all';
  more.length = 'all'; // (every length, each time a list opens)
  $('more-eyebrow').textContent = eyebrow;
  $('more-title').textContent = row.title;
  const genre = Boolean(row.spec && row.spec.source === 'genre');
  $('more-kind').hidden = true;
  for (const b of $('more-kind').children) b.classList.toggle('chosen', b.dataset.kind === 'all');
  for (const b of $('more-length').children) b.classList.toggle('chosen', b.dataset.length === 'all');
  $('more-length').hidden = !genre;
  moreFeed.reset();
  moreFeed.waiting(); // (at once, while it finds out what you've watched)
  // Hide what you've watched: only for a genre, and only when something can say what you watched.
  const [w, st] = genre ? await Promise.all([tv.watchedRecent().catch(() => null), tv.settings().catch(() => null)]) : [null, null];
  if (more.row !== row) return;
  more.mine = genre && (!st || st.onlyMine !== false);
  $('more-mine').classList.toggle('on', more.mine);
  $('more-mine').hidden = !genre;
  setMoreWatched(w);
  if (!genre) more.hide = false;
  $('more-hide').hidden = !(w && w.sources);
  moreFeed.reset();
  moreFeed.onLoaded();
  showMoreLive(genre ? row.spec.genre : null);
  await moreFeed.load();
  // Movies / Shows filter, when the genre has both (K-dramas, say, are only shows).
  $('more-kind').hidden = !genre || (moreFeed.kinds && moreFeed.kinds.length < 2);
  if (screen === 'more' && more.row === row) ($('more-grid').querySelector('.card') || $('more-kind').querySelector('.chosen'))?.focus();
}

// A genre's live channels: ones that fit its vibe by name or category, in a row of their own
// above the films and shows (none for genres without words to go by, or with no channels).
async function showMoreLive(genre) {
  const box = $('more-live');
  box.hidden = true;
  $('more-live-row').replaceChildren();
  if (!genre) return;
  const row = more.row;
  const chans = await tv.liveForGenre(genre).catch(() => []);
  if (more.row !== row || !Array.isArray(chans) || !chans.length) return;
  $('more-live-row').replaceChildren(...chans.map((c) => liveCard(c, c.on ? `On now: ${c.on}` : 'Live channel')));
  box.hidden = false;
  box.classList.remove('away');
}

// Going down the films and shows, the Live channels row folds away to give them the room, and
// comes back once you're at the top of them again (owner: "I don't need it static always on the
// screen"). (Hysteresis, so the fold itself can't flip it back.)
$('more-grid').addEventListener('scroll', () => {
  const box = $('more-live');
  if (box.hidden) return;
  const top = $('more-grid').scrollTop;
  if (top > 40 && !box.classList.contains('away')) box.classList.add('away');
  else if (top <= 8 && box.classList.contains('away')) box.classList.remove('away');
}, { passive: true });

for (const b of $('more-kind').children) {
  b.addEventListener('click', async () => {
    more.kind = b.dataset.kind;
    for (const x of $('more-kind').children) x.classList.toggle('chosen', x === b);
    moreFeed.reset();
    await moreFeed.load();
  });
}
// Half length (films under an hour, like the TV specials; half-hour shows) or full length.
for (const b of $('more-length').children) {
  b.addEventListener('click', async () => {
    more.length = b.dataset.length;
    for (const x of $('more-length').children) x.classList.toggle('chosen', x === b);
    moreFeed.reset();
    moreFeed.onLoaded();
    await moreFeed.load();
  });
}

// ------------------------------------------------------------ Genres

// Each genre's own colours: fiery for action, rose for romance, blood-black for horror...
const GENRE_THEME = {
  action: ['#c2410c', '#7c2d12'], adventure: ['#b45309', '#365314'], animation: ['#db2777', '#7c3aed'],
  comedy: ['#ca8a04', '#c2410c'], crime: ['#334155', '#0f172a'], documentary: ['#0f766e', '#1e3a8a'], truecrime: ['#7f1d1d', '#111827'],
  drama: ['#7f1d1d', '#3b0764'], family: ['#16a34a', '#0369a1'], fantasy: ['#7c3aed', '#1e1b4b'],
  scifi: ['#0891b2', '#1e1b4b'], horror: ['#450a0a', '#000000'], mystery: ['#312e81', '#0f172a'],
  romance: ['#e11d48', '#831843'], thriller: ['#1f2937', '#7f1d1d'], history: ['#92400e', '#451a03'],
  war: ['#4d5b2a', '#1c1917'], western: ['#c2410c', '#78350f'], kids: ['#f59e0b', '#ec4899'],
  reality: ['#d946ef', '#f97316'], holiday: ['#b91c1c', '#166534'], ambient: ['#0e7490', '#312e81'],
  halloween: ['#ea580c', '#1c1917'], thanksgiving: ['#b45309', '#7c2d12'], valentines: ['#ec4899', '#9f1239'],
  summer: ['#f59e0b', '#0284c7'], superhero: ['#1d4ed8', '#b91c1c'], timetravel: ['#0e7490', '#4c1d95'],
  heist: ['#166534', '#0f172a'], space: ['#1e1b4b', '#000000'], dystopia: ['#57534e', '#1c1917'],
  apocalypse: ['#78350f', '#292524'], zombies: ['#3f6212', '#1c1917'], vampires: ['#7f1d1d', '#0c0a09'],
  dinosaurs: ['#4d7c0f', '#78350f'], spies: ['#0f172a', '#334155'], martialarts: ['#b91c1c', '#1c1917'],
  disaster: ['#c2410c', '#44403c'], serialkiller: ['#450a0a', '#18181b'], cyberpunk: ['#db2777', '#0891b2'],
  comingofage: ['#f59e0b', '#db2777'], roadtrip: ['#ea580c', '#0369a1'], sports: ['#15803d', '#1e3a8a'],
  courtroom: ['#78350f', '#1e293b'], truestory: ['#475569', '#1e293b'], books: ['#92400e', '#3f1d0b'],
  musicals: ['#a21caf', '#f59e0b'], standup: ['#7c3aed', '#111827'], mockumentary: ['#64748b', '#1e293b'],
  foundfootage: ['#3f3f46', '#09090b'], cult: ['#6d28d9', '#be185d'], anime: ['#ec4899', '#4338ca'],
  news: ['#1d4ed8', '#0f172a'], soap: ['#be185d', '#701a75'], talk: ['#ea580c', '#7c3aed'],
  tvmovie: ['#0369a1', '#1e293b'], music: ['#c026d3', '#1e1b4b'], kdrama: ['#e11d48', '#1e3a8a'],
  korean: ['#1e3a8a', '#b91c1c'], bollywood: ['#f97316', '#be185d'], british: ['#1e3a8a', '#991b1b'],
  japanese: ['#b91c1c', '#18181b'], spanish: ['#dc2626', '#ca8a04'], french: ['#1d4ed8', '#9f1239'],
  nordic: ['#334155', '#0c4a6e'], newreleases: ['#059669', '#0f766e'], greats: ['#ca8a04', '#78350f'],
  hiddengems: ['#059669', '#4338ca'], classics: ['#57534e', '#0c0a09'], seventies: ['#c2410c', '#a16207'],
  eighties: ['#db2777', '#4f46e5'], nineties: ['#14b8a6', '#7c3aed'], noughties: ['#2563eb', '#64748b'],
};

// Pictures load as tiles come into view (a few dozen tiles: no need to fetch them all at once).
const artSeen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    artSeen.unobserve(e.target);
    tv.genreArt(e.target.dataset.genre).then((path) => {
      if (!path) return;
      const img = new Image();
      img.onload = () => e.target.style.setProperty('--art', `url("${IMG}w780${path}")`);
      img.src = `${IMG}w780${path}`;
    }).catch(() => {});
  }
}, { rootMargin: '200px' });

let genresLoaded = false;

async function showGenres(focus) {
  const grid = $('genre-grid');
  if (!genresLoaded) {
    const res = await tv.genres();
    if (view !== 'genres') return;
    if (res.error) {
      $('genres-empty').hidden = false;
      $('genres-empty-text').textContent = ERRORS[res.error] || ERRORS.failed;
      $('genres-setup').hidden = res.error !== 'no-key' && res.error !== 'bad-key';
      if (focus) ($('genres-setup').hidden ? $('tabs').querySelector('.chosen') : $('genres-setup')).focus();
      return;
    }
    $('genres-empty').hidden = true;
    genresLoaded = true;
    allGenres = res.ok;
    // The popular genres, then a tile for everything else.
    const seeAll = el('button', { class: 'genre see-all', nav: true, onclick: openAllGenres },
      el('span', { textContent: 'See all genres' }), el('small', { textContent: `${allGenres.filter((g) => !g.popular).length} more: themes, holidays, eras, world cinema…` }));
    grid.replaceChildren(...allGenres.filter((g) => g.popular).map((g) => genreTile(g)), seeAll);
  }
  if (focus) grid.firstElementChild?.focus();
}

let allGenres = [];
function genreTile(g) {
  const [g1, g2] = GENRE_THEME[g.id] || ['#334155', '#0f172a'];
  const tile = el('button', {
    class: 'genre', nav: true, textContent: g.name, style: { '--g1': g1, '--g2': g2 },
    onclick: () => openMore({ title: g.name, spec: { source: 'genre', genre: g.id, kind: 'all' } }, { eyebrow: 'Genre' }),
  });
  tile.dataset.genre = g.id;
  artSeen.observe(tile);
  return tile;
}

function openAllGenres() {
  go('allgenres');
  const body = $('allgenres-body');
  if (!body.childElementCount) {
    const groups = [];
    for (const g of allGenres) {
      let grp = groups.find((x) => x.name === g.group);
      if (!grp) { grp = { name: g.group, list: [] }; groups.push(grp); }
      grp.list.push(g);
    }
    // The new ones first; the popular genres (already on the Genres view) at the end.
    groups.push(...groups.splice(groups.findIndex((g) => g.name === 'Popular'), 1).map((g) => ({ ...g, name: 'The usual genres' })));
    body.replaceChildren(...groups.map((grp) => el('section', { class: 'genre-group' },
      el('h2', { class: 'eyebrow', textContent: grp.name }),
      el('div', { class: 'genre-grid' }, ...grp.list.map((g) => genreTile(g))))));
  }
  body.scrollTop = 0;
  body.querySelector('.genre')?.focus();
}

// ------------------------------------------------------------ Library: everything on your servers
//
// Each server's own libraries, by the names given on the server ("Movies", "TV Shows", "Clips",
// "Shorts"…), one pill each. A server that won't list them gets plain Movies and Shows instead.

const lib = { serverId: null, libId: null, type: 'movie', letter: null, servers: [], libs: [], picked: {} };
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const PLAIN_LIBS = [{ id: null, name: 'Movies', type: 'movie' }, { id: null, name: 'Shows', type: 'tv' }];
const libFeed = makeFeed($('lib-grid'), (n) => tv.browsePage({
  source: 'jf-library', serverId: lib.serverId, libraryId: lib.libId, type: lib.type, letter: lib.letter,
}, n), {
  letters: true,
  onLetter: (l) => { for (const b of $('letters').children) b.classList.toggle('here', b.dataset.letter === l); },
});

$('letters').replaceChildren(...LETTERS.map((l) => {
  const b = el('button', { nav: true, textContent: l, onclick: () => jumpTo(l) });
  b.dataset.letter = l;
  return b;
}));

const libKey = (x) => `${x.id}|${x.type}`;
function pickLib(x) {
  lib.libId = x.id;
  lib.type = x.type;
  lib.picked[lib.serverId] = libKey(x);
  for (const b of $('lib-type').children) b.classList.toggle('chosen', b.dataset.key === libKey(x));
}

// The chosen server's libraries as pills (the one picked last time on that server stays picked).
async function loadLibraries() {
  const serverId = lib.serverId;
  const res = await tv.mediaLibraries(serverId);
  if (serverId !== lib.serverId) return false;
  const libs = (res && res.ok && res.ok.length) ? res.ok : PLAIN_LIBS;
  lib.libs = libs;
  $('lib-type').replaceChildren(...libs.map((x) => {
    const b = el('button', { class: 'pill', nav: true, textContent: x.name });
    b.dataset.key = libKey(x);
    b.addEventListener('click', () => { pickLib(x); reloadLibrary(false); });
    return b;
  }));
  pickLib(libs.find((x) => libKey(x) === lib.picked[serverId]) || libs[0]);
  return true;
}

async function jumpTo(letter) {
  lib.letter = letter === '#' ? null : letter;
  libFeed.reset();
  await libFeed.load();
  $('lib-grid').querySelector('.card')?.focus();
}

async function reloadLibrary(focus) {
  lib.letter = null;
  libFeed.reset();
  await libFeed.load();
  if (focus) ($('lib-grid').querySelector('.card') || $('lib-type').querySelector('.chosen')).focus();
}

async function showLibrary(focus) {
  const res = await tv.mediaServers();
  if (view !== 'library') return;
  const servers = ((res && res.ok) || []).filter((x) => x.signedIn);
  const none = !servers.length;
  $('lib-empty').hidden = !none;
  for (const part of $('view-library').querySelectorAll('.lib-bar, .lib-body')) part.hidden = none;
  if (none) { if (focus) $('lib-setup').focus(); return; }
  const changed = servers.map((x) => x.id).join() !== lib.servers.map((x) => x.id).join();
  lib.servers = servers;
  if (!servers.some((x) => x.id === lib.serverId)) lib.serverId = servers[0].id;
  if (changed) {
    $('lib-servers').replaceChildren(...servers.map((x) => {
      const b = el('button', { class: `pill${x.id === lib.serverId ? ' chosen' : ''}`, nav: true, textContent: x.name });
      b.addEventListener('click', async () => {
        lib.serverId = x.id;
        for (const y of $('lib-servers').children) y.classList.toggle('chosen', y === b);
        if (await loadLibraries()) reloadLibrary(false);
      });
      return b;
    }));
    if (await loadLibraries()) await reloadLibrary(focus);
  } else if (focus) {
    ($('lib-grid').querySelector('.card') || $('lib-type').querySelector('.chosen')).focus();
  }
}

// ------------------------------------------------------------ search

const search = { query: '', results: [], timer: null, seq: 0, person: null, personCard: null, music: false, what: 'all' }; // what: all | video | music

const KEYS = [...'abcdefghijklmnopqrstuvwxyz1234567890'];
// The second page (the &?é key): punctuation for titles like "Rankin/Bass", "M*A*S*H" or "Ocean's
// Eleven", and accented letters ("Amélie", "Pokémon").
const SYMBOLS = [...'&\'-.,:!?/()#@+*";_=$%~éèêàâçñüöäøåßô'];

function buildKeyboard() {
  const osk = $('osk');
  // (Each letter key types what it shows, so switching pages only changes the labels.)
  KEYS.forEach((k) => osk.append(el('button', { class: 'key letter', nav: true, textContent: k, onclick: (e) => type(e.currentTarget.textContent) })));
  // (Space and Delete show the button that does them.)
  const badge = (action) => { const k = el('kbd', { class: 'osk-badge' }); k.dataset.badge = action; return k; };
  osk.append(
    el('button', { class: 'key wide', nav: true, onclick: () => type(' ') }, el('span', { textContent: 'Space' }), badge('playpause')),
    el('button', { class: 'key wide', nav: true, onclick: () => erase() }, el('span', { textContent: 'Delete' }), badge('delete')),
    el('button', { class: 'key', nav: true, textContent: 'Clear', style: { 'font-size': '0.95rem', 'text-transform': 'none' }, onclick: () => setQuery('') }),
    el('button', { class: 'key symbols', id: 'osk-symbols', nav: true, textContent: '&?é', onclick: () => keyPage(!osk.classList.contains('symbols')) }),
  );
}

// Letters and numbers, or punctuation and accents.
function keyPage(symbols) {
  const osk = $('osk');
  osk.classList.toggle('symbols', symbols);
  const list = symbols ? SYMBOLS : KEYS;
  osk.querySelectorAll('.key.letter').forEach((k, i) => { k.textContent = list[i]; });
  $('osk-symbols').textContent = symbols ? 'abc' : '&?é';
}

// Everything, video only or music only (the choice above the results). From the Music tab it
// starts on Music; otherwise on the last of Everything / Video you picked.
function setSearchWhat(what, { rerun = true } = {}) {
  search.what = what;
  if (what !== 'music') search.videoWhat = what;
  const music = what === 'music';
  if (music !== search.music) { search.music = music; search.results = []; }
  for (const b of $('search-what').children) b.classList.toggle('chosen', b.dataset.what === what);
  $('screen-search').classList.toggle('music', music);
  document.querySelector('#screen-search .credit').textContent = music
    ? 'Music from Deezer and MusicBrainz.' : what === 'video' ? 'Uses the TMDB API but is not endorsed or certified by TMDB.' : 'Uses the TMDB API but is not endorsed or certified by TMDB. Music from Deezer and MusicBrainz.';
  if (!rerun) return;
  search.person = null;
  if (search.query.trim().length >= 2) runSearch();
  else { search.parts = null; renderResults([], 'Type to search'); showParts(); }
}
for (const b of $('search-what').children) b.addEventListener('click', () => { if (b.dataset.what !== search.what) setSearchWhat(b.dataset.what); });

// The buttons shown on the search keyboard's Space and Delete keys.
function oskBadges() {
  for (const k of document.querySelectorAll('.osk-badge')) {
    k.textContent = window.tvButtons.buttonFor(k.dataset.badge);
    k.hidden = !k.textContent;
  }
}
tv.bindings().then(() => setTimeout(oskBadges, 0));
tv.onBindings(() => setTimeout(oskBadges, 0));
// Switching between the keyboard and a controller (or another kind of controller): every button
// name on screen follows.
function showInputNow() {
  const k = window.tvButtons.kind();
  const m = window.padNames.MODELS[window.tvButtons.model()];
  $('input-now').textContent = k === 'keyboard' ? 'Using: the keyboard' : `Using: ${m ? m.name : window.padNames.FAMILY_NAMES[window.tvButtons.family()] || 'a controller'}`;
}
document.addEventListener('tvinput', () => {
  showInputNow();
  oskBadges();
  if (typeof renderBindings === 'function' && bindings) renderBindings();
  if (typeof renderMpvBindings === 'function' && mpvBindings) renderMpvBindings();
});

// Settings → Controller → Your controllers: a switch for each one seen so far.
function renderPads(list) {
  if (!Array.isArray(list)) return;
  const box = $('pad-list');
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  $('pad-none').hidden = list.length > 0;
  box.replaceChildren(...list.map((p) => {
    const b = el('button', { class: `pill toggle pad-line${p.on ? ' on' : ''}${p.here ? '' : ' gone'}`, nav: true });
    b.dataset.key = p.key;
    const name = el('span', { textContent: p.name });
    name.append(el('small', { textContent: [p.here ? 'Plugged in' : 'Not plugged in', p.using && p.on && 'you\'re using it', !p.on && 'switched off'].filter(Boolean).join(' · ') }));
    const sw = el('span', { class: 'switch' });
    sw.setAttribute('aria-hidden', 'true');
    b.append(name, sw);
    b.addEventListener('click', async () => {
      if (p.on && p.using && !(await askSure({
        eyebrow: 'Your controllers', title: `Switch off ${p.name}? It's the one you're using.`, yes: 'Switch it off', no: 'Keep it on',
        fine: 'It stops working in SOFA King straight away. To get it back, hold its Start button for 5 seconds.',
      }))) return;
      renderPads(await tv.setPad(p.key, !p.on));
    });
    return b;
  }));
  if (focused) box.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}
tv.padList().then(renderPads);
tv.onPadList(renderPads);
tv.onPadPressed((key) => {
  const b = $('pad-list').querySelector(`[data-key="${CSS.escape(key)}"]`);
  if (!b) return;
  b.classList.add('pressed');
  clearTimeout(b.pressedTimer);
  b.pressedTimer = setTimeout(() => b.classList.remove('pressed'), 700);
});

// Left and right loop round each line of the search keyboard (and of its suggestions).
document.addEventListener('keydown', (e) => {
  if (screen !== 'search' || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  const key = document.activeElement && document.activeElement.closest('#osk .key, #osk-sugg .sugg');
  if (!key) return;
  const top = key.offsetTop;
  const line = [...key.parentElement.children].filter((k) => Math.abs(k.offsetTop - top) < 4);
  const i = line.indexOf(key);
  // At the end of a line, Right goes over to the results when there are some (to the one level
  // with you); with none, it loops round to the start of the line.
  if (e.key === 'ArrowRight' && i === line.length - 1 && resultsToEnter(key)) {
    e.preventDefault(); e.stopImmediatePropagation();
    search.cameFrom = key;
    resultsToEnter(key).focus();
  } else if (e.key === 'ArrowRight' && i === line.length - 1) { e.preventDefault(); e.stopImmediatePropagation(); line[0].focus(); }
  else if (e.key === 'ArrowLeft' && i === 0) { e.preventDefault(); e.stopImmediatePropagation(); line[line.length - 1].focus(); }
  else return;
  if (window.tvSound) window.tvSound('move');
}, true);

// The result to go to from the keyboard: in the first column, the one most level with the key
// (of those in view).
function resultsToEnter(key) {
  const box = $('results');
  // (From the top of the keyboard, the Everything / Video / Music buttons when they're level.)
  const k0 = key.getBoundingClientRect();
  const what = $('search-what').querySelector('.chosen');
  if (what && what.offsetParent) { const w = what.getBoundingClientRect(); if (k0.top < w.bottom && k0.bottom > w.top) return what; }
  const cards = [...box.querySelectorAll(':scope > [data-nav]')].filter((c) => c.offsetParent);
  if (!cards.length) return null;
  const left = Math.min(...cards.map((c) => c.getBoundingClientRect().left));
  const b = box.getBoundingClientRect();
  const first = cards.filter((c) => { const r = c.getBoundingClientRect(); return Math.abs(r.left - left) < 2 && r.bottom > b.top + 8 && r.top < b.bottom - 8; });
  const k = key.getBoundingClientRect();
  const mid = (k.top + k.bottom) / 2;
  const dist = (c) => { const r = c.getBoundingClientRect(); return mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0; };
  return (first.length ? first : cards).sort((x, y) => dist(x) - dist(y))[0];
}

// Left from the first column of results goes back to the key you came over from, when it's still
// level with you (otherwise to the key that is, as left always goes along the same line).
document.addEventListener('keydown', (e) => {
  if (screen !== 'search' || e.key !== 'ArrowLeft') return;
  const card = document.activeElement && document.activeElement.closest('#results > [data-nav]');
  const back = search.cameFrom;
  if (!card || !back || !back.isConnected || !back.offsetParent) return;
  const r = card.getBoundingClientRect();
  const leftmost = ![...$('results').querySelectorAll(':scope > [data-nav]')].some((c) => { const x = c.getBoundingClientRect(); return x.right <= r.left + 1 && x.top < r.bottom - 1 && x.bottom > r.top + 1; });
  const k = back.getBoundingClientRect();
  if (!leftmost || !(k.top < r.bottom - 1 && k.bottom > r.top + 1)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  back.focus();
  if (window.tvSound) window.tvSound('move');
}, true);

function openSearch(opts) {
  // From the Music tab, the same screen searches music (see music.js).
  const music = Boolean(opts && opts.music);
  if (music !== search.music) { search.query = ''; search.parts = null; renderResults([], 'Type to search'); showParts(); }
  setSearchWhat(music ? 'music' : search.what === 'music' ? (search.videoWhat || 'all') : search.what, { rerun: false });
  keyPage(false);
  go('search');
  updateQueryView();
  $('osk').firstElementChild.focus();
  searchSuggestSoon(0);
}

function type(ch) { setQuery((search.query + ch).replace(/^\s+/, '').replace(/ {2,}/g, ' ').slice(0, 60)); }
function erase() { setQuery(search.query.slice(0, -1)); }

function updateQueryView() {
  $('query-text').textContent = search.query;
  $('query').classList.toggle('empty', !search.query);
}

function setQuery(q) {
  if (q.trim() !== search.query.trim()) search.everywhere = false; // ("Search every service" is for one search)
  search.query = q;
  search.person = null;
  updateQueryView();
  clearTimeout(search.timer);
  searchSuggestSoon();
  if (q.trim().length < 2) {
    search.results = [];
    searchSugg.titles = [];
    search.parts = null;
    renderResults([], 'Type to search');
    showParts();
    return;
  }
  search.timer = setTimeout(runSearch, 300);
}

const labelFor = (q) => `Results for “${q.trim()}”`;
// (With "Only what's on your services" on: how many it's leaving out.)
const hiddenText = () => (search.everywhere ? ' · on every service' : search.mine && search.hidden ? ` · ${search.hidden} not on your services hidden` : '');

// Only what's on your services (and free ones, and your own servers): on to start, remembered.
search.mine = true;
tv.settings().then((s) => { if (s) { search.mine = s.searchMine !== false; $('search-mine').classList.toggle('on', search.mine); } });
$('search-mine').addEventListener('click', async () => {
  search.mine = !search.mine;
  $('search-mine').classList.toggle('on', search.mine);
  await tv.setSearchMine(search.mine);
  if (search.query.trim().length >= 2 && !search.person) runSearch();
});

async function runSearch() {
  if (search.music) return runMusicSearch();
  const q = search.query.trim();
  const seq = ++search.seq;
  // Films and series from TMDB, and your live channels (by name, and what's on them soon).
  const episodes = tv.episodeSearch(q).catch(() => null); // (slower: shown when it arrives)
  // Each part says it's still looking until it's back (owner: "I'm never sure if my results
  // returned nothing or if sofa king is still looking").
  const withMusic = search.what !== 'video';
  search.parts = { films: 'looking', ...(q.split(/\s+/).length >= 2 ? { episodes: 'looking' } : {}), ...(withMusic ? { music: 'looking' } : {}) };
  search.nothing = `Nothing found for “${q}”`;
  startLooking(q);
  search.soFar = { seq, q, drawn: 0 };
  const [res, onLive] = await Promise.all([tv.searchPage(q, 1, search.everywhere), tv.liveFind(q).catch(() => null)]);
  const early = search.soFar && search.soFar.seq === seq ? search.soFar.drawn : 0;
  search.soFar = null;
  if (seq !== search.seq || search.person) return; // a newer search (or a person view) took over
  // (Titles drawn while it was still checking: keep your place when the full list replaces them.)
  const wasOn = early && document.activeElement && document.activeElement.closest('#results') ? document.activeElement.dataset.key : null;
  const wasScroll = early ? $('results').scrollTop : 0;
  if (res.error && !(onLive && (onLive.channels.length || onLive.shows.length))) { search.parts = null; showParts(); return showMessage(res.error); }
  let items = res.ok ? res.ok.items : [];
  const about = (res.ok && res.ok.about) || [];
  const studio = (res.ok && res.ok.studio) || null; // (a studio's titles, when what you typed is one's name)
  search.hidden = (res.ok && res.ok.hidden) || 0;
  search.page = 1;
  search.more = Boolean(res.ok && res.ok.more);
  // Everything on the first pages left out by the filter? Look a few pages further.
  while (!items.length && !about.length && !studio && search.more && search.page < 4) {
    const r = await tv.searchPage(q, search.page + 1, search.everywhere);
    if (seq !== search.seq || search.person) return;
    if (!r.ok) break;
    search.page += 1;
    search.more = r.ok.more;
    search.hidden += r.ok.hidden || 0;
    items = r.ok.items;
  }
  search.results = items;
  search.onLive = onLive;
  search.loadingMore = false;
  const any = items.length || about.length || studio || (onLive && (onLive.channels.length || onLive.shows.length));
  search.nothing = search.hidden ? `Not on any of your services: “${q}”` : `Nothing found for “${q}”`;
  renderResults(items, any ? labelFor(q) + hiddenText() : search.nothing, onLive, { about, q, studio });
  if (wasOn) { const back = $('results').querySelector(`.card[data-key="${CSS.escape(wasOn)}"]`); if (back) back.focus({ preventScroll: true }); }
  if (early) $('results').scrollTop = wasScroll;
  everywhereOffer(q, any);
  partDone('films', any, seq);
  // (Once the list is drawn: episodes go in above the films, music last, each with stand-in
  // cards until it's back.)
  if (search.parts.episodes === 'looking') placeEpisodes([el('h3', { class: 'results-head ep-found busy', textContent: 'Looking for episodes…' }), ...standIns(2, 'ep-found')]);
  if (withMusic && search.parts.music === 'looking') $('results').append(el('h3', { class: 'results-head music music-part music-first busy', textContent: 'Looking for music…' }), ...standIns(4, 'music-part'));
  episodes.then((r) => {
    if (seq !== search.seq || search.person) return;
    const shown = r && r.ok ? addEpisodeShows(r.ok, seq) : 0;
    if (!shown) $('results').querySelectorAll('.ep-found, .ep-found-films').forEach((n) => n.remove());
    partDone('episodes', shown, seq);
  });
  if (withMusic) addMusicResults(q, seq).then((n) => partDone('music', n, seq), () => { if (seq === search.seq) $('results').querySelectorAll('.music-part').forEach((n) => n.remove()); partDone('music', 0, seq); });
  searchSugg.titles = items.map((r) => r.title);
  searchSuggestSoon(0);
}

// The first titles while the rest are still being checked ("only your services"): drawn as they
// come, with stand-ins after them, until the whole first page replaces them.
tv.onSearchSoFar(({ query, page, items }) => {
  const sf = search.soFar;
  if (!sf || page !== 1 || query !== sf.q || sf.seq !== search.seq || search.person || !Array.isArray(items)) return;
  const list = $('results');
  const fresh = items.slice(sf.drawn);
  if (!fresh.length) return;
  if (!sf.drawn) { list.replaceChildren(...standIns(4)); list.classList.remove('stale'); }
  const firstStandIn = list.querySelector('.card.skeleton');
  fresh.forEach((item, i) => { const c = resultCard(item); c.style.setProperty('--i', String(i)); list.insertBefore(c, firstStandIn); });
  sf.drawn = items.length;
});

// Further down the results, the next page of them arrives before you reach the end.
async function searchMore() {
  if (search.music || search.person || !search.more || search.loadingMore) return;
  const q = search.query.trim();
  const seq = search.seq;
  search.loadingMore = true;
  const res = await tv.searchPage(q, search.page + 1, search.everywhere);
  search.loadingMore = false;
  if (seq !== search.seq || search.person || !res.ok) return;
  search.page += 1;
  search.more = res.ok.more;
  search.hidden = (search.hidden || 0) + (res.ok.hidden || 0);
  if (search.hidden && search.results.length) $('results-label').textContent = labelFor(q) + hiddenText();
  const list = $('results');
  const have = new Set([...list.querySelectorAll('.card')].map((c) => c.dataset.key));
  const fresh = res.ok.items.filter((it) => !have.has(cardKey(it)));
  search.results = [...search.results, ...fresh];
  // (Above the "About …" part and the music, which stay last.)
  const aboutHead = list.querySelector('.results-head.studio, .results-head.about, .results-head.music');
  fresh.forEach((item, i) => { const c = resultCard(item); c.style.setProperty('--i', String(i)); list.insertBefore(c, aboutHead); });
  // (A page with nothing new: try the next one.)
  if (!fresh.length && search.more) searchMore();
}
$('results').addEventListener('focusin', (e) => {
  // (Not while in the "About …" part: new ones would go in above it and push it down.)
  const aboutHead = $('results').querySelector('.results-head.studio, .results-head.about, .results-head.music');
  if (aboutHead && (aboutHead.compareDocumentPosition(e.target) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
  const cards = [...$('results').querySelectorAll(':scope > .card')].filter((c) => !aboutHead || (c.compareDocumentPosition(aboutHead) & Node.DOCUMENT_POSITION_FOLLOWING));
  if (cards.length - cards.indexOf(e.target) <= 12) searchMore();
});

// ------------------------------------------------------------ search suggestions
//
// A row above the search keyboard (Up from the top keys): your earlier searches, titles from the
// results, and the word you're typing finished. Asked for after a short pause in typing. The row
// keeps two lines' height whether or not anything's in it, so the keys never move.

const searchSugg = { timer: 0, seq: 0, titles: [], cameFrom: null };

function searchSuggestSoon(ms = 250) {
  clearTimeout(searchSugg.timer);
  searchSugg.timer = setTimeout(searchSuggest, ms);
}

async function searchSuggest() {
  const seq = ++searchSugg.seq;
  const list = settings.suggestOn === false ? [] : await tv.suggest(search.query, search.music ? 'music' : 'search', searchSugg.titles);
  if (seq !== searchSugg.seq || screen !== 'search') return;
  const row = $('osk-sugg');
  const at = [...row.children].indexOf(document.activeElement);
  row.replaceChildren(...(list || []).map((item) => el('button', {
    class: `sugg ${item.kind}`, nav: true, onclick: () => pickSearchSugg(item),
  }, el('span', { textContent: item.label }))));
  // Only what fits on the row's two lines.
  const bottom = row.getBoundingClientRect().bottom;
  for (const b of [...row.children]) if (b.getBoundingClientRect().bottom > bottom + 2) b.remove();
  if (at >= 0) (row.children[Math.min(at, row.children.length - 1)] || backToKeys()).focus();
}

const backToKeys = () => (searchSugg.cameFrom && searchSugg.cameFrom.isConnected ? searchSugg.cameFrom : $('osk').firstElementChild);

function pickSearchSugg(item) {
  const back = backToKeys();
  setQuery(item.value.replace(/^\s+/, '').slice(0, 60));
  back.focus();
}

// Remember which key you came up from, to go back to it after picking.
$('osk-sugg').addEventListener('focusin', (e) => {
  if (e.relatedTarget && $('osk').contains(e.relatedTarget)) searchSugg.cameFrom = e.relatedTarget;
});

// Opening something a search found remembers the search (for suggesting it again).
$('results').addEventListener('click', (e) => {
  if (e.target.closest('button') && search.query.trim().length >= 2) tv.suggestRemember(search.query, search.music ? 'music' : 'search');
}, true);

function showMessage(code) {
  $('results').replaceChildren();
  $('results-label').textContent = 'Search';
  $('results-message-text').textContent = ERRORS[code] || ERRORS.failed;
  $('results-setup').hidden = code !== 'no-key' && code !== 'bad-key';
  $('results-message').hidden = false;
}

function renderResults(items, label, onLive, { about = [], q = '', studio = null } = {}) {
  $('results-message').hidden = true;
  $('results').classList.remove('stale');
  $('results-label').textContent = label;
  const list = $('results');
  list.replaceChildren();
  list.scrollTop = 0;
  let i = 0;
  // Live channels first when there are any (searching a channel's name), with a heading each.
  const channels = (onLive && onLive.channels) || [];
  const shows = (onLive && onLive.shows) || [];
  const heads = channels.length || shows.length;
  if (channels.length) {
    list.append(el('h3', { class: 'results-head', textContent: 'Live channels' }));
    for (const c of channels) { const n = liveCard(c, c.on ? `On now: ${c.on}` : 'Live channel'); n.style.setProperty('--i', String(i++)); list.append(n); }
  }
  if (shows.length) {
    list.append(el('h3', { class: 'results-head', textContent: 'On your live channels' }));
    for (const p of shows) { const n = liveCard(p, `${p.name} · ${whenOn(p)}`, p.title); n.style.setProperty('--i', String(i++)); list.append(n); }
  }
  if ((heads || about.length || studio) && items.length) list.append(el('h3', { class: 'results-head films', textContent: 'Films and series' }));
  items.forEach((item) => { const c = resultCard(item); c.style.setProperty('--i', String(i++)); list.append(c); });
  // A studio by name ("rankin bass"): its films and shows, after those named after what you typed.
  if (studio && studio.items.length) {
    list.append(el('h3', { class: 'results-head studio', textContent: `From ${studio.name}` }));
    studio.items.forEach((item) => { const c = resultCard(item); c.style.setProperty('--i', String(i++)); list.append(c); });
  }
  // Titles about what you typed (its description or TMDB's keywords), after those named after it.
  if (about.length) {
    list.append(el('h3', { class: 'results-head about', textContent: `About “${q.trim()}”` }));
    about.forEach((item) => { const c = resultCard(item); c.style.setProperty('--i', String(i++)); list.append(c); });
  }
}

// Episodes about what you typed ("simpsons cruise"): the show first, with how many of its episodes
// mention the rest; choosing it lists those episodes. Goes above the films and series.
function addEpisodeShows(found, seq) {
  const list = $('results');
  const shows = (found || []).filter((f) => f && f.show && f.episodes && f.episodes.length);
  if (!shows.length || seq !== search.seq) return 0;
  list.querySelectorAll('.ep-found').forEach((n) => n.remove());
  const nodes = [el('h3', { class: 'results-head ep-found', textContent: `Episodes about “${shows[0].words}”` })];
  for (const f of shows) {
    const c = resultCard(f.show);
    c.classList.add('ep-found');
    const n = f.episodes.length;
    c.querySelector('.sub').textContent = `${n}${n >= 30 ? '+' : ''} episode${n === 1 ? '' : 's'} about “${f.words}”`;
    c.onclick = () => openEpisodeMatches(f);
    nodes.push(c);
  }
  placeEpisodes(nodes);
  return shows.length;
}

// (Above the films and series; with none, above the About part or the music.)
function placeEpisodes(nodes) {
  const list = $('results');
  // (Films right under the episodes get their own heading, so the two don't run together.)
  const film = list.querySelector('.card:not(.live-result):not(.music-part):not(.skeleton):not(.ep-found)');
  if (film && !list.querySelector('.results-head.films')) list.insertBefore(el('h3', { class: 'results-head films ep-found-films', textContent: 'Films and series' }), film);
  const at = list.querySelector('.results-head.films') || list.querySelector('.results-head.studio, .results-head.about, .results-head.music');
  for (const n of nodes) list.insertBefore(n, at || null);
}

// With "Only what's on your services" on: when it left titles out, say so plainly and offer this
// one search on every service (owner: "say for sure it's not found on my services, and … try again
// on all services"). Nothing left: a box at the top of the results; some left: a line at the end
// of the films. Searching everywhere: a way back.
function everywhereOffer(q, any) {
  const list = $('results');
  list.querySelectorAll('.everywhere').forEach((n) => n.remove());
  const again = (everywhere) => { search.everywhere = everywhere; runSearch().then(() => list.querySelector('.everywhere [data-nav], .card')?.focus()); };
  if (search.everywhere) {
    list.prepend(el('div', { class: 'everywhere results-note' },
      el('p', { textContent: `Searching every service for “${q}”, not just yours.` }),
      el('button', { class: 'pill', nav: true, textContent: 'Only my services', onclick: () => again(false) })));
    return;
  }
  if (!search.mine || !search.hidden) return;
  const n = search.hidden;
  const box = el('div', { class: `everywhere results-note${any ? '' : ' big'}` },
    el('p', { textContent: any
      ? `${n} more ${n === 1 ? 'title isn’t' : 'titles aren’t'} on your services.`
      : `Not on any of your services. TMDB found ${n} ${n === 1 ? 'title' : 'titles'} for “${q}”, but none stream on the services you have, a free one, or your own servers.` }),
    el('button', { class: 'pill', nav: true, textContent: 'Search every service', onclick: () => again(true) }));
  if (any) list.insertBefore(box, list.querySelector('.results-head.studio, .results-head.about, .results-head.music, .ep-found'));
  else list.prepend(box);
}

// ------------------------------------------------------------ search: still looking
//
// A line under the heading with a pill for each part of the search (films and live TV, episodes,
// music): a spinner while it's looking, a tick once it found something, dimmed when it found
// nothing. Shimmering stand-in cards hold each part's place until it's back.

const PARTS = { films: ['Films, series and live TV', 'No films, series or channels'], episodes: ['Episodes', 'No episodes'], music: ['Music', 'No music'], servers: ['Your servers', 'Nothing on your servers'], catalogue: ['Music catalogue', 'Nothing in the catalogue'] };
const standIns = (n, cls = '') => Array.from({ length: n }, (_, i) => el('div', { class: `card skeleton ${cls}`, ariaHidden: 'true', style: { 'animation-delay': `${i * 60}ms` } },
  el('span', { class: 'poster' }), el('span', { class: 'skeleton-line', style: { width: `${60 + ((i * 37) % 30)}%` } }), el('span', { class: 'skeleton-line', style: { width: `${35 + ((i * 23) % 25)}%` } })));

function showParts() {
  const box = $('results-status');
  const parts = search.parts;
  box.hidden = !parts || Boolean(search.person);
  if (box.hidden) return box.replaceChildren();
  const cls = { looking: 'busy', found: 'got', none: 'nil' }; // (class names of their own: .found is taken)
  box.replaceChildren(...Object.entries(parts).map(([id, st]) => el('span', {
    class: `rs-part ${cls[st]}`, textContent: st === 'none' ? PARTS[id][1] : PARTS[id][0],
  })));
  box.classList.toggle('looking', Object.values(parts).includes('looking'));
}

// A new search: stand-ins when there's nothing on screen yet, else the old results dimmed.
function startLooking(q) {
  const list = $('results');
  $('results-message').hidden = true;
  $('results-label').textContent = `Looking for “${q}”…`;
  if (list.querySelector('.card:not(.skeleton)')) list.classList.add('stale');
  else { list.replaceChildren(...standIns(8)); list.classList.remove('stale'); }
  showParts();
}

function partDone(id, found, seq) {
  if (seq !== search.seq || !search.parts || !(id in search.parts)) return;
  search.parts[id] = found ? 'found' : 'none';
  $('results').classList.remove('stale');
  const q = search.query.trim();
  const st = Object.values(search.parts);
  $('results-label').textContent = st.includes('found') ? labelFor(q) + hiddenText() : st.includes('looking') ? `Still looking for “${q}”…` : search.nothing;
  showParts();
}

// The episodes that mention it, newest seasons last; choosing one opens the show's page, and its
// episode list from your server (if you have it) opens at that episode.
let episodeHint = null; // { tmdbId, season, episode, name, at }
function openEpisodeMatches(f) {
  go('epfound');
  $('ef-eyebrow').textContent = `Episodes about “${f.words}”`;
  $('ef-title').textContent = f.show.title;
  const open = (e) => {
    episodeHint = e ? { tmdbId: f.show.id, season: e.season, episode: e.episode, name: e.name, at: Date.now() } : null;
    openDetail(f.show).then(() => { if (e) status(`Season ${e.season}, episode ${e.episode}: ${e.name}`); });
  };
  $('ef-top').replaceChildren(el('button', { class: 'watch-btn', nav: true, onclick: () => open(null) }, document.createTextNode(`Open ${f.show.title}${/s$/i.test(f.show.title) ? '’' : '’s'} page`)));
  $('ef-list').replaceChildren(...f.episodes.map((e) => el('button', { class: 'ep-row', nav: true, onclick: () => open(e) },
    el('span', { class: 'num', textContent: `S${e.season} E${e.episode}` }),
    el('span', {}, el('span', { class: 'ep-name', textContent: e.name, style: { display: 'block' } }), el('span', { class: 'ep-desc', textContent: e.overview, style: { display: 'block' } })),
    el('span', { class: 'ep-side', textContent: e.air ? e.air.slice(0, 4) : '' }))));
  $('ef-list').scrollTop = 0;
  ($('ef-list').firstElementChild || $('ef-top').firstElementChild)?.focus();
}

// A live channel (or a programme on one) among the search results: its logo, its name, and what's
// on. Choosing it tunes in (a programme that hasn't started says when it does).
function liveCard(c, sub, title) {
  const poster = el('span', { class: 'poster live-logo' }, c.name);
  if (c.logo) {
    const img = el('img', { alt: '', loading: 'lazy', src: c.logo });
    img.addEventListener('error', () => img.remove());
    poster.append(img);
  }
  const card = el('button', {
    class: 'card live-result', nav: true,
    onclick: () => (c.start && c.start > Date.now() ? toast(`${title} starts ${whenOn(c)} on ${c.name}.`, 4000) : tuneIn(c)),
  }, poster, el('span', { class: 'name', textContent: title || c.name }), el('span', { class: 'sub', textContent: sub }));
  card.dataset.key = `live:${c.id}:${c.start || ''}`;
  return card;
}

function resultCard(item) {
  const poster = el('span', { class: 'poster' }, item.title);
  if (item.image) {
    const src = item.kind === 'jf' ? item.image : `${IMG}${item.kind === 'person' ? 'w185' : 'w342'}${item.image}`;
    const img = el('img', { alt: '', loading: 'lazy', src });
    // (No wide picture? The poster again; no poster either, just the name.)
    img.addEventListener('error', () => {
      const poster0 = card.dataset.posterSrc;
      if (poster0 && img.src !== poster0) img.src = poster0; else img.remove();
    });
    poster.append(img);
  }
  if (item.kind === 'jf') {
    if (item.progress > 0) poster.append(el('span', { class: 'bar-track' }, el('span', { style: { width: `${Math.round(item.progress * 100)}%` } })));
  }
  const card = el('button', {
    class: `card ${item.kind}`, nav: true,
    onclick: () => (item.kind === 'person' ? openPerson(item, card) : item.kind === 'jf' ? openJfCard(item) : openDetail(item)),
  },
  poster,
  el('span', { class: 'name', textContent: item.title }),
  el('span', { class: 'sub', textContent: item.sub }));
  card.dataset.key = cardKey(item);
  card.tvItem = item; // for the big view
  return card;
}

async function openPerson(item, card) {
  search.person = item.id;
  search.personCard = card;
  showParts();
  $('results').classList.remove('stale');
  $('results-label').textContent = `Loading ${item.title}…`;
  const res = await tv.person(item.id);
  if (search.person !== item.id) return;
  if (res.error) return showMessage(res.error);
  renderResults(res.ok.works, `Known for · ${res.ok.name}`);
  tvNav.focusIn($('results'));
}

// Typed on a real keyboard: Enter then means "that's it" (Done, or over to the results), not the
// on-screen key that happens to be lit, until you move with the arrows.
let typedByKeys = false;
document.addEventListener('keydown', (e) => {
  if (e.key.startsWith('Arrow') || !['ask', 'search'].includes(screen)) { typedByKeys = false; return; }
  if (e.key !== 'Enter' || !typedByKeys) return;
  e.preventDefault(); e.stopImmediatePropagation();
  typedByKeys = false;
  if (screen === 'ask') askKeys.handle('menu');
  else (document.querySelector('#results > [data-nav]'))?.focus();
}, true);

// Physical keyboards work too, pasting included (Ctrl+V or Shift+Insert): these screens aren't
// real text boxes, so the clipboard is read through the app.
document.addEventListener('keydown', async (e) => {
  const pasting = ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v') || (e.shiftKey && e.key === 'Insert');
  const findTab = screen === 'settings' && settingsTab === 'find';
  if (pasting && (screen === 'ask' || screen === 'search' || findTab)) {
    e.preventDefault();
    const text = await tv.clipboardText();
    if (!text) return;
    if (findTab) { settingsFind.query = (settingsFind.query + text).slice(0, 60); renderSettingsFind(); }
    else if (screen === 'ask') setAsk(ask.value + text);
    else setQuery((search.query + text).replace(/^\s+/, '').replace(/ {2,}/g, ' ').slice(0, 60));
    return;
  }
  if (screen === 'ask' && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); askErase(); }
    else if (e.key.length === 1) { e.preventDefault(); askType(e.key); typedByKeys = e.isTrusted && e.key !== ' '; }
    return;
  }
  if (screen !== 'search' || e.ctrlKey || e.altKey || e.metaKey) return;
  if ((e.key === 'Backspace' && window.tvTypes()) || e.key === 'Delete') { e.preventDefault(); erase(); }
  else if (e.key.length === 1 && !/\p{C}/u.test(e.key)) { e.preventDefault(); type(e.key.toLowerCase()); if (e.key !== ' ') typedByKeys = true; }
});

// ------------------------------------------------------------ detail

let detailSeq = 0;
let detailItem = null; // the title whose page is showing (B from a "More like this" title comes back to it)
let likeFocus = null;  // { kind, id } of the More like this card to highlight once the row is drawn
let appsState = { vacuumtube: false, jellyfin: false, mpv: false };
let playerChoice = 'mpv';

async function refreshApps(again = false) {
  appsState = (await tv.apps(again)) || appsState;
  const badge = (id, key) => {
    const where = appsState.where && appsState.where[key];
    $(id).textContent = appsState[key] ? '✓ Installed' : 'Not installed';
    $(id).className = `app-badge ${appsState[key] ? 'yes' : 'no'}`;
    $(id).title = where || '';
  };
  badge('app-mpv-badge', 'mpv');
  badge('app-vt-badge', 'vacuumtube');
  badge('app-jf-badge', 'jellyfin');
  $('app-vt-state').textContent = appsState.vacuumtube
    ? `YouTube opens in VacuumTube${appsState.where && appsState.where.vacuumtube ? ` (${appsState.where.vacuumtube})` : ''}.`
    : 'Not found on this computer, so YouTube opens in the browser here. VacuumTube is the better app for watching YouTube on a TV.';
  $('app-mpv-state').textContent = appsState.mpv
    ? 'Installed. Plays Jellyfin files as they are: no transcoding, surround sound, HDR.'
    : 'The best way to play Jellyfin titles. Not installed, so they play in the built-in player for now.';
  $('app-jf-state').textContent = appsState.jellyfin
    ? 'Installed. Jellyfin titles open in it.'
    : 'Not installed, so Jellyfin titles open in the web player here.';
}

function status(text) {
  $('d-status').textContent = text || '';
  $('d-status').hidden = !text;
}

// Jellyfin servers that have this title get a button each, named after the server.
async function addJellyfinButtons(d, seq, early) {
  const res = (early && await early) || await tv.jfFind(d.kind, d.id, d.title, d.year);
  if (seq !== detailSeq || screen !== 'detail' || !res || !res.ok) return;
  const watch = $('d-watch');
  const placeholder = watch.querySelector('.placeholder');
  const resume = watch.querySelector('.resume');
  // Still on the button we focused when the page opened? Then the Jellyfin button can take over
  // (unless that's the Resume button: it stays first, and keeps the focus).
  const untouched = !resume && document.activeElement === watch.firstElementChild;
  const placeholderFocused = untouched || (placeholder && document.activeElement === placeholder);
  const buttons = res.ok.matches.map((m) => el('button', {
    class: `watch-btn jellyfin${String(m.serverId).startsWith('plex-') ? ' plex' : ''}`, nav: true, textContent: m.serverName,
    onclick: () => { remember(d, m.serverName); openOnJellyfin(m); },
  }));
  if (buttons.length) {
    if (placeholder) placeholder.remove();
    $('d-watch-label').textContent = 'Watch on';
    if (resume) resume.after(...buttons); else watch.prepend(...buttons);
    if (placeholderFocused || !watch.contains(document.activeElement)) buttons[0].focus();
    $('d-mpv').hidden = !(playerChoice === 'mpv' && !appsState.mpv);
    renderServerExtras(seq, res.ok.matches);
  }
  if (res.ok.signedOut.length) status('One of your servers needs you to sign in again. You can do that in Settings → Setup → Home servers.');
}

const clock = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

// A show opens its episodes; a movie plays (asking first if you're partway through), in the
// version and with the sound track picked under the buttons, if there's a choice.
async function openOnJellyfin(m) {
  if (m.itemType === 'Series') return openEpisodes(m);
  status('');
  const choice = pickFor(m.serverId);
  const r = await tv.jfItem(m.serverId, choice ? choice.itemId : m.itemId);
  if (r.error) { status('Couldn\'t reach that server. Check it\'s running and try again.'); return; }
  playJellyfin(m.serverId, r.ok, status, { choice });
}

// ---- Your server's copy: versions, sound tracks and extras
//
// Versions (a RiffTrax or commentary copy filed beside the film, or a Plex edition) and sound
// tracks show as Version and Sound under the Watch on buttons, for the first of your servers that
// has a choice, when it plays in mpv (only mpv can be told which). Extras (featurettes, deleted
// scenes…) from every server that has the title go in a row on the right, and play on A.
let detailPick = null; // { serverId, serverName, versions, v: chosen version, aid: chosen sound track (null: the version's own) }
function pickFor(serverId, itemId) {
  const p = detailPick;
  if (!p || p.serverId !== serverId) return null;
  const v = p.versions[p.v];
  if (itemId && v.itemId !== itemId) return null;
  return { itemId: v.itemId, sourceId: v.sourceId, aid: p.aid || undefined, label: p.versions.length > 1 ? v.name : '' };
}
async function renderServerExtras(seq, matches) {
  const found = await Promise.all(matches.map((m) => tv.jfExtras(m.serverId, m.itemId, m.editions)
    .then((r) => ({ m, x: r && r.ok })).catch(() => ({ m, x: null }))));
  if (seq !== detailSeq || screen !== 'detail') return;
  // (The same extra on two servers shows once.)
  const seen = new Set();
  const cards = [];
  // (A show: its seasons' own extras are with their episodes.)
  const inSeasons = Math.max(0, ...found.map(({ x }) => (x && x.inSeasons) || 0));
  $('d-extras-seasons').textContent = inSeasons ? `${inSeasons === 1 ? 'One more is' : `${inSeasons} more are`} with ${inSeasons === 1 ? 'its season' : 'their seasons'}, under Episodes.` : '';
  $('d-extras-seasons').hidden = !inSeasons;
  for (const { m, x } of found) {
    for (const e of (x && x.extras) || []) {
      const key = `${e.name.toLowerCase().trim()}|${e.minutes}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push(extraCard(m, e));
    }
  }
  $('d-extras').replaceChildren(...cards);
  $('d-extras').dataset.row = '';
  $('d-extras-box').hidden = !cards.length && !inSeasons;
  const inMpv = (serverId) => appsState.mpv && (String(serverId).startsWith('plex-') || playerChoice === 'mpv');
  const hit = found.find(({ m, x }) => m.itemType === 'Movie' && x && inMpv(m.serverId) &&
    (x.versions.length > 1 || x.versions.some((v) => v.audio.length > 1)));
  if (!hit) return;
  detailPick = { serverId: hit.m.serverId, serverName: hit.m.serverName, versions: hit.x.versions, v: 0, aid: null, many: matches.length > 1 };
  renderPick();
}
function renderPick() {
  const p = detailPick;
  if (!p) { $('d-pick').hidden = true; return; }
  const was = document.activeElement && document.activeElement.dataset.pick;
  const pill = (key, text, on, choose) => {
    const b = el('button', { class: `pill${on ? ' chosen' : ''}`, nav: true, textContent: text, title: text, onclick: () => { choose(); renderPick(); } });
    b.dataset.pick = key;
    return b;
  };
  $('d-version-label').textContent = p.many ? `Version on ${p.serverName}` : 'Version';
  $('d-version').replaceChildren(...p.versions.map((v, i) => pill(`v${i}`, v.name, i === p.v, () => { p.v = i; p.aid = null; })));
  $('d-version-box').hidden = p.versions.length < 2;
  const tracks = p.versions[p.v].audio;
  const own = (tracks.find((t) => t.isDefault) || tracks[0] || {}).aid;
  $('d-sound').replaceChildren(...tracks.map((t) => pill(`a${t.aid}`, t.label, t.aid === (p.aid || own), () => { p.aid = t.aid === own ? null : t.aid; })));
  $('d-sound-box').hidden = tracks.length < 2;
  $('d-pick').hidden = $('d-version-box').hidden && $('d-sound-box').hidden;
  const back = was && $('d-pick').querySelector(`[data-pick="${was}"]`);
  if (back) back.focus();
  else if (was && was.startsWith('a')) ($('d-sound').querySelector('.chosen') || $('d-version').querySelector('.chosen'))?.focus();
}
function extraCard(m, e) {
  const art = el('span', { class: 'extra-pic' }, el('span', { textContent: e.name }));
  if (e.picture) {
    const img = el('img', { alt: '', loading: 'lazy', src: e.picture });
    img.addEventListener('error', () => img.remove());
    art.append(img);
  }
  const b = el('button', {
    class: 'person extra', nav: true,
    onclick: () => playJellyfin(m.serverId, { id: e.itemId, type: 'Video', name: e.name, position: 0, played: false }, status, { direct: true }),
  }, art, el('span', { class: 'p-name', textContent: e.name }), el('span', { class: 'p-role', textContent: [e.kind, e.minutes ? `${e.minutes} min` : ''].filter(Boolean).join(' · ') }));
  b.dataset.extra = e.itemId;
  return b;
}

async function playJellyfin(serverId, item, say, { direct = false, choice = null } = {}) {
  let resume = direct && item.position > 30 && !item.played;
  // (Plex always plays in mpv when it's there; Jellyfin uses the player chosen in Settings.)
  const player = String(serverId).startsWith('plex-') ? 'mpv' : playerChoice;
  if (!direct && item.position > 30 && !item.played && player === 'mpv' && appsState.mpv) {
    const choice = await chooseResume(item);
    if (!choice) return;
    resume = choice === 'resume';
  }
  const opening = player === 'desktop' && appsState.jellyfin ? 'in Jellyfin Desktop… close it to come back here.'
    : player === 'mpv' && appsState.mpv ? 'in mpv… stop it to come back here.' : '…';
  say(`Opening ${item.name}${choice && choice.label ? ` (${choice.label})` : ''} ${opening}`);
  const r = await tv.jfPlay(serverId, item.id, item.type, item.name, resume, choice);
  if (r.error) say(r.error === 'busy' ? 'Something is already playing.' : r.error === 'parental' ? ERRORS.parental : 'Couldn\'t start that. Check the server is running and try again.');
  else if (r.ok.app === 'desktop' && !r.ok.shown) {
    say('Jellyfin Desktop is open, but couldn\'t jump to this title. Make sure it\'s signed in to the same server and account.');
  } else if (r.ok.app === 'web') say('');
}

// ------------------------------------------------------------ resume or start over

const choose = { resolve: null };

function chooseResume(item) {
  go('choose');
  $('choose-eyebrow').textContent = item.series ? `${item.series} · S${item.season}E${item.episode}` : 'Continue watching';
  $('choose-title').textContent = item.name;
  $('choose-resume').textContent = `Resume from ${clock(item.position)}`;
  $('choose-resume').focus();
  return new Promise((resolve) => { choose.resolve = resolve; });
}

// "Are you sure?": a screen of its own, starting on No (B is No too). Resolves true for Yes.
const sure = { resolve: null };
function askSure({ eyebrow = '', title, yes = 'Yes', no = 'No', fine = '' }) {
  $('sure-eyebrow').textContent = eyebrow;
  $('sure-title').textContent = title;
  $('sure-yes').textContent = yes;
  $('sure-no').textContent = no;
  $('sure-fine').textContent = fine;
  $('sure-fine').hidden = !fine;
  go('sure');
  $('sure-no').focus();
  return new Promise((resolve) => { sure.resolve = resolve; });
}
function finishSure(yes) {
  const resolve = sure.resolve;
  sure.resolve = null;
  const prev = trail.pop();
  if (prev) {
    show(prev.screen);
    if (prev.focus && prev.focus.isConnected) prev.focus.focus();
  }
  if (resolve) resolve(yes);
}
$('sure-yes').addEventListener('click', () => finishSure(true));
$('sure-no').addEventListener('click', () => finishSure(false));

function finishChoose(result) {
  const resolve = choose.resolve;
  choose.resolve = null;
  const prev = trail.pop();
  if (prev) {
    show(prev.screen);
    if (prev.focus && prev.focus.isConnected) prev.focus.focus();
  }
  if (resolve) resolve(result);
}

$('choose-resume').addEventListener('click', () => finishChoose('resume'));
$('choose-start').addEventListener('click', () => finishChoose('start'));

// ------------------------------------------------------------ episodes

const eps = { serverId: null, seriesId: null, seasonId: null, seasons: [] };

function epStatus(text) {
  $('ep-status').textContent = text || '';
  $('ep-status').hidden = !text;
}

async function openEpisodes(m) {
  go('episodes');
  Object.assign(eps, { serverId: m.serverId, seriesId: m.itemId, seasonId: null, seasons: [] });
  $('ep-server').textContent = `On ${m.serverName}`;
  $('ep-title').textContent = m.name;
  $('ep-next').replaceChildren();
  $('ep-seasons').replaceChildren();
  $('ep-list').replaceChildren(el('p', { class: 'ep-desc', textContent: 'Loading…' }));
  epStatus('');
  const [seasons, next] = await Promise.all([tv.jfSeasons(m.serverId, m.itemId), tv.jfNextUp(m.serverId, m.itemId)]);
  if (seasons.error) { $('ep-list').replaceChildren(); epStatus('Couldn\'t reach that server.'); return; }
  eps.seasons = seasons.ok;
  renderNext(next.ok || null);
  const nextSeason = next.ok && eps.seasons.find((s) => s.index === next.ok.season);
  // Came from "Episodes about …": open at that episode instead.
  const hint = episodeHint && Date.now() - episodeHint.at < 30 * 60_000 ? episodeHint : null;
  const hintSeason = hint && eps.seasons.find((s) => s.index === hint.season);
  if (hintSeason) {
    await showSeason(hintSeason.id);
    const row = $('ep-list').querySelector(`[data-ep="${hint.episode}"]`);
    if (row) { row.scrollIntoView({ block: 'center' }); row.focus(); return; }
  }
  await showSeason((nextSeason || eps.seasons[0] || {}).id, next.ok ? next.ok.id : null);
  ($('ep-next').firstElementChild || $('ep-list').firstElementChild || $('ep-seasons').firstElementChild)?.focus();
}

function renderNext(item) {
  const box = $('ep-next');
  box.replaceChildren();
  if (!item) return;
  const where = item.position > 30 ? `resume ${clock(item.position)}` : 'next up';
  box.append(el('button', {
    class: 'watch-btn jellyfin', nav: true, onclick: () => playJellyfin(eps.serverId, item, epStatus),
  }, document.createTextNode(`S${item.season}E${item.episode} · ${item.name}`), el('small', { textContent: where })));
}

// The chosen season kept in view along its row (owner: with L1 / R1 from the episode list, the
// chosen one went off the side): from where the row was, glided so it sits in the middle when it
// can. (Rebuilding the buttons puts the row back at the start, hence wasAt.)
function seasonInView(wasAt = 0) {
  const box = $('ep-seasons');
  const chosen = box.querySelector('.chosen');
  box.scrollLeft = wasAt;
  if (!chosen) return;
  const max = box.scrollWidth - box.clientWidth;
  if (max <= 0) return;
  const target = Math.max(0, Math.min(max, chosen.offsetLeft - box.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2));
  box.scrollTo({ left: target, behavior: lessMotion() ? 'instant' : 'smooth' });
}

// L1 / R1 on the episodes screen: previous / next season, wherever you are on the screen.
async function stepSeason(dir) {
  const i = eps.seasons.findIndex((s) => s.id === eps.seasonId);
  const next = eps.seasons[i + dir];
  if (!next) { if (window.tvSound) window.tvSound('edge'); return; }
  if (window.tvSound) window.tvSound('move');
  const onList = $('ep-list').contains(document.activeElement);
  await showSeason(next.id);
  // Keep your place: stay in the episode list (first episode) or on the season buttons.
  (onList ? $('ep-list').firstElementChild : $('ep-seasons').querySelector('.chosen'))?.focus();
  $('ep-list').scrollTop = 0;
}

async function showSeason(seasonId, highlightId) {
  if (!seasonId) { $('ep-list').replaceChildren(); return; }
  eps.seasonId = seasonId;
  const seasonsBox = $('ep-seasons');
  const wasAt = seasonsBox.scrollLeft;
  seasonsBox.replaceChildren(...eps.seasons.map((s) => el('button', {
    class: `pill${s.id === seasonId ? ' chosen' : ''}`, nav: true, textContent: s.name,
    onclick: () => showSeason(s.id).then(() => seasonsBox.querySelector('.chosen')?.focus()),
  })));
  seasonInView(wasAt);
  const r = await tv.jfEpisodes(eps.serverId, eps.seriesId, seasonId);
  if (eps.seasonId !== seasonId) return;
  const list = $('ep-list');
  list.replaceChildren();
  if (r.error) { epStatus('Couldn\'t load episodes.'); return; }
  for (const e of r.ok) {
    const side = el('span', { class: 'ep-side' }, document.createTextNode(e.runtime ? `${Math.round(e.runtime / 60)} min` : ''));
    if (e.played) side.append(el('span', { class: 'seen', textContent: '✓' }));
    const row = el('button', { class: 'ep-row', nav: true, onclick: () => playJellyfin(eps.serverId, e, epStatus) },
      el('span', { class: 'num', textContent: e.episode ?? '' }),
      el('span', {}, el('span', { class: 'ep-name', textContent: e.name }), el('span', { class: 'ep-desc', textContent: e.overview })),
      side);
    row.querySelector('.ep-name').style.display = 'block';
    row.querySelector('.ep-desc').style.display = 'block';
    if (e.position > 0 && e.runtime && !e.played) {
      row.append(el('span', { class: 'bar', style: { width: `${Math.min(100, (e.position / e.runtime) * 100)}%` } }));
    }
    row.dataset.id = e.id;
    if (e.episode != null) row.dataset.ep = String(e.episode);
    list.append(row);
  }
  if (highlightId) list.querySelector(`[data-id="${CSS.escape(highlightId)}"]`)?.scrollIntoView({ block: 'center' });
  seasonExtras(seasonId);
}

// This season's extras, under its episodes (from an extras folder inside the season's folder, or
// named "S02 …"; the whole show's are on its page).
async function seasonExtras(seasonId) {
  const season = eps.seasons.find((s) => s.id === seasonId);
  if (!season || season.index == null) return;
  const r = await tv.jfSeasonExtras(eps.serverId, eps.seriesId).catch(() => null);
  const list = (r && r.ok && r.ok.seasons[season.index]) || [];
  if (eps.seasonId !== seasonId || !list.length || $('ep-list').querySelector('.ep-extras')) return;
  const m = { serverId: eps.serverId };
  const row = el('div', { class: 'people-row extras-row ep-extras' }, ...list.map((e) => extraCard(m, e)));
  row.dataset.row = '';
  $('ep-list').append(el('h3', { class: 'ep-extras-head', textContent: `Extras for ${season.name}` }), row);
}

// Back from mpv: refresh what's watched and what's next.
tv.onJfPlayed(async ({ serverId, itemId, error }) => {
  if (!error) loadRows(); // Jump back in / Up next
  if (error) {
    (screen === 'episodes' ? epStatus : screen === 'detail' ? status : toast)(error === 'mpv-crashed' ? 'mpv crashed. The log (Settings → Advanced → Developer) has what it said.'
      : error === 'mpv-failed'
      ? 'mpv quit straight away. The log (Settings → Advanced → Developer) has what it said; or pick another player in Settings → Playback → Playing.'
      : 'mpv didn\'t start. Check it\'s installed, or pick another player in Settings → Playback → Playing.');
    return;
  }
  status('');
  epStatus('');
  refreshResume();
  if (screen === 'episodes' && serverId === eps.serverId) {
    const focusedId = document.activeElement && document.activeElement.dataset.id;
    const next = await tv.jfNextUp(eps.serverId, eps.seriesId);
    renderNext(next.ok || null);
    await showSeason(eps.seasonId);
    (focusedId && $('ep-list').querySelector(`[data-id="${CSS.escape(focusedId)}"]`) || $('ep-next').firstElementChild || $('ep-list').firstElementChild)?.focus();
  }
});

// A title's QR codes (TMDB, IMDb): a screen of their own, B or Done closes it.
let detailQr = null;
async function showTitleQr(d) {
  if (!d) return;
  const r = await tv.titleQr(d.kind, d.id, d.imdbId);
  if (!r.ok || !r.ok.length) { toast('Couldn\'t make the codes.', 3000); return; }
  $('qr-title').textContent = d.title;
  $('qr-pair').replaceChildren(...r.ok.map((q) => {
    const box = el('div', { class: 'qr' });
    box.innerHTML = q.svg; // (made by the app from the page's address)
    return el('figure', {}, box, el('figcaption', {}, document.createTextNode(q.name), el('small', { textContent: q.url.replace(/^https:\/\/(www\.)?/, '') })));
  }));
  go('qr');
  $('qr-close').focus();
}
$('d-qr').addEventListener('click', () => showTitleQr(detailQr));
$('qr-close').addEventListener('click', () => back());

// When something is on, as a short phrase: "on now", "at 9:00 PM", "Tue 9:00 PM".
function whenOn(p) {
  if (p.start <= Date.now()) return 'on now';
  const d = new Date(p.start);
  const today = new Date().toDateString() === d.toDateString();
  return today ? `at ${timeOf(p.start)}` : `${d.toLocaleDateString([], { weekday: 'short' })} ${timeOf(p.start)}`;
}
// Tune in to a channel from search or a title's page.
function tuneIn(c) { playLive([c], c); }

// A title's page: the same title on your live channels, now or in the next two days.
// A title you went to watch somewhere waits in Jump back in; this takes it out by hand (a film
// leaves by itself once you've watched it; a series only this way).
async function renderTried(d, seq) {
  const has = await tv.triedHas(d.kind, d.id);
  if (screen !== 'detail' || seq !== detailSeq) return;
  $('d-tried').hidden = !has;
  $('d-tried-out').onclick = async () => {
    const at = document.activeElement === $('d-tried-out');
    await tv.triedRemove(d.kind, d.id);
    $('d-tried').hidden = true;
    toast(`${d.title} is out of Jump back in.`, 3000);
    if (at) { const first = $('d-watch').querySelector('[data-nav]'); if (first) first.focus(); }
    loadRows();
  };
}

// X (Delete) on a card in Jump back in takes it out, after "are you sure?". A title you tried on a
// website leaves the list; one from your server is hidden here (the server isn't changed) until
// you play it again.
const inJump = (card) => Boolean(card && card.classList && card.classList.contains('card') && card.tvItem
  && card.closest('#rows .row') && card.closest('.row').dataset.title === 'Jump back in');
document.addEventListener('keydown', (e) => {
  if (screen !== 'home' || view !== 'home' || e.key !== 'Delete') return;
  const card = document.activeElement;
  if (!inJump(card)) return;
  e.preventDefault();
  removeFromJump(card);
});
async function removeFromJump(card) {
  const it = card.tvItem;
  const server = it.kind === 'jf';
  const yes = await askSure({
    eyebrow: 'Jump back in', title: `Take “${it.title}” out of Jump back in?`, yes: 'Take it out', no: 'Keep it',
    fine: server ? 'It comes back if you play it again. Nothing changes on your server.' : 'It comes back if you go to watch it again.',
  });
  if (!yes) return;
  const ok = await tv.jumpRemove(server
    ? { kind: 'jf', serverId: String(it.serverId), itemId: String(it.item.id), lastPlayed: String(it.item.lastPlayed || '') }
    : { kind: it.kind, id: it.id });
  if (!ok) { toast('That couldn\'t be taken out.', 3000); return; }
  // Land on the card beside it (kept when the row is drawn again).
  if (card.isConnected) {
    const cards = [...card.parentElement.querySelectorAll('.card')];
    const i = cards.indexOf(card);
    const beside = cards[i + 1] || cards[i - 1];
    if (beside) beside.focus();
    card.remove();
    if (!beside) (document.querySelector('#tabs .tab.chosen') || $('open-search')).focus();
  }
  toast(`${it.title} is out of Jump back in.`, 3000);
  loadRows();
}
// The X Remove prompt at the bottom shows while a Jump back in card is selected.
// (data-off too, so relabelling the buttons doesn't bring a hidden hint back.)
const hintWhen = (h, on) => { if (!h) return; h.dataset.off = on ? '0' : '1'; h.hidden = !on || !h.querySelector('kbd')?.textContent && !h.querySelector('kbd svg'); };
document.addEventListener('focusin', (e) => hintWhen($('hint-jump'), inJump(e.target)));

// Y (a space on our screens) in a long list: back to the top. The Live channel list goes to the
// categories, an episode list to its season buttons (or the button above it), scrolled to the top.
function toTop() {
  const at = document.activeElement;
  const instant = { behavior: 'instant' };
  if (screen === 'home' && $('live-list').contains(at)) {
    $('live-list').scrollTo({ top: 0, ...instant });
    live.lastId = null; // (Down from the categories: the first channel, not the one you were on)
    ($('live-groups').querySelector('.chosen') || $('live-groups').querySelector('[data-nav], button'))?.focus();
    return true;
  }
  if (screen === 'episodes' && $('ep-list').contains(at)) {
    $('ep-list').scrollTo({ top: 0, ...instant });
    ($('ep-seasons').querySelector('.chosen') || $('ep-next').firstElementChild || $('ep-list').firstElementChild)?.focus();
    return true;
  }
  if (screen === 'epfound' && $('ef-list').contains(at)) {
    $('ef-list').scrollTo({ top: 0, ...instant });
    ($('ef-top').firstElementChild || $('ef-list').firstElementChild)?.focus();
    return true;
  }
  // Anywhere else with a long list (owner: "Put that everywhere"): Home's rows go back to the
  // first row; any other scrolled list (a genre's films, the library, search results, Settings, a
  // title's right side, artist pages…) goes back to its first item. Not while typing.
  if (!at || at === document.body || typingHere(at)) return false;
  if (screen === 'home' && view === 'home' && $('rows').contains(at)) {
    const rows = cardsRows();
    const cur = at.closest('.row');
    if (!cur || !rows[0] || cur === rows[0]) return false;
    switchRow(cur, rows[0]); // (as Down and Up do, so each layout moves its own way)
    return true;
  }
  const box = scrollBoxOf(at);
  if (!box || box.scrollTop < 4) return false;
  const first = [...box.querySelectorAll('[data-nav]')].find((n) => !n.hidden && n.offsetParent && !n.disabled);
  if (!first || first === at) return false;
  box.scrollTo({ top: 0, ...instant });
  first.focus({ preventScroll: true });
  box.scrollTo({ top: 0, ...instant });
  return true;
}

// The box that scrolls around a highlighted item (the nearest one that's scrolled or can scroll).
function scrollBoxOf(n) {
  for (let x = n.parentElement; x && x !== document.body; x = x.parentElement) {
    if (x.scrollHeight <= x.clientHeight + 4) continue;
    if (/(auto|scroll)/.test(getComputedStyle(x).overflowY)) return x;
  }
  return null;
}
// (Y is a space there.)
const typingHere = (n) => screen === 'ask' || Boolean(n.closest('#osk, #osk-sugg, input, textarea, [contenteditable="true"], .kb'));
// Whether Y would take you somewhere from here (for the "Y Back to top" hint on Home).
function topFrom(n) {
  if (screen !== 'home' || !n || typingHere(n)) return false;
  if ($('live-list').contains(n)) return true;
  if (view === 'home' && $('rows').contains(n)) { const r = n.closest('.row'); return Boolean(r && r !== cardsRows()[0]); }
  const box = scrollBoxOf(n);
  return Boolean(box && box.scrollTop >= 4);
}
document.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || e.ctrlKey || e.altKey || e.metaKey) return;
  if (toTop()) { e.preventDefault(); e.stopPropagation(); if (window.tvSound) window.tvSound('move'); }
  // (Already at the top: Y on a title does nothing, rather than "clicking" it open.)
  else if (document.activeElement && document.activeElement.closest('.card') && !typingHere(document.activeElement)) e.preventDefault();
}, true);
document.addEventListener('focusin', (e) => hintWhen($('hint-top'), topFrom(e.target)));
let topHintFrame = 0; // (and once a list has glided, since that's when it counts as scrolled)
document.addEventListener('scroll', () => {
  if (topHintFrame || screen !== 'home') return;
  topHintFrame = requestAnimationFrame(() => { topHintFrame = 0; hintWhen($('hint-top'), topFrom(document.activeElement)); });
}, { capture: true, passive: true });

async function renderOnAir(title, seq) {
  const found = await tv.liveOnAir(title);
  if (screen !== 'detail' || seq !== detailSeq || !Array.isArray(found) || !found.length) return;
  // One line per channel (its number, name and who provides it), with every time it's on under it.
  const byChannel = new Map();
  for (const p of found) { if (!byChannel.has(p.id)) byChannel.set(p.id, []); byChannel.get(p.id).push(p); }
  $('d-live-row').replaceChildren(...[...byChannel.values()].map((times) => {
    const c = times[0];
    const head = el('p', { class: 'live-on-head' },
      ...(c.number ? [el('span', { class: 'live-on-num', textContent: c.number })] : []),
      document.createTextNode(c.name),
      ...(c.providers && c.providers.length ? [el('small', { textContent: c.providers.join(' · ') })] : []));
    return el('div', { class: 'live-on' }, head, el('div', { class: 'mini-row' }, ...times.map((p) => el('button', {
      class: 'pill', nav: true,
      onclick: () => (p.start <= Date.now() ? tuneIn(p) : toast(`${p.title} starts ${whenOn(p)} on ${c.number ? `${c.number} · ` : ''}${c.name}.`, 4000)),
    }, document.createTextNode(whenOn(p).replace(/^on now$/, 'On now · watch'))))));
  }));
  $('d-live').hidden = false;
}

// again: coming back to this page (B from a title opened from it), so no new step on the trail.
async function openDetail(item, { again = false } = {}) {
  const seq = ++detailSeq;
  detailItem = item;
  status('');
  $('d-vt').hidden = true;
  if (again) show('detail'); else go('detail');
  $('d-kind').textContent = item.kind === 'tv' ? 'Series' : 'Film';
  $('d-title').textContent = item.title;
  // Shimmering placeholders where the details, the length and where to watch are on their way.
  const bar = (w) => el('span', { class: 'skeleton-line', style: { width: w } });
  $('d-meta').replaceChildren(bar('16rem'));
  $('d-rating').hidden = true;
  $('d-tagline').hidden = true;
  $('d-overview').replaceChildren(bar('92%'), el('br'), bar('86%'), el('br'), bar('60%'));
  $('d-overview').classList.remove('open'); $('d-more-text').hidden = true;
  $('d-backdrop').style.backgroundImage = '';
  $('d-watch').replaceChildren(el('button', { class: 'watch-btn plain loading', nav: true }, el('span', { class: 'wb-name', textContent: 'Finding where to watch…' }), bar('9rem')));
  $('d-watch-label').textContent = 'Watch on';
  // (Before they're hidden: a hidden row can't be scrolled. Each title's rows start at their beginning, wherever the last title's were left.)
  for (const id of ['d-people', 'd-like', 'd-extras']) $(id).scrollLeft = 0;
  detailPick = null;
  $('d-pick').hidden = true;
  for (const box of document.querySelectorAll('#screen-detail .d-main, #screen-detail .d-side')) box.scrollTop = 0; // (each title starts at the top)
  for (const id of ['d-phone', 'd-live', 'd-elsewhere', 'd-other', 'd-free', 'd-trakt', 'd-tried', 'd-people-box', 'd-like-box', 'd-extras-box', 'd-yt', 'd-trailer']) $(id).hidden = true;
  stopTrailer('detail');
  $('d-side-loading').hidden = false;
  $('d-watch').firstElementChild.focus();

  // Your own servers are checked at the same time as the details, so they show up first.
  const ref = item.kind === 'jf' ? item.tmdb : (item.kind === 'movie' || item.kind === 'tv') ? { kind: item.kind, id: item.id } : null;
  const jfEarly = ref ? tv.jfFind(ref.kind, ref.id, item.title, item.year || null).catch(() => null) : null;
  const res = await tv.details(item.kind, item.id);
  if (screen !== 'detail' || seq !== detailSeq) return;
  $('d-side-loading').hidden = true;
  if (res.error) {
    $('d-meta').textContent = '';
    $('d-overview').textContent = ERRORS[res.error] || ERRORS.failed;
    $('d-watch').replaceChildren(el('button', { class: 'watch-btn plain', nav: true, textContent: 'Back', onclick: back }));
    $('d-watch').firstElementChild.focus();
    return;
  }
  const d = res.ok;
  $('d-kind').textContent = d.kind === 'tv' ? 'Series' : 'Film';
  $('d-title').textContent = d.title;
  // Its length and when it would end if you started now (or, partway in, when it would finish).
  const left = item.kind === 'jf' && item.item && item.progress > 0 && item.item.runtime ? (item.item.runtime - item.item.position) / 60 : 0;
  const parts = d.meta.split('  ·  ').filter((x) => !/^\d+h \d+m$/.test(x));
  $('d-meta').textContent = [...parts.slice(0, 1), ...runtimeBits({ minutes: d.minutes, leftMinutes: left, series: d.kind === 'tv' }), ...parts.slice(1)].join('  ·  ');
  if (d.rating) { $('d-rating').textContent = `★ ${d.rating}`; $('d-rating').hidden = false; }
  $('d-overview').textContent = d.overview;
  if (d.backdrop) $('d-backdrop').style.backgroundImage = `url("${IMG}w1280${d.backdrop}")`;
  detailTrailer(d);

  // Your services first (as TMDB's answer lists them), then ones you don't have, marked as such.
  const mine = d.onServices.map((id) => services.find((s) => s.id === id)).filter(Boolean);
  const isYours = (s) => !d.yours || d.yours.includes(s.id);
  const sellers = (d.rentOnly || []).map((r) => ({ r, s: services.find((x) => x.id === r.serviceId) })).filter((x) => x.s);
  const watch = $('d-watch');
  watch.replaceChildren();
  // Each button says how you'd watch: included with the service, free, or rent / buy only.
  for (const s of mine) {
    const howText = HOW_TEXT[(d.serviceHow || {})[s.id]] || 'Included';
    watch.append(el('button', {
      class: `watch-btn${isYours(s) ? '' : ' not-yours'}`, nav: true,
      style: { '--svc': s.color, '--svc-text': textFor(s.color) },
      onclick: () => { remember(d, s.name); if (d.links && d.links[s.id]) tv.openLink(d.links[s.id], s.id); else tv.open(s.id, d.title); },
    }, el('span', { class: 'wb-name', textContent: s.name }), el('small', { textContent: isYours(s) ? howText : `Not one of yours · ${howText.toLowerCase()}` })));
  }
  for (const { r, s } of sellers) {
    watch.append(el('button', {
      class: 'watch-btn sells', nav: true,
      style: { '--svc': s.color },
      onclick: () => {
        remember(d, s.name);
        if (r.url) tv.openLink(r.url, r.storeId || s.id);
        else tv.open(r.storeId || s.id, d.title);
      },
    }, el('span', { class: 'wb-name', textContent: s.name }), el('small', { textContent: `Not included · ${rentBuyText(r)}` })));
  }
  if (mine.some(isYours)) $('d-watch-label').textContent = 'Watch on';
  else if (mine.length) $('d-watch-label').textContent = 'Not on your services; streaming on';
  else if (sellers.length) $('d-watch-label').textContent = 'Not included with your services';
  else {
    $('d-watch-label').textContent = `Not streaming on your services in ${d.region}`;
    watch.append(el('button', { class: 'watch-btn plain placeholder', nav: true, textContent: 'Back', onclick: back }));
  }
  $('d-vt').hidden = !(mine.some((s) => s.id === 'youtube') && !appsState.vacuumtube);
  renderElsewhere(d);
  $('d-free').hidden = true;
  renderFreeSearch(d);
  renderOnAir(d.title, seq);
  renderTried(d, seq);
  // QR codes for its TMDB and IMDb pages.
  detailQr = d;
  $('d-qr').querySelector('small').textContent = d.imdbId ? 'TMDB · IMDb' : 'TMDB';
  $('d-phone').hidden = false;
  renderTrakt(d, seq);
  renderPeople(d);
  renderMoreLike(d, seq);
  $('d-tagline').textContent = d.tagline || '';
  $('d-tagline').hidden = !d.tagline;
  // No description from TMDB? Use the one from your Jellyfin server, if this came from there.
  if (!d.overview && item.resume && item.resume.item && item.resume.item.overview) $('d-overview').textContent = item.resume.item.overview;
  fitOverview();
  $('d-credit').textContent = `Streaming availability from JustWatch${d.watchmode ? ' and Watchmode' : ''} · Details from TMDB`;
  detailResume = item.resume || null;
  if (detailResume) {
    const placeholder = watch.querySelector('.placeholder');
    if (placeholder) placeholder.remove();
    $('d-watch-label').textContent = 'Watch on';
    watch.prepend(resumeButton(detailResume));
  }
  // Still checking your servers? A shimmering spot where their buttons will go (first in line).
  const checking = el('div', { class: 'watch-btn plain checking' }, el('span', { class: 'wb-name', textContent: 'Checking your servers…' }), bar('7rem'));
  const resumeBtn = watch.querySelector('.resume');
  if (resumeBtn) resumeBtn.after(checking); else watch.prepend(checking);
  (watch.querySelector('.watch-btn[data-nav], button.watch-btn') || watch.firstElementChild).focus();
  renderYouTubeFind(d);
  addJellyfinButtons(d, seq, jfEarly).finally(() => checking.remove());
}

// "Find it on YouTube": searches YouTube (in VacuumTube when it's installed) for uploads of
// this title. Not YouTube's own rent / buy (that's under "Rent or buy").
function renderYouTubeFind(d) {
  const q = [d.title, d.year, d.kind === 'movie' ? 'full movie' : ''].filter(Boolean).join(' ');
  const b = el('button', { class: 'pill', nav: true, onclick: () => { remember(d, 'YouTube'); tv.findOnYouTube(q); } },
    el('span', { textContent: `Search YouTube for “${q}”` }));
  $('d-yt-row').replaceChildren(b);
  $('d-yt').hidden = false;
}

// "Resume" (or "Play next") from Jump back in / Up next: picks up right where you were.
let detailResume = null;
function resumeButton(c) {
  const it = c.item;
  const partway = it.position > 30 && !it.played;
  const what = it.type === 'Episode' ? `S${it.season}E${it.episode} · ${it.name}` : '';
  const sub = partway
    ? [what, `from ${clock(it.position)}`].filter(Boolean).join(' · ')
    : [what || it.name, `on ${c.serverName}`].join(' · ');
  return el('button', {
    class: 'watch-btn jellyfin resume', nav: true,
    onclick: () => playJellyfin(c.serverId, it, status, { direct: true, choice: it.type === 'Movie' ? pickFor(c.serverId, it.id) : null }),
  }, el('span', { class: 'wb-name', textContent: partway ? 'Resume' : it.type === 'Episode' ? 'Play next episode' : 'Play' }), el('small', { textContent: sub }));
}

// Back from watching: move the Resume button on (to where you stopped, or the next episode).
async function refreshResume() {
  const c = detailResume;
  if (!c || screen !== 'detail') return;
  const old = $('d-watch').querySelector('.resume');
  const r = c.item.type === 'Episode' ? await tv.jfNextUp(c.serverId, c.item.seriesId) : await tv.jfItem(c.serverId, c.item.id);
  if (detailResume !== c || !old || !old.isConnected) return;
  const it = r && r.ok;
  if (!it || (c.item.type === 'Movie' && it.played)) { old.remove(); detailResume = null; return; }
  detailResume = { ...c, item: it };
  const fresh = resumeButton(detailResume);
  const hadFocus = document.activeElement === old;
  old.replaceWith(fresh);
  if (hadFocus) fresh.focus();
}

// Everywhere else a title is available: every one opens something. Known services and stores open
// their own search for the title; anything else opens TMDB's where-to-watch page, which links to it.
let stores = [];
tv.stores().then((list) => { stores = list || []; });
const matches = (list, name) => list.find((x) => new RegExp(x.match, 'i').test(name));

const HOW_TEXT = { included: 'Included', free: 'Free', ads: 'Free with ads' };
const money = (n) => `$${Number(n).toFixed(2)}`;
// "Rent $3.99 · Buy $14.99", or "Rent or buy", "Buy only"...
function rentBuyText(x) {
  const parts = [];
  if (x.rent) parts.push(x.rentPrice != null ? `Rent ${money(x.rentPrice)}` : 'Rent');
  if (x.buy) parts.push(x.buyPrice != null ? `Buy ${money(x.buyPrice)}` : 'Buy');
  const priced = /\$/.test(parts.join(''));
  if (!parts.length || (!priced && parts.length === 2)) return 'Rent or buy';
  if (parts.length === 1) return parts[0].replace(/^(Rent|Buy)( (.*))?$/, (m, k, _, price) => (price ? `${k} only · ${price}` : `${k} only`));
  return parts.join(' · ');
}

function renderElsewhere(d) {
  const open = (e) => {
    // (Sold through another service, like "Paramount+ (Via Amazon Prime)": it opens there.)
    const target = e.via ? services.find((s) => s.id === e.via) : matches(services, e.name) || matches(stores, e.name);
    return () => {
      remember(d, target ? target.name : e.name);
      if (e.url) tv.openLink(e.url, target ? target.id : null);
      else if (target) tv.open(target.id, d.title);
      else tv.openWatchPage(d.kind, d.id);
    };
  };
  const chip = (e, sub) => el('button', { class: 'pill', nav: true, onclick: open(e) }, document.createTextNode(e.name), el('small', { textContent: sub }));
  const selling = d.elsewhere.filter((e) => e.how === 'rent or buy');
  const other = d.elsewhere.filter((e) => e.how !== 'rent or buy');
  $('d-other-row').replaceChildren(...other.map((e) => chip(e, e.how === 'streaming' ? 'with a subscription' : e.how)));
  $('d-elsewhere-row').replaceChildren(...selling.map((e) => chip(e, rentBuyText(e))));
  $('d-other').hidden = !other.length;
  $('d-elsewhere').hidden = !selling.length;
}

// Where-to-watch data has gaps (free services rotate titles; live channels aren't tracked),
// so offer a quick search on the free services anyway.
function renderFreeSearch(d) {
  const free = services.filter((s) => s.free && !d.onServices.includes(s.id) && !d.elsewhere.some((e) => new RegExp(s.match, 'i').test(e.name)));
  $('d-free').querySelector('.eyebrow').textContent = d.watchmode ? 'Not listed? Search your free services anyway' : 'Not listed? Search your free services';
  $('d-free-row').replaceChildren(...free.map((s) => el('button', {
    class: 'pill', nav: true, textContent: s.name, onclick: () => { remember(d, s.name); tv.open(s.id, d.title); },
  })));
  $('d-free').hidden = !free.length;
}

// On a title's page, the Trakt buttons (top right) are the first stop to the right: Right from the
// end of a line on the left goes there, and Left from them back to where you were.
let traktCameFrom = null;
document.addEventListener('keydown', (e) => {
  if (screen !== 'detail' || $('d-trakt').hidden || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
  const at = document.activeElement;
  const first = $('d-trakt-row').querySelector('[data-nav]');
  if (!at || !first) return;
  if (e.key === 'ArrowRight' && at.closest('.d-main')) {
    const r = at.getBoundingClientRect();
    const further = [...document.querySelectorAll('.d-main [data-nav]')].some((x) => {
      const q = x.getBoundingClientRect();
      return x !== at && x.offsetParent && q.left > r.left + 2 && q.top < r.bottom && q.bottom > r.top;
    });
    if (further) return;
    traktCameFrom = at;
    e.preventDefault(); e.stopImmediatePropagation();
    first.focus();
  } else if (e.key === 'ArrowLeft' && at === first) {
    e.preventDefault(); e.stopImmediatePropagation();
    (traktCameFrom && traktCameFrom.isConnected && traktCameFrom.offsetParent ? traktCameFrom : $('d-watch').querySelector('[data-nav]') || first).focus();
  } else return;
  if (window.tvSound) window.tvSound('move');
}, true);

// Trakt: put it on your watchlist (or take it off). And for a film, Mark as watched (with or
// without Trakt: the app keeps its own record too).
async function renderTrakt(d, seq) {
  $('d-trakt').hidden = true;
  // (Known once Settings has been drawn; straight after starting, ask.)
  if (!traktConnected) { const st = await tv.settings(); traktConnected = Boolean(st && st.trakt && st.trakt.connected); }
  if (!traktConnected && d.kind !== 'movie') return;
  const [r, seen0] = await Promise.all([
    traktConnected ? tv.traktTitle(d.kind, d.id) : null,
    d.kind === 'movie' ? tv.watchedHas(d.kind, d.id) : null,
  ]);
  if (seq !== detailSeq || screen !== 'detail') return;
  const row = [];
  if (r && !r.error) {
    let on = r.onWatchlist;
    const list = el('button', { class: 'pill', nav: true });
    const paint = () => { list.textContent = on ? '✓ On your watchlist' : '＋ Add to watchlist'; };
    paint();
    list.addEventListener('click', async () => {
      const res = await tv.traktWatchlist(d.kind, d.id, !on);
      if (res.ok) { on = !on; paint(); toast(on ? `Added ${d.title} to your Trakt watchlist.` : `Took ${d.title} off your Trakt watchlist.`); }
      else toast('Couldn\'t reach Trakt. Try again in a moment.');
    });
    row.push(list);
  }
  if (d.kind === 'movie') {
    // Already watched (in the past month, going by the app, Trakt and your servers): says so.
    const seen = el('button', { class: 'pill', nav: true, id: 'd-seen', textContent: seen0 && seen0.watched ? '✓ Watched' : 'Mark as watched' });
    seen.addEventListener('click', async () => {
      const res = await tv.markWatched(d.kind, d.id);
      seen.textContent = '✓ Watched';
      noteWatched(d.kind, d.id);
      toast(res.trakt === 'ok' ? `Marked ${d.title} as watched, on Trakt too.`
        : res.trakt === 'failed' ? `Marked ${d.title} as watched here. Couldn't reach Trakt, though.` : `Marked ${d.title} as watched.`);
    });
    row.push(seen);
  }
  if (!row.length) return;
  $('d-trakt-head').textContent = traktConnected ? 'Trakt' : 'Seen it?';
  $('d-trakt-row').replaceChildren(...row);
  $('d-trakt').hidden = false;
}

// A title was just marked watched: a genre's list hiding what you've watched drops it now, rather
// than on the next visit (and B from the title's page lands on the card next to where it was).
function noteWatched(kind, id) {
  const key = `${kind}:${id}`;
  more.watched.add(key);
  if (!more.hide) return;
  const gone = [...$('more-grid').querySelectorAll('.card')].filter((c) => c.dataset.key === key);
  for (const card of gone) {
    const next = card.nextElementSibling || card.previousElementSibling;
    for (const step of trail) if (step.focus === card) step.focus = next;
    card.remove();
    moreFeed.skipped = (moreFeed.skipped || 0) + 1;
  }
  if (gone.length) moreFeed.onLoaded();
}

// Back from watching a film somewhere else, a while later: did you watch it?
let watchAskWaiting = null;
async function askWatched(a) {
  if (['ask', 'setup', 'slots', 'choose', 'sure', 'update', 'qr'].includes(screen)) { watchAskWaiting = a; return; }
  watchAskWaiting = null;
  const where = a.where ? `Back from ${a.where}` : 'Welcome back';
  const yes = await askSure({
    eyebrow: `${where} · ${a.minutes} minutes`,
    title: `Did you watch ${a.title}?`,
    yes: 'Mark it as watched',
    no: 'Leave it alone',
    fine: traktConnected ? 'Marking it tells Trakt too.' : '',
  });
  if (!yes) return;
  const res = await tv.markWatched(a.kind, a.id);
  noteWatched(a.kind, a.id);
  toast(res.trakt === 'failed' ? `Marked ${a.title} as watched here. Couldn't reach Trakt, though.` : `Marked ${a.title} as watched.`);
  loadRows();
}
tv.onWatchedAsk((a) => askWatched(a));

// Titles you open to watch feed "Inspired by what you've watched", and wait in "Jump back in"
// (where: the service it was tried on) until you've watched them.
function remember(d, where) {
  tv.remember(d.kind, d.id, d.title, {
    image: d.poster, backdrop: d.backdrop, year: d.year, overview: d.overview, rating: d.rating, where: where || '',
  });
  setTimeout(loadRows, 1500); // (so it's there when you come back to Home)
}

$('d-vt-more').addEventListener('click', () => tv.open('vacuumtube-info'));
tv.onExternalClosed(() => { status(''); refreshApps(); loadRows(); tellTraktLost(); });

// A film you finished in mpv: its page, if it's open, now says Watched.
tv.onWatchedChanged((w) => {
  if (screen === 'detail' && detailItem && detailItem.kind === w.kind && Number(detailItem.id) === w.id && $('d-seen')) $('d-seen').textContent = '✓ Watched';
});

// Trakt signed you out (it wouldn't renew the sign-in): what you watch isn't reaching Trakt any
// more, so say so, once, when you're next back on the app's own pages.
let traktLost = false;
function tellTraktLost() {
  if (!traktLost) return;
  traktLost = false;
  toast('Trakt signed you out, so it isn\'t being told what you watch. Sign in again in Settings → Setup → Trakt.', 10000);
}
tv.onTraktLost(() => { traktLost = true; traktConnected = false; if (document.visibilityState === 'visible' && screen !== 'settings') setTimeout(tellTraktLost, 1500); });
tv.settings().then((st) => { if (st && st.trakt && st.trakt.signedOut && (st.trakt.scrobble || st.trakt.rows)) { traktLost = true; setTimeout(tellTraktLost, 4000); } });

// ------------------------------------------------------------ settings

const settings = { found: null, overService: false };
const mask = (k) => `${k.slice(0, 4)}…${k.slice(-4)}`;

function note(text, good) {
  $('s-note').textContent = text || '';
  $('s-note').classList.toggle('good', Boolean(good));
}

function renderStatus(s) {
  const status = $('s-status');
  status.className = 'status ' + (s.hasKey ? 'good' : 'none');
  status.textContent = s.hasKey ? `Search is on · key ${s.masked} · region ${s.region}` : 'No key yet, so search is off';
  $('s-remove').hidden = !s.hasKey;
  $('s-hints').classList.toggle('on', s.showHints);
  $('s-hints').setAttribute('aria-pressed', String(s.showHints));
  $('s-pause').classList.toggle('on', Boolean(s.pauseOnMenu));
  renderSelect(s);
  $('s-sounds').classList.toggle('on', s.soundEffects !== false);
  applyLayout(s.layout); applyLook(s.look);
  settings.kbConfirm = s.kbConfirm !== false;
  $('s-kb-confirm').classList.toggle('on', settings.kbConfirm);
  renderSuggestSettings(s.suggest);
  renderPlayerChoice(s.jellyfinPlayer);
  renderPlayback(s.playback);
  $('s-pause').setAttribute('aria-pressed', String(Boolean(s.pauseOnMenu)));
  $('s-how').hidden = s.hasKey || !$('s-found').hidden;
  renderExtras(s);
}

// Watchmode and Trakt in Settings.
function renderExtras(s) {
  const wm = s.watchmode || {};
  $('wm-status').className = 'status ' + (wm.hasKey ? 'good' : 'none');
  $('wm-status').textContent = wm.hasKey ? `On · key ${wm.masked}` : 'Off';
  $('wm-setup').textContent = wm.hasKey ? 'Change key' : 'Set up Watchmode';
  $('wm-remove').hidden = !wm.hasKey;
  if (wm.hasKey) {
    tv.wmStatus().then((u) => {
      if (u && u.quota) $('wm-status').textContent = `On · key ${wm.masked} · ${u.used ?? 0} of ${u.quota} lookups used this month`;
      else if (u && u.error === 'bad-key') { $('wm-status').className = 'status none'; $('wm-status').textContent = `Watchmode stopped accepting key ${wm.masked}`; }
    });
  }
  const t = s.trakt || {};
  $('trakt-status').className = 'status ' + (t.connected ? 'good' : 'none');
  $('trakt-status').textContent = t.connected ? `Connected${t.username ? ` as ${t.username}` : ''}`
    : t.signedOut ? 'Signed out. Sign in again to reconnect.'
      : t.hasApp ? 'Your Trakt app is saved. Sign in to finish.' : 'Not connected';
  $('trakt-setup').textContent = t.connected ? 'Set up again' : t.hasApp ? 'Sign in to Trakt' : 'Set up Trakt';
  $('trakt-remove').hidden = !(t.connected || t.hasApp);
  $('trakt-options').hidden = !t.connected;
  $('trakt-rows').classList.toggle('on', t.rows);
  $('trakt-scrobble').classList.toggle('on', t.scrobble);
  traktConnected = Boolean(t.connected);
}
let traktConnected = false;

async function refreshSettings() {
  renderStatus(await tv.settings());
  renderLiveSettings();
  renderDeveloper();
}

// If there's a TMDB key on the clipboard (say, copied from TMDB's site), offer it straight away.
// (focus: false when Settings was opened on another tab, so it isn't pulled over to General.)
async function checkClipboard({ focus = true } = {}) {
  const key = await tv.clipboardKey();
  settings.found = key;
  $('s-found').hidden = !key;
  if (key) $('s-how').hidden = true;
  if (key) {
    $('s-found-key').textContent = mask(key);
    if (focus) $('s-save').focus();
  }
  return key;
}

async function saveKey(key) {
  note('Checking the key with TMDB…');
  const r = await tv.setKey(key);
  if (r.ok) {
    settings.found = null;
    $('s-found').hidden = true;
    note(key ? 'Key saved. Search is ready.' : 'Key removed.', Boolean(key));
    await refreshSettings();
    $('s-phone').focus();
  } else {
    note(ERRORS[r.error] || ERRORS.failed);
  }
}

async function openSettings(opts) {
  if (screen !== 'settings' && !(await tv.parentalNeed('settings'))) return;
  const overService = Boolean(opts && opts.overService === true);
  if (screen !== 'settings') go('settings');
  // A particular setting to go straight to (e.g. "Set up search" → the TMDB key's buttons).
  const exact = opts && typeof opts.focus === 'string' ? $(opts.focus) : null;
  const exactTab = exact && exact.closest('.s-panel') ? exact.closest('.s-panel').dataset.tab : '';
  const asked = exactTab || (opts && typeof opts.tab === 'string' ? opts.tab : '');
  if (asked) setSettingsTab(asked, { focus: false });
  settings.overService = overService;
  $('s-eyebrow').textContent = overService && opts.name ? `Press B to go back to ${opts.name}` : 'SOFA King';
  note('');
  $('s-phone-panel').hidden = true;
  closeJfPanel();
  // Back where you were last time (unless something asked for a particular tab).
  if (exact) {
    if (exact.closest('.s-group')) showSettingsGroup(exact.closest('.s-group'));
    exact.focus();
  } else if (asked || !restoreSettingsPlace()) { if (!asked) setSettingsTab('setup', { focus: false }); focusSettingsTab(); }
  refreshApps();
  refreshGamescope();
  tv.parentalState().then(renderParental);
  renderServers((await tv.jfList()).ok || []);
  await refreshSettings();
  await checkClipboard({ focus: !asked || asked === 'setup' });
}

function leaveSettings() {
  tv.phoneMode('text');
  clearTimeout(phoneTimer);
  closeJfPanel();
}

$('s-save').addEventListener('click', () => settings.found && saveKey(settings.found));
$('wm-setup').addEventListener('click', () => openSetup('watchmode'));
$('wm-remove').addEventListener('click', async () => {
  await tv.setAnyKey('watchmode', '');
  await refreshSettings();
  $('wm-setup').focus();
});
$('trakt-setup').addEventListener('click', () => openSetup('trakt'));
$('trakt-remove').addEventListener('click', async () => {
  renderStatus(await tv.traktRemove('all'));
  $('trakt-setup').focus();
  loadRows();
});
$('trakt-rows').addEventListener('click', async () => {
  renderStatus(await tv.traktOptions({ rows: !$('trakt-rows').classList.contains('on') }));
  loadRows();
});
$('trakt-scrobble').addEventListener('click', async () => {
  renderStatus(await tv.traktOptions({ scrobble: !$('trakt-scrobble').classList.contains('on') }));
});
// Select on our screens: Search, or switch between the Video and Music homes.
for (const b of $('s-select').children) b.addEventListener('click', async () => { renderSelect(await tv.setSelect(b.dataset.select)); });
function renderSelect(s) {
  if (!s) return;
  for (const b of $('s-select').children) b.classList.toggle('chosen', b.dataset.select === (s.selectDoes || 'search'));
  $('hint-select-text').textContent = s.selectDoes === 'side' ? 'Video / Music' : 'Search';
}
tv.settings().then(renderSelect);
tv.onSelectPressed((what) => {
  if (['ask', 'sure', 'choose', 'update', 'slots', 'qr'].includes(screen)) return; // (questions answer with A or B)
  if (window.tvSound) window.tvSound('select');
  if (what === 'side') {
    if (screen !== 'home') { trail.length = 0; show('home'); }
    setSide(side === 'music' ? 'video' : 'music');
    return;
  }
  if (screen === 'search' && !search.music) return;
  openSearch();
});

$('s-pause').addEventListener('click', async () => {
  renderStatus(await tv.setPauseOnMenu(!$('s-pause').classList.contains('on')));
});
$('s-sounds').addEventListener('click', async () => {
  renderStatus(await tv.setSounds(!$('s-sounds').classList.contains('on')));
});
$('s-hints').addEventListener('click', async () => {
  renderStatus(await tv.setHints(!$('s-hints').classList.contains('on')));
});
$('s-remove').addEventListener('click', () => saveKey(''));
$('s-web').addEventListener('click', () => {
  note('');
  settings.toTmdb = true; // (coming back, the copied key is looked for)
  tv.open('tmdb');
});
$('s-clip').addEventListener('click', async () => {
  const key = await checkClipboard();
  if (key) saveKey(key);
  else note('There\'s no TMDB key on the clipboard yet. Copy the API Read Access Token first.');
});
$('s-phone').addEventListener('click', async () => {
  closeJfPanel();
  const info = await tv.phone('key');
  if (!info || info.error) {
    note('Couldn\'t find this TV on your home network. Check it\'s connected to Wi-Fi or Ethernet.');
    return;
  }
  // The QR code is an SVG the app generated itself from the remote's link.
  $('s-qr').innerHTML = info.qr;
  $('s-url').textContent = `${info.address} · ${info.network}`;
  $('s-phone-panel').hidden = false;
  note(info.seen ? 'Your phone is connected. Paste your key there and tap Save.' : 'Waiting for your phone…', info.seen);
  watchPhone(info.seen);
});

// ------------------------------------------------------------ phone not connecting

const KEY_TIPS = {
  steam: 'No keyboard? Press Steam + X to type with Steam\'s keyboard.',
  gnome: 'GNOME\'s on-screen keyboard will pop up for the password.',
  kde: 'KDE\'s on-screen keyboard doesn\'t reliably appear without a touchscreen, so plug in a keyboard for this one step.',
};
let phoneTimer = null;

function watchPhone(seen) {
  clearTimeout(phoneTimer);
  $('s-trouble').hidden = true;
  $('s-phone-panel').classList.remove('compact');
  if (!seen) phoneTimer = setTimeout(showTrouble, 15000);
}

async function showTrouble() {
  if (screen !== 'settings' || $('s-phone-panel').hidden) return;
  const f = await tv.firewall();
  if (!f || f.seen) return;
  const blocking = (f.kind === 'ufw' || f.kind === 'firewalld') && !f.open;
  const elsewhere = 'Check your phone is on the same Wi-Fi as this PC (not a guest network), that any VPN on the phone is off, and that your router doesn\'t keep Wi-Fi devices apart (often called "AP isolation" or "client isolation").';
  $('s-trouble-text').textContent = blocking
    ? `This PC's firewall (${f.kind}) is probably blocking it. You can let the remote through for your home network (${f.network}) only, not the internet.`
    : f.open
      ? `This PC's firewall already lets the remote in from your home network. ${elsewhere}`
      : `This PC's firewall doesn't look like the problem. ${elsewhere}`;
  $('s-allow').hidden = !(blocking && f.command);
  $('s-trouble-keys').textContent = blocking
    ? [f.command ? 'Press right to get to the button.' : '', 'This asks for your computer password in the system\'s own prompt.', ...f.tips.map((t) => KEY_TIPS[t])].filter(Boolean).join(' ')
    : '';
  $('s-trouble-cmd').hidden = !(blocking && f.command);
  $('s-trouble-cmd').textContent = f.command ? `Or run it yourself: ${f.command}` : '';
  $('s-trouble').hidden = false;
  $('s-phone-panel').classList.add('compact');
}

function firewallAllowed(r) {
  if (r.open === false) {
    note(`The firewall said yes, but it still looks closed. ${RUN_IT}`);
    return;
  }
  note('Done. Scan the code again on your phone.', true);
  $('s-allow').hidden = true;
  $('s-trouble-text').textContent = 'The remote is allowed on your home network now.';
  $('s-trouble-keys').textContent = '';
  $('s-trouble-cmd').hidden = true;
  $('s-phone').focus();
  // If the phone still can't get through, say what else to check.
  clearTimeout(phoneTimer);
  phoneTimer = setTimeout(showTrouble, 20000);
}

// (The command sits in the box on the right, under the QR code, not under these messages.)
const RUN_IT = 'You can run the command in the box on the right in a terminal instead.';
const FIREWALL_ERRORS = {
  cancelled: 'The password prompt was closed, so nothing changed.',
  'wrong-password': 'That password wasn\'t accepted, so nothing changed. Choose Allow on my home network to try again.',
  'not-sudoer': 'This account isn\'t allowed to change system settings. Ask whoever runs this computer to run the command in the box on the right.',
  'no-sudo': `This system can't take a password from here. ${RUN_IT}`,
};
// What went wrong, in the system's own words when we have them (so it can be looked into).
function firewallFailed(r) {
  note(FIREWALL_ERRORS[r.error] || `That didn't work${r.detail ? ` (the system said: “${r.detail}”).` : '.'} ${RUN_IT}`);
}

// When the system's own password prompt can't be used (there isn't one on this screen, as in
// Steam's Game Mode, or it refused before asking): type the password on our own keyboard.
async function firewallTypedPassword(why) {
  const password = await askFor({
    eyebrow: 'Allow the phone remote',
    label: 'Your computer\'s password',
    hint: `${why === 'no-agent' ? 'There\'s no system password prompt on this screen' : 'The system\'s password prompt didn\'t work here'}, so type it here. It's used once to change the firewall, and never saved.`,
    secret: true,
    phone: false,
  });
  if (!password) { note('Nothing changed.'); return; }
  note('Changing the firewall…');
  const r = await tv.firewallPassword(password);
  if (r.ok) firewallAllowed(r);
  else firewallFailed(r);
}

$('s-allow').addEventListener('click', async () => {
  note('Waiting for the password prompt…');
  const r = await tv.firewallAllow();
  if (r.ok) firewallAllowed(r);
  else if (r.error === 'no-agent' || r.error === 'not-allowed') firewallTypedPassword(r.error);
  else firewallFailed(r);
});

tv.onPhoneConnected(() => {
  clearTimeout(phoneTimer);
  $('s-trouble').hidden = true;
  $('s-phone-panel').classList.remove('compact');
  if (screen === 'settings' && !$('s-phone-panel').hidden) note('Your phone is connected. Paste your key there and tap Save.', true);
});

tv.onSettings((s) => {
  renderStatus(s);
  loadRows();
  if (screen === 'settings' && s.hasKey) {
    note('Key saved. Search is ready.', true);
    $('s-found').hidden = true;
  }
});

// Coming back to Settings (from a website, mpv, another app). Only coming back from TMDB's site
// looks for a freshly copied key and moves to it; anything else leaves you where you were (it used
// to jump to General's "Use copied key" every time, wherever you'd been).
// A remote's Home button: Home, from any screen (a question or the typing screen waits for its answer).
tv.onHomeTop(() => {
  if (['ask', 'sure', 'setup', 'slots', 'choose', 'update'].includes(screen)) return;
  trail.length = 0;
  show('home');
  setView('home');
});
tv.onHomeShown(() => {
  settings.overService = false; // nothing paused underneath any more
  tellTraktLost();
  setTimeout(offerUpdate, 300); // a new version found while you were away
  if (watchAskWaiting) setTimeout(() => { if (watchAskWaiting) askWatched(watchAskWaiting); }, 900); // (held back earlier)
  if (screen === 'setup') setupBack();
  if (screen === 'home' && view === 'home') loadRows();
  if (screen === 'settings') {
    $('s-eyebrow').textContent = 'SOFA King';
    refreshSettings();
    if (settings.toTmdb) checkClipboard().then((key) => { if (!key) $('s-clip').focus(); });
    settings.toTmdb = false;
  }
});

// Settings picked from the menu (the app tells us whether a website is paused underneath).
tv.onOpenSettings((opts) => openSettings(opts));

// ------------------------------------------------------------ phone typing

tv.onRemoteText((text) => {
  if (screen === 'ask') { setAsk(text); return; }
  if (screen === 'settings') {
    const t = text.trim();
    if (/^(eyJ[\w-]+\.[\w-]+\.[\w-]+|[a-f0-9]{32})$/i.test(t)) saveKey(t);
    return;
  }
  if (screen !== 'search') openSearch();
  setQuery(text.replace(/\s+/g, ' ').slice(0, 60));
});

tv.onRemoteKey((name) => {
  if (screen === 'search' && name === 'Backspace') erase();
  if (screen === 'ask' && name === 'Backspace') askErase();
  if (screen === 'ask' && name === 'Enter') finishAsk(ask.value);
});

// ------------------------------------------------------------ typing something in
//
// ask() shows a full on-screen keyboard and resolves with what was typed, or null if cancelled.

const ask = { value: '', secret: false, resolve: null, suggest: '', timer: 0, seq: 0, phoneSeq: 0 };

function showAsk() {
  const shown = ask.secret ? '•'.repeat(ask.value.length) : ask.value;
  $('ask-text').textContent = shown;
  $('ask-field').classList.toggle('empty', !ask.value);
}

function setAsk(text) { ask.value = String(text).slice(0, 300); showAsk(); askSuggest(); }

// Suggestions (only where askFor asked for them), after a short pause in typing.
function askSuggest() {
  if (!ask.suggest) return;
  clearTimeout(ask.timer);
  ask.timer = setTimeout(async () => {
    const seq = ++ask.seq;
    const list = await tv.suggest(ask.value, ask.suggest);
    if (seq === ask.seq && screen === 'ask' && ask.suggest) askKeys.suggestions(list);
  }, 250);
}
function askType(ch) { setAsk(ask.value + ch); }
function askErase() { setAsk(ask.value.slice(0, -1)); }

// The keys (and Shift, caps lock, "are you sure?"): see keyboard.js.
const askKeys = window.TVKeyboard.create({
  root: $('ask-keys'),
  onType: (t) => askType(t),
  onErase: () => askErase(),
  onSubmit: () => finishAsk(ask.value),
  onCancel: () => finishAsk(null),
  onPick: (item) => setAsk(item.value),
  // (Done sends straight away here: addresses, names and passwords don't need a "Send it?".
  // Cancelling still asks, so what you typed isn't lost by one press.)
  confirm: (kind) => kind !== 'submit' && settings.kbConfirm !== false,
  buttonName: (a) => window.tvButtons.buttonFor(a),
  describe: () => (ask.secret ? '•'.repeat(ask.value.length) : ask.value),
});
// On the typing screen, the controller moves around the keys (A types, Start is Done, B cancels).
const ASK_PRESS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok' };
document.addEventListener('keydown', (e) => {
  if (screen !== 'ask') return;
  if (e.key === 'Shift') { askKeys.hold('shift', true); return; }
  const a = ASK_PRESS[e.key];
  if (!a) return;
  e.preventDefault(); e.stopImmediatePropagation();
  askKeys.handle(a);
}, true);
document.addEventListener('keyup', (e) => { if (screen === 'ask' && e.key === 'Shift') askKeys.hold('shift', false); });
tv.onHold((action, down) => { if (screen === 'ask') askKeys.hold(action, down); });
tv.onTypingDone(() => { if (screen === 'ask') askKeys.handle('menu'); });

// suggest: what to suggest while typing ('words', or 'radio' for earlier station searches too);
// nothing for addresses, names and passwords.
// address: it's an address being typed (the keyboard gets : and :// keys).
function askFor({ label, eyebrow = '', hint = '', value = '', secret = false, placeholder = '', suggest = '', phone = true, address = false }) {
  if (ask.resolve) finishAsk(null);
  go('ask');
  ask.secret = secret;
  ask.suggest = !secret && settings.suggestOn !== false ? suggest : '';
  $('ask-eyebrow').textContent = eyebrow;
  $('ask-label').textContent = label;
  $('ask-hint').textContent = hint;
  $('ask-field').dataset.placeholder = placeholder;
  askKeys.reset({ suggest: Boolean(ask.suggest), address });
  setAsk(value);
  tv.setTyping(true);
  if (phone) askPhone(label, secret);
  else { ask.phoneSeq++; $('ask-phone').hidden = true; } // (no phone code: e.g. it's the phone that can't connect)
  return new Promise((resolve) => { ask.resolve = resolve; });
}

// The code to scan, so the phone can type here (hidden if this computer isn't on a network).
async function askPhone(label, secret) {
  const seq = ++ask.phoneSeq;
  $('ask-phone').hidden = true;
  const info = await tv.phoneAsk(label, secret);
  if (seq !== ask.phoneSeq || screen !== 'ask' || !info || info.error) return;
  $('ask-qr').innerHTML = info.qr; // an SVG the app made itself from the phone page's address
  $('ask-phone-addr').textContent = info.address || '';
  askPhoneSeen(info.seen);
  $('ask-phone').hidden = false;
}
function askPhoneSeen(seen) {
  $('ask-phone-help').textContent = seen ? 'Your phone is connected: type there and tap Send.' : 'Scan with your camera. Phone and TV need the same Wi-Fi.';
  $('ask-phone-help').classList.toggle('good', Boolean(seen));
}
tv.onPhoneConnected(() => { if (screen === 'ask') askPhoneSeen(true); });

function finishAsk(result) {
  const resolve = ask.resolve;
  ask.resolve = null;
  ask.phoneSeq++;
  tv.phoneMode('text');
  clearTimeout(ask.timer);
  if (result && ask.suggest === 'radio') tv.suggestRemember(result, 'radio');
  tv.setTyping(false);
  const prev = trail.pop();
  if (prev) {
    show(prev.screen);
    if (prev.focus && prev.focus.isConnected) prev.focus.focus();
  }
  if (resolve) resolve(result);
}

// ------------------------------------------------------------ settings: Jellyfin servers

function jfNote(text, good) {
  $('jf-note').textContent = text || '';
  $('jf-note').classList.toggle('good', Boolean(good));
}

const JF_ERRORS = {
  unreachable: 'Couldn\'t reach that address. Check the server is running and the address is right.',
  'bad-address': 'That doesn\'t look like a web address.',
  'not-jellyfin': 'Something answered at that address, but it isn\'t a Jellyfin server.',
  unauthorized: 'Jellyfin didn\'t accept that username and password.',
  'qc-off': 'Quick Connect is switched off on this server. Use your username and password instead.',
  expired: 'The code expired. Try adding the server again.',
  failed: 'Something went wrong talking to that server. Try again.',
};

// ---- is each server still there? (main tracks it from the answers the app gets)
let serverHealth = [];
const serverState = (id) => serverHealth.find((h) => h.id === id) || { state: 'unknown' };
const agoText = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `at ${timeOf(t)}`; };
// The line under a server in Settings: connected, can't be reached, or signed out.
function healthLine(id, signedIn = true) {
  const h = serverState(id);
  if (!signedIn) return null; // (already says signed out)
  const text = h.state === 'ok' ? `● Connected · answered ${agoText(h.lastOk)}`
    : h.state === 'unreachable' ? `● Can't be reached${h.since ? ` since ${timeOf(h.since)}` : ''} · checking again in the background${h.lastOk ? ` · last answered ${agoText(h.lastOk)}` : ''}`
      : h.state === 'signed-out' ? '● Signed out: the server didn\'t accept the sign-in. Sign in again.'
        : '● Not asked anything yet';
  return el('p', { class: `server-health ${h.state}`, textContent: text });
}
// Home's top bar: a notice while any server has trouble. Pressing it opens that server in Settings.
function renderServerTrouble() {
  const bad = serverHealth.filter((h) => h.state === 'unreachable' || h.state === 'signed-out');
  const b = $('server-trouble');
  if (!b) return;
  b.hidden = !bad.length;
  if (!bad.length) { if (document.activeElement === b) $('hero-search').focus(); return; }
  const what = (h) => (h.state === 'signed-out' ? 'signed out' : 'can\'t be reached');
  $('server-trouble-text').textContent = bad.length === 1 ? `${bad[0].name} ${what(bad[0])}` : `${bad.length} servers have trouble`;
  b.dataset.server = bad[0].id;
  b.dataset.kind = bad[0].kind;
  b.classList.toggle('signed-out', bad.every((h) => h.state === 'signed-out'));
  fitTop();
}
function gotServersHealth(list) {
  if (!Array.isArray(list)) return;
  serverHealth = list;
  renderServerTrouble();
  // (Settings open: its lists follow.)
  if (screen === 'settings') { tv.jfList?.().then((r) => r && r.ok && renderServers(r.ok)).catch(() => {}); tv.plexState().then((r) => renderPlex(r && r.ok)).catch(() => {}); }
}
$('server-trouble').addEventListener('click', async () => {
  const b = $('server-trouble');
  const id = `srv-${b.dataset.server}`;
  // (Settings draws the server lists as it opens: then the server's own button is lit.)
  await openSettings({ focus: b.dataset.kind === 'plex' ? 'plex-refresh' : 'jf-add' });
  const row = $(id);
  if (row && screen === 'settings') { showSettingsGroup(row.closest('.s-group')); row.focus(); }
});
tv.serversHealth().then(gotServersHealth);
tv.onServersHealth(gotServersHealth);

function renderServers(list) {
  const box = $('jf-servers');
  box.replaceChildren();
  for (const s of list) {
    const row = el('div', { class: 'server' },
      el('div', {},
        el('p', { class: 'server-name', textContent: s.name }),
        el('p', { class: `server-meta${s.signedIn ? '' : ' bad'}`, textContent: s.signedIn ? `${s.url} · ${s.userName}` : `${s.url} · signed out` }),
        healthLine(s.id, s.signedIn)),
      el('div', { class: 'server-actions' },
        s.signedIn && serverState(s.id).state !== 'signed-out' ? null : el('button', { class: 'pill', id: `srv-${s.id}`, nav: true, textContent: 'Sign in', onclick: () => signInTo({ name: s.name, url: s.url }) }),
        s.signedIn && serverState(s.id).state === 'unreachable' ? el('button', { class: 'pill', id: `srv-${s.id}`, nav: true, textContent: 'Try again', onclick: () => retryServer(s) }) : null,
        el('button', { class: 'pill quiet', nav: true, textContent: 'Remove', onclick: () => removeServer(s) })));
    box.append(row);
  }
}

// Try again: asks the server now instead of waiting for the next check in the background.
async function retryServer(s) {
  jfNote(`Trying ${s.name}…`);
  const r = await tv.serverRetry(s.id);
  jfNote(r && r.ok ? `${s.name} answered.` : `${s.name} still isn't answering. It's checked again in the background.`);
  const again = $(`srv-${s.id}`);
  (again || $('jf-add')).focus();
}

async function removeServer(s) {
  const r = await tv.jfRemove(s.id);
  if (r.ok) { renderServers(r.ok); jfNote(`Removed ${s.name}.`); $('jf-add').focus(); }
}

tv.onJfChanged((list) => { renderServers(list); loadRows(); });

function closeJfPanel() {
  if (!$('plex-panel').hidden) closePlexPanel();
  $('jf-panel').hidden = true;
  tv.jfQcCancel();
}

function showJfStep(step) {
  $('s-phone-panel').hidden = true;
  $('jf-panel').hidden = false;
  $('jf-pick').hidden = step !== 'pick';
  $('jf-qc').hidden = step !== 'qc';
}

$('jf-add').addEventListener('click', async () => {
  jfNote('');
  showJfStep('pick');
  $('jf-pick-status').textContent = 'Looking on your network…';
  $('jf-found').replaceChildren();
  $('jf-type').focus();
  const r = await tv.jfDiscover();
  const found = r.ok || [];
  $('jf-pick-status').textContent = found.length
    ? 'Found on your network:'
    : 'No servers found automatically. Type its address instead.';
  for (const s of found) {
    $('jf-found').append(el('button', { class: 'pill', nav: true, onclick: () => signInTo(s) },
      document.createTextNode(s.name), el('small', { textContent: s.url })));
  }
  if (found.length) $('jf-found').firstElementChild.focus();
});

$('jf-type').addEventListener('click', async () => {
  const typed = await askFor({
    eyebrow: 'Add a Jellyfin server',
    label: 'Server address',
    address: true,
    hint: 'Like 192.168.1.20 or jellyfin.example.com. Port 8096 is assumed if you leave it out.',
    placeholder: '192.168.1.20',
  });
  if (!typed) return;
  jfNote('Checking that address…');
  const r = await tv.jfProbe(typed);
  if (r.error) { jfNote(JF_ERRORS[r.error] || JF_ERRORS.failed); $('jf-type').focus(); return; }
  jfNote('');
  signInTo(r.ok);
});

// Quick Connect first (no typing), username and password if the person prefers or it's off.
async function signInTo(server) {
  showJfStep('qc');
  $('jf-qc-title').textContent = `Sign in to ${server.name}`;
  $('jf-qc-code').textContent = '';
  $('jf-qc-status').textContent = 'Getting a code…';
  $('jf-password').onclick = () => signInWithPassword(server);
  $('jf-password').focus();
  const start = await tv.jfQcStart(server.url);
  if (start.error) {
    if (start.error === 'qc-off') return signInWithPassword(server, JF_ERRORS['qc-off']);
    $('jf-qc-status').textContent = JF_ERRORS[start.error] || JF_ERRORS.failed;
    return;
  }
  $('jf-qc-code').textContent = start.ok.code.replace(/(\d{3})(\d{3})/, '$1 $2');
  $('jf-qc-status').textContent = 'Waiting for approval…';
  const done = await tv.jfQcWait();
  if (done.error === 'cancelled') return;
  if (done.error) { $('jf-qc-status').textContent = JF_ERRORS[done.error] || JF_ERRORS.failed; return; }
  closeJfPanel();
  jfNote(`Added ${done.ok.name}, signed in as ${done.ok.userName}.`, true);
  $('jf-add').focus();
}

async function signInWithPassword(server, why) {
  tv.jfQcCancel();
  const username = await askFor({ eyebrow: `Sign in to ${server.name}`, label: 'Username', hint: why || '' });
  if (username == null) return;
  const password = await askFor({ eyebrow: `Sign in to ${server.name}`, label: `Password for ${username}`, secret: true });
  if (password == null) return;
  jfNote('Signing in…');
  const r = await tv.jfSignIn(server.url, username, password);
  if (r.error) { jfNote(JF_ERRORS[r.error] || JF_ERRORS.failed); return; }
  closeJfPanel();
  jfNote(`Added ${r.ok.name}, signed in as ${r.ok.userName}.`, true);
  $('jf-add').focus();
}

// ------------------------------------------------------------ Settings → Setup → Home servers → Plex

const PLEX_ERRORS = {
  unreachable: 'Couldn\'t reach Plex. Check this computer is online, and try again.',
  unauthorized: 'Plex didn\'t accept the sign-in. Try signing in again.',
  expired: 'The code expired. Try signing in again.',
  failed: 'Something went wrong talking to Plex. Try again.',
};
const plexNote = (text) => { $('plex-note').textContent = text || ''; };
function renderPlex(st) {
  if (!st) return;
  $('plex-account').textContent = st.signedIn ? `Signed in as ${st.userName}.` : '';
  $('plex-signin').hidden = st.signedIn;
  $('plex-refresh').hidden = !st.signedIn;
  $('plex-signout').hidden = !st.signedIn;
  $('plex-servers').replaceChildren(...st.servers.map((x) => el('div', { class: 'server' },
    el('div', {},
      el('p', { class: 'server-name', textContent: x.name }),
      el('p', { class: `server-meta${x.reachable ? '' : ' bad'}`, textContent: [x.owned ? 'Yours' : 'Shared with you', x.reachable ? new URL(x.url).host : 'not reachable right now'].join(' · ') }),
      x.enabled ? healthLine(x.id) : null),
    el('div', { class: 'server-actions' },
      el('button', { class: `pill toggle${x.enabled ? ' on' : ''}`, id: `srv-${x.id}`, nav: true, onclick: async () => { const r = await tv.plexToggle(x.id); if (r.ok) { renderPlex(r.ok); loadRows(); } } },
        el('span', { textContent: 'Use it' }), el('span', { class: 'switch', 'aria-hidden': 'true' }))))));
  if (st.signedIn && !st.servers.length) plexNote('No servers on this Plex account yet. Once one is set up (or shared with you), choose "Look for servers again".');
}
tv.plexState().then((r) => renderPlex(r && r.ok));
tv.onPlexChanged((st) => { renderPlex(st); loadRows(); });

function closePlexPanel() {
  $('plex-panel').hidden = true;
  tv.plexCancel();
}
$('plex-cancel').addEventListener('click', () => { closePlexPanel(); $('plex-signin').focus(); });
$('plex-signin').addEventListener('click', async () => {
  plexNote('');
  $('s-phone-panel').hidden = true;
  $('jf-panel').hidden = true;
  $('plex-panel').hidden = false;
  $('plex-code').textContent = '';
  $('plex-status').textContent = 'Getting a code…';
  $('plex-cancel').focus();
  const start = await tv.plexStart();
  if (start.error) { $('plex-status').textContent = PLEX_ERRORS[start.error] || PLEX_ERRORS.failed; return; }
  $('plex-code').textContent = start.ok.code;
  $('plex-status').textContent = 'Waiting for you to enter it…';
  const done = await tv.plexWait();
  if (done.error === 'cancelled') return;
  if (done.error) { $('plex-status').textContent = PLEX_ERRORS[done.error] || PLEX_ERRORS.failed; return; }
  $('plex-panel').hidden = true;
  renderPlex(done.ok);
  plexNote(`Signed in. ${done.ok.servers.length === 1 ? 'Found 1 server.' : `Found ${done.ok.servers.length} servers.`}`);
  ($('plex-servers').querySelector('button') || $('plex-refresh')).focus();
  loadRows();
});
$('plex-refresh').addEventListener('click', async () => {
  plexNote('Looking for your servers…');
  const r = await tv.plexRefresh();
  if (r.error) { plexNote(PLEX_ERRORS[r.error] || PLEX_ERRORS.failed); return; }
  renderPlex(r.ok);
  plexNote(`Found ${r.ok.servers.length === 1 ? '1 server' : `${r.ok.servers.length} servers`}.`);
  loadRows();
});
$('plex-signout').addEventListener('click', async () => {
  const r = await tv.plexSignOut();
  if (r.ok) { renderPlex(r.ok); plexNote('Signed out of Plex.'); $('plex-signin').focus(); loadRows(); }
});

$('app-vt-more').addEventListener('click', () => tv.open('vacuumtube-info'));
$('app-mpv-more').addEventListener('click', () => tv.open('mpv-info'));
$('d-mpv-more').addEventListener('click', () => tv.open('mpv-info'));

function renderPlayerChoice(choice) {
  playerChoice = choice || playerChoice;
  for (const b of $('jf-player').children) b.classList.toggle('chosen', b.dataset.player === playerChoice);
}
for (const b of $('jf-player').children) {
  b.addEventListener('click', async () => {
    const s = await tv.setJfPlayer(b.dataset.player);
    if (s) renderPlayerChoice(s.jellyfinPlayer);
  });
}

// ------------------------------------------------------------ settings: YouTube

function renderYouTube(y) {
  if (!y) return;
  for (const b of $('yt-open').children) b.classList.toggle('chosen', b.dataset.open === y.open);
  $('yt-open-note').textContent = {
    auto: y.vacuumtube ? 'Automatic: in VacuumTube (it\'s installed). Without it, YouTube\'s TV page opens here.' : 'Automatic: YouTube\'s TV page opens here. If you install VacuumTube, it\'s used instead.',
    tv: 'YouTube\'s TV page (the one smart TVs show) opens here, with the extras below.',
    website: 'youtube.com opens here, the way it looks on a computer. The extras below don\'t apply to it.',
  }[y.open];
  for (const k of ['adblock', 'sponsorblock', 'dislikes', 'dearrow']) $(`yt-${k}`).classList.toggle('on', Boolean(y[k]));
  const focused = document.activeElement && document.activeElement.dataset.cat;
  $('yt-cats').replaceChildren(...y.categories.map((c) => {
    const b = el('button', { class: `pill toggle${y.sbCategories.includes(c.id) ? ' on' : ''}`, nav: true },
      el('span', { textContent: c.name }), el('span', { class: 'switch', 'aria-hidden': 'true' }));
    b.dataset.cat = c.id;
    b.addEventListener('click', async () => {
      const on = !y.sbCategories.includes(c.id);
      renderYouTube(await tv.youtubeSet({ sbCategories: on ? [...y.sbCategories, c.id] : y.sbCategories.filter((x) => x !== c.id) }));
    });
    return b;
  }));
  if (focused) $('yt-cats').querySelector(`[data-cat="${focused}"]`)?.focus();
}
for (const b of $('yt-open').children) b.addEventListener('click', async () => renderYouTube(await tv.youtubeSet({ open: b.dataset.open })));
for (const k of ['adblock', 'sponsorblock', 'dislikes', 'dearrow']) {
  $(`yt-${k}`).addEventListener('click', async () => renderYouTube(await tv.youtubeSet({ [k]: !$(`yt-${k}`).classList.contains('on') })));
}
tv.youtubeSettings().then(renderYouTube);
// (Fresh when you come into the section: VacuumTube may have been installed since.)
document.addEventListener('focusin', (e) => {
  if (screen === 'settings' && e.target.closest('.s-panel[data-tab="youtube"] .s-rail')) tv.youtubeSettings().then(renderYouTube);
});

// ------------------------------------------------------------ settings: controller buttons

const ACTIONS = [
  ['ok', 'Select'], ['back', 'Back'], ['menu', 'Open the menu'], ['esc', 'Search, or Video / Music (full screen on websites)'],
  ['keyboard', 'Keyboard on websites'], ['playpause', 'Play / pause · type a space'], ['delete', 'Delete a letter'],
  ['lclick', 'Click'], ['rclick', 'Right-click'], ['scrollup', 'Scroll up · previous view'], ['scrolldown', 'Scroll down · next view'],
];
const actionName = Object.fromEntries(ACTIONS);
let bindings = {};

function bindNote(text, good) {
  $('bind-note').textContent = text || '';
  $('bind-note').classList.toggle('good', Boolean(good));
}

function renderBindings(b) {
  bindings = b || bindings;
  const box = $('bindings');
  const focusedAction = document.activeElement && document.activeElement.dataset.action;
  box.replaceChildren();
  for (const [action, label] of ACTIONS) {
    const row = el('button', { class: 'pill bind-row', nav: true, onclick: () => rebind(action, row) },
      el('span', { textContent: label }), el('kbd', { textContent: tvButtons.nameOf(bindings[action]) }));
    row.dataset.action = action;
    box.append(row);
  }
  if (focusedAction) box.querySelector(`[data-action="${focusedAction}"]`)?.focus();
}

async function rebind(action, row) {
  row.classList.add('listening');
  row.lastElementChild.textContent = 'Press…';
  bindNote(`Press the button you want for "${actionName[action]}".`);
  const index = await tv.captureButton();
  row.classList.remove('listening');
  if (index == null) { renderBindings(); bindNote('Nothing pressed, so nothing changed.'); return; }
  if (index >= 12 && index <= 15) { renderBindings(); bindNote('The D-pad always moves around. Pick another button.'); return; }
  const before = { ...bindings };
  const after = await tv.setBinding(action, index);
  renderBindings(after);
  const moved = ACTIONS.find(([a]) => a !== action && before[a] === index);
  bindNote(`${actionName[action]} is now ${tvButtons.wordOf(index)}.` +
    (moved ? ` ${moved[1]} moved to ${tvButtons.wordOf(after[moved[0]])}.` : ''), true);
}

$('bind-reset').addEventListener('click', async () => {
  renderBindings(await tv.resetBindings());
  bindNote('Buttons are back to the defaults.', true);
});

tv.onBindings((b) => renderBindings(b));

// ------------------------------------------------------------ settings: playback in mpv

let playback = null;

const hoursText = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
};

function renderPlayback(p) {
  if (!p) return;
  playback = p;
  $('pb-autoplay').classList.toggle('on', p.autoplay);
  $('pb-extras').classList.toggle('on', p.seasonExtras);
  $('pb-song-start').classList.toggle('on', p.songStart);
  $('pb-song-end').classList.toggle('on', p.songEnd);
  $('pb-intro').classList.toggle('on', p.skipIntro);
  $('pb-credits').classList.toggle('on', p.skipCredits);
  $('pb-stop').classList.toggle('on', p.confirmStop);
  $('pb-rewind').classList.toggle('on', p.rewindOnResume);
  $('mpv-apppad').classList.toggle('on', p.appPad);
  renderSeekSteps();
  const sw = p.stillWatching;
  for (const b of $('sw-mode').children) b.classList.toggle('chosen', b.dataset.mode === sw.mode);
  $('sw-stepper').hidden = sw.mode === 'off';
  if (Object.keys(mpvBindings).length) renderMpvBindings();
  $('sw-value').textContent = sw.mode === 'episodes'
    ? `after ${sw.episodes} episode${sw.episodes === 1 ? '' : 's'} in a row`
    : `after ${hoursText(sw.minutes)} of watching`;
}

async function setPlayback(patch) {
  const s = await tv.setPlayback(patch);
  if (s) renderPlayback(s.playback);
}

$('pb-autoplay').addEventListener('click', () => setPlayback({ autoplay: !playback.autoplay }));
$('pb-extras').addEventListener('click', () => setPlayback({ seasonExtras: !playback.seasonExtras }));
$('pb-song-start').addEventListener('click', () => setPlayback({ songStart: !playback.songStart }));
$('pb-song-end').addEventListener('click', () => setPlayback({ songEnd: !playback.songEnd }));
$('pb-intro').addEventListener('click', () => setPlayback({ skipIntro: !playback.skipIntro }));
$('pb-credits').addEventListener('click', () => setPlayback({ skipCredits: !playback.skipCredits }));
$('pb-stop').addEventListener('click', () => setPlayback({ confirmStop: !playback.confirmStop }));
$('pb-rewind').addEventListener('click', () => setPlayback({ rewindOnResume: !playback.rewindOnResume }));
$('mpv-apppad').addEventListener('click', () => setPlayback({ appPad: !playback.appPad }));

// How far each skip button goes: a line each, with − and +.
const SEEK_STEPS = [5, 10, 15, 20, 30, 45, 60, 120, 300, 600];
const seekLength = (s) => (s < 60 ? `${s} seconds` : s === 60 ? '1 minute' : `${s / 60} minutes`);
const SEEK_WHAT = [['back60', 'back'], ['fwd60', 'ahead'], ['back10', 'back'], ['fwd30', 'ahead']];
function renderSeekSteps() {
  if (!playback || !playback.seek) return;
  const box = $('pb-seek');
  const had = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.seek : null;
  box.replaceChildren(...SEEK_WHAT.map(([action, way]) => {
    const secs = playback.seek[action];
    const step = (dir) => {
      const i = SEEK_STEPS.indexOf(secs);
      const next = SEEK_STEPS[Math.max(0, Math.min(SEEK_STEPS.length - 1, (i < 0 ? 1 : i) + dir))];
      if (next !== secs) setPlayback({ seek: { [action]: next } });
    };
    const holds = [mpvBindings.meta, mpvBindings.meta2].filter((x) => x != null).map((x) => tvButtons.nameOf(x)).join('/');
    // (With the app reading the controller, these work in the trigger menu: L2 or R2 held.)
    const key = mpvBindings[action] == null ? 'No button'
      : holds && playback.appPad ? `Hold ${holds} + ${tvButtons.nameOf(mpvBindings[action])}` : tvButtons.nameOf(mpvBindings[action]);
    const less = el('button', { class: 'pill', nav: true, textContent: '−', 'aria-label': 'Less', onclick: () => step(-1) });
    const more = el('button', { class: 'pill', nav: true, textContent: '+', 'aria-label': 'More', onclick: () => step(1) });
    less.dataset.seek = `${action}-less`; more.dataset.seek = `${action}-more`;
    return el('div', { class: 'stepper' }, el('span', { class: 'seek-what', textContent: `${key}: ${way}` }), less, el('span', { textContent: seekLength(secs) }), more);
  }));
  if (had) box.querySelector(`[data-seek="${had}"]`)?.focus();
}
for (const b of $('sw-mode').children) {
  b.addEventListener('click', () => setPlayback({ stillWatching: { mode: b.dataset.mode } }));
}

// Time steps: 15 minutes up to an hour, then half hours.
const stepMinutes = (min, dir) => {
  if (dir > 0) return min < 60 ? min + 15 : min + 30;
  return min <= 60 ? min - 15 : min - 30;
};
function stepStillWatching(dir) {
  const sw = playback.stillWatching;
  if (sw.mode === 'episodes') setPlayback({ stillWatching: { episodes: Math.min(20, Math.max(1, sw.episodes + dir)) } });
  else setPlayback({ stillWatching: { minutes: Math.min(720, Math.max(15, stepMinutes(sw.minutes, dir))) } });
}
$('sw-less').addEventListener('click', () => stepStillWatching(-1));
$('sw-more').addEventListener('click', () => stepStillWatching(1));

// ------------------------------------------------------------ settings: Advanced → Steam's Game Mode

function renderGamescope(g) {
  if (!g) return;
  $('gs-where').textContent = g.gameMode
    ? 'You\'re in Steam\'s Game Mode now.'
    : 'You\'re not in Steam\'s Game Mode now: these fixes only apply in Game Mode.';
  $('gs-steam').classList.toggle('on', g.steamDim);
  $('gs-person').classList.toggle('on', g.person);
  $('gs-websize').textContent = `Websites drawn at: ${WEB_SIZE_NAMES[g.webSize] || WEB_SIZE_NAMES[0]}`;
  $('gs-websize').dataset.size = g.webSize || 0;
  $('gs-person-how').textContent = `Pretends with: ${g.personHow === 'keyboard' ? 'a keyboard' : 'a controller'}`;
  $('gs-person-how-row').hidden = !g.person;
  let steam = '';
  if (!g.steamFound) steam = 'Steam isn\'t installed here (no Steam folder found).';
  else if (g.steamDim) steam = g.portOpen ? 'Steam\'s debugging port is open: ready.' : 'Restart Steam once, so its debugging port opens.';
  else if (g.portOpen) steam = g.decky ? 'Steam\'s debugging port is open (Decky Loader uses it).' : 'Steam\'s debugging port is open.';
  $('gs-steam-status').textContent = steam;
  $('gs-steam-status').hidden = !steam; // (an empty line would still show its dot)
  let person = '';
  if (!g.python) person = 'This needs Python 3, which isn\'t installed here.';
  else if (!g.uinput) person = 'This computer doesn\'t let apps make pretend devices (/dev/uinput). Installing Steam usually allows it.';
  $('gs-person-status').textContent = person;
  $('gs-person-status').hidden = !person;
  // The plugin already does this: say so on both fixes.
  const pl = g.plugin || {};
  let found = '';
  // Only the plugin's own folder says it's installed: in Game Mode, other programs can answer
  // the "don't dim" request too, and that doesn't mean Steam hears it.
  if (pl.installed && !pl.disabled && pl.monitor) {
    found = `The DeckyInhibitScreenSaver plugin is installed and switched on here${pl.listener && pl.listener.decky ? ' and running' : ''}, so turning this on is unnecessary.`;
  } else if (pl.installed) {
    found = `The DeckyInhibitScreenSaver plugin is installed here, but ${pl.disabled ? 'switched off in Decky' : 'its Background Monitor is off'}. Switching that on is the better fix.`;
  }
  $('gs-plugin-note').textContent = found;
  $('gs-plugin-note').hidden = !found;
  $('gs-plugin-note2').textContent = found;
  $('gs-plugin-note2').hidden = !found;
  // Something else answers "don't dim" here: name it (it may or may not stop Steam dimming).
  const other = !pl.installed && pl.listener ? `"${pl.listener.name}" answers the "someone's watching" signal here, but that isn't the plugin, so Steam may still dim the screen.` : '';
  $('gs-other').textContent = other;
  $('gs-other').hidden = !other;
}
const WEB_SIZE_NAMES = { 0: 'full size', 720: '1280×720 (720p)', 900: '1600×900', 1080: '1920×1080 (1080p, for a 4K screen)' };
async function refreshGamescope() { renderGamescope(await tv.gamescopeState()); }
$('gs-decky').addEventListener('click', () => tv.open('decky'));
$('gs-plugin').addEventListener('click', () => tv.open('decky-inhibit'));
$('gs-steam').addEventListener('click', async () => renderGamescope(await tv.gamescopeSet('steamDim', !$('gs-steam').classList.contains('on'))));
$('gs-person').addEventListener('click', async () => renderGamescope(await tv.gamescopeSet('person', !$('gs-person').classList.contains('on'))));
$('gs-websize').addEventListener('click', async () => {
  const sizes = [0, 720, 900, 1080];
  const next = sizes[(sizes.indexOf(Number($('gs-websize').dataset.size) || 0) + 1) % sizes.length];
  renderGamescope(await tv.gamescopeSet('webSize', next));
});
$('gs-person-how').addEventListener('click', async () => {
  const now = /keyboard/.test($('gs-person-how').textContent) ? 'keyboard' : 'controller';
  renderGamescope(await tv.gamescopeSet('personHow', now === 'keyboard' ? 'controller' : 'keyboard'));
});
refreshGamescope();

// ------------------------------------------------------------ settings: mpv buttons

const MPV_ACTIONS = [
  ['pause', 'Pause / play'], ['stop', 'Stop, back to the app'], ['skip', 'Skip intro / credits'],
  ['prev', 'Previous episode'], ['next', 'Next episode'], ['subs', 'Next subtitle track'], ['audio', 'Next audio track'],
  ['back10', 'Back 10 seconds'], ['fwd30', 'Ahead 30 seconds'], ['back60', 'Back 1 minute'], ['fwd60', 'Ahead 1 minute'],
  ['volup', 'Volume up'], ['voldown', 'Volume down'], ['sound', 'Speakers: automatic, stereo, 5.1, 7.1'], ['visual', 'Music and radio: the next picture'],
  ['time', 'Show the time and the buttons'],
  ['menu', 'Open the menu'], ['menu2', 'Open the menu (another button)'],
  ['meta', 'Trigger menu: hold for every button (A, B, ◀ ▶ work without it; ▲ ▼ volume); both together lock it'], ['meta2', 'Trigger menu (another button)'],
];
const mpvName = Object.fromEntries(MPV_ACTIONS);
let mpvBindings = {};

function mpvNote(text, good) {
  $('mpvb-note').textContent = text || '';
  $('mpvb-note').classList.toggle('good', Boolean(good));
}

function renderMpvBindings(b) {
  mpvBindings = b || mpvBindings;
  const box = $('mpv-bindings');
  const focused = document.activeElement && document.activeElement.dataset.mpvAction;
  box.replaceChildren();
  for (const [action, label] of MPV_ACTIONS) {
    const secs = playback && playback.seek && playback.seek[action];
    const text = secs ? `${action.startsWith('back') ? 'Back' : 'Ahead'} ${seekLength(secs)}` : label;
    const row = el('button', { class: 'pill bind-row', nav: true, onclick: () => rebindMpv(action, row) },
      el('span', { textContent: text }), el('kbd', { textContent: tvButtons.nameOf(mpvBindings[action]) }));
    row.dataset.mpvAction = action;
    box.append(row);
  }
  if (focused) box.querySelector(`[data-mpv-action="${focused}"]`)?.focus();
  renderSeekSteps(); // (its lines are named by button)
}

async function rebindMpv(action, row) {
  row.classList.add('listening');
  row.lastElementChild.textContent = 'Press…';
  mpvNote(`Press the button you want for "${mpvName[action]}" in mpv. The D-pad works here too.`);
  const index = await tv.captureButton();
  row.classList.remove('listening');
  if (index == null) { renderMpvBindings(); mpvNote('Nothing pressed, so nothing changed.'); return; }
  const before = { ...mpvBindings };
  const after = await tv.setMpvBinding(action, index);
  renderMpvBindings(after);
  const moved = MPV_ACTIONS.find(([a]) => a !== action && before[a] === index);
  mpvNote(`${mpvName[action]} is now ${tvButtons.wordOf(index)} in mpv.` +
    (moved ? ` ${moved[1]} moved to ${tvButtons.wordOf(after[moved[0]])}.` : ''), true);
}

$('mpvb-reset').addEventListener('click', async () => {
  renderMpvBindings(await tv.resetMpvBindings());
  mpvNote('mpv buttons are back to the defaults.', true);
});
tv.mpvBindings().then((b) => renderMpvBindings(b));
tv.bindings().then((b) => renderBindings(b));

// ------------------------------------------------------------ start

tick();
setInterval(tick, 10_000);
buildKeyboard();
renderHome();
refreshApps();
tv.settings().then((s) => s && renderPlayerChoice(s.jellyfinPlayer));

// ------------------------------------------------------------ setup guides: Watchmode and Trakt
//
// Step-by-step screens, like getting the TMDB key: open the right page in the app, then bring the
// key back from the page itself (menu → "Use the key on this page"), the clipboard, or a phone.

const setup = { kind: null, step: 0, found: null, phone: false, code: null, timer: null };

const KIND_NAMES = { watchmode: 'Watchmode', trakt: 'Trakt', live: 'Live TV', lastfm: 'Last.fm' };

function suNote(text, good) {
  $('su-note').textContent = text || '';
  $('su-note').classList.toggle('good', Boolean(good));
}

function suPage({ steps, title, body, actions }) {
  const total = steps[1];
  $('su-eyebrow').textContent = `Set up ${KIND_NAMES[setup.kind]} · ${total > 1 ? `step ${steps[0]} of ${total}` : 'done'}`;
  $('su-title').textContent = title;
  const bar = el('div', { class: 'su-steps' }, ...Array.from({ length: total }, (_, i) => el('span', { class: i < steps[0] ? 'done' : '' })));
  $('su-body').replaceChildren(bar);
  $('su-body').insertAdjacentHTML('beforeend', body);
  $('su-actions').replaceChildren(...actions.map(([label, fn, cls]) => el('button', { class: `pill ${cls || ''}`, nav: true, textContent: label, onclick: fn })));
  $('su-found').hidden = true;
  $('su-side').hidden = true;
  setup.phone = false;
  suNote('');
  $('su-actions').firstElementChild?.focus();
}

// (step: where to start, when not at the beginning: Last.fm's 'secret', say.)
async function openSetup(kind, step = 1) {
  if (screen !== 'setup') go('setup');
  setup.kind = kind;
  const s = await tv.settings();
  if (kind === 'trakt' && s.trakt.hasApp && !s.trakt.connected) return setupStep(3);
  setupStep(step);
}

function leaveSetup() {
  clearTimeout(setup.timer);
  if (setup.kind === 'trakt') tv.traktCancel();
  tv.phoneMode('text');
  setup.kind = null;
  refreshSettings();
}

function finishSetup() {
  // Back to Settings (where the guide was opened from).
  back();
}

// Came back from a website during setup: maybe there's a key on the clipboard now.
function setupBack() {
  if ((setup.kind === 'watchmode' || setup.kind === 'lastfm') && setup.step === 2) setupClipboard();
  if (setup.kind === 'trakt' && setup.step === 2) setupClipboard();
  if (setup.kind === 'trakt' && setup.step === 1) $('su-actions').children[1]?.focus();
}

async function setupClipboard() {
  const found = await tv.clipboardKey(setup.kind);
  setup.found = found;
  $('su-found').hidden = !found;
  if (found) {
    $('su-found-what').textContent = setup.kind === 'trakt' ? 'a Trakt Client ID' : 'a key';
    $('su-found-key').textContent = setup.kind === 'trakt' ? '' : mask(found);
    $('su-found-save').focus();
  }
  return found;
}

async function setupSave(text) {
  suNote(`Checking with ${KIND_NAMES[setup.kind]}…`);
  const r = await tv.setAnyKey(setup.kind, text);
  if (r.ok) return keySaved(setup.kind);
  suNote({
    'not-a-key': setup.kind === 'trakt' ? 'That doesn\'t look like a Client ID. Copy the code shown next to Client ID on your Trakt app.' : `That doesn't look like a ${KIND_NAMES[setup.kind]} key.`,
    'bad-key': `${KIND_NAMES[setup.kind]} didn't accept that key. Check you copied all of it.`,
    'key-first': 'That isn\'t a key Last.fm knows. If it\'s the shared secret, add the API key first, then the secret.',
    'bad-either': 'Last.fm didn\'t accept that as a key, or as the shared secret for your key. Check you copied all of it.',
    'bad-client': 'Trakt didn\'t recognise that Client ID. Check you copied all of it.',
    'quota': 'That key has used up this month\'s lookups. It works again next month.',
    'not-a-url': 'That doesn\'t look like a web address. It starts with http:// or https://.',
    'unreachable': 'Couldn\'t reach that address. Check it\'s right, and that this TV can reach it.',
    'no-channels': 'That address answered, but there were no channels in it.',
    'not-found': 'Nothing at that address. Check it\'s the playlist (M3U) address.',
    'too-big': 'That list is too big to read.',
  }[r.error] || `Couldn't reach ${KIND_NAMES[setup.kind]}. Check your internet connection and try again.`);
}

function keySaved(kind) {
  if (screen !== 'setup' || setup.kind !== kind) { refreshSettings(); return; }
  tv.phoneMode('text');
  if (kind === 'watchmode') setupStep(3);
  else setupStep(3);
}

tv.onSetupKeySaved((kind) => keySaved(kind));

$('su-found-save').addEventListener('click', () => setup.found && setupSave(setup.found));

async function setupPhone() {
  const info = await tv.phone('key', setup.kind);
  if (!info || info.error) {
    suNote('Couldn\'t find this TV on your home network. Check it\'s connected to Wi-Fi or Ethernet.');
    return;
  }
  setup.phone = true;
  $('su-qr').innerHTML = info.qr;
  $('su-side-title').textContent = 'Scan with your phone';
  $('su-code').hidden = true;
  $('su-side-help').textContent = setup.kind === 'live'
    ? 'Paste your channel list address on the page that opens. It saves by itself. Your phone and TV need to be on the same Wi-Fi.'
    : setup.kind === 'trakt'
    ? 'The page that opens links to Trakt\'s developer site. Make the app there, then paste its Client ID and tap Save. Your phone and TV need to be on the same Wi-Fi.'
    : setup.kind === 'lastfm'
    ? 'Paste your Last.fm API key and shared secret on the page that opens, one after the other. Each saves by itself. Your phone and TV need to be on the same Wi-Fi.'
    : 'Paste your Watchmode key on the page that opens and tap Save. Your phone and TV need to be on the same Wi-Fi.';
  $('su-side-url').textContent = `${info.address} · ${info.network}`;
  $('su-side').hidden = false;
  suNote(info.seen ? 'Your phone is connected. Paste it there and tap Save.' : 'Waiting for your phone…', info.seen);
}

tv.onPhoneConnected(() => {
  if (screen === 'setup' && setup.phone) suNote('Your phone is connected. Paste it there and tap Save.', true);
});

function setupStep(n) {
  setup.step = n;
  clearTimeout(setup.timer);
  if (setup.kind === 'watchmode') return watchmodeStep(n);
  if (setup.kind === 'live') return liveStep(n);
  if (setup.kind === 'lastfm') return lastfmStep(n);
  return traktStep(n);
}

// ---- Watchmode: get a key, bring it here, done.
function watchmodeStep(n) {
  if (n === 1) {
    suPage({
      steps: [1, 2],
      title: 'Get a free Watchmode key',
      body: `<p>Watchmode keeps track of where titles stream, including free services like <strong>Tubi</strong>, <strong>Pluto TV</strong> and <strong>The Roku Channel</strong>. Its free plan is for personal use and gives 2,500 lookups a month. Each title page uses one or two, and the app remembers answers for a day, so that's plenty.</p>
        <p><strong>Easiest: sign up on your phone.</strong> Scan the code, tap <strong>Get a free Watchmode key</strong>, fill in the form (choose the <strong>free</strong> plan), then copy the key, go back to the page you scanned, paste it and tap Save.</p>
        <p class="fine">Or sign up here on the TV: the form has an "I'm not a robot" box, which needs the pointer. Move it with the right stick and press R2 to click. Once the key shows, press Start and choose Use the key on this page.</p>`,
      actions: [
        ['Sign up on my phone', () => { setupStep(2); setupPhone(); }, 'primary'],
        ['Sign up here on the TV', () => tv.open('watchmode-key')],
        ['I already have a key', () => setupStep(2)],
      ],
    });
    return;
  }
  if (n === 2) {
    suPage({
      steps: [2, 2],
      title: 'Add your Watchmode key',
      body: `<p>Bring the key over whichever way is easiest:</p>
        <ol>
          <li><strong>From your phone:</strong> scan the code, paste the key, tap Save. Handy if Watchmode emailed it to you.</li>
          <li><strong>Copied it in the app?</strong> Choose <strong>Use copied key</strong>.</li>
          <li><strong>On Watchmode's page:</strong> open it, then press Start and choose <strong>Use the key on this page</strong>.</li>
        </ol>`,
      actions: [
        ['Paste it from my phone', setupPhone, 'primary'],
        ['Use copied key', async () => { const k = await setupClipboard(); if (k) setupSave(k); else suNote('There\'s no Watchmode key on the clipboard yet.'); }],
        ['Open Watchmode\'s site', () => tv.open('watchmode-key')],
      ],
    });
    setupClipboard();
    return;
  }
  suPage({
    steps: [2, 2],
    title: 'Watchmode is on',
    body: `<p>Title pages now check Watchmode as well as TMDB. Titles on your free services show up as <strong>Watch on</strong> buttons, and some open straight to the title instead of a search.</p>
      <p class="fine" id="su-usage"></p>`,
    actions: [['Done', finishSetup, 'primary']],
  });
  $('su-eyebrow').textContent = 'Set up Watchmode · done';
  tv.wmStatus().then((u) => { if (u && u.quota && $('su-usage')) $('su-usage').textContent = `${u.used ?? 0} of ${u.quota} lookups used this month.`; });
}

// ---- Last.fm: get a key (and its shared secret), bring them here, done. Step 'secret' is for
// scrobbling when the secret wasn't kept: Last.fm only shows it once, on the page right after the
// key is made, so the way back is a new key (or typing it, if it was saved somewhere).
function lastfmStep(n) {
  if (n === 1) {
    suPage({
      steps: [1, 2],
      title: 'Get a Last.fm key',
      body: `<p>With a Last.fm key you can <strong>scrobble</strong>: add what you play to your Last.fm profile (ListenBrainz, in Settings → Setup → Scrobbling, does the same with no key). On a Last.fm Pro account it also gives Last.fm's <strong>related artists</strong>, which are often better than ListenBrainz's. <strong>Making a new key needs Last.fm Pro</strong> (since December 2026); a key you already have keeps scrobbling for free.</p>
        <p>Making one takes a minute: sign in to Last.fm, fill in a short form (only <strong>Application name</strong> is needed), and submit. The page that comes next shows two codes, the <strong>API key</strong> and the <strong>shared secret</strong>. <strong>Last.fm only ever shows the shared secret on that page</strong>, so bring both over before leaving it (scrobbling needs the secret).</p>
        <p><strong>Easiest: on your phone.</strong> Scan the code, tap <strong>Get a Last.fm key</strong>, then paste the API key and the shared secret into the page you scanned, one after the other.</p>
        <p class="fine">Or do it here on the TV: once the codes show on Last.fm's page, press Start and choose Use the key on this page. Both are read off the page.</p>`,
      actions: [
        ['Do it on my phone', () => { setupStep(2); setupPhone(); }, 'primary'],
        ['Do it here on the TV', () => tv.open('lastfm-key')],
        ['I already have a key', () => setupStep(2)],
      ],
    });
    return;
  }
  if (n === 2) {
    suPage({
      steps: [2, 2],
      title: 'Add your Last.fm key',
      body: `<p>Bring the API key (and the shared secret, for scrobbling) over whichever way is easiest:</p>
        <ol>
          <li><strong>From your phone:</strong> scan the code, paste the API key, then the shared secret. Each saves by itself.</li>
          <li><strong>Copied it in the app?</strong> Choose <strong>Use copied key</strong>.</li>
          <li><strong>On Last.fm's page:</strong> open it, then press Start and choose <strong>Use the key on this page</strong>.</li>
        </ol>
        <p class="fine">Lost the shared secret? Last.fm won't show it again, but making a new key is quick and shows a new one (the old key just stops being used).</p>`,
      actions: [
        ['Paste it from my phone', setupPhone, 'primary'],
        ['Use copied key', async () => { const k = await setupClipboard(); if (k) setupSave(k); else suNote('There\'s no Last.fm key on the clipboard yet.'); }],
        ['Make a new key here on the TV', () => tv.open('lastfm-key')],
      ],
    });
    setupClipboard();
    return;
  }
  if (n === 'secret') {
    suPage({
      steps: [1, 1],
      title: 'One more code for scrobbling',
      body: `<p>Scrobbling needs your key's <strong>shared secret</strong>, and Last.fm only shows it once: on the page right after you make the key. Your API accounts page won't show it again.</p>
        <p><strong>Didn't keep it?</strong> Make a new key (only <strong>Application name</strong> is needed); this time both codes come over, and the old key just stops being used. <strong>Kept it?</strong> Choose <strong>I have the secret</strong>.</p>`,
      actions: [
        ['Make a new key on my phone', () => { setupPhone(); }, 'primary'],
        ['Make a new key here on the TV', () => tv.open('lastfm-key')],
        ['I have the secret', async () => {
          const secret = await askFor({ label: 'Your Last.fm shared secret', eyebrow: 'Set up Last.fm', hint: 'The second code Last.fm showed when you made your key (32 letters and numbers). Easiest pasted on your phone: scan the code.', placeholder: '32 letters and numbers' });
          if (!secret) return;
          setupSave(secret);
        }],
      ],
    });
    $('su-eyebrow').textContent = 'Set up Last.fm · scrobbling';
    return;
  }
  suPage({
    steps: [2, 2],
    title: 'Last.fm is on',
    body: `<p>Artist pages now get their <strong>Related artists</strong> from Last.fm.</p>
      <p id="su-lf-secret"></p>`,
    actions: [['Done', finishSetup, 'primary'], ['Sign in to scrobble', () => { finishSetup(); lastfmSignIn(); }]],
  });
  $('su-eyebrow').textContent = 'Set up Last.fm · done';
  // Scrobbling: ready to sign in, or still missing the secret.
  tv.musicSettings().then((r) => {
    const p = $('su-lf-secret');
    if (!p || !r.ok) return;
    p.innerHTML = r.ok.lastfmSecret
      ? 'Want what you play added to your Last.fm profile too? <strong>Sign in to scrobble</strong> opens Last.fm\'s page where you press Allow. (Or later, in Settings → Setup → Scrobbling.)'
      : 'For <strong>scrobbling</strong>, the shared secret is still missing. If your phone is still on Last.fm\'s page, paste the secret into the page you scanned; <strong>Sign in to scrobble</strong> helps if not.';
  });
}

// ---- Trakt: account, API app, sign in with a code, done.
function traktStep(n) {
  if (n === 1) {
    suPage({
      steps: [1, 3],
      title: 'Your Trakt account',
      body: `<p>Trakt keeps track of what you watch, on any service, and suggests what to watch next. Once it's connected, Home shows your <strong>Trakt watchlist</strong> and <strong>Trakt's picks for you</strong>, and every title page gets an <strong>Add to watchlist</strong> button.</p>
        <p>A free account is all you need. If you don't have one, make it here in the app (or on your phone at trakt.tv), then come back with <strong>Start → Back to setup</strong>.</p>
        <p class="fine">Free Trakt accounts can have one connected app at a time. If Trakt is already connected to something else (a Jellyfin plugin, say), connecting this app may disconnect that one.</p>`,
      actions: [
        ['Make a free account', () => tv.open('trakt-join')],
        ['I have an account', () => setupStep(2), 'primary'],
      ],
    });
    $('su-actions').children[1].focus();
    return;
  }
  if (n === 2) {
    suPage({
      steps: [2, 3],
      title: 'Make a Trakt app for SOFA King',
      body: `<p>Trakt lets apps connect through a developer app that you make on your account. It's free and you only do it once. This is easiest on a phone or computer: scan the code, or open the page here.</p>
        <ol>
          <li>Go to <strong>developer.trakt.tv/apps</strong> and sign in to Trakt.</li>
          <li><strong>Connect GitHub.</strong> Trakt now asks for a GitHub account before you can make an app: in the <strong>Developer</strong> panel, choose to connect GitHub and sign in there. No GitHub account? Make a free one at github.com and confirm your email first.</li>
          <li>Make a <strong>new app</strong>. Name: <code>SOFA King</code>. Redirect URI: <code>urn:ietf:wg:oauth:2.0:oob</code> (if Trakt won't take it, use <code>http://localhost</code>). On the TV these are filled in for you.</li>
          <li><strong>Save</strong>, and copy the <strong>Client ID</strong>. That's all the app needs. New apps say the Client Secret is "Not issued" because they sign in with PKCE: that's fine, skip it. (Older apps that do have a secret can paste it too.)</li>
          <li>Bring the Client ID here: paste it on your phone, or on the TV press <strong>Start</strong> and choose <strong>Use the Client ID on this page</strong>.</li>
        </ol>
        <p class="fine">New apps start as Development apps, which you (the owner) can always sign in to. Already made one? Just use its Client ID.</p>`,
      actions: [
        ['Do it on my phone', setupPhone, 'primary'],
        ['Open it here on the TV', () => tv.open('trakt-apps')],
        ['Use copied Client ID', async () => { const k = await setupClipboard(); if (k) setupSave(k); else suNote('There\'s no Client ID on the clipboard yet.'); }],
      ],
    });
    setupClipboard();
    return;
  }
  if (n === 3) {
    suPage({
      steps: [3, 3],
      title: 'Sign in to Trakt',
      body: `<p>Getting a code from Trakt…</p>`,
      actions: [],
    });
    traktCode();
    return;
  }
  suPage({
    steps: [3, 3],
    title: setup.username ? `Connected as ${setup.username}` : 'Trakt is connected',
    body: `<p>Home now shows <strong>Your Trakt watchlist</strong> and <strong>Recommended for you on Trakt</strong>, and title pages have <strong>Add to watchlist</strong>. What you watch on Trakt also feeds <strong>Inspired by what you've watched</strong>.</p>
      <p class="fine">In Settings → Setup → Trakt you can turn the rows off, or have the app tell Trakt what you watch in mpv.</p>`,
    actions: [['Done', finishSetup, 'primary']],
  });
  $('su-eyebrow').textContent = 'Set up Trakt · done';
  loadRows();
}

async function traktCode() {
  const r = await tv.traktStart();
  if (screen !== 'setup' || setup.kind !== 'trakt' || setup.step !== 3) return;
  if (r.error) {
    $('su-body').lastElementChild.textContent = r.error === 'bad-client'
      ? 'Trakt didn\'t recognise the saved Client ID. Add it again.'
      : 'Couldn\'t reach Trakt. Check your internet connection and try again.';
    $('su-actions').replaceChildren(
      el('button', { class: 'pill primary', nav: true, textContent: 'Try again', onclick: () => setupStep(3) }),
      el('button', { class: 'pill', nav: true, textContent: 'Add the Client ID again', onclick: () => setupStep(2) }),
    );
    $('su-actions').firstElementChild.focus();
    return;
  }
  const c = r.ok;
  const site = c.url.replace(/^https?:\/\//, '');
  $('su-body').lastElementChild.outerHTML = `<div>
    <p>On your phone or computer, go to <strong>${site}</strong> (or scan the code), sign in to Trakt, and enter the code shown. This screen moves on by itself.</p>
    <p class="fine">Signed in to Trakt here in the app already? Choose <strong>Enter it here</strong> and the code is filled in for you.</p></div>`;
  $('su-qr').innerHTML = c.qr;
  $('su-side-title').textContent = 'Your code';
  $('su-code').textContent = c.userCode;
  $('su-code').hidden = false;
  $('su-side-help').textContent = `Enter it at ${site}`;
  $('su-side-url').textContent = '';
  $('su-side').hidden = false;
  $('su-actions').replaceChildren(
    el('button', { class: 'pill primary', nav: true, textContent: 'Enter it here on the TV', onclick: () => tv.traktActivateHere() }),
    el('button', { class: 'pill', nav: true, textContent: 'Get a new code', onclick: () => setupStep(3) }),
  );
  $('su-actions').firstElementChild.focus();
  const until = Date.now() + c.expiresIn * 1000;
  const countdown = () => {
    if (screen !== 'setup' || setup.step !== 3) return;
    const left = Math.max(0, Math.round((until - Date.now()) / 1000));
    suNote(left ? `Waiting for the code… (${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left)` : 'That code ran out. Get a new one.');
    if (left) setup.timer = setTimeout(countdown, 1000);
  };
  countdown();
}

tv.onTraktSignIn((r) => {
  if (screen !== 'setup' || setup.kind !== 'trakt') { refreshSettings(); loadRows(); return; }
  if (r.ok) { setup.username = r.username; setupStep(4); return; }
  clearTimeout(setup.timer);
  if (r.error === 'bad-secret') { setupStep(2); suNote('Trakt didn\'t accept the Client Secret. Paste just the Client ID this time.'); return; }
  suNote(r.error === 'denied' ? 'The sign-in was declined on Trakt. Get a new code to try again.' : 'That code ran out. Get a new one.');
});

// ------------------------------------------------------------ Live TV

const live = { state: null, group: null, timer: null };
// (One formatter, made once: making a new one for every time on a guide of thousands of rows was
// most of what the guide cost to draw.)
const TIME_FORMAT = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
const timeOf = (ms) => TIME_FORMAT.format(ms);

// The Live tab: the first screenful of channels straight away, the rest in pieces in the background,
// so the screen (and moving around it) never waits for a long guide.
async function getLiveState() {
  const st = await tv.liveState(true);
  if (!st || st.total == null) return st;
  const all = st.channels.slice();
  for (let from = all.length; from < st.total;) {
    await new Promise((r) => setTimeout(r, 0)); // let the screen respond between pieces
    const page = await tv.livePage(st.version, from, 400);
    if (!page || page.stale) return null; // changed meanwhile: a fresh one is on its way
    all.push(...page.channels);
    from += page.channels.length;
    if (!page.channels.length) break;
  }
  return { ...st, channels: all, partial: false };
}
// Live is drawn once and kept: coming back to it shows it as it was, straight away. Nothing is
// fetched or drawn until you've stopped on it for a moment, so flicking through the tabs (L1 / R1)
// never waits for it; and a long guide still being drawn pauses while you're elsewhere.
const settle = (ms) => new Promise((r) => setTimeout(r, ms));
async function showLive(focus) {
  const visit = (live.visit = (live.visit || 0) + 1);
  const here = () => view === 'live' && screen === 'home' && visit === live.visit;
  const onTabs = () => !document.activeElement || document.activeElement === document.body || $('tabs').contains(document.activeElement);
  const drawn = Boolean(live.state && $('live-list').children.length);
  if (focus) $('tabs').querySelector('.tab.chosen')?.focus({ preventScroll: true });
  if (drawn) {
    await settle(250);
    if (!here()) return;
    if (focus && onTabs()) {
      const back = live.lastId && $('live-list').querySelector(`.live-row[data-id="${CSS.escape(live.lastId)}"] .live-ch`);
      (back || $('live-list').querySelector('.live-ch') || $('live-groups').querySelector('.chosen'))?.focus();
    }
    if (live.resume) live.resume(); // finish drawing a long guide
    await settle(400);
    if (!here()) return;
    const st = await getLiveState();
    if (st && here()) renderLive(st, { keep: true });
  } else {
    await settle(180);
    if (!here()) return;
    // First screenful
    const first = await tv.liveState(true);
    if (!here() || !first) return;
    renderLive({ ...first, partial: first.total > first.channels.length }, { focus: focus && onTabs() });
    // Then everything, quietly
    if (first.total > first.channels.length) {
      const st = await getLiveState();
      if (st && view === 'live') renderLive(st, { keep: true });
    }
  }
  clearInterval(live.timer);
  // Keep "what's on now" current.
  live.timer = setInterval(() => { if (view === 'live' && screen === 'home') getLiveState().then((s) => s && renderLive(s, { keep: true })); }, 60000);
}
// (Where you were in the guide, for coming back.)
document.addEventListener('focusin', (e) => {
  const row = e.target.closest && e.target.closest('#live-list .live-row');
  if (row) live.lastId = row.dataset.id;
});

tv.onLiveChanged(() => {
  if (view === 'live' && screen === 'home') getLiveState().then((s) => s && renderLive(s, { keep: true }));
  if (screen === 'settings') renderLiveSettings();
});

function liveGroups(st) {
  const groups = [];
  // (While the rest of the channels are still arriving, the counts come from the app.)
  if (st.favorites > 0 || st.channels.some((c) => c.favorite)) groups.push({ id: 'fav', name: '★ Favourites' });
  groups.push({ id: 'all', name: `All (${st.total != null ? st.total : st.channels.length})` });
  if (st.recentChannels && st.recentChannels.length) groups.push({ id: 'recent', name: 'Recently watched' });
  if (st.ambient > 0 || st.channels.some((c) => c.ambient)) groups.push({ id: 'ambient', name: 'Ambient' });
  const counts = new Map(st.groupCounts || []);
  if (!st.groupCounts) for (const c of st.channels) if (c.group) counts.set(c.group, (counts.get(c.group) || 0) + 1);
  for (const [g] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 30)) groups.push({ id: `g:${g}`, name: g });
  return groups;
}

// Recently watched, newest first: the channels as the guide has them (once that part has arrived).
function recentLive(st) {
  const byId = new Map(st.channels.map((c) => [c.id, c]));
  return (st.recentChannels || []).map((id) => byId.get(id)).filter(Boolean);
}
const inGroup = (c, g) => (g === 'fav' ? c.favorite : g === 'all' ? true : g === 'ambient' ? Boolean(c.ambient) : c.group === g.slice(2));

function renderLive(st, { focus = false, keep = false } = {}) {
  if (!st) return;
  live.state = st;
  const offering = renderOffer(st);
  const none = !st.channels.length;
  // First time, nothing yet: the loading animation (you can still move around the rest of the app).
  const loading = none && st.refreshing && !offering;
  $('live-loading').hidden = !loading;
  if (loading && !$('live-ghosts').children.length) {
    const line = (w) => el('span', { class: 'skeleton-line', style: { width: w } });
    $('live-ghosts').replaceChildren(...Array.from({ length: 6 }, (_, i) => el('div', { class: 'live-ghost', style: { 'animation-delay': `${i * 90}ms` } },
      el('span', { class: 'skeleton-line logo' }), line(`${30 + ((i * 17) % 25)}%`), line(`${20 + ((i * 29) % 30)}%`))));
  }
  $('live-empty').hidden = !none || loading;
  $('live-body').hidden = none;
  $('view-live').querySelector('.live-bar').hidden = none;
  if (loading) { if (focus) $('tabs').querySelector('.tab.chosen')?.focus(); return; }
  if (none) {
    $('live-empty').hidden = none && offering && !st.refreshing;
    $('live-empty-text').textContent = st.refreshing ? 'Loading channels…'
      : st.sources.length ? 'No channels yet. Your channel lists or Jellyfin servers didn\'t return any. Check them in Settings → Setup → TV stations.'
        : 'Add an IPTV channel list (FastChannels, for one) to watch live channels here, with a guide.'
          + (st.jellyfinServers ? ' Your Jellyfin servers\' Live TV shows up here too, once it\'s set up on the server.' : '');
    if (focus) (offering ? $('lo-yes') : $('live-setup')).focus();
    return;
  }
  const groups = liveGroups(st);
  if (!groups.some((g) => g.id === live.group)) live.group = groups[0].id;
  const focusedId = document.activeElement && document.activeElement.closest('.live-row')?.dataset.id;
  const focusedCol = focusedId ? liveCol(document.activeElement) : null;
  const onClear = document.activeElement && document.activeElement.id === 'live-clear';
  const groupFocused = $('live-groups').contains(document.activeElement);
  const onGroup = groupFocused ? document.activeElement.dataset.group : null;

  // The categories: redrawn only when they've changed (more arriving as the guide loads), and then
  // the highlight stays on the category it was on, rather than jumping back.
  const groupSig = groups.map((g) => `${g.id}=${g.name}`).join('|');
  if (groupSig !== live.groupSig) {
    live.groupSig = groupSig;
    $('live-groups').replaceChildren(...groups.map((g) => {
      const b = el('button', { class: 'pill', nav: true, textContent: g.name });
      b.dataset.group = g.id;
      b.addEventListener('click', () => { live.group = g.id; renderLive(live.state); b.focus(); });
      return b;
    }));
    if (onGroup) $('live-groups').querySelector(`[data-group="${CSS.escape(onGroup)}"]`)?.focus({ preventScroll: true });
  }
  for (const b of $('live-groups').children) b.classList.toggle('chosen', b.dataset.group === live.group);
  const updated = st.updatedAt ? `Updated ${timeOf(st.updatedAt)}` : '';
  $('live-meta').classList.toggle('busy', Boolean(st.refreshing));
  const bits = [st.refreshing ? 'Checking for changes…' : updated];
  if (st.checking) bits.push('checking channels…');
  if (st.hideBroken && st.hidden) bits.push(`${st.hidden} not working (hidden)`);
  $('live-meta').textContent = bits.filter(Boolean).join(' · ');

  const list = $('live-list');
  const scroll = list.scrollTop;
  const shown = live.group === 'recent' ? recentLive(st) : st.channels.filter((c) => inGroup(c, live.group));
  // Nothing you'd see has changed (a refresh with no news, a minute ticking by in the same
  // programmes): leave the guide as it is rather than redrawing it.
  const minute = Math.floor(Date.now() / 60000);
  const parts = shown.map((c) => `${c.id}:${c.favorite ? 1 : 0}:${c.quality || ''}:${liveNowKey(c)}`);
  const sig = `${live.group}|${shown.length}|${parts.join(',')}`;
  if (keep && sig === live.sig && list.firstElementChild) {
    if (minute !== live.sigMinute) { live.sigMinute = minute; liveProgress(); }
    return;
  }
  // Long guides are drawn in batches, so the app keeps responding while it fills in.
  const seq = (live.drawSeq = (live.drawSeq || 0) + 1);
  // (Small batches, each well under a frame's worth of work, with a breather between them.)
  const more = (from) => {
    live.resume = null;
    if (seq !== live.drawSeq || from >= shown.length) return;
    // Elsewhere now? Carry on when you're back.
    if (view !== 'live' || screen !== 'home') { live.resume = () => more(from); return; }
    addLiveRows(list, shown.slice(from, from + 40).map((c) => liveRow(c, shown)));
    setTimeout(() => more(from + 40), 16);
  };
  // The rest of a guide arriving after its first screenful: if what's drawn hasn't changed,
  // just add the rest after it (nothing redrawn, nothing moves).
  const had = live.sigParts || [];
  const prefix = keep && live.sigGroup === live.group && had.length && had.length <= parts.length && liveRowCount() === had.length
    && had.every((x, i) => x === parts[i]);
  live.sig = sig;
  live.sigParts = parts;
  live.sigGroup = live.group;
  live.sigMinute = minute;
  if (prefix) { setTimeout(() => more(had.length), 0); return; }
  const focusAt = focusedId ? shown.findIndex((c) => c.id === focusedId) : -1;
  const first = Math.max(60, Math.ceil((scroll + list.clientHeight * 2) / 64), focusAt + 20);
  list.replaceChildren();
  // Recently watched: a way to clear the lot (after asking), above the channels.
  if (live.group === 'recent') {
    list.append(el('div', { class: 'live-tools' }, el('button', { class: 'pill quiet', id: 'live-clear', nav: true, textContent: 'Clear all', onclick: clearRecentLive })));
  }
  addLiveRows(list, shown.slice(0, first).map((c) => liveRow(c, shown)));
  setTimeout(() => more(first), 0);
  list.scrollTop = scroll;
  if (keep && focusedId) {
    const row = list.querySelector(`.live-row[data-id="${CSS.escape(focusedId)}"]`);
    if (row) (row.querySelector(focusedCol) || row.querySelector('.live-ch')).focus();
  } else if (keep && onClear && $('live-clear')) {
    $('live-clear').focus();
  } else if (keep && groupFocused && !$('live-groups').contains(document.activeElement)) {
    ($('live-groups').querySelector(`[data-group="${CSS.escape(onGroup || '')}"]`) || $('live-groups').querySelector('.chosen'))?.focus();
  }
  if (focus) ((offering && $('lo-yes')) || list.querySelector('.live-ch') || $('live-groups').firstElementChild)?.focus();
  if (!list.contains(document.activeElement)) liveInfo(shown[0]);
}

// The guide's rows go in blocks of 40. The browser skips drawing blocks that are off screen, and
// keeps track of 90 blocks rather than thousands of rows and logos (on a small computer, checking
// every row on every frame was what made scrolling a big guide stutter). Logos load as their block
// comes into view.
const LIVE_BLOCK = 40;
function addLiveRows(list, rows) {
  let block = isBlock(list.lastElementChild);
  while (rows.length) {
    if (!block || block.childElementCount >= LIVE_BLOCK) {
      // (`mine`: each block shows its own logos, however many are made in one go.)
      const mine = block = el('div', { class: 'live-block' });
      mine.addEventListener('contentvisibilityautostatechange', (e) => { if (!e.skipped) showLogos(mine); });
      list.append(mine);
      // (The first blocks are on screen straight away.)
      if (list.querySelectorAll(':scope > .live-block').length <= 2) requestAnimationFrame(() => showLogos(mine));
    }
    block.append(...rows.splice(0, LIVE_BLOCK - block.childElementCount));
    if (block.dataset.seen) showLogos(block);
  }
}
function showLogos(block) {
  block.dataset.seen = '1';
  for (const img of block.querySelectorAll('img[data-src]')) { img.src = img.dataset.src; img.removeAttribute('data-src'); }
}
const liveRowCount = () => $('live-list').querySelectorAll('.live-row').length;
// The row above or below, across blocks.
// (Only blocks of channels count: Recently watched's Clear all sits above them.)
const isBlock = (b) => (b && b.classList.contains('live-block') ? b : null);
const rowAfter = (row) => row.nextElementSibling || isBlock(row.parentElement.nextElementSibling)?.firstElementChild || null;
const rowBefore = (row) => row.previousElementSibling || isBlock(row.parentElement.previousElementSibling)?.lastElementChild || null;

// What's on now, per channel: a change means that row needs redrawing.
function liveNowKey(c) {
  const now = Date.now();
  const on = c.programmes.find((p) => p.start <= now && p.stop > now);
  const next = on && c.programmes.find((p) => p.start >= on.stop - 1000);
  return on ? `${on.start}|${on.title}|${next ? `${next.start}|${next.title}` : ''}` : '-';
}

// Up and down in the guide go straight to the row above or below (a guide can have thousands of
// channels, too many to measure on every press).
// Along the categories: left and right go to the next one and stop at the ends (no looping round,
// even while more are still arriving); up goes to the tabs; down goes into the channels.
document.addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || view !== 'live' || screen !== 'home') return;
  const btn = document.activeElement;
  if (!btn || btn.parentElement !== $('live-groups')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  let to = null;
  if (e.key === 'ArrowLeft') to = btn.previousElementSibling;
  else if (e.key === 'ArrowRight') to = btn.nextElementSibling;
  else if (e.key === 'ArrowUp') to = document.querySelector('#tabs .tab.chosen');
  else if (e.key === 'ArrowDown') {
    // (Back to the channel you were on, if it's in this category.)
    to = (live.lastId && $('live-list').querySelector(`.live-row[data-id="${CSS.escape(live.lastId)}"] .live-ch`)) || $('live-list').querySelector('.live-ch');
  }
  if (!to) return;
  to.focus({ preventScroll: e.key === 'ArrowDown' ? false : true });
  if (e.key !== 'ArrowDown') to.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
  if (window.tvSound) window.tvSound('move');
}, true);

// Which button of a row you're on (the channel, ☆ or ✕), to stay in line going up and down.
const liveCol = (btn) => (btn.classList.contains('live-x') ? '.live-x' : btn.classList.contains('live-fav') ? '.live-fav:not(.live-x)' : '.live-ch');
// Left and right along a row: the channel, its ☆ (and ✕), nothing further (measuring every button in a
// big guide to find the one beside you took a moment of its own).
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || view !== 'live' || screen !== 'home') return;
  const btn = document.activeElement;
  const row = btn && btn.closest('#live-list .live-row');
  if (!row) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const to = e.key === 'ArrowRight' ? btn.nextElementSibling : btn.previousElementSibling;
  if (!to) return;
  to.focus({ preventScroll: true });
  if (window.tvSound) window.tvSound('move');
}, true);
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || view !== 'live' || screen !== 'home') return;
  const btn = document.activeElement;
  // Recently watched's Clear all, above the channels: up to the categories, down into the list.
  if (btn && btn.id === 'live-clear') {
    e.preventDefault(); e.stopImmediatePropagation();
    const to = e.key === 'ArrowUp' ? $('live-groups').querySelector('.chosen') : $('live-list').querySelector('.live-row .live-x');
    if (to) { to.focus(); if (window.tvSound) window.tvSound('move'); }
    return;
  }
  const row = btn && btn.closest('#live-list .live-row');
  if (!row) return;
  const next = e.key === 'ArrowDown' ? rowAfter(row) : rowBefore(row);
  if (!next && e.key === 'ArrowUp' && $('live-clear')) {
    e.preventDefault(); e.stopImmediatePropagation();
    $('live-clear').focus(); $('live-list').scrollTop = 0;
    if (window.tvSound) window.tvSound('move');
    return;
  }
  if (!next) return; // the top or bottom: the usual way (up to the categories)
  e.preventDefault(); e.stopImmediatePropagation();
  const target = next.querySelector(liveCol(btn)) || next.querySelector('.live-ch');
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
  if (window.tvSound) window.tvSound('move');
}, true);
// L2 / R2 (page up / page down): a screenful at a time. In the guide, that many channels; anywhere
// else that scrolls, the option or picture about a screen's height above or below, in line with
// where you are (or the first / last one, near the ends). Not on the keyboards, where L2 and R2
// are Shift.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
  const a = document.activeElement;
  if (!a || a === document.body || a.closest('.osk, #screen-ask, .kb-sugg, #osk-sugg')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const dir = e.key === 'PageDown' ? 1 : -1;
  const row = a.closest('#live-list .live-row');
  if (row) {
    const rows = $('live-list').querySelectorAll('.live-row');
    const per = Math.max(1, Math.floor($('live-list').clientHeight / row.offsetHeight) - 1);
    const at = Array.prototype.indexOf.call(rows, row);
    const to = rows[Math.max(0, Math.min(rows.length - 1, at + dir * per))];
    if (!to || to === row) return;
    const t = to.querySelector(liveCol(a)) || to.querySelector('.live-ch');
    t.focus({ preventScroll: true });
    t.scrollIntoView({ block: dir > 0 ? 'end' : 'start' });
    if (window.tvSound) window.tvSound('move');
    return;
  }
  // The nearest box that scrolls up and down.
  let box = a.parentElement;
  while (box && box !== document.body) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 4) break;
    box = box.parentElement;
  }
  if (!box || box === document.body) return;
  const here = a.getBoundingClientRect();
  const cx = here.left + here.width / 2;
  const line = here.top + here.height / 2 + dir * box.clientHeight;
  let best = null;
  let bestScore = Infinity;
  for (const n of box.querySelectorAll('[data-nav]')) {
    if (n === a || n.disabled || !n.offsetParent) continue;
    const r = n.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    if (dir > 0 ? mid <= here.top + here.height / 2 + 4 : mid >= here.top + here.height / 2 - 4) continue;
    // Closest to a screen away (or as far as there is), then closest in line with where you are.
    const over = dir > 0 ? Math.max(0, mid - line) : Math.max(0, line - mid);
    const short = dir > 0 ? Math.max(0, line - mid) : Math.max(0, mid - line);
    const score = over * 1.5 + short + Math.abs(r.left + r.width / 2 - cx) * 0.5;
    if (score < bestScore) { bestScore = score; best = n; }
  }
  if (!best) return;
  best.focus();
  if (window.tvSound) window.tvSound('move');
}, true);

// Move the "how far through" bars along without redrawing anything.
function liveProgress() {
  const now = Date.now();
  for (const bar of $('live-list').querySelectorAll('.track i[data-start]')) {
    const s = Number(bar.dataset.start); const e = Number(bar.dataset.stop);
    bar.style.width = `${Math.max(0, Math.min(100, ((now - s) / (e - s)) * 100))}%`;
  }
}

// Under a channel's name: who provides it (The Roku Channel, Plex…) and the list it came through.
function fromLine(c) {
  const prov = c.providers || [];
  return prov.length ? `${prov.join(' · ')} · via ${c.sources.join(' · ')}` : c.sources.join(' · ');
}

function liveRow(c, shown) {
  const now = Date.now();
  const on = c.programmes.find((p) => p.start <= now && p.stop > now);
  const next = c.programmes.find((p) => p.start >= (on ? on.stop - 1000 : now));
  const logo = el('span', { class: 'logo' });
  if (c.logo) {
    const img = el('img', { alt: '' });
    img.dataset.src = c.logo; // (loaded when its block comes into view: addLiveRows)
    img.addEventListener('error', () => img.replaceWith(el('span', { textContent: initials(c.name) })));
    logo.append(img);
  } else logo.append(el('span', { textContent: initials(c.name) }));
  const nowBox = el('span', { class: 'on' });
  if (on) {
    const pct = Math.max(0, Math.min(100, ((now - on.start) / (on.stop - on.start)) * 100));
    const bar = el('i', { style: { width: `${pct}%` } });
    bar.dataset.start = on.start; bar.dataset.stop = on.stop;
    nowBox.append(el('b', { textContent: on.title || c.name }), el('span', { class: 'track' }, bar),
      el('small', { textContent: `until ${timeOf(on.stop)}` }));
  } else nowBox.append(el('small', { textContent: 'No guide for this channel' }));
  const ch = el('button', {
    class: 'live-ch', nav: true,
    onclick: () => playLive(shown, c),
  },
  el('span', { class: 'num', textContent: c.number || '' }),
  logo,
  el('span', {}, el('span', { class: 'ch-name' }, document.createTextNode(c.name), ...(c.quality ? [el('em', { class: 'q', textContent: c.quality === 'Full HD' ? 'FHD' : c.quality })] : [])),
    el('span', { class: 'ch-from', textContent: fromLine(c) })),
  nowBox,
  el('span', { class: 'next', textContent: next ? `${timeOf(next.start)}  ${next.title}` : '' }));
  ch.addEventListener('focus', () => liveInfo(c));
  const fav = el('button', { class: `live-fav${c.favorite ? ' on' : ''}`, nav: true, textContent: c.favorite ? '★' : '☆', title: c.favorite ? 'Remove from favourites' : 'Add to favourites' });
  fav.addEventListener('click', async () => {
    const st = await tv.liveFavorite(c.id, !c.favorite);
    toast(!c.favorite ? `Added ${c.name} to your favourites.` : `Took ${c.name} out of your favourites.`, 3000);
    renderLive(st, { keep: true });
  });
  fav.addEventListener('focus', () => liveInfo(c));
  const row = el('div', { class: 'live-row' }, ch, fav);
  // In Recently watched, ✕ takes it off the list.
  if (live.group === 'recent') {
    const x = el('button', { class: 'live-fav live-x', nav: true, textContent: '✕', title: 'Take it off this list', 'aria-label': `Take ${c.name} off this list` });
    x.addEventListener('focus', () => liveInfo(c));
    x.addEventListener('click', async () => {
      // Stay where you were: the next channel's ✕, or the one before.
      const near = (rowAfter(row) || rowBefore(row))?.dataset.id;
      const st = await tv.liveRecentRemove(c.id);
      if (!st) return;
      toast(`Took ${c.name} off Recently watched.`, 3000);
      renderLive(st, { keep: true });
      const to = near && $('live-list').querySelector(`.live-row[data-id="${CSS.escape(near)}"] .live-x`);
      (to || $('live-groups').querySelector('.chosen'))?.focus();
    });
    row.append(x);
  }
  row.dataset.row = '';
  row.dataset.id = c.id;
  return row;
}

async function clearRecentLive() {
  const ok = await askSure({ eyebrow: 'Live TV', title: 'Clear your recently watched channels?', yes: 'Yes, clear them', no: 'No, keep them', fine: 'Your favourites stay as they are.' });
  if (!ok) return;
  const st = await tv.liveRecentClear();
  if (!st) { toast('Couldn\'t clear them. Try again.', 3000); return; }
  toast('Cleared your recently watched channels.', 3000);
  renderLive(st);
  $('live-groups').querySelector('.chosen')?.focus();
}

const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 3).map((w) => w[0]).join('').toUpperCase();

function liveInfo(c) {
  const box = $('live-info');
  if (!c) { box.replaceChildren(); return; }
  const now = Date.now();
  const on = c.programmes.find((p) => p.start <= now && p.stop > now);
  const later = c.programmes.filter((p) => p.start >= (on ? on.stop - 1000 : now)).slice(0, 5);
  const parts = [];
  if (c.logo) {
    const img = el('img', { class: 'li-logo', alt: '', src: c.logo });
    img.addEventListener('error', () => img.remove());
    parts.push(img);
  }
  parts.push(el('h3', { textContent: `${c.number ? `${c.number} · ` : ''}${c.name}` }));
  // Every copy, in the order they're tried.
  const copies = (c.copies || []).map((x) => `${x.provider ? `${x.provider} via ` : ''}${x.from}${x.quality ? ` (${x.quality})` : ''}`);
  parts.push(el('p', { class: 'li-from', textContent: copies.length > 1 ? `${copies.length} copies, tried in this order: ${copies.join(', ')}` : `From ${copies[0] || c.sources[0] || ''}` }));
  if (on) {
    parts.push(el('p', { class: 'li-now', textContent: on.title + (on.sub ? ` · ${on.sub}` : '') }));
    parts.push(el('p', { class: 'li-time', textContent: `Now · ${timeOf(on.start)} – ${timeOf(on.stop)}` }));
    if (on.desc) parts.push(el('p', { class: 'li-desc', textContent: on.desc }));
  }
  if (later.length) parts.push(el('ol', {}, ...later.map((p) => el('li', {}, el('time', { textContent: timeOf(p.start) }), el('span', { textContent: p.title })))));
  box.replaceChildren(...parts);
}

async function playLive(shown, c) {
  toast(`Tuning in to ${c.name}…`, 4000);
  const r = await tv.livePlay(shown.map((x) => x.id), c.id);
  if (r.error === 'parental') { toast(''); return; } // (the PIN wasn't given)
  if (r.error) {
    toast(r.error === 'no-mpv' ? 'Live TV plays in mpv. Install mpv (see Settings → Setup → Apps), then try again.'
      : r.error === 'busy' ? 'Something is already playing.' : 'Couldn\'t start that channel.', 6000);
  }
}

tv.onLivePlayed(({ error, note }) => {
  if (note) toast(note, 8000);
  else if (error) toast(error === 'mpv-crashed' ? 'mpv crashed. The log (Settings → Advanced → Developer) has what it said.' : error === 'mpv-failed' ? 'mpv quit straight away. The log (Settings → Advanced → Developer) has what it said.' : 'mpv didn\'t start. Check it\'s installed (Settings → Setup → Apps).', 6000);
  else toast('');
  if (view === 'live') getLiveState().then((s) => s && renderLive(s, { keep: true }));
});

$('live-setup').addEventListener('click', () => openSetup('live'));

// ---- Settings → Setup → TV stations

const KIND_LABEL = { jellyfin: 'Jellyfin Live TV', list: 'Channel list' };

async function renderLiveSettings() {
  const st = await tv.liveState(true);
  if (!st) return;
  const focusedId = document.activeElement && document.activeElement.closest('[data-src]')?.dataset.src;
  const focusedAct = document.activeElement && document.activeElement.dataset.act;
  $('live-jf').classList.toggle('on', st.useJellyfin);
  $('live-hide').classList.toggle('on', st.hideBroken);
  $('live-quality').classList.toggle('on', st.preferQuality);
  $('live-hide-note').textContent = `Channels from channel lists are checked in the background every so often (and whenever one fails to play). Ones that don't open are hidden from the guide.${st.hideBroken && st.hidden ? ` ${st.hidden} hidden right now.` : ''}${st.checking ? ' Checking now…' : ''}`;
  $('iptv-chosen').textContent = st.iptvOrg.chosen.length ? `Added: ${st.iptvOrg.chosen.map((c) => c.name).join(', ')}` : 'None added yet.';
  const box = $('live-sources');
  box.replaceChildren(...st.sources.map((s, i) => {
    const bits = [KIND_LABEL[s.kind]];
    if (s.error) bits.push(s.error === 'not-allowed' ? 'you\'re signed in, but this account isn\'t allowed to watch Live TV there. The server\'s owner can allow it (Jellyfin\'s Dashboard → Users)' : s.error === 'unauthorized' ? 'signed out: sign in again under Home servers' : 'couldn\'t reach it');
    else if (s.count != null) bits.push(`${s.count} channel${s.count === 1 ? '' : 's'}`, s.count ? (s.guide ? 'with guide' : 'no guide') : '');
    if (s.kind === 'jellyfin' && !s.error && s.count === 0) bits.push('(no Live TV set up on this server)');
    const row = el('div', { class: 'live-src' },
      el('span', { class: 'rank', textContent: String(i + 1) }),
      el('span', { class: 'what' }, el('b', { textContent: s.name }), el('small', { class: s.error ? 'bad' : '', textContent: bits.filter(Boolean).join(' · ') })));
    const btn = (label, act, fn, hidden) => {
      if (hidden) return null;
      const b = el('button', { class: 'pill', nav: true, textContent: label, onclick: fn });
      b.dataset.act = act;
      return b;
    };
    const parts = [
      btn('↑', 'up', async () => { await tv.liveMove(s.id, -1); renderLiveSettings(); }, i === 0),
      btn('↓', 'down', async () => { await tv.liveMove(s.id, 1); renderLiveSettings(); }, i === st.sources.length - 1),
      btn('Remove', 'remove', async () => { await tv.liveRemove(s.id); renderLiveSettings(); $('live-add').focus(); }, s.kind !== 'list'),
    ].filter(Boolean);
    row.append(...parts);
    row.dataset.src = s.id;
    row.dataset.row = '';
    return row;
  }));
  if (!st.sources.length) box.append(el('p', { class: 'fine', textContent: 'No channel lists yet.' }));
  if (focusedId) {
    const row = box.querySelector(`[data-src="${CSS.escape(focusedId)}"]`);
    (row && (row.querySelector(`[data-act="${focusedAct}"]`) || row.querySelector('.pill')))?.focus();
  }
  // Possible duplicates
  $('live-dupes').hidden = !st.possible.length;
  $('live-dupes-title').textContent = `Possible duplicates (${st.possible.length})`;
  $('live-dupes-list').replaceChildren(...st.possible.map(({ a, b }) => {
    const label = (x) => `${x.number ? `${x.number} · ` : ''}${x.name}`;
    const result = el('small', { class: 'dupe-check' });
    const same = el('button', { class: 'pill', nav: true, textContent: 'Same channel', onclick: async () => { await tv.livePair(a.id, b.id, true); renderLiveSettings(); } });
    const diff = el('button', { class: 'pill', nav: true, textContent: 'Different', onclick: async () => { await tv.livePair(a.id, b.id, false); renderLiveSettings(); } });
    const check = el('button', { class: 'pill', nav: true, textContent: 'Check' });
    check.addEventListener('click', async () => {
      check.disabled = true;
      check.textContent = 'Checking…';
      result.textContent = 'Watching both for about 40 seconds…';
      const r = await tv.liveCheckPair(a.id, b.id);
      check.disabled = false;
      check.textContent = 'Check again';
      result.textContent = checkText(r, a, b);
      // Put you on the answer it suggests.
      if (r && r.ok && r.ok.verdict === 'same') same.focus();
      else if (r && r.ok && r.ok.verdict === 'different') diff.focus();
    });
    const row = el('div', { class: 'live-dupe' },
      el('span', { class: 'what' }, document.createTextNode(`${label(a)}  ·  ${label(b)}`), el('br'),
        el('small', { textContent: `${a.sources.join(', ')}  and  ${b.sources.join(', ')}` }), el('br'), result),
      check, same, diff);
    row.dataset.row = '';
    return row;
  }));
}

$('live-add').addEventListener('click', () => openSetup('live'));
$('live-refresh').addEventListener('click', async () => {
  $('live-refresh').textContent = 'Refreshing…';
  await tv.liveRefresh();
  $('live-refresh').textContent = 'Refresh channels';
  renderLiveSettings();
});
$('live-jf').addEventListener('click', async () => {
  await tv.liveUseJellyfin(!$('live-jf').classList.contains('on'));
  renderLiveSettings();
});

// ---- the setup guide: add a channel list

function liveStep(n) {
  if (n === 1) {
    suPage({
      steps: [1, 2],
      title: 'Add a live TV channel list',
      body: `<p>Live TV plays channels from an <strong>IPTV channel list</strong> (an M3U playlist), with a TV guide if the list has one. Paste the list's address, and the guide's address if it's separate.</p>
        <p><strong>FastChannels?</strong> Just its address, like <code>http://192.168.1.10:5523</code>. The app finds the playlist and the guide for you.</p>
        <p class="fine">Live TV set up on your Jellyfin servers is added automatically. If the same channel is in several places, it shows once, and plays from the first place that has it (you can change the order in Settings → Setup → TV stations).</p>`,
      actions: [
        ['Paste it from my phone', setupPhone, 'primary'],
        ['Type the address', async () => {
          const value = await askFor({ eyebrow: 'Live TV', label: 'Channel list address', address: true, hint: 'FastChannels: http:// and its address, then :5523', placeholder: 'http://', value: 'http://' });
          if (screen !== 'setup') return;
          if (value) setupSave(value);
        }],
      ],
    });
    return;
  }
  suPage({ steps: [2, 2], title: 'Channels added', body: '<p id="su-live-count">Loading your channels…</p>', actions: [
    ['Watch live TV', () => { while (screen !== 'home' && back()) { /* back out to Home */ } setView('live'); }, 'primary'],
    ['Done', finishSetup],
  ] });
  $('su-eyebrow').textContent = 'Set up Live TV · done';
  const fill = async () => {
    const st = await tv.liveState(true);
    const p = $('su-live-count');
    if (!p || !st) return;
    if (st.refreshing) { setTimeout(fill, 800); return; }
    const lists = st.sources.filter((s) => s.kind === 'list');
    const last = lists[lists.length - 1];
    p.textContent = `${st.total != null ? st.total : st.channels.length} channels ready${last ? `, from ${last.name}${last.guide ? ', with a guide' : ''}` : ''}${st.sources.length > 1 ? ' and your other sources' : ''}.`;
  };
  setTimeout(fill, 400);
}

// ---- iptv-org: the first-time offer on the Live tab, and the picker

let iptvMetaCache = null;
async function iptvMeta() {
  if (iptvMetaCache) return iptvMetaCache;
  const r = await tv.iptvMeta();
  if (r && r.ok) iptvMetaCache = r.ok;
  return iptvMetaCache;
}

// Once: "Start with live channels from <your country>?" (from the time zone, or the system language).
function renderOffer(st) {
  const show = !st.iptvOrg.asked && Boolean(st.iptvOrg.country);
  $('live-offer').hidden = !show;
  if (!show) return false;
  const code = st.iptvOrg.country;
  const fill = (country) => {
    const name = country ? country.name : code.toUpperCase();
    $('lo-title').textContent = `Start with live channels from ${country && country.flag ? `${country.flag} ` : ''}${name}?`;
    $('lo-text').textContent = `iptv-org, a free, community-run collection of public live streams, has channels from ${name}. Add them now? You can add other countries, languages and categories any time in Settings → Setup → TV stations.`;
    $('lo-yes').textContent = `Yes, add ${name}`;
    $('lo-yes').onclick = async () => {
      $('lo-yes').textContent = 'Adding…';
      const next = await tv.iptvSet('country', code, true, name);
      toast(`Added ${name} from iptv-org. Loading the channels…`, 5000);
      renderLive(next, { focus: true });
    };
  };
  fill(null);
  iptvMeta().then((m) => { if (m) fill(m.countries.find((c) => c.code === code)); });
  return true;
}

$('lo-pick').addEventListener('click', () => openIptvPicker('countries'));
$('lo-no').addEventListener('click', async () => {
  renderLive(await tv.iptvAsked(), { focus: true });
  toast('OK. iptv-org is in Settings → Setup → TV stations whenever you want it.', 5000);
});

const iptv = { tab: 'countries' };

async function openIptvPicker(tab = 'countries') {
  if (screen !== 'iptv') go('iptv');
  iptv.tab = tab;
  for (const b of $('iptv-tabs').children) b.classList.toggle('chosen', b.dataset.tab === tab);
  $('iptv-grid').replaceChildren(el('p', { class: 'fine', textContent: 'Loading iptv-org’s lists…' }));
  iptvMetaCache = null; // fresh ticks
  const m = await iptvMeta();
  if (screen !== 'iptv') return;
  if (!m) { $('iptv-grid').replaceChildren(el('p', { class: 'fine', textContent: 'Couldn’t reach iptv-org. Check your internet connection and try again.' })); return; }
  let list = m[tab];
  if (tab === 'countries' && m.country) {
    // Where you are, first.
    const here = list.find((c) => c.code === m.country);
    if (here) list = [here, ...list.filter((c) => c !== here)];
  }
  const type = { countries: 'country', languages: 'language', categories: 'category' }[tab];
  $('iptv-grid').replaceChildren(...list.map((x) => {
    const tick = el('span', { class: 'tick', textContent: x.on ? '✓' : '' });
    const b = el('button', { class: `pill${x.on ? ' on' : ''}`, nav: true },
      ...(x.flag ? [el('span', { class: 'flag', textContent: x.flag })] : []),
      el('span', { textContent: x.name + (tab === 'countries' && x.code === m.country ? ' (here)' : '') }), tick);
    b.addEventListener('click', async () => {
      x.on = !x.on;
      b.classList.toggle('on', x.on);
      tick.textContent = x.on ? '✓' : '';
      await tv.iptvSet(type, x.code, x.on, x.name);
      toast(x.on ? `Added ${x.name}. Loading its channels…` : `Removed ${x.name}.`, 3000);
    });
    return b;
  }));
  $('iptv-grid').querySelector('.pill')?.focus();
}

for (const b of $('iptv-tabs').children) b.addEventListener('click', () => openIptvPicker(b.dataset.tab));
$('iptv-open').addEventListener('click', () => openIptvPicker('countries'));
$('live-hide').addEventListener('click', async () => {
  await tv.liveHideBroken(!$('live-hide').classList.contains('on'));
  renderLiveSettings();
});

// ------------------------------------------------------------ Settings tabs (L1 / R1)
//
// The settings page is one long list of sections in the HTML; here it's split into tabs.

// Each tab's menu down the left, in order: { group } is a section as written in home.html (by
// its name), { name, groups } several sections shown as one (each under a small heading of its
// own), and { label } a heading in the menu over the items after it.
const SETTINGS_TABS = [
  { id: 'find', name: 'Search', items: [{ group: 'Find a setting' }] },
  { id: 'setup', name: 'Setup', items: [
    { group: 'Updates' },
    { group: 'Setup wizard' },
    { name: 'Search', groups: ['Search', 'More free services'] },
    { group: 'Your services' },
    { label: 'Tracking' },
    { group: 'Trakt' },
    { group: 'Scrobbling' },
    { name: 'Music recommendations', groups: ['Recommendations'] },
    { label: 'Servers' },
    { name: 'Home servers', groups: ['Jellyfin', 'Plex', 'Subsonic servers', 'Folders'] },
    { name: 'TV stations', groups: ['Channel sources', 'Options', 'iptv-org'] },
    { group: 'Possible duplicates' },
    { name: 'Radio stations', groups: ['Radio'] },
    { label: 'Extras' },
    { group: 'Apps' },
    { group: 'Steam' },
    { group: 'Parental controls' },
  ] },
  { id: 'look', name: 'Interface', items: [
    { group: 'Screen' }, { group: 'Layout' }, { group: 'Mood' }, { group: 'Saved themes' },
    { label: 'Advanced theming' },
    ...['Your theme', 'Colours', 'Highlight colour', 'Heading font', 'Text font', 'Sounds', 'Instrument', 'Sound effects', 'Background', 'Effects', 'Make your own'].map((group) => ({ group })),
  ] },
  { id: 'playback', name: 'Playback', items: [
    { label: 'Video' },
    { group: 'Playing' }, { group: 'Skipping' }, { group: 'Still watching?' }, { group: 'Default display' },
    { label: 'Music' },
    { group: 'Pictures' }, { group: 'Music services' }, { group: 'Artist pages' },
  ] },
  { id: 'apps', name: 'Apps', items: [{ label: 'YouTube' }, { group: 'Where it opens' }, { group: 'Extras' }, { group: 'SponsorBlock' }] },
  { id: 'controller', name: 'Controller', items: [{ group: 'Controller' }, { group: 'Your controllers' }, { group: 'On-screen keyboard' }, { group: 'Buttons' }, { group: 'Buttons in mpv' }] },
  { id: 'advanced', name: 'Advanced', items: [
    { label: 'Steam\'s Game Mode' },
    { group: 'Staying awake' }, { group: 'Dimming fixes' }, { group: 'Sharper websites' },
    { label: 'Developer' },
    { group: 'Debug logging' }, { group: 'Get the log' }, { group: 'Test as a new user' },
  ] },
];
// Tabs from before Settings was rearranged (older code and saved places still name them).
const OLD_SETTINGS_TABS = { general: 'setup', jellyfin: 'setup', live: 'setup', music: 'playback', youtube: 'apps', developer: 'advanced', parental: 'setup' };
// The small heading over each part of a section made of several.
const PART_NAMES = {
  Search: 'TMDB: titles, pictures and where to watch', 'More free services': 'Watchmode: the free services TMDB misses',
  'Subsonic servers': 'Navidrome and other Subsonic servers', Folders: 'Which music folders count',
  'Channel sources': 'Channel lists', Options: 'Options',
};
let settingsTab = 'setup';

// Settings: tabs along the top (L1 / R1), and in each tab a menu of its sections down the left,
// with small headings over groups of them. One section shows at a time, so nothing jumps around
// as you move; long lists of options scroll inside their own box. Built here from the sections as
// they're written in home.html: a section starts at a heading, or at anything marked
// data-group="Its name"; SETTINGS_TABS says where each one goes.
const settingsGroup = {}; // tab -> the section showing in it
(function buildSettingsTabs() {
  const box = document.querySelector('#screen-settings .settings');
  const h1 = box.querySelector('h1');
  const bar = el('nav', { class: 'tabs s-tabs' });
  bar.append(el('kbd', { class: 'tab-key' }));
  bar.lastChild.dataset.bind = 'scrollup';
  const panels = {};
  for (const t of SETTINGS_TABS) {
    const b = el('button', { class: 'tab', nav: true, textContent: t.name, onclick: () => setSettingsTab(t.id) });
    b.dataset.tab = t.id;
    bar.append(b);
    panels[t.id] = el('div', { class: 's-panel' });
    panels[t.id].dataset.tab = t.id;
  }
  const end = el('kbd', { class: 'tab-key' });
  end.dataset.bind = 'scrolldown';
  bar.append(end);
  // Every section as written, by name (its heading gives way to the section's own title).
  const found = new Map();
  let cur = null;
  for (const node of [...box.children].slice([...box.children].indexOf(h1) + 1)) {
    const starts = node.matches('h2.section-title, h3.sub-title') || node.hasAttribute('data-group');
    if (starts || !cur) {
      cur = { name: node.dataset.group || node.textContent.trim(), nodes: [] };
      found.set(cur.name, cur);
      if (node.matches('h2, h3')) node.remove(); else cur.nodes.push(node);
    } else cur.nodes.push(node);
  }
  const used = new Set();
  const makeGroup = (name, parts) => {
    const g = el('section', { class: 's-group' });
    g.dataset.name = name;
    g.dataset.zone = '';
    g.append(el('h2', { class: 'group-title', textContent: name }));
    for (const pname of parts) {
      const part = found.get(pname);
      if (!part) { console.warn('[settings] no section called', pname); continue; }
      used.add(pname);
      const nodes = [...part.nodes];
      if (parts.length > 1) {
        // Its own little description gives way to the part's heading.
        if (nodes[0] && nodes[0].matches('p.sub-label')) nodes.shift().remove();
        g.append(el('h3', { class: 'part-title', textContent: PART_NAMES[pname] || pname }));
      }
      g.append(...nodes);
    }
    return g;
  };
  const railItem = (g) => {
    const b = el('button', { class: 'rail-item', nav: true, textContent: g.dataset.name, onclick: () => focusGroupContent(g) });
    b.dataset.group = g.dataset.name;
    b.addEventListener('focus', () => showSettingsGroup(g));
    return b;
  };
  for (const t of SETTINGS_TABS) {
    const rail = el('nav', { class: 's-rail' });
    rail.dataset.zone = 'column'; // up and down stay in the menu; right goes into the section
    const real = [];
    for (const it of t.items) {
      if (it.label) { rail.append(el('p', { class: 'rail-label', textContent: it.label })); continue; }
      const g = makeGroup(it.name || it.group, it.groups || [it.group]);
      if (g.children.length < 2) continue; // (nothing in it)
      real.push(g);
      rail.append(railItem(g));
    }
    panels[t.id].append(rail, el('div', { class: 's-groups' }, ...real));
    // A tab with only one section has no menu beside it: up from the top goes to the tabs.
    const single = real.length < 2;
    panels[t.id].classList.toggle('single', single);
    if (single) for (const g of real) delete g.dataset.zone;
    if (real[0]) showSettingsGroup(real[0], { quiet: true });
  }
  // Anything not placed above (shouldn't happen) still shows, at the end of Setup.
  for (const [name, part] of found) {
    if (used.has(name) || !part.nodes.length) continue;
    console.warn('[settings] section not placed:', name);
    const g = makeGroup(name, [name]);
    panels.setup.querySelector('.s-groups').append(g);
    panels.setup.querySelector('.s-rail').append(railItem(g));
  }
  h1.after(bar, ...Object.values(panels));
  if (window.tvButtons) tv.bindings().then(window.tvButtons.label);
})();

// ------------------------------------------------------------ Settings → Search: find a setting
// Every option in Settings (and every section), found by what it's called, where it is, or the
// words around it. Picking a result goes straight to it, highlighted.
const settingsFind = { query: '' };
const findWords = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) || [];
const ownText = (b) => (b.querySelector(':scope > span:not(.switch):not(.sf-glass)') || b).textContent.replace(/\s+/g, ' ').trim();
// The heading just before something (a segmented row's "Play with", say).
function headingBefore(node) {
  for (let n = node.previousElementSibling; n; n = n.previousElementSibling) {
    if (n.matches('.sub-label, .part-title, .group-title')) return n.textContent.trim();
    if (n.matches('[data-nav], .segmented, .actions')) return '';
  }
  return '';
}
// The explanation right after something (its small print).
function wordsAfter(node) {
  const n = node.nextElementSibling;
  return n && n.matches('p.fine, p.lede') ? n.textContent : '';
}
function settingsIndex() {
  const out = [];
  for (const g of document.querySelectorAll('#screen-settings .s-group')) {
    const tab = g.closest('.s-panel').dataset.tab;
    if (tab === 'find') continue;
    const tabName = (SETTINGS_TABS.find((t) => t.id === tab) || {}).name || '';
    const where = `${tabName} → ${g.dataset.name}`;
    out.push({ label: g.dataset.name, where: tabName, tab, group: g, target: null, about: g.querySelector('.sub-label, .lede')?.textContent || '' });
    for (const b of g.querySelectorAll('[data-nav]')) {
      if (b.closest('.wiz-nav')) continue;
      const off = b.closest('[hidden]'); // (hidden within its section: not there now)
      if (off && g.contains(off)) continue;
      let label = ownText(b);
      if (!label) continue;
      const row = b.closest('.segmented');
      if (row) { const head = headingBefore(row); if (head) label = `${head}: ${label}`; }
      const at = b.closest('.actions') || row || b;
      out.push({ label, where, tab, group: g, target: b, about: wordsAfter(at) });
    }
  }
  return out;
}
function findSettings(query) {
  const want = findWords(query);
  if (!want.length) return [];
  const has = (words, w) => words.some((x) => x.startsWith(w));
  const seen = new Set();
  const hits = [];
  for (const it of settingsIndex()) {
    const name = findWords(it.label); const where = findWords(it.where); const about = findWords(it.about);
    let score = 0;
    for (const w of want) {
      if (has(name, w)) score += 3; else if (has(where, w)) score += 2; else if (has(about, w)) score += 1; else { score = -1; break; }
    }
    if (score < 0) continue;
    const key = `${it.label}|${it.where}`;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push({ ...it, score: score + (it.target ? 0 : 0.5) }); // (a whole section first, when it fits as well)
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 40);
}
function renderSettingsFind() {
  const q = settingsFind.query;
  $('sf-text').textContent = q || 'Search Settings';
  $('sf-type').classList.toggle('empty', !q);
  const hits = findSettings(q);
  $('sf-note').textContent = !q ? 'A opens the keyboard (or scan its code to type on your phone). With a keyboard plugged in, just type.'
    : hits.length ? `${hits.length === 40 ? 'The first 40' : hits.length} found. A goes there.` : 'Nothing in Settings matches that. Try another word.';
  $('sf-results').replaceChildren(...hits.map((h) => el('button', { class: 'pill sf-result', nav: true, onclick: () => goToSetting(h) },
    el('b', { textContent: h.label }), el('small', { textContent: h.target ? h.where : `${h.where} · a whole section` }))));
}
function goToSetting(h) {
  setSettingsTab(h.tab, { focus: false });
  showSettingsGroup(h.group);
  const t = h.target && h.target.isConnected ? h.target : null;
  if (!t) return focusGroupContent(h.group);
  t.focus();
  t.scrollIntoView({ block: 'center' });
  t.classList.add('sf-found');
  setTimeout(() => t.classList.remove('sf-found'), 1600);
}
$('sf-type').addEventListener('click', async () => {
  const q = await askFor({ eyebrow: 'Settings', label: 'Find a setting', placeholder: 'e.g. subtitles, trailers, Plex', value: settingsFind.query });
  if (q === null || q === undefined) return;
  settingsFind.query = String(q).trim();
  renderSettingsFind();
  ($('sf-results').querySelector('[data-nav]') || $('sf-type')).focus();
});
// A plugged-in keyboard types straight in while you're on the Search tab.
document.addEventListener('keydown', (e) => {
  if (screen !== 'settings' || settingsTab !== 'find' || e.ctrlKey || e.altKey || e.metaKey) return;
  if ((e.key === 'Backspace' && settingsFind.query) || e.key === 'Delete') { e.preventDefault(); settingsFind.query = settingsFind.query.slice(0, -1); }
  else if (e.key.length === 1 && /[\p{L}\p{N} '-]/u.test(e.key)) { e.preventDefault(); settingsFind.query = (settingsFind.query + e.key).replace(/^\s+/, '').slice(0, 60); }
  else return;
  renderSettingsFind();
  if (!document.activeElement || !document.activeElement.closest('#screen-settings .s-panel[data-tab="find"]')) $('sf-type').focus();
});

// ------------------------------------------------------------ the setup wizard
// A walk through Settings one section at a time, in an order that makes sense (search, your
// servers, then live TV, which can come from them...), each with a box of plain instructions at
// the top and Back / Next at the bottom. The sections are the real ones, so whatever's set here
// is where it'll be found later (each step says where).
const WIZARD = [
  { tab: 'setup', group: 'Search', title: 'Search', why: 'Search, the posters and pictures, and where each title is streaming all come from TMDB, the free movie database. It needs a free key, once.',
    how: ['On your phone or a computer, sign in at <b>themoviedb.org</b> (or make a free account).', 'Open <b>Settings → API</b> there and ask for a developer key: it\'s free, and "personal use" is fine.', 'Copy the long <b>API Read Access Token</b>.', 'Here, choose <b>Paste it from my phone</b> and scan the code with your phone\'s camera. Paste the token on the page that opens and tap Save.'],
    extra: 'Optional, further down: a free Watchmode key fills in Tubi, Pluto TV and other free services TMDB often misses.' },
  { tab: 'setup', group: 'Your services', title: 'Your streaming services', why: 'Which services do you pay for and sign in to? Genre lists then show only what you can actually watch. Free services like Tubi and Pluto TV always count.',
    how: ['Switch off each service you don\'t have; leave on the ones you do.', 'You can still see everything: a genre\'s list has <b>Only what\'s on your services</b> at the top to switch it off.'] },
  { tab: 'setup', group: 'Home servers', title: 'Your servers', why: 'Films, shows or music on a server of your own? Add it, and what you have shows on Home (Jump back in, new films and series, the Library) and plays in mpv.',
    how: ['<b>Jellyfin:</b> choose Add a server, then type its address (like http://mediaserver:8096), your Jellyfin user name and password. Your phone can type them: scan the code on the typing screen.', '<b>Plex:</b> choose Sign in to Plex, then on your phone go to plex.tv/link and enter the code shown. Your servers, and ones shared with you, are found by themselves.', '<b>Navidrome</b>, or another Subsonic music server: Add a server, then its address, user name and password.'],
    extra: 'No server? Choose Next.' },
  { tab: 'setup', group: 'TV stations', title: 'Live TV', why: 'Live channels come from channel lists (free ones like iptv-org) and from Live TV on your Jellyfin server. That\'s why this comes after your servers.',
    how: ['Your Jellyfin server has Live TV? Switch on <b>Use Live TV from my Jellyfin servers</b>.', 'For free channels from around the world, choose <b>Choose iptv-org channels</b> and pick countries, languages or categories.', 'Have the address of a channel list (an M3U playlist)? Choose <b>Add a channel list</b>.'] },
  { tab: 'setup', group: 'Radio stations', title: 'Radio', why: 'Thousands of stations from Radio Browser and SomaFM are on the Music side already, with nothing to set up.',
    how: ['To add a station of your own, choose <b>Add a station</b> and paste its stream address, or an M3U or PLS playlist.', 'Switch SomaFM\'s channels off if you don\'t want them.'] },
  { tab: 'setup', group: 'Trakt', title: 'Keeping track of what you watch', why: 'Trakt remembers what you watch, wherever you watch it, and suggests more. Optional and free.',
    how: ['Choose <b>Set up Trakt</b> and follow its steps: you make a small app on Trakt\'s site (it gives you a Client ID), then sign in with a code on your phone.', 'Then switch on <b>Tell Trakt what I watch in mpv</b>, unless your Jellyfin server already tells Trakt (its Trakt plugin).'] },
  { tab: 'setup', group: 'Scrobbling', title: 'Keeping track of what you play', why: 'Songs you play from your servers can go on your ListenBrainz profile (free and open), or Last.fm.',
    how: ['On listenbrainz.org, open <b>Settings</b> (under your name) and copy your <b>User token</b>.', 'Choose <b>Connect ListenBrainz</b> and paste it on your phone, with the code that shows.', 'Already have a Last.fm key? Sign in to Last.fm further down.'] },
  { tab: 'setup', group: 'Music recommendations', title: 'Music made for you', why: 'ListenBrainz makes playlists from what you listen to. They show on the Music side as Made for you.',
    how: ['Choose <b>Add your ListenBrainz name</b> and type your user name.', 'Related artists on an artist\'s page work with no setup.'] },
  { tab: 'look', group: 'Mood', title: 'Pick a mood', why: 'A mood is a ready-made look: colours, fonts, sounds, and touches like falling snow or a moving background.',
    how: ['Move through the moods: the picture on the right shows each one as you go.', 'Press A on the one you like.'],
    where: 'To change any part of it later (colours, fonts, sounds, effects): Settings → Interface → Advanced theming.' },
  { tab: 'look', group: 'Layout', title: 'Pick a layout', why: 'How Home is arranged, and how you move around it: Netflix-like rows, big posters, a grid, or the PS5 and PS3 styles.',
    how: ['Press A on a layout to switch to it. Try a few: nothing is lost.'] },
  { tab: 'setup', group: 'Apps', title: 'Apps that help', why: 'SOFA King works best with a few free apps installed alongside it.',
    how: ['<b>mpv</b> plays films, shows, live TV and music from your servers. Strongly recommended: install it from your app store or your distribution\'s packages (every one has it).', '<b>VacuumTube</b> is YouTube for TV in an app of its own. Without it, YouTube for TV opens here.', '<b>Jellyfin Desktop</b> is another way to play from Jellyfin.', 'Installed something just now? Choose <b>Check again</b>.'] },
  { tab: 'setup', group: 'Steam', title: 'Add it to Steam', why: 'Start SOFA King from your Steam library, and from Steam\'s Game Mode on a TV or a Steam Deck.',
    how: ['Choose <b>Add to Steam</b>. If Steam is open it closes for a moment and starts again, with SOFA King in your library and its pictures.', 'Not using Steam? Choose Next.'] },
  { tab: 'setup', group: 'Setup wizard', title: 'All set', done: true, why: 'That\'s everything. Any of it can be changed whenever you like.',
    how: ['<b>Setup</b> (in Settings) has all of these steps, and this wizard to run again.', '<b>Interface</b> has the mood, layout and screen; <b>Playback</b> how films and music play; <b>Controller</b> your buttons.', 'Can\'t find something? The <b>Search</b> tab, first in Settings, finds any setting by name.'] },
];
const wizard = { on: false, step: 0 };
const wizardGroup = (s) => [...document.querySelectorAll(`#screen-settings .s-panel[data-tab="${s.tab}"] .s-group`)].find((g) => g.dataset.name === s.group);
function clearWizard() {
  for (const n of document.querySelectorAll('#screen-settings .wiz-intro, #screen-settings .wiz-nav')) n.remove();
  for (const n of document.querySelectorAll('#screen-settings [data-wiz-hidden]')) { n.hidden = false; delete n.dataset.wizHidden; }
}
async function startWizard() {
  if (screen !== 'settings') await openSettings({ tab: 'setup' });
  if (screen !== 'settings') return; // (the PIN wasn't given)
  wizard.on = true;
  wizardStep(0);
}
function leaveWizard(home) {
  wizard.on = false;
  clearWizard();
  if (home) { while (screen !== 'home' && back()) { /* out to Home */ } loadRows(); }
}
function wizardStep(i) {
  wizard.step = Math.max(0, Math.min(WIZARD.length - 1, i));
  const s = WIZARD[wizard.step];
  const g = wizardGroup(s);
  if (!g) return leaveWizard(false);
  clearWizard();
  const tabName = (SETTINGS_TABS.find((t) => t.id === s.tab) || {}).name;
  const steps = WIZARD.filter((x) => !x.done).length;
  const intro = el('div', { class: 'wiz-intro' });
  intro.append(
    el('p', { class: 'eyebrow', textContent: s.done ? 'Setup wizard · Done' : `Setup wizard · Step ${wizard.step + 1} of ${steps}` }),
    el('h3', { textContent: s.title }),
    el('p', { textContent: s.why }),
  );
  const ol = el('ol');
  for (const line of s.how) { const li = el('li'); li.innerHTML = line; ol.append(li); } // (our own text above, not anything from outside)
  intro.append(ol);
  if (s.extra) intro.append(el('p', { class: 'fine', textContent: s.extra }));
  if (!s.done) intro.append(el('p', { class: 'wiz-where', textContent: `${s.where ? `${s.where} ` : ''}This step is also in Settings → ${tabName} → ${s.group}.` }));
  const nav = el('div', { class: 'wiz-nav actions' });
  if (wizard.step > 0) nav.append(el('button', { class: 'pill', nav: true, textContent: '◀ Back', onclick: () => wizardStep(wizard.step - 1) }));
  const next = s.done
    ? el('button', { class: 'pill primary', nav: true, textContent: 'Go to Home', onclick: () => leaveWizard(true) })
    : el('button', { class: 'pill primary', nav: true, textContent: wizard.step === steps - 1 ? 'Finish ▶' : `Next: ${WIZARD[wizard.step + 1].title} ▶`, onclick: () => wizardStep(wizard.step + 1) });
  next.id = 'wiz-next';
  nav.append(next);
  if (!s.done) nav.append(el('button', { class: 'pill quiet', nav: true, textContent: 'Leave the wizard', onclick: () => leaveWizard(false) }));
  g.querySelector('.group-title').after(intro);
  // (The last step stands alone: the wizard's own section, without its Start button.)
  if (s.done) for (const n of [...g.children]) if (n !== intro && !n.matches('.group-title') && !n.hidden) { n.hidden = true; n.dataset.wizHidden = ''; }
  g.append(nav);
  setSettingsTab(s.tab, { focus: false });
  showSettingsGroup(g);
  g.scrollTop = 0;
  // Straight to the step's first option (or Next, when there's nothing else to do here).
  const first = [...g.querySelectorAll('[data-nav]')].find((x) => x.offsetParent && !x.disabled && !x.closest('.wiz-nav'));
  // (The instructions stay in view: only scrolled away if that option would be out of sight.)
  const target = s.done ? next : first || next;
  target.focus({ preventScroll: true });
  const keepIntro = () => {
    if (!g.contains(document.activeElement)) return;
    const was = g.scrollTop;
    g.scrollTop = 0;
    if (document.activeElement.getBoundingClientRect().bottom > g.getBoundingClientRect().bottom) g.scrollTop = was;
  };
  keepIntro();
  if (target.getBoundingClientRect().bottom > g.getBoundingClientRect().bottom) target.scrollIntoView({ block: 'nearest' });
  setTimeout(keepIntro, 350); // (pickers that scroll their chosen one into view, a moment after)
  if (s.done) wizard.on = false;
}
$('wiz-start').addEventListener('click', startWizard);

// Show one section of a tab (its menu item marked), at its top.
function showSettingsGroup(g, { quiet = false } = {}) {
  const panel = g.closest('.s-panel');
  for (const x of panel.querySelectorAll('.s-group')) x.classList.toggle('on', x === g);
  for (const b of panel.querySelectorAll('.rail-item')) b.classList.toggle('chosen', b.dataset.group === g.dataset.name);
  if (settingsGroup[panel.dataset.tab] !== g.dataset.name) g.scrollTop = 0;
  settingsGroup[panel.dataset.tab] = g.dataset.name;
  if (!quiet) rememberSettingsPlace();
  if (typeof updatePreview === 'function') updatePreview();
}
// Into a section's options: where you were in it last, or its first option.
function focusGroupContent(g) {
  const last = g.lastFocus && g.lastFocus.isConnected && g.lastFocus.offsetParent ? g.lastFocus : null;
  const first = last || [...g.querySelectorAll('[data-nav]')].find((x) => x.offsetParent && !x.disabled);
  if (first) first.focus();
}
const currentGroup = () => document.querySelector(`#screen-settings .s-panel[data-tab="${settingsTab}"] .s-group.on`);

// Anything in Settings that's focused from code (after saving a key, say) opens its tab and
// section first, so it can be seen.
const realFocus = HTMLElement.prototype.focus;
HTMLElement.prototype.focus = function focusShowingSettings(opts) {
  const g = this.closest && this.closest('#screen-settings .s-group');
  if (g) {
    const panel = g.closest('.s-panel');
    if (panel.hidden) setSettingsTab(panel.dataset.tab, { focus: false });
    if (!g.classList.contains('on')) showSettingsGroup(g);
  }
  return realFocus.call(this, opts);
};

document.addEventListener('focusin', (e) => {
  if (screen !== 'settings') return;
  const t = e.target;
  // Coming into the menu from elsewhere lands on the section you're in.
  const item = t.closest && t.closest('.s-rail .rail-item');
  if (item && !item.classList.contains('chosen') && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.s-rail'))) {
    const chosen = item.closest('.s-rail').querySelector('.chosen');
    if (chosen) { chosen.focus(); return; }
  }
  const g = t.closest && t.closest('.s-group');
  if (g) g.lastFocus = t;
  rememberSettingsPlace();
});

// In the menu, Right goes into the section; in a section, Left from its left edge goes back to the menu.
document.addEventListener('keydown', (e) => {
  if (screen !== 'settings') return;
  const a = document.activeElement;
  if (e.key === 'ArrowRight' && a && a.matches('.s-rail .rail-item')) {
    e.preventDefault(); e.stopImmediatePropagation();
    const g = currentGroup();
    if (g) focusGroupContent(g);
    if (window.tvSound) window.tvSound('move');
  }
}, true);

// Where you were in Settings (tab, section, option), so it opens there next time.
function placeKey(node) {
  if (!node || node === document.body) return null;
  if (node.id) return `#${CSS.escape(node.id)}`;
  for (const k of ['layout', 'theme', 'slot', 'colors', 'accent', 'font', 'sound', 'instrument', 'soundFx', 'background', 'effect', 'group']) {
    if (node.dataset && k in node.dataset) {
      const scope = node.closest('[id]');
      const attr = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`); // soundFx -> sound-fx
      return `${scope ? `#${CSS.escape(scope.id)} ` : ''}[data-${attr}="${CSS.escape(node.dataset[k])}"]`;
    }
  }
  return null;
}
function rememberSettingsPlace() {
  if (screen !== 'settings') return;
  settings.place = { tab: settingsTab, groups: { ...settingsGroup }, focus: placeKey(document.activeElement) };
  try { localStorage.setItem('settingsPlace', JSON.stringify(settings.place)); } catch { /* fine */ }
}
function restoreSettingsPlace() {
  let p = settings.place;
  if (!p) { try { p = JSON.parse(localStorage.getItem('settingsPlace') || 'null'); } catch { p = null; } }
  if (!p || !p.tab) return false;
  setSettingsTab(p.tab, { focus: false });
  for (const [tab, name] of Object.entries(p.groups || {})) {
    const g = [...document.querySelectorAll(`#screen-settings .s-panel[data-tab="${tab}"] .s-group`)].find((x) => x.dataset.name === name);
    if (g) showSettingsGroup(g, { quiet: true });
  }
  let target = null;
  try { target = p.focus && document.querySelector(`#screen-settings ${p.focus}`); } catch { target = null; }
  if (target && target.closest('.s-panel') && !target.closest('.s-panel').hidden) {
    target.focus();
    if (target.offsetParent) return true;
  }
  focusSettingsTab();
  return true;
}

// A section with nothing to show right now (no possible duplicates, say) leaves the menu.
function refreshRail() {
  for (const g of document.querySelectorAll('#screen-settings .s-group')) {
    const empty = [...g.children].every((c) => c.classList.contains('group-title') || c.hidden);
    const item = [...g.closest('.s-panel').querySelectorAll('.rail-item')].find((b) => b.dataset.group === g.dataset.name);
    if (item) item.hidden = empty;
  }
}
setInterval(() => { if (screen === 'settings') refreshRail(); }, 1000);

function setSettingsTab(id, { focus = true } = {}) {
  refreshRail();
  id = OLD_SETTINGS_TABS[id] || id;
  settingsTab = SETTINGS_TABS.some((t) => t.id === id) ? id : 'setup';
  for (const p of document.querySelectorAll('#screen-settings .s-panel')) p.hidden = p.dataset.tab !== settingsTab;
  for (const b of document.querySelectorAll('#screen-settings .s-tabs .tab')) b.classList.toggle('chosen', b.dataset.tab === settingsTab);
  document.querySelector('#screen-settings').classList.toggle('with-preview', settingsTab === 'look');
  if (typeof updatePreview === 'function') updatePreview();
  if (focus) focusSettingsTab();
}

// A tab opens on its section menu (or straight into the section when there's only one).
function focusSettingsTab() {
  const panel = document.querySelector(`#screen-settings .s-panel[data-tab="${settingsTab}"]`);
  const g = panel.querySelector('.s-group.on');
  if (panel.classList.contains('single') && g) return focusGroupContent(g);
  const item = panel.querySelector('.rail-item.chosen') || panel.querySelector('.rail-item');
  (item || document.querySelector('#screen-settings .s-tabs .chosen')).focus();
}

function stepSettingsTab(dir) {
  const i = SETTINGS_TABS.findIndex((t) => t.id === settingsTab);
  const next = SETTINGS_TABS[i + dir];
  if (!next) { if (window.tvSound) window.tvSound('edge'); return; }
  if (window.tvSound) window.tvSound('move');
  setSettingsTab(next.id);
}

// Moving up into a row of tabs lands on the tab you're on, not whichever is nearest.
document.addEventListener('focusin', (e) => {
  const tab = e.target.closest && e.target.closest('.tabs .tab');
  if (!tab || tab.classList.contains('chosen')) return;
  const bar = tab.closest('.tabs');
  if (e.relatedTarget && bar.contains(e.relatedTarget)) return; // moving along the tabs
  // Coming from the side (the search or Settings buttons in the same top bar): the nearest tab.
  const from = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.top, .s-tabs');
  if (from && from === tab.closest('.top, .s-tabs')) return;
  bar.querySelector('.tab.chosen')?.focus();
});

// What a picture check found, in words.
function checkText(r, a, b) {
  if (!r) return 'Couldn’t check.';
  if (r.error === 'no-mpv') return 'Checking needs mpv (see Settings → Setup → Apps).';
  if (r.error) return 'Couldn’t check: one of them has gone.';
  const v = r.ok;
  const sharp = (v.heights || []).some(Boolean) && v.heights[0] !== v.heights[1]
    ? ` (${a.name} ${v.heights[0] ? `${v.heights[0]}p` : '?'}, ${b.name} ${v.heights[1] ? `${v.heights[1]}p` : '?'})` : '';
  if (v.verdict === 'same') return `Same picture at ${v.matched} of ${v.of} moments: the same channel${sharp}.`;
  if (v.verdict === 'different') return `No matching pictures in ${v.of} moments: different channels${sharp}.`;
  return v.reason || `Only ${v.matched} of ${v.of} moments matched: can’t tell.`;
}

// Check all: one pair after another, merging the same ones and separating the different ones.
$('live-dupes-all').addEventListener('click', async () => {
  const btn = $('live-dupes-all');
  const log = $('live-dupes-log');
  const st = await tv.liveState(true);
  const pairs = st.possible.slice();
  if (!pairs.length) return;
  btn.disabled = true;
  log.replaceChildren();
  for (let i = 0; i < pairs.length; i++) {
    const { a, b } = pairs[i];
    btn.textContent = `Checking ${i + 1} of ${pairs.length}…`;
    const r = await tv.liveCheckPair(a.id, b.id);
    let done = '';
    if (r && r.ok && r.ok.verdict === 'same') { await tv.livePair(a.id, b.id, true); done = ' Merged.'; }
    else if (r && r.ok && r.ok.verdict === 'different') { await tv.livePair(a.id, b.id, false); done = ' Kept apart.'; }
    log.append(el('p', { class: 'dupe-result', textContent: `${a.name}: ${checkText(r, a, b)}${done}` }));
    await renderLiveSettings();
  }
  btn.disabled = false;
  btn.textContent = 'Check all';
});

$('live-quality').addEventListener('click', async () => {
  await tv.livePreferQuality(!$('live-quality').classList.contains('on'));
  renderLiveSettings();
});

$('apps-again').addEventListener('click', async () => {
  $('apps-again').textContent = 'Checking…';
  await refreshApps(true);
  $('apps-again').textContent = 'Check again';
  toast(`VacuumTube: ${appsState.vacuumtube ? 'installed' : 'not installed'} · mpv: ${appsState.mpv ? 'installed' : 'not installed'} · Jellyfin Desktop: ${appsState.jellyfin ? 'installed' : 'not installed'}`, 5000);
});

$('apps-vt-path').addEventListener('click', async () => {
  const p = await askFor({ label: 'Where is VacuumTube?', eyebrow: 'VacuumTube', address: true, hint: 'The full path of the program, like /opt/VacuumTube/vacuumtube. Leave empty to find it by itself again.', placeholder: '/opt/VacuumTube/vacuumtube' });
  if (screen !== 'settings') back();
  if (p == null) return;
  const r = await tv.setAppPath('vacuumtube', p.trim());
  await refreshApps(true);
  toast(r && r.error ? `There's no program at ${p.trim()}` : appsState.vacuumtube ? `VacuumTube found: ${appsState.where.vacuumtube}` : 'VacuumTube: still not found', 5000);
  $('apps-vt-path').focus();
});

// ------------------------------------------------------------ Home rows: several smaller, or one big

// A layout's or theme's CSS applies to the real page, stopping at the preview in Settings (which
// has its own copy, for whatever's highlighted). Animations stay outside the fence (they must).
function fenceCss(css) {
  const keyframes = [];
  let rest = '';
  let i = 0;
  while (i < css.length) {
    const at = css.indexOf('@keyframes', i);
    if (at < 0) { rest += css.slice(i); break; }
    rest += css.slice(i, at);
    let depth = 0; let j = css.indexOf('{', at);
    for (; j < css.length; j++) { if (css[j] === '{') depth++; else if (css[j] === '}' && --depth === 0) break; }
    keyframes.push(css.slice(at, j + 1));
    i = j + 1;
  }
  return `${keyframes.join('\n')}\n@scope (html) to (.pv-root) {\n${rest}\n}`;
}

// The chosen layout (themes/layouts/<id>): its look comes in as CSS from the app; what's here is
// how it behaves (see BEHAVIOR in themes.js).
let layout = { id: 'netflix', behavior: { featured: true, widenSelected: true, rowKeys: 'up-down', rowScroll: 'start' } };
const B = () => layout.behavior || {};
function applyLayout(l) {
  if (!l || !l.id) return;
  for (const c of [...document.body.classList]) if (c.startsWith('layout-')) document.body.classList.remove(c);
  layout = l;
  document.body.classList.add(`layout-${l.id}`);
  // The layout's own CSS goes after the app's, so it wins wherever both set the same thing.
  $('layout-css').textContent = fenceCss(typeof l.css === 'string' ? l.css : '');
  document.body.classList.toggle('big-cards', Boolean(B().bigCards));
  for (const b of $('s-rows').querySelectorAll('[data-layout]')) b.classList.toggle('chosen', b.dataset.layout === l.id);
  if (!B().widenSelected) for (const c of document.querySelectorAll('#rows .card.wide')) unwiden(c);
  if (!B().oneRowAtATime) for (const r of document.querySelectorAll('#rows .row.active')) r.classList.remove('active');
  if (!B().sectionBar) $('xmb-bar').replaceChildren();
  layoutRows();
  // The layout may have hidden what had focus (like the search box): go somewhere you can see.
  requestAnimationFrame(() => {
    const a = document.activeElement;
    if (screen !== 'home' || view !== 'home' || (a && a !== document.body && a.offsetParent)) return;
    const first = $('rows').querySelector('.card:not(.skeleton)');
    const target = first || document.querySelector('#tabs .tab.chosen') || document.querySelector('#tabs .tab');
    if (target) { target.focus(); if (!first) skeletonFocus = target; }
  });
  if (B().featured && view === 'home' && screen === 'home') {
    const card = document.activeElement && document.activeElement.closest('#rows .card');
    if (card && card.tvItem) { heroKey = null; showHero(card.tvItem, card.closest('.row').dataset.title); }
  }
}

// Things each layout needs once the rows are drawn: wide pictures (Grid), one section at a time
// (PlayStation 5, PS3 cross bar), the section names across the top (cross bar).
function layoutRows() {
  const rows = [...$('rows').querySelectorAll('.row:not(.ghost)')];
  for (const card of $('rows').querySelectorAll('.card')) {
    if (B().widePictures) widePicture(card); else if (!card.classList.contains('wide')) posterPicture(card);
  }
  widenFronts();
  // Where each row sits among the others, for layouts that show it ("2 of 5", the rows around it).
  rows.forEach((r, i) => {
    r.dataset.pos = `${i + 1} of ${rows.length}`;
    if (rows[i - 1]) r.dataset.prev = rows[i - 1].dataset.title; else delete r.dataset.prev;
    if (rows[i + 1]) r.dataset.next = rows[i + 1].dataset.title; else delete r.dataset.next;
  });
  // moreAt: 'title': each row's More sits beside the row's name, not at the end of the row.
  for (const r of rows) {
    const end = r.querySelector('.row-end');
    const strip = r.querySelector('.row-cards');
    if (!end || !strip) continue;
    if (B().moreAt === 'title') { if (end.parentElement !== r) r.insertBefore(end, strip); }
    else if (end.parentElement !== strip) strip.append(end);
  }
  fillRows();
  requestAnimationFrame(fitRows);
  if (B().oneRowAtATime) {
    if (!rows.some((r) => r.classList.contains('active')) && rows[0]) rows[0].classList.add('active');
  }
  requestAnimationFrame(updateRowHints);
  if (B().sectionBar) {
    $('xmb-bar').replaceChildren(...rows.map((r) => el('span', { class: r.classList.contains('active') ? 'on' : '', textContent: r.dataset.title })));
  }
}

// The rows above and below what's on screen, named just outside the rows (never over a card).
function updateRowHints() {
  const up = $('row-hint-up');
  const down = $('row-hint-down');
  const rows = [...$('rows').querySelectorAll('.row:not(.ghost)')].filter((r) => !r.classList.contains('skeleton'));
  up.hidden = false; down.hidden = false;
  if (screen !== 'home' || view !== 'home' || B().sectionBar || rows.length < 2) { up.classList.remove('show'); down.classList.remove('show'); return; }
  const box = $('rows').getBoundingClientRect();
  const seen = rows.map((r) => {
    if (!r.offsetParent) return false;
    const b = r.getBoundingClientRect();
    return b.bottom > box.top + 40 && b.top < box.bottom - 40; // (mostly) in view
  });
  const focusRow = document.activeElement && document.activeElement.closest('#rows .row');
  let first = seen.indexOf(true);
  let last = seen.lastIndexOf(true);
  if (first < 0 && focusRow) first = last = rows.indexOf(focusRow);
  const above = first > 0 ? rows.slice(0, first) : [];
  const below = last >= 0 ? rows.slice(last + 1) : [];
  const label = (list, arrow) => `${arrow}  ${list[0].dataset.title}${list.length > 1 ? `  ·  ${list.length - 1} more` : ''}`;
  up.classList.toggle('show', above.length > 0);
  down.classList.toggle('show', below.length > 0);
  if (above.length) up.firstElementChild.textContent = label([...above].reverse(), '▲');
  if (below.length) down.firstElementChild.textContent = label(below, '▼');
}

// rowsPerScreen: cards are sized so exactly that many whole rows fit in the space there is: no row
// half in view, and nothing (art, the selected card's ring, names) cut off.
function fitRows() {
  const n = B().rowsPerScreen || 0;
  const rows = $('rows');
  const style = $('fit-css');
  if (!n) { style.textContent = ''; rows.style.height = ''; rows.style.flex = ''; return; }
  // (Home redrawn while another screen shows: nothing can be measured, so the cards keep their
  // sizes, and they're measured again as soon as Home is back.)
  if (!rows.offsetParent) { fitWas = ''; return; }
  // (The names of the rows above and below are put away on other screens: they need their room too.)
  $('row-hint-up').hidden = false; $('row-hint-down').hidden = false;
  rows.style.height = ''; rows.style.flex = '';
  style.textContent = '';
  // (A row with a single title has only the wide one: it's measured as a poster, then widened again.)
  const lone = [...rows.querySelectorAll('.row:not(.ghost) .card.wide:only-child')];
  for (const c of lone) c.classList.remove('wide');
  try { fitCards(n, rows, style); } finally { for (const c of lone) c.classList.add('wide'); }
}
function fitCards(n, rows, style) {
  const avail = rows.clientHeight;
  const shown = [...rows.querySelectorAll('.row:not(.ghost)')].filter((r) => r.offsetParent && r.querySelector('.card:not(.skeleton)'));
  const card = shown[0] && shown[0].querySelector('.card:not(.wide)');
  const poster = card && card.querySelector('.poster');
  if (!avail || !card || !poster || !poster.offsetWidth) return;
  const ratio = poster.offsetHeight / poster.offsetWidth;
  const rowGap = parseFloat(getComputedStyle(shown[0]).marginBottom) || 0;
  // Everything in a row that isn't the picture (title, names, room for the ring): the most of any row.
  const fixed = Math.max(...shown.map((r) => r.offsetHeight - (r.querySelector('.card:not(.wide) .poster') || poster).offsetHeight));
  const cap = parseFloat(getComputedStyle(card).width); // the layout's own size is the most
  const per = (avail - rowGap * (n - 1)) / n; // (n rows, with a gap between each, none after the last)
  // (A wide selected card keeps the same height as the others: 16:9 at the same height as 2:3.)
  const size = (w) => { style.textContent = `#rows .row-cards .card:not(.wide)${B().moreAt === 'title' ? '' : ', #rows .row-end'} { width: ${w.toFixed(1)}px; }
#rows .row-cards .card.wide { width: ${(w * ratio * 16 / 9).toFixed(1)}px; }`; };
  const tallest = () => Math.max(...shown.map((r) => r.offsetHeight));
  let w = Math.max(70, Math.min(cap, (per - fixed) / ratio));
  size(w);
  // Narrower cards can wrap a name onto another line: measure again, and shrink a little more if so.
  for (let i = 0; i < 3 && tallest() > per && w > 70; i++) {
    w = Math.max(70, w - (tallest() - per) / ratio - 1);
    size(w);
  }
  // Every row the same height, and the rows area exactly that many rows tall.
  const rowH = tallest();
  style.textContent += `\n#rows .row { min-height: ${rowH}px; box-sizing: border-box; }`;
  rows.style.flex = 'none';
  rows.style.height = `${Math.ceil(Math.min(avail, (rowH + rowGap) * n - rowGap))}px`;
  rows.scrollTop = 0;
}
// Fit again when the room changes: the window, or the big panel above the rows (its text arrives later).
let fitWas = '';
const refit = new ResizeObserver(() => {
  if (!B().rowsPerScreen || screen !== 'home' || view !== 'home') return;
  const now = `${$('view-home').clientHeight}|${$('hero').offsetHeight}`;
  if (now === fitWas) return;
  fitWas = now;
  requestAnimationFrame(() => { fitRows(); updateRowHints(); });
});
refit.observe($('view-home'));
refit.observe($('hero'));

// Rows loop: right from the last stop (More) goes back to the first title, left from the first
// title to More. Moving through a grid wraps line by line. A list going down (the cross bar) loops
// the same way with up and down.
document.addEventListener('keydown', (e) => {
  if (screen !== 'home' || view !== 'home') return;
  const vertical = B().rowKeys === 'left-right';
  const fwd = vertical ? 'ArrowDown' : 'ArrowRight';
  const back = vertical ? 'ArrowUp' : 'ArrowLeft';
  if (e.key !== fwd && e.key !== back) return;
  const a = document.activeElement;
  const strip = a && a.closest('#rows .row-cards');
  if (!strip) return;
  // carousel: the selected title stays at the front, and the row slides past it like a loop of
  // tape: the first title goes round to the end (or the last comes round to the front).
  if (B().carousel && !vertical && a.classList.contains('card')) {
    e.preventDefault(); e.stopImmediatePropagation();
    const cards = [...strip.querySelectorAll('.card:not(.ghost)')].filter((x) => !x.classList.contains('beyond'));
    if (cards.length < 2) { if (window.tvSound) window.tvSound('edge'); return; }
    treadmill(strip, cards, e.key === fwd);
    if (window.tvSound) window.tvSound('move');
    return;
  }
  const stops = [...strip.querySelectorAll('[data-nav]')].filter((x) => x.offsetParent && !x.classList.contains('beyond'));
  const i = stops.indexOf(a);
  if (i < 0) return;
  // Only at the ends of the row, or the line of a grid: otherwise the usual way.
  const r = a.getBoundingClientRect();
  const along = (x) => x.getBoundingClientRect();
  const sameLine = (x) => { const b = along(x); return vertical ? true : Math.abs(b.top - r.top) < r.height / 2; };
  const next = stops[i + (e.key === fwd ? 1 : -1)];
  if (next && (vertical || sameLine(next))) return;
  e.preventDefault(); e.stopImmediatePropagation();
  // Round to the other end of the same line (never up or down to another line of a grid).
  const line = stops.filter(sameLine);
  const target = vertical && next ? next : (e.key === fwd ? line[0] : line[line.length - 1]);
  if (!target || target === a) { if (window.tvSound) window.tvSound('edge'); return; }
  if (!next || !vertical) strip.scrollTo({ left: e.key === fwd ? 0 : strip.scrollWidth });
  target.focus();
  if (window.tvSound) window.tvSound('move');
}, true);
$('rows').addEventListener('scroll', () => requestAnimationFrame(updateRowHints), { passive: true });
window.addEventListener('resize', () => requestAnimationFrame(updateRowHints));

// fillRows: a row that wraps into a grid shows just enough titles to fill its lines exactly, with
// More as the last tile, however wide the screen is.
function fillRows() {
  const fillScreen = Boolean(B().fillScreen);
  const lines = B().fillRows || (fillScreen ? 1 : 0);
  const max = B().maxTitles || 0;
  for (const strip of $('rows').querySelectorAll('.row-cards')) {
    const cards = [...strip.querySelectorAll('.card')];
    for (const c of cards) c.classList.remove('beyond');
    strip.style.gridTemplateColumns = '';
    // maxTitles: at most this many, then More.
    if (max) { cards.forEach((c, i) => c.classList.toggle('beyond', i >= max)); continue; }
    if (!lines || !cards.length) continue;
    const gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
    const width = strip.clientWidth - parseFloat(getComputedStyle(strip).paddingLeft || 0) - parseFloat(getComputedStyle(strip).paddingRight || 0);
    const tile = cards[0].offsetWidth;
    if (!width || !tile) continue; // not on screen yet: measured again when it is
    // Columns: the grid's own (CSS grid), or as many tiles as fit across.
    const css = getComputedStyle(strip);
    const isGrid = css.display === 'grid' && css.gridTemplateColumns !== 'none';
    let cols = isGrid ? css.gridTemplateColumns.split(' ').length : Math.max(1, Math.floor((width + gap) / (tile + gap)));
    // Lines: fillScreen fits as many whole lines as the screen has room for (under the row's name).
    // On a small screen where only one line of the usual size fits, the tiles get smaller (more
    // columns) so there are always at least two lines.
    let rowsOf = lines;
    if (fillScreen) {
      const row = strip.closest('.row');
      const head = row ? row.offsetHeight - strip.offsetHeight : 0;
      const lineGap = parseFloat(css.rowGap) || 0;
      const room = $('rows').clientHeight - head - parseFloat(css.paddingTop || 0) - parseFloat(css.paddingBottom || 0);
      const cardH = cards[0].offsetHeight;
      rowsOf = Math.max(1, Math.floor((room + lineGap) / (cardH + lineGap)));
      if (rowsOf < 2 && isGrid) {
        const pic = cards[0].querySelector('.poster');
        const textH = cardH - (pic ? pic.offsetHeight : 0);
        const picH = (room - lineGap) / 2 - textH;
        const ratio = pic && pic.offsetHeight ? pic.offsetWidth / pic.offsetHeight : 16 / 9;
        const tileW = Math.max(80, picH * ratio);
        cols = Math.max(cols, Math.ceil((width + gap) / (tileW + gap)));
        strip.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
        rowsOf = 2;
      }
    }
    // Whole lines, with More as the last tile.
    const show = Math.max(1, cols * rowsOf - 1);
    cards.forEach((c, i) => c.classList.toggle('beyond', i >= show));
  }
}
const fills = () => B().fillRows || B().maxTitles || B().fillScreen;
window.addEventListener('resize', () => { if (fills()) fillRows(); });
new ResizeObserver(() => { if (fills()) fillRows(); }).observe($('rows'));
setInterval(() => { if (screen === 'home' && view === 'home') updateRowHints(); else { $('row-hint-up').hidden = true; $('row-hint-down').hidden = true; } }, 700);

// The Netflix row (carousel): the big picture at the front stays put, like a viewer, and the
// cards roll under it like a treadmill. Forward: the front title slides off to the left, and the
// next card slides into the viewer, growing and fading into its wide picture. Back: the last
// title comes in from the left and does the same, and the one that was in front shrinks back
// into the line.
const ROLL_MS = 340;
const ROLL_EASE = 'cubic-bezier(0.22, 0.7, 0.2, 1)';
function treadmill(strip, cards, forward) {
  const before = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
  const front = cards[0];
  const incoming = forward ? cards[1] : cards[cards.length - 1];
  // Pictures of the front (wide) and the incoming card (still a poster), taken before anything moves.
  const ghostOf = (card) => {
    const g = card.cloneNode(true);
    g.classList.add('ghost');
    g.removeAttribute('data-nav');
    g.tabIndex = -1;
    g.setAttribute('aria-hidden', 'true');
    return g;
  };
  const frontGhost = ghostOf(front);
  const inGhost = ghostOf(incoming);

  // The real change: the row turns by one, and the incoming card takes the focus (and the viewer).
  const end = strip.querySelector('.row-end');
  if (forward) strip.insertBefore(front, end && end.parentElement === strip ? end : null);
  else strip.insertBefore(incoming, front);
  incoming.focus({ preventScroll: true });
  strip.scrollLeft = 0;
  for (const c of strip.querySelectorAll('.ghost')) c.remove(); // an earlier press still rolling

  const box = strip.getBoundingClientRect();
  const place = (g, r) => {
    Object.assign(g.style, {
      position: 'absolute', margin: '0', left: `${r.left - box.left - strip.clientLeft + strip.scrollLeft}px`,
      top: `${r.top - box.top - strip.clientTop}px`, width: `${r.width}px`, pointerEvents: 'none', zIndex: '2',
    });
    strip.append(g);
  };
  const slot = incoming.getBoundingClientRect(); // the viewer
  const opts = { duration: ROLL_MS, easing: ROLL_EASE };
  const done = (g) => setTimeout(() => g.remove(), ROLL_MS + 30);

  // Everything else rolls along by one place, from where it was.
  for (const c of cards) {
    if (c === incoming || (forward && c === front)) continue;
    const was = before.get(c);
    const now = c.getBoundingClientRect();
    const dx = was.left - now.left;
    if (c === front) {
      // (Back) the old front, from the viewer back into the line.
      c.animate([{ transform: `translateX(${dx}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], opts);
    } else if (Math.abs(dx) > 1) {
      c.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], opts);
    }
  }

  if (forward) {
    // The old front slides away to the left.
    place(frontGhost, before.get(front));
    frontGhost.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-(before.get(front).right - box.left + 40)}px)`, opacity: 0 }], opts);
    done(frontGhost);
    // (It's now at the far end of the line: it fades in there if that's on screen.)
    front.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ROLL_MS, easing: 'ease-in' });
  } else {
    // The wide picture of the old front fades as the new one arrives.
    place(frontGhost, before.get(front));
    frontGhost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], opts);
    done(frontGhost);
  }

  // The incoming card: its poster slides into the viewer and grows, fading into the wide picture.
  const from = forward ? before.get(incoming) : { left: box.left - before.get(incoming).width - 40, top: slot.top, width: before.get(incoming).width, right: box.left - 40 };
  place(inGhost, from);
  const dx = slot.left - from.left;
  const grow = slot.height / Math.max(1, before.get(incoming).height);
  inGhost.style.transformOrigin = 'left top';
  inGhost.animate([
    { transform: 'none', opacity: 1 },
    { transform: `translateX(${dx}px) scale(${grow})`, opacity: 0.6, offset: 0.65 },
    { transform: `translateX(${dx}px) scale(${grow})`, opacity: 0 },
  ], opts);
  done(inGhost);
  incoming.animate([
    { opacity: 0, transform: `translateX(${forward ? 0 : -dx * 0.3}px) scale(0.92)`, transformOrigin: 'left center' },
    { opacity: 0, offset: 0.3, transform: 'scale(0.94)', transformOrigin: 'left center' },
    { opacity: 1, transform: 'none', transformOrigin: 'left center' },
  ], opts);
}

function widePicture(card) {
  const img = card.querySelector('.poster img');
  const wide = card.tvItem && backdropOf(card.tvItem, 'w780');
  if (!img || !wide || card.dataset.posterSrc) return;
  card.dataset.posterSrc = img.src;
  img.src = wide;
}
function posterPicture(card) {
  const img = card.querySelector('.poster img');
  if (img && card.dataset.posterSrc) { img.src = card.dataset.posterSrc; delete card.dataset.posterSrc; }
}
// ------------------------------------------------------------ Settings → Interface

let themeList = { themes: [], saved: [], layouts: [], colors: [], fonts: [], sounds: [], effects: [], backgrounds: [], instruments: [], accents: [], folder: '' };
let lookNow = { theme: 'classic', look: {} };

const own = (t) => (t.source === 'yours' ? el('i', { class: 'own', textContent: t.author && t.author !== 'You' ? `By ${t.author}` : 'Yours' }) : null);
const swatchOf = (colors) => el('span', { class: 'swatch' }, ...colors.map((col) => el('i', { style: { background: col } })));
function pick(cls, data, value, ...kids) {
  const b = el('button', { class: cls, nav: true }, ...kids.filter(Boolean));
  b.dataset[data] = value;
  return b;
}

// The background and effects of a look, on their layers: a box for each, which its CSS draws on.
// Boxes already there are kept, so changing something else doesn't restart them.
function fillLayers(bgBox, fxBox, classHost, look) {
  const l = look || {};
  const keep = (box, want, prefix) => {
    const have = new Map([...box.children].map((d) => [d.dataset.id, d]));
    box.replaceChildren(...want.map((id) => {
      if (have.has(id)) return have.get(id);
      const d = el('div', { class: `${prefix} ${prefix}-${id}` });
      d.dataset.id = id;
      return d;
    }));
  };
  keep(bgBox, l.background ? [l.background] : [], 'bg');
  keep(fxBox, l.effects || [], 'fx');
  // An effect can also change how things look (rounder corners): it gets a class while it's on.
  for (const c of [...classHost.classList]) if (c.startsWith('with-')) classHost.classList.remove(c);
  for (const id of l.effects || []) classHost.classList.add(`with-${id}`);
}

// The look in use: its background and effects on Home, and the pickers marked to match.
function applyLook(state) {
  if (!state) return;
  lookNow = state;
  fillLayers($('bg-layer'), $('fx-layer'), document.body, state.look);
  $('effects-css').textContent = fenceCss(state.piecesCss || '');
  markLook();
  if (typeof updatePreview === 'function') requestAnimationFrame(updatePreview);
}

function markLook() {
  const l = lookNow.look || {};
  const mark = (box, key, value) => { for (const b of $(box).querySelectorAll(`[data-${key}]`)) b.classList.toggle('chosen', b.dataset[key] === value); };
  mark('s-themes', 'theme', lookNow.theme);
  mark('s-saved', 'theme', lookNow.theme);
  mark('s-colors', 'colors', l.colors);
  mark('s-accents', 'accent', l.accent || '');
  mark('s-font-display', 'font', l.display);
  mark('s-font-text', 'font', l.text);
  mark('s-sound-sets', 'sound', l.sounds);
  mark('s-instrument', 'instrument', l.instrument || '');
  mark('s-backgrounds', 'background', l.background || '');
  for (const b of $('s-sound-fx').querySelectorAll('[data-sound-fx]')) {
    const on = (l.soundFx || []).includes(b.dataset.soundFx);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  for (const b of $('s-effects').querySelectorAll('[data-effect]')) {
    const on = (l.effects || []).includes(b.dataset.effect);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  for (const b of $('s-colors').querySelectorAll('[data-colors]')) b.classList.toggle('suggested', b.dataset.colors === layout.colors);
  const custom = lookNow.theme === 'custom';
  const yours = themeList.saved.find((t) => t && t.id === lookNow.theme);
  $('s-custom-status').textContent = custom
    ? `Custom, changed from ${lookNow.base || 'Classic'}. Save it to keep it as one of your themes.`
    : `Using ${lookNow.name}${yours ? ' (one of your saved themes)' : ''}.`;
  $('s-look-save').hidden = !custom;
  $('s-look-delete').hidden = !yours;
}

async function setPart(patch) {
  const s = await tv.setLookPart(patch);
  if (s) applyLook(s.look);
}

// One of the ten squares: a saved theme (its picture and name) or an empty slot.
function savedSquare(t, slot) {
  if (!t) {
    const b = pick('saved-pick empty', 'slot', String(slot), el('span', { textContent: 'Empty' }));
    b.setAttribute('aria-label', `Empty slot ${slot}: save the look you're using here`);
    return b;
  }
  const b = pick('saved-pick', 'slot', String(slot),
    t.preview ? el('img', { src: t.preview, alt: '' }) : swatchOf(t.swatch),
    el('b', { textContent: t.name, style: { 'font-family': fontFamilyOf(t.look.display) } }));
  b.dataset.theme = t.id;
  return b;
}

function renderThemes() {
  const T = themeList;
  $('s-themes').replaceChildren(...T.themes.map((t) => {
    const b = pick('theme-pick', 'theme', t.id, swatchOf(t.swatch),
      el('b', { textContent: t.name, style: { 'font-family': fontFamilyOf(t.look.display) } }),
      el('small', { textContent: t.description }), own(t));
    b.addEventListener('click', async () => applyLook((await tv.setLookTheme(t.id)).look));
    return b;
  }));
  $('s-saved').replaceChildren(...T.saved.map((t, i) => {
    const b = savedSquare(t, i + 1);
    b.addEventListener('click', async () => {
      if (t) applyLook((await tv.setLookTheme(t.id)).look);
      else saveTheme(i + 1);
    });
    return b;
  }));
  $('s-rows').replaceChildren(...T.layouts.map((l) => {
    const b = pick('layout-pick', 'layout', l.id, el('b', { textContent: l.name }), el('small', { textContent: l.description }), own(l));
    b.addEventListener('click', async () => { const s = await tv.setTheme({ layout: l.id }); applyLayout(s.layout); markLook(); });
    return b;
  }));
  $('s-colors').replaceChildren(...T.colors.map((c) => {
    const b = pick('scheme-pick', 'colors', c.id, swatchOf(c.swatch), el('b', { textContent: c.name }), el('small', { textContent: c.description }), own(c));
    b.addEventListener('click', () => setPart({ colors: c.id }));
    return b;
  }));
  $('s-accents').replaceChildren(...T.accents.map((a) => {
    const b = pick('accent-pick', 'accent', a, a ? null : el('span', { textContent: 'Scheme' }));
    if (a) b.style.setProperty('--dot', a);
    b.setAttribute('aria-label', a ? `Highlight ${a}` : "The colour scheme's own highlight");
    b.addEventListener('click', () => setPart({ accent: a }));
    return b;
  }));
  for (const which of ['display', 'text']) {
    $(`s-font-${which}`).replaceChildren(...T.fonts.map((f) => {
      const b = pick('font-pick', 'font', f.id,
        el('b', { textContent: f.name, style: { 'font-family': f.family ? `"${f.family}", var(--font-system)` : 'var(--font-system)' } }),
        el('small', { textContent: f.description }), own(f));
      b.addEventListener('click', () => setPart({ [which]: f.id }));
      return b;
    }));
  }
  $('s-sound-sets').replaceChildren(...T.sounds.map((x) => {
    const b = pick('sound-pick', 'sound', x.id, el('b', { textContent: x.name }), el('small', { textContent: x.description }), own(x));
    b.addEventListener('click', async () => { await setPart({ sounds: x.id }); setTimeout(() => window.tvSoundSample && window.tvSoundSample(), 150); });
    return b;
  }));
  const KIND = { synth: 'Made on the fly', tone: 'Synth', recorded: 'Recorded' };
  $('s-instrument').replaceChildren(...T.instruments.map((i) => {
    const b = pick('sound-pick', 'instrument', i.id, el('b', { textContent: i.name }), el('small', { textContent: i.description }),
      el('i', { class: 'kind', textContent: i.source === 'yours' ? 'Yours · recorded' : KIND[i.kind] || '' }));
    // (A recorded one takes a moment to arrive: the sample waits for it.)
    b.addEventListener('click', async () => { await setPart({ instrument: i.id }); setTimeout(() => window.tvSoundSample && window.tvSoundSample(), i.kind === 'synth' ? 150 : 500); });
    return b;
  }));
  $('s-sound-fx').replaceChildren(...(T.soundFx || []).map((x) => {
    const b = pick('pill toggle fx-pick', 'soundFx', x.id,
      el('span', {}, el('b', { textContent: x.name }), el('small', { textContent: x.description })),
      el('span', { class: 'switch' }));
    b.addEventListener('click', async () => { await setPart({ soundFx: x.id, on: !b.classList.contains('on') }); setTimeout(() => window.tvSoundSample && window.tvSoundSample(), 400); });
    return b;
  }));
  $('s-backgrounds').replaceChildren(...[{ id: '', name: 'None', description: 'Just the colour scheme\'s own background.' }, ...T.backgrounds].map((x) => {
    const b = pick('sound-pick', 'background', x.id, el('b', { textContent: x.name }), el('small', { textContent: x.description }), own(x));
    b.addEventListener('click', () => setPart({ background: x.id }));
    return b;
  }));
  $('s-effects').replaceChildren(...T.effects.map((x) => {
    const b = pick('pill toggle fx-pick', 'effect', x.id,
      el('span', {}, el('b', { textContent: x.name }), el('small', { textContent: x.description }), own(x)),
      el('span', { class: 'switch' }));
    b.addEventListener('click', () => setPart({ effect: x.id, on: !b.classList.contains('on') }));
    return b;
  }));
  $('s-theme-folder').textContent = `Make your own moods, layouts, colours, fonts, sounds, effects and backgrounds: start from the templates in ${T.folder}/templates, then choose "Look for new themes". The guide is README.md in that folder.`;
  for (const b of $('s-rows').querySelectorAll('[data-layout]')) b.classList.toggle('chosen', b.dataset.layout === layout.id);
  markLook();
}
const fontFamilyOf = (id) => { const f = themeList.fonts.find((x) => x.id === id); return f && f.family ? `"${f.family}", var(--font-system)` : 'var(--font-system)'; };

// Save the look you're using as one of your ten themes: in the slot given, else the first empty
// one, else the one you choose to replace.
async function saveTheme(slot = 0) {
  const from = document.activeElement;
  let n = slot || (themeList.saved.findIndex((t) => !t) + 1);
  if (!n) n = await chooseSlot();
  if (!n) { if (from && from.isConnected) from.focus(); return; }
  const old = themeList.saved[n - 1];
  const name = await askFor({
    label: 'Name your theme', eyebrow: old ? `Replacing "${old.name}"` : 'Save theme',
    hint: 'It goes in your saved themes, with a small picture of how it looks.', placeholder: `My theme ${n}`, suggest: 'words',
  });
  if (screen !== 'settings') back();
  if (name == null) { focusLookControl(`s-saved [data-slot="${n}"]`); return; }
  // The picture is taken from the preview, once Settings is back on screen (the keyboard takes a
  // moment to go).
  await new Promise((r) => setTimeout(r, 450));
  const frame = pv.el && pv.el.querySelector('.pv-frame');
  const box = frame && frame.offsetParent ? frame.getBoundingClientRect() : null;
  const rect = box && { x: box.x, y: box.y, width: box.width, height: box.height };
  const r = await tv.saveLook(name.trim() || `My theme ${n}`, n, rect);
  if (!r || r.error) { toast(`Couldn't save the theme${r && r.error ? `: ${r.error}` : ''}`); return; }
  themeList = r.list; renderThemes(); applyLook(r.state.look);
  toast(old ? `Saved "${name.trim() || `My theme ${n}`}" in place of "${old.name}"` : `Saved "${name.trim() || `My theme ${n}`}"`);
  focusLookControl(`s-saved [data-slot="${n}"]`);
}

// All ten slots are used: which one to replace? (0: none, B was pressed.)
const slots = { resolve: null };
function chooseSlot() {
  $('slots-grid').replaceChildren(...themeList.saved.map((t, i) => {
    const b = savedSquare(t, i + 1);
    b.addEventListener('click', () => finishSlots(i + 1));
    return b;
  }));
  go('slots');
  $('slots-grid').firstElementChild.focus();
  return new Promise((resolve) => { slots.resolve = resolve; });
}
function finishSlots(n) {
  const resolve = slots.resolve;
  slots.resolve = null;
  const prev = trail.pop();
  if (prev) {
    show(prev.screen);
    if (prev.focus && prev.focus.isConnected) prev.focus.focus();
  }
  if (resolve) resolve(n);
}

$('s-look-save').addEventListener('click', () => saveTheme());

// Converting other sound formats (AIFF, WMA, APE, ALAC...) with ffmpeg.
function showConvert(st) {
  if (!st) return;
  $('s-convert-audio').classList.toggle('on', st.on);
  $('s-convert-audio').setAttribute('aria-pressed', String(st.on));
  $('s-convert-status').textContent = !st.ffmpeg
    ? 'Needs ffmpeg, which isn\'t installed. WAV, MP3, OGG, Opus, FLAC, AAC, M4A and WebM play without it.'
    : `AIFF, WMA, APE, CAF, WavPack and Apple Lossless, in your sound packs and instruments, turned into WAV with ffmpeg ${st.ffmpeg}.${st.converted ? ` ${st.converted} converted.` : ''}`;
}
$('s-convert-audio').addEventListener('click', async () => showConvert(await tv.setConvertAudio(!$('s-convert-audio').classList.contains('on'))));
tv.audioStatus().then(showConvert);
$('s-look-delete').addEventListener('click', async () => {
  const t = themeList.saved.find((x) => x && x.id === lookNow.theme);
  if (!t) return;
  const r = await tv.deleteLook(t.id);
  if (!r || r.error) { toast('Only your saved themes can be deleted here'); return; }
  themeList = r.list; renderThemes(); applyLook(r.state.look);
  toast(`Deleted "${t.name}". Its look is kept as Custom until you choose another.`);
  focusLookControl('s-look-save');
});
function focusLookControl(sel) {
  setTimeout(() => { const b = document.querySelector(`#${sel}`); if (b && b.offsetParent) b.focus(); }, 60);
}

tv.themes().then((t) => { if (t) { themeList = t; renderThemes(); } });
$('s-theme-reload').addEventListener('click', async () => {
  const r = await tv.reloadThemes();
  if (!r) return;
  const count = (x) => ['themes', 'layouts', 'colors', 'fonts', 'sounds', 'effects', 'backgrounds'].reduce((n, k) => n + x[k].length, 0);
  const before = count(themeList);
  themeList = r; renderThemes();
  applyLayout(r.state.layout); applyLook(r.state.look);
  const now = count(r);
  toast(now > before ? `Found ${now - before} new` : 'Themes reloaded: nothing new');
});
tv.settings().then((s) => {
  if (!s) return;
  applyLayout(s.layout); applyLook(s.look);
  settings.kbConfirm = s.kbConfirm !== false;
  $('s-kb-confirm').classList.toggle('on', settings.kbConfirm);
  renderSuggestSettings(s.suggest);
});
tv.settings().then((s) => { if (s) $('s-fullscreen').classList.toggle('on', s.fullScreen !== false); });
// Animations on or off (off: everything moves straight to where it's going).
function applyMotion(on) {
  document.body.classList.toggle('less-motion', !on);
  $('s-motion').classList.toggle('on', on);
}
tv.settings().then((s) => applyMotion(!s || s.motion !== false));
$('s-motion').addEventListener('click', async () => {
  const s = await tv.setMotion(!$('s-motion').classList.contains('on'));
  if (s) applyMotion(s.motion !== false);
});
// Updates (Settings → Setup → Updates). Only the AppImage replaces itself; run from the source
// code, it just says when there's a newer version.
const UPDATE_ERRORS = {
  unreachable: 'GitHub isn\'t answering. Check your internet connection and try again.',
  busy: 'GitHub is busy. Try again in a while.',
  'bad-checksum': 'The download didn\'t match its checksum, so it wasn\'t used. Try again.',
  'no-checksum': 'That release has no checksum to check the download against, so it wasn\'t used.',
  'no-file': 'That release has no AppImage for this computer.',
  'no-space': 'There isn\'t enough free space next to the AppImage for the new version.',
  'read-only': 'The AppImage is in a folder SOFA King can\'t write to, so it can\'t replace itself.',
  failed: 'Something went wrong. Try again (Settings → Advanced → Developer has the log).',
};
const mb = (n) => `${Math.round(n / 1048576)} MB`;
function renderUpdate(st) {
  if (!st) return;
  const appImage = st.can.ok;
  const v = st.latest && st.latest.version;
  const status = $('up-status');
  const say = (cls, text) => { status.className = `status ${cls}`; status.textContent = text; };
  const go = $('up-go');
  go.hidden = false;
  $('up-restart').hidden = true;
  if (st.status === 'checking') { say('none', `This is version ${st.version} · looking…`); go.textContent = 'Looking…'; }
  else if (st.status === 'downloading') {
    const pct = st.total ? Math.floor((st.got / st.total) * 100) : 0;
    say('none', `Downloading ${v}… ${pct}%${st.total ? ` of ${mb(st.total)}` : ''}`);
    go.textContent = `Downloading… ${pct}%`;
  } else if (st.status === 'ready') {
    say('good', `Version ${v} is ready. It starts next time, or now.`);
    go.hidden = true;
    $('up-restart').hidden = false;
  } else if (st.status === 'available') {
    say('good', `Version ${v} is out · you have ${st.version}`);
    go.textContent = appImage ? `Update to ${v}` : 'Check again';
  } else if (st.status === 'none') {
    say('good', v ? `You have the newest version (${st.version})` : `This is version ${st.version} · no ${st.prerelease ? '' : 'stable '}release on GitHub yet`);
    go.textContent = 'Check now';
  } else { say('none', `This is version ${st.version}`); go.textContent = 'Check now'; }
  const news = st.status === 'available' || st.status === 'ready' ? (st.latest.news || []) : [];
  $('up-news').hidden = !news.length;
  $('up-news').replaceChildren(...news.map((t) => el('li', { textContent: t })));
  const note = $('up-note');
  note.classList.remove('good');
  note.textContent = st.error ? (UPDATE_ERRORS[st.error] || UPDATE_ERRORS.failed)
    : !appImage && st.can.why === 'not-appimage' ? (st.status === 'available'
      ? 'You\'re running SOFA King from its source code: git pull gets the new version (or download the AppImage from github.com/hylianux/sofa-king).'
      : 'You\'re running SOFA King from its source code, so it never replaces itself; git pull gets new versions. Check now still says when there\'s one.')
      : !appImage ? UPDATE_ERRORS['read-only'] : '';
  $('up-auto').classList.toggle('on', st.check);
  $('up-pre').classList.toggle('on', st.prerelease);
  // Focus never gets lost when a button comes or goes.
  if (document.activeElement === document.body || (document.activeElement && document.activeElement.hidden)) (go.hidden ? $('up-restart') : go).focus();
}
tv.onUpdate(renderUpdate);

// A new version, found when the app started: a small screen offering to go to Settings → Updates.
// It waits while you're typing or in the middle of setting something up, and shows once Home is
// back. "Show me" lands on the Update button.
tv.onUpdateOffer((st) => { updateOffer.pending = st; offerUpdate(); });
function offerUpdate() {
  const st = updateOffer.pending;
  if (!st || !st.latest || ['ask', 'setup', 'slots', 'choose', 'update'].includes(screen)) return;
  updateOffer.pending = null;
  $('uo-title').textContent = `SOFA King ${st.latest.version}`;
  const news = (st.latest.news || []).slice(0, 5);
  $('uo-news').hidden = !news.length;
  $('uo-news').replaceChildren(...news.map((t) => el('li', { textContent: t })));
  go('update');
  $('uo-show').focus();
  tv.updateOffered(st.latest.version);
}
async function finishUpdateOffer(showMe) {
  const prev = trail.pop();
  if (prev) {
    show(prev.screen);
    if (prev.focus && prev.focus.isConnected) prev.focus.focus();
  }
  if (!showMe) return;
  await openSettings({ tab: 'setup' });
  renderUpdate(await tv.updateState());
  const btn = $('up-go').hidden ? $('up-restart') : $('up-go');
  btn.focus();
  btn.scrollIntoView({ block: 'center', behavior: lessMotion() ? 'auto' : 'smooth' });
}
$('uo-show').addEventListener('click', () => finishUpdateOffer(true));
$('uo-later').addEventListener('click', () => finishUpdateOffer(false));
tv.updateState().then(renderUpdate);

// ------------------------------------------------------------ settings: General → Steam

function renderSteam(st) {
  if (!st) return;
  const status = $('st-status');
  const say = (cls, text) => { status.className = `status ${cls}`; status.textContent = text; };
  const btn = $('st-add');
  btn.disabled = false;
  $('tv-steam').disabled = !st.appImage || !st.steam || st.unreadable;
  $('tv-steam').textContent = st.tvAdded ? 'Put the pictures on TV Off again' : 'Add TV Off to Steam';
  if (!st.appImage) { say('none', 'Only the AppImage can be added to Steam (this copy runs from its source code).'); btn.disabled = true; return; }
  if (!st.steam) { say('none', 'Steam isn\'t installed on this computer (or hasn\'t been started yet).'); btn.disabled = true; return; }
  if (st.unreadable) { say('none', 'Steam\'s list of non-Steam games couldn\'t be read, so it\'s been left alone.'); btn.disabled = true; return; }
  if (st.added) { say('good', 'SOFA King is in your Steam library.'); btn.textContent = 'Put the pictures on it again'; return; }
  say('none', st.running && !st.gameMode ? 'Not in your Steam library yet. Steam is open: it may have to close for a moment.' : 'Not in your Steam library yet.');
  btn.textContent = 'Add to Steam';
}
// Game Mode, and Steam isn't listening: Steam can't close there, so offer to make it listen from its
// next start (then the same button adds the tile with Steam open).
async function steamDoor(btn, st) {
  const again = 'Now restart Steam once (Steam button → Power → Restart), then press this button again.';
  if (st.doorSet) { toast(`Steam has to restart once before it can take new tiles in Game Mode. ${again.replace('Now restart', 'Restart')}`, 8000); return; }
  const ok = await askSure({ eyebrow: 'Add to Steam', title: 'Let SOFA King talk to Steam?', yes: 'Yes, let it', no: 'No, not now', fine: 'Steam can take new tiles while it\'s open, but only if it listens for them: the same way in that Decky Loader uses. It starts listening the next time Steam starts. While it does, other programs on this computer could talk to Steam too. SOFA King switches it off again afterwards, unless something else here needs it.' });
  btn.focus();
  if (!ok) return;
  const r = await tv.steamOpenDoor();
  toast(r && r.ok ? again : 'That didn\'t work. The log says why.', 9000);
}
const refreshSteam = async () => renderSteam(await tv.steamState());
refreshSteam();
$('st-add').addEventListener('focus', refreshSteam);
$('st-add').addEventListener('click', async () => {
  const btn = $('st-add');
  if (btn.disabled) return;
  let r = await tv.steamAdd();
  if (r && r.error === 'running') {
    const st = r.state || {};
    if (st.gameMode) {
      renderSteam(st);
      await steamDoor(btn, st);
      return;
    }
    const ok = await askSure({ eyebrow: 'Add to Steam', title: 'Close Steam for a moment?', yes: 'Yes, close it', no: 'No, not now', fine: 'Steam only takes new games while it\'s closed. It starts again by itself straight after, with SOFA King in your library. A game you\'re playing in Steam would close too.' });
    if (!ok) { btn.focus(); return; }
    $('st-status').className = 'status none';
    $('st-status').textContent = 'Closing Steam…';
    r = await tv.steamRestartAdd();
    btn.focus();
  }
  if (!r) return;
  renderSteam(r.state);
  if (r.ok) {
    toast(r.live ? (r.added ? 'Added to Steam. It\'s in your library now.' : 'The pictures are on it.') : r.added ? (r.restarted ? 'Added to Steam. Steam is starting again.' : 'Added to Steam, with its pictures. It\'s there next time Steam starts.')
      : 'The pictures are on it. Steam shows them after it restarts.', 5000);
  } else {
    const why = { 'still-running': 'Steam didn\'t close, so nothing was changed.', 'game-mode': 'Steam can\'t close in Game Mode. Switch to Desktop Mode and press this again there.', 'no-steam': 'Steam isn\'t installed on this computer.', unreadable: 'Steam\'s list of non-Steam games couldn\'t be read, so it\'s been left alone.' };
    toast(why[r.error] || 'That didn\'t work. The log says why.', 6000);
  }
});
// ---- Settings → Setup → Steam → Your TV (Sony's IP control, see tvpower.js)
const TV_SAYS = {
  unreachable: 'The TV didn\'t answer. Check its address, that it\'s on the same network, and (for Turn on) that Remote start is on.',
  refused: 'The TV refused the key. Check the Pre-Shared Key matches the one on the TV, and that Authentication is "Normal and Pre-Shared Key".',
  'not-sony': 'Something answered at that address, but not a Sony TV\'s IP control. Check the address, and that IP control is on.',
  'wrong-kind': 'Something answered at that address, but not the kind of TV picked above. Check the address and the brand.',
  'no-address': 'Type the TV\'s address first.', 'no-key': 'Type the Pre-Shared Key first.',
  'no-pair': 'Press Pair first (with the TV on), and allow SOFA King on the TV.',
  'no-mac': 'SOFA King needs the TV\'s network address (MAC) to turn it on: press Pair or Check while the TV is on, or type it in.',
  cannot: 'This way can only turn the TV on: there\'s no network way to turn it off or ask about it.',
  timeout: 'Nothing was allowed on the TV in time. Press Pair again and choose Allow on the TV.',
  failed: 'The TV said no. The log has what it said.',
};
// Each brand shows its own steps and boxes (Sony: the key; LG, Samsung, Vizio: Pair; the network address for Wake-on-LAN).
const TV_PAIRS = ['lg', 'samsung', 'vizio'];
const TV_MACS = ['lg', 'samsung', 'roku', 'vizio', 'wol'];
function renderTvPower(st) {
  if (!st) return;
  const brand = st.brand || 'sony';
  for (const b of $('tv-brand').children) b.classList.toggle('chosen', b.dataset.brand === brand);
  for (const ol of document.querySelectorAll('ol.steps[data-brand]')) ol.hidden = ol.dataset.brand !== brand;
  $('tv-untried').hidden = brand === 'sony';
  $('tv-key').hidden = brand !== 'sony';
  $('tv-mac').hidden = !TV_MACS.includes(brand);
  $('tv-mac-value').textContent = st.mac || (brand === 'wol' ? 'Not set' : 'Not known yet');
  $('tv-pair').hidden = !TV_PAIRS.includes(brand);
  $('tv-pair').textContent = st.paired ? 'Pair again' : 'Pair';
  const can = st.can || { on: st.ready, off: st.ready, status: st.ready };
  $('tv-host-value').textContent = st.host || (brand === 'wol' ? 'Not needed' : 'Not set');
  const key = $('tv-key-value');
  key.textContent = st.hasKey ? '••••••' : 'Not set';
  key.classList.toggle('set', st.hasKey);
  $('tv-start').classList.toggle('on', st.onAtStart);
  $('tv-quit').classList.toggle('on', st.offAtQuit);
  $('tv-check').disabled = !can.status; $('tv-on').disabled = !can.on; $('tv-off').disabled = !can.off;
  $('tv-start').disabled = !can.on; $('tv-wake').disabled = !can.on;
  $('tv-quit').disabled = !can.off;
  $('tv-check').hidden = brand === 'wol'; $('tv-off').hidden = brand === 'wol';
  $('tv-quit').hidden = brand === 'wol'; $('tv-steam').hidden = brand === 'wol';
  tv.tvWakeState().then(renderTvWake);
  const miss = st.missing || {};
  const need = !st.host && brand !== 'wol' ? 'Type the TV\'s address' : brand === 'sony' && !st.hasKey ? 'Type the TV\'s address and its Pre-Shared Key'
    : TV_PAIRS.includes(brand) && !st.paired ? 'Press Pair with the TV on' : (miss.on === 'no-mac') ? 'SOFA King needs the TV\'s network address: press Check with the TV on, or type it in' : '';
  if (need) tvSay('none', `${need} to turn it on and off from here.`);
  else if (/^(Type|Press Pair|SOFA King needs)/.test($('tv-status').textContent)) tvSay('none', brand === 'wol' ? 'Ready. Press Turn on to try it while the TV is off.' : 'Ready. Press Check to see if the TV answers.');
}
function tvSay(cls, text) { const el = $('tv-status'); el.className = `status ${cls}`; el.textContent = text; }
tv.tvState().then(renderTvPower);
$('tv-host').addEventListener('click', async () => {
  const st = await tv.tvState();
  const v = await askFor({ eyebrow: 'Your TV', label: 'The TV\'s address', hint: 'Its IP address, like 192.168.1.40 (Settings → Network & Internet on the TV).', value: st.host, address: true });
  if (v == null) { $('tv-host').focus(); return; }
  const r = await tv.tvSet('host', v);
  renderTvPower(r.state);
  if (r.error) tvSay('none', 'That isn\'t an address. Type the TV\'s IP address, like 192.168.1.40.');
  $('tv-host').focus();
});
// The key is typed like a password: dots on screen, never shown again, only sent to the TV.
$('tv-key').addEventListener('click', async () => {
  const v = await askFor({ eyebrow: 'Your TV', label: 'Pre-Shared Key', hint: 'The same key you typed on the TV, in IP control.', secret: true });
  if (v == null) { $('tv-key').focus(); return; }
  renderTvPower((await tv.tvSet('psk', v)).state); $('tv-key').focus();
});
$('tv-brand').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-brand]');
  if (!b) return;
  tvSay('none', '');
  renderTvPower((await tv.tvSet('brand', b.dataset.brand)).state);
  b.focus();
});
$('tv-mac').addEventListener('click', async () => {
  const st = await tv.tvState();
  const v = await askFor({ eyebrow: 'Your TV', label: 'The TV\'s network address (MAC)', hint: 'Six pairs of letters and numbers, like a4:5e:60:12:34:56, from the TV\'s network status. Usually learned by itself.', value: st.mac || '', address: true });
  if (v == null) { $('tv-mac').focus(); return; }
  const r = await tv.tvSet('mac', v);
  renderTvPower(r.state);
  if (r.error) tvSay('none', 'That isn\'t a network address. It\'s six pairs, like a4:5e:60:12:34:56.');
  $('tv-mac').focus();
});
// Pairing: LG and Samsung ask on the TV (up to a minute); Vizio shows a PIN to type in here.
$('tv-pair').addEventListener('click', async () => {
  const st = await tv.tvState();
  tvSay('none', st.brand === 'vizio' ? 'Asking the TV for a PIN…' : 'Look at the TV: choose Allow when it asks about SOFA King…');
  let r = await tv.tvPair();
  if (r && r.pin) {
    const pin = await askFor({ eyebrow: 'Your TV', label: 'The PIN on the TV', hint: 'The TV is showing a PIN: type it here.' });
    if (pin == null) { tvSay('none', 'Pairing stopped.'); $('tv-pair').focus(); return; }
    tvSay('none', 'Pairing…');
    r = await tv.tvPair('pin', pin);
  }
  if (r && r.ok) { renderTvPower(r.state); tvSay('good', 'Paired. Press Check to see if the TV answers.'); } else tvSay('none', TV_SAYS[r && r.error] || TV_SAYS.failed);
  $('tv-pair').focus();
});
async function tvTry(what) {
  tvSay('none', what === 'status' ? 'Asking the TV…' : what === 'on' ? 'Turning the TV on…' : 'Turning the TV off…');
  const r = await tv.tvTry(what);
  if (r && r.ok) tvSay('good', what === 'status' ? (r.status === 'on' ? 'Connected: the TV is on.' : r.status === 'standby' ? 'Connected: the TV is in standby.' : `Connected (the TV says "${r.status}").`) : r.already ? 'The TV is already on.' : `The TV was asked to turn ${what}.`);
  else tvSay('none', TV_SAYS[r && r.error] || TV_SAYS.failed);
}
$('tv-check').addEventListener('click', () => tvTry('status'));
$('tv-on').addEventListener('click', () => tvTry('on'));
$('tv-off').addEventListener('click', () => tvTry('off'));
$('tv-start').addEventListener('click', async () => renderTvPower((await tv.tvSet('onAtStart', !$('tv-start').classList.contains('on'))).state));
$('tv-quit').addEventListener('click', async () => renderTvPower((await tv.tvSet('offAtQuit', !$('tv-quit').classList.contains('on'))).state));
// The wake helper (tvwake.js): its switch shows whether it's installed, and running.
const WAKE_WHY = { 'no-python': 'It needs Python 3, which this system doesn\'t have.', 'no-systemd': 'It needs systemd\'s user services, which this system doesn\'t have.', 'no-tv': 'Type the TV\'s address and key first.' };
function renderTvWake(w) {
  if (!w) return;
  const b = $('tv-wake');
  b.classList.toggle('on', w.installed);
  if (!w.canInstall && !w.installed) b.disabled = true;
  const note = $('tv-wake-note');
  note.dataset.base = note.dataset.base || note.textContent;
  note.textContent = note.dataset.base + (w.installed ? (w.running ? ' It\'s running now.' : ' It\'s installed, but not running: switch it off and on again, or check the log.') : !w.canInstall ? ` ${WAKE_WHY[w.why] || ''}` : '');
}
$('tv-wake').addEventListener('click', async () => {
  const b = $('tv-wake');
  if (b.disabled) return;
  const r = await tv.tvWakeSet(!b.classList.contains('on'));
  if (!r) return;
  renderTvWake(r.state);
  if (r.error) toast(WAKE_WHY[r.error] || `The helper couldn't be ${b.classList.contains('on') ? 'removed' : 'installed'}. The log says why.`, 6000);
  else toast(r.state.installed ? 'The helper is installed: any controller button wakes the TV now.' : 'The helper is removed.', 4000);
});

// The TV Off tile: Add to Steam's way (Steam closes for a moment if it's open; not in Game Mode).
$('tv-steam').addEventListener('click', async () => {
  const btn = $('tv-steam');
  let r = await tv.steamAdd('tv');
  if (r && r.error === 'running') {
    if ((r.state || {}).gameMode) { await steamDoor(btn, r.state); return; }
    const ok = await askSure({ eyebrow: 'Add to Steam', title: 'Close Steam for a moment?', yes: 'Yes, close it', no: 'No, not now', fine: 'Steam only takes new games while it\'s closed. It starts again by itself straight after, with TV Off in your library. A game you\'re playing in Steam would close too.' });
    if (!ok) { btn.focus(); return; }
    tvSay('none', 'Closing Steam…');
    r = await tv.steamRestartAdd('tv');
    btn.focus();
  }
  if (!r) return;
  renderSteam(r.state);
  if (r.state && r.state.tvAdded) btn.textContent = 'Put the pictures on TV Off again';
  if (r.ok) toast(r.live ? (r.added ? 'TV Off is in your Steam library now, under Non-Steam.' : 'The pictures are on it.') : r.added ? (r.restarted ? 'TV Off added. Steam is starting again.' : 'TV Off added, with its pictures.') : 'The pictures are on it. Steam shows them after it restarts.', 5000);
  else toast({ 'still-running': 'Steam didn\'t close, so nothing was changed.', 'game-mode': 'Steam can\'t close in Game Mode. Switch to Desktop Mode and press this again there.', 'no-steam': 'Steam isn\'t installed on this computer.', 'no-appimage': 'Only the AppImage can be added to Steam.', unreadable: 'Steam\'s list of non-Steam games couldn\'t be read, so it\'s been left alone.' }[r.error] || 'That didn\'t work. The log says why.', 6000);
});

$('up-go').addEventListener('click', async () => {
  const st = await tv.updateState();
  if (!st || ['checking', 'downloading'].includes(st.status)) return;
  if (st.status === 'available' && st.can.ok) renderUpdate(await tv.updateInstall());
  else renderUpdate(await tv.updateCheck());
});
$('up-restart').addEventListener('click', async () => {
  const r = await tv.updateRestart();
  if (r && r.error) { $('up-note').textContent = 'The new version didn\'t start. Close SOFA King and start it again.'; }
});
for (const [id, key] of [['up-auto', 'check'], ['up-pre', 'prerelease']]) {
  $(id).addEventListener('click', async () => renderUpdate(await tv.updateSet(key, !$(id).classList.contains('on'))));
}

// Which screen mpv opens on (Settings → Setup → Apps).
async function renderMpvScreen(picked) {
  const n = Math.max(1, await tv.screens());
  const opts = [{ v: null, t: 'Automatic' }, ...Array.from({ length: Math.max(n, picked != null ? picked + 1 : 0) }, (_, i) => ({ v: i, t: `Screen ${i + 1}` }))];
  $('mpv-screen').replaceChildren(...opts.map((o) => {
    const b = el('button', { class: `pill${o.v === picked ? ' chosen' : ''}`, nav: true, textContent: o.t });
    b.addEventListener('click', async () => { const s = await tv.setMpvScreen(o.v); if (s) { await renderMpvScreen(s.mpvScreen); $('mpv-screen').querySelector('.chosen')?.focus(); } });
    return b;
  }));
}
tv.settings().then((s) => renderMpvScreen(s ? s.mpvScreen : null));
$('s-fullscreen').addEventListener('click', async () => {
  const s = await tv.setFullScreen(!$('s-fullscreen').classList.contains('on'));
  if (s) $('s-fullscreen').classList.toggle('on', Boolean(s.fullScreen));
});
// Suggestions while typing: on or off, remembering searches, forgetting them.
function renderSuggestSettings(g) {
  if (!g) return;
  settings.suggestOn = g.on !== false;
  $('s-suggest').classList.toggle('on', settings.suggestOn);
  $('s-suggest-remember').classList.toggle('on', g.remember !== false);
  $('s-suggest-remember').hidden = !settings.suggestOn;
  $('s-suggest-forget').hidden = !settings.suggestOn || !g.past;
}
$('s-suggest').addEventListener('click', async () => {
  const s = await tv.setSuggest({ on: !$('s-suggest').classList.contains('on') });
  if (s) renderSuggestSettings(s.suggest);
});
$('s-suggest-remember').addEventListener('click', async () => {
  const s = await tv.setSuggest({ remember: !$('s-suggest-remember').classList.contains('on') });
  if (s) renderSuggestSettings(s.suggest);
});
$('s-suggest-forget').addEventListener('click', async () => {
  const s = await tv.setSuggest({ forget: true });
  if (!s) return;
  renderSuggestSettings(s.suggest);
  $('s-suggest-remember').focus();
  toast('Earlier searches forgotten');
});
$('s-kb-confirm').addEventListener('click', async () => {
  const s = await tv.setKbConfirm(!$('s-kb-confirm').classList.contains('on'));
  if (!s) return;
  settings.kbConfirm = s.kbConfirm;
  $('s-kb-confirm').classList.toggle('on', s.kbConfirm);
});

// ------------------------------------------------------------ Settings → Advanced → Developer

const kb = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
async function renderDeveloper() {
  const d = await tv.devState();
  if (!d) return;
  $('dev-debug').classList.toggle('on', d.debug);
  $('dev-status').textContent = `Log: ${kb(d.size)} · ${d.file}`;
  $('dev-fresh').classList.toggle('on', Boolean(d.fresh));
  $('fresh-tag').hidden = !d.fresh;
}
renderDeveloper();
$('dev-fresh').addEventListener('click', async () => {
  const on = !$('dev-fresh').classList.contains('on');
  const sure = await askSure(on
    ? { eyebrow: 'Test as a new user', title: 'Start again with nothing set up?', yes: 'Start again', no: 'Not now', fine: 'Your own settings are kept safe and come back when you switch this off.' }
    : { eyebrow: 'Test as a new user', title: 'Back to your own settings?', yes: 'Start again', no: 'Not now', fine: 'Everything done while testing is thrown away.' });
  if (!sure) return;
  toast('Starting again…', 5000);
  await tv.devFresh(on);
});
$('dev-debug').addEventListener('click', async () => {
  await tv.devDebug(!$('dev-debug').classList.contains('on'));
  renderDeveloper();
});
$('dev-clear').addEventListener('click', async () => { await tv.devClear(); renderDeveloper(); toast('Log cleared.', 3000); });
$('dev-phone').addEventListener('click', async () => {
  const r = await tv.devPhoneLog();
  if (!r || r.error) { toast('Couldn’t find this TV on your home network.', 5000); return; }
  $('dev-qr-code').innerHTML = r.ok.qr;
  $('dev-qr-text').textContent = `Scan with your phone (on the same Wi-Fi) to download the log. If it doesn't load, the TV's firewall may be blocking ${r.ok.address}: see Settings → Setup → Search → Paste it from my phone.`;
  $('dev-qr').hidden = false;
  $('dev-qr').scrollIntoView({ block: 'nearest' });
});

// ------------------------------------------------------------ Rows: keep the row's title in view

// Moving between rows scrolls the whole row (title and all) into view, not just the cards.
// The move is animated (quickly): from where the rows were before the key was pressed.
let rowsTopBefore = null;
document.addEventListener('keydown', (e) => {
  if (e.key.startsWith('Arrow') && screen === 'home' && view === 'home') rowsTopBefore = $('rows').scrollTop;
}, true);
$('rows').addEventListener('focusin', (e) => {
  const row = e.target.closest('.row');
  if (!row || row.classList.contains('ghost')) return;
  // (One row at a time: the rows don't scroll at all, so the row's name always shows. See the
  // layouts' CSS: overflow: clip.)
  if (B().oneRowAtATime) return;
  // Big view: the selected row goes to the top. Otherwise just enough to see it, title included.
  // A frame later: focusing scrolls just the card into view, after this runs, and would hide the title.
  const from = rowsTopBefore;
  rowsTopBefore = null;
  requestAnimationFrame(() => {
    const box = $('rows');
    const tall = row.offsetHeight > box.clientHeight;
    const pad = parseFloat(getComputedStyle(box).paddingTop) || 0;
    const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - pad;
    let target = box.scrollTop;
    if (B().rowScroll === 'start' || tall) target = top;
    else if (top < box.scrollTop) target = top;
    else if (top + row.offsetHeight > box.scrollTop + box.clientHeight) target = top + row.offsetHeight - box.clientHeight + pad;
    target = Math.max(0, Math.min(target, box.scrollHeight - box.clientHeight));
    scrollRowsTo(from == null ? box.scrollTop : from, target);
  });
});

// A quick, eased scroll of the rows (like a carousel turning), rather than a jump.
const ROW_MS = 200;
let rowScrollAnim = 0;
function scrollRowsTo(from, to) {
  const box = $('rows');
  const id = (rowScrollAnim += 1);
  if (Math.abs(to - from) < 2 || lessMotion()) {
    box.scrollTop = to;
    requestAnimationFrame(updateRowHints);
    return;
  }
  box.scrollTop = from;
  const start = performance.now();
  const ease = (t) => 1 - (1 - t) ** 3;
  const step = (now) => {
    if (id !== rowScrollAnim) return;
    const t = Math.min(1, (now - start) / ROW_MS);
    box.scrollTop = from + (to - from) * ease(t);
    if (t < 1) requestAnimationFrame(step); else updateRowHints();
  };
  requestAnimationFrame(step);
}

// The Genres grid, All genres, the Library, a genre's (or any row's) whole list, and search
// results: moving up or down glides the tiles into place (eased, a little slower than the rows),
// instead of the jump the browser makes. Holding the D-pad keeps it flowing: each move starts
// from wherever the last one had got to. A tile at the top of its group brings the group's name
// into view with it; the first and last rows go all the way to the ends.
const GLIDE_MS = 280;
const glideBoxes = () => [$('genre-grid'), $('allgenres-body'), $('lib-grid'), $('ml-grid'), $('more-grid'), $('results')];
for (const box of glideBoxes()) box.dataset.ownScroll = ''; // (nav's "show the ends" jump stays out)
let glideBefore = null;
document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const box = glideBoxes().find((b) => b.contains(document.activeElement));
  glideBefore = box ? { box, top: box.scrollTop } : null;
}, true);
const glides = new WeakMap();
for (const box of glideBoxes()) {
  box.addEventListener('focusin', (e) => {
    const tile = e.target.closest('.genre, button');
    if (!tile || !box.contains(tile)) return;
    const from = glideBefore && glideBefore.box === box ? glideBefore.top : null;
    glideBefore = null;
    if (from == null) return; // (not an up/down move: leave it be)
    requestAnimationFrame(() => {
      const r = box.getBoundingClientRect();
      const t = tile.getBoundingClientRect();
      const margin = t.height * 0.35;
      // The top edge to show: the group's name too, when the tile is in its group's first line.
      const group = tile.closest('.genre-group');
      const firstLine = group && Math.abs(t.top - group.querySelector('.genre').getBoundingClientRect().top) < 2;
      // (Or the heading over the tile's line: a letter in the Library, Artists or Albums in music search.)
      let head = null;
      for (let x = tile.previousElementSibling; x; x = x.previousElementSibling) {
        if (x.matches('.letter-head, .results-head')) { head = x; break; }
        if (x.getBoundingClientRect().top < t.top - 2) break; // a line further up: no heading over this one
      }
      const topEdge = (firstLine ? group.getBoundingClientRect().top : head ? head.getBoundingClientRect().top - margin * 0.3 : t.top - margin) - r.top + box.scrollTop;
      const bottomEdge = t.bottom + margin - r.top + box.scrollTop;
      const max = box.scrollHeight - box.clientHeight;
      const tiles = [...box.querySelectorAll('.genre, .genre-grid > button, :scope > .card')];
      let target = box.scrollTop;
      if (Math.abs(t.top - tiles[0].getBoundingClientRect().top) < 2) target = 0;
      else if (Math.abs(t.top - tiles[tiles.length - 1].getBoundingClientRect().top) < 2) target = max;
      else if (topEdge < box.scrollTop) target = topEdge;
      else if (bottomEdge > box.scrollTop + box.clientHeight) target = bottomEdge - box.clientHeight;
      target = Math.max(0, Math.min(max, target));
      const id = (glides.get(box) || 0) + 1;
      glides.set(box, id);
      if (lessMotion() || Math.abs(target - from) < 2) { box.scrollTop = target; return; }
      box.scrollTop = from;
      const start = performance.now();
      const ease = (x) => 1 - (1 - x) ** 3;
      const step = (now) => {
        if (glides.get(box) !== id) return;
        const k = Math.min(1, (now - start) / GLIDE_MS);
        box.scrollTop = from + (target - from) * ease(k);
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  });
}

// A title's page: the right-hand side scrolls by itself. Moving in it glides the section you're
// on (its heading too) into view; the first section goes all the way to the top and the last to
// the bottom. The fades at its edges say there's more above or below.
{
  const side = document.querySelector('#screen-detail .d-side');
  side.dataset.ownScroll = '';
  const edges = () => {
    side.classList.toggle('more-up', side.scrollTop > 4);
    side.classList.toggle('more-down', side.scrollTop < side.scrollHeight - side.clientHeight - 4);
  };
  side.addEventListener('scroll', edges, { passive: true });
  new ResizeObserver(edges).observe(side);
  new MutationObserver(() => requestAnimationFrame(edges)).observe(side, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  let sideGlide = 0;
  side.addEventListener('focusin', (e) => {
    const section = e.target.closest('.d-side > *');
    if (!section) return;
    requestAnimationFrame(() => {
      const r = side.getBoundingClientRect();
      const sec = section.getBoundingClientRect();
      const t = e.target.getBoundingClientRect();
      const max = side.scrollHeight - side.clientHeight;
      if (max <= 0) return;
      const shown = [...side.children].filter((x) => !x.hidden && x.getClientRects().length);
      const pad = 24;
      // The whole section when it fits, else the highlighted button with the section's heading if it can.
      let top = (sec.height + pad * 2 <= r.height ? sec.top : Math.min(t.top, Math.max(sec.top, t.bottom - r.height + pad * 2))) - r.top + side.scrollTop - pad;
      let bottom = (sec.height + pad * 2 <= r.height ? sec.bottom : t.bottom) - r.top + side.scrollTop + pad;
      let target = side.scrollTop;
      // (First and last count only sections with something to highlight: the trailer at the top has
      // nothing, so going back up to the first button shows it again.)
      const stops = shown.filter((x) => x.querySelector('[data-nav]'));
      if (section === stops[0]) target = 0;
      else if (section === stops[stops.length - 1]) target = max;
      else if (top < side.scrollTop) target = top;
      else if (bottom > side.scrollTop + side.clientHeight) target = bottom - side.clientHeight;
      target = Math.max(0, Math.min(max, target));
      const from = side.scrollTop;
      const id = ++sideGlide;
      if (lessMotion() || Math.abs(target - from) < 2) { side.scrollTop = target; return; }
      const start = performance.now();
      const ease = (x) => 1 - (1 - x) ** 3;
      const step = (now) => {
        if (sideGlide !== id) return;
        const k = Math.min(1, (now - start) / GLIDE_MS);
        side.scrollTop = from + (target - from) * ease(k);
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  });
}

// A row laid out as a list going down (the PS3 cross bar): the selected title sits at the top,
// all the way down to More (the list has room after its end for that), and the list glides past
// it, rather than jumping.
let listTopBefore = null;
document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const strip = document.activeElement && document.activeElement.closest('#rows .row-cards');
  listTopBefore = strip ? { strip, top: strip.scrollTop } : null;
}, true);
const listAnims = new WeakMap();
$('rows').addEventListener('focusin', (e) => {
  const card = e.target.closest('.card, .more-btn');
  const strip = card && card.closest('.row-cards');
  if (!strip || getComputedStyle(strip).flexDirection !== 'column') return;
  strip.dataset.ownScroll = ''; // (it scrolls itself: the usual "show the ends" scroll stays out of it)
  const before = listTopBefore && listTopBefore.strip === strip ? listTopBefore.top : strip.scrollTop;
  listTopBefore = null;
  requestAnimationFrame(() => {
    const item = card.closest('.card, .row-end') || card;
    const pad = parseFloat(getComputedStyle(strip).paddingTop) || 0;
    // Room after the last line, so every title (More too) can scroll up to the top.
    const room = `${Math.max(0, strip.clientHeight - item.offsetHeight - pad)}px`;
    if (strip.style.getPropertyValue('--list-tail') !== room) strip.style.setProperty('--list-tail', room);
    // (Where it should end up is worked out again on every frame: the titles above and below
    // are growing and shrinking as the selection moves, which shifts it a little as it goes.)
    const targetNow = () => {
      const top = item.getBoundingClientRect().top - strip.getBoundingClientRect().top + strip.scrollTop;
      return Math.max(0, Math.min(top - pad, strip.scrollHeight - strip.clientHeight));
    };
    const id = (listAnims.get(strip) || 0) + 1;
    listAnims.set(strip, id);
    if (lessMotion()) { strip.scrollTop = targetNow(); return; }
    const start = performance.now();
    const ease = (t) => 1 - (1 - t) ** 2; // (gentle: no overshoot-y rush at the start)
    strip.scrollTop = before;
    const step = (now) => {
      if (listAnims.get(strip) !== id) return;
      const t = Math.min(1, (now - start) / 170);
      const target = targetNow();
      strip.scrollTop = before + (target - before) * ease(t);
      if (t < 1 || Math.abs(strip.scrollTop - target) > 1) requestAnimationFrame(step);
      if (t >= 1) strip.scrollTop = target;
    };
    requestAnimationFrame(step);
  });
});

// One row at a time (Netflix, PS5, PS3): the old row slides away and the new one slides in, up
// or down (left or right for the cross bar), like a carousel turning.
function rowGhost(row) {
  if (lessMotion()) return null;
  for (const g of $('rows').querySelectorAll('.row.ghost')) g.remove();
  const box = $('rows');
  const r = row.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const g = row.cloneNode(true);
  g.classList.add('ghost');
  g.inert = true;
  Object.assign(g.style, {
    position: 'absolute', left: `${r.left - b.left + box.scrollLeft}px`, top: `${r.top - b.top + box.scrollTop}px`,
    width: `${r.width}px`, margin: '0', pointerEvents: 'none', zIndex: '0',
  });
  return g;
}
function rowSlide(to, ghost, forward) {
  if (lessMotion()) return;
  const sideways = B().rowKeys === 'left-right';
  const d = forward ? 1 : -1;
  const shift = (n) => (sideways ? `translateX(${n}px)` : `translateY(${n}px)`);
  // (The cross bar's sections just ease across a little, as on the PS3; rows slide a bit further.)
  const dist = sideways ? 18 : 46;
  const opts = { duration: sideways ? 160 : ROW_MS, easing: sideways ? 'ease-out' : 'cubic-bezier(0.22, 0.7, 0.2, 1)' };
  to.animate([{ transform: shift(dist * d), opacity: 0 }, { transform: 'none', opacity: 1 }], opts);
  if (ghost) {
    $('rows').append(ghost);
    ghost.animate([{ transform: 'none', opacity: 1 }, { transform: shift(-dist * d), opacity: 0 }], { ...opts, fill: 'forwards' });
    setTimeout(() => ghost.remove(), ROW_MS + 30);
  }
}

// ------------------------------------------------------------ Moving between rows, per layout
//
// Big view and PlayStation 5: up / down go to the row above / below, landing where you last were
// in it (or its first title). PS3 cross bar: left / right change section, up / down go through it.

function cardsRows() { return [...$('rows').querySelectorAll('.row:not(.ghost)')].filter((r) => r.querySelector('.card')); }
function landIn(row) {
  if (B().carousel) return row.querySelector('.card:not(.beyond)');
  const back = row.dataset.lastKey && row.querySelector(`.card[data-key="${CSS.escape(row.dataset.lastKey)}"]`);
  return back || row.querySelector('.card');
}
function switchRow(from, to) {
  if (B().oneRowAtATime) {
    const rows = cardsRows();
    const forward = rows.indexOf(to) > rows.indexOf(from);
    const ghost = rowGhost(from);
    from.classList.remove('active');
    to.classList.add('active');
    rowSlide(to, ghost, forward);
  }
  if (B().sectionBar) layoutRows();
  requestAnimationFrame(updateRowHints);
  const target = landIn(to);
  target.focus();
  if (window.tvSound) window.tvSound('move');
}

document.addEventListener('keydown', (e) => {
  if (screen !== 'home' || view !== 'home' || !['up-down', 'left-right'].includes(B().rowKeys)) return;
  const card = document.activeElement && document.activeElement.closest('#rows .row');
  if (!card) return;
  const row = card;
  const rows = cardsRows();
  const i = rows.indexOf(row);
  const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
  const across = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  // moreAt: 'title': up from a title goes to its row's More (beside the row's name), down from
  // More goes back to the title at the front.
  if (B().moreAt === 'title' && vertical) {
    const onMore = document.activeElement.classList.contains('more-btn');
    const more = row.querySelector('.more-btn');
    if (!onMore && e.key === 'ArrowUp' && more) {
      e.preventDefault(); e.stopImmediatePropagation();
      more.focus(); if (window.tvSound) window.tvSound('move');
      return;
    }
    if (onMore && e.key === 'ArrowDown') {
      e.preventDefault(); e.stopImmediatePropagation();
      landIn(row).focus(); if (window.tvSound) window.tvSound('move');
      return;
    }
  }
  if (B().moreAt === 'title' && across && document.activeElement.classList.contains('more-btn')) {
    e.preventDefault(); e.stopImmediatePropagation(); // More sits on its own
    if (window.tvSound) window.tvSound('edge');
    return;
  }
  let to = null;
  if (B().rowKeys === 'left-right' ? across : vertical) {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    to = rows[i + step];
    if (!to) {
      // Up from the first row: on to the menu at the top (the usual way). Otherwise, the end.
      if (step === -1 && vertical) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (window.tvSound) window.tvSound('edge');
      return;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    switchRow(row, to);
  }
}, true);

// ------------------------------------------------------------ Big view (Settings → Interface → Layout)
//
// The selected card in a row becomes a wide picture at the front of the row, and the space at the
// top shows it large: title, year, score, what it's about, and where you can watch it (your
// services, and your Jellyfin servers).

const heroCache = new Map(); // card key -> { chips, meta } once looked up
let heroTimer = null;
let heroKey = null;

const heroOn = () => Boolean(B().featured);
const backdropOf = (item, size = 'w1280') => (item.kind === 'jf' ? item.backdrop : item.backdrop ? `${IMG}${size}${item.backdrop}` : null);

function widen(card) {
  if (card.classList.contains('wide')) return;
  card.classList.add('wide');
  widePicture(card);
}
function unwiden(card) {
  card.classList.remove('wide');
  posterPicture(card);
}

// The Netflix row (carousel): the title at the front of every row is always the wide one, whether
// or not it's selected, so nothing changes shape as you arrive on a row.
const frontsWide = () => Boolean(B().widenSelected && B().carousel);
function widenFronts(selected = null) {
  if (!frontsWide()) return;
  const rows = [...$('rows').querySelectorAll('.row:not(.ghost)')];
  const at = rows.findIndex((r) => r.classList.contains('active'));
  rows.forEach((row, i) => {
    const cards = [...row.querySelectorAll('.row-cards .card:not(.ghost):not(.beyond)')];
    const front = cards.includes(selected) ? selected : cards.find((c) => c.classList.contains('wide')) || cards[0];
    for (const c of cards) if (c !== front && c.classList.contains('wide')) unwiden(c);
    if (!front) return;
    widen(front);
    // (The rows just above and below have theirs ready before you get there.)
    const img = front.querySelector('.poster img');
    if (img && Math.abs(i - Math.max(0, at)) <= 1) img.loading = 'eager';
  });
}

$('rows').addEventListener('focusin', (e) => {
  if (!heroOn()) return;
  const card = e.target.closest('.card');
  if (frontsWide()) widenFronts(card);
  else for (const c of $('rows').querySelectorAll('.card.wide')) if (c !== card) unwiden(c);
  if (!card || !card.tvItem) return;
  if (card.closest('.row')) card.closest('.row').dataset.lastKey = card.dataset.key;
  if (!B().widenSelected) { showHero(card.tvItem, card.closest('.row') && card.closest('.row').dataset.title); return; }
  widen(card);
  // The selected card goes to the front (the left) of its row.
  const strip = card.closest('.row-cards');
  if (strip) {
    const toFront = () => {
      const pad = parseFloat(getComputedStyle(strip).paddingLeft || '0');
      strip.scrollLeft += card.getBoundingClientRect().left - strip.getBoundingClientRect().left - pad;
    };
    // Now, and again once the focus move (and its own scroll) has finished.
    toFront();
    requestAnimationFrame(() => requestAnimationFrame(toFront));
  }
  showHero(card.tvItem, card.closest('.row') && card.closest('.row').dataset.title);
});

function showHero(item, rowTitle) {
  const key = cardKey(item);
  if (key === heroKey) return;
  heroKey = key;
  // (The words swap with a quick fade.)
  if (!lessMotion()) document.querySelector('#hero .hero-text').animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  $('hero-row').textContent = rowTitle || '';
  $('hero-title').textContent = item.title;
  // (An episode's name is already on the line above, with its number.)
  $('hero-overview').textContent = item.overview || '';
  // Not looked up yet? Shimmering placeholders where the length and where to watch will go.
  const pending = !heroCache.has(key) && heroCanLookUp(item);
  renderHeroMeta(item, heroCache.get(key), pending);
  renderHeroChips(item, heroCache.get(key), pending);
  const art = $('hero-art');
  const src = backdropOf(item);
  art.classList.remove('shown');
  if (src) {
    const pic = new Image();
    pic.onload = () => { if (heroKey === key) { art.src = src; art.classList.add('shown'); } };
    pic.src = src;
  }
  // Where to watch: looked up once you've stopped on it for a moment.
  clearTimeout(heroTimer);
  if (!heroCache.has(key)) heroTimer = setTimeout(() => lookUpHero(item, key), 350);
  planTrailer(key);
}

// ---- Trailers (Settings → Interface → Screen → Trailers)
//
// Two places, each with its own player, streamed from YouTube's (see trailers.js for how it's let
// play from here):
// - Home: stop on a card for a couple of seconds and its trailer plays (muted to start): inside the
//   selected card in layouts that ask for it (trailerInCard: the Netflix-like one), otherwise in the
//   big picture at the top. Nothing changes until it's really playing.
// - A title's page: a box at the top of the right-hand side, showing the title's picture, where the
//   whole trailer plays (with sound to start) as soon as the page opens. Back to the picture when
//   it ends.
// Moving on, leaving, or a website, mpv or the menu opening stops it at once. A trailer that won't
// play just leaves the picture as it was.
const TRAILER_WAIT = 2000; // ms on a card before it starts
const TRAILER_GIVE_UP = 12000; // ms to start playing, or it's left alone
const SPOTS = {
  // (In the card: a layer over its picture, made when it starts and gone when it stops.)
  hero: { box: () => trailer.spots.hero.layer || $('hero-trailer'), playing: (on) => $('hero').classList.toggle('trailing', on && !trailer.spots.hero.layer) },
  detail: { box: () => $('d-trailer-play'), playing: () => {} },
};

function stopTrailer(where) {
  if (!where) { stopTrailer('hero'); stopTrailer('detail'); return; }
  const spot = trailer.spots[where];
  if (where === 'hero') clearTimeout(trailer.wait);
  clearTimeout(spot.giveUp);
  if (!spot.frame) return;
  const frame = spot.frame;
  spot.frame = null;
  SPOTS[where].playing(false);
  SPOTS[where].box().classList.remove('shown');
  // (Gone once it has faded out: removing the player stops it, sound and all.)
  const gone = spot.layer || frame;
  spot.layer = null;
  frame.src = 'about:blank';
  if (lessMotion()) gone.remove(); else setTimeout(() => gone.remove(), 650);
}

function playTrailer(where, id, sound, layer = null) {
  stopTrailer(where);
  if (!/^[\w-]{11}$/.test(id || '')) return;
  const spot = trailer.spots[where];
  spot.layer = layer;
  const frame = document.createElement('iframe');
  frame.tabIndex = -1;
  frame.allow = 'autoplay; encrypted-media';
  frame.src = `https://www.youtube.com/embed/${id}?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&playsinline=1&mute=${sound ? 0 : 1}`;
  spot.frame = frame;
  SPOTS[where].box().replaceChildren(frame);
  fitTrailer(where);
  spot.giveUp = setTimeout(() => stopTrailer(where), TRAILER_GIVE_UP);
}

// The 16:9 player covers its box, cut at the edges like a picture would be.
function fitTrailer(where) {
  const frame = trailer.spots[where].frame;
  if (!frame) return;
  const box = SPOTS[where].box().getBoundingClientRect();
  const w = Math.max(box.width, (box.height * 16) / 9) + 2;
  const h = (w * 9) / 16;
  Object.assign(frame.style, { width: `${w}px`, height: `${h}px`, left: `${(box.width - w) / 2}px`, top: `${(box.height - h) / 2}px` });
}
addEventListener('resize', () => { fitTrailer('hero'); fitTrailer('detail'); });

addEventListener('message', (e) => {
  const where = Object.keys(SPOTS).find((k) => trailer.spots[k].frame && e.source === trailer.spots[k].frame.contentWindow);
  if (!where || !e.data || typeof e.data.sofaTrailer !== 'string') return;
  if (e.data.sofaTrailer === 'playing') {
    clearTimeout(trailer.spots[where].giveUp);
    SPOTS[where].box().classList.add('shown');
    SPOTS[where].playing(true);
  } else if (e.data.sofaTrailer === 'ended') stopTrailer(where);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopTrailer(); });
tv.onHomeAway(() => stopTrailer());

// Home: after a moment on the card.
function planTrailer(key) {
  stopTrailer('hero');
  if (trailer.how === 'off' || !heroOn()) return;
  trailer.wait = setTimeout(() => startHeroTrailer(key), TRAILER_WAIT);
}
function startHeroTrailer(key) {
  if (heroKey !== key || screen !== 'home' || view !== 'home' || document.hidden) return;
  const extra = heroCache.get(key);
  // (Still being looked up: try again shortly.)
  if (!extra) { trailer.wait = setTimeout(() => startHeroTrailer(key), 500); return; }
  if (!extra.trailer) return;
  // In the selected card (when it's the wide one), over its picture.
  const card = B().trailerInCard && document.activeElement && document.activeElement.closest('#rows .card.wide');
  const poster = card && cardKey(card.tvItem) === key && card.querySelector('.poster');
  const layer = poster ? el('div', { class: 'card-trailer', ariaHidden: 'true' }) : null;
  if (layer) poster.append(layer);
  playTrailer('hero', extra.trailer, trailer.how === 'sound', layer);
}

// A title's page: the box shows its picture, and the trailer plays over it straight away.
function detailTrailer(d) {
  const box = $('d-trailer');
  box.hidden = !(trailer.page !== 'off' && d.trailer);
  if (box.hidden) return;
  $('d-trailer').style.backgroundImage = d.backdrop ? `url("${IMG}w780${d.backdrop}")` : '';
  playTrailer('detail', d.trailer, trailer.page === 'sound');
}

// The switches: each kind on or off, and its sound (only shown while that kind is on).
const TRAILER_SWITCHES = { 's-tr-home': 'home', 's-tr-home-sound': 'homeSound', 's-tr-page': 'page', 's-tr-page-sound': 'pageSound' };
function renderTrailers(s) {
  const t = (s && s.trailers) || { home: true, homeSound: false, page: true, pageSound: true };
  trailer.how = !t.home ? 'off' : t.homeSound ? 'sound' : 'muted';
  trailer.page = !t.page ? 'off' : t.pageSound ? 'sound' : 'muted';
  for (const [id, key] of Object.entries(TRAILER_SWITCHES)) $(id).classList.toggle('on', Boolean(t[key]));
  $('s-tr-home-sound').hidden = !t.home;
  $('s-tr-page-sound').hidden = !t.page;
  if (trailer.how === 'off') stopTrailer('hero');
  if (trailer.page === 'off') stopTrailer('detail');
}
tv.settings().then((s) => { renderTrailers(s); renderDrawSize(s); });
// "… for you" rows on Home (Settings → Interface → Screen).
tv.settings().then((s) => { if (s) $('s-taste').classList.toggle('on', s.tasteRows !== false); });

// Settings → Setup → Your services: a switch for each paid service; free ones always count.
async function renderMyServices(s) {
  const st = s || await tv.settings();
  const all = await tv.services();
  if (!st || !all) return;
  const box = $('my-services');
  const focused = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  box.replaceChildren(...all.filter((x) => !x.free).map((x) => {
    const on = !Array.isArray(st.myServices) || st.myServices.includes(x.id);
    const b = el('button', { class: `pill toggle${on ? ' on' : ''}`, nav: true });
    b.dataset.id = x.id;
    const sw = el('span', { class: 'switch' });
    sw.setAttribute('aria-hidden', 'true');
    b.append(el('span', { textContent: x.name }), sw);
    b.addEventListener('click', async () => {
      const picked = [...box.querySelectorAll('.toggle')].filter((t) => (t === b ? !t.classList.contains('on') : t.classList.contains('on'))).map((t) => t.dataset.id);
      renderMyServices(await tv.setMyServices(picked));
      loadRows();
    });
    return b;
  }));
  if (focused) box.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus();
  const free = all.filter((x) => x.free).map((x) => x.name);
  $('my-free').textContent = `Free services always count: ${free.join(', ')}. Live TV doesn't count.`;
  $('my-note').textContent = Array.isArray(st.myServices) ? '' : 'Not picked yet, so every service counts. Switch off the ones you don\'t have.';
  $('my-note').hidden = Array.isArray(st.myServices);
}
renderMyServices();
// The Up next row on Home (Settings → Interface → Screen), off to start.
tv.settings().then((s) => { if (s) $('s-up-next').classList.toggle('on', s.upNext === true); });
$('s-up-next').addEventListener('click', async () => {
  const s = await tv.setUpNext(!$('s-up-next').classList.contains('on'));
  if (s) { $('s-up-next').classList.toggle('on', s.upNext); loadRows(); }
});
$('s-taste').addEventListener('click', async () => {
  const s = await tv.setTasteRows(!$('s-taste').classList.contains('on'));
  if (s) { $('s-taste').classList.toggle('on', s.tasteRows); loadRows(); }
});
for (const [id, key] of Object.entries(TRAILER_SWITCHES)) {
  $(id).addEventListener('click', async () => {
    const s = await tv.setTrailers(key, !$(id).classList.contains('on'));
    if (s) renderTrailers(s);
  });
}

// Screen size (Settings → Interface → Screen): the size the app's screens are laid out for, filling
// the real screen. The note says what the app actually sees, which isn't always what the TV is.
function renderDrawSize(s) {
  if (!s) return;
  const d = s.drawSize;
  const key = d ? `${d.w}x${d.h}` : 'auto';
  const preset = [...$('s-size').children].some((b) => b.dataset.size === key);
  for (const b of $('s-size').children) {
    const chosen = b.dataset.size === key || (b.dataset.size === 'custom' && !preset);
    b.classList.toggle('chosen', chosen);
    if (b.dataset.size === 'custom') b.textContent = chosen ? `Custom: ${d.w} × ${d.h}` : 'Custom…';
  }
  const seen = s.screenSize ? `SOFA King sees a ${s.screenSize[0]} × ${s.screenSize[1]} screen. ` : '';
  $('s-size-note').textContent = `${seen}Its screens are laid out as for the size picked here, then enlarged or shrunk to fill yours: pick a smaller size if everything looks too small, a bigger one if it's too big. Automatic: as for 1080p on bigger screens, as they are on smaller ones.`;
}
$('s-size').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-size]');
  if (!b) return;
  let size = null;
  if (b.dataset.size === 'custom') {
    const typed = await askFor({ eyebrow: 'Screen size', label: 'Width × height', hint: 'For example 1600 x 900.', placeholder: '1600 x 900', phone: false });
    const m = /(\d{3,4})\s*[x×*, ]\s*(\d{3,4})/i.exec(typed || '');
    if (!m) { if (typed) toast("That isn't a size like 1600 x 900."); return; }
    size = { w: +m[1], h: +m[2] };
  } else if (b.dataset.size !== 'auto') {
    const [w, h] = b.dataset.size.split('x').map(Number);
    size = { w, h };
  }
  const s = await tv.setDrawSize(size);
  if (s) renderDrawSize(s);
  else if (size) toast('That size is out of range (640 × 360 up to 7680 × 4320).');
});

// How long, and when it would end if you started it now: "1h 56m · Ends at 9:42 PM".
const clockOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const lengthOf = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${Math.round(min % 60)}m` : `${Math.round(min)}m`);
function runtimeBits({ minutes, leftMinutes, series = false }) {
  if (leftMinutes > 0) return [`${lengthOf(leftMinutes)} left`, `Ends at ${clockOf(Date.now() + leftMinutes * 60000)}`];
  if (!minutes) return [];
  if (series) return [`Episodes about ${lengthOf(minutes)}`, `One would end at ${clockOf(Date.now() + minutes * 60000)}`];
  return [lengthOf(minutes), `Ends at ${clockOf(Date.now() + minutes * 60000)}`];
}

const heroRef = (item) => (item.kind === 'jf' ? item.tmdb : { kind: item.kind, id: item.id });
const heroCanLookUp = (item) => Boolean(heroRef(item) && tmdbWorks);

function renderHeroMeta(item, extra, pending = false) {
  const meta = $('hero-meta');
  const bits = [];
  if (item.kind === 'jf') {
    const it = item.item;
    if (it.type === 'Episode') bits.push(`S${it.season}E${it.episode} · ${it.name}`);
    else if (it.year) bits.push(String(it.year));
    if (it.runtime) bits.push(...runtimeBits({ minutes: it.runtime / 60, leftMinutes: item.progress > 0 ? (it.runtime - it.position) / 60 : 0 }));
  } else {
    bits.push(item.sub);
    if (extra && extra.minutes) bits.push(...runtimeBits({ minutes: extra.minutes, series: item.kind === 'tv' }));
  }
  if (extra && extra.meta) bits.push(extra.meta);
  const rating = (extra && extra.rating) || item.rating;
  meta.replaceChildren(...bits.filter(Boolean).map((t) => el('span', { textContent: t })));
  if (rating) meta.prepend(el('span', { class: 'score', textContent: `★ ${rating}` }));
  if (pending) meta.append(el('span', { class: 'skeleton-line', style: { width: '9rem' } }));
}

// Your own servers first (they're what you can play right now), then streaming services.
function renderHeroChips(item, extra, pending = false) {
  const chips = [];
  const mine = ((extra && extra.chips) || []).filter((c) => c.jf);
  const others = ((extra && extra.chips) || []).filter((c) => !c.jf);
  if (item.kind === 'jf') chips.push(el('span', { class: `jf${String(item.serverId).startsWith('plex-') ? ' plex' : ''}`, textContent: item.progress > 0 ? `Resume on ${item.serverName}` : item.serverName }));
  for (const c of [...mine, ...others]) {
    if (item.kind === 'jf' && c.jf && c.label === item.serverName) continue;
    const s = el('span', { class: c.jf ? `jf${c.plex ? ' plex' : ''}` : c.rent ? 'rent' : '', textContent: c.label });
    if (c.color) { s.style.setProperty('--chip', c.color); s.style.setProperty('--chip-text', textFor(c.color)); }
    chips.push(s);
  }
  if (pending) {
    if (!extra || !extra.serversDone) chips.push(el('span', { class: 'skeleton-line chip-ph', style: { width: '6.5rem' } }));
    if (!extra || !extra.servicesDone) chips.push(el('span', { class: 'skeleton-line chip-ph', style: { width: '5rem' } }), el('span', { class: 'skeleton-line chip-ph', style: { width: '7rem' } }));
  }
  $('hero-chips').replaceChildren(...chips);
}

async function lookUpHero(item, key) {
  const ref = heroRef(item);
  const extra = { chips: [] };
  if (ref && tmdbWorks) {
    // Your servers usually answer first: show them as soon as they do, ahead of everything else.
    const serversP = tv.jfFind(ref.kind, ref.id, item.title, item.year || null).catch(() => null).then((found) => {
      for (const m of (found && found.ok && found.ok.matches) || []) extra.chips.push({ label: m.serverName, jf: true, plex: String(m.serverId).startsWith('plex-') });
      extra.serversDone = true;
      if (heroKey === key && !extra.servicesDone) renderHeroChips(item, extra, true);
    });
    const res = await tv.details(ref.kind, ref.id).catch(() => null);
    const d = res && res.ok;
    if (d) {
      extra.rating = d.rating;
      // (Without the year, already shown, and the length, which comes with its end time.)
      extra.meta = d.meta && item.kind !== 'jf' ? d.meta.split('  ·  ').slice(1).filter((x) => !/^\d+h \d+m$|seasons?$/.test(x)).join(' · ') : '';
      extra.minutes = d.minutes;
      extra.trailer = d.trailer || null;
      for (const s of d.onServices.map((id) => services.find((x) => x.id === id)).filter(Boolean)) { // (yours first)
        const how = (d.serviceHow || {})[s.id];
        extra.chips.push({ label: how === 'free' || how === 'ads' ? `${s.name} · free` : s.name, color: s.color });
      }
      for (const r of d.rentOnly || []) {
        const s = services.find((x) => x.id === r.serviceId);
        if (s) extra.chips.push({ label: `${s.name} · rent or buy`, rent: true });
      }
    }
    extra.servicesDone = true;
    if (heroKey === key && !extra.serversDone) { renderHeroMeta(item, extra, true); renderHeroChips(item, extra, true); }
    await serversP;
  }
  heroCache.set(key, extra);
  if (heroKey === key) { renderHeroMeta(item, extra); renderHeroChips(item, extra); }
}

$('hero-search').addEventListener('click', openSearch);

// ------------------------------------------------------------ Title page: cast & crew

// The description, cut off after a few lines: "See more" shows only when some of it is hidden.
function fitOverview() {
  const o = $('d-overview');
  o.classList.remove('open');
  $('d-more-text').textContent = 'See more';
  requestAnimationFrame(() => { $('d-more-text').hidden = !(o.scrollHeight > o.clientHeight + 2); });
}
$('d-more-text').addEventListener('click', () => {
  const open = $('d-overview').classList.toggle('open');
  $('d-more-text').textContent = open ? 'See less' : 'See more';
  requestAnimationFrame(() => $('d-more-text').scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' }));
});

function renderPeople(d) {
  const people = d.people || [];
  $('d-people-box').hidden = !people.length;
  $('d-people').replaceChildren(...people.map((p) => {
    const face = el('span', { class: 'face' }, el('span', { textContent: initials(p.title) }));
    if (p.image) {
      const img = el('img', { alt: '', loading: 'lazy', src: `${IMG}w185${p.image}` });
      img.addEventListener('error', () => img.remove());
      face.append(img);
    }
    const b = el('button', { class: 'person', nav: true, onclick: () => openPersonFromTitle(p) },
      face, el('span', { class: 'p-name', textContent: p.title }), el('span', { class: 'p-role', textContent: p.sub }));
    return b;
  }));
  $('d-people').dataset.row = '';
}

// More like this: the rest of its series, more from a small studio, and TMDB's recommendations
// (tmdb.js moreLike). Loaded after the rest of the page, so it never holds anything up.
async function renderMoreLike(d, seq) {
  const res = await tv.moreLike(d.kind, d.id).catch(() => null);
  if (screen !== 'detail' || seq !== detailSeq) return;
  const list = (res && res.ok) || [];
  $('d-like-box').hidden = !list.length;
  $('d-like').replaceChildren(...list.map((c) => {
    const art = el('span', { class: 'like-poster' }, el('span', { textContent: c.title }));
    if (c.image) {
      const img = el('img', { alt: '', loading: 'lazy', src: `${IMG}w185${c.image}` });
      img.addEventListener('error', () => img.remove());
      art.append(img);
    }
    const b = el('button', { class: 'person like', nav: true, onclick: () => {
      const from = detailItem;
      openDetail(c);
      Object.assign(trail[trail.length - 1], { reopen: from, reopenCard: { kind: c.kind, id: c.id } });
    } }, art, el('span', { class: 'p-name', textContent: c.title }), el('span', { class: 'p-role', textContent: c.sub }));
    b.dataset.like = `${c.kind}:${c.id}`;
    return b;
  }));
  $('d-like').dataset.row = '';
  if (likeFocus) {
    const want = $('d-like').querySelector(`[data-like="${likeFocus.kind}:${likeFocus.id}"]`);
    likeFocus = null;
    if (want) { want.focus(); want.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' }); }
  }
}

// Everything they've been in (the search screen's person view).
function openPersonFromTitle(p) {
  go('search');
  updateQueryView();
  openPerson(p, null);
}

// Up from the Home / Live / Genres / Library tabs (nothing's above them) jumps to the Settings gear.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' || screen !== 'home') return;
  const tab = document.activeElement && document.activeElement.closest('#tabs .tab');
  if (!tab || !$('open-settings').offsetParent) return;
  e.preventDefault(); e.stopImmediatePropagation();
  $('open-settings').focus();
  if (window.tvSound) window.tvSound('move');
}, true);

// ------------------------------------------------------------ Settings → Interface: the preview
//
// A small Home on the right of the Look tab, showing whatever's highlighted (a layout, theme,
// colour scheme, highlight colour or font) before you choose it. It's built from the same pieces
// as the real Home, styled by the real layout's CSS and theme's effects, scoped to the preview:
// "body.layout-x" becomes ".pv-root.layout-x", and so on.

var previewReady = false; // (var: the section menu can ask for an update before this part has run)
const pv = { el: null, root: null, bg: null, fx: null, css: null, label: null, caption: null, peek: null };

(function buildPreview() {
  const panel = document.querySelector('#screen-settings .s-panel[data-tab="look"]');
  if (!panel) return;
  const titles = [['Jump back in', 'Severance', 'Series'], ['Trending this week', 'Arrival', '2016 · Film'], ['Popular on your services', 'The Long Night', '2023 · Series']];
  const hues = [[205, 40], [330, 35], [95, 30], [30, 40], [170, 35], [260, 30], [0, 35], [50, 40], [185, 30]];
  const card = (i, r) => {
    const [h, s2] = hues[(i + r * 3) % hues.length];
    const poster = el('span', { class: 'poster pv-poster', style: { background: `linear-gradient(160deg, hsl(${h} ${s2}% 42%), hsl(${(h + 40) % 360} ${s2}% 22%))` } });
    if (i === 0 && r === 0) poster.append(el('span', { class: 'bar-track' }, el('span', { style: { width: '62%' } })));
    return el('div', { class: `card${i === 0 && r === 0 ? ' pv-focus' : ''}` }, poster,
      el('span', { class: 'name', textContent: i === 0 ? titles[r][1] : ['Harbor Lights', 'Paper Moons', 'Static', 'Golden Hour', 'North Line', 'Afterglow', 'Quiet Storm', 'Midnight Run'][(i + r) % 8] }),
      el('span', { class: 'sub', textContent: i === 0 ? titles[r][2] : '2024 · Film' }));
  };
  const rows = titles.map(([t], r) => {
    const cards = el('div', { class: 'row-cards' });
    for (let i = 0; i < 9; i++) cards.append(card(i, r));
    cards.append(el('div', { class: 'row-end' },
      el('span', { class: 'more-btn pv-btn', innerHTML: ARROW_RIGHT }, el('span', { class: 'tip', textContent: 'More' }))));
    const row = el('section', { class: `row${r === 0 ? ' active' : ''}` }, el('h2', { class: 'eyebrow', textContent: t }), cards);
    row.dataset.title = t;
    return row;
  });
  const bar = el('div', { class: 'xmb-bar' }, ...titles.map(([t], i) => el('span', { class: i === 0 ? 'on' : '', textContent: t })));
  const hero = el('section', { class: 'hero' },
    el('div', { class: 'hero-art pv-art shown' }),
    el('div', { class: 'hero-text' },
      el('p', { class: 'eyebrow', textContent: 'Jump back in' }),
      el('h2', { textContent: 'Severance' }),
      el('p', { class: 'hero-meta' }, el('span', { class: 'score', textContent: '★ 8.7' }), document.createTextNode('S1 E2 · Half Loop · 43 min left')),
      el('p', { class: 'hero-overview', textContent: 'Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives.' }),
      el('div', { class: 'hero-chips' }, el('span', { class: 'jf', textContent: 'Resume on Living Room' }), el('span', { textContent: 'Apple TV+' }), el('span', { class: 'rent', textContent: 'Prime Video · rent or buy' }))));
  const screenEl = el('div', { class: 'pv-screen' },
    el('header', { class: 'top' },
      el('div', { class: 'top-left' }, el('h1', { textContent: 'Good evening' }),
        el('nav', { class: 'tabs' }, ...['Home', 'Live', 'Genres', 'Library'].map((t, i) => el('span', { class: `tab${i === 0 ? ' chosen' : ''}`, textContent: t })))),
      el('div', { class: 'top-right' }, el('div', { class: 'pv-clock', textContent: '8:00 PM' }))),
    el('main', { class: 'home-main view pv-view-home' },
      el('div', { class: 'searchbar', textContent: 'Search movies, shows and people' }), bar, hero, el('div', { class: 'rows' }, ...rows)));
  pv.bg = el('div', { class: 'pv-bg' });
  pv.fx = el('div', { class: 'pv-fx' });
  pv.root = el('div', { class: 'pv-root' }, pv.bg, screenEl, pv.fx);
  pv.css = el('style');
  pv.label = el('p', { class: 'pv-label' });
  pv.caption = el('p', { class: 'pv-caption' });
  pv.el = el('aside', { class: 'look-preview' }, pv.label, el('div', { class: 'pv-frame' }, pv.root), pv.caption);
  document.head.append(pv.css);
  panel.append(pv.el);
  previewReady = true;
})();

// What the preview shows: what you're using, with whatever's highlighted swapped in.
function previewTarget() {
  const T = themeList;
  const a = document.activeElement;
  let look = { ...(lookNow.look || {}) };
  let lay = T.layouts.find((l) => l.id === layout.id) || { id: layout.id, behavior: B(), css: layout.css };
  let what = `What you're using now: ${lookNow.name || 'Classic'} · ${lay.name || ''}`;
  let about = '';
  const ds = (a && a.closest && a.closest('#screen-settings .s-group') && a.dataset) || {};
  if (ds.layout) { const l = T.layouts.find((x) => x.id === ds.layout); if (l) { lay = l; what = `Layout: ${l.name}`; about = l.description; } }
  if (ds.theme) {
    const t = T.themes.find((x) => x.id === ds.theme) || T.saved.find((x) => x && x.id === ds.theme);
    if (t) { look = { ...t.look }; what = `${t.slot ? 'Your theme' : 'Mood'}: ${t.name}`; about = t.description || ''; }
  } else if (ds.slot) { what = 'An empty slot'; about = 'Choose it to save the look you\'re using here.'; }
  if (ds.colors) { const c = T.colors.find((x) => x.id === ds.colors); if (c) { look.colors = c.id; look.accent = ''; what = `Colours: ${c.name}`; about = c.description; } }
  if ('accent' in ds) { look.accent = ds.accent; what = ds.accent ? 'Highlight colour' : "The scheme's own highlight colour"; }
  if (ds.font) {
    const f = T.fonts.find((x) => x.id === ds.font);
    const which = a.closest('#s-font-display') ? 'display' : 'text';
    if (f) { look[which] = f.id; what = `${which === 'display' ? 'Heading' : 'Text'} font: ${f.name}`; about = f.description; }
  }
  if (ds.sound) { const x = T.sounds.find((y) => y.id === ds.sound); if (x) { what = `Sounds: ${x.name}`; about = `${x.description} Select it to hear a sample.`; } }
  if ('instrument' in ds) {
    const x = T.instruments.find((y) => y.id === ds.instrument);
    if (x) { what = `Instrument: ${x.name}`; about = `${x.description}${x.license ? ` Recorded by ${x.author} (${x.license}).` : ''} Select it to hear a sample.`; }
  }
  if (ds.soundFx) { const x = (T.soundFx || []).find((y) => y.id === ds.soundFx); if (x) { what = `Sound effect: ${x.name}`; about = `${x.description} Switching it plays a sample.`; } }
  if ('background' in ds) {
    const x = T.backgrounds.find((y) => y.id === ds.background);
    look.background = ds.background;
    what = x ? `Background: ${x.name}` : 'No background';
    about = x ? x.description : 'Just the colour scheme\'s own background.';
  }
  // A highlighted effect is shown on, whether it is yet or not.
  if (ds.effect) {
    const x = T.effects.find((y) => y.id === ds.effect);
    if (x) { look.effects = [...new Set([...(look.effects || []), x.id])]; what = `Effect: ${x.name}`; about = x.description; }
  }
  return { look, lay, what, about };
}

const rgbOf = (hex) => { let h = String(hex || '#000').slice(1); if (h.length === 3) h = [...h].map((c) => c + c).join(''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', '); };
const VAR_OF = { bg: '--bg', surface: '--bg-raised', surface2: '--surface-2', line: '--line-strong', text: '--text', textSoft: '--text-soft', muted: '--muted', faint: '--faint', focus: '--focus', onFocus: '--on-focus', onFocusSoft: '--on-focus-soft', accent: '--accent', gold: '--gold', good: '--good', bad: '--bad', glow1: '--glow-1', glow2: '--glow-2' };

// Layout and theme CSS, moved from the real page to the preview.
const scopeCss = (css, kind, id) => String(css || '')
  .split(`body.${kind}-${id || ''}`).join(`.pv-root.${kind}-${id || ''}`)
  .replace(/#view-home\b/g, '.pv-view-home').replace(/#screen-home\b/g, '.pv-screen')
  .replace(/:focus\b/g, '.pv-focus');
// The app's own "Rows" card sizes are written for the page (body:not(.big-cards)): the preview's own copy.
let compactCss = null;
function compactRules() {
  if (compactCss != null) return compactCss;
  const out = [];
  for (const sheet of document.styleSheets) {
    let rules = [];
    try { rules = [...sheet.cssRules]; } catch { continue; }
    for (const r of rules) {
      if (r.selectorText && r.selectorText.includes('body:not(.big-cards) :where(#screen-home)')) out.push(r.cssText.split('body:not(.big-cards) :where(#screen-home)').join('.pv-root.pv-root:not(.big-cards)'));
    }
  }
  compactCss = out.join('\n');
  return compactCss;
}

function updatePreview() {
  if (!previewReady || !pv.root || settingsTab !== 'look' || screen !== 'settings') return;
  const { look, lay, what, about } = previewTarget();
  const scheme = themeList.colors.find((c) => c.id === look.colors);
  const values = { ...((scheme && scheme.values) || {}) };
  if (look.accent) values.accent = look.accent;
  const st = pv.root.style;
  for (const [k, v] of Object.entries(VAR_OF)) if (values[k]) st.setProperty(v, values[k]);
  if (values.bg) { st.setProperty('--bg-rgb', rgbOf(values.bg)); st.setProperty('--ink', rgbOf(values.text)); st.setProperty('--accent-rgb', rgbOf(values.accent)); st.setProperty('--gold-rgb', rgbOf(values.gold)); st.setProperty('--good-rgb', rgbOf(values.good)); }
  st.setProperty('--font-display', fontFamilyOf(look.display));
  st.setProperty('--font-text', fontFamilyOf(look.text));
  const beh = lay.behavior || {};
  // The background and effects: the same pieces as on the real page, on the preview's own layers.
  const T = themeList;
  const bg = T.backgrounds.find((x) => x.id === look.background);
  const fx = (look.effects || []).map((id) => T.effects.find((x) => x.id === id)).filter(Boolean);
  pv.root.className = `pv-root layout-${lay.id}${beh.bigCards ? ' big-cards' : ''}`;
  fillLayers(pv.bg, pv.fx, pv.root, { background: bg ? bg.id : '', effects: fx.map((x) => x.id) });
  const pieces = [bg ? bg.css : '', ...fx.map((x) => x.css)].join('\n');
  pv.css.textContent = `${compactRules()}\n${scopeCss(lay.css, 'layout', lay.id)}\n${scopeCss(pieces, 'with', '')}`;
  // Behaviour that isn't CSS: the wide selected card, wide pictures, one row at a time.
  const first = pv.root.querySelector('.row .card');
  first.classList.toggle('wide', Boolean(beh.widenSelected));
  for (const p of pv.root.querySelectorAll('.pv-poster')) p.classList.toggle('pv-wide', Boolean(beh.widePictures));
  for (const [i, c] of [...pv.root.querySelectorAll('.row:first-of-type .card')].entries()) c.classList.toggle('beyond', Boolean(beh.fillRows) && i >= (beh.fillRows * 5 - 1));
  pv.root.querySelector('.hero').style.display = beh.featured ? '' : 'none';
  pv.label.textContent = what;
  pv.caption.textContent = about;
  scalePreview();
}
function scalePreview() {
  const frame = pv.root && pv.root.parentElement;
  if (!frame || !frame.clientWidth) return;
  const k = frame.clientWidth / pv.root.offsetWidth;
  pv.root.style.transform = `scale(${k})`;
  frame.style.height = `${pv.root.offsetHeight * k}px`;
}
window.addEventListener('resize', () => { if (screen === 'settings') scalePreview(); });
document.addEventListener('focusin', () => { if (screen === 'settings' && settingsTab === 'look') requestAnimationFrame(updatePreview); });

// ------------------------------------------------------------ parental controls

// Main asks for the PIN (Settings, a website, live TV, radio): typed here, checked there.
const PIN_FOR = { settings: 'Settings is locked.', web: 'Websites and other apps are locked.', live: 'Live TV is locked.', radio: 'Radio is locked.' };
tv.onParentalAsk(async ({ what }) => {
  let hint = `${PIN_FOR[what] || 'That\'s locked.'} Type the parental controls PIN.`;
  for (;;) {
    const pin = await askFor({ eyebrow: 'Parental controls', label: 'PIN', hint, secret: true, phone: false });
    const r = await tv.parentalAnswer(pin ? pin : null);
    if (r === 'wrong') { hint = 'That isn\'t the PIN. Try again.'; continue; }
    if (r === 'wait') { await tv.parentalAnswer(null); toast('Too many wrong tries. Wait a minute, then try again.', 6000); }
    return;
  }
});

// A new PIN, typed twice: the digits, or null.
async function choosePin() {
  const pin = await askFor({ eyebrow: 'Parental controls', label: 'Choose a PIN', hint: '4 to 8 digits. You\'ll need it for Settings, websites, live TV and radio.', secret: true, phone: false });
  if (pin == null) return null;
  if (!/^\d{4,8}$/.test(pin)) { toast('A PIN is 4 to 8 digits.', 5000); return null; }
  const again = await askFor({ eyebrow: 'Parental controls', label: 'The same PIN again', hint: 'To be sure it\'s the one you meant.', secret: true, phone: false });
  if (again == null) return null;
  if (again !== pin) { toast('Those weren\'t the same. Nothing was changed.', 5000); return null; }
  return pin;
}

function renderParental(st) {
  if (!st) return;
  parentalSt = st;
  $('pc-on').classList.toggle('on', st.on);
  for (const b of $('pc-level').children) b.classList.toggle('chosen', b.dataset.level === st.level);
  const level = (st.levels.find((l) => l.id === st.level) || {}).name || '';
  $('pc-status').textContent = !st.on ? 'Off.'
    : st.pausedUntil ? `Paused until ${new Date(st.pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: everything shows, nothing asks for the PIN.`
      : `On, for ${level.toLowerCase()}.`;
  $('pc-more').hidden = !st.on;
  $('pc-pause').textContent = st.pausedUntil ? 'Turn back on now' : 'Pause for 2 hours';
}
let parentalSt = null;
async function parentalSet(patch, focusId) {
  const r = await tv.parentalSet(patch);
  if (r.error) toast(r.error === 'bad-pin' ? 'A PIN is 4 to 8 digits.' : 'Couldn\'t change that.', 5000);
  else renderParental(r.ok);
  if (focusId) focusLater(`#${focusId}`);
}
$('pc-on').addEventListener('click', async () => {
  if (parentalSt && parentalSt.on) return parentalSet({ on: false }, 'pc-on');
  const pin = parentalSt && parentalSt.hasPin ? null : await choosePin();
  if (!(parentalSt && parentalSt.hasPin) && !pin) return focusLater('#pc-on');
  parentalSet(pin ? { pin, on: true } : { on: true }, 'pc-on');
});
$('pc-level').addEventListener('click', (e) => {
  const b = e.target.closest('[data-level]');
  if (b) parentalSet({ level: b.dataset.level }, `pc-level [data-level="${b.dataset.level}"]`);
});
$('pc-pause').addEventListener('click', () => parentalSet({ pause: parentalSt && parentalSt.pausedUntil ? 0 : 120 }, 'pc-pause'));
$('pc-pin').addEventListener('click', async () => {
  const pin = await choosePin();
  if (pin) { await parentalSet({ pin }, 'pc-pin'); toast('The new PIN is saved.', 3000); } else focusLater('#pc-pin');
});
// Switched on or off, a new level, or paused: Home's rows and the music pages show what now suits.
tv.onParentalChanged((st) => {
  renderParental(st);
  if (typeof musicState !== 'undefined') musicState.loaded = false;
  loadRows();
});
tv.parentalState().then(renderParental);
