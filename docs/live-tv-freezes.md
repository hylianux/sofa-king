# When a live channel freezes

This is the full version of the *Learn more* page SOFA King shows when a live channel freezes (press X on the "The picture froze" note). The QR code on that page brings you here.

## Why it happens

Live TV channels from free streaming services (Pluto TV, The Roku Channel, Plex, Samsung TV Plus, Tubi…) freeze or restart at ad breaks. These services splice the ads in on their end, which makes two things happen in the middle of the stream:

- **the timestamps jump** (the stream's clock starts again), and
- **the track IDs change** (the ad's picture and sound come in as new tracks, often at another size or with another kind of sound).

Jellyfin's live TV remux can't follow either change, so Jellyfin's copy of the channel stops there. Some players do the same.

## What SOFA King does

- When the picture stands still for 10 seconds, it tunes in again. When there's another way to get the channel (straight from your tuner rather than through Jellyfin's copy, or the other way round), it tries that first.
- Three freezes in two minutes and it stops trying: pick another channel, or come back later.
- On channels it plays itself, it keeps the sound format fixed (48 kHz stereo unless you picked 5.1 or 7.1 under Speakers), which gets mpv through most ad breaks.

## What fixes it

1. **Put a relay in front of Jellyfin.** A relay or proxy that repackages the stream into one continuous stream, with steady timestamps and fixed track IDs, gives Jellyfin something it can follow. [Threadfin](https://github.com/Threadfin/Threadfin) (with its VLC or FFmpeg buffer), [Dispatcharr](https://github.com/Dispatcharr/Dispatcharr), or a relay of your own all do this. Point Jellyfin's M3U tuner at the relay's playlist instead of the services' own.
2. **Make sure "Ignore DTS" is off** for these sources, in the tuner's settings (below). With it on, Jellyfin's copy stopped at ad breaks.
3. **Prefer the services that hold up.** Where a channel is offered by several services, pick the ones that get through ad breaks. In testing, **Tubi, Samsung TV Plus and Local Now** held up well; **Plex, Pluto and Vizio** did not. SOFA King shows which service each copy of a channel comes from (on the channel's row and in mpv's menu), and **Settings → Setup → TV stations** sets which source is tried first.

## Jellyfin's tuner settings

Dashboard → Live TV → Tuner devices → your M3U tuner:

- **Ignore DTS** (decoding timestamp): off.
- **Read input at native frame rate:** try it on.
- **Allow fMP4 transcoding container:** try it off (plain TS copes better with a switch in the middle of the stream).
- **Allow stream sharing:** on, so one copy of a channel serves every player.
- **The tuner's address:** give it one this TV can reach too (an IP address rather than a name only the server knows, like "dockerhost"). Then SOFA King plays the channel straight from the tuner, with no Jellyfin copy in between to stop at the ads.

Option names vary a little between Jellyfin versions.

## Not through Jellyfin

If the channel list comes from FastChannels or Tunarr directly, check that this TV can reach it (the same network, an address it knows). Another copy of the same channel, from another service, may behave better.

See also: [Live TV](live-tv.md).
