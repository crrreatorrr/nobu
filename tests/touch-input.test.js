// Which device the player is on, and what counts as "press any key", with fingers and a mouse (src/core/input.js).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { input } from '../src/core/input.js';
import { lift, mouse, pointer } from './pointer.js';

let canvas, button, now;
const poll = (n = 1) => { for (let i = 0; i < n; i++) { now += 16; input.poll(now); } };
const key = (code, target = window, init = {}) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, ...init }));
  target.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
};
const rest = () => { window.dispatchEvent(new Event('blur')); input.releaseAll(); poll(20); input.clear(); };

beforeEach(() => {
  now = 1000;
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  document.body.innerHTML = '<div id="app"><canvas></canvas><button><b>Go</b></button><div class="list">text</div></div><textarea></textarea><input type="range">';
  canvas = document.querySelector('canvas'); button = document.querySelector('button');
  input.lastDevice = 'keyboard'; rest();
});
afterEach(() => { input.lastDevice = 'keyboard'; rest(); vi.unstubAllGlobals(); });

describe('the last device', () => {
  it('is touch after a finger, and the keyboard again after a key or a mouse press', () => {
    pointer('pointerdown', canvas); expect(input.lastDevice).toBe('touch');
    lift(canvas); key('KeyW'); expect(input.lastDevice).toBe('keyboard');
    pointer('pointerdown', canvas); lift(canvas); mouse('pointerdown', canvas); expect(input.lastDevice).toBe('keyboard');
  });

  it('a mouse press does not take a pad player off the pad', () => {
    input.lastDevice = 'pad'; mouse('pointerdown', canvas); expect(input.lastDevice).toBe('pad');
  });

  it('stays touch for a phone\'s side buttons and for typing in a text field; a slider\'s arrow key is a keyboard', () => {
    pointer('pointerdown', canvas); lift(canvas); poll(); input.clear();
    key('AudioVolumeUp'); key(''); key('KeyA', document.querySelector('textarea')); poll();
    expect(input.lastDevice).toBe('touch'); expect(input.anyPressed()).toBe(false);
    key('ArrowRight', document.querySelector('input')); expect(input.lastDevice).toBe('keyboard');
  });

  it('starts as touch on a phone, as the keyboard on a laptop with a touch screen', async () => {
    const boot = async (fine) => {
      vi.resetModules();
      vi.stubGlobal('navigator', { maxTouchPoints: 5, getGamepads: () => [] });
      vi.stubGlobal('matchMedia', () => ({ matches: fine }));
      return (await import('../src/core/input.js')).input;
    };
    expect((await boot(false)).lastDevice).toBe('touch');
    expect((await boot(true)).lastDevice).toBe('keyboard');
  });

  it('a menu is redrawn for the new device only once the click that switched it has arrived', () => {
    pointer('pointerdown', button);
    for (let i = 0; i < 20; i++) { poll(); expect(input.deviceSwitched()).toBe(false); }
    pointer('pointerup', button); poll(); expect(input.deviceSwitched()).toBe(false); // the click comes after this
    let switched = 0; for (let i = 0; i < 30; i++) { poll(); if (input.deviceSwitched()) switched++; }
    expect(switched).toBe(1); expect(input.shownDevice).toBe('touch');
    key('KeyW'); poll(); expect(input.deviceSwitched()).toBe(true); // a key switches at once, as before
  });
});

describe('press any key', () => {
  const any = () => { poll(); return input.anyPressed(); };

  it('a tap counts when the finger lifts, a mouse press at once', () => {
    pointer('pointerdown', canvas); expect(any()).toBe(false);
    lift(canvas); expect(any()).toBe(true); expect(any()).toBe(false);
    mouse('pointerdown', canvas); expect(any()).toBe(true);
  });

  it('scrolling a list does not count, whether the browser takes the finger or not', () => {
    const list = document.querySelector('.list');
    pointer('pointerdown', list, { x: 50, y: 200 }); pointer('pointercancel', list); expect(any()).toBe(false);
    pointer('pointerdown', list, { x: 50, y: 200 }); lift(list, { x: 52, y: 120 }); expect(any()).toBe(false);
  });

  it.each([['touch', pointer], ['mouse', mouse]])('a %s press on a button, or on what is inside it, does not count', (_, send) => {
    for (const el of [button, button.firstChild]) { send('pointerdown', el); expect(any()).toBe(false); send('pointerup', el); expect(any()).toBe(false); }
  });

  it('a finger down since before a screen closed does not count on the next one', () => {
    pointer('pointerdown', canvas); input.clear(); lift(canvas); expect(any()).toBe(false);
    pointer('pointerdown', canvas); lift(canvas); expect(any()).toBe(true);
  });

  it('a tap that did count sends no click to the button of the next screen; a tap on a button keeps its click', () => {
    const clicked = vi.fn(); button.addEventListener('click', clicked);
    pointer('pointerdown', canvas); lift(canvas, { under: button }); expect(clicked).not.toHaveBeenCalled();
    pointer('pointerdown', button); lift(button); expect(clicked).toHaveBeenCalledOnce();
  });
});
