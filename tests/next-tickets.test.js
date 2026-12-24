// Tickets that were sent once keep their key and their amount, also after a refusal, and a purchase does
// not happen by itself days later (docs/contracts/sign-in-import.md §3.4). The SDK keeps a waiting
// `tickets.earn` in its own outbox, so the same Tickets under a second key are paid twice. The bridge
// itself, on the SDK's fake hub, with the SDK that has it and with the vendored one.
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hub as bridge } from '../src/hub/hubBridge.js';
import { HUB_STORAGE_KEY, readHubStore, resetWorld } from './helpers.js';
import { asGame, keysOf, loadPage, newHub, next, sdks, visit } from './hubNext.js';

vi.mock('@metaverse/hub-sdk', async () => (await import('./hubNextSdk.js')).mockedSdk());

const DAY = 86_400_000;
const FILL = '0199aaaa-0000-7000-8000-';
let hub, filled, filledTickets, players = 0;

/** One earn of another tab of this session. The game hears of it from the hub's answers only. */
async function fill(amount) {
  const key = `${FILL}${String(filled += 1).padStart(12, '0')}`;
  for (let i = 0; i < 99; i += 1) {
    try {
      await asGame(hub, 'tickets.earn', { amount, reason: 'level_end', key });
      filledTickets += amount;
      return true;
    } catch (err) {
      if (String(err.code).endsWith('_cap')) return false;
      // A planned failure that was not used up yet: the same key again.
    }
  }
  throw new Error('the hub stays away');
}
/** Uses up the session's cap. Also ends a planned outage, however many calls it was still meant for. */
async function fillCap() {
  for (let i = 0; i < 30; i += 1) {
    const { sessionCapLeft, dailyCapLeft } = await asGame(hub, 'tickets.balance', { game: 'nobu' });
    const left = Math.min(sessionCapLeft, dailyCapLeft ?? sessionCapLeft);
    if (left <= 0) return;
    await fill(Math.min(20, left));
  }
  throw new Error('the cap does not fill up');
}
/** What NOBU itself was paid: everything but the filler. */
const own = () => (hub.player().tickets.nobu ?? 0) - filledTickets;
async function clear(amount, level = 1) {
  const attempt = await bridge.beginAttempt(level);
  await bridge.bank(attempt.id, amount, attempt.ok);
  return attempt;
}
/** Visits until nothing changes any more: whatever still waits anywhere has been sent. */
async function settle() {
  for (let i = 0; i < 5; i += 1) await visit(hub);
}

function start(sdk) {
  beforeEach(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    resetWorld();
    filled = 0;
    filledTickets = 0;
    // The SDK keeps a queued row in memory too: another player, so no test sends the row of the one before.
    hub = newHub(sdk, { player: { id: `player-${players += 1}` } });
    await visit(hub);
  });
  afterEach(() => vi.unstubAllGlobals());
}

describe.skipIf(!next).each(sdks)('kept Tickets on the mock hub, %s', (_name, sdk) => {
  start(sdk);

  it('a carry that was paid without an answer is not paid again when the cap then fills up', async () => {
    await fillCap();
    await clear(20);
    const { key } = readHubStore().carry;
    loadPage(hub, await hub.enter('nobu'));
    hub.fail('tickets.earn', 'lost_answer', 2);
    await bridge.init();
    expect(own()).toBe(20);
    expect(readHubStore().earns[key]).toMatchObject({ acked: false });

    await fillCap();
    loadPage(hub);
    await bridge.init();
    await settle();
    expect(own()).toBe(20);
  });

  it('a carry that never arrived and then meets a full cap is paid once, under its first key', async () => {
    await fillCap();
    await clear(50);
    const { key } = readHubStore().carry;
    loadPage(hub, await hub.enter('nobu'));
    hub.fail('tickets.earn', 'offline', 2);
    await bridge.init();
    expect(own()).toBe(0);
    await fillCap();
    loadPage(hub);
    await bridge.init();
    expect(readHubStore().carry).toMatchObject({ key, amount: 50 });
    await settle();
    expect(own()).toBe(50);
    expect(readHubStore().carry).toBeNull();
    expect(keysOf(hub, 'tickets.earn').filter((k) => !k.startsWith(FILL))).toEqual([0, 1, 2].map((i) => `${key}:${i}`));
  });

  it('a level clear that never arrived and then meets a full cap is paid once, under its first key', async () => {
    hub.fail('tickets.earn', 'offline', 2);
    const attempt = await clear(50);
    expect(own()).toBe(0);
    await fillCap();
    loadPage(hub);
    await bridge.init();
    await settle();
    expect(own()).toBe(50);
    expect(hub.calls('tickets.earn').filter((call) => call.body.key === `${attempt.id}:0`).length).toBeGreaterThan(1);
  });

  it('a level clear whose answer got lost is not parked under a new key when the cap is full', async () => {
    hub.fail('tickets.earn', 'lost_answer', 1);
    const attempt = await clear(20);
    expect(own()).toBe(20);
    await fillCap();
    bridge.sessionCapLeft = 0;
    await bridge.bank(attempt.id, 20, true);
    expect(readHubStore().carry).toBeNull();
    await settle();
    expect(own()).toBe(20);
  });

  it('a key the hub knows with another amount has been paid: it gets no second key', async () => {
    const attempt = await bridge.beginAttempt(1);
    await asGame(hub, 'tickets.earn', { amount: 12, reason: 'level_end', key: attempt.id });
    await bridge.bank(attempt.id, 15, attempt.ok);
    await settle();
    expect(own()).toBe(12);
    expect(readHubStore().carry).toBeNull();
  });

  it('Tickets a full cap refused wait for the rest of the hub day, as a carry does', async () => {
    // The game believes there is room, so the clear is sent and refused.
    const attempt = await bridge.beginAttempt(1);
    await fillCap();
    vi.spyOn(bridge, '_syncTicketAccount').mockResolvedValue({});
    bridge.sessionCapLeft = 200; bridge.dailyCapLeft = 1000; bridge.rejectionRemaining = null;
    await bridge.bank(attempt.id, 50, attempt.ok);
    vi.restoreAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readHubStore().earns[attempt.id]).toMatchObject({ halted: true, refused: 20, dropped: false });
    expect(readHubStore().carry).toMatchObject({ amount: 30 });
    hub.advance(DAY);
    await settle();
    expect(own()).toBe(0);
    expect(readHubStore().earns[attempt.id].dropped).toBe(true);
  });

  // A seeded random walk through everything that can happen to a clear's Tickets. Whatever the order, the
  // hub never pays more than was earned, and once every visit has room, it has paid all of it.
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('random walk %i pays every Ticket exactly once', async (seed) => {
    let state = seed * 2654435761 % 2 ** 32;
    const random = (n) => {
      state = (Math.imul(state ^ (state >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
      return ((state ^ (state >>> 13)) >>> 0) % n;
    };
    const steps = [];
    let earned = 0;
    for (let i = 0; i < 30; i += 1) {
      const what = ['clear', 'clear', 'lost', 'away', 'full', 'full', 'reload', 'visit', 'carry'][random(9)];
      steps.push(what);
      if (what === 'clear') {
        // More than CARRY_MAX waiting is thrown away by rule: stay under it.
        const amount = Math.min(90 - (earned - own()), 1 + random(45));
        if (amount <= 0) continue;
        earned += amount;
        await clear(amount, 1 + random(4));
      } else if (what === 'lost') hub.fail('tickets.earn', 'lost_answer', 1 + random(3));
      else if (what === 'away') hub.fail('tickets.earn', ['offline', 'timeout'][random(2)], 1 + random(3));
      else if (what === 'full') { if (filledTickets < 300) await fillCap(); } // the day's cap is 1000
      else if (what === 'reload') { loadPage(hub); await bridge.init(); }
      else if (what === 'visit') await visit(hub);
      else await bridge.startCarry();
      expect(own(), `after ${steps}`).toBeLessThanOrEqual(earned);
    }
    // Uses up what is left of a planned outage, then gives everything time to arrive.
    await fillCap();
    hub.advance(1000);
    await visit(hub);
    await fill(1);
    await settle();
    expect(own(), `after ${steps}`).toBe(earned);
  });
});

describe.skipIf(!next).each(sdks)('an exchange on the mock hub, %s', (_name, sdk) => {
  start(sdk);
  beforeEach(async () => {
    await clear(40);
    await clear(40, 2);
    expect(hub.player().tickets.nobu).toBe(80);
  });
  const slot = () => JSON.parse(localStorage.getItem(HUB_STORAGE_KEY)).exchange;

  it('whose answer got lost keeps its key and is debited once', async () => {
    hub.fail('tickets.exchange', 'lost_answer');
    await bridge.exchange(40);
    expect(bridge.view().pending).toMatchObject({ tickets: 40 });
    await settle();
    expect(hub.player().tickets.nobu).toBe(40);
    expect(keysOf(hub, 'tickets.exchange')).toHaveLength(1);
    expect(bridge.view().pending).toBeNull();
  });

  it('the wallet cannot pay is refused for good, not made up for in a later session', async () => {
    hub.player().tickets.nobu = 0;
    await bridge.exchange(40);
    expect(bridge.view().pending).toBeNull();
    expect(slot()).toMatchObject({ dropped: true });
    hub.player().tickets.nobu = 80;
    await settle();
    expect(hub.player().tickets.nobu).toBe(80);
  });
});

describe.skipIf(!next)('an exchange after the session ended', () => {
  start(next);
  beforeEach(async () => {
    await clear(40);
    expect(hub.player().tickets.nobu).toBe(40);
  });

  it.each([
    ['this call finds out', 'Session ended. Nothing was exchanged.', async () => { await asGame(hub, 'session.close'); }],
    ['the page knows already', next?.SESSION_ENDED_TEXT.saved, async () => {
      await asGame(hub, 'session.close');
      hub.advance(61_000);
      document.dispatchEvent(new Event('visibilitychange')); // the SDK asks when the page is looked at again
      await vi.waitFor(() => expect(bridge.sdk.sessionState().status).toBe('ended'));
    }],
    ['the player signed out everywhere', 'Session ended. Nothing was exchanged.', async () => {
      await hub.plaza().rpc('account.sign_out');
      hub.advance(3 * 3_600_000);
    }],
  ])('is not sent in the next session: %s', async (_case, words, end) => {
    await end();
    await bridge.exchange(40);
    expect(bridge.view().pending).toBeNull();
    expect(bridge.view().status).toBe(words);
    await settle();
    expect(hub.player().tickets.nobu).toBe(40);
    expect(hub.player().verse).toBe(0);
  });

  it('keeps its words when the hub says why the session is over only after the refusal', async () => {
    const { rpc } = hub.client;
    let answer, later;
    hub.client.rpc = async (id, ...rest) => { if (id === 'profile.get') await later; return rpc(id, ...rest); };
    await visit(hub);
    later = new Promise((done) => { answer = done; });
    await asGame(hub, 'session.close');
    await bridge.exchange(40);
    expect(bridge.sessionOver()).toBeNull();
    expect(bridge.view().status).toBe('Session ended. Nothing was exchanged.');
    answer();
    await vi.waitFor(() => expect(bridge.sessionOver()).not.toBeNull());
    expect(bridge.view().status).toBe('Session ended. Nothing was exchanged.');
  });

  it('stays pending when an earlier send of it had no answer, and is settled once by the next session', async () => {
    hub.fail('tickets.exchange', 'lost_answer');
    await bridge.exchange(40);
    await asGame(hub, 'session.close');
    hub.fail('tickets.exchange', 'offline');
    await bridge.resendExchange();
    expect(bridge.view().pending).toMatchObject({ tickets: 40 });
    await settle();
    expect(hub.player().tickets.nobu).toBe(0);
    expect(hub.player().verse).toBe(4);
    expect(bridge.view().pending).toBeNull();
  });
});
