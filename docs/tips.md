# Tips and troubleshooting

[← Back to the README](../README.md)

## Tips

- **Steam / Steam Deck:** Steam Input can be on or off for SOFA King; a Steam Controller needs it on. If a controller does nothing, try the other setting. [Adding it to Steam](install.md#adding-it-to-steam-and-the-steam-deck) has the steps, and pictures for its library tile, banner, logo and icon.
- **Sharper picture (FSR / NIS):** run the app inside gamescope, which can upscale with FSR or NIS. The Steam Deck's Game Mode already uses gamescope; on a desktop, try `gamescope -F fsr -- ./SOFA-King-*.AppImage` (or `-F nis`).
- **TV remotes:** a Flirc USB receiver (or a CEC adapter) can turn remote buttons into arrow keys, Enter, Escape and Tab (the menu). Remotes that act as a keyboard work as they are, if the system passes their keys on: arrows, OK, Back, Menu, Home (goes to Home from anywhere) and channel up / down (a screenful in long lists).
- **Video quality:** on Linux, Netflix and the like play at about 720p–1080p. That's a limit set by the services, not the app.
- **Your services:** `services.json` lists the streaming services you use, including free ones. Remove the ones you don't have.
- **Pausing for the menu:** the menu leaves your video playing. *Pause the video while the menu is open* (Settings → Controller) changes that.

## The log

If something goes wrong, the log helps. It's at `~/.config/sofa-king/logs/sofa-king.log`, and passwords, keys and sign-ins are always hidden in it.

**Settings → Advanced → Developer:**

- **Debug logging** adds much more detail. With it on, when a website's video won't play (Hulu's "Error playing video", say), the log also says why: what the site's player complained about, what the copy protection on this computer can do, and how the site's licence server answered. Switch it on *before* opening the website.

Websites are told this app can't play Dolby sound (AC-3, E-AC-3), which is true: Chromium on Linux has no decoder for it, though it claims to. Without that, Hulu chose its Dolby sound and failed with "Error playing video". Sites send their ordinary sound instead.
- **Get the log on my phone** shows a code to scan, which downloads the log as a text file.
- **Clear the log** empties it.
- **Test as a new user** starts the app again with nothing set up, so you can try the welcome, the setup wizard and every sign-in from scratch. Your own settings, servers, sign-ins and themes are put aside untouched, and an orange tag in the corner says you're testing. Switch it off and the app starts again with everything back; whatever you did while testing is thrown away.
