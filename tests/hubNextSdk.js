// The SDK with its own fake hub, for `vi.mock('@metaverse/hub-sdk', ...)`. `createMockHub` comes with SDK
// 0.17.0, so a test that needs it skips itself while an older SDK is vendored, and starts by itself once
// 0.17.0 is in vendor/. Until then a preview can be tried with HUB_SDK_NEXT=<folder of its dist>.
// Apart from hubNext.js because the bridge loads this module: it must not load the bridge.
import { existsSync } from 'node:fs';
import path from 'node:path';
import * as vendored from '../vendor/hub-sdk/dist/index.js';
import { later } from './sdkLater.js';

const own = path.resolve('vendor/hub-sdk/dist');
const folder = [own, process.env.HUB_SDK_NEXT].find((dir) => dir && existsSync(path.join(dir, 'mock/hub.js')));
const load = (file) => import(/* @vite-ignore */ `/@fs${path.join(folder, file)}`);

/** The SDK with the mock hub, or null: `describe.skipIf(!next)`. */
export const next = folder ? { ...await load('index.js'), ...await load('entry/mock.js') } : null;
/** Every SDK the bridge has to work with. The vendored one is there twice once it has the mock itself. */
export const sdks = [['the SDK with the mock hub', next], ['the vendored SDK', vendored]];

/** What stands in for the browser page the SDK is on. */
export const page = { sdk: next ?? vendored, env: {}, visit: {} };
export function mockedSdk() {
  const module = { ...later, ...page.sdk };
  module.createHubSdk = (opts) => page.sdk.createHubSdk({ ...opts, ...page.env });
  if (next) module.beginHubVisit = (game, env) => next.beginHubVisit(game, { ...env, ...page.visit });
  return module;
}
