// The page stays still under the player's thumbs, and a phone turns to landscape in full screen.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fullscreen } from '../src/ui/fullscreen.js';
import { install } from '../src/ui/pageGuards.js';

const fire = (target, type, props = {}) => {
  const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), props);
  target.dispatchEvent(e);
  return e;
};

it('tells the browser not to zoom, and to draw under a cut-out', () => {
  const doc = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
  const view = doc.querySelector('meta[name=viewport]').content.split(',').map((s) => s.trim());
  expect(view).toEqual(expect.arrayContaining(['width=device-width', 'initial-scale=1', 'maximum-scale=1', 'user-scalable=no', 'viewport-fit=cover']));
});

describe('page guards', () => {
  let off;
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"><canvas id="game"></canvas></div><div id="feedback"></div>';
    off = install();
  });
  afterEach(() => { off(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

  it('stops the pinch gesture of Safari until removed', () => {
    const canvas = document.getElementById('game');
    expect(fire(canvas, 'gesturestart').defaultPrevented).toBe(true);
    off();
    expect(fire(canvas, 'gesturestart').defaultPrevented).toBe(false);
  });

  it('stops the long-press menu for a finger on the game only', () => {
    const canvas = document.getElementById('game'), feedback = document.getElementById('feedback');
    fire(canvas, 'pointerdown', { pointerType: 'mouse' });
    expect(fire(canvas, 'contextmenu').defaultPrevented).toBe(false);
    fire(canvas, 'pointerdown', { pointerType: 'touch' });
    expect(fire(canvas, 'contextmenu').defaultPrevented).toBe(true);
    expect(fire(feedback, 'contextmenu').defaultPrevented).toBe(false);
  });

  it('puts back a page the on-screen keyboard left shifted', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    fire(document.body, 'focusout');
    expect(scrollTo).not.toHaveBeenCalled();
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(120);
    fire(document.body, 'focusout');
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
});

describe('full screen on a phone', () => {
  let element, orientation;
  beforeEach(() => {
    element = null;
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
    const change = (el) => { element = el; document.dispatchEvent(new Event('fullscreenchange')); return Promise.resolve(); };
    document.documentElement.requestFullscreen = () => change(document.documentElement);
    document.exitFullscreen = () => change(null);
    orientation = { lock: vi.fn(() => Promise.reject(new Error('NotSupportedError'))), unlock: vi.fn() };
    vi.stubGlobal('screen', { orientation });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.fullscreenEnabled; delete document.fullscreenElement; delete document.exitFullscreen;
    delete document.documentElement.requestFullscreen;
  });
  const device = (touch) => {
    vi.stubGlobal('navigator', { maxTouchPoints: touch ? 5 : 0 });
    vi.stubGlobal('matchMedia', () => ({ matches: !touch }));
  };

  it('leaves a computer alone', () => {
    device(false);
    fullscreen.toggle(); fullscreen.toggle();
    expect(orientation.lock).not.toHaveBeenCalled();
    expect(orientation.unlock).not.toHaveBeenCalled();
  });

  it('asks for landscape, takes no for an answer, and lets go on the way out', async () => {
    device(true);
    fullscreen.toggle();
    expect(orientation.lock).toHaveBeenCalledExactlyOnceWith('landscape');
    await Promise.resolve(); // an unhandled refusal would fail this file
    fullscreen.toggle();
    expect(orientation.unlock).toHaveBeenCalledOnce();
  });

  it('works where the screen cannot be turned at all', () => {
    device(true);
    vi.stubGlobal('screen', {});
    expect(() => { fullscreen.toggle(); fullscreen.toggle(); }).not.toThrow();
  });
});
