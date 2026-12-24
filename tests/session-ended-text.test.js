// Which of the hub's sentences the game shows when the session is over (SESSION_ENDED_TEXT, hub SDK 0.17.0).
// With stand-ins for the SDK's state and words, so all of it is held with every SDK that is vendored.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../src/hub/nextSdk.js', async () => ({ ...(await import('./sdkLater.js')).later, SESSION_ENDED_TEXT: { saved: 'saved', device: 'device', loaded: 'loaded' } }));
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { Game } from '../src/game/game.js';
import { SAVE_TEXT } from '../src/story/script.js';
import { readyHub, resetWorld } from './helpers.js';

beforeEach(async () => { resetWorld(); await readyHub(); });
afterEach(() => vi.restoreAllMocks());

it.each([
  ['saves go on, and there is no problem with them', { savesContinue: true }, 'synced', 'saved'],
  ['saves go on, but the last one did not arrive', { savesContinue: true }, 'offline', 'device'],
  ['saves go on, but the last one was refused', { savesContinue: true }, 'error', 'device'],
  ['the player signed out while the page was open', { savesContinue: false }, 'error', 'device'],
  ['the page loaded after signing out', { savesContinue: false, atLoad: true }, 'local', 'loaded'],
  ['the page loaded after the session ran out, and could not save yet', { savesContinue: true, atLoad: true }, 'offline', 'device'],
])('%s', (_, state, sync, words) => {
  hub._sdk = { ...hub._sdk, sessionState: () => ({ status: 'ended', reason: 'closed', ...state }) };
  vi.spyOn(save, 'sync').mockReturnValue(sync);
  expect(hub.sessionOver().text).toBe(words);
});

// "On this device" would be wrong where the browser keeps nothing (private mode, storage full).
it.each([
  ['the hub has all of it', { savesContinue: true }, 'synced', 'saved', SAVE_TEXT.noteHub],
  ['the last save did not arrive', { savesContinue: true }, 'offline', SAVE_TEXT.ended, SAVE_TEXT.noteHub],
  // The hub takes no more saves either, so signing in brings nothing of it to the account.
  ['the player signed out', { savesContinue: false }, 'error', SAVE_TEXT.endedUnsaved, SAVE_TEXT.noteLocal],
  ['the page loaded after signing out', { savesContinue: false, atLoad: true }, 'local', SAVE_TEXT.endedUnsaved, SAVE_TEXT.noteLocal],
])('in a browser that cannot save: %s', (_, state, sync, words, note) => {
  hub._sdk = { ...hub._sdk, sessionState: () => ({ status: 'ended', reason: 'closed', ...state }) };
  vi.spyOn(save, 'sync').mockReturnValue(sync);
  vi.spyOn(save, 'storageOk').mockReturnValue(false);
  vi.spyOn(save, 'owner').mockReturnValue(state.atLoad ? { kind: 'device' } : { kind: 'account', playerId: 'player-1' });
  expect(hub.sessionOver().text).toBe(words);
  const screen = document.createElement('div');
  Object.assign(Object.create(Game.prototype), { state: 'title', titleSel: 0, ui: { screen, setScreen: (html) => { screen.innerHTML = html; } } })._drawTitleMenu();
  expect(screen.textContent).toContain(note);
});
