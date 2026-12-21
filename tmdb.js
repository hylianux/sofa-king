'use strict';

// TMDB lookups, run in the main process so the key never reaches a web page.
// Where-to-watch data comes from JustWatch via TMDB, and must be credited to JustWatch.

const API = 'https://api.themoviedb.org/3';
const CACHE_MS = 30 * 60 * 1000; // home rows refresh every half hour

function createTmdb({ getKey, getRegion, services, stores = [], getMine = () => null, log = { debug() {} } }) {
  const cache = new Map();
  // Each service, and (for some) the store that rents and sells its titles: Amazon for Prime Video,
  // the Apple TV store for Apple TV+, YouTube's own store.
  const matchers = services.map((s) => {
    const store = s.store && stores.find((x) => x.id === s.store);
    const sells = s.rentMatch || (store && store.match);
    return { id: s.id, free: Boolean(s.free), re: new RegExp(s.match || `^${s.name}`, 'i'), sellsAs: sells ? new RegExp(sells, 'i') : null, storeId: store ? store.id : null };
  });

  async function request(pathname, params, key) {
    const url = new URL(API + pathname);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const headers = { accept: 'application/json' };
    // A Read Access Token is a long JWT (has dots); a v3 API key is 32 hex characters.
    if (key.includes('.')) headers.Authorization = `Bearer ${key}`;
    else url.searchParams.set('api_key', key);
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw Object.assign(new Error('TMDB unreachable'), { code: 'failed' });
    }
    if (res.status === 401) throw Object.assign(new Error('TMDB rejected the key'), { code: 'bad-key' });
    if (!res.ok) throw Object.assign(new Error(`TMDB ${res.status}`), { code: 'failed' });
    return res.json();
  }

  async function get(pathname, params = {}) {
    const key = getKey();
    if (!key) throw Object.assign(new Error('No TMDB key'), { code: 'no-key' });
    const cacheKey = pathname + '?' + new URLSearchParams(params);
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.json;
    const json = await request(pathname, params, key);
    cache.delete(cacheKey);
    cache.set(cacheKey, { at: Date.now(), json });
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    return json;
  }

  // Checks a key before we save it: 'ok', 'bad-key' or 'failed'.
  async function validate(key) {
    try {
      await request('/authentication', {}, key);
      return 'ok';
    } catch (err) {
      return err.code === 'bad-key' ? 'bad-key' : 'failed';
    }
  }

  const year = (d) => (d ? d.slice(0, 4) : '');

  // One shape for movies, shows and people, whatever endpoint they came from.
  function card(item, kind = item.media_type) {
    if (kind === 'person') {
      return {
        kind, id: item.id, title: item.name, image: item.profile_path || null,
        sub: item.known_for_department || '',
      };
    }
    if (kind !== 'movie' && kind !== 'tv') return null;
    return {
      kind, id: item.id,
      title: item.title || item.name,
      image: item.poster_path || null,
      sub: [year(item.release_date || item.first_air_date), kind === 'tv' ? 'Series' : 'Film'].filter(Boolean).join(' · '),
      // For the big view at the top of Home.
      backdrop: item.backdrop_path || null,
      rating: item.vote_count > 20 ? Math.round(item.vote_average * 10) / 10 : null,
      overview: (item.overview || '').slice(0, 320),
      year: year(item.release_date || item.first_air_date),
    };
  }

  async function search(query) {
    return (await searchPage(query, 1)).items.slice(0, 30);
  }
  // One page of results (TMDB gives 20 at a time): { items, more }.
  // The first page also brings `about`: titles about what you typed rather than named after it.
  async function searchPage(query, page = 1) {
    const [json, about, studio] = await Promise.all([
      get('/search/multi', { query, include_adult: 'false', language: 'en-US', page: String(page) }),
      page === 1 ? aboutSearch(query).catch(() => []) : [],
      page === 1 ? studioSearch(query).catch(() => null) : null,
    ]);
    const items = json.results.map((r) => card(r)).filter(Boolean);
    const named = new Set(items.map((c) => `${c.kind}:${c.id}`));
    const fresh = (c) => !named.has(`${c.kind}:${c.id}`);
    const out = { items, about: about.filter(fresh), more: page < Math.min(json.total_pages || 1, 25) };
    if (studio) {
      studio.items = studio.items.filter(fresh);
      const inStudio = new Set(studio.items.map((c) => `${c.kind}:${c.id}`));
      out.about = out.about.filter((c) => !inStudio.has(`${c.kind}:${c.id}`));
      if (studio.items.length) out.studio = studio;
    }
    return out;
  }

  // A studio or company by name ("rankin bass"): TMDB's title search doesn't look at who made
  // things, so the companies whose name is what you typed (give or take "Productions" and the
  // like), and their films and shows, most popular first. Only an exact name counts, so ordinary
  // searches don't pick up some company that happens to share a word.
  const STUDIO_WORDS = /\b(productions?|pictures|studios?|entertainment|films?|animation|animated|company|co|inc|ltd|llc|television|tv|media|group|corporation|corp|the)\b/g;
  const studioCore = (s) => plain(s).replace(STUDIO_WORDS, ' ').replace(/\s+/g, ' ').trim();
  async function studioSearch(query) {
    const want = studioCore(query);
    if (want.length < 3) return null;
    const found = ((await get('/search/company', { query, page: '1' })).results || []).filter((c) => studioCore(c.name) === want).slice(0, 4);
    if (!found.length) return null;
    const ids = found.map((c) => c.id).join('|');
    const pages = await Promise.all(['movie', 'tv'].flatMap((k) => [1, 2].map((p) =>
      get(`/discover/${k}`, { ...base, with_companies: ids, sort_by: 'popularity.desc', 'vote_count.gte': '3', page: String(p) })
        .then((j) => (j.results || []).map((r) => ({ ...r, media_type: k }))).catch(() => []))));
    const seen = new Set();
    const items = pages.flat().sort((a, b) => (b.popularity || 0) - (a.popularity || 0)).map((r) => card(r)).filter((c) => {
      if (!c || seen.has(`${c.kind}:${c.id}`)) return false;
      seen.add(`${c.kind}:${c.id}`);
      return true;
    }).slice(0, 60);
    // (Its short name: "Rankin/Bass Productions" → "Rankin/Bass".)
    const name = found[0].name.replace(/[,.]?\s+(Productions?|Pictures|Studios?|Entertainment|Films?|Animation|Company|Inc\.?|Ltd\.?|LLC)\b.*$/i, '') || found[0].name;
    return { name, items };
  }

  // Titles about it: TMDB can't search descriptions, but it tags titles with keywords ("ted bundy",
  // "heist"), so the keywords that contain every word you typed, their films and shows, the ones
  // whose description mentions it first, then the most popular.
  const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  async function aboutSearch(query) {
    const words = plain(query).split(' ').filter((w) => w.length > 1);
    if (!words.length) return [];
    const has = (text) => { const t = ` ${plain(text)} `; return words.every((w) => t.includes(` ${w}`)); };
    const kws = ((await get('/search/keyword', { query, page: '1' })).results || []).filter((k) => has(k.name)).slice(0, 5);
    if (!kws.length) return [];
    const params = { ...base, with_keywords: kws.map((k) => k.id).join('|'), sort_by: 'popularity.desc', 'vote_count.gte': '3', page: '1' };
    const lists = await Promise.all(['movie', 'tv'].map((k) => get(`/discover/${k}`, params).then((j) => (j.results || []).map((r) => ({ ...r, media_type: k }))).catch(() => [])));
    const all = lists.flat().sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
    const said = (r) => has(r.overview) || has(r.title || r.name);
    return [...all.filter(said), ...all.filter((r) => !said(r))].map((r) => card(r)).filter(Boolean).slice(0, 40);
  }

  // Episodes about it ("simpsons cruise"): part of what you typed names a show, the rest is looked
  // for in that show's episode titles and descriptions. Each show found comes back with its
  // matching episodes, so the results show the series first and you drill into the episodes.
  // A show's episodes are kept for a day (a long series is one ask per season).
  const showEpisodes = new Map(); // tvId -> { at, list }
  async function episodesOf(tvId) {
    const hit = showEpisodes.get(tvId);
    if (hit && Date.now() - hit.at < 86_400_000) return hit.list;
    const d = await get(`/tv/${tvId}`, { language: 'en-US' });
    const seasons = (d.seasons || []).map((x) => x.season_number).filter((n) => n > 0).slice(0, 60);
    const list = [];
    for (let i = 0; i < seasons.length; i += 6) {
      const got = await Promise.all(seasons.slice(i, i + 6).map((n) => get(`/tv/${tvId}/season/${n}`, { language: 'en-US' }).catch(() => null)));
      for (const r of got) for (const e of (r && r.episodes) || []) {
        list.push({ season: e.season_number, episode: e.episode_number, name: e.name || '', overview: e.overview || '', still: e.still_path || null, air: e.air_date || '' });
      }
    }
    showEpisodes.delete(tvId);
    showEpisodes.set(tvId, { at: Date.now(), list });
    if (showEpisodes.size > 20) showEpisodes.delete(showEpisodes.keys().next().value);
    return list;
  }
  async function episodeSearch(query) {
    const words = plain(query).split(' ').filter((w) => w.length > 1);
    if (words.length < 2) return [];
    const starts = (text, ws) => { const t = ` ${plain(text)} `; return ws.every((w) => t.includes(` ${w}`)); };
    // Which words name the show: the longest run at the start, else at the end.
    const splits = [];
    for (let k = words.length - 1; k >= 1; k--) {
      splits.push({ show: words.slice(0, k), rest: words.slice(k) });
      splits.push({ show: words.slice(words.length - k), rest: words.slice(0, words.length - k) });
    }
    const out = [];
    const seen = new Set();
    for (const sp of splits) {
      if (out.length >= 3) break;
      const r = await get('/search/tv', { query: sp.show.join(' '), include_adult: 'false', language: 'en-US', page: '1' }).catch(() => null);
      const shows = ((r && r.results) || []).filter((x) => starts(x.name, sp.show) && !seen.has(x.id)).slice(0, 2);
      for (const show of shows) {
        seen.add(show.id);
        const eps = await episodesOf(show.id).catch(() => []);
        const found = eps.filter((e) => starts(`${e.name} ${e.overview}`, sp.rest));
        if (!found.length) continue;
        // Named in the episode's title first, then in order.
        found.sort((a, b) => (starts(b.name, sp.rest) - starts(a.name, sp.rest)) || (a.season - b.season) || (a.episode - b.episode));
        const c = card({ ...show, media_type: 'tv' });
        if (c) out.push({ show: c, words: sp.rest.join(' '), episodes: found.slice(0, 30) });
      }
      if (out.length) break; // (the longest name that found something wins)
    }
    return out;
  }

  // Can you stream it on your services (or a free one)? From TMDB's where-to-watch for your region.
  async function onYours(kind, id) {
    const r = await get(`/${kind}/${Number(id)}/watch/providers`, {});
    const where = (r.results && r.results[getRegion()]) || {};
    const names = [...(where.flatrate || []), ...(where.free || []), ...(where.ads || [])].map((p) => p.provider_name);
    return matchers.some((m) => yours(m) && names.some((n) => m.re.test(n)));
  }

  async function person(id) {
    const [info, credits] = await Promise.all([
      get(`/person/${id}`, { language: 'en-US' }),
      get(`/person/${id}/combined_credits`, { language: 'en-US' }),
    ]);
    const seen = new Set();
    const works = [...credits.cast, ...credits.crew]
      .filter((c) => (c.media_type === 'movie' || c.media_type === 'tv') && !seen.has(c.media_type + c.id) && seen.add(c.media_type + c.id))
      .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
      .slice(0, 40)
      .map((c) => card(c));
    return { name: info.name, works };
  }

  // TMDB's ids for your services, so lists can be filtered to them: the free ones, and the paid
  // ones you picked in Settings → Setup → Your services (all of them until you pick).
  const yours = (m) => { const picked = getMine(); return m.free || !Array.isArray(picked) || picked.includes(m.id); };
  async function providerIds() {
    const region = getRegion();
    const [movie, tv] = await Promise.all([
      get('/watch/providers/movie', { watch_region: region, language: 'en-US' }),
      get('/watch/providers/tv', { watch_region: region, language: 'en-US' }),
    ]);
    const ids = new Set();
    for (const p of [...movie.results, ...tv.results]) {
      if (matchers.some((m) => yours(m) && m.re.test(p.provider_name))) ids.add(p.provider_id);
    }
    return [...ids];
  }

  // ---------------------------------------------------------------- browsing pages
  //
  // Every list (a home row, its "More" grid, a genre) is described by a spec, and fetched a page
  // at a time: { items, more } where more says whether another page exists.

  const GENRES = {
    action: { name: 'Action', movie: 28, tv: 10759 },
    adventure: { name: 'Adventure', movie: 12, tv: 10759 },
    animation: { name: 'Animation', movie: 16, tv: 16 },
    comedy: { name: 'Comedy', movie: 35, tv: 35 },
    crime: { name: 'Crime', movie: 80, tv: 80 },
    documentary: { name: 'Documentary', movie: 99, tv: 99 },
    truecrime: { name: 'True crime', movie: '99,80', tv: '99,80' }, // documentaries about crime (both genres)
    drama: { name: 'Drama', movie: 18, tv: 18 },
    family: { name: 'Family', movie: 10751, tv: 10751 },
    fantasy: { name: 'Fantasy', movie: 14, tv: 10765 },
    scifi: { name: 'Science fiction', movie: 878, tv: 10765 },
    horror: { name: 'Horror', movie: 27, tv: null },
    mystery: { name: 'Mystery', movie: 9648, tv: 9648 },
    romance: { name: 'Romance', movie: 10749, tv: null },
    thriller: { name: 'Thriller', movie: 53, tv: null },
    history: { name: 'History', movie: 36, tv: null },
    war: { name: 'War', movie: 10752, tv: 10768 },
    western: { name: 'Western', movie: 37, tv: 37 },
    kids: { name: 'Kids', movie: null, tv: 10762 },
    reality: { name: 'Reality', movie: null, tv: 10764 },
    holiday: { name: 'Holiday classics', keyword: 'christmas' },
    // Calm things to have on: slow TV, fireplaces, aquariums, scenery, relaxation (any of these tags).
    ambient: { name: 'Ambient', keywords: ['slow tv', 'relaxation', 'meditation', 'ambient', 'fireplace', 'aquarium', 'asmr', 'nature footage', 'scenic'], minVotes: 0 },
  };

  // Many more ways to browse, behind "See all genres". Each is a TMDB "discover" search:
  //   keyword: a TMDB keyword (looked up by name), genre ids (movie / tv), kinds it applies to,
  //   q: extra filters ('date.gte' / 'date.lte' become release or first-air dates),
  //   sort: 'popular' (default), 'votes' (the well-known ones first) or 'rating'.
  const MORE_GENRES = {
    // Holidays and seasons
    halloween: { name: 'Halloween', group: 'Holidays and seasons', keyword: 'halloween', sort: 'votes' },
    thanksgiving: { name: 'Thanksgiving', group: 'Holidays and seasons', keyword: 'thanksgiving', sort: 'votes' },
    valentines: { name: 'Valentine’s Day', group: 'Holidays and seasons', keyword: 'valentine\'s day', sort: 'votes' },
    summer: { name: 'Summer', group: 'Holidays and seasons', keyword: 'summer', sort: 'votes' },
    // Themes
    superhero: { name: 'Superheroes', group: 'Themes', keyword: 'superhero' },
    timetravel: { name: 'Time travel', group: 'Themes', keyword: 'time travel' },
    heist: { name: 'Heists', group: 'Themes', keyword: 'heist' },
    space: { name: 'Space', group: 'Themes', keyword: 'space' },
    dystopia: { name: 'Dystopias', group: 'Themes', keyword: 'dystopia' },
    apocalypse: { name: 'After the apocalypse', group: 'Themes', keyword: 'post-apocalyptic future' },
    zombies: { name: 'Zombies', group: 'Themes', keyword: 'zombie' },
    vampires: { name: 'Vampires', group: 'Themes', keyword: 'vampire' },
    dinosaurs: { name: 'Dinosaurs', group: 'Themes', keyword: 'dinosaur' },
    spies: { name: 'Spies', group: 'Themes', keyword: 'spy' },
    martialarts: { name: 'Martial arts', group: 'Themes', keyword: 'martial arts' },
    disaster: { name: 'Disasters', group: 'Themes', keyword: 'disaster' },
    serialkiller: { name: 'Serial killers', group: 'Themes', keyword: 'serial killer' },
    cyberpunk: { name: 'Cyberpunk', group: 'Themes', keyword: 'cyberpunk' },
    comingofage: { name: 'Coming of age', group: 'Themes', keyword: 'coming of age' },
    roadtrip: { name: 'Road trips', group: 'Themes', keyword: 'road trip' },
    sports: { name: 'Sports', group: 'Themes', keyword: 'sport' },
    courtroom: { name: 'Courtroom', group: 'Themes', keyword: 'courtroom' },
    truestory: { name: 'Based on a true story', group: 'Themes', keyword: 'based on true story' },
    books: { name: 'Based on a book', group: 'Themes', keyword: 'based on novel or book' },
    // Kinds of film and TV
    musicals: { name: 'Musicals', group: 'Styles', keyword: 'musical', sort: 'votes' },
    standup: { name: 'Stand-up comedy', group: 'Styles', keyword: 'stand-up comedy' },
    mockumentary: { name: 'Mockumentaries', group: 'Styles', keyword: 'mockumentary', sort: 'votes' },
    foundfootage: { name: 'Found footage', group: 'Styles', keyword: 'found footage' },
    cult: { name: 'Cult classics', group: 'Styles', keyword: 'cult film', sort: 'votes' },
    anime: { name: 'Anime', group: 'Styles', movie: 16, tv: 16, q: { with_original_language: 'ja' } },
    news: { name: 'News', group: 'Styles', kinds: ['tv'], tv: 10763 },
    soap: { name: 'Soaps', group: 'Styles', kinds: ['tv'], tv: 10766 },
    talk: { name: 'Talk shows', group: 'Styles', kinds: ['tv'], tv: 10767 },
    tvmovie: { name: 'TV movies', group: 'Styles', kinds: ['movie'], movie: 10770 },
    music: { name: 'Music', group: 'Styles', kinds: ['movie'], movie: 10402 },
    // From around the world
    kdrama: { name: 'K-dramas', group: 'Around the world', kinds: ['tv'], tv: 18, q: { with_origin_country: 'KR' } },
    korean: { name: 'Korean films', group: 'Around the world', kinds: ['movie'], q: { with_origin_country: 'KR' } },
    bollywood: { name: 'Bollywood', group: 'Around the world', kinds: ['movie'], q: { with_original_language: 'hi' } },
    british: { name: 'British TV', group: 'Around the world', kinds: ['tv'], q: { with_origin_country: 'GB' } },
    japanese: { name: 'Japanese live action', group: 'Around the world', q: { with_original_language: 'ja', without_genres: '16' } },
    spanish: { name: 'Spanish-language', group: 'Around the world', q: { with_original_language: 'es' } },
    french: { name: 'French', group: 'Around the world', q: { with_original_language: 'fr' } },
    nordic: { name: 'Nordic noir', group: 'Around the world', movie: 80, tv: 80, q: { with_origin_country: 'SE|DK|NO|IS|FI' } },
    // By era and acclaim
    newreleases: { name: 'New releases', group: 'By era and acclaim', q: { 'date.gte': -120 }, minVotes: 10 },
    greats: { name: 'All-time greats', group: 'By era and acclaim', sort: 'rating', minVotes: 5000 },
    hiddengems: { name: 'Hidden gems', group: 'By era and acclaim', sort: 'rating', minVotes: 150, q: { 'vote_count.lte': '1500', 'vote_average.gte': '7.3' } },
    classics: { name: 'Golden-age classics', group: 'By era and acclaim', sort: 'votes', q: { 'date.lte': '1969-12-31' } },
    seventies: { name: 'The ’70s', group: 'By era and acclaim', sort: 'votes', q: { 'date.gte': '1970-01-01', 'date.lte': '1979-12-31' } },
    eighties: { name: 'The ’80s', group: 'By era and acclaim', sort: 'votes', q: { 'date.gte': '1980-01-01', 'date.lte': '1989-12-31' } },
    nineties: { name: 'The ’90s', group: 'By era and acclaim', sort: 'votes', q: { 'date.gte': '1990-01-01', 'date.lte': '1999-12-31' } },
    noughties: { name: 'The 2000s', group: 'By era and acclaim', sort: 'votes', q: { 'date.gte': '2000-01-01', 'date.lte': '2009-12-31' } },
  };
  const ALL_GENRES = { ...GENRES, ...MORE_GENRES };

  // The popular ones (shown first), and the rest grouped for "See all genres".
  const genreList = () => [
    ...Object.entries(GENRES).map(([id, g]) => ({ id, name: g.name, popular: true, group: 'Popular' })),
    ...Object.entries(MORE_GENRES).map(([id, g]) => ({ id, name: g.name, popular: false, group: g.group })),
  ];

  // TMDB keyword ids, looked up by name once (e.g. "christmas" for Holiday classics).
  const keywordIds = new Map();
  async function keywordId(name, exact = false) {
    const key = `${exact ? '=' : ''}${name}`;
    if (keywordIds.has(key)) return keywordIds.get(key);
    const r = await get('/search/keyword', { query: name, page: '1' });
    const hit = (r.results || []).find((k) => k.name.toLowerCase() === name) || (exact ? null : (r.results || [])[0]);
    keywordIds.set(key, hit ? hit.id : null);
    return hit ? hit.id : null;
  }

  const base = { include_adult: 'false', language: 'en-US' };
  const mine = async () => {
    const ids = await providerIds();
    return ids.length ? { watch_region: getRegion(), with_watch_providers: ids.join('|'), with_watch_monetization_types: 'flatrate|free|ads' } : null;
  };

  // Two lists merged most-popular first (for "movies and shows together").
  function interleave(a, b) {
    return [...a, ...b].sort((x, y) => (y.popularity || 0) - (x.popularity || 0));
  }

  const asPage = (json, kind) => ({
    items: (json.results || []).map((r) => card(r, kind || r.media_type)).filter((c) => c && c.kind !== 'person'),
    more: (json.page || 1) < Math.min(json.total_pages || 1, 500),
  });

  const DATE_KEYS = { movie: 'primary_release_date', tv: 'first_air_date' };
  const SORTS = { popular: 'popularity.desc', votes: 'vote_count.desc', rating: 'vote_average.desc' };
  // Half length or full length, in minutes: films under an hour (TV specials, shorts) or longer;
  // for shows, an episode's length (half-hour shows or longer ones). 0 means "not known".
  const LENGTHS = { movie: { short: [1, 59], full: [60, 0] }, tv: { short: [1, 35], full: [36, 0] } };

  async function genrePage(spec, page) {
    const g = ALL_GENRES[spec.genre];
    if (!g) return { items: [], more: false };
    const allowed = g.kinds || ['movie', 'tv'];
    const wanted = spec.kind === 'movie' ? ['movie'] : spec.kind === 'tv' ? ['tv'] : ['movie', 'tv'];
    const kinds = wanted.filter((k) => allowed.includes(k));
    const sort = g.keyword && !g.sort ? 'popular' : (g.sort || 'popular');
    const params = { ...base, page: String(page), sort_by: SORTS[sort], 'vote_count.gte': String(g.minVotes ?? 50) };
    if (g.keyword) {
      const kw = await keywordId(g.keyword);
      if (!kw) return { items: [], more: false };
      params.with_keywords = String(kw);
    }
    if (g.keywords) { // (any of them; only tags TMDB has by exactly that name)
      const ids = (await Promise.all(g.keywords.map((k) => keywordId(k, true).catch(() => null)))).filter(Boolean);
      if (!ids.length) return { items: [], more: false };
      params.with_keywords = ids.join('|');
    }
    if (g.keyword === 'christmas') params.sort_by = SORTS.votes; // classics: the well-loved ones first
    // Only what's on your services (and free ones): to stream, not to rent or buy.
    if (spec.mine && !(g.q && g.q.with_watch_providers)) {
      const f = await mine();
      if (f) Object.assign(params, f);
    }
    const results = await Promise.all(kinds.map((k) => {
      const hasGenreIds = g.movie !== undefined || g.tv !== undefined;
      if (hasGenreIds && !g[k]) return null; // e.g. no "Horror" genre for TV on TMDB
      const p = { ...params };
      if (hasGenreIds) p.with_genres = String(g[k]);
      const len = LENGTHS[k][spec.length];
      if (len) {
        p['with_runtime.gte'] = String(len[0]);
        if (len[1]) p['with_runtime.lte'] = String(len[1]);
      }
      for (const [key, value] of Object.entries(g.q || {})) {
        const m = /^date\.(gte|lte)$/.exec(key);
        if (!m) { p[key] = value; continue; }
        // A number means "days from today" (e.g. -120: the last four months).
        const v = typeof value === 'number' ? new Date(Date.now() + value * 86400000).toISOString().slice(0, 10) : value;
        p[`${DATE_KEYS[k]}.${m[1]}`] = v;
      }
      return get(`/discover/${k}`, p).then((json) => ({ json, k }));
    }));
    const got = results.filter(Boolean);
    const lists = got.map(({ json, k }) => (json.results || []).map((r) => ({ ...r, media_type: k })));
    const order = params.sort_by === SORTS.votes ? 'vote_count' : params.sort_by === SORTS.rating ? 'vote_average' : 'popularity';
    const merged = [...lists.flat()].sort((x, y) => (y[order] || 0) - (x[order] || 0));
    if (spec.art) {
      // A picture for the genre's tile: a wide still from one of its best-known titles.
      const pick = merged.filter((r) => r.backdrop_path).slice(0, 3);
      return { art: pick.length ? pick[(String(spec.genre).length) % pick.length].backdrop_path : null };
    }
    return {
      items: merged.map((r) => card(r)).filter(Boolean),
      more: got.some(({ json }) => (json.page || 1) < Math.min(json.total_pages || 1, 500)),
      kinds: allowed,
    };
  }

  // "Inspired by what you've watched": TMDB's recommendations for the titles you watched most
  // recently, mixed together, leaving out what you've already seen.
  async function inspiredPage(seeds, page) {
    if (!seeds.length) return { items: [], more: false };
    const picked = seeds.slice(0, 6);
    const lists = await Promise.all(picked.map((s) =>
      get(`/${s.kind}/${s.id}/recommendations`, { ...base, page: String(page) })
        .then((json) => ({ items: (json.results || []).map((r) => card(r, s.kind)).filter(Boolean), more: (json.page || 1) < (json.total_pages || 1) }))
        .catch(() => ({ items: [], more: false }))));
    const seen = new Set(seeds.map((s) => `${s.kind}:${s.id}`));
    const items = [];
    for (let i = 0; i < 20; i++) {
      for (const l of lists) {
        const c = l.items[i];
        if (c && !seen.has(`${c.kind}:${c.id}`)) { seen.add(`${c.kind}:${c.id}`); items.push(c); }
      }
    }
    return { items, more: lists.some((l) => l.more) };
  }

  async function page(spec, n = 1, seeds = []) {
    const p = String(n);
    switch (spec && spec.source) {
      case 'trending':
        return asPage(await get('/trending/all/week', { language: 'en-US', page: p }));
      case 'mine': {
        const f = await mine();
        if (!f) return { items: [], more: false };
        return asPage(await get(`/discover/${spec.kind}`, { ...base, ...f, sort_by: 'popularity.desc', page: p }), spec.kind);
      }
      case 'genre':
        return genrePage(spec, n);
      case 'inspired':
        return inspiredPage(seeds, n);
      default:
        return { items: [], more: false };
    }
  }

  // The home screen's TMDB rows (the Jellyfin ones come from jellyfin.js).
  async function home(seeds = []) {
    const specs = [
      { title: 'Inspired by what you\'ve watched', spec: { source: 'inspired' } },
      { title: 'Trending this week', spec: { source: 'trending' } },
      { title: 'Movies on your services', spec: { source: 'mine', kind: 'movie' } },
      { title: 'Shows on your services', spec: { source: 'mine', kind: 'tv' } },
    ];
    const pages = await Promise.all(specs.map((r) => page(r.spec, 1, seeds).catch((err) => {
      if (err.code === 'no-key' || err.code === 'bad-key') throw err;
      return { items: [], more: false };
    })));
    return specs.map((r, i) => ({ ...r, items: pages[i].items, more: pages[i].more })).filter((r) => r.items.length);
  }

  // Cards for titles known only by TMDB id (from Trakt), a few at a time.
  async function cards(refs) {
    const out = new Array(refs.length).fill(null);
    let next = 0;
    async function worker() {
      while (next < refs.length) {
        const i = next++;
        const r = refs[i];
        try { out[i] = card(await get(`/${r.kind}/${r.id}`, { language: 'en-US' }), r.kind); } catch { /* skip it */ }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    return out.filter(Boolean);
  }

  // A season's episodes by number: { 1: { name, overview }, ... }
  async function seasonEpisodes(tvId, season) {
    const r = await get(`/tv/${tvId}/season/${season}`, { language: 'en-US' });
    const out = {};
    for (const e of r.episodes || []) out[e.episode_number] = { name: e.name || '', overview: e.overview || '' };
    return out;
  }

  // Who's in it and who made it: the cast first, stars first (TMDB's billing order), then the
  // creators, directors and writers at the end, as in the credits.
  function peopleOf(d, kind) {
    const out = [];
    const seen = new Set();
    const add = (p, role) => {
      if (!p || seen.has(p.id)) return;
      seen.add(p.id);
      out.push({ kind: 'person', id: p.id, title: p.name, image: p.profile_path || null, sub: role });
    };
    const cast = [...((d.credits && d.credits.cast) || [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    for (const p of cast.slice(0, 12)) add(p, p.character || p.roles?.[0]?.character || 'Cast');
    const crew = (d.credits && d.credits.crew) || [];
    if (kind === 'tv') for (const p of d.created_by || []) add(p, 'Creator');
    for (const p of crew.filter((c) => c.job === 'Director').slice(0, 2)) add(p, 'Director');
    for (const p of crew.filter((c) => ['Screenplay', 'Writer', 'Novel'].includes(c.job)).slice(0, 2)) add(p, p.job === 'Novel' ? 'Novel' : 'Writer');
    return out;
  }

  // The title's trailer on YouTube (its 11-character id), for the top picture on Home: an official
  // trailer first, then any trailer, then a teaser; English ones before others.
  function trailerOf(d) {
    const vids = ((d.videos && d.videos.results) || []).filter((v) => v.site === 'YouTube' && /^[\w-]{11}$/.test(v.key || ''));
    const score = (v) => (v.type === 'Trailer' ? 4 : v.type === 'Teaser' ? 1 : -9) + (v.official ? 2 : 0) + (v.iso_639_1 === 'en' ? 1 : 0);
    const best = vids.filter((v) => score(v) > 0).sort((a, b) => score(b) - score(a))[0];
    return best ? best.key : null;
  }

  // A title's US rating (a film's certificate, a show's content rating), for parental controls:
  // '' when there isn't one. Not kept in the cache above (parental.js keeps its own).
  async function certification(kind, id) {
    const key = getKey();
    if (!key) throw Object.assign(new Error('No TMDB key'), { code: 'no-key' });
    if (kind === 'movie') {
      const r = await request(`/movie/${Number(id)}/release_dates`, {}, key);
      const us = (r.results || []).find((x) => x.iso_3166_1 === 'US');
      const dates = (us && us.release_dates) || [];
      // Cinema release first (type 3), then any with a certificate.
      const pick = dates.find((x) => x.type === 3 && x.certification) || dates.find((x) => x.certification);
      return pick ? pick.certification : '';
    }
    if (kind === 'tv') {
      const r = await request(`/tv/${Number(id)}/content_ratings`, {}, key);
      const us = (r.results || []).find((x) => x.iso_3166_1 === 'US');
      return (us && us.rating) || '';
    }
    return '';
  }

  async function details(kind, id) {
    if (kind !== 'movie' && kind !== 'tv') throw Object.assign(new Error('Bad kind'), { code: 'failed' });
    const d = await get(`/${kind}/${id}`, { language: 'en-US', append_to_response: 'watch/providers,credits,external_ids,videos' });
    const region = getRegion();
    const where = (d['watch/providers'] && d['watch/providers'].results && d['watch/providers'].results[region]) || {};
    const names = (list) => (list || []).map((p) => p.provider_name);
    const flat = names(where.flatrate);
    const free = names(where.free);
    const ads = names(where.ads);
    const rent = names(where.rent);
    const buy = names(where.buy);
    const streaming = [...flat, ...free, ...ads];

    // On your services: included with the subscription, free, or free with ads.
    const serviceHow = {};
    for (const m of matchers) {
      if (flat.some((n) => m.re.test(n))) serviceHow[m.id] = 'included';
      else if (free.some((n) => m.re.test(n))) serviceHow[m.id] = 'free';
      else if (ads.some((n) => m.re.test(n))) serviceHow[m.id] = 'ads';
    }
    // Yours first (the free ones and those you picked in Settings → Setup → Your services), then
    // the services you don't have.
    const yoursIds = Object.keys(serviceHow).filter((id) => yours(matchers.find((m) => m.id === id)));
    const onServices = [...yoursIds, ...Object.keys(serviceHow).filter((id) => !yoursIds.includes(id))];

    // Your services that only sell it: Prime Video members, say, when Amazon only rents or sells
    // this one. Shown up front, so you know before you open Amazon.
    const rentOnly = [];
    const sold = (re) => {
      const r = rent.find((n) => re.test(n));
      const b = buy.find((n) => re.test(n));
      return r || b ? { store: r || b, rent: Boolean(r), buy: Boolean(b) } : null;
    };
    for (const m of matchers) {
      if (serviceHow[m.id] || !m.sellsAs) continue;
      const got = sold(m.sellsAs);
      if (got) rentOnly.push({ serviceId: m.id, storeId: m.storeId, ...got });
    }

    // Everywhere else: streaming on services you don't have, or rent/buy (and which).
    const ours = (n) => matchers.some((m) => (m.re.test(n) && (serviceHow[m.id] || rentOnly.some((r) => r.serviceId === m.id)))
      || (m.sellsAs && m.sellsAs.test(n) && (serviceHow[m.id] || rentOnly.some((r) => r.serviceId === m.id))));
    const how = new Map();
    for (const n of flat) if (!ours(n)) how.set(n, { how: 'streaming' });
    for (const n of [...free, ...ads]) if (!ours(n) && !how.has(n)) how.set(n, { how: 'free' });
    for (const n of [...rent, ...buy]) {
      if (ours(n) || (how.has(n) && how.get(n).how !== 'rent or buy')) continue;
      how.set(n, { how: 'rent or buy', rent: rent.includes(n), buy: buy.includes(n) });
    }
    const elsewhere = [...how].map(([name, h]) => ({ name, ...h }));

    const runtime = kind === 'movie'
      ? (d.runtime ? `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m` : '')
      : (d.number_of_seasons ? `${d.number_of_seasons} season${d.number_of_seasons === 1 ? '' : 's'}` : '');

    return {
      kind, id,
      title: d.title || d.name,
      meta: [year(d.release_date || d.first_air_date), runtime, (d.genres || []).slice(0, 3).map((g) => g.name).join(', ')]
        .filter(Boolean).join('  ·  '),
      rating: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : null,
      overview: d.overview || '',
      tagline: d.tagline || '',
      // How long it runs, in minutes: the film, or a typical episode.
      minutes: kind === 'movie' ? (d.runtime || null)
        : ((d.last_episode_to_air && d.last_episode_to_air.runtime) || (d.episode_run_time || [])[0] || null),
      people: peopleOf(d, kind),
      backdrop: d.backdrop_path || null,
      poster: d.poster_path || null,
      year: year(d.release_date || d.first_air_date),
      imdbId: /^tt\d+$/.test(d.imdb_id || '') ? d.imdb_id : (d.external_ids && /^tt\d+$/.test(d.external_ids.imdb_id || '') ? d.external_ids.imdb_id : null),
      onServices,
      yours: yoursIds,
      serviceHow,
      rentOnly,
      elsewhere: elsewhere.slice(0, 14),
      region,
      trailer: trailerOf(d),
    };
  }

  // What a title is, for the "… for you" rows (taste.js): its genres, keywords, language and
  // countries. Not kept in the half-hour cache (taste.js keeps these on disk).
  async function tasteOf(kind, id) {
    const key = getKey();
    if (!key) throw Object.assign(new Error('No TMDB key'), { code: 'no-key' });
    const d = await request(`/${kind}/${Number(id)}`, { language: 'en-US', append_to_response: 'keywords' }, key);
    const kw = d.keywords ? (d.keywords.keywords || d.keywords.results || []) : [];
    return {
      genres: (d.genres || []).map((g) => g.id),
      keywords: kw.map((k) => String(k.name || '').toLowerCase()).slice(0, 60),
      lang: d.original_language || '',
      countries: d.origin_country || (d.production_countries || []).map((c) => c.iso_3166_1),
    };
  }
  const genreDefs = () => ALL_GENRES;

  const genreArt = (id) => genrePage({ genre: id, kind: 'all', art: true }, 1).then((r) => r.art || null);

  // A title page's "More like this". Three things, mixed:
  //  - the rest of its series (a film collection), in order;
  //  - more from the same studio, when it's a small one (Rankin/Bass: Rudolph beside Santa Claus
  //    Is Comin' to Town), most popular first; big studios (thousands of titles) say nothing;
  //  - TMDB's recommendations (what people who liked it also liked), then its "similar" titles
  //    (shared genres and keywords) if that's short.
  // Each card says why it's there when that's not obvious ("Same series", or the studio's name).
  const SMALL_STUDIO = 250; // titles at most
  async function moreLike(kind, id) {
    if (kind !== 'movie' && kind !== 'tv') throw Object.assign(new Error('Bad kind'), { code: 'failed' });
    const d = await get(`/${kind}/${id}`, { language: 'en-US', append_to_response: 'recommendations,similar' });
    const seen = new Set([`${kind}:${id}`]);
    const out = [];
    const add = (item, k, why) => {
      const c = card(item, k);
      if (!c || seen.has(`${c.kind}:${c.id}`) || item.adult) return false;
      seen.add(`${c.kind}:${c.id}`);
      out.push(why ? { ...c, sub: [c.year, why].filter(Boolean).join(' · ') } : c);
      return true;
    };
    if (kind === 'movie' && d.belongs_to_collection) {
      const col = await get(`/collection/${d.belongs_to_collection.id}`, { language: 'en-US' }).catch(() => null);
      const parts = ((col && col.parts) || []).slice().sort((a, b) => String(a.release_date || '9999').localeCompare(String(b.release_date || '9999')));
      for (const p of parts) add(p, 'movie', 'Same series');
    }
    const studios = (await Promise.all((d.production_companies || []).slice(0, 4).map((c) =>
      get(`/discover/${kind}`, { ...base, with_companies: String(c.id), sort_by: 'popularity.desc', 'vote_count.gte': '3' })
        .then((json) => ({ name: c.name, total: json.total_results || 0, items: json.results || [] }))
        .catch(() => null))))
      .filter((x) => x && x.total > 1 && x.total <= SMALL_STUDIO)
      .sort((a, b) => a.total - b.total); // the most particular studio first
    const fromStudio = [];
    // (Its short name, to fit under a poster: "Rankin/Bass Productions" → "Rankin/Bass".)
    const short = (n) => n.replace(/[,.]?\s+(Productions?|Pictures|Studios?|Entertainment|Films?|Animation|Company|Inc\.?|Ltd\.?|LLC)\b.*$/i, '') || n;
    for (const st of studios) for (const item of st.items) fromStudio.push({ item, why: short(st.name) });
    const recs = ((d.recommendations && d.recommendations.results) || []).map((item) => ({ item }));
    // Studio and recommendations taken in turn, so neither crowds out the other.
    // (A turn passes over titles already shown, or the film itself, to the next it can use.)
    let a = 0; let b = 0;
    for (let turn = 0; out.length < 24 && (a < fromStudio.length || b < recs.length); turn++) {
      if (turn % 2 === 0) { while (a < fromStudio.length && !add(fromStudio[a].item, kind, fromStudio[a].why)) a++; a++; }
      else { while (b < recs.length && !add(recs[b].item, kind)) b++; b++; }
    }
    for (const item of (d.similar && d.similar.results) || []) { if (out.length >= 16) break; add(item, kind); }
    return out.slice(0, 24);
  }

  return { search, searchPage, episodeSearch, onYours, person, details, certification, moreLike, home, page, genreList, genreArt, genreDefs, tasteOf, seasonEpisodes, cards, validate, reset: () => cache.clear() };
}

module.exports = { createTmdb };
