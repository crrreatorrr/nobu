// The time trial ghost's recording, its storage format and its playback, without a level around them.
// tests/trial-ghost-session.test.js runs it inside real trials.
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { CATCH_UP, FLAG, GhostPlayback, GhostRecorder, rivals, runTimeAt, TrialGhost } from '../src/game/ghost.js';
import { decodeGhost, encodeGhost, GhostStore, GHOST_MAX_SECS, GHOST_PREFIX, GHOST_STEP } from '../src/game/ghostStore.js';
import { device } from '../src/core/device.js';
import { save } from '../src/core/save.js';
import { courseNumber } from '../src/config/trialLayouts.js';
import { TRIAL_CEIL_MS, TRIAL_FLOOR_MS } from '../src/config/trials.js';

const DT = 1 / 60;
const nobu = () => ({ pos: new THREE.Vector3(), facing: 0, mode: 'normal', flopPhase: null, body: { grounded: true },
  jumpT: 1, landT: 1, barkT: 1, flipT: -1, biteT: -1, skidT: 0 });

/** Records `secs` of clock with `at(p, t)` moving Nobu; `holds` is [[clock, seconds], ...]. */
function record({ secs = 30, variant = '4', holds = [], at = (p, t) => p.pos.set(Math.sin(t) * 5, Math.abs(Math.sin(t * 3)), -8 * t) } = {}) {
  const p = nobu(), left = holds.map((h) => [...h]);
  at(p, 0);
  const rec = new GhostRecorder(variant, p);
  let clock = 0, t = 0;
  while (clock < secs - 1e-9) {
    if (left.length && clock >= left[0][0] - 1e-9 && left[0][1] > 1e-9) left[0][1] -= DT;
    else { if (left.length && clock >= left[0][0] - 1e-9) left.shift(); clock += DT; }
    t += DT;
    at(p, t);
    rec.step(DT, clock, p);
  }
  return { run: rec.finish(Math.round(clock * 1000), p), rec, p };
}
const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
const key = GHOST_PREFIX + '4';
const text = encodeGhost(record({ holds: [[5, 2]] }).run);
const change = (fields) => JSON.stringify({ ...JSON.parse(text), ...fields });
const DAMAGED = [
  ['nothing', null], ['empty text', ''], ['not JSON', '{'], ['null', 'null'], ['a list', '[]'], ['a number', '7'],
  ['another version', change({ v: 2 })], ['another variant', change({ variant: '5' })],
  ['text cut short', text.slice(0, -40)], ['samples cut short', change({ d: JSON.parse(text).d.slice(0, -400) })],
  ['samples that are not base64', change({ d: '%%%' })], ['no samples', change({ d: undefined })],
  ['a wrong sample count', change({ n: 12 })], ['a huge sample count', change({ n: 1e9 })], ['a fractional count', change({ n: 10.5 })],
  ['oversized text', change({ pad: 'x'.repeat(100_000) })],
  ['a NaN origin', change({ o: [NaN, 0, 0] })], ['a huge origin', change({ o: [1e12, 0, 0] })], ['a short origin', change({ o: [0] })],
  ['a huge scale', change({ q: 1e6 })], ['a zero scale', change({ q: 0 })], ['a text scale', change({ q: '0.01' })],
  ['a time under the floor', change({ ms: TRIAL_FLOOR_MS[4] - 1 })], ['a time over the ceiling', change({ ms: TRIAL_CEIL_MS + 1 })],
  ['a time that is not a number', change({ ms: 'fast' })], ['a time its samples do not cover', change({ ms: 60000 })],
  ['holds that are not a list', change({ holds: 7 })], ['a broken hold', change({ holds: [[5000]] })],
  ['a hold after the finish', change({ holds: [[99000, 2000]] })], ['too many holds', change({ holds: Array(500).fill([0, 0]) })],
  ['cuts that are not a list', change({ cuts: undefined })], ['a broken cut', change({ cuts: [[5000, 1, 2]] })],
  ['a cut to nowhere', change({ cuts: [[5000, 0, 0, 0, 0, null, 0]] })], ['a cut after the finish', change({ cuts: [[99000, 0, 0, 0, 0, 0, 0]] })],
  ['cuts out of order', change({ cuts: [[5000, 0, 0, 0, 0, 0, 0], [4000, 0, 0, 0, 0, 0, 0]] })], ['too many cuts', change({ cuts: Array(500).fill([0, 0, 0, 0, 0, 0, 0]) })],
];

beforeEach(() => { localStorage.clear(); rivals.clear(); device.set('ghost', true); });

describe('format', () => {
  it('reads back what was recorded to about a centimetre', () => {
    const { run } = record({ holds: [[5, 2], [12, 3]] });
    const back = decodeGhost(encodeGhost(run), '4');
    expect(back).toMatchObject({ variant: '4', ms: 30000, n: run.n });
    expect(back.holdAt).toEqual([5, 12]);
    expect(back.holdSecs[0]).toBeCloseTo(2, 1);
    let worst = 0;
    for (let i = 0; i < run.n * 3; i++) worst = Math.max(worst, Math.abs(back.pos[i] - run.pos[i]));
    expect(worst).toBeLessThan(0.0101);
    expect([...back.pose]).toEqual([...run.pose.subarray(0, run.n)]);
    expect([...back.events]).toEqual([...run.events.subarray(0, run.n)]);
  });

  it('keeps a level longer than 655 m in one piece', () => {
    const { run } = record({ secs: 100, at: (p, t) => p.pos.set(0, 0, 15 * t) });
    const back = decodeGhost(encodeGhost(run), '4');
    expect(back.pos[(run.n - 1) * 3 + 2]).toBeCloseTo(1500, 0);
  });

  it('takes under 20 KB for a two minute run with Freeze Packs', () => {
    const { run } = record({ secs: 120, holds: Array.from({ length: 10 }, (_, i) => [10 * i + 5, 2]) });
    expect(run.n).toBeGreaterThan(1390);
    expect(encodeGhost(run).length).toBeLessThan(20_000);
  });

  it('refuses a recording with a broken position', () => {
    const { run } = record();
    run.pos[30] = NaN;
    expect(encodeGhost(run)).toBe(null);
  });

  it.each(DAMAGED)('ignores %s, and the next good run may replace it', (_name, damaged) => {
    expect(decodeGhost(damaged, '4')).toBe(null);
    if (damaged !== null) localStorage.setItem(key, damaged);
    const store = new GhostStore();
    expect(store.load('4')).toBe(null);
    expect(store.save(record({ secs: 40 }).run)).toBe(true);
    expect(store.load('4').ms).toBe(40000);
  });
  it('reads the undamaged text those cases start from', () => expect(decodeGhost(text, '4')).toBeTruthy());
});

describe('the run that is kept', () => {
  it('is the fastest: a slower or an equal one changes nothing', () => {
    const store = new GhostStore();
    expect(store.save(record({ secs: 30 }).run)).toBe(true);
    const first = localStorage.getItem(key);
    expect(store.save(record({ secs: 31 }).run)).toBe(false);
    expect(store.save(record({ secs: 30, at: (p, t) => p.pos.set(t, 0, 0) }).run)).toBe(false);
    expect(localStorage.getItem(key)).toBe(first);
    expect(store.save(record({ secs: 29 }).run)).toBe(true);
    expect(new GhostStore().load('4').ms).toBe(29000);
  });

  it('has its own place per variant and outlives a new game', () => {
    const store = new GhostStore();
    store.save(record({ secs: 30, variant: '4' }).run);
    store.save(record({ secs: 28, variant: '1v2' }).run);
    save.reset();
    expect(store.load('4').ms).toBe(30000);
    expect(store.load('1v2').ms).toBe(28000);
  });

  it('stays in memory when storage is full, and the old stored one stays whole', () => {
    new GhostStore().save(record({ secs: 30 }).run);
    const old = localStorage.getItem(key);
    const full = { getItem: (k) => localStorage.getItem(k), setItem() { throw new DOMException('full', 'QuotaExceededError'); } };
    const store = new GhostStore(() => full);
    expect(store.save(record({ secs: 28 }).run)).toBe(true);
    expect(store.load('4').ms).toBe(28000);
    expect(store.save(record({ secs: 29 }).run)).toBe(false);
    expect(localStorage.getItem(key)).toBe(old);
    expect(new GhostStore().load('4').ms).toBe(30000);
  });

  it.each([
    ['methods that throw', () => blocked],
    ['a getter that throws', () => { throw new Error('SecurityError'); }],
    ['no storage at all', () => undefined],
  ])('works for this visit with %s', (_name, storage) => {
    const store = new GhostStore(storage);
    expect(store.load('4')).toBe(null);
    expect(store.save(record({ secs: 30 }).run)).toBe(true);
    expect(store.load('4').ms).toBe(30000);
  });
});

describe('recording', () => {
  it('drops a run that is too long, and one whose clock was not the one it saw', () => {
    const long = record({ secs: GHOST_MAX_SECS + 1 });
    expect(long.run).toBe(null);
    expect(long.rec.pos.length).toBeLessThanOrEqual((GHOST_MAX_SECS / GHOST_STEP + 1) * 3);
    const { rec, p } = record({ secs: 30 });
    expect(rec.finish(25000, p)).toBe(null);
  });

  it('marks a death as a cut even when the checkpoint is near, but not the fastest moves', () => {
    const p = nobu(), rec = new GhostRecorder('4', p);
    let clock = 0;
    const go = (n, vx, vy, life) => { for (let i = 0; i < n; i++) { p.pos.x += vx * DT; p.pos.y += vy * DT; rec.step(DT, clock += DT, p, life); } };
    go(60, 20, 0, 0);    // Dust Dash
    go(60, 12.5, -30, 0); // a belly flop, with a slide's speed on top
    const cuts = () => [...rec.pose.subarray(0, rec.n)].filter((b) => b & FLAG.cut).length;
    expect(cuts()).toBe(0);
    p.pos.x -= 1.5;      // back to a checkpoint a step away
    go(12, 8, 0, 1);
    expect(cuts()).toBe(1);
    p.pos.x += 20;       // a warp
    go(12, 8, 0, 1);
    expect(cuts()).toBe(2);
  });

  it('does not take the timers a respawn resets for a jump or a landing', () => {
    const p = nobu(), rec = new GhostRecorder('4', p);
    p.jumpT = p.landT = 9;
    rec.step(DT, DT, p, 0);
    p.jumpT = p.landT = 1; p.pos.x = 50;
    for (let i = 2; i < 20; i++) rec.step(DT, i * DT, p, 1);
    expect(Math.max(...rec.events.subarray(0, rec.n))).toBe(0);
  });
});

describe('playback', () => {
  const straight = (p, t) => p.pos.set(8 * t, 0, 0); // x is 8 m per second of running time
  const play = (run) => {
    const ghost = new GhostPlayback(run);
    let clock = 0, fastest = 0;
    return {
      ghost,
      run(secs, held = false) {
        for (let i = 0; i < Math.round(secs / DT); i++) { if (!held) clock += DT; fastest = Math.max(fastest, ghost.advance(DT, clock) / DT); }
        return ghost.pos.x / 8;
      },
      get fastest() { return fastest; },
    };
  };

  it('stands where the best run was at the same clock', () => {
    const { run } = record({ at: straight });
    const it = play(run);
    expect(it.run(10)).toBeCloseTo(10, 1);
    expect(it.run(7.37)).toBeCloseTo(17.37, 1);
    expect(it.ghost.st).toMatchObject({ mode: 'normal', grounded: true });
    expect(it.ghost.st.speed).toBeCloseTo(8, 1);
  });

  it('runs up to 4x to catch up on what was recorded while that clock was held', () => {
    const { run } = record({ at: straight, holds: [[10, 3]] });
    const it = play(run);
    expect(it.run(10)).toBeCloseTo(10, 1);
    expect(it.fastest).toBeCloseTo(1, 3);
    expect(it.run(0.5)).toBeCloseTo(12, 1); // on its way, not teleported to 13.5
    expect(it.fastest).toBeCloseTo(CATCH_UP, 3);
    expect(it.run(1.5)).toBeCloseTo(15, 1);
    expect(runTimeAt(run, 10)).toBe(10);
    expect(runTimeAt(run, 12)).toBeCloseTo(15, 1);
  });

  it('waits while the live clock is held, and goes on from there', () => {
    const { run } = record({ at: straight });
    const it = play(run);
    it.run(10);
    const x = it.ghost.pos.x;
    it.run(3, true);
    expect(it.ghost.pos.x).toBe(x);
    expect(it.run(2)).toBeCloseTo(12, 1);
    expect(it.fastest).toBeCloseTo(1, 3);
  });

  it('meets the same clock again when both runs were frozen', () => {
    const { run } = record({ at: straight, holds: [[10, 3]] });
    const it = play(run);
    it.run(11);
    expect(it.run(3, true)).toBeCloseTo(14, 1); // it finishes catching up, then waits
    expect(it.run(5)).toBeCloseTo(19, 1);
  });

  it('snaps back after a death instead of gliding over the level', () => {
    const p = nobu(), rec = new GhostRecorder('4', p);
    let clock = 0;
    const go = (secs, life) => { for (let i = 0; i < Math.round(secs / DT); i++) { p.pos.x += 8 * DT; rec.step(DT, clock += DT, p, life); } };
    go(10.03, 0);        // to x 80
    p.pos.x = 40;
    go(20, 1);
    const it = play(rec.finish(Math.round(clock * 1000), p));
    expect(it.run(9.95)).toBeGreaterThan(9.5); // still on the way to x 80
    const seen = [];
    for (let i = 0; i < 15; i++) seen.push(it.run(DT) * 8); // clock 9.95 to 10.2, over the death at 10.03
    expect(Math.max(...seen)).toBeGreaterThan(79);
    expect(seen.at(-1)).toBeLessThan(42);
    expect(seen.filter((x) => x > 42 && x < 79)).toEqual([]);
  });

  // The clock stands still while Nobu is dead, so a respawn lies between two frames of it: he is at the one place in
  // the first and at the other in the next. A respawn at every place within a sample step, at three frame rates.
  it.each([30, 60, 144])('is where he was in every frame around a respawn, at %i frames a second', (fps) => {
    let worst = 0, checked = 0;
    for (let phase = 0; phase < 12; phase++) {
      const dt = 1 / fps, p = nobu(), rec = new GhostRecorder('4', p), path = [];
      let clock = 0, life = 0;
      const go = (secs) => { for (const end = clock + secs; clock < end - 1e-9;) { p.pos.x += 8 * dt; rec.step(dt, clock += dt, p, life); path.push([clock, p.pos.x]); } };
      go(10 + phase / 100);
      p.pos.x -= 20.6; life++;              // back to the checkpoint
      go(0.15);
      p.pos.x += 30;                        // and soon through a warp
      go(20);
      const ghost = new GhostPlayback(decodeGhost(encodeGhost(rec.finish(Math.round(clock * 1000), p)), '4'));
      for (const [t, x] of path) {
        ghost.advance(dt, t);
        worst = Math.max(worst, Math.abs(ghost.pos.x - x)); checked++;
      }
    }
    expect(checked).toBeGreaterThan(10_000);
    expect(worst).toBeLessThan(0.3); // one frame of running at 30 frames a second
  });

  it('ends with the recording', () => {
    const { run } = record({ secs: 25, at: straight });
    const it = play(run);
    it.run(24.9);
    expect(it.ghost.done).toBe(false);
    it.run(0.2);
    expect(it.ghost.done).toBe(true);
  });

  it('shows the moves: a jump, a flip, a bite, a slide, a flop, a zipline and the raft', () => {
    const p = nobu(), rec = new GhostRecorder('4', p);
    let clock = 0;
    const step = (secs = 0.5) => { for (let i = 0; i < Math.round(secs / DT); i++) { p.jumpT += DT; p.landT += DT; rec.step(DT, clock += DT, p); } };
    const seen = [];
    const moves = [
      () => { p.jumpT = 0; p.body.grounded = false; }, () => { p.flipT = 0; }, () => { p.flipT = -1; p.biteT = 0; },
      () => { p.biteT = -1; p.body.grounded = true; p.landT = 0; p.mode = 'slide'; }, () => { p.mode = 'flop'; p.flopPhase = 'fall'; },
      () => { p.mode = 'normal'; p.flopPhase = null; p.hang = {}; p.body.grounded = false; }, () => { p.hang = null; p.ride = {}; p.body.grounded = true; },
    ];
    step(1);
    for (const move of moves) { move(); step(); }
    p.ride = null;
    step(24);
    const it = play(rec.finish(Math.round(clock * 1000), p));
    it.run(1);
    for (let i = 0; i < moves.length; i++) {
      it.run(0.2);
      const st = it.ghost.st;
      seen.push([st.mode, st.grounded, st.jumpT < 0.3, st.flipT >= 0, st.biteT >= 0, st.flopPhase, it.ghost.hang, st.ride]);
      it.run(0.3);
    }
    expect(seen).toEqual([
      ['normal', false, true, false, false, null, false, false],
      ['normal', false, false, true, false, null, false, false],
      ['normal', false, false, false, true, null, false, false],
      ['slide', true, false, false, false, null, false, false],
      ['flop', true, false, false, false, 'fall', false, false],
      ['normal', false, false, false, false, null, true, false],
      ['normal', true, false, false, false, null, false, true],
    ]);
  });
});

describe('a rival', () => {
  const course = courseNumber('4');
  const rival = (secs) => encodeGhost(record({ secs }).run);
  /** Level 4's trial without the level, with an own best of `best` s, 0 for none: `finish` ends it after `secs`. */
  function trial(best = 40) {
    if (best) localStorage.setItem(key, rival(best));
    const player = nobu(), session = { level: 4, trialT: 0, deaths: 0, godUsed: false, game: { player } };
    const ghost = new TrialGhost(session, new GhostStore());
    session._ghost = (method, value) => ghost[method](value);
    ghost.prepare();
    ghost.start();
    return { shown: ghost.play.run.ms, session, finish(secs) {
      while (session.trialT < secs - 1e-9) { session.trialT += DT; player.pos.z -= 8 * DT; ghost.tick(DT); }
      return ghost.finish(Math.round(session.trialT * 1000), session.godUsed);
    } };
  }
  const stored = () => localStorage.getItem(key);

  it('is shown instead of the own best and never changes it', () => {
    rivals.set('4', { text: rival(30), course });
    const slow = trial(), own = stored();
    expect(slow.shown).toBe(30000);
    expect(slow.finish(45).run.ms).toBe(45000); // handed out, though it is not the fastest
    expect(stored()).toBe(own);
    const { run } = trial().finish(35); // slower than the rival, faster than the own best
    expect(stored()).toBe(encodeGhost(run));
    expect(decodeGhost(stored(), '4').ms).toBe(35000);
  });

  it('is shown also when he is slower than the own best', () => {
    rivals.set('4', { text: rival(50), course });
    const slow = trial(), own = stored();
    expect(slow.shown).toBe(50000);
    expect(slow.finish(45).race).toEqual({ winner: 'player', byMs: 5000 });
    expect(stored()).toBe(own); // he was beaten, the own best was not
  });

  it('is shown also when there is no own best, and the run becomes the first one', () => {
    rivals.set('4', { text: rival(30), course });
    const first = trial(0);
    expect(stored()).toBe(null);
    expect(first.shown).toBe(30000);
    const { run, race } = first.finish(35);
    expect(race).toEqual({ winner: 'rival', byMs: 5000 });
    expect(run.ms).toBe(35000);
    expect(stored()).toBe(encodeGhost(run));
  });

  it.each([
    ...DAMAGED.map(([name, damaged]) => [name, { text: damaged, course }]),
    ['a run that is not text', { text: JSON.parse(text), course }], ['no run', { course }], ['no rival', null], ['only a text', text],
    ['another course', { text, course: course + 1 }], ['no course', { text }], ['a course that is text', { text, course: String(course) }],
  ])('gives way to the own best with %s', (_name, bad) => {
    rivals.set('4', bad);
    const it = trial();
    expect(it.shown).toBe(40000);
    expect(it.finish(30)).toMatchObject({ run: { ms: 30000 }, race: null });
  });

  it('counts only for its own trial', () => {
    rivals.set('5', { text, course });
    expect(trial().shown).toBe(40000);
  });

  it.each([[28, 'player', 2000], [30, null, 0], [33, 'rival', 3000], [GHOST_MAX_SECS + 1, 'rival', 271000]])(
    'says who won after %i s against 30 s', (secs, winner, byMs) => {
      rivals.set('4', { text: rival(30), course });
      const { run, race } = trial().finish(secs);
      expect(race).toEqual({ winner, byMs });
      expect(run === null).toBe(secs > GHOST_MAX_SECS); // too long to keep or to send
    });

  it('has no result while the ghost is switched off', () => {
    rivals.set('4', { text: rival(30), course });
    device.set('ghost', false);
    expect(trial().finish(28)).toMatchObject({ run: { ms: 28000 }, race: null });
  });

  it('gets nothing from a God Mode run', () => {
    rivals.set('4', { text: rival(30), course });
    const god = trial(), own = stored();
    god.session.godUsed = true;
    expect(god.finish(28)).toBe(null);
    expect(stored()).toBe(own);
  });
});
