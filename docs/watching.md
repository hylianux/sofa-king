# Watching: services, search and websites

[← Back to the README](../README.md)

## Trailers

Stop on a film or series on Home for a couple of seconds and its trailer plays, streamed from YouTube (nothing is downloaded): inside the selected card in the Netflix-like layout, as Netflix does, and in the big picture at the top in PS5 and PS3 XMB. Moving to another card stops it at once, and so does opening its page, the menu, a website or anything that plays. A title without a trailer, or one YouTube won't play, just keeps its picture.

A title's page plays the whole trailer, with sound, as soon as it opens: in a box at the top of the right-hand side, showing the title's picture until the trailer starts and again once it ends. The left side (the title, description and Watch on) doesn't move. The right side scrolls under the trailer as you go down it; going back up to its first button brings the trailer back into view. Leaving the page stops it.

**Settings → Interface → Screen** has a switch for each, **Trailers on Home** and **Trailers on a title's page**, with a **With sound** switch under each (off on Home and on for a title's page to start). Trailers on Home start off if Animations is off.

## Search and title pages

Results update as you type: films, shows and people. Pick a person to see what else they're in. More results load as you go down the list.

Under the heading, a pill for each part of the search (**Films, series and live TV**, **Episodes**, **Music**) says how it's going: a spinner while it's still looking, a tick once it found something, and *No music* (and so on) when it found nothing. Grey shimmering cards hold each part's place until it's back, the last search's results stay dimmed while a new one looks, and **Nothing found** only shows once every part has finished.

After the titles named after what you typed comes **About “…”**: films and shows about it, such as documentaries about a person. TMDB can't search descriptions, so these come from its topic tags (a tag must hold every word you typed: *ted bundy*, not just *ted*); those whose description mentions it come first, then the most popular. Titles already found by name aren't repeated.

**Only what's on your services** (top right, beside Everything / Video / Music; on to start) leaves out films and series you can't stream on your services, a free one, or your own server; the heading says how many. See [Your streaming services](getting-started.md#your-streaming-services). When it left titles out, the results say so plainly: with nothing left, **Not on any of your services** and how many titles TMDB found; with some left, a line after the films. Either way, **Search every service** shows that one search without the filter (the switch stays on for your next search), and **Only my services** goes back.

**Episodes about …:** type a show and something that happens in it (*simpsons cruise*) and the show comes up first, saying how many of its episodes are about the rest; choose it for those episodes (ones with the word in their title first), and an episode for the show's page, which says which episode it was. If the show's on your server, its episode list opens at that episode. It needs at least two words, one naming the show.

**Music** comes last in the same results: songs, albums and artists on your servers, then a few from the music catalogue.

**Everything / Video / Music**, above the results, narrows the search: Video leaves the music out, Music searches music alone (with its own pills: *Your servers* and *Music catalogue*). From the Music tab it starts on Music; otherwise on whichever of Everything and Video you used last.

**A studio by name** (*rankin bass*, *rankin/bass*): its films and shows come under **From Rankin/Bass**, most popular first, after the titles named after what you typed. TMDB's title search doesn't look at who made things, so this is how the classics show up; it needs the studio's whole name (*rankin* alone isn't enough). With **Only what's on your services** on, its titles you can't stream are left out like the rest.

**Punctuation and accents:** the **&?é** key at the bottom right of the keyboard swaps the letters for punctuation (& ' - . , : ! ? / ( ) # @ + * and more) and accented letters (é è à ç ñ ü ø…); **abc** goes back. A keyboard types any of them straight away.

**Select** opens this search from anywhere.

Your live TV channels are searched too: **Live channels** whose names match, and **On your live channels** for programmes in the next two days whose titles match. Choosing one tunes in (a programme that hasn't started yet says when it does).

A title's page shows where you can watch it:

- **Your servers** first, then **Watch on**: the services you have that stream it. Each says **Included**, **Free** or **Free with ads**. An outlined button means your service only rents or sells it.
- Other services and stores are listed underneath, and **Also available** lists everywhere else.
- **Not listed? Search your free services** tries Tubi, Pluto TV, The Roku Channel and the rest anyway, since the listings for free services are often incomplete.
- **Find it on YouTube** searches YouTube for the title.
- **Show QR codes** (under *On your phone*): the title's TMDB and IMDb pages as QR codes, to open on your phone.
- **On your live TV channels**: the same title on one of your live channels, now or in the next two days. Choosing one that's on now tunes in.
- **The description** shows its first few lines; when there's more, **See more** under it opens the whole of it (and **See less** closes it again).
- **Cast & crew:** the cast first, the stars at the front in the order they're billed, then the creator, directors and writers at the end.
- **More like this**, at the bottom: the rest of its series first (for a film that's part of one), then more from the same studio when it's a small one (Rankin/Bass, say: Rudolph next to *Santa Claus Is Comin' to Town*), taken in turn with what TMDB recommends to people who liked it. A card from the series or the studio says so under its year. Choose one to open its page; B comes back to the title you were on.

Pressing a service opens its own search for the title. Your services (Settings → Setup → Your services) come first; ones you don't have come after, dimmer. The services the app knows are in `services.json`.

## Using websites with a controller

- **D-pad:** moves between links and buttons, with a thick outline on what's selected.
- **Right stick:** a mouse pointer, for anything the D-pad can't reach. R2 clicks, L2 right-clicks (A clicks too while the pointer shows). Press the D-pad and the pointer hides again. It shows over a full-screen video too; moving it brings up the site's play controls, as a mouse would.
- **R1 / L1:** scroll.
- **Select:** full screen for the video you're watching, and Select again to leave it. Sites that have their own full screen key (F on Netflix, Hulu, Prime Video and most others) are asked first, so their controls and subtitles look as usual. With no video showing, Select is Escape (it closes a site's pop-ups).
- **Start:** the menu (home, Settings, reload, quit).

A small bar at the bottom lists these controls. It hides while a video plays; turn it off in Settings → Controller.

## More free services: Watchmode (optional)

The listings often miss titles on Tubi, Pluto TV and other free services. A free Watchmode key fills those gaps, and some buttons then open the title itself instead of a search. **Settings → Setup → Search → More free services** walks you through getting one. The free plan is plenty for normal use; Settings shows how much you've used.

A service's own button always opens that service. If you have it through another one, like Paramount+ through Prime Video, use its entry in the other places to watch ("Paramount+ (Via Amazon Prime)"): that opens Prime Video.

## Trakt (optional)

Trakt keeps track of what you watch, wherever you watch it, and suggests what's next. **Settings → Setup → Trakt → Set up Trakt** guides you through it in three steps: an account, a "developer app" on your account (Trakt requires one, and asks you to connect a free GitHub account first), then signing in with a code.

Once it's connected, Home gets **Your Trakt watchlist** and **Recommended for you**, and title pages get **Add to watchlist** next to **Mark as watched** (which works without Trakt too, see *Did you watch it?* in Getting started) at the top of the right-hand side (Right from **Watch on** goes straight there). **Tell Trakt what I watch in mpv** is off by default. Leave it off if Jellyfin's Trakt plugin already does this, or plays count twice. Either way, a film from your server that you watch past 80% in mpv is kept as watched by the app itself, and its page then says **✓ Watched**. If Trakt ever signs you out (it sometimes refuses to renew the sign-in), the app says so on screen; sign in again in Settings → Trakt, as nothing reaches Trakt until you do.

Free Trakt accounts can have one connected app at a time.
