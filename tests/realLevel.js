// A real level without a browser: the real Session, stage, player, camera and effects, on the clock of the
// test. For tests that play it: tests/shared-same-run.test.js and tests/shared-anchor.test.js. The test
// file itself must mock src/art/assets.js and src/audio/audio.js.
import { vi } from 'vitest';
import { Session } from '../src/game/session.js';
import { Game } from '../src/game/game.js';
import { ghosts } from '../src/game/ghostStore.js';
import { mulberry32 } from '../src/game/rng.js';
import { Player } from '../src/player/player.js';
import { GameCamera } from '../src/camera/camera.js';
import { hub } from '../src/hub/hubBridge.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { device } from '../src/core/device.js';
import { resetWorld } from './helpers.js';

const noop = () => {};
const ctx = new Proxy({ measureText: () => ({ width: 100 }), createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => k === 'then' ? undefined : o[k] ?? noop });
const sessions = [];

/** For beforeEach. */
export function openLevels() {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
  vi.spyOn(console, 'info').mockImplementation(noop);
  vi.spyOn(hub, 'beginAttempt').mockResolvedValue({ id: 'level', ok: false });
  for (const method of ['startCarry', 'reportBoss']) vi.spyOn(hub, method).mockImplementation(noop);
  vi.spyOn(hub, 'bank').mockResolvedValue({ ok: true });
  vi.spyOn(hub, 'playerId').mockReturnValue('level-player');
  vi.spyOn(hub, 'submitScore').mockResolvedValue(true);
}

/** For afterEach. */
export function closeLevels() {
  for (const s of sessions.splice(0)) s.dispose();
  ghosts.unsaved.clear();
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  input.state = { x: 0, y: 0 }; input._pressed.clear(); input.down.clear();
}

/** A clean save with the whole story open, the same clock and the same random numbers. Returns how many were drawn. */
export function freshStart(seed = 7) {
  resetWorld();
  hub.submitScore.mockClear();
  save.data.beaten = { 1: true, 2: true, 3: true, 4: true, 5: true };
  save.data.lives = 5;
  device.set('ghost', true);
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  let drawn = 0;
  const rng = mulberry32(seed);
  vi.spyOn(Math, 'random').mockImplementation(() => { drawn++; return rng(); });
  return () => drawn;
}

/** The session of a level, built and with Nobu in it, ready for its first tick. */
export function realLevel(level, { ranked = false, ...modes } = {}) {
  const ui = new Proxy({ talking: false, banner: vi.fn(), fade: async () => {}, say: async () => {}, hideLoading: async () => {} }, { get: (o, k) => k === 'then' ? undefined : o[k] ?? noop });
  const game = { state: 'play', ui, trialDone: vi.fn(), loadout: { effects: {}, ranked, cosmeticSlots: () => ({}) }, onFlop: noop, hitstop: noop, camera: new GameCamera(1.6), maskPickup: noop, gameOver: noop,
    mask: { attach: noop, setLevel: noop, snapTo: noop, update: noop } };
  game.player = new Player(game);
  game.onPlayerDeath = Game.prototype.onPlayerDeath;
  const s = game.session = new Session(game, level, modes);
  sessions.push(s);
  const stage = s._newStage(s.def.theme), info = s.def.build(game, stage, s.tickets);
  stage.finalize(); s.tickets.finalize();
  s.info = info; s.loading = s.busy = false; s.breakablesTotal = 0;
  s._attachActors(info);
  if (s.trial) s._setupTrial();
  return s;
}

/** One tick of the level, with the timers that are due. */
export async function tick(s, dt = 1 / 60) {
  s.update(dt);
  input._pressed.clear();
  await vi.advanceTimersByTimeAsync(dt * 1000);
}
