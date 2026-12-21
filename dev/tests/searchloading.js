require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Search says what it's still looking for (owner, December 21, 2026: "I'm never sure if my results
// returned nothing or if sofa king is still looking"): a pill per part (films and live TV, episodes,
// music) going from looking to found or none, stand-in cards meanwhile, old results dimmed while a
// new search looks, and "Nothing found" only once every part is back. Slow pretend TMDB and Deezer.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-searchloading');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'searchloading.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, trailers: { home: false, page: false }, searchMine: false }));
const ep = (n, name, overview) => ({ episode_number: n, name, overview, air_date: '1995-01-01' });
const SEASONS = {
  1: [ep(1, 'Pilot', 'The family gets a dog.'), ep(2, 'Bart the Genius', 'Bart cheats on a test.')],
  2: [ep(5, 'Boat Trip', 'The family goes on a cruise ship and Homer gets lost.'), ep(6, 'Lisa\'s Pony', 'Lisa wants a pony.')],
  3: [ep(1, 'Cruise Control', 'Marge takes the wheel.')],
};
const slow = { films: 0, episodes: 0, music: 0 };
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.deezer.com') await nap(slow.music);
  if (/^\/3\/(search\/multi|search\/keyword)/.test(u.pathname)) await nap(slow.films);
  if (/^\/3\/tv\/456/.test(u.pathname)) await nap(slow.episodes);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.deezer.com') {
    if (u.pathname === '/search/artist' && /cruise/i.test(u.searchParams.get('q') || '')) return J({ data: [{ id: 7, name: 'Cruise Simpsons Band', nb_fan: 10 }] });
    return J({ data: [] });
  }
  if (/musicbrainz|itunes|listenbrainz|last\.fm|lrclib/.test(u.hostname)) return J({});
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const q = (u.searchParams.get('query') || '').toLowerCase();
  if (p === '/search/multi') return J({ page: 1, total_pages: 1, results: q.includes('cruise') ? [{ id: 77, media_type: 'movie', title: 'Cruise Ship Film', release_date: '2001-01-01', popularity: 5 }] : [] });
  if (p === '/search/keyword') return J({ results: [] });
  if (p === '/search/tv') {
    if (q === 'simpsons') return J({ results: [{ id: 456, name: 'The Simpsons', first_air_date: '1989-12-17', overview: 'A family.', popularity: 99 }] });
    if (q === 'cruise') return J({ results: [{ id: 999, name: 'Cruise Life', first_air_date: '2010-01-01', overview: 'Ships.' }] });
    return J({ results: [] });
  }
  if (p === '/tv/456') return J({ id: 456, name: 'The Simpsons', first_air_date: '1989-12-17', overview: 'A family.', genres: [], seasons: [0, 1, 2, 3].map((n) => ({ season_number: n })) });
  if (p === '/tv/999') return J({ id: 999, name: 'Cruise Life', seasons: [{ season_number: 1 }] });
  const m = /^\/tv\/456\/season\/(\d+)$/.exec(p);
  if (m) return J({ episodes: (SEASONS[m[1]] || []).map((e) => ({ ...e, season_number: Number(m[1]) })) });
  if (p === '/tv/999/season/1') return J({ episodes: [{ ...ep(1, 'Sailing', 'Simple sailing.'), season_number: 1 }] });
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const state = () => js(`({ label: document.getElementById('results-label').textContent,
      pills: [...document.querySelectorAll('#results-status .rs-part')].map((p) => ({ busy: 'looking', got: 'found', nil: 'none' })[p.className.replace('rs-part ', '')] + ':' + p.textContent),
      shown: !document.getElementById('results-status').hidden,
      standIns: document.querySelectorAll('#results .card.skeleton').length,
      heads: [...document.querySelectorAll('#results .results-head')].map((h) => h.textContent),
      stale: document.getElementById('results').classList.contains('stale'),
      real: document.querySelectorAll('#results .card:not(.skeleton)').length })`);
    const shot = async (n) => fs.writeFileSync(path.join(__dirname, 'out', `searchloading-${n}.png`), (await wc.capturePage()).toPNG());

    // Everything slow: at first, every part is looking, with stand-ins.
    Object.assign(slow, { films: 2500, episodes: 5000, music: 7000 });
    await js("openSearch(); setQuery('Simpsons cruise'); 0"); await wait(1300);
    let s = await state();
    check('while looking: the heading says so', /^Looking for “Simpsons cruise”…$/.test(s.label), s.label);
    check('…a pill per part, each looking', s.shown && s.pills.join(', ') === 'looking:Films, series and live TV, looking:Episodes, looking:Music', s.pills.join(', '));
    check('…and stand-in cards where the results will go', s.standIns >= 6 && s.real === 0, JSON.stringify(s));
    await shot('1-looking');
    // Films back: the rest still looking, with stand-ins in their places.
    for (let i = 0; i < 20 && (await state()).pills[0]?.startsWith('looking'); i++) await wait(250);
    await wait(300); s = await state();
    check('films back: its pill ticked, the others still looking', /^found:/.test(s.pills[0]) && /^looking:/.test(s.pills[1]) && /^looking:/.test(s.pills[2]), s.pills.join(', '));
    check('…with "Looking for episodes…" above the films and "Looking for music…" at the end', s.heads[0] === 'Looking for episodes…' && s.heads[1] === 'Films and series' && s.heads[s.heads.length - 1] === 'Looking for music…', s.heads.join(' | '));
    check('…and the heading says results', /^Results for/.test(s.label), s.label);
    await shot('2-partly');
    const hs = await js("[...document.querySelectorAll('#results-status .rs-part')].map((p) => Math.round(p.getBoundingClientRect().height))");
    check('…the pills all the same height', new Set(hs).size === 1, hs.join(','));
    // Everything back.
    for (let i = 0; i < 40 && (await state()).pills.some((p) => p.startsWith('looking')); i++) await wait(250);
    await wait(400); s = await state();
    check('all back: every pill ticked, no stand-ins left', s.pills.every((p) => p.startsWith('found:')) && s.standIns === 0, `${s.pills.join(', ')} / ${s.standIns}`);
    check('…the episodes above the films, the music last', /^Episodes about/.test(s.heads[0]) && s.heads[1] === 'Films and series' && /^Music/.test(s.heads[s.heads.length - 1]), s.heads.join(' | '));
    await shot('3-done');

    // A new search with the old results still showing: they dim until the new ones come.
    Object.assign(slow, { films: 2000, episodes: 0, music: 4000 });
    await js("setQuery('nothing here'); 0"); await wait(1000);
    s = await state();
    check('a new search: the old results dimmed meanwhile', s.stale && s.real > 0, JSON.stringify(s));
    // Nothing found by films: "Still looking" while music is out, then "Nothing found".
    for (let i = 0; i < 20 && (await state()).pills[0]?.startsWith('looking'); i++) await wait(250);
    await wait(300); s = await state();
    check('nothing yet but music still out: "Still looking", not "Nothing found"', /^Still looking for “nothing here”…$/.test(s.label) && !s.stale, s.label);
    await shot('4-still');
    for (let i = 0; i < 30 && (await state()).pills.some((p) => p.startsWith('looking')); i++) await wait(250);
    await wait(300); s = await state();
    check('all back with nothing: "Nothing found", each part saying none', /^Nothing found for “nothing here”$/.test(s.label) && s.pills.join(', ') === 'none:No films, series or channels, none:No episodes, none:No music' && s.standIns === 0, `${s.label} / ${s.pills.join(', ')}`);
    await shot('5-nothing');

    // One word: no episodes pill. Music side: no pills.
    Object.assign(slow, { films: 0, episodes: 0, music: 0 });
    await js("setQuery('cruise'); 0"); await wait(2000);
    s = await state();
    check('one word: no episodes pill', s.pills.length === 2 && !s.pills.some((p) => /Episodes/.test(p)), s.pills.join(', '));
    // The Music side's search: its own two parts, your servers and the catalogue.
    Object.assign(slow, { music: 3000 });
    await js("back(); openSearch({ music: true }); setQuery('cruise band'); 0"); await wait(1600);
    s = await state();
    check('Music side: pills for your servers and the catalogue; the slow catalogue still looking', s.shown && /^(looking|none):(Your servers|Nothing on your servers)$/.test(s.pills[0]) && s.pills[1] === 'looking:Music catalogue', s.pills.join(', '));
    check('…with "Looking in the music catalogue…" holding its place', s.heads.includes('Looking in the music catalogue…') && s.standIns >= 4, s.heads.join(' | '));
    await shot('6-music');
    for (let i = 0; i < 30 && (await state()).pills.some((p) => p.startsWith('looking')); i++) await wait(250);
    await wait(300); s = await state();
    check('…then the catalogue ticked, its artists shown, no stand-ins left', s.pills[1] === 'found:Music catalogue' && s.heads.includes('Artists') && s.standIns === 0 && /^Results for/.test(s.label), `${s.pills.join(', ')} / ${s.heads.join(' | ')} / ${s.label}`);
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
