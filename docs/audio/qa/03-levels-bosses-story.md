# Sound QA appendix 3 — levels, ambience emitters, bosses, story, health


Paths are relative to `/Users/kenhiraoka/games/nobu/.claude/worktrees/audio-immersive-sound-60da32/`. I edited nothing.

**How audio works today**
- All audio is synthesised (`src/audio/audio.js`).
- Sound effects: `audio.play(name, pitch, {volume})` at audio.js:143. It has no positional or 3D API.
- Music: `audio.playMusic(key)` at :304 plays patterns from `src/audio/songs.js`.
- Other music controls: `stopMusic` (:322), `musicTime` (:325) and `setRate` (:331).
- Song keys: `title`, `map`, `level1`–`level6`, `boss`, `finalBoss`, `boss4`, `boss5`, `victory`, `complete`, `gameOver`, `cutscene`. Each has its own BPM (songs.js:6–348).
- A level's music is `THEMES[key].music` in `src/world/stage.js:23–120`.
- **Constraint:** the Level 5 market platforms are locked to the music clock. `MarketClock` (src/entities/market.js:17,35) reads `audio.musicTime('level5')` and `SONGS.level5.bpm` (128). A new L5 theme must keep that BPM and grid, or the platforms go out of sync.

---

## 1. Levels and modes

Registry: `src/levels/registry.js:39–110`. Map order (:113) is `1, ride, 2, cave, 3, 4, 6, 5, rush, kennel`.

### Main levels and bonus stages

| id | Name | Theme key → music | Setting (sky / fog / decor) | Natural ambience |
|---|---|---|---|---|
| 1 | Bark Jungle | `1` → `level1` (132 BPM), stage.js:63 | Sky `bark_jungle_valley`, pale-blue fog. Palms, ferns, flowers, mossy rocks (decor.js:261–362). Lily pond, rope bridge, coconut hill, Burrow and Waterfall Hollow detours. | Jungle birds, insects, wind in palms (decor shader sways), pond lapping, waterfall in the Hollow |
| ride (bonus) | Roomba Rush | `house` → `level1`, stage.js:104 | Inside the Owner's House: hallway, toy piles, living room, sofa. Nobu rides a runaway vacuum (bonusRide.js:12–14) | House room tone, vacuum motor loop, clock tick, distant TV |
| 2 | Scratchpost Canyon | `2` → `level2` (154), stage.js:75 | Sky `canyon_mesas`, warm orange fog. Six strata colour bands (ochre → red clay), scratch posts, yarn piles. The Big Cat chases you; camera faces Nobu (level2Extended.js:9,113) | Dry desert wind, hawk cries, pebble trickles, the chasing cat's growls |
| cave (bonus) | Glowworm Grotto | `cave` → `level3` (shared with L3), stage.js:109 | Near-black fog 0x05040a, fogFar 34. Crystals, stalagmites, Lumi the glowworm lights the way (bonusCave.js:12–14), Underground River (bonusExtension.js:103) | Drips, cave reverb, low drone, underground river, crystal shimmer |
| 3 | The Cone Factory | `3` → `level3` (126), stage.js:92 | Sky `factory_skyline`, deep-violet fog. Conveyors, crushers, cone hammers, vats, steam pipes and vents (level3.js:14–15) | Machine hum, hydraulic thumps, belt rattle, hissing steam, alarm beeps |
| 4 | Laundry Day | `4` → `level4` (112), stage.js:55 | Sky `laundry_washroom`, warm cream fog. Laundry room, ironing board, kitchen, pantry, dark basement, boiler room | Washer/dryer drum, hot-iron hiss, fridge hum, toaster ticks, boiler rumble |
| 6 | Smog Rapids | `river` → `level6` (136). Also `music:'level6'` in registry :92. stage.js:38 | Sky goes from `rapids_wetlands` to `rapids_barge_yard` (d205–246). Grey-green fog. Raft route through 11 sections, Drain Mouth to Pump House (script.js:523). **No boss**: ends at the Pipeline gate | Constant river and rapids, waterfalls, drain gurgles, smog hiss, wetland frogs and birds, barge creaks |
| 5 | Pump & Dump Pipeline | `5` → `level5` (128), stage.js:24 | Sky `pipeline_harbor`, dark-purple fog with mint light. Section colours: Opening Bell steel → Liquidation Line red (stage.js:11). Tickers, market platforms, green pump water, Smog Wave, Trading Floor, Rug Pull, flood | Trading-floor crowd murmur, ticker chirps, opening bell, pipeline hum, smog roar |

### Meta screens and modes

| Mode | Where | Music today |
|---|---|---|
| Title screen | game.js:470–482 (`bg_title`) | `title` |
| Map / overworld | game.js:657 | `map` |
| Kennel (rescued dogs in a yard, title lighting) | game.js:451–459; kennelScene.js:7 | Inherits the previous song (no `playMusic` call on entry). The jukebox plays any `SONGS` key (kennel.js:20,35); closing it calls `stopMusic` (:27) |
| Boss Rush "CONE GAUNTLET" | rushArenas.js:14–20 (bird, cat, cone, titan, queen in order); rushSession.js:95–137 | `cutscene` during each intro (:115), then the arena's `theme.music` (:130). Silence between fights (:208) |
| Box Gauntlets g1 Jungle Crates / g2 Assembly Rush / g3 Hamper Hop | data/gauntlets.js:62–64 (themes 1, 3, house) | `level1` / `level3` / `level4`, played at rate 1.08 (session.js:333). Blink-box beat ticks: gauntletMetronome.js:12, boxes.js:87 |
| Smog Remix | `stage.remix` (stage.js:131–137): mirrored route, fog pulled toward 0x62516c | Same level song. Boss dialogue is skipped |
| Time trials | `session.trial` (banner at session.js:345) | Same level song |
| Cutscenes | game.js:567 `playCutscene` | `cutscene` by default; `victory` for rescues and endings (game.js:1320,1464,1468) |
| Results / game over | game.js:1291,1362,1383,1433 (`complete`); 1483 (`gameOver`) | — |

### Objects that should get looping 3D sound

| Level | Object | Created at | Class / existing sound |
|---|---|---|---|
| L1 | Lily pond water | level1.js:110 `k.water` | kit.js:199 water mesh; no sound |
| L1 | Waterfall Hollow (detour) | l1Extensions.js:80–87 | No sound |
| L1, L4, L6 | Coconut / orange / barrel rollers | level1.js:168; level4.js:112; level6.js:60,68 | `CoconutRoller` props.js:634 |
| L2 | Canyon chase cat | level2Extended.js:113 | canyonChase.js:5 → `Chaser` (chaser.js:55; paw sound at :153) |
| L2 | Toppling posts, yarn avalanche | — | canyonHazards.js:12 (stomp at :34), :49 |
| L3 | Conveyor belts | level3.js:57,110; level3Extension.js:36–61 | kit.js:137 `conveyorStrip`; reversing belt beeps at factoryControllers.js:9,27 |
| L3 | Crushers | level3.js:67–69,129–130; ext :40,56,61 | `Crusher` props.js:554 (stomp at :609) |
| L3 | Swing hammers | level3.js:102,104,160 | `SwingHammer` props.js:511 (whoosh at :545) |
| L3 | Updraft fan | level3.js:114 | `UpdraftFan` props.js:476 |
| L3 | Vacuum bots | level3.js:51,121,123 | Enemies |
| L3 + arena | Steam pipes, vats, vents (decor) | level3.js:171–173,198 | decor.js:420 (pipe puffs steam), :446, :464 |
| L4 | Soap suds pit | level4.js:50 | — |
| L4 | Spin drums (washer) | level4.js:52,60 | `SpinDrum` props2.js:32 (whirr per turn at :97) |
| L4 | Clothesline ziplines | level4.js:65–71,215 | props2.js:231 (roll at :265) |
| L4 | Steam fans, hot iron | level4.js:87–89 | `SteamFan` laundry.js:49; `Iron` laundry.js:21 |
| L4 | Toasters | level4.js:102,107 | props2.js:108 (tick, boing at :138–140) |
| L4 | Roomba stampede | level4.js:139 | `Chaser` (whirr at chaser.js:86) |
| L4 | Dark basement (Lumi) | level4.js:156 | — |
| L4 | Boiler flood | level4.js:201 | `RisingHazard` environment.js:35 (start suck at :63, roll loop at :83) |
| L5 | Tickers and market platforms | level5.js:23–46,80 | market.js:54,87 (chime / beep per beat at :48) |
| L5 | Green pump pool | level5.js:27 | — |
| L5 | Smog Wave chaser | level5.js:33 | chaser.js (suck at :260) |
| L5 | Belts, crushers, fan | level5.js:37,47 | See L3 classes |
| L5 | Rug Pull | level5.js:50 | props2.js:148 |
| L5 | Liquidation flood | level5.js:52 | `RisingHazard` |
| L5 | Atmosphere controller | — | `PipelineAtmosphere` pipelineControllers.js:40 |
| L6 | River / raft (whole level) | riverKit.js:10–17 (`k.raft`, falls) | `RaftController` raftController.js:9 (splash at :24,28) |
| L6 | Whirlpools | level6.js:49,52 | river.js:15 (suck at :22) |
| L6 | Outflow pipes | level6.js:40,50,78 | river.js:27 (gurgle tell at :37) |
| L6 | Slick, drift logs | level6.js:62; :39,50 | — |
| L6 | The Lock (rising water) | level6.js:44 | — |
| L6 | Barge Yard, Intake water | level6.js:54,72 | — |
| Cave, L4, L1 detour | Glowworm Lumi | — | glowworm.js:24 (chime / fade at :119–143) |

---

## 2. Bosses

### Shared machinery (`src/bosses/common.js`, `src/config/difficulty.js`)

**HP and stages** (difficulty.js:27–38)

| Boss | HP | Hits per stage | Stages |
|---|---|---|---|
| bird | 6 | 2 | 3 |
| cat | 6 | 2 | 3 |
| cone | 9 | 3 | 3 |
| titan | 9 | 3 | 3 |
| queen | 12 | 3 | **4** |

**Fields a music director can read** on `session.boss` (common.js:625–665):
- `hp`, `maxHp`, `phase` (1..stages), `stages`
- `state` (attack name), `stateT`, `vulnerable`, `active`, `defeated`
- `evolving` (non-null during the transformation)
- `charge` (0–1 ultimate gauge, fill times `ULT_CHARGE=[0,26,20,15,12]` s), `ultReady`, `ulting`

Also on the session: `session.phase === 'boss'` and `session.busy` (true during intros and cutscenes).

**Stage changes**
- `Boss.damage()` (common.js:827) plays `bossHit` and calls `ui.bossHp(frac, phase)`.
- At `hp<=0` it calls `session.onBossDefeated`.
- Every `phaseHp` hits it does `phase++` and calls `session.onBossPhase`.
- No separate enrage threshold exists: stage N *is* the escalation. The last stage is labelled "FINAL FORM" (common.js:656). Speed, tell length and combo length scale per stage (difficulty.js).

**Ultimate gauge:** plays `charge` when full (common.js:882). Good cue for an intensity layer.

**Evolve cinematic** (common.js:693–756): `charge` sound at :697, a 1.9 s charge-up, then the burst at :736–737 (`explosion` + `bossRoar`). It ends at 3.1 s.

**Shared projectile sounds** (common.js):
- `shockwave` → stomp (:216)
- `missile` (:232)
- `clawWave` → slash (:281)
- `_boom` → explosion (:547)
- Hit sounds: stomp (:400), chompHit (:430), knock (:443), boing (:477)

### Fight flow in `src/game/session.js`

1. **Start:** `startBoss()` :726 sets `phase='boss'` and builds the arena from `def.bossTheme`.
2. **Intro:** `playMusic('cutscene')` :764 → camera on the boss → `bossRoar` :775 → `boss.intro?.()` (Titan and Queen only) → `ui.say(BOSS_TALK.intro)`.
3. **Fight begins:** `ui.bossShow` :786, then `playMusic(stage.theme.music)` :788, "FIGHT!" banner, `boss.start()`.
4. **Stage change:** `onBossPhase` :804 → boss inactive → `evolve` → "STAGE n" banner → dialogue → `ui.bossHp` → `beginPhase` :853. Victory screens preload at the final stage.
5. **Defeat:** `onBossDefeated` :857 → `stopMusic` :869 → `bossRoar` → death line → after 2.6 s `playMusic('complete')` :883 → after 6.2 s `levelCleared` (game.js:1299) → RESCUE cutscene with `victory`.
6. **Boss Rush:** the same flow in rushSession.js:95–137 (`phaseCheckpoints=false`).
7. **Ultimate in effect:** the "boss song" today is just the arena's theme music with no stage variation.

### Boss summary

| Boss | Ends level | Arena (theme → music) | Lore (BOSS_TALK, script.js:86–150) |
|---|---|---|---|
| MECHA BIRD (mechaBird.js) | L1 Bark Jungle | Clifftop Nest: sunset, palms on floating rocks (level1.js:237). Wind lanes from stage 2 (birdArena.js:18). `boss1` → `boss` | Courier bird. "Delivery guaranteed in 30 seconds." Carries a cone cargo cage |
| THE BIG CAT (bigCat.js + catPowers.js) | L2 Scratchpost Canyon (also chases you through it) | Moonlit Litterbox: night, scratch posts, yarn; edge tiles fall (catArena.js). `boss2` → `boss` | The Evil Cone pays it in tuna. Laser dot, knocks things off shelves |
| THE EVIL CONE (evilCone.js) | L3 Cone Factory (original final boss) | Throne of Shame: magenta void, cone stacks, pipes, pedestals, rug tiles, smog (coneArena.js). `boss3` → `finalBoss` | "I am the Cone of Shame! I am inevitable!" Uses pump.fun pills and rug pulls |
| ROOMBA TITAN (roombaTitan.js) | L4 Laundry Day | Titan Living Room: closing walls, pillars, table legs, TNT cats, lights-out (titanArena.js:153–221). `boss4` → `boss4` | "DEEP CLEAN." Works for the Pump Queen. Robotic voice (blipLow) |
| THE PUMP QUEEN (pumpQueen.js) | L5 Pipeline (true final) | The Candle Chart: 12 outer + 4 inner candle pillars rising green / falling red; tickers show pump / dump / zero (queenArena.js:187,227–245). `boss5` → `boss5` | "Who do you think pumped the Evil Cone? Me." "Buy the top." Dies saying "buy the dip" |

### MECHA BIRD
Plans per stage: mechaBird.js:256–259. Stage-change reaction: `rage` state :300 (roar at :310).

| Attack | Tell / wind-up | Impact | Current sound |
|---|---|---|---|
| aim → dive | `beginAttack` :239 roar; lock-on :319 | Ground slam :352–364 (`stuck`, vulnerable :372) | whoosh :341; stomp + dizzy :358, :364 |
| volley | Charge :411 | Feather fan :427 | shoot :434 |
| gust | Wind-up charge :452 | Gust :456, :464 | — |
| laser | Charge :488, :503 | Sweep firing :512 | laser |
| missiles | — | :519–533 | Silent fire; projectile plays `missile` |
| eggs | — | :538 | boing :552 |
| perch / peck | Head tell :557 | — | peck :569 |
| cage | whirr :248 | beep :578 | cageRattle on land :247 |
| escort drones | roar :252 | — | — |
| bomb | — | :630 | shoot :645 |
| ultimate | Charge-up :591 (roar + shake) | Release :597 (explosion); laser :601–606; rings :616 | — |
| tired (stage 2) | :386 vulnerable crash-land | — | No sound |

- Hurt: `onHit` :666 (roar).
- Defeat: `defeatAnim` :699, spiral with explosions :712, final blast :718.

### THE BIG CAT
Attack pool by stage: :650–668. Ultimate is `frenzy` :545 (yowl :548, roar :556, pounce :565, stomp :575).

| Attack | Tell / wind-up | Impact / result | Current sound |
|---|---|---|---|
| swipeUp → swipe | :356 | Hit check :371 | whoosh :360 |
| cough (hairballs) | :377 | — | meow :386 |
| countdown → leap (pounce) | Hiss at "3" :396 | Land :421, shockwave from stage 2 :428 | pounce :408; stomp :421; laugh on hit :431; dizzy on miss :433 |
| angry | — | — | yowl :452 |
| yarn | — | — | whoosh :471 |
| claws | hiss :494 | stomp :499 | — |
| tailspin | hiss :518 | — | whoosh :528 |
| zoomies dashes | yowl :647 | — | pounce :603; stomp :614 |
| dot laser | beep catPowers.js:169 | Leap :196 | — |
| table drop | catPowers.js:224, :207 | — | — |
| catnip (stage 3) | — | — | catPowers.js:112 |
| ghost | — | — | meow :127 |

- Vulnerable while `dizzy` (:437–444, hiss on recovery).
- Hurt: `onHit` :691. Defeat: rolls onto its back, `defeatAnim` :715. **The defeat animation itself has no sound.**

### THE EVIL CONE
Plans: `CONE_PLANS` :23–27. Stage-change reaction: `rage` :325 (roar + laugh :332).

| Attack | Tell / wind-up | Impact | Current sound |
|---|---|---|---|
| barrage | :341 | Fire :360 | shoot + laugh :360–361 |
| spiral | charge :374 | Bullets :391 | shoot |
| shock (slam) | Rise :400 | Rim slam :413 | **None at impact itself**; the shockwave projectile plays stomp |
| drops | — | :435 | shoot |
| summon minions | — | — | laugh :445 |
| sweep | — | — | whoosh :471 |
| lasers | charge :502 | :506, :511 | laser |
| vortex | suck :539–540 | :548 | shoot |
| grab | :553 | — | laugh :567 |
| clones | — | Stomp :626 | laugh :593 |
| shame (homing) | charge :659 | :663 | shoot |
| rugpull | — | — | zip :674 |
| tide (smog) | — | — | suck :686 |
| `_slam` | — | :808 | stomp :814 |
| ultimate | :717 (roar + laugh :723) | Release :735 | Stage 3 smog laser: coneArena.js:155, :159 |

- Vulnerable during `overheat` :692 (dizzy :699, window from :701).
- Hurt: `onHit` :873 (roar). Defeat: `defeatAnim` :920, explosions :933, :942.

### ROOMBA TITAN
Plans: :14–31. Every stage change re-arms the arena (`arena.setPhase`) at :258.

| Attack | Tell / wind-up | Impact / result | Current sound |
|---|---|---|---|
| charge / recharge | Lane tell; motor loads at :437–443 | Wall hit `_wallHit` :355 | whirr :304; bonk :367 |
| cable sweep | Lane :476 | Arc :510–522 | zip :522 |
| swarm (mini-vacuums) | — | — | beep ×3 :535 |
| suction | Tell `tele(0.7)` | Pull + puff hurt :541 | **None** |
| stomp (falling legs) | — | Landing :565 | roll :320 |
| lightsout | LED flash | `arena.darken` :577 | **None** |
| ultimate | Power-up :586 | Spin, walls close, debris :589–608 | **None at start** |

- Vulnerability: `stun()` :345 (bonk). Hit only by belly-flopping the button (`onStomp` :610). Bite or slide gives `clang` :624, :655–658. Bark stuns during suction (:660).
- Intro: `intro()` :240, red scan line with whirr :249; ends with roar :692.
- Defeat: `defeatAnim` :705 (LEDs fade, props spray). **No audio.**

### THE PUMP QUEEN
Plans: :18–23. Stage 4 changes the ticker to "dump" and plays crashSiren in `evolve` (:294–297).

| Attack | Tell / wind-up | Impact / result | Current sound |
|---|---|---|---|
| mint pills | — | Spawns :468 | laugh :359 |
| wave | :486 | — | — |
| pump | charge :367; inflates over `tell` | Crown window `openWindow` :430 | — |
| dump | :439 | Landing :509–516 (+ second slam on stage 4) | Shockwave stomp |
| fomo beam | charge :369 | Pull :536 | — |
| airdrop | :371 | — | — |
| crash | 3 warning blips (queenArena.js:204; :548) | — | blipLow |
| liquidation | chime :388 | Safe-pillar chime :603–607 | — |
| wake (stage 4) | :555 | Shockwaves :565; dust-dash counter `onDash` :660 | — |
| ultimate | crashSiren :408; power-up :572 | Window :594 | — |
| pillar flip | — | queenArena.js:245 | tick / blipLow (near player) |

- Stage 3 bubble shield: `popBubble` :641 (conePop :649).
- Hurt: `onHit` :687 → `dump`.
- Intro: `intro()` :273. The green candle rises and 4 chants play (doubleJump :718).
- Defeat: :730. Deflates, ticker shows "zero"; conePop + explosion :756–757; crown flies off.

---

## 3. Story and cutscenes (`src/story/script.js`, `src/game/game.js`)

**Comic-panel cutscenes**
- Panels are `{img, speaker, text}` arrays: `INTRO` :20, `RESCUE[n]` :30, `ENDING` :60, `QUEEN_ENDING` :69, `SECRET_ENDING` :76.
- Played by `playCutscene` (game.js:567).
- On a new image: panel `whoosh`, caption fades in over 0.3 s.
- One blip per panel: `blipLow` if the speaker name contains CONE, otherwise `blip` (game.js:603).
- Advance on any key (`menu` sound, :612).
- There is no per-character typing in cutscenes.

**In-game dialogue**
- `ui.say(lines)` (ui.js:263) types the text and plays the speaker's blip every 3 characters (ui.js:305).
- Blip per speaker (`SPEAKERS`, script.js:4–14):
  - `blip`: queen, mask, nobu, bird, narrator
  - `blipLow`: titan, cat, cone, voice
- **There are no voice files anywhere.** Natural spots for voice barks or gibberish VO:
  - `BOSS_TALK` intro / phase2–4 / death lines (:86–150)
  - `LEVEL_INTRO` (:151) and `BETWEEN` (:200)
  - `VOICE_STING` (:18), a one-time line in the Cone fight (session.js:1017)

---

## 4. Player health (for a low-health music layer)

**What absorbs hits**
- Masks: `session.mask`, 0–3.
- Taking a hit (`player.hurt`, player.js:776) removes a mask first (`maskLost`, invulnerable for 1.7 s).
- Next is the Golden Collar's `player.guardCharges` (:799–816).
- After that, death. Pits and crushers call `die()` directly.

**Lives and invincibility**
- `save.data.lives` (session.js:997) is not used in boss fights or trials (:1101–1103).
- At 3 masks: 20 s invincibility (`session.invincibleT`), `invincible` sound, and music sped up to rate 1.35 (session.js:1002–1009). When it ends, music returns to normal and masks drop to 2 (:1215–1220).

**Low-health check, per frame**

`session.mask === 0 && !(game.player.guardCharges > 0) && !(session.invincibleT > 0)`

means the next hit kills.

**Event hooks**
- `session.setMask` (:1002) catches every mask change.
- `onPlayerHurt` (:915) and `onPlayerDeath` (:1064) cover hits and deaths.
- For bosses, `session.bossDeaths[phase]` and `bossStageDeaths` can feed a "struggling" layer.

**Watch out for:** death resets music rate to 1 (:1083). The gauntlet's 1.08 rate is restored at :1164.
