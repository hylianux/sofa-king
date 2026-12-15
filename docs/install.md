# Installing and updating

[← Back to the README](../README.md)

## Installing

1. Download **SOFA-King-….AppImage** from the [newest release](https://github.com/hylianux/sofa-king/releases/latest).
2. Make it runnable: right-click it → Properties → Permissions → *Is executable* (or `chmod +x SOFA-King-*.AppImage`).
3. Start it.

It runs on any recent 64-bit Linux. The only other thing you need is **mpv**, for films, shows and music (`sudo pacman -S mpv`, `sudo apt install mpv` or `sudo dnf install mpv`).

To have it in your apps menu, [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) or AppImageLauncher adds it for you.

The first time it starts, Widevine (what Netflix and the like need) downloads in the background.

## Adding it to Steam (and the Steam Deck)

**The easy way:** in SOFA King, Settings → General → Steam → **Add to Steam**. It adds itself to your Steam library with all its pictures (the tiles, the banner, the logo and the icon). Steam only takes new games while it's closed, so if Steam is open the app asks whether it can close it for a moment, and starts it again straight after. In Game Mode Steam can't close (it's the whole screen), so do it from Desktop Mode. Already added it by hand? The same button puts the pictures on it, and points it at the copy you pressed it in. Then do step 2 below (Steam Input) yourself.

**By hand** (on the Steam Deck, in **Desktop Mode**: Steam's artwork options are only in its desktop window):

1. In Steam: **Games → Add a Non-Steam Game to My Library → Browse**, pick the AppImage, then **Add Selected Programs**.
2. Right-click it in your library → **Properties** → **Controller**: set it to **Disable Steam Input**. Otherwise Steam keeps the controller to itself and the app can't see it.

**The screen dimming during a film.** While a film, show or live channel plays, the app tells the computer someone's watching, so the screen doesn't dim or the computer go to sleep (paused, it's allowed to again). Desktops listen for this, but Steam's Game Mode doesn't, so there the dimmer still comes on. Ways round it:

- **The tidy fix:** install [Decky Loader](https://decky.xyz) (in Desktop Mode), then the plugin [DeckyInhibitScreenSaver](https://github.com/xfangfang/DeckyInhibitScreenSaver) from its Releases page, and switch on its Background Monitor. It adds the listener Game Mode is missing.
- **Steam's own settings:** turn its screen dimming off, or make it longer.
- **Let the app do it (experimental):** Settings → Advanced → Gamescope fixes. *Turn Steam's dimming off while something plays* (films, shows, live TV, music and radio) does what the plugin does, through Steam's debugging port, and afterwards puts back exactly the dim and sleep times you had (if they're already Disabled, it changes nothing; if it can't read them, it leaves them alone) (restart Steam once; while that port is open, any program on the computer could control Steam). *Pretend someone's using the controller* makes a pretend controller (or keyboard) that nudges every 30 seconds so Steam sees someone there; it's untested in Game Mode, so try both kinds. Both only act in Game Mode, while something plays (paused doesn't count). If the plugin is installed (or running), both say they aren't needed.

**Sharper websites (Steam's Sharp filter, which is FSR).** Netflix, Hulu and the like send a Linux computer about 720p at most. Steam's scaling filter can enlarge that more sharply, but only for a window smaller than the screen, and it would blur the app's own screens if you shrank the whole app. So: Settings → Advanced → Gamescope fixes → *Websites drawn at*, pick 1280×720 (or 1600×900, or 1920×1080 for a 4K screen). Websites then open in their own window that size, which Game Mode enlarges to fill the screen; Home, Settings and the rest stay full size. Then, while SOFA King is running, open Steam's ⋯ menu → Performance:

- **Scaling filter: Sharp.** That's AMD's FSR upscaling under Steam's name for it (the choices are Linear, Pixel and Sharp; older Steam versions listed FSR and NIS by name). Linear is a plain, softer enlargement; Pixel keeps hard pixel edges and suits old games, not films.
- **Sharpness:** to taste, 0 to 5 (start in the middle and compare on a dark, detailed scene).
- **Scaling mode: Auto or Fit.** The website window is the screen's shape, so either fills it. Stretch would distort a screen of another shape, Fill crops it, and Integer only enlarges by whole steps (on a 1080p TV a 1280×720 window would stay 1280×720, in a black border).

 The menu, the button hints and the keyboard come with the website; Settings opened from the menu shows full size, with the website waiting behind it. The app's own screens stop drawing while the website shows, so a moving background or effects don't take frames from the video. Only acts in Game Mode.

**If a film still looks jerky:** in Steam's ⋯ menu → Performance, make sure the **frame limit** is off (a limit below the screen's rate drops frames), and switch **Half rate shading** off. Netflix shows how many frames it dropped with **Ctrl+Alt+Shift+D** (a keyboard is needed): if that number climbs, the computer is falling behind; if it stays near zero, what you see is the usual small hitch of a 24-frames-a-second film on a 60 Hz screen, which a website can't avoid.

**Its pictures** (Add to Steam does all of this for you). Steam shows a plain grey tile for non-Steam games. Ready-made pictures are in the [build/steam](https://github.com/hylianux/sofa-king/tree/main/build/steam) folder (open each and use *Download raw file*):

| Picture | Where Steam shows it | How to set it |
|---|---|---|
| `library-600x900.png` | The tall tile in your library | Right-click the game in the library's grid → **Manage → Set custom artwork** |
| `wide-920x430.png` | The wide tile in *Recent games* | Right-click its tile in *Recent games* → **Manage → Set custom artwork** |
| `hero-3840x1240.png` | The banner on the game's page | On the game's page, right-click the banner → **Set custom background** |
| `logo-1280x400.png` | The name over that banner | Right-click the banner again → **Set custom logo** |
| `icon-256.png` | The small icon in lists | **Properties**, then click the empty square next to the name |

There's no need to send them to SteamGridDB for yourself. (If the Decky *SteamGridDB* plugin is how you'd rather do it, those pictures are only there once someone uploads them.)

## Updates

The app updates itself. Each time it starts, it checks for a newer version. When there is one, it says so, with what's new: **Show me** takes you to the Update button in **Settings → General → Updates**.

**Update** downloads it in the background, checks it isn't damaged, and swaps it in, under the same name. **Restart now** switches to it straight away; otherwise it's used next time you start.

- **Look for updates by itself** switches the checking off.
- **Include test versions** also offers versions still being tested (like 0.2.0-beta.1).
- Checking sends nothing about you or what you watch.
