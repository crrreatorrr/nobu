// E-18 / L-01: the same jump on every screen. Real Input, Game.loop and Player, driven by timed key events.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game/game.js';
import { Player, TUNING } from '../src/player/player.js';
import { World } from '../src/world/physics.js';
import { input } from '../src/core/input.js';
import { audio } from '../src/audio/audio.js';
import { resetWorld } from './helpers.js';

const basis = { right: { x: 1, z: 0 }, forward: { x: 0, z: 1 } };
const RATES = [10, 15, 20, 30, 45, 75, 90, 120, 144, 165, 240];
const T0 = 1000;

function fixture() {
  const fx = new Proxy({}, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) });
  const g = Object.create(Game.prototype);
  Object.assign(g, { state: 'play', last: T0, render() {}, crash: { halted: false, frameOk() {}, frameFailed(e) { throw e; } },
    loadout: { effects: {} }, fx, ui: { setConed() {}, tutorial() {}, update() {} }, camera: { cam: new THREE.PerspectiveCamera(58), shake() {} }, onPlayerDeath: vi.fn(), onFlop() {} });
  const p = Object.create(Player.prototype);
  Object.assign(p, { game: g, pos: new THREE.Vector3(), vel: new THREE.Vector3(), root: new THREE.Group(), model: {}, wings: {}, halo: {},
    deathCone: { visible: false, position: new THREE.Vector3() }, stars: {}, _animate() {}, _updateShadow() {}, _paintGear() {} });
  p.body = { pos: p.pos, vel: p.vel, h: 1.3, hw: 0.3, hd: 0.3 };
  p.reset(); p.body.grounded = true; p.barkT = 1; p.barkCool = 0; p.stepT = 0;
  const stage = { game: g, world: new World(), entities: [], track: null, killYAt: () => -90 };
  p.body.ground = stage.world.addBox(0, -1, 0, 400, 1, 400);
  g.stage = stage; g.player = p;
  g.session = { level: 1, phase: 'level', nextSeq: () => 1, onBreak() {}, rescueDog() {} };
  g.top = 0; g.air = 0; g.jumps = 0;
  g.update = (dt) => {
    if (input.pressed('jump')) g.jumps++;
    p.update(dt, stage, basis);
    g.top = Math.max(g.top, p.pos.y); if (!p.body.grounded) g.air += dt;
  };
  return g;
}
const send = (type, t) => {
  const e = new KeyboardEvent(type, { code: 'Space' });
  Object.defineProperty(e, 'timeStamp', { value: t });
  window.dispatchEvent(e);
};
/** Plays `keys` ([ms, 'keydown' | 'keyup']) at `fps` for `ms`; returns the game with top height, air time and presses. */
function play(fps, keys, ms = 1500) {
  input.releaseAll();
  const g = fixture(), queue = keys.map(([at, type]) => [T0 + at, type]);
  for (let n = 1; n * 1000 / fps <= ms; n++) {
    const now = T0 + n * 1000 / fps;
    while (queue.length && queue[0][0] <= now) send(queue[0][1], queue.shift()[0]);
    g.loop(now, true);
  }
  return g;
}

beforeEach(() => {
  resetWorld(); input.releaseAll();
  vi.spyOn(audio, 'play').mockImplementation(() => {});
  vi.spyOn(audio, 'unlock').mockImplementation(() => {});
});
afterEach(() => { input.releaseAll(); vi.restoreAllMocks(); });

const HOLD = [[205, 'keydown'], [1400, 'keyup']];
const DOUBLE = [[205, 'keydown'], [405, 'keyup'], [505, 'keydown'], [1400, 'keyup']];

describe('E-18 / L-01: jump height does not depend on the frame rate', () => {
  it('60 fps, the tuned rate, is unchanged', () => {
    expect(play(60, HOLD).top).toBeCloseTo(2.1375, 6);
  });
  it.each(RATES)('a held jump at %i fps is as high and as long as at 60', (fps) => {
    const ref = play(60, HOLD), got = play(fps, HOLD);
    expect(Math.abs(got.top - ref.top) / ref.top).toBeLessThan(0.01);
    expect(Math.abs(got.air - ref.air)).toBeLessThan(0.026);
  });
  it.each(RATES.filter((r) => r !== 45))('a double jump at %i fps too', (fps) => {
    const ref = play(60, DOUBLE).top;
    expect(Math.abs(play(fps, DOUBLE).top - ref) / ref).toBeLessThan(0.02);
  });
  it('the fastest fall stays the fastest fall', () => {
    for (const fps of [30, 60, 144]) {
      const g = fixture(); g.player.pos.y = 80; g.player.vel.y = -TUNING.MAX_FALL; g.player.body.grounded = false;
      const from = g.player.pos.y; for (let n = 1; n <= fps / 2; n++) g.loop(T0 + n * 1000 / fps, true);
      expect(from - g.player.pos.y).toBeCloseTo(TUNING.MAX_FALL / 2, 5);
    }
  });
});

describe('E-18: a tap is as short as the key press, not as long as the frame', () => {
  // Presses at several moments inside a frame; the press and release times are the same at every rate.
  const taps = [203, 221, 238, 256, 271, 289];
  it.each([10, 15, 20, 30])('at %i fps', (fps) => {
    for (const at of taps) for (const hold of [40, 80, 130]) {
      const keys = [[at, 'keydown'], [at + hold, 'keyup']];
      const got = play(fps, keys), ref = play(60, keys);
      expect(got.jumps).toBe(1);
      expect(Math.abs(got.top - ref.top), `${at} ms, held ${hold} ms: ${got.top} and ${ref.top}`).toBeLessThan(0.01);
    }
  });
  it('a menu still takes a press at once, in the first step', () => {
    const g = fixture(), seen = []; g.state = 'map';
    g.update = () => seen.push(input.pressed('jump'));
    send('keydown', T0 + 80); g.loop(T0 + 100, true);
    expect(seen).toEqual([true, false, false, false, false, false]);
  });
  it('keys held or let go while the game was frozen do not come back', () => {
    const g = fixture(), held = [];
    send('keydown', T0 + 5); g.loop(T0 + 100, true);
    const token = g.hold(); g.loop(T0 + 200, true); send('keyup', T0 + 250); g.release(token); g.last = T0 + 300;
    g.update = () => held.push(input.held('jump'));
    send('keydown', T0 + 390); g.loop(T0 + 400, true);
    expect(held).toEqual([false, false, false, false, false, true]);
  });
});
