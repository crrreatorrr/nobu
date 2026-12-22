// QA fixes C-01, C-04, R-14 and L-02: where a lost round or a God Mode rescue puts Nobu back.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: { has: () => false, model: () => null, animate: () => null, aspect: () => 1, tex: () => new THREE.Texture(), tiled: () => new THREE.Texture(), url: () => '' } }));
import { Player } from '../src/player/player.js';
import { moveBody } from '../src/world/physics.js';
import { Stage } from '../src/world/stage.js';
import { Track, turtle } from '../src/world/track.js';
import { TicketSystem } from '../src/entities/tickets.js';
import { RisingHazard } from '../src/entities/environment.js';
import { PillBot } from '../src/entities/enemies.js';
import { buildLevel1Layout2 } from '../src/levels/level1.js';
import { buildLevel2Extended } from '../src/levels/level2Extended.js';
import { ConedDog } from '../src/entities/dogs.js';
import { SECTION_TEXT } from '../src/story/script.js';
import { input } from '../src/core/input.js';
import { audio } from '../src/audio/audio.js';
import { save } from '../src/core/save.js';

const noop = () => {}, any = () => new Proxy({}, { get: (o, k) => (k === 'then' ? undefined : (o[k] ?? noop)) });
beforeEach(() => {
  save.load();
  const gradient = { addColorStop: noop };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({ measureText: () => ({ width: 100 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => o[k] || noop, set: (o, k, v) => ((o[k] = v), true) }));
  vi.spyOn(Stage.prototype, 'decor').mockImplementation(noop);
  vi.spyOn(audio, 'play').mockImplementation(noop);
  vi.spyOn(input, 'pressed').mockReturnValue(false);
  vi.spyOn(input, 'held').mockReturnValue(false);
  input.state.x = input.state.y = 0;
});
afterEach(() => { save.data.godMode = false; vi.restoreAllMocks(); });

function world(theme) {
  const game = { player: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), body: { s: 0, u: 0 }, abilities: {} }, ui: any(), fx: any(), camera: any() };
  game.session = { level: 1, phase: 'level', deaths: 0, runSeed: 42, nextSeq: () => 1, onBreak: noop, addTickets: noop, cp: { seq: 0, pos: new THREE.Vector3() }, coconutSeq: 0, coconutSpawned: 0, collectedCoconuts: new Set() };
  const stage = new Stage(game, theme);
  game.stage = game.session.stage = stage;
  game.tickets = game.session.tickets = new TicketSystem(game, stage);
  return { game, stage };
}
const level1 = () => { const w = world(1); buildLevel1Layout2(w.game, w.stage, w.game.tickets, { layout: 2, labels: { ...SECTION_TEXT, waterfallHollow: 'Waterfall Hollow', coconutRun: 'Coconut Run', sunkenTemple: 'Sunken Temple', burrow: 'Burrow', gateApproach: 'Gate Approach' }, corrections: true }); return w; };
const level2 = () => { const w = world(2); w.built = buildLevel2Extended(w.game, w.stage, w.game.tickets); w.game.session.chase = w.built.chase; return w; };
/** Lets a body fall from `pos` and stand for `secs`, walking at `along` m/s on the track; returns where it is. */
function settle(stage, pos, secs, along = 0) {
  const body = { pos: pos.clone(), vel: new THREE.Vector3(), hw: 0.36, hd: 0.36, h: 1.3, grounded: false };
  for (let t = 0; t < secs; t += 1 / 60) {
    const f = stage.track.tangent(stage.track.project(body.pos.x, body.pos.z).s);
    body.vel.x = f.x * along; body.vel.z = f.z * along; body.vel.y -= 30 / 60;
    moveBody(stage.world, body, 1 / 60);
  }
  return body;
}

test('C-01: both ends of the Waterfall Hollow round are firm ground, not a sinking pad', () => {
  const { stage } = level1(), { lost, kept } = stage.l1Hollow;
  for (const pos of [lost, kept]) {
    const body = settle(stage, pos, 5);
    expect(body.grounded).toBe(true);
    expect(body.ground.kind === 'track' || (body.ground.kind === 'static' && !body.ground.ref)).toBe(true);
    expect(body.pos.distanceTo(pos)).toBeLessThan(0.3);
  }
});

test('C-04: the Pet Flap round ends out of every Pill Bot\'s reach, with the chase the usual 13 m behind', () => {
  const { stage, game } = level2(), { detour } = stage.canyonFlap;
  const begin = vi.spyOn(game.session.chase, 'begin');
  for (const keep of [false, true]) {
    const B = { R: detour.round };
    detour.onRoundLeave(keep, B);
    const at = B.R.back, s = stage.track.project(at.x, at.z).s;
    for (const e of stage.entities) if (e instanceof PillBot && Math.abs(e.pos.y - at.y) < 3) expect(e.pos.distanceTo(at)).toBeGreaterThan(6);
    expect(begin.mock.lastCall[0]).toBeCloseTo(s - 13, 1);
    // five idle seconds after the return (0.3 s of them before he has control) are safe from the cat
    const chase = game.session.chase;
    game.player.body.s = s; game.player.pos.copy(at);
    const die = game.player.die = vi.fn();
    for (let t = 0; t < 5.3; t += 1 / 60) chase.update(1 / 60);
    expect(die).not.toHaveBeenCalled();
    expect(chase.s).toBeGreaterThan(s - 13); // but it is coming
    const body = settle(stage, at, 1);
    expect(body.grounded).toBe(true);
    expect(body.pos.distanceTo(at)).toBeLessThan(0.3);
  }
});

test('R-14: the River Den start has floor on every side, and a wall behind it', () => {
  const { stage } = level2(), { detour } = stage.canyonRiver, start = detour.round.start;
  stage.game.session.bonusRound = { tray: detour };
  const floor = start.y - 0.05;
  for (const [secs, along] of [[3, 0], [3, -8], [0.6, 8]]) {
    const body = settle(stage, start, secs, along);
    expect([along, body.grounded]).toEqual([along, true]);
    expect(body.pos.y).toBeCloseTo(floor, 1);
  }
  const pug = stage.entities.find((e) => e instanceof ConedDog && e.dogId === '2:pug-b');
  expect(Math.abs(pug.pos.y - start.y)).toBeLessThan(1);
});

describe('L-02: God Mode under a rising flood', () => {
  function flooded({ god = true } = {}) {
    const track = new Track(turtle([0, 0, 0], [[150, 0, 0]]));
    track.ground(-5, 60); track.ground(60, 90, { dy: -3 }); track.ground(90, 150);
    const { game, stage } = world(1);
    stage.track = track; stage.world.track = track;
    const p = Object.create(Player.prototype);
    Object.assign(p, { game, pos: new THREE.Vector3(), vel: new THREE.Vector3(), root: new THREE.Group(), model: {}, wings: {}, halo: {}, deathCone: { visible: false, position: new THREE.Vector3() }, stars: {}, _animate: noop, _updateShadow: noop, _paintGear: noop, _breathSounds: noop });
    p.body = { pos: p.pos, vel: p.vel, h: 1.3, hw: 0.3, hd: 0.3 };
    Object.assign(game, { loadout: { effects: {}, cosmeticSlots: () => ({}) }, onPlayerDeath: vi.fn(), player: p });
    game.camera = new Proxy({ cam: new THREE.PerspectiveCamera() }, { get: (o, k) => o[k] ?? noop });
    const water = stage.add(new RisingHazard(stage, track, 60, 90, { y0: -3.4, y1: 0.2, rate: 0.35 }));
    save.data.godMode = god; p.reset();
    p.spawnAt(track.toWorld(50));
    const run = (secs) => { for (let t = 0; t < secs; t += 1 / 60) { stage.update(1 / 60, p); p.update(1 / 60, stage, { right: { x: 1, z: 0 }, forward: { x: 0, z: -1 } }); } };
    run(0.3);
    const enter = () => { p.pos.copy(track.toWorld(75, 0, -2.9)); run(0.5); };
    return { p, track, water, run, enter, game };
  }
  it('takes him back above the liquid and lets it start again', () => {
    const f = flooded();
    f.enter();
    expect(f.water.state).toBe('rising');
    f.run(8);
    for (let i = 0; i < 2; i++) {
      expect(f.p.pos.y).toBeGreaterThan(-0.1);
      expect(f.p.body.s).toBeLessThan(60);
      expect([f.water.state, f.water.y]).toEqual(['armed', -3.4]); // he can try again
      f.enter(); f.run(8);
    }
    expect(f.game.onPlayerDeath).not.toHaveBeenCalled();
  });
  it('lets the liquid start again when it is already high and his footing is back before it', () => {
    const f = flooded();
    f.p.pos.copy(f.track.toWorld(59)); f.run(0.2);
    f.water.start(); f.water.y = 0.2;
    f.p.pos.copy(f.track.toWorld(75, 0, -1)); f.p.body.s = 75; f.water.update(1 / 60);
    expect(f.p.pos.distanceTo(f.track.toWorld(59))).toBeLessThan(0.8);
    expect([f.water.state, f.water.y]).toEqual(['armed', -3.4]);
  });
  it('leaves the liquid alone while his footing in it is still dry', () => {
    const f = flooded();
    f.water.start(); f.water.y = -1;
    f.p.lastSafe.copy(f.track.toWorld(80, 0, 2));
    f.p.pos.copy(f.track.toWorld(75, 0, -2)); f.p.body.s = 75; f.water.update(1 / 60);
    expect(f.p.pos.distanceTo(f.track.toWorld(80, 0, 2))).toBeLessThan(0.8);
    expect(f.water.state).toBe('rising');
  });
  it('keeps the usual rescue while the last footing is dry', () => {
    const f = flooded();
    f.p.pos.copy(f.track.toWorld(20)); f.run(0.2);
    f.p.pos.y = -5; f.p.die('fall');
    expect(f.p.pos.distanceTo(f.track.toWorld(20))).toBeLessThan(0.8);
  });
  it('still kills without God Mode', () => {
    const f = flooded({ god: false });
    f.enter(); f.run(8);
    expect(f.p.mode).toBe('dead');
    expect(f.water.state).toBe('rising');
  });
});
