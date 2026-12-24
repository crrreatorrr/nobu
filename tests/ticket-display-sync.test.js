// The map's Ticket line follows the hub balance as soon as it changes, and a carry banked at
// level start does not overwrite the wallet while that level is played.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { readHubStore, readyHub, resetWorld } from './helpers.js';
import { hubError, sdk } from './sdkState.js';

beforeEach(async () => {
  resetWorld();
  await readyHub();
});

describe('wallet and hub balance', () => {
  it('tells listeners when a level earn changes the wallet', async () => {
    const seen = vi.fn();
    const off = hub.onBalance(seen);
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 12, attempt.ok);
    off();
    expect(save.data.tickets).toBe(12);
    expect(seen).toHaveBeenCalled();
  });

  it('a carry banked at level start leaves the in-level wallet alone', async () => {
    sdk.earnError = hubError('session_ticket_cap', 'cap');
    const first = await hub.beginAttempt(1);
    await hub.bank(first.id, 35, first.ok); // 20 wait under their own key, 15 are the carry
    sdk.earnError = null;
    expect(readHubStore().carry).toMatchObject({ amount: 15 });

    // A new hub session window: the cap has room again.
    sdk.ticketBalance = { sessionCapLeft: 200, dailyCapLeft: 1000 };
    hub.sessionCapLeft = null;
    hub.rejectionRemaining = null;
    // Next level: the wallet already counts the carried 15 plus 7 picked up in this level.
    save.data.tickets = 22;
    await hub.startCarry();
    expect(sdk.calls.earn.some((call) => call.amount === 15)).toBe(true);
    expect(save.data.tickets).toBe(22);
    expect(hub.serverBalance).toBe(15);
  });
});
