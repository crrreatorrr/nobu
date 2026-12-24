// The time trial ghost: this device's fastest run of the trial, or a chosen rival's, replayed as a translucent Nobu.
// It is only a picture. It is never a stage entity, reads the player and the clock and changes neither,
// makes no sound or particles, and draws no random numbers while the trial runs. Session calls it
// through Session._ghost(), which switches it off for the run if it throws.
import * as THREE from 'three';
import { device } from '../core/device.js';
import { angleLerp, clamp, damp } from '../core/util.js';
import { TUNING } from '../config/movement.js';
import { trialVariant, trialVariantInfo } from '../config/trials.js';
import { courseNumber } from '../config/trialLayouts.js';
import { createNobuModel } from '../player/player.js';
import { NobuAnimator } from '../player/nobuAnim.js';
import { MOON_JUMP } from '../player/moonJump.js';
import { GHOST_MAX_CUTS, GHOST_MAX_HOLDS, GHOST_MAX_SAMPLES, GHOST_SLACK_SECS, GHOST_STEP, decodeGhost, ghostDuration, ghosts } from './ghostStore.js';

// A sample's pose byte: a posture in the low bits, flags above it.
const POSTURE = Object.freeze({ normal: 0, slide: 1, flopWind: 2, flopFall: 3, flopLand: 4, hang: 5, raft: 6, crouch: 7 });
const POSTURE_BITS = 15;
export const FLAG = Object.freeze({ grounded: 16, glide: 32, zoom: 64, cut: 128 }); // cut: a death or a warp came just before
// Its event byte: what started since the sample before it (skid: is going on).
const EVENT = Object.freeze({ jump: 1, flip: 2, bite: 4, land: 8, bark: 16, skid: 32 });

// Nobu's fastest move is the 30 m/s belly flop, and the Dust Dash is 20 m/s: anything past 60 m/s is a teleport.
const SNAP_SPEED = 60;
const SAME_TIME = 1e-6; // s; a cut this close to a sample is at it
const SNAP_TICK = 3; // m; never less than this in one frame, so a shove out of a wall is not a teleport
/** Playback catches up at up to this many times normal speed on what was recorded while the clock was held. */
export const CATCH_UP = 4;

// Bright enough to follow over dark grass on a phone, still see-through. At 0.35 and a darker glow it was lost there.
const OPACITY = 0.65;
const TINT = new THREE.Color(0x9fd8ff), GLOW = new THREE.Color(0x2f7fe0);
// Distances (m) over which it fades in, so it never covers the player or fills the lens.
const PLAYER_NONE = 0.7, PLAYER_FULL = 2.2, CAMERA_NONE = 1.5, CAMERA_FULL = 4.5;
const RAFT_LIFT = 0.42; // setPlayerRide's default; no raft changes it
const DRAW_ORDER = 30;  // after every other see-through thing, so its depth cannot hide a pickup or a marker

const fadeIn = (d, none, full) => clamp((d - none) / (full - none), 0, 1);

function posture(p) {
  if (p.hang) return POSTURE.hang;
  if (p.mode === 'slide') return POSTURE.slide;
  if (p.mode === 'flop') return p.flopPhase === 'wind' ? POSTURE.flopWind : p.flopPhase === 'land' ? POSTURE.flopLand : POSTURE.flopFall;
  if (p.ride) return POSTURE.raft;
  return p.moonHold?.time >= MOON_JUMP.tap ? POSTURE.crouch : POSTURE.normal;
}

// ---------- recording ----------
/** Samples the player every GHOST_STEP of running time, into arrays made up front. */
export class GhostRecorder {
  constructor(variant, player) {
    this.variant = variant;
    this.n = 0;
    this.pos = new Float32Array(GHOST_MAX_SAMPLES * 3);
    this.yaw = new Float32Array(GHOST_MAX_SAMPLES);
    this.pose = new Uint8Array(GHOST_MAX_SAMPLES);
    this.events = new Uint8Array(GHOST_MAX_SAMPLES);
    this.holdAt = [];
    this.holdSecs = [];
    this.cuts = [];     // { at, from, to }: a respawn or a warp, between two samples
    this.t = 0;         // running time
    this.clock = 0;
    this.full = false;  // too long to keep
    this.cut = false;   // a teleport no sample has been marked with yet
    this.fresh = 0;     // events no sample has carried yet
    this.life = null;
    this.round = null;
    this.last = new THREE.Vector3().copy(player.pos);
    this._timers(player);
    this._push(player, 1);
  }

  _timers(p) {
    this.jumpT = p.jumpT; this.landT = p.landT; this.barkT = p.barkT ?? 1;
    this.flipT = p.flipT; this.biteT = p.biteT;
  }

  /** `f`: how far between the last frame's place and this one's the sample falls. */
  _push(p, f) {
    if (this.n >= GHOST_MAX_SAMPLES) { this.full = true; return; }
    const i = this.n++, a = this.last, b = p.pos;
    this.pos[i * 3] = a.x + (b.x - a.x) * f;
    this.pos[i * 3 + 1] = a.y + (b.y - a.y) * f;
    this.pos[i * 3 + 2] = a.z + (b.z - a.z) * f;
    this.yaw[i] = p.facing;
    this.pose[i] = posture(p) | (p.body?.grounded ? FLAG.grounded : 0) | (p.gliding ? FLAG.glide : 0)
      | (p.zooming ? FLAG.zoom : 0) | (this.cut ? FLAG.cut : 0);
    this.events[i] = this.fresh | (p.skidT > 0 ? EVENT.skid : 0);
    this.cut = false;
    this.fresh = 0;
  }

  /** One frame of running time. `clock` is the trial clock after it; `life` and `round` change with a death or a bonus round. */
  step(dt, clock, p, life = 0, round = null) {
    if (this.full || !(dt > 0)) return;
    if (clock === this.clock) this._hold(dt);
    this.clock = clock;
    const moved = this.last.distanceTo(p.pos);
    const cut = (this.life !== null && (life !== this.life || round !== this.round)) || moved > Math.max(SNAP_TICK, SNAP_SPEED * dt);
    this.life = life;
    this.round = round;
    if (cut) { // the timers were reset by the respawn: they are not events
      this._cut(dt, p);
      this.cut = true;
      this.fresh = 0;
      this.last.copy(p.pos);
    } else {
      if (p.jumpT < this.jumpT) this.fresh |= EVENT.jump;
      if (p.landT < this.landT) this.fresh |= EVENT.land;
      if (p.barkT < this.barkT) this.fresh |= EVENT.bark;
      if (p.flipT >= 0 && (this.flipT < 0 || p.flipT < this.flipT)) this.fresh |= EVENT.flip;
      if (p.biteT >= 0 && (this.biteT < 0 || p.biteT < this.biteT)) this.fresh |= EVENT.bite;
    }
    this._timers(p);
    const from = this.t;
    this.t += dt;
    while (!this.full && this.n * GHOST_STEP <= this.t + 1e-9) this._push(p, clamp((this.n * GHOST_STEP - from) / dt, 0, 1));
    this.last.copy(p.pos);
  }

  /** He left one place for another within this frame: before its sample, if it has one, which is at the new place. */
  _cut(dt, p) {
    if (this.cuts.length >= GHOST_MAX_CUTS) { this.full = true; return; }
    this.cuts.push({ at: Math.min(this.t + dt / 2, this.n * GHOST_STEP), from: this.last.toArray(), to: p.pos.toArray() });
  }

  _hold(dt) {
    const i = this.holdAt.length - 1;
    if (i >= 0 && this.holdAt[i] === this.clock) this.holdSecs[i] += dt;
    else if (i + 1 >= GHOST_MAX_HOLDS) this.full = true;
    else { this.holdAt.push(this.clock); this.holdSecs.push(dt); }
  }

  /** The finished run, or null when it is too long or does not match its clock. */
  finish(ms, p) {
    while (!this.full && (this.n - 1) * GHOST_STEP < this.t - 1e-9) this._push(p, 1);
    if (this.full || Math.abs(ghostDuration({ ms, holdSecs: this.holdSecs }) - this.t) > GHOST_SLACK_SECS) return null;
    const { variant, n, pos, yaw, pose, events, holdAt, holdSecs, cuts } = this;
    return { variant, ms, n, pos, yaw, pose, events, holdAt, holdSecs, cuts };
  }
}

// ---------- playback ----------
/** Running time of the recording at trial clock `clock`: a hold counts once the clock has moved past it. */
export function runTimeAt(run, clock) {
  let t = clock;
  for (let i = 0; i < run.holdAt.length && run.holdAt[i] < clock; i++) t += run.holdSecs[i];
  return t;
}

/** Follows a run by the live clock. Everything it hands out is reused, so a frame allocates nothing. */
export class GhostPlayback {
  constructor(run) {
    this.run = run;
    this.duration = ghostDuration(run);
    this.pos = new THREE.Vector3();
    this.t = 0;       // running time shown
    this.k = 0;       // nearest sample on this side of a cut: its posture is shown
    this.cut = 0;     // cuts passed
    this.done = false;
    this.yaw = 0;
    this.raft = false;
    this.crouch = false;
    this.hang = false;
    // What NobuAnimator reads. idleTime stays 0, so it never starts an idle of its own.
    this.st = { mode: 'normal', speed: 0, vy: 0, grounded: true, biteT: -1, flipT: -1, landT: 1, landImpact: 0.8, jumpT: 1,
      idleTime: 0, flopPhase: null, flopT: 0, bank: 0, skid: false, ride: false, glide: false, zoom: false, barkT: 1 };
    this._posture(0);
    this._place(0);
  }

  /** Moves on toward the live clock. Returns the seconds of the recording just played. */
  advance(dt, clock) {
    if (this.done) return 0;
    const target = Math.min(this.duration, runTimeAt(this.run, clock));
    const moved = clamp(target - this.t, 0, CATCH_UP * dt);
    this.t += moved;
    this.done = clock * 1000 >= this.run.ms && this.t >= this.duration - 1e-6;
    if (!moved) return 0;
    const st = this.st;
    st.landT += moved; st.jumpT += moved; st.barkT += moved; st.flopT += moved;
    if (st.flipT >= 0 && (st.flipT += moved / 0.42) >= 1) st.flipT = -1;
    if (st.biteT >= 0 && (st.biteT += moved / TUNING.BITE_TIME) >= 1) st.biteT = -1;
    const { cuts, n } = this.run;
    while (this.cut < cuts.length && cuts[this.cut].at <= this.t) this.cut++;
    // The cuts between the two samples around now: the last one passed, and the next to come.
    const i = Math.min(n - 2, Math.floor(this.t / GHOST_STEP)), past = cuts[this.cut - 1], next = cuts[this.cut];
    const after = past?.at > i * GHOST_STEP + SAME_TIME ? past : null, before = next?.at <= (i + 1) * GHOST_STEP + SAME_TIME ? next : null;
    const k = after ? i + 1 : before ? i : Math.min(n - 1, Math.round(this.t / GHOST_STEP));
    while (this.k < k) this._posture(++this.k);
    if (after || before) this._placeByCut(i, after, before);
    else this._place(moved);
    return moved;
  }

  /** Between two samples with a cut in between: on to where it took him from, or on from where it put him. */
  _placeByCut(i, after, before) {
    const { pos, yaw } = this.run, st = this.st;
    const start = after ? after.at : i * GHOST_STEP, end = before ? before.at : (i + 1) * GHOST_STEP;
    const f = end > start ? clamp((this.t - start) / (end - start), 0, 1) : 1;
    for (let axis = 0; axis < 3; axis++) {
      const a = after ? after.to[axis] : pos[i * 3 + axis], b = before ? before.from[axis] : pos[i * 3 + 3 + axis];
      this.pos.setComponent(axis, a + (b - a) * f);
    }
    this.yaw = yaw[after ? i + 1 : i];
    if (after) st.speed = st.vy = 0; // else he goes on as he was
  }

  _posture(k) {
    const st = this.st, flags = this.run.pose[k], p = flags & POSTURE_BITS, events = this.run.events[k];
    if (flags & FLAG.cut) { st.landT = st.jumpT = st.barkT = 1; st.flipT = st.biteT = -1; st.bank = 0; }
    if (events & EVENT.jump) st.jumpT = 0;
    if (events & EVENT.land) st.landT = 0;
    if (events & EVENT.bark) st.barkT = 0;
    if (events & EVENT.flip) st.flipT = 0;
    if (events & EVENT.bite) st.biteT = 0;
    st.skid = !!(events & EVENT.skid);
    const phase = p === POSTURE.flopWind ? 'wind' : p === POSTURE.flopFall ? 'fall' : p === POSTURE.flopLand ? 'land' : null;
    if (phase !== st.flopPhase) { st.flopPhase = phase; st.flopT = 0; }
    st.mode = phase ? 'flop' : p === POSTURE.slide ? 'slide' : 'normal';
    st.grounded = !!(flags & FLAG.grounded);
    st.glide = !!(flags & FLAG.glide);
    st.zoom = !!(flags & FLAG.zoom);
    st.ride = this.raft = p === POSTURE.raft;
    this.crouch = p === POSTURE.crouch;
    this.hang = p === POSTURE.hang;
  }

  _place(moved) {
    const { pos, yaw, n } = this.run, st = this.st;
    const u = clamp(this.t / GHOST_STEP, 0, n - 1), i = Math.min(n - 2, Math.floor(u)), f = u - i, a = i * 3, b = a + 3;
    const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
    const limit = SNAP_SPEED * GHOST_STEP;
    if (dx * dx + dy * dy + dz * dz > limit * limit) {
      const k = f < 0.5 ? a : b; // no move of his: here or there, never on the way
      this.pos.set(pos[k], pos[k + 1], pos[k + 2]);
      this.yaw = yaw[k / 3];
      st.speed = st.vy = 0;
      return;
    }
    this.pos.set(pos[a] + dx * f, pos[a + 1] + dy * f, pos[a + 2] + dz * f);
    this.yaw = angleLerp(yaw[i], yaw[i + 1], f);
    st.speed = this.raft ? 0 : Math.hypot(dx, dz) / GHOST_STEP;
    st.vy = this.hang ? 0 : dy / GHOST_STEP; // on a zipline he hangs, he does not fall
    const turn = angleLerp(0, yaw[i + 1] - yaw[i], 1) / GHOST_STEP;
    st.bank = damp(st.bank, clamp(-turn * 0.05 * Math.min(1, st.speed / TUNING.RUN), -0.32, 0.32), 10, moved);
  }
}

// ---------- looks ----------
// A second Nobu of its own, see-through and cool blue. Each part is drawn twice: first into the depth
// buffer only, then in colour, so just the nearest surface shows and not the limbs and faces behind it.
export class GhostLook {
  constructor(kind) {
    this.anim = new NobuAnimator();
    this.anim.blinkTimer = Infinity; // blinking draws random numbers
    this.model = createNobuModel(kind);
    // The GLB's geometry is the real Nobu's too; all else here was made for this copy.
    this.shared = new Set();
    this.model.model?.traverse((o) => { if (o.geometry) this.shared.add(o.geometry); });
    this.root = new THREE.Group();
    this.root.name = 'trial-ghost';
    this.root.visible = false;
    this.root.add(this.model.root);
    this.raft = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 1.4), new THREE.MeshLambertMaterial({ color: 0x5aa0e0 }));
    this.raft.position.y = 0.28;
    this.raft.visible = false;
    this.root.add(this.raft);
    this.colors = [];             // the materials that fade
    this.materials = new Map();   // each colour material -> its depth-only twin (the same shader, so the same depth)
    this.opacity = -1;
    this.spin = 0;
    const meshes = [];
    this.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    for (const mesh of meshes) this._haunt(mesh);
    this.fade(0);
  }

  _haunt(mesh) {
    const twin = (m) => {
      if (!this.materials.has(m)) {
        m.color?.multiply(TINT);
        m.emissive?.copy(GLOW);
        m.transparent = true;
        m.depthWrite = false;
        m.forceSinglePass = true;
        const depth = m.clone();
        depth.colorWrite = false;
        depth.depthWrite = true;
        this.materials.set(m, depth);
        this.colors.push(m);
      }
      return this.materials.get(m);
    };
    const depths = Array.isArray(mesh.material) ? mesh.material.map(twin) : twin(mesh.material);
    let pass;
    if (mesh.isSkinnedMesh) {
      pass = new THREE.SkinnedMesh(mesh.geometry, depths);
      pass.bind(mesh.skeleton, mesh.bindMatrix);
    } else pass = new THREE.Mesh(mesh.geometry, depths);
    pass.frustumCulled = mesh.frustumCulled;
    pass.renderOrder = DRAW_ORDER;
    mesh.renderOrder = DRAW_ORDER + 1;
    mesh.castShadow = pass.castShadow = false;
    mesh.receiveShadow = pass.receiveShadow = false;
    mesh.add(pass); // a child, so it moves and hides with the part
  }

  /** 0 hides it, 1 is its full (still see-through) strength. */
  fade(k) {
    const opacity = k * OPACITY;
    this.root.visible = opacity > 0.01;
    if (!this.root.visible || Math.abs(opacity - this.opacity) < 0.004) return;
    this.opacity = opacity;
    for (const m of this.colors) m.opacity = opacity;
  }

  place(play) {
    this.root.position.copy(play.pos);
    this.root.rotation.y = play.yaw;
  }

  pose(dt, play) {
    const pose = this.anim.update(dt, play.st), root = this.model.root;
    if (play.crouch) { pose.scaleY *= 0.8; pose.scaleXZ *= 1.1; }
    this.model.apply(pose);
    this.spin = play.st.glide ? this.spin + dt * 16 : 0;
    root.rotation.y = this.spin;
    root.position.y = play.raft ? RAFT_LIFT : 0;
    this.raft.visible = play.raft;
  }

  dispose() {
    this.root.removeFromParent();
    const geometries = new Set(), skeletons = new Set();
    this.root.traverse((o) => {
      if (o.geometry && !this.shared.has(o.geometry)) geometries.add(o.geometry);
      if (o.isSkinnedMesh) skeletons.add(o.skeleton);
    });
    for (const g of geometries) g.dispose();
    for (const s of skeletons) s.dispose();
    for (const [m, depth] of this.materials) { m.dispose(); depth.dispose(); } // not their textures: those are Nobu's
  }
}

// ---------- one trial ----------
/** Chosen rivals, for this visit only: trial variant -> { text, course }. `text` is a run as encodeGhost() writes it,
 *  `course` the course number it was run on. Both come from outside, so they are checked like a stored run. */
export const rivals = new Map();

/** The rival's run, or null when none is chosen, it cannot be read or it ran another course. Never throws. */
function loadRival(variant) {
  const rival = rivals.get(variant);
  return rival?.course === courseNumber(variant) ? decodeGhost(rival.text, variant) : null;
}

export class TrialGhost {
  constructor(session, store = ghosts) {
    this.session = session;
    this.store = store;
    const variant = trialVariant(session.level);
    this.variant = trialVariantInfo(variant) ? variant : null;
    this.rec = null;
    this.play = null;
    this.look = null;
    this.rivalMs = null; // the finish time of the rival shown, if it is one
    this.on = device.get('ghost') !== false;
    this.unwatch = device.onChange((key, value) => { if (key === 'ghost') session._ghost('show', value); });
  }

  /** While the level loads: read the rival or else the best run and build its Nobu, so the shader warm-up includes him.
   *  Once per trial. */
  prepare() {
    if (this.prepared || !this.variant) return;
    this.prepared = true;
    const rival = loadRival(this.variant), run = rival || this.store.load(this.variant);
    if (rival) this.rivalMs = rival.ms;
    if (run) this.play = new GhostPlayback(run);
    if (this.on) this._build();
  }

  /** The clock starts. The run is recorded even with the ghost switched off, so switching it on later shows one. */
  start() {
    if (this.variant) this.rec = new GhostRecorder(this.variant, this.session.game.player);
  }

  /** One frame in which the trial runs: the clock ticked, or a Freeze Pack held it. */
  tick(dt) {
    const s = this.session, clock = s.trialT;
    if (s.godUsed) this.rec = null; // a God Mode run is never kept
    this.rec?.step(dt, clock, s.game.player, s.deaths, s.bonusRound || null);
    if (!this.play) return;
    const moved = this.play.advance(dt, clock);
    if (this.play.done) { this._end(); return; }
    if (this.look && this.on) this._draw(moved);
  }

  /** The Settings row, also in the middle of a trial (from the pause menu). */
  show(on) {
    this.on = !!on;
    if (!this.on) { this.look?.fade(0); return; }
    this._build();
    if (this.look && this.play) this._draw(0, true);
  }

  /** The run is settled: hide the ghost and keep the recording if it is the fastest here. Hands out `run`, this
   *  recording also when it was not the fastest, and `race`, how it went against the rival. Null after God Mode. */
  finish(ms, godUsed) {
    const run = godUsed ? null : this.rec?.finish(ms, this.session.game.player);
    this._end();
    this.rec = null;
    if (run) this.store.save(run);
    return godUsed ? null : { run, race: this._race(ms) };
  }

  /** { winner: 'player', 'rival' or null for the same time, byMs }, or null when no rival was shown. */
  _race(ms) {
    if (this.rivalMs === null || !this.on) return null;
    const ahead = this.rivalMs - ms;
    return { winner: ahead > 0 ? 'player' : ahead < 0 ? 'rival' : null, byMs: Math.abs(ahead) };
  }

  _build() {
    const scene = this.session.stage?.scene;
    if (this.look || !this.play || !scene) return;
    this.look = new GhostLook(this.session.game.player.modelKind);
    this.look.place(this.play);
    this.look.pose(0, this.play);
    scene.add(this.look.root);
  }

  _draw(moved, force = false) {
    const look = this.look, was = look.root.visible;
    look.place(this.play);
    look.fade(this._strength());
    if (look.root.visible && (moved || force || !was)) look.pose(moved, this.play);
  }

  // Faint near the player and the lens, and not drawn at all behind the camera or past the fog.
  _strength() {
    const g = this.session.game, at = this.play.pos, player = g.player.pos, cam = g.camera?.cam;
    const k = fadeIn(at.distanceTo(player), PLAYER_NONE, PLAYER_FULL);
    if (!cam || !k) return k;
    const e = cam.matrixWorld.elements, p = cam.position;
    const dx = at.x - p.x, dy = at.y + 0.8 - p.y, dz = at.z - p.z, d = Math.hypot(dx, dy, dz);
    if (d > (this.session.stage?.scene.fog?.far ?? Infinity) || -(dx * e[8] + dy * e[9] + dz * e[10]) < -2) return 0;
    return k * fadeIn(d, CAMERA_NONE, CAMERA_FULL);
  }

  /** Over for this run: the recording ended, or the player finished. */
  _end() {
    this.play = null;
    this.look?.fade(0);
  }

  dispose() {
    this.unwatch?.();
    this.unwatch = null;
    const look = this.look;
    this.look = this.play = this.rec = null;
    look?.dispose();
  }
}
