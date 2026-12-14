# Sound QA appendix 1 — existing audio code, music clock, tests, budgets


Repo root: `/Users/kenhiraoka/games/nobu/.claude/worktrees/audio-immersive-sound-60da32`. Paths below are relative to it. Short prefixes: `P`=src/player/player.js, `E/`=src/entities/, `B/`=src/bosses/, `G/`=src/game/, `L/`=src/levels/, `U/`=src/ui/.

There are 372 `audio.play` call sites. All 70 `case` names in `play()` are used, and no name is called that the engine lacks. No package dependency handles audio (only three and hub-sdk). index.html has no audio.

## 1. Engine API: `src/audio/audio.js` (a singleton `export const audio`, line 407)

| Member | Line | Behaviour | External callers |
|---|---|---|---|
| `ctx`, `master` (DynamicsCompressor), `musicGain`, `sfxGain`, `noise` | 29, 45-59 | Created lazily in `unlock()`. The graph is music/sfx gain → compressor → destination | Tests set `audio.ctx = {}` or a fake `{currentTime}` directly |
| `musicVol=.6`, `sfxVol=.8`, `song`, `songName`, `rate=1`, `muted=false` | 30-35 | `muted` is only read in `play()`. **Nothing ever sets it.** | Only tests read or assign these |
| `unlock()` | 39 | Creates the context, starts a 25 ms `setInterval` scheduler, re-anchors a song queued before unlock, and resumes if suspended | `G/game.js:271` (every frame where `input.anyPressed()`, inside rAF, not inside the gesture handler), `G/game.js:545` (title activate), `G/trailMenus.js:416` (trail/settings click) |
| `setHidden(bool)` | 72 | Suspends the context when the tab hides and resumes only if it did the suspending | `src/main.js:19` (visibilitychange) |
| `setVolumes(music, sfx)` | 85 | Writes `gain.value` directly. Music bus = `music*0.5` | `G/game.js:215` (boot, from save), `G/trailMenus.js:70` (settings slider) |
| `now` getter | 93 | `ctx.currentTime`, or 0 | Internal only |
| `play(name, p=1, {volume=1})` | 143 | One switch with fresh oscillator/noise nodes per call. Does nothing if no ctx or `muted` | See the table below |
| `playMusic(name)` | 304 | Idempotent if `name === songName` (returns the existing `startTime`). Returns the scheduled start ctx time, or null for an unknown song | 17 sites (section 2) |
| `stopMusic()` | 322 | Clears the song | `src/main.js:22` (crash halt), `G/kennel.js:27,82`, `G/rushSession.js:208`, `G/session.js:869` |
| `musicTime(name=songName)` | 325 | `transportTime + (now - transportAnchor) * rate`. Returns null if no ctx, no song, or the name differs | **Only `E/market.js:35`** |
| `setRate(r)` | 331 | Throws if r ≤ 0. Re-anchors the transport and realigns the step grid | 13 sites (section 2) |
| `_osc`, `_noise`, `_schedule`, `_alignMusicStep`, `_playStep` | 96-404 | Private | Spied or mocked by `tests/reward-audio`, `tests/music-clock` |

Indirect uses:
- `U/controlsScreen.js` receives `audio` through deps and calls `this.audio?.play?.()`; it is injected from `G/menus.js:120`.
- `G/kennel.js:3` and `E/market.js:7` import `SONGS` directly.

### `play()` call sites

**p** means the pitch argument is passed. **vol** means `{volume}` is passed. ⚠ means the argument is ignored by that recipe.

| Sound | Call sites | Trigger | Args |
|---|---|---|---|
| menu | G/game.js:535,536,612,829,841,848,901,905,906,1048,1086,1136,1164,1165,1172,1186,1250,1267,1268,1277,1500,1501; G/menus.js:53,75,76,78,90,127; G/trailMenus.js:332,417; G/kennel.js:38,54; U/ui.js:314; U/controlsScreen.js:57,113,122,130,152,182,186 | Menu cursor, back, open pause/system menu, cutscene/dialog advance | – |
| select | G/game.js:548,853,898,907,908,912,915,916,968,1178,1454,1508; G/menus.js:93,118; U/ui.js:347 (tutorial popup); U/controlsScreen.js:81,137 | Confirm | – |
| hurt | U/controlsScreen.js:76 | Key rebind rejected (not used for player damage) | – |
| blip | U/ui.js:305 `audio.play(d.blip)`; G/game.js:603; E/dogs.js:70; E/boxes.js:87; G/tallyView.js:32,34 | Dialog typewriter every 3 characters (speaker `blip` for queen/mask/nobu/bird/narrator, from `src/story/script.js:5-14`); cutscene speaker; caged-dog whimper (<9 m); timed-box cue change; tally count-up | tallyView:32 p = `1+n/N` |
| blipLow | U/ui.js:305 (titan/cat/cone/voice speakers); G/game.js:603 (`p.speaker.includes('CONE')`); B/pumpQueen.js:548; B/queenArena.js:204,245 | Low dialog voice; Queen pillar tells | – |
| tick | B/queenArena.js:245 (`rising ? 'tick' : 'blipLow'`); E/gatedObjects.js:152; E/props2.js:140; E/secrets.js:146; E/gauntletMetronome.js:12 | Pillar rising; timed-door countdown; Toaster cycle; Good Boy Route reveal; gauntlet blink-box on-beat (<18 m) | metronome passes vol .35 ⚠ (tick ignores volume) |
| jump | P:239,483; E/enemies.js:791 | Jump / hang jump; PumpPill hop | – |
| doubleJump | P:497,875; B/evilCone.js:805; B/pumpQueen.js:718 | Air jump; rescue; Cone; Queen chant | pumpQueen p `.8+chants*.08` ⚠ |
| land | P:457,692 | Water landing; flop landing | – |
| slide | P:303,542,565 | Skid; slide start; dust dash | – |
| whoosh | P:362,374,554,565,657; G/game.js:595; G/session.js:461; E/gatedObjects.js:114; E/laundry.js:39,97; E/props.js:468,545; E/props2.js:195; E/breakables.js:525; L/environmentKit.js:87; L/riverRoutes.js:81; L/l1Ambush.js:11; B/bigCat.js:360,471,528; B/mechaBird.js:341; B/evilCone.js:471 | Moon jump, glide, zoom, air dash, cutscene panel, gate clear, laundry legs, swing hammer, rope bridge, rug pull, ambush drop, boss swipes | P:565 p .8 ⚠ |
| gust | P:395,603; B/mechaBird.js:456,464 | Glide loop (0.32 s); bark; bird wind | – |
| bite | P:520 | Bite | – |
| bark | P:602; E/dogs.js:131,132 (setTimeout 180/700 ms) | Player bark; freed dog | dogs p `1+rand*.2`, 1.2 |
| chime | P:531; G/game.js:661; G/session.js:473; G/tallyView.js:38; E/market.js:48; E/gatedObjects.js:181; E/hiddenBone.js:24; E/glowworm.js:119,143; E/pipelineShutter.js:58; B/catPowers.js:113; B/pumpQueen.js:388,607 | Moon charged, unlock banner, market platform about to rise, gate solved, bone, glowworm, shutter contact | – |
| beep | E/market.js:48; E/breakables.js:405; L/factoryControllers.js:27; B/catPowers.js:169; B/mechaBird.js:578; B/roombaTitan.js:322,535 | Market about to fall; Cat fuse; factory alarm; telegraphs | breakables p 1.5/1; factory p 1/.65 |
| break | E/breakables.js:105,302; E/mysteryBackpack.js:34; E/props.js:279; E/ride.js:62; E/secrets.js:60 | Backpack/trampoline break, cracked floor, ride crash, Bark Rock | p = `session.chainSoundPitch` = 2^(min(n-1,12)/12) (G/rewards.js:6) |
| squash | E/enemies.js:203; E/canyonHazards.js:89; E/props.js:697 | Enemy stomped (combo pitch), coconut stomp | enemies p chain |
| chainUp | G/chain.js:33; G/tallyView.js:37 | Combo 5/10 punch; tally best chain | – |
| ticket | E/tickets.js:93,125; E/props.js:394; G/tallyView.js:32 (dogs) | Ticket pickup (±4% random) | p ignored |
| oneUp | G/session.js:462,628,999; G/game.js:1344; G/tallyView.js:43; E/breakables.js:221; E/hiddenBone.js:24; E/secrets.js:61,134; E/polaroid.js:36; G/session.js:508 (`medal ? 'oneUp' : 'checkpoint'`) | Lives, bones, secrets, polaroid, medal | – |
| checkpoint | G/session.js:435 (`kept ? 'checkpoint' : 'fade'`),508,554,597; E/breakables.js:348; E/secrets.js:166 | Checkpoint, gauntlet clear, snacks | – |
| fade | G/session.js:435; E/glowworm.js:130; E/polaroid.js:29 | Lost checkpoint; glowworm; grey polaroid | polaroid vol .3 ⚠ (fade ignores volume) |
| mask / maskLost / invincible | G/game.js:1015 / P:756,786,803 / G/session.js:1007, G/tallyView.js:39 | Mask pickup / hit absorbed by mask or guard / 3 masks | – |
| death / rugDeath | P:895 (`type==='rug'`); E/enemies.js:815 | Player death; PumpPill death | – |
| explosion | E/breakables.js:22 (`explode()`); E/gatedObjects.js:56; E/enemies.js:814; B/common.js:547,736; B/mechaBird.js:597,712,718; B/evilCone.js:735,933,942; B/pumpQueen.js:757 | Blasts; boss death (mechaBird:712 / evilCone:933 random per frame, `dt*6` / `dt*10`) | gatedObjects vol .6 |
| boing | P:362; G/session.js:392; E/props.js:326; E/props2.js:138; E/breakables.js:287,839; E/enemies.js:770,996; E/pumpStone.js:31; B/common.js:477; B/mechaBird.js:552 | Bounce pads, trampolines, shell bounce | P p .7 ⚠; pumpStone p `1+pumps*.12` ⚠ |
| roll | E/props.js:109; E/props2.js:68,188,265; E/boxes.js:130,136; E/enemies.js:648; E/environment.js:83; L/l1CoconutChase.js:32; B/roombaTitan.js:320 | Crumble shake, rug pull, zipline loop, box warning, rising-water rumble | props2:265 vol .3; environment p .25 ⚠; titan p .7 ⚠ |
| whirr | G/session.js:356; E/props2.js:97; E/breakables.js:742; E/chaser.js:86,176; P/rideMotion.js:41 (`raft ? 'paddle' : 'whirr'`, every .55 s); B/mechaBird.js:248; B/roombaTitan.js:249,304 | Ride start, spin drum, vacuum, chaser, roomba motor | props2 vol .4; titan p .65 ⚠ |
| paddle | src/player/rideMotion.js:41 | Raft paddle every .7 s | – |
| switch | E/props.js:384; E/gatedObjects.js:149; E/breakables.js:611,741; L/factoryControllers.js:36 | Switches | – |
| clang | E/gatedObjects.js:163; E/boxes.js:175; E/enemies.js:889,905,985; E/breakables.js:822; E/pipelineShutter.js:59; B/roombaTitan.js:624,655,658 | Gates, lids, shutter open | – |
| zip | E/props2.js:279; E/breakables.js:663; B/evilCone.js:674; B/roombaTitan.js:522 | Zipline, zipped backpack | – |
| bonk | G/session.js:674; E/gatedObjects.js:59; E/chaser.js:164; L/environmentKit.js:107; B/roombaTitan.js:352,367 | Blocked or denied | – |
| knock | E/enemies.js:191; E/secrets.js:46; B/common.js:443 | Enemy hit; Bark Rock | – |
| stomp | E/enemies.js:333; E/canyonHazards.js:34; E/props.js:455,609; E/chaser.js:220; B/common.js:216,400; B/queenHelpers.js:195; B/catPowers.js:182; B/mechaBird.js:358; B/bigCat.js:421,499,575,614; B/evilCone.js:626,814 | Heavy impacts, crushers (<14 m) | – |
| chompHit | E/canyonHazards.js:88; E/props.js:467,687; B/common.js:430,512 | Bitten coconut/projectile | – |
| conePop | E/dogs.js:130; E/breakables.js:550; E/pumpStone.js:37; B/pumpQueen.js:649,756 | Dog freed, rug, pump | – |
| sphereBreak | E/breakables.js:167 | Blue sphere | – |
| pounce / hiss | E/breakables.js:450 / 406; B/bigCat.js (pounce 408,565,603; hiss 396,444,494,518); B/catPowers.js:26,196 | Cat | – |
| meow / yowl / laugh | B/bigCat.js:386 / 452,548,647 / 431; B/catPowers.js:127 (meow p 1.4 ⚠); E/chaser.js:176,247 (`legacy ? 'yowl' : 'whirr'`, `legacy ? 'meow' : 'laugh'`); laugh also B/evilCone.js:332,361,445,506,567,593,723 and B/pumpQueen.js:359 | Boss voices | – |
| bossRoar / bossHit | G/session.js:774,870; B/common.js:737; B/mechaBird.js:239,252,310,593,667; B/bigCat.js:556; B/evilCone.js:332,723,875; B/roombaTitan.js:692 (p .6 ⚠) / B/common.js:833 | Boss intro/death; boss damaged | – |
| charge | E/enemies.js:780; B/common.js:697,882; B/coneArena.js:155; B/mechaBird.js:452,488,503,601; B/evilCone.js:374,502,659 (p 1.3); B/pumpQueen.js:367,369 (p 1.5) | Wind-ups | p used |
| laser / shoot / missile / slash | laser: B/coneArena.js:159, B/mechaBird.js:512,606, B/evilCone.js:506,511,735; shoot: B/mechaBird.js:434,616,622,645, B/evilCone.js:360,391,435,548,663; missile/slash: B/common.js:232,281 | Boss attacks | – |
| suck | E/environment.js:63; E/chaser.js:86,260 (p .4); E/river.js:22 (p .45); B/evilCone.js:539,540,686 (p .7) | Rising water, smog wall, whirlpool | p = pitch (river and chaser likely meant volume) |
| gurgle / sizzle / splash | E/river.js:37 (p .5) / E/river.js:51 (p .2 ⚠) / E/raftController.js:24,28 | Outflow tell; oil slick loop 1.4 s; raft board/leave | – |
| paw | E/chaser.js:153 | Chaser footstep | p `.4+c*.6`, **used as volume** |
| crashSiren / cageRattle / peck / catnip / dizzy / stamp / flopStart / flop / flipOver / sniff / kennel | B/pumpQueen.js:297,408 / B/mechaBird.js:247 / 569 / B/catPowers.js:112 / B/bigCat.js:433,587,618, B/mechaBird.js:364, B/evilCone.js:699, B/catPowers.js:203 / G/tallyView.js:41 / P:666 / P:687 / E/enemies.js:974,980 / G/kennel.js:33,50,80, G/game.js:457 / G/kennel.js:15 | One-off cues | – |

## 2. Music

`src/audio/songs.js` has 16 songs. One token is a 16th note. Loop length = `tracks[0]` steps × 15/bpm.

| Key | BPM | Bars | Loop (s) | Selected by |
|---|---|---|---|---|
| boss5 | 132 | 8 | 14.545 | THEMES.boss5 (src/world/stage.js:34). Queen fight |
| level5 | 128 | 8 | 15.000 | THEMES[5] (stage.js:28, also `bpm:128`). **MarketClock-locked** |
| level6 | 136 | 8 | 14.118 | THEMES.river (stage.js:43); also `music:'level6'` in src/levels/registry.js:92 |
| boss4 | 140 | 8 | 13.714 | THEMES.boss4 |
| level4 | 112 | 8 | 17.143 | THEMES[4] (`bpm:112`, unused); gauntlet g3 |
| title | 118 | 4 | 8.136 | G/game.js:482 |
| map | 100 | 4 | 9.600 | G/game.js:657 |
| level1 | 132 | 8 | 14.545 | THEMES[1], THEMES.house (bonus ride); gauntlet g1 |
| level2 | 154 | 4 | 6.234 | THEMES[2] |
| level3 | 126 | 4 | 7.619 | THEMES[3], THEMES.cave; gauntlet g2 |
| boss | 146 | 4 | 6.575 | THEMES.boss1, THEMES.boss2 |
| finalBoss | 158 | 4 | 6.076 | THEMES.boss3 (Cone) |
| victory | 124 | 4 | 7.742 | G/game.js:1525 (credits); cutscenes at G/game.js:1320,1464,1468 |
| complete | 140 | one-shot, 28 steps | 3.0 | G/game.js:1291,1362,1383,1433; G/session.js:883; G/completeTally.js:20 |
| gameOver | 90 | one-shot, 20 steps | 3.333 | G/game.js:1483 |
| cutscene | 96 | 2 | 5.0 | `playCutscene` default (G/game.js:567,572); boss intros G/session.js:764, G/rushSession.js:115 |

- **Level → song wiring:**
  - The level registry (`src/levels/registry.js`) maps each level to `theme` / `bossTheme` keys in `THEMES` (`src/world/stage.js:22-120`).
  - Level start: `G/session.js:334` plays `stage.gauntletInfo?.music || stage.theme.music`.
  - Boss fight: `G/session.js:788` plays `stage.theme.music` (the arena theme).
  - Rush: `G/rushSession.js:130` plays `stage.theme.music`.
  - Gauntlet music comes from `src/levels/data/gauntlets.js:62-64`, attached at `src/levels/gauntlets.js:96`.
- **setRate:**
  - Invincibility 1.35: G/session.js:1009.
  - Gauntlet 1.08: G/session.js:333,1164,1219.
  - Reset to 1: G/session.js:596,1083,1292; G/game.js:1383,1476; G/rushSession.js:114 (1.35 if invincible),183,222,266.
- **Jukebox** (`G/kennel.js:20,35`): lists `Object.keys(SONGS)` in declaration order and shows raw keys (no labels). `closeMode` / `dispose` stops music.
- Pause does **not** pause or duck music.
- Minor data bug: `complete` track 2 has 30 tokens while track 1 has 28, so the last 2 steps never play.

## 3. Gameplay that depends on the music clock (critical)

**MarketClock** (`E/market.js:16-52`) is the only reader of `musicTime()`. Nothing else reads `audio.now` or `ctx.currentTime`. `BeatClock` in `E/boxes.js:17-32` and the gauntlet metronome use simulation time.

- **Setup:**
  - `bpm = SONGS[stage.theme.music].bpm` (fallback 120).
  - `step = 120/bpm`, i.e. 2 beats. Level 5: 0.9375 s, also `L5_STEP = 120/128` in `src/levels/data/pipeline.js:1`.
  - Created lazily by `L/kit.js:66,70` when a level places `market` or `ticker`.
- **Each frame:** `t = audio.musicTime(this.music) ?? (t + dt)`, then `k = floor(t/step)`.
  - `MarketPlatform` height is `clock.value(group)`: a smoothstep over 0.45 s between pattern levels.
  - `MARKET_PATTERNS` have lengths 4, 6 or 8 steps.
  - When `k` changes, the platform nearest the player (<18 m) plays `chime` (about to rise) or `beep` (about to fall).
- **Assumptions:**
  - `musicTime` is musical seconds since bar 1 and does **not** reset on loop.
  - It is multiplied by `rate`, so **markets speed up 1.35× during invincibility**.
  - It keeps advancing during pause (intended and tested).
  - It is frozen while the tab is hidden.
  - It returns null before unlock or while a different song plays; the clock then falls back to dt.
- **Edge cases:**
  - When audio unlocks mid-level, `unlock()` re-anchors `transportTime=0` (audio.js:60-64), so `t` jumps back.
  - Level 6 overrides the clock (`L/level6.js:95`: `bpm=128/1.4`, `step=(120/128)*1.4=1.3125 s`) but still reads `musicTime('level6')` at 136 bpm. It is time-locked, not beat-aligned.
- **Tests:**
  - `tests/music-clock.test.js`: playMusic returns `now+0.05` and is idempotent; warmup clamp; k across pause; setRate(0.5); null for another song; delayed scheduler rejoins the grid; non-loop stop; no duplicate note on rate change; level5 is 128 steps × 4 tracks, has a specific arp/lead/bass structure, and peak sum × 0.5 < 1.
  - `tests/pipeline-clocks.test.js`: mocks `musicTime` and checks the market follows absolute music time across respawn and pause.
  - Also `tests/props-timing.test.js:67-93`, `tests/pipeline.test.js:25`, `tests/remix-pipeline.test.js:71` (step .9375), and `tests/pipeline-routes.test.js` (sets `clock.t` directly).

**Contract the new engine must keep:**
- `playMusic(name)` returns the ctx start time and is a no-op for the same name.
- `musicTime(name)` returns null unless `name` is current, and is rate-scaled.
- Sample loops must be exactly bar-length (level5 = 15.000 s).
- `setRate` with samples changes pitch unless time-stretched.

## 4. Volume, mute, settings, unlock, hub

- **Save:** defaults `musicVol .6`, `sfxVol .8` at `src/core/save.js:90-91`; clamped 0..1 at 262-263.
- **Persistence:** `SETTINGS_FIELDS` (save.js:292) go to localStorage key `nobu-saviour-dog-settings-v1` (`SETTINGS_KEY`, save.js:41). Main save key is `nobu-saviour-dog-save-v1`.
- **UI:**
  - `settingsRows` 'Audio' (`G/trailMenus.js:58-72`) has "Music" and "Sound effects" sliders, 0-100 step 10.
  - Reachable from Title → SETTINGS (G/game.js:490,547), pause (1057,1174), game over (1488,1505), and the system menu (G/menus.js:45,83).
  - There is no mute toggle and no preview sound while dragging a slider.
- **Mute:** `audio.muted` is dead code (never set).
- **visibilitychange:** `src/main.js:16-20` calls `audio.setHidden`. The save flush (G/game.js:171) and hubBridge (src/hub/hubBridge.js:840) have their own listeners, but no audio.
- **Unlock:** see section 1. On Safari the rAF-path unlock may be outside a gesture.
- **Hub SDK:** no audio interaction. A grep of `vendor/hub-sdk` and `src/hub` found no AudioContext and no mute. When the feedback window is open (`game.held`), frames freeze but audio keeps playing.

## 5. Tests touching audio

- `tests/reward-audio.test.js` spies on **`_osc` / `_noise` arguments**. It asserts:
  - `break` sine 110→50; `break` with p=2 gives 220→100.
  - `squash` square 420→110 plus sine 200→60, doubled at p=2.
  - `chainUp` exact frequencies.
  - `blip` with random .5 is square 580→520, and p=2 gives 1160→1040.
  - `sniff` gives two exact `_noise` calls.
  - `kennel` gives 5 oscillators at .035.
  
  These are synth-internal and must be rewritten. The intent to keep is that pitch scales with p, the default pitch is unchanged, and the kennel arpeggio plays at half volume.
- `tests/unload-audio.test.js`: `setHidden(true)` calls `ctx.suspend` once and `setHidden(false)` resumes. A context that was not running is left alone.
- `tests/music-clock.test.js`:
  - Spies `_osc`, `_noise`, `_playStep` and `_schedule`, and reads `audio.song.tracks/steps/drums/nextTime/def.bpm`.
  - Asserts per-call `{volume}` scaling for explosion, whirr and roll.
  - Very synth-specific.
- **Mock shapes elsewhere** (new public methods called from gameplay would break these):
  - `{play}` only: about 25 files (boxes, gates, cone-powers, raft, moon-jump, queen-powers, titan-powers, and others).
  - `{play, musicTime:()=>null}`: pipeline*, remix-pipeline, remix-river, props-timing.
  - `{play, setRate}`: cat-powers, gauntlet-stages, moon-return-coverage.
  - `{play, playMusic, stopMusic, setRate}`: rush-session, session-retire, river-goal-lifecycle, pipeline-lifecycle, remix-lifecycle.
  - Proxy auto-fn: enemy-ground, respawn-safety, trial-freeze-retry.
  - Others use `vi.spyOn(audio, 'play' | 'playMusic' | 'stopMusic' | 'setRate')` on the real singleton, which must import cleanly in jsdom (no fetch or AudioContext on import).
- **Assertions on cue names/args:**
  - `tests/chain-runtime.test.js`: `('break',1)`, `('break',2)`.
  - `tests/queen-powers.test.js`: `('charge')`, `('charge',1.5)`, `chime`, three `blipLow`.
  - `tests/bird-powers.test.js`: `cageRattle`, `peck`.
  - `tests/gauntlet-stages.test.js`: `tick` counts.
  - `tests/complete-tally.test.js`: one `invincible`.
  - `tests/pipeline-shutter.test.js`: two `chime`.
  - `tests/moon-jump.test.js`: `chime`.
  - `tests/river-goal-lifecycle.test.js`: no `oneUp`.
  - `tests/kennel-ui.test.js`: `playMusic(Object.keys(SONGS)[0])` and `stopMusic` called.
  - `tests/session-retire.test.js`: `playMusic` not called.
  - `tests/gauntlet-runtime.test.js`: `setRate` called with 1 / 1.08.

## 6. Size, transfer and serving

- **Base path:** `vite.config.js:64-69`. Dev serve uses `/play/nobu/`; build and preview use **`/nobu/`**; `VITE_BASE` overrides both. `public/audio/x.ogg` would be served at `${import.meta.env.BASE_URL}audio/x.ogg`, the same way `src/art/assets.js:13` builds `BASE`.
- **ship-assets plugin** (vite.config.js:38-57): only rewrites `dist/assets/manifest.json` and drops `UNUSED` ids (`src/art/assetTiers.js:31`). Any other `public/` directory is copied verbatim.
- **Asset tiers** (`src/art/assetTiers.js`):
  - BOOT_TEXTURES/BOOT_MODELS load during `Assets.initBoot`.
  - Everything else loads in the background via `loadRest` (G/game.js:220).
  - LAZY items are DOM-only.
  - `Session.startLevel`, Rush, Kennel and Wardrobe wait on `Assets.isReady()` (G/session.js:304, G/rushSession.js:92, G/game.js:402-450,1193).
  - `preloadVictory` (`G/victoryPreload.js`, called at G/session.js:853) pre-decodes images during the last boss phase.
  - There is no per-level asset split; that was explicitly skipped (`CLAUDE_HANDOFF_STATUS.md:31`).
- **Byte budgets** are documented, not tested:
  - Target is a cold boot of <1.5 MB / ≤10 requests and <150 MiB decoded (`CLAUDE_HANDOFF_OPTIMIZATION.md:4,56,101`).
  - Measured: 5.90 MiB before the title, 11.37 MiB total, 148.9 MiB decoded (`CLAUDE_HANDOFF_STATUS.md:66-93`).
  - `public/assets` is about 23 MB on disk.
  - Measured with `tools/measure_boot.mjs`.
- The "budget" tests (`level-budget`, `canyon-budget`, `chase-budget`, `l1-chase-budget`) are **gameplay** budgets: ticket caps and chase-stop timing, not bytes.
- `tests/asset-tiers.test.js` checks that tier ids exist in the manifest and that boot loads only boot ids.

## 7. Weak points

1. **Master bus:** a single DynamicsCompressor (threshold −14, ratio 4, default knee/attack/release) on everything, with no limiter or makeup gain, so music pumps under SFX. There are no UI, ambience or voice buses, no ducking for dialogue or pause, and no reverb.
2. **Clipping-prone stacks:** before the compressor, sfx gain is .8.
   - `explosion` .8+.6, `stomp` .8+.5, `flop` .7+.5, `bossHit` .7+.6+.2.
   - Simultaneous pairs: `bossRoar`+`laugh` (evilCone:332,723), `oneUp`+`chime` (hiddenBone:24).
   - Bursts: per-frame random explosions on boss death, and tallyView loops that fire many blips in one frame.
   - There is no voice limiting or polyphony cap. Every call allocates nodes.
3. **Arguments silently ignored:**
   - Pitch is ignored for whirr, roll, bossRoar, meow, doubleJump, boing, whoosh and sizzle (call sites marked ⚠).
   - `{volume}` is ignored by `tick` (gauntletMetronome) and `fade` (polaroid).
   - `suck`/`gurgle` p values (.4–.5) are used as pitch where volume looks intended; `paw` uses p as volume.
4. **No spatial audio:** only hard distance gates (`distToPlayer() < 8/9/12/14/18`) in about 12 places. No panning, attenuation or listener.
5. **No ambience** (jungle, river, factory) and no footsteps or surface variation. Variation is limited to random detune on `ticket`, `bark` and `blip`.
6. **Engine quirks:**
   - `setVolumes` jumps `gain.value` with no ramp, so it can click.
   - The scheduler `setInterval` runs forever after unlock.
   - `muted` is unused.
   - `hurt` is never used for player damage.
   - The jukebox shows raw keys.
   - The Level 6 market is not beat-aligned to its music.
   - Invincibility speeds up the market platforms (side effect of a rate-scaled clock).
   - An unlock mid-level resets market time.

Note: I wrote two temporary name-list files to the session scratchpad, `/private/tmp/claude-501/s/860960879566/scratchpad/used.txt` and `/private/tmp/claude-501/s/860960879566/scratchpad/def.txt`, to compare defined and used sound names. Nothing in the repo was changed.
