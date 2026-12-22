import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/fallbacks.js', () => ({ drawFallback: (id) => ({ toDataURL: () => `data:drawn,${id}` }) })); // jsdom has no canvas
import { Game } from '../src/game/game.js';
import * as gameModule from '../src/game/game.js';
import { UI } from '../src/ui/ui.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { audio } from '../src/audio/audio.js';
import { Assets } from '../src/art/assets.js';
import { resetWorld } from './helpers.js';

// Input on the menus around a level: the fade into it, focused buttons, leaving the window, a lost
// picture, and the frame loop's simulation steps. Real UI, Input and Game methods on a bare Game.
const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code }));
const keyUp = (code) => window.dispatchEvent(new KeyboardEvent('keyup', { code }));
let root;
function game(extra = {}) {
  root = document.createElement('div');
  document.body.replaceChildren(root);
  const g = Object.create(Game.prototype);
  return Object.assign(g, {
    ui: new UI(root), state: 'map', session: null, mapSel: 1, mapRemix: false, mapJunction: false, exAmount: 10, flyingMasks: [],
    loadout: { ranked: false }, crash: { halted: false, frameOk() {}, frameFailed(e) { throw e; } }, render: vi.fn(), last: 0,
  }, extra);
}
/** One frame at `t` ms. */
const frame = (g, t = g.last + 1000 / 60) => g.loop(t, true);
const tap = (g, code) => { key(code); frame(g); keyUp(code); };

beforeEach(() => {
  resetWorld(); save.data.seenIntro = true;
  input.clear(); input.codes.clear(); input.down.clear(); input.lastDevice = 'keyboard';
  vi.spyOn(audio, 'play').mockImplementation(() => {});
  vi.spyOn(audio, 'unlock').mockImplementation(() => {});
  vi.spyOn(audio, 'playMusic').mockImplementation(() => {});
});
afterEach(() => { input.clear(); input.codes.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('R-02 / R-03: nothing on the old screen acts while the fade into a level runs', () => {
  const launch = (opts = {}, extra = {}) => {
    const g = game(extra);
    let shown; g.ui.fade = vi.fn(() => new Promise((r) => { shown = r; }));
    const starts = vi.spyOn(g, 'startLevel');
    const done = g.startLevel(1, opts);
    return { g, starts, done, finish: () => shown() };
  };
  it.each([['story', {}], ['time trial', { trial: true }]])('%s: Enter, Escape and arrows during the fade are dropped', (_name, opts) => {
    const { g, starts } = launch(opts);
    for (const code of ['Enter', 'Escape', 'KeyW', 'ArrowRight', 'KeyR', 'KeyG']) tap(g, code);
    expect(starts).toHaveBeenCalledTimes(1);
    expect(g.sysMenu).toBeFalsy(); expect(g.trail).toBeFalsy(); expect(g.mapSel).toBe(1);
    expect(g.ui.modalOpen).toBe(false);
  });
  it('a retry from game over is not started twice', () => {
    const { g, starts } = launch({}, { state: 'gameover', goT: 5, goSel: 0, lastLevel: 1 });
    tap(g, 'Enter'); tap(g, 'Escape');
    expect(starts).toHaveBeenCalledTimes(1);
  });
  it('a late redraw or a click cannot open the map again', () => {
    const { g } = launch({}, { mapJunction: true });
    g._drawMap(); g._redrawProgress();
    expect(g.trail).toBeFalsy(); expect(g.ui.modalOpen).toBe(false);
    expect(g.ui.screen.inert).toBe(true);
  });
  it('the old screen answers again when a newer launch or an exit replaced this one', async () => {
    const { g, done, finish } = launch();
    g._launchEpoch++;
    finish(); expect(await done).toBe(false);
    tap(g, 'Escape');
    expect(g.sysMenu?.kind).toBe('map');
  });
  it('covers the wait for art before the Kennel opens', async () => {
    let ready; vi.spyOn(Assets, 'isReady').mockReturnValue(false);
    vi.spyOn(Assets, 'whenReady').mockReturnValue(new Promise((r) => { ready = r; }));
    const g = game(), fn = vi.fn(), starts = vi.spyOn(g, 'startLevel').mockImplementation(() => {});
    const done = g._afterAssets('THE KENNEL', 'THE KENNEL', fn);
    tap(g, 'Enter'); tap(g, 'Escape');
    expect(starts).not.toHaveBeenCalled(); expect(g.sysMenu).toBeFalsy();
    ready(); await done;
    expect(fn).toHaveBeenCalledOnce();
  });
});

describe('E-05: Enter and Space press the focused button', () => {
  it('Trail junction on the atlas goes back instead of starting the level', () => {
    const g = game(); g.startLevel = vi.fn(); g._drawMap();
    root.querySelector('[data-atlas="back"]').focus();
    tap(g, 'Enter');
    expect(g.startLevel).not.toHaveBeenCalled();
    expect(g.trail?.page).toBe('junction');
  });
  it('with nothing focused, Enter still starts the selected level', () => {
    const g = game(); g.startLevel = vi.fn(); g._drawMap();
    tap(g, 'Enter');
    expect(g.startLevel).toHaveBeenCalledWith(1, { remix: false });
  });
  it('keeps the focus on +10 after it redraws, and never moves it to EXCHANGE', () => {
    save.data.tickets = 30;
    const g = game(); g.exchangeOpen = true; g._drawMap();
    root.querySelector('[data-exchange="more"]').focus();
    tap(g, 'Space'); expect(g.exAmount).toBe(20);
    expect(document.activeElement.dataset.exchange).toBe('more');
    tap(g, 'Space'); expect(g.exAmount).toBe(30); // +10 is off now
    expect(document.activeElement.dataset.exchange).toBe('back');
  });
});

describe('E-06: the Skip scene button', () => {
  const scene = () => {
    const g = game({ state: 'cutscene' }), done = vi.fn();
    g.playCutscene([{ img: 'a', text: 'one' }, { img: 'b', text: 'two' }, { img: 'c', text: 'three' }], done);
    g.cut.t = 1;
    return { g, done };
  };
  it('Enter on it skips the scene', () => {
    const { g, done } = scene();
    root.querySelector('.cut-skip-button').focus();
    tap(g, 'Enter');
    expect(done).toHaveBeenCalledOnce(); expect(g.cut).toBeNull();
  });
  it('Tab, the way to reach it, does not turn the page; any other key does', () => {
    const { g } = scene();
    tap(g, 'Tab'); expect(g.cut.i).toBe(0);
    tap(g, 'KeyM'); expect(g.cut.i).toBe(1);
  });
});

describe('M-02: from the atlas back to the trail junction', () => {
  it('Backspace goes back', () => {
    const g = game(); g._drawMap(); tap(g, 'Backspace');
    expect(g.trail?.page).toBe('junction'); expect(g.sysMenu).toBeFalsy();
  });
  it('the map menu has a row for it', () => {
    const g = game(); g.ui.onClick = (e) => g._onMenuClick(e); g._drawMap(); tap(g, 'Escape');
    const row = [...root.querySelectorAll('.modal [data-mi]')].find((el) => el.textContent === 'TRAIL JUNCTION');
    row.click();
    expect(g.trail?.page).toBe('junction'); expect(g.sysMenu).toBeFalsy();
  });
});

describe('E-07 / E-08 / E-09: the player or the picture goes away', () => {
  const play = (session = {}) => game({ state: 'play', openPause: vi.fn(function open() { this.state = 'pause'; }), _updateFlyingMasks: vi.fn(),
    camera: { peekInput: [0, 0] }, session: { update: vi.fn(), ...session } });
  it('E-07: a pad lost during dialogue pauses when the dialogue ends', () => {
    const g = play(); g.ui.say([['nobu', 'Hi']]);
    vi.spyOn(input, 'padLost').mockReturnValueOnce(true).mockReturnValue(false);
    g.updatePlay(1 / 60); expect(g.openPause).not.toHaveBeenCalled();
    g.updatePlay(1 / 60); expect(g.openPause).not.toHaveBeenCalled();
    g.ui.cancelSay(g.ui.dialog); g.updatePlay(1 / 60);
    expect(g.openPause).toHaveBeenCalledOnce();
  });
  it('E-08: leaving the window pauses at once', () => {
    const g = play(); g.playerAway();
    expect(g.openPause).toHaveBeenCalledOnce();
  });
  it('E-08: during a boss entrance it waits, and coming back first cancels it', () => {
    const g = play({ busy: true });
    g.playerAway(); g.updatePlay(1 / 60); expect(g.openPause).not.toHaveBeenCalled();
    g.session.busy = false; g.updatePlay(1 / 60); expect(g.openPause).toHaveBeenCalledOnce();
    const back = play({ busy: true });
    back.playerAway(); back.playerBack(); back.session.busy = false; back.updatePlay(1 / 60);
    expect(back.openPause).not.toHaveBeenCalled();
  });
  it('E-08: leaves the feedback window, menus and a frame inside the page alone', () => {
    for (const extra of [{ held: true }, { still: true }, { state: 'complete' }, { state: 'map' }]) {
      const g = Object.assign(play(), extra); g.playerAway();
      expect(g.openPause).not.toHaveBeenCalled(); expect(g._pauseQueued).toBeFalsy();
    }
    const g = play(), frameEl = document.createElement('iframe'); document.body.append(frameEl);
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frameEl);
    g.playerAway(); expect(g.openPause).not.toHaveBeenCalled();
  });
  it('E-09: a lost picture holds the game, says so, and play returns to the pause menu', () => {
    const g = play(); g.update = vi.fn();
    g.setPictureLost(true);
    expect(g.openPause).toHaveBeenCalledOnce();
    const note = root.querySelector('[role="alert"]');
    expect(note.textContent).toMatch(/reload/); expect(note.classList.contains('show')).toBe(true);
    frame(g); expect(g.update).not.toHaveBeenCalled();
    g.setPictureLost(false); frame(g);
    expect(g.update).toHaveBeenCalled(); expect(note.classList.contains('show')).toBe(false);
  });
});

describe('E-18 / L-01: simulation steps', () => {
  const steps = (ms, extra = {}) => { const g = game(extra); g.update = vi.fn(); frame(g, ms); return g.update.mock.calls.map(([dt]) => dt); };
  it('one step of the exact frame time at 60 and 144 fps', () => {
    expect(steps(1000 / 60)).toEqual([1000 / 60 / 1000]);
    expect(steps(1000 / 144)).toEqual([1000 / 144 / 1000]);
    expect(steps(16.7)).toEqual([16.7 / 1000]);
  });
  it.each([[30, 2], [20, 3], [10, 6], [5, 12]])('%i fps runs %i steps that add up to the frame', (fps, n) => {
    const dts = steps(1000 / fps);
    expect(dts).toHaveLength(n);
    expect(dts.reduce((a, b) => a + b, 0)).toBeCloseTo(1 / fps, 9);
  });
  it('a 5 s stall moves the world on by 0.05 s, not 5 s', () => {
    const dts = steps(5000);
    expect(dts.reduce((a, b) => a + b, 0)).toBeCloseTo(0.05, 9);
    expect(Math.max(...dts)).toBeLessThan(0.02);
  });
  it('a press counts in one step only', () => {
    const g = game(); const seen = []; g.update = () => seen.push([input.pressed('jump'), input.held('jump')]);
    key('Space'); frame(g, 100); keyUp('Space');
    expect(seen).toHaveLength(6);
    expect(seen.map(([p]) => p)).toEqual([true, false, false, false, false, false]);
    expect(seen.every(([, h]) => h)).toBe(true);
  });
  it('hitstop inside a long frame keeps the press for the first live step, once', () => {
    const jumps = [], session = { update: () => jumps.push(input.pressed('jump')), updateFrozen: vi.fn() };
    const g = game({ state: 'play', session, _updateFlyingMasks() {}, camera: { peekInput: [0, 0] } });
    g.hitstopT = 0.04; key('Space'); frame(g, 100); keyUp('Space');
    expect(jumps.length).toBeGreaterThan(1);
    expect(jumps.filter(Boolean)).toHaveLength(1); expect(jumps[0]).toBe(true);
    frame(g); expect(jumps.at(-1)).toBe(false);
  });
  it('stops at the step that opens the feedback window', () => {
    const g = game(); g.update = vi.fn(() => { g.held = true; });
    frame(g, 100); expect(g.update).toHaveBeenCalledOnce();
  });
  it('exports the limits it uses', () => {
    expect(gameModule.CATCH_UP_SEC).toBe(0.25); expect(gameModule.STALL_SEC).toBe(0.05);
  });
});
