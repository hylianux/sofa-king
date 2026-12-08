// Trailers behind the top picture on Home: YouTube's embedded player, streamed (nothing is
// downloaded). Three things make it play from our own pages, as Vencord's BetterYouTubeEmbeds
// plugin does for Discord (GPL-3.0-or-later, like this app; github.com/Vendicated/Vencord):
//
// 1. Who's asking. Our pages are local files, which send no Referer, and YouTube's player then
//    refuses with "Error 153" (EMBEDDER_IDENTITY_MISSING_REFERRER). The app's website is named
//    instead, only on the player's own requests from the home page.
// 2. Blocked trailers. When the player says embedding isn't allowed (or the embedder is refused),
//    the same video is opened from youtube-nocookie.com, which usually plays it.
// 3. Ads: the ad fields are taken out of the player's answer (the same ones Vencord removes).
//
// And a small script of ours in the player tells the home page when the trailer is really playing
// (so the picture only changes then) and when it ends, and hides YouTube's own buttons and titles.

const { session, webFrameMain } = require('electron');

const EMBED = /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\//;
const VIDEO_EMBED = /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[\w-]{11}(?:[?#]|$)/;
const WHO = 'https://hylianux.github.io/sofa-king/';

// The ad fields out of the player's answer (Vencord's playerFilter).
const FILTER = `(() => {
  const mark = Symbol.for('sofa.trailerAds'); if (window[mark]) return; window[mark] = true;
  const player = location.origin + '/youtubei/v1/player';
  const isPlayer = (u) => u === player || String(u).startsWith(player + '?');
  const strip = (d) => { let changed = false; if (d && typeof d === 'object') for (const f of ['adPlacements', 'playerAds', 'adSlots']) if (Object.hasOwn(d, f)) { delete d[f]; changed = true; } return changed; };
  const text = Response.prototype.text; const json = Response.prototype.json;
  Response.prototype.text = async function () { const t = await text.call(this); if (!isPlayer(this.url)) return t; try { const d = JSON.parse(t); if (strip(d)) return JSON.stringify(d); } catch {} return t; };
  Response.prototype.json = async function () { const d = await json.call(this); if (isPlayer(this.url)) strip(d); return d; };
})(); 0`;

// Blocked from embedding? Open it from youtube-nocookie.com instead (Vencord's recoverEmbed).
const RECOVER = `(() => {
  const e = window.ytcfg && ytcfg.get('PLAYER_VARS') && ytcfg.get('PLAYER_VARS').embedded_player_response;
  if (typeof e !== 'string') return;
  let p; try { p = JSON.parse(e).previewPlayabilityStatus; } catch { return; }
  const denied = p && p.errorCode === 'PLAYABILITY_ERROR_CODE_EMBEDDER_IDENTITY_DENIED';
  if (location.hostname === 'www.youtube-nocookie.com') {
    if (denied && document.referrer.startsWith('https://www.youtube.com/')) location.reload();
    return;
  }
  const i = p && p.errorScreen && p.errorScreen.playerInterstitialRenderer && p.errorScreen.playerInterstitialRenderer.content && p.errorScreen.playerInterstitialRenderer.content.interstitialViewModel;
  const blocked = p && p.status === 'UNPLAYABLE' && i && i.description && String(i.description.content || '').includes('feature=emb_err_woyt');
  if (denied || blocked) { const u = new URL(location.href); u.hostname = 'www.youtube-nocookie.com'; location.replace(u); }
})(); 0`;

// Ours: everything in the player but the video itself hidden (its title, buttons, the pause
// symbol, end cards: YouTube renames these often, so nothing is picked out by name: whatever isn't
// on the way from the page down to the video goes), and "playing" / "ended" sent to the page.
const WATCH = `(() => {
  if (window.__sofaTrailer) return; window.__sofaTrailer = true;
  const css = document.createElement('style');
  css.textContent = '[data-sofa-keep] > :not([data-sofa-keep]) { display: none !important; } [data-sofa-keep] { background: #000 !important; }';
  (document.head || document.documentElement).append(css);
  let said = ''; let kept = null;
  const tell = (what) => { if (said !== what) { said = what; parent.postMessage({ sofaTrailer: what }, '*'); } };
  const tick = () => {
    const v = document.querySelector('video');
    if (!v) return;
    if (v !== kept) {
      for (const e of document.querySelectorAll('[data-sofa-keep]')) e.removeAttribute('data-sofa-keep');
      for (let e = v; e && e !== document.documentElement; e = e.parentElement) e.setAttribute('data-sofa-keep', '');
      kept = v;
    }
    if (v.ended) tell('ended');
    else if (!v.paused && v.currentTime > 0.3) tell('playing');
  };
  tick(); setInterval(tick, 250);
})(); 0`;

function run(frame, script) {
  frame.executeJavaScript(script).catch(() => {});
}

// home: the home page's view (trailers only ever play there).
function setUpTrailers(home) {
  const wc = home.webContents;
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'] },
    (d, done) => {
      const headers = d.requestHeaders;
      if (d.webContentsId === wc.id && !Object.keys(headers).some((k) => k.toLowerCase() === 'referer')) headers.Referer = WHO;
      done({ requestHeaders: headers });
    },
  );
  wc.on('frame-created', (_, { frame }) => {
    if (!frame) return;
    // (Each page the player frame loads: the first, and youtube-nocookie.com if it moves there.)
    frame.on('dom-ready', () => { if (!frame.detached && EMBED.test(frame.url)) run(frame, FILTER); });
  });
  wc.on('did-frame-finish-load', (_, isMain, processId, routingId) => {
    if (isMain) return;
    const frame = webFrameMain.fromId(processId, routingId);
    if (!frame || !VIDEO_EMBED.test(frame.url)) return;
    run(frame, RECOVER);
    run(frame, WATCH);
  });
}

module.exports = { setUpTrailers };
