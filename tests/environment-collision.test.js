import { expect, it } from 'vitest';
import { World, moveBody, rideGround } from '../src/world/physics.js';
import { fencePost, palm, pipe, rock, scratchPost, vat } from '../src/world/decor.js';

function body(x = 0, y = 0, z = 0) {
  return { pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, hw: 0.2, hd: 0.2, h: 0.85 };
}

for (const axis of ['x', 'z']) for (const sign of [-1, 1]) {
  it(`stops a fast body at the first thin face on ${axis} going ${sign}`, () => {
    const w = new World(), b = body();
    for (const v of [8, 2, 4]) {
      w.addBox(axis === 'x' ? v * sign : 0, 0, axis === 'z' ? v * sign : 0,
        axis === 'x' ? 0.04 : 2, 3, axis === 'z' ? 0.04 : 2);
    }
    b.vel[axis] = sign * 200;
    moveBody(w, b, 0.05);
    expect(b.pos[axis] * sign).toBeCloseTo(1.779, 5);
    expect(b.wallHit).toBe(true);
  });
}

it('sweeps falls and jumps onto the nearest floor or ceiling independently of insertion order', () => {
  const w = new World();
  for (const y of [5, 1, 3]) w.addBox(0, y, 0, 3, 0.04, 3);
  const falling = body(0, 8, 0); falling.vel.y = -200;
  moveBody(w, falling, 0.05);
  expect(falling.pos.y).toBeCloseTo(5.04);
  expect(falling.grounded).toBe(true);
  const rising = body(); rising.vel.y = 150;
  moveBody(w, rising, 0.05);
  expect(rising.pos.y).toBeCloseTo(0.149);
});

it('sweeps conveyor travel and sideways platform carry against a solid wall', () => {
  const w = new World(), b = body();
  const floor = w.addBox(0, -1, 0, 5, 1, 5, { conveyor: { x: 150, z: 0 } });
  w.addBox(2, 0, 0, 0.1, 4, 2);
  b.grounded = true; b.ground = floor;
  moveBody(w, b, 0.05);
  expect(b.pos.x).toBeCloseTo(1.749);
  const platform = w.addBox(0, -1, 0, 20, 1, 2, { kind: 'moving' });
  platform.setCenter(8, -1, 0, 20, 1, 2);
  const rider = body(); rider.grounded = true; rider.ground = platform;
  rideGround(rider, w);
  expect(rider.pos.x).toBeCloseTo(1.749);
});

it('permits travel through a doorway and over a low step while blocking the lintel', () => {
  const w = new World();
  for (const x of [-1, 1]) w.addBox(x, 0, 0, 0.5, 3, 0.18);
  w.addBox(0, 1.7, 0, 2, 0.5, 0.18);
  w.addBox(0, 0, 0, 1.5, 0.15, 0.2);
  const walking = body(0, 0, -1); walking.grounded = true; walking.vel.z = 30;
  moveBody(w, walking, 0.05);
  expect(walking.pos.z).toBeCloseTo(0.5);
  const jumping = body(0, 1.2, -1); jumping.vel.z = 30;
  moveBody(w, jumping, 0.05);
  expect(jumping.pos.z).toBeLessThan(0);
});

it.each([[fencePost], [palm], [pipe], [rock], [scratchPost], [vat]])('blocks a rendered scenery core and leaves a route around it', (build) => {
  const stage = { world: new World(), decor() {}, emitter() {} };
  build(stage, 0, 0, 0, 2);
  const b = body(-5, 0.25, 0); b.vel.x = 200;
  moveBody(stage.world, b, 0.05);
  expect(b.pos.x).toBeLessThan(0);
  const around = body(-5, 0.25, 3); around.vel.x = 200;
  moveBody(stage.world, around, 0.05);
  expect(around.pos.x).toBe(5);
});

it('sweeps elevator carry into an overhead beam', () => {
  const w = new World(), b = body(0, 1, 0);
  b.ground = w.addBox(0, 0, 0, 2, 1, 2, { kind: 'moving' });
  b.grounded = true;
  w.addBox(0, 2.8, 0, 3, 0.1, 3);
  b.ground.setCenter(0, 5, 0, 2, 1, 2);
  rideGround(b, w);
  expect(b.pos.y + b.h).toBeCloseTo(2.799, 5);
});

it('detects a small column on a fast diagonal path', () => {
  const w = new World(), b = body(-3, 0, -3);
  w.addBox(0, 0, 0, 0.2, 2, 0.2);
  b.vel.x = 120; b.vel.z = 120;
  moveBody(w, b, 0.05);
  expect(b.wallHit).toBe(true);
  expect(b.pos.x < 2.9 || b.pos.z < 2.9).toBe(true);
});

it('checks a lintel again after stepping up partway through a sweep', () => {
  const w = new World();
  w.addBox(4, 0.95, 0, 0.1, 2, 2);
  function run() {
    const b = body(); b.grounded = true; b.vel.x = 180;
    moveBody(w, b, 0.04);
    return b;
  }
  expect(run().pos.x).toBeCloseTo(7.2);
  w.addBox(2, 0, 0, 1, 0.3, 2);
  const b = run();
  expect(b.pos.y).toBeCloseTo(0.3);
  expect(b.pos.x).toBeCloseTo(3.749, 4);
});
