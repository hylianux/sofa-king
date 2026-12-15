'use strict';

// "… for you" rows on Home: the kinds of things you watch most, worked out from what you've
// watched (Trakt, your servers, the app's own records) and each title's genres and keywords on
// TMDB. A plain count, weighted: recent watches count more, broad genres (drama, comedy) less,
// narrow ones (true crime, a theme like heists) more.

const fs = require('fs');
const path = require('path');

const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 120; // a title's genres are looked up again after this
const HALF_LIFE = 90; // days: something watched three months ago counts half
const MOST_TITLES = 80; // only the most recent ones are looked at
const MIN_TITLES = 3; // a kind of thing needs at least this many of your titles
const FAR_BEHIND = 0.2; // ...and to score at least a fifth of your top kind
// Genres almost everything has count for less, so the narrower ones you like can come through.
const BROAD = { drama: 0.35, comedy: 0.6, action: 0.75, adventure: 0.6, thriller: 0.75, family: 0.7 };
const NARROW = 1.25; // themes (TMDB keywords) and mixes (true crime: documentary and crime)
// Filters a title can be checked against; genres with others (eras, acclaim) are left out.
const CHECKABLE = ['with_original_language', 'with_origin_country', 'without_genres'];

function createTaste({ tmdb, userData, log = { debug() {} } }) {
  // ---- each title's genres, kept on disk so it's only looked up every few months
  const file = path.join(userData, 'taste.json');
  let known = new Map();
  try { known = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); } catch { /* none yet */ }
  let saveTimer = null;
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      while (known.size > 5000) known.delete(known.keys().next().value);
      fs.promises.writeFile(file, JSON.stringify(Object.fromEntries(known))).catch(() => {});
    }, 2000);
  };
  async function infoOf(kind, id) {
    const key = `${kind}:${id}`;
    const have = known.get(key);
    if (have && Date.now() - have.at < KEEP_DAYS * DAY) return have;
    const info = { ...(await tmdb.tasteOf(kind, id)), at: Date.now() };
    known.set(key, info);
    saveSoon();
    return info;
  }

  // Does a title fit one of TMDB's genres as the Genres tab describes it?
  function fits(g, kind, info) {
    if (g.kinds && !g.kinds.includes(kind)) return false;
    const q = g.q || {};
    if (Object.keys(q).some((k) => !CHECKABLE.includes(k)) || g.minVotes) return false;
    const hasIds = g.movie !== undefined || g.tv !== undefined;
    if (!g.keyword && !hasIds && !q.with_original_language && !q.with_origin_country) return false;
    if (g.keyword && !info.keywords.includes(g.keyword)) return false;
    if (hasIds && (!g[kind] || !String(g[kind]).split(',').every((x) => info.genres.includes(Number(x))))) return false;
    if (q.with_original_language && info.lang !== q.with_original_language) return false;
    if (q.with_origin_country && !q.with_origin_country.split('|').some((c) => info.countries.includes(c))) return false;
    if (q.without_genres && q.without_genres.split(',').some((x) => info.genres.includes(Number(x)))) return false;
    return true;
  }
  const weightOf = (id, g) => BROAD[id] ?? (g.keyword || String(g.movie || g.tv || '').includes(',') ? NARROW : 1);

  // Up to `max` kinds of thing you watch most: [{ genre, name, kind: movie|tv|all, titles }].
  // watched: [{ kind, id, at, weight }] (weight 1 for watched, less for only opened).
  async function picks(watched, defs, { max = 3 } = {}) {
    const now = Date.now();
    const byTitle = new Map();
    for (const w of watched) {
      if ((w.kind !== 'movie' && w.kind !== 'tv') || !w.id) continue;
      const key = `${w.kind}:${w.id}`;
      const at = Number(w.at) || now;
      const weight = (w.weight ?? 1) * Math.max(0.2, 0.5 ** ((now - at) / DAY / HALF_LIFE));
      const t = byTitle.get(key) || { key, kind: w.kind, id: w.id, at: 0, weight: 0, times: 0 };
      t.at = Math.max(t.at, at);
      t.weight = Math.max(t.weight, weight);
      t.times++;
      byTitle.set(key, t);
    }
    const titles = [...byTitle.values()].sort((a, b) => b.at - a.at).slice(0, MOST_TITLES);
    // Look them up a few at a time.
    const infos = new Array(titles.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < titles.length) {
        const i = next++;
        infos[i] = await infoOf(titles[i].kind, titles[i].id).catch(() => null);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));

    const scores = new Map();
    titles.forEach((t, i) => {
      const info = infos[i];
      if (!info) return;
      // A series you watched many episodes of counts a little more (at most twice).
      const w = t.weight * (1 + Math.min(1, (t.times - 1) / 10));
      for (const [id, g] of Object.entries(defs)) {
        if (!fits(g, t.kind, info)) continue;
        const s = scores.get(id) || { genre: id, name: g.name, score: 0, keys: new Set(), movie: 0, tv: 0 };
        s.score += w * weightOf(id, g);
        s.keys.add(t.key);
        s[t.kind] += w;
        scores.set(id, s);
      }
    });
    // Only what stands out: a kind well behind your top one isn't really your kind of thing.
    const sorted = [...scores.values()].filter((s) => s.keys.size >= MIN_TITLES).sort((a, b) => b.score - a.score);
    const ranked = sorted.filter((s) => s.score >= FAR_BEHIND * sorted[0].score);
    // Two kinds made of nearly the same titles (all your documentaries are true crime): keep
    // the narrower one.
    const twins = (a, b) => {
      let shared = 0;
      for (const k of a.keys) if (b.keys.has(k)) shared++;
      return shared >= 0.8 * Math.max(a.keys.size, b.keys.size);
    };
    const picked = [];
    for (const c of ranked) {
      const twin = picked.findIndex((p) => twins(p, c));
      if (twin >= 0) { if (c.keys.size < picked[twin].keys.size) picked[twin] = c; continue; }
      if (picked.length < max) picked.push(c);
    }
    const out = picked.map((s) => {
      const all = s.movie + s.tv;
      const kind = s.tv >= 0.8 * all ? 'tv' : s.movie >= 0.8 * all ? 'movie' : 'all';
      return { genre: s.genre, name: s.name, kind, titles: s.keys.size };
    });
    log.debug(`[taste] from ${titles.length} titles: ${out.map((p) => `${p.name} (${p.titles})`).join(', ') || 'nothing stands out yet'}`);
    return out;
  }

  return { picks, fits };
}

module.exports = { createTaste };
