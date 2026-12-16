# NOBU — Sound architecture (step B)

Date: 2026-12-14. Branch `claude/audio-immersive-sound-60da32`.

Inputs:
- [SOUND_QA.md](SOUND_QA.md). Its §3 "Constraints" is binding.
- `~/games/audio-overhaul/AUDIO_SPEC.md`.
- **Sound ids, the legacy map and the per-event hooks** come from the step-C files [SOUND_MAP.md](SOUND_MAP.md) and `src/audio/sound_manifest.json`. As of 77a917a they have 319 ids: 315 `new`, 3 `synth` and 1 `existing` (`sfx_boss_heartbeat_loop`, from the shared pack). This document uses those ids and never invents conflicting ones.

This is the plan that four parallel work packages (§13) implement. §13.1 defines the **P1 API**. P2–P4 code against it.

---

## 1. Current state and problems

- All sound is synthesised in `src/audio/audio.js`: 70 recipes in one `switch` in `play(name, p, {volume})` (372 call sites), plus a step sequencer with 16 short songs (`src/audio/songs.js`).
- There are no files in use, no ambience, no spatial audio and no footsteps. Music loops are short, and there are no boss stage dynamics, no ducking and no mute.
- Bugs: the 1-Up plays twice, falling into water plays `land`, rescue barks fire from `setTimeout`, and unlock can run from rAF outside a gesture.
- The music transport is gameplay-authoritative: `MarketClock` (`src/entities/market.js:35`) reads `audio.musicTime('level5')`. (Fixed in 77a917a: `MarketClock` now runs on game time and the music follows it, §6.1.)
- About 40 test files mock `audio` as `{play}`-like objects or spy on the real singleton.
- The full list is in [SOUND_QA.md §2](SOUND_QA.md#2-what-is-broken-or-weak), with file:line in [qa/01](qa/01-existing-audio-code.md), [qa/02](qa/02-gameplay-ui-events.md) and [qa/03](qa/03-levels-bosses-story.md).

Design principle: **add a sample layer under the existing API.** Do not replace the API. Gameplay keeps calling `audio.play(name, p, opts)` and `audio.playMusic(legacyKey)`. New behaviour comes from three places: the manifest and its legacy map, a music director that polls game state, and new options riding in `opts`.

---

## 2. Module layout

| File | Owner | Role |
|---|---|---|
| `src/audio/audio.js` | P1 | Keeps `class AudioEngine` (the synth: recipes, sequencer, transport) and `export const audio`. Adds thin delegating methods (§13.1). The synth is the fallback layer: an entry's `fallback: "synth:<recipe>"` or the legacy name itself. |
| `src/audio/engine.js` (new) | P1 | `class SampleEngine`. Bus graph and limiter, scope loader (fetch, decode, LRU), voice admission and stealing, keyed loops, ducking and hush, ambience bed player, `MusicDeck` (streamed and clock-locked tracks, tone, rate), stats. Created only inside `audio.unlock()`. Its output goes through `setOutput(node)` into the output stage in `audio.js` (§3). |
| `src/audio/voices.js` (new in 77a917a) | P1 | Pure helpers: the voice caps (`GLOBAL_CAP`, `BUS_CAPS`, `GROUP_CAPS`, `LOOP_CAP`), `admit()`, the 15 ms steal fade, the 25 ms default repeat gap, `VariantPicker` and the pitch and gain jitter defaults (§4.3, §4.4). |
| `src/audio/spatial.js` (new in 77a917a) | P1 | Pure helpers: panner settings (inverse rolloff), cull distances, the HRTF budget and the phone and tablet check, and listener and panner placement (§5). |
| `src/audio/manifest.js` (new) | P1 | Imports `sound_manifest.json`. Pure, with no side effects. Exports (§13.1): `MANIFEST` and `SOUNDS` (entries normalised by `normalise()`, §4.6), `ALIAS` (from `legacyMap`), `resolve(name, ctx)` (which applies the `bossRoar` `legacyResolvers` entry with the boss key), `P_MODES`, `GROUP_DEFAULTS` (range, ref, rolloff, minInterval: fields the manifest does not carry; plus `byId` from `minGapMs` and `duckIds` from `duck: "impact"`), `FAMILIES`, `urlsFor(entry)` (`import.meta.env.BASE_URL + entry.files[i]`, `.ogg` or `.m4a` picked by `canPlayType`) and `entriesInScopes(names)`. |
| `src/audio/sound_manifest.json` | step C (generator); P1 may edit | The AUDIO_SPEC §7 format with the §9 field names (§4.6): `music: {bpm, beatsPerBar, bars, loopSeconds}`, `spatial`, `fallback`, `duck`, `minGapMs`, plus nobu's own `pMode`/`pClamp`, `legacySong`, `clockLocked`, `legacyMap`, `legacyResolvers` and `legacyCallSiteOverrides`. P1 may only change `scope` to an array (§9) and fix data. Ids and files belong to the generator. |
| `src/audio/director.js` (new) | P2 | `class MusicDirector`: a pure state machine (injectable `now()` and engine). Holds the context rules for music (§6.2), the boss tension plans, the bed, zone and spot tables (§7), scope selection (§9) and `snapshot(game)`. Registers itself at module top level with `audio.setDirector?.(new MusicDirector())`. It is imported for that side effect by `src/game/session.js`. |
| `src/audio/surfaces.js` (new) | P3 | `SURFACES`, `THEME_SURFACES` and `surfaceFor(stage, body)` for footsteps. Pure. |
| `src/audio/songs.js` | — | Unchanged. It is the synth fallback, the transport BPM source and the jukebox list. New keys may only be appended at the end. |

The listener is not a separate file. `SampleEngine.frame()` places it each frame from the attached game (§5.1).

**Import rules** (they keep the ~40 mocks working):
1. Gameplay files import only `{ audio }` from `audio/audio.js`. Many tests `vi.mock` that module as `{audio:{play}}`, so any other named import breaks them. `surfaces.js` and `director.js` are imported by their own paths.
2. Gameplay calls new methods only with optional chaining (`audio.loop?.(…)`, `audio.setDirector?.(…)`). `play`, `playMusic`, `stopMusic`, `setRate` and `musicTime` are called as today.
3. Nothing in `src/` writes `await audio.*`; a grep test enforces it (§10). Importing `audio.js`, `engine.js`, `manifest.js` or `director.js` under jsdom must not call `fetch`, create an `AudioContext` or touch the DOM.

---

## 3. Bus graph, volumes, mute, ducking

```
 synth sfx recipes ─(this.sfxGain, trim 1.0)────────────────────────┐
 sample voices: src → [panner] → voiceGain → sfx group gain ─────────┴→ sfxBus ──────────────────────┐
     sfx groups (manifest): player │ player_steps │ dogs │ pickup │ prop │ enemy │ world │ boss        │
 synth sequencer ─(this.musicGain, trim 0.5; synth handover fade)──┐                                  │
 MusicDeck slots A/B (MediaElementSource, or BufferSource if clockLocked)┴→ musicTone (lowpass → highshelf)
        → musicDuck (deepest request wins) → musicBus ───────────────────────────────────────────────┤
 stingers (stg_*) ──────────────────────────────────────────────────→ musicBus (after the duck)      ├→ limiter → mute → master → hide fade → destination
 beds A/B (BufferSource loop) → bedFilter → ambienceBus  (+ spot one-shots sfx_amb_*)                ┤   limiter: DynamicsCompressor, threshold −6 dB,
 ui voices (incl. synth dialog blips ui_dialog_blip*) → uiBus (never ducked) ────────────────────────┤   knee 0, ratio 8, attack 3 ms, release 250 ms
 voice voices (vo_boss_*; group boss_voice) → voiceBus (ducks music −6 dB while sounding) ───────────┘
```

Each bus is `duck gain → slider gain → limiter`. Music has a tone stage in front of its duck: low-pass → high shelf → tone gain.

**Output stage.** There is one limiter (AUDIO_SPEC §9: threshold −6 dB, knee 0, ratio 8, attack 3 ms, release 250 ms). Everything after it is a chain of gains, and only the last one connects to `ctx.destination`:

| Node | Owner | Role |
|---|---|---|
| limiter | `engine.js` (`this.limiter`, also `audio.master`) | The only way out of the mixer. Every bus feeds it; the synth trims and the deck reach it through the sfx and music buses. |
| mute | `engine.js` (`masterGain`) | Mute all: 0 or 1, ramped over 30 ms. |
| master | `audio.js` (`_out`) | The Master slider, v². |
| hide fade | `audio.js` (`_fade`) | The hidden-tab fade (below). |

- `audio.js` builds master and hide fade in `_create()` and connects the engine to them with `engine.setOutput(_out)`. If the sample engine fails to build, `audio.js` builds its own synth graph with the same limiter values (`_synthGraph`): limiter → `_mute` → master → hide fade.
- `new AudioContext()` is wrapped in try/catch. If it fails, the game runs silent and the next gesture tries again.

**Unlock** (`audio.installUnlock(window)` in `main.js`; AUDIO_SPEC §9):
- Capture-phase listeners for `pointerdown`, `keydown`, `touchend` and `click` call `unlock()` inside the gesture. **They are never removed**, so the next gesture also resumes a context that iOS stopped after a call or the lock screen.
- `unlock()` creates the context when the page has transient or sticky user activation (`navigator.userActivation`), rebuilds one the browser closed, and asks any context that is not `'running'` to resume (iOS reports `'interrupted'`, not only `'suspended'`). It sends at most one `resume()` per 250 ms, so it never loops.
- **Gamepad:** the engine tick polls pad buttons, and a new press calls `unlock()`. If the browser still does not start audio, `audio.onNeedsGesture(true)` shows a quiet "Press any key or tap to turn on sound" note (`main.js`) until audio runs.
- The context sets `navigator.audioSession.type = 'ambient'` when the type is `'auto'`, so the iOS silent switch is respected. It never uses `'playback'`.
- `play()` returns at once while the context is not running, so a stopped context never queues sounds that would all fire on resume.

**Hidden tab** (`setHidden`, `main.js` `visibilitychange`, `pagehide` and `pageshow`): the hide fade ramps to 0 over 50 ms, then the context is suspended and streamed `<audio>` elements pause. On return, the context resumes if `setHidden` suspended it (or if iOS interrupted it), and the hide fade ramps back to 1 over 150 ms. `tests/unload-audio.test.js` still holds.

- **The synth stays level-identical.** `this.musicGain` and `this.sfxGain` keep their names and become synth trims (0.5 and 1.0) feeding `musicBus` and `sfxBus`.
- **Sliders are v² (AUDIO_SPEC §9).** The save stores slider positions 0..1, and the gain is the position squared. The defaults are music 0.77 and sound effects 0.89 (gains of about 0.59 and 0.79, the old linear 0.6 and 0.8), ambience 0.7 (gain 0.49) and master 1.
- **Sliders** (`src/game/trailMenus.js` `settingsRows('Audio')`, P1):
  - **Master** → the master gain of the output stage. It is separate from Mute all.
  - Music → `musicBus`.
  - Sound effects → `sfxBus`, `uiBus` and `voiceBus`.
  - **Ambience**: save field `ambVol` → `ambienceBus`.
  - **Mute all** is a toggle row: `muted` → the mute gain 0, plus `audio.muted = true`, which also stops new one-shots and loops. The master slider keeps its value.
  - `setVolumes(music, sfx, ambience, master)` ramps with `setTargetAtTime(v, now, 0.03)` instead of writing `.value`, to remove the click.
  - Slider drag plays `ui_slider_tick` on the bus being set (Master ticks on `ui`), throttled to 80 ms.
- **Save** (`src/core/save.js`, P1): `fresh()` has `masterVol: 1`, `musicVol: 0.77`, `sfxVol: 0.89`, `ambVol: 0.7`, `volCurve: 2` and `muted: false`. `sanitize` clamps every volume to 0..1 and sets `volCurve: 2`. All six are in `SETTINGS_FIELDS`.
- **One-time save migration.** Saves from before the v² curve stored linear gains and have no `volCurve: 2`. `readWhole()` converts their `musicVol` and `sfxVol` to `√gain` once and sets `volCurve: 2`, so an existing player hears the same loudness. A save that already has `volCurve: 2` is never converted again (`tests/save-migrate.test.js`).

### Ducking and filtering (keyed requests on each bus's duck gain and the music low-pass)

- **Ducks are keyed, and the deepest wins** (AUDIO_SPEC §9). `engine.duck(key, db, {attack, hold, release, lowpassHz, bus})` sets one key. Each bus takes the minimum dB and the lowest cutoff of its active keys. Ducks never multiply, and one key never overwrites another.
- Repeating a held key that is still active (overlapping voice lines, back-to-back impacts) keeps the deeper dB and the later expiry. `db 0` with no low-pass releases a key.
- **The ui bus is never ducked** (manifest `buses.ui.ducked: false`), and `hush` never touches it either.

| Key | Trigger (polled by the director unless noted) | Music | Other | Attack / release |
|---|---|---|---|---|
| `dialogue` | `game.ui.talking` | −6 dB | — | 30 ms / 300 ms |
| `voice` | Engine: any voice-bus voice (`vo_boss_*`), held for the line's length (`buses.voice.ducksMusicDb`) | −6 dB | — | 30 ms / 300 ms |
| `pause`, `pause_ambience` | `game.state === 'pause'` or `game.held` | −8 dB, low-pass 900 Hz | ambienceBus −10 dB; keep-alive loops fade to 0, with their keep-alive timers frozen | 150 ms / 300 ms |
| `impact` | Engine: one-shots whose manifest entry says `duck: "impact"` (`GROUP_DEFAULTS.duckIds`: `sfx_explosion`, `sfx_impact_heavy`, `sfx_boss_hit`, `sfx_boss_evolve_burst`, `sfx_boss_death_explosion`, `sfx_nobu_flop_impact`, `sfx_boss_shockwave`, `sfx_boss_bird_dive_slam`, `sfx_boss_cone_rim_slam`, `sfx_boss_queen_dump_slam`, `sfx_boss_titan_wall_hit`, `sfx_world_crusher_slam`, `sfx_boss_intro_impact`) | −4 dB, held 250 ms | — | 30 ms / 300 ms |
| `stinger` | Engine: any `stg_*` one-shot, held for its length | −8 dB (`stg_level_complete` and `stg_game_over` fade the deck out over 0.3 s instead) | — | 50 ms / 500 ms |
| `boss_intro` | Director, §6.5 | −18 dB, then out | — | 400 ms |
| `evolve` | `boss.evolving` before the burst | −10 dB, low-pass 8 kHz → 500 Hz over 1.9 s | — | ramp / 300 ms |
| `ult` | `boss.ultReady` while the boss is active and not ulting (§6.5) | −3 dB (plus a −3 dB high shelf through the tone) | — | 300 ms / 300 ms |
| `low_health` | Director, §6.4 | −1.5 dB, low-pass 4 kHz | heartbeat loop | 500 ms / 400 ms |
| `last_hit` | Director, §6.5: the boss's last hit is open | −6 dB, low-pass 5 kHz | — | 1.5 s / 500 ms |
| `dying` | `session.dying` | −10 dB, low-pass 2 kHz | — | 200 ms / 600 ms |
| `hush`, `hush_ambience` | `engine.hush(ms, {keep, …})` (final blow, §6.5) | −30 dB (the director also fades the deck out over 80 ms) | ambienceBus −30 dB; every sfx and voice group except Nobu's own (`player`, `player_steps`) and the `keep` groups (`boss`, `boss_voice`) −12 dB | 10 ms, held `ms` (220 by default), 300 ms release |

---

## 4. One-shots: resolution, voices, variation, `p` and `{volume}`

### 4.1 `audio.play(name, p = 1, opts = {})` resolution order

1. If `!this.ctx || this.muted`, or the context is not `'running'`, return. Tests set `audio.ctx = {}` and still reach the synth.
2. `r = resolve(name, ctx)`:
   - A legacy name goes through `ALIAS`, which is `legacyMap` (14 names, §4.6).
   - `bossRoar` goes through `legacyResolvers`, with `ctx.bossKey = game.session?.def?.bossKey`. It is the only resolver left.
   - A manifest id resolves to itself.
   - An unknown name is a dev-only warning, logged once, and then nothing plays.
3. **Sample path**, taken when `this.x` (the SampleEngine) exists and `x.ready(r.id)` (decoded): `this.x.play(r, p, opts)`. Return.
4. **Synth path**, taken when `r.entry.fallback` is `synth:<recipe>` or the legacy `name` is a recipe: `x.synthVoice(r, opts, …)` runs `_synth(recipe, p, opts)`.
   - The synth voice goes through the engine like a sample: range culling, the voice caps (§4.3), the repeat gap, and an equal-power panner when the entry is `spatial: "3d"` and has a position. The engine swaps `this.sfxGain` for a per-call `GainNode` routed into the entry's group while the recipe runs, so every recipe honours `{volume}`, distance and the mix.
   - The recipes in `VOLUME_AWARE` (`explosion`, `whirr`, `roll` and others) already scale by `volume` internally, so the per-call gain stays at 1 for them. This keeps `tests/music-clock.test.js` exact.
   - `tick` and `fade` honour `volume` (bug #6).
   - If the entry has files but is not decoded yet, the synth fallback plays this once and the decode is queued (§9). An entry whose fetch or decode failed is marked missing for the page and keeps its synth fallback.
5. Otherwise: silent.

In tests no engine exists, so step 4 always runs and `_osc`/`_noise` spies see exactly today's calls.

### 4.2 Options carried in `opts`

`{ volume=1, pos, entity, variant, key, delay=0, bus }`

| Option | Meaning |
|---|---|
| `pos` | `THREE.Vector3` or `{x,y,z}`, copied at call time. Used only when the entry has `spatial: "3d"` |
| `entity` | The panner follows `entity.pos` while the voice lives (used for drones and the chase cat) |
| `variant` | A number (taken mod the variant count) or a resolver key |
| `key` | A new voice with the same key stops the previous one (fade 40 ms) |
| `delay` | Context seconds. Never used for pause-sensitive timing |
| `bus` | Routes this play to another bus's input (the settings slider tick plays `ui_slider_tick` on the bus being set) |

### 4.3 Voice manager (`engine.js`, `voices.js`)

`admit()` checks the limits from the inside out. They nest (id ⊂ group ⊂ bus ⊂ all), so one victim frees a slot in every outer limit too:

| Limit | Cap | When full |
|---|---|---|
| Per id | manifest `maxInstances` (default 4) | steal the oldest voice of that id |
| Per group (`GROUP_CAPS`) | player 8, player_steps 4, dogs 6, pickup 6, prop 8, enemy 10, world 8, boss 12, boss_voice 3, ambience_spot 4; other groups only by their bus | steal the lowest-priority, then oldest, voice of the group, unless it outranks the new sound, which is then dropped |
| Per bus (`BUS_CAPS`) | sfx 28, ui 8, voice 4, spots 4, music (stingers) 4 | the same, within the bus |
| Global (`GLOBAL_CAP`) | 32 one-shots across all buses; 24 on phones and tablets | the same, across everything |
| Loops (`LOOP_CAP`) | 16 keep-alive loops, counted apart from one-shots (§5.4) | the farthest loop stops if the new one is nearer |

- **Admit, then steal** (AUDIO_SPEC §9): `admit()` only picks the victim. The engine stops it after the new sound has passed every check, including the repeat gap, so a sound that is dropped never stops another.
- **Steal fade**: a stolen voice fades linearly to exactly 0 over 15 ms (`STEAL_FADE`) before it stops, so it does not click. A voice replaced by a new one with the same `key` fades over 40 ms.
- **Synth voices count** against the same caps. Each synth fallback is a voice for 0.4 s (`SYNTH_VOICE_LIFE`; recipes run 0.05–0.6 s). A stolen synth voice fades out through its per-call gain.
- **Priority**: manifest `priority`. The scale is boss 90+ > player 70–85 > dogs 65 > enemy 50 > world 40 > ui 30.
- **Repeat gap** (`minGapMs`, AUDIO_SPEC §9): the same id within its gap and within 4 m is dropped. The default is 25 ms (`MIN_GAP_MS`). The manifest sets 90 ms for `sfx_explosion` and `sfx_boss_death_explosion` and 30 ms for `ui_tally_tick`. This fixes per-frame boss-death explosions (`mechaBird.js:712`, `evilCone.js:933`) and tally bursts (bug #5).
- **Node pooling**: each voice is a fresh `AudioBufferSourceNode`, while the gain nodes, panners and voice records are pooled (48 each). The play and frame paths allocate nothing.

### 4.4 Variation

- `variants > 1`: files are `<id>_01 … <id>_NN` (already listed in each entry's `files`).
- The variant is chosen round-robin from a per-id shuffled bag, **never the same as the last one played for that id**. If `opts.variant` is a number, take that index mod n, and bump it by +1 if it equals the last.
- Pitch jitter: manifest `pitchJitter` (0.03 by default, 0.06 for steps and impacts, 0 for UI, music and stingers).
- Gain jitter: ±1.5 dB (`GAIN_JITTER_DB`, AUDIO_SPEC §4), and 0 for the ui and music buses and for stingers. An entry's `gainJitterDb` overrides it.

### 4.5 Mapping `p` and `{volume}` onto samples

- `playbackRate = clamp(p, 0.5, 2.5) × (1 + jitter)`, bounded to [0.25, 4]. Gain is `dB(entry.gainDb) × volume × jitterGain`. Distance attenuation comes from the panner, not the gain.
- Some sounds' `p` never meant pitch. The manifest marks their ids with `pMode`/`pClamp`, and `P_MODES` in `manifest.js` does the same for the legacy names still in `legacyMap`, so naming the id plays exactly what the name did:
  - `'volume'` (gain × clamp(p, 0, 1.5), rate 1 ± jitter): `sfx_chaser_cat_paw` (`paw`) and `sfx_world_outflow_gurgle`.
  - Clamp [0.7, 1.4], for call sites where `p` used to be ignored or extreme (⚠ in qa/01): `sfx_nobu_jump_double`, `sfx_prop_boing`, `sfx_prop_crumble_shake` (`roll`), `sfx_whoosh` (`whoosh`), `sfx_world_water_rise_start` (`suck`), `sfx_world_slick_sizzle_loop` (`sizzle`), `sfx_world_motor_start` (`whirr`), `sfx_boss_intro_impact` (`bossRoar`), `vo_boss_cat_meow`, `sfx_boss_cone_summon` and `sfx_boss_titan_leg_land`.
- The chain pitch (`session.chainSoundPitch` on `break`/`squash`) and the tally pitch stay real pitch.

### 4.6 Legacy names

Callers now name manifest ids. 77a917a moved 151 call sites to ids, and the tests that asserted legacy names now assert the ids (for example `chain-runtime` asserts `('sfx_break_backpack', 1 | 2)`, `moon-jump` asserts `sfx_pickup_chime`). The 70 synth recipes all stay: they are the fallbacks named by `fallback: "synth:<recipe>"`.

- **`legacyMap`** shrank from 70 names to 14. It keeps only the legacy names something still plays: `sizzle`, `jump`, `break`, `bark`, `bossRoar`, `whoosh`, `gust`, `suck`, `stomp`, `paw`, `whirr`, `menu`, `blipLow` and `roll`. Each maps to an id whose `legacy` list contains that name (for example `menu` → `ui_move`, `stomp` → `sfx_impact_heavy`). `resolve('chime')` and the other pruned names now return null.
- **`legacyResolvers`** has one entry, `bossRoar`, resolved at runtime by boss key (`bird` → `vo_boss_bird_screech`, …; default `sfx_boss_intro_impact`). The `laugh` resolver is gone.
- **`legacyCallSiteOverrides`** shrank from 106 entries to 2, the two sites still unconverted: `roll` in `l1CoconutChase.js:32` (→ `sfx_enemy_coconut_roll_loop`, not wired yet) and `blipLow` in `queenArena.js:204` and `pumpQueen.js:566` (→ `sfx_world_alarm_beep`).
- **The allow-list test** (`tests/audio-coverage.test.js`, "names manifest ids at call sites; a legacy name only where LEGACY_CALLS says why"):
  - It greps the first argument of every `audio.play(` call in `src/` for string literals. A literal that is a synth recipe and not a manifest id must have a `file:name` entry in `LEGACY_CALLS`, with a reason. Today there are 17: ten loop synth fallbacks (`gust`, `whirr`, `suck`, `roll`, `sizzle`, §5.4), the three `bossRoar` sites, the three override sites above (`l1CoconutChase.js:roll`, `queenArena.js:blipLow`, and `pumpQueen.js:blipLow`, which `queen-powers` counts three times) and `trailMenus.js:menu`.
  - The list only shrinks: an entry no call site uses any more fails the test.
  - Every `legacyMap` name must be played by a listed site or appear in `ALIAS_KEPT_FOR` with a reason. Today `jump`, `break`, `bark`, `whoosh`, `paw` and `stomp` are kept only because `tests/audio-engine.test.js` plays them.
  - Every override's legacy name must be allowed at its site, and every `legacyResolvers` and override id must exist.
- **Manifest field names** follow AUDIO_SPEC §9, and `normalise()` in `manifest.js` turns each entry into the flat shape the engine and director read:

  | On disk | After `normalise()` |
  |---|---|
  | `music: {bpm, beatsPerBar, bars, loopSeconds}` (music loops only; there is no flat copy on disk) | spread onto the entry (`entry.bpm`, `entry.bars`, …) |
  | `spatial: false \| "2d" \| "3d"` (nobu uses `false` and `"3d"`) | `entry.spatial` is true only for `"3d"` (a panned voice); the on-disk value is kept as `entry.spatialMode` |
  | `fallback: "synth:<recipe>" \| null` | `null` is removed, so an absent `fallback` means no synth stand-in |
  | `duck: "impact"` | kept; `GROUP_DEFAULTS.duckIds` lists these ids (§3) |
  | `minGapMs` | kept; also `GROUP_DEFAULTS.byId` (§4.3) |
  | `pMode` / `pClamp` (nobu only) | kept; `resolve()` returns them (§4.5) |

- `toHaveBeenCalledWith` is exact, so do not add extra args to calls a test asserts.

---

## 5. Spatial audio

### 5.1 Listener: at Nobu, oriented by the camera

The engine runs its own rAF tick (`SampleEngine.frame`), started by `audio.attach(game, save)` in `src/main.js`. It wraps everything in try/catch and logs once, so audio never throws into gameplay. Each frame it sets:

| `game.state` | Listener position | Orientation |
|---|---|---|
| `play` / `pause` with `session.stage` | `player.pos + (0, 1.0, 0)` | `game.camera.cam` (forward = −Z and up = +Y of its `matrixWorld`) |
| `kennel` | `kennel.yard.camera` | `kennel.yard.camera` |
| anything else | no spatial sounds play (2D only) | — |

- Position and orientation are glided with `setTargetAtTime(…, 0.02)`, falling back to `setPosition`/`setOrientation` on browsers without the AudioParams. A frame where nothing moved sets nothing.
- **Why Nobu and not the camera:** the camera sits 6–10 m behind Nobu. With the listener at the camera, everything Nobu touches would be −8 dB and distance would mean "distance from the lens". Placing it at Nobu with the camera's orientation keeps left and right matching the screen and makes attenuation match gameplay distance. This is the same rule the old `distToPlayer()` gates used.
- **2D sounds:** entries with `spatial: false` have no panner. That covers Nobu's own sounds (group `player`, `player_steps`), UI, music, stingers and beds.

### 5.2 Panner settings (`PannerNode`, distance model `inverse`)

| Class | Panning model | refDistance | rolloff | Effect |
|---|---|---|---|---|
| Boss groups (`boss`, `boss_voice`) | HRTF while fewer than 8 HRTF panners are in use; equalpower beyond that | 6 m | 1.0 | −10 dB at 20 m: arenas are 20–30 m |
| Combat ≤ 8 m from the listener at start (enemy, prop, dogs, pickup) | HRTF while fewer than 6 HRTF panners are in use; equalpower beyond that | 3 m | 1.4 | — |
| Everything else | equalpower | 3 m | 1.4 | −7.6 dB at 6 m, −14 dB at 12 m, −19 dB at 20 m |
| World loops | equalpower | 2 m | 1.6 | — |

- **HRTF budget** (AUDIO_SPEC §9): at most 8 HRTF panners at once. Combat sounds may use 6 of them, so the boss always has 2 left. Loops and synth voices always use equalpower.
- **HRTF is off on phones and tablets** (`detectHrtf()`: an Android, iPhone, iPad or "Mobi" user agent, or iPadOS reporting a Mac with touch). There every panner is equalpower, and the global voice cap is 24 instead of 32 (§4.3).
- **Rolloff:** distance model `inverse` on every panner. An entry's own `refDistance`, `rolloff` and `maxDistance` win over the group defaults; the manifest sets none today.
- `maxDistance` is 60.
- **Cull distance:** a one-shot (sample or synth) is not started, and a loop does not start, beyond `min(range, maxDistance)`. Ranges come from `GROUP_DEFAULTS` (the manifest has no `range`): enemy 30, prop and world 25, dogs 14, pickup 20, other groups 35, boss and the 2D groups ∞ (so 60 m). Spot sweeteners ignore it.
- A new voice's panner snaps to its position; after that, a voice or loop that follows an `entity` glides with it (`setTargetAtTime`, 0.02 s).

### 5.3 Hard distance gates to replace with `{pos}`

| Site | Today | New (P3 unless noted) |
|---|---|---|
| `entities/dogs.js:70` | whimper `blip` if `< 9` | `sfx_dog_<breed>_whimper` `{pos}` |
| `entities/props.js:609` (Crusher) | `stomp` if `< 14` | `sfx_world_crusher_slam` `{pos}`; add `sfx_world_crusher_rise` |
| `entities/props.js:545` (SwingHammer) | `whoosh` if `< 12` | `sfx_world_hammer_swing` `{pos}` |
| `entities/river.js:37` (Outflow) | `gurgle` if `< 18` | `sfx_world_outflow_gurgle` `{pos}` |
| `entities/river.js:51` (Slick) | `sizzle` if `< 8` | loop `sfx_world_slick_sizzle_loop` `{entity}` |
| `entities/environment.js:63/83` (RisingHazard) | `suck`, then `roll` every 0.6 s within 15 | `sfx_world_water_rise_start` + loop `sfx_world_water_rise_loop` at the water front |
| `entities/chaser.js:153` | `paw` with distance as `p` | `sfx_chaser_cat_paw` `{entity: this}` |
| `bosses/queenArena.js:245` (P4) | tick or blipLow near the player | `sfx_boss_queen_pillar_rise` / `_fall` `{pos}`, gate removed |

**Keep these gates** (tests count their calls), only adding `{pos}`:
- `entities/gauntletMetronome.js:12`, where `gauntlet-stages` counts `sfx_world_metronome_tick`.
- `entities/market.js:48`, where the gate is "the nearest platform", not loudness. It uses the override ids `sfx_world_market_rise` / `_fall`; no test asserts this site.

### 5.4 Loops (3D emitters)

```js
audio.loop?.(id, { key, pos, entity, volume = 1, rate = 1 }) // → boolean: true if a sample loop is (now) playing
audio.stopLoop?.(key, fade = 0.2)
```

- **Keep-alive:** the emitter calls `loop` every frame it wants to be heard. `key` is any value (an entity, a stage emitter object or a string) and defaults to `entity ?? id`.
- The engine **auto-culls** a loop that was not refreshed for 0.25 s of context time. The timers freeze while paused, so loops do not die behind the pause menu, and hitstop (≤ 80 ms) is well under the limit.
- **Hysteresis:** a loop starts only within range and stops beyond range + 4 m.
- **Per-id cap:** manifest `maxInstances`. The nearest instances keep sounding and farther ones are released.
- **Pool:** at most 16 loops in total, with pooled panner and gain pairs. Each start uses a fresh BufferSource with a random start offset (so identical loops do not phase), fade-in 0.12 s and fade-out 0.15 s.
- The director calls `engine.stopLoops()` whenever `stage.themeKey` changes.
- `spatial: false` loops (glide, zoomies, pant, vacuum ride, heartbeat) are just keyed 2D loops.
- **Synth fallback:** `loop()` returns `false` when no buffer is decoded, as in tests or before the scope arrives. Keep the old periodic call as the fallback: `if (!audio.loop?.('sfx_nobu_glide_loop', {key: 'nobu_glide'})) audio.play('gust')`.

**Registering emitters without touching many files.** `Stage.emitter(x, y, z, kind, opts)` (`world/stage.js:306`) already exists and `_emit` (:426) already walks it. P3 adds:

1. In `_emit`, for `steam` → `sfx_world_steam_loop` and `bubble` → `sfx_world_vat_bubble_loop`: call `audio.loop?.(id, {key: e, pos: e})`. Bursty steam only calls it while puffing, which gives natural on/off.
2. **Point sound emitters:** a new kind `'sound'`, `stage.emitter(x, y, z, 'sound', {sound: id})`. It spawns no particles and only keeps the loop alive.
3. **Line sound emitters:** `{sound: id, line: [{x,y,z}, …]}`. `_emit` positions the loop at the point on the polyline nearest the player. This covers river banks, conveyor runs and the drain.
4. **Entities** call `audio.loop?.(id, {key: this, entity: this})` from `update()`. Stage update only ticks entities within `activeRange`, so loops die naturally when far away.

---

## 6. Music director (`src/audio/director.js`, P2)

### 6.1 Transport contract (unchanged, binding)

The legacy transport in `AudioEngine` stays **byte-for-byte**:
- `playMusic(name)` returns the context start time and is idempotent for the same name.
- `musicTime(name)` returns null unless `name` is current. It is rate-scaled, never resets on loop, advances during pause and freezes while the tab is hidden.
- `setRate` throws for r ≤ 0 and re-anchors the transport.

**`musicTime` stays keyed to the legacy song name** (`'level5'`, `'level6'`). It is now legacy and read-only: no gameplay reads it.

**`MarketClock` runs on game time** (`src/entities/market.js`, AUDIO_SPEC §9 rule "gameplay never reads the audio clock"):
- Each `update(dt)` adds `dt × rate` to `t`, where `rate = marketTempo(session)`: 1.35 while invincible, 1.08 in a Box Gauntlet, else 1. These are the rates the session hands `audio.setRate()`, but the clock reads them from the session, never from audio.
- So the clock stands still whenever the world does (pause, a hidden tab, hitstop, the feedback hold), and a given `dt` stream gives the same platform timing with no AudioContext, a suspended one or a running one (`tests/music-clock.test.js`).
- **The music follows the clock.** The director starts `mus_level5` at the clock's position (§6.2). On unpaused play frames it compares the track's position with `clock.t`. When they differ by more than 30 ms for 3 frames in a row, it re-locks the track on its next bar line (§6.3) with a 0.12 s equal-power crossfade into itself at the clock's position. It never jumps.

Three additions to `audio.js` (P1):
- `playMusic(name)`: after the legacy logic, including the idempotent early return, call `this._director?.request(name)`.
- `stopMusic()`: call `this._director?.request(null)`. `setRate(r)`: call `this.x?.music.setRate(r)`.
- `_schedule()`: still advances `step` and `nextTime`, but calls `_playStep` only when `!this.songMuted`. The flag is set by the director once the sample track for the current request is audible, and reset by every `playMusic` that changes the name. In tests `songMuted` is never set, so `music-clock.test.js` is unaffected.
- **Synth→sample handover:** when a stream becomes ready after the synth song has started, the director ramps the synth trim (`deck.synthFade(0, 1)`) while the deck fades in, then sets `songMuted = true`.

### 6.2 Legacy key → track

The director resolves each request against `snapshot(game)`. The manifest's `legacySong` gives the default track. The context rules below come first, and the first match wins.

| Legacy request | Context | Track |
|---|---|---|
| `cutscene` | `session.phase === 'boss'` and the boss is not active (intro) | state `boss_intro` (no track; §6.5) |
| `level1` `level3` `level4` | `session.def.gauntlet` | `mus_level1` / `mus_level3` / `mus_level4` (legacy rate 1.08 already applied) |
| `level1` | `stage.themeKey === 'house'` | `mus_ride` |
| `level3` | `stage.themeKey === 'cave'` | `mus_cave` |
| `boss` | themeKey `boss2` (or `def.bossKey === 'cat'`) | the cat plan (default `legacySong` is bird) |
| `mus_kennel` (direct id) | Kennel entry and jukebox close (P2, `kennel.js`) | `mus_kennel` |
| any key | `game.state === 'kennel'` (jukebox) | the default `legacySong` track, p1 only, no stage dynamics |
| `complete` / `gameOver` | — | stinger `stg_level_complete` / `stg_game_over`, then silence |
| everything else | — | `legacySong` default: `title`→`mus_title`, `map`→`mus_map`, `cutscene`→`mus_cutscene`, `victory`→`mus_victory`, `level1..6`→`mus_level1..6`, `boss`→bird, `finalBoss`→cone, `boss4`→titan, `boss5`→queen |
| `null` (`stopMusic`) | — | fade out 0.3 s (80 ms inside a hush) |

- **Track metadata** comes from the manifest entry's `music` block: `bpm`, `beatsPerBar` (4), `bars` and `loopSeconds`, plus the entry's `clockLocked`. `director.js` builds `MUSIC_META` from those blocks, so there is no second copy. `bars` is the measured number of whole bars in each file, **not** an assumed 32, and `loopSeconds = bars × 60 × beatsPerBar / bpm`. Once a file is loaded, its real length replaces `loopSeconds` for the bar grid (AUDIO_SPEC §9): a stream's `el.duration`, or for the decoded Level 5 track the buffer's length when that is shorter.

  | Track | BPM | Bars | loopSeconds |
  |---|---|---|---|
  | `mus_title` | 118 | 31 | 63.051 |
  | `mus_map` | 100 | 24 | 57.6 |
  | `mus_kennel` | 92 | 20 | 52.174 |
  | `mus_cutscene` | 96 | 16 | 40 |
  | `mus_victory` | 124 | 23 | 44.516 |
  | `mus_level1` | 132 | 32 | 58.182 |
  | `mus_level2` | 154 | 31 | 48.312 |
  | `mus_level3` | 126 | 32 | 60.952 |
  | `mus_level4` | 112 | 31 | 66.429 |
  | `mus_level5` | 128 | 31 | 58.125, `clockLocked` |
  | `mus_level6` | 136 | 31 | 54.706 |
  | `mus_ride` | 140 | 31 | 53.143 |
  | `mus_cave` | 96 | 24 | 60 |
  | `mus_boss_bird_p1` / `_p2` | 146 | 32 / 32 | 52.603 / 52.603 |
  | `mus_boss_cat_p1` / `_p2` | 150 | 32 / 31 | 51.2 / 49.6 |
  | `mus_boss_cone_p1` / `_p2` | 158 | 32 / 31 | 48.608 / 47.089 |
  | `mus_boss_titan_p1` / `_p2` | 140 | 32 / 29 | 54.857 / 49.714 |
  | `mus_boss_queen_p1` / `_p2` | 132 | 32 / 32 | 58.182 / 58.182 |

- **Streaming:** music (`bus: music`, `loop: true`) always streams through `HTMLAudioElement` → `MediaElementSourceNode` (`el.loop = true`, `preservesPitch = false`, `preload = 'none'` until prefetched). It is never decoded, whatever its `scope` says.
  - A new track takes the id's shared element only when no live track holds it. Otherwise it gets an element of its own, so a track that is fading out is never paused or seeked by the track that replaces it.
  - The element clock is not sample-locked to the context. The deck **re-anchors a streamed track's position from `el.currentTime`** on its first `playing` event and then on every frame where the extrapolated position is more than 50 ms off. It counts wraps, so the position is unwrapped song time.
  - A stream that errors, is refused by `play()`, or stalls for 4 s before it ever plays ends as state `'failed'`. The director sees it and brings the synth song back at once (`_checkDead`).
- **The clock-locked track** (`clockLocked: true`, only `mus_level5`) is decoded and played as a looping `AudioBufferSourceNode`:
  - It follows `MarketClock` (§6.1), not the legacy transport. It starts at `now + 0.05` with `offset = (clock.t + 0.05 × clock.rate) mod loopSeconds`. With no clock (the jukebox) it starts from bar 1.
  - If the buffer arrives late, the start waits for it, and the song position is extrapolated so the track still lands on the clock.
  - `playbackRate` follows `setRate`, so the track keeps the clock's tempo through invincibility ×1.35.
  - When the engine is created at `unlock()`, the director re-enters the current request, which starts the track at the clock's position.
  - The loop is 31 bars at 128 BPM: 58.125 s (`tests/audio-coverage.test.js` checks it). A drift over 30 ms re-locks it (§6.1).
- **Stingers** (`stg_*`, `loop: false`, about 3–5 s) are decoded one-shots on `musicBus`.
- If a browser shows an audible loop gap on a streamed track during the playtest, add `"stream": false` to that entry. It then decodes like the locked track, at most two decoded music tracks at a time.

### 6.3 States and transitions

`MusicDirector.update(dt, snap)` runs every engine frame. `request(name)` records the legacy request. Snapshot fields:

```
{ state, held, talking, themeKey, themeMusic, bedZone, sessionPhase, def:{gauntlet,bossKey,bonus}, remix, rush, trial, dying,
  boss:{key, phase, stages, hp, vulnerable, active, defeated, evolving:{n, t, burst}|null, ultReady, ulting, musicMood, pos},
  mask, guardCharges, invincibleT, clockT, clockRate, legacy:{name, rate} }
```

States:

| State | Enter | Music |
|---|---|---|
| `silent` | `request(null)` | fade out 0.3 s |
| `title`, `map`, `kennel`, `jukebox`, `cutscene`, `victory` | the request (§6.2) | the track |
| `explore` | a level key in a plain level | `mus_levelN` |
| `bonus` | theme `house` or `cave` | `mus_ride` / `mus_cave` |
| `gauntlet` | `def.gauntlet` | the level track (rate from the legacy `setRate(1.08)`) |
| `boss_intro` | `cutscene` with a boss present | §6.5 step 1 |
| `boss_stage` | the arena key while `boss.active` | the stage plan (§6.5) |
| `boss_defeat` | rising edge of `boss.defeated` | §6.5 step 6 |
| `stinger_end` | `complete` / `gameOver` | the stinger, then nothing |

Modifiers apply on top of any state:

| Modifier | Effect |
|---|---|
| `paused` | The `pause` duck (§3) |
| `dialogue` | The `dialogue` duck |
| `dying` | The `dying` duck |
| `low_health` | §6.4 |
| `invincible` | Nothing to do: the legacy `setRate(1.35)` already reaches `deck.setRate` (an old-console pitch-up). The director only logs it. |
| `rush` | Same as `boss_*`. The silences between fights come from the existing `stopMusic` |

**Transition timing** (AUDIO_SPEC §9; `director.js` `_boundary()` and `nextLine()`):
- **The boundary** is the old track's next bar line at least 0.1 s ahead. If that bar is more than 2.5 s away, it is the next beat instead (also at least 0.1 s ahead).
  - Lines come from the track's real loop length (§6.2), its song position and its playback rate (legacy rate × semitone factor), so a line `d` song seconds away is `d / rate` seconds away.
  - The position is taken modulo the loop, and the loop seam counts as a line, because the seam is bar 1 again.
  - Streamed positions are re-anchored from `el.currentTime` (§6.2), so the grid does not drift from what is heard.
- **Both tracks have a bpm and the old one is audible:** the new track starts at bar 1 on the boundary with a 20 ms fade-in. The old track fades over min(0.25 s, the time left before the boundary), ending on it.
- **Otherwise** (no tempo data, a gap after silence, or the old track not audible): a 1.5 s equal-power crossfade. A stream that becomes ready after its synth song started hands over with a 1 s crossfade while the synth trim fades out.
- **Boss stages** (§6.5):
  - **Same track, new stage** (p1 → p1 +1st, queen p2 → p2 +1st): the stream keeps playing. Only its key changes (`deck.setTone`), at the evolve burst. A stream is never started twice.
  - **p1 → p2:** on the old track's next boundary, with a 0.4 s equal-power crossfade. The play offset carries over: the p1 position at the boundary, modulo the p1 loop, then modulo the p2 loop. The new stage's tone starts on that line, so the old track keeps its own key until then.
  - **p2 is prefetched one stage ahead:** while the boss is below its last stage, the director prefetches the stream of stage `phase + 1` (for the queen, p2 is prefetched during stage 2).
  - **Fight start** is not quantised: p1 starts at bar 1 at `now + 0.05`, on "FIGHT!" (§6.5 step 2).
- **Stingers:**
  - `stg_level_start` is played by P2 at the level banner, `session.js:~345`. It is skipped on remix and on respawn.
  - It **overlays** the already-started level track with the `stinger` duck. The level track is never delayed, so the Level 5 clock and the track stay aligned.
  - `stg_level_complete` and `stg_game_over` fade the deck out over 0.3 s.

### 6.4 Low health (boss fights and Boss Rush only)

```
live = phase==='boss' && state==='play' && !held && boss.active && !boss.defeated && !dying
low  = live && mask===0 && !(guardCharges>0) && !(invincibleT>0)
```

Low health is **mask 0, no guard, not invincible**. Nobu has no HP bar, so the spec's "<25 % / >30 %" thresholds do not apply (see Deviations).

- Enter after 0.4 s of `low`, and leave at once (the duck releases over 0.4 s). Each re-entry waits 0.4 s again.
- On enter: duck the music −1.5 dB and low-pass it to 4 kHz (`low_health` key, 0.5 s attack), and keep `engine.loop('sfx_boss_heartbeat_loop', {key: 'low_health', volume: 1})` alive each frame, reusing one options object.
  - The low-pass is 4 kHz, not the spec's 1.2 kHz: a maskless Nobu can spend a whole fight one hit from death, and 1.2 kHz buried the boss theme in the integration playtest.
  - The heartbeat is the shared pack's heartbeat, installed as `sfx_boss_heartbeat_loop` (`status: existing`, group `player`, 2D, sfx bus). Its −8 dB is the manifest entry's `gainDb`, so the loop itself plays at volume 1.
- **It clears** on pause, on death (`dying`), on the boss's defeat, in a cutscene (any state other than `play`) and on leaving the arena. Then the duck releases and the heartbeat loop stops with a 0.2 s fade. It is never kept alive after.
- Levels get no low-health layer: masks are 0 for much of normal play, so it would always be on.

### 6.5 Boss tension plan

These steps are shared by all five bosses (`BOSS_PLANS` in `director.js`):

1. **Intro** (`session.js:764` requests `cutscene`):
   - `boss_intro`: the current track dips to −18 dB over 0.4 s and fades out over the next 1.5 s. The arena bed comes in (§7).
   - P2 edits `session.js:774`: keep `bossRoar`, which now resolves to the boss's voice (`vo_boss_*`). Add `stg_boss_intro` and `sfx_boss_intro_impact`.
   - P2 adds the same three calls to `rushSession.js` right after `hideLoading()` in `_enterBoss`.
   - The dialogue runs over the bed and the stinger tail.
2. **Fight** (`session.js:788` / `rushSession.js:130` request the arena key): start the stage-1 track at bar 1 at `now + 0.05`, so the downbeat lands with "FIGHT!".
3. **Stage change:**
   - `session.onBossPhase` entry (`session.js:804`, and RushSession's override): P2 plays `sfx_boss_phase_riser`. The director starts the `evolve` duck.
   - `Boss.evolve()` (`common.js:693`): P4 changes `:697` `charge` → `sfx_boss_evolve_charge`. Its length matches the 1.9 s charge.
   - At the burst (`evolving.burst === true`, `common.js:726`): P4 changes `:736` `explosion` → `sfx_boss_evolve_burst`. The director releases the `evolve` duck (the filter reopens over 0.3 s) and switches to the new stage's plan (§6.3):
     - **same track** (p1 → p1 +1st, queen p2 → p2 +1st): the stream keeps playing and its key changes at the burst, with a 20 ms ramp;
     - **p1 → p2:** p2 comes in on the next bar with a 0.4 s crossfade, carrying the play offset modulo the p2 loop.
   - Dialogue afterwards gets the `dialogue` duck.
4. **Ultimate:**
   - Gauge full (`common.js:882`): P4 changes `charge` → `sfx_boss_ult_ready`. That line is not asserted by any test; `queen-powers` asserts `charge` only from `pumpQueen.js`.
   - While `boss.ultReady`, the director holds the music at −3 dB with a −3 dB high shelf (a held breath).
   - Each boss's ultimate wind-up and release: P4 plays `sfx_boss_<key>_ult_charge` / `_ult_release`, and the director releases the hold on `boss.ulting`.
5. **Low health:** §6.4.
6. **Last-hit build:** while the fight is live (§6.4), the boss is in its final stage with `hp === 1` and `vulnerable`, the `last_hit` duck thins the music to −6 dB with a 5 kHz low-pass over a slow 1.5 s attack, so the killing blow lands in near-silence. It releases over 0.5 s if the window closes, Nobu dies or the game pauses.
7. **Final blow** (rising edge of `boss.defeated`, polled, or the `stopMusic()` that `onBossDefeated` sends inside the killing hit; covers Session and RushSession):
   - `engine.hush(220, {keep: ['boss', 'boss_voice']})` with the §9 near-silence values (§3): music and ambience −30 dB, the other sfx groups −12 dB, 10 ms attack, 220 ms hold, 300 ms release. Nobu's own groups and the boss groups are not hushed, so the killing `sfx_boss_hit` rings. The director also fades the deck out over 80 ms.
   - At +0.26 s: the boss voice (`bossRoar`, resolved by boss key) at the boss position, and `stg_boss_defeated`.
   - Each boss's `defeatAnim` plays its own `sfx_boss_<key>_defeat` at 0.26 s of game time and sets `boss.defeatCued`. The game clock can trail the context clock, so the director waits until +0.6 s and plays the defeat cue itself only for a boss that never did.
   - P2 removes `audio.play('bossRoar')` at `session.js:870`, because the director owns it. `stopMusic()` at :869 stays (transport semantics).
   - Defeat-animation explosions use `sfx_boss_death_explosion`, rate-limited (`minGapMs` 90, `maxInstances` 2).
   - The `complete` at +2.6 s (`session.js:883`) then plays `stg_level_complete`.
8. **Respawn mid-fight:** if `boss.phase` changes without an evolve (`resetToPhase`, Rush), switch to that stage's plan at the next bar line: a key change on the same track, or a 0.4 s crossfade to a different one.

**Moods.** `boss.musicMood` is a plain field set by P4. Mocks ignore it.

| Mood | Music | Set by (P4) |
|---|---|---|
| `dark` | low-pass 700 Hz, −4 dB | Titan `lightsout` (`roombaTitan.js` ~:577) until the lights return |
| `frenzy` | +1 more semitone, high shelf +3 dB | Cat ultimate `frenzy` (`bigCat.js:545`) |
| `void` | low-pass 2.5 kHz | Cone stage-3 smog laser (`coneArena.js:155`) |
| `crash` | `deck.tapeStop(0.6 s, to 0.8)`, then snap back over 0.2 s | Queen `crash` / stage-4 dump (`pumpQueen.js:297,408`) |

Per-boss stage plans (`+1st` = `deck.setTone({semitones: 1, highShelfDb: 2})`; that is playbackRate ×1.0595, a key change up):

| Boss | Stages | 1 | 2 | 3 | 4 | Notes and silent beats to fill (P4) |
|---|---|---|---|---|---|---|
| bird (146 BPM) | 3 | p1 | p1 +1st | p2 | — | `sfx_boss_bird_wings_loop` `{entity}` while airborne; `sfx_boss_bird_gust` for the gust lanes |
| cat (150) | 3 | p1 | p1 +1st | p2 | — | Mood `frenzy`. `sfx_boss_cat_defeat` in `defeatAnim` (`bigCat.js:715`), which is silent today |
| cone (158) | 3 | p1 | p1 +1st | p2 | — | Mood `void`. `sfx_boss_cone_rim_slam` at `evilCone.js:413`; `sfx_boss_cone_vortex_loop` during the vortex |
| titan (140) | 3 | p1 | p1 +1st | p2 | — | Mood `dark`. `sfx_boss_titan_motor_loop` `{entity}`; `sfx_boss_titan_suction` (:541); `sfx_boss_titan_lights_out` (:577); `_ult_charge` (:586); `sfx_boss_titan_defeat` (:705) |
| queen (132) | 4 | p1 | p1 +1st | p2 | p2 +1st | Mood `crash`. On the evolve into stage 4, `crashSiren` (existing) plus a slower 2.5 s sweep. `sfx_boss_queen_defeat` (:730) |

---

## 7. Ambience

Beds are decoded loops on `ambienceBus`. `engine.setBed(id, {fade: 1.5, gainDb, lowpassHz})` crossfades two slots. The director selects the bed by polling (no call sites), plus **zones** and **spot sweeteners**.

| Context | Bed | Zone bed (P3 marks `stage.bedZones = [{s0, s1, bed}]` on the track) | Spot one-shots (director: one every 4–12 s at a random point 10–30 m from the listener) |
|---|---|---|---|
| `title`, `cutscene`, `credits`, `gameover` | none (fade 1.5 s) | — | — |
| `map` | `amb_map` | — | `sfx_amb_map_gull` |
| `kennel` | `amb_kennel` | — | `sfx_amb_kennel_chime` |
| theme `1` | `amb_jungle` | `amb_jungle_hollow` (Waterfall Hollow, `l1Extensions.js:80-87`) | `sfx_amb_jungle_bird` |
| `house` | `amb_house` | — | `sfx_amb_house_spot` |
| `2` | `amb_canyon` | — | `sfx_amb_canyon_hawk` |
| `cave` | `amb_cave` | — | `sfx_amb_cave_drip` |
| `3` | `amb_factory` | — | `sfx_amb_factory_clank` |
| `4` | `amb_laundry` | `amb_laundry_basement` (`level4.js:156-201`) | `sfx_amb_laundry_buzz` |
| `river` | `amb_river` | — | `sfx_amb_river_frog` |
| `5` | `amb_pipeline` | — | `sfx_amb_pipeline_bell` |
| `boss1` … `boss5` | `amb_arena_cliff`, `amb_arena_litterbox`, `amb_arena_throne`, `amb_arena_livingroom`, `amb_arena_candle` | — | — |

- **Remix** (`stage.remix`): the same bed at −3 dB with a 3 kHz low-pass (smog).
- On `complete`, the bed is held at −8 dB.
- Gauntlets use the bed of their theme.
- Spots pause with the game.

**3D emitters** (manifest ids; `maxInstances` from the manifest). P3 owns them, except the boss loops, which are P4.

| Id | Source (file:line) | How |
|---|---|---|
| `sfx_world_steam_loop`, `sfx_world_steam_burst` | stage emitters `steam` (`decor.js:442,459,468`, `level4.js:228`) | `_emit` |
| `sfx_world_vat_bubble_loop` | stage emitters `bubble` (`decor.js:460`, `environment.js:57`) | `_emit` |
| `sfx_world_fan_loop` | `UpdraftFan` `props.js:476`, `SteamFan` `laundry.js:49` | entity |
| `sfx_world_conveyor_loop` | `kit.js:137` conveyor strips; `arena.js:163` ConveyorZone | `'sound'` line emitter |
| `sfx_world_waterfall_loop` | `l1Extensions.js:80-87`, raft fall spans (`riverKit.js`) | `'sound'` point |
| `sfx_world_river_loop` | L6 water spans, cave Underground River (`bonusExtension.js:103`) | `'sound'` line |
| `sfx_world_pond_loop` | L1 lily pond `level1.js:110`, L5 pump pool, L4 soap pit | `'sound'` point |
| `sfx_world_drain_hum_loop` | L6 Drain Mouth, L5 pipeline (`pipelineControllers.js:40`) | `'sound'` point or line |
| `sfx_world_spin_drum_loop` | `SpinDrum` `props2.js:32` (the per-turn `whirr` stays as the fallback) | entity |
| `sfx_world_zipline_loop` | `props2.js:265` (2D while riding) | key `nobu_zip` |
| `sfx_world_water_rise_loop` | `RisingHazard` `environment.js:35` | entity |
| `sfx_world_whirlpool_loop` | `river.js:15` | entity |
| `sfx_world_slick_sizzle_loop` | `river.js` Slick | entity |
| `sfx_prop_moving_platform_loop` | moving platform `props.js:81` | entity, `maxInstances` caps it |
| `sfx_enemy_coconut_roll_loop` | `CoconutRoller` `props.js:634` | entity |
| `sfx_enemy_drone_loop` | Cone Drone `enemies.js:457` | entity |
| `sfx_enemy_vacuum_loop` | Vacuum Bot `enemies.js:490`, Roomba chaser `chaser.js:86` | entity |
| `sfx_enemy_yarn_roll_loop` | Yarn Ball `enemies.js:550` | entity |
| `sfx_chaser_smog_wall_loop` | Smog Wave chaser (`chaser.js`, `level5.js:33`) | entity |
| `sfx_boss_bird_wings_loop`, `sfx_boss_cone_vortex_loop`, `sfx_boss_titan_motor_loop` | bosses (P4) | entity |

---

## 8. Footsteps and character sounds (P3)

### 8.1 Footfalls

- **In `nobuAnim.js:83`**, inside `if (r > 0.01)`:
  - After `this.phase += …`, compute `const k = Math.floor(this.phase / Math.PI)`.
  - If `k !== this._stepK`, set `this._stepK = k` and, when `r > 0.35`, set `this.footfall = (this.footfall || 0) + 1`.
  - This alternates left and right, because the legs swing on `sin(phase)`.
- **In `player._animate`** (`player.js:~960`), after `this.anim.update`:
  - If `anim.footfall` is set, consume it.
  - Play only when grounded, `mode === 'normal'` and not riding: `audio.play('sfx_nobu_step_' + surfaceFor(stage, this.body), 1, {volume: 0.35 + 0.65 * clamp(hs / T.RUN, 0, 1)})`.
  - Zoomies add +0.15 volume.
- The `stepT` dust timer (`player.js:439`) stays visual only.

### 8.2 Surface resolution (`src/audio/surfaces.js`)

`SURFACES = ['grass','wood','sand','metal','tile','rock','grating','carpet']` (the manifest's `sfx_nobu_step_<surface>`, 4 variants each).

`surfaceFor(stage, body)` takes the first rule that matches:
1. `body.ground?.ref?.surface` (an entity override, e.g. a Lunchbox → `metal`, Backpack → `carpet`).
2. `body.groundSpan?.style`: `grating` → grating; `ceramic` or `inlay` → tile.
3. Conveyor Solid → metal.
4. `TRACK_GROUND` or a static Solid whose `style` is `ground` → `THEME_SURFACES[themeKey].ground`.
5. Any other Solid → `THEME_SURFACES[themeKey].platform`. P3 passes the block `style` into the `Solid` options where blocks are registered, if it is not already there.

`THEME_SURFACES`:

| Theme | ground / platform |
|---|---|
| 1 | grass / wood |
| boss1 | grass / wood (the manifest tags grass for Clifftop) |
| 2 | sand / wood |
| boss2 | sand / wood |
| cave | rock / rock |
| 3 | metal / metal |
| boss3 | tile / metal |
| 4 | wood (parquet) / tile (ceramic) |
| boss4 | carpet / wood |
| house | carpet / wood |
| 5 | metal / metal |
| boss5 | metal / metal |
| river | rock / wood |
| kennel | grass / grass |

If the step-C manifest descriptions disagree with this table, the manifest wins.

### 8.3 Landings, deaths and other Nobu sounds (`player.js:_onLand`, :669)

- **Landings by `impact`:**

  | Impact | Sound | Plus |
  |---|---|---|
  | −6 < impact < −2.5 | `sfx_nobu_land_soft` | — |
  | below −6 | `sfx_nobu_land` | a step of the surface at volume 0.8 |
  | below −14 | `sfx_nobu_land_hard` | a step |

  The flop impact keeps its path (`flop` → `sfx_nobu_flop_impact`).
- **Water** (`player.js:457`): `sfx_nobu_splash` replaces `land` (bug fix; it is also an override entry).
- **Deaths** (`die`, :878): `sfx_nobu_death_<angel|cone|flat|fall|rug>`; `puff` → `sfx_nobu_death`; `splash` → `sfx_nobu_splash` + `sfx_nobu_death`.
- **Hurt** (`hurt`, :776): `sfx_nobu_hurt` (3 variants) alongside `maskLost` / the guard sounds.
- **Other moves:**
  - `sfx_nobu_jump_long`, `sfx_nobu_moon_charge` (`moonJump.js:28`), `sfx_nobu_moon_launch`.
  - Glide loop `sfx_nobu_glide_loop` (key `nobu_glide`, `gust` fallback).
  - `sfx_nobu_slide_end`, `sfx_nobu_dust_dash`, `sfx_nobu_zoomies_arm`.
  - `sfx_nobu_zoomies_loop` (key `nobu_zoom`).
  - `sfx_nobu_flop_whistle` on the fall (:346), `sfx_nobu_bark_spell`, `sfx_nobu_air_dash`.
  - `sfx_nobu_bite_hit` / `sfx_nobu_bite_miss` (`player.js:718`: hit if any `e.onBite` returned truthy).
  - `sfx_nobu_victory_bark` (`player.victory`, :935).
  - `sfx_nobu_vacuum_ride_loop` instead of the 0.55 s `whirr` in `rideMotion.js:41` (keep `whirr` as the fallback); `sfx_nobu_raft_paddle` stays periodic.
  - `sfx_nobu_respawn` (P2, `session.respawn`).
- **Pant:** track `runTime` (time grounded at more than 0.7× run speed, or zooming). When `runTime ≥ 2.5 s` and Nobu then idles for more than 0.4 s, keep `audio.loop('sfx_nobu_pant_loop', {key: 'nobu_pant'})` alive for 3–5 s; it stops on movement.
- **Idles:** `nobuAnim` sets `this.idleStarted = name` when it picks an idle (:62-65). The player maps `scratch` → `sfx_nobu_idle_scratch`, `yawn` → `sfx_nobu_idle_yawn`, `tailChase` → `sfx_nobu_idle_tail_snaps`, and `lookCam` → `sfx_nobu_idle_sniff` at 50%.

### 8.4 Rescued dogs (`entities/dogs.js`)

- **Breed barks** (`sfx_dog_<breed>_bark`, 5 variants):
  - Remove both `setTimeout` calls (:131-132; bug fix).
  - In `update`'s `runT` timeline, play at `runT ≥ 0.18` with `variant: h` and at `runT ≥ 0.7` with `variant: h + 2, p: 1.1`, using one-shot flags. Here `h = hash(this.dogId)`, per the manifest's `variantPick`.
  - The engine bumps a repeat, so two rescues in a row never sound alike.
- **Timeline sounds**, all `{entity: this}`:

  | runT | Sound |
  |---|---|
  | 0 | `sfx_dog_celebrate` (6 variants, `variant: h`) |
  | 1.4 | `sfx_dog_zoomies_runoff` (follows the dog) |
  | 2.4 | `sfx_dog_vanish` |

- **Whimper:** `sfx_dog_<breed>_whimper` `{pos}` replaces the `blip` gate.
- **Buddy** (`buddy.js`): a breed bark every 25–45 s while Nobu idles, and as a reply 0.4 s after Nobu's bark (`{entity}`).
- **All dogs freed** (`session.rescueDog`, `all` true): `stg_rescue` (P2).
- **Kennel yard** (`game/kennelScene.js` `update`):
  - Every 1.5–4 s, pick a random visible dog and play `sfx_kennel_bark` or, 30% of the time, its breed bark at the dog's world position, volume 0.4–0.7. The manifest `maxInstances` limits overlap.
  - The listener is the yard camera.
  - Jukebox open: `sfx_kennel_jukebox` (P2, `kennel.js`). Golden reveal: legacy `kennel` → `sfx_kennel_golden_reveal`.

---

## 9. Loading and scopes

- **Nothing is fetched before the title.** The director computes the active scopes and calls `engine.useScopes(list)`, which is declarative.

| Situation | Scopes |
|---|---|
| title (from 3 s after the first title frame, or as soon as any later state other than loading is reached, so audio never competes with boot art) | `boot` |
| map | `boot`, `menu` |
| kennel | `boot`, `kennel` |
| level with theme T | `boot`, `level:T` (`level:river`, `level:house`, `level:cave` for those themes) |
| boss arena | `boot`, `boss:<key>` |

**`boot` is small; the other scopes are fetched in two tiers.** As of 77a917a `boot` holds 31 ids (40 Opus files): the ui sounds, Nobu's core moves and the generic pickups. `tests/audio-coverage.test.js` keeps it to those, ≤ 200 KiB and ≤ 40 requests. Footsteps, dogs and world loops moved to the level and boss scopes.

| Stage | What happens |
|---|---|
| Fetch | Active scopes download their compressed bytes, concurrency 6, `boot` first. The bytes are kept in memory. An entry whose files are not generated yet (`status: new` with no `source.generation_id`) is never fetched, so it causes no 404s. |
| Eager decode | Only hot entries decode as soon as their bytes arrive: groups `ui`, `player`, `player_steps` and `pickup`; stingers; the clock-locked track; the bed that is waiting to play. |
| Lazy decode | Every other entry decodes on its first `play` or `loop`. That first call gets the synth fallback (or silence, or `loop()` → false). |
| Eviction | Decoded PCM sits in an LRU capped at 40 MiB. Playing voices and live loops are never evicted. |
| Leaving a scope | Its compressed bytes are dropped; the HTTP cache keeps them. |

- P1 may narrow world-loop and enemy scopes in the manifest to arrays (e.g. `sfx_world_conveyor_loop` → `["level:3", "level:5", "boss:titan"]`). That is an optimisation, not a requirement.
- **Music** is never decoded except `clockLocked` tracks. The director sets `preload = 'auto'` on the next likely stream: the stage's track (or boss p1) when the stage theme changes, and the next stage's track one stage ahead during a fight (§6.3).
- **Startup and the first stage never wait on audio.** `useScopes` returns a promise that nobody awaits. A missing buffer plays the synth fallback or nothing.

---

## 10. Tests (AUDIO_SPEC §8)

| Test | Owner | Checks |
|---|---|---|
| `tests/audio-coverage.test.js` (new) | P1 | (a) Manifest schema: unique ids; bus in `buses`; group in the bus subgroups; scope in `scopes` (string or array); entries with status `new` or `existing` have every listed file under `public/`, skipped with a count while generation is still running and enforced once `docs/audio/.groups_ready` says all groups are done; every `fallback` `synth:<r>` names a key of `SYNTH_RECIPES` (a test-only export from `audio.js`). (b) Every `legacyMap` name is a recipe and points at a real id whose `legacy` list has it; every `legacyResolvers` and `legacyCallSiteOverrides` id exists; the §4.6 allow-list (`LEGACY_CALLS`, `ALIAS_KEPT_FOR`) only shrinks. The §9 field names and shapes on disk, and `normalise()`. (c) **Grep:** every string literal in the first argument of `audio.play(`, `audio.loop?.(` and `audio.playMusic(` in `src/**/*.js`, including both arms of ternaries, resolves through `resolve()` or is a `SONGS` key; otherwise it must be in the test's explicit `IGNORE` list. Dynamic ids come from `FAMILIES` (e.g. `sfx_nobu_step_${SURFACES}`, `sfx_dog_${BREEDS}_{bark,whimper}`, `sfx_nobu_death_${DEATHS}`, `sfx_boss_${BOSS_KEYS}_{defeat,ult_charge,ult_release}`, `mus_boss_${BOSS_KEYS}_{p1,p2}`) and are expanded. (d) No `await audio.` anywhere in `src/`. (e) Importing `audio.js`, `manifest.js` and `director.js` calls neither `fetch` nor `AudioContext` (spied). (f) Scope byte budgets (§11). |
| `tests/audio-engine.test.js` (new) | P1 | A minimal fake `AudioContext`: voice cap and steal by priority; variant never repeats; `p` → playbackRate with clamps and `P_MODES`; `{volume}`; range cull; loop keep-alive auto-cull and pause freeze; the synth fallback runs when the buffer is missing or not decoded; lazy decode queues; LRU eviction; the repeat gap (`minGapMs`, 25 ms by default); the global, group and bus caps with admit-then-steal, the 15 ms steal fade and synth voices counted; the limiter numbers; keyed ducks (deepest wins, ui never ducked) and the §9 hush; `setVolumes` ramps; mute; the `bossRoar` resolver by boss key. |
| `tests/music-director.test.js` (new) | P2 | Fake engine and fake `now()`. explore → boss_intro (−18 dB duck, previous track out) → FIGHT (p1 at bar 1) → phase (riser, duck and sweep; switch at `burst`) → stage 2 (p1 +1st) → stage 3 (p2) → defeated (hush 220 ms, then the voice and `stg_boss_defeated` at +0.26, and the defeat SFX unless the boss cued it). Queen: stage 4 = p2 +1st. Bar quantising: the old track's next bar at least 0.1 s ahead, or the next beat past 2.5 s, from the real loop length and the track's rate; p1 → p2 on the bar with the offset carried; a same-track stage keeps its stream. Context map: `level1` + `house` → `mus_ride`, `level3` + `cave` → `mus_cave`, `boss` + `boss2` → cat, gauntlet. Level 5 locked offset = `clock.t mod 58.125`, and a re-lock on the next bar after a drift. Pause, dialogue and low-health (0.4 s hysteresis) params. Bed, zone and spot selection. Invincible rate reaches the deck. `request(null)` fades. |
| `tests/audio-robustness.test.js` (new in 77a917a) | P1 | Nothing throws into gameplay; unlock inside the gesture with listeners that stay; sticky activation; resume from `'suspended'` or `'interrupted'` at most once per 250 ms; a closed context is rebuilt; the 50 ms / 150 ms hidden-tab fades; the output stage (limiter → mute → master → hide fade); v² sliders; the gamepad unlock and hint; the iOS audio session. |
| `tests/audio-spatial.test.js` (new in 77a917a) | P1 | The `spatial.js` and `voices.js` helpers: cull distance, the HRTF choice and budget, HRTF off on phones and tablets, camera axes, `fadeToZero`, `minGapOf`. |
| `tests/save-migrate.test.js` (existing) | P1 | Also: linear volumes from before the v² curve become `√gain` once, and `volCurve: 2` saves are never converted again. |
| `tests/surfaces.test.js` (new) | P3 | `surfaceFor` per theme, span style and Solid kind, plus a footfall count per anim phase (2 per 2π). |
| Existing | all | `reward-audio` and `unload-audio` stay untouched and green. `music-clock` keeps the legacy transport contract and now also checks that `MarketClock` runs on game time (the same with no context, a suspended one or a running one). The tests that asserted legacy names now assert the ids (§4.6). `npm test` and `npm run build` must pass. |
| **Asset QA** | P1 | `scripts/check-audio.mjs` (npm script `audio:check`) walks the manifest. For each file it runs `node ~/games/audio-overhaul/scripts/process-audio.mjs --check <file> --kind <music\|ambience\|stinger\|sfx\|ui> [--loop]` (loop for `loop: true`) and prints a table, exiting 1 on failure. It is not part of `npm test`, because it needs ffmpeg and the shared repo. It also checks music loop length against `bars × 60 × beatsPerBar / bpm` within 5 ms (0.5 ms for `clockLocked`). |
| **Browser playtest** | P2 | In dev, `window.__nobu.audio = audio`, `audio.stats()` (voices per bus, decoded bytes, scopes) and `audio.director.log` (the last 50 transitions with ctx time). In any build, `?audiolog=1` also keeps the transitions in `window.__audioLog` (§10.1). Path: menu → L1 → bird boss. Expect no console errors and sensible director log states. |

### 10.1 Debugging

- `?audiolog=1` in the page URL (AUDIO_SPEC §9) makes the director push every transition into `window.__audioLog` as `{ t, from, to, reason }`, where `t` is context time. The array is capped at the last 1000 entries. It works in production builds too.
- Without the flag, `audio.director.log` keeps the last 50 transitions, and `audio.stats()` reports voices per bus, decoded and fetched bytes, scopes, the deck's current track, HRTF panners in use and `errors` (audio failures counted by kind; each kind is logged to the console once).

---

## 11. Budgets

`tests/audio-coverage.test.js` enforces a separate **audio allowance**; the image boot budget (<1.5 MB, ≤10 requests before the title) is unchanged.

| Item | Allowance | Measured or estimated |
|---|---|---|
| `public/audio` on disk, both formats | ≤ 64 MiB | 54.8 MiB measured with all 402 sounds in: music 35.7, ambience 9.8, sfx 8.3, voice 0.7, ui 0.2 |
| One client's download over a full playthrough (one format) | ≤ 32 MiB | 22.1 MiB Opus measured |
| Bytes before the title is interactive | **0** | — |
| `boot` scope, fetched after the title | ≤ 200 KiB Opus and ≤ 40 requests (tested) | 31 ids, 40 Opus files (§9) |
| One `level:T` scope (SFX + bed + spots; music streams separately) | ≤ 2.33 MiB (was 1.2 MiB) | 1.75–2.02 MiB measured; largest `level:1` |
| One `boss:<key>` scope (SFX + bed; music streams separately) | ≤ 1.5 MiB (was 1.0 MiB) | 1.22–1.30 MiB measured; largest `boss:queen` and `boss:titan` |
| One streamed music track | ≈ 0.6–0.9 MiB Opus | — |
| Decoded PCM held at any moment (`audio.stats().decodedBytes`) | LRU cap 40 MiB, plus at most 2 decoded beds (~11 MiB each); `mus_level5` (~22 MiB) only inside Level 5 | — |

- `tests/audio-coverage.test.js` sums Opus sizes per scope from `fs.stat` (skipping files that do not exist yet) and fails above these numbers.
- **Rule: ambience beds count toward their scope.** Only music streams (`SampleEngine.streamed`); a looped ambience bed is fetched with its scope, decoded whole and pinned, so it stays inside the level and boss budgets. Beds are encoded stereo at 64k Opus / 96k AAC: 64k matched the processed master within ±0.5 dB in every band up to 16 kHz, the same as 80k, and passed the loudness, true-peak and loop checks. That makes each bed about 200 KiB instead of about 250 KiB. The beds were re-encoded from their processed masters without regenerating. `process-audio.mjs` in audio-overhaul still targets 80k for ambience, so a bed reprocessed with it must be re-encoded at 64k.
- **Rule: scope limits are the largest measured scope plus 15%.** With all 402 sounds in and the beds at 64k, the largest level scope was `level:1` at 2.02 MiB and the largest boss scope 1.30 MiB, so the limits are 2.33 MiB and 1.5 MiB.
- `dist/` grows from about 23 MB to about 77 MB. The step-B report must say so (AUDIO_SPEC §2 rule 3).
- **Rule:** startup and the first stage never wait on audio. There is no `await`, no readiness gate and no loading-bar step for audio.

---

## 12. Bugs fixed along the way

| Bug | Fix | Owner |
|---|---|---|
| 1-Up plays twice (`breakables.js:220-221`) | Delete the `audio.play('oneUp')` at :221; `session.addLife` (`session.js:999`) already plays it | P3 |
| Water landing plays `land` (`player.js:457`) | `sfx_nobu_splash` | P3 |
| Rescue barks use `setTimeout` (`dogs.js:131-132`) | Move them into the `update` timeline, which is pause-aware (§8.4) | P3 |
| Unlock in rAF outside a gesture (`game.js:271`) | `audio.installUnlock(window)` in `main.js` adds capture listeners for `pointerdown`, `keydown`, `touchend` and `click` that call `unlock()` synchronously inside the gesture. They are never removed, so later gestures resume a stopped context (§3). `unlock()` creates the context only with transient or sticky user activation, and otherwise only resumes (at most once per 250 ms). The rAF call at `game.js:271` stays as a harmless resume attempt | P1 |
| `tick` and `fade` ignore `{volume}`; `paw`/`gurgle` treat `p` as volume | Fix the recipes; `P_MODES` | P1 |
| `muted` is dead; `setVolumes` jumps the gain; linear sliders | Mute toggle; ramps; v² sliders and a Master slider, with a one-time save migration (§3) | P1 |
| Pause does not duck; the kennel inherits the previous song | Director `pause` duck; `mus_kennel` on entry | P2 |
| Per-frame explosion and tally bursts | Engine repeat gap (`minGapMs`) and voice caps | P1 |
| Silent boss beats (Cat or Titan defeat, Titan suction, lights-out and ult start, Cone rim slam) | §6.5 | P4 |

---

## 13. Work split: four parallel packages with disjoint files

Merge order: **P1 first**. P2, P3 and P4 code against §13.1 in parallel and rebase onto P1. Until P1 lands, their new methods are optional-chained no-ops and their tests use fakes.

Every package must:
- run `npm test` and `npm run build`;
- keep the calls listed in §4.6;
- convert the `legacyCallSiteOverrides` entries in its own files (counts are in the manifest: player 11, enemies 8, mechaBird 8, roombaTitan 7, …);
- touch no other package's files.

### 13.1 P1: core engine, manifest loader, delegation, listener, settings, mute

**Files:** `src/audio/audio.js`, `src/audio/engine.js` (new), `src/audio/manifest.js` (new), `src/audio/sound_manifest.json` (scope arrays and data fixes only), `src/main.js`, `src/core/save.js`, `src/game/trailMenus.js`, `scripts/check-audio.mjs` (new), `package.json` (the `audio:check` script), `tests/audio-engine.test.js`, `tests/audio-coverage.test.js`.

**API (exact):**

```js
// ---- src/audio/audio.js : export const audio = new AudioEngine()
//      (existing fields kept and assignable by tests: ctx, song, songName, rate, muted, musicGain, sfxGain, master)
audio.play(name: string, p = 1, opts?: { volume=1, pos?: Vec3Like, entity?: {pos: Vec3Like}, variant?: number|string, key?: any, delay?: number }): void
audio.loop(id: string, opts?: { key?: any, pos?: Vec3Like, entity?: {pos}, volume=1, rate=1 }): boolean   // keep-alive each frame; true = sample loop playing
audio.stopLoop(key: any, fade = 0.2): void
audio.playMusic(name: string): number|null      // unchanged contract; then director.request(name)
audio.stopMusic(): void                          // unchanged; then director.request(null)
audio.musicTime(name = songName): number|null   // unchanged
audio.setRate(r: number): void                   // unchanged; then engine.music.setRate(r)
audio.setVolumes(music: number, sfx: number, ambience = this.ambVol, master = this.masterVol): void   // slider positions 0..1, gain v²; ramps; ui + voice follow sfx
audio.setMuted(muted: boolean): void
audio.unlock(): void                             // gesture-only context creation (§12)
audio.installUnlock(target = window): void
audio.setHidden(hidden: boolean): void           // unchanged contract; also pauses/resumes streamed elements
audio.attach(game, save?): void                  // starts the engine rAF tick (listener, culling, ducks, director.update);
                                                 // applies save volumes/mute and subscribes to save changes
audio.setDirector(director: { bind(engine, synth): void, request(name: string|null): void, update(dt: number, game): void }): void
audio.stats(): { voices: {sfx, ui, voice, loops, spots, music}, decodedBytes: number, fetchedBytes: number, scopes: string[], deck: {id, state}|null, hrtf: number, errors: Record<string, number> }
audio.songMuted: boolean                         // director-owned; _schedule skips _playStep when true
audio.director: object|null                      // the registered director (dev log access)
audio.x: SampleEngine|null                       // null until unlock() with a real AudioContext
export const SYNTH_RECIPES: readonly string[]    // test-only export: the 70 recipe names

// ---- src/audio/engine.js : class SampleEngine (what director.bind() receives)
engine.now: number                                // ctx.currentTime
engine.context: { bossKey: string|null }          // refreshed each frame from the attached game; used by resolve()
engine.play(idOrName: string, p = 1, opts = {}): void
engine.loop(id, opts): boolean;  engine.stopLoop(key, fade = 0.2): void;  engine.stopLoops(filter?: (id) => boolean): void
engine.useScopes(names: string[]): Promise<void>  // declarative; never awaited by gameplay
engine.has(id): boolean     // manifest has playable files for this browser
engine.ready(id): boolean   // decoded (sfx/amb) or canplaythrough (stream)
engine.duck(key: string, db: number, { attack=0.03, hold=0, release=0.3, lowpassHz=null, bus='music' } = {}): void   // db 0 releases the key
engine.hush(ms = 220, { keep = ['boss', 'boss_voice'], musicDb = -30, ambienceDb = -30, sfxDb = -12, attack = 0.01, release = 0.3 } = {}): void
engine.setOutput(node): void                      // routes the mute gain into audio.js's output stage (§3)
engine.setBed(id: string|null, { fade=1.5, gainDb=0, lowpassHz=null } = {}): void
engine.spot(id: string, { minDist=10, maxDist=30 } = {}): void   // a random-position one-shot around the listener (ambience bus)
engine.setListener(pos, forward, up): void        // used by frame(); exposed for tests
engine.music: MusicDeck
  deck.prefetch(id): void
  deck.start(id, { at=now, offset=0, fadeIn=0.02, gainDb=0 }): Track
      // Track: {id, startAt, meta: {bpm, beatsPerBar, bars, loopSeconds, clockLocked}}
  deck.current: Track|null
  deck.fadeOut(track = current, { at=now, fade=0.3 }): void
  deck.crossfade(id, { at=now, dur=1.5, offset=0 }): Track                // equal-power
  deck.posAt(track, t = now): number             // song seconds from bar 1, unwrapped (bar lines: director.js nextLine(), §6.3)
  deck.setRate(r): void                                                    // legacy rate × semitone factor
  deck.setTone({ semitones=0, lowpassHz=20000, highShelfDb=0, gainDb=0 }, ramp = 0.3): void
  deck.tapeStop(dur = 0.6, to = 0.8, back = 0.2): void
  deck.synthFade(target: number, ramp: number): void                       // ramps the synth trim (musicGain) for handover

// ---- src/audio/manifest.js
export const MANIFEST: Map<string, Entry>            // Entry = a sound_manifest.json `sounds[]` item
export const ALIAS: Record<string, string>           // = legacyMap
export const P_MODES: Record<string, {mode: 'pitch'|'volume', clamp?: [number, number]}>
export const GROUP_DEFAULTS: Record<string, {range: number, ref: number, rolloff: number, minInterval: number}> & {byId: Record<string, {minInterval}>, duckIds: string[]}
export const FAMILIES: Record<string, string[]>
export function resolve(name: string, ctx?: {bossKey?: string, variant?: string}): {id, entry, pMode, clamp, synth}|null
export function urlsFor(entry, ext = pickExt()): string[]
export function entriesInScopes(names: string[]): Entry[]
```

P1 also does:
- The bus graph, limiter and ducking (§3); the voice manager, variation, LRU and lazy decode (§4, §9); spatial audio and loops (§5).
- Gesture unlock; settings rows Ambience and Mute; `ui_slider_tick` and settings navigation (`trailMenus.js:450-457`, back :340 → `ui_back`); `save.js` fields.
- `main.js`: `audio.installUnlock(window)` and `game.boot().then(() => audio.attach(game, save))`.

### 13.2 P2: music director and music hooks

**Files:** `src/audio/director.js` (new), `src/game/session.js`, `src/game/rushSession.js`, `src/game/kennel.js`, `tests/music-director.test.js`.

**Uses:** `audio.setDirector`, `engine.music.*`, `engine.duck` / `hush` / `setBed` / `spot` / `useScopes` / `loop` / `play`, `audio.musicTime` and `audio.songMuted`.

**Edits:**
- `director.js`: the §6, §7 and §9 tables, `snapshot(game)`, `MusicDirector`, and top-level `audio.setDirector?.(new MusicDirector())`.
- `session.js`:
  - `import '../audio/director.js'`.
  - :774 add `stg_boss_intro` + `sfx_boss_intro_impact`.
  - `onBossPhase` entry → `sfx_boss_phase_riser`.
  - :870 remove `bossRoar`; the director's final blow replaces it.
  - ~:345 `stg_level_start` (not remix, not on respawn).
  - `rescueDog` all-freed → `stg_rescue`.
  - `respawn` → `sfx_nobu_respawn`.
  - Trial new best (~:479) → `stg_new_record`.
  - Its one `legacyCallSiteOverrides` entry.
- `rushSession.js`: intro calls in `_enterBoss` and the riser in `onBossPhase`.
- `kennel.js`:
  - Constructor → `audio.playMusic('mus_kennel')`.
  - Jukebox `closeMode` → keep `stopMusic()` (the test asserts it), then `playMusic('mus_kennel')`.
  - Jukebox open → `sfx_kennel_jukebox`.
  - `dispose` stays `stopMusic()`.
- No `playMusic` call sites in `game.js` change: the director polls `game`.

### 13.3 P3: Nobu, dogs, kennel yard, enemies, props, world emitters

**Files:** `src/audio/surfaces.js` (new), `src/player/*.js`, `src/entities/*.js`, `src/world/stage.js` (`_emit` sound kinds, `'sound'` point and line emitters), `src/world/physics.js` (only if `Solid` needs `style`), `src/levels/**` (`'sound'` emitters, `stage.bedZones`, ambush and chase cues), `src/game/kennelScene.js`, `tests/surfaces.test.js`.

**Uses:** `audio.play(id, p, {pos, entity, variant, key, volume})`, `audio.loop?.()` and `audio.stopLoop?.()`. Every new method call is optional-chained, and every `loop` keeps a legacy fallback.

**Scope:**
- §8 in full.
- §5.3 gate replacement.
- §7 world and enemy emitters and `bedZones`.
- The `legacyCallSiteOverrides` in `player.js`, `entities/*` and `market.js` (e.g. `sfx_enemy_trooper_raise`, `sfx_enemy_pillbot_windup`, `sfx_enemy_pumppill_hop`, `sfx_enemy_shell_wobble`, `sfx_prop_*`, `sfx_pickup_*`), except the test-asserted sites in §4.6.
- Bugs: 1-Up, water landing, rescue `setTimeout`.

### 13.4 P4: bosses and UI

**Files:** `src/bosses/*.js`, `src/ui/*.js`, `src/game/game.js`, `src/game/menus.js`, `src/game/tallyView.js`, `src/game/completeTally.js`, `src/game/chain.js`, `src/game/masteryView.js`.

**Uses:** `audio.play(id, p, {pos, entity, key})`, `audio.loop?.()`, and the `boss.musicMood` field read by P2.

**Bosses:**
- `common.js` :697 → `sfx_boss_evolve_charge`; :736 → `sfx_boss_evolve_burst`; :882 → `sfx_boss_ult_ready`.
- `_ult_charge` / `_ult_release` in each ultimate.
- `{pos: this.pos}` or `{entity: this}` on every boss sound.
- `musicMood` (§6.5).
- The silent-beat cues and loops (§6.5).
- `queenArena.js:245` → the pillar ids `{pos}`, keeping the 3× `blipLow` that `queen-powers` asserts.
- The boss `legacyCallSiteOverrides`.

**UI** (by call site; legacy names stay valid through `legacyMap`):

| Cue | Site |
|---|---|
| `ui_pause_open` / `ui_pause_close` | `game.js:1048` / `:1186` |
| `ui_back` | back actions in `game.js`, `menus.js`, `controlsScreen.js` |
| `ui_cutscene_panel` | `game.js:595` |
| `ui_dialog_advance` | `game.js:612`, `ui.js:314` |
| `ui_tally_tick` / `ui_tally_stamp` | `tallyView.js` (keep the one `invincible` that `complete-tally` asserts) |
| `ui_chain_up` | the existing `chainUp` alias |
| `ui_banner` | level name, FIGHT and STAGE banners only |
| `ui_exchange_ok` / `ui_error` | `game.js:856-868` `_confirmExchange` |
| `ui_trial_tick` | the last 10 s of the trial clock, `ui.js:202` |
| `ui_unlock` | `game.js:661` |
| `stg_new_record` | the tally's new best chain |

- Dialogue typewriter blips stay synth (`ui_dialog_blip` / `ui_dialog_blip_low`, `status: synth`).

---

## 14. Deviations from AUDIO_SPEC §9

AUDIO_SPEC §9 lets a game keep a deviation when it has a reason, written here. "Spec" quotes AUDIO_SPEC (§9 unless another section is named).

| Item | Spec | nobu | Why |
|---|---|---|---|
| Low-health filter | 1.2 kHz low-pass | 4 kHz low-pass, plus a −1.5 dB duck (§6.4) | A maskless Nobu can spend a whole fight one hit from death, so the boss theme must stay clear. At 1.2 kHz it was buried in the integration playtest. |
| Low-health trigger | Enter below 25 % health, exit above 30 % | Mask 0, no guard and not invincible, in a live boss fight only. It enters after 0.4 s and leaves at once. | nobu has no HP bar. Levels get no low-health layer, because masks are 0 for much of normal play, so it would always be on. |
| Level 5 loop | 32 bars at the track's BPM (PROMPT_GUIDE: 60 s at 128 BPM), and transitions on the old track's next bar | 31 bars, 58.125 s. The track starts at `now + 0.05` at the `MarketClock` position, not on a bar line, and re-locks on the next bar after a drift over 30 ms (§6.1). | The 32-bar cut clicked at the loop seam. The track follows `MarketClock`, which runs on game time, so the clock decides where the track is, not the old track's bar grid. |
| Final-blow near-silence | Music and ambience −30 dB, non-player sfx −12 dB | The same values and times, but the `boss` and `boss_voice` groups are not hushed (`keep`), and the boss track fades out over 80 ms instead of sitting at −30 dB | The killing `sfx_boss_hit`, the boss's defeat cue and its voice must ring through the silence. The session calls `stopMusic()` on the defeat (transport semantics), and the victory comes from `stg_boss_defeated` and `stg_level_complete`. |
| Boss stage changes on the same track | Transitions on the next bar (at least 0.1 s ahead) | p1 → p1 +1st and queen p2 → p2 +1st change key at the evolve burst, not on a bar line. The fight's p1 starts at `now + 0.05`, on "FIGHT!". | The burst is the downbeat: the key change lands with the hit. At the fight start no track is audible to quantise against, because the intro faded it out. |
| Pause | Music −8 dB with a 900 Hz low-pass, ambience −10 dB | The same, and every keep-alive loop also fades to 0, with its keep-alive timer frozen | The world stands still behind the pause menu, so its machinery loops (sfx bus) go quiet too, and they resume without restarting. |
| Phones and tablets | A global cap of 32 voices on desktop; at most 8 HRTF panners | 24 voices and no HRTF (all panners equalpower) | The CPU cost of HRTF panners and voices matters on phones and tablets. The spec gives only desktop values. |
| Voice slider | §3: master, music, sfx and voice (where present) get sliders | The voice and ui buses follow the Sound effects slider; Ambience has its own slider | The voice bus carries only the bosses' vocal sounds (`vo_boss_*`). There are no spoken lines. |

---

## 15. Not built yet

AUDIO_SPEC items with no code (or no files) as of 77a917a.

- **The SFX, ambience, ui and voice files.** 288 manifest entries (228 sfx, 27 ambience, 19 ui, 14 voice) are `status: new` with no generation record. They are 402 queued ElevenLabs generations; see `docs/audio/gen_plan/README.md`. Until they land, these ids play their synth fallback or nothing, and the engine never fetches them. Only the 30 music ids (23 loops and 7 stingers) and the shared heartbeat have files on disk, in both formats.
- **The rest of the shared generic pack.** Only the heartbeat is installed. The pack's riser, phase hit and intro impact (`~/games/audio-overhaul/shared-pack/`) are not; nobu's own `sfx_boss_phase_riser` and `sfx_boss_intro_impact` wait in the generation queue.
- **The AAC priming and padding gap on streamed `.m4a` loops in Safari.** Streamed music loops with `el.loop`, so the encoder's priming and padding silence can sound at the seam where Safari plays the AAC file. Nothing trims it yet. The per-entry `stream: false` switch (§6.2) would decode the track instead, but no entry sets it.
- **Settings changed in another tab** do not reach a tab that is already open. `audio.attach` listens to `save.subscribe`, which fires only in its own tab; nothing listens for the `storage` event.
- **The synth Level 5 transport drifts during pause when there are no samples.** `musicTime` keeps advancing during pause (the §6.1 contract) while `MarketClock` stands still. The director's re-lock only moves the sample track, so with no `mus_level5` sample the synth song ends up behind or ahead of the platforms by the time spent paused.
- **A `combat` music state** (spec §5 minimum states). The director has no combat layer: enemy encounters in levels play over the level track.
- **A checkpoint stinger** (spec §5). Checkpoints play `sfx_pickup_checkpoint` on the sfx bus. There is no `stg_*` for them.
- **Manifest forms the code does not read:** `fallback: "legacy:<name>"`, `duck: "voice"` and `duck: {db, holdMs}` (voice lines duck music by bus, `buses.voice.ducksMusicDb`), and `spatial: "2d"` (screen-x panning; `normalise()` treats it as unpanned). No entry uses them today.
- **The stinger loudness check** (spec §9: stingers within ±3 LU of −16 LUFS). `npm run audio:check` runs `process-audio.mjs --check`, which peak-normalises stingers and checks their peak only.
