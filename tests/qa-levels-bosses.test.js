// QA fixes B-02, B-03, B-05 and C-06: Queen crown bounce, her respawn floor, her wake pillar, and
// what boss fights leave behind.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assets } from '../src/art/assets.js';
import { audio } from '../src/audio/audio.js';
import { Stage } from '../src/world/stage.js';
import { Boss, Projectiles } from '../src/bosses/common.js';
import { QueenArena } from '../src/bosses/queenArena.js';
import { PumpQueen } from '../src/bosses/pumpQueen.js';
import { QueenPill } from '../src/bosses/queenHelpers.js';
import { TitanBlock } from '../src/bosses/titanArena.js';
import { Player, TUNING } from '../src/player/player.js';
import { input } from '../src/core/input.js';

const noop = () => {};
let models;
beforeEach(() => {
  models = Assets.models;
  Assets.models = new Map();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({
    createRadialGradient: () => ({ addColorStop: noop }), createLinearGradient: () => ({ addColorStop: noop }), measureText: () => ({ width: 100 }),
  }, { get: (o, k) => (k === 'then' ? undefined : (o[k] ?? noop)) }));
  const texture = new THREE.Texture();
  vi.spyOn(Assets, 'tex').mockReturnValue(texture);
  vi.spyOn(Assets, 'tiled').mockReturnValue(texture);
  vi.spyOn(audio, 'play').mockImplementation(noop);
  vi.spyOn(input, 'held').mockReturnValue(false);
});
afterEach(() => { Assets.models = models; vi.restoreAllMocks(); });

function fixture() {
  const player = { pos: new THREE.Vector3(0, 0, 11.7), vel: new THREE.Vector3(), body: { h: 1.3, grounded: true }, mode: 'normal',
    dead: false, frozen: false, hurt: vi.fn(), die: vi.fn(), bounce: Player.prototype.bounce };
  const any = () => new Proxy({ sparks: { spawn: noop } }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) });
  const game = { player, fx: any(), ui: any(), camera: any(),
    session: { busy: false, nextSeq: () => 1, onBreak: noop, onEnemyDefeated: noop, onBossPhase: noop, onBossDefeated: noop } };
  const stage = new Stage(game, 'boss5');
  game.stage = stage;
  game.session.projectiles = new Projectiles(game, stage);
  return { player, game, stage };
}
function queenFixture() {
  const f = fixture();
  f.arena = f.stage.add(new QueenArena(f.stage));
  f.stage.queenArena = f.arena;
  f.queen = f.stage.add(new PumpQueen(f.stage, 0, 3, 0));
  return f;
}

describe('B-02: a Queen crown hit always bounces Nobu', () => {
  it.each([['falling', -6], ['at the top', 0], ['rising', 4]])('%s', (_, vy) => {
    const { queen, player } = queenFixture();
    queen.active = true; queen.vulnerable = true;
    player.pos.copy(queen.crownPosition()); player.vel.y = vy; player.canDouble = false;
    const hp = queen.hp;
    queen.onBite(player); queen.onBite(player); queen.onStomp(player); // the same bite's later frames
    expect(queen.hp).toBe(hp - 1);
    expect(player.vel.y).toBeCloseTo(TUNING.STOMP_BOUNCE * 1.05);
    expect(player.canDouble).toBe(true);
    expect(player.hurt).not.toHaveBeenCalled();
  });
  it('does not slow a faster rise', () => {
    const { queen, player } = queenFixture();
    queen.vulnerable = true; player.pos.copy(queen.crownPosition()); player.vel.y = 30;
    queen.onBite(player);
    expect(player.vel.y).toBe(30);
  });
  it('leaves the other bosses as they were: no bounce on the way up', () => {
    const { stage, player } = fixture();
    const boss = new Boss(stage, 0, 0, 0, { key: 'bird' });
    boss.vulnerable = true; player.vel.y = 4;
    boss.damage(player);
    expect(player.vel.y).toBe(4);
  });
});

describe('B-03: the Queen ring holds under a respawn', () => {
  const tileUnder = (arena, p) => arena.ring.tiles.find((t) => Math.abs(p.x - (t.solid.min.x + t.solid.max.x) / 2) <= 1.31 && Math.abs(p.z - (t.solid.min.z + t.solid.max.z) / 2) <= 1.32);
  const stand = (f, secs) => {
    for (let t = 0; t < secs; t += 1 / 60) {
      const tile = tileUnder(f.arena, f.player.pos);
      f.player.body.ground = tile.solid; f.player.body.grounded = true;
      f.arena.ring.update(1 / 60);
      if (!tile.solid.enabled) return t;
    }
    return Infinity;
  };
  it.each([3, 4])('stage %i, on repeated deaths too', (phase) => {
    const f = queenFixture();
    for (let death = 0; death < 3; death++) {
      f.arena.onRespawn(); f.arena.ring.onRespawn();
      f.queen.resetToPhase(phase);
      f.player.pos.set(0, 0, 11.7);
      expect(stand(f, 5)).toBe(Infinity);
      f.player.pos.x = 1.5; // once he moves off, the stage rule is back
      expect(stand(f, 1)).toBeLessThan(0.6);
    }
  });
  it('a stage reached in play has no such pause', () => {
    const f = queenFixture();
    f.arena.setPhase(3);
    expect(stand(f, 1)).toBeLessThan(0.6);
  });
});

describe('C-06: her wake never follows a crashing pillar into the pit', () => {
  it('picks a standing pillar and keeps her at or above the floor', () => {
    const { arena, queen, player } = queenFixture();
    queen.resetToPhase(4);
    arena.beginCrash(player, 0.1);
    for (let i = 0; i < 60; i++) arena.update(1 / 60);
    queen.lastGreen = arena.crash.pillars[0];
    queen.beginAttack('wake');
    expect(arena.crash.pillars).not.toContain(queen.wakeCandle);
    expect(queen.wakeCandle.inner).toBe(true);
    queen.wakeCandle.pos.y = -6;
    queen.stateT = 0.1; queen.ai(1 / 60);
    expect(queen.pos.y).toBe(0);
  });
});

describe('B-05: fights leave nothing behind', () => {
  const geometriesOf = (root) => { const out = new Set(); root.traverse((o) => o.geometry && out.add(o.geometry)); return out; };
  it('frees the geometry a projectile made for itself and keeps the shared shapes', () => {
    const { game, stage } = fixture();
    const proj = new Projectiles(game, stage), at = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(0, 0, 1);
    const shots = () => [proj.eggBomb(at, dir), proj.falling(1, 1, { kind: 'leg' }), proj.falling(1, 1), proj.scratch(at, dir), proj.cableArc(at, 5, 0, 1), proj.wakeRing(0, 0), proj.cone(at, dir)];
    const first = new Set(shots().flatMap((s) => [...geometriesOf(s.mesh)])), freed = new Set();
    for (const g of first) g.addEventListener('dispose', () => freed.add(g));
    proj.clear();
    const second = new Set(shots().flatMap((s) => [...geometriesOf(s.mesh)]));
    for (const g of first) expect(freed.has(g), g.type).toBe(!second.has(g)); // reused = shared = kept
    expect(freed.size).toBe(7);
    expect(proj.list.every((s) => !s.blink || [...first].includes(s.blink.geometry))).toBe(true);
  });
  it('takes dead summons out of the update list, the scene and the collision world', () => {
    const { arena, queen, stage } = queenFixture();
    const count = () => [stage.entities.length, stage.scene.children.length, stage.world.all.length, stage.world.moving.length];
    stage.update(1 / 60, null);
    const before = count();
    for (let i = 0; i < 5; i++) {
      queen.beginAttack('mint'); queen.beginAttack('airdrop');
      queen.onResetPhase();
      stage.update(1 / 60, null);
    }
    expect(count()).toEqual(before);
    expect(arena.pillars.every((p) => stage.world.moving.includes(p.solid))).toBe(true);
  });
  it('a Queen pill frees itself once and is forgotten by the stage', () => {
    const { arena, queen, stage } = queenFixture();
    const n = stage.entities.length;
    queen.minions = [];
    const pill = new QueenPill(stage, arena.pillars[12], queen);
    const freed = vi.fn(); pill.tag.material.addEventListener('dispose', freed);
    pill.reset();
    stage.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(stage.entities.length).toBe(n);
  });
  it('a removed block no longer collides', () => {
    const { stage } = fixture();
    const block = stage.add(new TitanBlock(stage, 0, 0, 2, 2, 2));
    const freed = vi.fn(); block.mesh.geometry.addEventListener('dispose', freed);
    stage.remove(block);
    expect(freed).toHaveBeenCalledTimes(1);
    expect(stage.world.moving).not.toContain(block.solid);
    expect(stage.world.query(-1, 0, -1, 1, 1, 1)).toEqual([]);
  });
});
