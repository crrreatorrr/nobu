import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// File sha256 of metaverse-hub-sdk-0.2.0-4d917b6.tgz. This is the tarball
// bytes of the older hub 4d917b6 package, not the content manifest below.
const REFERENCE_TARBALL_SHA256 = '634de052798c2b3036bb5644df45ab3c29c43b6a4ef2a66328bd8d3371909681';

// Historical LC_ALL=C content manifests, after maps and sourceMappingURL lines
// were removed:
// 0.2.0 / 4d917b6: a4095e4419c85c63f36f7ee0d871b187d87387085311c1f8e76656a66cd30c9c
// 0.2.0 / 8a5b869 (7e77812): 105b90df36cab2e8e3ca25ab2d5bc53b635d7885efc48791a55216be80b0fd2f
// 0.3.0 / c676fde: f6ae2898ee1023426997fb0b0b520ad8468edfa2d9a16a98568ce21e8242e834
// 0.4.0 / 947ed4c (hub #25 branch, session.claim): 6eaa077ee41377b735b334571cbf3b92446649eba5b3f77d304e916ab8dec016
// 0.4.0-redeem.1 / hub main f88b442: 80c344c55edb429d6b395c320df3a902c7c97019ce162c6d7cb001964993c404
// 0.4.0-redeem.1 / hub 9ce6ade: f88b442 plus the dead-session outbox fix:
//   810a0d205afa87755d257639dad4880d002da8f9e0b3f3dbe960558a1c274bc0
// 0.4.0-redeem.1 / hub 9ce6ade plus the local tidebreaker_belt RELIC_IDS patch:
//   ef1dec9403b182cc74ef4bae387c01e3e887c3e70bef9321e886a70c15d2d20b
// 0.4.0-redeem.1 / hub main 6d7176f (Belt and sproto-fighter upstream, no local patch):
//   af71e57e79fd86f577d6cb47b53af4ccde4471bac2a79e1bbc52fcc3afb939a4
// 0.5.0 / hub 441b7c4 (realtime, ScoreResult, getLeaderboard):
//   7d994bb3744c3d2f59e3bfa6e235b728554b7644a4f4b521b9fb7fd1033b7b76
// 0.5.0 / hub 1c8b72e (early match data kept for the new match handle):
//   1098c5d324331d84e17e6301b601814fd6f3d34ac44580dd7d73419033a1d82b
// 0.6.0 / hub ee187cf (sproto-arcade, breakwater_coin, optional loadSave/writeSave).
// 0.6.0 / hub main 93e4894 (Classic/layout2 trial variants; generated vendor workflow).
//   18018817130d23586ba30db373fafb6244ff730d663588a2ce94f50426bfbf1a
// 0.6.1 / exact merged hub main b8636ee7b222cc39f2a4e18b1ce944276299e52d
// (expanded trial variants and terminal outbox refusals; supported helper output):
//   98b625bac349f83e5afe75491c14d0fe70e8ac63206b8beaafba51d210b6a372
// 0.6.3 / exact merged hub main 5cc4e4809180f5bc0b016301d9222c26a80e6d4c
// (hub #90; classic-script IIFE, global HubSDK):
//   3813f4566254eff06733e0f5f156052116fa3aad6d4fd36b259b86f00da65dd5
//   iife 4ceb36321fc09820c4ef6292b8bd31ebaa198f0a9b90d38bcbd458505222df76
// 0.6.4 / exact merged hub main 2a82e9ec5986fc6eac10d90d4b121dfcb408e9e9
// (hub #117; marina_anchor and dragon_scale):
//   d4da695e6fda1b575ac41ef308d5ef4a862b9d0cdc68b5064385590b6adf9818
//   iife e7626595184dc132e72ffd707c87149b266c7b3933d40670e55eb2fb0a64eda6
// 0.7.0 / hub branch claude/festive-ptolemy-4mg8oe at b9ac308
// (in-game feedback window: installFeedback, feedbackAccess, submitFeedback):
//   05c5a9b2de11d00d921df6c3eb7a2948b1af06d862f0031eeea1baed34a1c476
//   iife 092603b61a3511fbbcaa3b674b16f02b24d581752e1fa1dc69eeb577bc5ae5e8
// 0.7.2 / hub branch claude/nifty-einstein-ptgr08 at 5099cb5 (before hub #183 merged):
//   694fe072045df6abacf63bade9d6fb6d2bcbe982f400cdbe97a93c3b85a30b15
//   iife 770e8e1b41ad1abef33eb0d04ef9c7eec8fda723336e5149a7809d902042013c
// 0.7.2 / hub main c6627e51585a7c0e8006122af54e0e413ca91876
// (hub #183 merged as bb0017c; hub #185 does not change packages/hub-sdk, so the built
// files match 5099cb5 and only the provenance header moved):
//   84545f29559ddb89e4390e43f35e12bbd73619c3ae1174e91f26642e387e9e07
//   iife 770e8e1b41ad1abef33eb0d04ef9c7eec8fda723336e5149a7809d902042013c
// 0.8.0 / hub main b7921f2 (metaverse-hub#187: createProgressStore, hubVisitStarting, cloud save
// limit 16384 bytes), vendored from the hub checkout so the IIFE matches its pin.
//   fdee4cf06b989119fe91393e5cf83f2415d033a3a8529e91d2ada422a8a2f59e
//   iife 833ce281696f9769bd13d284b9d9262957838181cf1ac308358c6b602b21f309
// 0.9.0 / hub main a3d94f9 (metaverse-hub#196: granted_items, otherRelics, keepalive saves,
// one outbox handle, lean sub-path entries), vendored from the hub checkout.
//   7ab851a9f1314e6bce313818f0fe804c378ca226bb75e99f26114123c9f310bf
//   iife d74ffe49c3a59390040e57ad0016d25db194bd68410fbcf5a0e199a1acbe17be
// 0.12.0 / hub branch claude/fix-all-1201 at 7df55b3 (request timeouts, no-session earn result,
// godMode option, HubSdkError.details, send result and reconnect caps), vendored with the hub's
// scripts/vendor-sdk.mjs. The hub branch must merge before this one.
//   3c89d0f5f8c1465beef8a038a076a3cd419a79f685abad20756533923a4c5bd5
//   iife 019543fa747ab0ee238cb38a414e06d94fff396782fe2217733cd4f82d28fc3c
// 0.13.0 / hub main acb0ffb5c375e61ba3c95b91ffcf8f2764bb6cf7 (metaverse-hub#229: save.put
// compare-and-set via ifVersion, save_conflict merge-and-retry in the progress store, flushKeepalive
// with ifVersion, session renew, per-player-and-game outbox `hub-outbox-scoped`), vendored with the
// hub's scripts/vendor-sdk.mjs from a detached worktree at that commit.
//   4090acd59fcfdfad0ef9b51383243ca9b4a11a43f98beb46d21a94608a919804
//   iife 919c33b65db72d0dced04b9217b33acea80825593f5f09634ee3889741ef0e5d
// 0.16.1 / hub b67ac08 (metaverse-hub#257: rewards without IndexedDB, unanswered tickets, the last save
// on exit, empty answers; 0.14.0 dropped the sproto-shooter game id), vendored with the hub's
// scripts/vendor-sdk.mjs.
//   561c83f7b6e10869d63965306bcd1f500f3a102ff741c2f3923b41487ce5634f
//   iife 20816f2b4334afbe63f46001575270cd7f8ce20c89f5bd84369d98b6343fe9d2
// 0.17.0 / hub main 3ef8171c (metaverse-hub#275: signing in, old progress, the end of a session, items and goals),
// vendored with `--with-mock-module`: the tests on the SDK's mock hub need it.
//   6188ad319560c38a4d90bcb9bba533857a48199318a32ec1d9f37c9c1add1d41
//   iife e00f8d989115b9421e9d7ebdd24869c24bd06a110c6425fea3603baf6a0949da
// 0.17.3 / hub main ed8c85a3 (metaverse-hub#309: back in time after a lost connection, everybody who enters a room at
// the same moment is in its list), vendored with `--with-mock-module`.
// The copy in vendor/. A new one changes these four, the content manifest last: it covers VENDOR.md too.
const VERSION = '0.17.3';
const HUB_SHA = 'ed8c85a3';
const CONTENT_MANIFEST_SHA256 = 'ec1040e60bcac48c99abb7efd0e4ee721236d5ec6b0537d0d7b2564590529dc7';
/** File sha256 of dist/hub-sdk.iife.js. */
const IIFE_SHA256 = '43c02d4e36587cf20ed51416d7f19d64da4025467a963808dd23948475d8172c';

function listFiles(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

function stripSourceMapping(file) {
  return fs.readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => !line.includes('sourceMappingURL'))
    .join('\n');
}

// Copy, drop .map files, strip sourceMappingURL lines, then sha256 the
// sorted `sha256  ./path` lines. Never touches vendor/hub-sdk.
function contentManifestSha256(sourceRoot) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-manifest-'));
  try {
    fs.cpSync(sourceRoot, copy, {
      recursive: true,
      filter: (candidate) => !candidate.split(path.sep).includes('node_modules'),
    });
    for (const file of listFiles(copy)) {
      if (file.endsWith('.map')) fs.rmSync(file);
    }
    const lines = listFiles(copy)
      .map((file) => `./${path.relative(copy, file).split(path.sep).join('/')}`)
      // Byte order, matching LC_ALL=C sort. These paths are ASCII.
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((rel) => {
        const hash = createHash('sha256').update(stripSourceMapping(path.join(copy, rel))).digest('hex');
        return `${hash}  ${rel}`;
      });
    return createHash('sha256').update(`${lines.join('\n')}\n`).digest('hex');
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

describe('vendored hub SDK', () => {
  it(`package.json is SDK ${VERSION}`, () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve('vendor/hub-sdk/package.json'), 'utf8'));
    expect(pkg.version).toBe(VERSION);
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    const index = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/index.d.ts'), 'utf8');
    expect(types).toContain('getTicketBalance()');
    expect(types).toContain('sessionCapLeft');
    expect(types).toContain('dailyCapLeft');
    expect(types).toContain('serverTime: number;');
    expect(types.match(/serverTime: number;/g)).toHaveLength(2);
    expect(index).toContain('canonicalGameId');
    // Hub main redeems with custom auth plus the server key, then profile.get.
    // It registers no session.claim RPC, so a vendor that calls one never gets a session.
    const live = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/live.js'), 'utf8');
    const nakama = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/nakama.js'), 'utf8');
    expect(live).not.toContain('session.claim');
    expect(live).not.toContain('session.redeem');
    // A queued write on a closed session must not fail every later init.
    expect(live).toContain('async function rebind(row)');
    expect(live).toContain('deadSession(error)');
    expect(nakama).toContain('Authorization: `Basic ${btoa(`${serverKey}:`)}`');
  });

  it('pins generated provenance and has no source maps or mapping URLs', () => {
    const note = fs.readFileSync(path.resolve('vendor/hub-sdk/VENDOR.md'), 'utf8');
    expect(note).toContain(`- branch: main\n- sha: ${HUB_SHA}\n- package: packages/hub-sdk @ ${VERSION}`);
    expect(note).toContain(`- iife sha256: ${IIFE_SHA256}`);
    const iifePath = path.resolve('vendor/hub-sdk/dist/hub-sdk.iife.js');
    const iife = fs.readFileSync(iifePath);
    expect(createHash('sha256').update(iife).digest('hex')).toBe(IIFE_SHA256);
    expect(iife.toString('utf8')).toContain('global HubSDK');
    const pin = JSON.parse(fs.readFileSync(path.resolve('vendor/hub-sdk/SOURCE.pin.json'), 'utf8'));
    expect(pin).toMatchObject({ version: VERSION, format: 'iife', global: 'HubSDK', iifeSha256: IIFE_SHA256 });
    const files = listFiles(path.resolve('vendor/hub-sdk'));
    expect(files.some(file => file.endsWith('.map'))).toBe(false);
    for (const file of files) expect(fs.readFileSync(file, 'utf8')).not.toContain('sourceMappingURL=');
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(types).toContain('granted_items?: string[];');
  });

  // The trial board (CONTRACT C9/C13): unranked sessions post, and the answer comes back.
  it('submitScore posts from unranked sessions and returns the ScoreResult; getLeaderboard exists', () => {
    const live = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/live.js'), 'utf8');
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(live).not.toContain('active.ranked');
    expect(live).toContain("client.rpc('score.submit'");
    expect(live).toContain("'leaderboard.top'");
    expect(types).toContain('submitScore(boardId: string, value: number, meta?: object): Promise<ScoreResult | void>;');
    expect(types).toContain('getLeaderboard?(');
    expect(types).toContain('export interface ScoreResult');
  });

  // live.js asRelics() keeps only ids isRelicId() accepts. Without the Belt here,
  // profile.get would drop it and the Champion's Crown would never unlock; the same
  // goes for breakwater_coin (0.6.0) and Wizard Hat II. 0.6.4 adds marina_anchor and
  // dragon_scale the same way. They stay outside FOUR_LIGHTS_RELIC_IDS. Hub ships
  // all four, so the vendor tree carries no local patch.
  it('accepts tidebreaker_belt, breakwater_coin, marina_anchor and dragon_scale as relic ids from upstream', async () => {
    const types = await import('../vendor/hub-sdk/dist/types.js');
    expect(types.RELIC_IDS).toEqual([
      'hpos10i_core', 'genesis_shard', 'cones_tip', 'tinubu_crown', 'tidebreaker_belt', 'breakwater_coin',
      'marina_anchor', 'dragon_scale',
    ]);
    expect(types.FOUR_LIGHTS_RELIC_IDS).toEqual([
      'hpos10i_core', 'genesis_shard', 'cones_tip', 'tinubu_crown',
    ]);
    expect(types.isRelicId('tidebreaker_belt')).toBe(true);
    expect(types.isRelicId('breakwater_coin')).toBe(true);
    expect(types.isRelicId('marina_anchor')).toBe(true);
    expect(types.isRelicId('dragon_scale')).toBe(true);
    expect(types.isRelicId('not_a_relic')).toBe(false);
    expect(types.GAME_IDS).toEqual([
      'hpos10i', 'nobu', 'peoples-bitcoin', 'sproto', 'sproto-fighter', 'sproto-arcade',
      'sproto-coop-battle', 'sproto-open-world', 'sproto-racer',
    ]);
    const live = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/live.js'), 'utf8');
    expect(live).toContain("value.filter((item) => typeof item === 'string' && isRelicId(item))");
    const dts = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(dts).toContain('"tidebreaker_belt", "breakwater_coin", "marina_anchor", "dragon_scale"]');
    const vendorNote = fs.readFileSync(path.resolve('vendor/hub-sdk/VENDOR.md'), 'utf8');
    expect(vendorNote).not.toContain('## Local patch');
  });

  // 0.7.0: the feedback window and its two optional HubSdk calls (src/hub/feedback.js uses them).
  it('exports the feedback window and the optional feedback calls', async () => {
    const feedback = await import('../vendor/hub-sdk/dist/feedback.js');
    expect(typeof feedback.installFeedback).toBe('function');
    expect(typeof feedback.feedbackTransportFromSdk).toBe('function');
    const index = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/index.js'), 'utf8');
    expect(index).toContain('installFeedback');
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(types).toContain('feedbackAccess?(');
    expect(types).toContain('submitFeedback?(');
  });

  // 0.7.2: the screenshot draws the page's HTML (menus, HUD, pause panel) over the game canvas.
  // feedback.js loads ./pageShot, which loads ./third_party/modern-screenshot.js on demand.
  it('ships the HTML page capture and its vendored library', async () => {
    const feedback = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/feedback.js'), 'utf8');
    expect(feedback).toContain("from './pageShot'");
    const pageShot = await import('../vendor/hub-sdk/dist/pageShot.js');
    expect(typeof pageShot.capturePage).toBe('function');
    expect(typeof pageShot.loadPageShot).toBe('function');
    const library = await pageShot.loadPageShot();
    expect(typeof library.domToCanvas).toBe('function');
    const dts = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/feedback.d.ts'), 'utf8');
    expect(dts).toContain('overlay?: false |');
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(types).toContain('tickets?: number;');
  });

  // 0.8.0: progress per hub account (src/core/save.js keeps NOBU's progress in one store).
  it('exports the progress store and the 16384-byte cloud save limit', async () => {
    const sdk = await import('../vendor/hub-sdk/dist/index.js');
    expect(typeof sdk.createProgressStore).toBe('function');
    expect(typeof sdk.hubVisitStarting).toBe('function');
    expect(sdk.SAVE_MAX_BYTES).toBe(16384);
  });

  // 0.9.0: exitToHub sends what is still unsynced as a keepalive write (src/game/game.js).
  it('has the keepalive cloud save and the lean sub-path entries', async () => {
    const progress = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/progress.d.ts'), 'utf8');
    expect(progress).toContain('flushKeepalive(): boolean;');
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(types).toContain('keepalive');
    const pkg = JSON.parse(fs.readFileSync(path.resolve('vendor/hub-sdk/package.json'), 'utf8'));
    for (const sub of ['./core', './realtime', './mock', './feedback', './progress', './pb-shop']) expect(pkg.exports[sub]).toBeTruthy();
    const core = await import('../vendor/hub-sdk/dist/entry/core.js');
    expect(typeof core.createHubSdk).toBe('function');
    expect(core.HUB_OUTBOX_DB).toBe('hub-outbox');
  });

  // 0.12.0: src/hub/hubBridge.js relies on the request timeout (a hung init settles) and on the
  // explicit no-session earn result instead of guessing from { balance: 0, capped: false }.
  it('has the request timeout and the no-session earn result', () => {
    const env = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/env.d.ts'), 'utf8');
    const live = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/live.js'), 'utf8');
    expect(env).toContain('requestTimeoutMs?: number;');
    expect(live).toContain("reason: 'no_session'");
  });

  // 0.13.0: the cloud save is compare-and-set (NOBU-ON-005). NOBU's progress store (src/core/save.js)
  // gets it through createProgressStore; src/hub/hubBridge.js reads the scoped outbox.
  it('has save compare-and-set, the conflict reader and the scoped outbox', async () => {
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(types).toContain('ifVersion?: string;');
    expect(types).toContain('version?: string;');
    const progress = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/progress.d.ts'), 'utf8');
    expect(progress).toContain('onRemote?(value: T): void;');
    const sdk = await import('../vendor/hub-sdk/dist/index.js');
    expect(typeof sdk.conflictSave).toBe('function');
    expect(sdk.HUB_OUTBOX_DB).toBe('hub-outbox');
    expect(sdk.HUB_OUTBOX_DB_SCOPED).toBe('hub-outbox-scoped');
    const progressJs = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/progress.js'), 'utf8');
    expect(progressJs).toContain('ifVersion');
  });

  // 0.16.0 / 0.16.1: the last save goes out from exit() itself, and a silent IndexedDB does not hold a reward.
  it('has the before-exit hook and gives up on a silent IndexedDB', () => {
    const live = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/live.js'), 'utf8');
    const types = fs.readFileSync(path.resolve('vendor/hub-sdk/dist/types.d.ts'), 'utf8');
    expect(types).toContain('onBeforeExit?(callback: () => void): () => void;');
    expect(live).toContain('STORAGE_SILENT_MS = 2000');
    expect(live).toContain('needsAnswer: true');
  });

  // 0.17.0: signing in, the question about old progress, the end of a session, items and goals. The tests on
  // the SDK's mock hub (tests/next-*.test.js, tests/shared-items-sdk.test.js) need a copy made with --with-mock-module.
  it('has the hub account, the items and the mock hub', async () => {
    const sdk = await import('../vendor/hub-sdk/dist/index.js');
    for (const name of ['announceEarned', 'beginHubVisit', 'readLook', 'reportGoal', 'usableHere']) expect(typeof sdk[name], name).toBe('function');
    for (const name of ['saved', 'device', 'loaded']) expect(typeof sdk.SESSION_ENDED_TEXT?.[name], name).toBe('string');
    expect(typeof sdk.IMPORT_TEXT?.question).toBe('function');
    const mock = await import('../vendor/hub-sdk/dist/entry/mock.js');
    expect(typeof mock.createMockHub, 'copied without --with-mock-module').toBe('function');
  });

  it(`content manifest matches SDK ${VERSION} after maps and sourceMappingURL are removed`, () => {
    expect(REFERENCE_TARBALL_SHA256).toBe('634de052798c2b3036bb5644df45ab3c29c43b6a4ef2a66328bd8d3371909681');
    const hash = contentManifestSha256(path.resolve('vendor/hub-sdk'));
    expect(hash).toBe(CONTENT_MANIFEST_SHA256);
  });
});
