// The screen saver: after a while with nothing pressed on the app's own screens, album covers from
// your music servers (picked at random, main.js saver:pictures), one after another, with the album
// and artist along the bottom. With no music server, the pictures from Home's rows instead. Any
// button, key, click or mouse movement wakes it, and that press does nothing else. Only while the
// app's own screens are what you see (not over a website, the menu, mpv or another app: main
// says, saver:front). Settings → Interface → Screen. Uses home.js's $, IMG, lessMotion and stopTrailer.
(() => {
  const box = document.getElementById('saver');
  const slides = [...box.querySelectorAll('.saver-slide')];
  const CHECK_MS = 5000; // how often to see whether it's time
  const PICTURES_FOR = 30 * 60 * 1000; // a fresh random set after half an hour

  let opts = { on: true, minutes: 10 };
  let lastInput = Date.now();
  let showing = false;
  let wokeAt = 0;
  let list = []; let listAt = 0; let at = 0;
  let timer = null; let seq = 0; let front = 0;

  const waitMs = () => opts.waitMs || opts.minutes * 60000;
  const slideMs = () => opts.slideMs || 12000;

  // Something pressed: not idle. While it shows, the press only wakes it.
  const woken = (e) => {
    lastInput = Date.now();
    if (!showing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hide();
  };
  for (const type of ['keydown', 'mousedown', 'wheel', 'touchstart']) window.addEventListener(type, woken, true);
  // (The Enter that woke it also sends its character: that's part of the same press.)
  window.addEventListener('keypress', (e) => { if (Date.now() - wokeAt < 400) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  window.addEventListener('keyup', (e) => { if (Date.now() - wokeAt < 1500) { e.preventDefault(); e.stopImmediatePropagation(); wokeAt = 0; } }, true);
  // A real mouse moving (not the odd stray event with no distance) counts too.
  let mouse = null;
  window.addEventListener('mousemove', (e) => {
    const here = [e.screenX, e.screenY];
    const far = mouse && Math.hypot(here[0] - mouse[0], here[1] - mouse[1]) > 12;
    mouse = here;
    if (far) woken(e);
  }, true);
  // Covered by a website, mpv or the menu: gone at once (and it starts counting again on return).
  tv.onHomeAway(() => { hide(); lastInput = Date.now(); });
  tv.onHomeShown(() => { lastInput = Date.now(); });

  async function pictures() {
    if (list.length && Date.now() - listAt < PICTURES_FOR) return list;
    const what = opts.what || 'both';
    // Album covers from your music servers…
    const r = what === 'video' ? null : await tv.saverPictures().catch(() => null);
    const music = ((r && r.ok) || []).sort(() => Math.random() - 0.5);
    // …and films and shows: what Home's rows show (their wide pictures where there are any).
    const homePics = () => {
      const seen = new Set();
      return [...document.querySelectorAll('#screen-home .card')].map((c) => c.tvItem).filter(Boolean)
        .filter((it) => (it.backdrop || it.image) && it.title && !seen.has(it.title) && seen.add(it.title))
        .map((it) => ({ picture: it.backdrop ? `${IMG}w1280${it.backdrop}` : /^(https?|jfimg):/.test(it.image) ? it.image : `${IMG}w780${it.image}`, title: it.title, sub: it.year ? String(it.year) : '' }))
        .sort(() => Math.random() - 0.5);
    };
    const video = what === 'music' ? [] : homePics();
    // Taken in turn, so neither crowds the other out. (Music only with no music server: Home's
    // pictures anyway, as before.)
    const got = [];
    for (let i = 0; i < Math.max(music.length, video.length); i++) { if (video[i]) got.push(video[i]); if (music[i]) got.push(music[i]); }
    list = got.length || what !== 'music' ? got : homePics();
    listAt = Date.now();
    at = 0;
    return list;
  }

  // The next picture that loads (one that doesn't is skipped).
  async function nextPicture() {
    for (let tries = 0; tries < Math.min(8, list.length); tries++) {
      const p = list[at % list.length];
      at += 1;
      const img = new Image();
      img.src = p.picture;
      const ok = await Promise.race([img.decode().then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 8000))]);
      if (ok) return { ...p, shape: img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1 };
    }
    return null;
  }

  async function advance(mine) {
    const p = await nextPicture();
    if (mine !== seq) return;
    if (!p) { hide(); return; }
    const next = slides[front ^ 1];
    next.querySelector('.saver-blur').style.backgroundImage = `url("${p.picture.replace(/"/g, '%22')}")`;
    next.querySelector('.saver-art').src = p.picture;
    // (Its own shape, a square cover or a wide picture, at a size that fills the space either way.)
    next.style.setProperty('--saver-shape', String(Math.min(2.4, Math.max(0.5, p.shape || 1))));
    next.querySelector('.saver-title').textContent = p.title;
    next.querySelector('.saver-sub').textContent = p.sub || '';
    next.querySelector('.saver-sub').hidden = !p.sub;
    // A little somewhere else each time (so nothing stays in one place on the screen for long).
    const g = next.querySelector('.saver-group');
    g.style.transform = `translate(${Math.round((Math.random() - 0.5) * 8)}vw, ${Math.round((Math.random() - 0.5) * 5)}vh)`;
    next.style.setProperty('--saver-ms', `${slideMs() + 2000}ms`);
    // (Restart its drift: the class comes off, a frame passes, and it goes back on.)
    next.classList.remove('shown');
    void next.offsetWidth;
    next.classList.add('shown');
    slides[front].classList.remove('shown');
    front ^= 1;
    box.dataset.title = p.title; // (for the tests)
    timer = setTimeout(() => advance(mine), slideMs());
  }

  async function show() {
    if (showing) return;
    const mine = ++seq;
    await pictures();
    if (mine !== seq || !list.length) return;
    showing = true;
    if (typeof stopTrailer === 'function') stopTrailer();
    for (const s of slides) s.classList.remove('shown');
    box.hidden = false;
    advance(mine);
  }
  function hide() {
    seq += 1;
    clearTimeout(timer);
    if (!showing) return;
    showing = false;
    wokeAt = Date.now();
    box.hidden = true;
    for (const s of slides) s.classList.remove('shown');
    delete box.dataset.title;
  }

  setInterval(async () => {
    if (showing || !opts.on || document.visibilityState !== 'visible') return;
    if (Date.now() - lastInput < waitMs()) return;
    // Not in front (a website, the menu, mpv…): the wait starts again from now.
    if (!(await tv.saverFront().catch(() => false))) { lastInput = Date.now(); return; }
    show();
  }, CHECK_MS);

  // ---- Settings → Interface → Screen
  function render(s) {
    if (!s || !s.saver) return;
    opts = s.saver;
    $('s-saver').classList.toggle('on', opts.on);
    $('s-saver-more').hidden = !opts.on;
    for (const b of $('s-saver-wait').children) b.classList.toggle('chosen', Number(b.dataset.minutes) === opts.minutes);
    for (const b of $('s-saver-what').children) b.classList.toggle('chosen', b.dataset.what === (opts.what || 'both'));
    if (!opts.on) hide();
  }
  tv.settings().then(render);
  $('s-saver').addEventListener('click', async () => render(await tv.setSaver({ on: !opts.on })));
  $('s-saver-wait').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-minutes]');
    if (b) render(await tv.setSaver({ minutes: Number(b.dataset.minutes) }));
  });
  $('s-saver-what').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-what]');
    if (b) { list = []; render(await tv.setSaver({ what: b.dataset.what })); }
  });
  $('s-saver-try').addEventListener('click', () => { list = []; show(); });

  window.tvSaver = { show, hide, showing: () => showing }; // (for the tests)
})();
