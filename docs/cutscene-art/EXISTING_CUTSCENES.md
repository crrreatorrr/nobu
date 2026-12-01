# Existing story presentation

Audit of every cutscene, intro, banner, card, crawl, and ending in this repo, on `main` at `b041f7c`. Nothing here is wired to a change. Proposed lines are for Ken. Pictures, when they are made, still contain no text.

Spoken lines were checked against the locked story. Pull request 89 already put Nobu’s voice, the rescue barks, the kennel lines, and the one Voice sting into `src/story/script.js`. Those lines do not name a creator and do not call a sproto a robot. Nobu is called mechanical, which is correct: he is a machine. The pug bark “You’re a good mechanical boy” stays.

The pictures are the problem this set is for. Several shipped jpgs star Nobu after the opening, and several different beats share one jpg. Verdicts below are about those surfaces.

**Save.** Progress key `nobu-saviour-dog-progress-v1` (`PROGRESS_KEY` in `src/core/save.js`). The old single key `nobu-saviour-dog-save-v1` is only read. Flags that already gate story: `seenIntro`, `finished`, `seenCh2`, `secretSeen`, `heardVoice`, `kennel.goldenSeen`, `beaten`, `tutorials`. There is no per-panel “art seen” flag beyond those. A later still that must play once needs one of these, or a new flag. This PR does not add one.

**Who is drawn today.** The player model is in the world whenever a level is running. That is gameplay. The new stills do not use it, except CS-01.

## EX-01 — Boot splash

| | |
| --- | --- |
| Hook | `Game.boot`, until assets for the title are in. |
| Files | `src/game/game.js` `boot`; the loading markup it writes into `#ui`. |
| What you see | “NOBU”, a bar, and “Loading Higgsfield art...”. |
| Duration / skip | Until boot art loads. No skip. |
| Story | None. |
| Verdict | **KEEP.** No still. |

## EX-02 — Title

| | |
| --- | --- |
| Hook | State `title`. New game calls `_startNewAdventure`. |
| Files | `Game._drawTitleMenu`, `_titleActivate`, `_startNewAdventure` in `src/game/game.js`. Title art `bg_title`, `logo`. |
| What you see | The logo, the menu (new game, continue, wardrobe, hub), a 3D Nobu on a mound when the menu is up. Good Boy percent if there is a save. |
| Duration / skip | Until the player chooses. |
| Story | The 3D Nobu on the title is the menu mascot, the same way the wardrobe spins him. He is not a cutscene. CS-01 plays after New Game, not behind the logo. |
| Verdict | **KEEP.** Do not put a story still behind the logo. |

## EX-03 — Trail map

| | |
| --- | --- |
| Hook | `Game.toMap`. |
| Files | `src/game/game.js` `_drawMap`; trail menus in `src/game/trailMenus.js`. Background `level_map`. |
| What you see | The island, pins, a Nobu-head marker on the selected pin, bone and medal marks, chapter unlock banners from `MAIN_UNLOCK_TEXT`. |
| Story | The marker is a UI head, not a scene. Chapter banners (“LAUNDRY DAY IS OPEN”) are two-line HUD, not lore errors. |
| Verdict | **KEEP.** |

## EX-04 — Opening comic (`INTRO`)

| | |
| --- | --- |
| Hook | New game. `_startNewAdventure` resets the save and calls `playCutscene(INTRO, ...)`, then sets `seenIntro` and `toMap(1)`. |
| Files | `INTRO` in `src/story/script.js`. Player: `Game.playCutscene`, `_nextPanel`, `updateCutscene` in `src/game/game.js`. Art: `story_intro_1` through `story_intro_4` (`public/assets/story/intro_1.jpg` … `intro_4.jpg`). |
| What you see | Four paintings, 1600×893, cover-cropped in `.cut-panel`. Caption under the art. `intro_3` is reused for two lines. `intro_4` is reused for three. Panel 1 is the Evil Cone and the broccoli army. Panel 3 is Nobu chewing out of a cage. Panel 4 is Nobu with the mask’s introduction. |
| Duration / skip | Untimed. Any key after 0.45s advances. Esc, pause, or the Skip scene button ends the whole scene and still opens the map. Once per save (`seenIntro`). Continue does not replay it. Music `cutscene`. |
| Before / after | Title menu, then the trail map with Bark Jungle selected. Bark Jungle is the first level. |
| Story | The lines already match the approved opening, including Nobu’s “That cone is done. I’m not.” and the mask’s “The name’s Sproto.” |
| Fit | The scene is the one place the player may be drawn. The shipped panel 1 is a good Cone portrait, but that makes the Cone the face of the opener and of his later fight. The shipped panels 3 and 4 are the right beat and the wrong sharing: one painting has to carry several lines, and the mask reads as if it is on him. |
| Verdict | **REPLACE** the paintings. Keep the hook and keep the lines. CS-01 is Nobu in the cage, three new pictures, player allowed. CS-02 is the army, and it carries the Cone’s opening line without a Cone close-up. CS-07 is the red mask, floating, with no dog, and it carries the mask’s lines. |

No line change. The art was describing the lines. The new art still can.

## EX-05 — Chapter 2 comic (`CHAPTER2`)

| | |
| --- | --- |
| Hook | `toMap`, when level 4 is shipped, `save.data.finished` is set, and `seenCh2` is not. Skipped when coming back from a remix. |
| Files | `CHAPTER2` in `src/story/script.js`. Gate: `Game.toMap` in `src/game/game.js`. |
| What you see | Two ids, `story_ch2_1` and `story_ch2_2`. They are not their own paintings. `placeholders.js` points `story_ch2_1` at `story_ending` and `story_ch2_2` at `story_rescue_3`. Both of those jpgs star Nobu. |
| Duration / skip | Same player as EX-04. Once (`seenCh2`). Then `toMap(4)`. Music `cutscene`. |
| Story | The lines are the approved turn: the sky goes grey, somebody was pumping the Cone, the house is vacuuming the popped cones, Nobu smells the smog. |
| Verdict | **REPLACE** the pictures with CS-13. The lines stay. The house leads. He is not in the painting. |

## EX-06 — Rescue comics (`RESCUE`)

| | |
| --- | --- |
| Hook | `Game.levelCleared` calls `playCutscene(RESCUE[n], ...)` before the results screen. Music `victory`. |
| Files | `RESCUE` in `src/story/script.js`. Call: `levelCleared` in `src/game/game.js`. Preload: `src/game/victoryPreload.js`. |
| What you see | Level 1 and level 4 share `story_rescue_1` (Nobu cheering over a downed bird, jungle). Level 2 uses `story_rescue_2`. Level 3 and level 5 share `story_rescue_3`. Bonus clears do not play a rescue comic (`goalLevelCleared` goes straight to results). |
| Duration / skip | Same player as EX-04. Not once-only. Every clear of that level plays it again. There is no `seenRescue` flag. |
| Story | Bird, cat, cone, titan, and queen beats are the approved aftermath, including Nobu’s lines and, on the queen, “He’s still out there. I can smell the last piece.” |
| Fit | Right words, wrong pictures. A shared jpg cannot be the bird and the titan, or the cone and the queen, and Nobu cannot be in any of them. |
| Verdict | **REPLACE** the paintings. CS-04, CS-09, CS-12, CS-17, CS-15. The lines stay, except where a line narrates him dancing or leaping. Those are EX-09 and EX-10, not these cards. |

## EX-07 — Level-intro talk

| | |
| --- | --- |
| Hook | After the name banner, `Session` start, if not a trial or a remix. The player model is frozen, then `ui.say(LEVEL_INTRO[level])`. |
| Files | `LEVEL_INTRO` in `src/story/script.js`. Call: `src/game/session.js` (the `LEVEL_INTRO` block). Talk box: `UI.say` in `src/ui/ui.js`. |
| What you see | The 3D level behind a bottom talk box. Portrait at 140px. Mask, and Nobu where the line is his. No painting. |
| Duration / skip | Untimed. Confirm advances. Not a separate skip of a comic. |
| Story | Tips stay tips. Nobu’s one warm line per level is already the approved voice. |
| Verdict | **EXTEND** for the cave (CS-06), the rapids (CS-18), and the vacuum ride (CS-22): a plate before the talk box, once, then the existing lines. Jungle, canyon, factory, laundry, and pipeline intros stay talk only. A painting of him walking in would break the player rule, and a painting of the mask on every door would make the mask the lead of the whole game. |

## EX-08 — Boss intro

| | |
| --- | --- |
| Hook | `Session.startBoss`. Loading card “BOSS FIGHT”, a 2.5s camera move, `bossRoar`, `boss.intro()`, then `ui.say(BOSS_TALK[bossKey].intro)` unless it is a remix. Then the boss bar and a “FIGHT!” banner. |
| Files | `startBoss` in `src/game/session.js`. `BOSS_TALK` in `src/story/script.js`. Rush reuses the same lines in `src/game/rushSession.js`. |
| What you see | The live arena, the boss, and the player model in the world, then the talk box. The loading card and the FIGHT banner are type. |
| Duration / skip | The cinematic is not a comic and has no skip of its own. The talk box is untimed. Remix skips the talk. |
| Story | Intros are the approved taunts plus one Nobu line and the mask’s how-to. |
| Fit | The 3D shot is gameplay camera. It will still contain the player model, because he is standing in the arena. That is not an illustrated cutscene, and this set does not hide the player mesh. The illustrated plate is a new picture in front of the talk, and he is not in that picture. |
| Verdict | **EXTEND** with CS-03, CS-08, CS-10, CS-14, CS-16. The cinematic, the loading card, the talk, and the FIGHT banner stay. Cone Gauntlet replays the talk and does not replay the plate. |

## EX-09 — Chapter 1 ending (`ENDING`)

| | |
| --- | --- |
| Hook | After the results screen, when the cleared level is 3 (or the final story level, if that test is true). `playCutscene(ENDING)` then `toCredits`. |
| Files | `ENDING` in `src/story/script.js`. Call: `updateComplete` in `src/game/game.js`. Art: `story_ending` (`public/assets/story/ending.jpg`), Nobu dancing on a pile of cones, the pack around him, tickets in the sky. |
| Duration / skip | Same comic player. Music `victory`. Not once-only. Beating the Cone again plays it again. `finished` is set in `toCredits`, which is what later unlocks Chapter 2. It does not suppress this comic. |
| Story | The false victory. Nobu’s speech is “No more cones. That’s the speech.” Then the narration says he dances. Then he says he can still smell the last piece. |
| Fit | The speech and the leftover smell are right. The narration and the jpg both put him in the center of the celebration. The jpg also has marks on the flying tickets. |
| Verdict | **REPLACE** the painting with CS-26, a corgi on the popped cones, no Akita. |

**Proposed text replacement**

| Where | Current | Replacement | Reason |
| --- | --- | --- | --- |
| `ENDING`, the dance line | Then he does a goofy little dance anyway. | Then the pack does a goofy little dance anyway. | The painting cannot show him. His speech line stays, over a pack that dances. |

The other `ENDING` lines stay, including both of his.

## EX-10 — Queen ending and true ending

| | |
| --- | --- |
| Hook | After `BETWEEN[5]`, if level 5 is shipped. `_trySecretEnding` plays `SECRET_ENDING` when `secretEndingUnlocked` is true (`beaten['5']` and Good Boy at least 80, `src/game/progress.js`) and `secretSeen` is false. Otherwise `QUEEN_ENDING`. Both then call `toCredits`. The secret ending can also start from `toMap` once the score is high enough. |
| Files | `QUEEN_ENDING`, `SECRET_ENDING` in `src/story/script.js`. `_trySecretEnding`, `updateComplete`, `toMap` in `src/game/game.js`. Both arrays use `story_ending`, the same Nobu dance jpg as EX-09. |
| Duration / skip | Comic player, music `victory`. Queen ending replays on later queen clears if the secret ending does not take the slot. Secret ending once (`secretSeen`). |
| Story | Queen: the pipe goes quiet, the mask credits the moon jump, Nobu says “Moon later. Pack first.” and that he can smell the last piece. Secret: the kennel under stars, he says “Zoomies. All of us. To the moon.”, the narration says he leaps, the mask blesses the pack. |
| Verdict | **REPLACE** the shared painting. CS-15’s second panel is the quiet pipe for the queen ending. CS-27 is the kennel for the true ending. Two beats stop sharing one jpg of him. |

**Proposed text replacement**

| Where | Current | Replacement | Reason |
| --- | --- | --- | --- |
| `SECRET_ENDING`, the leap line | He leaps. The whole Kennel follows. | The pack leaps toward the moon. The Kennel follows. | The painting is the pack and the moon. His “Zoomies” line stays as the caption. |
| `QUEEN_ENDING`, the mask’s moon-jump line | No more pumps. No more cones. Just one very good dog with a MOON JUMP. | No more pumps. No more cones. The moon ledges are lit. | The line was pointing at him as the subject of the picture. The ledges are the thing the painting can show. His own two lines stay. |

## EX-11 — Rescue banners

| | |
| --- | --- |
| Hook | `ConedDog.free` → `Session.rescueDog`. |
| Files | `src/entities/dogs.js`, `src/game/session.js` `rescueDog`, lines in `src/story/rescues.js`. |
| What you see | A two-second HUD banner. The dog’s line, and sometimes “NOBU:” plus a short comfort. “ALL DOGS FREE!” when the stage is clear. No painting. Bark SFX stays. |
| Duration / skip | About 2 seconds. Not skippable as a comic. Trials, remixes, rush, and gauntlets stay quiet except the all-clear banner. |
| Story | The breed pools and the rare memories (a car, the Voice’s sentence, a heartbeat door, a wall, a beach bar) are the approved waking. They do not name a maker. |
| Verdict | **EXTEND** with CS-05 only, the first time a story rescue banner plays. One dalmatian, one picture, for all 54. The banners stay the captions. Do not make 54 stills. |

## EX-12 — The Voice sting

| | |
| --- | --- |
| Hook | `Session._voiceSting`, called from `startBoss` when the boss is the Cone. Skipped on remix, rush, and trial. Flag `heardVoice`, set true before the banner, so a retry does not repeat it. |
| Files | `src/game/session.js`. Copy: `VOICE_STING` in `src/story/script.js`. `SPEAKERS.voice` has an empty name and a null portrait. |
| What you see | About 1.4s after the fight starts, a 2.4s banner: “You shouldn’t be awake.” and “NOBU: Watch me.” The arena does not pause. No face. |
| Story | This is the Voice, unnamed, one line, once. It is not a creator. |
| Verdict | **EXTEND** with CS-11, a plate the first time the sting is about to show, then the banner. The plate is the ripple. He is not in it. His reply stays on the banner. |

No line change.

## EX-13 — Between-level talk (`BETWEEN`)

| | |
| --- | --- |
| Hook | After the results screen, `ui.say(BETWEEN[n])`, then the ending comics or the map. |
| Files | `BETWEEN` in `src/story/script.js`. `updateComplete` in `src/game/game.js`. |
| What you see | Talk box over a dimmed map. New-move tips. Nobu’s one line. |
| Story | The tips are the shipped moves. His lines are the approved voice, including the leftover smell after the Cone. |
| Verdict | **KEEP.** CS-19 is not this card. It is a later visit to a moon ledge, so the move tip is not replaced by a painting of him jumping. |

## EX-14 — Kennel golden card

| | |
| --- | --- |
| Hook | Opening the Kennel when all 54 are free and `kennel.goldenSeen` is false. |
| Files | `Kennel` constructor and `draw` in `src/game/kennel.js`. Copy: `KENNEL_TEXT` in `src/story/script.js`. |
| What you see | A panel over the 3D yard. The mask’s belly-rubs line, then Nobu’s “All 54. The island is done. The next place isn’t.” Confirm sets `goldenSeen`. The yard can show the mask mesh. The dogs in the yard are the rescued breeds. |
| Story | Both lines are the approved milestone. |
| Verdict | **KEEP** the card. CS-27 is the true-ending painting of this yard, not a second card. The 3D yard is gameplay and may contain the player model if the scene spawns him. That is the kennel you walk, not a still. |

## EX-15 — Death cards

| | |
| --- | --- |
| Hook | The fail state. |
| Files | `DEATH_CAPTIONS`, `DEATH_ART` in `src/story/script.js`. Art: `death_angel`, `death_flat`, `death_cone`, `death_rug`, and aliases `death_splash`, `death_whirl`. |
| What you see | A painting of Nobu flattened, coned, or rug-pulled, plus a joke caption. |
| Story | Fail-state jokes. They name him. They are not a story beat. |
| Verdict | **KEEP.** This set does not redraw them and does not count them as the player’s cutscene. CS-01 remains the only story still he is in. |

## EX-16 — Credits

| | |
| --- | --- |
| Hook | `Game.toCredits`, after EX-09 or EX-10. Sets `finished`. Any key after 2 seconds returns to the title. |
| Files | `toCredits` in `src/game/game.js`. The background texture is `story_ending`. A 3D Nobu plays a victory idle beside the type. |
| What you see | “THE END”, then “Nobu saved every dog on the island.”, an art and sound credit, the Good Boy percent, “PRESS ANY KEY”. |
| Story | The sentence is the old false-complete credit, and it still plays after the queen and the true ending too. The cutscene before it already says the last piece is out there, on the queen and chapter-1 paths. The credit does not unsay that, and it does not name a maker. |
| Verdict | **KEEP** the credit string. When CS-26 and CS-27 exist, point the credits sky at the new ending picture for that path so the background stops being a painting of him. The 3D victory idle on the title mound is the same menu mascot as EX-02. It is not a story still. |

No line change in this proposal. Ken can leave the sentence. The paintings around it stop promising that the dance was the exit.

## EX-17 — Boss victory camera

| | |
| --- | --- |
| Hook | `onBossDefeated`. Death talk if the boss has a `death` array, then a cinematic on the player, then `levelCleared`. |
| Files | `src/game/session.js`. All five bosses have `death` lines, and this function plays them. |
| What you see | The live boss falling, the talk box, then the camera on Nobu. |
| Verdict | **KEEP** the camera. It is the arena, not a painting. The painting is the rescue comic after it (EX-06). |

## EX-18 — Results, tutorials, gallery, rush

| | |
| --- | --- |
| Results | Tally and bone hints. Type and icons. **KEEP.** |
| Tutorials | `UI.tutorial`, once per id in `save.data.tutorials`. Many use `nobu_head` as an icon. That is a HUD portrait, not a scene. **KEEP.** |
| Gallery | `GALLERY` in `src/game/kennelData.js` lists the ten current story and concept ids. It will keep showing the old jpgs until a later change adds ids. **KEEP** the screen. |
| Cone Gauntlet | Reuses `BOSS_TALK`. No new paintings. **KEEP.** |
| Smog Remix banner | A mode label. **KEEP.** |

## Verdict counts

| Verdict | Surfaces |
| --- | --- |
| KEEP | EX-01, EX-02, EX-03, EX-13, EX-14, EX-15, EX-16’s sentence, EX-17, EX-18 |
| EXTEND | EX-07 (three intros), EX-08 (five boss intros), EX-11, EX-12 |
| REPLACE | EX-04, EX-05, EX-06, EX-09, EX-10 |

Proposed line edits: two. The dance line in `ENDING`. The leap line in `SECRET_ENDING`. One mask line in `QUEEN_ENDING`. Nothing else in the script is asked to change, and this PR changes none of it.
