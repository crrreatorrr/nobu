import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { grantSession, resetHub, resetWorld } from './helpers.js';
import { HUB_OUTBOX_DB, HUB_OUTBOX_DB_SCOPED } from './hubSdkMock.js';
import { hubError, sdk } from './sdkState.js';

// Every game on the production origin shares the SDK's outbox IndexedDB (`hub-outbox-scoped` since SDK 0.13.0,
// `hub-outbox` before). A game never deletes rows from it, its own included: the delete can fail or the page
// can close first, so nothing may depend on it, and the SDK drops what the hub has answered for good itself.

const OTHER_ROW = {
  key: '01900000-0000-7000-8000-000000000001',
  rpc: 'tickets.earn',
  body: { amount: 5, reason: 'level_clear' },
  token: 'other-token',
  gameId: 'hpos10i',
};
const NOBU_ROW = {
  key: '01910000-0000-7000-8000-000000000002',
  rpc: 'tickets.earn',
  body: { amount: 3, reason: 'level_end' },
  token: 't',
  gameId: 'nobu',
};

const OUTBOXES = [
  { name: HUB_OUTBOX_DB_SCOPED, keyPath: 'id' },
  { name: HUB_OUTBOX_DB, keyPath: 'key' },
];
let outbox = OUTBOXES[0];

function scopedId(row) {
  return JSON.stringify([row.token, row.gameId ?? '', row.key]);
}

function openOutbox() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(outbox.name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('writes', { keyPath: outbox.keyPath });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function seed(rows) {
  const db = await openOutbox();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('writes', 'readwrite');
    for (const row of rows) tx.objectStore('writes').put(outbox.keyPath === 'id' ? { ...row, id: scopedId(row) } : row);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function outboxKeys() {
  const db = await openOutbox();
  const rows = await new Promise((resolve, reject) => {
    const read = db.transaction('writes').objectStore('writes').getAll();
    read.onsuccess = () => resolve(read.result);
    read.onerror = () => reject(read.error);
  });
  db.close();
  return rows.map((row) => row.key);
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  resetWorld();
  grantSession();
});
afterEach(() => vi.unstubAllGlobals());

describe.each(OUTBOXES)('shared hub outbox $name: nobu leaves it to the SDK', (which) => {
  beforeEach(() => { outbox = which; });

  it.each(['daily_ticket_cap', 'session_ticket_cap', 'idempotency_mismatch', 'unknown_reason'])('a reward refused with %s deletes no row', async (code) => {
    resetHub(hub);
    await hub.init();
    const attempt = await hub.beginAttempt(1);
    await seed([OTHER_ROW, NOBU_ROW, { ...NOBU_ROW, key: attempt.id }]);
    sdk.earnError = hubError(code);
    await hub.bank(attempt.id, 12, attempt.ok);
    expect(sdk.calls.earn.length).toBeGreaterThan(0);
    expect((await outboxKeys()).sort()).toEqual([OTHER_ROW.key, NOBU_ROW.key, attempt.id].sort());
  });

  it('an init that fails plays on without the hub and deletes no row', async () => {
    await seed([OTHER_ROW, NOBU_ROW]);
    sdk.initError = hubError('daily_ticket_cap', 'daily cap');
    resetHub(hub);
    await hub.init();
    expect(sdk.calls.init).toBe(1);
    expect(hub.reach).toBe('offline');
    expect(await outboxKeys()).toEqual([OTHER_ROW.key, NOBU_ROW.key]);
  });
});

// SDK 0.16.1: a browser that blocks site data may neither open nor refuse IndexedDB.
it('a hub outbox that never answers holds nothing up', async () => {
  const never = new Promise(() => {});
  vi.stubGlobal('indexedDB', { databases: () => never, open: () => ({}) });
  resetHub(hub);
  await hub.init();
  sdk.earnError = hubError('daily_ticket_cap');
  const attempt = await hub.beginAttempt(1);
  const settled = hub.bank(attempt.id, 12, attempt.ok).then(() => true);
  expect(await Promise.race([settled, new Promise((resolve) => { setTimeout(resolve, 500, false); })])).toBe(true);
});
