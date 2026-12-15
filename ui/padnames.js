'use strict';

// Button names as printed on each kind of controller, by the button's place on it (the standard
// layout's numbers): the bottom face button is A on Xbox, ✕ on PlayStation and B on Nintendo.
// Also keyboard keys for the app's actions, for when you're using a keyboard. Used by the pages
// (bindings.js) and by main.js for mpv's panels.
(function (root) {
  const DPAD = { 12: '▲', 13: '▼', 14: '◀', 15: '▶' };
  const NAMES = {
    generic: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Select', 9: 'Start', 10: 'L3', 11: 'R3', 16: 'Home' },
    xbox: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: 'View', 9: 'Menu', 10: 'LS', 11: 'RS', 16: 'Xbox' },
    playstation: { 0: '✕', 1: '○', 2: '□', 3: '△', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Create', 9: 'Options', 10: 'L3', 11: 'R3', 16: 'PS' },
    nintendo: { 0: 'B', 1: 'A', 2: 'Y', 3: 'X', 4: 'L', 5: 'R', 6: 'ZL', 7: 'ZR', 8: '−', 9: '+', 10: 'LS', 11: 'RS', 16: 'Home' },
    steam: { 0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'View', 9: 'Menu', 10: 'L3', 11: 'R3', 16: 'Steam' },
  };
  // The keys that do the same on a keyboard (null: no key; that hint is hidden).
  const KEYS = {
    ok: 'Enter', back: 'Esc', menu: 'F10', delete: 'Backspace', playpause: 'Space',
    scrollup: 'Shift+Tab', scrolldown: 'Tab', rclick: 'PgUp', lclick: 'PgDn', esc: 'Esc', keyboard: null,
  };
  const FAMILY_NAMES = { generic: 'Controller', xbox: 'Xbox controller', playstation: 'PlayStation controller', nintendo: 'Nintendo controller', steam: 'Steam controller' };
  const nameOf = (family, i) => (i == null ? '—' : DPAD[i] || (NAMES[family] || NAMES.generic)[i] || `Button ${i}`);
  const keyFor = (action) => (action in KEYS ? KEYS[action] : null);
  const api = { NAMES, KEYS, FAMILY_NAMES, nameOf, keyFor };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.padNames = api;
})(typeof window !== 'undefined' ? window : globalThis);
