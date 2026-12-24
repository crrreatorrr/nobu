// The bridge on the SDK's own fake hub. See hubNextSdk.js for when these tests run.
import { forgetMemoryKeyStores, hub as bridge } from '../src/hub/hubBridge.js';
import { resetHub, SESSION_KEY } from './helpers.js';
import { next, page } from './hubNextSdk.js';

export { next, sdks } from './hubNextSdk.js';

export function newHub(sdk = next, options = {}) {
  page.sdk = sdk;
  return next.createMockHub({ HubSdkError: sdk.HubSdkError, ...options });
}

/**
 * Loads the game's page with this fragment: the module state of the bridge starts again, the tab's and
 * the device's storage stay. The bridge reads the session from the browser's own storage, so the mock's
 * page has to use that too. `assign` stays the bridge's own: where it leads is part of what is tested.
 */
export function loadPage(hub, fragment = '', opts = {}) {
  const mock = hub.page('nobu', { ...opts, hash: fragment });
  const { assign, hubUrl, ...env } = mock.env; // eslint-disable-line no-unused-vars
  const { hubUrl: visitHub, ...visit } = mock.visit; // eslint-disable-line no-unused-vars
  page.visit = { ...visit, session: sessionStorage };
  page.env = { ...env, session: sessionStorage, local: localStorage, visit: page.visit };
  forgetMemoryKeyStores();
  resetHub(bridge);
  return mock;
}

/** Comes in from the plaza with a new session and waits until everything that waited has been sent. */
export async function visit(hub, opts) {
  loadPage(hub, await hub.enter('nobu', opts));
  await bridge.init();
}

export const session = () => JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null');
/** Which keys a call was sent under, in order, without repeats. */
export const keysOf = (hub, rpc) => [...new Set(hub.calls(rpc).map((call) => call.body.key))];
/** A call as this tab's session would make it, past the game and the SDK. */
export const asGame = (hub, rpc, body = {}) => hub.client.rpc(rpc, body, { token: session().token });
