'use strict';
// Which season a show's extra belongs to, from where its file sits: "Show/Season 02/extras/Gag reel.mkv"
// or "Show/Season 2/Behind The Scenes/…" is season 2's; "Show/extras/…" belongs to the whole show.
// A file named like "S02 Gag reel" or "S02E05 deleted scene" counts too. Used for both Jellyfin and
// Plex, whatever the server itself says.

// The folders extras go in (Jellyfin's and Plex's names): skipped on the way up to the season folder.
const EXTRA_FOLDERS = new Set([
  'extras', 'extra', 'behind the scenes', 'deleted scenes', 'featurettes', 'featurette', 'interviews', 'scenes',
  'shorts', 'trailers', 'other', 'others', 'clips', 'samples', 'bonus', 'bonus features', 'special features',
]);
const SEASON_FOLDER = /^(?:season|series|staffel|saison|temporada|stagione|seizoen|sezon)[ ._-]*0*(\d{1,3})$|^s0*(\d{1,3})$/i;
const SPECIALS = /^specials?$/i;
const SEASON_IN_NAME = /(?:^|[^a-z0-9])s0*(\d{1,3})(?:e\d{1,4})?(?=$|[^a-z0-9])/i;

// The season's number (0 for Specials), or null when it belongs to the whole show.
function seasonOfPath(file) {
  const parts = String(file || '').split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return null;
  const name = parts.pop().replace(/\.[^.]+$/, '');
  for (let i = parts.length - 1; i >= 0; i--) {
    const dir = parts[i].trim();
    if (EXTRA_FOLDERS.has(dir.toLowerCase())) continue;
    if (SPECIALS.test(dir)) return 0;
    const m = SEASON_FOLDER.exec(dir);
    if (m) return Number(m[1] || m[2]);
    break; // (the show's own folder: not a season's)
  }
  const n = SEASON_IN_NAME.exec(name);
  return n ? Number(n[1]) : null;
}

// In the order they'd be watched: by file name, numbers counted as numbers ("2 …" before "10 …").
const fileSort = (a, b) => String(a.file || a.name).localeCompare(String(b.file || b.name), undefined, { numeric: true, sensitivity: 'base' });

module.exports = { seasonOfPath, fileSort };
