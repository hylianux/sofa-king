require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Search finds episodes: "simpsons cruise" shows The Simpsons under "Episodes about “cruise”" (part
// of what you typed names the show, the rest is found in its episodes' titles and descriptions),
// choosing it lists those episodes (named in the title first), and an episode opens the show's
// page saying which one. Music shows in the same search, last. Pretend TMDB and Deezer.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-searchepisodes');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'searchepisodes.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, trailers: { home: false, page: false }, searchMine: false }));
const ep = (n, name, overview) => ({ episode_number: n, name, overview, air_date: '1995-01-01' });
const SEASONS = {
  1: [ep(1, 'Pilot', 'The family gets a dog.'), ep(2, 'Bart the Genius', 'Bart cheats on a test.')],
  2: [ep(5, 'Boat Trip', 'The family goes on a cruise ship and Homer gets lost.'), ep(6, 'Lisa\'s Pony', 'Lisa wants a pony.')],
  3: [ep(1, 'Cruise Control', 'Marge takes the wheel.')],
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.deezer.com') {
    if (u.pathname === '/search/artist') return J({ data: [{ id: 7, name: 'Cruise Simpsons Band', nb_fan: 10 }] });
    return J({ data: [] });
  }
  if (/musicbrainz|itunes|listenbrainz|last\.fm|lrclib/.test(u.hostname)) return J({});
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const q = (u.searchParams.get('query') || '').toLowerCase();
  if (p === '/search/multi') return J({ page: 1, total_pages: 1, results: [] });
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
    const parts = () => js("[...document.querySelectorAll('#results > *')].map((n) => n.matches('.results-head') ? '# ' + n.textContent : (n.querySelector('.name')?.textContent || '') + ' / ' + (n.querySelector('.sub')?.textContent || ''))");
    await js("openSearch(); setQuery('Simpsons cruise'); 0");
    let p = [];
    for (let i = 0; i < 20 && !p.some((x) => /Episodes about/.test(x)); i++) { await wait(500); p = await parts(); }
    await wait(1000); p = await parts();
    log.push('     ' + p.join(' | '));
    const at = (re) => p.findIndex((x) => re.test(x));
    check('the show comes up under "Episodes about “cruise”"', at(/^# Episodes about “cruise”$/) === 0 && /^The Simpsons \/ 2 episodes about “cruise”/.test(p[1]), p.slice(0, 3).join(' | '));
    check('a show named after the other words, without them in its episodes, isn\'t listed', !p.some((x) => /Cruise Life/.test(x)));
    check('music comes after, under its own heading', at(/^# Music · artists$/) > 1 && /^Cruise Simpsons Band/.test(p[at(/^# Music · artists$/) + 1] || ''), p.join(' | '));
    check('the label says results, not nothing found', /^Results for/.test(await js("document.getElementById('results-label').textContent")));
    fs.writeFileSync(path.join(__dirname, 'out', 'searchepisodes.png'), (await wc.capturePage()).toPNG());
    await js("document.querySelector('#results .card.ep-found').click(); 0"); await wait(800);
    const rows = await js("[...document.querySelectorAll('#ef-list .ep-row')].map((r) => r.querySelector('.num').textContent + ' ' + r.querySelector('.ep-name').textContent)");
    check('choosing it lists the episodes, title matches first', (await js('screen')) === 'epfound' && rows.join(', ') === 'S3 E1 Cruise Control, S2 E5 Boat Trip', `${await js('screen')}: ${rows.join(', ')}`);
    check('the first episode is lit', /Cruise Control/.test(await js("document.activeElement.textContent")));
    fs.writeFileSync(path.join(__dirname, 'out', 'searchepisodes-list.png'), (await wc.capturePage()).toPNG());
    await js("document.querySelectorAll('#ef-list .ep-row')[1].click(); 0"); await wait(2500);
    const st = await js("document.getElementById('d-status').hidden ? '' : document.getElementById('d-status').textContent");
    check('an episode opens the show\'s page, saying which episode', (await js('screen')) === 'detail' && /The Simpsons/.test(await js("document.getElementById('d-title').textContent")) && /Season 2, episode 5: Boat Trip/.test(st), `${await js('screen')} / ${st}`);
    await js('back(); 0'); await wait(500);
    check('B goes back to the episode list', (await js('screen')) === 'epfound');
    // One word: no episode search.
    await js("back(); setQuery('cruise'); 0"); await wait(2500);
    check('one word: no episode part', !(await parts()).some((x) => /Episodes about/.test(x)));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
