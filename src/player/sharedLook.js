// The looks Nobu wears from the hub's other games (src/hub/sharedItems.js): the Speed Trail behind him,
// and what hangs on the raft. They only look. They read where he is and change nothing: no body, timing,
// camera or sound, no shared effects pool, and no Math.random() once a level is being built, so a run
// with them is tick for tick the run without them (tests/shared-same-run.test.js).
import * as THREE from 'three';
import { dressRaft } from '../entities/raftMesh.js';
import { RACING_STRIPES, SPEED_TRAIL, sharedItems } from '../hub/sharedItems.js';
import { anchorReady } from './marinaAnchor.js';

const POINTS = 18, STEP = 0.24, LIFE = 0.5; // sections of the ribbon, metres between two, seconds one stays
const WIDTH = 0.42, HEIGHT = 0.2, ALPHA = 0.85;
const JUMP = 3;            // further than this in one tick is a respawn or a warp, not a step
const HEAD = new THREE.Color(0xffffff), MID = new THREE.Color(0x58e6ff), TAIL = new THREE.Color(0x5a6bff);
const color = new THREE.Color();
// Before every other see-through thing: shots, warnings and the trial ghost are drawn over it. The river is
// such a thing too, so behind a raft it comes after the water, and still before warnings (2 and up).
const UNDER = -1, ON_WATER = 1;

/** One flat, soft-edged ribbon through the places Nobu has just been. One mesh, one draw call, for the whole visit. */
export class SpeedTrail {
  constructor() {
    this.xyz = new Float32Array((POINTS + 1) * 3);
    this.age = new Float32Array(POINTS + 1);
    this.n = 0;
    this.last = new THREE.Vector3(NaN, 0, 0);
    const sections = POINTS + 1;
    this.position = new THREE.BufferAttribute(new Float32Array(sections * 9), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(sections * 12), 4).setUsage(THREE.DynamicDrawUsage);
    const index = [];
    for (let i = 0; i < POINTS; i++) for (const side of [0, 1]) {
      const a = i * 3 + side, b = a + 3;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('color', this.color);
    geometry.setIndex(index);
    geometry.userData.shared = true; // it visits every stage: Stage.dispose() must leave it alone
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.name = 'SpeedTrail';
    this.mesh.userData.noShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = UNDER;
    this.mesh.visible = false;
  }

  clear() {
    this.n = 0;
    this.last.x = NaN;
    this.mesh.visible = false;
  }

  update(player, dt) {
    const at = player.pos, { last, xyz, age } = this;
    const moved = last.distanceTo(at);
    if (!(moved < JUMP)) { this.n = 0; last.copy(at); }
    for (let i = 0; i < this.n; i++) age[i] += dt;
    while (this.n && age[this.n - 1] > LIFE) this.n--;
    if (last.distanceTo(at) >= STEP) {
      // Newest first. The newest section itself follows Nobu: see _write.
      this.n = Math.min(this.n + 1, POINTS);
      xyz.copyWithin(3, 0, (this.n - 1) * 3);
      age.copyWithin(1, 0, this.n - 1);
      xyz[0] = last.x; xyz[1] = last.y; xyz[2] = last.z; age[0] = 0;
      last.copy(at);
    }
    this.mesh.visible = this.n > 1; // steady while Nobu blinks after a hit
    this.mesh.renderOrder = player.ride?.meshKind === 'raft' ? ON_WATER : UNDER;
    if (this.mesh.visible) this._write(at, player.ride ? 0.95 : 0.28);
  }

  // `gap`: the first stretch behind him stays clear, for his tail or for the raft he sits in.
  _write(at, gap) {
    const { xyz, age, n } = this, p = this.position.array, c = this.color.array;
    let x = at.x, y = at.y, z = at.z, sx = 0, sz = 0, path = 0;
    for (let i = 0; i <= n; i++) {
      const j = (i - 1) * 3;
      const qx = i ? xyz[j] : x, qy = i ? xyz[j + 1] : y, qz = i ? xyz[j + 2] : z;
      const nx = i < n ? xyz[i * 3] : qx, nz = i < n ? xyz[i * 3 + 2] : qz;
      const dx = (i ? x : qx) - nx, dz = (i ? z : qz) - nz, len = Math.hypot(dx, dz);
      if (len > 1e-4) { sx = dz / len; sz = -dx / len; }
      path += Math.hypot(qx - x, qy - y, qz - z);
      x = qx; y = qy; z = qz;
      const k = i ? Math.min(1, age[i - 1] / LIFE) : 0, w = WIDTH * (1 - 0.55 * k);
      if (k < 0.35) color.lerpColors(HEAD, MID, k / 0.35); else color.lerpColors(MID, TAIL, (k - 0.35) / 0.65);
      const alpha = ALPHA * (1 - k) * Math.min(1, Math.max(0, (path - gap) / 0.3));
      for (let e = 0; e < 3; e++) {
        const v = (i * 3 + e) * 3, q = (i * 3 + e) * 4, side = (e - 1) * w;
        p[v] = x + sx * side; p[v + 1] = y + HEIGHT; p[v + 2] = z + sz * side;
        c[q] = color.r; c[q + 1] = color.g; c[q + 2] = color.b; c[q + 3] = e === 1 ? alpha : 0;
      }
    }
    this.mesh.geometry.setDrawRange(0, n * 12);
    this.position.needsUpdate = this.color.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** Once a tick, and once when Nobu enters a stage. The trail is made on the first call, worn or not. */
export function updateSharedLook(player, session, dt = 0) {
  const trail = player.speedTrail ||= new SpeedTrail(), scene = player.root?.parent;
  if (scene && trail.mesh.parent !== scene) { scene.add(trail.mesh); trail.clear(); }
  if (!player.dead && sharedItems.shows('trail', SPEED_TRAIL)) trail.update(player, dt);
  else if (trail.n || trail.mesh.visible) trail.clear();

  const stripes = sharedItems.shows('raft', RACING_STRIPES), anchor = anchorReady(session);
  if (player.ride?.meshKind === 'raft') dressRaft(player.ride.mesh, stripes, anchor);
  const parked = session?.stage?.raftController?.boats;
  if (parked) for (const boat of parked) {
    dressRaft(boat.moored, stripes, anchor);
    dressRaft(boat.beached, stripes, anchor);
  }
}

/** The level is left: the trail must not hold on to its scene. */
export function clearSharedLook(player) {
  player?.speedTrail?.clear();
  player?.speedTrail?.mesh.removeFromParent();
}
