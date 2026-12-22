// Levels 1 to 4 (the Bird, Cat, Cone and Titan levels) are not "owned" sessions (src/game/session.js
// ownsAsyncLifecycle), so their timers used to run on after the player left: a quit during the
// loading screen still started the level intro on the map, a quit at the boss gate still built the
// arena, a secret warp still fired. Behind the pause menu the same timers swapped the screen.
// tests/pipeline-lifecycle.test.js covers the owned level 5 the same way.
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: {
  has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }),
  tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '',
} }));
vi.mock('../src/audio/audio.js', () => ({ audio: {
  play: vi.fn(), playMusic: vi.fn(), stopMusic: vi.fn(), setRate: vi.fn(),
} }));
vi.mock('../src/entities/fx.js', async (original) => {
  const module = await original();
  return { ...module, FX: class {
    constructor() { return new Proxy({ sparks: { spawn: vi.fn() } }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) }); }
  } };
});

import { Player } from '../src/player/player.js';
import { GameCamera } from '../src/camera/camera.js';
import { input } from '../src/core/input.js';
import { Game } from '../src/game/game.js';
import { Session, ownsAsyncLifecycle } from '../src/game/session.js';
import { makeKit, makeTrack, turtle } from '../src/levels/kit.js';
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { audio } from '../src/audio/audio.js';
import { resetWorld } from './helpers.js';

const noop = () => {};
const sessions = [];
beforeEach(() => {
  resetWorld();
  vi.useFakeTimers();
  const ctx = new Proxy({ measureText: () => ({ width: 50 }), createRadialGradient: () => ({ addColorStop: noop }), createLinearGradient: () => ({ addColorStop: noop }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => o[k] ?? noop });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  vi.spyOn(hub, 'beginAttempt').mockResolvedValue({ id: 'retire', ok: false });
  vi.spyOn(hub, 'startCarry').mockImplementation(noop);
  vi.spyOn(hub, 'bank').mockResolvedValue({ ok: true });
});
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose();
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks();
});

function fixture({ trial = false } = {}) {
  const screen = document.createElement('div');
  const game = Object.assign(Object.create(Game.prototype), {
    state: 'play', _pendingMainUnlocks: [], flyingMasks: [], loadout: { effects: {}, cosmeticSlots: () => ({}) },
    _worldLine: () => '', _showComplete: vi.fn(), _refreshTitleNobu: noop, applyKennelTint: noop, titleScene: new THREE.Scene(),
    mask: { attach: noop, setLevel: noop, snapTo: noop, update: noop },
    ui: new Proxy({ screen, talking: false, setScreen(html) { screen.innerHTML = html; }, fade: vi.fn(async () => {}), say: vi.fn(async () => {}), showLoading: vi.fn(() => 17), hideLoading: vi.fn(async () => {}) }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) }),
  });
  game.player = new Player(game); game.camera = new GameCamera(1.5);
  const s = game.session = new Session(game, 1, { trial }); sessions.push(s);
  const build = (g, stage, tickets) => {
    const tr = makeTrack(stage, turtle([0, 0, 0], [[40, 0, 0]])); const k = makeKit(g, stage, tickets, tr);
    k.floor(-4, 44, -6, 6); k.pack(0, 0, 15);
    return { spawn: tr.toWorld(1), facing: tr.yaw(1), camera: { mode: 'track', track: tr } };
  };
  s.def = { ...s.def, build }; s._warmUp = vi.fn(async () => {});
  const stage = s._newStage(s.def.theme); const info = build(game, stage, s.tickets);
  stage.finalize(); s.tickets.finalize(); s.info = info; s._attachActors(info);
  s.breakablesTotal = 1; s.dogsTotal = 0; s.attemptId = 'retire'; s.attemptDurable = false; s.snack = { raw: 0, potential: 0 };
  return { game, s, stage };
}
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const flush = (ms = 100) => vi.advanceTimersByTimeAsync(ms);
const breakAll = (s) => { for (const e of s.stage.entities) if (e.kind === 'backpack') e.broken = true; };
/** A defeated boss the session accepts, without building an arena. */
const fakeBoss = (s) => (s.boss = { defeated: true, active: false, key: 'bird', pos: new THREE.Vector3() });

it('is a session the Pipeline lifecycle gates do not own', () => {
  expect(ownsAsyncLifecycle(fixture().s)).toBe(false);
});

it.each(['map', 'title', 'newLaunch'])('retires an ordinary level and disposes its stage when leaving via %s', async (exit) => {
  const { game, s, stage } = fixture();
  const freed = vi.spyOn(stage, 'dispose');
  if (exit === 'map') game.toMap(1);
  if (exit === 'title') game.toTitle();
  if (exit === 'newLaunch') { const launch = game.startLevel(1); await flush(0); expect(game.session).not.toBe(s); game.toMap(1); await flush(2000); await launch; }
  expect(s.disposed).toBe(true);
  expect(game.session).not.toBe(s);
  expect(freed).toHaveBeenCalled();
});

it('disposes the stage again after a quit that faded out over it', async () => {
  const { game, s, stage } = fixture();
  game.openPause();
  const freed = vi.spyOn(stage, 'dispose');
  game._pauseActivate({ id: 'leave' });
  game._pauseExitActivate({ id: 'quit' });
  expect(s.disposed).toBe(true);
  expect(freed).toHaveBeenCalledTimes(1); // the quit retires it at once; frames are still drawn under the fade
  await flush(0);
  expect(game.state).toBe('map');
  expect(freed).toHaveBeenCalledTimes(2);
});

it.each(['hub', 'warmup', 'hideLoading'])('does not start a level the player quit during loading (%s)', async (boundary) => {
  const { game, s } = fixture();
  const hold = deferred();
  if (boundary === 'hub') hub.beginAttempt.mockReturnValueOnce(hold.promise);
  if (boundary === 'warmup') s._warmUp.mockReturnValueOnce(hold.promise);
  if (boundary === 'hideLoading') game.ui.hideLoading.mockReturnValueOnce(hold.promise);
  const launch = s.startLevel();
  await flush(200);
  game.toMap(1);
  game.ui.say.mockClear(); game.ui.banner.mockClear(); game.ui.showHud.mockClear(); audio.playMusic.mockClear();
  hold.resolve({ id: 'late', ok: false });
  await flush(3000);
  expect(await launch).toBe(false);
  expect(game.state).toBe('map');
  expect(game.ui.say).not.toHaveBeenCalled();      // no level intro on the map
  expect(game.ui.banner).not.toHaveBeenCalled();
  expect(game.ui.showHud).not.toHaveBeenCalled();
  expect(audio.playMusic).not.toHaveBeenCalled();   // the map keeps its music
  expect(game.ui.cancelLoading).toHaveBeenCalledWith(17); // its loading screen comes down with it
});

it('does not build the boss arena after a quit at the gate', async () => {
  const { game, s } = fixture();
  const start = vi.spyOn(s, 'startBoss');
  breakAll(s);
  const gate = s.reachBossGate();
  await flush(400); // inside the PERFECT! banner
  game.toMap(1);
  await flush(5000); await gate;
  expect(start).not.toHaveBeenCalled();
  expect(game.state).toBe('map');
});

// B-01: the clear itself was saved at the last hit; only the results screen must not follow.
it('does not show the results after a quit during the boss victory, and keeps the clear', async () => {
  const { game, s } = fixture();
  const cleared = vi.spyOn(game, 'levelCleared');
  s.phase = 'boss';
  s.onBossDefeated(fakeBoss(s));
  await flush(1000);
  game.toMap(1);
  audio.playMusic.mockClear();
  await flush(8000);
  expect(cleared).not.toHaveBeenCalled();
  expect(audio.playMusic).not.toHaveBeenCalled();
  expect(game.state).toBe('map');
  expect(save.data.beaten[1]).toBe(true);
  expect(hub.bank).toHaveBeenCalledTimes(1);
});

it('does not fire a secret warp after a quit', async () => {
  const { game, s } = fixture();
  const launch = vi.spyOn(game, 'startLevel').mockResolvedValue(false);
  expect(s.secretWarp('ride')).toBe(true);
  await flush(300);
  game.toMap(1);
  await flush(3000);
  expect(launch).not.toHaveBeenCalled();
  expect(game.state).toBe('map');
});

it('holds the boss victory behind the pause menu and finishes it on resume', async () => {
  const { game, s } = fixture();
  const cleared = vi.spyOn(game, 'levelCleared').mockImplementation(noop);
  s.phase = 'boss';
  s.onBossDefeated(fakeBoss(s));
  await flush(1000);
  game.openPause();
  game.ui.fade.mockClear(); audio.playMusic.mockClear();
  await flush(9000);
  expect(game.state).toBe('pause');
  expect(cleared).not.toHaveBeenCalled();
  expect(game.ui.fade).not.toHaveBeenCalled();     // the fade would black out the menu
  expect(audio.playMusic).not.toHaveBeenCalled();
  game.closePause();
  await flush(300);
  expect(cleared).toHaveBeenCalledWith(s);
});

it('holds the boss gate behind the pause menu and loads the arena on resume', async () => {
  const { game, s } = fixture();
  const start = vi.spyOn(s, 'startBoss').mockResolvedValue(true);
  breakAll(s);
  s.reachBossGate();
  await flush(400);
  game.openPause();
  game.ui.fade.mockClear();
  await flush(6000);
  expect(game.state).toBe('pause');
  expect(start).not.toHaveBeenCalled();
  expect(game.ui.fade).not.toHaveBeenCalled();
  game.closePause();
  await flush(300);
  expect(start).toHaveBeenCalledOnce();
});

it('holds the boss victory behind the feedback window, which freezes the game without pausing it', async () => {
  const { game, s } = fixture();
  const cleared = vi.spyOn(game, 'levelCleared').mockImplementation(noop);
  s.phase = 'boss';
  s.onBossDefeated(fakeBoss(s));
  await flush(1000);
  const token = game.hold();
  await flush(9000);
  expect(game.state).toBe('play');
  expect(cleared).not.toHaveBeenCalled();
  game.release(token);
  await flush(300);
  expect(cleared).toHaveBeenCalledWith(s);
});

it('lifts a transition fade that ended under the pause menu, then fades again on resume', async () => {
  const { game, s } = fixture();
  const start = vi.spyOn(s, 'startBoss').mockResolvedValue(true);
  const hold = deferred();
  breakAll(s);
  s.reachBossGate();
  await flush(1800);                 // the PERFECT! banner is nearly over
  game.ui.fade.mockClear();
  game.ui.fade.mockReturnValueOnce(hold.promise);
  await flush(100);                  // the fade to black starts...
  expect(game.ui.fade).toHaveBeenCalledWith(1);
  game.openPause();                  // ...and the player pauses during it
  hold.resolve();
  await flush(50);
  expect(game.ui.fade).toHaveBeenLastCalledWith(0, 0); // the menu is visible again
  expect(start).not.toHaveBeenCalled();
  game.closePause();
  await flush(300);
  expect(game.ui.fade).toHaveBeenLastCalledWith(1);
  expect(start).toHaveBeenCalledOnce();
});

it('holds a secret warp behind the pause menu', async () => {
  const { game, s } = fixture();
  const launch = vi.spyOn(game, 'startLevel').mockResolvedValue(false);
  s.secretWarp('ride');
  await flush(300);
  game.openPause();
  await flush(3000);
  expect(launch).not.toHaveBeenCalled();
  game.closePause();
  await flush(300);
  expect(launch).toHaveBeenCalledWith('ride');
});

it('holds a finished time trial behind the pause menu', async () => {
  const { game, s } = fixture({ trial: true });
  const done = vi.spyOn(game, 'trialDone').mockImplementation(noop);
  vi.spyOn(hub, 'playerId').mockReturnValue(null);
  s.trialT = 95; s.trialRunning = true;
  game.openPause();                  // paused on the frame the gate was touched
  s.reachBossGate();
  await flush(3000);
  expect(game.state).toBe('pause');
  expect(done).not.toHaveBeenCalled();
  game.closePause();
  await flush(300);
  expect(done).toHaveBeenCalledOnce();
});

it('cannot be paused once it has been retired for the next level', () => {
  const { game, s } = fixture();
  s.dispose();
  const open = vi.spyOn(game, 'openPause');
  vi.spyOn(input, 'pressed').mockImplementation((k) => k === 'pause');
  vi.spyOn(input, 'padLost').mockReturnValue(false);
  game.updatePlay(0.016);
  expect(open).not.toHaveBeenCalled();
  expect(game.state).toBe('play');
});
