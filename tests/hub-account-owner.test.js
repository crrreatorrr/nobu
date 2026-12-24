// The hub key store belongs to one hub account. Earn keys are bare UUIDs and the hub keys
// idempotency per player, so a row queued under one player and sent from another player's
// session would credit the wrong account.
import { beforeEach, describe, expect, it } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { CARRY_MAX } from '../src/config/tickets.js';
import { HUB_STORAGE_KEY, readHubStore, resetHub, resetWorld, SESSION_KEY, writeHubStore } from './helpers.js';
import { hubError, sdk } from './sdkState.js';

function signIn(playerId) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ game: 'nobu', token: `t-${playerId}`, playerId, sid: `s-${playerId}`, ranked: true }));
  sdk.playerId = playerId;
}

async function openAs(playerId) {
  sessionStorage.clear();
  signIn(playerId);
  resetHub(hub);
  await hub.init();
  expect(hub.playerId()).toBe(playerId);
}

const callsFor = (key) => sdk.calls.earn.filter((call) => call.key === key || call.key.startsWith(`${key}:`));

beforeEach(() => {
  resetWorld();
});

describe('hub key store is per account', () => {
  it("does not send player A's unsent level earn from player B's session", async () => {
    await openAs('player-A');
    const attempt = await hub.beginAttempt(1);
    sdk.earnError = hubError('rpc_failed', 'response lost');
    await hub.bank(attempt.id, 15, attempt.ok);
    sdk.earnError = null;
    const sentUnderA = callsFor(attempt.id).length;

    await openAs('player-B');
    expect(callsFor(attempt.id).length).toBe(sentUnderA);

    // B's own clears still bank, in B's own store.
    const own = await hub.beginAttempt(2);
    await hub.bank(own.id, 12, own.ok);
    expect(callsFor(own.id)).toEqual([{ amount: 12, reason: 'level_end', key: own.id }]);
    expect(readHubStore().earns[own.id]).toBeUndefined();
    expect(JSON.parse(localStorage.getItem(`${HUB_STORAGE_KEY}@player-B`)).earns[own.id]).toMatchObject({ amount: 12, acked: true });

    // A gets it on A's next visit.
    await openAs('player-A');
    expect(callsFor(attempt.id).length).toBe(sentUnderA + 1);
    expect(readHubStore().earns[attempt.id]).toMatchObject({ amount: 15, acked: true });
  });

  it("does not bank player A's carry in player B's session", async () => {
    await openAs('player-A');
    // A's session cap is spent: the clear goes to the carry.
    sdk.earnError = hubError('session_ticket_cap', 'cap');
    const attempt = await hub.beginAttempt(1);
    // 20 of the 50 were sent and refused: those keep their own key. The rest is the carry.
    await hub.bank(attempt.id, 50, attempt.ok);
    sdk.earnError = null;
    const sentUnderA = callsFor(attempt.id).length;
    const carry = readHubStore().carry;
    expect(carry).toMatchObject({ amount: 30 });
    expect(carry.amount).toBeLessThanOrEqual(CARRY_MAX);

    await openAs('player-B');
    await hub.startCarry();
    expect(callsFor(carry.key)).toEqual([]);
    expect(callsFor(attempt.id)).toHaveLength(sentUnderA);
    expect(readHubStore().carry).toMatchObject({ key: carry.key, amount: 30 });
  });

  it('an unowned store from before this change is claimed by the first account that opens it', async () => {
    writeHubStore({ v: 1, attempts: { old: { level: '1' } }, earns: { old: { amount: 9, acked: false, dropped: false, covers: [] } } });
    await openAs('player-A');
    expect(callsFor('old')).toEqual([{ amount: 9, reason: 'level_end', key: 'old' }]);
    expect(readHubStore().owner).toBe('player-A');
  });
});
