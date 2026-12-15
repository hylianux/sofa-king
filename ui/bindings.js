'use strict';

// Button names, and filling in <kbd data-bind="action"> hints with whichever button does that
// action: named as on the controller you're using (Xbox, PlayStation, Nintendo, Steam, or a plain
// one), or the keyboard key when you last used the keyboard. (Names: padnames.js.)
(function () {
  const P = window.padNames;
  const page = location.pathname.split('/').pop(); // home.html, overlay.html or hints.html
  let family = 'generic';
  let kind = 'generic';
  let current = {};
  const nameOf = (i) => P.nameOf(family, i);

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
      box.hidden = !text;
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
    label();
    document.dispatchEvent(new CustomEvent('tvinput', { detail: { kind, family } }));
  }

  // The button (or key) for an action, as set in Settings → Controller.
  const buttonFor = (action) => textFor(action) || '';
  window.tvButtons = { nameOf, label, buttonFor, kind: () => kind, family: () => family };
  if (window.tv && window.tv.bindings) {
    window.tv.bindings().then(label);
    window.tv.onBindings(label);
  }
  if (window.tv && window.tv.inputKind) {
    window.tv.inputKind().then(setInput);
    window.tv.onInputKind(setInput);
  }
})();
