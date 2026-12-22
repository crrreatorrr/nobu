// B-01, C-03: a stage is won at the boss's last hit (or the goal). Leaving, quitting or reloading
// during the victory scene keeps the clear, the unlocks, the move and the Remix Golden Bone, and the
// results screen that normally follows pays, counts and announces nothing a second time.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { Game } from '../src/game/game.js';
import { Session } from '../src/game/session.js';
import { RushSession } from '../src/game/rushSession.js';
import { RUSH_ORDER } from '../src/game/rush.js';
import { newBossRun } from '../src/bosses/medals.js';
import { makeKit, makeTrack, turtle } from '../src/levels/kit.js';
import { hub } from '../src/hub/hubBridge.js';
import { save, PROGRESS_KEY } from '../src/core/save.js';
import { CHAPTER2, ENDING, QUEEN_ENDING } from '../src/story/script.js';
import { resetWorld } from './helpers.js';

const noop = () => {};
const sessions = [];
beforeEach(() => {
  resetWorld();
  vi.useFakeTimers();
  const ctx = new Proxy({ measureText: () => ({ width: 50 }), createRadialGradient: () => ({ addColorStop: noop }), createLinearGradient: () => ({ addColorStop: noop }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => o[k] ?? noop });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  vi.spyOn(hub, 'bank').mockResolvedValue();
  vi.spyOn(hub, 'reportBoss').mockResolvedValue();
});
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose();
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.clearAllMocks();
});

const BOSS = { 1: 'bird', 2: 'cat', 3: 'cone', 4: 'titan', 5: 'queen' };
/** What must be on the map after beating the level: the next stages. */
const OPENS = { 1: ['2', 'ride'], 2: ['3', 'cave'], 3: ['4'], 4: ['6'], 5: [], 6: ['5'] };
const MOVE = { 1: 'glide', 2: 'zoom', 3: 'bark', 4: 'dustDash', 5: 'moonJump' };

function makeGame() {
  const screen = document.createElement('div');
  const game = Object.assign(Object.create(Game.prototype), {
    state: 'play', _pendingMainUnlocks: [], flyingMasks: [], loadout: { effects: {}, cosmeticSlots: () => ({}) },
    _worldLine: () => '', _showComplete: vi.fn(), _drawMap: vi.fn(), applyKennelTint: noop, titleScene: {}, _refreshTitleNobu: noop,
    mask: { attach: noop, setLevel: noop, snapTo: noop, update: noop },
    ui: new Proxy({ screen, talking: false, setScreen(html) { screen.innerHTML = html; }, fade: vi.fn(async () => {}), say: vi.fn(async () => {}) }, { get: (o, k) => o[k] ?? (o[k] = vi.fn()) }),
  });
  game.playCutscene = vi.fn((_panels, done) => done());
  game.player = new Player(game); game.camera = new GameCamera(1.5);
  return game;
}
/** A session at the end of its level: two counted backpacks broken, 9 Tickets this attempt. */
function fixture(level, options = {}) {
  const game = makeGame();
  const s = game.session = new Session(game, level, options); sessions.push(s);
  const stage = s._newStage('river');
  const k = makeKit(game, stage, s.tickets, makeTrack(stage, turtle([0, 0, 0], [[40, 0, 0]])));
  for (const d of [15, 17]) k.pack(0, 0, d).broken = true;
  Object.assign(s, { breakablesTotal: 2, dogsTotal: 0, snack: { raw: 10, potential: 10 }, attemptId: `win-${level}`, attemptDurable: true });
  save.data.tickets += 9; s.levelTickets = 9; // as addTickets leaves them
  s._missedRain = async () => {};
  return { game, s };
}
async function lastHit(s) {
  s.deathsAtGate = 0;
  s._recordLevelStats();
  if (s.remix) s.remixGate = { golden: true };
  s.phase = 'boss';
  s.bossRun = newBossRun();
  s.boss = { defeated: true, active: false, key: BOSS[s.level], pos: new THREE.Vector3() };
  s.onBossDefeated(s.boss);
}
const reload = () => { save.load(); };
const stored = () => JSON.parse(localStorage.getItem(PROGRESS_KEY));
const LEAVE = {
  'quit to the map': (game) => game._quitLevel((s) => game.toMap(s.level)),
  reload: (game, s) => { s.dispose(); game.session = null; reload(); },
};

describe('B-01: leaving after the last hit', () => {
  for (const level of [1, 2, 3, 4, 5]) for (const [how, leave] of Object.entries(LEAVE)) for (const ms of [0, 3000, 6200]) {
    it(`Level ${level}, ${how} after ${ms} ms keeps the clear, the unlocks and the move`, async () => {
      const { game, s } = fixture(level);
      game.ui.fade.mockImplementation(() => new Promise(noop)); // the fade to the results never ends
      await lastHit(s);
      await vi.advanceTimersByTimeAsync(ms);
      expect(game._showComplete).not.toHaveBeenCalled();
      game.ui.fade.mockImplementation(async () => {});
      leave(game, s);
      await vi.runAllTimersAsync();
      reload();
      expect(save.data.beaten[level]).toBe(true);
      for (const id of OPENS[level]) expect(save.data.open[id], id).toBe(true);
      expect(game.player.abilities[MOVE[level]]).toBe(true);
      expect(save.data.boneBoard[level].golden).toBe(true);
      expect(save.data.bossMedals[BOSS[level]].clear).toBe(true);
      expect(save.data.tickets).toBe(9);
      expect(hub.bank).toHaveBeenCalledExactlyOnceWith(`win-${level}`, 9, true);
      expect(game._showComplete).not.toHaveBeenCalled();
    });
  }

  it.each([1, 2, 3, 4, 5])('Level %i: the results that follow pay and announce once, as a first clear', async (level) => {
    const { game, s } = fixture(level);
    await lastHit(s);
    expect(save.data.beaten[level]).toBe(true);
    const settled = structuredClone(save.data);
    await vi.runAllTimersAsync();
    expect(game._showComplete).toHaveBeenCalledOnce();
    const [n, st, fresh] = game._showComplete.mock.calls[0];
    expect(n).toBe(level);
    expect(fresh).toEqual(expect.arrayContaining(['golden', 'goodBoy', 'snack3']));
    expect(st).toMatchObject({ perfectFresh: true, goldenEarned: true, tickets: 9 });
    expect(game.playCutscene).toHaveBeenCalledOnce(); // the rescue
    expect(save.data).toEqual(settled);
    expect(hub.bank).toHaveBeenCalledExactlyOnceWith(`win-${level}`, 9, true);
    expect(hub.reportBoss).toHaveBeenCalledTimes(level <= 3 ? 1 : 0);
    // The new chapter is announced on the first map visit only.
    const next = { 1: 2, 2: 3, 3: 4, 4: 6 }[level];
    const announced = [...game._pendingMainUnlocks];
    expect(announced).toEqual(level >= 3 && next ? [next] : []);
    save.data.finished = save.data.seenFinale = save.data.seenCh2 = save.data.secretSeen = true; // as the credits leave them
    game.toMap(level);
    expect(game._drawMap.mock.lastCall[0].length).toBe(0); // drained by the visit
  });

  it('a second clear pays again but is not a first clear', async () => {
    const first = fixture(1); await lastHit(first.s); await vi.runAllTimersAsync(); first.game.toMap(1);
    const { game, s } = fixture(1);
    await lastHit(s); await vi.runAllTimersAsync();
    expect(game._showComplete.mock.calls[0][2]).toEqual([]);
    expect(hub.bank).toHaveBeenCalledTimes(2);
    expect(save.data.tickets).toBe(18);
  });

  it('Tickets still flying at the last hit are in the wallet and in the bank', async () => {
    const { game, s } = fixture(1);
    s.fieldRaw = 0; s.levelTickets = 0; save.data.tickets = 0;
    s.tickets.spawnFlying(0, 1, 0, 30, 'pack');
    await lastHit(s);
    expect(s.levelTickets).toBeGreaterThan(0);
    expect(hub.bank).toHaveBeenCalledExactlyOnceWith('win-1', s.levelTickets, true);
    const paid = save.data.tickets;
    await vi.runAllTimersAsync();
    expect([save.data.tickets, game._showComplete.mock.calls.length]).toEqual([paid, 1]);
  });

  // The ending used to be lost here: `finished` was saved at the last hit, so the next map visit
  // went straight to Chapter 2 (Level 3) or showed nothing (Level 5).
  describe.each([[3, ENDING], [5, QUEEN_ENDING]])('Level %i: the ending waits for a player who left', (level, ending) => {
    const shown = (game) => game.playCutscene.mock.calls.map(([panels]) => panels);
    /** Beats the level, leaves at once, and returns the game that next opens the map. */
    async function leaveAtOnce(how) {
      const { game, s } = fixture(level);
      if (level === 5) Object.assign(save.data, { finished: true, seenCh2: true });
      game.toCredits = vi.fn(Game.prototype.toCredits);
      game.playCutscene = vi.fn();
      await lastHit(s);
      LEAVE[how](game, s);
      await vi.runAllTimersAsync();
      if (how === 'reload') game.toMap(level);
      return game;
    }
    it.each(Object.keys(LEAVE))('%s: the ending, then the credits, once', async (how) => {
      const game = await leaveAtOnce(how);
      expect(shown(game)).toEqual([ending]);
      expect(stored().beaten[level]).toBe(true); // the win did not wait
      game.playCutscene.mock.calls[0][1](); // the scene ends or is skipped
      expect(game.toCredits).toHaveBeenCalledOnce();
      expect(game.state).toBe('credits');
      reload();
      game.playCutscene.mockClear();
      game.toMap(level);
      expect(shown(game)).toEqual(level === 3 ? [CHAPTER2] : []);
      expect(save.data.tickets).toBe(9);
      expect(hub.bank).toHaveBeenCalledOnce();
    });
    it('a reload during the ending shows it again', async () => {
      const game = await leaveAtOnce('reload');
      reload();
      game.playCutscene.mockClear();
      game.toMap(level);
      expect(shown(game)).toEqual([ending]);
    });
    it('a normal finish does not repeat it', async () => {
      const { game, s } = fixture(level);
      await lastHit(s);
      await vi.runAllTimersAsync();
      game.session = null;
      game.toCredits(); // after the results
      Object.assign(save.data, { seenCh2: true });
      game.playCutscene.mockClear();
      game.toMap(level);
      expect(game.playCutscene).not.toHaveBeenCalled();
    });
  });

  it('a save from before the flag does not get the Queen\'s ending again', () => {
    Object.assign(save.data, { finished: true, seenCh2: true, beaten: { 3: true, 5: true } });
    save.write();
    const old = stored(); delete old.seenFinale;
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(old));
    reload();
    expect(save.data.seenFinale).toBe(true);
    const game = makeGame();
    game.toMap(5);
    expect(game.playCutscene).not.toHaveBeenCalled();
  });
});

describe('a stage won at a goal', () => {
  it.each([[6, 'beaten'], ['ride', 'bonus'], ['cave', 'bonus']])('%s keeps its clear when left at once, and settles once when not', async (level, field) => {
    const left = fixture(level);
    const done = left.s.reachGoal();
    expect(level === 6 ? stored().beaten[6] : stored().bonus[level].beaten).toBe(true);
    left.game._quitLevel((s) => left.game.toMap(s.level));
    await vi.runAllTimersAsync(); await done;
    expect(left.game._showComplete).not.toHaveBeenCalled();
    expect(hub.bank).toHaveBeenCalledOnce();

    hub.bank.mockClear(); save.reset();
    const { game, s } = fixture(level);
    const end = s.reachGoal();
    await vi.runAllTimersAsync(); await end;
    expect(save.data[field][level]).toBeTruthy();
    expect(game._showComplete).toHaveBeenCalledOnce();
    expect(game._showComplete.mock.calls[0][2]).toContain('golden');
    expect(hub.bank).toHaveBeenCalledOnce();
    if (level === 6) expect(game._pendingMainUnlocks).toEqual([5]);
  });

  it('a kept bonus stage is still marked as found', async () => {
    save.data.bonus.ride = { found: true };
    const { s } = fixture('ride');
    s.reachGoal();
    expect(save.data.bonus.ride).toEqual({ found: true, beaten: true, best: 9 });
    await vi.runAllTimersAsync();
  });
});

describe('C-03: the Remix Golden Bone', () => {
  beforeEach(() => { save.data.beaten[5] = true; });

  for (const level of [1, 2, 3, 4, 5, 6]) for (const [how, leave] of Object.entries(LEAVE)) {
    it(`Level ${level}: ${how} right after the win keeps it`, async () => {
      const { game, s } = fixture(level, { remix: true });
      if (level === 6) { s.reachGoal(); } else await lastHit(s);
      leave(game, s);
      await vi.runAllTimersAsync();
      reload();
      expect(save.data.remix[level]).toEqual({ golden: true });
      expect(hub.bank).toHaveBeenCalledOnce();
    });
  }

  it('the results that follow still show it as new, once', async () => {
    const { game, s } = fixture(1, { remix: true });
    game.remixCleared = vi.fn();
    await lastHit(s);
    await vi.runAllTimersAsync();
    expect(game.remixCleared).toHaveBeenCalledExactlyOnceWith(s, { id: 1, fresh: true, golden: true });
    expect(hub.bank).toHaveBeenCalledOnce();
    expect(save.data.beaten[1]).toBeUndefined();
  });
});

it('the Boss Rush record is kept when leaving right after the last boss', async () => {
  const game = makeGame();
  game.rushCompleted = vi.fn();
  for (let i = 1; i <= 5; i++) save.data.beaten[i] = true;
  const s = game.session = new RushSession(game); sessions.push(s);
  s._newStage('river');
  s.run.index = RUSH_ORDER.length - 1; s.run.elapsed = 100;
  s.def = { bossKey: 'queen' };
  s.boss = { defeated: true, killMinions: noop };
  s.onBossDefeated(s.boss);
  s.dispose(); game.session = null;
  await vi.runAllTimersAsync();
  reload();
  expect(save.data.rush).toEqual({ clear: true, noHit: true, bestMs: 100000 });
  expect(game.rushCompleted).not.toHaveBeenCalled();
});
