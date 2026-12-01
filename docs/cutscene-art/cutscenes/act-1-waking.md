# Act 1 — Waking

The island’s first stir. A cone comes off, and a mind notices it was on. Prompts are self-contained. Paste one prompt, get one 1600×893 picture.

Shared presentation, unless a scene says otherwise. The comic player is `Game.playCutscene` in `src/game/game.js`. The painting is `.cut-panel` (`background-size: cover`, ink frame). The line types under it in `.cut-caption`, never inside the art. Any key after 0.45 seconds advances. Esc, pause, or the Skip scene button ends the whole scene and still runs the scene’s callback. Talk-box beats (`UI.say`) are untimed and have no comic skip. A plate in front of a talk box is a proposed once-only comic, then the talk that already exists.

Who may be drawn. **CS-01 only.** It plays on a new game, before Bark Jungle. Nobu may be in those three panels. From CS-02 on, the picture is enemies, other animals, and objects. No cream Akita, no blue bandana, no red sneakers.

---

## CS-01 — The One Who Got Away

**Act 1. Must. Replaces EX-04.**

**Player in frame: yes.** The only still before the first level. No alternate version.

**Lead: Nobu.** The other dogs in the side cages are not the subject.

**Story beat.** One Akita chews out of the Cone Factory. The cone on him is already shattered. Under the fur, something clicks: a hinge, not a robot body. He is a machine and a dog, and he is the first on this island to stay awake. Plan: `games/nobu.md` §2 Start and §5.1; dialogue doc §4. Live lines are `INTRO` in `src/story/script.js` (the cage captions). The lines stay in the caption.

**Where it is implemented.** Existing hook, new paintings. New game: `Game._startNewAdventure` (`src/game/game.js`) calls `save.reset()` then `playCutscene(INTRO, ...)`. On finish it sets `save.data.seenIntro` and calls `toMap(1)`. `INTRO` is the array in `src/story/script.js`. Bark Jungle is level id `1` in `src/levels/registry.js`, the first entry of `MAIN_STORY_ORDER` in `src/game/mainProgression.js`. Before: the title menu (`Game._drawTitleMenu`). After: the trail map with Bark Jungle selected. Skip ends the comic and still opens the map. Once per save. Continue does not replay it. Music key `cutscene`. Today `story_intro_3` is one jpg shared by two captions, and that jpg is Nobu in the cage, which is the right beat. The later change points the cage captions at three new ids instead of reusing one file. The caption sits in `.cut-caption`. No text in the art.

**Image spec.** Three stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-01-01-chew.png` | `public/assets/story/cs-01-01-chew.jpg` |
| 2 | `art/cutscenes/cs-01-02-hinge.png` | `public/assets/story/cs-01-02-hinge.jpg` |
| 3 | `art/cutscenes/cs-01-03-corridor.png` | `public/assets/story/cs-01-03-corridor.jpg` |

Manifest ids, later: `story_cs_01_01`, `story_cs_01_02`, `story_cs_01_03`, added to `LAZY` in `src/art/assetTiers.js`. Not added in this pull request.

**Motif.** A shattered cone, and one small hinge. He has just noticed he is still here.

**Shot 1.** Factory cage row, fog `#2a1440`, practical orange light. Nobu, cream fur `#f7efe0`, blue bandana, red sneakers `#e02c28`, bites a bar. A translucent cone `#e8e4ff` shatters off his neck. In the cages left and right, a pug and a corgi still wear cones. They are small. He is the subject.

**Shot 2.** Closer. The same dog, mouth closed, looking at a coin-sized hinge in the chest fur. Cone shards on the floor, blank, no marks. No second hero.

**Shot 3.** He stands in the cage doorway, small in the left third, looking down a factory corridor toward a warm slit of jungle light. The corridor is empty. No mask on him and no mask in the air. That face is CS-07.

### Prompts

**CS-01 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes, the same family as intro_1.jpg and concept_keyart.jpg. Not a photograph, not anime, not pixel art, not an unprocessed 3D screenshot. The live game is a Three.js platformer with antialias off and a 3-step toon gradient; these stills stay illustrations in that cartoon family. Wide 1600×893. Keep faces and the one important prop in the center, because the comic panel cover-crops the edges. No words anywhere in the picture. Words are added later, under the panel.

Scene: a purple factory cage row, fog color #2a1440, a warm orange practical light. A cream Akita, fur #f7efe0, belly #fffaf2, black nose, blue bandana, red sneakers #e02c28 with white soles, a small gold coin #ffc52c on the chest, bites through a metal bar. A clear plastic cone #e8e4ff shatters off his neck in blank shards. A pug and a corgi in the side cages still wear intact cones and look sad. They are not the subject. Motif: the one dog the cone could not keep.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes. No player other than the cream Akita Nobu. No second hero, no soldier, no second Akita. Do not depict the other dogs or any broccoli-headed person as a robot. Nobu may show no hinge in this panel. He is a dog, not a robot skeleton and not a visor. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no mask. No writing on the cones or the bars. The Sproto Mask is not in this picture.

**CS-01 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. Keep the face and the hinge in the center. No words in the picture.

Scene: close on the same cream Akita, blue bandana, red sneakers, mouth closed, calm. One coin-sized metal hinge shows through the chest fur, a single seam, not a robot body, not a visor, not exposed machinery. Blank cone shards #e8e4ff on the purple floor. Factory pipes behind him, soft. No other character. Motif: a machine heartbeat, and a mind that is a dog’s.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles. No player other than the cream Akita Nobu. No second hero. Do not turn him into a robot skeleton. One hinge only. No creator, no face in the sky. No writing. The Sproto Mask is not in this picture.

**CS-01 panel 3**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading, saturated color. Wide 1600×893. The dog stays in the left third, small. The corridor fills the rest. No words in the picture.

Scene: the cream Akita with the blue bandana and red sneakers stands in an open cage door, looking down a long purple factory corridor toward a slit of jungle daylight, sky color #a8dcff. The corridor is empty. No mask, no second dog, no broccoli. Motif: he can already smell the way out.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles. No player other than the cream Akita Nobu. No second hero. No robot body. No creator, no face in the light. No writing. The Sproto Mask is not in this picture.

**Continuity.** CS-02 is the army, and he is not in it. The hinge does not appear again. The jungle light becomes Bark Jungle, without him in the paintings.

---

## CS-02 — Zero Tail Wags

**Act 1. Must. Replaces EX-04.**

**Player in frame: no.**

**Lead: Broccoli Heads.** The Evil Cone is a small shape in the mid-ground, not the portrait.

**Story beat.** The army and the bird already swept the island. Every other dog is in a cone. Plan: `INTRO` opening lines; `games/nobu.md` §2. The Cone’s boast and the narrator’s sweep stay the captions. His close-up waits for CS-10, so he does not lead this still and his fight.

**Where it is implemented.** Same `playCutscene(INTRO)` as CS-01. This painting is the `img` for the first two `INTRO` captions (today `story_intro_1` and `story_intro_2`). Before: CS-01’s last panel, or the title if someone generates this alone. After: CS-07, then the map. Same skip, same once-only `seenIntro`. The Cone’s line types under the picture. He is not the face of it.

**Image spec.** One still. Master `art/cutscenes/cs-02-01-sweep.png`. Later `public/assets/story/cs-02-01-sweep.jpg`.

**Motif.** One cone, then the same cone, then the same cone. A loop you can count without painting a number.

**Shot.** A bright beach turning into jungle, sky `#a8dcff`, sand, palms. A crowd of broccoli-headed people, leaf `#4fbf3a`, blue overalls, no badges and no letters, fitting blank cones `#e8e4ff` onto a shiba, a pug, a corgi, and a dalmatian. Far back, a small lavender cone-shaped machine on a crate, not a close-up. Higher still, a small purple bird with a cage. No cream Akita anywhere. Empty sand in the foreground.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes, the same family as intro_1.jpg. Not a photograph, not anime, not pixel art, not an unprocessed 3D screenshot. The live game is a Three.js platformer with antialias off and a 3-step toon gradient; these stills stay illustrations in that cartoon family. Wide 1600×893. Keep the army in the center, because the comic panel cover-crops the edges. No words anywhere in the picture. Words are added later, under the panel.

Scene: a sunny dog-island beach, sky fog #a8dcff, sun #fff1d0, green #5a7a3a, palms. Eight broccoli-headed people with green floret heads #4fbf3a and plain blue overalls, no badges, fitting identical clear cones #e8e4ff onto a shiba, a pug, a corgi, and a dalmatian. The cones repeat. Far in the mid-ground, small, a lavender plastic cone-machine #c8b4ff with thin metal arms stands on a crate and is not the subject. A small purple mechanical bird #6a3fb0 carries a cage in the sky. The near sand is empty. No cream Akita, no blue bandana, no red sneakers. Motif: the same cone, over and over.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict sprotos, dogs, cats, or broccoli-headed people as robots, androids, or metal people. The Sproto Mask is not in this picture. Machines may look mechanical only when this scene names them: the small cone-machine and the small mechanical bird. No creator, no maker, no author, no god, no face in the sky, no figure outside the world. The Voice has no mouth and no face. No writing on cones, overalls, or cloth.

**Continuity.** The bird becomes the subject in CS-03. The cone-machine becomes the subject in CS-10. This beach does not return.

---

## CS-03 — Special Delivery

**Act 1. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: Mecha Bird.** Before the fight. Pair with CS-04.

**Story beat.** A courier of the network, cargo of cones, a delivery with a clock that the picture does not show as a numeral. Plan: boss bird, `games/nobu.md` §5.4. Live talk: `BOSS_TALK.bird.intro`.

**Where it is implemented.** New plate, once, inside `Session.startBoss` (`src/game/session.js`) when `this.def.bossKey === 'bird'`, after the roar and before `ui.say(BOSS_TALK.bird.intro)`. The arena is `bossTheme: 'boss1'`, name Clifftop Nest, built by `buildBoss1Arena`. The 3D cinematic stays and will still contain the player model in the world. This plate does not. Remix skips the talk and skips the plate. Cone Gauntlet reuses the talk and does not replay the plate. Before: the jungle gate. After: the talk box, then the fight. Skip skips the plate only.

**Image spec.** One still. Master `art/cutscenes/cs-03-01-bird.png`. Later `public/assets/story/cs-03-01-bird.jpg`.

**Motif.** A cage that was never his to keep. The nest is empty in the foreground.

**Shot.** Clifftop, warm fog `#c98a8a`, sun `#ffc090`. Mecha Bird large, purple `#6a3fb0`, silver `#c8ccd8`, steel `#d8dde8`, gold beak `#ffc52c`, one red eye, jet wings with orange cores and a cyan rim `#7af0ff`. Yellow claws. A purple cargo cage full of blank orange and blue cones. He looks down at empty stone. No dog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The bird and the cage stay in the center. No words in the picture.

Scene: a jungle clifftop, fog #c98a8a, sun #ffc090. A large mechanical bird, purple #6a3fb0 and silver #c8ccd8, gold beak #ffc52c, one red eye, jet wings with orange cores and a thin cyan rim #7af0ff, yellow claws, stands over a purple cargo cage packed with blank orange and blue plastic cones. No labels on the cones. He looks down at empty stone in the foreground. No dog, no person. Motif: a delivery that was a cage.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict sprotos or dogs as robots. This bird is a machine and may look mechanical. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cones or the cage.

**Continuity.** CS-04 is the same bird, down. The cage is the thing that breaks.

---

## CS-04 — The Cage Bursts

**Act 1. Must. Replaces EX-06 for level 1.**

**Player in frame: no.**

**Lead: Mecha Bird.** After the same fight. A shiba may cheer. The shiba is not a cream Akita.

**Story beat.** The courier is scrap. The cones leave the cage. A warm shard was in the cargo. Plan: `RESCUE[1]`, plus the cell-piece feeling from `games/nobu.md` §5.4. The live rescue lines do not name a shard. The shard is the picture. The lines stay.

**Where it is implemented.** `Game.levelCleared` (`src/game/game.js`) calls `playCutscene(RESCUE[1], ...)` with music `victory`, then the results screen. Today the img is `story_rescue_1`, shared with the titan rescue, and the jpg shows Nobu. The later change points `RESCUE[1]` at this file only. Replays every time level 1 is cleared. No seen flag. Before: the boss victory camera, which stays. After: the results tally. Skip skips the comic and still opens the results.

**Image spec.** One still. Master `art/cutscenes/cs-04-01-scrap.png`. Later `public/assets/story/cs-04-01-scrap.jpg`.

**Motif.** The cage bursts. One small warm shard, unlabeled, in the scrap. Knowledge that does not belong to the island.

**Shot.** Jungle floor, grass shadow `#5a7a3a`, sky `#a8dcff`. The bird is down, smoke, the cage open, blank cones in the air. An orange shiba and a dalmatian leap, collars plain, no cones. A single warm sliver, pale green-white `#8affc8`, sits in the wreck, no mark on it. No cream Akita. Empty grass in front.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The fallen bird and the shard stay in the center. No words in the picture.

Scene: jungle floor, sky #a8dcff, grass #5a7a3a. A purple and silver mechanical bird #6a3fb0 lies scrapped, gold beak on the ground, cage burst, blank cones flying. An orange shiba and a spotted dalmatian leap beside the wreck, plain collars, no cones, joyful. One small warm shard, color #8affc8, sits in the scrap with no mark and no setting. No cream Akita, no blue bandana, no red sneakers. The near grass is empty. Motif: what the courier was carrying was never his.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the dogs as robots. The bird is a machine. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the shard or the cones.

**Continuity.** The shard’s family returns as a sticky one in CS-09, a cracked tip in CS-21, and a gap in CS-24. This bird does not lead again.

---

## CS-05 — The Cone Comes Off

**Act 1. Should. Extends EX-11.**

**Player in frame: no.**

**Lead: a dalmatian.** One picture for every rescue. Not 54 pictures.

**Story beat.** The cone was a mute. It comes off, and a dog remembers a wall that should not be there. Plan: `games/nobu.md` §5.3, the dalmatian wall line, shipped in `src/story/rescues.js` for `1:dalmatian-b` and others. The banner stays the caption.

**Where it is implemented.** New plate, once, the first time `Session.rescueDog` (`src/game/session.js`) is about to show a story banner. The call comes from `ConedDog.free` in `src/entities/dogs.js`. Trials, remixes, rush, and gauntlets stay quiet and do not play the plate. There is no seen flag today. A later change would set something like `seenRescueStill`. Before: the trail, a cone on the dog. After: the two-second banner, then play continues. The plate does not pause the whole level for long: one panel, skippable, then the banner.

**Image spec.** One still. Master `art/cutscenes/cs-05-01-pop.png`. Later `public/assets/story/cs-05-01-pop.jpg`.

**Motif.** A cone coming apart, and a grey wall with no door. Waking, and the wall.

**Shot.** A dalmatian, white with black spots, collar plain, a cone `#e8e4ff` splitting off his head. His eyes are clear. Behind him, soft, a grey dust wall with no opening and no mark, the color of the gated dust walls. Jungle or canyon, not a portrait of a place that must be one level. No Akita. Empty ground in front.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The dalmatian’s face stays in the center. No words in the picture.

Scene: a dalmatian, white with black spots, plain collar, stands as a clear plastic cone #e8e4ff splits off his head in blank shards. His eyes are open and calm. Behind him a flat grey wall, no door, no sign, no writing, like packed dust. Soft jungle green #5a7a3a. No other dog. No cream Akita. The near ground is empty. Motif: the cone was keeping a memory down, and the wall was always there.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the dalmatian as a robot. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cone or the wall.

**Continuity.** The wall is not a level. The door that answers it is CS-25, and it is not this wall. This dalmatian does not lead again.

---

## CS-06 — She Waits

**Act 1. Should. Extends EX-07.**

**Player in frame: no.**

**Lead: Lumi.** She does not speak in the game. She does not speak in the picture.

**Story beat.** A light that fades unless you refill it, and that waits when it goes out. Plan: Glowworm Grotto, `LEVEL_INTRO.cave`. Nobu’s “Hi, Lumi” stays a caption. He is not drawn.

**Where it is implemented.** New plate, once, before `ui.say(LEVEL_INTRO.cave)` in `Session` start (`src/game/session.js`, the `LEVEL_INTRO` block). The cave theme is `THEMES.cave` in `src/world/stage.js`: fog `#05040a`, near 7, far 34. Lumi is `src/entities/glowworm.js`. Skipped on trial and remix, like the talk. Before: the warp or the map pin. After: the talk box, then the dark cave. The 3D player still spawns. The plate does not show him.

**Image spec.** One still. Master `art/cutscenes/cs-06-01-lumi.png`. Later `public/assets/story/cs-06-01-lumi.jpg`.

**Motif.** Knowledge that fades, and a friend who waits at the next nest.

**Shot.** Almost black, `#05040a`. A small pale worm, stem `#d8f0e8`, glow `#8affc8`, sitting on a mushroom nest. The glow is a soft ball, not a symbol. Two more nests recede, dimmer, the same nest repeated. No dog. The near floor is dark stone.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color where the light hits, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. Lumi and the nearest nest stay in the center. No words in the picture.

Scene: a cave, nearly black #05040a, a little purple hemi #3a3a66. A small pale glowworm, stem #d8f0e8, with a soft round glow #8affc8, sits on a mushroom and waits. Two more of the same mushroom recede into the dark, dimmer, like the same nest repeating. No dog, no person, no mask. The near stone is empty. Motif: a light that will wait.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the glowworm as a robot or give her a metal body. No creator, no maker, no author, no god, no face in the dark. The Voice has no mouth and no face. No writing on the mushrooms.

**Continuity.** She does not appear again. The glow color `#8affc8` is also the shard in CS-04, a rhyme, not the same object.

---

## CS-07 — The Name’s Sproto

**Act 1. Should. Replaces EX-04’s mask panels.**

**Player in frame: no.**

**Lead: the Sproto Mask.** A consciousness. Not a machine. Not on a dog.

**Story beat.** He introduces himself as Sproto and offers backup if the blue spheres are smashed. Plan: `INTRO` mask lines; `games/nobu.md` §5.1. He is High Sproto in the recommended reading of the plan. The picture does not label him and does not put him on Nobu’s face. The shipped asset is red, not blue. Blue is the sphere.

**Where it is implemented.** Same `INTRO` comic. This painting is the `img` for the three captions that today share `story_intro_4` (the saviour-dog narration, the mask’s hello, and Nobu’s “This way.”). Nobu’s line remains a caption. He is not in the painting. Before: CS-02. After: `toMap(1)`. Once, with the intro.

**Image spec.** One still. Master `art/cutscenes/cs-07-01-mask.png`. Later `public/assets/story/cs-07-01-mask.jpg`.

**Motif.** A mind arrives, floating, with no body to borrow. A blue sphere under him, cracked, blank.

**Shot.** Jungle sky `#a8dcff`, palms soft. The mask floats, red about `#d00010`, yellow eyes, black pupils, spiky hair, pointed ears, a wide grin, no neck. Under him, one cracked blue sphere `#2a8cff`, no mark. No dog. No bandana. The foreground is leaves.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The mask stays in the center. No words in the picture.

Scene: bright jungle sky #a8dcff, soft palms. A floating mask with no body and no neck, red face about #d00010, yellow eyes, black pupils, spiky red hair, pointed ears, a wide grin. He is a person-face, not metal, not a helmet, not a robot. Below him a single cracked glossy blue sphere #2a8cff with no mark and no letter. No dog anywhere, no bandana, no sneakers. The near leaves are empty. Motif: a mind shows up with nothing to wear.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the mask as a robot, a visor, or a machine. Do not put the mask on a face or a dog. No creator, no maker, no author, no god, no face in the sky besides this mask. The Voice has no mouth and no second mask. No writing on the sphere.

**Continuity.** He does not lead another still. If a later batch needs a face to attach, use this sheet only for a correction of this picture, not for a new scene.
