'use strict';

// Live TV from many places at once: IPTV channel lists (M3U, with an XMLTV guide), and the Live TV
// on each of your Jellyfin servers. The same channel often shows up in several of them, so channels
// are matched up and shown once, each keeping every source it can play from, best first.
//
// Matching, strongest signal first:
//   1. the schedule: the same programmes at the same times means the same channel, whatever it's
//      called (two cities' NBC stations differ in their local news; East and West feeds are hours apart)
//   2. a shared station id (Gracenote) or guide id (tvg-id)
//   3. the same logo and the same tidied-up name
// A matching name on its own only marks a *possible* duplicate, for you to merge (or not) in Settings.

const zlib = require('zlib');

const HOUR = 60 * 60 * 1000;
const MAX_LIST = 60 * 1024 * 1024; // biggest list or guide we'll read

// ------------------------------------------------------------ reading lists

// #EXTINF:-1 tvg-id="CNN.us" tvg-logo="..." group-title="News",CNN HD
function parseM3u(text, baseUrl) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  const header = lines[0] && lines[0].startsWith('#EXTM3U') ? attrs(lines[0]) : {};
  const channels = [];
  let info = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    // Some streams only answer a particular browser name or referring page.
    const opt = /^#EXTVLCOPT:\s*http-(user-agent|referrer)\s*=\s*(.+)$/i.exec(line);
    if (opt && info) { info[opt[1].toLowerCase() === 'referrer' ? 'referrer' : 'ua'] = opt[2].trim(); continue; }
    if (line.startsWith('#EXTINF')) {
      const comma = findTitleComma(line);
      const a = attrs(line.slice(0, comma));
      info = {
        name: line.slice(comma + 1).trim() || a['tvg-name'] || '',
        tvgId: a['tvg-id'] || '',
        stationId: a['tvc-guide-stationid'] || a['tvg-gracenote'] || a['gracenote'] || '',
        logo: a['tvg-logo'] || a.logo || '',
        group: (a['group-title'] || '').split(';')[0].trim(),
        number: a['tvg-chno'] || a['channel-number'] || a['tvh-chnum'] || '',
        ua: a['http-user-agent'] || a['user-agent'] || '',
        referrer: a['http-referrer'] || a['referrer'] || '',
      };
      continue;
    }
    if (line.startsWith('#')) continue; // #EXTVLCOPT, #KODIPROP...: not needed by mpv
    if (info) {
      let url = line;
      try { url = new URL(line, baseUrl).toString(); } catch { /* keep as is */ }
      if (/^https?:\/\//i.test(url)) channels.push({ ...info, url, localId: info.tvgId || `${info.name}|${url}` });
      info = null;
    }
  }
  return { channels, guideUrl: header['url-tvg'] || header['x-tvg-url'] || '' };
}

// The comma before the channel name (not one inside a quoted attribute).
function findTitleComma(line) {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ',' && !quoted) return i;
  }
  return line.length;
}

function attrs(s) {
  const out = {};
  for (const m of String(s).matchAll(/([A-Za-z0-9_-]+)="([^"]*)"/g)) out[m[1].toLowerCase()] = m[2];
  return out;
}

const unescapeXml = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&')
  .trim();

// "20261123220000 -0500" -> ms
function xmltvTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(String(s || '').trim());
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se = '00', tz = '+0000'] = m;
  const sign = tz[0] === '-' ? -1 : 1;
  const off = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5)));
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +se) - off * 60000;
}

// Only what's on from 2 hours ago to `hours` ahead: guides can be huge.
function parseXmltv(text, { now = Date.now(), hours = 14 } = {}) {
  const from = now - 2 * HOUR;
  const to = now + hours * HOUR;
  const names = {};
  for (const m of String(text).matchAll(/<channel\b[^>]*\bid="([^"]*)"[^>]*>([\s\S]*?)<\/channel>/g)) {
    const dn = /<display-name\b[^>]*>([\s\S]*?)<\/display-name>/.exec(m[2]);
    const icon = /<icon\b[^>]*\bsrc="([^"]*)"/.exec(m[2]);
    names[unescapeXml(m[1])] = { name: dn ? unescapeXml(dn[1]) : '', logo: icon ? unescapeXml(icon[1]) : '' };
  }
  const programmes = {};
  for (const m of String(text).matchAll(/<programme\b([^>]*)>([\s\S]*?)<\/programme>/g)) {
    const a = attrs(m[1]);
    const start = xmltvTime(a.start);
    const stop = xmltvTime(a.stop);
    if (!(stop > from) || !(start < to)) continue;
    const t = /<title\b[^>]*>([\s\S]*?)<\/title>/.exec(m[2]);
    const sub = /<sub-title\b[^>]*>([\s\S]*?)<\/sub-title>/.exec(m[2]);
    const desc = /<desc\b[^>]*>([\s\S]*?)<\/desc>/.exec(m[2]);
    const id = unescapeXml(a.channel);
    (programmes[id] = programmes[id] || []).push({
      start, stop, title: t ? unescapeXml(t[1]) : '', sub: sub ? unescapeXml(sub[1]) : '', desc: desc ? unescapeXml(desc[1]).slice(0, 400) : '',
      ...(isMusic([...m[2].matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/g)].map((x) => unescapeXml(x[1]))) ? { music: true } : {}),
    });
  }
  for (const list of Object.values(programmes)) list.sort((x, y) => x.start - y.start);
  return { names, programmes };
}

async function fetchText(url) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'sofa-king', accept: '*/*' } });
  } catch {
    throw Object.assign(new Error('unreachable'), { code: 'unreachable' });
  }
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: res.status === 404 ? 'not-found' : 'failed' });
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_LIST) throw Object.assign(new Error('too big'), { code: 'too-big' });
  // Gzipped guides (.xml.gz) are common.
  const body = buf[0] === 0x1f && buf[1] === 0x8b ? zlib.gunzipSync(buf, { maxOutputLength: MAX_LIST * 4 }) : buf;
  return body.toString('utf8');
}

// A list address from you: an M3U playlist, or just a FastChannels server (http://host:5523), whose
// playlist and guide live at known places.
async function resolveList(input) {
  const raw = String(input || '').trim();
  const urls = raw.split(/\s+/).filter((u) => /^https?:\/\//i.test(u));
  if (!urls.length) throw Object.assign(new Error('not a url'), { code: 'not-a-url' });
  let [m3u, guide] = urls;
  let text = null;
  try {
    text = await fetchText(m3u);
    if (!/#EXTINF/i.test(text)) text = null;
  } catch (err) {
    if (err.code === 'unreachable') throw err;
  }
  if (!text) {
    // Maybe the server's home address: try FastChannels' default feed.
    const base = m3u.replace(/\/+$/, '');
    try {
      const t = await fetchText(`${base}/feeds/default/m3u`);
      if (/#EXTINF/i.test(t)) {
        m3u = `${base}/feeds/default/m3u`;
        guide = guide || `${base}/feeds/default/epg.xml`;
        text = t;
      }
    } catch { /* not FastChannels */ }
  }
  if (!text) throw Object.assign(new Error('no channels'), { code: 'no-channels' });
  const parsed = parseM3u(text, m3u);
  if (!parsed.channels.length) throw Object.assign(new Error('no channels'), { code: 'no-channels' });
  // A FastChannels feed's guide sits next to its playlist.
  const feed = /^(.*\/feeds\/[^/]+)\/m3u(\/gracenote)?\/?$/.exec(m3u);
  if (!guide && !parsed.guideUrl && feed) guide = `${feed[1]}/epg.xml`;
  return { m3u, guide: guide || parsed.guideUrl || '', count: parsed.channels.length, parsed };
}

// ------------------------------------------------------------ matching channels up

const GENERIC = new Set(['paid programming', 'to be announced', 'tba', 'off air', 'sign off', 'programming', 'local programming', 'no information', 'movie', 'news']);

function tidyName(name) {
  return String(name || '').toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')               // (US), [HD]
    .replace(/^\s*(us|usa|uk|ca)\s*[:|-]\s*/, ' ')          // "US: CNN"
    .replace(/\b(f?hd|uhd|4k|sd|hevc|h\.?265|1080p?|720p?)\b/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// What's on: start minute -> tidied title, for comparing schedules.
function fingerprint(programmes, channelName, now) {
  const own = tidyName(channelName);
  const slots = new Map();
  for (const p of programmes || []) {
    if (p.stop < now - HOUR || p.start > now + 8 * HOUR) continue;
    const t = tidyName(p.title);
    if (!t || GENERIC.has(t) || t === own) continue; // "CNN" every hour on CNN tells us nothing
    slots.set(Math.round(p.start / 60000), t);
  }
  return slots;
}

// The same channel: nearly every slot both guides fill agrees. Two cities' stations of the same
// network share most of the evening, but not their local news, and one disagreement in four is
// enough to keep them apart. (A little slack allows for guides that word a title differently.)
function sameSchedule(a, b) {
  if (a.size < 3 || b.size < 3) return false;
  let agree = 0;
  let clash = 0;
  for (const [start, title] of a) {
    if (!b.has(start)) continue;
    if (b.get(start) === title) agree += 1; else clash += 1;
  }
  return agree >= 3 && clash <= Math.floor((agree + clash) / 10) && agree / Math.min(a.size, b.size) >= 0.6;
}

// Two guides that disagree: where both fill the same start time, a different programme in more
// than a quarter of those times (at least twice). Guides missing or not overlapping don't disagree.
function scheduleClash(a, b) {
  let agree = 0;
  let clash = 0;
  for (const [start, title] of a) {
    if (!b.has(start)) continue;
    if (b.get(start) === title) agree += 1; else clash += 1;
  }
  return clash >= 2 && clash > (agree + clash) / 4;
}

// entries: [{ key, sourceId, sourceRank, name, number, logo, group, tvgId, stationId, programmes, play }]
// overrides: { merge: [[keyA, keyB]], split: [[keyA, keyB]] } (your choices, from Settings)
// How sharp a copy is, from its name: "ESPN HD" -> 720, "ESPN FHD" / "1080p" -> 1080, "4K" -> 2160,
// "SD" -> 480. null when the name doesn't say.
function qualityFromName(name) {
  const n = String(name || '').toLowerCase();
  if (/\b(4k|uhd|2160p?)\b/.test(n)) return 2160;
  if (/\b(fhd|1080[pi]?)\b/.test(n)) return 1080;
  if (/\b(hd|720p?)\b/.test(n)) return 720;
  if (/\b(sd|480[pi]?|576[pi]?)\b/.test(n)) return 480;
  return null;
}

const qualityLabel = (h) => (!h ? '' : h >= 2000 ? '4K' : h >= 1000 ? 'Full HD' : h >= 700 ? 'HD' : 'SD');

// options: { quality: { [key]: measured height }, preferQuality: true } — with preferQuality, a
// channel's sources are tried sharpest first (then in your order); otherwise in your order.
function mergeChannels(entries, overrides = {}, now = Date.now(), options = {}) {
  const measured = options.quality || {};
  const heightOf = (e) => measured[e.key] || qualityFromName(e.name) || null;
  const parent = entries.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const index = new Map(entries.map((e, i) => [e.key, i]));
  const kept = new Set((overrides.split || []).map(([a, b]) => [a, b].sort().join('\n')));
  const apart = (i, j) => kept.has([entries[i].key, entries[j].key].sort().join('\n'));
  const sources = entries.map((e) => new Set([e.sourceId])); // per group root: which lists it came from
  const union = (i, j, why) => {
    if (apart(i, j)) return;
    const a = find(i);
    const b = find(j);
    if (a === b) return;
    // Two channels from the same list are only the same channel by name (an HD and SD copy, or an
    // aggregator listing one channel once per provider) or because you merged them.
    if (why !== 'you' && why !== 'variant' && why !== 'name' && [...sources[b]].some((x) => sources[a].has(x))) return;
    parent[b] = a;
    for (const x of sources[b]) sources[a].add(x);
  };
  const members = () => {
    const groups = new Map();
    entries.forEach((_, i) => { const r = find(i); groups.set(r, [...(groups.get(r) || []), i]); });
    return groups;
  };

  const byKey = (fn) => {
    const seen = new Map();
    entries.forEach((e, i) => {
      const k = fn(e);
      if (!k) return;
      if (seen.has(k)) union(seen.get(k), i, 'id'); else seen.set(k, i);
    });
  };
  // HD and SD copies of a channel in the same list: one channel, two sources.
  {
    const seen = new Map();
    entries.forEach((e, i) => {
      const k = `${e.sourceId}|${tidyName(e.name)}`;
      if (!tidyName(e.name)) return;
      const first = seen.get(k);
      if (first === undefined) { seen.set(k, i); return; }
      if (entries[first].name !== e.name && (qualityFromName(entries[first].name) || qualityFromName(e.name))) union(first, i, 'variant');
    });
  }
  byKey((e) => e.stationId && `s:${e.stationId}`);
  byKey((e) => e.tvgId && `t:${e.tvgId.toLowerCase()}`);
  byKey((e) => e.logo && `l:${e.logo}|${tidyName(e.name)}`);

  // Same programmes at the same times.
  const prints = entries.map((e) => fingerprint(e.programmes, e.name, now));
  const bySlot = new Map();
  prints.forEach((p, i) => { for (const [start, title] of p) { const k = `${start}|${title}`; bySlot.set(k, [...(bySlot.get(k) || []), i]); } });
  const tried = new Set();
  for (const list of bySlot.values()) {
    if (list.length < 2 || list.length > 40) continue; // a slot everyone shares tells us nothing
    for (let x = 0; x < list.length; x++) {
      for (let y = x + 1; y < list.length; y++) {
        const pair = `${list[x]}|${list[y]}`;
        if (tried.has(pair)) continue;
        tried.add(pair);
        if (sameSchedule(prints[list[x]], prints[list[y]])) union(list[x], list[y], 'schedule');
      }
    }
  }

  // The same name: one channel, even within one list. FastChannels (and lists like it) has a
  // channel once per provider (A&E Crime 360 from Pluto, Roku and Samsung TV Plus), and iptv-org
  // often has no guide to match a channel by. Kept apart only when both guides fill the same times
  // with different programmes (two cities' stations of one network), or when you said so.
  {
    const groups = new Map();
    entries.forEach((e, i) => {
      const n = tidyName(String(e.name || '').replace(/\s*\b(f?hd|uhd|4k|sd)\b\s*$/i, ''));
      if (n) groups.set(n, [...(groups.get(n) || []), i]);
    });
    for (const list of groups.values()) {
      if (list.length < 2 || list.length > 30) continue; // (a name dozens of channels share says nothing)
      for (let x = 0; x < list.length; x++) {
        for (let y = x + 1; y < list.length; y++) {
          if (!scheduleClash(prints[list[x]], prints[list[y]])) union(list[x], list[y], 'name');
        }
      }
    }
  }

  for (const [a, b] of overrides.merge || []) {
    if (index.has(a) && index.has(b)) union(index.get(a), index.get(b), 'you');
  }

  // Build one channel per group.
  const channels = [];
  for (const ids of members().values()) {
    const byRank = ids.map((i) => entries[i]).sort((x, y) => x.sourceRank - y.sourceRank);
    // Unknown sharpness counts as ordinary (between SD and HD), so it isn't pushed to the back.
    const sharp = (e) => heightOf(e) || 600;
    const list = options.preferQuality === false ? byRank : [...byRank].sort((x, y) => sharp(y) - sharp(x) || x.sourceRank - y.sourceRank);
    const guide = [...list].sort((x, y) => (y.programmes || []).length - (x.programmes || []).length)[0];
    const lead = byRank[0]; // keeps the channel's id steady whichever copy plays first
    const best = Math.max(0, ...list.map((e) => heightOf(e) || 0));
    channels.push({
      id: lead.key,
      name: lead.name.replace(/\s*\b(f?hd|uhd|4k|sd)\b\s*$/i, '') || lead.name,
      quality: qualityLabel(best),
      number: list.map((e) => e.number).find(Boolean) || '',
      logo: list.map((e) => e.logo).find(Boolean) || '',
      group: list.map((e) => e.group).find(Boolean) || '',
      programmes: (guide.programmes || []).filter((p) => p.stop > now - HOUR),
      sources: list.map((e) => ({ key: e.key, sourceId: e.sourceId, play: e.play, name: e.name, height: heightOf(e) })),
    });
  }

  // Possible duplicates: same tidied name, still separate, and you haven't said "keep separate".
  const possible = [];
  const byName = new Map();
  for (const c of channels) {
    const n = tidyName(c.name);
    if (!n) continue;
    byName.set(n, [...(byName.get(n) || []), c]);
  }
  for (const same of byName.values()) {
    for (let i = 0; i < same.length; i++) {
      for (let j = i + 1; j < same.length; j++) {
        if (kept.has([same[i].id, same[j].id].sort().join('\n'))) continue;
        possible.push([same[i].id, same[j].id]);
      }
    }
  }

  channels.sort((x, y) => {
    const nx = parseFloat(x.number);
    const ny = parseFloat(y.number);
    if (!Number.isNaN(nx) && !Number.isNaN(ny) && nx !== ny) return nx - ny;
    if (Number.isNaN(nx) !== Number.isNaN(ny)) return Number.isNaN(nx) ? 1 : -1;
    return x.name.localeCompare(y.name);
  });
  return { channels, possible };
}

// ------------------------------------------------------------ where a channel really comes from
//
// A free channel's provider (The Roku Channel, Plex, Pluto TV…), read from its stream address:
// FastChannels names it in the path (/play/roku/<id>.m3u8, /play/auto/plex/…); other lists point
// straight at the provider's own servers. '' when it can't tell.
const PROVIDERS = {
  pluto: 'Pluto TV', roku: 'The Roku Channel', plex: 'Plex', samsung: 'Samsung TV Plus', tubi: 'Tubi',
  xumo: 'Xumo Play', lg: 'LG Channels', lgchannels: 'LG Channels', sling: 'Sling Freestream', distro: 'DistroTV',
  distrotv: 'DistroTV', cspan: 'C-SPAN', tcl: 'TCL', fubo: 'Fubo', vizio: 'Vizio WatchFree+', freevee: 'Freevee',
  stirr: 'Stirr', localnow: 'Local Now', youtube: 'YouTube', amazon: 'Amazon', paramount: 'Paramount+',
};
const PROVIDER_HOSTS = [
  [/(^|\.)pluto\.tv$/, 'pluto'], [/(^|\.)(roku|rokucdn)\.com$/, 'roku'], [/(^|\.)plex\.(tv|direct)$/, 'plex'],
  [/(^|\.)(samsung\.wurl\.(com|tv)|samsungtvplus\.com|samsungcloud\.tv)$/, 'samsung'], [/(^|\.)(tubi\.(tv|io)|tubitv\.com)$/, 'tubi'],
  [/(^|\.)xumo\.(com|tv)$/, 'xumo'], [/(^|\.)lgchannels\.com$/, 'lg'], [/(^|\.)distro\.tv$/, 'distro'],
  [/(^|\.)sling\.com$/, 'sling'], [/(^|\.)stirr\.com$/, 'stirr'], [/(^|\.)localnow\.com$/, 'localnow'],
];
const FC_KINDS = new Set(['auto', 'fc-player', 'auto-capture', 'auto-charon']);
function providerOf(url) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  const parts = u.pathname.split('/').filter(Boolean);
  const at = parts.indexOf('play');
  // (Through ah4c: /play/tuner/roku:<id>.)
  if (at >= 0 && parts[at + 1] === 'tuner' && /^[a-z0-9_-]+:/i.test(parts[at + 2] || '')) parts.splice(at + 1, 2, decodeURIComponent(parts[at + 2]).split(':')[0], 'x');
  if (at >= 0 && parts.length > at + 2) {
    const slug = (FC_KINDS.has(parts[at + 1]) ? parts[at + 2] : parts[at + 1]).toLowerCase();
    if (/^[a-z0-9_-]{2,30}$/.test(slug) && slug !== 'tuner' && slug !== 'capture' && slug !== 'charon') {
      return PROVIDERS[slug] || slug.replace(/[_-]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    }
  }
  const host = u.hostname.toLowerCase();
  const hit = PROVIDER_HOSTS.find(([re]) => re.test(host));
  return hit ? PROVIDERS[hit[1]] : '';
}

// Which channels fit a genre's vibe, by the channel's name and its list's category ("Comedy",
// "Fireplace 4K", "True Crime Now"): words for each genre, matched at the start of a word
// (a trailing "s" or more letters where the word ends in *). Genres with no words get no channels.
const VIBES = {
  ambient: 'ambient, ambience, ambiance, fireplace*, yule log, aquarium*, relax*, calm*, chill*, lofi, lo-fi, slow tv, scenic*, scenery, nature, meditat*, sleep*, zen, rain*, ocean*, waves, aerial*, drone*, serenity, tranquil*, cozy, cosy, soothing, lounge, spa, views',
  action: 'action',
  adventure: 'adventure*, explor*, outdoor*, travel*',
  animation: 'cartoon*, animat*, toon*, anime',
  anime: 'anime, manga',
  comedy: 'comedy, comedies, comedic, laugh*, funny, sitcom*, stand-up, standup, jokes, humor, humour',
  standup: 'stand-up, standup, comedy, comedies, laugh*',
  crime: 'crime*, cops, police, detective*, forensic*, investigat*, justice, court*, murder*',
  truecrime: 'true crime, crime*, forensic*, investigat*, unsolved, murder*, cold case*, detective*, justice',
  serialkiller: 'true crime, forensic*, murder*, killer*',
  courtroom: 'court*, judge*, justice',
  documentary: 'documentar*, docs, docu*, history, nature, wildlife, discover*, science, curiosity',
  history: 'history, historic*',
  drama: 'drama*',
  family: 'family, kids, children',
  kids: 'kids, kid, children, cartoon*, toon*, junior, baby, preschool, teen*',
  fantasy: 'fantasy',
  scifi: 'sci-fi, scifi, sci fi, science fiction, space, syfy, star trek, doctor who',
  space: 'space, nasa, astronom*, cosmos',
  horror: 'horror*, scary, scream*, fright*, chiller*, terror*, haunt*, monster*',
  halloween: 'halloween, horror*, haunt*, spooky',
  mystery: 'myster*, whodunit*, detective*, sleuth*',
  thriller: 'thriller*, suspense',
  romance: 'romance, romantic, love',
  valentines: 'romance, romantic, love',
  holiday: 'christmas, xmas, holiday*, yule*, festive',
  war: 'war, military, warfare, ww2, wwii',
  western: 'western*, cowboy*, frontier',
  reality: 'reality',
  news: 'news',
  sports: 'sport*, football, soccer, basketball, baseball, hockey, golf, racing, fight*, wrestling, boxing, tennis, nfl, nba, mlb, nhl, ufc',
  music: 'music*, hits, concert*, rock, pop, jazz, country, hip hop, hip-hop, r&b, karaoke',
  musicals: 'musical*, broadway',
  soap: 'soap*, novela*, telenovela*',
  talk: 'talk',
  martialarts: 'martial arts, kung fu, karate, kungfu',
  cult: 'cult, b-movie*, grindhouse',
  classics: 'classic*, retro, vintage, golden age, black and white',
  greats: 'classic*',
  seventies: '70s, seventies',
  eighties: '80s, eighties',
  nineties: '90s, nineties',
  british: 'british, bbc, uk',
  bollywood: 'bollywood, hindi',
  kdrama: 'k-drama, kdrama, korean',
  korean: 'korean, k-drama, kdrama',
  spanish: 'spanish, español, espanol, latino*, en español',
  french: 'french, français, francais',
  japanese: 'japan*',
  dinosaurs: 'dinosaur*, jurassic',
  zombies: 'zombie*, walking dead',
  superhero: 'superhero*, comic*, marvel, dc',
  disaster: 'disaster*, survival',
  cyberpunk: 'cyberpunk',
  roadtrip: 'road trip*, travel*',
};
const vibeCache = new Map();
function vibeOf(genre) {
  if (vibeCache.has(genre)) return vibeCache.get(genre);
  const words = VIBES[genre];
  let re = null;
  if (words) {
    const alt = words.split(',').map((w) => w.trim()).filter(Boolean).map((w) => {
      const open = w.endsWith('*');
      const body = (open ? w.slice(0, -1) : w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s_-]*');
      return open ? `${body}[\\p{L}\\d]*` : `${body}s?`;
    });
    re = new RegExp(`(?:^|[^\\p{L}\\d])(?:${alt.join('|')})(?![\\p{L}\\d])`, 'iu');
  }
  vibeCache.set(genre, re);
  return re;
}
// Does this channel fit that genre? (Its name and category; Ambient also by what it shows, "Fireplace".)
const fitsVibe = (genre, c) => { const re = vibeOf(genre); return Boolean(re && re.test(`${c.name || ''} | ${c.group || ''}`)); };

// A guide's category that says "music" (Tunarr marks music videos with it).
const isMusic = (categories) => (categories || []).some((c) => /^music( videos?)?$/i.test(String(c).trim()));
// What reads as a music video ("Metallica - Halo On Fire", as Tunarr names them): who and what, or null.
function songOf(p) {
  if (!p || p.sub || p.stop - p.start > 15 * 60000 || /\btrailer\b/i.test(p.title || '')) return null;
  const m = /^(\S.*?)\s+[-–—]\s+(\S.*)$/.exec(p.title || '');
  return m ? { artist: m[1], song: m[2] } : null;
}
// A music video channel: most of its guide reads like that (a sports or news channel has the odd
// title with a dash in it, never most of them).
function playsVideos(c) {
  const all = (c && c.programmes) || [];
  return all.length >= 3 && all.filter(songOf).length >= all.length * 0.6;
}
// An obvious music video, or null: it reads like one, and either the guide says it's music or that's
// what the channel plays (not every video is marked: some say "Alternative", or nothing).
function videoOf(c, p) {
  const song = songOf(p);
  return song && (p.music || playsVideos(c)) ? song : null;
}

// How far the picture is from the guide. The guide says when each programme starts, but what's on
// screen can be behind it (the stream takes a while to arrive) or well ahead (Tunarr makes its video
// up to a minute or more early, and a player joins at the newest part): it's different each time you
// tune in. So the picture itself says: `seam` is told each time one video runs into the next, and the
// guide's times are lined up with those. Everything goes by mpv's own clock (seconds played), so
// pausing doesn't upset it.
const SEAM_BEHIND = 90_000; const SEAM_AHEAD = 180_000; const SEAM_NEAR = 1500;
function createGuideClock() {
  let from = null; // { pos, at }: where the picture was when we started watching it
  let last = null; let seams = []; let offset = null; // guide time (ms) of mpv's second 0
  const reset = () => { from = null; last = null; seams = []; offset = null; };
  // The clock now: called about once a second. A jump in it means it starts again from nothing.
  const tick = (pos, at = Date.now()) => {
    if (typeof pos !== 'number') return;
    if (last && (pos < last.pos - 1 || pos - last.pos > (at - last.at) / 1000 + 5)) reset();
    if (!from) from = { pos, at };
    last = { pos, at };
  };
  const seam = (pos, programmes, at = Date.now()) => {
    tick(pos, at);
    if (typeof pos !== 'number') return null;
    seams = seams.concat(pos).slice(-8);
    const starts = programmes.map((p) => p.start);
    const about = from.at + (pos - from.pos) * 1000; // (when this would be on, if the picture kept to the guide)
    // Each change seen should be a start in the guide, and each start since then a change seen.
    const fits = (off) => seams.filter((s) => starts.some((x) => Math.abs(x - off - s * 1000) <= SEAM_NEAR)).length
      - starts.filter((x) => { const s = (x - off) / 1000; return s > from.pos + 6 && s < pos - 3 && !seams.some((y) => Math.abs(y - s) * 1000 <= SEAM_NEAR); }).length;
    let best = null; let tied = false;
    for (const b of starts) {
      if (b - about < -SEAM_BEHIND || b - about > SEAM_AHEAD) continue;
      const off = b - pos * 1000;
      const score = fits(off);
      if (!best || score > best.score) { best = { off, score }; tied = false; } else if (score === best.score) tied = true;
    }
    // (Two that fit equally well: the next change tells them apart. What's already known stays.)
    const kept = offset != null && starts.some((x) => Math.abs(x - offset - pos * 1000) <= SEAM_NEAR);
    if (kept) offset = starts.reduce((a, x) => (Math.abs(x - offset - pos * 1000) < Math.abs(a - offset - pos * 1000) ? x : a)) - pos * 1000;
    else if (best && best.score > 0 && !tied && (offset == null || best.score > fits(offset))) offset = best.off;
    return offset;
  };
  return {
    reset, tick, seam,
    known: () => offset != null,
    // The guide's time of what's on screen (null until a change has been seen).
    time: (pos) => (offset == null || typeof pos !== 'number' ? null : offset + pos * 1000),
  };
}

module.exports = { isMusic, songOf, playsVideos, videoOf, VIBES, vibeOf, fitsVibe, providerOf, parseM3u, parseXmltv, xmltvTime, fetchText, resolveList, mergeChannels, tidyName, qualityFromName, qualityLabel, createGuideClock };
