# Act 2 — The lies

Shame was a product, loyalty was tuna, and the win was funded. Prompts are self-contained. Paste one prompt, get one 1600×893 picture.

Shared presentation is the same as Act 1. Comic plates use `Game.playCutscene`. Boss plates play once in story mode, inside `Session.startBoss`, before `UI.say`. The 3D arena camera still shows the player model. These paintings do not.

No still in this file shows Nobu.

---

## CS-08 — Paid in Tuna

**Act 2. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the Big Cat.** Before the fight. Pair with CS-09.

**Story beat.** A hunter on a payroll. The Cone pays in tuna. Plan: `games/nobu.md` §5.4 cat. Live: `BOSS_TALK.cat.intro`.

**Where it is implemented.** New plate, once, in `Session.startBoss` (`src/game/session.js`) when `bossKey === 'cat'`, after `bossRoar` and `boss.intro()`, before `ui.say(BOSS_TALK.cat.intro)`. Arena theme `boss2`, Moonlit Litterbox, `THEMES.boss2` fog `#3a2a6a`. Remix skips the talk and the plate. Before: the canyon gate. After: the talk box, then the fight.

**Image spec.** One still. Master `art/cutscenes/cs-08-01-tuna.png`. Later `public/assets/story/cs-08-01-tuna.jpg`.

**Motif.** Pride, and a stack of blank cans. The lie is that the job was a calling.

**Shot.** Night canyon, fog `#3a2a6a`, moonish sun `#d8d8ff`. The Big Cat, orange tabby, cream belly, yellow eyes, purple collar, gold bell, huge, crouched. Beside him a stack of plain tuna cans with no labels and no fish drawn on them. A red dot of light on the empty stone in front, the toy, not a laser from anyone we see. No dog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The cat’s face stays in the center. No words in the picture.

Scene: a moonlit canyon night, fog #3a2a6a, pale light #d8d8ff. A huge orange tabby cat, cream belly, yellow eyes, purple collar, small gold bell, crouched and proud. A stack of plain metal cans with no labels, no fish, and no letters sits by his paw. A single red dot of light rests on the empty stone in the foreground. No dog, no person, no cone close-up. Motif: a hunter who was hired.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the cat as a robot. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cans or the collar.

**Continuity.** CS-09 is the same cat, dizzy. The red dot does not return.

---

## CS-09 — One Last Hairball

**Act 2. Must. Replaces EX-06 for level 2.**

**Player in frame: no.**

**Lead: the Big Cat.** After the same fight.

**Story beat.** The payroll ends in a hairball. Something warm and sticky was inside it. Plan: `RESCUE[2]`. The live lines do not name a shard. The picture holds it. The mask’s “That’s a W” stays a caption, and the picture has no letter W.

**Where it is implemented.** `playCutscene(RESCUE[2])` from `Game.levelCleared`. Today `story_rescue_2`. Replays on every level-2 clear. Before: the victory camera. After: results, then `BETWEEN[2]`.

**Image spec.** One still. Master `art/cutscenes/cs-09-01-hairball.png`. Later `public/assets/story/cs-09-01-hairball.jpg`.

**Motif.** A bought hunter, humbled. A second warm shard, sticky, unlabeled.

**Shot.** The same night litter. The cat sits dizzy, eyes spiraled, bell crooked. A hairball in front of him has split, and a small warm shard `#8affc8` glints in it, no setting, no mark. Blank cans knocked over. No dog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The dizzy cat and the shard stay in the center. No words in the picture.

Scene: moonlit canyon, fog #3a2a6a. The same huge orange tabby, purple collar, gold bell askew, sits dizzy with spiral eyes, humbled, not hurt into gore. A hairball in front of him has split open around one small warm shard #8affc8 with no mark. Plain unlabeled cans lie on their sides. No dog. The near stone is empty. Motif: the job was tuna, and the tuna hid a piece.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the cat as a robot. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cans or the shard.

**Continuity.** This cat does not lead again. The shard joins the set that CS-24 shows incomplete.

---

## CS-10 — I Am the Cone

**Act 2. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the Evil Cone.** Before the fight. Pair with CS-12. CS-11 is the Voice, not a third cone portrait.

**Story beat.** He says shame is inevitable. The room he says it in is already named Throne of Shame, and it is this fight’s arena, not a later stage. Plan: `BOSS_TALK.cone.intro`; `games/nobu.md` §5.4. `THEMES.boss3.name` is `'Throne of Shame'` in `src/world/stage.js`. Level 3’s `bossTheme` is `boss3`.

**Where it is implemented.** New plate, once, in `startBoss` when `bossKey === 'cone'`, before the intro talk. Fog `#2a0a30`, hemi sky `#ffa0d0`. Before: the factory gate. After: the talk, the FIGHT banner, then CS-11’s ripple a moment into the fight. The plate is before the fight. The ripple is during it.

**Image spec.** One still. Master `art/cutscenes/cs-10-01-throne.png`. Later `public/assets/story/cs-10-01-throne.jpg`.

**Motif.** A plastic king, and a claim that every dog wears him. The foreground has no dog to prove it.

**Shot.** A giant lavender cone `#c8b4ff`, red eyes `#ff2030`, thin metal arms, wide disc base, purple cape-shadow `#5a1f9a`. He points at empty floor. Behind him, stacks of blank cones in orange and blue, repeating. A few broccoli troopers small, holding cones, not the subject. Factory magenta light. No Akita.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes, the same family as intro_1.jpg. Not a photograph, not anime, not pixel art. Wide 1600×893. The cone’s face stays in the center. No words in the picture.

Scene: a purple throne room that is also a factory, fog #2a0a30, pink light #ffa0d0. A giant plastic cone, lavender #c8b4ff, red eyes #ff2030, thin metal arms, a wide round base, looms and points at empty floor. Stacks of identical blank cones repeat behind him. Two small broccoli-headed people in blue overalls hold cones and are not the subject. No dog. Motif: he believes the cone is destiny.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the broccoli-headed people as robots. The giant cone is a machine and may be plastic and metal. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face in this picture. No writing on the cones.

**Continuity.** CS-11 uses this room with the cone small. CS-12 cracks him. CS-24 returns to the room empty.

---

## CS-11 — You Shouldn’t

**Act 2. Must. Extends EX-12.**

**Player in frame: no.**

**Lead: the Voice.** A ripple, or a speaker grille with no mouth. The Cone is in the room and is not the lead.

**Story beat.** Once, in the first Cone fight, an unnamed alarm says the waking should stop. Nobu answers. The answer is a caption. Plan: the Voice, one line, “You shouldn’t be awake.” Live: `VOICE_STING` and `SPEAKERS.voice` (empty name, null portrait).

**Where it is implemented.** New plate, once, just before the banner in `Session._voiceSting` (`src/game/session.js`). The function already returns immediately unless `bossKey === 'cone'` and the mode is story, and it sets `save.data.heardVoice` so it cannot repeat. The banner is 2.4 seconds and does not pause the fight. The plate is a proposed short pause in front of that banner: one panel, skippable, then the banner, then the fight continues. Not on remix, rush, or trial.

**Image spec.** One still. Master `art/cutscenes/cs-11-01-ripple.png`. Later `public/assets/story/cs-11-01-ripple.jpg`.

**Motif.** An alarm with no face. Cream light `#fff6e3` thinning to nothing. No eyes recolored. No mask.

**Shot.** The throne room, wider. The Cone is small, mid-ground, mouth open but not the subject. In the foreground air, a round speaker grille with no mouth and no dust cap logo, and a ripple of cream light that has no source and no edge you could call a person. The floor in front of the grille is empty.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The speaker grille and the ripple stay in the center. No words in the picture.

Scene: a purple factory throne room, fog #2a0a30. In the foreground, a round metal speaker grille with no mouth, no face, no dust-cap mark, and a soft ripple of cream light #fff6e3 that fades to nothing and has no body. Farther back and smaller, a lavender cone-machine with red eyes stands with its mouth open and is not the subject. No dog. The near floor is empty. Motif: an alarm, and nobody there to be the alarm.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not give the ripple a mouth, eyes, a mask, or a body. Do not recolor anyone’s eyes. The cone-machine may look mechanical. No creator, no maker, no author, no god, no face in the sky, no figure outside the world. No writing anywhere.

**Continuity.** The Voice does not get a second picture. The Cone’s own face returns only in CS-12.

---

## CS-12 — Lampshade

**Act 2. Must. Replaces EX-06 for level 3.**

**Player in frame: no.**

**Lead: the Evil Cone.** After the same fight. Pair with CS-10.

**Story beat.** He cracks, mourns the plastic, and leaves into the smog. Every other cone on the island pops. A broken tip stays on the floor. Plan: `RESCUE[3]`. The live lines already include the tip and the smell of him leaving. Cone’s Tip as a relic is CS-21, the object alone. This still is him leaving.

**Where it is implemented.** `playCutscene(RESCUE[3])` from `levelCleared`, music `victory`. Today five captions share `story_rescue_3`, which the queen rescue also uses. The later change gives this beat its own two files. Replays every Cone clear. Before: death talk (“maybe we can just share the cone”) and the victory camera. After: results, `BETWEEN[3]`, then CS-26, the false ending.

**Image spec.** Two stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-12-01-crack.png` | `public/assets/story/cs-12-01-crack.jpg` |
| 2 | `art/cutscenes/cs-12-02-pops.png` | `public/assets/story/cs-12-02-pops.jpg` |

**Motif.** Inevitability, cracked. A network can pop. He still gets away with the larger piece, off the edge of the frame, not as a second portrait.

**Shot 1.** The Cone, split, lavender plastic failing, red eyes wide and pathetic. A broken clear tip on the floor, sharp, blank. He leans toward a bank of grey smog at the right edge. No dog.

**Shot 2.** Wide island, dusk. Dozens of cones pop off shibas, pugs, corgis, dalmatians on the beaches, all at once, the same pop repeated. No cream Akita. No cone-king in the foreground. Smog on the horizon where he went.

### Prompts

**CS-12 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The cracked cone stays in the center. No words in the picture.

Scene: the purple throne room, fog #2a0a30. A giant lavender plastic cone #c8b4ff with red eyes and thin metal arms is cracked down one side, pathetic, not gory. A broken clear plastic tip lies on the floor, blank, sharp. Grey smog crowds the right edge, and he leans toward it. No dog. Motif: the king of shame, coming apart, and not finished.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. The cone is a machine and may be plastic and metal. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the plastic.

**CS-12 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading, saturated island color, sky #a8dcff. Wide 1600×893. The popping cones stay in the center. No words in the picture.

Scene: a wide dog island at dusk, beaches and palms. Many cones #e8e4ff pop off a shiba, a pug, a corgi, and a dalmatian at the same moment, the same pop repeated down the beach. No cream Akita, no blue bandana, no red sneakers. Grey smog sits on the far horizon and no figure walks into it. Motif: the network can pop, and someone still left.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles. No player character, no cream Akita, no blue bandana, no red sneakers, no hand, no shadow, no silhouette, no reflection. Do not depict the dogs as robots. No creator, no face in the sky. No writing.

**Continuity.** CS-21 is the tip, alone, after this. CS-13 is the smog coming back. CS-26 is the party that thinks this was the end.

---

## CS-13 — Grey Again

**Act 2. Must. Replaces EX-05.**

**Player in frame: no.**

**Lead: the Owner’s House.** A machine fills the doorway and is not a face. Roomba Titan’s portrait is CS-16, so this disc stays a silhouette.

**Story beat.** The island naps, then the sky goes grey. Something enormous vacuums every popped cone. Nobody is home. Plan: `CHAPTER2`. The lines stay, including Nobu’s line about the smell. He is not drawn.

**Where it is implemented.** `Game.toMap` (`src/game/game.js`) plays `CHAPTER2` when level 4 is shipped, `save.data.finished` is true, `seenCh2` is false, and the player is not returning from a remix. On finish, `seenCh2` is set and `toMap(4)` opens Laundry Day. Today `story_ch2_1` aliases `story_ending` and `story_ch2_2` aliases `story_rescue_3` (`src/art/placeholders.js`), both paintings of Nobu. This beat gets its own two files. Once. Music `cutscene`.

**Image spec.** Two stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-13-01-grey.png` | `public/assets/story/cs-13-01-grey.jpg` |
| 2 | `art/cutscenes/cs-13-02-house.png` | `public/assets/story/cs-13-02-house.jpg` |

**Motif.** A win that was funded. A house with no one in it. Freedom bagged for reuse.

**Shot 1.** The island from above the palms, the same beach as CS-12 panel 2, now under a grey-green sky `#8fa89a`. Popped cones lie in the sand. No dogs in the foreground. The light is the lie: yesterday’s sun, today’s smog.

**Shot 2.** A giant suburban house on a hill, warm fog `#f0d6ae`, windows lit, no person in any window. The front door is a dark rectangle. Inside it, a charcoal disc `#3a3d44` and a cyan ring `#40e0ff`, seen as a shape, not a character portrait. Popped cones stream toward the door. The porch is empty.

### Prompts

**CS-13 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color going grey, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The grey sky and the popped cones stay in the center. No words in the picture.

Scene: the dog island’s beach, palms, but the sky is smog grey-green #8fa89a instead of blue. Blank popped cones lie in the sand in a repeated scatter. No dogs in the foreground. No person. Motif: the celebration’s weather was temporary.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cones.

**CS-13 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading. Wide 1600×893. The doorway stays in the center. No words in the picture.

Scene: a huge house on a green hill, warm fog #f0d6ae, sun #ffe0b0, lit windows with no one standing in them. The front door is open and dark. Inside it, only a charcoal disc #3a3d44 and a thin cyan ring #40e0ff, a machine seen as a shape, not a face. Blank popped cones are being pulled across the porch toward the door. The porch has no person and no dog. Motif: a home with nobody home, collecting the mess of a victory.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles. No player character, no cream Akita, no dog, no hand, no shadow, no silhouette, no reflection. No person in the windows. No creator, no face in the sky. The machine in the door has no mouth. No writing on the house or the cones.

**Continuity.** The disc becomes Roomba Titan in CS-16. The house’s inside is Laundry Day, and CS-22 is the smaller vacuum, a different machine.

---

## CS-14 — Her Bag

**Act 2. Must. Extends EX-08.**

**Player in frame: no.**

**Lead: the Pump Queen.** Before the fight. Pair with CS-15, which sits in Act 3 because the fall is the piece and the entrance is the lie.

**Story beat.** She funded the Cone. Every cone was her position. “Good boy” was a sales pitch, and the picture does not paint those words. Plan: `BOSS_TALK.queen.intro`. The arena is The Candle Chart, `THEMES.boss5`, fog `#1a0828`.

**Where it is implemented.** New plate, once, in `startBoss` when `bossKey === 'queen'`, before `ui.say(BOSS_TALK.queen.intro)`. Her mesh is a pill-bot scaled and tinted `#d23cff` until a unique model exists (`model_pump_queen` in `src/art/placeholders.js`). Draw the magenta capsule and the crown, not a dog in a dress. Before: the pipeline gate. After: the talk, then the fight.

**Image spec.** One still. Master `art/cutscenes/cs-14-01-queen.png`. Later `public/assets/story/cs-14-01-queen.jpg`.

**Motif.** Number-go-up as a place. Green columns, blank. A crown. No ticker.

**Shot.** A dark market floor, fog `#1a0828`, pink and mint light. The Queen, a large magenta capsule body `#d23cff`, gold crown `#ffcf4a`, theatrical, one arm raised. Around her, thick green candle columns `#4aff8a` with no wicks drawn as letters and no numbers on them. Dark boards behind her, completely blank. The floor in front is empty. No dog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The queen and the crown stay in the center. No words in the picture.

Scene: a dark trading floor that is a cave of pipes, fog #1a0828, mint light #8affc8 and pink #ffa0d0. A large queen whose body is a magenta capsule #d23cff, with a gold crown #ffcf4a, stands among thick blank green columns #4aff8a. The columns have no numbers and no labels. Dark boards behind her are empty rectangles. She looks down at an empty floor. No dog, no chart markings, no coins with faces. Motif: the person who inflated the shame, in a room that only goes up.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict her as a dog or as a robot with a visor. Her body may be a magenta capsule because that is the machine she is. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the crown, the columns, or the boards.

**Continuity.** CS-15 is the same crown, on the floor. The green columns go dark there.
