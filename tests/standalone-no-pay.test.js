// Owner decision (2026-12-01): only clears played inside a hub session pay hub Tickets. A clear in
// a standalone tab (no hub session) keeps its local Tickets but queues nothing for the hub, so a
// later hub visit does not bank it.
import { beforeEach, describe, expect, it } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { readHubStore, resetHub, resetWorld, SESSION_KEY } from './helpers.js';
import { hubError, sdk } from './sdkState.js';

function signIn(playerId) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ game: 'nobu', token: `t-${playerId}`, playerId, sid: `s-${playerId}`, ranked: true }));
  sdk.playerId = playerId;
}

beforeEach(() => {
  resetWorld();
});

describe('standalone clears do not pay hub Tickets', () => {
  it('a standalone clear writes no earn row and sends nothing, then or on a later hub visit', async () => {
    resetHub(hub);
    await hub.init();
    expect(hub.inSession).toBe(false);
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 15, attempt.ok);
    await hub.startCarry();
    expect(readHubStore()?.earns?.[attempt.id]).toBeUndefined();
    expect(readHubStore()?.carry ?? null).toBeNull();

    signIn('player-A');
    resetHub(hub);
    await hub.init();
    expect(hub.inSession).toBe(true);
    expect(sdk.calls.earn).toEqual([]);
  });

  it('a standalone tab does not touch an account carry left in the bare store', async () => {
    signIn('player-A');
    resetHub(hub);
    await hub.init();
    sdk.earnError = hubError('session_ticket_cap', 'cap');
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 50, attempt.ok); // 20 were sent and wait under their key, 30 are the carry
    sdk.earnError = null;
    const carry = readHubStore().carry;
    expect(carry).toMatchObject({ amount: 30 });
    const before = sdk.calls.earn.length;

    sessionStorage.clear();
    resetHub(hub);
    await hub.init();
    await hub.startCarry();
    expect(sdk.calls.earn.length).toBe(before);
    expect(Object.keys(readHubStore().earns)).toEqual([attempt.id]);
  });

  it('an in-session clear while the hub is unreachable still queues and banks on the next init', async () => {
    signIn('player-A');
    sdk.initError = hubError('timeout', 'request timed out');
    resetHub(hub);
    await hub.init();
    expect(hub.reach).toBe('offline');
    expect(hub.inSession).toBe(true);
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 12, attempt.ok);
    expect(readHubStore().earns[attempt.id]).toMatchObject({ amount: 12, acked: false });

    sdk.initError = null;
    resetHub(hub);
    await hub.init();
    expect(sdk.calls.earn).toEqual([{ amount: 12, reason: 'level_end', key: attempt.id }]);
  });

  it('keeps the local wallet for standalone play', async () => {
    resetHub(hub);
    await hub.init();
    save.data.tickets = 40;
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 15, attempt.ok);
    expect(save.data.tickets).toBe(40);
  });

  it("keeps a row queued when the SDK answers { ok: false, reason: 'no_session' }", async () => {
    signIn('player-A');
    resetHub(hub);
    await hub.init();
    sdk.earnImpl = () => ({ balance: 0, capped: false, ok: false, reason: 'no_session' });
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 12, attempt.ok);
    expect(readHubStore().earns[attempt.id]).toMatchObject({ amount: 12, acked: false, dropped: false });
    expect(readHubStore().earns[attempt.id].credited).toBeUndefined();
  });
});
