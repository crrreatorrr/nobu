// Which of the hub's sentences the game shows when the session is over (SESSION_ENDED_TEXT, hub SDK 0.17.0).
// With stand-ins for the SDK's state and words, so all of it is held with every SDK that is vendored.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/hub/nextSdk.js', async () => ({ ...(await import('./sdkLater.js')).later, SESSION_ENDED_TEXT: { saved: 'saved', device: 'device', loaded: 'loaded' } }));
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { readyHub, resetWorld } from './helpers.js';

beforeEach(async () => { resetWorld(); await readyHub(); });
afterEach(() => vi.restoreAllMocks());

it.each([
  ['saves go on, and there is no problem with them', { savesContinue: true }, 'synced', 'saved'],
  ['saves go on, but the last one did not arrive', { savesContinue: true }, 'offline', 'device'],
  ['saves go on, but the last one was refused', { savesContinue: true }, 'error', 'device'],
  ['the player signed out while the page was open', { savesContinue: false }, 'error', 'device'],
  ['the page loaded after signing out', { savesContinue: false, atLoad: true }, 'local', 'loaded'],
])('%s', (_, state, sync, words) => {
  hub._sdk = { ...hub._sdk, sessionState: () => ({ status: 'ended', reason: 'closed', ...state }) };
  vi.spyOn(save, 'sync').mockReturnValue(sync);
  expect(hub.sessionOver().text).toBe(words);
});
