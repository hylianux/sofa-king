require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Search also finds titles about what you typed: TMDB keywords holding every word ("ted bundy",
// not "serial killer"), their films and shows under "About “…”" after the titles named after it,
// those whose description mentions it first; titles already found by name aren't repeated; with
// "Only what's on your services" on, the About part is filtered too. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-searchabout');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'searchabout.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, trailers: { home: false, page: false }, searchMine: false, myServices: ['netflix'] }));
const asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  // (Music search runs alongside: the catalogue answers nothing here.)
  if (/deezer|musicbrainz|itunes|listenbrainz|last\.fm/.test(u.hostname)) return new Response(JSON.stringify({ data: [] }), { headers: { 'content-type': 'application/json' } });
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  const pv = (list) => list.map((n) => ({ provider_name: n }));
  if (p === '/search/multi') return J({ page: 1, total_pages: 1, results: [{ media_type: 'movie', id: 31, title: 'Ted Bundy', release_date: '2002-01-01', overview: 'The killer.' }] });
  if (p === '/search/keyword') return J({ results: [{ id: 900, name: 'ted bundy' }, { id: 901, name: 'serial killer' }, { id: 902, name: 'ted' }] });
  if (/^\/discover\//.test(p)) {
    asked.push(`${p} ${u.searchParams.get('with_keywords')}`);
    if (p === '/discover/movie') return J({ page: 1, total_pages: 1, results: [
      { id: 31, title: 'Ted Bundy', release_date: '2002-01-01', overview: 'The killer.', popularity: 9 },
      { id: 33, title: 'Extremely Wicked', release_date: '2019-01-01', overview: 'A single mother falls for a charming man.', popularity: 50 },
      { id: 32, title: 'Conversations', release_date: '2019-01-01', overview: 'Tapes recorded with Ted Bundy on death row.', popularity: 5 },
    ] });
    return J({ page: 1, total_pages: 1, results: [{ id: 34, name: 'Falling for a Killer', first_air_date: '2020-01-01', overview: "The women in Ted Bundy's life tell their story.", popularity: 1 }] });
  }
  // Where to watch: only the documentary series is on Netflix; 31 is on Netflix too.
  if (p === '/tv/34/watch/providers' || p === '/movie/31/watch/providers') return J({ results: { US: { flatrate: pv(['Netflix']) } } });
  if (/\/watch\/providers$/.test(p)) return J({ results: { US: { flatrate: pv(['Hulu']) } } });
  if (/^\/watch\/providers\//.test(p)) return J({ results: [{ provider_id: 8, provider_name: 'Netflix' }, { provider_id: 15, provider_name: 'Hulu' }] });
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const parts = () => js("[...document.querySelectorAll('#results > *')].map((n) => n.matches('.results-head') ? '# ' + n.textContent : (n.querySelector('.name, .title, h3, strong')?.textContent || n.textContent).trim().slice(0, 24))");
    asked.length = 0; // (Home's rows asked at start)
    await js("openSearch(); setQuery('Ted Bundy'); 0"); await wait(2000);
    let p = await parts();
    log.push('     ' + p.join(' | '));
    check('only the keyword holding both words is used', asked.length === 2 && asked.every((a) => / 900$/.test(a)), asked.join(', '));
    const at = (t) => p.findIndex((x) => x.startsWith(t));
    check('named after it first, then an About part', at('# Films and series') === 0 && /^Ted Bundy/.test(p[1]) && at('# About “Ted Bundy”') === 2, p.join(' | '));
    check('About: descriptions that mention it first (by popularity), then the rest', at('Conversations') === 3 && at('Falling for a Killer') === 4 && at('Extremely Wicked') === 5, p.join(' | '));
    check('the title found by name isn\'t repeated', p.filter((x) => /^Ted Bundy/.test(x)).length === 1);
    fs.writeFileSync(path.join(__dirname, 'out', 'searchabout.png'), (await wc.capturePage()).toPNG());
    // A search with no matching keyword: just the named ones, no About heading.
    asked.length = 0;
    await js("setQuery('Xyzzy'); 0"); await wait(1500);
    check('no matching keyword: no About part, nothing else asked', !(await parts()).some((x) => /^# About/.test(x)) && !asked.length);
    // Only what's on your services: the About part is filtered too.
    await js("setQuery(''); 0"); await wait(200);
    await js("document.getElementById('search-mine').click(); 0"); await wait(300);
    await js("setQuery('Ted Bundy'); 0"); await wait(2500);
    p = await parts();
    log.push('     ' + p.join(' | '));
    check('with only your services: About keeps the Netflix series, drops the Hulu films', at('Falling for a Killer') > at('# About “Ted Bundy”') && at('# About “Ted Bundy”') > 0 && !p.some((x) => /Conversations|Extremely/.test(x)) && /2 not on your services hidden/.test(await js("document.getElementById('results-label').textContent")), p.join(' | ') + ' / ' + await js("document.getElementById('results-label').textContent"));
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
