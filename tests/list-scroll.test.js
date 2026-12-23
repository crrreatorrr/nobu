// A list that is drawn again after a tap stays where it was, so the next tap lands on the same row.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/fallbacks.js', () => ({ drawFallback: (id) => ({ toDataURL: () => `data:drawn,${id}` }) }));
import { touchOnly } from '../src/core/device.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { audio } from '../src/audio/audio.js';
import { Game } from '../src/game/game.js';
import { ControlsScreen } from '../src/ui/controlsScreen.js';
import { UI } from '../src/ui/ui.js';
import { resetWorld } from './helpers.js';

let ui;
beforeEach(() => {
  resetWorld();
  for (const name of ['play', 'unlock']) vi.spyOn(audio, name).mockImplementation(() => {});
  document.body.innerHTML = '<div id="ui"></div>';
  ui = new UI(document.getElementById('ui'));
});
afterEach(() => { input.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('settings', () => {
  const leaf = () => ui.modal.querySelector('.trail-leaf');
  const row = (id) => ui.modal.querySelector(`[data-action="${id}"]`);

  it('keeps its place while rows are toggled, and starts another category or visit at the top', () => {
    const g = Object.assign(Object.create(Game.prototype), { ui, state: 'title', session: null });
    g.showTrail('settings', 'controls');
    g.trail.category = 'Controls'; g.drawTrail('rumble');
    leaf().scrollTop = 83;
    row('rumble').click();
    expect(leaf().scrollTop).toBe(83);
    row('rumble').click();
    expect(leaf().scrollTop).toBe(83);
    g.trail.category = 'Display'; g.drawTrail();
    expect(leaf().scrollTop).toBe(0);
    leaf().scrollTop = 40;
    ui.clearModal(); g.drawTrail();
    expect(leaf().scrollTop).toBe(0);
  });
});

describe('controller settings', () => {
  // jsdom has no layout: rows of 40 px in a list 200 px high, with BACK 52 px high over its bottom edge.
  const layout = (pad) => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(40);
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function () { return [...this.parentElement.children].indexOf(this) * 40; });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ scrollPaddingBottom: pad });
  };
  const open = () => new ControlsScreen({ ui, input, save, audio, onClose: vi.fn(), storage: { setItem() {}, getItem: () => null } });
  const list = () => ui.modal.querySelector('.ctl-list');
  const selected = () => list().querySelector('.ctl-row.sel');

  it.each([['52px', 148], ['auto', 200]])('scroll padding %s: the selected row ends within the first %i px', (pad, visible) => {
    layout(pad);
    const s = open();
    s.row = 6; s.draw();
    const bottom = selected().offsetTop + 40;
    expect(bottom).toBeGreaterThan(visible);
    expect(list().scrollTop).toBe(bottom - visible);
  });

  it('a row in view does not move when it is drawn again', () => {
    layout('52px');
    const s = open();
    s.row = 6; s.draw();
    const top = list().scrollTop = selected().offsetTop - 60;
    s.draw();
    expect(list().scrollTop).toBe(top);
  });
});

describe('what counts as a phone', () => {
  const device = ({ touch = 5, matches = [], screen = [390, 844] }) => {
    vi.stubGlobal('navigator', { maxTouchPoints: touch });
    vi.stubGlobal('screen', { width: screen[0], height: screen[1] });
    vi.stubGlobal('matchMedia', (q) => ({ matches: matches.includes(q) }));
    return touchOnly();
  };
  const PEN = ['(any-pointer: fine)', '(any-hover: hover)'];
  it.each([
    ['a phone', {}, true],
    ['a phone with a pen', { matches: ['(pointer: coarse)', ...PEN], screen: [915, 412] }, true],
    ['a tablet', { screen: [820, 1180], matches: ['(pointer: coarse)'] }, true],
    ['a tablet with a mouse', { screen: [820, 1180], matches: ['(pointer: coarse)', ...PEN] }, false],
    ['a laptop with a touch screen', { screen: [1440, 900], matches: PEN }, false],
    ['a computer', { touch: 0, screen: [1920, 1080], matches: PEN }, false],
  ])('%s', (_, options, phone) => { expect(device(options)).toBe(phone); });
});
