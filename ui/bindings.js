'use strict';

// Button names, and filling in <kbd data-bind="action"> hints with whichever button does that
// action: named as on the controller you're using (Xbox, PlayStation, Nintendo, Steam, or a plain
// one), or the keyboard key when you last used the keyboard. (Names: padnames.js.)
(function () {
  const P = window.padNames;
  const page = location.pathname.split('/').pop(); // home.html, overlay.html or hints.html
  let family = 'generic';
  let model = null; // the exact controller, when known (Steam Deck, DualSense…)
  let kind = 'generic';
  let current = {};
  const nameOf = (i) => P.nameOf(model || family, i);

  // On a keyboard: the key for an action on this page (none: its hint is hidden). Over a website
  // you have the mouse for clicking, and the website's own keys.
  function keyName(action) {
    if (page !== 'home.html' && ['rclick', 'lclick', 'keyboard'].includes(action)) return null;
    if (page === 'hints.html') return { scrollup: 'PgUp', scrolldown: 'PgDn', menu: 'F10', esc: 'Esc' }[action] || null;
    if (action === 'scrollup') return '⇧Tab';
    return P.keyFor(action);
  }
  const textFor = (action) => (kind === 'keyboard' ? keyName(action) : (current[action] == null ? null : nameOf(current[action])));

  function label(bindings) {
    if (bindings) current = bindings;
    for (const k of document.querySelectorAll('[data-bind]')) {
      const text = textFor(k.dataset.bind);
      k.textContent = text || '';
      // An action with no button (or key): don't advertise it.
      const box = k.parentElement && k.parentElement.tagName === 'SPAN' ? k.parentElement : k;
      box.hidden = !text || box.dataset.off === '1'; // (data-off: a hint the page shows only sometimes)
    }
    if (document.body) {
      for (const c of [...document.body.classList]) if (c.startsWith('input-')) document.body.classList.remove(c);
      document.body.classList.add(`input-${kind}`);
    }
  }
  function setInput(s) {
    if (!s) return;
    kind = s.kind || kind;
    family = s.family || family;
    if ('model' in s) model = s.model || null;
    label();
    document.dispatchEvent(new CustomEvent('tvinput', { detail: { kind, family, model } }));
  }

  // The button (or key) for an action, as set in Settings → Controller.
  const buttonFor = (action) => textFor(action) || '';
  window.tvButtons = { nameOf, wordOf: (i) => P.wordOf(model || family, i), label, buttonFor, kind: () => kind, family: () => family, model: () => model };

  // Buttons marked with a picture (☰ Menu, ⧉ View…) are drawn as that picture wherever a button
  // badge (<kbd>) shows one, and face buttons get their controller's colours (Xbox's green A,
  // PlayStation's blue ✕…). Watches the page, so badges made later are drawn too.
  const FACES = { xbox: { A: 'g', B: 'r', X: 'b', Y: 'y' }, playstation: { '✕': 'b', '○': 'r', '□': 'p', '△': 'g' } };
  function paint(k) {
    const drawn = Boolean(k.querySelector('svg')); // (a picture already: its name is kept aside)
    const t = drawn ? k.dataset.glyph : k.textContent.trim();
    if (P.GLYPHS[t] && kind !== 'keyboard') {
      if (k.dataset.glyph !== t || !k.querySelector('svg')) { k.dataset.glyph = t; k.innerHTML = P.GLYPHS[t]; k.setAttribute('aria-label', P.WORDS[t] || t); k.title = P.WORDS[t] || t; }
    } else if (k.dataset.glyph && !drawn) {
      delete k.dataset.glyph; k.removeAttribute('aria-label'); k.removeAttribute('title');
    }
    const face = kind !== 'keyboard' && (FACES[family] || {})[k.textContent.trim()];
    if (face) k.dataset.face = `${family}-${face}`; else delete k.dataset.face;
  }
  const paintAll = (root) => { if (root.matches && root.matches('kbd')) paint(root); if (root.querySelectorAll) for (const k of root.querySelectorAll('kbd')) paint(k); };
  const watch = () => {
    paintAll(document.body);
    new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === 'characterData') { const k = c.target.parentElement && c.target.parentElement.closest('kbd'); if (k) paint(k); continue; }
        if (c.target.closest && c.target.closest('kbd')) paint(c.target.closest('kbd'));
        for (const n of c.addedNodes) if (n.nodeType === 1) paintAll(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  };
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  if (window.tv && window.tv.bindings) {
    window.tv.bindings().then(label);
    window.tv.onBindings(label);
  }
  if (window.tv && window.tv.inputKind) {
    window.tv.inputKind().then(setInput);
    window.tv.onInputKind(setInput);
  }
})();
