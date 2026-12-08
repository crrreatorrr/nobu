// Every walking enemy in every stage starts on ground. Enemy.followGround keeps the old height when
// there is no floor under it, so an enemy placed over a pit hovers there for the whole level.
// The Cone Drone is the one flyer: it hovers by design and is left out.
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: {
  has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }),
  tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '',
} }));
vi.mock('../src/audio/audio.js', () => ({ audio: new Proxy({}, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) }) }));
vi.mock('../src/entities/fx.js', async (original) => {
  const module = await original();
  return { ...module, FX: class {
    constructor() { return new Proxy({ sparks: { spawn: vi.fn() } }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) }); }
  } };
});

const { Player } = await import('../src/player/player.js');
const { GameCamera } = await import('../src/camera/camera.js');
const { Game } = await import('../src/game/game.js');
const { Session } = await import('../src/game/session.js');
const { Enemy, ConeDrone } = await import('../src/entities/enemies.js');
const { LEVELS } = await import('../src/levels/registry.js');
const { save } = await import('../src/core/save.js');
const { resetWorld } = await import('./helpers.js');

const noop = () => {};
const STAGES = Object.keys(LEVELS).filter((id) => !LEVELS[id].meta).map((id) => (/^\d+$/.test(id) ? Number(id) : id));
const MAX_DROP = 1; // metres between an enemy's home and the ground under it

function open(level) {
  const screen = document.createElement('div');
  const game = Object.assign(Object.create(Game.prototype), { state: 'play', _pendingMainUnlocks: [], flyingMasks: [],
    loadout: { effects: {}, cosmeticSlots: () => ({}) }, titleScene: new THREE.Scene(),
    mask: { attach: noop, setLevel: noop, snapTo: noop, update: noop },
    ui: new Proxy({ screen, talking: false, fade: async () => {}, say: async () => {} }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) }) });
  game.player = new Player(game); game.camera = new GameCamera(1.5);
  const s = game.session = new Session(game, level, {});
  const stage = s._newStage(s.def.theme);
  const info = s.def.build(game, stage, s.tickets);
  game.player.setRide(info.ride || null);
  stage.finalize(); s.tickets.finalize();
  return { game, s, stage };
}

it('covers the main, bonus and gauntlet stages', () => {
  expect(STAGES).toEqual(expect.arrayContaining([1, 'ride', 2, 'cave', 3, 4, 6, 5]));
});

describe.each(STAGES)('enemies of stage %s', (level) => {
  let f;
  beforeAll(() => {
    resetWorld();
    const ctx = new Proxy({ measureText: () => ({ width: 50 }), createRadialGradient: () => ({ addColorStop: noop }), createLinearGradient: () => ({ addColorStop: noop }),
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => o[k] ?? noop, set: (o, k, v) => ((o[k] = v), true) });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
    save.load();
    f = open(level);
  });
  afterAll(() => { f?.s.dispose?.(); vi.restoreAllMocks(); });

  it(`each walking enemy has ground within ${MAX_DROP} m under its home`, () => {
    const { stage } = f;
    const walkers = stage.entities.filter((e) => e instanceof Enemy && !(e instanceof ConeDrone));
    const floating = walkers.filter((e) => {
      const h = e.home;
      const gy = stage.world.groundBelow(h.x, h.y + 0.3, h.z, 0.25);
      return !(gy > -Infinity) || h.y - gy > MAX_DROP;
    }).map((e) => {
      const pr = stage.track ? stage.track.project(e.home.x, e.home.z) : { s: NaN, u: NaN };
      return `${e.constructor.name} s=${pr.s.toFixed(1)} u=${pr.u.toFixed(1)} y=${e.home.y.toFixed(2)}`;
    });
    expect(floating).toEqual([]);
  });
});
