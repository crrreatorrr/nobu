// Leaving loads the hub page once. The SDK's exit() and the bridge used to navigate one after the other:
// the address only changes when the new page arrives, so the bridge could not see that the SDK had left.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mintMockTicket } from '../vendor/hub-sdk/dist/index.js';
import { hub } from '../src/hub/hubBridge.js';
import { resetHub, resetWorld, SESSION_KEY } from './helpers.js';

// The vendored SDK itself (its browser navigation included), with its own offline hub.
vi.mock('@metaverse/hub-sdk', async () => {
  const real = await import('../vendor/hub-sdk/dist/index.js');
  const { later } = await import('./sdkLater.js');
  return { ...later, ...real, createHubSdk: (env) => real.createHubSdk({ ...env, useMock: true }) };
});

const HUB = 'http://localhost:3000/hub/#from=nobu';
let assign;
beforeEach(() => {
  resetWorld(); resetHub();
  assign = vi.fn();
  const location = { href: 'http://localhost:3000/play/nobu/', pathname: '/play/nobu/', search: '', hash: '', hostname: 'localhost', assign };
  const real = window;
  vi.stubGlobal('window', new Proxy(real, { get: (o, k) => {
    if (k === 'location') return location;
    const v = Reflect.get(o, k, o);
    return typeof v === 'function' && !v.prototype ? v.bind(o) : v;
  } }));
});
afterEach(() => { resetHub(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const went = () => assign.mock.calls.map(([url]) => new URL(url, 'http://localhost:3000/play/nobu/').href);

it('in a hub session: closes the session and navigates once', async () => {
  window.location.hash = `#t=${await mintMockTicket({ game: 'nobu', playerId: 'player', ranked: false, now: Date.now() })}`;
  await hub.sdk.init('nobu');
  expect(sessionStorage.getItem(SESSION_KEY)).toBeTruthy();
  hub.exit('exit_to_hub');
  expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  expect(went()).toEqual([HUB]);
});

it('without a session, where the SDK does not navigate, still leaves once', () => {
  hub.exit('exit_to_hub');
  expect(went()).toEqual([HUB]);
});

it('an SDK exit that fails still leaves once', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  hub.sdk.exit = () => { throw new Error('broken'); };
  hub.exit('exit_to_hub');
  expect(went()).toEqual([HUB]);
});

it('an SDK that cannot be created still leaves once', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(hub, 'sdk', 'get').mockImplementation(() => { throw new Error('no storage'); });
  hub.exit('exit_to_hub');
  expect(went()).toEqual([HUB]);
});
