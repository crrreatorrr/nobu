// The same rules as in next-tickets.test.js, on the plain fake SDK, so they are held with every SDK that is
// vendored: Tickets that were sent once never get a second key, and an exchange the ended session refused
// is not made up for later.
import { beforeEach, describe, expect, it } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { readHubStore, readyHub, resetHub, resetWorld } from './helpers.js';
import { creditedEarnTotal, hubError, sdk } from './sdkState.js';

let room;
beforeEach(async () => {
  resetWorld();
  room = 200;
  // As the hub does it: the key is looked up first, then the cap. A refusal is not stored.
  sdk.earnImpl = (amount, reason, key) => {
    const known = sdk.earnLedger.get(key);
    if (known && known.amount !== amount) throw hubError('idempotency_mismatch');
    if (known) return known.result;
    if (amount > room) throw hubError('session_ticket_cap');
    room -= amount;
    const result = { balance: creditedEarnTotal() + amount, capped: false };
    sdk.earnLedger.set(key, { amount, reason, result });
    if (sdk.loseEarnOnce) { sdk.loseEarnOnce = false; throw hubError('rpc_failed', 'answer lost'); }
    return result;
  };
  sdk.ticketBalance = () => ({ balance: creditedEarnTotal(), sessionCapLeft: room, dailyCapLeft: 1000 });
  await readyHub();
});
async function nextSession(left = 200) {
  room = left;
  resetHub(hub);
  await hub.init();
}
async function carryOf(amount) {
  room = 0;
  const attempt = await hub.beginAttempt(1);
  await hub.bank(attempt.id, amount, attempt.ok);
  return readHubStore().carry;
}

describe('Tickets that were sent keep their key', () => {
  it('a carry whose answer got lost is not paid again once the cap is full', async () => {
    const carry = await carryOf(20);
    sdk.loseEarnOnce = true;
    room = 20;
    await hub.bankCarry();
    expect(creditedEarnTotal()).toBe(20);
    await nextSession(0);
    await nextSession();
    await nextSession();
    expect(creditedEarnTotal()).toBe(20);
    expect([...sdk.earnLedger.keys()]).toEqual([carry.key]);
  });

  it('a carry a full cap refused stays whole, under its key', async () => {
    const carry = await carryOf(50);
    sdk.ticketBalance = () => { throw new Error('no answer'); }; // the game cannot see that the cap is full
    resetHub(hub);
    await hub.init();
    expect(sdk.calls.earn.length).toBeGreaterThan(0);
    expect(readHubStore().carry).toEqual(carry);
    sdk.ticketBalance = { sessionCapLeft: 200, dailyCapLeft: 1000 };
    await nextSession();
    expect([...sdk.earnLedger.keys()]).toEqual([0, 1, 2].map((i) => `${carry.key}:${i}`));
    expect(creditedEarnTotal()).toBe(50);
  });

  it('a level clear whose answer got lost is asked about, not parked, when the cap is full', async () => {
    const attempt = await hub.beginAttempt(1);
    sdk.loseEarnOnce = true;
    await hub.bank(attempt.id, 15, attempt.ok);
    room = 0;
    await hub.bank(attempt.id, 15, attempt.ok);
    expect(readHubStore().carry).toBeNull();
    expect(readHubStore().earns[attempt.id].acked).toBe(true);
    await nextSession();
    expect(creditedEarnTotal()).toBe(15);
  });

  it('a key that was used with another amount is settled', async () => {
    const attempt = await hub.beginAttempt(1);
    sdk.earnLedger.set(attempt.id, { amount: 12, reason: 'level_end', result: { balance: 12, capped: false } });
    await hub.bank(attempt.id, 15, attempt.ok);
    await nextSession();
    expect(creditedEarnTotal()).toBe(12);
  });
});

describe('an exchange when the session is over', () => {
  const closed = (queued) => Object.assign(hubError('session_closed'), { details: { queued } });
  beforeEach(async () => {
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 60, attempt.ok);
  });

  it('that the SDK does not keep is forgotten: the next session buys nothing', async () => {
    sdk.exchangeError = closed(false);
    await hub.exchange(40);
    expect(hub.view()).toMatchObject({ pending: null, status: 'Session ended. Nothing was exchanged.' });
    sdk.exchangeError = null;
    const sent = sdk.calls.exchange.length;
    await nextSession();
    expect(sdk.calls.exchange).toHaveLength(sent);
  });

  it('that an earlier send may have made stays pending under its key', async () => {
    sdk.loseExchangeOnce = true;
    await hub.exchange(40);
    sdk.exchangeError = closed(true);
    await hub.resendExchange();
    const { id } = hub.view().pending;
    sdk.exchangeError = null;
    await nextSession();
    expect(hub.view().pending).toBeNull();
    expect(new Set(sdk.calls.exchange.map((call) => call.key))).toEqual(new Set([id]));
    expect(sdk.exchangeLedger.size).toBe(1);
  });

  // The SDK could not take back what it had stored, and may send it again: a second exchange would be one too many.
  it.each(['insufficient_tickets', 'verse_cap', 'session_closed'])('that the SDK still holds stays pending under its key, whatever the refusal says (%s)', async (code) => {
    sdk.exchangeError = Object.assign(hubError(code), { details: { queued: true } });
    await hub.exchange(40);
    const { id } = hub.view().pending;
    await hub.exchange(20); // another amount has to wait
    expect(hub.view()).toMatchObject({ pending: { id, tickets: 40 }, status: 'Exchange pending' });
    expect(sdk.calls.exchange.every((call) => call.key === id && call.tickets === 40)).toBe(true);
    sdk.exchangeError = null;
    await nextSession();
    expect(hub.view().pending).toBeNull();
    expect([...sdk.exchangeLedger.keys()]).toEqual([id]);
  });

  it('stays pending with an SDK that keeps the row and does not say so (0.16.1)', async () => {
    sdk.exchangeError = hubError('session_closed');
    await hub.exchange(40);
    expect(hub.view().pending).toMatchObject({ tickets: 40 });
  });
});
