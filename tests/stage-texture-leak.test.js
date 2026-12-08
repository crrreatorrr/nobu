// Each stage used to leave its own canvas textures (sign boards, boss gate labels, conveyor belt
// clones) on the GPU: Stage.dispose freed geometry and the sun's shadow map only. Every texture a
// stage creates for itself must be freed with it. Asset textures (mocked here) are shared and stay.
// They are marked by identity, not userData: Texture.clone() copies userData, and a clone of an
// asset (the sky panorama) is the stage's own and must be freed.
import { test, vi, expect } from 'vitest';
import * as THREE from 'three';

const ASSETS = vi.hoisted(() => new WeakSet());
vi.mock('../src/art/assets.js', () => ({ Assets: {
  has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => { const t = new THREE.Texture({ width: 256, height: 256 }); ASSETS.add(t); return t; },
  tiled: () => { const t = new THREE.Texture({ width: 256, height: 256 }); ASSETS.add(t); return t; },
  url: () => '',
} }));

const gradient = { addColorStop() {} };
const ctx = new Proxy({
  measureText: () => ({ width: 100 }),
  createLinearGradient: () => gradient,
  createRadialGradient: () => gradient,
  createImageData: (w,h) => ({ data: new Uint8ClampedArray(w*h*4) }),
  getImageData: (x,y,w,h) => ({ data: new Uint8ClampedArray(w*h*4) }),
}, { get: (obj,k) => k in obj ? obj[k] : () => {}, set: (obj,k,v) => (obj[k]=v,true) });
HTMLCanvasElement.prototype.getContext = () => ctx;
HTMLCanvasElement.prototype.toDataURL = () => '';

const { Stage } = await import('../src/world/stage.js');
const { TicketSystem } = await import('../src/entities/tickets.js');
const { LEVELS } = await import('../src/levels/registry.js');
const PLAYABLE_IDS = Object.values(LEVELS).filter((def) => def.shipped && !def.meta && !def.gauntlet && typeof def.build === 'function').map((def) => String(def.id));
const { save } = await import('../src/core/save.js');
vi.spyOn(Stage.prototype, 'decor').mockImplementation(() => {});



function build(id, arena) {
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.001);
  try {
    save.load();
    const game = {
      player: { pos: new THREE.Vector3(), body: { s: 0, u: 0, h: 1.3 }, abilities: {} },
      ui: { tutorial() {}, banner() {} }, fx: {}, camera: { shake() {} },
      session: { level: id, deaths: 0, runSeed: 42, nextSeq: () => 1, onBreak() {}, addTickets() {} },
    };
    const def = LEVELS[id], stage = new Stage(game, arena ? def.bossTheme : def.theme);
    const tickets = new TicketSystem(game, stage); game.tickets = tickets;
    (arena ? def.arena : def.build)(game, stage, tickets, {}); tickets.finalize();
    return stage;
  } finally { random.mockRestore(); }
}

function textures(stage) {
  const out = new Set();
  stage.scene.traverse((o) => {
    for (const m of [o.material].flat()) if (m) for (const v of Object.values(m)) if (v && v.isTexture && !ASSETS.has(v)) out.add(v);
  });
  return out;
}

const CASES = PLAYABLE_IDS.flatMap((id) => [[id, false], ...(LEVELS[id].arena ? [[id, true]] : [])]);
test.each(CASES)('level %s (arena %s): textures made for the stage are freed with it', (id, arena) => {
  const first = build(id, arena);
  const before = textures(first);
  first.dispose();
  const second = build(id, arena);
  // Only textures this build made: a module cache reused across stages is shared, not leaked.
  const made = [...textures(second)].filter((t) => !before.has(t));
  const freed = new Set();
  for (const t of made) t.addEventListener('dispose', () => freed.add(t));
  second.dispose();
  expect(made.filter((t) => !freed.has(t)).length).toBe(0);
});

// The sky panorama is a clone of the shared asset (MirroredRepeat, repeat 2 x 1), and a stage with a
// skyTransition clones a second one for the shader. Both belong to the stage.
test.each(CASES)('level %s (arena %s): the sky panoramas are freed with the stage', (id, arena) => {
  const stage = build(id, arena);
  const shader = { uniforms: {}, fragmentShader: '#include <map_fragment>' };
  stage.sky.material.onBeforeCompile?.(shader);
  const skies = [stage.sky.material.map, shader.uniforms.uDownstream?.value].filter(Boolean);
  expect(skies.length).toBeGreaterThan(0);
  const freed = new Set();
  for (const t of skies) { expect(ASSETS.has(t)).toBe(false); t.addEventListener('dispose', () => freed.add(t)); }
  stage.dispose();
  expect(skies.filter((t) => !freed.has(t)).length).toBe(0);
});
