// Game: renderer, main loop, and the state machine (title, cutscenes, map, play, complete, game over, ending).
import * as THREE from 'three';
import { Assets } from '../art/assets.js';
import { input } from '../core/input.js';
import { HINTS } from '../core/prompts.js';
import { HITSTOP_MS, RUMBLE } from '../config/feedback.js';
import { audio } from '../audio/audio.js';
import { save, START_LIVES } from '../core/save.js';
import { settleClear } from './clearSettlement.js';
import { UI } from '../ui/ui.js';
import { GameCamera } from '../camera/camera.js';
import { Player, createNobuModel } from '../player/player.js';
import { NobuAnimator } from '../player/nobuAnim.js';
import { dressNobuModel, setCollarGlow } from '../player/accessories.js';
import { Loadout } from '../gear/loadout.js';
import { VISIBLE_SLOTS, SLOT_LABEL, itemById } from '../gear/catalog.js';
import { SprotoMask, maskMesh } from '../entities/mask.js';
import { RushSession } from './rushSession.js';
import { rushAvailable } from './rushArenas.js';
import { Session, LEVEL_NAMES, TRIAL_TARGETS, fmtTime, ownsAsyncLifecycle, isPipelineSession } from './session.js';
import { trialLayout, trialVariant } from '../config/trials.js';
import { remixAvailable, sessionModes } from './remix.js';
import { REMIX_TEXT, MOVES, MOVES_TEXT, TUTORIALS, KENNEL_NOBU, COLOR_BONE_NOBU, BONE_PICKUP_NOBU, BONUS_CLEAR_NOBU, SAVE_TEXT, PICTURE_TEXT, CREDITS_SOUND } from '../story/script.js';
import { nextMainLevel, isFinalStoryLevel, unlockFollowingMain } from './mainProgression.js';
import { chapterMapPaths, chapterMapMarkup } from './chapterMapPaths.js';
import { LEVELS, MAP_ORDER, levelDef, isOpen } from '../levels/registry.js';
import { RUSH_TEXT, MASTERY_TEXT, KENNEL_TEXT, REWARD_TEXT, BONE_TEXT, INTRO, RESCUE, ENDING, BETWEEN, TRIAL_TEXT, CHAPTER2, MAIN_UNLOCK_TEXT, QUEEN_ENDING, SECRET_ENDING, SECRET_ENDING_HINT, GAUNTLET_TEXT } from '../story/script.js';
import { crashGuard } from '../core/crashGuard.js';
import { hub, TICKETS_PER_VERSE, maxExchangeTickets } from '../hub/hubBridge.js';
import { sharedItems } from '../hub/sharedItems.js';
import { hubVisitStarting } from '@metaverse/hub-sdk';
import { beginVisit } from '../hub/account.js';
import { ACCOUNT_METHODS, signInRow, toHub } from './accountPages.js';

import { runBones, boneContext, savedBoard } from './bones.js';
import { nextGoal, savedGoalStats } from './hints.js';
import { openCompleteTally, advanceCompleteTally } from './completeTally.js';
import { goodBoyPercent, secretEndingUnlocked, kennelUnlocks, totalDogs } from './progress.js';

import { Kennel } from './kennel.js';
import { kennelStatus, missingSecrets, selectedTint } from './kennelData.js';
import { trialTargetLine, eligibleTrialLine, bossMedalPanel, perfectPaw } from './masteryView.js';
import { goalLine } from './rivalMenu.js';
import { applyFurTint } from '../player/furTint.js';
import { fullscreen } from '../ui/fullscreen.js';
import { graphics } from '../core/graphics.js';
import { TRAIL_METHODS, notebook, signpost, trailList, bindTrailList, applyReducedMotion, onSystemMotion } from './trailMenus.js';
import { MENU_METHODS, MAIN_MENU, CONTROLS, exitHub, fullscreenItems, menuHtml, bindMenu, ensureMenuTip } from './menus.js';

const HUB_GAME_ID = 'nobu'; // hub SDK game id (src/hub/hubBridge.js)

const MEDAL = { gold: '🥇', silver: '🥈', bronze: '🥉', platinum: '💎' };
function esc(text) {
  return String(text).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
}

const hostGauntlet = (host) => Object.values(LEVELS).find((def) => def.gauntlet && def.host === host);
const retiresOnLeave = (session) => !!(session?.rush || session?.def?.gauntlet || ownsAsyncLifecycle(session));
/**
 * Retires the session the game is leaving (map, title, another level). Its timers, fades and
 * dialogue must not act on the next screen, and its stage gives back its GPU memory. A session
 * retired before its last frames were drawn (a quit fades out over the level) has its stage
 * disposed once more here, for what those frames uploaded again.
 */
function retireSession(session) {
  if (!session) return;
  if (!session.disposed) session.dispose?.();
  else session.stage?.dispose?.();
}
const pipelineCurrent = (game, session, stage = session.stage, epoch = session._lifecycleEpoch || 0) =>
  !isPipelineSession(session) || (!session.disposed && !session.over && game.session === session &&
    game.stage === stage && session.stage === stage && epoch === (session._lifecycleEpoch || 0));
const gauntletMedals = (row = {}) => ['clear', 'allBoxes', 'flawless'].map((key) =>
  `<span data-gauntlet-medal="${key}" title="${esc(GAUNTLET_TEXT[key])}">${row[key] ? '●' : '○'}</span>`).join(' ');

function goalHint(game, id, stats = null) {
  const def = levelDef(id), data = save.data;
  return nextGoal(savedBoard(data, id), stats || savedGoalStats(data, id, def), {
    hidden: def.hidden, bonus: def.bonus, trialAvailable: !!def.trial, god: !!(data.godMode || stats?.godUsed || (stats && String(game.session?.level) === String(id) && game.session.godUsed)),
    sniffer: kennelUnlocks(data, totalDogs(LEVELS)).includes('sniffer'),
  }, game.player?.abilities || {}, REWARD_TEXT).text;
}

const HITSTOP_CARRY = ['jump', 'bite', 'slide', 'bark', 'dash'];
const _bossProbe = new THREE.Vector3();
// The boss bar must not hide the boss: it goes see-through while the boss is drawn behind it (UI.bossGhost).
function updateBossBar(game, s) {
  const boss = s.boss, cam = game.camera?.cam, ui = game.ui;
  if (!ui?.bossGhost) return;
  if (!boss?.active || boss.defeated || !boss.pos || !cam?.isCamera) { ui.bossGhost(false); return; }
  // Feet to head: a tall boss (the Queen) or one that rears up (the Bird) is behind the bar with its
  // head long before its middle is.
  const base = boss.pos.y + (boss.size?.oy ?? 0), height = Math.max(1.5, boss.size?.h ?? 1.5);
  _bossProbe.copy(boss.pos); _bossProbe.y = base; _bossProbe.project(cam);
  const x = (_bossProbe.x + 1) / 2, y = (1 - _bossProbe.y) / 2, front = _bossProbe.z < 1;
  _bossProbe.copy(boss.pos); _bossProbe.y = base + height; _bossProbe.project(cam);
  const top = (1 - _bossProbe.y) / 2, ok = front && _bossProbe.z < 1;
  // half its width on screen (the arena cameras look down -z, so world x is screen x)
  _bossProbe.copy(boss.pos); _bossProbe.x += (boss.size?.w ?? 0) / 2; _bossProbe.y = base + height; _bossProbe.project(cam);
  ui.bossGhost(ok, x, y, top, Math.abs((_bossProbe.x + 1) / 2 - x));
}

// One simulation step is at most about this long: a slower frame runs several, so jumps, speeds and
// clocks do not depend on the frame rate. A frame at 60 fps (anything over 40) is one step of its real length.
export const STEP_SEC = 1 / 60;
// The longest frame that is caught up in full (4 fps). Anything longer is a stall (a busy tab, a
// sleeping laptop): the world moves on by STALL_SEC only.
export const CATCH_UP_SEC = 0.25;
export const STALL_SEC = 0.05;
/** How a frame `sec` long is simulated: `steps` updates of `dt` seconds. */
export function frameSteps(sec) {
  const total = sec > CATCH_UP_SEC ? STALL_SEC : Math.max(0, sec);
  const steps = Math.max(1, Math.round(total / STEP_SEC));
  return { steps, dt: total / steps };
}

/**
 * True from the moment a level, a mode or the Kennel is chosen until it takes over the screen (the
 * fade, or art still loading). The old screen's state is still set, so nothing may act on it or draw
 * a menu that would end up over the level. A newer launch, or leaving, ends it.
 */
const entering = (game) => game._enterEpoch != null && game._enterEpoch === game._launchEpoch;

/** Why the pause menu cannot open over the level right now. */
const pauseBlocked = (game, s) => !!(game.ui.loadingShown?.() || game.ui.talking || s.dying || s.disposed);

/**
 * Enter, Space or pad A on a focused button of the screen presses that button, not the selected item
 * of the menu behind it. Menu rows (data-mi) select themselves on focus and keep their own confirm.
 * A button that redraws its screen (data-keep) keeps the focus, so the next press repeats it.
 */
function pressFocused(game) {
  if (!input.confirmPressed()) return false;
  const el = document.activeElement, root = game.ui?.root;
  if (!el?.matches?.('button:not([data-mi])') || !root?.contains?.(el)) return false;
  const keep = el.dataset.keep;
  input.clear();
  el.click();
  if (keep && !el.isConnected) {
    const twins = [...root.querySelectorAll('button[data-keep]:not(:disabled)')];
    (twins.find((b) => b.dataset.keep === keep) || twins.find((b) => b.dataset.keep === 'back'))?.focus();
  }
  return true;
}

/** The atlas shows the selected level's Smog Remix, or the level itself again. */
function toggleRemix(game) { game.mapRemix = !game.mapRemix; audio.play('ui_move'); game._drawMap(); }

// Exit to Hub waits this long at most for the cloud save before leaving the page.
export const EXIT_FLUSH_MS = 800;

/** Resolves when `flush()` settles or after `ms`, whichever is first. Never rejects. */
export function flushBeforeExit(flush, ms = EXIT_FLUSH_MS) {
  let timer;
  const sent = Promise.resolve().then(flush).catch((err) => console.warn('[save] flush before exit failed', err));
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, ms); });
  return Promise.race([sent, timeout]).finally(() => clearTimeout(timer));
}

// Where the title stage (Nobu, mound, mask) stands, as [x, y] in the title scene. The title camera
// has a 40 degree lens 6.2 m back, so half the view at the stage is tan(20 deg) * 6.2 * aspect wide.
export const TITLE_STAGE_SIDE = 0.69;
export function titleStageSpot(state, aspect) {
  if (state === 'wardrobe') return [1.1, 0];
  const half = Math.tan(Math.PI / 9) * 6.2 * aspect;
  const x = Math.min(3.2, Math.max(1.1, 0.2 + TITLE_STAGE_SIDE * half));
  return [x, state === 'credits' ? -0.55 : 0];
}

export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    // three r186 removed PCFSoftShadowMap: it warned and used PCFShadowMap anyway.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new GameCamera(innerWidth / innerHeight);
    this.state = 'loading';
    this.session = null;
    this.stage = null;
    this.fx = null;
    this.flyingMasks = [];
    this.last = performance.now();
    this.hubExit = false;
    this.exchangeOpen = false;
    this.exAmount = TICKETS_PER_VERSE;
    this.exBusy = false;
    /** Counts frames that throw; halts the loop and shows the "Something broke" panel after a streak. */
    this.crash = crashGuard;
    /** True while the feedback window is open: nothing updates, whatever the state. See hold(). */
    this.held = false;
    /**
     * True while the feedback screenshot is taken (src/hub/feedback.js): like held, and the frame on
     * screen is not drawn again either, so the page's HTML is copied without a game frame in between.
     */
    this.still = false;
    /** Feedback handle (src/hub/feedback.js), set by main.js. Absent in tests. */
    this.feedback = null;
    /** On-screen controls (src/ui/touchControls.js), set by main.js. Absent in tests. */
    this.touch = null;
    /** True while the browser has taken the graphics context away: nothing updates, a note is up. */
    this.pictureLost = false;
    window.addEventListener('resize', () => this.resize());
    graphics.onChange(() => { this.resize(); this.session?.stage?.applyGraphics?.(); });
    // Another tab saved progress; a hidden page pushes account progress before it may close.
    window.addEventListener('storage', (e) => save.storageChanged(e.key));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { void save.flush(); this.playerAway(); } });
    window.addEventListener('blur', () => this.playerAway());
    window.addEventListener('focus', () => this.playerBack());
    // three.js rebuilds its own state after a restore; the game only has to wait for it.
    canvas.addEventListener('webglcontextlost', () => this.setPictureLost(true));
    canvas.addEventListener('webglcontextrestored', () => this.setPictureLost(false));
    // Dialogue takes a click as well as confirm. The feedback window sits outside these two elements.
    window.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && !this.held && !this.ui?.modalOpen && (e.target === canvas || uiRoot.contains(e.target))) this.pressAnywhere(e);
    });
    window.addEventListener('beforeunload', (e) => {
      if (this.unloadWarns()) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /** A click or a finger on the picture: turns the dialogue line, or skips a death card. */
  pressAnywhere(e) {
    if (this.ui?.talking) { input.usePointer(e); this.ui.clickDialog(); }
    else if (e.pointerType === 'touch' && this.state === 'play' && this.session?.dying) input.press(['confirm'], e);
  }

  /** Closing the tab mid-level (playing or paused) asks first: the level's Tickets are not banked yet. */
  unloadWarns() {
    return !this.hubExit && (this.state === 'play' || this.state === 'pause');
  }

  /**
   * The player went to another window or tab mid-level: open the pause menu now, or as soon as the
   * loading screen, the dialogue, a boss entrance or a death is over.
   */
  playerAway() {
    const s = this.session;
    if (this.state !== 'play' || !s || this.held || this.still || this._hubExiting) return;
    if (document.activeElement?.tagName === 'IFRAME') return; // focus went into a frame of this page
    if (!pauseBlocked(this, s) && !s.busy) { this._pauseQueued = false; this.openPause(); }
    else this._pauseQueued ||= 'away';
  }

  /** Back before that menu could open: there is nothing left to pause for. */
  playerBack() { if (this._pauseQueued === 'away') this._pauseQueued = false; }

  /** The graphics context went away or came back: hold the game and say so until the picture is back. */
  setPictureLost(lost) {
    this.pictureLost = lost;
    if (lost) this.playerAway();
    this.ui?.notice(lost ? PICTURE_TEXT : null);
  }

  /** For the menus: see entering(). */
  isEntering() { return entering(this); }

  _redrawProgress() {
    if (!this.ui) return;
    this.ui.godBadge?.(save.data.godMode, hub.inSession);
    if (this.controlsScreen || this.sysMenu) return;
    if (this.trail) {
      if (this.state === 'map' && ['junction', 'stages', 'modes'].includes(this.trail.page)) this.drawTrail();
      return;
    }
    if (this.state === 'map') this._drawMap();
    else if (this.state === 'title' && this.titleMenu) this._drawTitleMenu();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const pix = save.data.pixelated;
    const ratio = graphics.pixelRatio(w, h, { pixelated: pix, dpr: devicePixelRatio });
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.canvas.style.imageRendering = pix ? 'pixelated' : 'auto';
    this.camera.cam.aspect = w / h;
    this.camera.cam.updateProjectionMatrix();
    if (this.titleCam) { this.titleCam.aspect = w / h; this.titleCam.updateProjectionMatrix(); }
    if (this.kennel?.yard.camera) { this.kennel.yard.camera.aspect = w / h; this.kennel.yard.camera.updateProjectionMatrix(); }
  }

  async boot() {
    beginVisit(); // first: it puts the player's own address back after a sign-in and drops a ticket that is not the hub's
    save.load();
    // A hub visit holds progress in memory until hub.init() knows the account (src/core/save.js).
    if (hubVisitStarting(HUB_GAME_ID)) save.hold();
    input.loadBindings(); // CONTROLLER SETTINGS (src/core/controls.js)
    const hubInit = hub.init().catch((err) => { save.release(); throw err; });
    // The account, not the outbox / ticket / score flushes that init runs after it, gates the title.
    const hubReady = hub.authReady ? hub.authReady() : hubInit;
    audio.setVolumes(save.data.musicVol, save.data.sfxVol);
    this.uiRoot.innerHTML = '<div class="loading"><div class="big-title" style="font-size:52px">NOBU</div><div class="bar"><div class="fill"></div></div><div class="hint">Waking up the island...</div></div>';
    const fill = this.uiRoot.querySelector('.fill');
    // Only the title screen's art blocks boot; the rest loads behind the title (src/art/assetTiers.js).
    await Assets.initBoot((p) => { fill.style.width = `${Math.round(p * 100)}%`; });
    Assets.loadRest().then(() => this._restAssetsLoaded());
    await Promise.race([hubReady, new Promise((r) => setTimeout(r, 6000))]);
    this.uiRoot.innerHTML = '';
    this.ui = new UI(this.uiRoot);
    applyReducedMotion();
    onSystemMotion(() => { applyReducedMotion(); if (this.trail?.page === 'settings') this.refreshPrompts(); });
    this.ui.onClick = (e) => this._onMenuClick(e);
    input.gestureHook = (acts) => this._menuGesture(acts);
    // FULL SCREEN labels follow the browser, including Esc or F11 leaving full screen.
    fullscreen.onChange(() => { if (this.ui) this.refreshPrompts(); });
    fullscreen.onRefused = () => this.ui?.banner('FULL SCREEN', input.prompt('Press ENTER, click it, or press F11', 'Click it with the mouse, or press F11', 'Tap it again'), 2.2);
    this.ui.godBadge(save.data.godMode, hub.inSession);
    this.loadout = new Loadout();
    const unavailable = this.loadout.resync();
    this.player = new Player(this);
    this.accessories = { flashCollar: (charged) => setCollarGlow(this.player?.model, charged) };
    hubReady.then(() => {
      this.ui.godBadge(save.data.godMode, hub.inSession);
      this._applyHubGear();
      this._redrawProgress();
    }, () => {});
    // The wallet sync and flushes finish later: show their balance on the open menu too.
    if (hubInit !== hubReady) hubInit.then(() => this._redrawProgress(), () => {});
    // Progress that arrives later (the account's cloud save, another tab) shows on the open menu.
    save.subscribe(() => this._redrawProgress());
    // A hub balance (an earn settling, a sync, an exchange) changes the wallet the map shows.
    hub.onBalance?.(() => this._redrawProgress());
    if (unavailable.length) this.ui.banner('Gear unavailable', unavailable.join(', '), 2.4);
    this._watchStorage();
    this.mask = new SprotoMask(this);
    this.resize();
    this._buildTitleScene();
    this.toTitle();
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---------------- main loop ----------------
  // The whole frame (input, update, UI, render) runs inside the crash guard and the next frame is
  // always scheduled. A throw ends that frame; a streak of failing frames halts the game (the panel
  // shows and nothing updates), and the console gets each distinct error only once.
  loop(now, manual = false) {
    try {
      if (!this.crash.halted) {
        const from = this.last, { steps, dt } = frameSteps((now - from) / 1000);
        this.last = now;
        graphics.frame(now - from, this.state === 'play' && !this.held && !this.session?.loading);
        input.poll();
        if (this.held || this.still || this._hubExiting || this.pictureLost) {
          // Feedback window open (or no graphics context): keep the picture, drop every press, advance nothing. While its
          // screenshot is taken the canvas keeps the frame already on it, so draw nothing at all.
          input.clear();
          if (!this.still) this.render();
        } else {
          if (input.anyPressed()) audio.unlock();
          const split = steps > 1 && this.state === 'play'; // menus take every press at once
          if (split) input.splitFrame(from, now);
          for (let i = 0; i < steps; i++) {
            if (i) input.nextStep();
            if (split) input.step(i + 1 < steps ? from + (now - from) * (i + 1) / steps : now);
            this.update(dt);
            if (!i && input.deviceSwitched()) this.refreshPrompts();
            this.ui.popupHold = this.state !== 'play' || !!this.sysMenu || !!this.controlsScreen; // tutorial cards wait, hidden, behind the pause menu and other screens
            this.ui.update(dt);
            if (this.held || this.still || this._hubExiting) break; // this step opened feedback or left for the hub
          }
          this.render();
        }
        this.touch?.update();
        fullscreen.reset(); // a FULL SCREEN keydown no menu frame consumed
        this.crash.frameOk();
      }
    } catch (e) {
      this.crash.frameFailed(e);
    } finally {
      if (!manual) requestAnimationFrame((t) => this.loop(t));
    }
  }

  // Freeze for the feedback window. The state machine is left alone (play stays play, a menu
  // stays that menu, a cutscene keeps its panel): the loop just stops updating, so the trial
  // clock, bosses and timers that run on dt all stand still and the pause menu never opens.
  // Returns the token release() needs.
  hold() {
    const token = { state: this.state, held: this.held };
    this.held = true;
    input.releaseAll();
    return token;
  }

  // Undo hold(): the same state as before, no held keys, and no dt jump on the next frame.
  release(token) {
    this.held = !!token?.held;
    input.releaseAll();
    this.last = performance.now();
  }

  // Redraw the open menu so its control prompts match the device just used (keyboard, pad or touch), and
  // so FULL SCREEN shows the browser's state.
  refreshPrompts() {
    if (this.controlsScreen) { this.controlsScreen.draw(); return; }
    if (this.sysMenu) { this._drawSysMenu(); return; }
    if (this.trail) { this.drawTrail(); return; }
    if (this.state === 'title' && this.titleMenu) this._drawTitleMenu();
    else if (this.state === 'gameover') this._drawGameOver();
    else if (this.state === 'map') this._drawMap();
    else if (this.state === 'pause') { if (this.pauseExitSel != null) this._drawPauseExit(); else if (this.pauseMoves) this._drawMoves(); else this._drawPause(); }
    else if (this.state === 'wardrobe') this._drawWardrobe();
    else if (this.state === 'kennel' && !this.kennel?.disposed) this.kennel?.draw();
    else if (this.state === 'cutscene') { const skip = this.ui.screen?.querySelector?.('.cut-skip'); if (skip) skip.innerHTML = input.prompt(HINTS.cutscene); }
    else if (this.state === 'title' && !this.titleMenu) {
      const footer = this.ui.screen?.querySelector?.('.title-footer');
      if (footer) footer.innerHTML = input.prompt(HINTS.title);
    } else if (this.state === 'complete') {
      const tip = this.ui.screen?.querySelector?.('.menu-tip');
      if (tip) tip.innerHTML = input.prompt(HINTS.resultsMenu);
    }
  }

  update(dt) {
    if (entering(this) && this.state !== 'play') return;
    // CONTROLLER SETTINGS and the system menu sit on top of whatever screen opened them.
    if (this.controlsScreen) { this.controlsScreen.update(dt); return; }
    if (this.sysMenu) { this.updateSysMenu(dt); return; }
    if (this.accountTick()) return;
    if (this.trail) { this.updateTrail(); return; }
    if (this.state !== 'play' && pressFocused(this)) return;
    switch (this.state) {
      case 'title': this.updateTitle(dt); break;
      case 'cutscene': this.updateCutscene(dt); break;
      case 'map': this.updateMap(dt); break;
      case 'play': this.updatePlay(dt); break;
      case 'pause': this.updatePause(dt); break;
      case 'wardrobe': this.updateWardrobe(dt); break;
      case 'kennel': this.kennel.update(dt, input); break;
      case 'complete': this.updateComplete(dt); break;
      case 'gameover': this.updateGameOver(dt); break;
      case 'credits': this.updateCredits(dt); break;
      default: break;
    }
  }

  render() {
    if (this.state === 'title' || this.trail || (this.state === 'pause' && !this.pauseMoves)) return;
    if (this.state === 'credits' || this.state === 'wardrobe') {
      this._placeTitleStage();
      this.renderer.render(this.titleScene, this.titleCam);
    } else if (this.state === 'kennel') {
      this.renderer.render(this.kennel.yard.scene, this.kennel.yard.camera);
    } else if ((this.state === 'play' || this.state === 'pause') && this.session?.stage) {
      this.renderer.render(this.session.stage.scene, this.camera.cam);
    } else {
      this.renderer.setClearColor(0x12051f);
      this.renderer.clear();
    }
  }

  // ---------------- title ----------------
  _buildTitleScene() {
    const s = new THREE.Scene();
    s.background = Assets.tex('bg_title');
    s.add(new THREE.HemisphereLight(0xfff0e0, 0x705040, 1.4));
    const sun = new THREE.DirectionalLight(0xffe0c0, 1.6);
    sun.position.set(-2, 4, 5);
    s.add(sun);
    this.titleNobu = createNobuModel(save.data.nobuModel);
    this.titleNobuKind = save.data.nobuModel;
    this.titleAnim = new NobuAnimator();
    // Nobu, his mound and the mask stand on one stage group, so a screen can move all three together.
    this.titleStage = new THREE.Group();
    s.add(this.titleStage);
    this.titleNobu.root.position.set(0, -0.2, 0);
    this.titleNobu.root.rotation.y = -0.35;
    this.titleStage.add(this.titleNobu.root);
    const mound = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.6, 0.4, 20), new THREE.MeshLambertMaterial({ map: Assets.tiled('tex_l1_ground') }));
    mound.position.set(0, -0.4, 0);
    this.titleStage.add(mound);
    this.titleMask = maskMesh(0.5);
    this.titleMask.position.set(0.75, 1.55, 0.2);
    this.titleStage.add(this.titleMask);
    this.titleScene = s;
    this.titleCam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 100);
    this.titleCam.position.set(0, 1.0, 6.2);
    this.titleCam.lookAt(0.2, 1.0, 0);
    this.titleIdle = 0;
    this._placeTitleStage();
    this._dressTitleNobuGear();
  }

  // Gear GLBs (the Champions Crown) arrive with the background load: dress Nobu again with them.
  _restAssetsLoaded() {
    if (this.player?.model) dressNobuModel(this.player.model, this.loadout);
    this._dressTitleNobuGear();
  }

  // Run `fn` now if the background art is in, else behind the loading screen once it is.
  _afterAssets(kicker, title, fn) {
    if (Assets.isReady?.() !== false || !this.ui?.showLoading) return fn();
    const token = this.ui.showLoading(kicker, title);
    this.ui.loadingProgress(0, 'Loading art...');
    const epoch = this._enterEpoch = this._launchEpoch = (this._launchEpoch || 0) + 1;
    return Assets.whenReady((p) => { if (this.ui._loadEpoch === token) this.ui.loadingProgress(p, 'Loading art...'); })
      .then(() => this.ui.hideLoading(undefined, token))
      .then((shown) => {
        if (epoch !== this._launchEpoch) return undefined;
        this._enterEpoch = null;
        return shown ? fn() : undefined;
      });
  }

  _dressTitleNobuGear() {
    if (this.titleNobu) { dressNobuModel(this.titleNobu, this.loadout); this.applyKennelTint(this.titleNobu, {}); }
  }

  _applyHubGear() {
    if (!this.loadout) return;
    const lost = this.loadout.resync();
    sharedItems.load(); // in the background: what is worn is known already, from init
    this.player?.applyGear({ refill: false });
    this._dressTitleNobuGear();
    if (lost.length && this.ui) this.ui.banner('Gear unavailable', lost.join(', '), 2.4);
    if (this.state === 'wardrobe') this._drawWardrobe();
  }

  // The title menu and the credits text sit in the middle of the screen, so Nobu's mound stands to
  // the right of them: a fixed share of the way to the screen edge, whatever the window's shape.
  // (He used to stand at x 1.1, behind the menu items at 16:9.) The wardrobe keeps its own spot.
  _placeTitleStage() {
    if (!this.titleStage || !this.titleCam) return;
    const [x, y] = titleStageSpot(this.state, this.titleCam.aspect);
    this.titleStage.position.set(x, y, 0);
  }

  _refreshTitleNobu() {
    if (this.titleNobuKind === save.data.nobuModel) return;
    this.titleStage.remove(this.titleNobu.root);
    this.titleNobu = createNobuModel(save.data.nobuModel);
    this.titleNobuKind = save.data.nobuModel;
    this.titleNobu.root.position.set(0, -0.2, 0);
    this.titleNobu.root.rotation.y = -0.35;
    this.titleStage.add(this.titleNobu.root);
    this._dressTitleNobuGear();
  }

  applyKennelTint(model = this.player?.model, context = this.session || {}) {
    applyFurTint(model, selectedTint(save.data, LEVELS, context));
  }

  openKennel(mode = null) {
    if (!isOpen('kennel', save.data)) return false;
    if (Assets.isReady?.() === false) return this._afterAssets('THE KENNEL', 'THE KENNEL', () => this.openKennel(mode));
    this._launchEpoch = (this._launchEpoch || 0) + 1;
    this.kennel?.dispose();
    this.session?.dispose(); this.session = null; this.ui.godTally?.(null);
    this.ui.trialTime(null); this.ui.hideHud(); this.ui.bossHide(); this.ui.clearScreen();
    this.state = 'kennel';
    this.kennel = new Kennel(this, KENNEL_TEXT);
    if (mode === 'sniffer' && this.kennel.mode !== 'golden' && this.kennel.status.unlocks.includes('sniffer')) { this.kennel.mode = 'sniffer'; audio.play('sfx_nobu_idle_sniff'); this.kennel.draw(); }
    this.ui.fade(0);
    return true;
  }

  toTitle() {
    this.ui?.clearTutorialQueue?.({ current: true });
    this._launchEpoch = (this._launchEpoch || 0) + 1;
    this.ui.trialTime(null);
    this.state = 'title';
    // A level's banner goes with it; a banner shown with no level running (boot) stays.
    if (this.session) this.ui.clearBanner?.();
    this._pauseQueued = false;
    retireSession(this.session);
    this.session = null; this.ui.godTally?.(null);
    this._refreshTitleNobu();
    this.applyKennelTint(this.titleNobu, {});
    this.titleScene.background = Assets.tex('bg_title');
    if (this.trail) this.dismissTrail();
    this.titleMenu = true;
    this.titleSel = 0;
    this.ui.hideHud();
    this.ui.bossHide();
    this._drawTitleMenu();
    this.ui.fade(0);
    audio.playMusic('title');
  }

  _titleItems() {
    const items = [];
    if (save.hasProgress()) items.push({ id: 'continue', label: 'CONTINUE' });
    items.push({ id: 'new', label: 'NEW GAME' });
    items.push({ id: 'wardrobe', label: 'WARDROBE' });
    items.push({ id: 'settings', label: 'SETTINGS' });
    // Standalone too: exitToHub then opens the hub page (hub.exit falls back to its URL).
    items.push(exitHub('RETURN TO HUB'), ...signInRow());
    return items;
  }

  /** True when progress goes to a hub account's cloud save, so a browser that cannot save loses none. */
  _savesToHub() {
    return save.owner().kind === 'account' && hub.sessionOver()?.savesContinue !== false;
  }

  /** A save this browser cannot keep (full or blocked storage): one banner, and a note on the title. */
  _watchStorage() {
    this._unwatchStorage?.();
    this._unwatchStorage = save.onStorage(() => { this._warnStorage(); this._redrawProgress(); });
    this._warnStorage();
  }

  /**
   * NOBU-009: the first time this page finds the browser not keeping the save, a banner says so,
   * once. A banner already up (gear unavailable, a level's RUN!) finishes first.
   */
  _warnStorage() {
    if (this._storageWarned || save.storageOk() || !this.ui) return;
    if (this.ui.bannerT > 0) {
      clearTimeout(this._storageWarnTimer);
      this._storageWarnTimer = setTimeout(() => this._warnStorage(), Math.ceil(this.ui.bannerT * 1000) + 100);
      return;
    }
    this._storageWarned = true;
    this.ui.banner(SAVE_TEXT.banner, this._savesToHub() ? SAVE_TEXT.bannerHub : SAVE_TEXT.bannerLocal, 4);
  }

  _drawTitleMenu() {
    const items = this._titleItems();
    this.titleSel = Math.min(this.titleSel, items.length - 1);
    let status = save.hasProgress() ? BONE_TEXT.goodBoyPercent(goodBoyPercent(save.data, LEVELS).total) : 'Bark Jungle · Trailhead';
    if (!save.storageOk()) status += ` · ${this._savesToHub() ? SAVE_TEXT.noteHub : SAVE_TEXT.noteLocal}`;
    this.ui.setScreen(signpost('Nobu: Saviour Dog', trailList('title', items, this.titleSel), status), 'trail-scenic');
    bindTrailList(this, 'title', this.titleSel);
  }

  updateTitle() {
    const items = this._titleItems();
    if (this.titleSel >= items.length) this.titleSel = items.length - 1;
    if (input.pressed('up') || input.pressed('left')) { this.titleSel = (this.titleSel + items.length - 1) % items.length; audio.play('ui_move'); this._drawTitleMenu(); }
    if (input.pressed('down') || input.pressed('right')) { this.titleSel = (this.titleSel + 1) % items.length; audio.play('ui_move'); this._drawTitleMenu(); }
    if (input.confirmPressed() || input.pressed('bite')) {
      this._titleActivate(items[this.titleSel]);
      return; // pad Start is confirm as well as pause: it must not also leave the menu
    }
    if (input.pressed('pause') || input.pressed('back')) { this.titleSel = 0; this._drawTitleMenu(); }
  }

  _titleActivate(it) {
    audio.unlock();
    if (it.id === 'new' && save.hasProgress()) { this.showTrail('overwrite'); return; }
    if (it.id === 'settings') { this.showTrail('settings'); return; }
    audio.play('ui_confirm');
    if (it.id === 'new') {
      this._startNewAdventure();
    } else if (it.id === 'wardrobe') {
      this.openWardrobe('title');
    } else if (it.id === 'continue') {
      if (save.data.lives < 0) save.data.lives = START_LIVES;
      this.toMap(save.data.lastLevel ?? 1);
    } else if (it.id === 'hub') {
      this.exitToHub();
    } else if (it.id === 'signin') {
      this.leaveToSignIn();
    }
  }

  _startNewAdventure() {
    save.reset();
    this.playCutscene(INTRO, () => { save.data.seenIntro = true; save.write(); this.toMap(1); });
  }

  // ---------------- cutscenes (comic panels) ----------------
  playCutscene(panels, onDone, music = 'cutscene', isCurrent = null) {
    if (isCurrent && !isCurrent()) return;
    this.state = 'cutscene';
    this.cut = { panels, i: -1, onDone, t: 0, isCurrent };
    this.ui.hideHud();
    audio.playMusic(music);
    this.ui.fade(0);
    this._nextPanel();
  }

  _nextPanel() {
    const c = this.cut;
    if (!c || (c.isCurrent && !c.isCurrent())) return;
    const current = () => this.cut === c && (!c.isCurrent || c.isCurrent());
    c.i++;
    c.t = 0;
    if (c.i >= c.panels.length) { const done = c.onDone; this.cut = null; this.ui.clearScreen(); done(); return; }
    const p = c.panels[c.i];
    const prev = c.i > 0 ? c.panels[c.i - 1].img : null;
    const caption = `${p.speaker ? `<span class="speaker">${p.speaker}</span>` : ''}${p.text}`;
    if (prev !== p.img || !this.ui.screen.querySelector('.cut-panel')) {
      const onSkip = !!document.activeElement?.matches?.('.cut-skip-button');
      this.ui.setScreen(`<div class="cut-panel" style="background-image:url('${Assets.url(p.img)}')"></div><div class="cut-caption">${caption}</div><div class="cut-skip">${HINTS.cutscene}</div><button type="button" class="trail-done cut-skip-button">Skip scene</button>`, 'dim');
      this.ui.screen.querySelector('.cut-skip-button')?.addEventListener('click', () => {
        if (!current() || !this.cut) return;
        const done = this.cut.onDone;
        this.cut = null; this.ui.clearScreen(); input.clear(); done();
      });
      if (onSkip) this.ui.screen.querySelector('.cut-skip-button')?.focus();
      requestAnimationFrame(() => { if (current()) this.ui.screen.querySelector('.cut-panel')?.classList.add('show'); });
      audio.play('ui_cutscene_panel');
    } else {
      this.ui.screen.querySelector('.cut-caption').innerHTML = caption;
    }
    // typewriter-lite: reveal caption
    const capEl = this.ui.screen.querySelector('.cut-caption');
    capEl.style.opacity = 0;
    requestAnimationFrame(() => { if (current()) { capEl.style.transition = 'opacity 0.3s'; capEl.style.opacity = 1; } });
    if (p.speaker) audio.play(p.speaker.includes('CONE') ? 'ui_dialog_blip_low' : 'ui_dialog_blip');
  }

  updateCutscene(dt) {
    if (!this.cut || (this.cut.isCurrent && !this.cut.isCurrent())) return;
    this.cut.t += dt;
    if (input.pressed('pause') && this.cut.t > 0.2) {
      const done = this.cut.onDone; this.cut = null; this.ui.clearScreen(); done(); return;
    }
    if (this.cut.t > 0.45 && input.anyPressed() && !input.rawKey('Tab')) { // Tab goes to the Skip scene button
      audio.play('ui_dialog_advance'); this._nextPanel(); }
  }

  // ---------------- level select map ----------------
  _trySecretEnding(next, isCurrent = null) {
    if ((isCurrent && !isCurrent()) || !levelDef(5)?.shipped || save.data.secretSeen || !secretEndingUnlocked(save.data, LEVELS)) return false;
    this.playCutscene(SECRET_ENDING, () => {
      if (isCurrent && !isCurrent()) return;
      save.data.secretSeen = true;
      save.write();
      next();
    }, 'victory', isCurrent);
    return true;
  }

  /** The ending of a boss beaten earlier, when the player left before it: it plays on the next map visit. */
  _playOwedEnding() {
    const credits = () => this.toCredits();
    if (!save.data.finished && save.beatenOf(3)) { this.playCutscene(ENDING, credits, 'victory'); return true; }
    if (!save.data.seenFinale && save.beatenOf(5) && levelDef(5)?.shipped) {
      if (!this._trySecretEnding(credits)) this.playCutscene(QUEEN_ENDING, credits, 'victory');
      return true;
    }
    return false;
  }

  _unlockMainChapters() {
    const fresh = unlockFollowingMain(save.data, LEVELS);
    this._pendingMainUnlocks = [...new Set([...(this._pendingMainUnlocks || []), ...fresh])];
    if (fresh.length) save.write();
  }

  toMap(sel = 1) {
    this.ui?.clearTutorialQueue?.({ current: true });
    const fromRemix = !!this.session?.remix;
    this._launchEpoch = (this._launchEpoch || 0) + 1;
    // A level's banner goes with it; a banner shown with no level running (boot) stays.
    if (this.session) this.ui.clearBanner?.();
    this._pauseQueued = false;
    retireSession(this.session);
    this.session = null; this.ui.godTally?.(null);
    sel = levelDef(sel)?.gauntlet ? levelDef(sel).host : sel;
    if (!fromRemix) this._unlockMainChapters();
    if (!fromRemix && this._playOwedEnding()) return;
    if (!fromRemix && levelDef(4)?.shipped && save.data.finished && !save.data.seenCh2) {
      this.playCutscene(CHAPTER2, () => { save.data.seenCh2 = true; save.write(); this.toMap(4); });
      return;
    }
    if (!fromRemix && this._trySecretEnding(() => this.toMap(sel))) return;
    this.exchangeOpen = false;
    this.mapJunction = true;
    this.ui.trialTime(null);
    this.state = 'map';
    this.session = null;
    this.mapSel = isOpen(sel, save.data) ? sel : Math.max(1, Math.min(typeof sel === 'number' ? sel : 1, save.data.unlocked));
    this.ui.hideHud();
    this.ui.bossHide();
    audio.playMusic('map');
    this._drawMap(this._pendingMainUnlocks || []);
    const unlocked = this._pendingMainUnlocks?.pop();
    this._pendingMainUnlocks = [];
    if (MAIN_UNLOCK_TEXT[unlocked]) { audio.play('ui_unlock'); this.ui.banner?.(...MAIN_UNLOCK_TEXT[unlocked], 2.5); }
    this.ui.fade(0);
  }

  _drawMap(fresh = []) {
    if (entering(this)) return; // a late redraw (cloud save, device switch) would open the map over the level
    if (this.mapJunction && !this.exchangeOpen) {
      this.ui.clearScreen();
      if (!this.trail) this.showTrail('junction', this.junctionFocus);
      return;
    }
    const d = save.data;
    const available = remixAvailable(d, levelDef(this.mapSel));
    if (!available) this.mapRemix = false;
    let nodes = '';
    for (const n of MAP_ORDER) {
      const p = levelDef(n).mapPos;
      const bonus = levelDef(n).bonus, meta = !!levelDef(n).meta;
      const locked = !isOpen(n, d);
      const beaten = levelDef(n).rush ? !!d.rush?.clear : bonus ? !!d.bonus?.[n]?.beaten : save.beatenOf(n);
      const gauntlet = hostGauntlet(n);
      nodes += `<div data-level="${n}" class="map-node ${bonus ? 'bonus' : ''} ${locked ? 'locked' : ''} ${beaten ? 'beaten' : ''} ${n === this.mapSel ? 'sel' : ''}" style="left:${p.x}%;top:${p.y}%">
        ${!beaten && !bonus && !meta ? '<div class="cone-cloud"></div>' : ''}
        ${!bonus && (this.mapRemix ? d.remix?.[n]?.golden : save.boneOf(n)) ? `<img class="bone" src="${Assets.url('golden_bone')}">` : ''}
        ${!this.mapRemix && !meta && !bonus ? perfectPaw(!!d.perfect?.[n], MASTERY_TEXT) : ''}
        ${!this.mapRemix && gauntlet && isOpen(gauntlet.id, d) ? `<span data-gauntlet-pin="${gauntlet.id}" title="${esc(gauntlet.name)}">📷</span>` : ''}
        ${!this.mapRemix && !bonus && d.trials?.[n]?.medal ? `<div class="medal">${MEDAL[d.trials[n].medal]}</div>` : ''}
        ${n === this.mapSel ? `<img class="nobu-marker" src="${Assets.url('nobu_head')}">` : ''}
        <div class="dot">${locked ? '🔒' : meta ? '🐾' : bonus ? '★' : n}</div>
        <div class="label">${bonus && locked ? 'BONUS' : LEVEL_NAMES[n]}</div></div>`;
    }
    const lv = this.mapSel;
    const bonusSel = levelDef(lv).bonus, metaSel = !!levelDef(lv).meta;
    const rushSel = !!levelDef(lv).rush;
    const head = rushSel ? RUSH_TEXT.title : metaSel ? KENNEL_TEXT.title : bonusSel ? `BONUS: ${LEVEL_NAMES[lv].toUpperCase()}` : `LEVEL ${lv}: ${LEVEL_NAMES[lv].toUpperCase()}`;
    const rushStatus = [isOpen(lv, d) ? RUSH_TEXT.description : RUSH_TEXT.locked,
      d.rush?.clear ? RUSH_TEXT.record : '', d.rush?.noHit ? RUSH_TEXT.noHitRecord : '',
      d.rush?.bestMs ? `${RUSH_TEXT.best} ${fmtTime(d.rush.bestMs / 1000)}` : ''].filter(Boolean).join(' · ');
    const status = esc(this.mapRemix ? REMIX_TEXT.complete.missed : rushSel ? rushStatus : metaSel ? KENNEL_TEXT.mapDescription : goalHint(this, lv));
    const sniffer = !this.mapRemix && !metaSel && kennelStatus(d, LEVELS).unlocks.includes('sniffer') ? missingSecrets(d, LEVELS).find((def) => String(def.id) === String(lv)) : null;
    const snifferLine = sniffer ? `<div class="hint">${esc(KENNEL_TEXT.secretLine(sniffer))}</div>` : '';
    const tr = !this.mapRemix && !!levelDef(lv).trial && save.beatenOf(lv)
      ? `<div class="hint" style="margin-top:4px">${HINTS.trial} · ${d.trials?.[lv] ? `best ${fmtTime(d.trials[lv].best)} ${MEDAL[d.trials[lv].medal] || ''}` : `gold under ${fmtTime(TRIAL_TARGETS[trialVariant(lv)][0])}`}</div>`
      : '';
    const targets = !this.mapRemix && !metaSel && levelDef(lv).trial && save.beatenOf(lv) ? `<div class="hint">${trialTargetLine(trialVariant(lv), d.trials?.[lv])}</div>` : '';
    const eligible = !this.mapRemix && !metaSel && levelDef(lv).trial && d.trials?.[lv] ? eligibleTrialLine(d.trials[lv], MASTERY_TEXT) : '';
    const bossList = this.mapRemix || metaSel ? '' : bossMedalPanel(d, LEVELS, lv, MASTERY_TEXT);
    const gauntlet = hostGauntlet(lv), gauntletRow = gauntlet && d.gauntlets?.[gauntlet.id];
    const gauntletLine = !this.mapRemix && gauntlet && isOpen(gauntlet.id, d)
      ? `<div class="hint" data-gauntlet-entry="${gauntlet.id}">📷 ${esc(gauntlet.name.toUpperCase())} · ${esc(GAUNTLET_TEXT.enter)}<br>${gauntletMedals(gauntletRow)}${gauntletRow?.bestMs ? ` · ${esc(GAUNTLET_TEXT.localBest)} ${fmtTime(gauntletRow.bestMs / 1000)}` : ''}</div>` : '';
    const world = !this.mapRemix && !!levelDef(lv).trial && save.beatenOf(lv) ? this._worldLine(lv) : '';
    const total = save.totalTrialMs();
    const totalNote = !this.mapRemix && total != null ? `<div class="hint">Trials total ${fmtTime(total / 1000)}</div>` : '';
    const pendingNote = hub.view().pending ? `<div class="hint">Exchange pending</div>` : '';
    const secretHint = !this.mapRemix && levelDef(5)?.shipped && d.beaten?.[5] && !d.secretSeen
      ? `<div class="hint">${esc(SECRET_ENDING_HINT(goodBoyPercent(d, LEVELS).total))}</div>` : '';
    const remixLine = available ? `<div class="hint">${esc(REMIX_TEXT.controls)} · ${esc(this.mapRemix ? REMIX_TEXT.toggle : REMIX_TEXT.normal)}</div>` : !bonusSel && !metaSel ? `<div class="hint">${esc(REMIX_TEXT.locked)}</div>` : '';
    const board = this.mapRemix ? `<div class="hint">${d.remix?.[lv]?.golden ? '🦴' : '○'} ${esc(REMIX_TEXT.bone)}</div>` : metaSel ? '' : this.ui.boneBoard(lv, { bonus: bonusSel });
    const info = `<div class="map-panel"><div class="sub-title">${head}</div><div class="hint">${BONE_TEXT.goodBoyPercent(goodBoyPercent(d, LEVELS).total)}</div>${board}${remixLine}
      <div class="hint">${status}</div>${secretHint}${snifferLine}${tr}${targets}${eligible ? `<div class="hint">${esc(eligible)}</div>` : ''}${bossList}${gauntletLine}${world}${totalNote}
      <div class="hint" style="margin-top:6px">${metaSel ? esc(rushSel ? RUSH_TEXT.controls : KENNEL_TEXT.mapControls) : HINTS.map}</div>
      <div class="hint">Lives ${d.lives} · Tickets ${d.tickets}</div>${pendingNote}</div>`;
    const exchange = this.exchangeOpen ? this._exchangeHtml() : '';
    this.ui.setScreen(`<div class="map-layout"><div class="map-scroll" tabindex="-1"><div class="map-surface"><div class="map-island"><div class="map-bg" style="background-image:url('${Assets.url('level_map')}')"></div>${chapterMapMarkup(chapterMapPaths(d,LEVELS,fresh))}${nodes}</div></div></div><div class="map-details">${this.exchangeOpen ? '' : info}</div></div>${exchange}`);
    if (this.ui.screen?.querySelector && !this.exchangeOpen) {
      const details = this.ui.screen.querySelector('.map-details');
      details?.insertAdjacentHTML('afterbegin', '<div class="trail-atlas-nav"><button data-atlas="back">Trail junction</button><button data-atlas="select">Select stage</button>' +
        `${available ? `<button data-atlas="remix" data-keep="remix" aria-pressed="${!!this.mapRemix}">Smog Remix: ${this.mapRemix ? 'On' : 'Off'}</button>` : ''}<button data-atlas="menu">Menu</button></div>`);
      for (const el of this.ui.screen.querySelectorAll('.map-node:not(.locked)')) {
        el.onclick = () => { this.mapSel = MAP_ORDER.find(id => String(id) === el.dataset.level); this._drawMap(); };
      }
      this.ui.screen.querySelector('[data-atlas="back"]')?.addEventListener('click', () => this.leaveAtlas());
      this.ui.screen.querySelector('[data-atlas="remix"]')?.addEventListener('click', () => toggleRemix(this));
      this.ui.screen.querySelector('[data-atlas="menu"]')?.addEventListener('click', () => this.openSystemMenu('map'));
      this.ui.screen.querySelector('[data-atlas="select"]')?.addEventListener('click', () => {
        if (this.mapSel === 'kennel') this.openKennel();
        else { this.mapJunction = true; this.showTrail('modes'); }
      });
    }
    if (this.exchangeOpen && this.ui.screen?.querySelectorAll) {
      for (const button of this.ui.screen.querySelectorAll('[data-exchange]')) {
        button.onclick = () => this.updateExchange(button.dataset.exchange);
      }
    }
    // Scroll only the map viewport: scrollIntoView also moves overflow-hidden
    // UI ancestors and can pull the controls (and hidden popups) into view.
    const viewport = this.ui.screen?.querySelector?.('.map-scroll');
    const selected = this.ui.screen?.querySelector?.('.map-node.sel');
    if (viewport && selected) {
      const bounds = viewport.getBoundingClientRect(), node = selected.getBoundingClientRect();
      viewport.scrollLeft += node.left + node.width / 2 - bounds.left - viewport.clientWidth / 2;
      viewport.scrollTop += node.top + node.height / 2 - 30 - bounds.top - viewport.clientHeight / 2;
    }
  }

  // Hub board line for the selected level, fetched at most once a minute per level. Empty when
  // standalone, offline, or when the vendored SDK cannot read boards.
  _worldLine(lv) {
    this._tops ||= {};
    const key = trialVariant(lv), archived = trialLayout(lv) > 1;
    const slot = this._tops[key];
    if (!slot || (!slot.loading && Date.now() - slot.at > 60_000)) {
      this._tops[key] = { ...(slot || {}), loading: true, at: Date.now() };
      Promise.all([hub.trialTop(lv), archived ? hub.trialTopClassic(lv) : null]).then(([top, classic]) => {
        this._tops[key] = { top, classic, loading: false, at: Date.now() };
        if ((top || classic) && this.state === 'map' && this.mapSel === lv && !this.exchangeOpen) this._drawMap();
      }, () => { this._tops[key] = { top: null, classic: null, loading: false, at: Date.now() }; });
    }
    const top = this._tops[key]?.top;
    const me = top?.me ? ` · you #${top.me.rank} ${fmtTime(top.me.value / 1000)}` : '';
    let html = top ? `<div class="hint">WORLD top ${fmtTime(top.value / 1000)}${me}</div>` : '';
    const best = save.data.trialsClassic?.[lv], classic = this._tops[key]?.classic;
    if (archived && (best || classic)) {
      const parts = [];
      if (best) parts.push(`${TRIAL_TEXT.classicBest} ${fmtTime(best.best)}`);
      if (classic) parts.push(`${TRIAL_TEXT.classicWorld} ${fmtTime(classic.value / 1000)}`);
      html += `<div class="hint">${parts.join(' · ')}</div>`;
    }
    return html;
  }

  _exchangeHtml() {
    const view = hub.view();
    this.exReach = view.reach;
    const pending = view.pending;
    const spendable = view.inSession ? hub.exchangeableTickets() : save.data.tickets;
    const max = maxExchangeTickets(spendable);
    if (!pending) {
      if (max < TICKETS_PER_VERSE) this.exAmount = 0;
      else this.exAmount = Math.min(max, Math.max(TICKETS_PER_VERSE, this.exAmount));
    }
    const shown = pending ? pending.tickets : this.exAmount;
    const verse = Math.floor(shown / TICKETS_PER_VERSE);
    const locked = !!pending || this.exBusy;
    const can = !locked && view.reach === 'ready' && view.inSession && shown >= TICKETS_PER_VERSE && shown % TICKETS_PER_VERSE === 0 && shown <= max;
    const cap = view.verseCapLeft == null ? '' : `<div class="hint">Verse left today: ${view.verseCapLeft}</div>`;
    let status = view.pending ? 'Exchange pending' : view.status;
    if (!status && view.reach === 'pending') status = 'Connecting to the hub…';
    else if (!status && !view.inSession) status = 'Open this game from the hub to exchange.';
    const nudge = (id, label, off) => `<button data-exchange="${id}" data-keep="${id}" class="ex-nudge" ${off ? 'disabled' : ''}>${label}</button>`;
    return `<div class="exchange-panel">
      <div class="sub-title">EXCHANGE</div>
      <div class="hint">${TICKETS_PER_VERSE} Tickets = 1 Verse</div>
      <div class="hint">Tickets: ${spendable}</div>
      <div class="ex-step">
        ${nudge('less', `-${TICKETS_PER_VERSE}`, locked || shown <= TICKETS_PER_VERSE)}
        <div class="ex-amt">${shown}</div>
        ${nudge('more', `+${TICKETS_PER_VERSE}`, locked || shown + TICKETS_PER_VERSE > max)}
      </div>
      <div class="hint">Worth ${verse} Verse</div>
      ${cap}
      <button data-exchange="confirm" data-keep="confirm" class="menu-item ${can ? 'sel' : 'disabled'}" ${can ? '' : 'disabled'}>EXCHANGE</button><button data-exchange="back" data-keep="back">Back</button>
      ${status ? `<div class="hint">${status}</div>` : ''}
      <div class="hint">${locked ? HINTS.exchangeLocked : HINTS.exchange}</div>
    </div>`;
  }

  openExchange() {
    const pending = hub.view().pending;
    if (pending) this.exAmount = pending.tickets;
    else {
      const view = hub.view();
      const spendable = view.inSession ? hub.exchangeableTickets() : save.data.tickets;
      const max = maxExchangeTickets(spendable);
      this.exAmount = max >= TICKETS_PER_VERSE ? TICKETS_PER_VERSE : 0;
    }
    this.exchangeOpen = true;
    this._drawMap();
    if (pending) hub.resendExchange().then(() => { if (this.exchangeOpen && this.state === 'map') this._drawMap(); });
  }

  updateExchange(action) {
    if (action === 'back' || input.pressed('pause') || input.pressed('back')) {
      audio.play('ui_back');
      this.exchangeOpen = false;
      this._drawMap();
      return;
    }
    const view = hub.view();
    if (view.reach !== this.exReach) this._drawMap(); // the session ended meanwhile: close EXCHANGE and say why
    if (view.pending || this.exBusy) return;
    const spendable = view.inSession ? hub.exchangeableTickets() : save.data.tickets;
    const max = maxExchangeTickets(spendable);
    if (action === 'less' || input.pressed('left') || input.pressed('down')) {
      if (this.exAmount > TICKETS_PER_VERSE) {
        this.exAmount -= TICKETS_PER_VERSE;
        audio.play('ui_move');
        this._drawMap();
      }
    }
    if (action === 'more' || input.pressed('right') || input.pressed('up')) {
      if (this.exAmount + TICKETS_PER_VERSE <= max) {
        this.exAmount += TICKETS_PER_VERSE;
        audio.play('ui_move');
        this._drawMap();
      }
    }
    if ((action === 'confirm' || input.confirmPressed() || input.pressed('bite')) && this.exAmount >= TICKETS_PER_VERSE && this.exAmount % TICKETS_PER_VERSE === 0 && this.exAmount <= max && view.reach === 'ready' && view.inSession) {
      audio.play('ui_confirm');
      this._confirmExchange();
    }
  }

  async _confirmExchange() {
    if (this.exBusy) return;
    const view = hub.view();
    const spendable = view.inSession ? hub.exchangeableTickets() : save.data.tickets;
    const max = maxExchangeTickets(spendable);
    const amount = Math.floor(Number(this.exAmount) || 0);
    // 10 Tickets = 1 Verse. Under 10, or any amount that is not a step of 10, sends nothing.
    if (view.reach !== 'ready' || !view.inSession || amount < TICKETS_PER_VERSE || amount % TICKETS_PER_VERSE !== 0 || amount > max) return;
    this.exBusy = true;
    this._drawMap();
    try { await hub.exchange(amount); }
    catch (err) { audio.play('ui_error'); throw err; }
    finally { this.exBusy = false; }
    // Spent tickets mean it went through; a still-pending exchange stays quiet until it settles.
    const after = hub.view();
    const left = after.inSession ? hub.exchangeableTickets() : save.data.tickets;
    if (left < spendable) audio.play('ui_exchange_ok');
    else if (!after.pending) audio.play('ui_error');
    if (this.exchangeOpen && this.state === 'map') this._drawMap();
  }

  // The cloud save debounces its push (createProgressStore, 1.5 s), so progress from the last moment
  // of play would be lost if hub.exit navigated at once. Flush it first, waiting at most
  // EXIT_FLUSH_MS so an unreachable hub never holds the player here. Whatever is still unsynced
  // then (the cap ran out, or the push failed) goes as a keepalive write that outlives the page;
  // after a flush that landed there is nothing left and no second write is sent. While it runs the loop only
  // renders (like the feedback hold): no menu or key can start something the navigation would cut
  // off. A second press returns the same exit. `leave` makes the page change; false when it did not.
  // Without it the page goes to the hub, and where that would lose something the player is asked first.
  // Until he says yes nothing ends, so that whoever stays finds the level or the menu as it was. In a browser that
  // cannot save this is decided after the wait: what the hub answers meanwhile changes what would be lost.
  exitToHub(leave = null) {
    if (this._hubExiting) return this._hubExiting;
    const asks = !leave && !hub.browserKeepsAll();
    if (!asks) this._retireForExit();
    this.hubExit = true;
    const exiting = this._hubExiting = flushBeforeExit(() => save.flush()).then(() => {
      save.flushKeepalive();
      if (asks) {
        if (this.askBeforeHub()) { this.hubExit = false; return; }
        this._retireForExit(); // nothing is lost
      }
      if ((leave || toHub)() === false) this.hubExit = false;
    });
    exiting.finally(() => { if (this._hubExiting === exiting) this._hubExiting = null; });
    return exiting;
  }

  _retireForExit() {
    this._launchEpoch = (this._launchEpoch || 0) + 1;
    if (!retiresOnLeave(this.session)) return;
    if (!this.session.disposed) this.session.dispose();
    this.session = null;
  }

  updateMap() {
    if (this.exchangeOpen) { this.updateExchange(); return; }
    if (input.pressed('wardrobe')) { audio.play('ui_confirm'); this.openWardrobe('map'); return; }
    const d = save.data;
    if (input.pressed('remix') && remixAvailable(d, levelDef(this.mapSel))) { toggleRemix(this); return; }
    const open = MAP_ORDER.filter((n) => isOpen(n, d));
    const i = open.indexOf(this.mapSel);
    if (input.pressed('right') || input.pressed('up')) { if (i < open.length - 1) { this.mapSel = open[i + 1]; audio.play('ui_move'); this._drawMap(); } }
    if (input.pressed('left') || input.pressed('down')) { if (i > 0) { this.mapSel = open[i - 1]; audio.play('ui_move'); this._drawMap(); } }
    if (input.pressed('exchange')) { audio.play('ui_confirm'); this.openExchange(); return; }
    if (input.pressed('hub')) { audio.play('ui_confirm'); this.exitToHub(); return; }
    if (input.pressed('sniffer') && kennelStatus(d, LEVELS).unlocks.includes('sniffer')) { this.openKennel('sniffer'); return; }
    if (input.pressed('gauntlet')) {
      const def = hostGauntlet(this.mapSel);
      if (!this.mapRemix && def && isOpen(def.id, d)) { audio.play('ui_confirm'); this.startLevel(def.id); }
      return; // RB also maps to bite: consume it before ordinary-level confirmation.
    }
    if (input.confirmPressed() || input.pressed('bite')) { audio.play('ui_confirm'); if (levelDef(this.mapSel).meta && !levelDef(this.mapSel).rush) this.openKennel(); else this.startLevel(this.mapSel, { remix: !!this.mapRemix }); return; }
    else if (!this.mapRemix && input.pressed('trial') && levelDef(this.mapSel).trial && save.beatenOf(this.mapSel)) { audio.play('ui_confirm'); this.startLevel(this.mapSel, { trial: true }); }
    // Backspace: back to the trail junction this atlas was opened from (the map menu has a row for it too).
    if (input.pressed('back') && !input.pressed('pause') && input.lastDevice !== 'pad') { audio.play('ui_back'); this.leaveAtlas(); return; }
    // Esc / B: the map's menu (MAIN MENU, hub, CONTROLLER SETTINGS, FULL SCREEN). Pad Start plays (confirm, above).
    if (input.pressed('pause') || input.pressed('back')) this.openSystemMenu('map');
  }

  /** Island atlas -> trail junction. */
  leaveAtlas() { this.mapJunction = true; this._drawMap(); }

  // ---------------- play ----------------
  async startLevel(n, opts = {}) {
    this.ui?.clearTutorialQueue?.({ current: true });
    sessionModes(opts);
    if (opts.remix && !remixAvailable(save.data, levelDef(n))) return false;
    if (n === 'rush' && !rushAvailable(save.data)) return false;
    if (levelDef(n)?.meta && n !== 'rush') return this.openKennel();
    if (levelDef(n)?.gauntlet && !isOpen(n, save.data)) return;
    if (levelDef(n)?.gauntlet) opts = { ...opts, trial: false };
    const epoch = this._launchEpoch = (this._launchEpoch || 0) + 1;
    const previous = this.session;
    // A level's banner goes with it; a banner shown with no level running (boot) stays.
    if (this.session) this.ui.clearBanner?.();
    this._pauseQueued = false;
    retireSession(this.session);
    this._enterEpoch = epoch; // from here to the level the old screen takes no input: see entering()
    if (this.ui.screen) this.ui.screen.inert = true;
    await this.ui.fade(1);
    if (this.ui.screen) this.ui.screen.inert = !!this.ui.modalOpen;
    if (epoch !== this._launchEpoch) return false;
    this._enterEpoch = null;
    if (this.trail) this.dismissTrail();
    if (this.sysMenu) { this.sysMenu = null; this.ui.clearModal(); }
    if (this.session === previous) retireSession(this.session); // frames drawn under the fade (a secret warp)
    this.ui.clearScreen();
    this.ui.trialTime(null);
    // the trial clock ticks through the last 10 s before each dog-tag target
    this.ui.trialTargets = opts.trial && n !== 'rush' ? TRIAL_TARGETS[trialVariant(n)] ?? null : null;
    if (n !== 'rush') {
      if (!levelDef(n)?.gauntlet) save.data.lastLevel = n;
      if (save.data.lives < 0) save.data.lives = START_LIVES;
      save.write();
    }
    this.state = 'play';
    const session = this.session = n === 'rush' ? new RushSession(this) : new Session(this, n, opts);
    this.player?.resetGodTally?.();
    this.flyingMasks.length = 0;
    await session.startLevel();
    if (epoch !== this._launchEpoch || this.session !== session || session.disposed) return false;
    if (opts.remix && this.state === 'play') this.ui.banner(REMIX_TEXT.banner.title, REMIX_TEXT.banner.subtitle, 2.2);
  }

  // Title-menu toggle, and 99 during play. Turning it on marks the current run as God-assisted
  // right away; turning it off later does not clear that.
  toggleGod() {
    save.data.godMode = !save.data.godMode;
    save.write();
    this.ui.godBadge(save.data.godMode, hub.inSession);
    if (save.data.godMode) this.session?.markGodUsed?.();
    return save.data.godMode;
  }

  updatePlay(dt) {
    const s = this.session;
    if (!s) return;
    if (input.pressed('god')) { this.toggleGod(); audio.play('ui_confirm'); }
    // Start pauses; so does losing the pad mid-level, so Nobu never runs on without the player.
    // While the loading screen is up the pause menu would open hidden under it: the press waits and
    // the menu opens as soon as the level shows.
    // A pad lost during dialogue or a death waits the same way; so does a player who left (playerAway).
    const padLost = input.padLost(), wantsPause = input.pressed('pause') || padLost;
    const blocked = pauseBlocked(this, s), queued = this._pauseQueued && !(this._pauseQueued === 'away' && s.busy);
    if (wantsPause && blocked && (padLost || this.ui.loadingShown?.())) this._pauseQueued = true;
    else if ((wantsPause || queued) && !blocked) {
      this._pauseQueued = false;
      this.openPause();
      return;
    }
    if (this.camera) this.camera.peekInput = input.look; // right stick: camera peek (see GameCamera._applyPeek)
    if (this.hitstopT > 0) {
      // Hitstop: the world holds for a few frames. Presses made meanwhile are kept for the first live frame.
      this.hitstopT -= dt;
      input.carry(HITSTOP_CARRY); // not 'god' or 'pause': those were already handled above this frame
      s.updateFrozen?.(dt);
      return;
    }
    s.update(dt);
    this._updateFlyingMasks(dt);
    updateBossBar(this, s);
  }

  // Blue Sphere -> mask flies to Nobu, then the mask level goes up.
  maskPickup(x, y, z) {
    const m = maskMesh(0.5);
    m.position.set(x, y, z);
    this.stage.scene.add(m);
    this.flyingMasks.push({ m, t: 0, from: new THREE.Vector3(x, y, z), stage: this.stage });
    this.ui.tutorial('sphere');
  }

  _updateFlyingMasks(dt) {
    for (let i = this.flyingMasks.length - 1; i >= 0; i--) {
      const f = this.flyingMasks[i];
      if (f.stage !== this.stage) { this.flyingMasks.splice(i, 1); continue; }
      f.t += dt;
      const k = Math.min(1, f.t / 0.6);
      const target = this.player.pos.clone().add(new THREE.Vector3(0.7, 1.5, 0));
      f.m.position.lerpVectors(f.from, target, k * k);
      f.m.position.y += Math.sin(k * Math.PI) * 1.5;
      f.m.rotation.y += dt * 14;
      if (k >= 1) {
        f.stage.scene.remove(f.m);
        this.flyingMasks.splice(i, 1);
        audio.play('sfx_pickup_mask');
        if (!this.player.dead) this.session.setMask(this.session.mask + 1);
      }
    }
  }

  onFlop(pos) { this.session?.onFlop(pos); }
  onPlayerDeath(type) { this.session?.onPlayerDeath(type); }

  // ---------------- hit feedback ----------------
  /**
   * Freezes the session for `ms`. Off where a frozen frame would shorten a recorded clock: time trials,
   * Boss Rush and Box Gauntlets. A story boss fight keeps it, because its medal clock runs through the stop.
   */
  hitstop(ms) {
    const s = this.session;
    if (!s || !(ms > 0) || s.trial || s.rush || s.def?.gauntlet) return;
    this.hitstopT = Math.max(this.hitstopT || 0, ms / 1000);
  }
  rumble(ms, strong, weak) { if (save.data.rumble !== false) input.rumble(ms, strong, weak); }
  /** One name per event: 'kill', 'bossHit', 'maskLost', 'death', 'flop' (src/config/feedback.js). */
  hitFeedback(kind) {
    if (HITSTOP_MS[kind]) this.hitstop(HITSTOP_MS[kind]);
    if (RUMBLE[kind]) this.rumble(...RUMBLE[kind]);
  }

  // ---------------- pause ----------------
  openPause() {
    this.state = 'pause';
    this.pauseSel = 0;
    this.pauseExitSel = null;
    this.pauseMoves = false;
    this.ui.pinHud(true);
    audio.play('ui_pause_open');
    this._drawPause();
  }

  _pauseItems() {
    return [
      { id: 'resume', label: 'RESUME' },
      { id: 'moves', label: 'MOVES' },
      { id: 'wardrobe', label: 'WARDROBE' },
      { id: 'settings', label: 'SETTINGS' },
      { id: 'controls', label: 'CONTROLLER SETTINGS' },
      { id: 'feedback', label: 'SEND FEEDBACK' },
      { id: 'leave', label: 'LEAVE LEVEL' },
    ];
  }

  _pauseExitItems() {
    return [
      { id: 'stay', label: 'Keep playing' },
      { id: 'quit', label: 'Quit to map' },
      { id: 'title', label: 'Main menu' },
      { id: 'hub', label: 'Return to hub' },
      { id: 'back', label: 'Back' },
    ];
  }

  _drawPauseExit() {
    const content = trailList('pauseExit', this._pauseExitItems(), this.pauseExitSel);
    this.ui.setScreen(notebook('Leave this level?', content,
      'This attempt ends. Tickets collected in this level have not been banked.'), 'trail-paper');
    bindTrailList(this, 'pauseExit', this.pauseExitSel);
  }

  updatePauseExit() {
    const items = this._pauseExitItems();
    const step = input.pressed('up') || input.pressed('left') ? -1 : input.pressed('down') || input.pressed('right') ? 1 : 0;
    if (step) {
      this.pauseExitSel = (this.pauseExitSel + step + items.length) % items.length;
      audio.play('ui_move'); this._drawPauseExit();
    }
    if (input.pressed('back') || (input.pressed('pause') && !input.confirmPressed())) { this._pauseExitActivate({id:'back'}); return; }
    if (input.confirmPressed() || input.pressed('bite')) this._pauseExitActivate(items[this.pauseExitSel]);
  }

  _pauseExitActivate(it) {
    if (this.leavingSession || this._hubExiting) return;
    this.pauseExitSel = null;
    if (it.id === 'back') { audio.play('ui_back'); this._drawPause(); }
    else if (it.id === 'stay') this.closePause();
    else if (it.id === 'hub') this.exitToHub();
    else if (it.id === 'title') this._quitLevel(() => this.toTitle());
    else if (it.id === 'quit') this._quitLevel(s => this.toMap(s.level));
  }

  /** QUIT TO MAP and MAIN MENU: save, retire the session, fade out, then go. */
  _quitLevel(go) {
    this.ui.pinHud(false);
    const session = this.session;
    if (this.leavingSession === session) return;
    this.leavingSession = session;
    const epoch = this._launchEpoch;
    if (!session.rush) save.write();
    if (!session.disposed) session.dispose?.();
    this.ui.fade(1).then(() => {
      if (this.leavingSession === session) this.leavingSession = null;
      if (this._launchEpoch === epoch && this.session === session) go(session);
    });
  }

  /** The moves the player has right now: base moves, earned moves once owned, gear moves while worn. */
  _moveRows() {
    const abilities = this.player?.abilities || {}, gear = this.player?.gear || {};
    return MOVES.filter((m) => (!m.ability || abilities[m.ability]) && (!m.gear || gear[m.gear]))
      .map((m) => ({ group: m.group, title: m.title || TUTORIALS[m.tut].title, text: m.text || TUTORIALS[m.tut].text }));
  }

  _drawMoves() {
    const rows = this._moveRows();
    const row = (m) => `<div class="move-row"><b>${m.title.replace(/^NEW MOVE: |!$/g, '')}</b><span>${m.text}</span></div>`;
    const group = (id) => { const list = rows.filter((m) => m.group === id); return list.length ? `<div class="move-group">${MOVES_TEXT[id]}</div>${list.map(row).join('')}` : ''; };
    const earned = group('earned') || `<div class="move-group">${MOVES_TEXT.earned}</div><div class="move-row"><span>${MOVES_TEXT.none}</span></div>`;
    this.ui.setScreen(`<div class="big-title">${MOVES_TEXT.title}</div><div class="moves">${group('base')}${earned}${group('gear')}</div>
      <button class="trail-done" type="button">Back</button><div class="hint" style="margin-top:12px">${HINTS.pauseExit}</div>`, 'dim');
    this.ui.screen?.querySelector?.('.trail-done')?.addEventListener('click', () => { this.pauseMoves = false; this._drawPause(); });
  }

  updateMoves() {
    if (input.pressed('pause') || input.pressed('back') || input.confirmPressed() || input.pressed('bite')) {
      this.pauseMoves = false; audio.play('ui_back'); this._drawPause();
    }
  }

  _drawPause() {
    const items = this._pauseItems();
    const s = this.session;
    const live = s?.stage && s.phase === 'level' ? s.liveStats() : s?.stats;
    const pct = live?.snackPotential ? Math.floor(live.snackRaw / live.snackPotential * 100) : 0;
    const board = s?.def?.gauntlet ? '' : s?.remix ? `<div class="sub-title">${esc(REMIX_TEXT.toggle)}</div>` : live ? this.ui.boneBoard(s.level, { bonus: s.def.bonus, run: runBones(live, boneContext(s, s.godUsed || save.data.godMode)) }) : '';
    const stats = s?.def?.gauntlet
      ? `<div class="sub-title">${esc(s.def.name)}</div><div class="hint">${GAUNTLET_TEXT.allBoxes}: ${live?.broken || 0} / ${live?.breakables || 0} · ${GAUNTLET_TEXT.deaths(s.deaths)}</div>`
      : live ? `${board}<div class="hint">${BONE_TEXT.liveStats(live, pct)} · ${BONE_TEXT.deaths(live.deathsAtGate)}</div><div class="hint">${esc(s.remix ? REMIX_TEXT.complete.missed : goalHint(this, s.level, live))}</div>` : '';
    const content = trailList('pause', items, this.pauseSel) + (stats ? '<details class="trail-stats"><summary>Trail progress</summary>' + stats + '</details>' : '');
    this.ui.setScreen(notebook('Adventure paused', content, s?.def?.name || 'Bark Jungle'), 'trail-paper');
    bindTrailList(this, 'pause', this.pauseSel);

  }

  updatePause() {
    if (this.leavingSession) return;
    if (this.pauseExitSel != null) { this.updatePauseExit(); return; }
    if (this.pauseMoves) { this.updateMoves(); return; }
    const items = this._pauseItems();
    const it = items[this.pauseSel];
    if(document.activeElement?.matches('summary') && input.confirmPressed()) {
      const details = document.activeElement.parentElement; details.open = !details.open; return;
    }
    if (input.pressed('up') || input.pressed('left')) { this.pauseSel = (this.pauseSel + items.length - 1) % items.length; audio.play('ui_move'); this._drawPause(); }
    if (input.pressed('down') || input.pressed('right')) { this.pauseSel = (this.pauseSel + 1) % items.length; audio.play('ui_move'); this._drawPause(); }
    if (input.pressed('pause') || input.pressed('back')) { this.closePause(); return; }
    if (input.confirmPressed() || input.pressed('bite')) this._pauseActivate(it);
  }

  _pauseActivate(it) {
    if (it.id === 'resume') this.closePause();
    else if (it.id === 'moves') { this.pauseMoves = true; audio.play('ui_move'); this._drawMoves(); }
    else if (it.id === 'wardrobe') this.openWardrobe('pause');
    else if (it.id === 'settings') this.showTrail('settings');
    else if (it.id === 'leave') { this.pauseExitSel = 0; this._drawPauseExit(); }
    else if (it.id === 'controls') this.openControls(() => { if (this.state === 'pause') this._drawPause(); });
    else if (it.id === 'fullscreen') this._toggleFullscreen();
    else if (it.id === 'feedback') { audio.play('ui_confirm'); this.feedback?.open(); }

  }

  closePause() {
    this.state = 'play';
    this.ui.pinHud(false);
    this.ui.clearScreen();
    audio.play('ui_pause_close');
  }

  // ---------------- wardrobe ----------------
  // Head and neck only. Back and body stay in the save until an item exists for them.
  // Neck cycles None, Golden Collar, Clown-Nose Collar, and holds one of those ids.
  openWardrobe(from) {
    if (Assets.isReady?.() === false) return this._afterAssets('WARDROBE', 'WARDROBE', () => this.openWardrobe(from));
    this.wardrobeReturn = from;
    this.wardSlot = 0;
    this.state = 'wardrobe';
    this._dressTitleNobuGear();
    if (this.titleNobu) this.titleNobu.root.rotation.y = -0.35;
    this._drawWardrobe();
  }

  _drawWardrobe() {
    const slots = VISIBLE_SLOTS;
    this.wardSlot = Math.min(this.wardSlot || 0, slots.length - 1);
    const ranked = !!this.loadout?.ranked;
    const rows = slots.map((slot, i) => {
      const options = this.loadout.options(slot);
      const current = options.indexOf(this.loadout.slots[slot]) === -1 ? null : this.loadout.slots[slot];
      const def = itemById(current);
      const name = def ? def.name : '— empty —';
      const arrows = options.length > 1;
      const fx = def ? `${def.blurb}${ranked ? ' (off in ranked)' : ''}` : '';
      const nobu = def?.nobu ? `<div class="ward-fx">NOBU: ${esc(def.nobu)}</div>` : '';
      return `<div class="ward-row ${i === this.wardSlot ? 'sel' : ''}">
        <div class="ward-slot">${SLOT_LABEL[slot]}</div>
        <div class="ward-item">${arrows ? '◀ ' : ''}${esc(name)}${arrows ? ' ▶' : ''}</div>
        ${fx ? `<div class="ward-fx ${ranked ? 'off' : ''}">${esc(fx)}</div>` : ''}
        ${nobu}
      </div>`;
    }).join('');
    let banner = ranked ? '<div class="wardrobe-ranked">RANKED · gear is cosmetic only</div>' : '';
    if (!this.loadout.linked) {
      const note = hub.reach === 'pending'
        ? 'Connecting to the hub…'
        : 'No hub connection, so Relic gear is unavailable. Enter NOBU through the hub portal.';
      banner += `<div class="wardrobe-offline">${esc(note)}</div>`;
    }
    this.ui.setScreen(`<div class="wardrobe-panel"><div class="sub-title">WARDROBE</div>${banner}${rows}
      <button class="trail-done" type="button">Done</button><div class="hint" style="margin-top:14px">${HINTS.wardrobe}</div></div>`, 'dim', { list: 'wardrobe' });
    this.ui.screen?.querySelector?.('.trail-done')?.addEventListener('click', () => this.closeWardrobe());
    for (const [i, row] of Array.from(this.ui.screen?.querySelectorAll?.('.ward-row') || []).entries()) {
      if (this.loadout.options(slots[i]).length > 1) {
        row.querySelector('.ward-item').insertAdjacentHTML('beforeend', `<button class="trail-done" type="button" data-keep="${slots[i]}">Change</button>`);
        row.querySelector('button').onclick = () => { this.wardSlot = i; this._cycleWardrobe(1); };
      }
    }
  }

  _cycleWardrobe(dir) {
    const slot = VISIBLE_SLOTS[this.wardSlot];
    const options = this.loadout.options(slot);
    if (options.length < 2) return;
    const cur = options.indexOf(this.loadout.slots[slot]) === -1 ? null : this.loadout.slots[slot];
    let i = options.indexOf(cur);
    if (i < 0) i = 0;
    const next = options[(i + dir + options.length) % options.length];
    this.loadout.equip(slot, next);
    this.player.applyGear({ refill: false });
    this._dressTitleNobuGear();
    audio.play('ui_move');
    this._drawWardrobe();
  }

  updateWardrobe(dt) {
    this.titleIdle += dt;
    const pose = this.titleAnim.update(dt, {
      mode: 'normal', speed: 0, vy: 0, grounded: true, biteT: -1, flipT: -1,
      landT: 1, jumpT: 1, idleTime: this.titleIdle, flopPhase: null,
    });
    this.titleNobu.apply(pose);
    this.titleNobu.root.rotation.y += dt * 0.4;
    if (this.titleMask) {
      this.titleMask.position.y = 1.55 + Math.sin(this.titleIdle * 2) * 0.1;
      this.titleMask.rotation.y = Math.sin(this.titleIdle * 1.3) * 0.3;
    }
    const n = VISIBLE_SLOTS.length;
    if (input.pressed('up')) { this.wardSlot = (this.wardSlot + n - 1) % n; audio.play('ui_move'); this._drawWardrobe(); }
    if (input.pressed('down')) { this.wardSlot = (this.wardSlot + 1) % n; audio.play('ui_move'); this._drawWardrobe(); }
    if (input.pressed('left')) this._cycleWardrobe(-1);
    if (input.pressed('right')) this._cycleWardrobe(1);
    if (input.pressed('pause') || input.pressed('back') || input.confirmPressed() || input.pressed('bite')) this.closeWardrobe();
  }

  closeWardrobe() {
    if (this.titleNobu) this.titleNobu.root.rotation.y = -0.35;
    const back = this.wardrobeReturn;
    audio.play('ui_back');
    if (back === 'pause') { this.state = 'pause'; this._drawPause(); return; }
    if (back === 'map') { this.state = 'map'; this._drawMap(); return; }
    this.state = 'title';
    this.titleMenu = true;
    this._drawTitleMenu();
  }

  // ---------------- level complete ----------------
  remixCleared(session, result) {
    if (this.session !== session || session.disposed) return false;
    this.state = 'complete'; this.completeMode = 'remix';
    this.tally = null; this.tallyStats = null; this.completeT = 0;
    this.completeMinT = 2.3; this.completeNext = { n: session.level, bonus: true };
    this.ui.hideHud(); this.ui.bossHide(); audio.playMusic('complete');
    const text = result.fresh ? REMIX_TEXT.complete.earned : result.golden ? REMIX_TEXT.complete.already : REMIX_TEXT.complete.missed;
    const nobu = result.fresh ? `<div class="hint">NOBU: ${esc(REMIX_TEXT.complete.nobu)}</div>` : '';
    this.ui.setScreen(`<div class="big-title">${esc(REMIX_TEXT.complete.title)}</div><div class="sub-title">${esc(session.def.name)}</div><div class="big-title">${result.golden ? '🦴' : '○'}</div><div class="hint">${esc(text)}</div>${nobu}`, 'dim');
    this.ui.fade(0);
    return true;
  }

  levelCleared(session) {
    const stage = session.stage, epoch = session._lifecycleEpoch || 0;
    const current = () => pipelineCurrent(this, session, stage, epoch);
    if (!current()) return false;
    this.ui?.clearTutorialQueue?.();
    if (session.remix) return session._finishRemix();
    const { n, st, fresh } = settleClear(session, 'boss'); // saved since the last hit (clearSettlement.js)
    // rescue scene first, then the results screen
    this.playCutscene(RESCUE[n], () => { if (current()) this._showComplete(n, st, fresh); }, 'victory', isPipelineSession(session) ? current : null);
  }

  goalLevelCleared(session) {
    if (session.def?.goal && !session.def.bonus &&
      (session.disposed || this.session !== session || this.stage !== session.stage)) return false;
    if (session.remix) return session._finishRemix();
    const { n, st, fresh } = settleClear(session, 'goal');
    this._showComplete(n, st, fresh);
  }

  // Colored bone found: it opens a path in an earlier level.
  collectBone(color) {
    if (this.session?.remix) return false;
    const where = BONE_TEXT.destinations;
    save.data.colorBones ||= {};
    const fresh = !save.data.colorBones[color];
    save.data.colorBones[color] = true;
    save.write();
    audio.play('sfx_pickup_bone');
    const opened = `A ${color} path has opened in ${where[color]}`;
    const nobu = fresh && COLOR_BONE_NOBU[color] ? `${opened} NOBU: ${COLOR_BONE_NOBU[color]}` : opened;
    this.ui.banner(`${color.toUpperCase()} BONE!`, fresh ? nobu : 'Already found', 2.2);
  }

  // Time trial finished at the boss gate: time, dog tag, personal best.
  trialDone(session, t, medal, best) {
    if (!pipelineCurrent(this, session)) return false;
    const n = session.level;
    const targets = trialTargetLine(trialVariant(n), ['gold', 'platinum'].includes(medal) ? { medal } : save.data.trials?.[n]);
    const eligible = eligibleTrialLine(save.data.trials?.[n], MASTERY_TEXT);
    const race = goalLine(session.rival, session.race);
    this.state = 'complete';
    this.completeMode = 'trial';
    this.tally = null; this.tallyStats = null;
    this.completeT = 0;
    this.completeNext = { n, bonus: true };
    this.completeMinT = 2.3;
    audio.playMusic('complete');
    const names = { gold: 'GOLD TAG!', silver: 'SILVER TAG!', bronze: 'BRONZE TAG!', platinum: TRIAL_TEXT.platinumTag };
    this.ui.setScreen(`
      <div class="big-title" style="margin-bottom:1vh">TIME TRIAL</div>
      <div class="sub-title">${LEVEL_NAMES[n].toUpperCase()}</div>
      <div class="big-title" style="font-size:72px;margin:2vh 0">${fmtTime(t)}</div>
      <div class="sub-title">${medal ? `${MEDAL[medal]} ${names[medal]}` : 'No tag this time'}${best ? ' · NEW BEST!' : ''}</div>
      ${race ? `<div class="sub-title trial-race">${race}</div>` : ''}
      <div class="hint" style="margin-top:2vh">${targets}${eligible ? `<div>${esc(eligible)}</div>` : ''}</div>
      <div class="hint" style="margin-top:3vh">Press any key</div>`, 'dim');
    this.ui.screen.style.background = 'radial-gradient(circle at 50% 40%, #23599a, #05183a)';
    this.ui.fade(0);
  }

  // Bonus stage finished (no boss, no cutscene): record it and show the results.
  gauntletCleared(session, result) {
    this.state = 'complete';
    this.completeMode = 'gauntlet';
    this.tally = null; this.tallyStats = null;
    this.completeT = 0; this.completeMinT = 2.3;
    this.completeNext = { n: session.def.host, bonus: true };
    const row = result.record || save.data.gauntlets?.[session.level] || {}, st = session.stats;
    audio.setRate(1); audio.playMusic('complete');
    this.ui.hideHud(); this.ui.bossHide();
    this.ui.setScreen(`<div class="big-title">${GAUNTLET_TEXT.title}</div>
      <div class="sub-title">${esc(session.def.name.toUpperCase())}</div>
      <div class="big-title" style="font-size:52px;margin:2vh 0">${gauntletMedals(row)}</div>
      <div class="hint">${GAUNTLET_TEXT.clear} · ${GAUNTLET_TEXT.allBoxes} · ${GAUNTLET_TEXT.flawless}</div>
      <div class="hint">${st.broken} / ${st.breakables} · ${GAUNTLET_TEXT.deaths(st.deaths)} · ${fmtTime(st.ms / 1000)}</div>
      ${row.bestMs ? `<div class="hint">${GAUNTLET_TEXT.localBest} ${fmtTime(row.bestMs / 1000)}</div>` : ''}
      ${result.tickets ? `<div class="hint">${GAUNTLET_TEXT.firstClear}</div><div class="hint">NOBU: ${esc(GAUNTLET_TEXT.nobuClear)}</div>` : ''}
      ${(result.medals || []).includes('flawless') ? `<div class="hint">NOBU: ${esc(GAUNTLET_TEXT.nobuFlawless)}</div>` : ''}
      <div class="hint" style="margin-top:3vh">${GAUNTLET_TEXT.continue}</div>`, 'dim');
    this.ui.fade(0);
  }

  bonusCleared(session) {
    const { n, st, fresh } = settleClear(session, 'bonus');
    if (BONUS_CLEAR_NOBU[n]) this.ui?.banner?.('NOBU', BONUS_CLEAR_NOBU[n], 2.2);
    this._showComplete(n, st, fresh, true);
  }

  _showComplete(n, st, fresh = [], bonus = false) {
    this.feedback?.breadcrumb('level_clear', { level: String(n), bonus, deaths: st?.deathsAtGate ?? this.session?.deaths ?? 0 });
    openCompleteTally(this, n, st, fresh, bonus, {
      board: this.ui.boneBoard(n, { bonus }), hint: goalHint(this, n, st),
      milestones: [
        ...(st.kennelFresh || []).map((id) => ({ id, text: `${BONE_TEXT.kennel(id)}${KENNEL_NOBU[id] ? ` NOBU: ${KENNEL_NOBU[id]}` : ''}` })),
        ...(fresh || []).filter((k) => BONE_PICKUP_NOBU[k]).map((k) => ({ id: k, text: `NOBU: ${BONE_PICKUP_NOBU[k]}` })),
      ],
    });
  }

  rushCompleted(session, result) {
    if (this.session !== session) return;
    this.ui.trialTime(null);
    this.ui.hideHud();
    this.ui.bossHide();
    this.state = 'complete';
    this.completeMode = 'rush';
    this.completeT = 0;
    this.completeMinT = 2.3;
    this.completeNext = { n: 'rush', bonus: true };
    audio.playMusic('complete');
    const medal = result.eligible ? (result.noHit ? RUSH_TEXT.noHit : RUSH_TEXT.record) : RUSH_TEXT.ineligible;
    this.ui.setScreen(`<div class="big-title">${RUSH_TEXT.clear}</div><div class="big-title">${fmtTime(result.ms / 1000)}</div><div class="sub-title">${medal}</div><div class="hint">NOBU: ${esc(RUSH_TEXT.nobuClear)}</div><div class="hint">${RUSH_TEXT.continue}</div>`, 'dim');
    this.ui.fade(0);
  }

  async updateComplete(dt) {
    // Esc / P / pad Start: the results screen's menu. Only while the results are up (not during the dialogue after them).
    if (this.completeNext) {
      ensureMenuTip(this.ui);
      if (input.pressed('pause')) { this.openSystemMenu('complete'); return; }
    }
    const session = this.session, stage = session?.stage, epoch = session?._lifecycleEpoch || 0;
    const current = () => !session || pipelineCurrent(this, session, stage, epoch);
    const pressed = input.anyPressed();
    let ready;
    if (this.completeMode === 'tally') ready = advanceCompleteTally(this, dt, pressed);
    else { this.completeT += dt; ready = this.completeT > (this.completeMinT || 2.3) && pressed; }
    if (ready && this.completeNext) {
      const { n, bonus } = this.completeNext;
      this.completeNext = null;
      audio.play('ui_confirm');
      if (bonus) { this.ui.screen.style.background = ''; this.toMap(n); return; }
      this.ui.screen.style.background = '';
      this.ui.setScreen(`<div class="map-bg" style="background-image:url('${Assets.url('level_map')}');filter:brightness(0.5)"></div>`);
      const dialogue = this.ui.say(BETWEEN[n] || []);
      if (isPipelineSession(session)) session._goalIntroDialog = this.ui.dialog;
      await dialogue;
      if (!current()) return;
      if (isPipelineSession(session)) session._goalIntroDialog = null;
      if (n === 5 && levelDef(5)?.shipped) {
        if (!this._trySecretEnding(() => { if (current()) this.toCredits(); }, current)) this.playCutscene(QUEEN_ENDING, () => { if (current()) this.toCredits(); }, 'victory', current);
        return;
      }
      // Keep the original chapter's credits, followed by CHAPTER2 on the next map visit.
      if (n === 3 || isFinalStoryLevel(n, LEVELS)) this.playCutscene(ENDING, () => this.toCredits(), 'victory');
      else this.toMap(nextMainLevel(n, LEVELS) ?? n);
    }
  }

  // ---------------- game over ----------------
  gameOver(session) {
    this.ui?.clearTutorialQueue?.({ current: true });
    if (session.def?.gauntlet) audio.setRate(1);
    this.feedback?.breadcrumb('game_over', { level: String(session.level) });
    this.state = 'gameover';
    this.goSel = 0;
    this.goT = 0;
    this.ui.hideHud();
    this.ui.bossHide();
    audio.playMusic('gameOver');
    this._drawGameOver();
    this.ui.fade(0);
  }
  _gameOverItems() {
    return [{ id: 'continue', label: 'RETRY LEVEL' }, MAIN_MENU, exitHub(), {id:'settings', label:'SETTINGS'}, CONTROLS, ...fullscreenItems()];
  }
  _drawGameOver() {
    const items = this._gameOverItems();
    this.goSel = Math.min(this.goSel || 0, items.length - 1);
    this.ui.setScreen(`<div class="death-card show"><img src="${Assets.url('death_cone')}"></div>
      <div class="big-title">GAME OVER</div><div class="sub-title">The cone... it fits so well...</div>
      ${menuHtml('gameover', items, this.goSel)}`, 'dim gameover-screen');
    bindMenu(this.ui.screen, this.goSel, (i) => { this.goSel = i; });
  }
  updateGameOver(dt) {
    this.goT += dt;
    const n = this._gameOverItems().length;
    if (input.pressed('up')) { this.goSel = (this.goSel + n - 1) % n; audio.play('ui_move'); this._drawGameOver(); }
    if (input.pressed('down')) { this.goSel = (this.goSel + 1) % n; audio.play('ui_move'); this._drawGameOver(); }
    if (this.goT > 0.8 && (input.confirmPressed() || input.pressed('bite'))) this._gameOverActivate(this._gameOverItems()[this.goSel]);
  }
  _gameOverActivate(it) {
    if (it.id === 'settings') { this.showTrail('settings'); return; }
    if (it.id === 'controls') { this.openControls(() => { if (this.state === 'gameover') this._drawGameOver(); }); return; }
    if (it.id === 'fullscreen') { this._toggleFullscreen(); return; }
    audio.play('ui_confirm');
    const lvl = this.session?.level || save.data.lastLevel || 1;
    save.data.lives = START_LIVES;
    save.write();
    if (it.id === 'continue') this.startLevel(lvl, { remix: !!this.session?.remix });
    else if (it.id === 'hub') this.exitToHub();
    else this.toTitle();
  }

  // ---------------- ending credits ----------------
  toCredits() {
    this.state = 'credits';
    save.data.finished = true;
    if (save.beatenOf(5)) save.data.seenFinale = true;
    save.write();
    this._refreshTitleNobu();
    this.titleScene.background = Assets.tex('story_ending');
    this.creditsT = 0;
    audio.playMusic('victory');
    this.ui.setScreen(`<div class="credits-screen"><div class="big-title">THE END</div>
      <div class="credits credits-panel">Nobu saved every dog on the island.<br>
      Art generated with Higgsfield · Code in Three.js<br>${CREDITS_SOUND}<br>
      Thanks for playing! ${BONE_TEXT.goodBoyPercent(goodBoyPercent(save.data, LEVELS).total)}</div></div>
      <div class="press-start credits-press">PRESS ANY KEY</div>`);
    this.ui.fade(0);
  }

  updateCredits(dt) {
    this.creditsT += dt;
    const pose = this.titleAnim.update(dt, { mode: 'victory' });
    this.titleNobu.apply(pose);
    this.titleMask.position.y = 1.55 + Math.sin(this.creditsT * 3) * 0.15;
    this.titleMask.rotation.y += dt * 2;
    if (this.creditsT > 2 && input.anyPressed()) this.toTitle();
  }
}

Object.assign(Game.prototype, MENU_METHODS, TRAIL_METHODS, ACCOUNT_METHODS);
