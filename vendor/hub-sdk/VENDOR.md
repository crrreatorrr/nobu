# Vendored @metaverse/hub-sdk

- repo: https://github.com/crrreatorrr/metaverse-hub
- branch: main
- sha: ed8c85a3
- package: packages/hub-sdk @ 0.17.3
- built with: `node scripts/vendor-sdk.mjs --with-mock-module`
- iife: dist/hub-sdk.iife.js (global HubSDK; classic script, not a CDN import)
- iife sha256: 43c02d4e36587cf20ed51416d7f19d64da4025467a963808dd23948475d8172c
- source src/createHubSdk.ts: 1cb57a4fcc63f0d0a8e18f3af22f94b436411aa4191264430ddce28f49d7c0d0
- source src/earnRules.ts: c0ae1a0a2f6247e43d2a1adb9dcf708207c9cdfbff0b65a4c81eb4c46054286a
- source src/entry/core.ts: 4e1f7db7e64ad395f21da1292ed83c5aaaf6e00b790ee6b5dbda71dff2f2d3e0
- source src/entry/feedback.ts: 583017abb73c657612457bed30032456d56889117feb0b88ef0fcdcac6d163b0
- source src/entry/inventory.ts: 799d7011d3f7f9f90a43c3eef5235ec05c75190372fa141d023d0665d0602cbb
- source src/entry/mock-realtime.ts: 0ed39597664e464980eafbd8aeeeda4014734a01018417219a9a7c8a9e478b12
- source src/entry/mock.ts: 0b59286623d680eb70dcdd287e8735d8c3fa829ecbb020cdc0e4b48ca1f07ed1
- source src/entry/pb-shop.ts: e385a2de897bb5551104728df0bd78680f854b3e0af8fd872f9d99608a2f8f5d
- source src/entry/progress.ts: 3946f840675d32ef7fa570338b4871f066a46adf0544ac89808aa8e75eb24dfb
- source src/entry/realtime.ts: 742a6b0d9cc7fe3e925b969f9a7bba11cf5b5e97b6f95e1376a48230b3b1ce78
- source src/entry/social.ts: 3ecf4cbe7a853c20d943515f906b61d9e1393a98100a3727a8c3787c1c4f5aef
- source src/entry/touch.ts: 8ddef6d7062ba4897722f799a8ce6f29f37af17f7f1ce68d9e6493a8cbf8c6f7
- source src/env.ts: 4b40a6bfc9e432e345fd069c700c64cb536abff1256d37d601c6dc2f5ca2b8d1
- source src/errors.ts: e6c4c7258c5d11dcf0313326cc4164e5f8de72020d8d7ed92a965c3649601c45
- source src/events.ts: 3a4c23fe8aee7e9137de4cef54de9342af7da915c8c51214bacb8b9cfcd1bb09
- source src/features.ts: 506639b64be4d01308569b31ff39689c5944ba07ffc17e1f3a705d195fe3f863
- source src/feedback.ts: e83f14f60f549f281e62364a077fee654f90c84f67d5217adffe27f2d4b589a5
- source src/index.ts: 3a409298ff8fa53183d3ba2582da3bf585690f964a4cca5bcbbe8425f995597c
- source src/inventory.ts: ca94553b391c9695f8eb26d771e4c176e89e882a0836654b8fcf696e6030af19
- source src/live.ts: fbac3fa262a6be05e1f8fba8730547e1c4f61c92e4e0e424f06e478eb8662655
- source src/liveFeatures.ts: c46e45a2e135e2e2d2d3a29e7006933ff4efa25e4c074341d2ba7601ede13679
- source src/mock/core.ts: 980f6e70b154a5df1284ed52ad0c2fc28216e5a64dddcd13a408f0c646aced8a
- source src/mock/ghosts.ts: 54834720e2b6f99c5c2851c253b9ed734e1ab6674eec10f588c36eb5f0dd60d5
- source src/mock/hub.ts: cc8b30c98756f7f42eadbe33c0ae8adb114c88c4411e5aaa319167b0073a4515
- source src/mock/identity.ts: 02ddb6098520683d092d89fa3dc274699e4618bd7045b42e50895fcf13251554
- source src/mock/items.gen.ts: 66cfbc4cc169ca9afe977340b491922e9aba2e0d219c4789fa48c88441156029
- source src/mock/items.ts: 504113b8e4b51355e6377c43b044a40e71dc5222597db9c078fbf68922ba55e2
- source src/mock/refuse.ts: 7ae0696c69483072fe17bebde1f980e062ea7c63ca93baa201c879fa6732d77a
- source src/mock/social.ts: 573869b9047c0551eb2238ccbf3418cdd22be8dc199e9432aba84aa0905937ee
- source src/mock/types.ts: 8486b8924f17ce1a4ee221353535463a7437a8a2ce82ebfae164e507363f8ed1
- source src/nakama.ts: 2d30da33e97ec945e2dd507862e31b4a313381b1dc0a54f63da0175b0c282d57
- source src/pageShot.ts: 4ab24429ab5bba0c4c4c98c70ee6873d1430ff8ba176202eb8492c23ffe245cf
- source src/pbShop.ts: 3bbeff5bcf3b6e2c724409eadce9907432e1e52b02988938ff5e6f2ebdfe0faf
- source src/progress.ts: 8f726bf49f72b1d1dc7502e1c6c711b29e954f6fa66a53e6dfc80e3bb7130635
- source src/progressImport.ts: 244474d5a63e8f141869fae2e677fe7e02f2dfce17acef96aeed090f0dc0a5f6
- source src/realtime/chatRules.ts: 26913facb5c4c28c0a3529a4ecb6a3a50fadfe067736c74fb571184a9aa81b0e
- source src/realtime/client.ts: 674d5bf0d7a4767db208fd37fab2392abc3bc49653e3141cdd3f40982faa963f
- source src/realtime/friends.ts: 961e61bbcc8c01ecbfa32416010a8d20d3f1dd6651db137bfd167926ea4d98ec
- source src/realtime/mock.ts: 135401c1dc596707da5907f4ff9b2cf3520658001f6335353a674b6aa98627ef
- source src/realtime/protocol.ts: 9f25c52103c82110eb518043395fed92a71f5c713f70c6e7369072ce988ea14e
- source src/realtime/types.ts: 5960b72779949584b62fa982d30eb940377e98c5fbc3e1cca6db71505e82baa1
- source src/registry.gen.ts: 337ea79226671207f414f017296d352548e857f6ef4cac5c1578387694bb9c58
- source src/save.ts: a42acd5274896cc6e4eb4a6324e61f8f1b82befd2fa6f0ba93345dc7d7c5db20
- source src/sessionState.ts: 348ae5017e8e6e5d2b63d8a6efa9846ee31ec76e6978f7cb629c9637e14e4be9
- source src/social.ts: 663aa502201941c515b81e8312c3a23c3ffca3bfb8853731b3938484acd607d6
- source src/storage.ts: 8fdabe80ed5857386073b653e15644825f7729a1dae9b4a26a8a2dfcdcff86aa
- source src/third_party/modern-screenshot.d.ts: 22372ef230b98655ee2597c8c741d75e397405f22dbb5c2f45521e6fe9950056
- source src/third_party/modern-screenshot.js: c1d44ba7cf8a296754c7013a12c79266235550b0564d17487a76e006f8472721
- source src/ticket.ts: 4bad5152d63d7848b574c76a8ed6229a22878be2f5af4ace668ecfe8f8526477
- source src/touch/buttons.ts: cfc3d214157464d2eddaa4ee1382c49d335d71f8643ab23aba952b4746bf2ccb
- source src/touch/device.ts: 4692bd1b3459f144ce063d71314b5a5a90d1074bb64941f04f8c33933346912f
- source src/touch/dom.ts: 528b83a24d071ed17ee617677df7ab0869afb1bf778ff7484763d48c53fe0df6
- source src/touch/fullscreen.ts: 99ac415573c8da2fb0cf8f1f083ca867088838902b0b5354eecda69507055cf7
- source src/touch/graphicsHint.ts: e6fc41bcb89cfef293483d2971cb5dda50d8292330019442d53fa3d2bc975432
- source src/touch/keepAwake.ts: 1d7ee88903d6426e6976efc270044a1a4a6855b040fbaa3c1f9d705c209276ed
- source src/touch/pointers.ts: 1dd47783ff341d9040807883eea7462d1d8bc1f9e190d07783d73ce22d47ab54
- source src/touch/rotate.ts: e654176201465ae029166540af5e9d04d08812ae2519d0fd1ac001755cc5f55d
- source src/touch/safeArea.ts: 8c3b60a65ca8a39aaf49573cc8cc83a4670d14203b300a661756a1095842d02b
- source src/types.ts: 26d168174c0d5946629739136155ad88df74fbd3c70f838c8dba491211e81aef
- source src/visit.ts: 0a0f847a7fd14723ba12b6e7404dbada245ebaaabaf9e5407c78d3c7fe340f21

Layout matches the previous vendor tree (`package.json`, `README.md`, `dist/**/*.js`, `dist/**/*.d.ts`, now with the `dist/realtime/` folder). No source maps are included, and `sourceMappingURL` lines are stripped.

Ticket redeem is `authenticateCustom` (`t:` + ticket, create=false) with the Nakama server key as Basic auth, then `profile.get`. Later calls send only the session token.

The previous vendor tracked hub #25 at 947ed4c, which redeemed without the server key and then called a `session.claim` RPC. The merged hub server registers no such RPC, so every redeem failed and NOBU ran with no hub session: Tickets were not banked and the Cone relic was never sent.

9ce6ade also keeps a queued write on a closed session from failing every later `init`. The same player's next session for the same game re-sends it; a row no live session can carry stays queued instead of rejecting init.

Re-sync this tree to hub main whenever packages/hub-sdk changes. Hub main includes the 9ce6ade outbox fix and `tidebreaker_belt` in `RELIC_IDS` (b065668), so the earlier local patch is gone.

0.5.0 adds what the trial board needs: `submitScore` no longer drops unranked submits (the server decides) and resolves a `ScoreResult`, and the optional `getLeaderboard` reads `leaderboard.top`. NOBU's score queue (`src/hub/scoreQueue.js`) keeps a row when `submitScore` resolves nothing, so an older tree degrades to "queued", and the map hides the world record when `getLeaderboard` is missing.

0.6.0 adds the `sproto-arcade` game id, the `breakwater_coin` relic id (it unlocks NOBU's Wizard Hat II; older trees dropped it from `profile.relics`), and the optional `loadSave` / `writeSave` cloud-save calls, which NOBU does not use yet.

0.7.0 adds the in-game feedback window (`installFeedback`, `feedbackTransportFromSdk`, and the `feedbackAccess` / `submitFeedback` calls). NOBU's adapter is `src/hub/feedback.js`.

0.7.1 adds the optional `tickets` field to `EventResult` (Tickets the server credited for an event). NOBU does not read it yet.

0.7.2 fixes the feedback screenshot, which used to copy only the game canvas, so reports showed the 3D scene without the menus, HUD or pause panel. The window now draws the page's HTML over the canvases (`dist/pageShot.js`, using modern-screenshot 4.7.0, MIT, vendored as `dist/third_party/modern-screenshot.js` and loaded on demand). NOBU's adapter keeps `canvases: () => [game.canvas]` and passes no `overlay`, so the HTML is drawn. From the canvas copy until the window opens, the game draws no new frame (`game.still`): in a software renderer a frame took about a second and starved the HTML's font and image fetches, which the SDK limits to 1 s each. `index.html` loads the Google Fonts stylesheet with `crossorigin="anonymous"`, or the screenshot's text falls back to a system font. This tree was vendored from hub main `c6627e5` (`c6627e51585a7c0e8006122af54e0e413ca91876`) after metaverse-hub#183 merged as `bb0017c`. Hub #185 is on that main and does not change `packages/hub-sdk`, so the built files match the earlier 5099cb5 pin apart from this header.

0.8.0 adds `createProgressStore` and `hubVisitStarting` (progress per hub account, synced through the cloud save) and raises the cloud save limit to 16384 bytes. NOBU keeps its progress in one store (`src/core/save.js`). This tree was vendored from hub main `b7921f2` after metaverse-hub#187 merged, running `scripts/vendor-sdk.mjs` from the hub checkout so the IIFE matches `SOURCE.pin.json`. The built files are the same as the earlier `c9d01b3` branch vendor; only this header moved.

0.9.0 returns `granted_items` from the live `reportEvent`, keeps Relic ids newer than the SDK in `otherRelics` / `grantedOther` (with one warning) instead of dropping them, adds `writeSave(data, { keepalive: true })` and `ProgressStore.flushKeepalive()`, opens the `hub-outbox` IndexedDB once per page, and adds lean sub-path entries (`/core`, `/realtime`, `/mock`, `/feedback`, `/progress`, `/pb-shop`, under `dist/entry/`). `exitToHub()` still waits at most 800 ms for `save.flush()`, then calls `save.flushKeepalive()` (feature-detected) right before `hub.exit`, so progress still unsynced when the cap runs out outlives the page. NOBU keeps importing the root entry: Vite already tree-shakes it, and the sub-paths built the same `hub-sdk` chunk (70.11 kB against 70.12 kB). The whole tree is kept as `scripts/vendor-sdk.mjs` writes it, `hub-sdk.iife.js` and `dist/realtime/` included: the root entry imports `realtime/`, tests import `dist/index.js`, and neither file reaches `dist/`. 0.9.0 has no public outbox read or delete call (only `HUB_OUTBOX_DB`), so `src/hub/hubBridge.js` still reads and deletes its own rows itself; it opens the database without a version, so it does not trigger the SDK's `versionchange` reopen. This tree was vendored from hub main `a3d94f9` after metaverse-hub#196 merged, running `scripts/vendor-sdk.mjs` from the hub checkout so the IIFE matches `SOURCE.pin.json`.

0.13.0 (metaverse-hub#229) is backward compatible. `save.put` takes `ifVersion` and the server answers `save_conflict` with its current copy when the save changed since it was read; `createProgressStore` sends the version it merged with, merges the winning copy on a conflict and writes again, and `flushKeepalive()` sends the last synced version too, so two devices on one account no longer lose each other's progress in the cloud (NOBU-ON-005; `tests/save-cloud-cas.test.js`). NOBU's `src/core/save.js` needed no change, and does not use the new `onRemote` option: it already merges every store change into its working copy through `subscribe`. The SDK now queues unacked writes in the `hub-outbox-scoped` IndexedDB (`HUB_OUTBOX_DB_SCOPED`, one row per player, game and key, key path `id`) and only drains the 0.12.0 `hub-outbox` into it at `init`, so `src/hub/hubBridge.js` reads and deletes its own rows in both, matching rows on their `key` and `gameId` fields. A session whose refresh is refused now ends: `loadSave` / `writeSave` reject with `session_closed` and the progress store's `sync()` turns `'error'`; NOBU does not show that yet (NOBU-ON-008). This tree was vendored from hub main `acb0ffb` (`acb0ffb5c375e61ba3c95b91ffcf8f2764bb6cf7`), running `scripts/vendor-sdk.mjs` from a detached worktree of the hub at that commit, so the IIFE matches `SOURCE.pin.json`.

0.16.1 (metaverse-hub#257) is taken straight from 0.13.0 and is backward compatible. What it changes for NOBU: a reward is still sent when IndexedDB is blocked, full or never answers (kept in memory for the page); an empty 200 answer no longer counts as delivered; a ticket whose redeem got no answer goes back into the address, so a reload can sign in; a used ticket resumes the visit this tab still holds; `exit()` sends the progress store's last save itself (`onBeforeExit`), and NOBU's own `save.flushKeepalive()` just before it does not send a second one. `exit()` now also returns to the hub when the session ended mid-visit, but NOBU passes a no-op `assign` and makes the one page change itself. The one NOBU change is in `src/hub/hubBridge.js`: its own reads and deletes in the outbox stop waiting after 2 s too, or a refused reward would hang in a browser whose IndexedDB never answers. 0.14.0 drops the `sproto-shooter` game id, which NOBU never used; `dragon_scale` stays. This tree was vendored from hub commit `b67ac08`, so the IIFE matches `SOURCE.pin.json`.

0.17.0 (metaverse-hub#275) is taken straight from 0.16.1 and copied with `--with-mock-module`: `dist/mock/` and `dist/entry/mock.js` are the SDK's mock hub. NOBU's tests run on it (`tests/hubNextSdk.js`), and no build contains it. NOBU uses for the first time: signing in from the game (`beginHubVisit`, `signIn`), the question about this browser's progress (`importOffer`, `IMPORT_TEXT`), the end of a session (`sessionState`, `onSessionState`, `SESSION_ENDED_TEXT`), items from the other games (`init().worn`, `getInventory`, `equipItem`, `readLook`, `usableHere`) and its own reward (`reportGoal`, `announceEarned`). `getInventory` is never older than the last `equipItem` the hub has confirmed, so `src/hub/sharedItems.js` has no guard of its own.

0.17.3 (hub main `ed8c85a3`, metaverse-hub #309) is taken straight from 0.17.0. No method, type or option
changes, and the game's code stays as it is. After a lost connection the realtime client comes back while
the seat is still held, and at once when the browser is online again. Everybody who enters a room at the
same moment is in its list. `README.md` says what each version brings.
