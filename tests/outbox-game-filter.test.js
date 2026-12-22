import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { grantSession, resetHub, resetWorld } from './helpers.js';
import { HUB_OUTBOX_DB, HUB_OUTBOX_DB_SCOPED } from './hubSdkMock.js';
import { hubError, sdk } from './sdkState.js';

// Every game on the production origin shares the SDK's outbox IndexedDB. Each row carries the
// `gameId` of the session that queued it. nobu may only pick or delete its own. SDK 0.13.0 queues in
// `hub-outbox-scoped` (key path `id`: player, game and key) and drains the 0.12.0 `hub-outbox` (key
// path `key`) into it; a row the drain could not move stays in the old one, so both are covered.

// getAll() returns rows in key order, so the other game's row sorts first.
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

describe.each(OUTBOXES)('shared hub outbox $name: nobu touches only its own rows', (which) => {
  beforeEach(() => { outbox = which; });

  it('a terminal init error drops the nobu row, not another game queued ahead of it', async () => {
    await seed([OTHER_ROW, NOBU_ROW]);
    sdk.initError = hubError('daily_ticket_cap', 'daily cap');
    sdk.initErrorOnce = true;

    resetHub(hub);
    await hub.init();

    expect(await outboxKeys()).toEqual([OTHER_ROW.key]);
    expect(hub.reach).toBe('ready');
  });

  it('with only another game queued, a terminal init error deletes nothing', async () => {
    await seed([OTHER_ROW]);
    sdk.initError = hubError('daily_ticket_cap', 'daily cap');
    sdk.initErrorOnce = true;

    resetHub(hub);
    await hub.init();

    expect(await outboxKeys()).toEqual([OTHER_ROW.key]);
    expect(sdk.calls.init).toBe(1);
    expect(hub.reach).toBe('offline');
  });

  it('dropping a write by key leaves a row another game queued under that key', async () => {
    await seed([OTHER_ROW, NOBU_ROW]);
    resetHub(hub);
    await hub.init();

    expect(await hub._failWrite(hubError('daily_ticket_cap'), OTHER_ROW.key)).toBe(true);
    expect(await hub._failWrite(hubError('daily_ticket_cap'), NOBU_ROW.key)).toBe(true);

    expect(await outboxKeys()).toEqual([OTHER_ROW.key]);
  });

  it('a row with no gameId is never treated as nobu', async () => {
    const legacy = { ...OTHER_ROW };
    delete legacy.gameId;
    await seed([legacy, NOBU_ROW]);
    sdk.initError = hubError('daily_ticket_cap', 'daily cap');
    sdk.initErrorOnce = true;

    resetHub(hub);
    await hub.init();

    expect(await outboxKeys()).toEqual([legacy.key]);
  });
});

describe('scoped hub outbox (SDK 0.13.0)', () => {
  beforeEach(() => { outbox = OUTBOXES[0]; });

  // Rows are keyed by (player, game, key), so another game can hold a row under nobu's key.
  it('forgetting a key deletes the nobu row and leaves another game row under the same key', async () => {
    const twin = { ...OTHER_ROW, key: NOBU_ROW.key };
    await seed([twin, NOBU_ROW]);
    resetHub(hub);
    await hub.init();

    expect(await hub._failWrite(hubError('daily_ticket_cap'), NOBU_ROW.key)).toBe(true);

    expect(await outboxKeys()).toEqual([twin.key]);
    const db = await openOutbox();
    const left = await new Promise((resolve) => {
      const read = db.transaction('writes').objectStore('writes').getAll();
      read.onsuccess = () => resolve(read.result);
    });
    db.close();
    expect(left.map((row) => row.gameId)).toEqual(['hpos10i']);
  });
});

// SDK 0.16.1: a browser that blocks site data may neither open nor refuse IndexedDB. The SDK gives up after 2 s.
describe('a hub outbox that never answers', () => {
  it('a refused reward and a refused init still settle, and later calls do not wait again', async () => {
    let answer;
    const silent = new Promise((resolve) => { answer = resolve; });
    vi.stubGlobal('indexedDB', { databases: () => silent, open: () => ({}) });
    resetHub(hub);
    await hub.init();
    const settled = (work) => Promise.race([work.then(() => true), new Promise((resolve) => { setTimeout(resolve, 6000, false); })]);
    try {
      expect(await settled(hub._failWrite(hubError('daily_ticket_cap'), NOBU_ROW.key))).toBe(true);
      const from = Date.now();
      expect(await settled(hub._failWrite(hubError('daily_ticket_cap'), NOBU_ROW.key))).toBe(true);
      expect(Date.now() - from).toBeLessThan(500);
      sdk.initError = hubError('daily_ticket_cap', 'daily cap'); sdk.initErrorOnce = true;
      resetHub(hub);
      expect(await settled(hub.init())).toBe(true);
      expect(hub.reach).toBe('offline');
    } finally { answer([]); await new Promise((resolve) => { setTimeout(resolve, 0); }); }

    // The database answers again: nobu uses it again.
    vi.stubGlobal('indexedDB', new IDBFactory());
    outbox = OUTBOXES[0];
    await seed([OTHER_ROW, NOBU_ROW]);
    expect(await hub._failWrite(hubError('daily_ticket_cap'), NOBU_ROW.key)).toBe(true);
    expect(await outboxKeys()).toEqual([OTHER_ROW.key]);
  });
});
