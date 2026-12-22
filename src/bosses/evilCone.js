// Final boss: the Evil Cone. Three phases, faster each time, short vulnerability windows.
// Attacks: cone barrages, SPIRAL cone storms, shockwave slams, summoned minions, spinning sweep arms,
// falling cones, EYE LASERS that chase Nobu, the SHAME VORTEX (sucks him toward the cone's mouth),
// "the Cone Grab" (flips over and slams down on Nobu like a cup), phase-3 GHOST CLONES that grab together,
// PUMP.FUN minions launched in every phase (they pump up with each hop, then dump: explode),
// and the rechargeable ultimate SHAME SUPERNOVA (spinning floor-laser spokes + cone rain).
import * as THREE from 'three';
import { Boss, makeMarker, setMarkerRim, dirTo, rotY, attachGlb, Beam, flamePart, glowPart, spikePart, pullToward } from './common.js';
import { styleLane } from './readability.js';
import { arenaImpact, paintBossMaterial, paintSummon } from './arenaArt.js';
import { autoRig, sstep, chain, blendPose } from './autorig.js';
import { Broccoli, PumpPill } from '../entities/enemies.js';
import { toon } from '../player/nobuPrims.js';
import { audio } from '../audio/audio.js';
import { Assets } from '../art/assets.js';
import { releaseObject, summon } from '../world/release.js';
import { damp, rand, clamp } from '../core/util.js';
import { RUG_PATTERNS } from './coneArena.js';
import { CONE_STAGE_POWERS } from '../story/script.js';
import { IDLE_DROP } from './idleDrop.js';

const ARENA_R = 12.5;
// Stage 3 used to reach its first overheat 28 s after a retry, after a Supernova (spiral and a chain
// came before it). It now overheats right after the Smog Tide, ~10 s in; the plan has the same moves.
export const CONE_PLANS = Object.freeze({
  1: ['summon','barrage','chain','shame','spiral','overheat','drops','chain','barrage','overheat'],
  2: ['summon','sweep','lasers','overheat','rugpull','grab','chain','vortex','shame','spiral','shock','overheat'],
  3: ['summon','clones','tide','overheat','spiral','chain','lasers','grab','sweep','rugpull','overheat','drops','chain','barrage','grab','overheat'],
});
export const CONE_CHAINS = Object.freeze({ 1: [['barrage','shock'],['drops','spiral']],
  2: [['barrage','shame'],['shock','rugpull']],
  3: [['vortex','grab','spiral'],['sweep','lasers'],['barrage','shame']] });

// rig layout (model units: 4 tall, facing +z). The cone's axis leans a little toward +x.
const CJ = {
  root: [0.1, 0.9, 0.15], upper: [0.2, 2.3, 0.15],
  armL: [-0.45, 2.3, 0.2], foreL: [-1.0, 2.45, 0.3],
  armR: [0.6, 2.2, 0.4], foreR: [1.1, 1.9, 0.8],
  cape: [0.05, 2.25, -0.35], cape2: [0, 1.4, -0.7],
  shadow: [0, 0.02, 0],
};
const CPARENTS = { root: null, upper: 'root', armL: 'upper', foreL: 'armL', armR: 'upper', foreR: 'armR', cape: 'upper', cape2: 'cape', shadow: 'root' };
function weighCone(x, y, z) {
  if (y < 0.08) return { shadow: 1 }; // the baked-in ground shadow disc (collapsed away)
  const ax = 0.05 + Math.max(0, y - 1) * 0.11, az = 0.15;
  const r = 0.12 + 0.3 * Math.max(0, y - 0.5); // the cone flares toward its rim
  const dx = x - ax, dz = z - az, d = Math.hypot(dx, dz);
  const out = sstep(r + 0.12, r + 0.3, d);
  const back = sstep(-0.1, -0.35, dz);
  const cape = out * back * sstep(2.55, 2.25, y);
  const arm = out * (1 - back) * sstep(0.8, 1.1, y) * sstep(3.35, 3.15, y);
  const w = {};
  if (arm > 0) {
    if (dx < 0) chain(w, [x, y, z], ['armL', 'foreL'], CJ, [-1.2, 3.2, 0.5], arm);
    else chain(w, [x, y, z], ['armR', 'foreR'], CJ, [0.85, 1.0, 0.9], arm);
  }
  if (cape > 0) { const lo = sstep(1.9, 1.2, y); w.cape = cape * (1 - lo); w.cape2 = cape * lo; }
  const body = Math.max(0, 1 - arm - cape);
  const up = sstep(1.3, 2.4, y);
  w.upper = body * up; w.root = body * (1 - up);
  return w;
}

export const CONE_HIT_RING_GRACE = 0.25;
// Stage 3 Clones: the marker stops following Nobu this long before the real cone falls, as Grab's
// does. It followed him until the slam, and the falling body reaches him 0.1 s later.
export const CONE_CLONE_LOCK = 0.35;
export class EvilCone extends Boss {
  constructor(stage, x, y, z) {
    super(stage, x, y, z, { name: 'THE EVIL CONE', portrait: 'portrait_cone', key: 'cone' }); // Old hp 9, phaseHp 3.
    this.buildModel();
    this.setBox(2.6, 2.8, 2.6, -1.4);
    this.home = new THREE.Vector3(0, 3.2, -6);
    this.pos.copy(this.home);
    this.prevPos = this.pos.clone();
    this.marker = makeMarker(1.9);
    this.marker.visible = false;
    stage.scene.add(this.marker);
    this.beams = [new Beam(stage.scene, 0xff2050), new Beam(stage.scene, 0xff2050), new Beam(stage.scene, 0xff40c0), new Beam(stage.scene, 0xff40c0)];
    this.decoys = [];
    this.plan = [];
    this.minions = [];
    this.yaw = 0;
    this.lastPhase = 1;
    this.stageNames = { 2: 'CRACKED', 3: 'SUPERNOVA' };
    this.stagePowers = CONE_STAGE_POWERS;
    this.stageColors = [0, 0, 0xb040ff, 0xff2a6a];
    this.stageGlow = { 2: 0x14042a, 3: 0x2a0414 };
    this.arena = stage.coneArena;
    this.CHAINS = CONE_CHAINS;
    this.shameTip = new THREE.Mesh(new THREE.ConeGeometry(.22,.5,12),new THREE.MeshBasicMaterial({color:0xffffff}));
    this.shameTip.position.set(0,1.8,.7); this.shameTip.visible = false; this.coneBody.add(this.shameTip);
    this._shot = new THREE.Vector3(); this._aim = new THREE.Vector3();
    this._velocity = new THREE.Vector3();
    this._spokeCenter = new THREE.Vector3(); this._spokeRelative = new THREE.Vector3();
    this._spokeStart = new THREE.Vector3(); this._spokeEnd = new THREE.Vector3();
    this.collectMeshes();
    this.setStageLook(1);
  }

  // Stage 2 (CRACKED): a ring of spikes round the rim and glowing eyes.
  // Stage 3 (SUPERNOVA): a crown of flames and three mini cones orbiting it.
  makeStageParts() {
    const B = this.bones;
    const stripes = new THREE.Group();
    const rug = new THREE.MeshBasicMaterial({ map: Assets.tex('rug'), color: 0xbe8ad8, side: THREE.DoubleSide });
    for (const y of [-.4,0,.4]) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.6,.18),rug);
      stripe.position.set(0,y,-1.3); stripes.add(stripe);
    }
    this.coneBody.add(stripes);
    if (!B) return { 2: [stripes] };
    const up = CJ.upper;
    const at = (x, y, z) => new THREE.Vector3(x - up[0], y - up[1], z - up[2]); // model coords -> 'upper' bone space
    const spikeM = new THREE.MeshPhongMaterial({ color: 0x8a5ad0, emissive: 0x2a0a50, shininess: 80 });
    const two = [stripes], three = [];
    const add = (bone, o, list) => { B[bone].add(o); list.push(o); return o; };
    const cx = 0.1, cz = 0.15, rimY = 3.55, R = 1.25;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      add('upper', spikePart(spikeM, at(cx + Math.cos(a) * R, rimY, cz + Math.sin(a) * R), new THREE.Vector3(Math.cos(a), 0.9, Math.sin(a)), 0.13, 0.55), two);
      if (i % 2 === 0) {
        const f = add('upper', flamePart(0xff4a8a, 0.55, 1.2), three);
        f.position.copy(at(cx + Math.cos(a) * (R - 0.15), rimY + 0.05, cz + Math.sin(a) * (R - 0.15)));
      }
    }
    for (const side of [-1, 1]) {
      add('upper', glowPart(0xd060ff, 0.7), two).position.set(0.0755 + side * 0.27, 0.75, 0.82);
      add('upper', glowPart(0xff3060, 0.95), three).position.set(0.0755 + side * 0.27, 0.75, 0.84);
    }
    const orbit = add('root', new THREE.Group(), three);
    orbit.userData.spin = 2.2;
    orbit.position.set(0, 1.2, 0);
    const mini = new THREE.MeshPhongMaterial({ color: 0xff5ad0, emissive: 0x501030, shininess: 80 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.1, 0.55, 14), mini);
      c.position.set(Math.cos(a) * 2.3, Math.sin(i * 2) * 0.3, Math.sin(a) * 2.3);
      c.rotation.set(0.5, 0, -0.4);
      orbit.add(c);
    }
    return { 2: two, 3: three };
  }

  get ground() { return this.home.y - 3.2; }

  buildModel() {
    const plastic = new THREE.MeshPhongMaterial({ color: 0xc8b4ff, emissive: 0x000000, shininess: 90, specular: 0xffffff, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
    paintBossMaterial(plastic, this.stage);
    const purple = toon(0x5a1f9a);
    const red = new THREE.MeshBasicMaterial({ color: 0xff2030 });
    this.rig = new THREE.Group();
    this.obj.add(this.rig);
    this.coneBody = new THREE.Group();
    this.rig.add(this.coneBody);
    // primitive fallback (only shown if the GLB failed to load)
    this.coneBody.add(new THREE.Mesh(new THREE.CylinderGeometry(1.75, 0.55, 2.8, 28, 1, true), plastic));
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), red); e.position.set(sx * 0.45, 0.45, 1.25); this.coneBody.add(e); }
    this.fbArms = [];
    for (const sx of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(sx * 1.25, 0.3, 0); this.rig.add(sh);
      const up = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 8), purple); up.position.set(sx * 0.45, -0.25, 0); up.rotation.z = sx * 1.1; sh.add(up);
      this.fbArms.push(sh);
    }
    // hover glow
    this.glow = new THREE.Mesh(new THREE.CircleGeometry(1.2, 24), new THREE.MeshBasicMaterial({ color: 0xb060ff, transparent: true, opacity: 0.45, depthWrite: false }));
    this.glow.rotation.x = -Math.PI / 2;
    this.obj.add(this.glow);
    // sweep bars (cone chains)
    this.sweep = new THREE.Group();
    this.bars = [];
    for (let b = 0; b < 2; b++) {
      const bar = new THREE.Group();
      for (let i = 0; i < 11; i++) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.8, 10), new THREE.MeshLambertMaterial({ color: i % 2 ? 0xff5ad0 : 0xc8b4ff, emissive: 0x401040 }));
        c.rotation.z = -Math.PI / 2;
        c.position.set(1.4 + i * 1.0, 0, 0);
        bar.add(c);
      }
      // the strip of floor this arm sweeps (it hits within 0.5 m of its line, from 1 m to 12.6 m out)
      const strip = styleLane(new THREE.Mesh(new THREE.PlaneGeometry(1, 11.6).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5ad0, transparent: true, opacity: 0.85, depthWrite: false })));
      strip.position.set(6.8, -0.42, 0);
      bar.add(strip);
      bar.rotation.y = b * Math.PI;
      this.sweep.add(bar);
      this.bars.push(bar);
    }
    this.sweep.visible = false;
    this.stage.scene.add(this.sweep);
    // dizzy stars
    this.stars = new THREE.Group(); this.stars.visible = false;
    for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), new THREE.MeshBasicMaterial({ color: 0xffe14a })); const a = (i / 6) * Math.PI * 2; s.position.set(Math.cos(a) * 1.4, 0, Math.sin(a) * 1.4); this.stars.add(s); }
    this.obj.add(this.stars);
    // Higgsfield 3D body, auto-rigged: claws, flapping cape, bending body. Lives inside coneBody so tipping/flipping still work.
    this.glb = attachGlb(this.coneBody, 'model_evil_cone', 4.0, -2.2, [this.coneBody, ...this.fbArms]);
    if (this.glb) {
      const r = autoRig(this.glb, { height: 4.0, joints: CJ, parents: CPARENTS, weigh: weighCone });
      if (r) {
        this.bones = r.bones;
        this.bones.shadow.scale.setScalar(0.0001);
        paintBossMaterial(r.mesh.material, this.stage);
      }
    }
  }

  idleAnim(dt) {
    this.anim(dt);
    this.pos.y = this.home.y + Math.sin(this.stateT * 1.6) * 0.25;
    this.faceTo(this.player.pos, dt, 3);
  }

  stageAura(dt) {
    super.stageAura(dt);
    if (this.stageLook < 3 || this.defeated) return;
    this.rimTrailT = (this.rimTrailT || 0)-dt;
    if (this.rimTrailT <= 0) {
      this.rimTrailT = .12; const a = rand(0,Math.PI*2);
      this.fx.smokeCard(this.pos.x+Math.cos(a)*1.4,this.pos.y+1.3,this.pos.z+Math.sin(a)*1.4,
        {vx:0,vy:.35,vz:0,size:.5,life:1.4,colors:[0x9d65b7,0x503060],grow:.7,g:0,drag:.98,alpha:.4,fadeAt:.3});
    }
  }

  faceTo(p, dt, k = 6) {
    const yaw = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
    this.yaw = damp(this.yaw, yaw + Math.round((this.yaw - yaw) / (Math.PI * 2)) * Math.PI * 2, k, dt);
    this.rig.rotation.y = this.yaw;
  }

  // Secondary motion: cape flutter, claws flexing, body lean, squash & stretch. `pose` overrides bones.
  anim(dt, pose = null) {
    this.animT = (this.animT || 0) + dt;
    const t = this.animT;
    const v = this._velocity.copy(this.pos).sub(this.prevPos).divideScalar(Math.max(dt, 1e-4));
    this.prevPos.copy(this.pos);
    const fwd = v.x * Math.sin(this.yaw) + v.z * Math.cos(this.yaw);
    const side = v.x * Math.cos(this.yaw) - v.z * Math.sin(this.yaw);
    this.glow.position.y = -this.pos.y + this.ground + 0.05;
    this.glow.material.opacity = 0.25 + Math.sin(t * 5) * 0.1;
    // squash & stretch target (eased)
    const sq = pose?.squash ?? 0;
    const s = this.coneBody.scale;
    s.y = damp(s.y, 1 + sq, 14, dt); s.x = s.z = damp(s.x, 1 - sq * 0.5, 14, dt);
    if (!this.bones) {
      this.fbArms.forEach((a, i) => { a.rotation.x = Math.sin(t * 2 + i) * 0.2; });
      return;
    }
    const lean = clamp(fwd * 0.04, -0.3, 0.3);
    const P = {
      upper: [lean * 0.5 + Math.sin(t * 1.7) * 0.03, Math.sin(t * 1.1) * 0.05, clamp(-side * 0.03, -0.2, 0.2)],
      armL: [Math.sin(t * 2.1) * 0.15, 0, Math.sin(t * 1.6) * 0.1],
      foreL: [Math.sin(t * 3.3) * 0.2, 0, Math.sin(t * 2.4 + 1) * 0.15],
      armR: [Math.sin(t * 2.1 + 1.5) * 0.15, 0, Math.sin(t * 1.4 + 2) * 0.1],
      foreR: [Math.sin(t * 3.1 + 2) * 0.2, 0, 0],
      // the cape trails behind the motion and ripples
      cape: [-0.15 - Math.max(0, fwd) * 0.05 + Math.sin(t * 4) * 0.08, Math.sin(t * 2.3) * 0.1, clamp(side * 0.04, -0.3, 0.3)],
      cape2: [-0.1 + Math.sin(t * 5 - 1) * 0.18, Math.sin(t * 3.1) * 0.12, 0],
    };
    if (pose) for (const [k, val] of Object.entries(pose)) if (Array.isArray(val)) P[k] = val;
    blendPose(this.bones, P, pose?.snap ? 30 : 10, dt);
    this.bones.shadow.rotation.set(0, 0, 0);
  }

  // world position of an eye (side -1 / 1) for the eye lasers
  eyePos(side, out) {
    if (!this.bones) { out.copy(this.pos); out.x += side*.4; out.y += .5; return out; }
    const b = this.bones.upper;
    b.updateWorldMatrix(true, false);
    const ax = 0.05 + 2.05 * 0.11;
    return b.localToWorld(out.set(ax + side * 0.27 - CJ.upper[0], 3.05 - CJ.upper[1], 0.95 - CJ.upper[2]));
  }

  start() { this.active = true; this.beginPhase(); }

  beginPhase() {
    this.arena?.setPhase(this.phase,true);
    // a phase change queues the rage roar (it plays once the phase dialogue is over)
    if (this.pendingRage) { this.pendingRage = false; this.plan = []; this.hideBeams(); this.sweep.visible = false; this.setState('rage'); this.did = false; return; }
    this.plan = [];
    this.sweep.visible = false;
    this.marker.visible = false;
    this.hideBeams();
    this.coneBody.rotation.set(0, 0, 0);
    this.rig.rotation.set(0, this.yaw, 0);
    this.setState('hover');
    this.hoverFor = 1.2;
  }

  nextAction() {
    if (!this.plan.length) this.plan = CONE_PLANS[this.phase].slice();
    if (this.state !== 'ultimate') this.cancelUlt();
    if (this.ultReady) { this.beginAttack('ultimate'); return; }
    const s = this.plan.shift();
    if (s === 'chain') { if (this.startChain(this.pickChain())) return; this.nextAction(); return; }
    this.beginAttack(s);
  }

  beginAttack(s) {
    this.setState(s);
    this.hideBeams();
    this.shameTip.visible = false;
    this.grabT = this._aim.copy(this.player.pos).clone();
    this.shots = 0;
    this.did = false;
    this.slammed = false;
  }

  hideBeams() { for (const b of this.beams) b.hide(); }

  // Smog covers the floor: Nobu has to wait on a pedestal.
  get holdingSpotIsRight() { return this.ulting || !!this.arena?.smog; }
  idleDropShot(x, y, z) { return this.proj.dropCone(x, y, z, IDLE_DROP.delay, IDLE_DROP.size); }

  ai(dt) {
    const p = this.player;
    const sp = this.sp;
    const ground = this.ground;
    this.vulnerable = false;
    this.stars.visible = false;
    this.musicMood = this.arena?.smog ? 'void' : null; // the smog swallows the music (low-pass) while it lasts
    this.minions = this.minions.filter((m) => !m.dead);
    switch (this.state) {
      case 'hover': {
        const a = this.stateT * 0.6;
        const tx = Math.sin(a) * 5, tz = -4 + Math.cos(a) * 2;
        this.pos.x = damp(this.pos.x, tx, 2, dt); this.pos.z = damp(this.pos.z, tz, 2, dt);
        this.pos.y = damp(this.pos.y, this.home.y + Math.sin(this.stateT * 2) * 0.3, 3, dt);
        this.faceTo(p.pos, dt, 5);
        this.anim(dt);
        if (this.stateT > this.hoverFor / sp) this.nextAction();
        break;
      }
      case 'rage': {
        // new phase: spins up, claws high, red shockwave
        this.pos.y = damp(this.pos.y, this.home.y + 1, 4, dt);
        this.faceTo(p.pos, dt, 6);
        this.anim(dt, { armL: [0, 0, -0.9], armR: [0, 0, 1.2], foreL: [-0.4, 0, -0.3], foreR: [-0.4, 0, 0.3], upper: [-0.25, 0, Math.sin(this.stateT * 45) * 0.05], squash: 0.12 });
        if (this.stateT > 0.4 && !this.did) {
          this.did = true;
          this.roar(); this.cue('vo_boss_cone_laugh');
          this.fx.shock(this.pos.x, ground, this.pos.z, { radius: 10, color: 0xff3060, life: 0.6 });
          this.fx.flash(this.pos.x, this.pos.y, this.pos.z, { size: 5, color: 0xff70c0, life: 0.3 });
          this.game.camera.shake(0.7, 0.5);
          this.launchPumps(2);
        }
        if (this.stateT > 1.4) this.toHover(0.4);
        break;
      }
      case 'barrage': {
        this.faceTo(p.pos, dt, 8);
        const charge = this.tele(0.6 / sp);
        const waves = this.phase === 3 ? 2 : 1;
        const k = Math.min(1, this.stateT / charge);
        const recoil = this.shots > 0 && this.stateT < charge + this.shots * 0.55 - 0.35;
        this.anim(dt, recoil
          ? { upper: [-0.3, 0, 0], armL: [0, 0.9, 0.3], armR: [0, -0.9, -0.3], squash: -0.12, snap: true }
          : { upper: [0.2 * k, 0, 0], armL: [0, 0.4 * k, -0.4 * k], armR: [0, -0.4 * k, 0.6 * k], squash: 0.15 * k });
        if (this.stateT > charge + this.shots * 0.55 && this.shots < waves) {
          this.shots++;
          const n = this.phase === 1 ? 5 : this.phase === 2 ? 7 : 9;
          const dir = dirTo(this.pos, p.pos);
          const off = this.shots === 2 ? 0.12 : 0;
          arenaImpact(this.stage, this.pos.x, ground + 1.05, this.pos.z, 2.4, 0xd6c4ff);
          for (let i = 0; i < n; i++) {
            const from = this.pos.clone(); from.y = ground + 1.05;
            this.proj.cone(from, rotY(dir, (i - (n - 1) / 2) * 0.2 + off), 9.5 * sp);
          }
          this.cue('sfx_boss_shoot');
          this.cue('vo_boss_cone_laugh');
        }
        if (this.stateT > charge + waves * 0.55 + (this.chained ? 0 : .5)) this.toHover(0.5);
        break;
      }
      case 'spiral': {
        // spins on the spot spraying cones in rotating spiral arms: weave through the gaps
        this.pos.x = damp(this.pos.x, 0, 2, dt); this.pos.z = damp(this.pos.z, -1, 2, dt);
        this.pos.y = damp(this.pos.y, this.home.y + 0.3, 3, dt);
        const wind = this.tele(0.7), dur = 2.6;
        if (this.stateT < wind) {
          this.faceTo(p.pos, dt, 5);
          this.anim(dt, { armL: [0, 0, -0.5], armR: [0, 0, 0.9], squash: -0.15 * (this.stateT / wind) });
          if (!this.did) { this.did = true; this.cue('sfx_boss_charge'); }
        } else if (this.stateT < wind + dur) {
          this.yaw += dt * 6;
          this.rig.rotation.y = this.yaw;
          this.anim(dt, { armL: [0, 0, 0.6], armR: [0, 0, -0.5], cape: [-1.0, 0, 0], cape2: [-0.6, 0, 0], squash: 0.05 });
          const arms = this.phase === 1 ? 3 : this.phase === 2 ? 4 : 5;
          const every = 0.13 / sp;
          const local = this.stateT - wind;
          if (local > this.shots * every) {
            this.shots++;
            const dirSign = this.phase === 3 && this.shots % 16 > 7 ? -1 : 1;
            this.spinA = (this.spinA || 0) + 0.27 * dirSign;
            for (let i = 0; i < arms; i++) {
              const a = this.spinA + (i / arms) * Math.PI * 2;
              const from = this.pos.clone(); from.y = ground + 1.05;
              this.proj.cone(from, new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), 7 * sp);
            }
            if (this.shots % 3 === 0) this.cue('sfx_boss_shoot');
          }
        } else {
          this.faceTo(p.pos, dt, 5);
          this.anim(dt);
          if (this.stateT > wind + dur + (this.chained ? 0 : .4)) this.toHover(0.5);
        }
        break;
      }
      case 'shock': {
        const slams = this.phase === 3 ? 3 : 1;
        const wind = this.tele(.55 / sp), cycle = wind + .45 / sp;
        const c = (this.stateT % cycle) / cycle;
        const top = ground + 1.45;
        const rising = this.stateT % cycle < wind;
        // each rise is the tell for the rim slam
        if (rising && Math.floor(this.stateT / cycle) < slams && (this.stateT - dt < 1e-9 || Math.floor(this.stateT / cycle) !== Math.floor((this.stateT - dt) / cycle))) this.cue('sfx_boss_cone_rise');
        if (rising) this.pos.y = damp(this.pos.y, top + 3.2, 6, dt);
        else this.pos.y = Math.max(top, this.pos.y - 30 * dt);
        const idx = Math.floor(this.stateT / cycle);
        const landed = this.pos.y <= top + 0.01;
        // The mantle twists on ascent and snaps open when the rim hits.
        const twist = rising ? Math.sin(Math.PI * (this.stateT % cycle) / wind) : 0;
        this.anim(dt, { upper: [rising ? -.16 : .18, .42 * twist, 0], squash: rising ? 0.2 : landed ? -0.3 : 0.1, armL: [0, 0, rising ? -0.8 : 0.6], armR: [0, 0, rising ? 1.1 : -0.4], snap: !rising });
        if (this.stateT % cycle > wind + .05 / sp && landed && this.shots <= idx) {
          this.shots = idx + 1;
          arenaImpact(this.stage, this.pos.x, ground + .85, this.pos.z, 5, 0xddafff);
          this.cue('sfx_boss_cone_rim_slam');
          this.proj.shockwave(this.pos.x, ground, this.pos.z, 7.5 * sp, ARENA_R + 2);
          this.game.camera.shake(0.5, 0.3);
          this.fx.ring(this.pos.x, ground, this.pos.z, { color: 0xd8c8ff, radius: 2.4 });
        }
        if (this.shots >= slams && c > 0.95) this.toHover(0.6);
        break;
      }
      case 'drops': {
        this.faceTo(p.pos, dt, 4);
        const n = this.phase === 1 ? 3 : this.phase === 2 ? 4 : 6;
        const every = 0.6 / sp;
        // conducting the cone rain
        const wave = Math.sin(this.stateT * 10);
        this.anim(dt, { armL: [0, 0, -0.6 - wave * 0.4], armR: [0, 0, 0.9 + wave * 0.4], foreL: [0, 0, -wave * 0.5], foreR: [0, 0, wave * 0.5] });
        if (this.stateT > 0.4 + this.shots * every && this.shots < n) {
          this.shots++;
          const lead = p.vel.clone().multiplyScalar(0.35);
          const tx = clamp(p.pos.x + lead.x, -ARENA_R + 1, ARENA_R - 1), tz = clamp(p.pos.z + lead.z, -ARENA_R + 1, ARENA_R - 1);
          this.proj.dropCone(tx, ground, tz, this.tele(0.9 / sp), 1.4);
          this.cue('sfx_boss_shoot');
        }
        if (this.stateT > 0.4 + n * every + 0.5) this.toHover(0.4);
        break;
      }
      case 'summon': {
        const tell = this.tele(.8), k = Math.min(1, this.stateT / tell);
        this.anim(dt, { armL: [0, 0, -1.0 * k], armR: [0, 0, 1.3 * k], foreL: [0, 0, -0.5 * k], foreR: [0, 0, 0.5 * k], upper: [-0.2 * k, 0, Math.sin(this.stateT * 30) * 0.04 * k] });
        if (this.stateT > tell && !this.did) {
          this.did = true;
          this.cue('vo_boss_cone_laugh');
          // pump.fun launches (more every phase) + a broccoli bodyguard from phase 2
          this.launchPumps(this.phase + 1);
          if (this.phase >= 2) {
            const [x, z] = this.freeSpot(5, 9);
            const m = new Broccoli(this.stage, x, ground, z, { variant: this.phase === 3 ? 'spiky' : 'normal', chase: true, speed: 2.0 + this.phase * 0.3, range: 0 });
            paintSummon(m.glbWrap || m.model, this.stage);
            m.alwaysActive = true;
            summon(this.stage, m);
            this.minions.push(m);
            this.fx.puff(x, ground + 0.3, z, { count: 8, size: 0.6, color: 0xd8c8ff, speed: 3 });
          }
        }
        if (this.stateT > tell + .6) this.toHover(0.4);
        break;
      }
      case 'sweep': {
        // descend, telegraph, then spin cone-chain arms around at ankle height: JUMP!
        this.pos.y = damp(this.pos.y, ground + 1.9, 5, dt);
        this.pos.x = damp(this.pos.x, 0, 3, dt); this.pos.z = damp(this.pos.z, 0, 3, dt);
        const tele = this.tele(0.9);
        this.sweep.visible = true;
        this.sweep.position.set(this.pos.x, ground + 0.45, this.pos.z);
        this.bars[1].visible = this.phase === 3;
        this.anim(dt, { armL: [0, 0, 0.8], armR: [0, 0, -0.6], cape: [-1.1, 0, 0], cape2: [-0.5, 0, 0] });
        if (this.stateT < tele) {
          if (!this.did) { this.did = true; this.sweepA = Math.atan2(p.pos.x, p.pos.z) + Math.PI; this.cue('sfx_whoosh'); }
          this.sweep.rotation.y = this.sweepA;
          const k = this.stateT / tele;
          this.bars.forEach((b) => b.scale.set(k, 1, 1));
          this.bars.forEach((b) => b.children.forEach((c) => c.material.emissive?.setRGB(0.3 + Math.sin(this.stateT * 30) * 0.3, 0.05, 0.3)));
        } else {
          const w = (this.phase === 2 ? 1.7 : 2.2) * (this.phase === 3 ? 1.1 : 1);
          this.sweep.rotation.y += w * dt;
          this.coneBody.rotation.y += w * 2 * dt;
          const rel = new THREE.Vector3(p.pos.x - this.sweep.position.x, 0, p.pos.z - this.sweep.position.z);
          const pr = rel.length();
          const pa = Math.atan2(rel.x, rel.z);
          for (const b of this.bars) {
            if (!b.visible) continue;
            const ba = this.sweep.rotation.y + b.rotation.y + Math.PI / 2; // bar points along local +X
            const da = Math.atan2(Math.sin(pa - ba), Math.cos(pa - ba));
            const perp = Math.abs(Math.sin(da)) * pr;
            if (Math.cos(da) > 0 && pr > 1.0 && pr < 12.6 && perp < 0.5 && p.pos.y - ground < 0.85) p.hurt('angel', this.pos.x, this.pos.z);
          }
          if (this.stateT > tele + Math.PI * 2 * 1.15 / w) { this.sweep.visible = false; this.coneBody.rotation.y = 0; this.toHover(0.5); }
        }
        break;
      }
      case 'lasers': {
        // eyes lock on, then two burning laser spots chase Nobu across the floor: keep moving, jump them
        const aim = this.tele(0.8), dur = 3.2;
        this.pos.y = damp(this.pos.y, this.home.y + 0.8, 3, dt);
        this.faceTo(this.laserC || p.pos, dt, 6);
        if (!this.did) {
          this.did = true;
          this.laserC = new THREE.Vector3(this.pos.x, ground, this.pos.z).addScaledVector(dirTo(this.pos, p.pos), 3);
          this.cue('sfx_boss_charge');
        }
        const firing = this.stateT > aim;
        if (firing) {
          if (this.shots === 0) { this.shots = 1; this.cue('sfx_boss_laser'); this.cue('vo_boss_cone_laugh'); }
          const to = new THREE.Vector3(p.pos.x - this.laserC.x, 0, p.pos.z - this.laserC.z);
          const l = to.length();
          const v = (3.8 + this.phase * 0.6) * dt;
          if (l > 0.01) this.laserC.addScaledVector(to, Math.min(1, v / l));
          if (this.stateT > aim + 1.6 && this.shots === 1) { this.shots = 2; this.cue('sfx_boss_laser'); }
        }
        const perp = dirTo(this.pos, this.laserC);
        const side = new THREE.Vector3(-perp.z, 0, perp.x);
        this.anim(dt, { upper: [0.3, 0, 0], armL: [0, 0.6, -0.2], armR: [0, -0.6, 0.3], squash: firing ? Math.sin(this.stateT * 40) * 0.03 : 0 });
        for (let i = 0; i < 2; i++) {
          const s = i ? 1 : -1;
          const spot = this.laserC.clone().addScaledVector(side, s * 0.9);
          spot.x = clamp(spot.x, -ARENA_R, ARENA_R); spot.z = clamp(spot.z, -ARENA_R, ARENA_R); spot.y = ground;
          this.beams[i].set(this.eyePos(s, new THREE.Vector3()), spot, firing, this.stateT);
          if (firing) {
            if (Math.random() < dt * 30) this.fx.sparkle(spot.x, ground + 0.15, spot.z, { count: 1, color: 0xff6080, size: 0.5, speed: 3, up: 3 });
            if (Math.random() < dt * 14) this.fx.smokeCard(spot.x, ground + 0.1, spot.z, { vy: 1.2, size: 0.25, life: 0.8, colors: [0x5a3a50, 0x8a8090], grow: 1.5, g: -0.5, alpha: 0.7 });
            if (!p.dead && this.beams[i].hits(p)) p.hurt('angel', spot.x, spot.z);
          }
        }
        if (this.stateT > aim + dur) { this.hideBeams(); this.laserC = null; this.toHover(0.5); }
        break;
      }
      case 'vortex': {
        // tips its open mouth at Nobu and SUCKS: run away or get pulled into the cone
        const tele = this.tele(0.6), dur = 2.8;
        this.pos.y = damp(this.pos.y, ground + 2.3, 4, dt);
        this.faceTo(p.pos, dt, 5);
        const k = Math.min(1, this.stateT / tele);
        this.coneBody.rotation.x = damp(this.coneBody.rotation.x, 1.25 * k, 8, dt);
        this.anim(dt, { armL: [0, 0.8, 0.2], armR: [0, -0.8, -0.2], cape: [-1.2, 0, 0], cape2: [-0.7, 0, 0] });
        if (this.stateT > tele && this.stateT < tele + dur) {
          // the suction is a loop at the cone; the old two-shot 'suck' stays as the fallback until it loads
          const looping = this.hum('sfx_boss_cone_vortex_loop');
          if (this.shots === 0) { this.shots = 1; if (!looping) this.cue('suck'); }
          if (this.stateT > tele + 1.4 && this.shots === 1) { this.shots = 2; if (!looping) this.cue('suck'); }
          const d = pullToward(this,2.6+this.phase*.5,dt);
          if (!p.dead && d < 2.2 && p.pos.y - ground < 3) p.hurt('cone', this.pos.x, this.pos.z);
        } else if (this.stateT >= tele + dur && !this.did) {
          // spit out a fan of cones on the way back up
          this.did = true;
          const dir = dirTo(this.pos, p.pos);
          for (let i = 0; i < 5; i++) { const from = this.pos.clone(); from.y = ground + 1.05; this.proj.cone(from, rotY(dir, (i - 2) * 0.25), 9 * sp); }
          this.cue('sfx_boss_shoot');
        }
        if (this.stateT > tele + dur + (this.chained ? 0 : .5)) this.toHover(0.5);
        break;
      }
      case 'grab': {
        // flip upside down and slam over Nobu like a cup
        const track = this.tele(this.phase === 2 ? 1.25 : 1.0);
        const lock = 0.35;
        if (this.stateT < track + lock) {
          this.coneBody.rotation.x = damp(this.coneBody.rotation.x, Math.PI, 6, dt);
          if (this.stateT < track) this.grabT = new THREE.Vector3(clamp(p.pos.x, -ARENA_R + 1, ARENA_R - 1), 0, clamp(p.pos.z, -ARENA_R + 1, ARENA_R - 1));
          this.pos.x = damp(this.pos.x, this.grabT.x, 7, dt); this.pos.z = damp(this.pos.z, this.grabT.z, 7, dt);
          this.pos.y = damp(this.pos.y, ground + 7, 4, dt);
          this.marker.visible = true;
          this.marker.position.set(this.grabT.x, ground + 0.06, this.grabT.z);
          this.marker.scale.setScalar(this.stateT > track ? 1.15 : 1 + Math.sin(this.stateT * 14) * 0.06);
          setMarkerRim(this.marker, this.stateT / (track + lock));
          this.anim(dt, { armL: [0, 0, -1.2], armR: [0, 0, 1.4], squash: this.stateT > track ? 0.15 : 0 });
          if (!this.did) { this.did = true; this.cue('vo_boss_cone_laugh'); }
        } else if (!this.slammed) {
          this.pos.y -= 34 * dt;
          this.anim(dt, { squash: 0.2 });
          if (this.pos.y <= ground + 1.45) this._slam(ground);
        } else {
          // missed? stuck rim-down in the floor: bonus vulnerability
          this.stuckT += dt;
          this.vulnerable = !this.grabHit;
          this.stars.visible = this.vulnerable;
          this.stars.position.y = 1.6;
          this.stars.rotation.y += dt * 5;
          this.coneBody.rotation.z = Math.sin(this.stuckT * 25) * 0.06;
          this.anim(dt, { squash: -0.15, armL: [0, 0, Math.sin(this.stuckT * 18) * 0.5], armR: [0, 0, -Math.sin(this.stuckT * 18) * 0.5] });
          if (this.stuckT > (this.grabHit ? 0.5 : 1.3 / Math.sqrt(sp))) {
            this.vulnerable = false; this.stars.visible = false;
            this.coneBody.rotation.set(0, 0, 0);
            this.slammed = false; this.grabHit = false;
            this.proj.shockwave(this.pos.x, ground, this.pos.z, 8 * sp, 9);
            this.toHover(0.4);
          }
        }
        break;
      }
      case 'clones': {
        // phase 3: two ghost clones appear; all three flip and track, then slam one after another
        if (!this.did) { this.did = true; this._spawnDecoys(); this.cue('sfx_boss_cone_clone'); this.cue('vo_boss_cone_laugh'); }
        const track = this.tele(1.1), lock = CONE_CLONE_LOCK, gap = 0.3;
        const tgt = (i) => {
          const c = new THREE.Vector3(clamp(p.pos.x, -ARENA_R + 1, ARENA_R - 1), 0, clamp(p.pos.z, -ARENA_R + 1, ARENA_R - 1));
          if (i === 0) return c;
          const d = dirTo(this.pos, p.pos);
          return c.addScaledVector(new THREE.Vector3(-d.z, 0, d.x), i === 1 ? 3.2 : -3.2);
        };
        if (this.stateT < track) {
          this.grabT = tgt(0);
          this.decoys.forEach((dc, i) => { dc.target = tgt(i + 1); dc.target.x = clamp(dc.target.x, -ARENA_R + 1, ARENA_R - 1); dc.target.z = clamp(dc.target.z, -ARENA_R + 1, ARENA_R - 1); });
        }
        // the real one slams first, the clones follow
        const order = [this, ...this.decoys];
        order.forEach((o, i) => {
          const isMe = o === this;
          const t0 = track + lock + i * gap;
          const pos = isMe ? this.pos : o.pos;
          const T = isMe ? this.grabT : o.target;
          const body = isMe ? this.coneBody : o.body;
          const mk = isMe ? this.marker : o.marker;
          if (this.stateT < t0) {
            body.rotation.x = damp(body.rotation.x, Math.PI, 6, dt);
            pos.x = damp(pos.x, T.x, 7, dt); pos.z = damp(pos.z, T.z, 7, dt); pos.y = damp(pos.y, ground + 7, 4, dt);
            mk.visible = true; mk.position.set(T.x, ground + 0.06, T.z);
            mk.scale.setScalar(this.stateT > track ? 1.15 : 1 + Math.sin(this.stateT * 14) * 0.06);
            setMarkerRim(mk, this.stateT / t0);
          } else if (!(isMe ? this.slammed : o.slammed)) {
            pos.y -= 34 * dt;
            if (pos.y <= ground + 1.45) {
              if (isMe) this._slam(ground);
              else {
                o.slammed = true; pos.y = ground + 1.45; mk.visible = false;
                audio.play('sfx_boss_cone_rim_slam', 1, { pos }); this.game.camera.shake(0.4, 0.25);
                this.fx.ring(pos.x, ground, pos.z, { color: 0xc8a0ff, radius: 2.2 });
                if (!p.dead && Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < 1.75 && p.pos.y - ground < 2.4) p.hurt('cone', pos.x, pos.z);
              }
            }
          }
          if (!isMe) o.group.position.copy(o.pos);
        });
        if (this.slammed) {
          this.stuckT += dt;
          this.vulnerable = !this.grabHit;
          this.stars.visible = this.vulnerable;
          this.stars.position.y = 1.6;
          this.stars.rotation.y += dt * 5;
          this.coneBody.rotation.z = Math.sin(this.stuckT * 25) * 0.06;
        }
        this.anim(dt, { armL: [0, 0, -1.2], armR: [0, 0, 1.4] });
        if (this.stateT > track + lock + gap * 2 + 0.6) this._removeDecoys(true);
        if (this.slammed && this.stuckT > (this.grabHit ? 0.6 : 1.4)) {
          this.vulnerable = false; this.stars.visible = false;
          this._removeDecoys(true);
          this.coneBody.rotation.set(0, 0, 0);
          this.slammed = false; this.grabHit = false;
          this.toHover(0.4);
        }
        break;
      }
      case 'shame': {
        const tell = this.tele(.8), n = this.phase === 3 ? 2 : 1;
        this.faceTo(p.pos,dt,6);
        this.anim(dt,{ upper:[.25,0,0],armL:[0,.5,-.3],armR:[0,-.5,.5] });
        this.shameTip.visible = this.shots < n;
        this.shameTip.scale.setScalar(.8+Math.sin(this.stateT*18)*.12);
        if (!this.did) { this.did = true; this.cue('sfx_boss_charge', 1.3); }
        if (this.shots < n && this.stateT >= tell+this.shots*.6) {
          this.shots++;
          this._shot.copy(this.pos); this._shot.y = ground+1.05;
          this.proj.slowHomer(this._shot,{dir:dirTo(this.pos,p.pos)}); this.cue('sfx_boss_shoot');
        }
        if (this.stateT > tell+(n-1)*.6+(this.chained ? 0 : .45)) this.toHover(.4);
        break;
      }
      case 'rugpull': {
        const tell = this.tele(.9);
        this.faceTo(p.pos,dt,4); this.anim(dt,{armL:[0,0,-.8],armR:[0,0,1.1]});
        if (!this.did) {
          const pattern = RUG_PATTERNS[(this.rugIndex || 0)%RUG_PATTERNS.length];
          if (!this.arena || this.arena.startRug(pattern,p,tell,this.phase)) {
            this.did = true; this.rugIndex = (this.rugIndex || 0)+1; this.cue('sfx_boss_cone_rugpull');
          }
        }
        if (this.did && this.stateT > tell+2.4 && !this.arena?.tiles.busy) this.toHover(.5);
        break;
      }
      case 'tide': {
        const tell = this.tele(1.2);
        this.pos.x = damp(this.pos.x,0,5,dt); this.pos.z = damp(this.pos.z,0,5,dt);
        this.pos.y = damp(this.pos.y,ground+5.2,5,dt);
        this.faceTo(p.pos,dt,4); this.anim(dt,{upper:[-.2,0,0],armL:[0,0,-1],armR:[0,0,1.3]});
        if (!this.did && (!this.arena || this.arena.startSmog({tell,duration:4,aimTime:this.tele(.8),eye:this.eyePos(1,this._shot)}))) {
          this.did = true; this.cue('sfx_boss_cone_smog_tide');
        }
        if (this.arena) this.arena.eye.copy(this.eyePos(1,this._shot));
        if (this.did && this.stateT > tell+4) { this.arena?.stopSmog(); this.toHover(.5); }
        break;
      }
      case 'overheat': {
        // drops, tips over, steams: SHORT vulnerability window (longer after the ultimate)
        const win = this.W + (this.longHeat ? 1.0 : 0); // Old 1.8 / 1.4 / 1.1, plus unchanged ultimate bonus.
        if (this.stateT < 0.45) {
          this.pos.y = damp(this.pos.y, ground + 1.0, 10, dt);
          this.coneBody.rotation.z = damp(this.coneBody.rotation.z, 1.25, 10, dt);
          this.anim(dt, { squash: -0.2, snap: true });
          if (!this.did) { this.did = true; this.cue('sfx_boss_cone_overheat'); }
        } else if (this.stateT < 0.45 + win) {
          this.vulnerable = true;
          this.stars.visible = true;
          this.stars.position.y = 1.0;
          this.stars.rotation.y += dt * 5;
          // claws twitch, cape limp, steam pouring out
          const tw = Math.sin(this.stateT * 22) * 0.15;
          this.anim(dt, { armL: [0.6, 0, 0.9 + tw], armR: [0.6, 0, -0.9 - tw], foreL: [0, 0, 0.6], foreR: [0, 0, -0.6], cape: [0.3, 0, 0], cape2: [0.2, 0, 0], squash: Math.sin(this.stateT * 6) * 0.04 });
          if (Math.random() < dt * 14) this.fx.steam(this.pos.x + rand(-1, 1), this.pos.y + 1, this.pos.z + rand(-1, 1), { size: 0.4, alpha: 0.8, up: 3, windX: 0 });
        } else {
          this.longHeat = false;
          this.coneBody.rotation.z = 0;
          this.proj.shockwave(this.pos.x, ground, this.pos.z, 9 * sp, 10);
          this.toHover(0.6);
        }
        break;
      }
      case 'ultimate': {
        // SHAME SUPERNOVA: powers up over the middle, then laser spokes spin across the floor while cones rain.
        // Jump every spoke. When it's over it overheats for longer than usual.
        const charge = this.tele(1.7);
        const dur = this.phase === 3 ? 6 : 5;
        if (!this.ultStarted) {
          this.ultStarted = true; this.beginUlt(); this.roar(); this.cue('vo_boss_cone_laugh'); this.cue('sfx_boss_cone_ult_charge'); this.game.camera.shake(0.5, 0.8);
          if (this.phase === 3) this.arena?.startSmog({tell:charge,duration:dur,ultimate:true,eye:this.pos});
        }
        this.pos.x = damp(this.pos.x, 0, 3, dt); this.pos.z = damp(this.pos.z, 0, 3, dt);
        if (this.stateT < charge) {
          const k = this.stateT / charge;
          this.pos.y = damp(this.pos.y, this.home.y + 1.5, 3, dt);
          this.faceTo(p.pos, dt, 4);
          this.anim(dt, { armL: [0, 0, -1.2 * k], armR: [0, 0, 1.4 * k], upper: [-0.3 * k, 0, Math.sin(this.stateT * 50) * 0.04 * k], squash: 0.25 * k, cape: [-0.9, 0, 0] });
          this.powerUp(dt, k, 0xff40c0, 0.5, ground);
          break;
        }
        if (!this.glowCleared) { this.glowCleared = true; this.clearGlow(); this.fx.flash(this.pos.x, this.pos.y, this.pos.z, { size: 7, color: 0xff80e0, life: 0.4 }); this.fx.shock(this.pos.x, ground, this.pos.z, { radius: 12, color: 0xff40c0, life: 0.6 }); this.cue('sfx_boss_cone_ult_release'); }
        const local = this.stateT - charge;
        const n = this.phase === 1 ? 3 : 4;
        const w = [0, 0.95, 1.15, 1.35][this.phase];
        this.ultA = (this.ultA || 0) + w * (this.phase === 2 && local >= dur/2 ? -1 : 1) * dt;
        this.yaw = this.ultA;
        this.rig.rotation.y = this.yaw;
        this.anim(dt, { armL: [0, 0, 0.7], armR: [0, 0, -0.5], cape: [-1.1, 0, 0], squash: Math.sin(this.stateT * 30) * 0.03 });
        const c = this._spokeCenter.set(this.pos.x, ground + (this.phase === 3 ? 1.65 : .45), this.pos.z);
        const rel = this._spokeRelative.set(p.pos.x - c.x, 0, p.pos.z - c.z);
        const pr = rel.length(), pa = Math.atan2(rel.x, rel.z);
        let onPedestal = false;
        if (this.phase === 3 && this.arena) for (const ped of this.arena.pedestals) if (Math.abs(p.pos.x-ped.pos.x)<=1.6 && Math.abs(p.pos.z-ped.pos.z)<=1.6) onPedestal = true;
        for (let i = 0; i < 4; i++) {
          if (i >= n) { this.beams[i].hide(); continue; }
          const a = this.ultA + (i / n) * Math.PI * 2;
          const length = this.phase === 3 ? 6.6 : 12;
          const end = this._spokeEnd.set(c.x+Math.sin(a)*length,c.y,c.z+Math.cos(a)*length);
          const start = this.phase === 3 ? 2.4 : 0;
          const from = this._spokeStart.set(c.x+Math.sin(a)*start,c.y,c.z+Math.cos(a)*start);
          this.beams[i].set(from, end, true, this.stateT);
          const da = Math.atan2(Math.sin(pa - a), Math.cos(pa - a));
          const inSpoke = this.phase === 3 ? onPedestal && pr > 2.4 && pr < 6.6 && p.pos.y-ground < 2.15 : pr > 1.2 && p.pos.y-ground < .95;
          if (!p.dead && Math.cos(da) > 0 && inSpoke && Math.abs(Math.sin(da)) * pr < 0.45) p.hurt('angel', c.x, c.z);
          if (Math.random() < dt * 12) { const r = rand(2, 12); this.fx.sparkle(c.x + Math.sin(a) * r, ground + 0.2, c.z + Math.cos(a) * r, { count: 1, color: 0xff60c0, size: 0.45, speed: 2, up: 2 }); }
        }
        if (this.phase >= 2 && local > this.shots * 0.9 && local < dur - 0.8) {
          this.shots++;
          const target = this.phase === 3 ? this.arena?.nearest(p.pos,true) : null;
          this.proj.dropCone(clamp((target?.pos.x ?? p.pos.x)+rand(target ? -.6 : -2,target ? .6 : 2),-ARENA_R+1,ARENA_R-1),
            target?.top ?? ground,clamp((target?.pos.z ?? p.pos.z)+rand(target ? -.6 : -2,target ? .6 : 2),-ARENA_R+1,ARENA_R-1),this.tele(1),1.3);
        }
        if (local > dur) {
          this.hideBeams();
          this.arena?.stopSmog();
          this.endUlt();
          this.ultStarted = false; this.glowCleared = false;
          this.longHeat = true;
          this.plan.unshift('overheat');
          this.nextAction();
        }
        break;
      }
    }
  }

  // a spot on the arena floor away from Nobu
  freeSpot(r0, r1) {
    const p = this.player.pos;
    let x = 0, z = 0;
    for (let tries = 0; tries < 12; tries++) {
      const a = rand(0, Math.PI * 2), r = rand(r0, r1);
      x = Math.cos(a) * r; z = Math.sin(a) * r;
      if (Math.hypot(x - p.x, z - p.z) > 4.5) break;
    }
    return [x, z];
  }

  // Pump.fun minions beam into the arena (capped so the floor never floods)
  launchPumps(n) {
    const alive = this.minions.filter((m) => !m.dead && m instanceof PumpPill).length;
    n = Math.min(n, 5 - alive);
    for (let i = 0; i < n; i++) {
      const [x, z] = this.freeSpot(4, 10);
      const m = new PumpPill(this.stage, x, this.ground, z, { maxPump: this.phase >= 3 ? 3 : 4 });
      for (const material of m.mats) paintBossMaterial(material, this.stage);
      m.alwaysActive = true;
      summon(this.stage, m);
      this.minions.push(m);
    }
    if (n > 0) this.cue('sfx_boss_cone_summon');
  }

  _slam(ground) {
    const p = this.player;
    this.pos.y = ground + 1.45;
    this.slammed = true;
    arenaImpact(this.stage, this.pos.x, ground + .85, this.pos.z, 4.6, 0xffb0df);
    this.marker.visible = false;
    this.cue('sfx_boss_cone_rim_slam');
    this.game.camera.shake(0.8, 0.4);
    this.fx.ring(this.pos.x, ground, this.pos.z, { color: 0xd8c8ff, radius: 2.6 });
    this.fx.puff(this.pos.x, ground + 0.2, this.pos.z, { count: 8, size: 0.7, color: 0xd8c8ff, speed: 5 });
    this.grabHit = false;
    if (!p.dead && Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) < 1.75 && p.pos.y - ground < 2.4) {
      p.hurt('cone', this.pos.x, this.pos.z);
      this.grabHit = true;
    }
    this.stuckT = 0;
  }

  // translucent copies of the cone for the clone attack (static models, purely a threat to dodge)
  _spawnDecoys() {
    this._removeDecoys(false);
    for (let i = 0; i < 2; i++) {
      const group = new THREE.Group();
      const body = new THREE.Group();
      group.add(body);
      const m = Assets.model('model_evil_cone', 4.0);
      if (m) {
        m.rotation.y = -Math.PI / 2;
        m.position.y = -2.2;
        m.traverse((o) => {
          if (!o.isMesh) return;
          o.material = o.material.clone();
          o.material.transparent = true; o.material.opacity = 0.55; o.material.depthWrite = false;
          if (o.material.emissive) o.material.emissive.setHex(0x6020a0);
        });
        body.add(m);
      }
      const pos = this.pos.clone();
      group.position.copy(pos);
      group.rotation.y = this.yaw;
      this.stage.scene.add(group);
      const marker = makeMarker(1.9);
      marker.visible = false;
      this.stage.scene.add(marker);
      this.fx.puff(pos.x, pos.y, pos.z, { count: 10, size: 0.7, color: 0xc8a0ff, speed: 4 });
      this.decoys.push({ group, body, pos, marker, target: pos.clone(), slammed: false });
    }
  }

  _removeDecoys(poof) {
    for (const d of this.decoys) {
      if (poof) this.fx.puff(d.pos.x, d.pos.y, d.pos.z, { count: 10, size: 0.7, color: 0xc8a0ff, speed: 3 });
      releaseObject(d.group); // its model clone keeps a bone texture
      this.stage.scene.remove(d.marker);
    }
    this.decoys = [];
  }

  toHover(t = 1) {
    this.coneBody.rotation.set(0,0,0); this.marker.visible = false; this.hideBeams(); this.shameTip.visible = false;
    this.hoverFor = t;
    this.endAttack();
  }
  afterAttack() { this.setState('hover'); }

  onHit() {
    this.clearChain();
    this.cue('vo_boss_cone_hurt');
    this.coneBody.rotation.set(0, 0, 0);
    this.sweep.visible = false;
    this.slammed = false;
    this.hideBeams();
    this._removeDecoys(true);
    this.plan = this.plan.filter((s) => s !== 'overheat');
    // The hit ring starts under the Cone, a bite's length from Nobu: it reached him 0.1 s after every
    // landed hit, before the hit's own bounce had lifted him clear. It now arms after 0.25 s, by
    // which time it has passed the spot a bite is made from; further out it must still be jumped.
    this.proj.shockwave(this.pos.x, this.ground, this.pos.z, 9, 8, { grace: CONE_HIT_RING_GRACE });
    if (this.phase !== this.lastPhase) { this.lastPhase = this.phase; this.pendingRage = true; this.setState('rage'); this.did = false; }
    else this.toHover(0.8);
  }

  onTouch(p) {
    if (this.vulnerable || !this.active || this.defeated) return;
    if (this.hitCool > 0) return; // as the Bird: a landed hit is not punished by the body it touched
    if (this.pos.y - this.ground < 3.5) p.hurt('cone', this.pos.x, this.pos.z);
  }

  // Retired minions leave the stage as well. Session.respawn() resets every Enemy still in it, and
  // that brought the pills and broccoli of earlier attempts back to life at their launch spots:
  // they piled up with every death and stood on the respawn point.
  killMinions() {
    for (const m of this.minions) { m.obj.visible = false; this.stage.remove(m); }
    this.minions = [];
  }

  onResetPhase() {
    this.killMinions();
    this._removeDecoys(false);
    this.hideBeams();
    this.pos.copy(this.home);
    this.prevPos.copy(this.pos);
    this.slammed = false;
    this.ultStarted = false; this.glowCleared = false; this.longHeat = false;
    this.lastPhase = this.phase;
    this.pendingRage = false;
    this.coneBody.scale.setScalar(1);
    this.beginPhase();
  }

  defeatAnim(dt) {
    if (!this.arenaDefeated) { this.arenaDefeated = true; this.arena?.reset(); this.shameTip.visible = false; }
    this.defT = (this.defT || 0) + dt;
    const t = this.defT;
    this.musicMood = null;
    if (t >= 0.26 && t - dt < 0.26) { this.defeatCued = true; this.cue('sfx_boss_cone_defeat'); }
    this.sweep.visible = false;
    this.marker.visible = false;
    this.hideBeams();
    this._removeDecoys(false);
    this.killMinions();
    this.rig.rotation.y += dt * (2 + t * 8);
    this.coneBody.rotation.z = Math.sin(t * 30) * 0.15;
    this.anim(dt, { armL: [Math.sin(t * 25) * 0.8, 0, -1 + Math.sin(t * 19) * 0.5], armR: [Math.sin(t * 23) * 0.8, 0, 1 + Math.sin(t * 17) * 0.5], squash: Math.sin(t * 20) * 0.1 * Math.min(1, t) });
    if (t < 2.2) {
      if (Math.random() < dt * 10) { this.cue('sfx_boss_death_explosion'); this.fx.flash(this.pos.x + rand(-1, 1), this.pos.y + rand(-1, 1), this.pos.z + rand(-1, 1), { size: 1.8, color: 0xff5ad0 }); this.fx.sparkle(this.pos.x + rand(-1, 1), this.pos.y + rand(-1, 1), this.pos.z + rand(-1, 1), { count: 6, color: 0xff5ad0, size: 1 }); }
      this.pos.y = damp(this.pos.y, this.home.y + 1, 2, dt);
    } else if (!this.blown) {
      this.blown = true;
      this.rig.visible = false;
      this.glow.visible = false;
      this.fx.explosion(this.pos.x, this.pos.y - 1, this.pos.z, { radius: 5, color: 0xff80e0 });
      this.fx.burst(this.pos.x, this.pos.y, this.pos.z, { count: 60, colors: [0xc8b4ff, 0xe8e0ff, 0x5a1f9a, 0xff2030], speed: 12, size: 0.35, up: 12, floor: this.ground });
      this.fx.confettiBurst(this.pos.x, this.pos.y, this.pos.z, 120);
      this.cue('sfx_boss_death_explosion');
      this.game.camera.shake(1.2, 0.8);
    }
  }
}
