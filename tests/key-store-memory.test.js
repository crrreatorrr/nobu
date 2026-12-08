// NOBU-ON-007: in a hub session with localStorage full, a clear still pays and the Cone still
// sends its relic. The key store is kept in memory for the page (src/hub/hubBridge.js), so every
// send goes out under the key the attempt was given, once, and a retry reuses that key.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HubEvent } from './hubSdkMock.js';
import { forgetMemoryKeyStores, hub, keyStoreInMemory } from '../src/hub/hubBridge.js';
import { HUB_STORAGE_KEY, levelEndCalls, readHubStore, readyHub, resetWorld } from './helpers.js';
import { creditedEarnTotal, hubError, sdk } from './sdkState.js';

/** localStorage refuses every write, like a full quota. sessionStorage keeps working. */
function fillLocalStorage() {
  const real = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
    if (this === globalThis.localStorage) {
      const err = new Error('The quota has been exceeded.');
      err.name = 'QuotaExceededError';
      throw err;
    }
    return real.call(this, key, value);
  });
}

beforeEach(async () => {
  resetWorld();
  await readyHub();
});
afterEach(() => {
  vi.restoreAllMocks();
  forgetMemoryKeyStores();
});

describe('full localStorage in a hub session (NOBU-ON-007)', () => {
  it('a clear still banks its Tickets under the attempt id', async () => {
    fillLocalStorage();
    const attempt = await hub.beginAttempt(1);
    expect(attempt.ok).toBe(true);
    expect(keyStoreInMemory()).toBe(true);

    await hub.bank(attempt.id, 47, attempt.ok);

    expect(sdk.calls.earn).toEqual(levelEndCalls(attempt.id, 47));
    expect(creditedEarnTotal()).toBe(47);
    expect(readHubStore()).toBeNull();
  });

  it('the Cone still sends its relic event', async () => {
    fillLocalStorage();
    const attempt = await hub.beginAttempt(3);
    await hub.reportBoss(attempt.id, 'cone', attempt.ok);

    expect(sdk.calls.event).toHaveLength(1);
    expect(sdk.calls.event[0]).toMatchObject({ eventId: HubEvent.NobuBossDefeated, data: { boss: 'cone' } });
    expect(sdk.relics.has('cones_tip')).toBe(true);
  });

  it('a retried earn and a second relic report reuse their keys, so one clear is never sent under two', async () => {
    fillLocalStorage();
    const attempt = await hub.beginAttempt(3);
    sdk.earnError = hubError('rpc_failed', 'offline');
    sdk.earnErrorOnce = true;
    await hub.bank(attempt.id, 47, attempt.ok);
    expect(creditedEarnTotal()).toBe(0);

    await hub.bank(attempt.id, 47, attempt.ok);
    await hub.flush();
    const keys = new Set(sdk.calls.earn.map((call) => call.key));
    expect(keys).toEqual(new Set(levelEndCalls(attempt.id, 47).map((call) => call.key)));
    expect(creditedEarnTotal()).toBe(47);

    sdk.eventError = hubError('rpc_failed', 'offline');
    sdk.eventErrorOnce = true;
    await hub.reportBoss(attempt.id, 'cone', attempt.ok);
    await hub.reportBoss(attempt.id, 'cone', attempt.ok);
    await hub.flush();
    expect(new Set(sdk.calls.event.map((call) => call.key)).size).toBe(1);
    expect(sdk.relicGrants).toBe(1);
  });

  it('once storage takes writes again, the kept keys move to disk', async () => {
    const full = fillLocalStorage();
    const attempt = await hub.beginAttempt(2);
    expect(keyStoreInMemory()).toBe(true);
    full.mockRestore();

    await hub.bank(attempt.id, 12, attempt.ok);

    expect(keyStoreInMemory()).toBe(false);
    const store = readHubStore();
    expect(store.attempts[attempt.id]).toEqual({ level: '2' });
    expect(store.earns[attempt.id]).toMatchObject({ amount: 12, acked: true });
    expect(sdk.calls.earn).toEqual(levelEndCalls(attempt.id, 12));
    expect(localStorage.getItem(HUB_STORAGE_KEY)).not.toBeNull();
  });

  it('standalone play with full storage still sends nothing', async () => {
    sessionStorage.clear();
    resetWorld();
    await hub.init();
    fillLocalStorage();
    const attempt = await hub.beginAttempt(1);
    await hub.bank(attempt.id, 15, attempt.ok);
    await hub.reportBoss(attempt.id, 'cone', attempt.ok);
    expect(sdk.calls.earn).toHaveLength(0);
    expect(sdk.calls.event).toHaveLength(0);
  });
});
