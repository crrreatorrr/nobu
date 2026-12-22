import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/art/fallbacks.js', () => ({ drawFallback: (id) => ({ toDataURL: () => `data:drawn,${id}` }) })); // jsdom has no canvas
import { Game } from '../src/game/game.js';
import { UI } from '../src/ui/ui.js';
import { needsTouchNote, watchForControls } from '../src/ui/touchNote.js';
import { TOUCH_TEXT } from '../src/story/script.js';
import { audio } from '../src/audio/audio.js';
import { resetWorld } from './helpers.js';

// E-10: NOBU has no touch controls; a touch-only device gets one line on the title screen that says so.
let root, forget, pads;
const device = ({ touch = 0, fine = false, hover = false }) => {
  vi.stubGlobal('navigator', { maxTouchPoints: touch, getGamepads: () => pads });
  vi.stubGlobal('matchMedia', (q) => ({ matches: q.includes('fine') ? fine : q.includes('hover') ? hover : false, addEventListener() {} }));
};
const title = () => {
  root = document.createElement('div'); document.body.replaceChildren(root);
  const g = Object.assign(Object.create(Game.prototype), { ui: new UI(root), state: 'title', titleSel: 0 });
  g._drawTitleMenu(); return g;
};
const note = () => root.querySelector('.touch-note')?.textContent ?? null;
const keydown = (code, target = window) => target.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
beforeEach(() => { resetWorld(); pads = []; forget = watchForControls(); vi.spyOn(audio, 'play').mockImplementation(() => {}); });
afterEach(() => { forget(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

it('E-10: a touch-only device sees it, and the menu is still there to tap', () => {
  device({ touch: 5 }); title();
  expect(note()).toBe(TOUCH_TEXT);
  expect(root.querySelectorAll('[data-menu="title"] button').length).toBeGreaterThan(2);
});
it.each([['a mouse device', { fine: true, hover: true }], ['a laptop with a touch screen', { touch: 10, fine: true, hover: true }], ['a tablet with a mouse', { touch: 5, fine: true }]])(
  'E-10: %s does not', (_name, d) => { device(d); title(); expect(note()).toBeNull(); });
it('E-10: the first key press takes it away for the whole visit', () => {
  device({ touch: 5 }); const g = title();
  keydown('ArrowDown'); expect(note()).toBeNull();
  g._drawTitleMenu(); expect(note()).toBeNull(); expect(needsTouchNote()).toBe(false);
});
it('E-10: volume buttons and the on-screen keyboard are not a keyboard', () => {
  device({ touch: 5 }); title(); const field = document.createElement('textarea'); document.body.append(field);
  keydown('AudioVolumeUp'); keydown(''); keydown('KeyA', field);
  expect(note()).toBe(TOUCH_TEXT);
});
it('E-10: a controller, there already or plugged in later, takes it away', () => {
  device({ touch: 5 }); pads = [null, { connected: true }]; title(); expect(note()).toBeNull();
  pads = []; title(); expect(note()).toBe(TOUCH_TEXT);
  window.dispatchEvent(new Event('gamepadconnected')); expect(note()).toBeNull();
});
