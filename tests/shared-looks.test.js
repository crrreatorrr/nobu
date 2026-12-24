// What Nobu and his raft wear from the hub's other games (src/player/sharedLook.js, src/entities/raftMesh.js).
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: { glb: null, has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }), tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '' } }));
vi.mock('../src/audio/audio.js', () => ({ audio: new Proxy({ musicTime: () => null }, { get: (o, k) => o[k] ?? (() => {}) }) }));
import { raftBasketMesh } from '../src/entities/raftMesh.js';
import { SpeedTrail } from '../src/player/sharedLook.js';
import { sharedItems } from '../src/hub/sharedItems.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { ItemsHub, enterHub } from './itemsHub.js';
import { closeLevels, freshStart, openLevels, realLevel, tick } from './realLevel.js';

beforeEach(openLevels);
afterEach(closeLevels);
const enter = (row, level = 6, modes) => { freshStart(); enterHub(new ItemsHub({ row })); return realLevel(level, modes); };
const trailOf = (s) => s.game.player.speedTrail.mesh;
const walk = async (s, n = 60) => { input.state = { x: 0, y: 1 }; for (let i = 0; i < n; i++) await tick(s); };
const onRaft = async (s) => { const { track } = s.stage; s.game.player.spawnAt(track.toWorld(170, 2.5, -0.9), track.yaw(170)); await tick(s); await tick(s); expect(s.game.player.ride?.meshKind).toBe('raft'); return s.game.player.ride.mesh.userData; };

describe('the Speed Trail', () => {
  it('runs behind Nobu, where he has just been, and fades when he stands', async () => {
    const s = enter({ trail: 'hpos_speed_trail' }), p = s.game.player, mesh = trailOf(s);
    expect([mesh.visible, mesh.parent]).toEqual([false, s.stage.scene]);
    await walk(s);
    expect(mesh.visible).toBe(true);
    const at = mesh.geometry.attributes.position, back = s.stage.track.tangent(p.body.s), sections = mesh.geometry.drawRange.count / 12;
    expect(sections).toBeGreaterThan(5);
    for (let i = 1; i <= sections; i++) expect((at.getX(i * 3 + 1) - p.pos.x) * back.x + (at.getZ(i * 3 + 1) - p.pos.z) * back.z).toBeLessThan(0.05);
    input.state = { x: 0, y: 0 }; for (let i = 0; i < 90; i++) await tick(s);
    expect(mesh.visible).toBe(false);
  }, 60000);

  it('is not there when it is not worn, and comes and goes with the Items page', async () => {
    const s = enter({}, 1);
    await walk(s, 20); expect(trailOf(s).visible).toBe(false);
    await sharedItems.load(); await sharedItems.wear('trail', 'hpos_speed_trail');
    await walk(s, 20); expect(trailOf(s).visible).toBe(true);
    await sharedItems.wear('trail', null); await tick(s);
    expect(trailOf(s).visible).toBe(false);
  }, 60000);

  it('does not stretch over a respawn, and is gone while he is dead', async () => {
    const s = enter({ trail: 'hpos_speed_trail' }), p = s.game.player;
    await walk(s);
    const { track } = s.stage; p.spawnAt(track.toWorld(130, 0, 0.1), track.yaw(130)); await tick(s);
    expect(trailOf(s).visible).toBe(false);
    await walk(s); expect(trailOf(s).visible).toBe(true);
    p.die('angel'); await tick(s);
    expect(trailOf(s).visible).toBe(false);
  }, 60000);

  it('hides nothing: under every other see-through thing, no shadow, nothing written to the depth buffer', () => {
    const { mesh } = new SpeedTrail();
    expect([mesh.material.depthWrite, mesh.material.depthTest, mesh.renderOrder < 0, mesh.castShadow]).toEqual([false, true, true, false]);
    expect(mesh.geometry.index.count / 3).toBeLessThanOrEqual(72);
  });

  it('is drawn over the river behind the raft, and still under every warning', async () => {
    const s = enter({ trail: 'hpos_speed_trail' });
    await onRaft(s); for (let i = 0; i < 30; i++) await tick(s);
    expect([trailOf(s).visible, trailOf(s).renderOrder]).toEqual([true, 1]);
    s.game.player.setRide(null); await tick(s);
    expect(trailOf(s).renderOrder).toBe(-1);
  }, 60000);

  it('is one mesh for the whole visit: a new level takes it over, and a left one lets it go', async () => {
    const s = enter({ trail: 'hpos_speed_trail' }), p = s.game.player, mesh = trailOf(s), gone = vi.fn();
    mesh.geometry.addEventListener('dispose', gone); mesh.material.addEventListener('dispose', gone);
    const first = s.stage.scene;
    s._newStage(1); s.tickets.finalize(); s._attachActors(s.info);
    expect([trailOf(s) === mesh, mesh.parent === s.stage.scene, s.stage.scene === first]).toEqual([true, true, false]);
    await walk(s, 5);
    s.dispose();
    expect([mesh.parent, mesh.visible, gone.mock.calls.length, p.speedTrail.mesh === mesh]).toEqual([null, false, 0, true]);
  }, 60000);

  it('makes nothing new from tick to tick', async () => {
    const s = enter({ trail: 'hpos_speed_trail' }), p = s.game.player, g = trailOf(s).geometry, arrays = () => [g, g.index.array, g.attributes.position.array, g.attributes.color.array, p.speedTrail.xyz, p.speedTrail.age];
    const before = arrays(); await walk(s, 120);
    arrays().forEach((a, i) => expect(a).toBe(before[i]));
  }, 60000);

  it('takes the place of the trails won in the Box Gauntlets', async () => {
    const s = enter({ trail: 'hpos_speed_trail' }), dots = () => s.game.player.gauntletLook.trails.filter((m) => m.visible).length;
    save.data.gauntlets = { g3: { allBoxes: true, flawless: true } };
    await walk(s); expect(s.game.player.gauntletLook.trails).toHaveLength(8); expect(dots()).toBe(0);
    await sharedItems.load(); await sharedItems.wear('trail', null);
    await walk(s, 5); expect(dots()).toBe(8);
  }, 60000);
});

describe('the raft', () => {
  it.each([['nothing', {}, false, false], ['Racing Stripes', { raft: 'racer_racing_stripes' }, true, false], ['the Marina Anchor', { raft: 'marina_anchor' }, false, true]])(
    'with %s: the one he rides and the ones that wait on the bank', async (_, row, stripes, anchor) => {
      const s = enter(row), at = await onRaft(s);
      expect([at.stripes.visible, at.anchor.visible]).toEqual([stripes, anchor]);
      expect(s.stage.raftController.boats.length).toBe(4);
      for (const { moored, beached } of s.stage.raftController.boats) for (const boat of [moored, beached]) expect([boat.userData.stripes.visible, boat.userData.anchor.visible]).toEqual([stripes, anchor]);
    }, 60000);

  it('keeps the stripes in a time trial, a look, and shows no Anchor there, a perk', async () => {
    expect((await onRaft(enter({ raft: 'racer_racing_stripes' }, 6, { trial: true }))).stripes.visible).toBe(true);
    expect((await onRaft(enter({ raft: 'marina_anchor' }, 6, { trial: true }))).anchor.visible).toBe(false);
  }, 60000);

  it('is the same size and shape for the game: both are two more meshes inside it, hidden until worn', () => {
    const raft = raftBasketMesh(), { stripes, anchor } = raft.userData;
    expect([stripes.visible, anchor.visible, stripes.parent, anchor.parent]).toEqual([false, false, raft, raft]);
    const size = (o) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
    raft.remove(stripes, anchor); const bare = size(raft); raft.add(stripes, anchor); const dressed = size(raft);
    for (const axis of ['x', 'y', 'z']) expect(dressed[axis] - bare[axis]).toBeLessThan(0.25);
    expect((stripes.geometry.index.count + anchor.geometry.index.count) / 3).toBeLessThan(800);
  });
});
