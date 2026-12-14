# NOBU — Sound QA audit (step A)

Date: 2026-12-14. Branch `claude/audio-immersive-sound-60da32`. Spec: `~/games/audio-overhaul/AUDIO_SPEC.md`.

The full audit is in three appendices. They have every call site with file:line:

- [qa/01-existing-audio-code.md](qa/01-existing-audio-code.md): engine API, every `audio.play` name and call site, music keys and BPMs, the **music clock contract**, settings, tests that touch audio, size and transfer budgets.
- [qa/02-gameplay-ui-events.md](qa/02-gameplay-ui-events.md): player moves and animation hooks, footsteps and surfaces, rescued dogs and the kennel, enemies, props, pickups, hazards, UI and HUD, and where events flow.
- [qa/03-levels-bosses-story.md](qa/03-levels-bosses-story.md): every level and mode with its biome and ambience ingredients, 3D emitter objects, the five bosses (HP, stages, every attack's tell and impact lines, intro and defeat), cutscenes, and the health model.

## 1. What exists

- **No audio files.** Everything is synthesised with Web Audio in `src/audio/audio.js` (407 lines): 70 one-shot recipes in one `switch` (`play(name, p, {volume})`), plus a 16th-note step sequencer that plays 16 songs from `src/audio/songs.js`.
- **372 `audio.play` call sites** in about 50 files. All 70 names are used. Gameplay calls the engine directly; there is no event bus.
- **Music:** 16 synth songs (`title`, `map`, `level1`–`level6`, `boss`, `finalBoss`, `boss4`, `boss5`, `victory`, `complete`, `gameOver`, `cutscene`). Loops are only 2–8 bars (5–17 s). Two bonus stages reuse other levels' songs (`house` uses `level1`, `cave` uses `level3`). Mecha Bird and Big Cat share `boss`. A boss fight uses one track for every stage.
- **Graph:** music gain and sfx gain feed one `DynamicsCompressor` (−14 dB, ratio 4), then the output. Settings has Music and SFX sliders (persisted in `nobu-saviour-dog-settings-v1`). `visibilitychange` suspends the context.

## 2. What is broken or weak

| # | Problem | Where |
|---|---|---|
| 1 | Every sound is a synth placeholder. Nothing sounds like a dog, a jungle or a factory | audio.js |
| 2 | No ambience in any level. `stage._ambient` (stage.js:409) is the obvious hook, but it plays nothing | — |
| 3 | No spatial audio. About 12 places fake distance with hard gates (`distToPlayer() < 8…18`), so sounds pop in and out | crusher, hammer, outflow, slick, dog whimper, rising water |
| 4 | Short synth music loops; no per-level identity for the bonus stages; no boss stage dynamics, no low-health layer, no ducking under dialogue or pause | songs.js, session.js |
| 5 | Clipping-prone stacks before a soft compressor: explosion, stomp, flop, bossHit; per-frame random explosions on boss death; tally loops that fire many blips in one frame. No voice limiting | audio.js |
| 6 | Pitch argument ignored by 8 recipes and `{volume}` ignored by `tick` and `fade`. `suck`/`gurgle`/`paw` treat pitch as volume | see appendix 1 §7 |
| 7 | **Nobu has no footsteps**, no pant, no idle sounds, no soft or hard landing, no slide end, no zoomies loop, and no distinct long jump | player.js, nobuAnim.js |
| 8 | Player damage never plays `hurt`; it is only used for a bad key binding. A mask loss plays `maskLost`, and an unmasked death goes straight to `death` | player.js |
| 9 | **1-Up plays twice** (`breakables.js:220-221`, plus `session.addLife`) | bug |
| 10 | **Falling into water plays `land`**, not a splash (`player.js:457`) | bug |
| 11 | Rescue barks use `setTimeout`, so they ignore pause. Every bark is the same synth, with no breed variation | dogs.js:131 |
| 12 | Boss defeat animations for the Cat and Titan are silent. The Titan's suction, lights-out and ultimate start are silent. The Cone's rim slam has no impact sound | appendix 3 §2 |
| 13 | The kennel has no sound of its own: no music on entry (it inherits the previous song), and 54 dancing dogs are silent | kennel.js |
| 14 | `audio.muted` is dead code (there is no mute toggle). `setVolumes` jumps gain with no ramp. The scheduler interval never stops. Pause does not duck music | audio.js |
| 15 | Unlock can run from rAF outside a gesture (`game.js:271`); Safari may refuse it. Title activate and settings also unlock | game.js |

## 3. Constraints the new system must keep

1. **The music clock is gameplay-authoritative in Level 5** (and loosely in Level 6). `MarketClock` (`entities/market.js:35`) reads `audio.musicTime('level5')` with a step of `120/SONGS.level5.bpm`. Contract (tests: `music-clock`, `pipeline-clocks`, `props-timing`, `pipeline`, `remix-pipeline`):
   - `playMusic(name)` returns the context start time and does nothing for the same name.
   - `musicTime(name)` returns null unless `name` is current. It is musical seconds since bar 1, never reset on loop, scaled by `setRate`, keeps advancing during pause, and freezes while the tab is hidden.

   **Decision:** keep this transport clock exactly as it is (a virtual transport driven by the song's BPM), independent of whatever actually plays. A generated `mus_level5` must be 128 BPM, E minor, with a loop of a whole number of bars, so it sounds locked to the platforms.
2. **`setRate`** (invincibility ×1.35, gauntlet ×1.08) must keep working. Sample music uses `playbackRate`, which shifts pitch like an old console speed-up.
3. **Test compatibility.** About 40 test files mock `audio` as `{play}`, `{play, musicTime}`, `{play, setRate}` or `{play, playMusic, stopMusic, setRate}`, or spy on the real singleton. So:
   - Gameplay keeps calling `audio.play(name, p, {volume})`; new positional data rides in the options object (`{pos, entity}`) so mocks keep working.
   - The singleton must import cleanly in jsdom, with no fetch or AudioContext on import.
   - `tests/reward-audio`, `music-clock` and `unload-audio` spy on synth internals (`_osc`, `_noise`, `_playStep`). **Decision:** keep the synth engine intact as the fallback layer (manifest `status: synth`). Those tests keep passing because no buffers load in tests.
   - Tests that assert cue names (`chain-runtime`, `queen-powers`, `bird-powers`, `gauntlet-stages`, `complete-tally`, `pipeline-shutter`, `moon-jump`, `river-goal-lifecycle`, `kennel-ui`, `session-retire`, `gauntlet-runtime`) keep the legacy names. New cues are **added**, never renamed.
4. **Jukebox** lists `Object.keys(SONGS)` and `kennel-ui.test` plays `Object.keys(SONGS)[0]`. New song keys are appended at the end only.
5. **No pinned files** in this repo. `AGENTS.md`: branch per task, run `npm test` and `npm run build`.

## 4. Size and transfer budgets

- There is **no automated byte-budget test**. The "budget" tests are gameplay budgets (tickets, chase timing). `tests/asset-tiers.test.js` checks the image/model boot tier.
- Documented targets (`CLAUDE_HANDOFF_OPTIMIZATION.md`): cold boot <1.5 MB and ≤10 requests, <150 MiB decoded. Measured: 5.90 MiB before the title, 11.37 MiB total, 148.9 MiB decoded (images).
- `public/` is about 23 MB. Base path: `/play/nobu/` in dev, `/nobu/` in build; files load from `import.meta.env.BASE_URL + 'audio/...'`.
- **Plan:** nothing audio-related loads before the title. A `boot` scope (UI and core Nobu SFX, about 150 KB of Opus) streams in after the title is interactive. Level, boss and ambience scopes load when a level starts (non-blocking; the synth fallback covers the gap). Music decodes per scope, and leaving a level frees its buffers. This keeps the decoded image budget separate, but decoded PCM is large (60 s stereo at 48 kHz is about 23 MB as float32). So music streams through an `<audio>` element into a `MediaElementSourceNode` instead of being decoded, and only SFX and ambience decode. A new audio allowance is written up in the report.

## 5. Event inventory, summarised

Appendices 2 and 3 have the full list. In short:

- **Player:** jump, long jump, moon jump (charge, ready, launch), double and triple jump, glide (start and loop), land (soft, normal, hard, water), footsteps (surfaces: grass, wood, trail/sand, metal, parquet/tile, rock, grating, carpet in the house), skid, bite (start, hit, miss), slide (start and end), dust dash, zoomies (arm and loop), flop (wind-up, fall, impact), bark, spell bark, air dash and its recharge, hurt (mask, collar, unmasked), coned, trapped, death by type, respawn, victory, idles (scratch, yawn, tail chase, look), and pant (breathing).
- **Dogs:** 4 breeds (shiba, corgi, pug, dalmatian) times rescue reaction, whimper while caged, celebration, zoomies run-off, sparkle vanish, Buddy follower, 54 kennel dogs.
- **Enemies (about 14 types):** see appendix 2 §3. Loops: drone propeller, vacuum bot, yarn ball, coconut roller.
- **World 3D emitters:** steam and bubble stage emitters, fans, crushers, hammers, conveyors, spin drums, toasters, ziplines, rising water, whirlpools, outflows, river and waterfalls, market tickers, glowworm.
- **Bosses:** 5 bosses with 3 stages each (Queen has 4), evolve cinematic, ultimate gauge, about 60 attack tells and impacts (appendix 3 §2).
- **UI:** menu move, confirm, back, pause, dialog blips per speaker, tally ticks, medals, chain, ticket exchange, wardrobe, settings slider preview, trial clock, banners.
- **Hooks with no bus today:** `game.hitFeedback(kind)`, the `session.*` methods (`rescueDog`, `checkpoint`, `setMask`, `onBossPhase`, `onPlayerDeath`, `respawn`…), and the `feedback.breadcrumb` names.

## 6. Levels and bosses (identity targets)

| Context | New music | Ambience bed |
|---|---|---|
| Title | `mus_title` | — |
| Map | `mus_map` | soft island wind and sea |
| Kennel | `mus_kennel` | backyard: birds, distant dogs, wind chimes |
| L1 Bark Jungle | `mus_level1` | jungle birds, insects, palm wind |
| Bonus: Roomba Rush (house) | `mus_ride` | house room tone, clock |
| L2 Scratchpost Canyon | `mus_level2` | dry desert wind, hawk |
| Bonus: Glowworm Grotto | `mus_cave` | cave drips, low drone, underground river |
| L3 Cone Factory | `mus_level3` | machine hum, distant hydraulics, steam |
| L4 Laundry Day | `mus_level4` | washer and dryer hum, fridge, boiler |
| L6 Smog Rapids | `mus_level6` | river rapids, wetland frogs, smog hiss |
| L5 Pump & Dump Pipeline | `mus_level5` (128 BPM, locked) | trading-floor murmur, pipeline hum |
| Boss: Mecha Bird (clifftop) | `mus_boss_bird_p1` / `_p2` | cliff wind |
| Boss: Big Cat (moonlit litterbox) | `mus_boss_cat_p1` / `_p2` | night crickets |
| Boss: Evil Cone (Throne of Shame) | `mus_boss_cone_p1` / `_p2` | void drone and smog |
| Boss: Roomba Titan (living room) | `mus_boss_titan_p1` / `_p2` | room tone and motor hum |
| Boss: Pump Queen (Candle Chart) | `mus_boss_queen_p1` / `_p2` | market crowd and ticker |
| Cutscenes, credits | `mus_cutscene`, `mus_victory` | — |
| Stingers | `stg_level_start`, `stg_level_complete`, `stg_game_over`, `stg_boss_intro`, `stg_boss_defeated`, `stg_rescue`, `stg_new_record` | — |

**Existing music status:** the 16 synth songs are code-sequenced placeholders, not real recorded content. They stay in `songs.js` as the fallback and for the music-clock tests, and the generated tracks replace them for playback. The report flags this for the user (AUDIO_SPEC §2 rule 1).
