'use strict';

// A party: one queue that guests add songs to from their phones (songs from your music servers,
// or a YouTube, SoundCloud or Bandcamp link), and that plays in mpv. Here is just the queue and
// its rules; main.js plays it and phone.js serves the guests' page.
//
// The host decides: songs per guest (counted over what's still to play), whether guests' songs
// wait for an OK first, no explicit songs, and big lyrics for singing along (karaoke).

const crypto = require('crypto');

const CAPS = [0, 3, 5, 10]; // songs per guest still to play (0: no limit)
const MAX_QUEUE = 300;
const MAX_WAITING = 50;
const HISTORY = 20;

const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

function cleanPartySettings(x) {
  const s = x && typeof x === 'object' ? x : {};
  return {
    cap: CAPS.includes(s.cap) ? s.cap : 0,
    approve: Boolean(s.approve),
    clean: Boolean(s.clean),
    karaoke: s.karaoke !== false,
  };
}

function createParty({ getSettings, saveSettings, onChange = () => {}, log = { debug() {} } }) {
  let on = false;
  let guestToken = '';
  let hostToken = '';
  let queue = []; // still to play, in order
  let waiting = []; // guests' songs waiting for the host's OK
  let now = null; // playing (or last played, when stopped)
  let history = [];
  let seq = 0;
  const settings = () => getSettings();
  const changed = () => onChange();

  function start() {
    if (on) return;
    on = true;
    guestToken = crypto.randomBytes(12).toString('base64url');
    hostToken = crypto.randomBytes(16).toString('base64url');
    queue = []; waiting = []; now = null; history = [];
    log.debug('[party] started');
    changed();
  }
  function end() {
    if (!on) return;
    on = false;
    guestToken = ''; hostToken = '';
    queue = []; waiting = []; now = null; history = [];
    log.debug('[party] ended');
    changed();
  }
  const sameToken = (a, b) => Boolean(a) && Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  // Which page a link is for: 'host', 'guest', or null (an old party's code, or none).
  const role = (token) => (!on || !token ? null : sameToken(String(token), hostToken) ? 'host' : sameToken(String(token), guestToken) ? 'guest' : null);

  // song: { title, artist, album, seconds, cover, explicit, kind: 'server'|'link', serverId, songId, url }
  // Answers { status: 'queued'|'waiting' } or { error: 'cap'|'explicit'|'full'|'no-name' }.
  function add(song, { by, next = false, host = false } = {}) {
    if (!on) return { error: 'over' };
    const name = host ? (cleanName(by) || 'Host') : cleanName(by);
    if (!name) return { error: 'no-name' };
    const st = settings();
    if (st.clean && song.explicit) return { error: 'explicit' };
    if (queue.length >= MAX_QUEUE) return { error: 'full' };
    if (!host && st.cap) {
      const mine = [...queue, ...waiting].filter((x) => x.by === name).length;
      if (mine >= st.cap) return { error: 'cap', cap: st.cap };
    }
    const item = { ...song, id: `p${++seq}`, by: name, next: Boolean(next), at: Date.now() };
    if (!host && st.approve) {
      if (waiting.length >= MAX_WAITING) return { error: 'full' };
      waiting.push(item);
      log.debug(`[party] ${name} asked for a song (waiting for the host)`);
      changed();
      return { status: 'waiting', id: item.id };
    }
    if (next) queue.unshift(item); else queue.push(item);
    log.debug(`[party] ${name} added a song${next ? ' (next)' : ''}`);
    changed();
    return { status: 'queued', id: item.id, ahead: find(item.id) };
  }

  const find = (id) => queue.findIndex((x) => x.id === id);
  // The host's changes: OK or no to a waiting song, take one out, move one up, play one next.
  function approve(id, yes) {
    const i = waiting.findIndex((x) => x.id === id);
    if (i < 0) return false;
    const [item] = waiting.splice(i, 1);
    if (yes) { if (item.next) queue.unshift(item); else queue.push(item); }
    changed();
    return true;
  }
  function remove(id) {
    const i = find(id);
    if (i < 0) return false;
    queue.splice(i, 1);
    changed();
    return true;
  }
  function moveUp(id) {
    const i = find(id);
    if (i <= 0) return false;
    [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]];
    changed();
    return true;
  }
  function playNext(id) {
    const i = find(id);
    if (i <= 0) return false;
    queue.unshift(...queue.splice(i, 1));
    changed();
    return true;
  }
  // mpv started this one: it leaves the queue and is what's playing.
  function started(item) {
    const i = find(item.id);
    if (i >= 0) queue.splice(i, 1);
    if (now && now.id !== item.id) history = [now, ...history].slice(0, HISTORY);
    now = item;
    changed();
  }

  const pub = (x) => x && { id: x.id, title: x.title, artist: x.artist || '', by: x.by, seconds: x.seconds || 0, kind: x.kind, cover: x.kind === 'link' ? x.cover || '' : '' };
  // What the TV, the host's phone and the guests' phones show.
  function state(forRole = 'host', name = '') {
    const st = settings();
    const me = cleanName(name);
    const out = {
      on, now: pub(now), queue: queue.map(pub), settings: { ...st },
      mine: me ? [...queue, ...waiting].filter((x) => x.by === me).length : 0,
    };
    if (forRole === 'host') out.waiting = waiting.map(pub);
    else out.waitingMine = waiting.filter((x) => x.by === me).map(pub);
    return out;
  }
  function setSettings(patch) {
    saveSettings(cleanPartySettings({ ...settings(), ...patch }));
    changed();
  }

  return {
    start, end, role, add, approve, remove, moveUp, playNext, started, state, setSettings,
    get on() { return on; },
    get next() { return queue[0] || null; },
    get now() { return now; },
    tokens: () => ({ guest: guestToken, host: hostToken }),
  };
}

module.exports = { createParty, cleanPartySettings, cleanName, CAPS };
