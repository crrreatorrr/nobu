// Menus by finger: the real Game screens, UI and Input. Everything a key does has something to tap.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/game/kennelScene.js', () => ({ KennelYard: class { constructor() { this.hidden = 0; } update() {} dispose() {} } }));
vi.mock('../src/art/fallbacks.js', () => ({ drawFallback: (id) => ({ toDataURL: () => `data:drawn,${id}` }) }));
import { Game } from '../src/game/game.js';
import { Kennel } from '../src/game/kennel.js';
import { Session } from '../src/game/session.js';
import { UI } from '../src/ui/ui.js';
import { TouchControls } from '../src/ui/touchControls.js';
import { device } from '../src/core/device.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { defaultControls } from '../src/core/controls.js';
import { audio } from '../src/audio/audio.js';
import { LEVELS } from '../src/levels/registry.js';
import { KENNEL_TEXT } from '../src/story/script.js';
import { resetWorld } from './helpers.js';
import { lift, mouse, pointer } from './pointer.js';

let ui, canvas, now, g;
const $ = (q) => document.querySelector(q);
const frame = (n = 1) => { for (let i = 0; i < n; i++) { now += 16; g.loop(now, true); } };
const tap = (el) => { pointer('pointerdown', el); frame(5); lift(el); frame(); };
const game = (extra = {}) => {
  g = Object.assign(Object.create(Game.prototype), { ui, state: 'title', session: null, last: now, render() {}, player: { abilities: {} },
    crash: { halted: false, frameOk() {}, frameFailed(e) { throw e; } }, toTitle: vi.fn(), toMap: vi.fn(), exitToHub: vi.fn() }, extra);
  ui.onClick = (e) => g._onMenuClick(e);
  return g;
};
const rest = () => { window.dispatchEvent(new Event('blur')); input.releaseAll(); input.captureKey = null; for (let i = 0; i < 20; i++) input.poll(1000); input.clear(); };

beforeEach(() => {
  resetWorld(); now = 1000;
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  for (const name of ['play', 'playMusic', 'stopMusic', 'unlock']) vi.spyOn(audio, name).mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"><canvas></canvas><div id="ui"></div></div>';
  canvas = $('canvas'); ui = new UI($('#ui'));
  input.lastDevice = 'touch'; rest();
});
afterEach(() => { input.lastDevice = 'keyboard'; rest(); input.setBindings(defaultControls()); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('cutscenes and credits', () => {
  const PANELS = ['a', 'b', 'c'].map((img) => ({ img, text: img }));

  it.each([['finger', pointer], ['mouse', mouse]])('Skip scene with a %s skips, and never turns the panel first', (_, send) => {
    const done = vi.fn(); game(); g.playCutscene(PANELS, done); frame(40);
    const skip = $('.cut-skip-button');
    send('pointerdown', skip); frame(6);
    expect(g.cut.i).toBe(0); expect(skip.isConnected).toBe(true);
    if (send === pointer) lift(skip); else { mouse('pointerup', skip); skip.click(); }
    expect(done).toHaveBeenCalledOnce();
  });

  it('a tap anywhere else turns one panel', () => {
    game(); g.playCutscene(PANELS, vi.fn()); frame(40);
    expect($('.cut-skip').textContent).toBe('Tap to continue');
    tap(canvas); expect(g.cut.i).toBe(1); frame(60); expect(g.cut.i).toBe(1);
  });

  it('the credits end with a tap, not with a drag', () => {
    game({ state: 'credits', creditsT: 3, titleAnim: { update: () => ({}) }, titleNobu: { apply() {} }, titleMask: { position: {}, rotation: { y: 0 } } });
    pointer('pointerdown', canvas, { x: 10, y: 300 }); lift(canvas, { x: 10, y: 200 }); frame(); expect(g.toTitle).not.toHaveBeenCalled();
    tap(canvas); expect(g.toTitle).toHaveBeenCalledOnce();
  });
});

describe('results', () => {
  const results = () => {
    game({ state: 'complete', completeMode: 'trial', completeT: 9, completeNext: { n: 1, bonus: true } });
    ui.setScreen('<div class="big-title">TIME TRIAL</div>', 'dim'); frame();
  };

  it.each([['finger', pointer], ['mouse', mouse]])('MENU is a button: a %s opens the menu and the results stay', (_, send) => {
    results();
    const tip = $('.menu-tip'); expect(tip.tagName).toBe('BUTTON');
    send('pointerdown', tip); frame(6); expect(g.toMap).not.toHaveBeenCalled();
    if (send === pointer) lift(tip); else { mouse('pointerup', tip); tip.click(); }
    frame(3);
    expect(g.sysMenu?.kind).toBe('complete'); expect(g.toMap).not.toHaveBeenCalled(); expect(ui.modal.textContent).toContain('CONTINUE');
    tap(ui.modal.querySelector('[data-id="resume"]')); expect(g.sysMenu).toBeNull(); frame(20); expect(g.toMap).not.toHaveBeenCalled();
  });

  it('a tap anywhere else goes on, and does not press what the next screen has there', () => {
    results();
    const pressed = vi.fn();
    g.toMap = vi.fn(() => { ui.setScreen('<button class="next">x</button>'); $('.next').onclick = pressed; });
    pointer('pointerdown', canvas); frame(3); pointer('pointerup', canvas); frame();
    expect(g.toMap).toHaveBeenCalledOnce();
    pointer('pointerdown', canvas); lift(canvas, { under: $('.next') }); expect(pressed).not.toHaveBeenCalled();
  });
});

describe('the Kennel', () => {
  const kennel = () => {
    const dogs = Object.values(LEVELS).flatMap((d) => Object.keys(d.dogs || {}).map((id) => `${d.id}:${id}`));
    save.data.dogsFreed = Object.fromEntries(dogs.slice(0, 60).map((id) => [id, true]));
    save.data.kennel.goldenSeen = true;
    game({ state: 'kennel' }); return (g.kennel = new Kennel(g, KENNEL_TEXT));
  };

  it('has a tappable Menu (Esc) and Sniffer (L / E), and Back from every mode', () => {
    const k = kennel();
    for (const mode of k.options) {
      tap($(`[data-kennel="${mode}"]`)); expect(k.mode).toBe(mode);
      expect($('.kennel-panel').textContent).not.toMatch(/SPACE|ENTER|ESC/);
      tap($('[data-act="back"]')); expect(k.mode).toBe('main');
    }
    expect(k.options).toContain('sniffer');
    tap($('[data-act="menu"]')); expect(g.sysMenu?.kind).toBe('kennel');
  });
});

describe('the island atlas', () => {
  const atlas = () => { game({ state: 'map', mapSel: 1, mapJunction: false, mapRemix: false }); g._drawMap(); };

  it('has a Menu button (Esc)', () => {
    atlas(); tap($('[data-atlas="menu"]')); expect(g.sysMenu?.kind).toBe('map');
  });

  it('has a Smog Remix switch (R) once remixes are open', () => {
    atlas(); expect($('[data-atlas="remix"]')).toBeNull();
    save.data.beaten[1] = true; save.data.beaten[5] = true; g._drawMap();
    tap($('[data-atlas="remix"]')); expect(g.mapRemix).toBe(true); expect($('[data-atlas="remix"]').textContent).toBe('Smog Remix: On');
    tap($('[data-atlas="remix"]')); expect(g.mapRemix).toBe(false);
  });
});

describe('CONTROLLER SETTINGS', () => {
  const slot = (row, col) => document.querySelectorAll('[data-ctl-row]')[row].querySelector(`[data-ctl-col="${col}"]`);
  const row = () => g.controlsScreen.rows.findIndex((r) => r.action === 'bite');

  it('a waiting slot can be cleared or left with a tap, and its countdown keeps those buttons in place', () => {
    game(); g.openControls();
    expect(input.controls.keys.bite.length).toBeGreaterThan(1);
    const second = input.controls.keys.bite[1];
    tap(slot(row(), 1));
    const clear = $('[data-ctl-wait="clear"]');
    frame(70); expect(clear.isConnected).toBe(true); expect($('.ctl-count').textContent).toBe('4');
    tap($('[data-ctl-wait="cancel"]')); expect(g.controlsScreen.listening).toBeNull(); expect(input.controls.keys.bite[1]).toBe(second);
    tap(slot(row(), 1)); tap($('[data-ctl-wait="clear"]'));
    expect(g.controlsScreen.listening).toBeNull(); expect(input.controls.keys.bite).not.toContain(second);
  });
});

it('a hint that only listed keys is really empty, so it can be hidden', () => {
  game({ state: 'map', mapSel: 1, session: null, loadout: { slots: {}, options: () => [null], linked: true } });
  const screens = [
    [() => g.openSystemMenu('map'), '.sys-panel .hint'], [() => g._drawMoves(), '.moves ~ .hint'],
    [() => g._drawWardrobe(), '.wardrobe-panel .hint'], [() => { g.exchangeOpen = true; g._drawMap(); }, '.exchange-panel .hint:last-child'],
  ];
  for (const [open, hint] of screens) { open(); expect($(hint).matches(':empty'), hint).toBe(true); }
});

describe('a tap on the picture during play', () => {
  it('turns a line of dialogue, once, and is not "any key" as well', () => {
    game({ state: 'play' }); void ui.say([['mask', 'one'], ['mask', 'two']]); ui.update(1); // the first line is all there
    const e = pointer('pointerdown', canvas); g.pressAnywhere(e); ui.update(0.016);
    expect(ui.dialog.i).toBe(1);
    lift(canvas); input.poll(now += 16); expect(input.anyPressed()).toBe(false);
  });

  it('skips the death card as Jump does; a mouse click there does nothing, as before', () => {
    game({ state: 'play', session: { dying: true } });
    const skip = (send) => {
      const done = vi.fn();
      g.pressAnywhere(send('pointerdown', canvas)); input.poll(now += 16);
      Session.prototype._updateDeathCard.call({ _deathCard: { t: 400, skipAfterMs: 250, done } }, 0.016);
      return done.mock.calls.length;
    };
    expect(skip(pointer)).toBe(1); expect(skip(mouse)).toBe(0);
  });
});

it('PAUSE opens the pause menu, also with "Touch buttons" Off, so the setting can be reached again', () => {
  for (const mode of ['auto', 'off']) {
    device.set('touch', mode);
    game({ state: 'play', session: { update() {}, def: {} }, flyingMasks: [] });
    g.touch = new TouchControls(g, $('#ui')); frame();
    tap($('.touch-pause'));
    expect(g.state, mode).toBe('pause'); expect($('#touch').classList.contains('on')).toBe(false);
    tap($('.trail-row[data-id="settings"], [data-mi][data-id="settings"]')); expect(g.trail?.page).toBe('settings');
    ui.clearModal(); $('#touch').remove();
  }
  device.set('touch', 'auto');
});
