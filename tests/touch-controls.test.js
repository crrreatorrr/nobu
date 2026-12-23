// The on-screen controls, driven by real pointer events through the real Input (src/ui/touchControls.js).
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUTTONS, CLUSTER, TouchControls, buttonsFor } from '../src/ui/touchControls.js';
import { input } from '../src/core/input.js';
import { device } from '../src/core/device.js';
import { save } from '../src/core/save.js';
import { audio } from '../src/audio/audio.js';
import { Player, MOON_JUMP, TUNING } from '../src/player/player.js';
import { World } from '../src/world/physics.js';
import { resetWorld } from './helpers.js';
import { mouse, pointer, touchEnd } from './pointer.js';

const W = 812, H = 375, SAFE = { left: 44, right: 768, top: 4, bottom: 354 };
let game, touch, layer, now;
const root = document.documentElement.classList;
const size = (w, h) => { window.innerWidth = w; window.innerHeight = h; };
const turnTo = (w, h) => { size(w, h); window.dispatchEvent(new Event('resize')); };
/** The middle of a button on the glass. */
const on = (act, dx = 0, dy = 0) => ({ x: SAFE.right - BUTTONS[act].x + dx, y: SAFE.bottom - BUTTONS[act].y + dy });
const down = (id, p) => pointer('pointerdown', layer, { id, ...p });
const move = (id, p) => pointer('pointermove', layer, { id, ...p });
const up = (id, p) => pointer('pointerup', layer, { id, ...p });
const poll = () => { now += 16; input.poll(now); };
const heldNow = () => [...input.down].sort();
const nothingHeld = () => { expect(heldNow()).toEqual([]); poll(); expect([input.state.x, input.state.y, ...input.look]).toEqual([0, 0, 0, 0]); };

beforeAll(() => {
  document.body.innerHTML = '<div id="app"><canvas id="game"></canvas><div id="ui"></div></div>';
  game = {};
  size(W, H);
  touch = new TouchControls(game, document.getElementById('ui'));
  layer = document.getElementById('touch');
  touch.safe.getBoundingClientRect = () => SAFE;
  touch.pause.getBoundingClientRect = () => ({ left: 716, right: 764, top: 8, bottom: 56 });
});
beforeEach(() => {
  now = 1000;
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  resetWorld();
  size(W, H); window.dispatchEvent(new Event('resize'));
  for (const k of Object.keys(game)) delete game[k];
  Object.assign(game, { state: 'play', session: {}, player: { abilities: { bark: true, airDash: true } }, ui: {} });
  device.set('touch', 'auto'); device.set('touchHand', 'right'); device.set('touchSize', 'normal');
  window.dispatchEvent(new Event('blur'));
  input.releaseAll(); input.poll(now); input.clear();
  input.lastDevice = 'touch';
  touch.update();
});
afterEach(() => { window.dispatchEvent(new Event('blur')); input.releaseAll(); input.lastDevice = 'keyboard'; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('when the layer shows', () => {
  it('sits between the canvas and #ui, so booting (which empties #ui) leaves it alone', () => {
    expect([...document.getElementById('app').children].map((n) => n.id)).toEqual(['game', 'touch', 'ui']);
  });

  it.each([
    ['paused', { state: 'pause' }], ['loading', { ui: { loadingShown: () => true } }], ['in a dialogue', { ui: { talking: true } }],
    ['under a menu', { ui: { modalOpen: true } }], ['with the feedback window open', { held: true }], ['on the way into another level', { isEntering: () => true }],
    ['without a picture', { pictureLost: true }], ['dying', { session: { dying: true } }], ['leaving for the hub', { _hubExiting: Promise.resolve() }],
  ])('is gone %s, and whatever it held is let go', (_, change) => {
    expect(layer.classList.contains('on')).toBe(true);
    down(1, { x: 100, y: 250 }); move(1, { x: 152, y: 250 }); down(2, on('jump'));
    Object.assign(game, change);
    touch.update();
    expect(layer.classList.contains('on')).toBe(false);
    nothingHeld();
    down(3, on('jump')); expect(heldNow()).toEqual([]);
  });

  it('keeps the HUD\'s layout (html.touch-controls) through a dialogue, a death and the pause menu, and drops it on the map', () => {
    const laidOut = (change) => { Object.assign(game, change); touch.update(); return root.contains('touch-controls'); };
    expect(laidOut({})).toBe(true);
    down(1, on('jump'));
    expect(laidOut({ ui: { talking: true } })).toBe(true);
    expect(layer.classList.contains('on')).toBe(false); nothingHeld();
    expect(laidOut({ ui: {}, session: { dying: true } })).toBe(true);
    expect(laidOut({ session: {}, state: 'pause' })).toBe(true);
    expect(laidOut({ state: 'map' })).toBe(false);
    expect(laidOut({ state: 'play' })).toBe(true);
    input.lastDevice = 'keyboard'; expect(laidOut({})).toBe(false);
  });

  it('follows the device in Automatic, and the setting at once in Always', () => {
    input.lastDevice = 'keyboard'; touch.update();
    expect(layer.classList.contains('on')).toBe(false);
    device.set('touch', 'on');
    expect(layer.classList.contains('on')).toBe(true);
  });

  it('Off: a touch player keeps PAUSE alone, and no finger moves, looks or presses anything', () => {
    down(1, { x: 100, y: 250 }); move(1, { x: 152, y: 250 }); down(2, on('jump'));
    device.set('touch', 'off'); nothingHeld();
    expect(layer.classList.contains('on')).toBe(true);
    expect([...Object.values(touch.buttons), touch.ring].every((n) => n.hidden)).toBe(true); expect(touch.pause.hidden).toBe(false);
    expect(root.contains('touch-controls')).toBe(true); // the HUD makes room for PAUSE
    move(1, { x: 160, y: 250 }); up(1, {}); up(2, {}); // the fingers that were down
    down(1, { x: 100, y: 250 }); move(1, { x: 152, y: 250 }); down(2, on('jump')); down(3, { x: 500, y: 150 }); move(3, { x: 570, y: 150 }); poll();
    expect([...input._pressed]).toEqual([]); nothingHeld();
    pointer('pointerdown', touch.pause, { id: 4, x: 740, y: 30 }); up(4, { x: 740, y: 30 }); poll(); expect(input.pressed('pause')).toBe(true);
    device.set('touch', 'auto'); expect(touch.ring.hidden).toBe(false); expect(touch.buttons.jump.hidden).toBe(false);
  });

  it('Off: a keyboard or pad player sees nothing', () => {
    device.set('touch', 'off');
    for (const other of ['keyboard', 'pad']) {
      input.lastDevice = other; touch.update();
      expect(layer.classList.contains('on')).toBe(false); expect(root.contains('touch-controls')).toBe(false);
    }
  });

  it('offers only the buttons that do something', () => {
    expect(buttonsFor({ abilities: {} })).toEqual(['jump', 'slide', 'bite']);
    expect(buttonsFor({ abilities: { bark: true, airDash: true } })).toEqual(['jump', 'slide', 'bite', 'bark', 'dash']);
    down(1, on('slide')); down(2, on('jump'));
    game.player.ride = {}; // a ride starts under the thumbs
    touch.update();
    expect(Object.entries(touch.buttons).filter(([, n]) => !n.hidden).map(([act]) => act)).toEqual(['jump']);
    expect(heldNow()).toEqual(['jump']);
  });
});

describe('the stick', () => {
  const stick = (p) => { move(1, p); poll(); return [input.state.x, input.state.y]; };

  it('centres where the thumb lands, is analog past a dead zone, and up is up', () => {
    down(1, { x: 200, y: 250 }); poll();
    expect(input.state).toEqual({ x: 0, y: 0 });
    expect(stick({ x: 206, y: 250 })).toEqual([0, 0]); // 6 of 52 px: a resting thumb
    expect(stick({ x: 226, y: 250 })[0]).toBeCloseTo((0.5 - 0.16) / 0.84);
    expect(stick({ x: 200, y: 198 })[1]).toBeCloseTo(1);
    up(1, { x: 200, y: 198 }); nothingHeld();
  });

  it('trails a thumb that goes past the edge, so turning back is quick', () => {
    down(1, { x: 100, y: 250 });
    expect(stick({ x: 250, y: 250 })[0]).toBeCloseTo(1);
    expect(stick({ x: 172, y: 250 })[0]).toBeLessThan(-0.3); // the base followed to 198
  });

  it('still reaches full tilt towards an edge the thumb landed next to', () => {
    down(1, { x: 34, y: 250 });
    expect(stick({ x: 4, y: 250 })[0]).toBeCloseTo(-1);
  });

  it('works in the outer 42 % below the HUD; held direction keys win over it', () => {
    down(1, { x: 200, y: 40 }); move(1, { x: 260, y: 90 }); nothingHeld();
    down(2, { x: 335, y: 250 }); move(2, { x: 390, y: 250 }); poll(); expect(input.state.x).toBe(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' })); poll(); expect(input.state.x).toBe(-1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' })); poll(); expect(input.state.x).toBe(1);
  });

  it('goes on under a thumb that stayed down through a death or a menu, once it moves', () => {
    down(1, { x: 100, y: 250 }); move(1, { x: 150, y: 250 });
    game.session.dying = true; touch.update(); nothingHeld();
    game.session.dying = false; touch.update(); nothingHeld();
    move(1, { x: 160, y: 250 }); move(1, { x: 212, y: 250 }); poll();
    expect(input.state.x).toBeCloseTo(1);
    up(1, { x: 212, y: 250 }); nothingHeld();
  });
});

describe('the buttons', () => {
  it('press by distance: a little outside counts, between two the nearer one, further out turns the camera', () => {
    const cases = [[on('jump', 35, 35), 'jump'], [on('jump', -41, 4), 'jump'], [on('jump', -44, 4), 'slide'], [on('slide', 0, 40), 'slide'], [on('dash', -38), 'dash']];
    for (const [p, act] of cases) { down(1, p); expect(heldNow(), act).toEqual([act]); up(1, p); }
    down(1, { x: 500, y: 200 }); expect(heldNow()).toEqual([]);
    move(1, { x: 535, y: 200 }); poll(); expect(input.look[0]).toBeCloseTo((0.5 - 0.1) / 0.9); expect(input.look[1]).toBe(0);
    move(1, { x: 500, y: 270 }); poll(); expect(input.look[1]).toBeCloseTo(1); // down is down
    up(1, { x: 500, y: 270 }); nothingHeld();
  });

  it('fit in the cluster, and no two overlap', () => {
    const all = Object.values(BUTTONS);
    for (const b of all) { expect(b.x + b.r).toBeLessThanOrEqual(CLUSTER); expect(b.y + b.r).toBeLessThanOrEqual(CLUSTER); }
    for (const a of all) for (const b of all) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
  });

  it('three fingers at once: run, jump and look, each let go on its own', () => {
    down(1, { x: 100, y: 250 }); move(1, { x: 152, y: 250 });
    down(2, on('jump'));
    down(3, { x: 500, y: 150 }); move(3, { x: 570, y: 150 }); poll();
    expect(input.state.x).toBeCloseTo(1); expect(input.look[0]).toBeCloseTo(1);
    expect(input.held('jump')).toBe(true); expect(input.pressed('jump')).toBe(true);
    up(2, on('jump')); poll();
    expect(input.held('jump')).toBe(false); expect(input.state.x).toBeCloseTo(1); expect(input.look[0]).toBeCloseTo(1);
    down(2, on('bite')); poll(); expect(input.pressed('bite')).toBe(true);
    up(1, {}); up(2, {}); up(3, {}); nothingHeld();
  });

  it.each([
    ['stick', { x: 100, y: 250 }, { x: 152, y: 250 }, { x: 60, y: 330 }, () => input.state.x],
    ['camera', { x: 500, y: 150 }, { x: 570, y: 150 }, { x: 420, y: 90 }, () => input.look[0]],
  ])('the %s goes back to the thumb that had it when a palm that brushed the glass lifts', (_name, from, to, palm, tilt) => {
    down(1, from); move(1, to); poll(); expect(tilt()).toBeCloseTo(1);
    down(2, palm); poll(); expect(tilt()).toBe(0); // the newest finger has it
    pointer('pointercancel', layer, { id: 2, ...palm }); poll();
    expect(tilt()).toBeCloseTo(1);                 // and the thumb never moved
    down(3, palm); move(1, { ...to, x: from.x - 60 }); poll(); expect(tilt()).toBe(0);
    up(3, palm); poll(); expect(tilt()).toBeLessThan(-0.8); // where the thumb is by now
    up(1, {}); nothingHeld();
  });

  it('a waiting thumb that lifts takes nothing from the finger that has the stick, and three take turns', () => {
    down(1, { x: 100, y: 250 }); move(1, { x: 152, y: 250 });
    down(2, { x: 200, y: 200 }); move(2, { x: 148, y: 200 }); poll(); expect(input.state.x).toBeCloseTo(-1);
    up(1, {}); poll(); expect(input.state.x).toBeCloseTo(-1);
    down(3, { x: 100, y: 250 }); move(3, { x: 152, y: 250 }); down(4, { x: 60, y: 330 }); poll(); expect(input.state.x).toBe(0);
    up(4, {}); poll(); expect(input.state.x).toBeCloseTo(1);
    up(3, {}); poll(); expect(input.state.x).toBeCloseTo(-1);
    up(2, {}); nothingHeld();
  });

  it('a thumb that rolls from SLIDE onto JUMP or BITE presses it and keeps SLIDE; rolling back presses nothing', () => {
    down(1, on('slide')); poll(); expect(input.pressed('slide')).toBe(true);
    move(1, on('jump')); poll();
    expect(input.pressed('jump')).toBe(true); expect(input.pressed('slide')).toBe(false); expect(heldNow()).toEqual(['jump', 'slide']);
    move(1, on('slide')); poll();
    expect([...input._pressed]).toEqual([]); expect(heldNow()).toEqual(['slide']);
    // straight on to BITE the thumb passes close by JUMP, which must not go off
    move(1, on('jump', -34, -34)); expect(heldNow()).toEqual(['slide']);
    move(1, on('bite')); poll(); expect([...input._pressed]).toEqual(['bite']); expect(heldNow()).toEqual(['bite', 'slide']);
    up(1, on('bite')); nothingHeld();
  });

  it('a roll between other buttons swaps them; a thumb that wanders off lets go', () => {
    down(1, on('jump')); move(1, on('bite')); poll();
    expect([...input._pressed].sort()).toEqual(['bite', 'jump']); expect(heldNow()).toEqual(['bite']);
    move(1, on('bite', -20, -20)); expect(heldNow()).toEqual(['bite']); // a drifting thumb still holds
    move(1, on('bite', -90, -90)); expect(heldNow()).toEqual([]);
  });

  it('size and side: small, large and left-handed move the hit areas with the picture', () => {
    device.set('touchSize', 'large');
    expect(document.documentElement.style.getPropertyValue('--touch-cluster')).toBe('240px');
    const far = { x: SAFE.right - 1.2 * BUTTONS.dash.x, y: SAFE.bottom - 1.2 * BUTTONS.dash.y };
    down(1, far); expect(heldNow()).toEqual(['dash']); up(1, far);
    device.set('touchSize', 'normal'); device.set('touchHand', 'left');
    expect(root.contains('touch-left')).toBe(true);
    const mirrored = { x: SAFE.left + BUTTONS.jump.x, y: SAFE.bottom - BUTTONS.jump.y };
    down(1, mirrored); expect(heldNow()).toEqual(['jump']); up(1, mirrored);
    down(2, { x: 700, y: 250 }); move(2, { x: 648, y: 250 }); poll(); expect(input.state.x).toBeCloseTo(-1);
  });
});

describe('letting go', () => {
  const grab = () => {
    down(1, { x: 100, y: 250 }); move(1, { x: 152, y: 250 }); down(2, on('slide')); move(2, on('jump')); down(3, { x: 500, y: 150 }); move(3, { x: 570, y: 150 });
    poll(); expect(heldNow()).toEqual(['jump', 'slide']); expect(input.state.x).toBeCloseTo(1); expect(input.look[0]).toBeCloseTo(1);
  };
  const each = (type) => () => { for (const id of [1, 2, 3]) pointer(type, layer, { id }); };
  it.each([
    ['pointercancel', each('pointercancel')],
    ['lost pointer capture', each('lostpointercapture')],
    ['window blur', () => window.dispatchEvent(new Event('blur'))],
    ['pagehide', () => window.dispatchEvent(new Event('pagehide'))],
    ['a hidden tab', () => { const s = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'); document.dispatchEvent(new Event('visibilitychange')); s.mockRestore(); }],
    ['turning the phone', () => turnTo(H, W)],
    ['a lost pointerup, when the last finger leaves', () => touchEnd(layer)],
    ['a cancelled touch', () => touchEnd(layer, 0, 'touchcancel')],
    ['a change of the settings', () => device.set('touchSize', 'small')],
    ['the feedback window', () => input.releaseAll()],
  ])('%s releases every finger', (_, act) => { grab(); act(); nothingHeld(); });

  it('one finger up of three, or the address bar sliding away, releases nothing', () => {
    grab(); touchEnd(layer, 2); turnTo(W, H - 40);
    expect(heldNow()).toEqual(['jump', 'slide']); poll(); expect(input.state.x).toBeCloseTo(1);
  });
});

describe('PAUSE', () => {
  it('is a real button that pauses when the finger lifts on it, not when it slid off', () => {
    expect(touch.pause.tagName).toBe('BUTTON'); expect(touch.pause.getAttribute('aria-label')).toBe('Pause');
    pointer('pointerdown', touch.pause, { x: 740, y: 30 }); poll(); expect(input.pressed('pause')).toBe(false);
    up(1, { x: 740, y: 30 }); poll(); expect(input.pressed('pause')).toBe(true);
    pointer('pointerdown', touch.pause, { x: 740, y: 30 }); up(1, { x: 600, y: 200 }); poll(); expect(input.pressed('pause')).toBe(false);
    pointer('pointerdown', touch.pause, { x: 740, y: 30 }); pointer('pointercancel', layer); poll(); expect(input.pressed('pause')).toBe(false);
  });

  it('takes a plain click too (a mouse, a screen reader)', () => {
    device.set('touch', 'on');
    mouse('pointerdown', touch.pause, { x: 740, y: 30 }); mouse('pointerup', touch.pause, { x: 740, y: 30 }); touch.pause.click(); poll();
    expect(input.pressed('pause')).toBe(true);
  });
});

it('held upright on a phone, one line asks to turn it, for a few seconds and once per visit', () => {
  const line = () => touch.turn.textContent;
  touch.update(0); expect(line()).toBe('');
  turnTo(H, W); touch.update(100); expect(line()).toBe('Turn your phone for a wider view');
  down(1, { x: 100, y: 500 }); move(1, { x: 152, y: 500 }); poll(); expect(input.state.x).toBeCloseTo(1); // and it plays
  touch.update(4000); expect(line()).not.toBe('');
  touch.update(5200); expect(line()).toBe('');
  turnTo(W, H); touch.update(6000); turnTo(H, W); touch.update(7000); expect(line()).toBe('');
});

describe('in the simulation', () => {
  it('a tap inside one slow frame is held for its own steps only, like a key', () => {
    down(1, { ...on('jump'), t: 1020 }); up(1, { ...on('jump'), t: 1060 });
    input.poll(1100); input.splitFrame(1000, 1100);
    const seen = [];
    for (let i = 1; i <= 5; i++) {
      if (i > 1) input.nextStep();
      input.step(1000 + i * 20);
      seen.push([input.pressed('jump'), input.held('jump')]);
    }
    expect(seen).toEqual([[true, true], [false, true], [false, false], [false, false], [false, false]]);
  });

  function nobu() {
    save.data.beaten = { 5: true };
    const fx = new Proxy({}, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) });
    const g = { loadout: { effects: {} }, fx, ui: { setConed() {}, tutorial() {} }, camera: { shake() {} }, onPlayerDeath() {}, onFlop() {}, session: { nextSeq: () => 1 } };
    const p = Object.create(Player.prototype);
    Object.assign(p, { game: g, pos: new THREE.Vector3(), vel: new THREE.Vector3(), root: new THREE.Group(), model: {}, wings: {}, halo: {},
      deathCone: { position: new THREE.Vector3() }, stars: {}, _animate() {}, _updateShadow() {}, _paintGear() {} });
    p.body = { pos: p.pos, vel: p.vel, h: 1.3, hw: 0.3, hd: 0.3 };
    p.reset(); p.body.grounded = true; p.barkT = 1; p.barkCool = 0; p.stepT = 0;
    const stage = { game: g, world: new World(), entities: [], track: null, killYAt: () => -20 };
    p.body.ground = stage.world.addBox(0, -1, 0, 400, 1, 400);
    g.stage = stage; g.player = p;
    const run = (n) => { for (let i = 0; i < n; i++) { poll(); p.update(1 / 60, stage, { right: { x: 1, z: 0 }, forward: { x: 0, z: 1 } }); } };
    return { p, run };
  }
  beforeEach(() => { vi.spyOn(audio, 'play').mockImplementation(() => {}); });

  it('one thumb does the Moon Jump: hold SLIDE, roll onto JUMP', () => {
    const { p, run } = nobu();
    down(1, on('slide')); run(40);
    expect(p.moonHold?.charged).toBe(true);
    move(1, on('jump', -30)); run(1);
    expect(p.vel.y).toBeCloseTo(MOON_JUMP.speed - TUNING.GRAVITY / 60);
  });

  it('one thumb does the slide-jump, and rolling back onto SLIDE in the air is no belly flop', () => {
    const { p, run } = nobu();
    down(1, { x: 100, y: 250 }); move(1, { x: 100, y: 198 }); run(40);
    down(2, on('slide')); run(6); expect(p.mode).toBe('slide');
    move(2, on('jump')); run(3); expect(p.body.grounded).toBe(false); expect(p.vel.y).toBeGreaterThan(0);
    move(2, on('slide')); run(3); expect(p.mode).not.toBe('flop');
  });
});
