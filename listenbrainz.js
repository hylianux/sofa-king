'use strict';

// Sending what you play to ListenBrainz (the free, open alternative to Last.fm, run by the people
// behind MusicBrainz). All it needs is your user token, from your ListenBrainz settings page: no
// key, no secret, no subscription. "Now playing" when a song starts, and the song itself once
// you've heard half of it or four minutes (the same rule as Last.fm). The token goes only to
// ListenBrainz, as a header, and never in the log (main.js lists it in getSecrets).

const API = 'https://api.listenbrainz.org/1';
const UA = 'SOFAKing/0.1 ( scrobbling )';

const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

// A token is a UUID (36 characters with dashes); spaces and the like around it are dropped.
const cleanToken = (t) => {
  const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(String(t || ''));
  return m ? m[0].toLowerCase() : '';
};

function createListenBrainz({ api = API, log = console, version = '' } = {}) {
  async function call(path, token, { body } = {}) {
    let res;
    try {
      res = await fetch(`${api}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Token ${token}`, 'User-Agent': UA, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch { throw fail('unreachable'); }
    const j = await res.json().catch(() => ({}));
    log.debug(`[listenbrainz] ${path} -> ${res.status}`);
    if (res.status === 401) throw fail('signed-out');
    if (res.status === 429 || res.status >= 500) throw fail('busy');
    if (!res.ok) throw fail('failed', j.error || String(res.status));
    return j;
  }

  // Is this token good? Answers the user name it belongs to.
  async function check(token) {
    const t = cleanToken(token);
    if (!t) throw fail('not-a-token');
    const j = await call('/validate-token', t);
    if (!j.valid || !j.user_name) throw fail('bad-token');
    return { token: t, user: String(j.user_name) };
  }

  // track: { artist, title, album, duration (seconds), trackNumber }
  const meta = (track) => ({
    artist_name: track.artist,
    track_name: track.title,
    ...(track.album ? { release_name: track.album } : {}),
    additional_info: {
      media_player: 'SOFA King', submission_client: 'SOFA King', ...(version ? { submission_client_version: version } : {}),
      ...(track.duration ? { duration_ms: Math.round(track.duration * 1000) } : {}),
      ...(track.trackNumber ? { tracknumber: track.trackNumber } : {}),
    },
  });
  const nowPlaying = (token, track) => call('/submit-listens', token, { body: { listen_type: 'playing_now', payload: [{ track_metadata: meta(track) }] } });
  // startedAt: when the song started (seconds since 1970).
  const listen = (token, track, startedAt) => call('/submit-listens', token, { body: { listen_type: 'single', payload: [{ listened_at: startedAt, track_metadata: meta(track) }] } });

  return { check, nowPlaying, listen };
}

module.exports = { createListenBrainz, cleanToken };
