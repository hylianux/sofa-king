# Live TV

[← Back to the README](../README.md)

## Where channels come from

The **Live** tab gathers channels from:

- **Channel lists:** any M3U playlist, with its XMLTV guide if it has one. Add one with **Settings → Setup → TV stations → Add a channel list**. For **FastChannels**, just its address is enough; the rest is found for you.
- **Jellyfin Live TV:** from any of your servers that has it, automatically. Channels Jellyfin gets from Tunarr, FastChannels or another tuner work away from home too.
- **iptv-org:** a free, community-run collection of public channels. The first time you open Live, the app offers your country's channels. **Settings → Setup → TV stations → Choose iptv-org channels** changes countries, languages and categories. It has no guide of its own.

## Watching

- **A** tunes in. **Right, then A** stars a channel; favourites come first.
- **Recently watched** (among the categories) lists the channels you've tuned in to lately, newest first. ✕ beside a channel takes it off; *Clear all* (at the top of the list) empties it after asking.
- Categories from your lists run along the top (Up from them goes to the tabs), plus **Ambient**: fireplaces, aquariums, scenery, rain and other calm channels, going by their names and categories. **Y** in the channel list jumps back up to the categories (and Down from there goes to the first channel). Along the categories, ◀ ▶ stop at either end. **B** goes back to Home.
- **L2 / R2** jump a screenful of channels up or down.
- **Who provides a channel** shows under its name: *The Roku Channel · via FastChannels*, *Plex · via …*, *Pluto TV · via iptv-org*. It's read from the channel's stream address, so channels only Jellyfin gives show their provider once you've tuned in.
- While watching: **L1 / R1** flip channels, **Y** shows what's on now and next, and **B** (twice) stops. The menu (▲ or Start) and the trigger panel show the channel at the top: its number, its name, who provides it, what's on until when, and what's next. It goes by itself after 5 seconds without a press.
- **Music videos:** the artist, song and album show in the bottom-left corner, as MTV did, for 5 seconds as each video starts and again for its last 5. They go by the picture, not the clock: a channel can run a minute ahead of its guide or behind it, so SOFA King watches for one video changing to the next and lines the guide up with that. Until it has seen a change since you tuned in, no cards show (when several videos are about the same length, it can take a couple of changes). Only for obvious music videos: the guide's title reads "Artist - Song", and either the guide's category is *Music* (Tunarr sets it) or that's what most of the channel plays. The artist and song come from the guide; the album is looked up in Deezer's free catalogue (only the artist and song are sent) and then on your own music servers, and is left out when it isn't known or the video is a live version. **Settings → Playback → Playing** has a switch for the start and one for the end.
- **Ad breaks that froze the picture:** free channels often switch the sound when an ad starts (stereo to 5.1, a different sample rate) just as the stream's clock starts again, and mpv waited forever. Live TV now plays with a fixed sound output (48 kHz; stereo, unless **Speakers** is set to 5.1 or 7.1), which rides over the switch. And if the picture still stands still for 10 seconds, the channel is tuned in again by itself ("The picture froze. Tuning in again…"); when there's another way to get it (see below), that's tried first ("Trying it another way…"). A channel that freezes three times in two minutes is left alone, with a note saying so. These notes have **X Learn more**: a page on why it happens and what tends to fix it, with the Jellyfin tuner settings worth trying when the channel comes through Jellyfin (Ignore DTS **off** is the one that helped here: left on, Jellyfin's copy of free channels stopped at ad breaks). **B** closes it.
- **Tuning in takes a few seconds longer than it could:** the picture starts once about 6 seconds are in hand, so it doesn't hiccup while waiting for each next piece. If it still runs out twice within a minute, it stops once to gather 12 seconds.
- **A channel that stops stays on screen:** when a stream cuts off by itself (an ad break that ends it, or a stream that breaks), the same channel is tuned in again ("The channel stopped. Tuning in again…"), never the next one in the list. If it stops three times in two minutes, or won't open at all, you're taken back to the guide with a note saying which channel isn't working.
- **Next and previous** in mpv step through the 100 channels before and after the one you picked, in the guide's order.
- **If mpv crashes** you're told so ("mpv crashed") and the log says what mpv said, instead of landing back on the guide with no word. Tuning in, where the channel comes from and why it failed are in the log even with debug logging off.
- **Still freezing at ad breaks?** Press X on the "The picture froze" note for *Learn more*: why it happens and what fixes it, with a QR code to the full write-up, [When a live channel freezes](live-tv-freezes.md) (a relay in front of Jellyfin such as Threadfin or Dispatcharr, Ignore DTS off, and which services hold up through ads).

- **Free channels through Jellyfin, at home:** when Jellyfin gets a channel as a live stream from FastChannels, Tunarr or the like, it has to re-encode it, and its copy stops for good at ad breaks. So when this TV can reach that source itself (at home, on the same network), the channel plays straight from there, ads and all, with Jellyfin's copy as the second try. Away from home, where the source can't be reached, Jellyfin's copy plays as before.
- **A title's page** lists the live channels showing it in the next two days: a line per channel (its number, name and who provides it) with every time it's on under it. **On now · watch** tunes in.

## Tidying up

- **Broken channels are hidden.** Channels are checked in the background now and then, and the guide says how many are hidden.
- **The same channel from several places shows once.** That includes a list that has one channel several times over, as FastChannels does (once for each provider: Pluto TV, The Roku Channel, Samsung TV Plus…), and the same name in two lists when one has no guide. Two channels with the same name stay apart only when their guides show different programmes at the same times (two cities' stations of one network, say). If a channel fails to play from one source, the next one is tried. **Settings → Setup → TV stations** sets which source to try first.
- **HD and SD copies** ("ESPN" and "ESPN HD") become one channel, and the sharpest copy plays first.
- **Possible duplicates:** channels with the same name that might or might not be the same (two cities' stations of one network, say) are listed in Settings. Tell it **Same channel** or **Different**, or let **Check** compare their pictures for you.

Channels and guides refresh every few hours, in the background, without slowing the app down, even with thousands of channels.

## A Jellyfin server you don't run

If a channel from someone else's Jellyfin server won't play, ask whoever runs it to turn on **"Allow video playback that requires conversion without re-encoding"** for your user (Dashboard → Users → your user → Media playback).
