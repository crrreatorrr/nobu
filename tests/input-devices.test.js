// Findings E-03, E-04, E-19 and M-04: keyboard and pad together, odd USB devices, Cmd on a Mac, N while binding.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultControls } from '../src/core/controls.js';
import { PAD } from '../src/core/gamepad.js';
import { input } from '../src/core/input.js';

let pads, now;
const mkpad = (o = {}) => ({ connected: true, index: 0, id: 'pad', mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), ...o });
const key = (code, type = 'keydown', init = {}) => { const e = new KeyboardEvent(type, { code, cancelable: true, ...init }); window.dispatchEvent(e); return e; };
const poll = (ms = 16) => { now += ms; input.poll(now); };
const push = (p, b, on = true) => { p.buttons[b] = { pressed: on, value: on ? 1 : 0 }; };

const rest = () => { input.setBindings(defaultControls()); input.captureKey = null; input.releaseAll(); input.poll(now); input.clear(); input.lastDevice = 'keyboard'; };
beforeEach(() => { now = 1000; pads = []; vi.stubGlobal('navigator', { getGamepads: () => pads }); rest(); });
afterEach(() => { pads = []; rest(); vi.unstubAllGlobals(); });

describe('E-03: a drifting stick', () => {
  it('does not take the direction from held keys', () => {
    pads = [mkpad({ axes: [0.25, 0, 0, 0] })];
    key('KeyW'); poll();
    expect(input.state).toEqual({ x: 0, y: 1 });
    key('KeyD'); poll();
    expect(input.state.x).toBeCloseTo(Math.SQRT1_2); expect(input.state.y).toBeCloseTo(Math.SQRT1_2);
  });

  it('leaves the D-pad working too', () => {
    const p = mkpad({ axes: [0.3, 0, 0, 0] }); pads = [p]; poll();
    push(p, PAD.UP); poll();
    expect(input.state).toEqual({ x: 0, y: 1 });
  });

  it('a stick pushed with no key held still walks and runs', () => {
    const p = mkpad(); pads = [p]; poll();
    p.axes[1] = -0.4; poll();
    expect(input.state.y).toBeCloseTo(0.25); // rescaled past the 0.2 dead zone: a walk
    p.axes[1] = -1; poll();
    expect(input.state.y).toBe(1);
    key('KeyD'); poll(); key('KeyD', 'keyup'); poll();
    expect(input.state).toEqual({ x: 0, y: 1 }); // the stick again once the key is up
  });

  it('does not switch the prompts to the pad; a real push or a button does', () => {
    const p = mkpad({ axes: [0.3, 0.1, 0.25, 0] }); pads = [p];
    key('KeyW');
    for (let i = 0; i < 5; i++) { p.axes[0] = 0.3 + i * 0.02; poll(); expect(input.lastDevice).toBe('keyboard'); expect(input.deviceSwitched()).toBe(false); }
    key('KeyW', 'keyup');
    p.axes[0] = 0.9; poll();
    expect(input.lastDevice).toBe('pad');
    key('KeyW'); key('KeyW', 'keyup'); p.axes[0] = 0.3; poll();
    expect(input.lastDevice).toBe('keyboard');
    push(p, PAD.A); poll();
    expect(input.lastDevice).toBe('pad');
  });
});

describe('E-04: a device without the standard mapping', () => {
  const odd = (o = {}) => mkpad({ mapping: '', id: 'Generic HID', axes: [0, -1, 0, 0], ...o });

  it('is ignored until one of its buttons is pressed', () => {
    const p = odd(); pads = [p];
    for (let i = 0; i < 60; i++) poll();
    expect(input.state).toEqual({ x: 0, y: 0 });
    expect(input.lastDevice).toBe('keyboard'); expect(input.pressed('up')).toBe(false);
    p.axes[1] = 1; poll(); // a pedal alone does not start it
    expect(input.state).toEqual({ x: 0, y: 0 });
  });

  it('once used, its first reading counts as rest', () => {
    const p = odd(); pads = [p]; poll();
    push(p, PAD.A); poll();
    expect(input.pressed('jump')).toBe(true); // the press that wakes it also acts
    push(p, PAD.A, false); poll();
    expect(input.state).toEqual({ x: 0, y: 0 });
    p.axes[0] = 1; poll();
    expect(input.state.x).toBe(1); expect(Math.abs(input.state.y)).toBe(0);
  });

  it('a button already held when it appears does not count as used', () => {
    const p = odd(); push(p, 3); pads = [p]; poll(); poll();
    expect(input.held('bark')).toBe(false); expect(input.state).toEqual({ x: 0, y: 0 });
    push(p, 3, false); poll(); push(p, 3); poll();
    expect(input.pressed('bark')).toBe(true);
  });

  it('a real stick that was held when the device appeared finds its centre again', () => {
    const p = odd({ axes: [0.9, 0, 0, 0] }); pads = [p]; poll();
    p.axes[0] = 0; for (let i = 0; i < 30; i++) poll();
    push(p, PAD.A); poll();
    expect(input.state).toEqual({ x: 0, y: 0 });
    p.axes[0] = 1; poll(); expect(input.state.x).toBe(1);
  });

  it('pedals in the first slot do not hide a joystick that is used', () => {
    const pedals = odd({ axes: [-1, -1, 0, 0] }), stick = odd({ index: 1, id: 'Old joystick', axes: [0, 0, 0, 0] });
    pads = [pedals, stick]; poll();
    push(stick, PAD.A); poll(); expect(input.pressed('jump')).toBe(true);
    stick.axes[1] = -1; poll(); expect(input.state).toEqual({ x: 0, y: 1 });
  });

  it('unplugging one that was never used is not a lost pad', () => {
    pads = [odd()]; poll(); pads = []; input.lastDevice = 'pad'; poll();
    expect(input.padLost()).toBe(false);
  });
});

describe('E-19: Cmd on a Mac swallows the key-up of a held letter', () => {
  it('releases held letters when Cmd is let go', () => {
    key('KeyW'); key('MetaLeft'); key('MetaLeft', 'keyup'); // W was released while Cmd was down: no event
    poll(); expect(input.held('up')).toBe(false); expect(input.state).toEqual({ x: 0, y: 0 });
    key('KeyW', 'keydown', { repeat: true }); poll(); // still held after all: the key repeat brings it back
    expect(input.held('up')).toBe(true); expect(input.pressed('up')).toBe(false);
  });

  it('keeps Shift and Ctrl, whose key-ups do arrive, and leaves Alt, AltGr and Ctrl alone', () => {
    key('ControlLeft'); key('MetaRight'); key('MetaRight', 'keyup'); poll();
    expect(input.held('slide')).toBe(true);
    key('ControlLeft', 'keyup'); poll(); expect(input.held('slide')).toBe(false);
    key('KeyW');
    for (const c of ['AltLeft', 'AltRight', 'ControlLeft', 'ShiftLeft']) { key(c); key(c, 'keyup'); poll(); expect(input.held('up'), c).toBe(true); }
    window.dispatchEvent(new Event('blur')); poll(); // Alt-tab
    expect(input.held('up')).toBe(false);
  });
});

describe('M-04: binding a key takes it before the feedback shortcut', () => {
  it('N reaches the binder, and the shortcut sees N again afterwards', () => {
    const got = [], shortcut = vi.fn((e) => { if (e.code === 'KeyN') e.stopImmediatePropagation(); });
    window.addEventListener('keydown', shortcut, true); // as the hub SDK does, after input.js
    try {
      input.captureKey = (code) => got.push(code);
      expect(key('KeyN').defaultPrevented).toBe(true); key('KeyN', 'keydown', { repeat: true });
      expect(got).toEqual(['KeyN']); expect(shortcut).not.toHaveBeenCalled();
      input.captureKey = null;
      key('KeyN'); expect(shortcut).toHaveBeenCalledTimes(1); expect(got).toEqual(['KeyN']);
    } finally { window.removeEventListener('keydown', shortcut, true); }
  });
});
