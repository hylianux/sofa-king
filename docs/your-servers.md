# Your servers: Jellyfin, Plex and mpv

[← Back to the README](../README.md)

## Jellyfin

**Settings → Setup → Home servers → Add a server** looks for Jellyfin servers on your network, or you can type an address. Sign in with **Quick Connect**: the TV shows a code, and you approve it from any phone or computer signed in to Jellyfin (your profile → Quick Connect). A name and password work too.

## Plex

**Settings → Setup → Home servers → Plex → Sign in to Plex** shows a 4-letter code: enter it at **plex.tv/link**. Every server on your account is found, including ones shared with you, and each can be switched off.

## Is my server still connected?

Settings → Setup → Home servers (and Plex's list) says under each server how it's doing, from what SOFA King last heard from it:

- **Connected** (green): it answered, and when.
- **Can't be reached** (yellow): it didn't answer, since when, and when it last did. **Try again** asks it now.
- **Signed out** (red): it answered but didn't accept SOFA King's sign-in (a password changed, or the sign-in was removed on the server). **Sign in** signs in again.

A server can be signed in and still say no to Live TV: that's a permission of its own, which the server's owner gives each account (Jellyfin's Dashboard → Users). Settings → Setup → TV stations says so beside that server; signing in again doesn't change it.

While any server can't be reached or is signed out, Home's top bar shows a small notice beside the clock naming it (or how many have trouble). Press it to go straight to that server in Settings. It goes away as soon as the server is fine again.

## A server that doesn't answer

If one of your servers stops answering (it's switched off, or away from home), SOFA King waits for it once, up to 8 seconds, and then stops waiting on it: Home, search and the rest carry on with your other servers straight away. It's checked again quietly in the background, waiting a little longer between checks each time, up to every 10 minutes, and its titles are back as soon as it answers. Signing in to it always tries it.

SOFA King also keeps a list of which films and shows each server has (their TMDB ids), so search can tell what's on your servers without asking each time. It's saved, so it's ready straight after a restart, and read again in the background once it's half an hour old.

## What you get

Your servers show up all over the app:

- **Jump back in**, **New films on your servers** and **New series on your servers** on Home, and **Up next** if you switch it on (Settings → Interface → Screen).
- **Video Library**, with every movie and show on your server, A to Z (and the **Music Library** for its music: see [Getting started](getting-started.md)).
- On a title's page, a button for each server that has it, always first. Movies offer *Resume* or *Start over*; shows open their episodes. Titles are matched by their TMDB id, so your copy is found even when its name on the server differs from TMDB's ("Christmas Vacation" on the server, "National Lampoon's Christmas Vacation" on TMDB).

Episodes with no proper name or description get them from TMDB.

### Versions, sound tracks and extras

When your server's copy of a film gives you a choice, its page shows it under the buttons. It plays as you picked when titles play in mpv, which Plex always does; for Jellyfin, choose mpv under Settings → Servers → Play with.

- **Version:** other copies filed with the film, such as a RiffTrax or commentary cut. On Jellyfin, put the file beside the film with a dash and a name: `Toy Story (1995) - RiffTrax.mkv` next to `Toy Story (1995).mkv` shows as *RiffTrax*. Plex works the same way, and its editions (`Toy Story (1995) {edition-RiffTrax}`) show too.
- **Sound:** when the version you picked has more than one sound track in its file (a commentary track, say), pick one before pressing play. Without a pick, the file's own default plays. You can still change track while watching: ▲ or Start, then Audio.
- **Extras:** featurettes, deleted scenes, interviews and the film's own trailers from your server, in a row on the right. A plays one. Put them in an `extras`, `featurettes`, `behind the scenes` or `deleted scenes` folder beside the film, or name them with an ending like `-featurette`; your server's own guide has the full list. Theme songs and Plex's online trailers aren't shown.
- **A show's extras, by season:** a show's page lists the extras for the whole show. Each season's are on the Episodes screen, under that season's episodes. An extra counts as a season's when it's in an extras folder inside that season's folder (`Pretend Show/Season 02/extras/Gag reel.mkv`, or `Season 02/Featurettes/…`), when your server files it under the season itself, or when its name starts like `S02 …` or `S02E05 …`. Anything else belongs to the whole show.

If more than one of your servers has the film, Version and Sound are for the first one that offers a choice, and say which.

## Playing in mpv (recommended)

With **mpv** installed, titles play straight from your server: the original file, no transcoding, with surround sound, HDR and every subtitle format. Where you stopped and what you've watched stay in step with your other Jellyfin and Plex apps.

A show plays as a playlist, so the next episode follows on. Each season's extras play after its last episode, and the whole show's after the very last one. Trailers are left out. To turn this off, use Settings → Playback → Playing → *Play a season's extras after its last episode*.

How to control it:

- **A, B and D-pad ◀ ▶ always work:** pause, stop, and back 10 / ahead 30 seconds.
- **D-pad ▲ or Start** opens **the menu** along the bottom (below).
- **Hold L2 or R2** for **the trigger menu**: a panel with what's playing, how far in, and every button. While you hold it, every button works:

| Button | Does |
|---|---|
| A (works without a trigger too) | Pause / play |
| B (works without a trigger too) | Stop (press twice: the first press asks first) |
| Y (works without a trigger) | Skip the intro or credits (anywhere in them, even after the prompt has gone) |
| L1 / R1 | Previous / next episode |
| X | Next subtitles |
| Select | Next audio track |
| D-pad ◀ ▶ (work without a trigger too) | Back 10 seconds / ahead 30 seconds (how far is up to you, see below) |
| D-pad ▲ ▼ | Volume (kept for whatever plays next) |
| L3 (press the left stick) | Speakers: Automatic, Stereo, 5.1 or 7.1 (the one you pick is kept for next time) |
| R3 (press the right stick) | Music and radio: the next picture (cover or visualiser; see [Music](music.md#pictures-while-music-plays)) |

mpv's volume only changes this way: the keyboard's volume keys, the mouse wheel and Steam's *Steam button + stick* shortcut change your computer's volume as usual, and leave mpv's alone. Let go and the panel goes. **Trigger lock:** press L2 and R2 together, and the buttons keep working this way with nothing held and no panel in the way; press both again to go back.

On a keyboard, mpv's own overlays are switched off, so a stray key can't leave them on screen: its old control bar, the time in the corner (Shift+O), its stats (I, ?), its command line (`) and its pop-up menus (g and a letter, Ctrl+P, right-click). O and P show SOFA King's own time and progress line instead. mpv's other keyboard shortcuts (Space to pause, the arrows to skip, and so on) still work.

**The menu** (▲ or Start) looks like a streaming app's: the picture darkens softly at the top and bottom, the title sits at the top left (an episode's show, with the episode under it), the time and when it'll end at the top right, and a fine line runs across the bottom with a glowing dot travelling along it (small gaps in the line mark chapters), with the time so far and the time left under it. The same line shows for a moment whenever you skip back or ahead, and subtitles move up out of its way while it's there. Under it, a row of round buttons; the lit one says what it is. **◀ ▶** choose (while it's up they only choose: nothing skips behind it), **A** picks, **B** closes it (without stopping), and it goes by itself after 5 seconds without a press (QR codes stay until you close them). Subtitles, audio, speakers and the music picture open as a list down the right-hand side, with a tick by the one in use.

Everything the app draws over mpv uses the Inter typeface (it comes with the app; mpv older than 0.38 uses its own font instead) and your theme's highlight colour on the progress bar (Settings → Interface).

- **Playhead:** **◀ ▶** move a marker along the bar, faster the longer you hold, showing the time you'd land on. **A** jumps there; **B** leaves it where it was.
- **Play / Pause, Skip intro, Previous, Next, Stop.**
- **Subtitles, Audio, Speakers** (and **Picture** for music): a short list, the one in use marked. **▲ ▼** and **A** choose.
- **Subtitles out of step with the voices:** with subtitles on, pick **Subtitles → Timing** (the top of the list). The film plays on with a small panel at the top: **◀** shows the words sooner, **▶** later, a tenth of a second a press and faster when held. **A** keeps it, **B** puts it back as it was, **X** goes back to no change. It's remembered for that film or episode only. On a keyboard: **Z** sooner, **X** later, at any time.
- **Subtitles that drift further and further out as the film goes on:** they were made for a version running at another speed. Some way into the film (the further the better), open **Subtitles → Timing**, match the words to the voices with **◀ ▶**, then press **Y** (Fix drift): SOFA King works out the right speed for the whole film, before and after. Then **A** to keep it. If they were already out at the start, match them near the start first and press **A**, then do the same later on with **Y**. Subtitles that are pictures (from Blu-rays and DVDs) can only be moved, not fixed this way.
- **QR codes:** the title's TMDB and IMDb pages, to open on your phone (an episode shows its show's pages).

Change any of these in **Settings → Controller → Buttons in mpv**. The app reads the controller and tells mpv what to do, so this works the same with every mpv (Flathub's can't read a controller itself). If you'd rather mpv read it itself, switch off *The app's menus in mpv* there: the buttons in the table then work straight away (no trigger needed), but there's no menu; they show along the bottom when something starts and while it's paused.

**Playback options** (Settings → Playback → Playing): play the next episode automatically, play a season's extras after its last episode, skip intros and credits automatically (your server needs to have them marked, e.g. with Jellyfin's Intro Skipper plugin), ask before stopping, and ask "Are you still watching?" after a while. These show as small cards in the bottom-right corner with the button to press ("Y Skip the intro"); "Are you still watching?" sits in the middle of the dimmed picture. Changing the volume, subtitles or audio track shows a short note at the top.

**Even loudness:** a video whose file has ReplayGain tags (how loud it is, written in by tools such as rsgain) is turned up or down to match the others, so a loud clip doesn't jump out after a quiet one. Your own volume stays where you set it, and files without the tags play as they are. This works for videos played from your server in mpv. A live TV channel's stream doesn't carry the tags, even when the channel plays those same files.

**Skipping** (Settings → Playback → Skipping): how far each skip button goes, anywhere from 5 seconds to 10 minutes, back and ahead set separately. *After a pause, carry on from a second earlier* (off to start with) backs up a second whenever you carry on after pausing, so you don't miss the line you paused on.

**Play with** can also be *Jellyfin Desktop*, or the *built-in player* (Jellyfin's web player inside the app). Without mpv, the built-in player is used.

Your server's sign-in only ever goes to that server, and never appears in the log.
