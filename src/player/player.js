// Nobu the player: movement, jumping, bite, slide, belly flop, damage, deaths.
import * as THREE from 'three';
import { moveBody, rideGround } from '../world/physics.js';
import { clamp, damp, dampAngle, overlaps, sphereBox, canvasTex } from '../core/util.js';
import { input } from '../core/input.js';
import { audio } from '../audio/audio.js';
import { surfaceFor, stepId } from '../audio/surfaces.js';
import { save } from '../core/save.js';
import { Assets } from '../art/assets.js';
import { NobuAnimator } from './nobuAnim.js';
import { NobuPrims } from './nobuPrims.js';
import { NobuGlb } from './nobuGlb.js';
import { dressNobuModel, setCollarGlow } from './accessories.js';
import { makeShadow, placeShadow } from '../entities/fx.js';
import { advanceHang } from './hang.js';
import { stepRide, setPlayerRide } from './rideMotion.js';
import { anchorSave } from './marinaAnchor.js';
import { applyBossFling } from './bossFling.js';
import { MOON_JUMP, advanceMoonCharge, cancelMoonCharge } from './moonJump.js';
import { createGodTally, tickGodTally, countGodHit } from '../game/godTally.js';
export { MOON_JUMP } from './moonJump.js';

import { TUNING, liftFor } from '../config/movement.js';
import { reducedMotion } from '../core/motion.js';
export { TUNING } from '../config/movement.js';
// New reward-move constants; existing shared movement tuning is unchanged.
export const DUST_DASH = Object.freeze({ speed: 20, time: 0.22, cooldown: 0.8, slideRemaining: 0.15 });
// Slide-jump = long jump: the jump keeps SLIDE_JUMP_SPEED in the air, fading at `decay` m/s per second,
// while the stick stays within 60 degrees of facing (cone is its cosine). It is not part of TUNING,
// and it is off in time trials, Box Gauntlets, Boss Rush and boss fights: their boards, targets,
// medal clocks and box patterns were set with a slide-jump that fell back to run speed at once.
export const SLIDE_JUMP = Object.freeze({ decay: 4, cone: 0.5 });

// Mega Bark with nothing equipped. Spell Bark replaces these while the hat is on.
export const BARK_BASE = {
  cooldown_s: 0.9,
  rings: 3,
  ring_step_m: 1.7,
  color: 0xfff1a8,
  range_m: 6.5,
  cone_dot: 0.55,
  y_tol_m: 2.5,
};

const _fwd = new THREE.Vector3();

export function createNobuModel(kind) {
  if (kind !== 'classic' && Assets.glb) {
    const m = new NobuGlb(Assets.glb);
    if (m.ok) return m;
  }
  return new NobuPrims();
}

export class Player {
  constructor(game) {
    this.game = game;
    this.root = new THREE.Group();
    this.anim = new NobuAnimator();
    this.setModel(save.data.nobuModel);
    this.shadow = makeShadow(1.2);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.body = {
      pos: this.pos, vel: this.vel, hw: 0.3, hd: 0.3, h: 1.3, grounded: false, ground: null,
      onLand: (s, impact, was) => this._onLand(s, impact, was),
      onHead: (s) => { if (s.ref && s.ref.onHeadHit) s.ref.onHeadHit(this); },
    };
    this._makeDeathProps();
    this.reset();
  }

  setModel(kind) {
    if (this.model) this.root.remove(this.model.root);
    this.model = createNobuModel(kind);
    this.model.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.root.add(this.model.root);
    this.modelKind = this.model instanceof NobuGlb ? 'glb' : 'classic';
    dressNobuModel(this.model, this.game?.loadout);
    this._equippedNeck = this.game?.loadout?.cosmeticSlots()?.neck || null;
    this.game?.applyKennelTint?.(this.model);
  }

  attach(scene) {
    scene.add(this.root);
    scene.add(this.shadow);
  }

  reset() {
    this._stopLoops?.();
    this.moonHold = null;
    this.airCarry = 0;
    this.earnedBossBarkCool = 0;
    this.bossFling = null;
    this.mode = 'normal';
    this.hang = null;
    this._hangProjection = {};
    this.trapT = 0; this.trapElapsed = 0;
    this.conedT = 0;
    this._clearDustFov();
    this.dustDashT = 0; this.dustDashCool = 0; this.dustDashUsed = false;
    this.game.ui?.setConed?.(false);
    this.vel.set(0, 0, 0);
    this.facing = Math.PI;
    this.targetFacing = Math.PI;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.canDouble = false;
    this.jumpCut = false;
    this.biteT = -1;
    this.biteCooldown = 0;
    this.bitten = new Set();
    this.airBiteUsed = false;
    this.slideT = 0;
    this.flopPhase = null;
    this.flopT = 0;
    this.invulnT = 0;
    this.guardCharges = 0;
    this.dashCharges = 0;
    this.airDashT = 0;
    this.deathType = null;
    this.deathT = 0;
    this.landT = 1;
    this.landImpact = 1;
    this.jumpT = 1;
    this.flipT = -1;
    this.idleTime = 0;
    this.prevY = this.pos.y;
    this.frozen = false;
    this.body.h = 1.3;
    this.body.grounded = false;
    this.body.ground = null;
    this.root.visible = true;
    this.model.setOpacity?.(1);
    this.model.setTint?.(0x000000, 0);
    this.wings.visible = false;
    this.halo.visible = false;
    this.deathCone.visible = false;
    this.stars.visible = false;
    this.speedMul = 1;
    this.zoomArmed = false;
    this.glideOn = false;
    this.gliding = false;
    this.lockForward = null;     // chase level: optional auto-run hint
  }

  spawnAt(p, facing = Math.PI) {
    this.reset();
    this.pos.copy(p);
    // Stage controllers run before Player.update, so refresh path metadata at the spawn itself.
    const track = this.game.stage?.track;
    if (track) {
      const pr = track.project(p.x, p.z, -1, this._spawnProjection ||= {});
      this.body.s = pr.s; this.body.u = pr.u; this.body.trackHint = pr.i;
    } else {
      delete this.body.s; delete this.body.u; delete this.body.trackHint;
    }
    this.prevY = p.y;
    this.lastSafe = p.clone();
    this.lastDry = p.clone();
    this.facing = this.targetFacing = facing;
    this.root.position.copy(p);
    this.root.rotation.y = facing;
    this.rechargeGuard();
  }

  get dead() { return this.mode === 'dead'; }
  get invincible() { return this.game.session?.invincibleT > 0; }
  // God mode (title-screen toggle): no damage, pits bounce you back, and 4 jumps in a row (ground + 3 in the air)
  get god() { return !!save.data.godMode; }
  // Equipped Relic params. Empty in Ranked, empty until init has reported ownership, and empty
  // in a time trial: trial times go on the public hub board, so every run is gear-free.
  // Boss moves (glide, zoomies, bark) stay, because every player earns them in the story.
  get gear() {
    if (this.game.session?.trial) return {};
    return this.game.loadout?.effects || {};
  }
  // Boss moves, plus Mega Bark from the hat and an air dash from the clown collar. Never writes beaten.
  // The crown's triple jump and wider bite are read straight from gear (maxAirJumps, biteMult).
  get abilities() {
    const dustDash = save.beatenOf(4), moonJump = save.beatenOf(5);
    return { glide: save.beatenOf(1), zoom: save.beatenOf(2), bark: save.beatenOf(3) || !!this.gear.spell_bark,
      airDash: !!this.gear.air_dash, dustDash, moonJump, dust: dustDash, moon: moonJump };
  }
  // Air jumps per jump: 1 (double jump), +count while the Champion's Crown is on (triple jump).
  // God mode gives 3; the crown does not stack on top of it.
  get maxAirJumps() {
    if (this.ride?.airJumps !== undefined) return Math.max(0, this.ride.airJumps | 0);
    const extra = Math.max(0, Math.floor(Number(this.gear.extra_air_jumps?.count) || 0));
    const base = 1 + extra;
    return this.god ? Math.max(3, base) : base;
  }
  get canDouble() { return this.airJumps > 0; }
  set canDouble(v) { this.airJumps = v ? this.maxAirJumps : 0; }
  // Bite sphere scale. 1 with nothing on; the Champion's Crown sets bite_radius_mult.
  get biteMult() {
    const m = Number(this.gear.bite_radius_mult);
    return Number.isFinite(m) && m > 0 ? m : 1;
  }
  get biteRange() { return TUNING.BITE_RANGE * this.biteMult; }
  get forward() { return _fwd.set(Math.sin(this.facing), 0, Math.cos(this.facing)); }
  get dustDashing() { return this.dustDashT > 0; }
  get grounded() { return this.body.grounded; }

  // ---------- main update ----------
  update(dt, stage, camBasis) {
    tickGodTally(this.godTally, dt);
    this._advanceDustFov(dt);
    this.dustDashCool = Math.max(0, (this.dustDashCool || 0) - dt);
    if (this.frozen) { if (this.moonHold) cancelMoonCharge(this); this.dustDashT = 0; this._clearDustFov(); this._animate(dt); return; }
    if (this.mode === 'dead') { this._updateDeath(dt); this._animate(dt); return; }
    if (this.mode === 'victory') { this._animate(dt); this._updateShadow(stage); return; }

    const T = TUNING;
    const st = input.state;
    // camera-relative intent
    const forwardInput = st.y * (this.game.camera?.sideAxis ? (this.game.camera.opts?.ignoreDepth ? 0 : 0.5) : 1);
    let dx = camBasis.right.x * st.x + camBasis.forward.x * forwardInput;
    let dz = camBasis.right.z * st.x + camBasis.forward.z * forwardInput;
    const len = Math.hypot(dx, dz);
    const mag = Math.min(1, len);
    if (len > 0.001) { dx /= len; dz /= len; }

    this.biteCooldown -= dt;
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    if (input.pressed('jump')) this.jumpBuffer = T.BUFFER;
    this.coyote = this.body.grounded ? T.COYOTE : Math.max(0, this.coyote - dt);
    this.landT += dt; this.jumpT += dt;
    if (this.flipT >= 0) { this.flipT += dt / 0.42; if (this.flipT >= 1) this.flipT = -1; }
    if (this.conedT > 0) {
      this.conedT = Math.max(0, this.conedT - dt);
      if (!this.conedT) this.clearConed();
    }
    if (this.mode === 'trapped') {
      const canEscape = this.trapElapsed <= 0.3;
      this.trapElapsed += dt;
      this.trapT = Math.max(0, this.trapT - dt - (input.pressed('bite') ? 0.25 : 0));
      if ((canEscape && input.pressed('slide')) || !this.trapT) this.mode = 'normal';
    }

    if (this.hang) {
      this.dustDashT = 0; this._clearDustFov();
      if (advanceHang(this, dt, input.pressed('jump'), T.JUMP)) audio.play('sfx_nobu_jump');
      if (stage.track) {
        const at = stage.track.project(this.pos.x, this.pos.z, this.body.trackHint ?? -1, this._hangProjection);
        this.body.s = at.s; this.body.u = at.u; this.body.trackHint = at.i;
      }
      this._interact(stage);
      this._animate(dt); this._updateShadow(stage);
      return;
    }

    const grounded = this.body.grounded;
    const moonGesture = advanceMoonCharge(this, dt, Math.hypot(st.x, st.y), input);

    // ---- actions ----
    this.barkCool = Math.max(0, (this.barkCool || 0) - dt);
    this.earnedBossBarkCool = Math.max(0, (this.earnedBossBarkCool || 0) - dt);
    this.barkT = (this.barkT ?? 1) + dt;
    if (this.mode === 'normal' && !this.ride) {
      if (input.pressed('bark') && this.abilities.bark && this.barkCool <= 0) this._bark();
      if (input.pressed('bite') && this.biteCooldown <= 0 && this.biteT < 0) this._startBite();
      // LT is also slide. In the air, with a charge, it dashes and does not flop.
      const wantDash = !grounded && input.pressed('dash') && this.abilities.airDash && this.dashCharges > 0;
      if (wantDash) this._startAirDash();
      if (input.pressed('slide') && !wantDash && !moonGesture) {
        if (grounded) this._startSlide(mag > 0.2 ? Math.atan2(dx, dz) : this.facing);
        else this._startFlop();
      }
    }

    if (this.mode === 'slide' && input.pressed('bite') && this._startDustDash()) this._advanceDustFov(dt);

    // ---- horizontal movement ----
    let rideF = null;
    if (this.mode === 'normal' && this.airDashT > 0) {
      this.airDashT = Math.max(0, this.airDashT - dt);
      this.vel.x = this.dashVX;
      this.vel.z = this.dashVZ;
      this.vel.y = 0;
    } else if (this.mode === 'normal' && this.ride && stage.track) {
      // The ride keeps its original auto-forward controls; raft options are explicit.
      rideF = stepRide(this, stage, st.x, dt);
    } else if (this.mode === 'normal' && this.moonHold) {
      this._approach(0, 0, T.DECEL * dt);
    } else if (this.mode === 'normal') {
      // Zoomies: keep holding slide after a slide to stay at sprint speed
      if (this.zoomArmed && !input.held('slide')) this.zoomArmed = false;
      this.zooming = !!this.zoomArmed && mag > 0.3;
      this.speedMul = this.zooming ? 1.55 : 1;
      if (this.zooming && grounded && Math.random() < 0.6) this.game.fx?.dust(this.pos.x - this.vel.x * 0.04, this.pos.y, this.pos.z - this.vel.z * 0.04, { count: 1, size: 0.3, color: this._dustColor(), speed: 1.2, life: 0.35 });
      let speed = T.RUN * this.speedMul;
      if (this.airCarry) {
        // Long jump: hold the stick the way Nobu faces and the slide's speed carries, fading slowly.
        const f = this.forward;
        if (grounded || mag < 0.3 || dx * f.x + dz * f.z < SLIDE_JUMP.cone) this.airCarry = 0;
        else {
          speed = Math.max(speed, this.airCarry);
          this.airCarry = Math.max(T.RUN, this.airCarry - SLIDE_JUMP.decay * dt);
        }
      }
      const tx = dx * mag * speed, tz = dz * mag * speed;
      const hs = Math.hypot(this.vel.x, this.vel.z);
      // skid when slamming the stick the other way at speed
      if (grounded && mag > 0.5 && hs > 4.5 && (this.vel.x * dx + this.vel.z * dz) / hs < -0.45 && this.skidT <= 0) {
        this.skidT = 0.16;
        audio.play('sfx_nobu_slide_start');
      }
      this.skidT = Math.max(0, (this.skidT || 0) - dt);
      let accel = grounded ? (mag > 0.05 ? T.ACCEL : T.DECEL) : T.AIR_ACCEL;
      if (this.skidT > 0) {
        accel = T.DECEL * 1.6;
        if (Math.random() < 0.6) this.game.fx?.dust(this.pos.x, this.pos.y, this.pos.z, { count: 1, size: 0.32, color: this._dustColor(), speed: 1.6 });
      }
      this._approach(tx, tz, accel * dt);
      if (mag > 0.1) this.targetFacing = Math.atan2(dx, dz);
      const prevFacing = this.facing;
      this.facing = dampAngle(this.facing, this.targetFacing, grounded ? 30 : 12, dt);
      // bank into turns
      let dYaw = this.facing - prevFacing;
      dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
      const bankTarget = Math.max(-0.32, Math.min(0.32, -(dYaw / Math.max(dt, 1e-4)) * 0.05 * Math.min(1, hs / T.RUN)));
      this.bank = damp(this.bank || 0, grounded ? bankTarget : bankTarget * 0.4, 10, dt);
    } else if (this.mode === 'trapped') {
      this.vel.x = 0; this.vel.z = 0;
    } else if (this.mode === 'slide') {
      if (this.dustDashing) {
        // The final partial frame covers only the remaining burst distance.
        const fraction = Math.min(dt, this.dustDashT) / Math.max(dt, 1e-9);
        this.vel.x = this.dustVX * fraction; this.vel.z = this.dustVZ * fraction; this.vel.y = 0;
        this.invulnT = Math.max(this.invulnT, Math.min(dt, this.dustDashT));
        this.dustTrailT = (this.dustTrailT || 0) - dt;
        if (this.dustTrailT <= 0) { this.dustTrailT = .04; this.game.fx?.smokeCard?.(this.pos.x, this.pos.y + .35, this.pos.z, { vx: -this.dustVX * .2, vz: -this.dustVZ * .2, size: .3, life: .18, colors: [0x9b9ba3, 0xc1c1c8], grow: .4, alpha: .5 }); }
      } else {
        this.slideT += dt;
        const f = this.forward;
        const k = this.slideT < 0.28 ? 1 : Math.max(0, 1 - (this.slideT - 0.28) / 0.22);
        const sp = T.SLIDE_SPEED * k + (mag > 0.1 ? 3 : 0) * (1 - k);
        // gentle steering
        if (mag > 0.1) this.facing = dampAngle(this.facing, Math.atan2(dx, dz), 3, dt);
        this.vel.x = f.x * sp; this.vel.z = f.z * sp;
        if (this.slideT % 0.05 < dt && grounded) this.game.fx?.dust(this.pos.x - f.x * 0.4, this.pos.y, this.pos.z - f.z * 0.4, { count: 1, size: 0.34, color: this._dustColor(), speed: 1.2, dirX: -f.x * 1.5, dirZ: -f.z * 1.5 });
        if (this.slideT >= T.SLIDE_TIME || !grounded) this._endSlide();
      }
    } else if (this.mode === 'flop') {
      this.flopT += dt;
      this.vel.x = 0; this.vel.z = 0;
      if (this.flopPhase === 'wind') {
        this.vel.y = 1.2;
        if (this.flopT > 0.2) { this.flopPhase = 'fall'; this.flopT = 0; this.vel.y = -T.FLOP_SPEED; audio.play('sfx_nobu_flop_whistle'); }
      } else if (this.flopPhase === 'fall') {
        this.vel.y = -T.FLOP_SPEED;
      } else if (this.flopPhase === 'land') {
        if (this.flopT > 0.32) { this.mode = 'normal'; this.flopPhase = null; }
      }
    }

    // ---- jumping ----
    if (this.jumpBuffer > 0 && (this.mode === 'normal' || this.mode === 'slide')) {
      if (grounded || this.coyote > 0) {
        const moon = !!this.moonHold?.charged && input.held('slide');
        if (this.moonHold) cancelMoonCharge(this);
        const fromSlide = this.mode === 'slide';
        if (fromSlide) this._endSlide(true);
        const longJump = fromSlide && !moon && this._slideJumpCarries();
        this._jump(moon ? MOON_JUMP.speed : T.JUMP, moon ? 'sfx_nobu_moon_launch' : longJump ? 'sfx_nobu_jump_long' : 'sfx_nobu_jump');
        if (moon) { this.game.fx?.shock(this.pos.x, this.pos.y+.03, this.pos.z, { radius: 2.2, color: 0xffdf7b, life: .5 }); }
        if (fromSlide) {
          const f = this.forward;
          this.vel.x = f.x * T.SLIDE_JUMP_SPEED; this.vel.z = f.z * T.SLIDE_JUMP_SPEED;
          if (this._slideJumpCarries()) this.airCarry = T.SLIDE_JUMP_SPEED;
        }
      } else if (this.canDouble && this.mode === 'normal') {
        this._airJump();
      } else if (this.mode === 'normal' && !this.ride && this.abilities.glide) {
        // Tail Glide: out of air jumps, press jump again and hold it to helicopter down slowly
        this.glideOn = true;
        this.jumpBuffer = 0;
        audio.play('sfx_whoosh');
      }
    }
    // variable jump height
    if (!input.held('jump') && this.vel.y > 0 && !this.jumpCut && this.mode === 'normal') {
      this.vel.y *= 0.55;
      this.jumpCut = true;
    }

    // ---- gravity (with a little hang time at the apex while jump is held) ----
    let falling = null, lift = 0;
    if (this.mode !== 'flop' && !(this.airDashT > 0) && !this.dustDashing) {
      let g = T.GRAVITY * (this.vel.y < 0 ? T.FALL_MULT : 1);
      if (!grounded && input.held('jump') && Math.abs(this.vel.y) < 2.2 && !this.jumpCut) g *= 0.55;
      this.vel.y = Math.max(-T.MAX_FALL, this.vel.y - g * dt);
      falling = this.vel.y; lift = liftFor(g, dt);
    }
    if (this.airDashT > 0) this.vel.y = 0;
    if (grounded || this.mode !== 'normal' || !input.held('jump')) this.glideOn = false;
    this.gliding = !!this.glideOn && this.vel.y < 0;
    if (!this.gliding && this._glideLoop) { this._glideLoop = false; audio.stopLoop?.('nobu_glide', 0.15); }
    if (this.gliding) {
      this.vel.y = Math.max(this.vel.y, -2.4);
      this.glideSfx = (this.glideSfx || 0) - dt;
      // A keyed 2D loop while a sample is loaded; the old periodic gust otherwise.
      this._glideLoop = !!audio.loop?.('sfx_nobu_glide_loop', { key: 'nobu_glide' });
      if (!this._glideLoop && this.glideSfx <= 0) { this.glideSfx = 0.32; audio.play('gust'); }
      if (Math.random() < dt * 10) this.game.fx?.puff(this.pos.x, this.pos.y + 0.6, this.pos.z, { count: 1, size: 0.22, color: 0xffffff, up: -1.2, speed: 1.6, life: 0.3, grow: 1 });
    }

    // ---- bite timing ----
    if (this.biteT >= 0) {
      const before = this.biteT;
      this.biteT += dt / T.BITE_TIME;
      // The jaws close at 0.42 of the bite: nothing bitten by then is a miss.
      if (before < 0.42 && this.biteT >= 0.42 && !this.biteConnected) audio.play('sfx_nobu_bite_miss');
      if (this.biteT >= 1) { this.biteT = -1; this.biteCooldown = 0.08; }
    }

    applyBossFling(this, dt);
    // ---- physics (substeps keep thin platforms solid at fall speed) ----
    // Only a free fall is corrected: not a glide, a dash, a boss fling or the fastest fall.
    this.body.lift = this.vel.y === falling && falling > -T.MAX_FALL ? lift : 0;
    this.prevY = this.pos.y;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    const wasGrounded = this.body.grounded;
    rideGround(this.body, stage.world);
    // external push (boss wind gusts, suction): moved through collision like normal velocity, cleared each frame
    const noPush = this.mode === 'dead' || this.mode === 'trapped';
    const px = noPush ? 0 : this.pushX || 0, pz = noPush ? 0 : this.pushZ || 0;
    this.vel.x += px; this.vel.z += pz;
    const preX = this.pos.x, preZ = this.pos.z;
    for (let i = 0; i < steps; i++) moveBody(stage.world, this.body, h);
    this.vel.x -= px; this.vel.z -= pz;
    if (rideF && this.ride.sp > 3 && (this.ride.meshKind !== 'raft' || wasGrounded)) {
      // the ride rammed something solid: crash (a mask or god mode just hops it over)
      const moved = (this.pos.x - preX) * rideF.x + (this.pos.z - preZ) * rideF.z;
      this.ride.stuck = moved < this.ride.sp * dt * 0.3 ? (this.ride.stuck || 0) + dt : 0;
      if (this.ride.stuck > 0.1) {
        this.ride.stuck = 0;
        if (this.ride.meshKind !== 'raft') this.hurt('flat');
        if (this.mode !== 'dead') { this.vel.y = 11; this.body.grounded = false; this.ride.speedK = 0.4; }
      }
    }
    this.pushX = 0; this.pushZ = 0;
    if (wasGrounded && !this.body.grounded && this.vel.y <= 0) this.canDouble = true; // walked off a ledge
    if (this.body.grounded) { this.airBiteUsed = false; this.canDouble = false; }
    // remember solid footing (track floor or level blocks, not crumbling/moving platforms) for god-mode pit rescues
    const gr = this.body.ground;
    if (this.body.grounded && gr && (gr.kind === 'track' || (gr.kind === 'static' && !gr.ref))) {
      (this.lastSafe ||= new THREE.Vector3()).copy(this.pos);
      if (!stage.risingHazards?.some((h) => h.covers(this.body.s ?? 0))) (this.lastDry ||= new THREE.Vector3()).copy(this.pos);
    }

    // ---- idle timer ----
    const hs = Math.hypot(this.vel.x, this.vel.z);
    // little dust kicks from the paws at full run
    this.stepT = (this.stepT || 0) - dt;
    if (this.mode === 'normal' && this.body.grounded && hs > T.RUN * 0.7 && this.stepT <= 0) {
      this.stepT = 0.2;
      this.game.fx?.dust(this.pos.x - (this.vel.x / hs) * 0.3, this.pos.y, this.pos.z - (this.vel.z / hs) * 0.3, { count: 1, size: 0.2, color: this._dustColor(), speed: 0.6, life: 0.35 });
    }
    if (this.mode === 'normal' && this.body.grounded && hs < 0.3 && this.biteT < 0) this.idleTime += dt;
    else this.idleTime = 0;
    // after a while, turn to look at the camera like a proper 90s mascot
    if (this.idleTime > 3.0 && camBasis.toCamera !== undefined) this.targetFacing = camBasis.toCamera;
    this._breathSounds(dt, hs);

    // ---- interactions + hazards ----
    this._interact(stage);
    if (this.dustDashing) { this.dustDashT = Math.max(0, this.dustDashT - dt); if (this.dustDashT < 1e-9) this.dustDashT = 0; if (!this.dustDashT) this.slideT = T.SLIDE_TIME - DUST_DASH.slideRemaining; }
    // secret warp pits: drop in at just the right spot and get whisked away instead of falling to your doom
    const warp = stage.track && this.mode !== 'dead' && this.pos.y < stage.track.heightAt(this.body.s ?? 0) - 3 && stage.track.secretAt(this.body.s ?? 0, this.body.u ?? 0);
    if (warp && this.game.session?.secretWarp(warp)) { this._animate(dt); return; }
    if (this.pos.y < stage.killYAt(this.pos, this.body) && this.mode !== 'dead') {
      const wy = stage.track?.waterAt(this.body.s ?? 0);
      const type = wy != null && stage.waterDeath && !this.god ? stage.waterDeath : 'fall';
      // Water splashes (it used to play `land`). A splash death plays the splash itself.
      if (wy != null) { this.game.fx?.splash(this.pos.x, wy, this.pos.z); if (type !== 'splash') audio.play('sfx_nobu_splash'); }
      if (!anchorSave(this, stage)) this.die(type);
    }

    this._animate(dt);
    this._updateShadow(stage);
  }

  _approach(tx, tz, maxDelta) {
    const ex = tx - this.vel.x, ez = tz - this.vel.z;
    const d = Math.hypot(ex, ez);
    if (d <= maxDelta || d < 1e-5) { this.vel.x = tx; this.vel.z = tz; }
    else { this.vel.x += (ex / d) * maxDelta; this.vel.z += (ez / d) * maxDelta; }
  }

  _jump(v, sound = 'sfx_nobu_jump') {
    this.airDashT = 0;
    this._refillAirDash();
    this.vel.y = v * (this.ride?.hop ?? 1);
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.jumpCut = false;
    this.canDouble = true;
    this.jumpT = 0;
    if (this.body.grounded) this.game.fx?.dust(this.pos.x, this.pos.y, this.pos.z, { count: 3, size: 0.24, color: this._dustColor(), speed: 1.8 });
    this.body.grounded = false;
    audio.play(sound);
  }

  // Double jump, and the crown's third jump. Each one spends one of maxAirJumps.
  _airJump() {
    this.clearConed();
    this.airJumps--;
    this.airDashT = 0;
    this._refillAirDash();
    this.jumpBuffer = 0;
    this.vel.y = TUNING.DOUBLE_JUMP;
    this.jumpCut = false;
    this.flipT = 0;
    this.jumpT = 0;
    audio.play('sfx_nobu_jump_double');
    this.game.fx?.puff(this.pos.x, this.pos.y + 0.1, this.pos.z, { count: 5, size: 0.3, color: 0xffffff, up: -1.5, speed: 2.2, life: 0.4, grow: 1 });
    this.game.fx?.shock(this.pos.x, this.pos.y - 0.05, this.pos.z, { radius: 1.1, life: 0.3, k: 0.6, color: 0xeaf6ff });
  }

  _dustColor() { return this.game.stage?.theme?.dust ?? 0xf0e8d8; }

  // External bounce (enemy stomp, backpack, trampoline). Holding jump bounces higher.
  bounce(v, { allowCut = true } = {}) {
    if (this.mode === 'dead') return;
    if (this.mode === 'flop') { this.mode = 'normal'; this.flopPhase = null; }
    this.vel.y = input.held('jump') ? v * 1.15 : v;
    this.jumpCut = !allowCut || !input.held('jump') ? true : false;
    this.canDouble = true;
    this.jumpT = 0;
    this.body.grounded = false;
    this.body.ground = null;
  }

  _startBite() {
    if (this.conedT > 0) return;
    this.biteT = 0;
    this.bitten = new Set();
    this.biteConnected = false;
    audio.play('sfx_nobu_bite');
    const f = this.forward;
    this.vel.x += f.x * 3; this.vel.z += f.z * 3;
    if (!this.body.grounded && !this.airBiteUsed) {
      this.vel.y = Math.max(this.vel.y, 3.2);
      this.airBiteUsed = true;
    }
    this.idleTime = 0;
  }

  _moonCharged() {
    audio.play('sfx_pickup_chime');
    this.game.fx?.shock(this.pos.x, this.pos.y+.03, this.pos.z, { radius: 1.5, color: 0xffdf7b, life: .5 });
    this.game.fx?.sparkle(this.pos.x, this.pos.y+.5, this.pos.z, { count: 12, color: 0xffdf7b, speed: 2, size: .25 });
  }

  _startSlide(dir) {
    this.mode = 'slide';
    this.slideT = 0; this.dustDashUsed = false;
    this.facing = this.targetFacing = dir;
    this.body.h = 0.75;
    this.bitten = new Set();
    audio.play('sfx_nobu_slide_start');
  }

  _endSlide(intoJump = false) {
    this.dustDashT = 0;
    // stand back up only if there is headroom
    const w = this.game.stage.world;
    const hits = w.query(this.pos.x - 0.3, this.pos.y + 0.76, this.pos.z - 0.3, this.pos.x + 0.3, this.pos.y + 1.3, this.pos.z + 0.3, []);
    if (hits.length && !intoJump) { this.slideT = 0.3; return; }
    this.mode = 'normal';
    this.body.h = 1.3;
    const arming = this.abilities.zoom && input.held('slide') && !intoJump;
    if (!intoJump && !(arming && !this.zoomArmed)) audio.play('sfx_nobu_slide_end');
    if (arming) {
      if (!this.zoomArmed) { audio.play('sfx_nobu_zoomies_arm'); this.game.ui.tutorial('zoom'); }
      this.zoomArmed = true;
    }
  }

  _startDustDash() {
    if (!this.abilities.dustDash || this.mode !== 'slide' || !this.body.grounded || this.ride || this.slideT >= TUNING.SLIDE_TIME || this.dustDashUsed || this.dustDashCool > 0 || this.conedT > 0) return false;
    this.dustDashT = DUST_DASH.time; this.dustDashCool = DUST_DASH.cooldown; this.dustDashUsed = true;
    const f = this.forward; this.dustVX = f.x * DUST_DASH.speed; this.dustVZ = f.z * DUST_DASH.speed;
    this.vel.set(this.dustVX, 0, this.dustVZ); this.bitten = new Set(); this.biteT = -1;
    this.invulnT = Math.max(this.invulnT, DUST_DASH.time); this.dustTrailT = 0;
    audio.play('sfx_nobu_dust_dash');
    this._clearDustFov();
    const cam = this.game.camera?.cam;
    if (cam) { this.dustFov = { cam, base: cam.fov, time: .2 }; cam.fov += 4; cam.updateProjectionMatrix(); }
    return true;
  }

  _clearDustFov() {
    const boost = this.dustFov; if (!boost) return;
    if (Math.abs(boost.cam.fov - boost.base - 4) < 1e-6) { boost.cam.fov = boost.base; boost.cam.updateProjectionMatrix(); }
    this.dustFov = null;
  }
  _advanceDustFov(dt) { if (this.dustFov && (this.dustFov.time -= dt) <= 0) this._clearDustFov(); }

  _dustContact(e) {
    if (typeof e.onDash === 'function') {
      // A shape-specific boss may decline a broad AABB contact. Retry it on
      // later dash frames rather than consuming the hit at the box's corner.
      if (e.onDash(this) !== false) this.bitten.add(e);
      return true;
    }
    let action;
    if (e.kind === 'dustwall' && typeof e.contact === 'function') action = e.contact;
    else if (e.maxHp !== undefined) action = () => {}; // Bosses explicitly opt into onDash.
    else if (typeof e.flip === 'function' && typeof e.onFlop === 'function') action = e.onFlop;
    else if (typeof e.onSlide === 'function') action = e.onSlide;
    if (!action) return false;
    this.bitten.add(e); action.call(e, this); return true;
  }

  // Mega Bark: a blast of sound in front of Nobu that knocks enemies over, breaks backpacks and cracks Bark Rocks.
  // Spell Bark widens and lengthens it. Bosses opt in explicitly through acceptsBark; other bosses remain skipped.
  _bark() {
    const spell = this.gear.spell_bark;
    const B = spell || BARK_BASE;
    this.barkCool = B.cooldown_s;
    this.barkT = 0;
    audio.play(spell ? 'sfx_nobu_bark_spell' : 'sfx_nobu_bark');
    const f = this.forward, p = this.pos, fx = this.game.fx;
    for (let i = 1; i <= B.rings; i++) fx?.shock(p.x + f.x * i * B.ring_step_m, p.y + 0.7, p.z + f.z * i * B.ring_step_m, { radius: 0.7 + i * 0.6, color: B.color, life: 0.3 + i * 0.05, k: 0.7 });
    fx?.puff(p.x + f.x * 0.9, p.y + 1.0, p.z + f.z * 0.9, { count: 4, size: 0.35, color: spell ? B.color : 0xffffff, speed: 3, up: 0 });
    this.game.camera.shake(0.25, 0.2);
    for (const e of this.game.stage.entities) {
      if (e.dead || e === this || (e.maxHp !== undefined && (e.acceptsBark !== true || spell?.skip_bosses === true))) continue;
      const dx = e.pos.x - p.x, dz = e.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d > B.range_m || d < 0.05 || Math.abs(e.pos.y - p.y) > B.y_tol_m) continue;
      if ((dx * f.x + dz * f.z) / d < B.cone_dot) continue;
      if (e.onBark) { e.onBark(this); continue; }
      if (!e.interactive || e.kind === 'rug' || (e.kind === 'cat' && d < 3.5)) continue;
      e.onExplosion?.({ pos: p });
    }
    // A paid replacement cannot remove a mandatory earned move. Only bosses
    // explicitly providing this callback receive the independently bounded
    // base bark; the Spell Bark loop above continues to skip every boss.
    if (spell?.skip_bosses !== true || !save.beatenOf(3) || this.earnedBossBarkCool > 1e-9) return;
    const base = BARK_BASE;
    for (const e of this.game.stage.entities) {
      if (e.dead || e.maxHp === undefined || typeof e.onEarnedBark !== 'function') continue;
      const dx = e.pos.x-p.x, dz = e.pos.z-p.z, distance = Math.hypot(dx,dz);
      if (distance < .05 || distance > base.range_m || Math.abs(e.pos.y-p.y)>base.y_tol_m || (dx*f.x+dz*f.z)/distance<base.cone_dot) continue;
      if (e.onEarnedBark(this) !== false) this.earnedBossBarkCool = base.cooldown_s;
    }
  }

  _refillAirDash() {
    const spec = this.gear.air_dash;
    this.dashCharges = spec ? spec.charges_per_jump : 0;
  }

  // The long jump is off wherever a clock is recorded or a pattern was authored without it: time
  // trials (boards, TRIAL_TARGETS), Box Gauntlets (bestMs, box patterns), Boss Rush (bestMs) and
  // every boss fight (the Speed medal clock).
  _slideJumpCarries() {
    const s = this.game?.session;
    return !(s?.trial || s?.rush || s?.def?.gauntlet || s?.phase === 'boss');
  }

  // One horizontal burst. vel.y stays 0 until the timer ends, or until a jump or landing cancels it.
  _startAirDash() {
    const spec = this.gear.air_dash;
    if (!spec || this.dashCharges <= 0 || this.body.grounded || this.airDashT > 0) return;
    this.dashCharges -= 1;
    this.airCarry = 0;
    this.airDashT = spec.dash_time_s;
    const speed = spec.distance_m / Math.max(0.05, spec.dash_time_s);
    const f = this.forward;
    this.dashVX = f.x * speed;
    this.dashVZ = f.z * speed;
    this.vel.x = this.dashVX;
    this.vel.z = this.dashVZ;
    this.vel.y = 0;
    audio.play('sfx_nobu_air_dash');
  }

  _startFlop() {
    this.airCarry = 0;
    this.mode = 'flop';
    this.flopPhase = 'wind';
    this.flopT = 0;
    this.biteT = -1;
    audio.play('sfx_nobu_flop_windup');
  }

  _onLand(solid, impact, wasGrounded) {
    this.airCarry = 0;
    if (this.mode === 'flop' && this.flopPhase === 'fall') this.clearConed();
    if (!wasGrounded) {
      this.airDashT = 0;
      this._refillAirDash();
    }
    if (solid.ref && solid.ref.onLand) {
      const handled = solid.ref.onLand(this, impact);
      if (handled) return;
    }
    if (wasGrounded) return;
    this.landT = 0;
    this.landImpact = clamp(-impact / 14, 0.3, 1.2);
    if (this.mode === 'flop' && this.flopPhase === 'fall') {
      this.flopPhase = 'land';
      this.flopT = 0;
      this.vel.y = 0;
      audio.play('sfx_nobu_flop_impact');
      this.game.onFlop(this.pos.clone());
      return;
    }
    if (impact < -6) {
      // Hard and normal landings also put a paw down on the surface; soft hops only get the light thud.
      audio.play(impact < -14 ? 'sfx_nobu_land_hard' : 'sfx_nobu_land');
      this._footstep(impact < -14 ? 1 : 0.8);
      const n = impact < -14 ? 7 : 4;
      this.game.fx?.dust(this.pos.x, this.pos.y, this.pos.z, { count: n, size: impact < -14 ? 0.36 : 0.28, color: this._dustColor(), speed: 2.6 });
    } else if (impact < -2.5) audio.play('sfx_nobu_land_soft');
  }

  // One paw on whatever Nobu stands on (SOUND_ARCHITECTURE.md §8.1-8.2).
  _footstep(volume) {
    const stage = this.game.stage;
    if (!stage) return;
    audio.play(stepId(surfaceFor(stage, this.body)), 1, { volume });
  }

  // ---------- interactions ----------
  _interact(stage) {
    const p = this.pos;
    const pbox = {
      min: { x: p.x - 0.36, y: p.y, z: p.z - 0.36 },
      max: { x: p.x + 0.36, y: p.y + this.body.h, z: p.z + 0.36 },
    };
    const biting = !(this.conedT > 0) && this.biteT >= 0.1 && this.biteT <= 0.75;
    const f = this.forward;
    const bx = p.x + f.x * 0.75, by = p.y + 0.75, bz = p.z + f.z * 0.75;
    const sliding = this.mode === 'slide' || (!!this.ride && this.mode === 'normal');
    const biteR = this.biteRange;
    for (const e of stage.entities) {
      if (e.dead || !e.interactive || !e.box) continue;
      if (Math.abs(e.pos.z - p.z) > 8) continue;
      const eb = e.box;
      if (this.dustDashing && !this.bitten.has(e) && overlaps(pbox, eb) && this._dustContact(e)) {
        if (this.dead) return;
        continue;
      }
      if (biting && !this.bitten.has(e) && (sphereBox(bx, by, bz, biteR, eb) || sphereBox(p.x, p.y + 0.7, p.z, 0.75, eb))) {
        this.bitten.add(e);
        if (e.onBite) {
          this.biteConnected = true;
          // Targets play their own reaction; a truthy return asks for the bite's own crunch too.
          if (e.onBite(this)) audio.play('sfx_nobu_bite_hit', 1, { pos: e.pos });
        }
        if (this.mode === 'dead') return;
        continue;
      }
      if (!overlaps(pbox, eb)) continue;
      if (sliding && !this.bitten.has(e) && e.onSlide) {
        this.bitten.add(e);
        e.onSlide(this);
        continue;
      }
      if (this.vel.y < 0 && this.prevY >= eb.max.y - 0.4 && e.onStomp) {
        e.onStomp(this);
      } else if (e.onTouch) {
        e.onTouch(this);
      }
      if (this.mode === 'dead') return;
    }
  }

  // ---------- damage ----------
  trap(sec) {
    if (this.dead || this.frozen || this.invulnT > 0 || this.invincible || !(sec > 0)) return false;
    if (this.moonHold) cancelMoonCharge(this);
    this.bossFling = null;
    this.hang = null;
    this.mode = 'trapped'; this.trapT = sec; this.trapElapsed = 0;
    this.vel.x = 0; this.vel.z = 0; this.biteT = -1;
    this.airDashT = 0; this.dustDashT = 0; this.flopPhase = null;
    this.body.h = 1.3;
    return true;
  }
  cone(sec) {
    if (this.dead || this.frozen || this.invulnT > 0 || this.invincible || !(sec > 0)) return false;
    if (this.god) { this._godHit(false); return false; }
    const s = this.game.session;
    if (s?.mask > 0) {
      s.setMask(s.mask - 1); this._reportHurt(); audio.play('sfx_mask_lost'); audio.play('sfx_nobu_hurt');
      return true;
    }
    this.conedT = sec; this.biteT = -1;
    this.deathCone.position.set(0, 1.15, 0.12);
    this.deathCone.visible = true;
    this.game.ui?.setConed?.(true);
    return true;
  }
  clearConed() {
    this.conedT = 0;
    if (this.deathCone && this.deathType !== 'cone') this.deathCone.visible = false;
    this.game.ui?.setConed?.(false);
  }
  _reportHurt() {
    const s = this.game.session;
    if (s?.onPlayerHurt) s.onPlayerHurt();
    else s?.boss?.onPlayerHurt?.();
  }
  // Returns true if the hit landed (mask absorbed it or Nobu died).
  hurt(type = 'angel', fromX, fromZ) {
    if (this.mode === 'dead' || this.invulnT > 0 || this.invincible || this.frozen) return false;
    this.airCarry = 0;
    const s = this.game.session;
    if (this.god) { this._godHit(!(s?.mask > 0) && !(this.gear.damage_guard && this.guardCharges > 0)); return false; }
    if (this.moonHold) cancelMoonCharge(this);
    this.hang = null;
    if (s && s.mask > 0) {
      s.setMask(s.mask - 1);
      this.invulnT = 1.7;
      audio.play('sfx_mask_lost'); audio.play('sfx_nobu_hurt');
      this.game.camera.shake(0.35, 0.3);
      this.game.hitFeedback?.('maskLost');
      if (fromX !== undefined) {
        const dx = this.pos.x - fromX, dz = this.pos.z - fromZ;
        const d = Math.hypot(dx, dz) || 1;
        this.vel.x = (dx / d) * 6; this.vel.z = (dz / d) * 6;
      }
      if (this.body.grounded) this.vel.y = 6;
      this._reportHurt();
      return true;
    }
    // Mask first, then the Golden Collar, then death. Pits and crushers call die() and skip this.
    const guard = this.gear.damage_guard;
    if (guard && this.guardCharges > 0) {
      this.guardCharges -= 1;
      this.invulnT = guard.invuln_s;
      audio.play('sfx_mask_lost'); audio.play('sfx_nobu_hurt');
      this.game.camera.shake(0.35, 0.3);
      this.game.hitFeedback?.('maskLost');
      if (fromX !== undefined) {
        const dx = this.pos.x - fromX, dz = this.pos.z - fromZ;
        const d = Math.hypot(dx, dz) || 1;
        this.vel.x = (dx / d) * guard.knockback;
        this.vel.z = (dz / d) * guard.knockback;
      }
      if (this.body.grounded) this.vel.y = 6;
      this.game.accessories?.flashCollar(false);
      this._paintGear();
      this._reportHurt();
      return true;
    }
    this.die(type);
    return true;
  }

  // Spawn and checkpoints call this. A collar equipped mid-level stays empty until one of them.
  rechargeGuard() {
    const guard = this.gear.damage_guard;
    this.guardCharges = guard ? guard.guard_charges : 0;
    this._equippedNeck = this.game?.loadout?.cosmeticSlots()?.neck || null;
    this._paintGear();
  }

  // Wardrobe changes apply immediately. The guard refills only on spawn; a pause equip starts at 0.
  // Putting the clown collar on does not grant a dash. Jump and landing do. Taking it off drops any charge.
  applyGear({ refill = false } = {}) {
    const prev = this._equippedNeck || null;
    dressNobuModel(this.model, this.game?.loadout);
    const neck = this.game?.loadout?.cosmeticSlots()?.neck || null;
    const guard = this.gear.damage_guard;
    if (!guard) this.guardCharges = 0;
    else if (refill) this.guardCharges = guard.guard_charges;
    else if (prev !== 'nobu_golden_collar') this.guardCharges = 0;
    const hadDash = prev === 'nobu_clown_collar' && !!this.gear.air_dash;
    if (!this.gear.air_dash || !hadDash) this.dashCharges = 0;
    this._equippedNeck = neck;
    this._paintGear();
  }

  _paintGear() {
    if (this.model?.gearHat) this.model.gearHat.visible = this.deathType !== 'cone';
    if (this.invulnT > 0 || this.invincible) return;
    setCollarGlow(this.model, this.guardCharges > 0);
  }

  // God mode tally for this level (game.js resets it when a level starts)
  resetGodTally() {
    this.godTally = createGodTally();
    this.game.ui?.godTally?.(this.godTally);
  }
  _godHit(lethal) {
    if (countGodHit(this.godTally, { lethal })) this.game.ui?.godTally?.(this.godTally);
  }

  // God mode: fell in a pit -> pop back up onto the last solid footing
  _rescue() {
    let to = this.lastSafe || this.pos;
    // Drowned with that footing under the flood too, or back before it: go to the dry ground before the
    // flood, with the liquid down again as after a respawn, or he could never get through.
    const stage = this.game.stage;
    if (stage?.risingHazards?.length) {
      const s = stage.track.project(to.x, to.z).s, at = stage.track.project(this.pos.x, this.pos.z).s;
      const flood = stage.risingHazards.find((h) => (h.covers(s) ? h.drowns(s, to.y) : h.drowns(at, this.pos.y)));
      if (flood) { flood.onRespawn(); to = this.lastDry || to; this.lastSafe?.copy(to); }
    }
    this.popBack(to);
  }

  // Out of the pit or the water and back over `to`. Whoever calls it decides what that costs.
  popBack(to) {
    this.game.fx?.puff(this.pos.x, this.pos.y, this.pos.z, { count: 8, size: 0.4, color: 0xffe68a, up: 2, speed: 2, life: 0.6 });
    this.pos.set(to.x, to.y + 0.6, to.z);
    this.vel.set(0, 6, 0);
    this.body.grounded = false;
    this.body.ground = null;
    if (this.mode === 'slide') this.body.h = 1.3;
    this.mode = 'normal';
    this.flopPhase = null;
    this.canDouble = true;
    this.invulnT = 1;
    this.game.fx?.sparkle(this.pos.x, this.pos.y + 0.5, this.pos.z);
    audio.play('sfx_nobu_respawn');
  }

  die(type = 'angel') {
    if (this.moonHold) cancelMoonCharge(this);
    this.bossFling = null;
    this._clearDustFov(); this.dustDashT = 0;
    if (this.mode === 'dead') return;
    if (this.god) { this._godHit(true); if (type === 'fall') this._rescue(); return; }
    this.hang = null;
    this._reportHurt();
    this.clearConed();
    if (this.mode === 'slide') this.body.h = 1.3;
    this.mode = 'dead';
    this._stopLoops();
    this.deathType = type;
    this.deathT = 0;
    this.biteT = -1;
    this.vel.x = 0; this.vel.z = 0;
    if (type !== 'fall') this.vel.y = 0;
    this.game.camera.shake(type === 'fall' ? 0.1 : 0.45, 0.35);
    this._deathSound(type);
    if (type === 'puff') {
      this.game.fx?.puff(this.pos.x, this.pos.y + 0.5, this.pos.z, { count: 16, size: 0.7, color: 0xdddddd, up: 2, speed: 3, life: 1.1 });
    }
    if (type === 'angel' || type === 'puff') {
      this.wings.visible = true; this.halo.visible = true;
    }
    if (type === 'cone') this.deathCone.visible = true;
    if (type === 'flat') this.stars.visible = true;
    if (type === 'rug') this._rugFly = 0;
    this.game.onPlayerDeath(type);
  }

  // Each death type has its own sting; puff and anything unknown use the generic one.
  _deathSound(type) {
    if (type === 'splash') { audio.play('sfx_nobu_splash'); audio.play('sfx_nobu_death'); return; }
    audio.play(DEATH_SOUNDS[type] || 'sfx_nobu_death');
  }

  _updateDeath(dt) {
    this.deathT += dt;
    const t = this.deathT;
    if (this.deathType === 'fall') {
      this.vel.y = Math.max(-TUNING.MAX_FALL, this.vel.y - TUNING.GRAVITY * dt);
      this.pos.y += this.vel.y * dt;
      this.pos.x += this.vel.x * dt;
    }
    if (this.deathType === 'angel' || this.deathType === 'puff') {
      this.model.root.position.y = t * 1.3;
      this.model.setOpacity?.(Math.max(0.15, 0.85 - t * 0.35));
      this.wings.children.forEach((w, i) => { w.rotation.y = (i ? -1 : 1) * (0.5 + Math.sin(t * 16) * 0.5); });
      this.root.visible = !(this.deathType === 'puff' && t < 0.35);
    }
    if (this.deathType === 'cone') {
      const k = Math.min(1, t / 0.35);
      this.deathCone.position.y = 1.15 + (1 - k) * 3;
      this.deathCone.rotation.z = Math.sin(t * 3) * 0.08;
    }
    if (this.deathType === 'flat') this.stars.rotation.y += dt * 5;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.facing;
  }

  // Ride defaults preserve the vacuum; per-span raft metadata is opt-in.
  setRide(cfg) { setPlayerRide(this, cfg); }

  victory() {
    if (this.mode !== 'victory') audio.play('sfx_nobu_victory_bark');
    this.mode = 'victory';
    this.vel.set(0, 0, 0);
  }

  // ---------- visuals ----------
  _animate(dt) {
    const st = {
      mode: this.mode === 'dead' ? 'dead' : this.mode === 'victory' ? 'victory' : this.mode,
      speed: Math.hypot(this.vel.x, this.vel.z),
      vy: this.vel.y,
      grounded: this.body.grounded,
      biteT: this.biteT,
      flipT: this.flipT,
      landT: this.landT, landImpact: this.landImpact,
      jumpT: this.jumpT,
      idleTime: this.idleTime,
      flopPhase: this.flopPhase, flopT: this.flopT,
      deathType: this.deathType, deathT: this.deathT,
      bank: this.bank || 0, skid: (this.skidT || 0) > 0,
      ride: !!this.ride,
      glide: !!this.gliding, zoom: !!this.zooming, barkT: this.barkT ?? 1,
    };
    if (this.ride && this.mode === 'normal') { st.speed = 0; st.idleTime = 0; }
    if (this.frozen && this.mode === 'normal') { st.speed = 0; st.grounded = true; }
    const pose = this.anim.update(dt, st);
    this._animSounds();
    if (this.moonHold?.time >= MOON_JUMP.tap) { pose.scaleY *= .8; pose.scaleXZ *= 1.1; }
    this.model.apply(pose);
    if (this.mode !== 'dead') {
      this.root.position.copy(this.pos);
      this.root.rotation.y = this.facing;
      this.model.root.position.y = this.ride ? this.ride.lift : 0;
      // tail-glide helicopter spin
      this.glideSpin = this.gliding ? (this.glideSpin || 0) + dt * 16 : 0;
      this.model.root.rotation.y = this.glideSpin;
    }
    // invulnerability blink / invincibility glow
    if (this.invincible) {
      const calm = reducedMotion(), k = 0.35 + (calm ? 0 : Math.sin(performance.now() / 60) * 0.25);
      const hue = (performance.now() / (calm ? 6000 : 600)) % 1;
      this.model.setTint?.(_col.setHSL(hue, 1, 0.5), k);
      this.root.visible = true;
    } else if (this.invulnT > 0) {
      this.root.visible = Math.floor(this.invulnT * (reducedMotion() ? 4 : 16)) % 2 === 0; // calm: 2 blinks a second, not 8
      this.model.setTint?.(0x000000, 0);
    } else if (this.mode !== 'dead') {
      this.root.visible = true;
      this.model.setTint?.(0x000000, 0);
    }
    this._paintGear();
  }

  // Footfalls and idle sounds the animator reported this frame.
  _animSounds() {
    const a = this.anim;
    const steps = a.footfall || 0;
    a.footfall = 0;
    if (steps && this.mode === 'normal' && this.body.grounded && !this.ride && !this.frozen) {
      const hs = Math.hypot(this.vel.x, this.vel.z);
      this._footstep(0.35 + 0.65 * clamp(hs / TUNING.RUN, 0, 1) + (this.zooming ? 0.15 : 0));
    }
    const idle = a.idleStarted;
    a.idleStarted = null;
    if (idle && !this.frozen) {
      const id = IDLE_SOUNDS[idle];
      if (id && (idle !== 'lookCam' || Math.random() < 0.5)) audio.play(id);
    }
  }

  // Zoomies loop and the after-run pant (§8.3). Loops are keyed 2D keep-alives.
  _breathSounds(dt, hs) {
    const running = this.mode === 'normal' && this.body.grounded && !this.ride && (hs > TUNING.RUN * 0.7 || this.zooming);
    const zoom = running && this.zooming;
    if (zoom) audio.loop?.('sfx_nobu_zoomies_loop', { key: 'nobu_zoom' });
    else if (this._zoomLoop) audio.stopLoop?.('nobu_zoom', 0.2);
    this._zoomLoop = zoom;
    const idle = this.mode === 'normal' && this.body.grounded && hs < 0.3 && !this.frozen;
    if (running) this.runTime = (this.runTime || 0) + dt;
    else if (!idle) this.runTime = Math.max(0, (this.runTime || 0) - dt * 0.5);
    if (idle && this.idleTime > 0.4 && (this.runTime || 0) >= 2.5) {
      this.runTime = 0; this.pantT = 3 + Math.random() * 2; this.pantVariant = Math.floor(Math.random() * 3);
    }
    if (this.pantT > 0) {
      this.pantT = idle ? this.pantT - dt : 0;
      if (this.pantT > 0) audio.loop?.('sfx_nobu_pant_loop', { key: 'nobu_pant', variant: this.pantVariant });
      else audio.stopLoop?.('nobu_pant', 0.3);
    }
  }

  _stopLoops() {
    if (this._glideLoop) audio.stopLoop?.('nobu_glide', 0.15);
    if (this._zoomLoop) audio.stopLoop?.('nobu_zoom', 0.15);
    if (this.pantT > 0) audio.stopLoop?.('nobu_pant', 0.15);
    this._glideLoop = this._zoomLoop = false; this.pantT = 0; this.runTime = 0;
  }

  _updateShadow(stage) {
    placeShadow(this.shadow, stage.world, this.pos.x, this.pos.y, this.pos.z);
  }

  _makeDeathProps() {
    // angel wings + halo
    const featherTex = canvasTex(64, 128, (g) => {
      g.fillStyle = '#fff';
      g.strokeStyle = '#c9c2e0'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(4, 8); g.quadraticCurveTo(64, 0, 60, 120); g.quadraticCurveTo(30, 90, 4, 8); g.fill(); g.stroke();
      for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(8 + i * 4, 10 + i * 18); g.lineTo(56, 30 + i * 20); g.stroke(); }
    });
    const wm = new THREE.MeshBasicMaterial({ map: featherTex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    this.wings = new THREE.Group();
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.12, 0.95, -0.2);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.7), wm);
      w.position.set(sx * 0.27, 0.1, 0);
      w.scale.x = sx;
      pivot.add(w);
      this.wings.add(pivot);
    }
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 8, 20), new THREE.MeshBasicMaterial({ color: 0xffd84a }));
    this.halo.rotation.x = Math.PI / 2;
    this.halo.position.y = 1.72;
    this.model.root.add(this.wings, this.halo);
    // cone of shame
    const coneGeo = new THREE.CylinderGeometry(0.62, 0.2, 0.55, 18, 1, true);
    const coneMat = new THREE.MeshLambertMaterial({ color: 0xd8d0ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide });
    this.deathCone = new THREE.Mesh(coneGeo, coneMat);
    this.deathCone.rotation.x = Math.PI / 2 - 0.25;
    this.deathCone.position.set(0, 1.15, 0.12);
    this.root.add(this.deathCone);
    // dizzy stars ring
    this.stars = new THREE.Group();
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), starMat);
      const a = (i / 5) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.45, 0.35, Math.sin(a) * 0.45);
      this.stars.add(s);
    }
    this.root.add(this.stars);
  }

  // Swap the model (pause menu toggle) while keeping death props attached.
  rebuildModel(kind) {
    this.model.root.remove(this.wings, this.halo);
    this.setModel(kind);
    this.model.root.add(this.wings, this.halo);
  }
}

const _col = new THREE.Color();
const DEATH_SOUNDS = Object.freeze({
  angel: 'sfx_nobu_death_angel', cone: 'sfx_nobu_death_cone', flat: 'sfx_nobu_death_flat',
  fall: 'sfx_nobu_death_fall', rug: 'sfx_nobu_death_rug', puff: 'sfx_nobu_death',
});
const IDLE_SOUNDS = Object.freeze({
  scratch: 'sfx_nobu_idle_scratch', yawn: 'sfx_nobu_idle_yawn', tailChase: 'sfx_nobu_idle_tail_snaps', lookCam: 'sfx_nobu_idle_sniff',
});
