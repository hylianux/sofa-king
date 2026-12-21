require('fs').mkdirSync(require('path').join(__dirname, 'out'), { recursive: true }); // (results, screenshots and test settings go in out/)
require('./quiet'); // (no sound from tests: see quiet.js)
// December 21, 2026 (owner): punctuation and accents on the search keyboard; Everything / Video /
// Music above the results; a studio by name ("rankin/bass") shows its films; Y back to the top of
// long lists everywhere (search results, a genre's list, Home's rows, Settings). Pretend TMDB and
// Deezer.
const path = require('path'); const fs = require('fs');
const { app, BaseWindow } = require('electron');
const UD = path.join(__dirname, 'out', 'userdata-search3');
fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
app.setPath('userData', UD);
const OUT = path.join(__dirname, 'out', 'search3.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };
fs.writeFileSync(path.join(UD, 'config.json'), JSON.stringify({ tmdbKey: 'eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJnb29kZ29vZGdvb2QifQ.c2lnbmF0dXJlc2lnbmF0dXJl', live: { iptvOrgAsked: true }, trailers: { home: false, page: false }, searchMine: false, onlyMine: false }));
const asked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  if (u.hostname === 'api.deezer.com') return J({ data: u.pathname === '/search/artist' ? [{ id: 7, name: 'Bass Band', nb_fan: 3 }] : [] });
  if (/musicbrainz|itunes|listenbrainz|last\.fm|lrclib/.test(u.hostname)) return J({});
  if (u.hostname !== 'api.themoviedb.org') return realFetch(url, opts);
  const p = u.pathname.replace('/3', '');
  const q = (u.searchParams.get('query') || '').toLowerCase();
  asked.push(`${p} ${q || u.searchParams.get('with_companies') || ''}`);
  const film = (id, title, pop) => ({ id, media_type: 'movie', title, release_date: '1970-12-01', popularity: pop, overview: '' });
  if (p === '/search/multi') {
    const n = q === 'many' ? 20 : q.includes('bass') ? 1 : 0;
    return J({ page: 1, total_pages: q === 'many' ? 3 : 1, results: Array.from({ length: n }, (_, i) => film(100 + i + (Number(u.searchParams.get('page')) - 1) * 20, q === 'many' ? `Many ${i + 1 + (Number(u.searchParams.get('page')) - 1) * 20}` : 'Bass Fishing Movie', 10 - i / 10)) });
  }
  if (p === '/search/company') {
    if (q.includes('rankin')) return J({ results: [{ id: 2000, name: 'Rankin/Bass Productions' }, { id: 2001, name: 'Rankin Bass Fan Club Films Society' }] });
    return J({ results: [] });
  }
  if (p.startsWith('/discover/')) {
    if (u.searchParams.get('with_companies') === '2000' && p === '/discover/movie' && u.searchParams.get('page') === '1') return J({ results: [film(13382, 'Rudolph the Red-Nosed Reindeer', 30), film(13400, 'Santa Claus Is Comin\' to Town', 25), film(13377, 'Frosty the Snowman', 28)] });
    if (u.searchParams.get('with_companies')) return J({ results: [] });
    if (u.searchParams.get('with_genres') || u.searchParams.get('with_keywords')) return J({ page: 1, total_pages: 1, results: Array.from({ length: 40 }, (_, i) => film(900 + i, `Genre Film ${i + 1}`, 40 - i)) });
    return J({ page: 1, total_pages: 1, results: Array.from({ length: 20 }, (_, i) => film(800 + i, `On Your Services ${i + 1}`, 30 - i)) }); // (Home's rows)
  }
  if (p === '/search/keyword') return J({ results: [] });
  if (/^\/watch\/providers\//.test(p)) return J({ results: [{ provider_id: 8, provider_name: 'Netflix' }, { provider_id: 15, provider_name: 'Hulu' }, { provider_id: 73, provider_name: 'Tubi TV' }] });
  if (/^\/(trending|movie|tv)\//.test(p) && /trending|popular|top_rated|now_playing|on_the_air/.test(p)) return J({ page: 1, total_pages: 1, results: Array.from({ length: 20 }, (_, i) => film(700 + i, `Popular ${i + 1}`, 50 - i)) });
  return J({ results: [], genres: [], page: 1, total_pages: 1 });
};
require(path.join(__dirname, '..', '..', 'main.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 40 && !BaseWindow.getAllWindows()[0]; i++) await wait(500);
    await wait(4500);
    const wc = BaseWindow.getAllWindows()[0].contentView.children[0].webContents;
    const js = (c) => wc.executeJavaScript(c);
    const key = async (k, ch) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k }); if (ch) wc.sendInputEvent({ type: 'char', keyCode: ch }); wc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(400); };
    const y = () => key('Space', ' ');
    const heads = () => js("[...document.querySelectorAll('#results .results-head')].map((h) => h.textContent)");
    const settle = async () => { for (let i = 0; i < 30 && (await js("document.querySelectorAll('#results-status .rs-part.busy').length")); i++) await wait(250); await wait(300); };

    // ---- the keyboard's punctuation page
    await js('openSearch(); 0'); await wait(500);
    await js("['r','a','n','k','i','n'].forEach((c) => [...document.querySelectorAll('#osk .key.letter')].find((k) => k.textContent === c).click()); 0");
    await js("document.getElementById('osk-symbols').click(); 0"); await wait(200);
    const page = await js("[...document.querySelectorAll('#osk .key.letter')].slice(0, 12).map((k) => k.textContent).join('')");
    check('the &?é key shows punctuation and accents', page === "&'-.,:!?/()#" && (await js("document.getElementById('osk-symbols').textContent")) === 'abc', page);
    await js("[...document.querySelectorAll('#osk .key.letter')].find((k) => k.textContent === '/').click(); document.getElementById('osk-symbols').click(); 0"); await wait(200);
    await js("['b','a','s','s'].forEach((c) => [...document.querySelectorAll('#osk .key.letter')].find((k) => k.textContent === c).click()); 0");
    check('…types a slash, and abc goes back to letters', (await js('search.query')) === 'rankin/bass', await js('search.query'));
    await settle();
    for (let i = 0; i < 20 && !(await heads()).includes('From Rankin/Bass'); i++) await wait(250);
    let h = await heads();
    const studio = await js("(() => { const hd = document.querySelector('#results .results-head.studio'); const out = []; for (let n = hd && hd.nextElementSibling; n && !n.matches('.results-head'); n = n.nextElementSibling) out.push(n.querySelector('.name')?.textContent); return out; })()");
    check('a studio by name: "From Rankin/Bass" with its films, most popular first', h.includes('From Rankin/Bass') && studio.join(' | ') === "Rudolph the Red-Nosed Reindeer | Frosty the Snowman | Santa Claus Is Comin' to Town", `${h.join(' | ')} :: ${studio.join(' | ')}`);
    check('…only the company named exactly that was used', asked.some((a) => /\/discover\/movie 2000$/.test(a)) && !asked.some((a) => /2001/.test(a)), asked.filter((a) => /discover|company/.test(a)).join(', '));
    check('…after the titles named after it', h.indexOf('Films and series') === 0 && h.indexOf('From Rankin/Bass') === 1, h.join(' | '));
    fs.writeFileSync(path.join(__dirname, 'out', 'search3-studio.png'), (await wc.capturePage()).toPNG());
    await js("setQuery('rankin'); 0"); await wait(400); await settle();
    // (the pretend company search still names Rankin/Bass for "rankin", but it isn't an exact name)
    check('part of a studio\'s name: no studio part', !(await heads()).some((x) => /^From /.test(x)), (await heads()).join(' | '));
    // A physical keyboard's punctuation too.
    await js("setQuery(''); 0");
    for (const [k, ch] of [['M', 'm'], ['/', '/'], ['A', 'a']]) await key(k, ch);
    check('a keyboard\'s punctuation types too', (await js('search.query')) === 'm/a', await js('search.query'));

    // ---- Everything / Video / Music
    await js("setQuery('bass'); 0"); await wait(400); await settle();
    check('Everything: films and music', (await heads()).some((x) => /^Music/.test(x)) && (await js("[...document.querySelectorAll('#results-status .rs-part')].length")) === 2, (await heads()).join(' | '));
    await js("document.querySelector('#search-what [data-what=\"video\"]').click(); 0"); await wait(400); await settle();
    let pills = await js("[...document.querySelectorAll('#results-status .rs-part')].map((p) => p.textContent)");
    check('Video: no music part', !(await heads()).some((x) => /^Music/.test(x)) && !pills.some((p) => /Music/.test(p)) && (await js("document.querySelectorAll('#results .card').length")) > 0, `${(await heads()).join(' | ')} / ${pills.join(', ')}`);
    await js("document.querySelector('#search-what [data-what=\"music\"]').click(); 0"); await wait(400); await settle();
    pills = await js("[...document.querySelectorAll('#results-status .rs-part')].map((p) => p.textContent)");
    check('Music: music only, with its own parts', (await js('search.music')) && pills.join(', ') === 'Nothing on your servers, Music catalogue' && (await heads()).includes('Artists') && !(await js("document.querySelectorAll('#results .card.movie').length")), `${pills.join(', ')} / ${(await heads()).join(' | ')}`);
    fs.writeFileSync(path.join(__dirname, 'out', 'search3-music.png'), (await wc.capturePage()).toPNG());
    await js('back(); openSearch(); 0'); await wait(500);
    check('opened again from Video: back on Video (the last video choice)', (await js('search.what')) === 'video' && (await js("document.querySelector('#search-what .chosen').dataset.what")) === 'video');
    await js("document.querySelector('#search-what [data-what=\"all\"]').click(); 0"); await wait(300);

    // ---- Y back to the top: search results
    await js("setQuery('many'); 0"); await wait(400); await settle();
    await js("(() => { const c = [...document.querySelectorAll('#results .card')]; c[c.length - 1].focus(); })(); 0"); await wait(700);
    const deep = await js("document.getElementById('results').scrollTop");
    await y();
    let at = await js("({ name: document.activeElement.querySelector?.('.name')?.textContent, top: document.getElementById('results').scrollTop, q: search.query })");
    check('Y in long search results: back to the first one, at the top (no space typed)', deep > 100 && at.name === 'Many 1' && at.top === 0 && at.q === 'many', `scrolled ${deep} → ${JSON.stringify(at)}`);
    await js("document.querySelector('#osk .key.letter').focus(); 0"); await y();
    check('Y on the keyboard is still a space', (await js('search.query')) === 'many ', JSON.stringify(await js('search.query')));

    // ---- a genre's list
    await js("back(); openMore({ title: 'Comedy', spec: { source: 'genre', genre: 'comedy', kind: 'all' } }, { eyebrow: 'Genre' }); 0"); await wait(2000);
    await js("(() => { const c = [...document.querySelectorAll('#more-grid .card')]; c[c.length - 1].focus(); })(); 0"); await wait(700);
    const deep2 = await js("document.getElementById('more-grid').scrollTop");
    await y();
    at = await js("({ name: document.activeElement.querySelector?.('.name')?.textContent, top: document.getElementById('more-grid').scrollTop })");
    check('Y in a genre\'s list: back to the first title, at the top', deep2 > 100 && at.top === 0 && /Genre Film 1$/.test(at.name || ''), `scrolled ${deep2} → ${JSON.stringify(at)}`);

    // ---- Home's rows
    await js('back(); 0'); await wait(400); await js("setView('home'); 0"); await wait(1500);
    const rows = await js("document.querySelectorAll('#rows .row:not(.ghost):not(.skeleton)').length");
    if (rows >= 3) {
      await js("document.querySelector('#rows .row.active .card, #rows .row .card').focus(); 0"); await wait(400);
      await y(); await wait(400);
      check('Y on the first row does nothing (doesn\'t open the title)', (await js('screen')) === 'home');
      await key('Down'); await wait(400); await key('Down'); await wait(900);
      const desc = "(() => { const a = document.activeElement; const r = a.closest('.row'); return [a.tagName, a.className, a.id, (a.textContent || '').trim().slice(0, 20), r ? [...document.querySelectorAll('#rows .row')].indexOf(r) : 'no row', r ? r.className : '', screen, view]; })()";
      log.push('     before Y: ' + JSON.stringify(await js(desc)));
      check('the hint shows down Home\'s rows', !(await js("document.getElementById('hint-top').hidden")));
      await y();
      log.push('     after Y: ' + JSON.stringify(await js(desc)));
      const r = await js("cardsRows().indexOf(document.activeElement.closest('.row'))");
      check('Y down Home\'s rows: back to the first row', r === 0, String(r));
    } else check('Home has rows to try', false, `${rows}: ${[...new Set(asked.map((a) => a.split(' ')[0]))].join(', ')}`);

    // ---- Settings
    await js("openSettings({ tab: 'controller' }); 0"); await wait(900);
    const sItems = await js("(() => { const items = [...document.querySelectorAll('#screen-settings [data-nav]')].filter((n) => n.offsetParent && !n.closest('[data-zone=\"column\"]') && !n.closest('.s-tabs, #s-tabs, .tabs')); if (!items.length) return 0; items[items.length - 1].focus(); return items.length; })()"); await wait(700);
    const before = await js("(() => { let x = document.activeElement.parentElement; while (x && !(x.scrollHeight > x.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(x).overflowY))) x = x.parentElement; return x ? x.scrollTop : -1; })()");
    await y();
    const after = await js("(() => { let x = document.activeElement.parentElement; while (x && !(x.scrollHeight > x.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(x).overflowY))) x = x.parentElement; return { top: x ? x.scrollTop : -1, text: document.activeElement.textContent.trim().slice(0, 30) }; })()");
    check('Y in a long Settings section: back to its top', before > 0 && after.top === 0, `${sItems} items, scrolled ${before} → ${JSON.stringify(after)}`);
  } catch (err) { check('test ran', false, err.stack); }
  app.exit(0);
});
