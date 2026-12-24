// The vendored SDK with its own mock hub, for `vi.mock('@metaverse/hub-sdk', ...)`. The mock is in the copy
// when that was made with `--with-mock-module`; without it the tests on it fail (tests/sdk-vendor.test.js says why).
// Apart from hubNext.js because the bridge loads this module: it must not load the bridge.
import * as sdk from '../vendor/hub-sdk/dist/index.js';
import * as mock from '../vendor/hub-sdk/dist/entry/mock.js';

export const next = { ...sdk, ...mock };

/** What stands in for the browser page the SDK is on. */
export const page = { sdk: next, env: {}, visit: {} };
export const mockedSdk = () => ({
  ...next,
  createHubSdk: (opts) => page.sdk.createHubSdk({ ...opts, ...page.env }),
  beginHubVisit: (game, env) => next.beginHubVisit(game, { ...env, ...page.visit }),
});
