'use strict';

// Loaded into every layer: our own pages and the streaming sites.
//  - Our pages (file://) get a small `window.tv` bridge to the app.
//  - Every page reads the game controller and reports presses to the main process,
//    which turns them into arrow keys / Enter for that page, or opens the overlay.

const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (fn) => ipcRenderer.on(channel, (_event, ...args) => fn(...args));
const STATION_KEYS = ['id', 'name', 'url', 'logo', 'about', 'source', 'uuid'];
// Only these fields, as plain strings or numbers (nothing else crosses over).
const plain = (o, keys) => {
  const out = {};
  for (const k of keys) if (o && (typeof o[k] === 'string' || typeof o[k] === 'number')) out[k] = o[k];
  return out;
};

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('tv', {
    services: () => ipcRenderer.invoke('ui:services'),
    stores: () => ipcRenderer.invoke('ui:stores'),
    openWatchPage: (kind, id) => ipcRenderer.send('ui:open-watch-page', String(kind), Number(id)),
    plexState: () => ipcRenderer.invoke('plex:state'),
    plexStart: () => ipcRenderer.invoke('plex:start'),
    plexWait: () => ipcRenderer.invoke('plex:wait'),
    plexCancel: () => ipcRenderer.invoke('plex:cancel'),
    plexRefresh: () => ipcRenderer.invoke('plex:refresh'),
    plexToggle: (id) => ipcRenderer.invoke('plex:toggle', String(id)),
    plexSignOut: () => ipcRenderer.invoke('plex:signout'),
    onPlexChanged: listen('plex:changed'),
    mediaServers: () => ipcRenderer.invoke('media:servers'),
    mediaLibraries: (serverId) => ipcRenderer.invoke('media:libraries', serverId),
    findOnYouTube: (query) => ipcRenderer.send('ui:find-youtube', String(query || '').slice(0, 200)),
    open: (id, query) => ipcRenderer.send('ui:open', String(id), query == null ? null : String(query)),
    action: (name, arg) => ipcRenderer.send('ui:action', String(name), arg == null ? null : String(arg)),

    // music (home page)
    musicSearch: (q) => ipcRenderer.invoke('music:search', String(q || '')),
    musicLibraryServers: () => ipcRenderer.invoke('music:library-servers'),
    musicLibrary: (spec) => ipcRenderer.invoke('music:library', { serverId: String((spec && spec.serverId) || ''), by: String((spec && spec.by) || ''), genre: spec && spec.genre ? String(spec.genre) : '' }),
    musicSearchServers: (q) => ipcRenderer.invoke('music:search-servers', String(q || '')),
    musicCharts: () => ipcRenderer.invoke('music:charts'),
    musicArtist: (spec) => ipcRenderer.invoke('music:artist', plain(spec, ['name', 'mbid', 'deezerId'])),
    musicExtra: (mbid, which) => ipcRenderer.invoke('music:extra', String(mbid || ''), String(which || '')),
    musicGroups: (ids) => ipcRenderer.invoke('music:groups', (Array.isArray(ids) ? ids : []).slice(0, 20).map(String)),
    musicRelated: (spec) => ipcRenderer.invoke('music:related', plain(spec, ['mbid', 'name'])),
    musicMadeFor: () => ipcRenderer.invoke('music:made-for'),
    musicPlaylist: (id) => ipcRenderer.invoke('music:playlist', String(id)),
    musicFindSongs: (list) => ipcRenderer.invoke('music:find-songs', (Array.isArray(list) ? list : []).slice(0, 200).map((t) => plain(t, ['title', 'artist']))),
    musicPlaySongs: (list, start) => ipcRenderer.invoke('music:play-songs', (Array.isArray(list) ? list : []).slice(0, 300).map((t) => plain(t, ['serverId', 'id'])), Number(start) || 0),
    musicListenBrainz: (name) => ipcRenderer.invoke('music:listenbrainz', String(name || '')),
    musicShelf: (id, on) => ipcRenderer.invoke('music:shelf', String(id), Boolean(on)),
    lastfmSignIn: () => ipcRenderer.invoke('music:lastfm-signin'),
    lastfmScrobble: (on) => ipcRenderer.invoke('music:lastfm-scrobble', Boolean(on)),
    lastfmSignOut: () => ipcRenderer.invoke('music:lastfm-signout'),
    lastfmServer: (id, on) => ipcRenderer.invoke('music:lastfm-server', String(id), Boolean(on)),
    lbConnect: (token) => ipcRenderer.invoke('music:lb-connect', String(token || '')),
    lbOn: (on) => ipcRenderer.invoke('music:lb-on', Boolean(on)),
    lbDisconnect: () => ipcRenderer.invoke('music:lb-disconnect'),
    onLastfmSignedIn: listen('lastfm:signed-in'),
    musicAlbum: (spec) => ipcRenderer.invoke('music:album', plain(spec, ['mbid', 'deezerId', 'title', 'artist', 'serverId', 'itemId'])),
    musicYouTube: (kind, title, artist) => ipcRenderer.invoke('music:youtube', { kind: String(kind), title: String(title || ''), artist: String(artist || '') }),
    youtubeSettings: () => ipcRenderer.invoke('youtube:settings'),
    youtubeSet: (patch) => {
      const p = patch && typeof patch === 'object' ? patch : {};
      const out = {};
      if (typeof p.open === 'string') out.open = p.open;
      for (const k of ['adblock', 'sponsorblock', 'dislikes', 'dearrow']) if (typeof p[k] === 'boolean') out[k] = p[k];
      if (Array.isArray(p.sbCategories)) out.sbCategories = p.sbCategories.map(String).slice(0, 20);
      return ipcRenderer.invoke('youtube:set', out);
    },
    musicPlay: (serverId, itemId, start) => ipcRenderer.invoke('music:play', String(serverId), String(itemId), Number(start) || 0),
    musicSettings: () => ipcRenderer.invoke('music:settings'),
    musicAddServer: (url, user, password) => ipcRenderer.invoke('music:add-server', String(url || ''), String(user || ''), String(password || '')),
    musicRemoveServer: (id) => ipcRenderer.invoke('music:remove-server', String(id)),
    musicFolders: (id) => ipcRenderer.invoke('music:folders', String(id)),
    musicSetFolder: (id, folder, on) => ipcRenderer.invoke('music:set-folder', String(id), String(folder), Boolean(on)),
    musicSetService: (id, on) => ipcRenderer.invoke('music:set-service', String(id), Boolean(on)),
    musicSetVisual: (id) => ipcRenderer.invoke('music:visual', String(id)),
    musicSetShow: (key, on) => ipcRenderer.invoke('music:show', String(key), Boolean(on)),
    musicUse: (kind, on) => ipcRenderer.invoke('music:use', String(kind), Boolean(on)),
    onMusicChanged: listen('music:changed'),
    radioState: () => ipcRenderer.invoke('radio:state'),
    radioList: (kind, arg) => ipcRenderer.invoke('radio:list', String(kind), arg == null ? null : String(arg)),
    radioCountries: () => ipcRenderer.invoke('radio:countries'),
    radioSetCountry: (code) => ipcRenderer.invoke('radio:set-country', String(code || '')),
    radioSomafm: (on) => ipcRenderer.invoke('radio:somafm', Boolean(on)),
    radioRecentRemove: (id) => ipcRenderer.invoke('radio:recent-remove', String(id)),
    radioRecentClear: () => ipcRenderer.invoke('radio:recent-clear'),
    radioFavorite: (station, on) => ipcRenderer.invoke('radio:favorite', plain(station, STATION_KEYS), Boolean(on)),
    radioAdd: (name, url) => ipcRenderer.invoke('radio:add', String(name || ''), String(url || '')),
    radioRemove: (id) => ipcRenderer.invoke('radio:remove', String(id)),
    radioPlay: (list, index) => ipcRenderer.invoke('radio:play', (Array.isArray(list) ? list : []).slice(0, 300).map((x) => plain(x, STATION_KEYS)), Number(index) || 0),
    onMusicPlayed: listen('music:played'),

    // search (home page)
    search: (query) => ipcRenderer.invoke('tmdb:search', String(query)),
    searchPage: (query, page, everywhere) => ipcRenderer.invoke('tmdb:search-page', String(query), Number(page) || 1, everywhere === true),
    onSearchSoFar: (cb) => ipcRenderer.on('search:so-far', (_e, info) => cb(info)),
    episodeSearch: (query) => ipcRenderer.invoke('tmdb:episode-search', String(query)),
    titleQr: (kind, id, imdbId) => ipcRenderer.invoke('tmdb:qr', String(kind), String(id), imdbId ? String(imdbId) : ''),
    person: (id) => ipcRenderer.invoke('tmdb:person', Number(id)),
    details: (kind, id) => ipcRenderer.invoke('tmdb:details', String(kind), Number(id)),
    moreLike: (kind, id) => ipcRenderer.invoke('tmdb:more-like', String(kind), Number(id)),
    watchedRecent: () => ipcRenderer.invoke('watched:recent'),
    watchedHas: (kind, id) => ipcRenderer.invoke('watched:has', String(kind), Number(id)),
    onWatchedChanged: listen('watched:changed'),
    onTraktLost: listen('trakt:lost'),
    markWatched: (kind, id) => ipcRenderer.invoke('watched:mark', String(kind), Number(id)),
    hideWatched: (on) => ipcRenderer.invoke('watched:hide', on === true),
    home: () => ipcRenderer.invoke('tmdb:home'),

    // settings and phone remote (home page)
    settings: () => ipcRenderer.invoke('ui:settings'),
    setKey: (key) => ipcRenderer.invoke('ui:set-key', String(key)),
    clipboardText: () => ipcRenderer.invoke('ui:clipboard-text'),
    clipboardKey: (kind = 'tmdb') => ipcRenderer.invoke('ui:clipboard-key', String(kind)),
    phone: (mode, keyFor = 'tmdb') => ipcRenderer.invoke('ui:phone', String(mode), String(keyFor)),
    phoneMode: (mode, keyFor = 'tmdb') => ipcRenderer.send('ui:phone-mode', String(mode), String(keyFor)),
    phoneAsk: (label, secret) => ipcRenderer.invoke('ui:phone-ask', String(label || ''), Boolean(secret)),
    setAnyKey: (kind, key) => ipcRenderer.invoke('ui:set-any-key', String(kind), String(key)),
    wmStatus: () => ipcRenderer.invoke('wm:status'),
    openLink: (url, serviceId) => ipcRenderer.send('ui:open-link', String(url), serviceId ? String(serviceId) : null),
    traktStart: () => ipcRenderer.invoke('trakt:start'),
    traktCancel: () => ipcRenderer.invoke('trakt:cancel'),
    traktActivateHere: () => ipcRenderer.send('trakt:activate-here'),
    traktRemove: (what) => ipcRenderer.invoke('trakt:remove', String(what)),
    traktOptions: (patch) => ipcRenderer.invoke('trakt:options', patch),
    traktTitle: (kind, id) => ipcRenderer.invoke('trakt:title', String(kind), Number(id)),
    traktWatchlist: (kind, id, on) => ipcRenderer.invoke('trakt:watchlist', String(kind), Number(id), Boolean(on)),
    traktWatched: (kind, id) => ipcRenderer.invoke('trakt:watched', String(kind), Number(id)),
    onTraktSignIn: listen('trakt:signin'),
    onSetupKeySaved: listen('setup:key-saved'),
    soundsOn: () => ipcRenderer.invoke('ui:sounds'),
    setSounds: (on) => ipcRenderer.invoke('ui:set-sounds', Boolean(on)),
    onSounds: listen('sounds:changed'),
    onPlaySound: listen('sound:play'),
    soundSet: () => ipcRenderer.invoke('sound:set'),
    // Typing on Home: Start means "done" rather than opening the menu, and L2 / R2 are Shift.
    setTyping: (on) => ipcRenderer.send('typing', Boolean(on)),
    setMpvScreen: (n) => ipcRenderer.invoke('ui:set-mpv-screen', n == null ? null : Number(n)),
    screens: () => ipcRenderer.invoke('ui:screens'),
    setMotion: (on) => ipcRenderer.invoke('ui:set-motion', Boolean(on)),
    setTrailers: (key, on) => ipcRenderer.invoke('ui:set-trailers', String(key), Boolean(on)),
    setTasteRows: (on) => ipcRenderer.invoke('ui:set-taste-rows', on === true),
    setUpNext: (on) => ipcRenderer.invoke('ui:set-up-next', on === true),
    setMyServices: (ids) => ipcRenderer.invoke('ui:set-my-services', Array.isArray(ids) ? ids.map(String) : []),
    setOnlyMine: (on) => ipcRenderer.invoke('ui:set-only-mine', on === true),
    setSearchMine: (on) => ipcRenderer.invoke('ui:set-search-mine', on === true),
    setSelect: (what) => ipcRenderer.invoke('ui:set-select', what === 'side' ? 'side' : 'search'),
    onSelectPressed: (fn) => ipcRenderer.on('select:pressed', (_e, what) => fn(what)),
    setDrawSize: (size) => ipcRenderer.invoke('ui:set-draw-size', size && { w: Number(size.w), h: Number(size.h) }),
    setSaver: (patch) => ipcRenderer.invoke('ui:set-saver', { ...(patch && 'on' in patch ? { on: Boolean(patch.on) } : {}), ...(patch && 'minutes' in patch ? { minutes: Number(patch.minutes) } : {}), ...(patch && 'what' in patch ? { what: String(patch.what) } : {}) }),
    saverFront: () => ipcRenderer.invoke('saver:front'),
    saverPictures: () => ipcRenderer.invoke('saver:pictures'),
    onMotion: listen('motion'),
    setFullScreen: (on) => ipcRenderer.invoke('ui:set-fullscreen', Boolean(on)),
    setKbConfirm: (on) => ipcRenderer.invoke('ui:set-kb-confirm', Boolean(on)),
    setSuggest: (patch) => ipcRenderer.invoke('ui:set-suggest', {
      ...(typeof patch.on === 'boolean' ? { on: patch.on } : {}),
      ...(typeof patch.remember === 'boolean' ? { remember: patch.remember } : {}),
      ...(patch.forget ? { forget: true } : {}),
    }),
    onTypingDone: listen('typing:done'),
    onHold: (cb) => { holdListeners.push(cb); },
    setAppPath: (id, p) => ipcRenderer.invoke('apps:set-path', String(id), String(p || '')),
    onSoundSet: listen('sound:set'),
    onConfirmQuit: listen('overlay:confirm-quit'),
    liveState: (paged) => ipcRenderer.invoke('live:state', Boolean(paged)),
    livePage: (version, from, count) => ipcRenderer.invoke('live:page', Number(version), Number(from), Number(count)),
    liveRefresh: () => ipcRenderer.invoke('live:refresh'),
    liveAddList: (text) => ipcRenderer.invoke('live:add-list', String(text)),
    liveRemove: (id) => ipcRenderer.invoke('live:remove', String(id)),
    liveMove: (id, dir) => ipcRenderer.invoke('live:move', String(id), Number(dir)),
    liveUseJellyfin: (on) => ipcRenderer.invoke('live:use-jellyfin', Boolean(on)),
    liveRecentRemove: (id) => ipcRenderer.invoke('live:recent-remove', String(id)),
    liveRecentClear: () => ipcRenderer.invoke('live:recent-clear'),
    liveFavorite: (id, on) => ipcRenderer.invoke('live:favorite', String(id), Boolean(on)),
    livePair: (a, b, same) => ipcRenderer.invoke('live:pair', String(a), String(b), Boolean(same)),
    livePlay: (ids, startId) => ipcRenderer.invoke('live:play', ids.map(String), String(startId)),
    liveFind: (query) => ipcRenderer.invoke('live:find', String(query || '')),
    liveForGenre: (genre) => ipcRenderer.invoke('live:for-genre', String(genre || '')),
    liveOnAir: (title) => ipcRenderer.invoke('live:on-air', String(title || '')),
    onLiveChanged: listen('live:changed'),
    iptvMeta: () => ipcRenderer.invoke('iptv:meta'),
    iptvSet: (type, code, on, name) => ipcRenderer.invoke('iptv:set', String(type), String(code), Boolean(on), String(name || '')),
    iptvAsked: () => ipcRenderer.invoke('iptv:asked'),
    liveHideBroken: (on) => ipcRenderer.invoke('live:hide-broken', Boolean(on)),
    livePreferQuality: (on) => ipcRenderer.invoke('live:prefer-quality', Boolean(on)),
    liveCheckPair: (a, b) => ipcRenderer.invoke('live:check-pair', String(a), String(b)),
    themes: () => ipcRenderer.invoke('themes:list'),
    setTheme: (choice) => ipcRenderer.invoke('themes:set', { layout: choice && choice.layout, colors: choice && choice.colors }),
    reloadThemes: () => ipcRenderer.invoke('themes:reload'),
    setLookTheme: (id) => ipcRenderer.invoke('look:theme', String(id)),
    setLookPart: (patch) => ipcRenderer.invoke('look:custom', patch && typeof patch === 'object' ? {
      colors: patch.colors, accent: patch.accent, display: patch.display, text: patch.text,
      sounds: patch.sounds, instrument: patch.instrument, background: patch.background,
      effect: patch.effect, soundFx: patch.soundFx, on: Boolean(patch.on),
    } : {}),
    saveLook: (name, slot, rect) => ipcRenderer.invoke('look:save', String(name || ''), Number(slot) || 0,
      rect ? { x: Number(rect.x), y: Number(rect.y), width: Number(rect.width), height: Number(rect.height) } : null),
    deleteLook: (id) => ipcRenderer.invoke('look:delete', String(id)),
    audioStatus: () => ipcRenderer.invoke('audio:status'),
    setConvertAudio: (on) => ipcRenderer.invoke('audio:set-convert', Boolean(on)),
    devState: () => ipcRenderer.invoke('dev:state'),
    devDebug: (on) => ipcRenderer.invoke('dev:debug', Boolean(on)),
    devFresh: (on) => ipcRenderer.invoke('dev:fresh', Boolean(on)),
    gamescopeState: () => ipcRenderer.invoke('gamescope:state'),
    gamescopeSet: (key, value) => ipcRenderer.invoke('gamescope:set', String(key), value === true || value === false ? value : String(value)),
    devClear: () => ipcRenderer.invoke('dev:clear'),
    devPhoneLog: () => ipcRenderer.invoke('dev:phone-log'),
    onLivePlayed: listen('live:played'),
    bindings: () => ipcRenderer.invoke('bindings:get'),
    setBinding: (action, index) => ipcRenderer.invoke('bindings:set', String(action), Number(index)),
    resetBindings: () => ipcRenderer.invoke('bindings:reset'),
    onBindings: listen('bindings:changed'),
    inputKind: () => ipcRenderer.invoke('input:get'),
    onInputKind: listen('input:kind'),
    padList: () => ipcRenderer.invoke('pads:list'),
    setPad: (key, on) => ipcRenderer.invoke('pads:set', String(key), on === true),
    onPadList: listen('pads:list'),
    onPadPressed: listen('pads:pressed'),
    captureButton: () => captureButton(),
    setHints: (on) => ipcRenderer.invoke('ui:set-hints', Boolean(on)),
    setPauseOnMenu: (on) => ipcRenderer.invoke('ui:set-pause-on-menu', Boolean(on)),
    onSettings: listen('settings:changed'),
    onHomeShown: listen('home:shown'),
    onHomeTop: listen('home:top'),
    onHomeAway: listen('home:away'),
    onRemoteText: listen('remote:text'),
    onRemoteKey: listen('remote:key'),
    onPhoneConnected: listen('phone:connected'),
    onOpenSettings: listen('open-settings'),
    // Parental controls: the PIN asked for here when main needs it, and Settings → Setup → Parental controls.
    // A party (Music tab): the host's screen.
    partyStart: () => ipcRenderer.invoke('party:start'),
    partyState: () => ipcRenderer.invoke('party:state'),
    partyEnd: () => ipcRenderer.invoke('party:end'),
    partyPlay: () => ipcRenderer.invoke('party:play'),
    partySet: (patch) => ipcRenderer.invoke('party:set', {
      ...(patch && Number.isInteger(patch.cap) ? { cap: patch.cap } : {}),
      ...Object.fromEntries(['approve', 'clean', 'karaoke'].filter((k) => patch && typeof patch[k] === 'boolean').map((k) => [k, patch[k]])),
    }),
    partyHost: (action, id, yes) => ipcRenderer.invoke('party:host', String(action || ''), String(id || ''), yes === true),
    onPartyChanged: listen('party:changed'),
    onParentalAsk: listen('parental:ask'),
    onParentalChanged: listen('parental:changed'),
    parentalAnswer: (pin) => ipcRenderer.invoke('parental:answer', pin == null ? null : String(pin).slice(0, 16)),
    parentalNeed: (what) => ipcRenderer.invoke('parental:need', String(what || '')),
    parentalLeftSettings: () => ipcRenderer.send('parental:left-settings'),
    parentalState: () => ipcRenderer.invoke('parental:state'),
    parentalSet: (patch) => ipcRenderer.invoke('parental:set', { ...plain(patch, ['level', 'pin', 'pause']), ...(patch && typeof patch.on === 'boolean' ? { on: patch.on } : {}) }),

    // other apps and Jellyfin (home page)
    apps: (again) => ipcRenderer.invoke('apps:status', Boolean(again)),
    onExternalClosed: listen('external:closed'),
    onWatchedAsk: listen('watched:ask'),
    onToast: listen('toast'),
    // Updates (the AppImage).
    updateState: () => ipcRenderer.invoke('update:state'),
    steamState: () => ipcRenderer.invoke('steam:state'),
    steamAdd: (which) => ipcRenderer.invoke('steam:add', which === 'tv' ? 'tv' : 'app'),
    steamOpenDoor: () => ipcRenderer.invoke('steam:open-door'),
    steamRestartAdd: (which) => ipcRenderer.invoke('steam:restart-add', which === 'tv' ? 'tv' : 'app'),
    tvState: () => ipcRenderer.invoke('tv:state'),
    tvSet: (key, value) => ipcRenderer.invoke('tv:set', String(key), value),
    tvTry: (what) => ipcRenderer.invoke('tv:try', String(what)),
    tvPair: (step, pin) => ipcRenderer.invoke('tv:pair', step ? String(step) : '', pin == null ? '' : String(pin)),
    tvWakeState: () => ipcRenderer.invoke('tv:wake-state'),
    tvWakeSet: (on) => ipcRenderer.invoke('tv:wake-set', on === true),
    updateCheck: () => ipcRenderer.invoke('update:check'),
    updateSet: (key, on) => ipcRenderer.invoke('update:set', String(key), Boolean(on)),
    updateInstall: () => ipcRenderer.invoke('update:install'),
    updateRestart: () => ipcRenderer.invoke('update:restart'),
    onUpdate: listen('update'),
    onUpdateOffer: listen('update:offer'),
    updateOffered: (version) => ipcRenderer.invoke('update:offered', String(version || '')),
    jfList: () => ipcRenderer.invoke('jf:list'),
    jfDiscover: () => ipcRenderer.invoke('jf:discover'),
    jfProbe: (url) => ipcRenderer.invoke('jf:probe', String(url)),
    jfQcStart: (url) => ipcRenderer.invoke('jf:qc-start', String(url)),
    jfQcWait: () => ipcRenderer.invoke('jf:qc-wait'),
    jfQcCancel: () => ipcRenderer.invoke('jf:qc-cancel'),
    jfSignIn: (url, user, pass) => ipcRenderer.invoke('jf:signin', String(url), String(user), String(pass)),
    jfRemove: (id) => ipcRenderer.invoke('jf:remove', String(id)),
    jfFind: (kind, tmdbId, title, year) => ipcRenderer.invoke('jf:find', String(kind), Number(tmdbId), String(title), year == null ? null : String(year)),
    jfItem: (serverId, itemId) => ipcRenderer.invoke('jf:item', String(serverId), String(itemId)),
    jfSeasons: (serverId, seriesId) => ipcRenderer.invoke('jf:seasons', String(serverId), String(seriesId)),
    jfEpisodes: (serverId, seriesId, seasonId) => ipcRenderer.invoke('jf:episodes', String(serverId), String(seriesId), String(seasonId)),
    jfNextUp: (serverId, seriesId) => ipcRenderer.invoke('jf:nextup', String(serverId), String(seriesId)),
    jfPlay: (serverId, itemId, itemType, name, resume, choice) =>
      ipcRenderer.invoke('jf:play', String(serverId), String(itemId), String(itemType), String(name), Boolean(resume),
        choice ? { sourceId: choice.sourceId == null ? undefined : String(choice.sourceId), aid: Number(choice.aid) || undefined } : null),
    jfSeasonExtras: (serverId, seriesId) => ipcRenderer.invoke('jf:season-extras', String(serverId), String(seriesId)),
    jfExtras: (serverId, itemId, editions) => ipcRenderer.invoke('jf:extras', String(serverId), String(itemId), Array.isArray(editions) ? editions.map(String) : []),
    onJfPlayed: listen('jf:played'),
    browseHome: () => ipcRenderer.invoke('browse:home'),
    browsePage: (spec, n) => ipcRenderer.invoke('browse:page', spec, n),
    genres: () => ipcRenderer.invoke('tmdb:genres'),
    genreArt: (id) => ipcRenderer.invoke('tmdb:genre-art', String(id)),
    remember: (kind, id, title, card) => ipcRenderer.send('ui:remember', kind, id, title,
      plain(card, ['image', 'backdrop', 'year', 'overview', 'rating', 'where'])),
    triedHas: (kind, id) => ipcRenderer.invoke('tried:has', String(kind), Number(id)),
    triedRemove: (kind, id) => ipcRenderer.invoke('tried:remove', String(kind), Number(id)),
    jumpRemove: (card) => ipcRenderer.invoke('jump:remove', card),
    onViewStep: listen('view:step'),
    setJfPlayer: (choice) => ipcRenderer.invoke('ui:set-jf-player', String(choice)),
    setPlayback: (patch) => ipcRenderer.invoke('ui:set-playback', patch),
    mpvBindings: () => ipcRenderer.invoke('mpvb:get'),
    setMpvBinding: (action, index) => ipcRenderer.invoke('mpvb:set', String(action), Number(index)),
    resetMpvBindings: () => ipcRenderer.invoke('mpvb:reset'),
    onJfChanged: listen('jf:changed'),
    serversHealth: () => ipcRenderer.invoke('servers:health'),
    onServersHealth: listen('servers:health'),
    serverRetry: (id) => ipcRenderer.invoke('servers:retry', String(id)),
    firewall: () => ipcRenderer.invoke('ui:firewall'),
    firewallAllow: () => ipcRenderer.invoke('ui:firewall-allow'),
    firewallPassword: (password) => ipcRenderer.invoke('ui:firewall-password', password),

    // menu and keyboard (overlay page)
    onOverlayState: listen('overlay-state'),
    onNotice: listen('overlay-notice'),
    onKbPad: listen('kb:pad'),
    onKbHold: listen('kb:hold'),
    onKbField: listen('kb:field'),
    onKbTyped: listen('kb:typed'),
    kbType: (text) => ipcRenderer.send('kb:type', String(text)),
    kbKey: (name) => ipcRenderer.send('kb:key', String(name)),
    kbClose: (submit) => ipcRenderer.send('kb:close', Boolean(submit)),

    // suggestions while typing (both pages)
    suggest: (text, where, titles) => ipcRenderer.invoke('suggest:get', String(text || ''), String(where || ''),
      Array.isArray(titles) ? titles.filter((t) => typeof t === 'string').slice(0, 40) : []),
    suggestRemember: (text, where) => ipcRenderer.send('suggest:remember', String(text || ''), String(where || '')),
  });
} else {
  // Websites: tell the app when a text field is focused, so A can bring up the keyboard.
  const NOT_TEXT = /^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i;
  const isTextField = (el) =>
    el && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOT_TEXT.test(el.type)));

  const labelOf = (el) => {
    const forLabel = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    const text = el.getAttribute('aria-label') || (forLabel && forLabel.textContent) ||
      el.placeholder || el.name || (el.type === 'password' ? 'Password' : '') || 'Text';
    return text.trim().replace(/\s+/g, ' ');
  };

  // A search box (so the keyboard can suggest titles and your earlier searches): the field says so
  // itself, or its name or label mentions searching.
  const isSearch = (el) => el.type === 'search' || el.getAttribute('role') === 'searchbox' ||
    /search|query|find/i.test(`${el.name || ''} ${el.id || ''} ${el.placeholder || ''} ${el.getAttribute('aria-label') || ''}`) ||
    Boolean(el.closest && el.closest('form[role="search"], [role="search"]'));
  const isEmail = (el) => el.type === 'email' || /email/i.test(`${el.name || ''} ${el.getAttribute('autocomplete') || ''}`);
  const kindOf = (el) => (el.type === 'password' ? 'password' : isEmail(el) ? 'email' : isSearch(el) ? 'search' : el.type === 'url' ? 'url' : 'text');

  window.addEventListener('focusin', (e) => {
    if (isTextField(e.target)) {
      ipcRenderer.send('field', { focused: true, kind: kindOf(e.target), label: labelOf(e.target) });
    }
  }, true);
  window.addEventListener('focusout', (e) => {
    if (isTextField(e.target)) ipcRenderer.send('field', { focused: false });
  }, true);
}

// Standard gamepad layout: A=0, B=1, X=2, Y=3, L1=4, R1=5, L2=6, R2=7, Select=8, Start=9,
// L3=10, R3=11, D-pad=12-15. The D-pad always moves; every other button is set in Settings.
const DPAD = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
const FALLBACK_BINDINGS = {
  ok: 0, back: 1, delete: 2, playpause: 3, scrollup: 4, scrolldown: 5,
  rclick: 6, lclick: 7, esc: 8, menu: 9, keyboard: 11,
};
const buttonsFrom = (bindings) => {
  const map = { ...DPAD };
  for (const [action, index] of Object.entries(bindings || {})) {
    if (Number.isInteger(index) && !(index in DPAD)) map[index] = action;
  }
  return map;
};
let BUTTONS = buttonsFrom(FALLBACK_BINDINGS);
ipcRenderer.invoke('bindings:get').then((b) => { if (b) BUTTONS = buttonsFrom(b); }, () => {});
ipcRenderer.on('bindings:changed', (_event, b) => { BUTTONS = buttonsFrom(b); });

const REPEATS = new Set(['up', 'down', 'left', 'right', 'delete', 'scrollup', 'scrolldown']);
const NAV = new Set(['up', 'down', 'left', 'right']);
const STICK = 0.6;
const REPEAT_DELAY = 400;
const REPEAT_RATE = 120;

const held = new Map(); // action -> { since, last }

// What you're holding: a controller (which kind, from the name it gives) or the keyboard, so
// the button hints show the buttons you actually have. The last one used wins.
function padFamily(id) {
  const s = String(id || '');
  const vendor = (/vendor:\s*([0-9a-f]{4})/i.exec(s) || [])[1] || (/^([0-9a-f]{4})-/i.exec(s) || [])[1] || '';
  if (vendor === '28de' || /steam|valve/i.test(s)) return 'steam';
  if (vendor === '054c' || /playstation|dualsense|dualshock|ps[345]\b/i.test(s)) return 'playstation';
  if (vendor === '057e' || /nintendo|switch(?! co\b)|joy-?con|pro controller/i.test(s)) return 'nintendo'; // ("SWITCH CO.,LTD." makes others)
  if (vendor === '045e' || /xbox|x-box|xinput/i.test(s)) return 'xbox';
  return 'generic';
}
let inputKind = null;
ipcRenderer.on('input:kind', (_e, s) => { if (s && s.kind) inputKind = s.kind; }); // (another page or mpv saw it change)
let inputId = null;
let lastPadAt = -1e9;
let kindAt = -1e9; // when the controller the hints are for last did something
// (The controller's name goes along too: it holds its USB ids, which say the exact model.)
function noteInput(kind, id = null) {
  if (kind === inputKind && (kind === 'keyboard' || id === inputId)) return;
  inputKind = kind;
  if (kind !== 'keyboard') inputId = id;
  ipcRenderer.send('input-kind', kind, kind === 'keyboard' ? null : String(id || '').slice(0, 200));
}
// A real key press (not one the app sends for a controller button, which follows a press).
window.addEventListener('keydown', (e) => { if (e.isTrusted && performance.now() - lastPadAt > 600) noteInput('keyboard'); }, true);
window.addEventListener('gamepaddisconnected', () => {
  const left = (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(Boolean);
  if (!left.length && !ourPads.pads.length) noteInput('keyboard');
});

// With several controllers in use at once, the hints stay with one until it's been let go a moment.
function notePad(id) {
  const now = performance.now();
  lastPadAt = now;
  if (id !== inputId && inputKind !== 'keyboard' && now - kindAt < 500) return;
  kindAt = now;
  noteInput(padFamily(id), id);
}

// The controllers, as the app reads them itself (pads.js). Chromium's own are only used for any it
// didn't find: they'd be the same ones again, and Chromium leaves some out.
let ourPads = { pads: [], ids: [], off: [] };
let ourPadsNew = false; // (told of a change: that's newer than the answer asked for at the start)
let taps = []; // pressed since this page last looked: a quick tap counts even when a page is slow to draw
ipcRenderer.on('pads:state', (_e, state) => {
  if (!state || !state.pads) return;
  ourPadsNew = true; ourPads = state;
  if (taps.length < 50) taps.push(...state.pads.filter((p) => p.down.length).map((p) => ({ id: p.id, down: p.down, sticks: [0, 0, 0, 0] })));
});
ipcRenderer.invoke('pads:get').then((state) => { if (state && state.pads && !ourPadsNew) ourPads = state; }, () => {});
const isOurs = (id) => {
  const s = String(id || '');
  const v = /vendor:\s*([0-9a-f]{4})/i.exec(s); const p = /product:\s*([0-9a-f]{4})/i.exec(s);
  const key = v && p ? `${v[1]}:${p[1]}`.toLowerCase() : '';
  return Boolean(key && (ourPads.ids.includes(key) || (ourPads.off || []).includes(key))); // (or it's switched off in Settings)
};

function readPads() {
  const active = new Set();
  const raw = new Set(); // button numbers held down, for "press a button" in Settings
  let rx = 0;
  let ry = 0;
  const theirs = navigator.getGamepads ? [...navigator.getGamepads()].filter((p) => p && !isOurs(p.id)) : [];
  const pads = [...ourPads.pads, ...taps].map((p) => ({ id: p.id, down: p.down, axes: p.sticks })).concat(theirs);
  taps = [];
  for (const pad of pads) {
    const down = pad.down || [];
    if (!pad.down) pad.buttons.forEach((b, i) => { if (b && (b.pressed || b.value > 0.5)) down.push(i); });
    for (const i of down) raw.add(i);
    if (down.length || pad.axes.some((v) => Math.abs(v) > STICK)) notePad(pad.id);
    for (const [index, action] of Object.entries(BUTTONS)) {
      if (raw.has(Number(index))) active.add(action);
    }
    const [x = 0, y = 0, x2 = 0, y2 = 0] = pad.axes;
    if (y < -STICK) active.add('up');
    if (y > STICK) active.add('down');
    if (x < -STICK) active.add('left');
    if (x > STICK) active.add('right');
    if (Math.abs(x2) > Math.abs(rx)) rx = x2;
    if (Math.abs(y2) > Math.abs(ry)) ry = y2;
  }
  return { active, raw, rx, ry };
}

// Settings asks "press a button": the next newly pressed button's number (or null after a while).
let capture = null; // { resolve, before: Set, until }
function captureButton() {
  return new Promise((resolve) => {
    if (capture) capture.resolve(null);
    capture = { resolve, before: null, until: performance.now() + 8000 };
  });
}

// ------------------------------------------------------------ controller mouse (websites only)
//
// The right stick moves a pointer; while it's showing, A clicks where it points.
// R2 left-clicks and L2 right-clicks (bringing the pointer up if it's hidden); L1 / R1 scroll.
// Using the D-pad (or a few idle seconds) hides it again.

const IS_WEB = location.protocol === 'http:' || location.protocol === 'https:';

// Dolby sound (AC-3, E-AC-3, AC-4): Chromium here says it can play it, but has no decoder for it,
// so a site that picks its Dolby track fails as the sound starts (Hulu's "Error playing video",
// RUNUNK13: "audio decoder initialization failed"). Websites are told the truth before their own
// scripts run, so they send their ordinary (AAC) sound instead.
if (IS_WEB && contextBridge.executeInMainWorld) {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        const DOLBY = /(^|[^a-z0-9])(ac-3|ec-3|ac-4|eac3|ac3|mp4a\.a5|mp4a\.a6)([^a-z0-9]|$)/i;
        const dolby = (t) => DOLBY.test(String(t || ''));
        const wrap = (obj, name, make) => {
          if (!obj || typeof obj[name] !== 'function') return;
          const orig = obj[name];
          const fn = make(orig);
          Object.defineProperty(fn, 'name', { value: name });
          Object.defineProperty(fn, 'toString', { value: () => orig.toString() });
          obj[name] = fn;
        };
        for (const MS of [window.MediaSource, window.ManagedMediaSource, window.WebKitMediaSource]) {
          if (MS) wrap(MS, 'isTypeSupported', (orig) => function (t) { return dolby(t) ? false : orig.call(this, t); });
        }
        wrap(HTMLMediaElement.prototype, 'canPlayType', (orig) => function (t) { return dolby(t) ? '' : orig.call(this, t); });
        if (navigator.mediaCapabilities) {
          wrap(navigator.mediaCapabilities, 'decodingInfo', (orig) => function (cfg) {
            if (cfg && cfg.audio && dolby(cfg.audio.contentType)) return Promise.resolve({ supported: false, smooth: false, powerEfficient: false, configuration: cfg });
            return orig.call(this, cfg);
          });
        }
        // Widevine's own question: leave Dolby out of the sounds asked for (and a set that asked
        // only for Dolby is dropped, as Chromium would if it were honest).
        wrap(navigator, 'requestMediaKeySystemAccess', (orig) => function (keySystem, configs) {
          let list = configs;
          try {
            list = Array.from(configs || []).map((c) => {
              if (!c || !Array.isArray(c.audioCapabilities) || !c.audioCapabilities.length) return c;
              const audio = c.audioCapabilities.filter((a) => !dolby(a && a.contentType));
              return audio.length ? { ...c, audioCapabilities: audio } : null;
            }).filter(Boolean);
          } catch { list = configs; }
          if (!list.length) return Promise.reject(new DOMException('Unsupported keySystem or supportedConfigurations.', 'NotSupportedError'));
          return orig.call(this, keySystem, list);
        });
      },
    });
  } catch { /* an older Electron: sites keep their own choice */ }
}

const DEADZONE = 0.18;
const MAX_SPEED = 1500; // px per second at full tilt
const HIDE_AFTER = 5000;
const pointer = { x: 0, y: 0, visible: false, lastMove: 0, lastSent: 0, el: null, placed: false };

function pointerEl() {
  if (pointer.el && pointer.el.isConnected) return pointer.el;
  const root = document.body || document.documentElement;
  if (!root) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', 'M3 2 L3 19 L7.5 14.8 L10.6 21.6 L13.6 20.3 L10.6 13.6 L16.8 13.6 Z');
  path.setAttribute('fill', '#ffffff');
  path.setAttribute('stroke', '#0b0b10');
  path.setAttribute('stroke-width', '1.6');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.setProperty('display', 'block', 'important');
  // Held in a plain box: only HTML elements can be popovers (see onTop below).
  const box = document.createElement('div');
  box.setAttribute('data-sofa-pointer', '');
  box.append(svg);
  const styles = {
    position: 'fixed', left: '0', top: '0', width: '34px', height: '34px', margin: '0', padding: '0',
    'z-index': '2147483647', 'pointer-events': 'none', display: 'none',
    filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.55))', transform: 'translate(-3px, -2px)',
  };
  for (const [k, v] of Object.entries(styles)) box.style.setProperty(k, v, 'important');
  // A popover, so it can be lifted above a video that has gone full screen (see onTop below).
  box.setAttribute('popover', 'manual');
  for (const [k, v] of Object.entries({ right: 'auto', bottom: 'auto', border: '0', background: 'transparent', overflow: 'visible', color: 'inherit' })) box.style.setProperty(k, v, 'important');
  root.appendChild(box);
  pointer.el = box;
  return box;
}

// A site's full-screen video is drawn above everything else on its page, the pointer included,
// so the pointer vanished there (Prime Video). Showing it as a popover puts it above that too;
// it's shown again whenever the page goes in or out of full screen, so it stays on top.
function onTop(el) {
  if (!el || typeof el.showPopover !== 'function') return;
  try {
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  } catch { /* not allowed here: it stays in the page as before */ }
}
if (IS_WEB) {
  document.addEventListener('fullscreenchange', () => {
    if (pointer.visible) onTop(pointer.el);
  }, true);
}

function placePointer() {
  if (!pointer.placed) {
    pointer.x = innerWidth / 2;
    pointer.y = innerHeight / 2;
    pointer.placed = true;
  }
  const el = pointerEl();
  if (el) {
    el.style.setProperty('left', `${pointer.x}px`, 'important');
    el.style.setProperty('top', `${pointer.y}px`, 'important');
  }
}

function showPointer(on) {
  const el = pointerEl();
  pointer.visible = on;
  if (!el) return;
  el.style.setProperty('display', on ? 'block' : 'none', 'important');
  if (on) onTop(el);
  else if (typeof el.hidePopover === 'function') { try { el.hidePopover(); } catch { /* fine */ } }
}

function movePointer(rx, ry, dt, time) {
  const mag = Math.hypot(rx, ry);
  if (mag < DEADZONE) return false;
  if (!pointer.placed) {
    pointer.x = innerWidth / 2;
    pointer.y = innerHeight / 2;
    pointer.placed = true;
  }
  const speed = MAX_SPEED * Math.pow((Math.min(mag, 1) - DEADZONE) / (1 - DEADZONE), 2) * (dt / 1000);
  pointer.x = Math.min(innerWidth - 2, Math.max(0, pointer.x + (rx / mag) * speed));
  pointer.y = Math.min(innerHeight - 2, Math.max(0, pointer.y + (ry / mag) * speed));
  const el = pointerEl();
  if (el) {
    el.style.setProperty('left', `${pointer.x}px`, 'important');
    el.style.setProperty('top', `${pointer.y}px`, 'important');
  }
  if (!pointer.visible) showPointer(true);
  pointer.lastMove = time;
  if (time - pointer.lastSent > 40) { // hover effects need real mouse moves
    pointer.lastSent = time;
    ipcRenderer.send('pointer', { type: 'move', x: pointer.x, y: pointer.y });
  }
  return true;
}

// Buttons held and let go (only those that act as Shift on the keyboard: L2 and R2 by default).
// On a website they go to the app (which sends them on to the keyboard); on our pages, straight
// to whoever's listening.
const HOLDS = new Set(['rclick', 'lclick']);
const holdListeners = [];
function holdChange(action, down) {
  if (!HOLDS.has(action)) return;
  if (IS_WEB) ipcRenderer.send('pad-hold', action, down);
  else for (const cb of holdListeners) { try { cb(action, down); } catch { /* their problem */ } }
}
// While the on-screen keyboard is up over a website, L2 / R2 are Shift there, not mouse clicks.
let keyboardUp = false;
ipcRenderer.on('kb:mode', (_e, on) => { keyboardUp = Boolean(on); });

// Turn a button press into what it means here: a click, a scroll, or a plain action for the app.
function fire(action) {
  if (IS_WEB && keyboardUp) return ipcRenderer.send('pad', action);
  if (IS_WEB) {
    if (NAV.has(action) && pointer.visible) showPointer(false);
    if (action === 'ok' && pointer.visible) {
      return ipcRenderer.send('pointer', { type: 'click', button: 'left', x: pointer.x, y: pointer.y });
    }
    if (action === 'lclick' || action === 'rclick') {
      placePointer();
      showPointer(true);
      pointer.lastMove = performance.now();
      return ipcRenderer.send('pointer', { type: 'click', button: action === 'rclick' ? 'right' : 'left', x: pointer.x, y: pointer.y });
    }
    if (action === 'scrollup' || action === 'scrolldown') {
      const at = pointer.visible ? pointer : { x: innerWidth / 2, y: innerHeight / 2 };
      return ipcRenderer.send('pointer', { type: 'scroll', dir: action === 'scrollup' ? -1 : 1, x: at.x, y: at.y });
    }
  }
  // (On the app's own pages, L2 and R2 are page up and page down.)
  ipcRenderer.send('pad', action);
}

// While a video plays, hide the selection highlight so it doesn't frame the picture.
if (IS_WEB) {
  let wasPlaying = false;
  setInterval(() => {
    const playing = [...document.querySelectorAll('video')].some((v) => !v.paused && v.readyState > 2);
    if (document.documentElement) document.documentElement.toggleAttribute('data-tv-playing', playing);
    if (playing !== wasPlaying) {
      wasPlaying = playing;
      ipcRenderer.send('playing', playing); // lets the app hide the controls strip during playback
    }
  }, 700);
}

// ------------------------------------------------------------ polling

let lastTime = 0;
let shownAgain = false;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') shownAgain = true; });

// While an mpv that can't read the controller itself is playing (in front of the app), the home
// page passes every button on to it, focused or not. The D-pad repeats while held, like moving does.
let toMpv = false;
let mpvFresh = false;
const mpvHeld = new Map();
if (!IS_WEB) ipcRenderer.on('pad:to-mpv', (_e, on) => { toMpv = Boolean(on); mpvFresh = toMpv; mpvHeld.clear(); });

function poll(time) {
  const { active, raw, rx, ry } = readPads();

  if (toMpv) {
    // Whatever's already held when mpv takes over (A, still down from choosing what to play)
    // isn't for mpv: passed on, it paused a radio station the moment it started.
    if (mpvFresh) { mpvFresh = false; for (const b of raw) mpvHeld.set(b, { since: time, last: time, old: true }); }
    for (const b of raw) {
      const h = mpvHeld.get(b);
      if (!h) { mpvHeld.set(b, { since: time, last: time }); ipcRenderer.send('pad-raw', b, 'down'); }
      else if (!h.old && b >= 12 && b <= 15 && time - h.since > REPEAT_DELAY && time - h.last > REPEAT_RATE) { h.last = time; ipcRenderer.send('pad-raw', b, 'repeat'); }
    }
    // (Let go: the hold buttons need to know.)
    for (const [b, h] of [...mpvHeld]) if (!raw.has(b)) { mpvHeld.delete(b); if (!h.old) ipcRenderer.send('pad-raw', b, 'up'); }
    // Back in the app afterwards: what's held now (B that stopped it, say) isn't a new press.
    held.clear();
    for (const action of active) held.set(action, { since: time, last: time });
    lastTime = time;
    requestAnimationFrame(poll);
    return;
  }

  if (capture && document.hasFocus()) {
    if (!capture.before) capture.before = new Set(raw); // ignore whatever was already held (the A that started this)
    for (const b of [...capture.before]) if (!raw.has(b)) capture.before.delete(b);
    const pressed = [...raw].find((b) => !capture.before.has(b));
    if (pressed != null || time > capture.until) {
      const done = capture;
      capture = null;
      done.resolve(pressed == null ? null : pressed);
      held.clear();
      for (const action of active) held.set(action, { since: time, last: time }); // don't also act on it
    }
    lastTime = time;
    requestAnimationFrame(poll);
    return;
  }
  // Just shown again (hidden pages don't run this loop), like the menu between visits: whatever's
  // held now was pressed before it appeared, such as the Start that just opened it, so it mustn't
  // count as a new press. Only when the page really was hidden (or after a very long gap): a page
  // that's merely slow to draw (a big guide redrawing on a small computer) used to look "hidden" on
  // every frame, so every press was thrown away and the controller seemed to stop working.
  const paused = shownAgain || (lastTime && time - lastTime > 1500);
  shownAgain = false;
  const dt = Math.min(50, time - (lastTime || time));
  lastTime = time;

  if (!document.hasFocus() || paused) {
    // Not our turn: remember what's held so a button already down
    // (like the one that just opened the overlay) doesn't fire when we gain focus.
    held.clear();
    for (const action of active) held.set(action, { since: time, last: time });
  } else {
    if (IS_WEB) {
      movePointer(rx, ry, dt, time);
      if (pointer.visible && time - pointer.lastMove > HIDE_AFTER) showPointer(false);
    }
    for (const action of active) {
      const h = held.get(action);
      if (!h) {
        held.set(action, { since: time, last: time });
        holdChange(action, true);
        fire(action);
      } else if ((REPEATS.has(action) || (!IS_WEB && HOLDS.has(action))) && time - h.since > REPEAT_DELAY && time - h.last > REPEAT_RATE) {
        h.last = time;
        fire(action);
      }
    }
    for (const action of [...held.keys()]) if (!active.has(action)) { held.delete(action); holdChange(action, false); }
  }
  requestAnimationFrame(poll);
}

window.addEventListener('DOMContentLoaded', () => requestAnimationFrame(poll));
// Gaining focus: the same goes for buttons held at that moment.
window.addEventListener('focus', () => {
  const now = performance.now();
  held.clear();
  for (const action of readPads().active) held.set(action, { since: now, last: now });
});
