// NOBU-ON-005: two devices on one hub account must not lose each other's progress in the cloud.
// NOBU's progress store is the vendored SDK's createProgressStore with NOBU's own model
// (src/core/save.js). From SDK 0.13.0 each write names the cloud version it merged with; the
// server refuses a write based on an older version with `save_conflict` and the current copy,
// which the store merges and writes again. Before, the later writer replaced the cloud copy.
import { describe, expect, it } from 'vitest';
import { createProgressStore } from '../vendor/hub-sdk/dist/progress.js';
import { memoryKeyValue } from '../vendor/hub-sdk/dist/storage.js';
import { HubSdkError } from '../vendor/hub-sdk/dist/errors.js';
import { encodeSave } from '../vendor/hub-sdk/dist/save.js';
import { PROGRESS_KEY, progressModel } from '../src/core/save.js';

/** One player's cloud save with the hub's compare-and-set (`save.put` with `ifVersion`). */
function casCloud() {
  let stored = null;
  let version = 0;
  const snapshot = () => (stored
    ? { data: JSON.parse(stored), updatedAt: version, version: `v${version}` }
    : { data: null, updatedAt: 0 });
  return {
    read: () => (stored ? JSON.parse(stored) : null),
    async loadSave() { return snapshot(); },
    async writeSave(data, opts) {
      if (opts && opts.ifVersion !== undefined && opts.ifVersion !== (stored ? `v${version}` : '')) {
        throw new HubSdkError('save_conflict', 'the save changed', undefined, undefined, undefined, undefined, snapshot());
      }
      stored = encodeSave(data);
      version += 1;
      return snapshot();
    },
  };
}

/** A device's view of the cloud; `beforeWrite` runs once, between this device's read and its write. */
function deviceCloud(cloud) {
  const view = {
    beforeWrite: null,
    loadSave: () => cloud.loadSave(),
    async writeSave(data, opts) {
      const hook = view.beforeWrite;
      view.beforeWrite = null;
      if (hook) await hook();
      return cloud.writeSave(data, opts);
    },
  };
  return view;
}

function device() {
  return createProgressStore({ key: PROGRESS_KEY, model: progressModel, storage: memoryKeyValue(), pushDelayMs: 60_000 });
}

const beat = (level) => (cur) => ({ ...cur, beaten: { ...cur.beaten, [level]: true } });
const beatenIn = (progress) => Object.keys(progress?.beaten || {}).filter((k) => progress.beaten[k]).sort();

describe('cloud save compare-and-set (NOBU-ON-005)', () => {
  it('a write that raced another device merges both instead of replacing the cloud copy', async () => {
    const cloud = casCloud();
    const seed = device();
    await seed.attach(cloud, 'player');
    seed.update(beat(1));
    await seed.flush();
    expect(beatenIn(cloud.read())).toEqual(['1']);

    const viewA = deviceCloud(cloud);
    const a = device();
    await a.attach(viewA, 'player');
    const c = device();
    await c.attach(cloud, 'player');

    // A beats level 4. Between A's cloud read and its write, C beats level 6 and syncs.
    a.update(beat(4));
    viewA.beforeWrite = async () => {
      c.update(beat(6));
      await c.flush();
    };
    await a.flush();

    expect(beatenIn(cloud.read())).toEqual(['1', '4', '6']);
    expect(beatenIn(a.get())).toEqual(['1', '4', '6']);
    expect(a.sync()).toBe('synced');
  });
});
