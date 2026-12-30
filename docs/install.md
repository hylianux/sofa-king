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

**The easy way:** in SOFA King, Settings → Setup → Steam → **Add to Steam**. It adds itself to your Steam library with all its pictures (the tiles, the banner, the logo and the icon). If you have Decky Loader, it goes straight into the open Steam, in Game Mode too. Without it, on the desktop, the app asks whether it can close Steam for a moment, and starts it again straight after; in Game Mode it asks to let SOFA King talk to Steam, then needs one restart of Steam (Steam button → Power → Restart) before you press the button again. Already added it by hand? The same button puts the pictures on it, and points it at the copy you pressed it in. If a controller does nothing in it, see step 2 below (Steam Input).

**By hand** (on the Steam Deck, in **Desktop Mode**: Steam's artwork options are only in its desktop window):

1. In Steam: **Games → Add a Non-Steam Game to My Library → Browse**, pick the AppImage, then **Add Selected Programs**.
2. Right-click it in your library → **Properties** → **Controller**: Steam Input can be on or off, and a Steam Controller needs it on. If a controller does nothing in the app, try the other setting here.

**The screen dimming during a film.** While a film, show or live channel plays, the app tells the computer someone's watching, so the screen doesn't dim or the computer go to sleep (paused, it's allowed to again). Desktops listen for this, but Steam's Game Mode doesn't, so there the dimmer still comes on. Ways round it:

- **The tidy fix:** install [Decky Loader](https://decky.xyz) (in Desktop Mode), then the plugin [DeckyInhibitScreenSaver](https://github.com/xfangfang/DeckyInhibitScreenSaver) from its Releases page, and switch on its Background Monitor. It adds the listener Game Mode is missing.
- **Steam's own settings:** turn its screen dimming off, or make it longer.
- **Let the app do it (experimental):** Settings → Advanced → Steam's Game Mode. *Turn Steam's dimming off while something plays* (films, shows, live TV, music and radio) does what the plugin does, through Steam's debugging port, and afterwards puts back exactly the dim and sleep times you had (if they're already Disabled, it changes nothing; if it can't read them, it leaves them alone) (restart Steam once; while that port is open, any program on the computer could control Steam). *Pretend someone's using the controller* makes a pretend controller (or keyboard) that nudges every 30 seconds so Steam sees someone there; it's untested in Game Mode, so try both kinds. Both only act in Game Mode, while something plays (paused doesn't count). If the plugin is installed (or running), both say they aren't needed.

**Sharper websites (Steam's Sharp filter, which is FSR).** Netflix, Hulu and the like send a Linux computer about 720p at most. Steam's scaling filter can enlarge that more sharply, but only for a window smaller than the screen, and it would blur the app's own screens if you shrank the whole app. So: Settings → Advanced → Steam's Game Mode → *Websites drawn at*, pick 1280×720 (or 1600×900, or 1920×1080 for a 4K screen). Websites then open in their own window that size, which Game Mode enlarges to fill the screen; Home, Settings and the rest stay full size. Then, while SOFA King is running, open Steam's ⋯ menu → Performance:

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

## Turning your TV on and off

A computer can't switch a TV on and off through the HDMI cable the way a games console or a Shield does: PC graphics cards don't carry the HDMI-CEC signal for it. Most smart TVs can be switched over your home network instead, and SOFA King can do it. Steam itself has no setting for this.

Pick your TV's brand in Settings → Setup → Steam → *Your TV: on and off from Steam*:

| Brand | Turning it on | Turning it off | Set up |
| --- | --- | --- | --- |
| **Sony Bravia** (Android TV, Google TV) | its remote's WakeUp button, over the network | Sony's IP control | address + Pre-Shared Key (below) |
| **LG** (webOS, 2014 on) | Wake-on-LAN | its own remote-control connection | address, then **Pair** and *Allow* on the TV |
| **Samsung** (Tizen, 2016 on) | Wake-on-LAN, then its power button if it's still in standby | its power button | address, then **Pair** and *Allow* on the TV |
| **Roku TV** (TCL, Hisense and others with Roku built in) | its PowerOn button | its PowerOff button | address only |
| **Vizio** (SmartCast, 2016 on) | its power button | its power button | address, then **Pair** and the PIN the TV shows |
| **Other** (any TV with Wake-on-LAN) | Wake-on-LAN | can't | the TV's network address (MAC) |

**Only Sony has been tried on a real TV.** The others follow each brand's published way of doing it (the same ways Home Assistant and phone remote apps use) and were checked against pretend TVs only. If yours works, or doesn't, the log (Settings → Advanced → Developer → debug logging) says what was sent and what the TV answered: worth sending in.

Each brand's steps on the TV are under its button in Settings. In short: LG needs *TV On With Mobile* (Turn on via Wi-Fi); Samsung needs *Power On with Mobile*; Roku TVs need *Control by mobile apps* (Network access: Default or Permissive) and *Fast TV start*; Vizio may need Power Mode *Quick Start*. Wake-on-LAN needs the TV's network address (MAC): SOFA King learns it when the TV answers while it's on (Pair, Check, or typing its IP address), or you can type it. A TV plugged into the router by cable wakes more reliably than one on Wi-Fi. With **Other**, SOFA King can't ask whether the TV is on, so there's no Turn TV off, and the wake helper sends the wake-up on any button press (harmless when the TV's already on).

### Sony Bravia

**On the TV, once:**

1. **Settings → Network & Internet → Home network → IP control** (older Android TVs: Settings → Network → Home network setup → IP control).
2. **Authentication:** *Normal and Pre-Shared Key*.
3. **Pre-Shared Key:** make up a key (a few numbers is fine). You'll type the same one into SOFA King.
4. Turn on **Remote start** (Settings → Network & Internet → Remote start). Without it the TV can be turned off but not back on. It uses a little more power while the TV is in standby.
5. Note the TV's address, under Settings → Network & Internet → your network (an IP like 192.168.1.40). Your router can keep it from changing: look for "address reservation" or "static lease".

**In SOFA King:** Settings → Setup → Steam → *Your TV: on and off from Steam*, Sony. Type the TV's address, and the Pre-Shared Key in its password box (shown only as dots, never written to the log, and only ever sent to the TV). **Check** asks the TV whether it's on; **Turn on** and **Turn off** try it.

### For every brand

Once it's set up (Other: only what turns the TV on):

- **Turn TV off** appears in the menu (Start), just above Quit. It turns the TV off straight away, with no question, and the menu closes. Your next press on the controller turns the TV back on (that press does nothing else).
- **Turn the TV on when SOFA King starts** and **Turn the TV off when you quit SOFA King**, two switches.
- **Add TV Off to Steam:** a tile in your Steam library, with its own picture, that works anywhere in Steam, Game Mode and Big Picture included. Start it like a game: the TV switches off and it closes again straight away, without opening SOFA King. It's added the same way as SOFA King itself, from Game Mode too. There's no TV On tile, since with the TV off you couldn't see it to pick it: the wake helper below (any controller button) or *Turn the TV on when SOFA King starts* turns it on. (`--tv-on` works from a script or terminal, if you want it.)

**Wake the TV with any controller button, even with SOFA King closed:** a switch that installs a small helper. It starts when you log in and runs in the background (Steam, Game Mode, Big Picture, the desktop, SOFA King open or not): when any button on any controller is pressed and the TV is in standby, the TV comes on. A burst of presses asks the TV once; a button held down counts once; keyboards and mice never count. It reads controllers the way games do, without taking them over, including a Steam Controller or a Steam Deck's controls while Steam is using them.

- It goes in your home folder (`~/.local/share/sofa-king/tv-wake.py`, a systemd user service `~/.config/systemd/user/sofa-king-tv-wake.service`, and the TV's brand, address, network address and key in `tv-wake.json`, readable only by you), so it needs no admin password and works on SteamOS, Bazzite and other systems whose own files can't be changed. Switching it off stops it and removes all three. A new version of SOFA King updates it by itself.
- It needs Python 3 and systemd's user services, which SteamOS, Bazzite, Fedora, Arch and Ubuntu all have; if they're missing, the switch says so.
- Controllers must be readable without admin rights. Systems with Steam installed have the rules for this (Steam's controller rules, and systemd's for joysticks).
- Steam Controllers (2015 and 2026) and the Steam Deck are read through their own raw reports, so they wake the TV even in Steam's own menus with SOFA King closed (Steam only passes them on as an ordinary gamepad while a game, SOFA King included, is open). Only buttons and triggers count: the 2026 controller's touch sensors don't, so picking it up doesn't wake the TV.
- What it did goes to the system journal: `journalctl --user -u sofa-king-tv-wake`.

**Checking on the TV, and how it's turned on:** SOFA King and the helper each ask the TV every 30 seconds (not with Other, which can't be asked) whether it's on, so a TV switched off with its own remote is noticed too. While the TV is off, a controller press in SOFA King only turns it back on; it doesn't also move the highlight on a screen you can't see. A Sony TV is turned on by pressing its remote's WakeUp button over the network, the way Sony's phone remote apps do. Sony's other way of turning it on ("set power") once left a TV with a dark screen (sound, but no picture, even for its own menus) when it came a few seconds after the TV went off; the WakeUp button brought the same TV straight back every time, so there's no waiting. A TV that won't take remote codes is turned on the other way.

**After waking it,** SOFA King and the helper watch for up to 20 seconds for the TV to show its input again (other brands: only that it says it's on) (it says "on" at once, then names the input, HDMI 3 or whichever, a couple of seconds later), and write how it went in the log: `the TV is showing HDMI 3 (2.0 s)`, or `says it's on but hasn't shown any input`, which means it's on one of its own apps or its screen stayed dark. If you get a dark screen, that line and the time before it are what to send.

If it doesn't work, the note under the boxes says why: the TV didn't answer (check the address, that it's on the same network, and the setting that lets it be turned on from standby), it refused the key or the pairing (Sony: check the key matches, and that Authentication is *Normal and Pre-Shared Key*; others: press Pair again), or something else answered at that address (check the brand).

## Updates

The app updates itself. Each time it starts, it checks for a newer version. When there is one, it says so, with what's new: **Show me** takes you to the Update button in **Settings → Setup → Updates**.

**Update** downloads it in the background, checks it isn't damaged, and swaps it in, under the same name. **Restart now** switches to it straight away; otherwise it's used next time you start.

- **Look for updates by itself** switches the checking off.
- **Include test versions** also offers versions still being tested (like 0.2.0-beta.1).
- Checking sends nothing about you or what you watch.
