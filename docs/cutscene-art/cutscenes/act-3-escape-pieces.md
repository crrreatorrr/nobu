# Act 3 — Pieces of the escape

The map was in the bag. The bones open old paths. The tip remembers being a cage. The cell, if it is anywhere in this game, is not finished here. Prompts are self-contained. Paste one prompt, get one 1600×893 picture.

No still in this file shows Nobu.

---

## CS-15 — It Was Supposed to Go Up

**Act 3. Must. Replaces EX-06 for level 5, and the queen-ending picture in EX-10.**

**Player in frame: no.**

**Lead: the Pump Queen.** After the fight. Pair with CS-14.

**Story beat.** She deflates. The crown rolls. Nothing goes up forever. A warm shard was set in the crown. The pipe goes quiet and the boards go blank. Plan: `RESCUE[5]` and `QUEEN_ENDING`. The mask line about “one very good dog” has a proposed replacement in the audit, because this painting cannot star him. His own lines stay captions.

**Where it is implemented.** `playCutscene(RESCUE[5])` from `Game.levelCleared`, music `victory`. Panel 2 is also the `img` for `QUEEN_ENDING`, which `updateComplete` plays after `BETWEEN[5]` when the secret ending does not take the slot. Today both beats lean on `story_rescue_3` and `story_ending`, which show Nobu and are shared with other bosses. Replays when those comics replay. Before the rescue plate: her death talk and the victory camera. After panel 2, if it is the ending: `toCredits`.

**Image spec.** Two stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-15-01-deflate.png` | `public/assets/story/cs-15-01-deflate.jpg` |
| 2 | `art/cutscenes/cs-15-02-quiet.png` | `public/assets/story/cs-15-02-quiet.jpg` |

**Motif.** The crash. A shard in a crown that has stopped spinning. Boards with nothing on them.

**Shot 1.** The Queen, magenta capsule sagging, crown `#ffcf4a` rolling away across the floor. In the crown’s rim, one warm shard `#8affc8`, no setting. Green columns slump. No dog.

**Shot 2.** The pipeline, quiet, fog `#160a24`. Dark boards in a row, all blank. One corgi tail at the far left edge, wagging, the corgi’s body mostly out of frame, not a portrait and not an Akita. A single cone pops in the deep background. The near floor is empty pipe.

### Prompts

**CS-15 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The crown and the sagging queen stay in the center. No words in the picture.

Scene: the dark candle-chart floor, fog #1a0828. A magenta capsule body #d23cff has deflated into a sad slump, crownless. A gold crown #ffcf4a rolls across the floor and is just stopping. One small warm shard #8affc8 sits in the crown’s rim with no mark. Green columns #4aff8a lean and droop. No dog. Motif: it was supposed to go up, and it did not.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Her body may be a magenta capsule. Do not depict her as a dog. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the crown or the columns.

**CS-15 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading. Wide 1600×893. The blank boards stay in the center. No words in the picture.

Scene: a quiet pipeline, fog #160a24, mint practicals dimmed. A row of dark rectangular boards, completely blank, no numerals, no arrows. At the far left edge, only the tail of a tan-and-white corgi, wagging, the rest of the dog out of frame. One small cone pops in the deep background. The near floor is empty metal. No Akita. Motif: the market went quiet, and the pack is only a tail.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles, no charts, no numerals, no arrows that could be read as glyphs. No player character, no cream Akita, no blue bandana, no red sneakers, no hand, no shadow, no silhouette, no reflection. No creator, no face in the sky. No writing on the boards.

**Continuity.** The shard is the fifth warmth. CS-24 shows them together, with a gap. The moon ledges that the caption mentions are CS-19, not this pipe.

---

## CS-16 — Classification

**Act 3. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: Roomba Titan.** Before the fight. Pair with CS-17. He is a machine. He does not have a mouth.

**Story beat.** Dog, filed as dirt. The Queen scheduled the deep clean. Plan: `BOSS_TALK.titan.intro`. Arena: Titan Living Room, `THEMES.boss4`, fog `#d8b890`. The portrait id `portrait_titan` is a tinted vacuum. Draw the disc from `roombaTitan.js`, not a face.

**Where it is implemented.** New plate, once, in `startBoss` when `bossKey === 'titan'`, before the intro talk. Before: Laundry Day’s gate. After: the talk, then the fight. The 3D player stays in the arena. The plate does not include him.

**Image spec.** One still. Master `art/cutscenes/cs-16-01-titan.png`. Later `public/assets/story/cs-16-01-titan.jpg`.

**Motif.** Cleanliness as capture. A red button. A bag already full of blank cones.

**Shot.** A giant living room, warm wood, fog `#d8b890`, sun `#ffe0b0`. A charcoal disc `#3a3d44`, lid `#64666d`, black bumper, red button `#e62c3a`, cyan ring `#40e0ff`, brass brushes `#e1b751`, grey dust bag `#8b8990` bulging with the shapes of cones. No eyes, no mouth. Furniture towers over where a dog would stand, and that spot is empty.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The disc and the red button stay in the center. No words in the picture.

Scene: a giant living room, warm fog #d8b890, wood light #ffe0b0. A huge charcoal robot vacuum, body #3a3d44, lid #64666d, black bumper, a big red button #e62c3a on top, a cyan light ring #40e0ff, brass brushes #e1b751, and a grey dust bag #8b8990 stuffed with the shapes of blank plastic cones. No eyes and no mouth. Sofas and table legs dwarf the empty rug in the foreground. No dog, no person. Motif: a machine that files a dog as dirt.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. This vacuum is a machine and may look mechanical. Do not give it a face. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the vacuum or the cones in the bag.

**Continuity.** CS-17 bursts the bag. CS-13 was only the silhouette of this disc.

---

## CS-17 — In the Bag

**Act 3. Must. Replaces EX-06 for level 4.**

**Player in frame: no.**

**Lead: Roomba Titan.** After the same fight. The map is the prop. It has no marks.

**Story beat.** The titan spits out a mountain of cones and one soggy map. The map is a river from the house to a pipeline, and the picture shows a stain, not a drawing with labels. Plan: `RESCUE[4]`. Nobu’s “River goes somewhere new” stays a caption.

**Where it is implemented.** `playCutscene(RESCUE[4])` from `levelCleared`. Today it wrongly shares `story_rescue_1` with the bird. This beat gets two files. Replays every Laundry Day clear. Before: titan death talk (“return me to my dock”) and the victory camera. After: results, then `BETWEEN[4]`, then the rapids unlock.

**Image spec.** Two stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-17-01-bag.png` | `public/assets/story/cs-17-01-bag.jpg` |
| 2 | `art/cutscenes/cs-17-02-map.png` | `public/assets/story/cs-17-02-map.jpg` |

**Motif.** Knowledge from what was vacuumed away. A blank page that is only a water stain in the shape of a river.

**Shot 1.** The disc sputters, low, cyan ring dim. The dust bag has burst. A mountain of blank cones. No dog.

**Shot 2.** Close on a soggy sheet of paper on the wood floor. The only mark is a darker water stain that wanders like a river. No ink, no lines a person drew, no words. Cones soft in the background. The titan is a blur. The paper is the subject.

### Prompts

**CS-17 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The burst bag stays in the center. No words in the picture.

Scene: the giant living room, fog #d8b890. A charcoal vacuum disc #3a3d44 sputters, cyan ring #40e0ff almost dark, red button dull. Its grey dust bag has split, and a mountain of blank plastic cones spills across the rug. No dog. Motif: the clean-up, undone.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. The vacuum is a machine and has no face. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cones.

**CS-17 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading. Wide 1600×893. The paper stays in the center. No words in the picture.

Scene: close on a soggy blank sheet of paper on a wood floor. The only mark is a natural water stain that wanders like a river from one edge toward the other. No ink, no drawn lines, no letters, no compass, no X. Soft blurred cones and a blurred charcoal disc sit far behind the paper. No dog. Motif: the way out was in the bag, and it is not written down.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles, no map drawing, no coastline, no labels. No player character, no cream Akita, no hand, no shadow, no silhouette, no reflection. No creator, no face. No writing of any kind, including inside the stain.

**Continuity.** CS-18 is that river, with nobody in the basket. The paper does not return as a labeled map.

---

## CS-18 — The Basket Is Empty

**Act 3. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: the laundry-basket raft.** An object. The whirlpools are the loop.

**Story beat.** The river runs to the pipeline, and the timing is too convenient. Plan: `LEVEL_INTRO[6]`. Nobu’s line about an arranged current stays a caption. The basket is the Owner’s, and it is empty.

**Where it is implemented.** New plate, once, before `ui.say(LEVEL_INTRO[6])` in `Session` start. Level 6 theme `river`, fog `#8fa89a`. Not on trial or remix. Before: the map, after the titan. After: the raft tutorial talk, then the player gets in. The plate shows the basket before anyone boards.

**Image spec.** One still. Master `art/cutscenes/cs-18-01-basket.png`. Later `public/assets/story/cs-18-01-basket.jpg`.

**Motif.** A current that was arranged. The same whirlpool, three times. An empty basket.

**Shot.** Smog-green water `#8fa89a`. A wicker laundry basket, empty, drifting. Three identical foam whirlpools in a row. Far off, a pipe mouth pouring darker smog into the river. No dog, no hands on the rim.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The empty basket stays in the center. No words in the picture.

Scene: a smog river, fog #8fa89a, pale sun #f0e8c8. An empty wicker laundry basket drifts in the middle. Three identical whirlpools of foam repeat down the current. Far away a round pipe pours darker smog into the water. No dog, no hands, no rider. Motif: the way forward was built as a funnel.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the basket or the pipe.

**Continuity.** The pipe is the Queen’s intake. Her room is CS-14. This basket does not return.

---

## CS-19 — Something Up

**Act 3. Should. New.**

**Player in frame: no.**

**Lead: a moon ledge.** An object. The climb the funder did not sell. A hatchery echo without a hatchery room.

**Story beat.** After the Queen, height that was always there becomes reachable. Plan: `BETWEEN[5]`, Moon Ledges. The talk stays the tip. This picture is the ledge itself, on a later visit, with nobody jumping.

**Where it is implemented.** No plate today. A later change would play it once, the first time the player reaches a moon ledge after `save.beatenOf(5)` (Moon Jump, `src/player/player.js`). Ledges exist as gated props. There is no cutscene flag. Proposed: one panel, skippable, then play continues. Not a replacement of the between-level talk.

**Image spec.** One still. Master `art/cutscenes/cs-19-01-ledge.png`. Later `public/assets/story/cs-19-01-ledge.jpg`.

**Motif.** Up. A glowing lip of stone over the jungle, empty. The moon is a lamp, not a face.

**Shot.** Bark Jungle from high up, sky `#a8dcff`, sun `#fff1d0`. A single ledge rimmed in soft gold `#ffc21a`, nothing standing on it. Far below, the canopy repeats. The moon is a plain disc, no features that could be a face. No dog, no silhouette on the ledge.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The empty ledge stays in the center. No words in the picture.

Scene: high above a bright jungle, sky #a8dcff, sun #fff1d0. A stone ledge with a soft gold rim #ffc21a, completely empty, no footprints. The canopy far below repeats in the same clumps. A plain moon, a blank disc with no face and no craters drawn as features, hangs in the sky. No dog, no bird, no person. Motif: the height was always there.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the moon, no face in the sky. The Voice has no mouth and no face. No writing on the ledge.

**Continuity.** CS-27 looks at this moon from the kennel, still with no one who is Nobu on the leap.

---

## CS-20 — Five Colors

**Act 3. Should. New.**

**Player in frame: no.**

**Lead: the five colored bones.** Objects. Knowledge that opens a path you already walked.

**Story beat.** Red, blue, green, purple, and yellow bones open earlier routes. Plan: `COLOR_BONE_NOBU` and `BONE_COLORS` in `src/entities/secrets.js`. The banners stay. This is the shelf, once, when all five exist (`save.data.colorBones`).

**Where it is implemented.** No painting today. `Game.collectBone` (`src/game/game.js`) shows a banner. A later change would play this plate once when the fifth color is set, before that banner. The bones’ hexes are red `#ff5a5a`, blue `#5ab0ff`, green `#5aff8a`, purple `#bd8aff`, yellow `#ffe95a`.

**Image spec.** One still. Master `art/cutscenes/cs-20-01-bones.png`. Later `public/assets/story/cs-20-01-bones.jpg`.

**Motif.** Five keys, no labels, no paw-print that could be read as a letter. Paths, not prizes.

**Shot.** A simple wooden shelf in the kennel yard, dusk. Five bones, one of each color, evenly spaced, blank, no engraving. The yard behind is soft and empty. No dog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The five bones stay in the center. No words in the picture.

Scene: a plain wooden shelf at dusk. Five cartoon bones in a row, blank, no engraving, no paw stamp: red #ff5a5a, blue #5ab0ff, green #5aff8a, purple #bd8aff, yellow #ffe95a. The yard behind the shelf is empty. No dog, no bowl with a name. Motif: five ways back into places that were not finished.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the bones.

**Continuity.** They do not lead another still. Cone’s Tip is a different object, CS-21, and it is not a sixth bone.

---

## CS-21 — The Tip

**Act 3. Must. New.**

**Player in frame: no.**

**Lead: Cone’s Tip.** The relic. A broken point of the first cone. It unlocks other games and has no card in this one.

**Story beat.** Proof the network can crack, and a memory of a cage that other worlds can read. Plan: `games/nobu.md` §4 Cone’s Tip. Live grant: `reportBossDefeat` in `src/game/hubRewards.js`, called from `onBossDefeated` for the Bird, the Cat and the Cone (`src/game/session.js`). No flavor card. Nobu’s rescue line about the tip stays on CS-12’s captions. This picture is the object, so the relic is not only a hub ping.

**Where it is implemented.** New plate, once, on the first Cone defeat, after CS-12 or in place of a missing card, before the results. `heardVoice` is a different flag. There is no `seenTip` flag. Proposed once, guarded by the same “first defeat” the hub grant already uses. Not on remix.

**Image spec.** One still. Master `art/cutscenes/cs-21-01-tip.png`. Later `public/assets/story/cs-21-01-tip.jpg`.

**Motif.** A cage, remembered as a piece of plastic. No inscription.

**Shot.** The clear tip `#e8e4ff`, sharp, lying on purple factory floor `#2a1440`. It catches a little warm light. Nothing else on the floor. The throne is a blur behind it. No dog, no cone-king, no hand.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The plastic tip stays in the center. No words in the picture.

Scene: a single broken tip of clear plastic, color #e8e4ff, sharp, lying on a purple factory floor. A little warm light in it. No engraving, no blood, no logo. The throne room behind is a soft blur of #2a0a30. No dog, no hand, no giant cone. Motif: the point of a cage, kept because it remembers.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the plastic.

**Continuity.** CS-12 showed this tip at the Cone’s feet. Here it is alone. It does not appear on the shard shelf in CS-24. It is not a cell piece.

---

## CS-22 — Not a Friend of Dogs

**Act 3. Nice. Extends EX-07.**

**Player in frame: no.**

**Lead: a Vacuum Bot.** A machine, smaller than the titan. The bonus ride.

**Story beat.** The house vacuum’s big brother went haywire and is heading for the door. Plan: `LEVEL_INTRO.ride`. Nobu’s “Big vacuum. Not a friend of dogs.” stays a caption. The saddle is empty.

**Where it is implemented.** New plate, once, before `ui.say(LEVEL_INTRO.ride)` when the bonus `ride` starts. Theme `house`. Not on a trial. Before: the warp or the map pin after the bird. After: the ride talk, then the player boards. The plate is the machine alone.

**Image spec.** One still. Master `art/cutscenes/cs-22-01-vacuum.png`. Later `public/assets/story/cs-22-01-vacuum.jpg`.

**Motif.** Riding the thing that was built to erase you, before anyone is on it. A dog door at the end of a giant hall, empty.

**Shot.** A huge hallway, warm fog `#f0d6ae`. A small steel vacuum, not the titan’s scale, brushes down, a cyan ready-light, tearing toward a dog-door flap. The top of the vacuum, where a rider would sit, is bare. Toys and table legs. No dog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The vacuum and the dog door stay in the center. No words in the picture.

Scene: a giant house hallway, warm fog #f0d6ae. A small steel robot vacuum, not room-sized, with a cyan light and brass brushes, races toward a rubber dog-door flap. The top of the vacuum is bare, no rider. Scattered toys, no faces on them. No dog, no person. Motif: a machine heading for a door, and the door is not a way out yet.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. The vacuum is a machine and has no face. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the vacuum or the door.

**Continuity.** The titan is the larger cousin, already shown. This vacuum does not return.
