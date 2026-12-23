// A touch player reads the names of the on-screen buttons: no keyboard key and no pad button.
import { afterEach, expect, test } from 'vitest';
import { HINTS, TOUCH_PROMPTS, touchPrompt } from '../src/core/prompts.js';
import { BUTTONS } from '../src/ui/touchControls.js';
import { input } from '../src/core/input.js';
import { TUTORIALS } from '../src/story/script.js';
import { scriptTexts, writtenTexts } from './shown-text.js';

const KEYS = /\b(SPACE|Space|ENTER|ESC|Esc|SHIFT|Shift|CTRL|Ctrl|BACKSPACE|F11|L or E|J or|any key|ANY KEY|LEFT|RIGHT|Arrows|WASD|[GRTIXH]:|Hold DOWN)\b|[◀▶↑↓←→]/;
const PAD = /\b(START|VIEW|LB|RB|LT|RT|D-pad|Gamepad|button|BUTTON|Right stick)\b/;

const prompts = () => [...Object.values(HINTS), 'PRESS ANY KEY', ...scriptTexts(), ...writtenTexts()];
afterEach(() => { input.lastDevice = 'keyboard'; });

test('no known prompt keeps a key or a pad button', () => {
  // "the BITE button" is ours and the red one a boss's; "Press any button" is the pad's.
  const left = prompts().map((t) => touchPrompt(t)).filter((p) => KEYS.test(p) || PAD.test(p.replace(/the ([A-Z]+ |red )?button/g, '')));
  expect(left).toEqual([]);
});

test('the texts come from the source: a banner written anywhere is among them', () => {
  const written = writtenTexts();
  expect(written.length).toBeGreaterThan(40);
  expect(written.filter((t) => t === 'Hold ↓ / S toward the camera')).toHaveLength(2); // chaser.js and session.js
  expect(touchPrompt('Hold ↓ / S toward the camera')).toBe('Pull the stick down, toward the camera');
  expect(touchPrompt(TUTORIALS.chase.text)).toBe('The camera turns around. Pull the stick DOWN.');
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
