# Music and radio

[← Back to the README](../README.md)

## The Music tab

Music works the way films do: find an artist, album or song, then see where you can play it.

- **The tab:** a search bar, then *New on your servers*, *Radio*, *Ambient on your servers* (albums in any genre with "ambient" in its name: Ambient, Dark Ambient…; a different handful each time), *Made for you* and what's popular.
- **The Music Library tab** (next to Video Library) browses everything on one of your servers instead: artists, album artists, albums, albums by year, or genres, with A to Z (or the decades) down the left. Navidrome servers come first. On Plex, Artists and Album artists are the same list (Plex only keeps album artists); on Navidrome, Artists may also only show album artists, depending on the server's version and settings. Explicit albums are left out while parental controls are on.
- **Search:** artists, albums and songs, from Deezer and MusicBrainz. MusicBrainz also knows bootlegs, promos and tributes.
- **Search your servers too:** what your own Navidrome, Jellyfin and Plex servers have comes first, under *Songs on your servers*, *Albums on your servers* and *Artists on your servers*. You can type a song and its artist together (*Marigold Nirvana*): every copy of that song is listed, one card for each album it's on and each server (named when you have more than one), then songs with the same name by other artists. A song there plays straight away.
- **An artist's page:** shelves for albums, EPs, singles, live albums and so on, then *Unofficial* (bootlegs), *Tributes and covers*, *Appears on* and *Related artists*. Albums you have on your servers get a green dot (matched by their MusicBrainz tags if they have them, otherwise by title). Anything of theirs on your servers that the catalogue doesn't know about goes on *Only on your servers* shelves, one for each kind (albums, EPs, singles, live, compilations, soundtracks, remixes, demos, bootlegs). The kind comes from the album's release-type tag (RELEASETYPE, as MusicBrainz Picard writes it; Navidrome passes it on, and Plex has its own album kinds), or Navidrome's compilation flag. Untagged albums are sorted by words in their title (*Live at…*, *Demos*, *- Single*), and anything else counts as an album. An artist the catalogue doesn't know at all, or when it can't be reached, still gets a page: just those shelves.
- **Other editions:** on an artist's page, each album shows once; your extra editions of it (remasters, anniversary editions, other pressings) are on the *Other editions on your servers* shelf at the bottom. The same edition on two servers counts once.
- **An album's page:** your servers first (*Play from your servers*, plays in mpv), then *Listen on*, with YouTube Music first. A filled button opens the album itself; an outlined one opens that service's search for it. When you have more than one version of the album (a remaster, an anniversary edition, another country's pressing), Play is for the album itself: the copy you picked, or else the original. The rest are under *Other versions on your servers*, each named by what's in brackets in its title (or its version tag) and its year; choosing one opens its own page, with its own track list (B comes back). Left from the track list goes back to what you last had selected on the left, and Right from the left side back to the song you were on.
- **Made for you:** playlists from ListenBrainz. Songs you have play from your servers; the rest play on YouTube Music.

## Music settings

Music settings are spread over two tabs: servers and accounts under **Settings → Setup** (Home servers, Radio stations, Scrobbling, Music recommendations), and what you see and hear under **Settings → Playback → Music** (Pictures, Music services, Artist pages).

- **Subsonic servers:** Navidrome, Gonic, Airsonic, Ampache, LMS, Nextcloud Music, or anything else that speaks Subsonic. Give it the address, your name and password. Your password isn't kept, only a scrambled form the server can check, and it only ever goes to that server.
- **Folders:** which of a server's libraries to use (none picked means all of them). To leave a pile of unsorted music out, make it a separate library on the server and don't pick it.
- **Music services:** which services get a button on album pages, and whether your Jellyfin and Plex music shows.
- **Recommendations:** your ListenBrainz name, for *Made for you*. *Related artists* come from ListenBrainz with no setup, or from Last.fm with a key on a Last.fm Pro account (*Set up Last.fm* walks you through it).
- **Pictures:** what's on screen while music and radio play (see below).
- **Artist pages:** switch off any of the slower shelves.

## Pictures while music plays

While songs and stations play, the screen shows the album's cover (or the station's logo) or a visualiser that moves with the music, with what's playing written on it. **R3** (press the right stick) changes the picture, and the one you end on is used next time. You can also pick it in **Settings → Playback → Pictures**.

- **Album art:** the cover, big, over a blurred copy of itself, with soft light rising from the bottom.
- **Light bars:** bars of light for each note, mirrored in a glossy floor.
- **Waterfall:** notes fall down the screen like a piano roll as they're played.
- **Laser:** the left and right channels drawn against each other, leaving glowing trails.
- **Waves:** the sound wave itself, glowing.
- **Kaleidoscope:** the laser folded four ways, slowly turning.
- **Spectrogram:** the sound as heat, scrolling sideways.
- **Off:** black, with just what's playing.

Most of them have the blurred cover behind them too. mpv draws them with your computer's processor: on a slow computer (or to save a Steam Deck's battery), Album art, Waterfall and Spectrogram are the lightest. Songs with their own video (music videos) show that instead.

### Lyrics

While a song plays, its lyrics show along the bottom of the screen, in time with the song: the line being sung, big, with the next one under it. They step out of the way while the menu or the progress line is up.

They come from your own server when the song has timed lyrics there (Navidrome and Jellyfin read them from the song's tags, or from a `.lrc` file beside it), and otherwise from [LRCLIB](https://lrclib.net), a free collection of timed lyrics that needs no account. Songs without timed lyrics show none.

To switch them off or on: the menu (▲ or Start) → **Picture → Lyrics** while a song plays, or **Settings → Playback → Pictures**. The choice is remembered.

## Scrobbling (keeping a record of what you play)

Songs you play from your servers can go on your **ListenBrainz** profile. ListenBrainz is free and open (it's run by the people behind MusicBrainz), and it's what **Made for you** playlists are built from.

To connect it:

1. On listenbrainz.org, sign in, open **Settings** (under your name) and copy your **User token**.
2. In the app, go to **Settings → Setup → Scrobbling → Connect ListenBrainz**. The easiest way is to scan the code with your phone and paste the token there.

That's it: no key, no secret, nothing to allow. If *Made for you* wasn't set up yet, it's filled in with the same name.

**Last.fm too, if you already have a key.** Since December 1, 2026, making a new Last.fm API key needs a paid Pro subscription, but keys that already exist keep scrobbling for free (looking things up, such as Last.fm's related artists, needs Pro; without it the app uses ListenBrainz's). It needs the key, the key's **shared secret** (Last.fm shows it only right after the key is made), and your permission once: *Sign in to Last.fm* opens Last.fm's page, where you press Allow. The easiest way to bring the key and secret over is your phone: scan the code during setup and paste each one into the page, in either order.

ListenBrainz can't pass plays on to Last.fm. If you want both, connect both and each song goes to each.

Once either is connected, each of your music servers gets its own switch. Switch off any server that already sends its plays itself (Navidrome can, to ListenBrainz or Last.fm, and so can Jellyfin with a plugin), or its songs will count twice.

A song counts once you've heard half of it or four minutes of it, whichever comes first. Songs under 30 seconds never count. Internet radio isn't sent.

## A party

**Start a party** (beside the search bar on the Music tab) lets everyone add songs from their phones to one queue that plays in mpv.

- **Guests** scan the big code on the TV (phones need the same Wi-Fi), pick a name, then find a song on your music servers (*Marigold Nirvana* works) or paste a YouTube, SoundCloud or Bandcamp link. *Add* puts it at the end, *Next* asks for it to play next. Their page shows what's playing and what's coming, with who added each one. Links need **yt-dlp** installed on this computer, and play as sound only.
- **The host** (you) runs it from the party screen, or from your phone with the small code: ▲ moves a song up, *Next* plays it next, ✕ takes it out. Keep the small code to yourself: it's the one with those buttons.
- **The rules:** how many songs each guest can have waiting (no limit, 3, 5 or 10); *Guests' songs wait for my OK* (you OK each one first); *No explicit songs* (as marked by your server; links have no mark); *Big lyrics, for singing along*.
- The first song starts as soon as someone adds one, and the queue carries on by itself. B in mpv stops the music: the party screen then has **Play**. B on the party screen leaves it with the party still going; **End the party** stops the music, empties the queue and closes the guests' page.
- A guest's code only reaches the party page: not the phone remote, and not the host's buttons.

## Radio

*All stations* on the Music tab's Radio shelf opens the Radio screen: *Favourites*, *Your stations*, *Recently played* (newest first; ✕ takes a station off, *Clear all* empties it after asking), *Popular* in your country, *Ambient* (SomaFM's calm channels, when SomaFM is on, then ambient stations from Radio Browser), *SomaFM*, *Search* and *Country*. ☆ beside a station makes it a favourite. **L1 / R1** switch between the tabs (passing over Search, which asks you to type).

Stations play in mpv. Previous and next move between stations, and the screen shows the song playing if the station sends it. Press B twice to stop.

**Settings → Setup → Radio stations** adds your own stations (a stream's address, or an M3U or PLS playlist) and switches SomaFM off.
