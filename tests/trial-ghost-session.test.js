// The time trial ghost inside real trials: it is only a picture, so a trial must come out the same with the
// ghost on, off, broken or blocked. The recording itself is covered by tests/trial-ghost.test.js.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: { glb: null, has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }), tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '' } }));
vi.mock('../src/audio/audio.js', () => ({ audio: new Proxy({ musicTime: () => null }, { get: (o, k) => o[k] ?? (() => {}) }) }));
import { Assets } from '../src/art/assets.js';
import { Session } from '../src/game/session.js';
import { RushSession } from '../src/game/rushSession.js';
import { GhostRecorder, rivals, TrialGhost } from '../src/game/ghost.js';
import { encodeGhost, ghosts, GHOST_PREFIX } from '../src/game/ghostStore.js';
import { mulberry32 } from '../src/game/rng.js';
import { courseNumber } from '../src/config/trialLayouts.js';
import { Stage } from '../src/world/stage.js';
import { Player } from '../src/player/player.js';
import { Backpack } from '../src/entities/breakables.js';
import { FreezePack } from '../src/entities/secrets.js';
import { TicketSystem } from '../src/entities/tickets.js';
import { hub } from '../src/hub/hubBridge.js';
import { ghostRaces } from '../src/hub/ghostRaces.js';
import { goalLine } from '../src/game/rivalMenu.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { device } from '../src/core/device.js';
import { resetWorld } from './helpers.js';
import { enterGhosts, GhostsHub } from './ghostsHub.js';

const noop = () => {}, DT = 1 / 60, KEY = GHOST_PREFIX + '4';
const sessions = [];
const ctx = new Proxy({ measureText: () => ({ width: 100 }), createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) }, { get: (o, k) => k === 'then' ? undefined : o[k] ?? noop });
beforeEach(() => {
  resetWorld();
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
  vi.spyOn(hub, 'beginAttempt').mockResolvedValue({ id: 'ghost', ok: false });
  vi.spyOn(hub, 'startCarry').mockImplementation(noop);
  vi.spyOn(hub, 'bank').mockResolvedValue({ ok: true });
  vi.spyOn(hub, 'playerId').mockReturnValue('ghost-player');
  vi.spyOn(hub, 'submitScore').mockResolvedValue(true);
  console.warn.mockClear();
  Assets.glb = null;
  save.data.beaten = { 1: true, 2: true, 3: true, 4: true, 5: true };
  device.set('ghost', true);
  input.state = { x: 0, y: 0 }; input._pressed = new Set(); input.down.clear();
});
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose();
  ghosts.unsaved.clear(); rivals.clear(); hub.cancelScoreRetry();
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(noop); // as tests/setup.js left it
  input.state = { x: 0, y: 0 }; input._pressed.clear(); input.down.clear();
});

function makeGame() {
  const ui = new Proxy({ talking: false, fade: async () => {}, say: async () => {}, hideLoading: async () => {} }, { get: (o, k) => o[k] ?? noop });
  const game = { state: 'play', ui, trialDone: vi.fn(), loadout: { effects: {}, cosmeticSlots: () => ({}) }, onFlop: noop,
    camera: { cam: new THREE.PerspectiveCamera(60), basis: { right: { x: 1, z: 0 }, forward: { x: 0, z: -1 } }, opts: {}, snap: noop, setMode: noop, endCinematic: noop, shake: noop, update: noop },
    mask: { attach: noop, setLevel: noop, snapTo: noop, update: noop }, fx: new Proxy({}, { get: () => noop }) };
  game.camera.cam.position.set(0, 4, 30);
  game.camera.cam.updateMatrixWorld();
  game.player = new Player(game);
  game.onPlayerDeath = (type) => game.session.onPlayerDeath(type);
  return game;
}
/** A flat level 4 trial: real stage, player, packs and Freeze Packs, no authored geometry. */
function trial({ start = true, ...modes } = { trial: true }) {
  const game = makeGame(), s = game.session = modes.rushSession ? new RushSession(game) : new Session(game, 4, modes.rushSession ? {} : modes);
  sessions.push(s);
  const stage = game.stage = s.stage = new Stage(game, 4);
  const tickets = game.tickets = s.tickets = new TicketSystem(game, stage);
  tickets.finalize();
  s.projectiles = { clear: noop, update: noop }; s.loading = s.busy = false; s.breakablesTotal = 11;
  stage.block(-20, -1, -20, 20, 0, 20);
  for (let i = 0; i < 11; i++) stage.add(new Backpack(stage, i === 10 ? 0 : -15 + i * 3, 0, i === 10 ? -4 : -10));
  s._attachActors({ spawn: new THREE.Vector3(), facing: Math.PI, camera: { mode: 'arena' } });
  if (s.trial && start) s._setupTrial();
  return { game, s, stage, p: game.player, root: () => stage.scene.getObjectByName('trial-ghost') };
}
/** A run that stays `away` from the player, so its ghost is always in view. */
function runText(ms, away) {
  const p = { pos: new THREE.Vector3(0, 0, away), facing: 0, mode: 'normal', body: { grounded: true }, jumpT: 1, landT: 1, flipT: -1, biteT: -1 };
  const rec = new GhostRecorder('4', p);
  let clock = 0;
  while (clock * 1000 < ms - 1e-6) { clock += DT; p.pos.x = Math.sin(clock) * 6; rec.step(DT, clock, p); }
  const text = encodeGhost(rec.finish(ms, p));
  expect(text).toBeTruthy();
  return text;
}
/** Such a run as the stored best. */
function storeBest(ms = 60000, away = -14) {
  const text = runText(ms, away);
  localStorage.setItem(KEY, text);
  return text;
}
const chooseRival = (text, course = courseNumber('4')) => rivals.set('4', { text, course });
/** What the ghost handed to the session at the finish. `calls` is a spy on its `_ghost`. */
const handedOut = (calls) => calls.mock.results[calls.mock.calls.findIndex(([method]) => method === 'finish')].value;
const step = (f, secs) => { for (let i = 0; i < Math.round(secs / DT); i++) { f.s.update(DT); input._pressed.clear(); } };

/** Plays the same scripted trial: running, jumps, bites, slides, a Freeze Pack and a death. */
async function play(f, secs = 26) {
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(7));
  const { s, p } = f, seen = { visible: 0 };
  for (let i = 0; s.trialT < secs && i < 4000; i++) {
    const a = i * DT;
    input.state = { x: Math.cos(a) * 0.9, y: Math.sin(a) * 0.9 };
    input._pressed = new Set(i % 90 === 0 ? ['jump'] : i % 90 === 20 ? ['jump'] : i % 130 === 60 ? ['slide'] : i % 70 === 40 ? ['bite'] : []);
    if (i === 300) f.stage.entities.find((e) => e instanceof FreezePack && !e.consumed).onBite(p);
    if (i === 600) { p.die('angel'); await vi.advanceTimersByTimeAsync(3000); }
    s.update(DT);
    if (f.root()?.visible) seen.visible++;
  }
  input.state = { x: 0, y: 0 }; input._pressed.clear();
  s.reachBossGate();
  await vi.advanceTimersByTimeAsync(50);
  Math.random.mockRestore();
  return { visible: seen.visible, result: {
    trialT: s.trialT, freezeMs: s.freezeMs, deaths: s.deaths, at: p.pos.toArray(), lives: save.data.lives, tickets: save.data.tickets,
    done: f.game.trialDone.mock.calls.map(([, ...rest]) => rest), trials: structuredClone(save.data.trials), submitted: hub.submitScore.mock.calls,
    entities: f.stage.entities.map((e) => [e.constructor.name, ...e.pos.toArray(), !!e.broken, !!e.dead]),
  } };
}
/** The whole trial from a clean save, with one thing different about the ghost. */
async function whole(change = noop) {
  resetWorld();
  rivals.clear();
  hub.submitScore.mockClear();
  save.data.beaten = { 1: true, 2: true, 3: true, 4: true, 5: true };
  device.set('ghost', true);
  storeBest();
  change();
  const f = trial(), calls = vi.spyOn(f.s, '_ghost');
  const out = await play(f);
  out.stored = localStorage.getItem(KEY);
  out.kept = JSON.parse(out.stored).ms;
  out.handed = handedOut(calls);
  f.s.dispose();
  return out;
}

describe('a trial', () => {
  it('comes out the same with the ghost on, off, broken and blocked', async () => {
    const on = await whole();
    expect(on.visible).toBeGreaterThan(600); // or the comparison would prove nothing
    expect(on.result).toMatchObject({ deaths: 1, done: [[on.result.trialT, 'platinum', true]] });
    expect(on.result.submitted).toHaveLength(1);
    expect(on.result.freezeMs).toBeGreaterThan(0);
    expect(on.kept).toBe(Math.round(on.result.trialT * 1000));

    const off = await whole(() => device.set('ghost', false));
    expect(off.visible).toBe(0);
    expect(off.kept).toBe(on.kept); // recorded all the same
    expect(off.result).toEqual(on.result);

    console.warn.mockClear();
    const broken = await whole(() => { vi.spyOn(GhostRecorder.prototype, 'step').mockImplementation(() => { throw new Error('recorder'); }); });
    GhostRecorder.prototype.step.mockRestore();
    expect(broken.visible).toBe(0);
    expect(broken.kept).toBe(60000);
    expect(broken.result).toEqual(on.result);
    expect(console.warn.mock.calls.filter(([m]) => String(m).includes('[ghost]'))).toHaveLength(1);

    const refused = await whole(() => { vi.spyOn(ghosts, 'load').mockImplementation(() => { throw new Error('storage'); }); });
    ghosts.load.mockRestore();
    expect(refused.result).toEqual(on.result);
  });

  it('comes out the same with a rival, a broken one, a noisy one and none', async () => {
    const text = runText(25000, -16), noise = JSON.parse(text), random = mulberry32(3);
    noise.d = btoa(Array.from(atob(noise.d), () => String.fromCharCode(random() * 256)).join(''));
    const none = await whole(), ms = none.kept;
    expect(none.result).toMatchObject({ deaths: 1, done: [[none.result.trialT, 'platinum', true]] });
    expect(none.handed.race).toBe(null);
    expect(encodeGhost(none.handed.run)).toBe(none.stored);

    const lost = { winner: 'rival', byMs: ms - 25000 };
    for (const [name, change, race] of [
      ['a rival', () => chooseRival(text), lost],
      ['a noisy one', () => chooseRival(JSON.stringify(noise)), lost],
      ['a broken one', () => chooseRival(text.slice(0, -40)), null],
      ['one from another course', () => chooseRival(text, courseNumber('4') + 1), null],
      ['the ghost off', () => { chooseRival(text); device.set('ghost', false); }, null],
    ]) {
      const out = await whole(change);
      expect(out.result, name).toEqual(none.result);
      expect(out.stored, name).toBe(none.stored);
      expect(encodeGhost(out.handed.run), name).toBe(none.stored);
      expect(out.handed.race, name).toEqual(race);
      if (name === 'a rival') expect(out.visible).toBeGreaterThan(600);
      if (name === 'the ghost off') expect(out.visible).toBe(0);
    }
    expect(console.warn.mock.calls.filter(([m]) => String(m).includes('[ghost]'))).toEqual([]);
  });

  it('saves the ghost only after the result is saved, banked and posted', async () => {
    const order = [], f = trial();
    vi.spyOn(ghosts, 'save').mockImplementation(() => { order.push('ghost'); throw new Error('disk'); });
    const write = save.write.bind(save);
    vi.spyOn(save, 'write').mockImplementation((...a) => { order.push('save'); return write(...a); });
    hub.submitScore.mockImplementation(async () => { order.push('score'); });
    await play(f);
    expect(order.at(-1)).toBe('ghost');
    expect(order).toContain('save');
    expect(order.filter((x) => x === 'score')).toHaveLength(1);
    expect(f.game.trialDone).toHaveBeenCalledOnce();
    ghosts.save.mockRestore(); save.write.mockRestore();
  });

  it('never keeps or hands out a God Mode run, not even one that switched it off again', async () => {
    chooseRival(runText(25000, -16));
    const f = trial(), calls = vi.spyOn(f.s, '_ghost');
    step(f, 1);
    save.data.godMode = true; step(f, 0.1); save.data.godMode = false;
    await play(f);
    expect(f.game.trialDone).toHaveBeenCalledOnce();
    expect(localStorage.getItem(KEY)).toBe(null);
    expect(handedOut(calls)).toBe(null);
  });

  it('drops an abandoned run', () => {
    const text = storeBest(), f = trial();
    step(f, 30);
    f.s.dispose();
    expect(localStorage.getItem(KEY)).toBe(text);
  });
});

describe('what the ghost is', () => {
  it('is a see-through copy outside the entities, casting no shadow and leaving the real Nobu alone', () => {
    storeBest();
    const f = trial(), before = f.stage.entities.length;
    step(f, 1);
    const root = f.root(), mine = new Set();
    expect(root.visible).toBe(true);
    expect(f.stage.entities).toHaveLength(before);
    expect(f.stage.entities.some((e) => e.obj === root)).toBe(false);
    f.p.root.traverse((o) => { if (o.isMesh) mine.add(o.material); });
    let parts = 0;
    root.traverse((o) => {
      if (!o.isMesh) return;
      parts++;
      expect(o.castShadow).toBe(false);
      expect(mine.has(o.material)).toBe(false);
      expect(o.material.transparent).toBe(true);
      // One pass fills the depth buffer unseen, the other draws the colour and leaves the depth alone.
      expect(o.material.colorWrite).toBe(!o.material.depthWrite);
      expect(o.renderOrder).toBe(o.material.depthWrite ? 30 : 31);
      if (o.material.colorWrite) expect(o.material.opacity).toBeCloseTo(0.65, 2);
    });
    expect(parts).toBeGreaterThan(20);
    for (const m of mine) if (m.isMeshToonMaterial) expect([m.transparent, m.opacity]).toEqual([false, 1]);
  });

  it('fades out beside the player and in front of the camera, and ends with its recording', () => {
    storeBest(30000);
    const f = trial(), at = () => f.s.trialGhost.play.pos;
    step(f, 2);
    expect(f.root().visible).toBe(true);
    f.p.pos.copy(at()); f.s._ghost('tick', 0);
    expect(f.root().visible).toBe(false);
    f.p.pos.set(0, 0, 0);
    f.game.camera.cam.position.copy(at()).add(new THREE.Vector3(0, 1, 1)); f.game.camera.cam.updateMatrixWorld();
    f.s._ghost('tick', 0);
    expect(f.root().visible).toBe(false);
    f.game.camera.cam.position.set(0, 4, 30); f.game.camera.cam.updateMatrixWorld();
    step(f, 27);
    expect(f.root().visible).toBe(true);
    step(f, 1.2);
    expect(f.root().visible).toBe(false);
  });

  it('shows and hides at once when the setting changes behind the pause menu', () => {
    storeBest();
    device.set('ghost', false);
    const f = trial();
    step(f, 2);
    expect(f.root()).toBeUndefined();
    device.set('ghost', true);
    expect(f.root().visible).toBe(true);
    expect(f.root().position.x).toBeCloseTo(Math.sin(2) * 6, 1);
    device.set('ghost', false);
    expect(f.root().visible).toBe(false);
    step(f, 1);
    expect(f.root().visible).toBe(false);
    device.set('ghost', true);
    expect(f.root().visible).toBe(true);
    expect(f.root().position.x).toBeCloseTo(Math.sin(3) * 6, 1);
    f.s.dispose();
    device.set('ghost', false); device.set('ghost', true); // nothing listens any more
    expect(f.root()).toBeUndefined();
    expect(console.warn.mock.calls.filter(([m]) => String(m).includes('[ghost]'))).toEqual([]);
  });

  it('is the chosen rival when there is one, and the setting hides him too', () => {
    storeBest();
    chooseRival(runText(70000, -18)); // slower than the own best, and shown all the same
    const f = trial();
    step(f, 1);
    expect(f.root().visible).toBe(true);
    expect(f.root().position.z).toBeCloseTo(-18, 1);
    device.set('ghost', false);
    step(f, 1);
    expect(f.root().visible).toBe(false);
    device.set('ghost', true);
    expect(f.root().visible).toBe(true);
    expect(f.root().position.z).toBeCloseTo(-18, 1);
  });

  it('stays hidden when the setting is switched on after the finish', async () => {
    storeBest();
    const f = trial();
    step(f, 2);
    f.s.reachBossGate();
    expect(f.root().visible).toBe(false);
    device.set('ghost', false); device.set('ghost', true);
    expect(f.root().visible).toBe(false);
    expect(console.warn.mock.calls.filter(([m]) => String(m).includes('[ghost]'))).toEqual([]);
  });

  it('is there for the shader warm-up, before the clock starts', async () => {
    storeBest();
    const f = trial({ trial: true, start: false });
    f.s.def = { ...f.s.def, build: (g, stage) => { stage.block(-9, -1, -9, 9, 0, 9); return { spawn: new THREE.Vector3(), facing: 0, camera: { mode: 'arena' } }; } };
    let warmed = null;
    f.s._warmUp = async () => { warmed = f.s.stage.scene.getObjectByName('trial-ghost'); };
    const starting = f.s.startLevel();
    await vi.advanceTimersByTimeAsync(500);
    await starting;
    expect(warmed).toBeTruthy();
    expect(f.s.stage.scene.getObjectByName('trial-ghost')).toBe(warmed);
    expect(f.s.trialRunning).toBe(true);
  });

  it.each([['story', {}], ['remix', { remix: true }], ['Boss Rush', { rushSession: true }], ['a Box Gauntlet', { gauntlet: true }]])(
    'is not in %s', (_name, { gauntlet, ...modes }) => {
      storeBest();
      const made = vi.spyOn(TrialGhost.prototype, 'prepare');
      const f = trial(modes);
      if (gauntlet) f.s.def = { ...f.s.def, gauntlet: true };
      step(f, 1);
      expect(made).not.toHaveBeenCalled();
      expect(f.s.trialGhost).toBeUndefined();
      expect(f.root()).toBeUndefined();
    });

  it('frees only its own things: the scan and its picture belong to the real Nobu too', () => {
    const bones = ['Hips', 'Head', 'LeftUpLeg', 'RightArm'].map((name) => Object.assign(new THREE.Bone(), { name }));
    bones.slice(1).forEach((b) => bones[0].add(b));
    const geometry = new THREE.BoxGeometry(1, 1.5, 1), n = geometry.attributes.position.count, map = new THREE.Texture();
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
    const skin = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ map }));
    skin.add(bones[0]); skin.bind(new THREE.Skeleton(bones));
    Assets.glb = { scene: new THREE.Group().add(skin) };
    storeBest();
    const f = trial(), root = f.root(), freed = [];
    expect(f.p.modelKind).toBe('glb');
    const watch = (thing, name) => thing.addEventListener('dispose', () => freed.push(name));
    watch(geometry, 'shared geometry'); watch(map, 'shared picture');
    const nobu = f.p.model.allMeshes[0];
    watch(nobu.material, "Nobu's material");
    const skins = [];
    root.traverse((o) => { if (o.isSkinnedMesh) skins.push(o); });
    expect(skins).toHaveLength(2);
    expect(skins.every((o) => o.geometry === geometry && o.material.map === map && o.skeleton !== nobu.skeleton)).toBe(true);
    for (const o of skins) { watch(o.material, 'ghost material'); vi.spyOn(o.skeleton, 'dispose'); }
    f.s._ghost('dispose');
    expect(freed).toEqual(['ghost material', 'ghost material']);
    expect(skins[0].skeleton.dispose).toHaveBeenCalled();
    expect(root.parent).toBe(null);
  });
});

describe('a race through the hub', () => {
  const NAME = 'Mika <b>';
  const html = (name) => `<bdi>${[...name].map((c) => `&#${c.codePointAt(0)};`).join('')}</bdi>`;
  const plain = 'TIME TRIAL · break ice packs to freeze the clock';
  /** On a visit to a hub with one rival, who is chosen. */
  async function visit({ ms = 25000, text = runText(ms, -16), ...o } = {}) {
    hub.playerId.mockRestore?.(); hub.submitScore.mockRestore?.();
    vi.spyOn(hub, 'submitScore');
    vi.spyOn(console, 'info').mockImplementation(noop);
    const pretend = enterGhosts(new GhostsHub({ others: { mika: { name: 'Mika' } }, ghosts: { mika: { 4: { time: ms, text } } }, ...o }));
    ghostRaces.follow();
    ghostRaces._calls = {}; // the trial before was seconds ago on this test's clock
    ghostRaces.choose('4', { userId: 'mika', name: NAME, time: ms });
    await vi.advanceTimersByTimeAsync(0);
    return pretend;
  }
  /** A trial started the way the menu does it. Resolves without waiting for anything but the level. */
  async function started() {
    const f = trial({ trial: true, start: false });
    f.game.ui.banner = vi.fn();
    f.s.def = { ...f.s.def, build: (g, stage) => { stage.block(-20, -1, -20, 20, 0, 20); return { spawn: new THREE.Vector3(), facing: 0, camera: { mode: 'arena' } }; } };
    f.s._warmUp = async () => {};
    let begun = false; f.s.startLevel().then(() => { begun = true; });
    await vi.advanceTimersByTimeAsync(500);
    expect([begun, f.s.trialRunning]).toEqual([true, true]);
    return { ...f, words: f.game.ui.banner.mock.calls.find(([, sub]) => sub?.startsWith('TIME TRIAL'))[1] };
  }

  it('names the rival and his time at the start, and shows him', async () => {
    storeBest();
    await visit();
    const f = await started();
    expect(f.words).toBe(`${plain}<br><span class="banner-rival">Rival: ${html(NAME)} · 0:25.00</span>`);
    expect(f.s.trialGhost.play.run.ms).toBe(25000);
  });

  it.each([
    ['without a hub', async () => {}],
    ['with the own best run chosen', async () => { await visit(); ghostRaces.choose('4', null); }],
    ['with a rival who cannot be read', () => visit({ text: 'ghost' })],
    ['with a rival whose answer never comes', async () => {
      const pretend = await visit(); pretend.give('late', '4', { time: 24000 });
      pretend.gate = new Promise(noop);
      ghostRaces.choose('4', { userId: 'late', name: 'Late', time: 24000 });
    }],
    ['once the session of the choice has ended', async () => { (await visit()).end(); }],
    ['once another player is signed in', async () => { await visit(); enterGhosts(new GhostsHub({ me: 'player-2' })); }],
  ])('starts at once with the own best run and the words of before %s', async (_name, arrive) => {
    storeBest();
    await arrive();
    const f = await started();
    expect(f.words).toBe(plain);
    expect(f.s.trialGhost.play.run.ms).toBe(60000);
    expect(f.s.rival).toBe(null);
  });

  it('races a rival whom the hub hides meanwhile no more than once, also when the list is not opened again', async () => {
    storeBest();
    const pretend = await visit(); pretend.others.mika.blocksYou = true;
    const f = await started(); // the start does not wait for the hub
    expect([f.s.rival, f.s.trialGhost.play.run.ms]).toEqual([{ name: NAME, ms: 25000 }, 25000]);
    f.s.dispose();
    const next = await started();
    expect([next.words, next.s.rival, next.s.trialGhost.play.run.ms]).toEqual([plain, null, 60000]);
    next.s.dispose(); pretend.calls.length = 0;
    await started(); expect(pretend.calls).toEqual([]); // without a rival nothing is asked
  });

  it('says nothing about a rival while the ghost is switched off', async () => {
    await visit(); device.set('ghost', false);
    expect((await started()).words).toBe(plain);
  });

  it('names the rival at the goal also when the ghost was switched on only during the run', async () => {
    await visit(); device.set('ghost', false);
    const f = await started(); device.set('ghost', true);
    expect(f.s.trialGhost.play.run.ms).toBe(25000);
    f.s._finishTrial();
    expect([f.s.race.winner, f.s.rival]).toEqual(['player', { name: NAME, ms: 25000 }]);
    expect(goalLine(f.s.rival, f.s.race)).toContain(html(NAME));
  });

  it('comes out the same as a trial without one, and only then sends the own ghost', async () => {
    const none = await whole();
    const lost = { winner: 'rival', byMs: none.kept - 25000 };
    for (const [name, change, race, sends] of [
      ['a rival', () => visit(), lost, true],
      ['a broken rival', () => visit({ text: 'ghost' }), null, true],
      ['no rival', async () => { await visit(); ghostRaces.choose('4', null); }, null, true],
      ['a hub that cannot say what it has', async () => { (await visit()).trouble.push('rate_limited'); }, lost, false],
    ]) {
      resetWorld(); rivals.clear();
      save.data.beaten = { 1: true, 2: true, 3: true, 4: true, 5: true };
      device.set('ghost', true); storeBest();
      await change();
      const pretend = hub._sdk, f = trial(), asked = [];
      const { rpc, submitScore } = pretend;
      pretend.rpc = (id, body) => { asked.push([id, body]); return rpc(id, body); };
      pretend.submitScore = (...a) => { asked.push(['score', a[1]]); return submitScore(...a); };
      const { result } = await play(f);
      const { submitted, trials, ...same } = result, { submitted: wasSubmitted, trials: wasTrials, ...before } = none.result;
      expect(same, name).toEqual(before);
      expect(submitted, name).toEqual(wasSubmitted);
      expect({ ...trials[4], pid: 0 }, name).toEqual({ ...wasTrials[4], pid: 0 });
      const stored = localStorage.getItem(KEY);
      expect(stored, name).toBe(none.stored);
      expect(asked.filter(([id]) => id === 'ghosts.put'), name).toEqual(sends ? [['ghosts.put', { track: '4', course: courseNumber('4'), text: stored }]] : []);
      expect(asked[0], name).toEqual(['score', none.kept]);
      expect(f.s.race, name).toEqual(race);
      f.s.dispose();
    }
    expect(console.warn.mock.calls.filter(([m]) => String(m).includes('[ghost'))).toEqual([]);
  });

  it('sends no ghost for a run that posted no score', async () => {
    await visit(); const send = vi.spyOn(ghostRaces, 'send'), f = trial();
    step(f, 26); hub.submitScore.mockClear();
    vi.spyOn(hub, 'playerId').mockReturnValueOnce(null); f.s._finishTrial();
    expect([hub.submitScore.mock.calls, send.mock.calls]).toEqual([[], []]);
    hub.playerId.mockRestore(); send.mockRestore();
  });

  it('never sends a God Mode run, nor one played on in God Mode for a moment', async () => {
    for (const moment of [true, false]) {
      const pretend = await visit(), f = trial();
      step(f, 1);
      save.data.godMode = true; step(f, 0.1); if (moment) save.data.godMode = false;
      await play(f);
      save.data.godMode = false;
      expect(f.game.trialDone).toHaveBeenCalledOnce();
      expect(pretend.calls.filter((id) => id !== 'ghosts.get')).toEqual([]);
      expect(f.s.race).toBe(null);
      f.s.dispose();
    }
  });
});
