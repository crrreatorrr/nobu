import { createChain } from '../src/game/rewards.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session } from '../src/game/session.js';
import { hub } from '../src/hub/hubBridge.js';
import { HUB_STORAGE_KEY_V1, readHubStore, readyHub, resetHub, resetWorld } from './helpers.js';
import { hubError, sdk } from './sdkState.js';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

beforeEach(async () => {
  resetWorld();
  await readyHub();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function bossSession(attempt, bossKey) {
  const session = Object.create(Session.prototype);
  session.chain = createChain();
  session.attemptId = attempt.id;
  session.attemptDurable = true;
  session.def = { bossKey };
  session.level = { bird: 1, cat: 2, cone: 3, titan: 4, queen: 5 }[bossKey]; // the win is settled at the defeat (B-01)
  session.levelTickets = 0;
  session.projectiles = { clear() {} };
  session.game = {
    player: {
      frozen: false,
      victory() {},
      pos: { clone() { return { clone() { return this; }, add() { return this; } }; } },
    },
    ui: {
      bossHp() {},
      bossHide() {},
      say: () => Promise.resolve(),
      fade: () => Promise.resolve(),
    },
    camera: { cinematic() {} },
    levelCleared() {},
  };
  return session;
}

describe('case 2: relic key is separate from the earn key', () => {
  it('nobu.boss_defeated {boss:cone} uses its own uuid v7 key', async () => {
    const attempt = await hub.beginAttempt(3);
    await hub.reportBoss(attempt.id, 'cone', true);

    const relic = readHubStore().relics[attempt.id];
    expect(relic.key).toMatch(UUID_V7);
    expect(relic.key).not.toBe(attempt.id);
    expect(sdk.calls.event).toEqual([
      { eventId: 'nobu.boss_defeated', data: { boss: 'cone' }, key: relic.key },
    ]);
    expect(sdk.relicGrants).toBe(1);
    expect(sdk.relics.has('cones_tip')).toBe(true);
    expect(sdk.calls.earn).toHaveLength(0);
  });

  it('a retry and a reload reuse the relic key', async () => {
    const attempt = await hub.beginAttempt(3);
    sdk.eventError = hubError('rpc_failed', 'socket hang up');
    await hub.reportBoss(attempt.id, 'cone', true);
    const key = readHubStore().relics[attempt.id].key;
    expect(readHubStore().relics[attempt.id].acked).toBe(false);
    expect(sdk.relicGrants).toBe(0);

    sdk.eventError = null;
    resetHub(hub);
    await hub.init();

    expect(sdk.calls.event.every((call) => call.key === key)).toBe(true);
    expect(sdk.calls.event.length).toBeGreaterThan(1);
    expect(readHubStore().relics[attempt.id]).toMatchObject({ key, acked: true });
    expect(sdk.relicGrants).toBe(1);

    await hub.reportBoss(attempt.id, 'cone', true);
    expect(sdk.calls.event.filter((call) => call.key !== key)).toHaveLength(0);
    expect(sdk.relicGrants).toBe(1);
  });

  it('a second defeat does not grant cones_tip again', async () => {
    const first = await hub.beginAttempt(3);
    await hub.reportBoss(first.id, 'cone', true);
    const firstKey = readHubStore().relics[first.id].key;

    const second = await hub.beginAttempt(3);
    await hub.reportBoss(second.id, 'cone', true);
    const secondKey = readHubStore().relics[second.id].key;

    // Same attempt is stable (covered above). A later attempt mints its own
    // client key; the server still grants cones_tip only once.
    expect(secondKey).not.toBe(firstKey);
    expect(secondKey).not.toBe(second.id);
    expect(sdk.relicGrants).toBe(1);
    expect([...sdk.relics]).toEqual(['cones_tip']);
  });

  it('the Bird reports itself, never the relic', async () => {
    vi.useFakeTimers();
    const attempt = await hub.beginAttempt(1);
    const pending = [];
    const orig = hub.reportBoss.bind(hub);
    vi.spyOn(hub, 'reportBoss').mockImplementation((...args) => {
      const promise = orig(...args);
      pending.push(promise);
      return promise;
    });

    const bird = bossSession(attempt, 'bird');
    bird.onBossDefeated({});
    expect(hub.reportBoss).toHaveBeenCalledWith(attempt.id, 'bird', true);
    vi.clearAllTimers();
    await Promise.all(pending);
    expect(sdk.calls.event).toHaveLength(1);
    expect(sdk.calls.event[0].data).toEqual({ boss: 'bird' });
    expect(sdk.relicGrants).toBe(0);
  });
});

describe('a Cone relic queued in the v1 store', () => {
  it('moves to v2 and is sent under its v1 key; acked and dropped rows are not', async () => {
    localStorage.setItem(HUB_STORAGE_KEY_V1, JSON.stringify({
      v: 1,
      attempts: { 'cone-run': { level: '3' } },
      earns: { 'cone-run': { amount: 40, acked: false, dropped: false, covers: [] } },
      relics: {
        'cone-run': { key: 'relic-key-v1', acked: false, dropped: false },
        'old-acked': { key: 'relic-acked', acked: true, dropped: false },
        'old-dropped': { key: 'relic-dropped', acked: true, dropped: true },
      },
      held: {},
      carry: null,
      carryClearedKey: null,
      exchange: null,
      receipts: [],
    }));
    resetHub(hub);
    await hub.init();

    expect(localStorage.getItem(HUB_STORAGE_KEY_V1)).toBeNull();
    expect(sdk.calls.event).toEqual([
      { eventId: 'nobu.boss_defeated', data: { boss: 'cone' }, key: 'relic-key-v1' },
    ]);
    expect(sdk.relicGrants).toBe(1);
    expect(readHubStore().relics['cone-run']).toMatchObject({ key: 'relic-key-v1', acked: true });
    expect(readHubStore().relics['old-acked']).toBeUndefined();
    expect(readHubStore().relics['old-dropped']).toBeUndefined();
    // The v1 level_end row is still discarded.
    expect(readHubStore().earns['cone-run']).toBeUndefined();
    expect(sdk.calls.earn).toHaveLength(0);
  });
});
