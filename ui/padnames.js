'use strict';

// Button names as printed on each kind of controller, by the button's place on it (the standard
// layout's numbers): the bottom face button is A on Xbox, ✕ on PlayStation and B on Nintendo.
// Buttons marked with a picture rather than a word have a picture token ('☰' three lines, '⧉' two
// boxes, '◁' '▷' the first Steam Controller's arrows); the pages and mpv draw those as pictures
// (GLYPHS) and WORDS says them in sentences. Also keyboard keys for the app's actions, for when
// you're using a keyboard. Used by the pages (bindings.js) and by main.js for mpv's panels.
(function (root) {
  const DPAD = { 12: '▲', 13: '▼', 14: '◀', 15: '▶' };
  const FACE = { 0: 'A', 1: 'B', 2: 'X', 3: 'Y' };
  const NAMES = {
    generic: { ...FACE, 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Select', 9: 'Start', 10: 'L3', 11: 'R3', 16: 'Home' },
    xbox: { ...FACE, 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT', 8: '⧉', 9: '☰', 10: 'LS', 11: 'RS', 16: 'Xbox' },
    playstation: { 0: '✕', 1: '○', 2: '□', 3: '△', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: 'Create', 9: 'Options', 10: 'L3', 11: 'R3', 16: 'PS' },
    nintendo: { 0: 'B', 1: 'A', 2: 'Y', 3: 'X', 4: 'L', 5: 'R', 6: 'ZL', 7: 'ZR', 8: '−', 9: '+', 10: 'LS', 11: 'RS', 16: 'Home' },
    steam: { ...FACE, 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2', 8: '⧉', 9: '☰', 10: 'L3', 11: 'R3', 16: 'Steam' },
  };
  // Exact models, where they differ from their family (found from the controller's USB ids).
  const MODELS = {
    xbox360: { family: 'xbox', name: 'Xbox 360 controller', names: { 8: 'Back', 9: 'Start', 16: 'Guide' } },
    xbox: { family: 'xbox', name: 'Xbox controller' },
    ps4: { family: 'playstation', name: 'DualShock 4', names: { 8: 'Share' } },
    ps5: { family: 'playstation', name: 'DualSense' },
    switch: { family: 'nintendo', name: 'Nintendo Switch controller' },
    deck: { family: 'steam', name: 'Steam Deck' },
    steam2026: { family: 'steam', name: 'Steam Controller' },
    steam2015: { family: 'steam', name: 'Steam Controller (2015)', names: { 8: '◁', 9: '▷', 10: 'Stick', 11: 'Right pad' } },
  };
  // How each picture is said in a sentence ("Press Menu (☰)").
  const WORDS = { '☰': 'Menu', '⧉': 'View', '◁': 'Back (◁)', '▷': 'Start (▷)', '−': 'Minus (−)', '+': 'Plus (+)' };
  // The pictures, as small SVGs (24×24, drawn in the text colour).
  const GLYPHS = {
    '☰': '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="2.6" rx="1.3"/><rect x="4" y="10.7" width="16" height="2.6" rx="1.3"/><rect x="4" y="15.9" width="16" height="2.6" rx="1.3"/></svg>',
    '⧉': '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="11" height="11" rx="1.6"/><path d="M10 17.5 V20 a1 1 0 0 0 1 1 H20 a1 1 0 0 0 1 -1 V11 a1 1 0 0 0 -1 -1 H17.5"/></svg>',
    '◁': '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M17 5 L6 12 L17 19 Z"/></svg>',
    '▷': '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M7 5 L18 12 L7 19 Z"/></svg>',
  };
  // The keys that do the same on a keyboard (null: no key; that hint is hidden).
  const KEYS = {
    ok: 'Enter', back: 'Esc', menu: 'F10', delete: 'Backspace', playpause: 'Space',
    scrollup: 'Shift+Tab', scrolldown: 'Tab', rclick: 'PgUp', lclick: 'PgDn', esc: 'Esc', keyboard: null,
  };
  const FAMILY_NAMES = { generic: 'Controller', xbox: 'Xbox controller', playstation: 'PlayStation controller', nintendo: 'Nintendo controller', steam: 'Steam controller' };
  // family: a family name or a model name (a model's own names first, then its family's).
  const nameOf = (family, i) => {
    if (i == null) return '—';
    if (DPAD[i]) return DPAD[i];
    const m = MODELS[family];
    const fam = m ? m.family : family;
    return (m && m.names && m.names[i]) || (NAMES[fam] || NAMES.generic)[i] || `Button ${i}`;
  };
  const familyOf = (modelOrFamily) => (MODELS[modelOrFamily] ? MODELS[modelOrFamily].family : NAMES[modelOrFamily] ? modelOrFamily : 'generic');
  const wordOf = (family, i) => { const n = nameOf(family, i); return WORDS[n] || n; };
  const keyFor = (action) => (action in KEYS ? KEYS[action] : null);
  const api = { NAMES, MODELS, KEYS, FAMILY_NAMES, GLYPHS, WORDS, nameOf, wordOf, familyOf, keyFor };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.padNames = api;
})(typeof window !== 'undefined' ? window : globalThis);
