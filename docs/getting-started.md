# Getting started

[← Back to the README](../README.md)

## The setup wizard

The first time you start the app, Home says **Welcome to SOFA King**. **Let's get set up** starts the setup wizard: it goes through Settings one part at a time, with instructions at the top of each and **Back** and **Next** at the bottom. Skip anything you don't use. The steps:

1. Search (the free TMDB key below)
2. Your streaming services (see below)
3. Home servers (Jellyfin, Plex, Navidrome or any Subsonic server)
4. TV stations (channel lists, iptv-org)
5. Radio stations
6. Trakt
7. Scrobbling (ListenBrainz, Last.fm)
8. Music recommendations
9. Mood (how the app looks and sounds)
10. Layout (how Home is arranged)
11. Apps (mpv, VacuumTube, Jellyfin Desktop)
12. Steam

Each step says where it is in Settings, for later. **Leave the wizard** stops at any point. Run it again any time from **Settings → Setup → Setup wizard**. Your phone can do the typing: scan the code, paste or type on the page that opens.

## Set up search (a free TMDB key)

Search, title pages and the suggestion rows use a free key from TMDB (themoviedb.org). The wizard's first step, or **Settings** (the gear at the top right) → Setup → Search, has three ways:

- **Paste it from my phone:** scan the code and paste your key on the page that opens. It has a link to TMDB's API settings, so you can copy the key there first.
- **Find it on themoviedb.org:** opens TMDB's API settings in the app. Sign in, copy the **API Read Access Token** (the long one), then press Start and pick *Back to settings*. The copied key is picked up for you. If copying doesn't work, *Use the key on this page* in the same menu reads it off the page.
- **Use copied key:** if it's already copied.

## Your streaming services

**Settings → Setup → Your services** has a switch for each paid service (Netflix, Hulu, Disney+, Prime Video, HBO Max, Peacock, Paramount+, Apple TV, YouTube). Switch off the ones you don't have. Free services (Tubi, Pluto TV, The Roku Channel, Plex, Kanopy, Hoopla) always count; live TV doesn't. Until you pick, every service counts.

A genre's list then has **Only what's on your services** at the top, on to start: it shows only what you can stream on your services or for free (not titles you'd have to rent or buy). Switch it off to see everything; the app remembers which you chose. The "… for you" rows and Home's *Movies on your services* and *Shows on your services* follow your services too. Titles on your own Jellyfin or Plex server aren't counted by this switch, since the list comes from TMDB's streaming listings.

**Search** has the same switch, beside *Results for …*, on to start: films and series you can't stream on your services, a free one, or your own Jellyfin or Plex server are left out, and the heading says how many. People and live channels always show. Switch it off to see everything (remembered). Titles show as soon as they've been checked, top ones first, with stand-in cards for the rest.

On a title's page, your services come first under **Watch on** (the first one is lit, ready for A), then free ones; services you don't have come after, dimmer and marked *Not one of yours*. If it's only on services you don't have, the heading says so.

## Getting around

Home has two sides, **Video** and **Music**, with a switch at the top left. Each has its own tabs; **L1 / R1** (or **Ctrl** with **◀ ▶** on a keyboard) go through the tabs of the side you're on, and the app opens on the side you used last. Video has Home, Live TV, Genres and Library; Music has its own Home and Library.

The tabs:

- **Home:** your rows. **Jump back in** (what you're partway through on Jellyfin and Plex, and anything you went to watch on a service, so a title that wouldn't play is easy to find again; a film leaves once your server or Trakt says you've watched it, or you mark it watched, a series when you choose *Take it out of Jump back in* on its page; or press **X** on any of its cards and say *Take it out*: one from your server stays hidden until you play it again, and nothing changes on the server), **New films on your servers** and **New series on your servers** (what was added to your Jellyfin and Plex servers last, newest first; a title on two servers shows once), up to three **… for you** rows (see below), **Inspired by what you've watched**, then **Trending** and what's popular on your services. The selected title fills the top of the screen with its picture and where you can watch it. **More**, at the end of a row, opens the whole list.
- **Up next** (the next episode of each show you're watching on your servers) is a row you can switch on, in **Settings → Interface → Screen → Up next row on Home**. It goes under Jump back in.
- **… for you rows** (such as *True crime for you* or *Science fiction for you*): the kinds of things you watch most, worked out from what you've watched in the past year. That means Trakt, your Jellyfin and Plex servers, and what you've marked as watched or opened to watch here (those last two count less). Recent watches count more. Broad genres like drama and comedy count less, so narrower tastes come through, such as documentaries about crime (the **True crime** genre, also on the Genres tab). A kind needs at least three of your titles. When two kinds are made of nearly the same titles, only the narrower one shows. What you've already seen is left out, and **More** opens the genre's whole list with its filters. Everyone using the app shares one history, so the rows can mix two people's tastes. Switch them off in **Settings → Interface → Screen → Picked for you rows on Home**.
- **Live:** live TV channels and their guide. See [Live TV](live-tv.md).
- **Genres:** the usual genres, plus **See all genres** for 50-odd more (holidays, superheroes, anime, K-dramas, the '80s…). A genre's full list has **Hide what I've watched this month** at the top: films and series you've watched in the past 30 days (going by Trakt, your Jellyfin and Plex servers, and films you marked watched in the app; a series counts once you've watched any episode) are left out, and it says how many. Mark a film watched on its page and it's gone from the list as soon as you go back. It stays on until you switch it off. Under Movies / Shows, **All lengths**, **Half length** and **Full length** narrow the list: half length is films under an hour (TV specials like the Christmas classics, and shorts) and half-hour shows; full length is films of an hour or more and longer shows. Each list starts on All lengths. Above the films and shows, **Live channels** lists your live channels that fit the genre, going by the channel's name and category (Comedy finds *Comedy Central* and a list's *Comedy* channels, True crime finds *Forensic Files*, Ambient finds fireplaces and aquariums); ◀ ▶ go along the row (it scrolls with you), and it folds away as you go down the films and shows, coming back at their top; there's no row when none fit. **Ambient** is a genre too: calm things to have on (slow TV, fireplaces, aquariums, scenery, relaxation).
- **Did you watch it?** When you go to watch a film somewhere else (a streaming service's website, YouTube or VacuumTube, mpv) and come back 20 minutes or more later, the app asks whether you watched it: **Mark it as watched** or **Leave it alone** (where it starts). It isn't asked when you're back sooner, or when your server or Trakt already says you watched it. Marking a film watched, here or on its page with **Mark as watched** (under *Seen it?* on the right-hand side), works without Trakt too: the app keeps its own list, and tells Trakt as well when it's connected.
- **Music:** see [Music and radio](music.md).
- **Video Library:** everything on your Jellyfin or Plex servers, A to Z. Pick a server, then one of its libraries: each has its own button, named as it is on the server (Movies, TV Shows, Clips, Shorts…). Music, photos and collections aren't shown here (music has its own Library). The letter bar on the left jumps to a letter in that library, and each server remembers the library you picked last.
- **Music Library:** everything on one of your music servers (Navidrome or any Subsonic server, and Jellyfin or Plex music): **Artists**, **Album artists**, **Albums**, **Years** (albums oldest first, with the decades down the left) or **Genres** (pick one for its albums; B goes back to the genres). A to Z down the left jumps to a letter ("The Beatles" is under B). Your servers are along the top when you have more than one.

On any tab but Home, **B** goes straight back to Home.

Pick a title to see which of your services streams it. Your own servers always come first.

How the rows are laid out (Netflix-style, plain rows, a grid, PS5, PS3) is up to you: see [Themes](themes.md).

## Controls

These are the defaults. Change any of them in **Settings → Controller**.

| Button | Does |
|---|---|
| D-pad / left stick | Move around |
| A | Select |
| B | Back (on websites, a page back). On a tab other than Home, B goes to Home. Where there's nothing to go back to, B opens the menu; in the menu, B closes it |
| Start | Open or close the menu (Tab on a keyboard) |
| Select | Search, from anywhere in the app (films, shows, episodes, live TV and music at once). Or, if you'd rather, switch between the Video and Music sides: **Settings → Controller**. On websites, a video's full screen: on, and off again |
| R3 | On-screen keyboard on websites (A on a text box works too) |
| Y | Play / pause; a space when typing; **back to the top** of any long list: Home's rows (to the first row), the Live channel list, a genre's list, the library, search results, episode lists, Settings, a title's page. Home's footer shows *Y Back to top* when it would take you somewhere |
| X | Delete a letter |
| Right stick | Move the pointer on websites |
| R2 / L2 | Click / right-click at the pointer on websites; in the app, a screenful down / up in long lists |
| R1 / L1 | Scroll on websites; switch tabs in the app |

**Any controller, and as many as you like.** Everything plugged in works at once, and nobody has to be "player one": gamepads, arcade sticks, flight sticks, through Steam or not. SOFA King knows the buttons of several hundred controllers. For one it doesn't know, it goes by what the system says each button is; if a button does the wrong thing, change it in **Settings → Controller**. (On Linux. The log lists each controller as it's plugged in.)

**Switching one off.** **Settings → Controller → Your controllers** lists every controller SOFA King has seen, plugged in or not, with a switch for each; press a button on one and its line lights up. One that's off does nothing in SOFA King, in mpv included: for one that moves things by itself, or that somebody else is holding. Hold its Start button for 5 seconds to switch it back on. Two of the same make and model share a switch. Other apps and games still hear it, and so does the helper that turns your TV on, and mpv when it reads the controller itself.

The buttons on screen look like your controller's: PlayStation (✕ ○ □ △ in their colours, Options, Create), Xbox (A B X Y in their colours, ☰ Menu, ⧉ View, LB/RB), Nintendo (B and A swapped, +/−), the Steam Deck and the 2026 Steam Controller (☰ Menu, ⧉ View), the first Steam Controller (its ◁ ▷ arrows), or plain names for anything else. The exact model is read from the controller itself; through Steam, where every controller looks like Steam's own, Steam says which one it really is (otherwise it's the last one connected, if there are several). Use the keyboard and they turn into keys instead (Enter, Esc, F10, Backspace, Space, Tab); press a button and they're the controller's again. **Settings → Controller** shows which it's going by.

**On a keyboard:**

| Key | What it does |
| --- | --- |
| Arrows | Move around |
| Enter | Select. After typing: Done, or over to the search results |
| Backspace, Esc | Go back; with nothing to go back to, open the menu. In a text box, Backspace deletes a letter |
| Tab | Open or close the menu (F10 too). In a website's text box it goes to the next box, as usual |
| Ctrl + ◀ ▶ | Change tabs |
| / | Search (what Select does) |
| Space | Back to the top |
| Page Up / Page Down | A screenful up or down |
| Del | Take a title out of Jump back in |

In mpv: the arrows skip back and ahead, Space or Enter pauses, Tab opens the menu, S skips an intro or credits, and Esc or Backspace stops (or steps out of the menu). On live TV, Page Up and Page Down change channel.

**Ctrl+V** (or Shift+Insert) pastes into the app's own typing screens and search boxes. **Quit SOFA King** is the last item in the menu (it asks first). B on Home opens the menu; B in the menu closes it again. You sign in to each streaming service once; it's remembered.

## Settings

Settings has tabs across the top (**L1 / R1** switch them), each with its sections down the left. Right goes into a section, Left comes back out, and Up from the top of a section goes back to the tabs. Settings reopens where you left it.

| Tab | What's in it |
|---|---|
| **Search** | Find a setting: type a word (*trailers*, *plex*, *sleep*) and pick one of the results to go straight there |
| **Setup** | Updates, the setup wizard, Search (TMDB, Watchmode), your streaming services, **Tracking** (Trakt, scrobbling, music recommendations), **Servers** (Home servers, TV stations, radio stations), **Extras** (apps, Steam, parental controls) |
| **Interface** | Screen (full screen, trailers, the screen saver, animations, screen size), layout, mood, saved themes, and advanced theming (colours, fonts, sounds, effects, backgrounds) |
| **Playback** | **Video:** playing, skipping, *Are you still watching?*, Default display. **Music:** pictures, music services, artist pages |
| **Apps** | YouTube: where it opens, the extras, SponsorBlock |
| **Controller** | The controller, a switch for each one you have, the on-screen keyboard, which button does what in the app and in mpv |
| **Advanced** | **Steam's Game Mode:** staying awake, dimming fixes, sharper websites. **Developer:** debug logging, the log, Test as a new user |

**Default display** (Playback) picks the screen things open on. Picking one moves SOFA King itself there, and mpv opens there too; other apps it starts (VacuumTube, Jellyfin Desktop) open where you're working on most desktops, so they follow. Some desktops, Wayland ones especially, decide where windows go themselves.

While watching something, **Start** opens the menu, which has Settings. Settings opened there sits over your show: **B** steps back out, and **Start** closes everything at once.

## The screen saver

After 10 minutes with nothing pressed on the app's own screens, a screen saver comes up: pictures of films and shows (from Home's rows and your servers' *Jump back in*) and album covers from your music servers (Jellyfin, Plex or Navidrome), taken in turn, one after another, with the name along the bottom. Any button wakes it, and that press does nothing else. It never comes up over a website, a film or music.

While it's switched on, it stands in for Steam's (or the computer's) dimming and screen saver on SOFA King's own screens: the screen is kept awake there, as during a film, so the system's own timer doesn't run out first. In Steam's Game Mode, Steam only hears that through the Decky plugin *DeckyInhibitScreenSaver*, or with **Settings → Advanced → Dimming fixes → Turn Steam's dimming off while something plays** switched on (see [Install](install.md)). Over a website or another app, the system's own timers apply as usual.

Settings → Interface → Screen → **Screen saver**: on or off, how long to wait (2 to 60 minutes), what it **Shows** (*Films, shows and music*, *Films and shows*, or *Music*), and *Show it now*. With Animations off, the pictures change without fading or drifting.
