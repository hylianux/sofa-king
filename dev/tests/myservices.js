require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// Your streaming services (Settings → Setup → Your services): a switch per paid service, free ones
// always count. A genre's list asks TMDB only for what's on your services (and free ones), with
// "Only what's on your services" on to start; off asks for everything, and that's remembered.
// The setup wizard's second step is this section. Pretend TMDB.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-myservices');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'myservices.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, trailers: { home: false, page: false } }));
// TMDB's provider ids: Netflix 8, Hulu 15, Disney+ 337, Tubi 73 (free), Pluto TV 300 (free).
const PROVIDERS = [{ provider_id: 8, provider_name: 'Netflix' }, { provider_id: 15, provider_name: 'Hulu' }, { provider_id: 337, provider_name: 'Disney Plus' }, { provider_id: 73, provider_name: 'Tubi TV' }, { provider_id: 300, provider_name: 'Pluto TV' }];
const asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const p = u.pathname.replace('/3', '');
  if (/^\/watch\/providers\//.test(p)) return J({ results: PROVIDERS });
  // Title pages: 21 is on Hulu, Netflix, Disney+ and free on Tubi; 22 only on Hulu.
  const pv = (list) => list.map((n) => ({ provider_name: n }));
  if (p === '/movie/21') return J({ id: 21, title: 'Everywhere Film', release_date: '2001-01-01', runtime: 90, vote_count: 0, 'watch/providers': { results: { US: { flatrate: pv(['Hulu', 'Netflix', 'Disney Plus']), free: pv(['Tubi TV']) } } } });
  if (p === '/search/multi' && u.searchParams.get('query') === 'hulu') return J({ page: 1, total_pages: 1, results: [{ media_type: 'movie', id: 22, title: 'Hulu Film', release_date: '2001-01-01', vote_count: 9 }] });
  if (p === '/search/multi') return J({ page: 1, total_pages: 1, results: [{ media_type: 'movie', id: 21, title: 'Everywhere Film', release_date: '2001-01-01', vote_count: 9 }, { media_type: 'movie', id: 22, title: 'Hulu Film', release_date: '2001-01-01', vote_count: 9 }, { media_type: 'person', id: 5, name: 'Film Person', known_for: [] }] });
  if (p === '/movie/21/watch/providers') return J({ results: { US: { flatrate: pv(['Hulu', 'Netflix']) } } });
  if (p === '/movie/22/watch/providers') return J({ results: { US: { flatrate: pv(['Hulu']) } } });
  if (p === '/movie/22') return J({ id: 22, title: 'Hulu Film', release_date: '2001-01-01', runtime: 90, vote_count: 0, 'watch/providers': { results: { US: { flatrate: pv(['Hulu']) } } } });
  if (/^\/discover\//.test(p)) {
    asked.push({ path: p, providers: u.searchParams.get('with_watch_providers'), how: u.searchParams.get('with_watch_monetization_types'), genres: u.searchParams.get('with_genres') });
    return J({ page: 1, total_pages: 1, results: [{ id: 11, title: 'A Film', release_date: '2001-01-01', vote_count: 100, poster_path: '/x.jpg' }] });
  }
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ids = (s) => (s || '').split('|').map(Number).sort((a, b) => a - b).join(',');
app.whenReady().then(async () => {
  try {
    await wait(5000);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const genreAsk = () => asked.filter((a) => a.genres === '28').pop();
    const open = async () => { asked.length = 0; await js("openMore({ title: 'Action', spec: { source: 'genre', genre: 'action' } }, { eyebrow: 'Genre' }); 0"); await wait(2000); };

    // Not picked yet: every service counts.
    await open();
    check('the list\'s switch shows, on to start', await js("!document.getElementById('more-mine').hidden && document.getElementById('more-mine').classList.contains('on')"));
    check('not picked yet: every service asked for', ids(genreAsk()?.providers) === '8,15,73,300,337' && /flatrate/.test(genreAsk()?.how) && !/rent|buy/.test(genreAsk()?.how), JSON.stringify(genreAsk()));

    // Settings: a switch per paid service, all on; free ones named.
    await js("openSettings({ tab: 'setup' }); showSettingsGroup && 0"); await wait(400);
    await js("setSettingsTab('setup'); [...document.querySelectorAll('.s-rail .rail-item')].find((r) => r.textContent.trim() === 'Your services')?.click(); 0"); await wait(600);
    const names = await js("[...document.querySelectorAll('#my-services .toggle')].map((b) => b.textContent.trim() + (b.classList.contains('on') ? '+' : '-'))");
    check('a switch for each paid service, all on', names.length >= 8 && names.every((n) => n.endsWith('+')) && names.some((n) => /^Netflix/.test(n)) && !names.some((n) => /Tubi|Pluto/.test(n)), names.join(' '));
    check('free ones named as always counting, live TV not', /Tubi.*Pluto/.test(await js("document.getElementById('my-free').textContent")) && /Live TV doesn't count/.test(await js("document.getElementById('my-free').textContent")));
    check('nothing wider than the section', await js("(() => { const g = document.getElementById('my-services').closest('.s-group'); return g.scrollWidth <= g.clientWidth + 1; })()"));
    await js("(() => { const t = document.querySelector('#my-services .toggle'); const g = t.closest('.s-group'); goToSetting({ tab: 'setup', group: g, target: t }); })(); 0"); await wait(700);
    fs.writeFileSync(path.join(__dirname, 'out', 'myservices-settings.png'), (await wc.capturePage()).toPNG());
    check('says nothing\'s been picked yet', await js("!document.getElementById('my-note').hidden"));
    // Only Netflix: switch every other one off (the way a press does).
    for (const id of await js("[...document.querySelectorAll('#my-services .toggle')].map((b) => b.dataset.id).filter((id) => id !== 'netflix')")) {
      await js(`document.querySelector('#my-services [data-id="${id}"]').click(); 0`); await wait(250);
    }
    const saved = JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).myServices;
    check('saved: only Netflix', JSON.stringify(saved) === '["netflix"]', JSON.stringify(saved));
    check('the switches show it', (await js("[...document.querySelectorAll('#my-services .toggle.on')].map((b) => b.dataset.id).join()")) === 'netflix');

    await open();
    fs.writeFileSync(path.join(__dirname, 'out', 'myservices-list.png'), (await wc.capturePage()).toPNG());
    check('the list asks for Netflix and the free ones only', ids(genreAsk()?.providers) === '8,73,300', JSON.stringify(genreAsk()));
    await js("document.getElementById('more-mine').click(); 0"); await wait(1500);
    check('switched off: no services filter', genreAsk() && !genreAsk().providers, JSON.stringify(genreAsk()));
    check('...and that\'s remembered', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).onlyMine === false);
    await open();
    check('next time the list opens with it off', await js("!document.getElementById('more-mine').classList.contains('on')") && !genreAsk()?.providers);
    asked.length = 0;
    await js("document.getElementById('more-mine').click(); 0"); await wait(1500);
    // (TMDB's answer for the filtered list is still in the app's 30-minute cache: no new ask is fine.)
    check('on again: filtered again', (await js('more.mine')) && (!genreAsk() || ids(genreAsk().providers) === '8,73,300') && JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).onlyMine === true);
    // Lists that aren't genres don't get it.
    await js("openMore({ title: 'Trending', spec: { source: 'trending' } }); 0"); await wait(1200);
    check('not on other lists', await js("document.getElementById('more-mine').hidden"));
    // A title's page: your services first (Netflix, then free Tubi), then the ones you don't have.
    const watchBtns = () => js("[...document.querySelectorAll('#d-watch .watch-btn')].map((b) => b.textContent.trim() + (b.classList.contains('not-yours') ? ' (dim)' : ''))");
    await js("openDetail({ kind: 'movie', id: 21, title: 'Everywhere Film' }); 0"); await wait(1500);
    let wb = await watchBtns();
    log.push('     ' + wb.join(' | '));
    check('a title\'s page: yours first (Netflix, free Tubi), then Hulu and Disney+', /^Netflix/.test(wb[0]) && /^Tubi/.test(wb[1]) && /^Hulu/.test(wb[2]) && /^Disney/.test(wb[3]), wb.join(' | '));
    check('...the others say they aren\'t yours, and are quieter', /Not one of yours/.test(wb[2]) && /\(dim\)$/.test(wb[2]) && /\(dim\)$/.test(wb[3]) && !/\(dim\)|Not one/.test(wb[0] + wb[1]));
    check('...the lit button is your service', /^Netflix/.test(await js('document.activeElement.textContent.trim()')) && (await js("document.getElementById('d-watch-label').textContent")) === 'Watch on');
    fs.writeFileSync(path.join(__dirname, 'out', 'myservices-title.png'), (await wc.capturePage()).toPNG());
    await js("openDetail({ kind: 'movie', id: 22, title: 'Hulu Film' }); 0"); await wait(1500);
    wb = await watchBtns();
    check('only on a service you don\'t have: still shown, and the heading says so', /^Hulu.*Not one of yours/.test(wb[0]) && /Not on your services/.test(await js("document.getElementById('d-watch-label').textContent")), wb.join(' | '));
    // Search: only what's on your services (people kept), on to start; off shows the rest.
    const results = () => js("[...document.querySelectorAll('#results .card')].map((c) => c.textContent.trim().slice(0, 20))");
    await js("openSearch(); setQuery('film'); 0"); await wait(1800);
    let rs = await results();
    check('search: on to start', await js("document.getElementById('search-mine').classList.contains('on') && !!document.getElementById('search-mine').offsetParent"));
    check('...Hulu-only film left out, Netflix film and the person kept', rs.some((t) => /Everywhere/.test(t)) && rs.some((t) => /Person/.test(t)) && !rs.some((t) => /Hulu Film/.test(t)), rs.join(' | '));
    check('...and it says one is hidden', /1 not on your services hidden/.test(await js("document.getElementById('results-label').textContent")), await js("document.getElementById('results-label').textContent"));
    fs.writeFileSync(path.join(__dirname, 'out', 'myservices-search.png'), (await wc.capturePage()).toPNG());
    // Some left out: a line saying so, with "Search every service" (owner, December 21).
    check('some left out: says so, with Search every service', await js("(() => { const n = document.querySelector('#results .everywhere'); return !!n && /1 more title isn’t on your services/.test(n.textContent) && /Search every service/.test(n.textContent); })()"), await js("document.querySelector('#results .everywhere')?.textContent || 'none'"));
    // Nothing left: says for sure, and the button searches every service just this once.
    await js("setQuery('hulu'); 0"); await wait(1800);
    check('nothing on yours: says for sure it isn\'t on any of your services', await js("/Not on any of your services/.test(document.querySelector('#results .everywhere.big')?.textContent || '') && !/Nothing found/.test(document.getElementById('results-label').textContent)"), await js("document.getElementById('results').textContent.slice(0, 200)"));
    fs.writeFileSync(path.join(__dirname, 'out', 'myservices-notmine.png'), (await wc.capturePage()).toPNG());
    await js("document.querySelector('#results .everywhere .pill').focus(); 0");
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); wc.sendInputEvent({ type: 'char', keyCode: '\r' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); await wait(1800);
    rs = await results();
    check('Search every service: the Hulu film shows, the switch still on', rs.some((t) => /Hulu Film/.test(t)) && await js("document.getElementById('search-mine').classList.contains('on')") && /every service/.test(await js("document.getElementById('results-label').textContent")), rs.join(' | '));
    check('...with a way back to only yours', await js("/Only my services/.test(document.querySelector('#results .everywhere')?.textContent || '')"));
    await js("setQuery('film'); 0"); await wait(1800);
    check('a new search: back to only yours', !(await results()).some((t) => /Hulu Film/.test(t)), (await results()).join(' | '));
    await js("document.getElementById('search-mine').click(); 0"); await wait(1500);
    rs = await results();
    check('switched off: the Hulu film shows, nothing hidden', rs.some((t) => /Hulu Film/.test(t)) && !/hidden/.test(await js("document.getElementById('results-label').textContent")), rs.join(' | '));
    check('...remembered', JSON.parse(fs.readFileSync(path.join(UD, 'config.json'), 'utf8')).searchMine === false);
    await js("document.getElementById('search-mine').click(); 0"); await wait(1500);
    // The controller reaches it: Up from the first result to the bar above (Everything / Video /
    // Music), then Right along it.
    await js("document.querySelector('#results .card').focus(); 0");
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Up' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Up' }); await wait(300);
    for (let i = 0; i < 4 && (await js('document.activeElement.id')) !== 'search-mine'; i++) { wc.sendInputEvent({ type: 'keyDown', keyCode: 'Right' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Right' }); await wait(300); }
    check('Up from the first result, then Right, reaches the switch', (await js('document.activeElement.id')) === 'search-mine', await js('document.activeElement.id'));
    await js("go('home'); 0"); await wait(300);
    // The wizard: step 2.
    await js('startWizard(); 0'); await wait(800);
    await js("document.getElementById('wiz-next').click(); 0"); await wait(800);
    check('the wizard\'s step 2 is Your services', await js("(() => { const i = document.querySelector('.wiz-intro'); return Boolean(i) && i.closest('.s-group').dataset.name === 'Your services' && /Step 2 of 12/.test(i.textContent); })()"));
    fs.writeFileSync(path.join(__dirname, 'out', 'myservices.png'), (await wc.capturePage()).toPNG());
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
