// Items from the hub's other games must not change how the game plays. Whole runs in the real levels, with
// the real player, camera, effects and bosses, are played twice by the same script: with nothing worn, and
// with everything worn. Every tick must be the same: where everybody is, the random numbers drawn, the
// clock, the deaths, and at the end the time, the medal, the ghost and the save.
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/art/assets.js', () => ({ Assets: { glb: null, has: () => false, model: () => null, animate: () => null, aspect: () => 1,
  tex: () => new THREE.Texture({ width: 16, height: 16 }), tiled: () => new THREE.Texture({ width: 16, height: 16 }), url: () => '' } }));
vi.mock('../src/audio/audio.js', () => ({ audio: new Proxy({ musicTime: () => null }, { get: (o, k) => o[k] ?? (() => {}) }) }));
import { GHOST_PREFIX } from '../src/game/ghostStore.js';
import { hub } from '../src/hub/hubBridge.js';
import { sharedItems } from '../src/hub/sharedItems.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { ItemsHub, enterHub } from './itemsHub.js';
import { closeLevels, freshStart, openLevels, realLevel, tick } from './realLevel.js';

const noop = () => {};
beforeEach(openLevels);
afterEach(closeLevels);

const NOTHING = () => new ItemsHub({ row: {} });
const STRIPES = () => new ItemsHub({ row: { raft: 'racer_racing_stripes', trail: 'hpos_speed_trail' }, plaza: { title: 'fighter_duelist_title', trail: 'hpos_speed_trail' } });
const ANCHOR = () => new ItemsHub({ row: { raft: 'marina_anchor', trail: 'hpos_speed_trail' }, plaza: { title: 'fighter_duelist_title', trail: 'hpos_speed_trail' } });

/** What a tick came to, to the last bit: positions, speeds, clocks and how far the random numbers are. */
function tickOf(s, draws) {
  const p = s.game.player, out = [draws(), ...p.pos.toArray(), ...p.vel.toArray(), p.dead ? 1 : 0, p.ride?.speedK ?? -1, s.deaths, s.mask, s.trialT ?? 0, s.bossClock ?? 0,
    ...s.game.camera.cam.position.toArray(), s.game.camera.cam.fov, save.data.lives, save.data.tickets, s.boss?.hp ?? -1, s.stage.entities.length];
  let sum = 0;
  s.stage.entities.forEach((e, i) => { sum += (i % 97 + 1) * (e.pos.x + 3 * e.pos.y + 7 * e.pos.z) + (e.dead ? 1 : 0) + (e.broken ? 1 : 0); });
  out.push(sum);
  return out;
}

/** The run with nothing worn. The first of its kind also fills caches (shared pictures and shapes), so it is played twice. */
async function plain(plan) {
  await run(NOTHING(), plan);
  return run(NOTHING(), plan);
}

/** One run. `start` readies it, `script(i, s)` plays tick i, `finish` ends it. */
async function run(items, { level, modes = {}, ticks, start = noop, script, finish = noop }) {
  const drawn = freshStart();
  enterHub(items);
  // The list is slow: it comes in the middle of the run.
  let answer; items.gate = new Promise((r) => { answer = r; });
  sharedItems.load();
  const s = realLevel(level, modes), { game } = s;
  await start(s);
  const trace = [], seen = { trail: 0, stripes: 0, anchor: 0, raft: 0 };
  for (let i = 0; i < ticks; i++) {
    if (i === Math.floor(ticks / 2)) answer();
    script(i, s);
    await tick(s);
    trace.push(tickOf(s, drawn));
    if (game.player.speedTrail?.mesh.visible) seen.trail++;
    if (game.player.ride?.meshKind === 'raft') {
      seen.raft++;
      const at = game.player.ride.mesh.userData;
      if (at.stripes?.visible) seen.stripes++;
      if (at.anchor?.visible) seen.anchor++;
    }
  }
  input.state = { x: 0, y: 0 };
  await finish(s);
  await vi.advanceTimersByTimeAsync(50);
  Math.random.mockRestore();
  const out = { trace, seen, end: { deaths: s.deaths, atGate: s.deathsAtGate, god: s.godUsed, time: s.trialT, freezeMs: s.freezeMs, done: game.trialDone.mock.calls.map(([, ...rest]) => rest),
    submitted: structuredClone(hub.submitScore.mock.calls), save: structuredClone(save.data), ghosts: Object.entries({ ...localStorage }).filter(([key]) => key.startsWith(GHOST_PREFIX)) }, state: sharedItems.state };
  s.dispose();
  return out;
}

/** The first tick that differs, with both sides of it, or null. */
function difference(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (!a[i]?.every((v, k) => Object.is(v, b[i]?.[k]))) return { tick: i, a: a[i], b: b[i] };
  return null;
}
function sameRun(bare, worn) {
  expect(worn.state).toBe('ready'); // and the list did come
  expect(difference(bare.trace, worn.trace)).toBeNull();
  expect(worn.end).toEqual(bare.end);
}
const press = (i, table) => { for (const [every, at, name] of table) if (i % every === at) input._pressed.add(name); };
const BUTTONS = [[75, 20, 'jump'], [75, 38, 'jump'], [130, 60, 'slide'], [70, 40, 'bite']];

it('a trial with every item worn gives the same time, deaths and ghost as with none', async () => {
  // Level 6: its first raft, a fall into the river, and the raft with the waterfalls. Longer than the trial floor (30 s).
  const plan = { level: 6, modes: { trial: true }, ticks: 2500,
    script(i, s) {
      const p = s.game.player, track = s.stage.track;
      input.state = { x: Math.sin(i / 40) * 0.6, y: 1 };
      press(i, BUTTONS);
      if (i === 200) p.spawnAt(track.toWorld(24, 0, 0.1), track.yaw(24));
      if (i === 900 && !p.dead) p.die('fall');
      if (i === 1300) p.spawnAt(track.toWorld(306, 0, -0.9), track.yaw(306));
    },
    finish: (s) => s.reachBossGate() };
  const bare = await plain(plan);
  expect(bare.seen).toMatchObject({ trail: 0, stripes: 0, anchor: 0 });
  expect(bare.seen.raft).toBeGreaterThan(200); // or the comparison would prove nothing
  expect(bare.end.deaths).toBeGreaterThan(0);
  expect(bare.end.time).toBeGreaterThan(30);
  expect(bare.end.ghosts).toHaveLength(1);
  expect(bare.end.done).toHaveLength(1);

  const stripes = await run(STRIPES(), plan);
  expect(stripes.seen.trail).toBeGreaterThan(800);
  expect(stripes.seen.stripes).toBe(bare.seen.raft);
  sameRun(bare, stripes);

  const anchor = await run(ANCHOR(), plan);
  expect(anchor.seen).toMatchObject({ trail: stripes.seen.trail, stripes: 0, anchor: 0 }); // off, so not on the raft either
  sameRun(bare, anchor);
}, 120000);

it('a fall over a waterfall ends a trial raft ride the same with the Anchor', async () => {
  const plan = { level: 6, modes: { trial: true }, ticks: 420,
    script(i, s) {
      const p = s.game.player, track = s.stage.track;
      input.state = { x: 0, y: 1 };
      if (i === 0) p.spawnAt(track.toWorld(306, 0, -0.9), track.yaw(306));
      if (p.ride?.raftSpan && p.body.s > 322 && s.deaths === 0) p.ride.speedK = 0.3; // too slow to clear it
    } };
  const bare = await plain(plan), anchor = await run(ANCHOR(), plan);
  expect(bare.end.deaths).toBeGreaterThan(0);
  sameRun(bare, anchor);
}, 120000);

it('a story level plays the same with the looks', async () => {
  const plan = { level: 1, ticks: 1200, script(i) { input.state = { x: Math.sin(i / 50) * 0.7, y: 1 }; press(i, BUTTONS); } };
  const bare = await plain(plan), worn = await run(STRIPES(), plan);
  expect(worn.seen.trail).toBeGreaterThan(300);
  sameRun(bare, worn);
}, 120000);

it.each([1, 2, 3, 4, 5])('the boss of level %i fights the same with every item worn', async (level) => {
  const plan = { level, ticks: 1000,
    async start(s) {
      if (s.def.Boss.prototype.intro) vi.spyOn(s.def.Boss.prototype, 'intro').mockResolvedValue(undefined);
      const ready = s.startBoss();
      await vi.advanceTimersByTimeAsync(3000);
      await ready;
      expect(s.phase).toBe('boss');
    },
    script(i) { input.state = { x: Math.cos(i / 45), y: Math.sin(i / 45) }; press(i, BUTTONS); } };
  const bare = await plain(plan);
  expect(new Set(bare.trace.map((t) => t[0])).size).toBeGreaterThan(20); // the fight does draw random numbers
  const worn = await run(level % 2 ? ANCHOR() : STRIPES(), plan);
  expect(worn.seen.trail).toBeGreaterThan(200);
  sameRun(bare, worn);
}, 120000);
