// B-04: standing still is punished in every boss stage, with a warning, and never where the attack asks for it.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assets } from '../src/art/assets.js';
import { audio } from '../src/audio/audio.js';
import { Stage } from '../src/world/stage.js';
import { Boss, Projectiles } from '../src/bosses/common.js';
import { IDLE_DROP } from '../src/bosses/idleDrop.js';
import { EvilCone } from '../src/bosses/evilCone.js';
import { PumpQueen } from '../src/bosses/pumpQueen.js';

const noop = () => {};
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({
    createRadialGradient: () => ({ addColorStop: noop }), createLinearGradient: () => ({ addColorStop: noop }), measureText: () => ({ width: 100 }),
  }, { get: (o, k) => (k === 'then' ? undefined : (o[k] ?? noop)) }));
  vi.spyOn(Assets, 'tex').mockReturnValue(new THREE.Texture());
  vi.spyOn(Assets, 'tiled').mockReturnValue(new THREE.Texture());
  vi.spyOn(audio, 'play').mockImplementation(noop);
});
afterEach(() => vi.restoreAllMocks());

function fight(key = 'titan', phase = 1) {
  const player = { pos: new THREE.Vector3(5, 0, 5), vel: new THREE.Vector3(), body: { h: 1.3, grounded: true, ground: null },
    mode: 'normal', dead: false, frozen: false, invulnT: 0, hurt: vi.fn(() => true) };
  const any = () => new Proxy({ sparks: { spawn: noop } }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) });
  const game = { player, fx: any(), ui: any(), camera: any(), session: {} };
  const stage = new Stage(game, 'boss5');
  game.stage = stage;
  stage.world.addBox(0, -1, 0, 40, 1, 40);
  const shots = game.session.projectiles = new Projectiles(game, stage);
  const boss = new Boss(stage, 0, 0, 0, { name: 'X', portrait: '', key });
  boss.phase = phase; boss.active = true; boss.chargeTimes = [0, 1e9, 1e9, 1e9, 1e9];
  const run = (sec) => { for (let i = 0; i < Math.round(sec * 60); i++) { boss.update(1 / 60); shots.update(1 / 60); } };
  return { player, boss, shots, run, drops: () => shots.list.filter((p) => p.kind === 'drop' && !p.landed) };
}

describe('standing still in a boss fight', () => {
  it.each([['bird', 3], ['cat', 3], ['cone', 3], ['titan', 3], ['queen', 4]])('is hit in every stage of %s', (key, stages) => {
    for (let phase = 1; phase <= stages; phase++) {
      const f = fight(key, phase);
      f.run(IDLE_DROP.first - 0.1);
      expect(f.drops()).toHaveLength(0);
      f.run(0.3);
      expect(f.drops()).toHaveLength(1);
      expect(f.player.hurt).not.toHaveBeenCalled(); // the marker comes first
      f.run(IDLE_DROP.delay);
      expect(f.player.hurt).toHaveBeenCalled();
    }
  });
  it('misses a player who steps off the marker, and starts the count again', () => {
    const f = fight();
    f.run(IDLE_DROP.first + 0.1);
    f.player.pos.x += 2;
    f.run(IDLE_DROP.first - 0.2);
    expect(f.player.hurt).not.toHaveBeenCalled();
    expect(f.drops()).toHaveLength(0);
  });
  it('keeps coming while he stays', () => {
    const f = fight(), falling = vi.spyOn(f.shots, 'falling');
    f.run(IDLE_DROP.first + 2 * IDLE_DROP.next + 0.2);
    expect(falling).toHaveBeenCalledTimes(3);
  });
  it.each([
    ['the boss is open', (f) => { f.boss.vulnerable = true; }], ['an ultimate runs', (f) => { f.boss.ulting = true; }],
    ['Nobu is trapped', (f) => { f.player.mode = 'trapped'; }], ['Nobu is frozen', (f) => { f.player.frozen = true; }],
    ['Nobu blinks after a hit', (f) => { f.player.invulnT = 1; }], ['the fight has not begun', (f) => { f.boss.active = false; }],
  ])('waits while %s', (_, set) => {
    const f = fight(); set(f);
    f.run(IDLE_DROP.first * 2);
    expect(f.drops()).toHaveLength(0);
  });
  it('starts again after a death', () => {
    const f = fight();
    f.run(IDLE_DROP.first - 0.2);
    f.boss.resetToPhase(1);
    f.run(1);
    expect(f.drops()).toHaveLength(0);
  });
  it('rides a moving floor, so it still hits on a candle that rises', () => {
    const f = fight('queen'), deck = f.boss.stage.world.addBox(5, 0, 5, 2.6, 1, 2.6, { kind: 'moving' });
    f.player.body.ground = deck; f.player.pos.y = deck.max.y;
    f.run(IDLE_DROP.first + 0.1);
    const [drop] = f.drops();
    for (let i = 0; i < 80; i++) { deck.max.y += 0.03; f.player.pos.y = deck.max.y; f.shots.update(1 / 60); }
    expect(drop.marker.position.y).toBeGreaterThan(2);
    expect(f.player.hurt).toHaveBeenCalled();
  });
  it('leaves the spots alone that an attack tells him to hold', () => {
    const safe = (cls, self) => Object.getOwnPropertyDescriptor(cls.prototype, 'holdingSpotIsRight').get.call(self);
    for (const k of ['crash', 'liquidation', 'ultimate']) expect(safe(PumpQueen, { arena: { [k]: {} } })).toBe(true);
    expect(safe(PumpQueen, { ulting: false, arena: {} })).toBe(false);
    expect(safe(EvilCone, { arena: { smog: {} } })).toBe(true);
    expect(safe(EvilCone, { ulting: false, arena: {} })).toBe(false);
  });
});
