// The vendored hub SDK (before 0.17.0) has no sign-in, import, session state or goals: then nothing of the
// hub account shows, and nothing about it is sent. tests/next-account.test.js covers the SDK that has them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { beginVisit, reportKennel, signInLabel } from '../src/hub/account.js';
import { ACCOUNT_METHODS } from '../src/game/accountPages.js';
import { LEVEL_DOGS } from '../src/levels/metadata.js';
import { readyHub, resetWorld } from './helpers.js';
import { sdk } from './sdkState.js';

beforeEach(resetWorld);
afterEach(() => vi.restoreAllMocks());

describe('with an SDK from before the hub account', () => {
  const menu = (state) => Object.assign(Object.create(ACCOUNT_METHODS), {
    state, titleMenu: {}, trail: state === 'map' ? { page: 'junction' } : null, drawTrail: vi.fn(), _launchEpoch: 1,
  });

  it.each([['with a session', () => readyHub()], ['without one', () => hub.init().catch(() => {})]])('%s, no menu changes and no page opens', async (_, open) => {
    beginVisit();
    save.data.dogsFreed = Object.fromEntries(Object.entries(LEVEL_DOGS).flatMap(([id, dogs]) => Object.keys(dogs).map((dog) => [`${id}:${dog}`, true])));
    save.write();
    await open();
    expect(signInLabel()).toBeNull();
    expect(hub.sessionOver()).toBeNull();
    for (const state of ['title', 'map']) {
      const g = menu(state);
      expect(g.canSignIn()).toBe(false);
      g.kennelDone();
      for (let i = 0; i < 5; i++) {
        g._launchEpoch++;
        expect(g.accountTick()).toBe(false);
        await new Promise((done) => { setTimeout(done, 0); });
      }
      expect(g._account.notes).toEqual([]);
      expect(g.drawTrail).not.toHaveBeenCalled();
    }
    expect(await save.importOffer()).toBeNull();
    const show = vi.fn();
    expect(await reportKennel(show)).toBe(false);
    expect(show).not.toHaveBeenCalled();
    expect(sdk.calls.event).toEqual([]);
  });
});
