// A touch player reads the names of the on-screen buttons: no keyboard key and no pad button.
import { afterEach, expect, test } from 'vitest';
import { HINTS, TOUCH_PROMPTS, touchPrompt } from '../src/core/prompts.js';
import { BUTTONS } from '../src/ui/touchControls.js';
import { input } from '../src/core/input.js';
import { BETWEEN, GAUNTLET_TEXT, KENNEL_TEXT, LEVEL_INTRO, MOVES, REMIX_TEXT, REWARD_TEXT, RUSH_TEXT, TUTORIALS } from '../src/story/script.js';

const KEYS = /\b(SPACE|Space|ENTER|ESC|Esc|SHIFT|Shift|CTRL|Ctrl|BACKSPACE|F11|L or E|J or|any key|ANY KEY|LEFT|RIGHT|Arrows|WASD|[GRTIXH]:)\b|[◀▶↑↓←→]/;
const PAD = /\b(START|VIEW|LB|RB|LT|RT|D-pad|Gamepad|button|BUTTON|Right stick)\b/;

function prompts() {
  const out = [...Object.values(HINTS), 'Steer ◀ ▶ · SPACE hops', 'PRESS ANY KEY'];
  for (const t of [...Object.values(TUTORIALS), ...MOVES]) if (t?.text) out.push(t.text);
  for (const lines of [...Object.values(LEVEL_INTRO), ...Object.values(BETWEEN)]) for (const [, text] of lines) out.push(text);
  for (const k of ['mapControls', 'continue', 'play', 'choose', 'controls', 'mainControls']) out.push(KENNEL_TEXT[k]);
  return [...out, RUSH_TEXT.controls, RUSH_TEXT.continue, REMIX_TEXT.controls, GAUNTLET_TEXT.enter, GAUNTLET_TEXT.continue, REWARD_TEXT.continue];
}
afterEach(() => { input.lastDevice = 'keyboard'; });

test('no known prompt keeps a key or a pad button', () => {
  // "the BITE button" is ours; "Press any button" is the pad's.
  const left = prompts().map((t) => touchPrompt(t)).filter((p) => KEYS.test(p) || PAD.test(p.replace(/the [A-Z]+ button/g, '')));
  expect(left).toEqual([]);
});

test('every key cap in a tutorial is a button that is on the screen', () => {
  const caps = prompts().flatMap((t) => [...touchPrompt(t).matchAll(/class="key">([^<]+)</g)].map((m) => m[1]));
  expect(caps.length).toBeGreaterThan(8);
  for (const cap of caps) expect(Object.keys(BUTTONS)).toContain(cap.toLowerCase());
});

test('every touch rewrite matches text the game really shows', () => {
  const all = prompts().join('\n');
  for (const [from] of TOUCH_PROMPTS) expect(all.includes(from), from).toBe(true);
});

test('the wording reads well where several phrases meet', () => {
  expect(touchPrompt(TUTORIALS.ride.text)).toBe('Steer with the stick, <span class="key">JUMP</span> hops. Ram backpacks, dodge toys, legs, cats and rugs!');
  expect(touchPrompt(TUTORIALS.stampede.text)).toContain('Pull the stick down and jump the cables!');
  expect(touchPrompt(TUTORIALS.jump.text)).toBe('Tap <span class="key">JUMP</span>, and again in mid-air to double jump. Hold for higher.');
  expect(touchPrompt('Nobody pressed anything here.')).toBe('Nobody pressed anything here.');
});

test('input.prompt: touch text for one argument or two, a third argument as it is', () => {
  input.lastDevice = 'touch';
  expect(input.prompt(HINTS.cutscene)).toBe('Tap to continue');
  expect(input.prompt('Press any key', 'Press any button')).toBe('Tap to continue');
  expect(input.prompt('Press F11', 'Click it', 'Tap it again')).toBe('Tap it again');
});
