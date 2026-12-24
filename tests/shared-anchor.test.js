// The Marina Anchor (src/player/marinaAnchor.js) in the real level 6: one fall off the raft per level run
// does not end the ride. It counts as a death, and it is off wherever a time, a medal or a board is at stake.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: { glb: null, has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }), tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '' } }));
vi.mock('../src/audio/audio.js', () => ({ audio: new Proxy({ musicTime: () => null }, { get: (o, k) => o[k] ?? (() => {}) }) }));
import { RushSession } from '../src/game/rushSession.js';
import { boneContext } from '../src/game/bones.js';
import { perfectRun } from '../src/game/mastery.js';
import { LEVELS } from '../src/levels/registry.js';
import { L6_RAFT_SPANS } from '../src/levels/data/rapids.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { ItemsHub, enterHub } from './itemsHub.js';
import { closeLevels, freshStart, openLevels, realLevel, tick } from './realLevel.js';

beforeEach(openLevels);
afterEach(closeLevels);
const [[LIP1, LAND1], [LIP2, LAND2]] = L6_RAFT_SPANS[2].falls;

function level(modes, items = { row: { raft: 'marina_anchor' } }) {
  freshStart();
  enterHub(new ItemsHub(items));
  const s = realLevel(6, modes);
  // Only the water is on trial here, not the barrels that roll between the two waterfalls.
  for (const e of s.stage.entities) if (e.constructor.name === 'CoconutRoller') e.dead = true;
  return s;
}
const ride = (s, at) => { const { track } = s.stage; s.game.player.spawnAt(track.toWorld(at, 0, -0.9), track.yaw(at)); };
/** Rides on until `until(p)`. `slow`: too slow to clear a waterfall, as after a bump. */
async function go(s, until, { slow = false, dt = 1 / 60, secs = 12 } = {}) {
  const p = s.game.player;
  for (let t = 0; t < secs; t += dt) {
    input.state = { x: Math.max(-1, Math.min(1, -(p.body.u ?? 0))), y: 0 };
    if (slow && p.ride?.raftSpan) p.ride.speedK = 0.3;
    await tick(s, dt);
    if (until(p)) return true;
  }
  return false;
}
const over = (p) => p.dead;
/** Falls at the first waterfall. True when the Anchor caught him. */
async function fall(s, options) {
  ride(s, LIP1 - 6);
  const deaths = s.deaths;
  expect(await go(s, () => s.deaths > deaths || s.game.player.dead, { slow: true, ...options })).toBe(true);
  return !s.game.player.dead;
}

describe('in a story level', () => {
  it('saves one fall: back on the water before the drop, no life lost, one death counted', async () => {
    const s = level(), p = s.game.player;
    expect(p.speedTrail).toBeTruthy();
    expect(await fall(s)).toBe(true);
    expect(p.body.s).toBeLessThanOrEqual(LIP1 - 10 + 1e-6);
    expect(p.body.s).toBeGreaterThan(L6_RAFT_SPANS[2].d0);
    expect([s.deaths, !!s.dying, !!s.godUsed, save.data.lives]).toEqual([1, false, false, 5]);
    expect(s.game.ui.banner).toHaveBeenCalledWith('SAVED!', expect.any(String), expect.any(Number));
    // Its picture is on the raft only as long as it can still save him.
    expect(p.ride.meshKind).toBe('raft');
    await tick(s); expect(p.ride.mesh.userData.anchor.visible).toBe(false);
  }, 60000);

  it.each([['120 fps', 1 / 120], ['60 fps', 1 / 60], ['30 fps', 1 / 30]])('from where it puts him both waterfalls can be cleared at %s', async (_, dt) => {
    const s = level();
    expect(await fall(s, { dt })).toBe(true);
    expect(await go(s, (p) => p.dead || (p.body.s > LAND2 + 1 && p.body.grounded), { dt })).toBe(true);
    expect([s.game.player.dead, s.deaths]).toEqual([false, 1]);
  }, 60000);

  it('puts him before the second waterfall when he fell there', async () => {
    const s = level(), p = s.game.player;
    ride(s, LIP2 - 6);
    expect(await go(s, () => s.deaths > 0, { slow: true })).toBe(true);
    expect(p.dead).toBe(false);
    expect(p.body.s).toBeGreaterThanOrEqual(LAND1);
    expect(p.body.s).toBeLessThanOrEqual(LIP2 - 10 + 1e-6);
    expect(await go(s, () => p.dead || (p.body.s > LAND2 + 1 && p.body.grounded))).toBe(true);
    expect(p.dead).toBe(false);
  }, 60000);

  it('works once a run, and again in the next one', async () => {
    const s = level();
    expect(await fall(s)).toBe(true);
    expect(await fall(s)).toBe(false);
    await go(s, (p) => !p.dead); // back at the checkpoint, in the same run
    expect(save.data.lives).toBe(4);
    expect(await fall(s)).toBe(false);
    expect(s.deaths).toBe(3);
    const next = realLevel(6);
    expect(await fall(next)).toBe(true);
  }, 60000);

  it('is a death for Good Boy and Perfect, and the run is not an assisted one', async () => {
    const s = level(), full = { breakables: 10, broken: 10, dogs: 7, dogsTotal: 7 };
    expect(await fall(s)).toBe(true);
    s.reachBossGate();
    expect([s.deathsAtGate, s.stats.deathsAtGate, s.godUsed]).toEqual([1, 1, false]);
    expect(perfectRun({ ...full, deathsAtGate: 0 }, boneContext(s), LEVELS[6])).toBe(true);
    expect(perfectRun({ ...full, deathsAtGate: s.stats.deathsAtGate }, boneContext(s), LEVELS[6])).toBe(false);
    expect(LEVELS[6].bones?.goodBoy?.(s.stats) ?? false).toBe(false);
  }, 60000);

  it('saves no fall on foot', async () => {
    const s = level(), p = s.game.player;
    p.setRide(null); p.pos.y = -30;
    await tick(s);
    expect([p.dead, s.anchorUsed]).toEqual([true, undefined]);
  }, 60000);
});

describe('is not used', () => {
  it.each([['a time trial', { trial: true }], ['Smog Remix', { remix: true }], ['a Ranked visit', { ranked: true }]])('in %s', async (_, modes) => {
    const s = level(modes);
    expect(await fall(s)).toBe(false);
    expect([s.anchorUsed, s.game.player.ride?.mesh?.userData.anchor.visible ?? false]).toEqual([undefined, false]);
  }, 60000);

  it('in Boss Rush and Box Gauntlets', async () => {
    const rush = level(); rush.rush = new RushSession(rush.game).rush;
    expect(rush.rush).toBe(true);
    expect(await fall(rush)).toBe(false);
    const box = level(); box.def = { ...box.def, gauntlet: true };
    expect(await fall(box)).toBe(false);
  }, 60000);

  it('when it is not worn: nothing on the raft, or the stripes', async () => {
    for (const row of [{}, { raft: 'racer_racing_stripes' }]) expect(await fall(level({}, { row }))).toBe(false);
  }, 60000);

  it('under God Mode, which has its own rescue: that run is assisted, and the Anchor is still there', async () => {
    const s = level();
    save.data.godMode = true;
    ride(s, LIP1 - 6);
    expect(await go(s, over, { slow: true, secs: 4 })).toBe(false);
    expect([s.anchorUsed, s.deaths, s.godUsed]).toEqual([undefined, 0, true]);
  }, 60000);
});
