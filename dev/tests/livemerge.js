// The same channel from several places is one channel (owner, December 24, 2026: live channels
// showed twice in search; most were FastChannels listing one channel once per provider inside
// their Jellyfin list, which the app never joined because "a list doesn't repeat itself").
// Pretend lists through livetv.mergeChannels; no Electron needed:
//   node dev/tests/livemerge.js
const path = require('path'); const fs = require('fs');
const { mergeChannels } = require(path.join(__dirname, '..', '..', 'livetv.js'));
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
const OUT = path.join(__dirname, 'out', 'livemerge.txt'); const log = [];
const check = (name, ok, extra = '') => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); fs.writeFileSync(OUT, log.join('\n') + '\n'); };

const now = Date.UTC(2026, 11, 24, 20, 0);
const H = 3600e3;
const guide = (titles) => titles.map((t, i) => ({ start: now + i * H, stop: now + (i + 1) * H, title: t }));
let n = 0;
const ch = (sourceId, name, programmes = [], extra = {}) => ({ key: `${sourceId}#${++n}`, sourceId, sourceRank: sourceId === 'jf' ? 0 : 1, name, number: '', logo: '', group: '', tvgId: '', stationId: '', programmes, play: { type: 'url', url: `http://x/${n}` }, ...extra });
const named = (r, name) => r.channels.filter((c) => c.name === name);

// 1. One list with a channel three times (one per provider), no guides.
let r = mergeChannels([ch('jf', 'A&E Crime 360'), ch('jf', 'A&E Crime 360'), ch('jf', 'A&E Crime 360')], {}, now);
check('one list, the same name three times, no guide: one channel with three copies', r.channels.length === 1 && r.channels[0].sources.length === 3, JSON.stringify(r.channels.map((c) => c.sources.length)));

// 2. The same, with guides that agree (and one copy without a guide).
const show = guide(['Cold Case Files', 'The First 48', 'Live PD', 'Intervention']);
r = mergeChannels([ch('jf', 'Crime 360', show), ch('jf', 'Crime 360', show), ch('jf', 'Crime 360')], {}, now);
check('guides that agree: still one channel', r.channels.length === 1 && r.channels[0].sources.length === 3);

// 3. Your Jellyfin and iptv-org, iptv-org's with "HD" and no guide.
r = mergeChannels([ch('jf', 'Bob Ross'), ch('iptv', 'Bob Ross HD')], {}, now);
check('two lists, one says HD, no guide: one channel', r.channels.length === 1 && r.channels[0].sources.length === 2, JSON.stringify(r.channels.map((c) => c.name)));

// 4. Two cities' stations of one network: same name, guides that disagree.
const city1 = guide(['Eyewitness News', 'Wheel of Fortune', 'Jeopardy!', 'Local Sports']);
const city2 = guide(['Action News', 'Family Feud', 'Jeopardy!', 'Weather Now']);
r = mergeChannels([ch('jf', 'ABC', city1), ch('iptv', 'ABC', city2)], {}, now);
check('guides that disagree (two cities): two channels', named(r, 'ABC').length === 2);
check('… offered as a possible duplicate', r.possible.length === 1);

// 5. You said they're different.
const a = ch('jf', 'Pluto Movies'); const b = ch('jf', 'Pluto Movies');
r = mergeChannels([a, b], { split: [[a.key, b.key]] }, now);
check('you said "different": kept apart', r.channels.length === 2);

// 6. Different names are never joined by name.
r = mergeChannels([ch('jf', '48 Hours'), ch('jf', '24 Hours')], {}, now);
check('different names stay apart', r.channels.length === 2);

// 7. A name dozens of channels share says nothing.
r = mergeChannels(Array.from({ length: 31 }, () => ch('iptv', 'Local')), {}, now);
check('a name 31 channels share: not joined by it', r.channels.length === 31);

// 8. Favourites and recently watched keep working: every copy's key is on the joined channel.
const keys = [ch('jf', 'Vikings'), ch('jf', 'Vikings')];
r = mergeChannels(keys, {}, now);
check('the joined channel carries every copy\'s key (favourites, recents)', r.channels.length === 1 && keys.every((k) => r.channels[0].sources.some((s) => s.key === k.key)));
