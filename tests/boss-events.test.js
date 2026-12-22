// Every story boss the hub rewards reports nobu.boss_defeated with its boss, the data the hub's
// game.item_rule / game.event_rule rows match: {boss:"bird"} -> pet_mecha_sproto,
// {boss:"cat"} -> pet_conehead_sproto, {boss:"cone"} -> cones_tip. Titan and the Pump Queen have
// no hub rule and send nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChain } from '../src/game/rewards.js';
import { Session } from '../src/game/session.js';
import { save } from '../src/core/save.js';
import { hub } from '../src/hub/hubBridge.js';
import { readHubStore, readyHub, resetHub, resetWorld } from './helpers.js';
import { hubError, sdk } from './sdkState.js';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(async () => {
  resetWorld();
  await readyHub();
});

afterEach(() => {
  save.data.godMode = false;
  vi.restoreAllMocks();
});

function defeat(attempt, bossKey) {
  const session = Object.create(Session.prototype);
  Object.assign(session, {
    chain: createChain(),
    attemptId: attempt.id,
    attemptDurable: attempt.ok,
    def: { bossKey },
    level: { bird: 1, cat: 2, cone: 3, titan: 4, queen: 5 }[bossKey], // the win is settled at the defeat (B-01)
    levelTickets: 0,
    projectiles: { clear() {} },
    game: { player: {}, ui: { bossHp() {}, say: () => Promise.resolve() } },
  });
  session.game.session = session; session.boss = {}; // the Queen's level only settles the live session's own boss
  session.onBossDefeated(session.boss);
  expect(session.busy).toBe(true); // the defeat was handled, not refused
  // Retire the session so the victory timers that follow the defeat do nothing.
  session.disposed = true;
}

describe('nobu.boss_defeated for each rewarded story boss', () => {
  it.each([
    [1, 'bird'],
    [2, 'cat'],
    [3, 'cone'],
  ])('level %i (%s) sends one event with its boss under the attempt\'s own key', async (level, boss) => {
    const attempt = await hub.beginAttempt(level);
    defeat(attempt, boss);
    await vi.waitFor(() => expect(readHubStore().relics[attempt.id]?.acked).toBe(true));

    const row = readHubStore().relics[attempt.id];
    expect(row.key).toMatch(UUID_V7);
    expect(row.key).not.toBe(attempt.id);
    expect(sdk.calls.event).toEqual([
      { eventId: 'nobu.boss_defeated', data: { boss }, key: row.key },
    ]);
  });

  it.each(['titan', 'queen'])('%s has no hub rule and sends nothing', async (boss) => {
    const attempt = await hub.beginAttempt(boss === 'titan' ? 4 : 5);
    defeat(attempt, boss);
    await settle();
    expect(sdk.calls.event).toHaveLength(0);
    expect(readHubStore().relics[attempt.id]).toBeUndefined();
  });

  it.each(['bird', 'cat'])('a God Mode %s defeat sends nothing', async (boss) => {
    save.data.godMode = true;
    const attempt = await hub.beginAttempt(boss === 'bird' ? 1 : 2);
    defeat(attempt, boss);
    await settle();
    expect(sdk.calls.event).toHaveLength(0);
  });

  it('a Bird defeat sent while offline stays queued and is sent once, under the same key, on reload', async () => {
    const attempt = await hub.beginAttempt(1);
    sdk.eventError = hubError('rpc_failed', 'socket hang up');
    defeat(attempt, 'bird');
    await vi.waitFor(() => expect(sdk.calls.event.length).toBeGreaterThan(0));
    await settle();
    const key = readHubStore().relics[attempt.id].key;
    expect(readHubStore().relics[attempt.id]).toMatchObject({ key, boss: 'bird', acked: false });

    sdk.eventError = null;
    resetHub(hub);
    await hub.init();
    expect(readHubStore().relics[attempt.id]).toMatchObject({ key, acked: true });
    expect(sdk.calls.event.every((call) => call.key === key && call.data.boss === 'bird')).toBe(true);
    const sends = sdk.calls.event.length;

    await hub.flush();
    expect(sdk.calls.event).toHaveLength(sends);
  });
});
