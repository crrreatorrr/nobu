// This browser's progress into a hub account, once and only after a yes (progressImport in src/core/save.js).
import { describe, expect, it } from 'vitest';
import { mergeProgress, normalizeProgress, progressImport, progressModel } from '../src/core/save.js';
import { TRIAL_FLOOR_MS, LOCAL_TRIAL_LEVELS, trialLayout, trialVariant } from '../src/config/trials.js';
import { LEVEL_DOGS, LEVEL_IDS } from '../src/levels/metadata.js';
import { KENNEL_MILESTONES } from '../src/game/progress.js';
import { TUTORIALS } from '../src/story/script.js';
import { encodeSave } from '../vendor/hub-sdk/dist/save.js';

const PLAYER = 'player-1';
const DOGS = Object.entries(LEVEL_DOGS).flatMap(([id, dogs]) => Object.keys(dogs).map((dog) => `${id}:${dog}`));

function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const chance = (p) => next() < p;
  const int = (max) => Math.floor(next() * max);
  return { chance, int, some: (ids, p) => Object.fromEntries(ids.filter(() => chance(p)).map((id) => [id, true])) };
}

/** A save nobody picked by hand. Few different values, so ties between two saves are common. */
function anySave(r, pids) {
  const p = r.int(4) / 3;
  const rows = (make) => Object.fromEntries(LEVEL_IDS.filter(() => r.chance(p)).map((id) => [id, make()]));
  const trials = (layoutOf) => Object.fromEntries(LOCAL_TRIAL_LEVELS.filter(() => r.chance(p)).map((level) => {
    const layout = layoutOf(level), ms = TRIAL_FLOOR_MS[trialVariant(level, layout)] + 1000 * r.int(4);
    // With God Mode the best time without it can only be a slower one: the same time would have replaced it.
    return [level, { ms, layout, at: 1 + r.int(3), deaths: r.int(2), freezeMs: 500 * r.int(2), pid: pids[r.int(pids.length)],
      godUsed: r.chance(0.3), bestEligibleMs: r.chance(0.3) ? ms + 1000 * (1 + r.int(3)) : undefined }];
  }));
  return normalizeProgress({
    v: 3, playthrough: r.int(4), unlocked: 1 + r.int(3),
    open: r.some([...LEVEL_IDS, 'kennel', 'g1', 'g2', 'g3'], p), beaten: r.some(LEVEL_IDS, p), bones: r.some(LEVEL_IDS, p),
    perfect: r.some(LEVEL_IDS, p), chainBadges: r.some(LEVEL_IDS, p), bestDogs: rows(() => r.int(5)), bestChain: rows(() => r.int(9)),
    boneBoard: rows(() => ({ golden: r.chance(p), goodBoy: r.chance(p), hidden: r.chance(p), snack: r.int(4) })),
    dogsFreed: { ...r.some(DOGS, p), ...(r.chance(0.2) ? r.some(Array.from({ length: 30 }, (_, i) => `cave:new-${i}`), 0.4) : {}) },
    remix: rows(() => ({ golden: r.chance(p) })), bonus: rows(() => ({ found: r.chance(p), beaten: r.chance(p), best: r.int(50) })),
    colorBones: r.some(['red', 'blue', 'green', 'yellow', 'purple'], p),
    kennel: { seen: r.int(7), goldenSeen: r.chance(p), seenMilestones: r.some(KENNEL_MILESTONES.map((m) => m.id), p) },
    secretSeen: r.chance(p), seenIntro: r.chance(p), finished: r.chance(p), seenCh2: r.chance(p), seenFinale: r.chance(p), heardVoice: r.chance(p),
    tutorials: r.some(Object.keys(TUTORIALS), p),
    trials: trials(trialLayout), trialsClassic: trials(() => 1),
    bossMedals: Object.fromEntries(['bird', 'cat', 'cone', 'titan', 'queen'].filter(() => r.chance(p))
      .map((k) => [k, { clear: r.chance(p), noHit: r.chance(p), speed: r.chance(p), bestMs: r.chance(p) ? 60_000 + r.int(9) : null }])),
    rush: { clear: r.chance(p), noHit: r.chance(p), bestMs: r.chance(p) ? 90_000 + r.int(9) : null },
    gauntlets: Object.fromEntries(['g1', 'g2', 'g3'].filter(() => r.chance(p)).map((g) => [g, { found: r.chance(p), clear: r.chance(p),
      allBoxes: r.chance(p), flawless: r.chance(p), firstPaid: r.chance(p), bestMs: r.chance(p) ? 40_000 + r.int(9) : null }])),
    // What a browser holds beside its progress. Nothing here may ever show up in an account.
    tickets: 900, lives: 50, lifeLine: 700, loadout: { slots: { head: 'nobu_wizard_hat' } }, lastMiss: { 1: { pit: 3 } }, musicVol: 0.5,
  });
}

const TRIAL_SETS = ['trials', 'trialsClassic'];
/** Every part of `before` that `after` has less of, by its path. Trial rows are checked on their own. */
function lost(before, after, path = '') {
  if (before === null || before === undefined || before === false) return [];
  if (typeof before === 'object') {
    return Object.keys(before).filter((k) => !(path === '' && TRIAL_SETS.includes(k)))
      .flatMap((k) => lost(before[k], after?.[k], path ? `${path}.${k}` : k));
  }
  if (path.endsWith('bestMs')) return Number.isInteger(after) && after <= before ? [] : [path];
  if (typeof before === 'number') return after >= before ? [] : [path];
  return after === before ? [] : [path];
}

const pairs = Array.from({ length: 1500 }, (_, seed) => {
  const r = random(seed + 1);
  return { seed, device: anySave(r, [null, PLAYER, 'player-2']), account: anySave(r, [null, PLAYER]) };
});
const added = pairs.map((pair) => ({ ...pair, next: progressImport.from(pair.device, pair.account) })).filter((pair) => pair.next);

describe('any browser into any account', () => {
  it('covers what matters: a browser with more New Games, ties, and saves that add nothing', () => {
    expect(added.length).toBeGreaterThan(1000);
    expect(added.length).toBeLessThan(pairs.length);
    expect(added.filter(({ device, account }) => device.playthrough > account.playthrough).length).toBeGreaterThan(300);
    expect(added.filter(({ device, account }) => Object.keys(account.trials).some((id) => device.trials[id]?.ms === account.trials[id].ms)).length).toBeGreaterThan(200);
  });

  it('everything the account had is still there', () => {
    for (const { seed, account, next } of added) {
      expect(lost(account, next), `save ${seed}`).toEqual([]);
      expect(next.playthrough, `save ${seed}`).toBe(account.playthrough);
      for (const set of TRIAL_SETS) {
        for (const [id, own] of Object.entries(account[set])) {
          const row = next[set][id];
          expect(row.ms, `save ${seed}`).toBeLessThanOrEqual(own.ms);
          if (own.bestEligibleMs !== null) expect(row.bestEligibleMs, `save ${seed}`).toBeLessThanOrEqual(own.bestEligibleMs);
          // The same time stays the account's own record, with the player it was posted for.
          if (row.ms === own.ms && !(own.godUsed && !row.godUsed)) {
            expect({ ...row, bestEligibleMs: null, medal: null }, `save ${seed}`).toEqual({ ...own, bestEligibleMs: null, medal: null });
          }
        }
      }
    }
  });

  it('everything a browser may give arrives', () => {
    for (const { seed, device, next } of added) {
      const { playthrough, gauntlets, dogsFreed, ...rest } = device; // eslint-disable-line no-unused-vars
      expect(lost(rest, next), `save ${seed}`).toEqual([]);
      for (const [id, { firstPaid, ...row }] of Object.entries(gauntlets)) expect(lost(row, next.gauntlets[id]), `save ${seed}`).toEqual([]); // eslint-disable-line no-unused-vars
      for (const id of Object.keys(dogsFreed).filter((dog) => DOGS.includes(dog))) expect(next.dogsFreed[id], `save ${seed}`).toBe(true);
      for (const set of TRIAL_SETS) for (const [id, row] of Object.entries(device[set])) expect(next[set][id].ms, `save ${seed}`).toBeLessThanOrEqual(row.ms);
    }
  });

  it('nothing that is worth something comes along', () => {
    for (const { seed, account, next } of added) {
      for (const [id, row] of Object.entries(next.gauntlets)) expect(row.firstPaid, `save ${seed}`).toBe(account.gauntlets[id]?.firstPaid === true);
      // A time that could be posted carries a player: only the account's own rows do.
      for (const set of TRIAL_SETS) {
        for (const [id, row] of Object.entries(next[set])) {
          if (row.pid === null) continue;
          expect([row.pid, row.ms, row.at], `save ${seed}`).toEqual([account[set][id]?.pid, account[set][id]?.ms, account[set][id]?.at]);
        }
      }
      expect(Object.keys(next).sort(), `save ${seed}`).toEqual(Object.keys(account).sort());
    }
  });

  it('a second time adds nothing, also after the account has moved through its own merge', () => {
    for (const { seed, device, account, next } of added) {
      expect(progressImport.from(device, next), `save ${seed}`).toBeNull();
      const stored = normalizeProgress(progressModel.toCloud(mergeProgress(account, normalizeProgress(next))));
      expect(progressImport.from(device, stored), `save ${seed}`).toBeNull();
      expect(lost(next, stored), `save ${seed}`).toEqual([]);
    }
  });

  it('neither copy is changed', () => {
    for (const { seed, device, account } of pairs.slice(0, 200)) {
      const before = JSON.stringify([device, account]);
      progressImport.from(device, account);
      expect(JSON.stringify([device, account]), `save ${seed}`).toBe(before);
    }
  });
});

describe('what an import is for', () => {
  const play = (extra) => normalizeProgress({ v: 3, ...extra });

  it('a browser where New Game was pressed twice does not wipe the levels beaten on the account', () => {
    const account = play({ playthrough: 0, beaten: { 1: true, 2: true, 3: true }, bestDogs: { 1: 4 } });
    const next = progressImport.from(play({ playthrough: 2, beaten: { 4: true } }), account);
    expect(next.beaten).toEqual({ 1: true, 2: true, 3: true, 4: true });
    expect(next).toMatchObject({ playthrough: 0, bestDogs: { 1: 4 } });
  });

  it('an account where New Game was pressed twice still gets the levels of this browser', () => {
    const next = progressImport.from(play({ beaten: { 1: true } }), play({ playthrough: 2, beaten: { 4: true } }));
    expect(next).toMatchObject({ playthrough: 2, beaten: { 1: true, 4: true } });
  });

  it('a browser that only saw the opening is nothing to ask about', () => {
    expect(progressImport.from(play({ seenIntro: true, tutorials: { glide: true }, kennel: { seen: 1 } }), play({}))).toBeNull();
    // With something to add, those marks go along.
    expect(progressImport.from(play({ seenIntro: true, beaten: { 1: true } }), play({}))).toMatchObject({ seenIntro: true, beaten: { 1: true } });
  });

  it('the account keeps the dogs of a newer game that only it knows', () => {
    const future = (name, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`cave:${name}-${i}`, true]));
    const account = play({ dogsFreed: future('zed', 14) });
    const next = progressImport.from(play({ dogsFreed: { ...future('abe', 14), '1:shiba-a': true } }), account);
    expect(Object.keys(next.dogsFreed)).toEqual(expect.arrayContaining(Object.keys(account.dogsFreed)));
  });

  it('the fullest browser and the fullest account fit into one cloud save', () => {
    const full = (pid, name) => {
      const all = (ids) => Object.fromEntries(ids.map((id) => [id, true]));
      const big = Number.MAX_SAFE_INTEGER;
      const record = (level, layout) => ({ ms: 1_799_999, layout, at: big, deaths: big, freezeMs: big, pid, bestEligibleMs: 1_799_999 });
      return play({ playthrough: big, unlocked: 3, open: all([...LEVEL_IDS, 'kennel', 'g1', 'g2', 'g3']), beaten: all(LEVEL_IDS), bones: all(LEVEL_IDS),
        perfect: all(LEVEL_IDS), chainBadges: all(LEVEL_IDS), bestDogs: Object.fromEntries(LEVEL_IDS.map((id) => [id, big])),
        bestChain: Object.fromEntries(LEVEL_IDS.map((id) => [id, big])), remix: Object.fromEntries(LEVEL_IDS.map((id) => [id, { golden: true }])),
        boneBoard: Object.fromEntries(LEVEL_IDS.map((id) => [id, { golden: true, goodBoy: true, hidden: true, snack: 3 }])),
        bonus: Object.fromEntries(LEVEL_IDS.map((id) => [id, { found: true, beaten: true, best: big }])),
        dogsFreed: { ...all(DOGS), ...all(Array.from({ length: 16 }, (_, i) => `cave:${name.repeat(16)}-${i}`)) },
        kennel: { seen: 6, goldenSeen: true, seenMilestones: all(KENNEL_MILESTONES.map((m) => m.id)) }, tutorials: all(Object.keys(TUTORIALS)),
        trials: Object.fromEntries(LOCAL_TRIAL_LEVELS.map((l) => [l, record(l, trialLayout(l))])),
        trialsClassic: Object.fromEntries(LOCAL_TRIAL_LEVELS.map((l) => [l, record(l, 1)])),
        gauntlets: Object.fromEntries(['g1', 'g2', 'g3'].map((g) => [g, { found: true, clear: true, allBoxes: true, flawless: true, firstPaid: true, bestMs: big }])) });
    };
    const account = full('x'.repeat(64), 'z');
    account.beaten = {};
    const next = progressImport.from(full('y'.repeat(64), 'a'), account);
    // encodeSave throws above 16,384 bytes; the SDK then does not ask at all.
    expect(new TextEncoder().encode(encodeSave(progressModel.toCloud(next))).length).toBeLessThan(10 * 1024);
  });
});

describe('what the question says is on this device', () => {
  const words = (extra) => progressImport.summary(normalizeProgress({ v: 3, ...extra }));
  it('counts levels, dogs, Golden Bones and trial times, and leaves out what is not there', () => {
    expect(words({})).toEqual([]);
    expect(words({ beaten: { 1: true }, dogsFreed: { '1:shiba-a': true } })).toEqual(['1 level', '1 dog']);
    const ms = TRIAL_FLOOR_MS[trialVariant(1, trialLayout(1))] + 5000;
    expect(words({ beaten: { 1: true, 2: true, ride: true }, bones: { 1: true, 2: true }, trials: { 1: { ms, layout: trialLayout(1) } },
      dogsFreed: Object.fromEntries(DOGS.slice(0, 12).map((id) => [id, true])) }))
      .toEqual(['3 levels', '12 dogs', '2 Golden Bones', '1 trial time']);
  });
});
