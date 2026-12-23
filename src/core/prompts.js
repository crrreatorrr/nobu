// Control prompts for the device the player last used. Every prompt in the game is written for
// the keyboard; padPrompt() rewrites it for a pad player using the default layout in gamepad.js, and
// touchPrompt() for a touch player, naming the on-screen buttons (src/ui/touchControls.js).
// Whole menu hints are listed first, then the phrases used in tutorials and dialogue. Exact
// phrases rather than single keys, so ordinary text is never rewritten.
// tests/pad-prompts.test.js checks that no keyboard key survives in any known prompt, and
// tests/touch-prompts.test.js that no key and no pad button does.

const k = (s) => `<span class="key">${s}</span>`;

// Menu hints shown by game.js, kept here so the pad rewrite cannot drift from the keyboard text.
export const HINTS = {
  title: 'Arrows/WASD move · Space jump · J/Shift bite · K/Ctrl slide &amp; belly flop · Esc pause · Gamepad supported',
  map: '◀ ▶ choose · SPACE / ENTER play · I wardrobe · X exchange · H exit to hub · ESC menu',
  trial: 'T: TIME TRIAL',
  exchange: '◀ ▶ amount · ENTER exchange · ESC close',
  exchangeLocked: 'ESC close',
  pause: '◀ ▶ adjust · ESC resume',
  pauseExit: 'ESC back',
  wardrobe: '↑↓ slot · ←→ item · ENTER / ESC close',
  cutscene: 'Any key: next · Esc: skip',
  sys: '↑↓ choose · ENTER select · ESC back',
  resultsMenu: 'ESC: menu',
};

export const PAD_PROMPTS = [
  // whole hints
  [HINTS.title, 'Stick / D-pad move · A jump · X bite · B slide &amp; belly flop · Right stick look · START pause'],
  [HINTS.map, '◀ ▶ choose · A play · LB wardrobe · LT exchange · B menu'],
  [HINTS.exchange, '◀ ▶ amount · A exchange · B close'],
  [HINTS.pause, '◀ ▶ adjust · B / START resume'],
  [HINTS.wardrobe, '↑↓ slot · ←→ item · A / B close'],
  [HINTS.cutscene, 'A: next · START: skip'],
  [HINTS.sys, '↑↓ choose · A select · B back'],
  [HINTS.resultsMenu, 'START: menu'],
  ['◀ ▶ choose · SPACE / ENTER select · L / E bark for Sniffer · ESC menu · BACKSPACE map', '◀ ▶ choose · A select · Y / VIEW Sniffer · START menu · B map'],
  ['◀ ▶ choose · SPACE / ENTER select · L / E bark for Sniffer · ESC back', '◀ ▶ choose · A select · Y / VIEW Sniffer · B back'],
  ['◀ ▶ choose · SPACE / ENTER play · ESC menu', '◀ ▶ choose · A play · B menu'],
  ['SPACE / ENTER enter · ESC menu', 'A enter · B menu'],
  ['SPACE / ENTER: continue', 'A: continue'],
  ['SPACE / ENTER: choose', 'A: choose'],
  ['SPACE: play · ESC: stop', 'A: play · B: stop'],
  [HINTS.trial, 'Y: TIME TRIAL'],
  ['G: Enter gauntlet', 'RB: Enter gauntlet'],
  ['R: Smog Remix', 'RT: Smog Remix'],
  [HINTS.exchangeLocked, 'B close'],
  [HINTS.pauseExit, 'B back'],
  ['PRESS ANY KEY', 'PRESS ANY BUTTON'],
  ['Press any key', 'Press any button'],
  // tutorial pop-ups (HTML key caps)
  [`${k('J')} or ${k('SHIFT')}`, k('X')],
  [`${k('K')} or ${k('CTRL')}`, k('B')],
  [`${k('K')} / ${k('CTRL')}`, k('B')],
  [`${k('L')} or ${k('E')}`, k('Y')],
  [`${k('U')} or ${k('Q')}`, k('LT')],
  [`${k('↓')} / ${k('S')}`, k('↓')],
  [k('SPACE'), k('A')],
  [k('J'), k('X')],
  // dialogue and banners (plain text)
  ['Hold ↓ / S', 'Hold ↓'],
  ['Bite with J or SHIFT', 'Bite with X'],
  ['Ctrl or K, then SPACE', 'B, then A'],
  ['Ctrl or K', 'B'],
  ['Press L or E', 'Press Y'],
  ['with SPACE', 'with A'],
  ['Press SPACE', 'Press A'],
  ['hold SPACE', 'hold A'],
  ['SPACE hops', 'A hops'],
];

// In menus everything is tapped where it is, so a list of shortcut keys becomes nothing at all
// (touch.css hides a hint left empty) or the one thing that is not obvious.
export const TOUCH_PROMPTS = [
  // whole hints
  [HINTS.title, 'Stick to move · JUMP · BITE · SLIDE, or belly flop in the air · Drag to look around'],
  [HINTS.map, 'Tap a level to choose it'],
  [HINTS.exchange, ''],
  [HINTS.pause, ''],
  [HINTS.wardrobe, ''],
  [HINTS.cutscene, 'Tap to continue'],
  [HINTS.sys, ''],
  [HINTS.resultsMenu, 'MENU'],
  ['◀ ▶ choose · SPACE / ENTER select · L / E bark for Sniffer · ESC menu · BACKSPACE map', ''],
  ['◀ ▶ choose · SPACE / ENTER select · L / E bark for Sniffer · ESC back', ''],
  ['◀ ▶ choose · SPACE / ENTER play · ESC menu', ''],
  ['SPACE / ENTER enter · ESC menu', ''],
  ['SPACE / ENTER: continue', 'Continue'],
  ['SPACE / ENTER: choose', 'Choose'],
  ['SPACE: play · ESC: stop', 'Play'],
  [HINTS.trial, 'TIME TRIAL'],
  ['G: Enter gauntlet', 'Enter gauntlet'],
  ['R: Smog Remix', 'Smog Remix'],
  [HINTS.exchangeLocked, ''],
  [HINTS.pauseExit, ''],
  ['PRESS ANY KEY', 'TAP TO CONTINUE'],
  ['Press any key', 'Tap to continue'],
  // tutorial pop-ups (HTML key caps)
  [`${k('J')} or ${k('SHIFT')}`, k('BITE')],
  [`${k('K')} or ${k('CTRL')}`, k('SLIDE')],
  [`${k('K')} / ${k('CTRL')}`, k('SLIDE')],
  [`${k('L')} or ${k('E')}`, k('BARK')],
  [`${k('U')} or ${k('Q')}`, k('DASH')],
  [`Hold ${k('↓')} / ${k('S')}`, 'Pull the stick down'],
  [`${k('◀')} ${k('▶')} steer`, 'Steer with the stick'],
  [`${k('J')} BITE near`, `${k('BITE')} near`],
  [`${k('SPACE')} to jump, again`, `Tap ${k('JUMP')}, and again`],
  [k('SPACE'), k('JUMP')],
  // dialogue and banners (plain text)
  ['Hold ↓ / S', 'Pull the stick down,'],
  ['Hold DOWN', 'Pull the stick DOWN'],
  ['Steer with LEFT / RIGHT', 'Steer with the stick'],
  ['◀ ▶ steer', 'Steer with the stick'],
  ['Steer ◀ ▶', 'Steer with the stick'],
  ['Bite with J or SHIFT', 'Bite with the BITE button'],
  ['Jump with SPACE', 'Jump with the JUMP button'],
  ['Ctrl or K, then SPACE', 'Roll your thumb from SLIDE to JUMP'],
  ['Ctrl or K', 'SLIDE'],
  ['Press L or E', 'Press BARK'],
  ['with SPACE', 'with JUMP'],
  ['Press SPACE', 'Press JUMP'],
  ['hold SPACE', 'hold JUMP'],
  ['SPACE hops', 'JUMP hops'],
];

/** The wooden signs beside the trail that show a key: their whole line for a touch player. */
export const TOUCH_SIGNS = { 'J / SHIFT': 'TAP BITE', 'SPACE x2': 'TAP x2', 'SPACE': 'TAP JUMP', '◀ ▶ STEER': 'STICK STEERS' };

function rewrite(text, pairs) {
  if (typeof text !== 'string') return text;
  let out = text;
  for (const [from, to] of pairs) if (out.includes(from)) out = out.split(from).join(to);
  return out;
}
/** Rewrite keyboard prompts in a string for a pad player. */
export const padPrompt = (text) => rewrite(text, PAD_PROMPTS);
/** Rewrite keyboard prompts in a string for a touch player. */
export const touchPrompt = (text) => rewrite(text, TOUCH_PROMPTS);
