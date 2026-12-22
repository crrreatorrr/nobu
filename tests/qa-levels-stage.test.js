// QA fixes C-02, C-05, R-11, E-13 and B-06: things that must leave the stage, or come back to it.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Assets } from '../src/art/assets.js';
import { audio } from '../src/audio/audio.js';
import { Stage } from '../src/world/stage.js';
import { Solid, World } from '../src/world/physics.js';
import { Entity } from '../src/entities/entity.js';
import { Breakable } from '../src/entities/entity.js';
import { Cat, Rug } from '../src/entities/breakables.js';
import { MysteryBackpack } from '../src/entities/mysteryBackpack.js';
import { BarkRock, GoodBoyRoute } from '../src/entities/secrets.js';
import { textTexture } from '../src/entities/fx.js';
import * as rng from '../src/game/rng.js';

const noop = () => {};
let ctx, models, seq;
beforeEach(() => {
  models = Assets.models; Assets.models = new Map(); seq = 1;
  ctx = new Proxy({ createRadialGradient: () => ({ addColorStop: noop }), createLinearGradient: () => ({ addColorStop: noop }), measureText: () => ({ width: 100 }), fonts: [] },
    { get: (o, k) => (k === 'then' ? undefined : (o[k] ?? noop)), set: (o, k, v) => { if (k === 'font') o.fonts.push(v); o[k] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  const texture = new THREE.Texture();
  vi.spyOn(Assets, 'tex').mockReturnValue(texture);
  vi.spyOn(Assets, 'tiled').mockReturnValue(texture);
  vi.spyOn(audio, 'play').mockImplementation(noop);
});
afterEach(() => { Assets.models = models; vi.restoreAllMocks(); });

function fixture() {
  const any = () => new Proxy({}, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) });
  const game = { fx: any(), ui: any(), camera: any(), tickets: { spawnFlying: vi.fn() },
    player: { pos: new THREE.Vector3(0, 0, 50), vel: new THREE.Vector3(), body: { grounded: false }, root: new THREE.Group(), hurt: noop },
    session: { level: 1, runSeed: 1, nextSeq: () => ++seq, onBreak: noop, addLife: vi.fn(), cp: { seq: 1 } } };
  const stage = new Stage(game, 1);
  game.stage = game.session.stage = stage;
  return { game, stage };
}
// The part of Session.respawn() that touches the stage.
function respawn(stage) {
  const cp = stage.game.session.cp;
  for (const e of stage.entities) {
    if (e instanceof Breakable && e.broken && e.brokenSeq > cp.seq) e.restore();
    e.onRespawn?.();
  }
}
function skinned() {
  const bone = new THREE.Bone(), geometry = new THREE.BoxGeometry(), n = geometry.attributes.position.count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(0.25), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bone); mesh.bind(new THREE.Skeleton([bone])); mesh.skeleton.computeBoneTexture();
  return mesh;
}

describe('C-02: a Mystery Backpack takes its old contents back', () => {
  it.each(['cat', 'sphere', 'tramp'])('%s: gone from the scene, the entity list and the world after every death', (kind) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { stage } = fixture();
    // a slot whose seeded roll gives this kind
    let slot = 0; while (slot < 500 && rng.rollMystery(1, 1, slot) !== kind) slot++;
    expect(slot).toBeLessThan(500);
    const pack = stage.add(new MysteryBackpack(stage, 0, 0, 0, { slot, tramp: true }));
    const count = () => [stage.entities.length, stage.scene.children.length, stage.world.all.length];
    const before = count();
    for (let i = 0; i < 4; i++) {
      pack.onBite?.(stage.game.player) ?? pack.break();
      if (!pack.broken) pack.break();
      expect(stage.entities.length).toBe(before[0] + 1);
      const content = pack.spawned[0];
      respawn(stage);
      expect(count()).toEqual(before);
      expect(content.obj.parent).toBe(null);
      expect(pack.broken).toBe(false);
    }
  });
});

describe('Stage.remove', () => {
  it('during update() neither skips nor repeats another entity', () => {
    const { stage } = fixture(), seen = [];
    const make = (name, act) => { const e = stage.add(new Entity(stage, 0, 0, 0)); e.alwaysActive = true; e.update = () => { seen.push(name); act?.(); }; return e; };
    const a = make('a');
    const b = make('b', () => { stage.remove(a); stage.remove(b); });
    make('c'); make('d');
    stage.update(0.01, null);
    expect(seen).toEqual(['a', 'b', 'c', 'd']);
    expect(stage.entities.length).toBe(2);
  });
  it('World.remove forgets static and moving solids', () => {
    const w = new World(), s = w.add(new Solid({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 20 })), m = w.addBox(0, 0, 0, 1, 1, 1, { kind: 'moving' });
    w.remove(s); w.remove(m);
    expect([w.all.length, w.moving.length, [...w.buckets.values()].flat().length]).toEqual([0, 0, 0]);
  });
  it('keeps shared geometry and cached label textures', () => {
    const { stage } = fixture();
    const cat = stage.add(new Cat(stage, 0, 0, 0)), other = stage.add(new Cat(stage, 5, 0, 0));
    const freed = vi.fn();
    other.obj.traverse((o) => o.geometry?.addEventListener('dispose', freed));
    textTexture('3').addEventListener('dispose', freed);
    stage.remove(cat);
    expect(freed).not.toHaveBeenCalled();
  });
});

it('C-05: a rug comes back at the angle it was authored with', () => {
  const { stage } = fixture();
  const rug = stage.add(new Rug(stage, 0, 0, 0, { rot: -2.77 }));
  for (let i = 0; i < 2; i++) {
    rug.pull(false);
    for (let t = 0; t < 1.4; t += 0.05) rug.update(0.05);
    respawn(stage);
    expect(rug.holder.rotation.y).toBeCloseTo(-2.77, 6);
    expect(rug.broken).toBe(false);
  }
});

describe('R-11: secrets won after the checkpoint can be won again', () => {
  it('a Bark Rock comes back with one prize, and stays cracked once a checkpoint kept it', () => {
    const { stage, game } = fixture();
    const rock = stage.add(new BarkRock(stage, 0, 0, 0)), n = stage.entities.length;
    for (let i = 0; i < 3; i++) {
      rock.onBark();
      expect([rock.dead, rock.solid.enabled, stage.entities.length]).toEqual([true, false, n + 1]);
      respawn(stage);
      expect([rock.dead, rock.obj.visible, rock.solid.enabled, stage.entities.length]).toEqual([false, true, true, n]);
    }
    rock.onBark();
    game.session.cp.seq = seq;
    respawn(stage);
    expect([rock.dead, stage.entities.length]).toEqual([true, n + 1]);
    expect(game.tickets.spawnFlying).toHaveBeenCalledTimes(4);
  });
  it('the Good Boy jackpot pays again only if it was rolled back', () => {
    const { stage, game } = fixture();
    const route = stage.add(new GoodBoyRoute(stage, [{ x: 0, y: 0, z: 0, w: 2, d: 2 }], { oneUp: false }));
    route.reveal();
    game.player.body = { grounded: true, ground: route.plats[0].solid };
    const pay = () => { for (let i = 0; i < 30; i++) route.update(0.05); return game.tickets.spawnFlying.mock.calls.length; };
    expect(pay()).toBe(1);
    respawn(stage);
    expect(pay()).toBe(2);
    game.session.cp.seq = seq;
    respawn(stage);
    expect(pay()).toBe(2);
  });
});

it('E-13: the bone sign shrinks to fit when the fallback font is too wide', () => {
  const { stage } = fixture();
  const plats = [{ x: 0, y: 0, z: 0, w: 2, d: 2 }];
  const px = () => parseFloat(ctx.fonts.at(-1));
  ctx.measureText = () => ({ width: 200 });
  new GoodBoyRoute(stage, plats, { color: 'red' });
  expect(px()).toBe(48);
  ctx.measureText = () => ({ width: 400 });
  new GoodBoyRoute(stage, plats, { color: 'green' });
  expect(px() / 48 * 400).toBeLessThanOrEqual(320 - 60 * 0.12);
});

describe('B-06: bone textures go with the stage', () => {
  it('frees its own skeletons and keeps those of Nobu and the mask', () => {
    const { stage, game } = fixture();
    const dog = skinned(), nobu = skinned(), mask = skinned();
    stage.scene.add(dog);
    game.player.root.add(nobu); stage.scene.add(game.player.root);
    game.mask = { root: new THREE.Group() }; game.mask.root.add(mask); stage.scene.add(game.mask.root);
    const freed = [];
    for (const [name, m] of Object.entries({ dog, nobu, mask })) m.skeleton.boneTexture.addEventListener('dispose', () => freed.push(name));
    stage.dispose();
    expect(freed).toEqual(['dog']);
  });
});
