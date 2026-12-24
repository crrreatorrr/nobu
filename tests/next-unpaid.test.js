// Waiting Tickets keep their keys when they are split, so that they are paid exactly once. The bridge itself, on
// the SDK's fake hub.
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hub as bridge } from '../src/hub/hubBridge.js';
import { resetWorld, waitingRest, writeHubStore } from './helpers.js';
import { COMING_BACK, earnElsewhere, play } from './ticketPlays.js';
import { newHub, next, visit } from './hubNext.js';

vi.mock('@metaverse/hub-sdk', async () => (await import('./hubNextSdk.js')).mockedSdk());

let hub, others, players = 0;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  resetWorld();
  others = 0;
  hub = newHub(next, { player: { id: `unpaid-${players += 1}` } });
  await visit(hub);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Another device of the same player earns until only `left` Tickets fit into the day. */
async function leaveOfDay(left) {
  for (;;) {
    const got = await earnElsewhere(hub, { leave: left });
    if (!got) return;
    others += got;
  }
}
const paid = () => (hub.player().tickets.nobu ?? 0) - others;
async function clear(amount) {
  const attempt = await bridge.beginAttempt(1);
  await bridge.bank(attempt.id, amount, attempt.ok);
}

/** localStorage takes nothing more, as when its quota is used up. */
function fill() {
  const write = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
    if (this === globalThis.localStorage) throw new DOMException('full', 'QuotaExceededError');
    write.call(this, key, value);
  });
}

describe('Tickets that wait in a full browser', () => {
  it('keep their keys on every visit, whatever room the day has', async () => {
    await clear(250); // 200 fit into this visit, 50 wait
    expect(paid()).toBe(200);
    fill();
    await visit(hub);
    expect(paid()).toBe(250);
    await leaveOfDay(90);
    for (const left of [35, 30, 25, 12, 7]) {
      await leaveOfDay(left);
      await visit(hub);
      expect(paid(), `with ${left} left of the day`).toBe(250);
    }
  });
});

describe('what waits', () => {
  it.each([1, 7, 19, 20, 33, 49])('fills the room there is to the last Ticket: %i of 50', async (left) => {
    await clear(250);
    await leaveOfDay(left);
    await visit(hub);
    expect(paid()).toBe(200 + left);
    expect(waitingRest().tickets).toBe(50 - left);
  });

  // One carry under a key of its own and a queue behind it: what this browser may still have from an earlier version.
  const row = (amount, more) => ({ amount, acked: false, dropped: false, covers: [], chunkSize: 20, ...more });
  const kept = [
    ['a carry that was not sent', 50, () => ({ carry: { key: 'k', amount: 50 } })],
    ['a carry of which a part was paid', 30, () => ({ earns: { k: row(20, { acked: true, credited: 20 }) }, carry: { key: 'k', amount: 50 } })],
    ['a carry of which a part had no answer', 50, () => ({ earns: { k: row(20) }, carry: { key: 'k', amount: 50 } })],
    ['a queue behind a carry', 80, () => ({ carry: { key: 'k', amount: 40 }, carryQueue: [{ id: 'a', amount: 60 }, { id: 'b', amount: 20 }], carryApplied: { a: { amount: 40 } } })],
    ['a refused clear', 30, (day) => ({ attempts: { a: { level: '1' } }, earns: { a: row(50, { credited: 20, refused: 40, halted: true, day }) } })],
    ['a refused clear that has handed over its end', 30, (day) => ({ attempts: { a: { level: '1', settled: true } }, earns: { a: row(50, { credited: 20, refused: 40, halted: true, parked: 10, day }) }, carryQueue: [{ id: 'a', amount: 10 }] })],
  ];
  describe.each(kept)('from an earlier version: %s', (_, waits, make) => {
    beforeEach(() => {
      const day = new Date(hub.now()).toISOString().slice(0, 10), store = make(day);
      if (store.carry) store.carry.day = day;
      for (const entry of store.carryQueue ?? []) entry.day = day;
      writeHubStore({ v: 1, owner: hub.player().id, ...store });
    });

    it.each([true, false])('is paid once, however often the page is loaded (browser full: %s)', async (full) => {
      if (full) fill();
      await visit(hub);
      expect(paid()).toBe(waits);
      for (const left of [35, 12, 0]) {
        await leaveOfDay(left);
        await visit(hub);
        expect(paid(), `with ${left} left of the day`).toBe(waits);
      }
    });

    it('and never twice when the day has little room for it', async () => {
      await leaveOfDay(27);
      fill();
      await visit(hub);
      const first = paid();
      expect(first).toBeGreaterThan(0);
      for (let i = 0; i < 3; i += 1) await visit(hub);
      expect(paid()).toBeLessThanOrEqual(Math.min(27, waits));
    });
  });
});

// TICKET_PLAYS sets how many, TICKET_FIRST which one is the first.
describe('random plays', () => {
  const PLAYS = Number(process.env.TICKET_PLAYS) || 10, FIRST = Number(process.env.TICKET_FIRST) || 1;
  it.each([
    ['a browser with room', { browser: 'room' }],
    ['a full browser', { browser: 'full' }],
    ['a browser that is full now and then', { browser: 'both' }],
    ['a full browser, one long clear and then only visits', { browser: 'full', what: COMING_BACK }],
  ])('every Ticket is paid once, waits, or is lost for a known reason: %s', async (name, options) => {
    const tabs = [await import('../src/hub/hubBridge.js?tab=1'), await import('../src/hub/hubBridge.js?tab=2'), await import('../src/hub/hubBridge.js?tab=3')];
    const sum = {};
    for (let seed = FIRST; seed < FIRST + PLAYS; seed += 1) {
      const { earned, paid: got, account, waiting, lost } = await play(tabs, seed, options);
      expect(account, `play ${seed}`).toBe(got);
      expect(got + waiting + lost.day + lost.limit + lost.page, `play ${seed}`).toBe(earned);
      if (options.browser === 'room') expect(lost.page, `play ${seed}`).toBe(0);
      for (const [what, n] of Object.entries({ earned, paid: got, waiting, ...lost })) sum[what] = (sum[what] ?? 0) + n;
    }
    if (process.env.TICKET_PLAYS) process.stdout.write(`${name}: ${JSON.stringify(sum)}\n`);
  }, 3_600_000);
});
