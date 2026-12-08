# Vendored @metaverse/hub-sdk

- repo: https://github.com/crrreatorrr/metaverse-hub
- branch: main
- sha: acb0ffb
- package: packages/hub-sdk @ 0.13.0
- built with: `node scripts/vendor-sdk.mjs`
- iife: dist/hub-sdk.iife.js (global HubSDK; classic script, not a CDN import)
- iife sha256: 919c33b65db72d0dced04b9217b33acea80825593f5f09634ee3889741ef0e5d
- source src/createHubSdk.ts: 9a7c9432a19605344d144ab8f441fbe5d6e714c10ee4877805e8921a170537ac
- source src/entry/core.ts: 5e2eb6a22940fa7b08d5140b737fc56149c553eaacd2589ce4a1a140e2b69ee9
- source src/entry/feedback.ts: 583017abb73c657612457bed30032456d56889117feb0b88ef0fcdcac6d163b0
- source src/entry/mock.ts: 5fd227082dbd49d8fca1aed953f716668960c65ac42ac3ae0a6ebb170f2c494e
- source src/entry/pb-shop.ts: e385a2de897bb5551104728df0bd78680f854b3e0af8fd872f9d99608a2f8f5d
- source src/entry/progress.ts: c56d8661876320cda53d91809be0c0bcf12a9abc9aa15f137ebe64abfea2b9a9
- source src/entry/realtime.ts: 742a6b0d9cc7fe3e925b969f9a7bba11cf5b5e97b6f95e1376a48230b3b1ce78
- source src/env.ts: cd559713b22b8a5659d5f96b0dfbf7ad1d6c1b5cd30d57d0d3dc6b78e256ea4f
- source src/errors.ts: 885c1dd609c6b4ece7ea507bb62cff3e291e187d7173790595acb9fa4b29bcb3
- source src/events.ts: 584d264acb48d7e63746bc63b56767577dd4370a0b5fbdf4ddd73fc0fd2b9f64
- source src/feedback.ts: 3ee200cafc7d07ca4b0c995a56a0d3ef5a6046e262fc62c7aef0bb903e83cf67
- source src/index.ts: 724cb5fa2edc0ad45a91ac44421e8442c6c7d50a76c6886d120af24fc00a9030
- source src/live.ts: aedb41d2a320a5513e998b8ff20125ed2efc02c614620cbafdd412d6aa608390
- source src/nakama.ts: f946cc1c16ab883c6315cb855eb18f059d19e2d1eed1972333e1dbd8454ebfa7
- source src/pageShot.ts: 8e562aa07991d5b716d9f83aa2f659dbd43782b5b6e063d411895f52dfc84af9
- source src/pbShop.ts: 3bbeff5bcf3b6e2c724409eadce9907432e1e52b02988938ff5e6f2ebdfe0faf
- source src/progress.ts: aaae17c2cbe875cfc9d913620fcd223be6cf464c20f8f3c439dc0e76d4fd1e8d
- source src/realtime/chatRules.ts: 26913facb5c4c28c0a3529a4ecb6a3a50fadfe067736c74fb571184a9aa81b0e
- source src/realtime/client.ts: 39449c78cb0fc3c37d103db4d233b5b96d94e30fe3d1d16161badadbf2777a49
- source src/realtime/friends.ts: d2b309fca509ab6e46def7d4be20e470d7d932f6eacef63287ce7697225f86ef
- source src/realtime/mock.ts: e476f22d8c78c0b1e0dc5cb0e7fc553bfd3534dd22d45920aeb903c8dfa049a7
- source src/realtime/protocol.ts: 9f25c52103c82110eb518043395fed92a71f5c713f70c6e7369072ce988ea14e
- source src/realtime/types.ts: 8783fdfb718b6937bf0fae5e9b0c5d909b163fca23efcb83795828213812c66b
- source src/save.ts: a42acd5274896cc6e4eb4a6324e61f8f1b82befd2fa6f0ba93345dc7d7c5db20
- source src/storage.ts: b7166f7c52bf726a24fdedfe712b869099bce10056344dd8a28f989f93904003
- source src/third_party/modern-screenshot.d.ts: 22372ef230b98655ee2597c8c741d75e397405f22dbb5c2f45521e6fe9950056
- source src/third_party/modern-screenshot.js: c1d44ba7cf8a296754c7013a12c79266235550b0564d17487a76e006f8472721
- source src/ticket.ts: b01e1635c7031dd0e6855ecb22b99af1654395c41f0296863b627a31ded41033
- source src/types.ts: 0b7997e3fee23b8cb1b166a601aeef7f0af1e607a8ac1205c10610a7a1717131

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
