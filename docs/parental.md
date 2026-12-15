# Parental controls

Settings → Setup → **Parental controls** puts a PIN in front of the grown-up parts of the app and keeps films and shows to the age you pick.

## Switching it on

Switch on **Parental controls** and choose a PIN: 4 to 8 digits, typed twice. Then pick **Who's watching**:

| Level | Films | Shows |
| --- | --- | --- |
| Young children | G, PG | TV-Y, TV-Y7, TV-G |
| Early teens | up to PG-13 | up to TV-14 |

These are the US ratings: your Jellyfin or Plex server's own rating when it has one, otherwise TMDB's. A film or show with no US rating is hidden at both levels. Music marked explicit (on Deezer, or in your Navidrome's tags) is hidden too, and explicit songs are left out when an album plays. Music with no mark isn't hidden: most music has none.

## What it does

- **Home, search, genres, your libraries and title pages** only show what suits the level. A hidden title's page won't open.
- **The PIN is asked for** before Settings, any website (Netflix, Hulu…), other apps (Jellyfin Desktop), Live TV and radio. A website's PIN lasts until you're back on Home; Settings' lasts until you leave Settings.
- **YouTube isn't covered.** It opens without the PIN: use a child account on YouTube itself (YouTube Kids, or a supervised account).
- **Five wrong PINs** in a row and it waits a minute before trying again.

## Pausing it

**Pause for 2 hours** shows everything and asks for nothing until the time's up, then it's back on by itself. **Turn back on now** ends the pause early.

## If you forget the PIN

The PIN is only kept scrambled, so it can't be shown. Close the app, open `config.json` in `~/.config/sofa-king` and take out the `"parental"` part. Parental controls are then off, with no PIN.
