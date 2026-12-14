# NOBU — Sound map (step C)

Every game event mapped to a sound id. Generated together with `src/audio/sound_manifest.json` (AUDIO_SPEC §7) and the SFX groups in `docs/audio/prompts.json`, so the three stay in sync. Hooks come from the audit (`docs/audio/qa/01..03`).

## Summary

- **286 new SFX/ambience ids** (403 generated files), **2 synth-only ids**, **30 music/stinger ids** (from `prompts.json` `groups.music`).
- Prompt estimate (SFX + ambience): **2786 credits**; music 12778; total 15564.
- Files: `public/audio/<bus>/<id>.ogg` + `.m4a`; variants `<id>_01..NN`. Buses: `sfx`, `ui`, `voice` (boss vocalisations, ducks music −6 dB), `ambience`, `music` (incl. stingers).
- Scopes: `boot` (streams in after the title), `menu`, `kennel`, `level:<themeKey>` (1, 2, 3, 4, 5, river, house, cave), `boss:<bird|cat|cone|titan|queen>`.
- Legacy: all 70 `audio.play` names map to a default id (`legacyMap`), with per-caller overrides (`legacyCallSiteOverrides`) and runtime resolvers (`bossRoar`, `laugh`, `bark`, `blip`, `explosion`). Call sites and tests keep the legacy names. Only `blip` and `blipLow` (the dialog typewriter) stay synth.
- Spatial: enemies, world emitters, dogs, props and boss sounds are 3D (`spatial: true`). These replace the hard `distToPlayer()` gates (whimper 9 m, crusher 14 m, hammer 12 m, outflow 18 m, slick 8 m, rising water 15 m) with distance rolloff.
- Takes: 2 for the 17 ambience beds and the 15 boss signature-voice prompts (pick the better take); 1 for everything else. Each variant has its own distinct prompt.
- Model minimum is 0.5 s, so UI and footstep prompts ask for 0.5 s and get trimmed during processing (leading silence under 5 ms).

Columns: **Var** = variants, **Prio** = voice priority (boss 90+ > player 70–85 > enemy 50 > world 40 > UI 30), **Status**: `new` (generate), `synth` (code only).

## UI

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Menu cursor move (title, map, pause, wardrobe, exchange step, kennel, controls) | `ui_move` | ui | ui | 1 |  | 30 | boot | new | menu | src/game/game.js:535,1164,1268; src/game/menus.js:53; src/game/kennel.js:54; src/ui/controlsScreen.js:57 |
| Confirm / select (title, map play, pause pick, tutorial popup, exchange confirm) | `ui_confirm` | ui | ui | 1 |  | 30 | boot | new | select | src/game/game.js:548,853,898,1172; src/game/menus.js:93; src/ui/ui.js:347 |
| Back / close menu (pause close, exchange cancel, wardrobe close, settings back) | `ui_back` | ui | ui | 1 |  | 30 | boot | new | menu | src/game/game.js:1186,1277; src/game/trailMenus.js:340 |
| Pause menu opens (music ducks) | `ui_pause_open` | ui | ui | 1 |  | 30 | boot | new | menu | src/game/game.js:1048 |
| Pause menu closes, gameplay resumes | `ui_pause_close` | ui | ui | 1 |  | 30 | boot | new | menu | src/game/game.js:1186 |
| Denied / invalid (key rebind rejected, ticket exchange failed) | `ui_error` | ui | ui | 1 |  | 30 | boot | new | hurt | src/ui/controlsScreen.js:76; src/game/game.js:856-868 |
| Dialog next line / cutscene advance | `ui_dialog_advance` | ui | ui | 1 |  | 30 | boot | new | menu | src/ui/ui.js:314; src/game/game.js:612 |
| Comic cutscene panel slides in | `ui_cutscene_panel` | ui | ui | 1 |  | 30 | boot | new | whoosh | src/game/game.js:595 |
| Level-complete tally counter tick (pitch rises with count) | `ui_tally_tick` | ui | ui | 1 |  | 30 | boot | new | blip | src/game/tallyView.js:32,34 |
| Tally bone stamp lands | `ui_tally_stamp` | ui | ui | 1 |  | 30 | boot | new | stamp | src/game/tallyView.js:41 |
| Combo chain threshold (5/10) and tally best-chain | `ui_chain_up` | ui | ui | 1 |  | 30 | boot | new | chainUp | src/game/chain.js:33; src/game/tallyView.js:37 |
| HUD banner slides in (FIGHT!, STAGE n, ALL DOGS FREE!, trial start) | `ui_banner` | ui | ui | 1 |  | 30 | boot | new |  | src/ui/ui.js:361 |
| Ticket exchange completed | `ui_exchange_ok` | ui | ui | 1 |  | 30 | boot | new |  | src/game/game.js:856-868 (_confirmExchange) |
| Settings slider step (preview at the slider bus volume) | `ui_slider_tick` | ui | ui | 1 |  | 30 | boot | new |  | src/game/trailMenus.js:450-457 |
| Trial clock final 10 seconds countdown tick | `ui_trial_tick` | ui | ui | 1 |  | 30 | boot | new |  | src/ui/ui.js:202 |
| Unlock banner (new item, bonus stage, kennel milestone) | `ui_unlock` | ui | ui | 1 |  | 30 | boot | new | chime | src/game/game.js:661; src/game/tallyView.js:38 |
| Dialog typewriter blip (queen, mask, nobu, bird, narrator), cutscene caption | `ui_dialog_blip` | ui | ui | 1 |  | 25 | boot | synth | blip | src/ui/ui.js:305; src/game/game.js:603 |
| Low dialog blip (titan, cat, cone, voice speakers) | `ui_dialog_blip_low` | ui | ui | 1 |  | 25 | boot | synth | blipLow | src/ui/ui.js:305; src/game/game.js:603 |

## Nobu

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Ground jump (also zipline let-go); 3 variants | `sfx_nobu_jump` | sfx | player | 3 |  | 75 | boot | new | jump | src/player/player.js:483 (_jump), :239 (zipline let go) |
| Double / triple jump (Champion Crown steps pitch up) | `sfx_nobu_jump_double` | sfx | player | 1 |  | 75 | boot | new | doubleJump | src/player/player.js:497 (_airJump) |
| Long jump (slide then jump) | `sfx_nobu_jump_long` | sfx | player | 1 |  | 75 | boot | new | jump | src/player/player.js:359-367 |
| Moon jump charge starts (crouch) | `sfx_nobu_moon_charge` | sfx | player | 1 |  | 75 | boot | new |  | src/player/moonJump.js:28 |
| Moon jump launch | `sfx_nobu_moon_launch` | sfx | player | 1 |  | 75 | boot | new | boing, whoosh | src/player/player.js:362 |
| Tail glide loop (start/stop, replaces gust every 0.32 s) | `sfx_nobu_glide_loop` | sfx | player | 1 | yes | 75 | boot | new | gust | src/player/player.js:374 (start), :392-397 (loop) |
| Soft landing (impact -6..0) | `sfx_nobu_land_soft` | sfx | player | 1 |  | 75 | boot | new |  | src/player/player.js:669-696 (_onLand) |
| Normal landing (impact < -6); 3 variants | `sfx_nobu_land` | sfx | player | 3 |  | 75 | boot | new | land | src/player/player.js:691-692 |
| Hard landing (impact < -14) | `sfx_nobu_land_hard` | sfx | player | 1 |  | 75 | boot | new | land | src/player/player.js:693 |
| Falls into water (water death), raft board/leave | `sfx_nobu_splash` | sfx | player | 1 |  | 75 | boot | new | splash, land | src/player/player.js:455-458 (was land); src/entities/raftController.js:24,28 |
| Bite start | `sfx_nobu_bite` | sfx | player | 1 |  | 75 | boot | new | bite | src/player/player.js:520 (_startBite) |
| Bite connects (enemy, projectile, coconut); 3 variants | `sfx_nobu_bite_hit` | sfx | player | 3 |  | 75 | boot | new | chompHit | src/player/player.js:718-720 (e.onBite); src/bosses/common.js:430,512; src/entities/props.js:467,687 |
| Bite misses | `sfx_nobu_bite_miss` | sfx | player | 1 |  | 75 | boot | new |  | src/player/player.js:718-720 (no target) |
| Slide start / skid | `sfx_nobu_slide_start` | sfx | player | 1 |  | 75 | boot | new | slide | src/player/player.js:536-543; skid :301-303 |
| Slide ends | `sfx_nobu_slide_end` | sfx | player | 1 |  | 75 | boot | new |  | src/player/player.js:545 (_endSlide) |
| Dust dash (bite during slide) | `sfx_nobu_dust_dash` | sfx | player | 1 |  | 75 | boot | new | whoosh, slide | src/player/player.js:559-570 |
| Zoomies armed | `sfx_nobu_zoomies_arm` | sfx | player | 1 |  | 75 | boot | new | whoosh | src/player/player.js:553-554 |
| Zoomies sprint loop (while player.zooming) | `sfx_nobu_zoomies_loop` | sfx | player | 1 | yes | 75 | boot | new |  | src/player/player.js:284-287 (this.zooming) |
| Belly flop wind-up spin | `sfx_nobu_flop_windup` | sfx | player | 1 |  | 75 | boot | new | flopStart | src/player/player.js:660-667 |
| Belly flop fall | `sfx_nobu_flop_whistle` | sfx | player | 1 |  | 75 | boot | new |  | src/player/player.js:346 |
| Belly flop impact (ducks music) | `sfx_nobu_flop_impact` | sfx | player | 1 |  | 80 | boot | new | flop | src/player/player.js:683-689; src/game/session.js:1271 (onFlop) |
| Mega bark (round-robin, 4 variants) | `sfx_nobu_bark` | sfx | player | 4 |  | 80 | boot | new | bark, gust | src/player/player.js:597-603 (_bark) |
| Wizard Hat spell bark | `sfx_nobu_bark_spell` | sfx | player | 1 |  | 80 | boot | new | bark | src/player/player.js:597-603 (_bark, wizard hat) |
| Clown Collar air dash | `sfx_nobu_air_dash` | sfx | player | 1 |  | 75 | boot | new | whoosh | src/player/player.js:644-658 |
| Hurt yelp (any hit; plays with mask loss / guard break) | `sfx_nobu_hurt` | sfx | player | 3 |  | 85 | boot | new |  | src/player/player.js:776 (hurt), :783-817 |
| Death sting (generic; puff and splash types use it) | `sfx_nobu_death` | sfx | player | 1 |  | 90 | boot | new | death | src/player/player.js:878-906 (die), :895 |
| Death type angel (wings float up) | `sfx_nobu_death_angel` | sfx | player | 1 |  | 85 | boot | new |  | src/player/nobuAnim.js:298-343; src/player/player.js:908-930 |
| Death type cone (cone drops on head) | `sfx_nobu_death_cone` | sfx | player | 1 |  | 85 | boot | new |  | src/player/nobuAnim.js:298-343 |
| Death type flat (crushed / flattened) | `sfx_nobu_death_flat` | sfx | player | 1 |  | 85 | boot | new |  | src/player/nobuAnim.js:298-343 |
| Death type fall (pit) | `sfx_nobu_death_fall` | sfx | player | 1 |  | 85 | boot | new |  | src/player/player.js:862-906 |
| Death type rug (rug pulled out) | `sfx_nobu_death_rug` | sfx | player | 1 |  | 85 | boot | new | rugDeath | src/player/player.js:895 (type===rug) |
| Respawn at checkpoint / god-mode pit rescue | `sfx_nobu_respawn` | sfx | player | 1 |  | 75 | boot | new | doubleJump | src/game/session.js:1121 (respawn); src/player/player.js:875 |
| Idle pant loop (3 intensities: calm, after run, heavy after boss stage) | `sfx_nobu_pant_loop` | sfx | player | 3 | yes | 40 | boot | new |  | src/player/nobuAnim.js:54 (breathing sin(t*2.6)); idle after ~3 s, src/player/player.js:447 |
| Idle: scratch | `sfx_nobu_idle_scratch` | sfx | player | 1 |  | 40 | boot | new |  | src/player/nobuAnim.js:232 (2.4 s) |
| Idle: yawn | `sfx_nobu_idle_yawn` | sfx | player | 1 |  | 40 | boot | new |  | src/player/nobuAnim.js:243 (2.2 s) |
| Idle: tail chase jaw snaps | `sfx_nobu_idle_tail_snaps` | sfx | player | 1 |  | 40 | boot | new |  | src/player/nobuAnim.js:255 (1.8 s) |
| Idle sniff / kennel sniffer mode | `sfx_nobu_idle_sniff` | sfx | player | 1 |  | 40 | boot | new | sniff | src/game/kennel.js:33,50,80; src/game/game.js:457 |
| Victory dance | `sfx_nobu_victory_bark` | sfx | player | 1 |  | 80 | boot | new |  | src/player/player.js:935 (victory); src/player/nobuAnim.js:281 |
| Raft paddle stroke (every 0.7 s) | `sfx_nobu_raft_paddle` | sfx | player | 1 |  | 75 | level:river | new | paddle | src/player/rideMotion.js:40-41 |
| Vacuum ride motor loop (Roomba Rush) | `sfx_nobu_vacuum_ride_loop` | sfx | player | 1 | yes | 75 | level:house | new | whirr | src/player/rideMotion.js:40-41 (was whirr every .55 s); start src/game/session.js:356 |

## Nobu footsteps

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Footstep, Surface: grass (L1 jungle ground, Clifftop arena) | `sfx_nobu_step_grass` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: wood planks/boards (L1 planks, L2 boards, rope bridge) | `sfx_nobu_step_wood` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: sand / dirt trail (L2 canyon trail, Litterbox arena) | `sfx_nobu_step_sand` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: metal plate / tread deck (L3 factory, L5 pipeline, Candle Chart arena) | `sfx_nobu_step_metal` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: tile / parquet / ceramic (L4 laundry parquet and checker floors, Throne arena) | `sfx_nobu_step_tile` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: rock / stone (Glowworm Grotto cave, mossy rocks) | `sfx_nobu_step_rock` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: metal grating (L6 river walkways, catwalks) | `sfx_nobu_step_grating` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |
| Footstep, Surface: carpet / rug (Roomba Rush house, Titan living room) | `sfx_nobu_step_carpet` | sfx | player_steps | 4 |  | 55 | boot | new |  | src/player/nobuAnim.js:83 (phase crosses k*PI while runBlend>0.01) via player._animate src/player/player.js:960; fallback stepT src/player/player.js:439-443 |

## Rescued dogs

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Shiba Inu: rescue reaction (5 variants; +180 ms and +700 ms after cone pop) | `sfx_dog_shiba_bark` | sfx | dogs | 5 |  | 65 | boot | new | bark | src/entities/dogs.js:115-141 (free); replaces setTimeout barks at :131-132 with sim-time timers; variant = hash(dog.id) + round-robin, pitch jitter |
| Corgi: rescue reaction (5 variants; +180 ms and +700 ms after cone pop) | `sfx_dog_corgi_bark` | sfx | dogs | 5 |  | 65 | boot | new | bark | src/entities/dogs.js:115-141 (free); replaces setTimeout barks at :131-132 with sim-time timers; variant = hash(dog.id) + round-robin, pitch jitter |
| Pug: rescue reaction (5 variants; +180 ms and +700 ms after cone pop) | `sfx_dog_pug_bark` | sfx | dogs | 5 |  | 65 | boot | new | bark | src/entities/dogs.js:115-141 (free); replaces setTimeout barks at :131-132 with sim-time timers; variant = hash(dog.id) + round-robin, pitch jitter |
| Dalmatian: rescue reaction (5 variants; +180 ms and +700 ms after cone pop) | `sfx_dog_dalmatian_bark` | sfx | dogs | 5 |  | 65 | boot | new | bark | src/entities/dogs.js:115-141 (free); replaces setTimeout barks at :131-132 with sim-time timers; variant = hash(dog.id) + round-robin, pitch jitter |
| Shiba Inu: whimper while caged (every 3-6 s, positional, replaces <9 m gate) | `sfx_dog_shiba_whimper` | sfx | dogs | 1 |  | 35 | boot | new | blip | src/entities/dogs.js:69-70 |
| Corgi: whimper while caged (every 3-6 s, positional, replaces <9 m gate) | `sfx_dog_corgi_whimper` | sfx | dogs | 1 |  | 35 | boot | new | blip | src/entities/dogs.js:69-70 |
| Pug: whimper while caged (every 3-6 s, positional, replaces <9 m gate) | `sfx_dog_pug_whimper` | sfx | dogs | 1 |  | 35 | boot | new | blip | src/entities/dogs.js:69-70 |
| Dalmatian: whimper while caged (every 3-6 s, positional, replaces <9 m gate) | `sfx_dog_dalmatian_whimper` | sfx | dogs | 1 |  | 35 | boot | new | blip | src/entities/dogs.js:69-70 |
| Shared celebration (hop/spin 0-0.55 s, wag 0.55-1.4 s); picked by hash(dog.id) | `sfx_dog_celebrate` | sfx | dogs | 6 |  | 65 | boot | new |  | src/entities/dogs.js:86-111 |
| Rescued dog zoomies run-off (1.4-2.4 s) | `sfx_dog_zoomies_runoff` | sfx | dogs | 1 |  | 65 | boot | new |  | src/entities/dogs.js:86-111 |
| Rescued dog vanishes in sparkles (2.4 s) | `sfx_dog_vanish` | sfx | dogs | 1 |  | 65 | boot | new |  | src/entities/dogs.js:86-111 |

## Kennel

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Kennel yard: sparse positional barks/yips from the 54 dancing dogs (random dog every 2-6 s) | `sfx_kennel_bark` | sfx | dogs | 4 |  | 30 | kennel | new |  | src/game/kennelScene.js:35-53 (dog positions; kennelData.js:37-42) |
| Kennel jukebox: pick a song | `sfx_kennel_jukebox` | ui | ui | 1 |  | 40 | kennel | new |  | src/game/kennel.js:35 |
| Kennel golden reveal | `sfx_kennel_golden_reveal` | sfx | dogs | 1 |  | 60 | kennel | new | kennel | src/game/kennel.js:15 |

## Pickups

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Ticket pickup (ground and fly-in); 3 variants round-robin, pitch steps with streak | `sfx_pickup_ticket` | sfx | pickup | 3 |  | 60 | boot | new | ticket | src/entities/tickets.js:89-93,122-125; src/game/tallyView.js:32 (dogs count) |
| Ticket burst spawns (spawnFlying) | `sfx_pickup_ticket_burst` | sfx | pickup | 1 |  | 60 | boot | new |  | src/entities/tickets.js:65 (spawnFlying) |
| Hidden bone / colored bone found | `sfx_pickup_bone` | sfx | pickup | 1 |  | 60 | boot | new | chime | src/entities/hiddenBone.js:24 (was oneUp+chime); src/game/game.js:1344 |
| 1-Up / extra life (fix: play once) | `sfx_pickup_1up` | sfx | pickup | 1 |  | 70 | boot | new | oneUp | src/game/session.js:999 (addLife); remove duplicate at src/entities/breakables.js:221 |
| Mask gained (flies to Nobu) | `sfx_pickup_mask` | sfx | pickup | 1 |  | 70 | boot | new | mask | src/game/game.js:1015 |
| Mask lost / Golden Collar absorbs a hit | `sfx_mask_lost` | sfx | pickup | 1 |  | 80 | boot | new | maskLost | src/player/player.js:756,786,803; src/entities/mask.js:78 |
| Third mask: invincibility starts | `sfx_pickup_invincible` | sfx | pickup | 1 |  | 80 | boot | new | invincible | src/game/session.js:1007; src/game/tallyView.js:39 (perfect) |
| Invincibility ends | `sfx_invincible_end` | sfx | pickup | 1 |  | 70 | boot | new |  | src/game/session.js:1215-1219 |
| Checkpoint snacks / level clear / gauntlet clear | `sfx_pickup_checkpoint` | sfx | pickup | 1 |  | 70 | boot | new | checkpoint | src/entities/breakables.js:345-350; src/game/session.js:435,508,554,597,1043 |
| Checkpoint lost / grey polaroid | `sfx_checkpoint_lost` | sfx | pickup | 1 |  | 60 | boot | new | fade | src/game/session.js:435; src/entities/polaroid.js:29 |
| Polaroid collected | `sfx_pickup_polaroid` | sfx | pickup | 1 |  | 70 | boot | new | oneUp | src/entities/polaroid.js:36 |
| Secret found (Good Boy route, Bark Rock prize, secret warp) | `sfx_pickup_secret` | sfx | pickup | 1 |  | 70 | boot | new | oneUp | src/entities/secrets.js:61,134,166; src/game/session.js:461-462 |
| Freeze pack (trial clock frozen) | `sfx_pickup_freeze` | sfx | pickup | 1 |  | 60 | boot | new | chime | src/entities/secrets.js:172; src/game/session.js:473 |
| Generic sparkle chime (legacy chime default: pity snacks, gate solved fallback) | `sfx_pickup_chime` | sfx | pickup | 1 |  | 60 | boot | new | chime | src/entities/gatedObjects.js:181; others listed in qa/01 chime row |

## Breakables and props

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Backpack / crate break (chain pitch 2^(n/12)); 3 variants | `sfx_break_backpack` | sfx | prop | 3 |  | 50 | boot | new | break | src/entities/breakables.js:99-105,302; src/entities/mysteryBackpack.js:34 |
| Cracked floor / Bark Rock / crumbly stone breaks | `sfx_break_rock` | sfx | prop | 1 |  | 50 | boot | new | break | src/entities/props.js:279; src/entities/secrets.js:46,60 |
| Blue Sphere pop | `sfx_break_sphere` | sfx | prop | 1 |  | 50 | boot | new | sphereBreak | src/entities/breakables.js:154-167 |
| Cone pops off a dog / rug pull pop / pump stone | `sfx_cone_pop` | sfx | prop | 1 |  | 50 | boot | new | conePop | src/entities/dogs.js:130; src/entities/breakables.js:550; src/entities/pumpStone.js:37 |
| Bounce pad / trampoline / springboard (2 variants) | `sfx_prop_boing` | sfx | prop | 2 |  | 50 | boot | new | boing | src/entities/props.js:326; src/entities/breakables.js:287,839; src/entities/props2.js:138; src/game/session.js:392 |
| Switch / lever pressed (bone switch, lint roller, vacuum switch, belt switch) | `sfx_prop_switch` | sfx | prop | 1 |  | 50 | boot | new | switch | src/entities/props.js:384; src/entities/gatedObjects.js:149; src/entities/breakables.js:611,741; src/levels/factoryControllers.js:36 |
| Metal gate / lid clang | `sfx_prop_clang` | sfx | prop | 1 |  | 50 | boot | new | clang | src/entities/gatedObjects.js:163; src/entities/boxes.js:175; src/entities/breakables.js:822; src/entities/pipelineShutter.js:59 |
| Gate / puzzle solved, path opens | `sfx_prop_gate_open` | sfx | prop | 1 |  | 60 | boot | new | chime | src/entities/gatedObjects.js:114,181 |
| Blocked / denied bonk (dust wall, closed gate) | `sfx_prop_bonk` | sfx | prop | 1 |  | 50 | boot | new | bonk | src/game/session.js:674; src/entities/gatedObjects.js:59; src/levels/environmentKit.js:107 |
| Zipper (zipped backpack tags, zipline grab) | `sfx_prop_zip` | sfx | prop | 1 |  | 50 | boot | new | zip | src/entities/breakables.js:663; src/entities/props2.js:279 |
| Crumble platform shaking (legacy roll default) | `sfx_prop_crumble_shake` | sfx | prop | 1 |  | 50 | boot | new | roll | src/entities/props.js:109; src/entities/boxes.js:130,136 |
| Crumble platform falls away | `sfx_prop_crumble_fall` | sfx | prop | 1 |  | 50 | boot | new |  | src/entities/props.js:109 (fall, was silent) |
| Platforms appear (bone switch) | `sfx_prop_platform_appear` | sfx | prop | 1 |  | 50 | boot | new | ticket | src/entities/props.js:394 |
| Moving platform hum (loop, positional) | `sfx_prop_moving_platform_loop` | sfx | prop | 1 | yes | 25 | boot | new |  | src/entities/props.js:81 |
| Lily pad sinks | `sfx_prop_lily_sink` | sfx | prop | 1 |  | 50 | level:1 | new |  | src/entities/props.js:204 |
| Flip plank turns | `sfx_prop_flip_plank` | sfx | prop | 1 |  | 50 | boot | new |  | src/entities/props.js:242 |
| Rope bridge creak / snap | `sfx_prop_rope_bridge` | sfx | prop | 1 |  | 50 | level:1 | new | stomp, whoosh | src/entities/props.js:455,468 |
| Rug pull (tiles / rug yanked away) | `sfx_prop_rug_pull` | sfx | prop | 1 |  | 50 | boot | new | whoosh, roll | src/entities/breakables.js:525; src/entities/props2.js:188,195 |
| Pump stone pumped (pitch rises per pump) | `sfx_prop_pump_stone` | sfx | prop | 1 |  | 50 | level:5 | new | boing | src/entities/pumpStone.js:31 |
| Timed door / blink box / route countdown tick | `sfx_prop_timed_tick` | sfx | prop | 1 |  | 50 | boot | new | tick, blip | src/entities/gatedObjects.js:152; src/entities/secrets.js:146; src/entities/boxes.js:87 |
| Explosion (TNT cat, dust wall, legacy explosion default); 3 variants | `sfx_explosion` | sfx | prop | 3 |  | 75 | boot | new | explosion | src/entities/breakables.js:17-22 (explode); src/entities/gatedObjects.js:56 |
| Ride hazard smashed / vacuum crash | `sfx_ride_crash` | sfx | prop | 1 |  | 50 | level:house | new | break | src/entities/ride.js:57-62; src/player/player.js:419-427 |
| Generic whoosh (legacy whoosh/gust default; gate clear, laundry legs, ambush, swipes); 3 variants | `sfx_whoosh` | sfx | prop | 3 |  | 50 | boot | new | whoosh, gust | see qa/01 whoosh and gust rows |

## Enemies

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Any enemy knocked out (bite / bark / slide); 3 variants | `sfx_enemy_knock` | sfx | enemy | 3 |  | 50 | boot | new | knock | src/entities/enemies.js:182-195 (knock); src/bosses/common.js:443 |
| Any enemy squashed (stomp; pitch by combo chain); 3 variants | `sfx_enemy_squash` | sfx | enemy | 3 |  | 50 | boot | new | squash | src/entities/enemies.js:197-205; src/entities/canyonHazards.js:89; src/entities/props.js:697 |
| Heavy impact (legacy stomp default: trooper slam, toppling post, chaser stomp); 3 variants | `sfx_impact_heavy` | sfx | enemy | 3 |  | 70 | boot | new | stomp | src/entities/enemies.js:333; src/entities/canyonHazards.js:34; src/entities/chaser.js:220 |
| Small enemy patrol footsteps (broccoli, troopers, squirrel) | `sfx_enemy_step` | sfx | enemy | 2 |  | 20 | boot | new |  | src/entities/enemies.js:163 (patrol) |
| Broccoli idle voice / spiky turns spiky | `sfx_enemy_broccoli_grumble` | sfx | enemy | 1 |  | 25 | boot | new |  | src/entities/enemies.js:304,209 |
| Cone trooper raises its cone (tell) | `sfx_enemy_trooper_raise` | sfx | enemy | 1 |  | 50 | boot | new |  | src/entities/enemies.js:311-323 |
| Squirrel hop | `sfx_enemy_squirrel_hop` | sfx | enemy | 1 |  | 50 | boot | new |  | src/entities/enemies.js:398 |
| Cone Drone propeller (3D loop) | `sfx_enemy_drone_loop` | sfx | enemy | 1 | yes | 35 | boot | new |  | src/entities/enemies.js:457 |
| Vacuum Bot / roomba stampede motor (3D loop) | `sfx_enemy_vacuum_loop` | sfx | enemy | 1 | yes | 35 | boot | new | whirr | src/entities/enemies.js:490; src/entities/chaser.js:86 (roomba stampede) |
| Bandit Mouse scurry | `sfx_enemy_mouse_scurry` | sfx | enemy | 1 |  | 50 | boot | new |  | src/entities/enemies.js:522 |
| Yarn Ball rolling (3D loop) | `sfx_enemy_yarn_roll_loop` | sfx | enemy | 1 | yes | 35 | boot | new |  | src/entities/enemies.js:550-554 |
| Coconut / orange / barrel roller (3D loop) | `sfx_enemy_coconut_roll_loop` | sfx | enemy | 1 | yes | 35 | boot | new | roll | src/entities/props.js:634-653; src/levels/l1CoconutChase.js:32 |
| Pill Bot wind-up (tell) | `sfx_enemy_pillbot_windup` | sfx | enemy | 1 |  | 50 | boot | new |  | src/entities/enemies.js:641 |
| Pill Bot tumble | `sfx_enemy_pillbot_tumble` | sfx | enemy | 1 |  | 50 | boot | new | roll | src/entities/enemies.js:648 |
| Dizzy (Pill Bot dizzy; bosses stunned) - cartoon tweeting stars | `sfx_dizzy` | sfx | enemy | 1 |  | 60 | boot | new | dizzy | src/entities/enemies.js:660; src/bosses/bigCat.js:433,587,618; src/bosses/mechaBird.js:364; src/bosses/evilCone.js:699; src/bosses/catPowers.js:203 |
| Pill Bot splits in two | `sfx_enemy_pillbot_split` | sfx | enemy | 1 |  | 50 | boot | new | knock | src/entities/enemies.js:680 |
| Pump Pill hop | `sfx_enemy_pumppill_hop` | sfx | enemy | 1 |  | 50 | level:5 | new | jump | src/entities/enemies.js:791 |
| Pump Pill landing | `sfx_enemy_pumppill_land` | sfx | enemy | 1 |  | 50 | level:5 | new | boing | src/entities/enemies.js:770 |
| Pump Pill graduates (inflates) | `sfx_enemy_pumppill_graduate` | sfx | enemy | 1 |  | 50 | level:5 | new | charge | src/entities/enemies.js:780 |
| Pump Pill dump (deflate + blast) | `sfx_enemy_pumppill_dump` | sfx | enemy | 1 |  | 50 | level:5 | new | explosion, rugDeath | src/entities/enemies.js:809-815 |
| Lid Knight shield clang / slide knock | `sfx_enemy_lid_clang` | sfx | enemy | 1 |  | 50 | boot | new | clang | src/entities/enemies.js:888,905 |
| Shellback flips / rights itself | `sfx_enemy_shell_flip` | sfx | enemy | 1 |  | 50 | boot | new | flipOver | src/entities/enemies.js:974,980 |
| Shellback late wobble warning (after 3.2 s) | `sfx_enemy_shell_wobble` | sfx | enemy | 1 |  | 50 | boot | new |  | src/entities/enemies.js:962 |
| Dust Bunny ambush drop | `sfx_enemy_dustbunny_drop` | sfx | enemy | 1 |  | 50 | level:4 | new | whoosh | src/entities/laundry.js:97; src/levels/l1Ambush.js:11 |
| TNT Cat countdown (fuse beep + hiss) | `sfx_enemy_tntcat_fuse` | sfx | enemy | 1 |  | 50 | boot | new | beep, hiss | src/entities/breakables.js:396-406 |
| TNT Cat pounce | `sfx_enemy_tntcat_pounce` | sfx | enemy | 1 |  | 50 | boot | new | pounce | src/entities/breakables.js:450 |
| Canyon chase cat footfall (in time with gait, positional) | `sfx_chaser_cat_paw` | sfx | enemy | 2 |  | 60 | level:2 | new | paw | src/entities/chaser.js:153 |
| Smog Wave chaser roar (3D loop) | `sfx_chaser_smog_wall_loop` | sfx | enemy | 1 | yes | 60 | level:5 | new | suck | src/entities/chaser.js:86,260; src/levels/level5.js:33 |

## World emitters

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Steam pipe / floor vent hiss (stage emitter steam, 3D loop) | `sfx_world_steam_loop` | sfx | world | 1 | yes | 30 | boot | new |  | src/world/stage.js:306 (emitter), :426 (_emit); placed src/world/decor.js:442,459,468; src/levels/level4.js:228 |
| Steam / smog vent burst | `sfx_world_steam_burst` | sfx | world | 1 |  | 40 | boot | new | whoosh | src/entities/gatedObjects.js:114 (smog vent) |
| Bubbling vat / rising liquid (stage emitter bubble, 3D loop) | `sfx_world_vat_bubble_loop` | sfx | world | 1 | yes | 30 | boot | new |  | src/world/stage.js:306; src/world/decor.js:460; src/entities/environment.js:57 |
| Updraft fan / steam fan (3D loop) | `sfx_world_fan_loop` | sfx | world | 1 | yes | 30 | boot | new |  | src/entities/props.js:476-496; src/entities/laundry.js:49 |
| Conveyor belt rattle (3D loop, per belt) | `sfx_world_conveyor_loop` | sfx | world | 1 | yes | 30 | boot | new |  | src/levels/kit.js:137 (conveyorStrip); src/world/physics.js:14,133; src/bosses/arena.js:163 |
| Factory belt-reverse alarm / generic warning beep (legacy beep default) | `sfx_world_alarm_beep` | sfx | world | 1 |  | 55 | boot | new | beep, blipLow | src/levels/factoryControllers.js:27; src/bosses/roombaTitan.js:535; src/bosses/queenArena.js:204; src/bosses/pumpQueen.js:548 |
| Crusher rising (hydraulics) | `sfx_world_crusher_rise` | sfx | world | 1 |  | 40 | boot | new |  | src/entities/props.js:554-600 |
| Crusher slam (replaces <14 m gate with distance rolloff); 2 variants | `sfx_world_crusher_slam` | sfx | world | 2 |  | 60 | boot | new | stomp | src/entities/props.js:600-609 |
| Swing hammer swing (top of arc) | `sfx_world_hammer_swing` | sfx | world | 1 |  | 40 | boot | new | whoosh | src/entities/props.js:511-545 |
| Spin drum / washer drum (3D loop) | `sfx_world_spin_drum_loop` | sfx | world | 1 | yes | 30 | level:4 | new | whirr | src/entities/props2.js:32-97 |
| Toaster pops | `sfx_world_toaster_pop` | sfx | world | 1 |  | 40 | level:4 | new | boing | src/entities/props2.js:108-140 |
| Hot iron turns / steams | `sfx_world_iron_hiss` | sfx | world | 1 |  | 40 | level:4 | new | whoosh | src/entities/laundry.js:21-39 |
| Zipline / clothesline pulley ride (loop while riding) | `sfx_world_zipline_loop` | sfx | world | 1 | yes | 30 | boot | new | roll | src/entities/props2.js:231-265 |
| Rising water / flood starts (legacy suck default) | `sfx_world_water_rise_start` | sfx | world | 1 |  | 60 | boot | new | suck | src/entities/environment.js:63 |
| Rising water rumble (3D loop along the track) | `sfx_world_water_rise_loop` | sfx | world | 1 | yes | 50 | boot | new | roll | src/entities/environment.js:35-83 (RisingHazard; was roll every .6 s) |
| Whirlpool (3D loop) | `sfx_world_whirlpool_loop` | sfx | world | 1 | yes | 30 | level:river | new | suck | src/entities/river.js:15-22 |
| Outflow pipe tell + gush | `sfx_world_outflow_gurgle` | sfx | world | 1 |  | 40 | level:river | new | gurgle | src/entities/river.js:27-37 |
| Oil slick sizzle (3D loop, replaces <8 m gate) | `sfx_world_slick_sizzle_loop` | sfx | world | 1 | yes | 30 | level:river | new | sizzle | src/entities/river.js:51 |
| River flow near-field (3D emitters along track.waters) | `sfx_world_river_loop` | sfx | world | 1 | yes | 30 | boot | new |  | src/world/track.js:92 (waterAt / track.waters); src/levels/riverKit.js:10-17 |
| Waterfall (3D loop: L1 Waterfall Hollow, L6 falls, cave river) | `sfx_world_waterfall_loop` | sfx | world | 1 | yes | 30 | boot | new |  | src/levels/l1Extensions.js:80-87; src/levels/riverKit.js (falls); src/levels/bonusExtension.js:103 |
| Raft goes over a waterfall | `sfx_world_raft_fall` | sfx | world | 1 |  | 70 | level:river | new |  | src/entities/raftController.js:51-53 (raftFallAt) |
| Lily pond lapping (3D loop) | `sfx_world_pond_loop` | sfx | world | 1 | yes | 30 | level:1 | new |  | src/levels/level1.js:110 (k.water); src/levels/kit.js:199 |
| Toppling scratch post / yarn avalanche | `sfx_world_post_topple` | sfx | world | 1 |  | 60 | level:2 | new | stomp | src/entities/canyonHazards.js:12-34,49-89 |
| Market platform about to rise (beat-locked ticker chime) | `sfx_world_market_rise` | sfx | world | 1 |  | 55 | level:5 | new | chime | src/entities/market.js:48 |
| Market platform about to fall (beat-locked ticker beep) | `sfx_world_market_fall` | sfx | world | 1 |  | 55 | level:5 | new | beep | src/entities/market.js:48 |
| Pipeline shutter contact / opens | `sfx_world_shutter` | sfx | world | 1 |  | 40 | level:5 | new | chime, clang | src/entities/pipelineShutter.js:58-59 |
| Gauntlet blink-box metronome (on beat) | `sfx_world_metronome_tick` | sfx | world | 1 |  | 45 | boot | new | tick | src/entities/gauntletMetronome.js:12 |
| Glowworm Lumi lights up / guides | `sfx_world_glowworm_chime` | sfx | world | 1 |  | 40 | boot | new | chime | src/entities/glowworm.js:119,143 |
| Glowworm light fades | `sfx_world_glowworm_fade` | sfx | world | 1 |  | 40 | boot | new | fade | src/entities/glowworm.js:130 |
| Motor starts (ride start, vacuum switch on; legacy whirr default) | `sfx_world_motor_start` | sfx | world | 1 |  | 40 | boot | new | whirr | src/game/session.js:356; src/entities/breakables.js:742 |
| Pipeline / pump house machinery hum (3D loop near pumps) | `sfx_world_drain_hum_loop` | sfx | world | 1 | yes | 30 | level:5 | new |  | src/levels/pipelineControllers.js:40 (PipelineAtmosphere); src/levels/level5.js:27 |

## Ambience beds

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Ambience bed: Map / overworld | `amb_map` | ambience | ambience | 1 | yes | 20 | menu | new |  | src/game/game.js:657 (map enter) |
| Ambience bed: Kennel backyard | `amb_kennel` | ambience | ambience | 1 | yes | 20 | kennel | new |  | src/game/game.js:451-459 (kennel enter); src/game/kennel.js |
| Ambience bed: L1 Bark Jungle | `amb_jungle` | ambience | ambience | 1 | yes | 20 | level:1 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: L1 Waterfall Hollow / Burrow detours (zone swap) | `amb_jungle_hollow` | ambience | ambience | 1 | yes | 20 | level:1 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change; zones src/levels/l1Extensions.js:80-87 |
| Ambience bed: Bonus: Roomba Rush (Owner's House) | `amb_house` | ambience | ambience | 1 | yes | 20 | level:house | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: L2 Scratchpost Canyon | `amb_canyon` | ambience | ambience | 1 | yes | 20 | level:2 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: Bonus: Glowworm Grotto | `amb_cave` | ambience | ambience | 1 | yes | 20 | level:cave | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: L3 The Cone Factory | `amb_factory` | ambience | ambience | 1 | yes | 20 | level:3 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: L4 Laundry Day | `amb_laundry` | ambience | ambience | 1 | yes | 20 | level:4 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: L4 dark basement and boiler room (zone swap) | `amb_laundry_basement` | ambience | ambience | 1 | yes | 20 | level:4 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change; zone src/levels/level4.js:156,201 |
| Ambience bed: L6 Smog Rapids | `amb_river` | ambience | ambience | 1 | yes | 20 | level:river | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change |
| Ambience bed: L5 Pump & Dump Pipeline | `amb_pipeline` | ambience | ambience | 1 | yes | 20 | level:5 | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change; src/levels/pipelineControllers.js:40 |
| Ambience bed: Boss arena: Clifftop Nest (Mecha Bird) | `amb_arena_cliff` | ambience | ambience | 1 | yes | 20 | boss:bird | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change (arena theme boss1) |
| Ambience bed: Boss arena: Moonlit Litterbox (Big Cat) | `amb_arena_litterbox` | ambience | ambience | 1 | yes | 20 | boss:cat | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change (arena theme boss2) |
| Ambience bed: Boss arena: Throne of Shame (Evil Cone) | `amb_arena_throne` | ambience | ambience | 1 | yes | 20 | boss:cone | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change (arena theme boss3) |
| Ambience bed: Boss arena: Titan Living Room (Roomba Titan) | `amb_arena_livingroom` | ambience | ambience | 1 | yes | 20 | boss:titan | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change (arena theme boss4) |
| Ambience bed: Boss arena: The Candle Chart (Pump Queen) | `amb_arena_candle` | ambience | ambience | 1 | yes | 20 | boss:queen | new |  | src/world/stage.js:409 (_ambient, per themeKey); crossfade 1.5 s on scope change (arena theme boss5) |

## Ambience sweeteners (random positional one-shots)

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Jungle bird call spot | `sfx_amb_jungle_bird` | ambience | ambience_spot | 4 |  | 15 | level:1 | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Canyon hawk / rock trickle spot | `sfx_amb_canyon_hawk` | ambience | ambience_spot | 2 |  | 15 | level:2 | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Cave drip spot | `sfx_amb_cave_drip` | ambience | ambience_spot | 4 |  | 15 | level:cave | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Factory distant machinery spot | `sfx_amb_factory_clank` | ambience | ambience_spot | 3 |  | 15 | level:3 | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Laundry appliance spot | `sfx_amb_laundry_buzz` | ambience | ambience_spot | 2 |  | 15 | level:4 | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Wetland frog / bird spot | `sfx_amb_river_frog` | ambience | ambience_spot | 3 |  | 15 | level:river | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Trading floor / harbor spot | `sfx_amb_pipeline_bell` | ambience | ambience_spot | 3 |  | 15 | level:5 | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| House interior spot | `sfx_amb_house_spot` | ambience | ambience_spot | 2 |  | 15 | level:house | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Backyard spot | `sfx_amb_kennel_chime` | ambience | ambience_spot | 2 |  | 15 | kennel | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |
| Seaside spot | `sfx_amb_map_gull` | ambience | ambience_spot | 2 |  | 15 | menu | new |  | ambience director: random one-shot at a random position 10-30 m from the listener every 4-12 s |

## Bosses: shared

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Boss damaged (Boss.damage; ducks music); 3 variants | `sfx_boss_hit` | sfx | boss | 3 |  | 90 | boot | new | bossHit | src/bosses/common.js:827-833 |
| Boss stage change riser (into evolve hit, then crossfade to _p2) | `sfx_boss_phase_riser` | sfx | boss | 1 |  | 90 | boot | new |  | src/game/session.js:804 (onBossPhase) |
| Evolve cinematic charge-up (1.9 s) | `sfx_boss_evolve_charge` | sfx | boss | 1 |  | 90 | boot | new | charge | src/bosses/common.js:693-697 |
| Evolve burst (end of charge, with signature voice) | `sfx_boss_evolve_burst` | sfx | boss | 1 |  | 90 | boot | new | explosion | src/bosses/common.js:736-737 |
| Ultimate gauge full (boss.ultReady) | `sfx_boss_ult_ready` | sfx | boss | 1 |  | 90 | boot | new | charge | src/bosses/common.js:882 |
| Low health heartbeat (mask 0, no guard, not invincible) | `sfx_boss_heartbeat_loop` | sfx | player | 1 | yes | 85 | boot | new |  | per-frame check session.mask===0 && !guardCharges && !invincibleT (src/game/session.js:1002, player.js:799) |
| Boss death blast (final blow, after near-silence) | `sfx_boss_death_explosion` | sfx | boss | 1 |  | 95 | boot | new | explosion | src/bosses/common.js:736; src/bosses/mechaBird.js:712,718; src/bosses/evilCone.js:933,942; src/bosses/pumpQueen.js:757 |
| Boss intro deep impact (after stg_boss_intro) | `sfx_boss_intro_impact` | sfx | boss | 1 |  | 90 | boot | new | bossRoar | src/game/session.js:764-775 |
| Shockwave projectile (rings along the floor); 2 variants | `sfx_boss_shockwave` | sfx | boss | 2 |  | 90 | boot | new | stomp | src/bosses/common.js:216,400; src/bosses/queenHelpers.js:195 |
| Homing missile | `sfx_boss_missile` | sfx | boss | 1 |  | 90 | boot | new | missile | src/bosses/common.js:232 |
| Claw wave projectile | `sfx_boss_claw_wave` | sfx | boss | 1 |  | 90 | boot | new | slash | src/bosses/common.js:281 |
| Generic attack wind-up (legacy charge default) | `sfx_boss_charge` | sfx | boss | 1 |  | 90 | boot | new | charge | src/bosses/mechaBird.js:452,488,503; src/bosses/evilCone.js:374,502,659; src/bosses/pumpQueen.js:367,369 |
| Laser beam fire / sweep | `sfx_boss_laser` | sfx | boss | 1 |  | 90 | boot | new | laser | src/bosses/mechaBird.js:512,606; src/bosses/evilCone.js:506,511; src/bosses/coneArena.js:159 |
| Projectile shot (feathers, bullets, drops, bombs); 3 variants | `sfx_boss_shoot` | sfx | boss | 3 |  | 80 | boot | new | shoot | src/bosses/mechaBird.js:434,616,622,645; src/bosses/evilCone.js:360,391,435,548,663 |

## Boss: Mecha Bird

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Mecha Bird signature voice (intro, rage, attack start); 3 variants | `vo_boss_bird_screech` | voice | boss_voice | 3 |  | 92 | boss:bird | new | bossRoar | src/bosses/mechaBird.js:239,252,310; src/game/session.js:774,870 |
| Mecha Bird hurt (onHit); 2 variants | `vo_boss_bird_hurt` | voice | boss_voice | 2 |  | 92 | boss:bird | new | bossRoar | src/bosses/mechaBird.js:666-667 |
| Mecha Bird wing flaps (3D loop while airborne) | `sfx_boss_bird_wings_loop` | sfx | boss | 1 | yes | 70 | boss:bird | new |  | src/bosses/mechaBird.js (airborne states) |
| Mecha Bird dive | `sfx_boss_bird_dive` | sfx | boss | 1 |  | 90 | boss:bird | new | whoosh | src/bosses/mechaBird.js:319-341 |
| Mecha Bird dive hits the ground (gets stuck) | `sfx_boss_bird_dive_slam` | sfx | boss | 1 |  | 90 | boss:bird | new | stomp | src/bosses/mechaBird.js:352-364 |
| Mecha Bird gust attack (and wind lanes) | `sfx_boss_bird_gust` | sfx | boss | 1 |  | 90 | boss:bird | new | gust | src/bosses/mechaBird.js:452-464; src/bosses/birdArena.js:18 |
| Mecha Bird peck (perch) | `sfx_boss_bird_peck` | sfx | boss | 1 |  | 90 | boss:bird | new | peck | src/bosses/mechaBird.js:557-569 |
| Cargo cage lands / rattles | `sfx_boss_bird_cage_rattle` | sfx | boss | 1 |  | 90 | boss:bird | new | cageRattle | src/bosses/mechaBird.js:247-248,578 |
| Mecha Bird tired crash-landing (stage 2, vulnerable) | `sfx_boss_bird_crash_land` | sfx | boss | 1 |  | 90 | boss:bird | new |  | src/bosses/mechaBird.js:386 |
| Mecha Bird ultimate charge-up | `sfx_boss_bird_ult_charge` | sfx | boss | 1 |  | 90 | boss:bird | new | charge | src/bosses/mechaBird.js:591-601 |
| Mecha Bird ultimate release | `sfx_boss_bird_ult_release` | sfx | boss | 1 |  | 90 | boss:bird | new | explosion | src/bosses/mechaBird.js:597,616 |
| Mecha Bird defeat spiral (before final blast) | `sfx_boss_bird_defeat` | sfx | boss | 1 |  | 90 | boss:bird | new |  | src/bosses/mechaBird.js:699-712 |

## Boss: Big Cat

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Big Cat signature yowl (intro, angry, frenzy); 3 variants | `vo_boss_cat_yowl` | voice | boss_voice | 3 |  | 92 | boss:cat | new | yowl, bossRoar | src/bosses/bigCat.js:452,548,556,647; src/entities/chaser.js:176 |
| Big Cat hiss (pounce countdown, claws, tailspin, dizzy recovery) | `vo_boss_cat_hiss` | voice | boss_voice | 1 |  | 92 | boss:cat | new | hiss | src/bosses/bigCat.js:396,444,494,518; src/bosses/catPowers.js:26,196 |
| Big Cat meow (hairball cough, ghost) | `vo_boss_cat_meow` | voice | boss_voice | 1 |  | 92 | boss:cat | new | meow | src/bosses/bigCat.js:386; src/bosses/catPowers.js:127; src/entities/chaser.js:247 |
| Big Cat gloat (pounce hits Nobu) | `vo_boss_cat_laugh` | voice | boss_voice | 1 |  | 92 | boss:cat | new | laugh | src/bosses/bigCat.js:431 |
| Big Cat hurt (onHit); 2 variants | `vo_boss_cat_hurt` | voice | boss_voice | 2 |  | 92 | boss:cat | new |  | src/bosses/bigCat.js:691 |
| Big Cat claw swipe | `sfx_boss_cat_swipe` | sfx | boss | 1 |  | 90 | boss:cat | new | whoosh | src/bosses/bigCat.js:356-371 |
| Big Cat hairball cough | `sfx_boss_cat_hairball` | sfx | boss | 1 |  | 90 | boss:cat | new |  | src/bosses/bigCat.js:377-386 |
| Big Cat pounce / zoomies dash | `sfx_boss_cat_pounce` | sfx | boss | 1 |  | 90 | boss:cat | new | pounce | src/bosses/bigCat.js:408,565,603 |
| Big Cat heavy landing (pounce lands, claws, zoomies stop); 2 variants | `sfx_boss_cat_land` | sfx | boss | 2 |  | 90 | boss:cat | new | stomp | src/bosses/bigCat.js:421,499,575,614 |
| Cat dot laser (tell beep + zap) | `sfx_boss_cat_laser_dot` | sfx | boss | 1 |  | 90 | boss:cat | new | beep | src/bosses/catPowers.js:169-196 |
| Cat knocks things off the shelf (table drop) | `sfx_boss_cat_table_drop` | sfx | boss | 1 |  | 90 | boss:cat | new |  | src/bosses/catPowers.js:207,224 |
| Catnip pickup (stage 3) | `sfx_boss_cat_catnip` | sfx | boss | 1 |  | 90 | boss:cat | new | catnip, chime | src/bosses/catPowers.js:112-113 |
| Big Cat frenzy charge (ultimate) | `sfx_boss_cat_ult_charge` | sfx | boss | 1 |  | 90 | boss:cat | new |  | src/bosses/bigCat.js:545 |
| Big Cat frenzy release | `sfx_boss_cat_ult_release` | sfx | boss | 1 |  | 90 | boss:cat | new |  | src/bosses/bigCat.js:556-575 |
| Big Cat defeat (rolls onto its back; was silent) | `sfx_boss_cat_defeat` | sfx | boss | 1 |  | 90 | boss:cat | new |  | src/bosses/bigCat.js:715 (defeatAnim) |

## Boss: Evil Cone

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Evil Cone signature laugh (barrage, summon, grab, clones, rage); 3 variants | `vo_boss_cone_laugh` | voice | boss_voice | 3 |  | 92 | boss:cone | new | laugh | src/bosses/evilCone.js:332,361,445,506,567,593,723; src/entities/chaser.js:247 |
| Evil Cone rage roar (stage change, ultimate) | `vo_boss_cone_roar` | voice | boss_voice | 1 |  | 92 | boss:cone | new | bossRoar | src/bosses/evilCone.js:332,723 |
| Evil Cone hurt (onHit); 2 variants | `vo_boss_cone_hurt` | voice | boss_voice | 2 |  | 92 | boss:cone | new | bossRoar | src/bosses/evilCone.js:873-875 |
| Evil Cone rises for the rim slam (shock tell) | `sfx_boss_cone_rise` | sfx | boss | 1 |  | 90 | boss:cone | new |  | src/bosses/evilCone.js:400 |
| Evil Cone rim slam impact (was silent) | `sfx_boss_cone_rim_slam` | sfx | boss | 1 |  | 90 | boss:cone | new | stomp | src/bosses/evilCone.js:413,808-814 |
| Evil Cone vortex suction (loop) | `sfx_boss_cone_vortex_loop` | sfx | boss | 1 | yes | 90 | boss:cone | new | suck | src/bosses/evilCone.js:539-548 |
| Evil Cone rug pull | `sfx_boss_cone_rugpull` | sfx | boss | 1 |  | 90 | boss:cone | new | zip | src/bosses/evilCone.js:674 |
| Evil Cone smog tide | `sfx_boss_cone_smog_tide` | sfx | boss | 1 |  | 90 | boss:cone | new | suck | src/bosses/evilCone.js:686 |
| Evil Cone overheats (vulnerable window) | `sfx_boss_cone_overheat` | sfx | boss | 1 |  | 90 | boss:cone | new |  | src/bosses/evilCone.js:692-701 |
| Evil Cone clones split | `sfx_boss_cone_clone` | sfx | boss | 1 |  | 90 | boss:cone | new |  | src/bosses/evilCone.js:593 |
| Evil Cone ultimate charge | `sfx_boss_cone_ult_charge` | sfx | boss | 1 |  | 90 | boss:cone | new | charge | src/bosses/evilCone.js:717; src/bosses/coneArena.js:155 |
| Evil Cone ultimate release (smog laser) | `sfx_boss_cone_ult_release` | sfx | boss | 1 |  | 90 | boss:cone | new | laser, explosion | src/bosses/evilCone.js:735; src/bosses/coneArena.js:159 |
| Evil Cone defeat (before explosions) | `sfx_boss_cone_defeat` | sfx | boss | 1 |  | 90 | boss:cone | new |  | src/bosses/evilCone.js:920 |

## Boss: Roomba Titan

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Roomba Titan robot voice (intro end, rage); 3 variants | `vo_boss_titan_voice` | voice | boss_voice | 3 |  | 92 | boss:titan | new | bossRoar | src/bosses/roombaTitan.js:692; src/game/session.js:774,870 |
| Roomba Titan hurt (button flop); 2 variants | `vo_boss_titan_hurt` | voice | boss_voice | 2 |  | 92 | boss:titan | new |  | src/bosses/roombaTitan.js:610 (onStomp) |
| Roomba Titan motor (3D loop) | `sfx_boss_titan_motor_loop` | sfx | boss | 1 | yes | 70 | boss:titan | new | whirr | src/bosses/roombaTitan.js:249,304 |
| Roomba Titan intro scan line | `sfx_boss_titan_scan` | sfx | boss | 1 |  | 90 | boss:titan | new | whirr | src/bosses/roombaTitan.js:240-249 |
| Roomba Titan charge (motor loads) | `sfx_boss_titan_charge_rev` | sfx | boss | 1 |  | 90 | boss:titan | new | whirr | src/bosses/roombaTitan.js:437-443 |
| Roomba Titan hits a wall | `sfx_boss_titan_wall_hit` | sfx | boss | 1 |  | 90 | boss:titan | new | bonk | src/bosses/roombaTitan.js:355-367 |
| Roomba Titan stunned (vulnerable) | `sfx_boss_titan_stun` | sfx | boss | 1 |  | 90 | boss:titan | new | bonk | src/bosses/roombaTitan.js:345-352 |
| Roomba Titan cable sweep | `sfx_boss_titan_cable_whip` | sfx | boss | 1 |  | 90 | boss:titan | new | zip | src/bosses/roombaTitan.js:476-522 |
| Roomba Titan suction attack (was silent) | `sfx_boss_titan_suction` | sfx | boss | 1 |  | 90 | boss:titan | new |  | src/bosses/roombaTitan.js:541 |
| Falling table leg lands (stomp attack) | `sfx_boss_titan_leg_land` | sfx | boss | 1 |  | 90 | boss:titan | new | roll | src/bosses/roombaTitan.js:320,565 |
| Lights out (was silent) | `sfx_boss_titan_lights_out` | sfx | boss | 1 |  | 90 | boss:titan | new |  | src/bosses/roombaTitan.js:577 (arena.darken) |
| Roomba Titan ultimate power-up (was silent) | `sfx_boss_titan_ult_charge` | sfx | boss | 1 |  | 90 | boss:titan | new |  | src/bosses/roombaTitan.js:586 |
| Roomba Titan ultimate spin (walls close, debris) | `sfx_boss_titan_ult_release` | sfx | boss | 1 |  | 90 | boss:titan | new |  | src/bosses/roombaTitan.js:589-608 |
| Roomba Titan defeat (LEDs fade; was silent) | `sfx_boss_titan_defeat` | sfx | boss | 1 |  | 90 | boss:titan | new |  | src/bosses/roombaTitan.js:705 (defeatAnim) |

## Boss: Pump Queen

| Event | Sound id | Bus | Group | Var | Loop | Prio | Scope | Status | Legacy | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Pump Queen signature laugh (mint, evolve, ultimate); 3 variants | `vo_boss_queen_laugh` | voice | boss_voice | 3 |  | 92 | boss:queen | new | laugh, bossRoar | src/bosses/pumpQueen.js:359; src/game/session.js:774,870 |
| Pump Queen hurt (onHit, triggers dump); 2 variants | `vo_boss_queen_hurt` | voice | boss_voice | 2 |  | 92 | boss:queen | new |  | src/bosses/pumpQueen.js:687 |
| Pump Queen intro chant (4 rising chants) | `sfx_boss_queen_chant` | sfx | boss | 1 |  | 90 | boss:queen | new | doubleJump | src/bosses/pumpQueen.js:718 |
| Pump Queen mints pills | `sfx_boss_queen_mint` | sfx | boss | 1 |  | 90 | boss:queen | new |  | src/bosses/pumpQueen.js:468 |
| Pump Queen pump (inflates over the tell) | `sfx_boss_queen_pump` | sfx | boss | 1 |  | 90 | boss:queen | new | charge | src/bosses/pumpQueen.js:367,430 |
| Pump Queen dump slam (stage 4 double) | `sfx_boss_queen_dump_slam` | sfx | boss | 1 |  | 90 | boss:queen | new | stomp | src/bosses/pumpQueen.js:439,509-516 |
| Pump Queen FOMO beam (pull) | `sfx_boss_queen_fomo_beam` | sfx | boss | 1 |  | 90 | boss:queen | new | charge | src/bosses/pumpQueen.js:369,536 |
| Pump Queen airdrop | `sfx_boss_queen_airdrop` | sfx | boss | 1 |  | 90 | boss:queen | new |  | src/bosses/pumpQueen.js:371 |
| Market crash siren (stage 4 evolve, ultimate) | `sfx_boss_queen_crash_siren` | sfx | boss | 1 |  | 90 | boss:queen | new | crashSiren | src/bosses/pumpQueen.js:294-297,408 |
| Liquidation (safe pillar chime) | `sfx_boss_queen_liquidation` | sfx | boss | 1 |  | 90 | boss:queen | new | chime | src/bosses/pumpQueen.js:388,603-607 |
| Candle pillar rises (green) | `sfx_boss_queen_pillar_rise` | sfx | boss | 1 |  | 90 | boss:queen | new | tick | src/bosses/queenArena.js:245 |
| Candle pillar falls (red) | `sfx_boss_queen_pillar_fall` | sfx | boss | 1 |  | 90 | boss:queen | new | blipLow | src/bosses/queenArena.js:245 |
| Pump Queen wake (stage 4 shockwaves) | `sfx_boss_queen_wake` | sfx | boss | 1 |  | 90 | boss:queen | new |  | src/bosses/pumpQueen.js:555-565 |
| Stage 3 bubble shield pops | `sfx_boss_queen_bubble_pop` | sfx | boss | 1 |  | 90 | boss:queen | new | conePop | src/bosses/pumpQueen.js:641-649 |
| Pump Queen ultimate power-up | `sfx_boss_queen_ult_charge` | sfx | boss | 1 |  | 90 | boss:queen | new |  | src/bosses/pumpQueen.js:572 |
| Pump Queen ultimate release | `sfx_boss_queen_ult_release` | sfx | boss | 1 |  | 90 | boss:queen | new |  | src/bosses/pumpQueen.js:594 |
| Pump Queen defeat (deflates, crown flies off) | `sfx_boss_queen_defeat` | sfx | boss | 1 |  | 90 | boss:queen | new | conePop | src/bosses/pumpQueen.js:730-757 |

## Music and stingers

From `prompts.json` `groups.music` (generated separately). Music streams through an `<audio>` element; `mus_level5` keeps the 128 BPM MarketClock contract. Boss fights play `_p1`, then crossfade to `_p2` on the final stage (after `sfx_boss_phase_riser`).

| Event | Sound id | Bus | Group | BPM | Bars | Loop | Scope | Status | Legacy song | Hook |
|---|---|---|---|---|---|---|---|---|---|---|
| Music | `mus_title` | music | music | 118 | 32 | yes | menu | new | title | src/game/game.js:482 |
| Music | `mus_map` | music | music | 100 | 24 | yes | menu | new | map | src/game/game.js:657 |
| Music | `mus_kennel` | music | music | 92 | 20 | yes | kennel | new |  | src/game/game.js:451-459 (kennel enter; none today) |
| Music | `mus_cutscene` | music | music | 96 | 16 | yes | boot | new | cutscene | src/game/game.js:567,572; src/game/session.js:764; src/game/rushSession.js:115 |
| Music | `mus_victory` | music | music | 124 | 24 | yes | boot | new | victory | src/game/game.js:1320,1464,1468,1525 |
| Music | `mus_level1` | music | music | 132 | 32 | yes | level:1 | new | level1 | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_level2` | music | music | 154 | 32 | yes | level:2 | new | level2 | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_level3` | music | music | 126 | 32 | yes | level:3 | new | level3 | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_level4` | music | music | 112 | 32 | yes | level:4 | new | level4 | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_level5` | music | music | 128 | 32 | yes | level:5 | new | level5 | src/game/session.js:334 via THEMES src/world/stage.js:22-120; MarketClock src/entities/market.js:35 (128 BPM lock) |
| Music | `mus_level6` | music | music | 136 | 32 | yes | level:river | new | level6 | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_ride` | music | music | 140 | 32 | yes | level:house | new |  | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_cave` | music | music | 96 | 24 | yes | level:cave | new |  | src/game/session.js:334 via THEMES src/world/stage.js:22-120 |
| Music | `mus_boss_bird_p1` | music | music | 146 | 32 | yes | boss:bird | new | boss | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_cat_p1` | music | music | 150 | 32 | yes | boss:cat | new | boss | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_cone_p1` | music | music | 158 | 32 | yes | boss:cone | new | finalBoss | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_titan_p1` | music | music | 140 | 32 | yes | boss:titan | new | boss4 | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_queen_p1` | music | music | 132 | 32 | yes | boss:queen | new | boss5 | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_bird_p2` | music | music | 146 | 32 | yes | boss:bird | new |  | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_cat_p2` | music | music | 150 | 32 | yes | boss:cat | new |  | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_cone_p2` | music | music | 158 | 32 | yes | boss:cone | new |  | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_titan_p2` | music | music | 140 | 32 | yes | boss:titan | new |  | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Music | `mus_boss_queen_p2` | music | music | 132 | 32 | yes | boss:queen | new |  | src/game/session.js:788 (fight start, _p1), :804 onBossPhase (crossfade to _p2 on the final stage); src/game/rushSession.js:130 |
| Stinger | `stg_level_complete` | music | stinger |  |  |  | boot | new | complete | src/game/game.js:1291,1362,1383,1433; src/game/session.js:883; src/game/completeTally.js:20 |
| Stinger | `stg_game_over` | music | stinger |  |  |  | boot | new | gameOver | src/game/game.js:1483 |
| Stinger | `stg_boss_defeated` | music | stinger |  |  |  | boot | new |  | src/game/session.js:857-883 (after final-blow silence) |
| Stinger | `stg_rescue` | music | stinger |  |  |  | boot | new |  | src/game/session.js:1028-1041 (rescueDog) / RESCUE cutscene |
| Stinger | `stg_boss_intro` | music | stinger |  |  |  | boot | new |  | src/game/session.js:764-775 (replaces cutscene song under boss intro) |
| Stinger | `stg_new_record` | music | stinger |  |  |  | boot | new |  | src/game/session.js:479 (trial_finish) |
| Stinger | `stg_level_start` | music | stinger |  |  |  | boot | new |  | src/game/session.js:334-345 (level_start) |

Legacy synth songs (`songs.js`) stay as the fallback and for the music-clock tests. `house` and `cave` get their own tracks (`mus_ride`, `mus_cave`), and the kennel gets `mus_kennel`.

## Legacy cue map (all 70 `audio.play` names)

`Default id` is what `audio.play(name)` resolves to when the caller gives no override. Call-site overrides are listed in the next table.

| Legacy cue | Default id | Status | Other ids it resolves to by call site |
|---|---|---|---|
| `splash` | `sfx_nobu_splash` | new |  |
| `gurgle` | `sfx_world_outflow_gurgle` | new |  |
| `paddle` | `sfx_nobu_raft_paddle` | new |  |
| `sizzle` | `sfx_world_slick_sizzle_loop` | new |  |
| `jump` | `sfx_nobu_jump` | new | `sfx_enemy_pumppill_hop` |
| `doubleJump` | `sfx_nobu_jump_double` | new | `sfx_boss_queen_chant`, `sfx_nobu_respawn` |
| `land` | `sfx_nobu_land` | new | `sfx_nobu_splash` |
| `bite` | `sfx_nobu_bite` | new |  |
| `chompHit` | `sfx_nobu_bite_hit` | new |  |
| `break` | `sfx_break_backpack` | new | `sfx_break_rock`, `sfx_ride_crash` |
| `ticket` | `sfx_pickup_ticket` | new | `sfx_prop_platform_appear` |
| `hiss` | `vo_boss_cat_hiss` | new | `sfx_enemy_tntcat_fuse` |
| `beep` | `sfx_world_alarm_beep` | new | `sfx_boss_bird_cage_rattle`, `sfx_boss_cat_laser_dot`, `sfx_enemy_tntcat_fuse`, `sfx_world_market_fall` |
| `pounce` | `sfx_boss_cat_pounce` | new | `sfx_enemy_tntcat_pounce` |
| `explosion` | `sfx_explosion` | new | `sfx_boss_bird_ult_release`, `sfx_boss_cone_ult_release`, `sfx_boss_death_explosion (rate-limited, max 2)`, `sfx_boss_evolve_burst`, `sfx_enemy_pumppill_dump` |
| `rugDeath` | `sfx_nobu_death_rug` | new | `sfx_enemy_pumppill_dump` |
| `sphereBreak` | `sfx_break_sphere` | new |  |
| `mask` | `sfx_pickup_mask` | new |  |
| `maskLost` | `sfx_mask_lost` | new |  |
| `conePop` | `sfx_cone_pop` | new | `sfx_boss_queen_bubble_pop`, `sfx_boss_queen_defeat` |
| `bark` | `sfx_nobu_bark` | new | `sfx_dog_<breed>_bark (breed from dog id)`, `sfx_nobu_bark` |
| `bossHit` | `sfx_boss_hit` | new |  |
| `bossRoar` | `sfx_boss_intro_impact` | new | `vo_boss_bird_screech`, `vo_boss_cat_yowl`, `vo_boss_cone_roar`, `vo_boss_queen_laugh`, `vo_boss_titan_voice` |
| `squash` | `sfx_enemy_squash` | new | `sfx_world_post_topple` |
| `knock` | `sfx_enemy_knock` | new | `sfx_break_rock`, `sfx_enemy_pillbot_split` |
| `hurt` | `ui_error` | new |  |
| `death` | `sfx_nobu_death` | new |  |
| `oneUp` | `sfx_pickup_1up` | new | (remove: duplicate of session.addLife), `sfx_pickup_bone`, `sfx_pickup_polaroid`, `sfx_pickup_secret` |
| `stamp` | `ui_tally_stamp` | new |  |
| `checkpoint` | `sfx_pickup_checkpoint` | new |  |
| `boing` | `sfx_prop_boing` | new | `sfx_enemy_pumppill_land`, `sfx_nobu_moon_launch`, `sfx_prop_pump_stone`, `sfx_world_toaster_pop` |
| `slide` | `sfx_nobu_slide_start` | new | `sfx_nobu_dust_dash` |
| `flopStart` | `sfx_nobu_flop_windup` | new |  |
| `flop` | `sfx_nobu_flop_impact` | new |  |
| `invincible` | `sfx_pickup_invincible` | new |  |
| `dizzy` | `sfx_dizzy` | new |  |
| `shoot` | `sfx_boss_shoot` | new |  |
| `whoosh` | `sfx_whoosh` | new | `sfx_boss_bird_dive`, `sfx_boss_cat_swipe`, `sfx_enemy_dustbunny_drop`, `sfx_nobu_air_dash`, `sfx_nobu_moon_launch`, `sfx_nobu_zoomies_arm`, `sfx_prop_rug_pull`, `sfx_world_hammer_swing`, `sfx_world_iron_hiss`, `sfx_world_steam_burst`, `ui_cutscene_panel` |
| `cageRattle` | `sfx_boss_bird_cage_rattle` | new |  |
| `peck` | `sfx_boss_bird_peck` | new |  |
| `crashSiren` | `sfx_boss_queen_crash_siren` | new |  |
| `charge` | `sfx_boss_charge` | new | `sfx_boss_bird_ult_charge`, `sfx_boss_cone_ult_charge`, `sfx_boss_evolve_charge`, `sfx_boss_queen_fomo_beam`, `sfx_boss_queen_pump`, `sfx_boss_ult_ready`, `sfx_enemy_pumppill_graduate` |
| `catnip` | `sfx_boss_cat_catnip` | new |  |
| `laser` | `sfx_boss_laser` | new | `sfx_boss_cone_ult_release` |
| `gust` | `sfx_whoosh` | new | (drop; sfx_nobu_bark covers it), `sfx_boss_bird_gust`, `sfx_nobu_glide_loop` |
| `missile` | `sfx_boss_missile` | new |  |
| `tick` | `sfx_prop_timed_tick` | new | `sfx_boss_queen_pillar_rise`, `sfx_world_metronome_tick` |
| `yowl` | `vo_boss_cat_yowl` | new |  |
| `slash` | `sfx_boss_claw_wave` | new |  |
| `suck` | `sfx_world_water_rise_start` | new | `sfx_boss_cone_smog_tide`, `sfx_boss_cone_vortex_loop`, `sfx_chaser_smog_wall_loop`, `sfx_world_whirlpool_loop` |
| `stomp` | `sfx_impact_heavy` | new | `sfx_boss_bird_dive_slam`, `sfx_boss_cat_land`, `sfx_boss_cone_rim_slam`, `sfx_boss_shockwave`, `sfx_prop_rope_bridge`, `sfx_world_crusher_slam`, `sfx_world_post_topple` |
| `paw` | `sfx_chaser_cat_paw` | new |  |
| `clang` | `sfx_prop_clang` | new | `sfx_enemy_lid_clang` |
| `zip` | `sfx_prop_zip` | new | `sfx_boss_cone_rugpull`, `sfx_boss_titan_cable_whip` |
| `bonk` | `sfx_prop_bonk` | new | `sfx_boss_titan_stun`, `sfx_boss_titan_wall_hit` |
| `whirr` | `sfx_world_motor_start` | new | `sfx_boss_bird_cage_rattle`, `sfx_boss_titan_charge_rev`, `sfx_boss_titan_scan`, `sfx_enemy_vacuum_loop`, `sfx_nobu_vacuum_ride_loop`, `sfx_world_spin_drum_loop` |
| `chime` | `sfx_pickup_chime` | new | `sfx_boss_cat_catnip`, `sfx_boss_queen_liquidation`, `sfx_pickup_bone`, `sfx_pickup_freeze`, `sfx_prop_gate_open`, `sfx_world_glowworm_chime`, `sfx_world_market_rise`, `sfx_world_shutter`, `ui_unlock` |
| `flipOver` | `sfx_enemy_shell_flip` | new |  |
| `fade` | `sfx_checkpoint_lost` | new | `sfx_world_glowworm_fade` |
| `menu` | `ui_move` | new | `ui_back`, `ui_dialog_advance`, `ui_pause_open` |
| `select` | `ui_confirm` | new |  |
| `sniff` | `sfx_nobu_idle_sniff` | new |  |
| `kennel` | `sfx_kennel_golden_reveal` | new |  |
| `chainUp` | `ui_chain_up` | new |  |
| `blip` | `ui_dialog_blip` | synth | `sfx_dog_<breed>_whimper`, `sfx_prop_timed_tick`, `ui_dialog_blip (synth)`, `ui_tally_tick` |
| `blipLow` | `ui_dialog_blip_low` | synth | `sfx_boss_queen_pillar_fall`, `sfx_world_alarm_beep` |
| `switch` | `sfx_prop_switch` | new |  |
| `roll` | `sfx_prop_crumble_shake` | new | `sfx_boss_titan_leg_land`, `sfx_enemy_coconut_roll_loop`, `sfx_enemy_pillbot_tumble`, `sfx_prop_rug_pull`, `sfx_world_water_rise_loop`, `sfx_world_zipline_loop` |
| `meow` | `vo_boss_cat_meow` | new |  |
| `laugh` | `vo_boss_cone_laugh` | new | `vo_boss_cat_laugh`, `vo_boss_cone_laugh`, `vo_boss_queen_laugh` |

### Runtime resolvers

- `bossRoar` — by session.boss kind (bird|cat|cone|titan|queen); used at boss intro session.js:774, defeat :870, evolve common.js:737: bird → `vo_boss_bird_screech`; cat → `vo_boss_cat_yowl`; cone → `vo_boss_cone_roar`; titan → `vo_boss_titan_voice`; queen → `vo_boss_queen_laugh`; default → `sfx_boss_intro_impact`
- `laugh` — by calling boss: cone → `vo_boss_cone_laugh`; queen → `vo_boss_queen_laugh`; cat → `vo_boss_cat_laugh`; chaser(smog) → `vo_boss_cone_laugh`; default → `vo_boss_cone_laugh`
- `bark` — by caller: player → `sfx_nobu_bark`; dogs.js (rescue) → `sfx_dog_<breed>_bark (breed from dog id)`; default → `sfx_nobu_bark`
- `blip` — by caller: ui.js / game.js dialog → `ui_dialog_blip (synth)`; dogs.js:70 whimper → `sfx_dog_<breed>_whimper`; tallyView.js:32,34 → `ui_tally_tick`; boxes.js:87 → `sfx_prop_timed_tick`; default → `ui_dialog_blip`
- `explosion` — by caller: boss death frames (mechaBird.js:712, evilCone.js:933) → `sfx_boss_death_explosion (rate-limited, max 2)`; common.js:736 evolve → `sfx_boss_evolve_burst`; enemies.js:814 → `sfx_enemy_pumppill_dump`; default → `sfx_explosion`

### Call-site overrides

| Legacy cue | Call site | New id |
|---|---|---|
| `land` | src/player/player.js:457 (water) | sfx_nobu_splash |
| `slide` | src/player/player.js:303 (skid) | sfx_nobu_slide_start |
| `slide` | src/player/player.js:565 (dust dash) | sfx_nobu_dust_dash |
| `whoosh` | src/player/player.js:362 | sfx_nobu_moon_launch |
| `boing` | src/player/player.js:362 | sfx_nobu_moon_launch |
| `whoosh` | src/player/player.js:554 | sfx_nobu_zoomies_arm |
| `whoosh` | src/player/player.js:657 | sfx_nobu_air_dash |
| `whoosh` | src/game/game.js:595 | ui_cutscene_panel |
| `whoosh` | src/entities/props.js:545 | sfx_world_hammer_swing |
| `whoosh` | src/entities/laundry.js:39 | sfx_world_iron_hiss |
| `whoosh` | src/entities/laundry.js:97; src/levels/l1Ambush.js:11 | sfx_enemy_dustbunny_drop |
| `whoosh` | src/entities/gatedObjects.js:114 | sfx_world_steam_burst |
| `whoosh` | src/entities/breakables.js:525; src/entities/props2.js:195 | sfx_prop_rug_pull |
| `whoosh` | src/bosses/bigCat.js:360,471,528 | sfx_boss_cat_swipe |
| `whoosh` | src/bosses/mechaBird.js:341 | sfx_boss_bird_dive |
| `gust` | src/player/player.js:395 | sfx_nobu_glide_loop (start/stop) |
| `gust` | src/player/player.js:603 | (drop; sfx_nobu_bark covers it) |
| `gust` | src/bosses/mechaBird.js:456,464 | sfx_boss_bird_gust |
| `jump` | src/entities/enemies.js:791 | sfx_enemy_pumppill_hop |
| `doubleJump` | src/player/player.js:875 | sfx_nobu_respawn |
| `doubleJump` | src/bosses/pumpQueen.js:718 | sfx_boss_queen_chant |
| `break` | src/entities/props.js:279; src/entities/secrets.js:60 | sfx_break_rock |
| `break` | src/entities/ride.js:62 | sfx_ride_crash |
| `ticket` | src/entities/props.js:394 | sfx_prop_platform_appear |
| `hiss` | src/entities/breakables.js:406 | sfx_enemy_tntcat_fuse |
| `beep` | src/entities/breakables.js:405 | sfx_enemy_tntcat_fuse |
| `beep` | src/entities/market.js:48 | sfx_world_market_fall |
| `beep` | src/bosses/catPowers.js:169 | sfx_boss_cat_laser_dot |
| `beep` | src/bosses/mechaBird.js:578 | sfx_boss_bird_cage_rattle |
| `beep` | src/bosses/roombaTitan.js:322 | sfx_world_alarm_beep |
| `pounce` | src/entities/breakables.js:450 | sfx_enemy_tntcat_pounce |
| `explosion` | src/entities/enemies.js:814 | sfx_enemy_pumppill_dump |
| `explosion` | src/bosses/mechaBird.js:597 | sfx_boss_bird_ult_release |
| `explosion` | src/bosses/evilCone.js:735 | sfx_boss_cone_ult_release |
| `explosion` | src/bosses/common.js:547 (_boom) | sfx_explosion |
| `rugDeath` | src/entities/enemies.js:815 | sfx_enemy_pumppill_dump |
| `conePop` | src/bosses/pumpQueen.js:649 | sfx_boss_queen_bubble_pop |
| `conePop` | src/bosses/pumpQueen.js:756 | sfx_boss_queen_defeat |
| `oneUp` | src/entities/breakables.js:221 | (remove: duplicate of session.addLife) |
| `oneUp` | src/entities/secrets.js:61,134; src/game/session.js:462 | sfx_pickup_secret |
| `oneUp` | src/entities/polaroid.js:36 | sfx_pickup_polaroid |
| `oneUp` | src/game/game.js:1344 | sfx_pickup_bone |
| `chime` | src/player/player.js:531 (moon charged) | sfx_pickup_chime (pitch 1.5) |
| `chime` | src/game/game.js:661; src/game/tallyView.js:38 | ui_unlock |
| `chime` | src/game/session.js:473 | sfx_pickup_freeze |
| `chime` | src/entities/market.js:48 | sfx_world_market_rise |
| `chime` | src/entities/gatedObjects.js:181 | sfx_prop_gate_open |
| `chime` | src/entities/hiddenBone.js:24 | sfx_pickup_bone |
| `chime` | src/entities/glowworm.js:119,143 | sfx_world_glowworm_chime |
| `chime` | src/entities/pipelineShutter.js:58 | sfx_world_shutter |
| `chime` | src/bosses/catPowers.js:113 | sfx_boss_cat_catnip |
| `chime` | src/bosses/pumpQueen.js:388,607 | sfx_boss_queen_liquidation |
| `fade` | src/entities/glowworm.js:130 | sfx_world_glowworm_fade |
| `charge` | src/entities/enemies.js:780 | sfx_enemy_pumppill_graduate |
| `charge` | src/bosses/common.js:697 | sfx_boss_evolve_charge |
| `charge` | src/bosses/common.js:882 | sfx_boss_ult_ready |
| `charge` | src/bosses/mechaBird.js:601 | sfx_boss_bird_ult_charge |
| `charge` | src/bosses/coneArena.js:155 | sfx_boss_cone_ult_charge |
| `charge` | src/bosses/pumpQueen.js:367 | sfx_boss_queen_pump |
| `charge` | src/bosses/pumpQueen.js:369 | sfx_boss_queen_fomo_beam |
| `laser` | src/bosses/coneArena.js:159 | sfx_boss_cone_ult_release |
| `suck` | src/entities/river.js:22 | sfx_world_whirlpool_loop |
| `suck` | src/entities/chaser.js:86,260 | sfx_chaser_smog_wall_loop |
| `suck` | src/bosses/evilCone.js:539,540 | sfx_boss_cone_vortex_loop |
| `suck` | src/bosses/evilCone.js:686 | sfx_boss_cone_smog_tide |
| `stomp` | src/entities/props.js:609 | sfx_world_crusher_slam |
| `stomp` | src/entities/props.js:455 | sfx_prop_rope_bridge |
| `stomp` | src/entities/canyonHazards.js:34 | sfx_world_post_topple |
| `stomp` | src/bosses/common.js:216,400; src/bosses/queenHelpers.js:195 | sfx_boss_shockwave |
| `stomp` | src/bosses/mechaBird.js:358 | sfx_boss_bird_dive_slam |
| `stomp` | src/bosses/bigCat.js:421,499,575,614; src/bosses/catPowers.js:182 | sfx_boss_cat_land |
| `stomp` | src/bosses/evilCone.js:626,814 | sfx_boss_cone_rim_slam |
| `clang` | src/entities/enemies.js:889,905,985 | sfx_enemy_lid_clang |
| `zip` | src/bosses/evilCone.js:674 | sfx_boss_cone_rugpull |
| `zip` | src/bosses/roombaTitan.js:522 | sfx_boss_titan_cable_whip |
| `bonk` | src/bosses/roombaTitan.js:352 | sfx_boss_titan_stun |
| `bonk` | src/bosses/roombaTitan.js:367 | sfx_boss_titan_wall_hit |
| `whirr` | src/player/rideMotion.js:41 | sfx_nobu_vacuum_ride_loop |
| `whirr` | src/entities/props2.js:97 | sfx_world_spin_drum_loop |
| `whirr` | src/entities/chaser.js:86,176 | sfx_enemy_vacuum_loop |
| `whirr` | src/bosses/mechaBird.js:248 | sfx_boss_bird_cage_rattle |
| `whirr` | src/bosses/roombaTitan.js:249 | sfx_boss_titan_scan |
| `whirr` | src/bosses/roombaTitan.js:304 | sfx_boss_titan_charge_rev |
| `roll` | src/entities/props2.js:68,188 | sfx_prop_rug_pull |
| `roll` | src/entities/props2.js:265 | sfx_world_zipline_loop |
| `roll` | src/entities/enemies.js:648 | sfx_enemy_pillbot_tumble |
| `roll` | src/entities/environment.js:83 | sfx_world_water_rise_loop |
| `roll` | src/levels/l1CoconutChase.js:32 | sfx_enemy_coconut_roll_loop |
| `roll` | src/bosses/roombaTitan.js:320 | sfx_boss_titan_leg_land |
| `tick` | src/entities/gauntletMetronome.js:12 | sfx_world_metronome_tick |
| `tick` | src/entities/props2.js:140 | sfx_prop_timed_tick |
| `tick` | src/bosses/queenArena.js:245 (rising) | sfx_boss_queen_pillar_rise |
| `blipLow` | src/bosses/queenArena.js:245 (falling) | sfx_boss_queen_pillar_fall |
| `blipLow` | src/bosses/queenArena.js:204; src/bosses/pumpQueen.js:548 | sfx_world_alarm_beep |
| `boing` | src/entities/enemies.js:770 | sfx_enemy_pumppill_land |
| `boing` | src/entities/pumpStone.js:31 | sfx_prop_pump_stone |
| `boing` | src/entities/props2.js:138 | sfx_world_toaster_pop |
| `boing` | src/bosses/mechaBird.js:552 (eggs) | sfx_prop_boing |
| `knock` | src/entities/enemies.js:680 | sfx_enemy_pillbot_split |
| `knock` | src/entities/secrets.js:46 | sfx_break_rock |
| `meow` | src/entities/chaser.js:247 (legacy) | vo_boss_cat_meow |
| `yowl` | src/entities/chaser.js:176 (legacy) | vo_boss_cat_yowl |
| `squash` | src/entities/canyonHazards.js:89 | sfx_world_post_topple |
| `menu` | src/game/game.js:1048 | ui_pause_open |
| `menu` | src/game/game.js:1186,1277 | ui_back |
| `menu` | src/ui/ui.js:314; src/game/game.js:612 | ui_dialog_advance |

## Bugs this map fixes (from the audit)

- 1-Up plays twice: drop the `oneUp` at `src/entities/breakables.js:221`; `session.addLife` plays `sfx_pickup_1up`.
- Falling into water played `land`: `src/player/player.js:457` → `sfx_nobu_splash`.
- Player damage never played a hurt sound: `player.hurt` (`player.js:776`) → `sfx_nobu_hurt` (3 variants). Legacy `hurt` (rebind error) → `ui_error`.
- Rescue barks used `setTimeout` and ignored pause: schedule `sfx_dog_<breed>_bark` on sim time.
- Silent boss beats: Cat defeat (`sfx_boss_cat_defeat`), Titan suction, lights-out, ultimate start and defeat, Cone rim slam impact (`sfx_boss_cone_rim_slam`).
- Per-frame random explosions on boss death: `sfx_boss_death_explosion` has maxInstances 2 and is rate-limited.
