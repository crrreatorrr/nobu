# Act 4 — Breakthrough

A local door, not the real world, and not a name. The pack can look up without the guide in the painting. Prompts are self-contained. Paste one prompt, get one 1600×893 picture.

No still in this file shows Nobu. No still shows a creator, a press operator, or Sprotel.

---

## CS-23 — Casts

**Act 4. Should. New.**

**Player in frame: no.**

**Lead: a row of empty cones.** The Printer and the Hatchery are not rooms on this island. This is the echo: a stamp, no operator, and one cone with nothing in it.

**Story beat.** The factory casts the same shape whether a dog is under it or not. A hollow echo is a cone that never had a mind. Plan: the overall brief’s Printer, Hatchery, and hollow echo, placed only where this game can hold them. No spoken line is required. Nobu’s factory line (“I chewed out of here once”) already played in the level intro and is not repeated as a reason to draw him.

**Where it is implemented.** No hook today. A later change would play one plate, once, on entering level 3 after `save.data.finished` is true, before `LEVEL_INTRO[3]`. Proposed flag `seenCasts`. The factory theme is `THEMES[3]`, fog `#2a1440`. Skip skips the plate and still starts the level. Not on remix or trial.

**Image spec.** One still. Master `art/cutscenes/cs-23-01-casts.png`. Later `public/assets/story/cs-23-01-casts.jpg`.

**Motif.** A row of identical casts. One of them is empty and slightly darker, a hollow with no dog. The stamp hangs over the belt with no hands on it.

**Shot.** The packaging line. A mechanical stamp, steel and purple, frozen above a belt. Under it, a row of blank cones `#e8e4ff`. Most have a hint of a dog’s ears inside, soft, any breed except a cream Akita. One cone in the row is empty, darker, no ears, no eyes. No operator. No face on the stamp. The near belt is bare.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The row of cones stays in the center. No words in the picture.

Scene: a purple factory belt, fog #2a1440. A heavy mechanical stamp of steel and purple plastic hangs above the belt with no hands, no operator, and no face. A row of identical clear cones #e8e4ff sits on the belt. Most show the soft ears of a shiba, a pug, a corgi, or a dalmatian inside, not a cream Akita. One cone in the row is empty and a little darker, with nothing inside it. The near belt is bare. Motif: copies, and one copy that never had anyone in it.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the dogs as robots. The stamp is a machine and has no operator and no face. No creator, no maker, no author, no god, no face in the sky, no figure standing at the machine. The Voice has no mouth and no face. No writing on the cones or the stamp.

**Continuity.** This is the only hollow-echo picture. CS-10’s stacks were full on purpose. They are not this empty one.

---

## CS-24 — The Gap

**Act 4. Should. New.**

**Player in frame: no.**

**Lead: the warm shards.** An incomplete set. The throne is empty. There is no Cone Master in the repo, so this is not a rematch portrait.

**Story beat.** He got away with the last piece. The shipped line is “He’s still out there. I can smell the last piece.” Plan: a sixth piece on a rematch that was never built. `THEMES.boss3` is the first fight’s room, already used. This still returns to that room with nobody on the throne. The picture does not number the shards. A viewer can see a gap. That is enough.

**Where it is implemented.** No cell flags exist. No second boss exists in `src/levels/registry.js`. A later change would play this once, after `QUEEN_ENDING` and before `toCredits`, story mode only. Proposed flag `seenGap`. If Ken never wants the plate, the queen ending still says the line. Skip skips the plate and still rolls credits.

**Image spec.** One still. Master `art/cutscenes/cs-24-01-gap.png`. Later `public/assets/story/cs-24-01-gap.jpg`.

**Motif.** Five warm shards `#8affc8` and a gap the size of another one. An empty disc where the Cone stood. No king, no count, no name.

**Shot.** Throne of Shame, fog `#2a0a30`, quiet. The wide base is bare. On the floor, a loose cluster of small warm shards, pale green-white, and an obvious empty space in the cluster. Cracked lavender plastic off to the side, no eyes left in it. No dog. No figure in the smog.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The shards and the gap stay in the center. No words in the picture.

Scene: an empty purple throne room, fog #2a0a30, pink light dimmed. A wide round pedestal with nobody on it. On the floor, a small cluster of warm pale-green shards #8affc8 with one obvious empty space in the cluster, as if a piece is missing. A few cracked scraps of lavender plastic #c8b4ff lie nearby, with no eyes and no face. No dog, no cone-king, no person in the shadows. Motif: almost a whole, and not a whole.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the sky, no figure on the throne. The Voice has no mouth and no face. No writing on the shards. Do not paint a count.

**Continuity.** CS-25 is the door these pieces are for, and the door is not in this room. The Cone does not get a third portrait.

---

## CS-25 — No Handle

**Act 4. Must. New.**

**Player in frame: no.**

**Lead: the heartbeat door.** An object. No Sprotel. He is not in this repo. No one beyond the seam.

**Story beat.** The cell, finished or not, was for a door at the bar: no handle, a slot like a heartbeat, a path that is not the last door. Plan: `games/nobu.md` §5.7. The live game has no door asset and no hub interior. This plate is the proposal for after the true ending, so the island’s last picture is a seam and not a creator. The true-ending lines stay on CS-27. This plate has no new spoken name.

**Where it is implemented.** No hook. A later change would play it once, after `SECRET_ENDING` finishes and before `toCredits`, when `secretSeen` is being set. Proposed flag `seenDoor`. It does not play after the queen ending alone, because the piece is still missing and CS-24 already said so. Skip skips the plate and still rolls credits. Music can stay `victory`. One comic, two panels, same player as the other comics.

**Image spec.** Two stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-25-01-door.png` | `public/assets/story/cs-25-01-door.jpg` |
| 2 | `art/cutscenes/cs-25-02-seam.png` | `public/assets/story/cs-25-02-seam.jpg` |

**Motif.** A slot shaped like a heartbeat, which means a soft rounded notch, not a drawing of an organ and not a letter. Light with nobody in it.

**Shot 1.** A plain heavy door in a dim wall, no handle, no keyhole, no sign. In the middle, a shallow rounded notch. A faint hum can be drawn only as a thin cream ripple `#fff6e3` in the air, the Voice’s shape with no mouth, and it does not form a person. The floor in front is empty.

**Shot 2.** The same door, open a finger’s width. Beyond it, empty pale light, no landscape, no figure, no face. The notch is dark against the light. Still no handle.

### Prompts

**CS-25 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The door stays in the center. No words in the picture.

Scene: a heavy plain door in a dim wall, no handle, no keyhole, no sign, no lock. A shallow rounded notch in the middle of the door, smooth, not a symbol and not a letter. A thin ripple of cream light #fff6e3 in the air, with no source, no mouth, and no body. The floor in front of the door is empty. Motif: a door that listens, and no one standing at it.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. No creator, no maker, no author, no god, no face in the sky, no bartender, no figure beside the door. The ripple has no mouth and no mask. No writing on the door. Do not draw a heart icon or an EKG line.

**CS-25 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading. Wide 1600×893. The open seam stays in the center. No words in the picture.

Scene: the same plain door, open a crack. Beyond the crack is empty pale light, no room, no landscape, no person, no face, no silhouette. The door still has no handle. The rounded notch is only a dark curve against the light. The floor in front is empty. Motif: a path, and nobody in it yet.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles. No player character, no cream Akita, no hand, no shadow, no silhouette, no reflection, no figure in the light. No creator, no maker, no god, no face. No writing. No heart icon.

**Continuity.** This is the last still. It does not show the other side’s world. Coop-Battle owns whatever is past the light, and this picture stops at the crack.

---

## CS-26 — The Speech

**Act 4. Must. Replaces EX-09.**

**Player in frame: no.**

**Lead: a corgi.** The false ending. The pack dances. He does not.

**Story beat.** Every cone on the island is popped, and it is not the real end. Plan: `ENDING`. The speech line stays: “No more cones. That’s the speech.” The dance narration has a proposed replacement in the audit so it matches a pack with no Akita. The leftover-smell line stays.

**Where it is implemented.** `playCutscene(ENDING)` from `updateComplete` in `src/game/game.js` when the cleared level is 3, then `toCredits`. Music `victory`. Today every caption uses `story_ending`, the jpg of Nobu dancing on the cones, also used as the credits sky and as the Chapter 2 alias. This beat gets its own file. Replays every time the Cone’s ending plays. Before: `BETWEEN[3]`. After: credits. The credits sentence is unchanged (EX-16). When this file exists, the credits sky for this path should use it too, so the background stops being him.

**Image spec.** One still. Master `art/cutscenes/cs-26-01-pack.png`. Later `public/assets/story/cs-26-01-pack.jpg`.

**Motif.** Joy that is real, and a horizon of smog that says it is not the exit. A corgi on the pile. No cream Akita. No tickets with marks. Confetti is blank color, not paper with type.

**Shot.** The beach at sunset, sky warm, sea. A tan-and-white corgi stands on a pile of popped blank cones, one paw up, happy, not fierce. Around him shibas, pugs, dalmatians, more corgis. No Akita, no blue bandana, no red sneakers. Far right, a smear of grey smog on an otherwise pretty sky. Confetti is plain rectangles of color with nothing on them.

### Prompt

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes, the same family as ending.jpg but without the cream Akita. Not a photograph, not anime, not pixel art. Wide 1600×893. The corgi stays in the center. No words in the picture.

Scene: a sunset beach, palms, a bright sea. A tan-and-white corgi stands on a pile of popped blank orange and white cones, one paw raised, joyful. Shibas, pugs, dalmatians, and other corgis dance around the pile. There is no cream Akita, no blue bandana, and no red sneakers anywhere, including in the crowd. Confetti is plain colored scraps with no marks. A smear of grey smog sits low on the right horizon. Motif: the party is real, and the sky is not finished.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the dogs as robots. No creator, no maker, no author, no god, no face in the sky. The Voice has no mouth and no face. No writing on the cones or the confetti.

**Continuity.** CS-13 turns this sky grey. CS-27 is a different breed, at the kennel, under stars.

---

## CS-27 — To the Moon

**Act 4. Must. Replaces the true-ending picture in EX-10.**

**Player in frame: no.**

**Lead: a shiba.** The pack looks up. The moon is the same blank disc as CS-19.

**Story beat.** At 80 percent Good Boy, after the Queen, the kennel gathers and the pack goes up. Plan: `SECRET_ENDING`. Nobu’s “Zoomies. All of us. To the moon.” stays the caption. The leap line has a proposed replacement so the narration matches a pack with no Akita. The mask’s blessing stays.

**Where it is implemented.** `Game._trySecretEnding` (`src/game/game.js`) plays `SECRET_ENDING` when `secretEndingUnlocked` is true (`src/game/progress.js`: `beaten['5']` and Good Boy at least 80) and `secretSeen` is false. It can start from the queen’s results or from a later `toMap`. On finish, `secretSeen` is set, then the callback (credits, or the map). Music `victory`. Today the img is `story_ending`. This beat gets two files. Once. CS-25 plays after this, before credits, if that plate is wired. Before: the results talk or the map. After: CS-25 if present, otherwise credits.

**Image spec.** Two stills.

| Panel | Master | Later jpg |
| --- | --- | --- |
| 1 | `art/cutscenes/cs-27-01-yard.png` | `public/assets/story/cs-27-01-yard.jpg` |
| 2 | `art/cutscenes/cs-27-02-moon.png` | `public/assets/story/cs-27-02-moon.jpg` |

**Motif.** A chosen pack, and a moon that is a direction, not a person. The guide is not in the frame. The caption can still be his voice.

**Shot 1.** The kennel yard at night, grass `#5a7a3a` gone dark, a low fence, stars. An orange shiba in the center looks up, mouth closed, calm. Pugs, corgis, and a dalmatian sit with him, all looking up. No cream Akita. The moon is a blank disc.

**Shot 2.** The same dogs, small, mid-leap toward that blank moon, seen from the side so no one’s back reads as a stand-in for the player. No blue bandana in the cluster. The moon has no face. Empty sky around it.

### Prompts

**CS-27 panel 1**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes. Not a photograph, not anime, not pixel art. Wide 1600×893. The shiba stays in the center. No words in the picture.

Scene: a kennel yard at night, a low wooden fence, dark grass, stars. An orange shiba sits in the center and looks up, mouth closed. A pug, a corgi, and a dalmatian sit with him, also looking up. A blank moon, a plain disc with no face, hangs above the fence. There is no cream Akita, no blue bandana, and no red sneakers. Motif: the pack, under a moon that is only a light.

NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict the dogs as robots. No creator, no maker, no author, no god, no face in the moon, no face in the sky. The Voice has no mouth and no face. No writing on collars or the fence.

**CS-27 panel 2**

Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels, thick black ink, flat cel shading. Wide 1600×893. The leaping pack stays in the lower center, the blank moon above. No words in the picture.

Scene: night sky. An orange shiba, a pug, a corgi, and a dalmatian are off the ground together, leaping toward a blank moon that has no face. Seen from the side, full bodies, no one’s back turned into a silhouette of a missing hero. No cream Akita, no blue bandana, no red sneakers. Empty sky around the moon. Motif: the pack goes up, and the moon is not a person waiting.

NEGATIVE: no text, no letters, no numbers, no captions, no logos, no watermark, no UI, no speech bubbles. No player character, no cream Akita, no blue bandana, no red sneakers, no hand, no shadow, no silhouette, no reflection. No creator, no face in the moon. No writing. Do not depict the dogs as robots.

**Continuity.** CS-25 is next, the door, with none of these dogs in it. The moon does not grow a face.
