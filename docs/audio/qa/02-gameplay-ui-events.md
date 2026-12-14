# Sound QA appendix 2 — gameplay, animation, UI events and hooks


Paths below are relative to `/Users/kenhiraoka/games/nobu/.claude/worktrees/audio-immersive-sound-60da32/src/`. NONE means no sound plays there now.

**How the engine works today** (`audio/audio.js`)
- `audio.play(name, pitch=1, {volume})` is the only way to play an effect: about 80 synthesized names in one switch at lines 146-299.
- Every effect plays in plain stereo with no 3D position. It goes through `sfxGain`, then a compressor, then the output.
- Music has its own calls: `playMusic`, `stopMusic` and `setRate` (invincibility runs the music at 1.35x).
- Some call sites fake distance by only playing when Nobu is close, using `distToPlayer()` (`entities/entity.js:38`):
  - dog whimper under 9 m
  - Crusher under 14 m
  - SwingHammer under 12 m
  - Outflow under 18 m
  - Slick under 8 m
  - RisingHazard within 15 m along the track

  These are the first candidates to turn into real 3D sounds.
- Every `Entity` has a world position (`this.pos`, a THREE.Vector3, `entity.js:8`) and its scene object `this.obj`.

**Bugs and oddities found**
- **1-Up plays twice.** `OneUp.collect` (`entities/breakables.js:220-221`) calls `session.addLife`, which already plays `'oneUp'` (`game/session.js:999`), then plays `'oneUp'` again itself.
- **Wrong sound for drowning.** Falling into water plays `'land'`, not `'splash'` (`player/player.js:457`).
- **`'hurt'` is unused in gameplay.** Its only caller is the controller-bindings error at `ui/controlsScreen.js:76`.
- **Rescue barks ignore pause.** They fire from `setTimeout` at `entities/dogs.js:131-132`.

---

## 1. Player (Nobu)

### Moves

| Event | Hook location | Current sound |
|---|---|---|
| Ground jump | `player/player.js:472-484` `_jump` | `jump` (483) |
| Long jump (slide then jump) | `player.js:359-367` | only the plain `jump`; no distinct sound |
| Moon jump: charge starts | `player/moonJump.js:28` | NONE |
| Moon jump: fully charged | `player.js:530` `_moonCharged` | `chime` |
| Moon jump: launch | `player.js:362` | `boing` at 0.7 pitch + `whoosh` |
| Double / triple jump | `player.js:487-500` `_airJump` | `doubleJump`, same pitch every time; the Champion's Crown triple jump could step the pitch up |
| Tail glide: start | `player.js:374` | `whoosh` |
| Tail glide: loop | `player.js:392-397` | `gust` every 0.32 s |
| Variable-jump cut (jump released early) | `player.js:378-381` | NONE |
| Land, soft (impact between -6 and 0) | `player.js:669-696` `_onLand` | NONE |
| Land, normal (impact below -6) | `player.js:691-692` | `land` |
| Land, hard (impact below -14) | `player.js:693` | same `land`; only the dust grows |
| Landing on an entity that handles it (`solid.ref.onLand`) | `player.js:676-678` | that entity decides |
| Physics calls the land hook | `world/physics.js:173` and `:253` → `body.onLand(solid, impact, wasGrounded)` | — |
| Skid (sharp reverse at speed) | `player.js:301-303` | `slide` |
| Bite: start | `player.js:516-528` `_startBite` | `bite`, a two-click chomp |
| Bite: connects | `player.js:718-720` → `e.onBite` | each entity decides; a hit and a miss sound the same |
| Slide: start | `player.js:536-543` | `slide` |
| Slide: end | `player.js:545` `_endSlide` | NONE |
| Dust dash (bite during slide) | `player.js:559-570` | `whoosh` + `slide` |
| Zoomies: armed | `player.js:553-554` | `whoosh`, once |
| Zoomies: sprint loop | `player.js:284-287` (`this.zooming`) | NONE |
| Belly flop: wind-up spin | `player.js:660-667` | `flopStart` |
| Belly flop: start of the fall | `player.js:346` | NONE (a falling whistle would fit) |
| Belly flop: impact | `player.js:683-689` | `flop`, then `game.onFlop` → `session.onFlop` (`game/session.js:1271`) |
| Mega bark / Wizard Hat spell bark | `player.js:597-603` `_bark` | `bark` + `gust`; the spell bark has no sound of its own |
| Clown Collar air dash | `player.js:644-658` | `whoosh` |
| Air-dash recharge (on jump or landing) | `player.js:630` `_refillAirDash` | NONE |
| Hurt while wearing a mask | `player.js:783-797` | `maskLost` |
| Golden Collar absorbs a hit | `player.js:799-817` | `maskLost`; no distinct shield-break sound |
| Golden Collar recharges | `player.js:823` `rechargeGuard` | NONE |
| Coned (cone on head) | `player.js:751-763` `cone` | `maskLost` if a mask absorbs it, otherwise NONE |
| Cone clears | `player.js:765` | NONE |
| Trapped / escapes | `player.js:740` / `:234` | NONE |
| Death | `player.js:878-906` `die` | `rugDeath` for rug deaths, otherwise `death` |
| God-mode pit rescue | `player.js:862-876` | `doubleJump` |
| Zipline: grab / pulley loop | `entities/props2.js:279` / `:265` | `zip` / `roll` every 0.25 s |
| Zipline: let go | `player.js:239` | `jump` |
| Victory dance | `player.js:935` `victory()`; animation in `player/nobuAnim.js:281` | NONE |
| Death animations (angel wings, cone drop, flattened, rug spin) | `nobuAnim.js:298-343`; `player.js:908-930` | NONE beyond the death sting |

- Death types: `angel`, `puff`, `cone`, `flat`, `fall`, `rug`, `splash`. Only `rug` has its own sound.
- Respawn is `game/session.js:1121`: NONE.
- Animation timing hooks you can sync to:
  - squash after landing: `landT` under 0.16 s (`nobuAnim.js:169`)
  - stretch after jumping: `jumpT` under 0.18 s (`:174`)
  - double-jump flip: `flipT` from 0 to 1 over 0.42 s (`player.js:225`)
  - bark jaw open: `barkT` under 0.35 s (`nobuAnim.js:145`)

### Footsteps

**No footstep sound exists yet.** There are two places to hang one.
- **Animation phase** (best match): `nobuAnim.js:83`, `this.phase += dt*(speed*1.45+2)`.
  - The legs swing on `sin(phase)` (lines 86-87).
  - A footfall happens each time `phase` crosses a multiple of π, which gives alternating left/right steps.
  - Only count it while `runBlend > 0.01` (line 82).
  - The animator cannot reach the player or audio. It would need to expose a flag or callback that `player._animate` reads (`player.js:960`).
- **Timer**: `player.js:439-443`.
  - `stepT` fires a dust puff every 0.2 s when grounded and moving faster than 0.7× run speed.
  - It is cruder than the animation phase.
- The chase cat already plays footfalls in time with its gait (`entities/chaser.js:153`, `paw` scaled by distance). That code is a model to copy.

**Surfaces.** There is no surface or material system, but surface can be worked out from:
- `stage.themeKey` and each theme's ground/platform textures (`world/stage.js:23-118`):

  | Level | Ground | Platforms |
  |---|---|---|
  | 1 | jungle **grass** | **planks** |
  | 2 | canyon **trail** (closest thing to sand) | **boards** |
  | 3 | factory **metal plate** | tread deck |
  | 4 | laundry **parquet** | ceramic checker floors |
  | 5 | pipeline **metal plate** | tread |
  | river | wetlands | metal grating |
  | house | house floor | — |
  | cave | **cave rock** | — |
  | boss arenas | one floor texture each | — |

- `player.body.ground`: either `TRACK_GROUND` or a `Solid` whose kind is `static`, `moving`, `breakable` or `hazard`, with `.ref` pointing at the entity (`world/physics.js:12,32`).
- `body.groundSpan.style`: the track floor style (`ground`, `grating`, `ceramic`, `inlay`), applied at `world/track.js:256`.
- Water: `track.waterAt(s)` (`track.js:92`).
- There is **no snow**.

### Idle animations

| Idle | Location | Duration | Sound |
|---|---|---|---|
| `scratch` (leg scratches fast, `sin(t*34)`) | `nobuAnim.js:232` | 2.4 s | NONE |
| `yawn` | `nobuAnim.js:243` | 2.2 s | NONE |
| `tailChase` (jaw snaps, `sin(t*22)`) | `nobuAnim.js:255` | 1.8 s | NONE |
| `lookCam` (eyebrow wiggle) | `nobuAnim.js:265` | 2.6 s | NONE |

- Which idle plays is chosen at `nobuAnim.js:62-65`, after about 3.5 s of standing still.
- Breathing runs on `sin(t*2.6)` (line 54), which a pant could follow.
- There are **no pant, sniff or dig idles**.
- After 3 s idle Nobu turns to face the camera (`player.js:447`).

### Water, raft and ride

- **There is no swimming.** Water either kills (`stage.waterDeath='splash'`, `levels/riverKit.js:8`; `player.js:455-458`) or is crossed on the raft.
- Raft board / leave: `entities/raftController.js:24` / `:28`, both `splash`.
- Paddle loop (raft) or motor loop (vacuum ride): `player/rideMotion.js:40-41`, `paddle` every 0.7 s or `whirr` every 0.55 s.
- Ride crash: `player.js:419-427`, NONE (the vacuum gets hurt('flat')).
- Raft going over a waterfall: `raftController.js:51-53` (`raftFallAt`), NONE.
- Ride start: `game/session.js:356`, `whirr`.

### Mask and invincibility

| Event | Hook location | Current sound |
|---|---|---|
| Mask flies to Nobu, gained | `game/game.js:1015` | `mask` |
| Third mask, invincible | `game/session.js:1007` | `invincible` + music rate 1.35 |
| Invincibility ends | `session.js:1215-1219` | NONE |
| Last mask flies off | `entities/mask.js:78` | NONE |

---

## 2. Rescued dogs

- **Data**
  - Per-level dog lists: `LEVEL_DOGS` in `levels/metadata.js:13-22`.
  - Dog ids look like `breed-letter` (for example `1:shiba-a`). The total is 54; the Kennel shows up to 54 (`game/kennelData.js:38`).
  - **4 breeds**: shiba, corgi, pug, dalmatian (`entities/dogs.js:12`).
  - **One size in practice**: coned dogs are always 1.25. Background dogs are 1.0, Kennel dogs 0.9, the Buddy 0.8.
  - Rescue lines by breed: `story/rescues.js`.
- **3D entities**: `ConedDog` (`dogs.js:29`) is a full Entity with `pos`, so it can carry positional barks.
- **Rescue flow**: `onBite`, `onStomp`, `onTouch`, `onSlide` and `onFlop` all call `free()` (`dogs.js:115-141`):
  - `conePop`, then `bark` at +180 ms and +700 ms through `setTimeout`.
  - The bark pitch is random; it does not depend on breed.
  - `session.rescueDog` (`session.js:1028-1041`) updates the dog-counter HUD and shows banners such as "ALL DOGS FREE!". NONE beyond the cone pop and barks.
- **After rescue** (`dogs.js:86-111`), all NONE:
  - celebration hop/spin, 0-0.55 s
  - wagging bounce, 0.55-1.4 s
  - zoomies run-off, 1.4-2.4 s
  - vanish in sparkles, 2.4 s
- **Waiting dogs**: a whimper/paw every 3-6 s (`dogs.js:69-70`) plays `blip` if Nobu is within 9 m. It should become a positional whimper.
- **Background dogs** (`dogs.js:166`): decorative meshes only, some caged, not entities. Their position is known when placed. NONE.
- **Buddy** (`entities/buddy.js`): a rescued dog that follows Nobu, an always-active Entity with a walk animation (`update` at 26). NONE.
- **Kennel**
  - Logic: `game/kennel.js`. Scene: `game/kennelScene.js`.
  - The yard places up to 54 freed dogs on a grid with x/z positions (`kennelData.js:37-42`; `kennelScene.js:35-46`). They loop a dance/celebration animation or bob (`kennelScene.js:48-53`). No sound; ambient barks with position would fit.

| Kennel event | Hook location | Current sound |
|---|---|---|
| Golden reveal | `kennel.js:15` | `kennel` |
| Move cursor | `kennel.js:54` | `menu` |
| Open a mode | `kennel.js:33` | `sniff` for the sniffer, otherwise NONE |
| Buddy / fur choice | `kennel.js:38` | `menu` |
| Jukebox: play song | `kennel.js:35` | plays the chosen song (`playMusic`) |
| Jukebox: close | `kennel.js:27` | stops music |
| Leave Kennel | `kennel.js:44-46`, `:82` | NONE (music stops) |

---

## 3. Enemies, props, pickups, hazards and the world

### Enemies (`entities/enemies.js`; every enemy has `pos`)

| Enemy / event | Hook location | Current sound |
|---|---|---|
| Any enemy knocked out | `knock` 182-195 | `knock` |
| Any enemy squashed | `squash` 197-205 | `squash`, pitched by the combo chain |
| Enemy touches Nobu | `onTouch` 219-223 | the player's hurt sound |
| Patrol / footsteps | `patrol` 163 | NONE |
| Broccoli normal / spiky | `behave` 304; spiky bite hurts Nobu at 209 | NONE; no idle voice |
| Cone trooper: raises cone (telegraph) | 311-323 | NONE |
| Cone trooper: slam | 329-333 | `stomp` |
| Squirrel hop | 398 | NONE |
| Cone Drone propeller | 457 | NONE (should be a 3D loop) |
| Vacuum Bot brush | 490 | NONE (motor loop) |
| Bandit Mouse scurry | 522 | NONE |
| Yarn Ball rolling | 550-554 | NONE (rolling loop) |
| Pill Bot wind-up (telegraph) | 641 | NONE |
| Pill Bot tumble | 648 | `roll` |
| Pill Bot dizzy | 660 | NONE |
| Pill Bot split | 680 | `knock` |
| Pump Pill hop | 791 | `jump` |
| Pump Pill landing | 770 | `boing` |
| Pump Pill "graduate" | 780 | `charge` |
| Pump Pill dump | 809-815 | `explosion` + `rugDeath` |
| Lid Knight clang / slide knock | 888, 905 | `clang` |
| Shellback flip / rights itself | 977, 974 | `flipOver` |
| Shellback bonk / springboard | 985, 996 | `clang` / `boing` |
| Shellback late wobble warning (after 3.2 s) | 962 | NONE |
| Dust Bunny ambush drop | `entities/laundry.js:97` | `whoosh` |
| TNT Cat countdown | `breakables.js:396-406` | `beep` + `hiss` |
| TNT Cat pounce / explode | `breakables.js:450`; `explode()` at 17-22 | `pounce` / `explosion` |
| Chasers (big cat, smog wall) | `entities/chaser.js` 86, 153, 164, 176, 220, 247, 260 | start, footfalls in time with gait, roar, stomp, gloat, `suck` |

**Bosses.** All five extend `Boss` (`bosses/common.js:625`) and have positions: MechaBird, BigCat, EvilCone, RoombaTitan, PumpQueen. They are already well covered, with about 150 calls:
- hit: `common.js:833` `bossHit`
- defeat: `common.js:736-737` `explosion` + `bossRoar`
- projectiles: `common.js:216-547`
- boss start / defeated: `session.js:774` / `:870` `bossRoar`

### Breakables, springs and switches

| Object | Hook location | Current sound |
|---|---|---|
| Backpack break | `breakables.js:99-105` | `break`, chain pitch |
| Mystery backpack break | `entities/mysteryBackpack.js:34` | `break` |
| Zipped backpack tags | `breakables.js:663` | `zip` |
| Blue Sphere pop | 154-167 | `sphereBreak` |
| Trampoline bounce / break | 287 / 302 | `boing` / `break` |
| Snacks (this is the checkpoint) | 345-350 | `checkpoint` |
| Rug pull | 525, 550 | `whoosh`, `conePop` |
| Lint Roller | 611 | `switch` |
| Vacuum Switch | 741-742 | `switch` + `whirr` |
| Lunchbox | 822 / 839 | `clang` / `boing` |
| Crumble platform shake / fall | `props.js:109` | `roll` / fall NONE |
| Cracked floor | `props.js:279` | `break` |
| BouncePad | `props.js:326` | `boing` |
| Bone Switch press / platforms appear | `props.js:384` / `:394` | `switch` / `ticket` |
| Rope bridge | `props.js:455`, `:468` | `stomp`, `chompHit` + `whoosh` |
| Moving platform | `props.js:81` | NONE |
| Lily pad (sink) | `props.js:204` | NONE |
| Flip plank | `props.js:242` | NONE |
| Toaster | `props2.js:138-140` | `boing`, `tick` |
| Spin drum | `props2.js:97` | `whirr` per turn |
| Rug-pull tiles | `props2.js:188/195` | `roll` / `whoosh` |
| Pump stone | `entities/pumpStone.js:31,37` | `boing`, `conePop` |
| Bark Rock | `entities/secrets.js:46` (`knock`), `:60-61` | `break` + `oneUp` |
| Dust wall | `entities/gatedObjects.js:56/59` | `explosion` / `bonk` |
| Smog vent | `gatedObjects.js:114` | `whoosh` |
| Zoomie gate | `gatedObjects.js:149/152/163` | `switch` / `tick` / `clang` |
| Ride hazards smashed (cable, toy pile, furniture leg) | `entities/ride.js:57-62` | `break` |

### Pickups

| Pickup | Hook location | Current sound |
|---|---|---|
| Ticket on the ground | `entities/tickets.js:89-93` | `ticket` |
| Ticket flying in after a burst | `tickets.js:122-125` | `ticket`; the burst itself (`spawnFlying` 65) is NONE |
| 1-Up | `breakables.js:217-221` | `oneUp`, **plays twice** |
| Hidden bone | `entities/hiddenBone.js:24` | `chime` |
| Colored bone | `secrets.js:59` → `game.js:1344` | `oneUp` |
| Good Boy route revealed / jackpot | `secrets.js:134` / `:146` / `:166` | `oneUp` / `tick` / `checkpoint` |
| Freeze pack | `secrets.js:172` → `session.js:473` | `chime` |
| Polaroid | `entities/polaroid.js:29` / `:36` | `fade` / `oneUp` |
| Catnip (boss 2) | `bosses/catPowers.js:112-113` | `catnip` + `chime` |
| Pity snacks | `gatedObjects.js:181` | `chime` |
| Glowworms | `entities/glowworm.js:119/130/143` | `chime` / `fade` |
| Bonus round enter / leave | `session.js:392` / `:435` | `boing` / `checkpoint` or `fade` |
| Secret warp | `session.js:461-462` | `whoosh` + `oneUp` |

### Hazards and world loops that should be 3D

| Emitter | Hook location | Current sound |
|---|---|---|
| Stage emitters `steam` / `bubble` (pipes, vats, floor vents, rising liquid) | `world/stage.js:306` `emitter()`; ticked in `_emit` at 426 (skipped beyond 48 m); placed at `world/decor.js:442,459,460,468`, `levels/level4.js:228`, `entities/environment.js:57` | NONE. Each has x/y/z, which is ideal for looping hiss and bubble sounds |
| Per-theme ambience | `stage.js:409` `_ambient` (themeKey 1/2/river/other) | NONE. Ambient beds go here |
| Updraft fan / steam fan | `props.js:496`; `laundry.js:49` | NONE (fan loop) |
| Crusher | `props.js:600-609` | `stomp` on impact within 14 m; rising NONE |
| Swing hammer | `props.js:545` | `whoosh` at the top of the swing |
| Coconut roller | `props.js:653` (bite / stomp at 687 / 697) | rolling loop NONE |
| Toppling post / yarn avalanche | `entities/canyonHazards.js:34`, `:88-89` | `stomp`; `chompHit` + `squash` |
| Conveyors (`Solid.conveyor`) | `world/physics.js:14,133`; `bosses/arena.js:163` ConveyorZone | NONE |
| Factory belt that reverses | `levels/factoryControllers.js:27/36` | `beep` / `switch` |
| Whirlpool / outflow / oil slick | `entities/river.js:22` / `:37` / `:51` | `suck` / `gurgle` / `sizzle` |
| River flow, waterfalls | `track.waters`, raft fall spans | NONE |
| Rising liquid | `environment.js:63` / `:83` | `suck` / `roll` every 0.6 s |
| Iron (laundry) | `laundry.js:39` | `whoosh` at each turn |
| Market clock / shutter / metronome | `entities/market.js:48`; `pipelineShutter.js:58-59`; `gauntletMetronome.js:12` | `chime` / `beep`; `chime` + `clang`; `tick` |
| Pipeline atmosphere / dark zone | `levels/pipelineControllers.js:40`; `environment.js:92` | NONE |

---

## 4. UI, menus and HUD

| Screen / event | Hook location | Current sound |
|---|---|---|
| Title move / confirm | `game/game.js:535-536` / `:548` | `menu` / `select` |
| Cutscene panel / speaker caption / advance | `game.js:595` / `:603` / `:612` | `whoosh` / `blip` or `blipLow` / `menu` |
| Dialog text typing | `ui/ui.js:305` | each speaker's blip (`story/script.js:5-14`: `blip` or `blipLow`), every 3 characters |
| Dialog next line | `ui.js:314` | `menu` |
| Tutorial popup | `ui.js:347` | `select` |
| Banner, HUD counter bump, death card, fade | `ui.js:361` / `:178` / `:396` / `:421` | NONE |
| Pause open / move / pick / close | `game.js:1048` / `1164-1165` / `1172` / `1186` | `menu` / `menu` / `select` / `menu` |
| Pause Moves page, pause-exit menu | `game.js:1136`, `1086` | `menu` |
| System menu | `game/menus.js:53-127` | `menu` / `select` |
| Controller settings | `ui/controlsScreen.js:57-186` | `menu`; `select` when a binding is set; `hurt` when it is rejected |
| Settings (trail menus): open / activate | `game/trailMenus.js:332` / `:417` | `menu` |
| Settings: moving between items | `trailMenus.js:455-457` | NONE |
| Settings: slider change | `trailMenus.js:450-453` | NONE |
| Settings: back | `trailMenus.js:340` | NONE |
| Map: move / remix / play / wardrobe / exchange / hub | `game.js:896-920` | `menu` / `select` |
| Ticket exchange: step amount | `game.js:827-847` | `menu` |
| Ticket exchange: confirm | `game.js:850` | `select` |
| Ticket exchange: finished OK / failed | `game.js:856-868` `_confirmExchange` | NONE |
| Wardrobe: change slot / item / close | `game.js:1267-1268` / `:1250` / `:1277` | `menu` |
| Level-complete tally | `game/tallyView.js:29-50` `soundTally` | counter ticks `blip` (pitch rises); dogs count `ticket`; best chain `chainUp`; Kennel milestone `chime`; perfect `invincible`; bone stamps `stamp`, last one `oneUp` |
| Tally skip / prompt to continue | `game/completeTally.js:40-55` | NONE |
| Level clear / perfect / trial medal | `session.js:554`, `:628`, `:508` | `checkpoint`; `oneUp`; `oneUp` (medal) or `checkpoint` |
| Boss medals panel (Mastery screen) | `game/masteryView.js:11`; `bosses/medals.js` | NONE |
| Combo chain step | `game/chain.js:31-34` | `chainUp` only at threshold steps |
| Combo chain counter / end | `ui.js:210`; `chain.js:17-23` | NONE |
| Boss HP and charge bars | `ui.js:231` / `:236` | NONE |
| Trial clock | `ui.js:202` | NONE; no countdown ticks |
| Boss Rush | `game/rushSession.js` (music only); `game/rush.js` / `game/rewards.js` | NONE; pure logic |
| Game over | `game.js:1474-1510` | `gameOver` music, `menu` / `select` |
| Remaining lives go down | `session.js:~1102` | NONE |

---

## 5. Is there an event bus?

**No.** Nothing in `src` has `emit`, `.on(` or a `session.events` object. `world/stage.js:426` `_emit` is the particle emitter, not events.

These are the places everything already passes through, and the best spots to hook a bus or sound router:
- **Feedback**: `game.hitFeedback(kind)` (`game/game.js:1036`). Kinds: `kill`, `bossHit`, `maskLost`, `death`, `flop` (`config/feedback.js`). Fires on every kill, boss hit, mask loss, death and flop.
- **Session methods**:
  - `onEnemyDefeated` (`session.js:942`)
  - `addTickets(n, source)` (`:944`)
  - `addLife` (`:999`)
  - `setMask` (`:1004`)
  - `rescueDog` (`:1028`)
  - `checkpoint` (`:1043`)
  - `onPlayerDeath` (`:1064`)
  - `respawn` (`:1121`)
  - `onFlop` (`:1271`)
  - `onBossPhase` (`:804`)
  - `secretWarp` (`:452`)
  - `freezeClock` (`:470`)
- **Entity callbacks** (one per object): `onBite`, `onStomp`, `onSlide`, `onTouch`, `onFlop`, `onExplosion`, `onBark`, `onLand`, `onRespawn`, `onCheckpoint`, `onDash`. Nobu fires them from `player.js:699-737`.
- **Analytics breadcrumbs**: `game.feedback.breadcrumb(name, data)` already acts as a small event log. Names:
  - `level_start` (`session.js:344`)
  - `trial_finish` (`:479`)
  - `boss_start` (`:755`)
  - `boss_phase` (`:808`)
  - `boss_defeated` (`:861`)
  - `checkpoint` (`:1048`)
  - `death` (`:1081`)
  - `level_clear` (`game.js:1413`)
  - `game_over` (`game.js:1477`)
- **Settings change**: `save.subscribe(listener)` (`core/save.js:647`) is the only publish/subscribe in the code.
