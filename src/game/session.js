// A play session for one level: the path stage, then its boss arena (bonus stages end at a goal instead).
// Owns checkpoints (with Crash-style rollback on death), lives, tickets, masks, invincibility and stats.
import { makeNobuRing, placeNobuRing } from '../bosses/readability.js';
import { collectThreats } from '../bosses/threats.js';
import * as THREE from 'three';
import { ddaFor, armCheckpointPity } from './dda.js';
import { awardGauntlet, GAUNTLET_FIRST_CLEAR_TICKETS } from './gauntletRewards.js';
import {updateGauntletLook,clearGauntletLook} from '../player/gauntletLook.js';
import { updateSharedLook, clearSharedLook } from '../player/sharedLook.js';
import { sessionModes, remixAvailable, remixGateResult, applyRemixResult } from './remix.js';
import { masteryTrialMedal, trialMastery, mergeTrialMastery, perfectRun } from './mastery.js';
import { addBuddy } from '../entities/buddy.js';
import { BONUS_SCENERY } from '../world/bonusScenery.js';
import { Stage } from '../world/stage.js';
import { TicketSystem } from '../entities/tickets.js';
import { FX } from '../entities/fx.js';
import { Projectiles } from '../bosses/common.js';
import { bossDda, bossMedals, newBossRun } from '../bosses/medals.js';
import { BlueSphere, backpackModel } from '../entities/breakables.js';
import { Breakable } from '../entities/entity.js';
import { Enemy } from '../entities/enemies.js';
import { ConedDog } from '../entities/dogs.js';
import { CrumblePlatform, CrackedFloor, CoconutRoller } from '../entities/props.js';
import { FreezePack, TreatTray } from '../entities/secrets.js';
import { Backpack, ZippedBackpack } from '../entities/breakables.js';
import { LEVELS, levelDef, LEVEL_NAMES } from '../levels/registry.js';
import { preloadVictory } from './victoryPreload.js';
import { MASTERY_TEXT, LEVEL_INTRO, BOSS_TALK, BOSS_MEDAL_TEXT, SECTION_TEXT, VOICE_STING } from '../story/script.js';
import { rescueSpeech } from '../story/rescues.js';
import { createChain, refreshChain, chainPitch } from './rewards.js';
import { hitSessionChain, finishSessionChain, updateSessionChain, removeChainDrops } from './chain.js';
import { missesBySection, boundedMiss } from './hints.js';
import { SNACK_EXCLUDED, staticSnackPotential, applyRunResults, boneContext, snackTier } from './bones.js';
import { audio } from '../audio/audio.js';
// Registers the music director with the audio engine (side effect only; SOUND_ARCHITECTURE.md §6).
import '../audio/director.js';
import { save, START_LIVES } from '../core/save.js';
import { input } from '../core/input.js';
import { DEATH_FLOW, DEATH_CLOCK_SEC, RESPAWN_INVULN_SEC } from '../config/difficulty.js';
import { rand } from '../core/util.js';
import { hub } from '../hub/hubBridge.js';
import { Assets } from '../art/assets.js';
import { settleClear } from './clearSettlement.js';
import { bankAttempt, HUB_BOSSES, reportBossDefeat } from './hubRewards.js';
import { COCONUT_CAP_PER_CLEAR, rawTicketsForWhole, wholeTicketsFromRaw } from '../config/tickets.js';
import { TRIAL_TARGETS, trialMedal, fmtTime, trialLayout, trialVariant } from '../config/trials.js';
import { TrialGhost } from './ghost.js';
import { preparedRival, startLine } from './rivalMenu.js';
import { ghostRaces } from '../hub/ghostRaces.js';

// After a skipped death card, Jump and Bite presses are swallowed this long, so mashing through the card does not act.
const RESPAWN_GUARD_SEC = 0.3, RESPAWN_GUARD_ACTIONS = ['jump', 'bite', 'confirm'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PAUSE_POLL_MS = 100;
// Let the loading bar paint before the next synchronous build step. rAF stops in a
// hidden tab, so a short timeout also ends the wait.
const nextFrame = () => new Promise((r) => {
  const done = () => { clearTimeout(t); r(); };
  const t = setTimeout(done, 50);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(done);
});

export { TRIAL_TARGETS, trialMedal, fmtTime };

export { LEVEL_NAMES };

export const isPipelineSession = (session) => Number(session?.level) === 5 && session?.def?.bossKey === 'queen' && !session.rush;
// Remix is additive: its own settlement/retry machinery remains separate.
export const ownsAsyncLifecycle = (session) => !!(session?.remix || isPipelineSession(session) ||
  (session?.def?.goal && !session.def.bonus));

/** A new attempt's paid hundreds: the wallet's, or more if a hub sync lowered it without a spend. */
export function startingLifeLine(data) {
  return Math.max(Math.floor(Math.max(0, Number(data?.tickets) || 0) / 100), Math.floor(Number(data?.lifeLine) || 0));
}

export class Session {
  // Mirrored into the wallet (save.data.lifeLine) so the paid hundreds outlive this session.
  get lifeLine() { return this._lifeLine || 0; }
  set lifeLine(value) {
    const line = Math.max(0, Math.floor(Number(value) || 0));
    this._lifeLine = line;
    save.data.lifeLine = line;
  }

  constructor(game, level, options = {}) {
    this.game = game;
    this.level = level;
    this.def = levelDef(level);
    const modes = sessionModes(options);
    if (modes.remix && !remixAvailable(save.data, this.def)) throw new Error('Smog Remix is unavailable');
    Object.assign(this, modes);
    this.trialT = 0;
    this.gauntletT = 0;
    this.freezeT = 0;
    this.freezeMs = 0;       // clock time held by Freeze Packs this trial (informational, sent as score meta)
    this.deaths = 0;
    this.seq = 0;
    this.runSeed = (Math.random() * 2 ** 32) >>> 0;
    this.chain = createChain();
    this.mask = 0;
    this.invincibleT = 0;
    this.phase = 'level';
    this.levelTickets = 0;   // whole Tickets this attempt, after NOBU_TICKET_SCALE
    this.fieldRaw = 0;        // unscaled pickups other than coconuts; remainder is fieldRaw % scale
    this.coconutRaw = 0;      // unscaled coconut pickups accepted under the per-clear cap
    this.coconutSpawned = 0;  // coconuts launched this attempt; not rolled back on death
    this.coconutSeq = 0;
    this.collectedCoconuts = new Set();
    // The wallet's paid hundreds carry over (save.data.lifeLine): a hub sync that lowered the
    // wallet (a capped earn, a carry) is not a spend, so re-crossing that hundred pays no 1UP.
    save.holdWallet(this);
    this.lifeLine = startingLifeLine(save.data);
    this.pickupLives = 0;     // lives from 1UP pickups, not from Tickets (see _undoPickupLives)
    this.cappedLines = new Set(); // paid hundreds that gave no life: already at 99
    this.keptRounds = [];     // bonus rounds cleared this attempt: { tray, seq }
    this.stats = null;
    this.snack = { raw: 0, potential: 0 };
    this.freedIds = new Set();
    this.hiddenFound = false;
    this.deathsAtGate = null;
    this.godUsed = !!save.data.godMode;
    this.deathsAtCp = 0;
    this.busy = false;     // transitions / dialogue
    this.over = false;
    this.bossRun = null;
    this.bossClock = 0;
    this.bossDeaths = {};
    this.bossStageDeaths = 0;
    this.bossDdaUsed = false;
  }

  _lifecycleCurrent(stage = this.stage, epoch = this._lifecycleEpoch || 0) {
    return !ownsAsyncLifecycle(this) || (!this.disposed && !this.over && this.game.session === this &&
      (!stage || (this.stage === stage && this.game.stage === stage)) && epoch === (this._lifecycleEpoch || 0));
  }

  _pipelineCurrent(stage, boss, epoch) {
    // Reuse Queen's owned transitions for every Remix boss without changing the retry policy of the
    // ordinary Bird/Cat/Cone fights. Those sessions still stop once the game has retired them
    // (quit to the map or title, or a new level): their timers must not act on the next screen.
    if (!isPipelineSession(this) && !this.remix) return !this.disposed;
    return this._lifecycleCurrent(stage, epoch) && (!boss || this.boss === boss);
  }

  /** True once the game has retired this session, or an owned transition has been superseded. */
  _abandoned(stage, epoch) {
    return !!this.disposed || (ownsAsyncLifecycle(this) && !this._lifecycleCurrent(stage, epoch));
  }

  // Timers and fades keep running behind the pause menu and the feedback window (Game.hold), which
  // only stop update(). A transition waits here before it would swap the screen, load a stage or
  // start a dialogue under either.
  _paused() { return (this.game.state === 'pause' || !!this.game.held) && !this.disposed && this.game.session === this; }
  async _resumed() { while (this._paused()) await wait(PAUSE_POLL_MS); }
  /** Runs `fn` now, or once the pause menu has closed. Nothing runs if the session was retired meanwhile. */
  _whenResumed(fn) {
    if (this._paused()) { setTimeout(() => this._whenResumed(fn), PAUSE_POLL_MS); return; }
    if (!this.disposed) fn();
  }
  // Fade to black for a transition, then run `fn`. The fade covers the pause menu, so one that ends
  // under a menu opened meanwhile is lifted again until play resumes. A session retired before the
  // fade starts gets `retired` instead, and the screen is left alone.
  _afterFadeOut(fn, retired = () => {}) {
    if (this.disposed) { retired(); return; }
    if (this._paused()) { setTimeout(() => this._afterFadeOut(fn, retired), PAUSE_POLL_MS); return; }
    const ui = this.game.ui;
    ui.fade(1).then(() => {
      if (!this._paused()) { fn(); return; }
      ui.fade(0, 0);
      this._afterFadeOut(fn, retired);
    });
  }
  _fadeOut() { return new Promise((resolve) => this._afterFadeOut(resolve, resolve)); }

  _pipelineDelay(ms) {
    if (!isPipelineSession(this) && !this.remix) return wait(ms);
    return new Promise(resolve => {
      this._lifecycleWaiters ||= new Map();
      const timer = setTimeout(() => { this._lifecycleWaiters.delete(timer); resolve(); }, ms);
      this._lifecycleWaiters.set(timer, resolve);
    });
  }

  // The death card: resolves on its timer, or early when update() sees a skip press after skipAfterMs.
  // Owned sessions register it with the lifecycle waiters, so retiring the session still releases it.
  _deathCardDelay(ms, skipAfterMs) {
    return new Promise(resolve => {
      const owned = isPipelineSession(this) || this.remix;
      const card = { t: 0, skipAfterMs, done: () => {
        clearTimeout(timer);
        this._lifecycleWaiters?.delete(timer);
        if (this._deathCard === card) this._deathCard = null;
        resolve();
      } };
      const timer = setTimeout(card.done, ms);
      if (owned) (this._lifecycleWaiters ||= new Map()).set(timer, card.done);
      this._deathCard = card;
    });
  }

  // See DEATH_CLOCK_SEC: the gauntlet and boss-medal clocks stop for the death flow and pay its old cost up front.
  _chargeDeathClock(type) {
    const g = this.game, cost = type === 'fall' ? DEATH_CLOCK_SEC.fall : DEATH_CLOCK_SEC.other;
    if (this.def?.gauntlet && !this.busy && !g.ui.talking) this.gauntletT += cost;
    if (this.phase === 'boss' && this.bossRun && this.boss?.active && !this.boss.defeated && !this.busy) {
      this.bossRun.t += cost;
      this.bossClock = this.bossRun.t;
    }
  }

  _updateDeathCard(dt) {
    const card = this._deathCard;
    if (!card) return;
    card.t += dt * 1000;
    if (card.t >= card.skipAfterMs && (input.pressed('jump') || input.pressed('bite') || input.pressed('confirm'))) { this._cardSkipped = true; card.done(); }
  }

  _retirePipelineTransitions() {
    if (!isPipelineSession(this) && !this.remix) return;
    this._lifecycleEpoch = (this._lifecycleEpoch || 0) + 1;
    for (const [timer, resolve] of this._lifecycleWaiters || []) { clearTimeout(timer); resolve(); }
    this._lifecycleWaiters?.clear();
    // Animation promises otherwise wait forever after their arena stops updating.
    this.boss?.introResolve?.();
    if (this.boss) this.boss.introResolve = null;
    this.boss?.evolving?.resolve?.();
    if (this.boss) this.boss.evolving = null;
    const dialog = this._goalIntroDialog;
    // A newer dialogue may already own UI; settle only our old waiter in that case.
    if (!this.game.ui.cancelSay?.(dialog)) dialog?.resolve?.();
    this._goalIntroDialog = null;
  }

  nextSeq() { return ++this.seq; }
  _remixAbandoned() { return this.remix && (this.disposed || this.over || this.game.session !== this); }
  _retryAbandoned() { return (this.remix || this.def?.gauntlet) && (this.disposed || this.over || this.game.session !== this); }
  get chainSoundPitch() { return this.phase === 'level' ? chainPitch(this.chain.n) : 1; }
  chainRefresh() { if (this.phase === 'level') refreshChain(this.chain); }

  // ---------- stage setup ----------
  _newStage(themeKey) {
    const g = this.game;
    this._cancelGoalRain();
    if (this.stage) this.stage.dispose();
    const stage = new Stage(g, themeKey, BONUS_SCENERY[this.level]);
    this.stage = stage;
    g.stage = stage;
    g.fx = new FX(stage.scene, g.camera.cam);
    this.tickets = new TicketSystem(g, stage);
    g.tickets = this.tickets;
    this.projectiles = new Projectiles(g, stage);
    return stage;
  }

  // Compile the new stage's shaders while the loading screen is up, so the first frames
  // of play don't stutter. Capped, so a slow GPU driver can't hold the load.
  async _warmUp() {
    const g = this.game;
    const r = g.renderer;
    if (!r || !this.stage?.scene) return;
    try {
      const compile = typeof r.compileAsync === 'function'
        ? r.compileAsync(this.stage.scene, g.camera.cam)
        : Promise.resolve(r.compile(this.stage.scene, g.camera.cam));
      await Promise.race([compile, wait(3000)]);
    } catch (err) {
      console.warn('[load] shader warm-up skipped', err);
    }
  }

  _attachActors(info) {
    const g = this.game;
    const stage = this.stage;
    g.player.attach(stage.scene);
    g.mask.attach(stage.scene);
    g.player.spawnAt(info.spawn, info.facing);
    g.applyKennelTint?.(g.player.model, this);
    updateGauntletLook(g.player,save.data,this);
    updateSharedLook(g.player, this);
    g.mask.setLevel(this.mask, this.mask);
    g.mask.snapTo(g.player);
    stage.defaultCamera = info.camera;
    g.camera.setMode(info.camera.mode, info.camera);
    g.camera.cam.fov = info.fov || 58;
    g.camera.cam.updateProjectionMatrix();
    if (info.camera.fit) info.camera.fit.baseFov = g.camera.cam.fov; // the authored lens an arena fit works from
    g.camera.endCinematic();
    g.camera.snap(g.player);
    this.cp = { pos: info.spawn.clone(), facing: info.facing, seq: this.seq, tickets: save.data.tickets, levelTickets: this.levelTickets, fieldRaw: this.fieldRaw, coconutRaw: this.coconutRaw, lifeLine: this.lifeLine || 0, pickupLives: this.pickupLives || 0, snackRaw: this.snack.raw, freedIds: new Set(this.freedIds) };
    this.deathsAtCp = 0;
  }

  async startLevel() {
    const g = this.game;
    const ui = g.ui;
    const mainGoal = ownsAsyncLifecycle(this);
    let stage = this.stage;
    const epoch = this._lifecycleEpoch || 0;
    const abandoned = () => this._abandoned(stage, epoch);
    if (abandoned()) return false;
    this.busy = true;
    this.loading = true;
    this.phase = 'level';
    const loadToken = ui.showLoading(this.trial ? 'TIME TRIAL' : this.def.bonus ? 'BONUS STAGE' : `LEVEL ${this.level}`, this.def.name.toUpperCase());
    this._goalLoadingToken = loadToken;
    ui.loadingProgress(0.05, 'Saving progress...');
    const attempt = await hub.beginAttempt(this.level);
    if (abandoned()) return false;
    this.attemptId = attempt.id;
    this.attemptDurable = attempt.ok;
    // Never wait on the hub here: a slow or unreachable hub used to leave this
    // transition on a black screen. bank() at the level end waits for this job.
    hub.startCarry();
    // The level's art loads behind the title; on a slow link the rest of it finishes here.
    if (Assets.isReady?.() === false) {
      await Assets.whenReady((p) => { if (!abandoned() && this.game.session === this) ui.loadingProgress(0.05 + 0.1 * p, 'Loading art...'); });
      // Quit (pause -> title/map) during this wait: the level must not build behind the new screen.
      if (abandoned() || this.disposed || g.session !== this) return false;
    }
    ui.loadingProgress(0.15, `Building ${this.def.name}...`);
    await nextFrame();
    if (abandoned()) return false;
    stage = this._newStage(this.def.theme);
    const info = this.def.build(g, stage, this.tickets);
    // The new stage may update during loading; configure its ride before the
    // first frame so foot detours never observe the previous stage's vacuum.
    g.player.setRide(info.ride || null);
    stage.finalize();
    this.tickets.finalize();
    this.snack.potential = staticSnackPotential(this.tickets.list) + stage.entities.filter((e) => e instanceof Backpack && e.countable && e.kind !== 'mystery').reduce((n, e) => n + e.tickets, 0);
    const dogIds = Object.keys(this.def.dogs || {});
    stage.entities.filter((e) => e instanceof ConedDog).forEach((e, i) => { if (!e.dogId && dogIds[i]) e.dogId = `${this.level}:${dogIds[i]}`; });
    ui.loadingProgress(0.65, 'Placing Nobu...');
    await nextFrame();
    if (abandoned()) return false;
    this.info = info;
    this.chase = info.chase || null;
    this._attachActors(info);
    this.breakablesTotal = stage.entities.filter((e) => e instanceof Breakable && e.countable).length;
    this.dogsTotal = stage.entities.filter((e) => e instanceof ConedDog).length;
    if (this.trial) {
      ghostRaces.follow(); // a rival chosen by the player before is not raced
      this._ghost('prepare');
      this.rival = preparedRival(this); // the ghost can be switched on during the run
      if (this.rival) ghostRaces.load(trialVariant(this.level)); // whether the hub still shows him, for the next trial
    }
    ui.loadingProgress(0.8, 'Warming up...');
    await this._warmUp();
    if (abandoned()) return false;
    audio.setRate(this.def.gauntlet ? 1.08 : 1);
    audio.playMusic(stage.gauntletInfo?.music || stage.theme.music);
    ui.fade(0, 0);
    await ui.hideLoading(undefined, loadToken);
    if (abandoned()) return false;
    this._goalLoadingToken = null;
    if (this._paused()) { await this._resumed(); if (abandoned()) return false; }
    ui.showHud(4);
    this._pushHud();
    this.buddy = this.def.gauntlet ? null : addBuddy(this, save.data, LEVELS);
    if (this.trial) this._setupTrial();
    g.feedback?.breadcrumb('level_start', { level: String(this.level), mode: this.trial ? 'trial' : this.remix ? 'remix' : 'story' });
    if (!this.remix) {
      g.ui.banner(this.def.name.toUpperCase(), this.trial ? `TIME TRIAL · break ice packs to freeze the clock${startLine(this.trialGhost?.on ? this.rival : null)}` : this.def.bonus ? 'BONUS STAGE' : `LEVEL ${this.level}`, 2.2);
      audio.play('stg_level_start'); // overlays the level track, which is never delayed (§6.3)
    }
    if (LEVEL_INTRO[this.level] && !this.trial && !this.remix) {
      g.player.frozen = true;
      const intro = g.ui.say(LEVEL_INTRO[this.level]);
      if (mainGoal) this._goalIntroDialog = g.ui.dialog;
      await intro;
      if (abandoned()) return false;
      this._goalIntroDialog = null;
      g.player.frozen = false;
    }
    if (this.chase) this._startChase(this.chase.s, 1.8, true);
    if (info.ride) { g.ui.banner('GO!', 'Steer ◀ ▶ · SPACE hops', 1.6); audio.play('sfx_world_motor_start'); }
    // newly earned boss moves get a pop-up the first time
    const ab = g.player.abilities;
    if (!this.remix) for (const id of ['glide', 'zoom', 'bark']) if (ab[id]) { g.ui.tutorial(id); break; }
    this.loading = false;
    this.busy = false;
  }

  // Time trial: every 4th plain backpack becomes a Freeze Pack (1-3 s), and the clock starts.
  _setupTrial() {
    const packs = this.stage.entities.filter((e) => e instanceof Backpack && !(e instanceof ZippedBackpack) && !(e instanceof FreezePack));
    packs.forEach((b, i) => {
      if (i % 4 !== 2) return;
      b.hide(); b.countable = false; b.broken = true;
      const f = new FreezePack(this.stage, b.pos.x, b.pos.y, b.pos.z, { secs: 1 + (Math.floor(i / 4) % 3) });
      f.obj.rotation.y = b.obj.rotation.y;
      this.stage.add(f);
    });
    this.trialT = 0;
    this.freezeT = 0;
    this.freezeMs = 0;
    this._trialCs = 0;
    this._trialFrozen = false;
    this.trialRunning = true;
    this.game.ui.trialTime(fmtTime(0), false);
    this._ghost('prepare');
    this._ghost('start');
  }

  // The best run's ghost (ghost.js) is only a picture of it: an error there is reported once and ends the
  // ghost for this run, never the trial. Every call to it comes through here.
  _ghost(method, a, b) {
    if (this._ghostOff || (!this.trialGhost && method !== 'prepare')) return;
    try {
      this.trialGhost ||= new TrialGhost(this);
      return this.trialGhost[method](a, b);
    } catch (err) {
      this._ghostOff = true;
      console.warn('[ghost] switched off for this run', err);
      try { this.trialGhost?.dispose(); } catch { /* already reported */ }
    }
  }

  // ---------- Treat Tray bonus round ----------
  async enterBonusRound(tray) {
    if (this.busy || this.bonusRound) return;
    finishSessionChain(this);
    const g = this.game, p = g.player, R = tray.round, stage = this.stage;
    const current = () => !this.disposed && g.session === this && this.stage === stage && g.stage === stage;
    const rideConfig = R.onFoot && p.ride ? { speed: p.ride.speed, lift: p.ride.lift } : null;
    this.busy = true;
    p.frozen = true;
    audio.play('sfx_prop_boing');
    await g.ui.fade(1, 0.25);
    if (this.disposed || (R.onFoot && !current())) return;
    this.bonusRound = { tray, R, rideConfig, seq: this.nextSeq(), tickets: save.data.tickets, levelTickets: this.levelTickets, fieldRaw: this.fieldRaw, coconutRaw: this.coconutRaw, lifeLine: this.lifeLine || 0, pickupLives: this.pickupLives || 0, snackRaw: this.snack.raw, freedIds: new Set(this.freedIds) };
    if (rideConfig) p.setRide(null);
    p.spawnAt(R.start, R.facing);
    g.camera.snap(p);
    g.mask.snapTo(p);
    await g.ui.fade(0, 0.25);
    if (this.disposed || (R.onFoot && !current())) return;
    g.ui.banner('BONUS ROUND!', 'Fall off and the haul is lost (but not a life)', 2);
    p.frozen = false;
    this.busy = false;
  }

  async _leaveBonusRound(kept) {
    const g = this.game, p = g.player, B = this.bonusRound, stage = this.stage;
    if (!B) return;
    const current = () => !this.disposed && g.session === this && this.stage === stage && g.stage === stage;
    if (B.R.onFoot && !current()) return;
    B.tray?.onRoundLeave?.(kept, B);
    finishSessionChain(this);
    this.busy = true;
    p.frozen = true;
    if (!kept) {
      removeChainDrops(this, B.seq);
      // roll back everything grabbed up there
      for (const e of this.stage.entities) {
        if (e instanceof Breakable && e.broken && e.brokenSeq > B.seq) e.restore();
        else if (e instanceof ConedDog && e.freed && e.seq > B.seq) e.restore();
      }
      this.tickets.restoreAfter(B.seq);
      const lineBefore = this.lifeLine || 0;
      this.tickets.clearFlying();
      this._undoLifeLinesAbove(lineBefore);
      this._undoPickupLives(B.pickupLives);
      save.data.tickets = B.tickets;
      this.levelTickets = B.levelTickets;
      this.fieldRaw = B.fieldRaw;
      this.snack.raw = B.snackRaw;
      this.freedIds = new Set(B.freedIds);
      this.coconutRaw = B.coconutRaw;
      this._pushHud();
    } else {
      B.tray.used = true;
      (this.keptRounds ||= []).push({ tray: B.tray, seq: B.seq });
    }
    audio.play(kept ? 'sfx_pickup_checkpoint' : 'sfx_checkpoint_lost');
    await g.ui.fade(1, 0.25);
    if (this.disposed || (B.R.onFoot && !current())) return;
    this.bonusRound = null;
    p.spawnAt(B.R.back, B.R.facing);
    if (B.rideConfig) p.setRide(B.rideConfig);
    g.camera.snap(p);
    g.mask.snapTo(p);
    await g.ui.fade(0, 0.25);
    if (this.disposed || (B.R.onFoot && !current())) return;
    g.ui.banner(kept ? 'BONUS CLEAR!' : 'BONUS LOST', kept ? 'Haul kept!' : 'Try again, or carry on', 1.6);
    p.frozen = false;
    this.busy = false;
  }
  // A death ends the round and rolls back to the checkpoint, not to the round's entry.
  _endBonusRoundOnDeath() {
    const B = this.bonusRound;
    if (!B) return;
    this.bonusRound = null;
    if (B.rideConfig) this.game.player.setRide(B.rideConfig);
  }
  // A round cleared after the checkpoint has its haul back in place, so it can be entered again.
  _reopenBonusRounds(seq) {
    const undone = (this.keptRounds || []).filter((round) => round.seq > seq);
    if (!undone.length) return;
    this.keptRounds = this.keptRounds.filter((round) => round.seq <= seq);
    for (const { tray } of undone) if (tray) tray.used = false;
    for (const e of this.stage.entities) if (e instanceof TreatTray && e.exit) e.used = false;
  }
  finishBonusRound() { if (this.bonusRound && !this.busy) this._leaveBonusRound(true); }

  // ---------- secret warp ----------
  secretWarp(target) {
    if (this.trial || this.remix || this.busy || this.phase !== 'level' || !levelDef(target)) return false;
    const g = this.game;
    this.busy = true;
    g.player.frozen = true;
    save.data.bonus ||= {};
    save.data.bonus[target] = { ...(save.data.bonus[target] || {}), found: true };
    save.data.open[target] = true;
    save.write();
    audio.play('sfx_whoosh');
    audio.play('sfx_pickup_secret');
    g.ui.banner('SECRET WARP!', LEVEL_NAMES[target], 2);
    setTimeout(() => this._whenResumed(() => g.startLevel(target)), 1200);
    return true;
  }

  freezeClock(secs) {
    if (!this.trial) return;
    this.freezeT += secs;
    this.freezeMs += secs * 1000;
    this.game.ui.banner(`CLOCK FROZEN +${secs}s`, '', 1);
    audio.play('sfx_pickup_freeze');
  }

  _finishTrial() {
    const g = this.game, t = this.trialT, stage = this.stage, epoch = this._lifecycleEpoch || 0;
    if (!this._pipelineCurrent(stage, null, epoch)) return;
    g.feedback?.breadcrumb('trial_finish', { level: String(this.level), seconds: Math.round(t * 100) / 100 });
    this.trialRunning = false;
    const layout = trialLayout(this.level), variant = trialVariant(this.level, layout);
    const ms = Math.round(t * 1000), d = save.data;
    const godUsed = this.godUsed || !!d.godMode;
    this.godUsed = godUsed;
    const medal = masteryTrialMedal(variant, t, { godUsed });
    d.trials ||= {};
    const candidate = d.trials[this.level];
    const prev = (candidate?.layout ?? 1) === layout ? candidate : null;
    const prevMs = Number.isInteger(prev?.ms) ? prev.ms : Number.isFinite(prev?.best) ? Math.round(prev.best * 1000) : null;
    const deaths = this.deaths | 0, freezeMs = Math.round(this.freezeMs || 0);
    // God-used belongs to this whole run, even after the toggle is turned off.
    const pid = godUsed ? null : hub.playerId();
    const incoming = trialMastery(variant, { best: t, ms, medal, at: Date.now(), deaths, freezeMs, pid, layout, godUsed });
    const best = !!incoming && (prevMs == null || ms < prevMs);
    const merged = mergeTrialMastery(variant, prev, incoming);
    if (merged) d.trials[this.level] = merged;
    save.write();
    bankAttempt(this);
    let posted = null;
    if (incoming && !godUsed && pid) {
      // A local god/practice best never replaces the integer time this clean run posts.
      const rec = d.trials[this.level];
      const own = !best && rec && !rec.godUsed && (rec.layout ?? 1) === layout && rec.pid === pid && Number.isInteger(rec.ms) && rec.ms <= ms;
      if (own) posted = hub.submitScore(rec.ms, this.level, { deaths: rec.deaths | 0, freezeMs: rec.freezeMs | 0 }).catch(() => {});
      else posted = hub.submitScore(ms, this.level, { deaths, freezeMs }).catch(() => {});
    }
    g.ui.trialTime(null);
    g.player.frozen = true;
    audio.play(medal ? 'sfx_pickup_1up' : 'sfx_pickup_checkpoint');
    if (best) audio.play('stg_new_record');
    this._afterFadeOut(() => { if (this._pipelineCurrent(stage, null, epoch)) g.trialDone(this, t, medal, best); });
    const ghost = this._ghost('finish', ms, godUsed); // last: the result is saved, banked and posted by now
    this.race = ghost?.race ?? null; // for trialDone, after the fade
    if (posted && ghost?.run) ghostRaces.send(variant, ghost.run, posted);
  }

  _startChase(s, delay, first, { banner = true } = {}) {
    this.chase.begin(s, delay);
    if (first && banner) {
      const stage = this.stage, epoch = this._lifecycleEpoch || 0;
      setTimeout(() => { if (this._pipelineCurrent(stage, null, epoch)) this.game.ui.banner('RUN!', 'Hold ↓ / S toward the camera', 2.2); }, delay * 1000 - 300);
    }
  }

  async reachBossGate() {
    const stage = this.stage, epoch = this._lifecycleEpoch || 0;
    const current = () => this._pipelineCurrent(stage, null, epoch);
    if (this.phase !== 'level' || this.busy || !current()) return;
    if (import.meta.env.DEV) this.game.devTuning?.gate(this);
    finishSessionChain(this);
    if (this.trial) { this.busy = true; this._finishTrial(); return; }
    this.deathsAtGate = this.deaths;
    this.busy = true;
    this._recordLevelStats();
    if (this.remix) this.remixGate = remixGateResult(this.stats, { ...boneContext(this), godUsed: this.godUsed });
    if (this.chase) this.chase.state = 'stop';
    this.game.player.frozen = true;
    await this._missedRain();
    if (!current()) return;
    await this._fadeOut();
    if (!current()) return;
    return this.startBoss();
  }

  // Goal stages capture the field before the rain, then show their results.
  async reachGoal() {
    const g = this.game, stage = this.stage, epoch = this._lifecycleEpoch || 0;
    const abandoned = () => this._abandoned(stage, epoch);
    if (this.phase !== 'level' || this.busy || abandoned()) return;
    if (this.def.gauntlet) return this._finishGauntlet();
    if (import.meta.env.DEV) this.game.devTuning?.gate(this);
    finishSessionChain(this);
    if (this.trial) { this.busy = true; this._finishTrial(); return; }
    this.deathsAtGate = this.deaths;
    this.busy = true;
    this._recordLevelStats();
    if (this.remix) {
      this.remixGate = remixGateResult(this.stats, { ...boneContext(this), godUsed: this.godUsed });
      this._remixClearReached = { stage, epoch };
    }
    this._settleWin(this.def.bonus ? 'bonus' : 'goal');
    g.player.frozen = true;
    audio.play('sfx_pickup_checkpoint');
    g.ui.banner('STAGE CLEAR!', this.def.name, 1.6);
    await wait(900);
    if (abandoned()) return;
    await this._missedRain();
    if (abandoned()) return;
    await this._fadeOut();
    if (abandoned()) return;
    g.player.setRide(null);
    if (this.remix) this._finishRemix();
    else if (this.def.bonus) g.bonusCleared(this);
    else g.goalLevelCleared(this);
  }

  async _finishGauntlet() {
    if (this.disposed || this.game.session !== this) return { cancelled: true, tickets: 0, medals: [] };
    this.busy = true;
    this.game.player.frozen = true;
    const result = await save.withGauntletEnd(() => {
      this.godUsed ||= !!save.data.godMode;
      const broken = this.stage.entities.filter(e => e instanceof Breakable && e.countable && e.broken).length;
      const result = awardGauntlet(save.data, String(this.level), { broken, total: this.breakablesTotal,
        deaths: this.deaths, ms: Math.round(this.gauntletT * 1000), godUsed: this.godUsed,
        trial: this.trial, remix: this.remix, rush: this.rush || this.bossRush,
        ranked: this.ranked, medal: this.medalMode || this.medalRun, board: this.boardRun });
      this.stats = { broken, breakables: this.breakablesTotal, deaths: this.deaths,
        ms: Math.round(this.gauntletT * 1000), tickets: result.tickets };
      if (result.tickets) {
        this._gauntletClearRaw = rawTicketsForWhole(result.tickets);
        // A different tab may have crossed or spent below a life threshold meanwhile.
        this._setLifeLine(Math.floor(save.data.tickets / 100));
        this.addTickets(this._gauntletClearRaw, 'gauntlet-first-clear');
      }
      return result;
    }, { shouldCommit: () => !this.disposed && this.game.session === this });
    if (result.cancelled) return result;
    // The same level_end bank used by other stages; this amount is already whole Tickets.
    if (this.attemptDurable && result.claimDurable) bankAttempt(this, { durable: true });
    // A committed claim still settles after leaving, but must never change the new screen.
    if (this.disposed || this.game.session !== this) return result;
    if (this._paused()) { await this._resumed(); if (this.disposed || this.game.session !== this) return result; }
    this.game.player.frozen = true;
    audio.setRate(1);
    audio.play('sfx_pickup_checkpoint');
    this.game.gauntletCleared(this, result);
    return result;
  }

  // The stage is won: its rewards are saved and banked now, the victory scene and results only show them.
  _settleWin(kind) {
    this.tickets?.clearFlying?.();
    if (this.remix) this._settleRemix();
    else settleClear(this, kind);
  }

  _settleRemix() {
    if (this._remixResult) return this._remixResult;
    this.godUsed ||= !!save.data.godMode || !!this.game.player.god;
    const fresh = applyRemixResult(save.data, this.level, this.remixGate,
      { ...boneContext(this), godUsed: this.godUsed, completed: true });
    this._remixResult = { id: this.def.id, fresh, golden: !!save.data.remix?.[this.level]?.golden };
    save.write();
    bankAttempt(this);
    return this._remixResult;
  }

  _finishRemix() {
    if (!this.remix || !this.remixGate || !this._remixClearReached || this._remixCompleted || this.over ||
        !this._lifecycleCurrent(this.stage) ||
        (this._remixClearReached.stage && !this._lifecycleCurrent(this._remixClearReached.stage, this._remixClearReached.epoch))) return false;
    this._remixCompleted = true;
    this.game.remixCleared(this, this._settleRemix());
    return true;
  }

  // Every breakable Nobu skipped drops on his head, one by one, before the level ends.
  async _missedRain() {
    const g = this.game, p = g.player, stage = this.stage;
    const epoch = this._lifecycleEpoch || 0;
    const abandoned = () => this._abandoned(stage, epoch);
    if (abandoned()) return;
    if (!this.breakablesTotal) return;
    const missed = this.stage.entities.filter((e) => e instanceof Breakable && e.countable && !e.broken).length;
    await wait(350);
    if (abandoned()) return;
    if (!missed) {
      g.ui.banner('PERFECT!', this.stats?.perfectCandidate ? MASTERY_TEXT.perfectRain : 'Not a single backpack missed', 1.8);
      audio.play('sfx_pickup_1up');
      await wait(1500);
      return;
    }
    const tc = g.camera.basis?.toCamera;
    if (tc !== undefined) p.facing = p.targetFacing = tc;
    g.ui.banner('MISSED!', `0 / ${missed}`, 30);
    const rain = this.rain = { list: [], total: missed, spawned: 0, hit: 0, t: 0.2, gap: Math.max(0.07, Math.min(0.3, 3 / missed)) };
    await new Promise((resolve) => { rain.done = resolve; });
    if (this.rain === rain) this.rain = null;
    if (abandoned()) return;
    g.ui.banner('MISSED!', `${missed} backpack${missed > 1 ? 's' : ''} left behind`, 1.4);
    await wait(900);
  }

  _cancelGoalRain() {
    if (!this.rain) return;
    const rain = this.rain;
    this.rain = null;
    for (const drop of rain.list) this.stage?.scene.remove(drop.m);
    rain.done?.();
  }

  _updateRain(dt) {
    const R = this.rain, g = this.game, p = g.player;
    R.t -= dt;
    if (R.spawned < R.total && R.t <= 0) {
      R.t = R.gap;
      const m = backpackModel();
      m.scale.setScalar(0.75);
      m.position.set(p.pos.x + rand(-0.12, 0.12), p.pos.y + 9, p.pos.z + rand(-0.12, 0.12));
      m.rotation.set(rand(-0.6, 0.6), rand(0, 6), rand(-0.6, 0.6));
      this.stage.scene.add(m);
      R.list.push({ m, v: 4 });
      R.spawned++;
    }
    for (const d of R.list) {
      d.v += 34 * dt;
      d.m.position.y -= d.v * dt;
      d.m.rotation.y += dt * 6;
      const head = p.pos.y + (p.ride ? 1.85 : 1.45);
      if (d.m.position.y <= head) {
        d.done = true;
        this.stage.scene.remove(d.m);
        R.hit++;
        g.fx.burst(p.pos.x, head + 0.2, p.pos.z, { count: 8, colors: [0x2b2b33, 0x3d3d48, 0xff8a12], speed: 4, size: 0.16, floor: p.pos.y });
        audio.play('sfx_prop_bonk');
        p.landT = 0; p.landImpact = 0.9;
        g.ui.banner('MISSED!', `${R.hit} / ${R.total}`, 30);
      }
    }
    R.list = R.list.filter((d) => !d.done);
    p.landT = Math.min(1, p.landT + dt);
    if (R.hit >= R.total) R.done();
  }

  liveStats() {
    const ents = this.stage.entities;
    return { level: this.level, broken: ents.filter((e) => e instanceof Breakable && e.countable && e.broken).length, breakables: this.breakablesTotal, dogs: ents.filter((e) => e instanceof ConedDog && e.freed).length, dogsTotal: this.dogsTotal, deathsAtGate: this.deathsAtGate ?? this.deaths, snackRaw: this.snack.raw, snackPotential: this.snack.potential, snackTier: snackTier(this.snack.raw, this.snack.potential), hiddenFound: this.hiddenFound, bestChain: Math.max(this.chain.best, this.chain.n), ...this._missStats() };
  }

  collectHiddenBone() {
    const ctx = boneContext(this, this.godUsed || save.data.godMode);
    if (ctx.trial || ctx.remix || ctx.rush) return false;
    this.hiddenFound = true;
    applyRunResults(save.data, this.level, { hidden: true }, { bonus: this.def.bonus });
    save.write();
    return true;
  }

  _missStats() {
    const stage = this.stage, sections = stage.sections || this.def.sections || [];
    const project = (x, z) => stage.track?.project(x, z) || { s: NaN };
    return {
      sectionMiss: missesBySection(stage.entities.filter((e) => e instanceof Breakable && e.countable && !e.broken), sections, project, SECTION_TEXT.path),
      missedDogs: missesBySection(stage.entities.filter((e) => e instanceof ConedDog && !e.freed), sections, project, SECTION_TEXT.path),
    };
  }

  _recordLevelStats() {
    const ents = this.stage.entities;
    this.stats = {
      ...this.liveStats(),
      freedIds: [...this.freedIds],
      godUsed: this.godUsed || !!save.data.godMode,
      tickets: this.levelTickets,
      broken: ents.filter((e) => e instanceof Breakable && e.countable && e.broken).length,
      breakables: this.breakablesTotal,
      dogs: ents.filter((e) => e instanceof ConedDog && e.freed).length,
      dogsTotal: this.dogsTotal,
    };
    this.stats.perfectCandidate = perfectRun(this.stats, boneContext(this, this.stats.godUsed), this.def);
    const ctx = boneContext(this);
    if (!ctx.trial && !ctx.remix && !ctx.rush) {
      save.data.lastMiss[this.level] = boundedMiss(this.stats.sectionMiss);
      save.write();
    }
  }

  async startBoss() {
    const g = this.game, epoch = this._lifecycleEpoch || 0;
    let stage = this.stage;
    const current = () => this._pipelineCurrent(stage, null, epoch);
    if (!current()) return false;
    this.phase = 'boss';
    if (isPipelineSession(this) || this.remix) { this.loading = true; this.busy = true; }
    this.tickets.clearFlying?.();
    const loadToken = g.ui.showLoading('BOSS FIGHT', this.def.name.toUpperCase());
    this._goalLoadingToken = loadToken;
    g.ui.loadingProgress(0.1, 'Building the arena...');
    await nextFrame();
    if (!current()) return false;
    stage = this._newStage(this.def.bossTheme);
    const info = this.def.arena(g, stage, this.tickets);
    stage.finalize();
    this.tickets.finalize();
    g.ui.loadingProgress(0.6, 'Waking the boss...');
    await nextFrame();
    if (!current()) return false;
    // arena pick-ups don't count toward the level reward
    for (const e of stage.entities) if (e instanceof Breakable) e.countable = false;
    this.info = info;
    this.chase = null;
    g.player.setRide(null);
    const boss = new this.def.Boss(stage, 0, 0, -6);
    stage.add(boss);
    this.boss = boss;
    g.feedback?.breadcrumb('boss_start', { level: String(this.level), boss: boss.key || this.def.bossKey || '' });
    this.bossPhaseCp = 1;
    this._attachActors(info);
    g.player.frozen = true;
    g.ui.loadingProgress(0.8, 'Warming up...');
    await this._warmUp();
    if (!current()) return false;
    // Actor attachment is complete; the real boss intro now needs stage updates.
    if (isPipelineSession(this) || this.remix) this.loading = false;
    audio.playMusic('cutscene');
    // intro shot on the boss
    const bp = boss.pos.clone();
    g.camera.cinematic(new THREE.Vector3(bp.x + 3, Math.max(3, bp.y + 1.5), bp.z + 9), new THREE.Vector3(bp.x, bp.y + 1, bp.z), 2.5);
    g.camera.pos.set(bp.x + 6, bp.y + 4, bp.z + 16);
    g.ui.fade(0, 0);
    await g.ui.hideLoading(undefined, loadToken);
    if (!current()) return false;
    this._goalLoadingToken = null;
    if (this._paused()) { await this._resumed(); if (!current()) return false; }
    audio.play('bossRoar');
    audio.play('stg_boss_intro');
    audio.play('sfx_boss_intro_impact');
    g.camera.shake(0.4, 0.5);
    await boss.intro?.();
    if (!current()) return false;
    if (this._paused()) { await this._resumed(); if (!current()) return false; }
    const intro = this.remix ? Promise.resolve() : g.ui.say(BOSS_TALK[this.def.bossKey].intro);
    if (!this.remix && isPipelineSession(this)) this._goalIntroDialog = g.ui.dialog;
    await intro;
    if (!current()) return false;
    this._goalIntroDialog = null;
    g.camera.endCinematic();
    g.player.frozen = false;
    g.ui.bossShow(boss.name, boss.portrait, boss.stages, info.bossBar);
    g.ui.bossCharge(0, false);
    audio.playMusic(stage.theme.music);
    g.ui.banner('FIGHT!', boss.name, 1, { avoidBoss: true }); // small, in a band clear of the boss
    boss.start();
    this._voiceSting(boss);
    this.bossRun = newBossRun();
    this.bossClock = 0;
    this.bossDeaths = {};
    this.bossStageDeaths = 0;
    this.bossDdaUsed = false;
    g.camera.opts.focus = boss.pos;
    g.camera.opts.focusWeight = g.camera.opts.bossFocus ?? 0.2; // an arena may set its own lean toward the boss
    // The arena lens widens when it must, so Nobu, the boss and every active threat stay in frame.
    if (g.camera.opts.fit) g.camera.opts.fit.collect = (set) => this._fitPoints(set);
    this.busy = false;
  }

  async onBossPhase(boss, phase) {
    const g = this.game, stage = this.stage, epoch = this._lifecycleEpoch || 0;
    const current = () => this._pipelineCurrent(stage, boss, epoch);
    if (!current()) return;
    g.feedback?.breadcrumb('boss_phase', { level: String(this.level), phase });
    audio.play('sfx_boss_phase_riser');
    this.busy = true;
    boss.active = false;
    this.projectiles.clear();
    this.bossPhaseCp = phase;
    this.bossStageDeaths = 0;
    boss.dda = { tele: 1, window: 0 };
    await this._pipelineDelay(600);
    if (!current()) return;
    if (g.player.dead || this.over) { this.busy = false; return; }
    g.player.frozen = true;
    // the boss evolves: camera swings round to watch the transformation
    const bp = boss.pos.clone();
    const away = g.player.pos.clone().sub(bp).setY(0);
    if (away.lengthSq() < 0.01) away.set(0, 0, 1);
    away.normalize();
    const gy = boss.ground ?? bp.y;
    g.camera.cinematic(new THREE.Vector3(bp.x + away.x * 10 + away.z * 3, gy + 4.2, bp.z + away.z * 10 - away.x * 3), new THREE.Vector3(bp.x, Math.max(gy + 1.6, bp.y + 0.6), bp.z), 1.4);
    await boss.evolve(phase);
    if (!current()) return;
    g.ui.banner(`STAGE ${phase}: ${boss.stageNames[phase]}`, boss.stagePowers[phase], 2.6);
    await this._pipelineDelay(1300);
    if (!current()) return;
    if (this._paused()) { await this._resumed(); if (!current()) return; }
    const lines = BOSS_TALK[this.def.bossKey]['phase' + phase];
    if (lines && !this.remix) {
      const dialogue = g.ui.say(lines);
      if (isPipelineSession(this) || this.remix) this._goalIntroDialog = g.ui.dialog;
      await dialogue;
      if (!current()) return;
      this._goalIntroDialog = null;
    }
    g.camera.endCinematic();
    g.player.frozen = false;
    g.ui.bossHp(boss.hp / boss.maxHp, phase);
    // a little help: a fresh Blue Sphere each phase
    const sp = this.info.spheres?.[phase - 1];
    if (sp) { const s = new BlueSphere(this.stage, sp.x, sp.y, sp.z); s.countable = false; this.stage.add(s); }
    // A fight that retries from stage 1 (Boss Rush) must restore its help when a later stage is
    // reached again rather than losing it at the earlier restart.
    this._applyBossDda(phase);
    boss.stateT = 0; // the phase-change reaction (rage/roar) starts now, after the dialogue
    boss.active = true;
    boss.beginPhase?.();
    // Final stage: begin loading the post-fight screens now, while the fight goes on.
    if (phase === boss.stages && !this.remix && !this._victoryPreload) this._victoryPreload = preloadVictory(levelDef(this.level)?.id ?? this.level);
    this.busy = false;
  }

  onBossDefeated(boss) {
    const g = this.game, stage = this.stage, epoch = this._lifecycleEpoch || 0;
    const current = () => this._pipelineCurrent(stage, boss, epoch);
    if (!current()) return;
    g.feedback?.breadcrumb('boss_defeated', { level: String(this.level), deaths: this.deaths });
    if (this.remix) this._remixClearReached = { stage, epoch };
    this._awardBossMedals(boss);
    if (!this.remix && HUB_BOSSES.includes(this.def.bossKey)) reportBossDefeat(this);
    this._settleWin('boss');
    this.busy = true;
    this.projectiles.clear();
    g.player.frozen = true;
    g.ui.bossHp(0, 0);
    // The director owns the final blow: hush, then the defeat cue, the boss voice and stg_boss_defeated.
    audio.stopMusic();
    if (!this.remix) {
      const death = BOSS_TALK[this.def.bossKey]?.death;
      if (death) {
        g.ui.say(death);
        if (this.def.bossKey === 'queen' && (isPipelineSession(this) || this.remix)) this._goalIntroDialog = g.ui.dialog;
      }
    }
    setTimeout(() => this._whenResumed(() => {
      if (!current()) return;
      g.ui.bossHide();
      g.player.victory();
      g.camera.cinematic(g.player.pos.clone().add(new THREE.Vector3(0, 2.2, 5.5)), g.player.pos.clone().add(new THREE.Vector3(0, 1, 0)), 2);
      audio.playMusic('complete');
      this._showBossMedals?.();
    }), 2600);
    setTimeout(() => this._whenResumed(() => {
      if (!current()) return;
      this._afterFadeOut(() => { if (current()) this.remix ? this._finishRemix() : g.levelCleared(this); });
    }), 6200);
  }

  // ---------- events from entities ----------
  _bossContext() {
    return { god: !!(save.data.godMode || this.game.player?.god), trial: this.trial,
      remix: !!this.remix, rush: !!this.rush, ranked: !!this.ranked, medal: !!this.medalMode,
      skipped: !!this.bossSkipped };
  }

  _applyBossDda(phase, resetMask = false) {
    this.bossStageDeaths = this.bossDeaths[phase] || 0;
    // A fight that restarts at stage 1 (phaseCheckpoints false) counts deaths across the whole fight: per-stage
    // counting would need three deaths in stage 3, each after clearing stages 1 and 2 again.
    const counted = this.boss.phaseCheckpoints === false
      ? Object.values(this.bossDeaths).reduce((sum, n) => sum + (n || 0), 0)
      : this.bossStageDeaths;
    const help = bossDda(counted, this._bossContext());
    this.boss.dda = { tele: help.tele, window: help.window };
    if (resetMask || help.masks) this.setMask(resetMask ? help.masks : Math.max(this.mask, help.masks));
    if (help.masks) {
      this.bossDdaUsed = true;
      if (this.bossRun) this.bossRun.void = true;
    }
  }

  onPlayerHurt() {
    if (this.phase !== 'boss' || !this.boss || this.boss.defeated) return;
    this.boss.onPlayerHurt();
    if (this.bossRun) this.bossRun.noHit = false;
  }

  _awardBossMedals(boss) {
    if (!this.bossRun || boss !== this.boss) return;
    const previous = save.data.bossMedals?.[boss.key] || {};
    this.bossRun.noHit &&= !boss.tookHitThisFight;
    this.bossRun.void ||= this.bossDdaUsed;
    const record = bossMedals(boss.key, this.bossRun, previous, this._bossContext());
    this.newBossMedals = null;
    if (!record) return;
    this.newBossMedals = { noHit: record.noHit && !previous.noHit, speed: record.speed && !previous.speed };
    (save.data.bossMedals ||= {})[boss.key] = record;
    save.write();
  }

  _showBossMedals() {
    const earned = this.newBossMedals;
    if (!earned || (!earned.noHit && !earned.speed)) return;
    this.game.ui.banner(earned.noHit ? BOSS_MEDAL_TEXT.noHit : BOSS_MEDAL_TEXT.speed,
      earned.noHit && earned.speed ? BOSS_MEDAL_TEXT.speed : '', 3);
  }

  onBreak(entity) { if (!this.def?.gauntlet) hitSessionChain(this, entity); this._pushHud(); }
  onEnemyDefeated(entity) { if (!this.def?.gauntlet) hitSessionChain(this, entity); }

  addTickets(n, source) {
    n = Math.floor(Number(n));
    if (this.def?.gauntlet) {
      if (source !== 'gauntlet-first-clear' || n !== this._gauntletClearRaw || n !== rawTicketsForWhole(GAUNTLET_FIRST_CLEAR_TICKETS)) return;
      this._gauntletClearRaw = 0; // Consume the goal's one-use credit before any feedback.
    }
    if (!(n > 0)) return;
    if (this.phase === 'level' && !this.def?.gauntlet && !SNACK_EXCLUDED.has(source)) this.snack.raw += n;
    if (source === 'coconut') {
      const capRaw = rawTicketsForWhole(COCONUT_CAP_PER_CLEAR);
      const room = capRaw - this.coconutRaw;
      if (room <= 0) return;
      n = Math.min(n, room);
      this.coconutRaw += n;
    } else {
      this.fieldRaw += n;
    }
    const whole = Math.min(COCONUT_CAP_PER_CLEAR, wholeTicketsFromRaw(this.coconutRaw)) + wholeTicketsFromRaw(this.fieldRaw);
    const gain = whole - this.levelTickets;
    if (gain <= 0) return;
    this.levelTickets = whole;
    // No Tickets are spent inside a level, so a lower wallet here is a hub sync or a rollback,
    // never a spend: the paid hundreds stay (an exchange lowers save.data.lifeLine instead).
    save.data.tickets += gain;
    this._grantLifeLines();
    this.game.ui.setHud('tickets', save.data.tickets);
  }

  _setLifeLine(line) {
    const next = Math.max(0, Math.floor(line));
    this.lifeLine = next;
    if (this.cp) this.cp.lifeLine = next;
  }

  _grantLifeLines() {
    const line = Math.floor(Math.max(0, save.data.tickets) / 100);
    while ((this.lifeLine || 0) < line) {
      this.lifeLine = (this.lifeLine || 0) + 1;
      if (this.cp) this.cp.lifeLine = Math.max(this.cp.lifeLine || 0, this.lifeLine);
      const lives = save.data.lives, picked = this.pickupLives;
      this.addLife(1);
      this.pickupLives = picked;
      if (save.data.lives === lives) (this.cappedLines ||= new Set()).add(this.lifeLine);
    }
  }

  _undoLifeLinesAbove(line) {
    const floor = Math.max(0, Math.floor(line));
    const current = this.lifeLine || 0;
    if (current > floor) {
      let given = 0;
      for (let paid = current; paid > floor; paid--) if (!this.cappedLines?.delete(paid)) given++;
      if (given) this.addLife(-given);
      this._setLifeLine(floor);
    }
  }

  // The 1UPs go back in place with the rollback. Where it costs no life (a trial, a boss fight, a
  // lost bonus round) their lives go back too, or each retry would pay them again.
  _undoPickupLives(kept = 0) {
    const picked = (this.pickupLives || 0) - kept;
    if (picked > 0) this.addLife(-picked);
    this.pickupLives = kept;
  }

  addLife(n) {
    const before = save.data.lives;
    save.data.lives = Math.min(99, before + n);
    this.game.ui.setHud('lives', save.data.lives);
    if (n <= 0) return; // a rollback, not a 1UP
    this.pickupLives = (this.pickupLives || 0) + save.data.lives - before;
    audio.play('sfx_pickup_1up');
    this.game.ui.banner('1UP!', '', 1);
  }

  setMask(n) {
    const prev = this.mask;
    n = Math.max(0, Math.min(3, n));
    if (n >= 3) {
      if (this.invincibleT <= 0) { audio.play('sfx_pickup_invincible'); this.game.ui.banner('INVINCIBLE!', 'Sproto power x3', 1.6); }
      this.invincibleT = 20;
      audio.setRate(1.35);
    }
    this.mask = n;
    this.game.mask.setLevel(n, prev);
    this.game.ui.setHud('mask', n);
  }

  // The cone fight's one unnamed line. A banner, so the arena keeps moving. Once per playthrough.
  _voiceSting(boss) {
    if (this.remix || this.rush || this.trial || this.def?.bossKey !== 'cone' || save.data.heardVoice) return;
    save.data.heardVoice = true;
    save.write();
    const stage = this.stage, epoch = this._lifecycleEpoch || 0;
    setTimeout(() => this._whenResumed(() => {
      if (!this._pipelineCurrent(stage, boss, epoch) || this.over) return;
      this.game.ui.banner(VOICE_STING.text, `NOBU: ${VOICE_STING.nobu}`, 2.4, { avoidBoss: true });
    }), 1400);
  }

  rescueDog(dog, speech = null) {
    if (dog?.dogId) this.freedIds.add(dog.dogId);
    const freed = this.stage.entities.filter((e) => e instanceof ConedDog && e.freed).length;
    this.game.ui.setHud('dogs', `${freed}/${this.dogsTotal}`);
    const all = freed === this.dogsTotal && this.dogsTotal > 0;
    if (all) audio.play('stg_rescue');
    const quiet = !!(this.trial || this.remix || this.rush || this.def?.gauntlet);
    if (quiet) {
      if (all) this.game.ui.banner('ALL DOGS FREE!', '', 1.6);
      return;
    }
    const line = speech || (dog ? rescueSpeech(dog, dog.rescueSays || 0) : null);
    if (all) this.game.ui.banner('ALL DOGS FREE!', line?.pack ? `NOBU: ${line.pack}` : '', 2);
    else if (line?.text) this.game.ui.banner(line.text, line.nobu ? `NOBU: ${line.nobu}` : '', 2);
  }

  checkpoint(pos, snacks) {
    this.chain.sphereGiven = false;
    this.cp = { pos: pos.clone(), facing: this.game.player.facing, seq: this.seq, tickets: save.data.tickets, levelTickets: this.levelTickets, fieldRaw: this.fieldRaw, coconutRaw: this.coconutRaw, lifeLine: this.lifeLine || 0, pickupLives: this.pickupLives || 0, snackRaw: this.snack.raw, freedIds: new Set(this.freedIds) };
    for (const entity of this.stage.entities) if (entity.kind !== 'mystery') entity.onCheckpoint?.();
    this.deathsAtCp = 0;
    this.game.feedback?.breadcrumb('checkpoint', { x: Math.round(pos.x), y: Math.round(pos.y), z: Math.round(pos.z) });
    this.game.ui.banner('CHECKPOINT!', 'yum', 1.4);
    // Golden Collar refills here. Pits never come through this path.
    this.game.player?.rechargeGuard?.();
  }

  _pushHud() {
    const ui = this.game.ui;
    ui.setHud('tickets', save.data.tickets, { show: false });
    ui.setHud('lives', save.data.lives, { show: false });
    ui.setHud('mask', this.mask, { show: false });
    const freed = this.stage ? this.stage.entities.filter((e) => e instanceof ConedDog && e.freed).length : 0;
    ui.setHud('dogs', `${freed}/${this.dogsTotal ?? 0}`, { show: false });
  }

  // ---------- death + respawn ----------
  onPlayerDeath(type) {
    if (this.dying || this._retryAbandoned() || !this._pipelineCurrent(this.stage, null, this._lifecycleEpoch || 0)) return;
    this._retirePipelineTransitions();
    const stage = this.stage, epoch = this._lifecycleEpoch || 0;
    const current = () => this._pipelineCurrent(stage, null, epoch) && !this._retryAbandoned() && this.stage === stage;
    if (import.meta.env.DEV) this.game.devTuning?.death(this, type);
    this.dying = true;
    this.game.hitFeedback?.('death');
    this.onPlayerHurt(); // Includes direct pit/crusher deaths which bypass hurt().
    if (this.phase === 'boss' && this.boss && !this.boss.defeated) {
      const phase = this.boss.phase;
      this.bossDeaths[phase] = (this.bossDeaths[phase] || 0) + 1;
      this.bossStageDeaths = this.bossDeaths[phase];
    }
    finishSessionChain(this);
    this.deaths++;
    const g = this.game;
    g.feedback?.breadcrumb('death', { type: String(type ?? ''), phase: this.phase, x: Math.round(g.player?.pos?.x ?? 0), y: Math.round(g.player?.pos?.y ?? 0), z: Math.round(g.player?.pos?.z ?? 0) });
    this.invincibleT = 0;
    audio.setRate(1);
    const prevMask = this.mask;
    this.mask = 0;
    g.mask.setLevel(0, prevMask);
    // Cards still waiting are dropped unmarked, and their one-shot track triggers are re-armed so they
    // fire again on the way back from the checkpoint. Proximity tutorials ask again by themselves.
    const dropped = g.ui.clearTutorialQueue?.() || [];
    if (dropped.length) for (const t of this.stage?.track?.triggers || []) if (t.tut && dropped.includes(t.tut)) t.fired = false;
    this._chargeDeathClock(type);
    const waitMs = type === 'fall' ? DEATH_FLOW.waitFall : DEATH_FLOW.waitOther;
    setTimeout(async () => {
      if (!current()) return;
      g.ui.deathCard(type);
      await this._deathCardDelay(DEATH_FLOW.card, DEATH_FLOW.cardSkipAfter);
      if (!current()) return;
      await g.ui.fade(1, DEATH_FLOW.fade / 1000);
      if (!current()) return;
      g.ui.clearScreen();
      // Time trials never cost lives, and neither do boss fights (as in Boss Rush): a Game Over
      // inside a fight would replay the whole level and its gate.
      if (!this.trial && this.phase !== 'boss') save.data.lives -= 1;
      if (save.data.lives < 0) {
        this.over = true;
        this.dying = false;
        g.gameOver(this);
        return;
      }
      input.clear(); // the press that skipped the card must not also jump or bite
      if (this._cardSkipped) this._respawnGuardT = RESPAWN_GUARD_SEC; // nor the next one, when the player was mashing
      this._cardSkipped = false;
      this.respawn();
      if (!current()) return;
      this.dying = false;
      g.ui.showHud(2.5);
      await g.ui.fade(0, DEATH_FLOW.fade / 1000);
    }, waitMs);
  }

  respawn() {
    if (this._retryAbandoned() || !this._pipelineCurrent(this.stage, null, this._lifecycleEpoch || 0)) return;
    finishSessionChain(this);
    this.chain.sphereGiven = false;
    removeChainDrops(this);
    const g = this.game;
    const cp = this.cp;
    this.deathsAtCp++;
    this._reopenBonusRounds(cp.seq);
    // roll back everything broken/collected after the checkpoint
    for (const e of this.stage.entities) {
      if (e instanceof Breakable && e.broken && e.brokenSeq > cp.seq) e.restore();
      else if (e instanceof ConedDog && e.freed && e.seq > cp.seq) e.restore();
      if (e instanceof Enemy) e.reset();
      if (e instanceof CrumblePlatform || e instanceof CrackedFloor || e instanceof CoconutRoller) e.reset();
      e.onRespawn?.();
    }
    this.tickets.restoreAfter(cp.seq);
    const lineBefore = this.lifeLine || 0;
    this.tickets.clearFlying();
    this._undoLifeLinesAbove(lineBefore);
    if (this.trial || this.phase === 'boss') this._undoPickupLives(cp.pickupLives);
    else this.pickupLives = cp.pickupLives || 0; // that death cost a life
    const restored = Number.isFinite(cp.lifeLine) ? cp.lifeLine : lineBefore;
    if ((this.lifeLine || 0) < restored) this._setLifeLine(restored);
    save.data.tickets = cp.tickets;
    this.levelTickets = cp.levelTickets;
    this.fieldRaw = cp.fieldRaw || 0;
    this.snack.raw = cp.snackRaw || 0;
    this.freedIds = new Set(cp.freedIds);
    this.coconutRaw = cp.coconutRaw || 0;
    this.projectiles.clear();
    g.fx.clear();
    g.player.spawnAt(cp.pos, cp.facing);
    this._endBonusRoundOnDeath();
    audio.play('sfx_nobu_respawn');
    if (!this.trial && !this.def?.gauntlet) g.player.invulnT = RESPAWN_INVULN_SEC;
    if (g.player.ride) g.player.ride.speedK = 0;
    this.stage.raftController?.restoreAtCheckpoint(cp.pos);
    if ((isPipelineSession(this) || this.remix) && this.phase === 'boss') { g.camera.endCinematic(); this.busy = false; }
    g.camera.snap(g.player);
    // Ordinary checkpoint help follows the same ladder and mode exclusions as pity spots.
    if (this.phase !== 'boss') {
      this.setMask(ddaFor(this.deathsAtCp, this).masks);
      armCheckpointPity(this);
    }
    g.mask.snapTo(g.player);
    this._pushHud();
    if (this.def?.gauntlet) audio.setRate(1.08);
    if (this.chase && this.stage.track) {
      const pr = this.stage.track.project(cp.pos.x, cp.pos.z);
      this.chase.begin(pr.s - 13, 1.6);
    }
    if (this.phase === 'boss' && this.boss) {
      this.boss.killMinions?.();
      const phase = this.boss.phaseCheckpoints === false ? 1 : this.bossPhaseCp;
      this.boss.resetToPhase(phase);
      this._applyBossDda(phase, true);
      g.ui.bossHp(this.boss.hp / this.boss.maxHp, phase);
      this.boss.active = true;
    }
  }

  // God Mode switched on mid-run (99): the run stays God-assisted even if it is switched off again.
  markGodUsed() {
    this.godUsed = true;
    if (this.phase === 'boss' && this.bossRun) this.bossRun.void = true;
  }

  // ---------- per-frame ----------
  _tickBossRun(dt) {
    const g = this.game;
    if (this.phase === 'boss' && this.bossRun && this.boss?.active && !this.boss.defeated && !this.dying && !this.busy && g.state !== 'pause') {
      this.bossRun.t += dt;
      this.bossClock = this.bossRun.t;
      // Enabling God Mode for any part of a fight permanently voids this attempt.
      if (save.data.godMode || g.player.god) this.bossRun.void = true;
    }
  }

  // A hitstop frame (Game.hitstop): nothing in the world moves, but the boss medal clock keeps
  // running, so a Speed medal is not made easier, and the camera shake and effects play on.
  updateFrozen(dt) {
    const g = this.game;
    if (!this.stage || this.loading || !this._pipelineCurrent(this.stage, null, this._lifecycleEpoch || 0)) return;
    this._updateDeathCard(dt);
    this._tickBossRun(dt);
    g.camera.update?.(dt, g.player);
    g.fx.update?.(dt);
  }

  update(dt) {
    const g = this.game;
    this._updateDeathCard(dt);
    if (this._respawnGuardT > 0) { this._respawnGuardT -= dt; input.drop(RESPAWN_GUARD_ACTIONS); }
    if (!this.stage || this.loading || !this._pipelineCurrent(this.stage, null, this._lifecycleEpoch || 0)) return;
    this.godUsed ||= !!save.data.godMode;
    if (this.def?.gauntlet && !this.dying && !this.busy && !g.player.frozen && !g.ui.talking && g.state !== 'pause') this.gauntletT += dt;
    this._tickBossRun(dt);
    if (this.invincibleT > 0) {
      this.invincibleT -= dt;
      if (this.invincibleT <= 0) {
        this.invincibleT = 0;
        audio.setRate(this.def?.gauntlet ? 1.08 : 1);
        this.setMask(2);
      }
    }
    updateGauntletLook(g.player,save.data,this,dt);
    this.stage.update(dt, g.player);
    g.player.update(dt, this.stage, g.camera.basis);
    updateSharedLook(g.player, this, dt);
    if (import.meta.env.DEV) g.devTuning?.update(this, dt);
    updateSessionChain(this, dt);
    if (this.rain) this._updateRain(dt);
    if (this.bonusRound && !this.busy && !g.player.dead && g.player.pos.y < this.bonusRound.R.floorY - 4) this._leaveBonusRound(false);
    if (this.trialRunning && !this.busy && !g.player.frozen && !g.player.dead && !g.ui.talking) {
      if (this.freezeT > 0) this.freezeT = Math.max(0, this.freezeT - dt);
      else this.trialT += dt;
      // Rebuild the clock text only when the shown centisecond or the frozen tint changes.
      const cs = Math.round(this.trialT * 100), frozen = this.freezeT > 0;
      if (cs !== this._trialCs || frozen !== this._trialFrozen) {
        this._trialCs = cs;
        this._trialFrozen = frozen;
        g.ui.trialTime(fmtTime(this.trialT), frozen);
      }
      this._ghost('tick', dt);
    }
    const tr = this.stage.track;
    if (tr && !g.player.dead) {
      const ps = g.player.body.s ?? 0;
      for (const t of tr.triggers) if (!t.fired && ps >= t.d && ps < t.d + 25) { t.fired = true; t.fn(g.player); }
    }
    this.tickets.update(dt);
    this.projectiles.update(dt);
    this._nobuRing();
    g.mask.update(dt, g.player, g.camera.cam);
    g.camera.update(dt, g.player);
    this.stage.followSky(g.camera.cam);
    g.fx.update(dt);
  }

  // Boss-fight readability: a ring on the floor under Nobu while a boss is fighting, so he can be
  // found at a glance from the far arena camera. It belongs to the stage and goes with it.
  _nobuRing() {
    const stage = this.stage, boss = this.boss, on = !!boss && boss.active && !boss.defeated;
    if (!stage?.scene || (!on && !stage.nobuRing)) return;
    if (!stage.nobuRing) stage.scene.add(stage.nobuRing = makeNobuRing());
    placeNobuRing(stage.nobuRing, stage.world, this.game.player, on);
  }

  /** What the arena camera must keep in frame (GameCamera "Arena fit"). */
  _fitPoints(set) {
    const boss = this.boss;
    return collectThreats({ player: this.game.player, boss: boss?.active ? boss : null, projectiles: this.projectiles, scene: this.stage?.scene }, set);
  }

  // Belly flop shockwave: breaks / squashes everything nearby.
  onFlop(pos) {
    const g = this.game;
    g.camera.shake(0.45, 0.3);
    g.hitFeedback?.('flop');
    g.fx.ring(pos.x, pos.y, pos.z, { color: 0xffffff, radius: 2.4 });
    g.fx.puff(pos.x, pos.y + 0.1, pos.z, { count: 8, size: 0.5, color: 0xf0e8d8, speed: 4 });
    for (const e of [...this.stage.entities]) {
      if (e.dead || !e.onFlop || !e.interactive) continue;
      const dx = e.pos.x - pos.x, dz = e.pos.z - pos.z, dy = e.pos.y - pos.y;
      if (dx * dx + dz * dz < 2.5 * 2.5 && Math.abs(dy) < 1.6) e.onFlop(g.player);
    }
  }

  dispose() {
    this.disposed = true;
    save.releaseWallet(this);
    this._retirePipelineTransitions();
    // Only what this session put up: a newer loading screen or dialogue has another token or owner.
    this.game.ui.cancelLoading?.(this._goalLoadingToken);
    this.game.ui.cancelSay?.(this._goalIntroDialog);
    this._cancelGoalRain();
    clearGauntletLook(this.game.player);
    clearSharedLook(this.game.player);
    if (this.def?.gauntlet) audio.setRate(1);
    this._ghost('dispose'); // before the stage, which frees whatever is still in its scene
    if (this.stage) this.stage.dispose();
  }
}
