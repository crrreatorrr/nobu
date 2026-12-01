# NOBU style guide

Measured from the repo on 1 Dec 2026, `main` at `b041f7c`. Every ChatGPT prompt in `cutscenes/` pastes the style anchor from the bottom of this file, then the scene, then the negative block, so a new chat still matches the game.

The look to match is the **shipped story stills**, in the same cartoon family as the 3D cast. Those stills are bold illustrated panels: thick black contours, flat cel color, big faces, saturated island light. They already sit in the comic frame as 1600×893 jpgs with `background-size: cover`.

## Frame

| Fact | Value | Source |
| --- | --- | --- |
| Canvas | The browser window. No fixed pixel buffer | `index.html` canvas `#game`; `src/ui/style.css` `#game { inset: 0; width: 100%; height: 100% }` |
| Renderer | `THREE.WebGLRenderer`, `antialias: false`, `alpha: false`, sRGB output, PCF soft shadows | `Game` constructor, `src/game/game.js` |
| Pixel scale | Optional. `save.data.pixelated` defaults false. On, the pixel ratio is `min(1, 900 / width)` and the canvas is `image-rendering: pixelated`. Off, the ratio caps at 1.5 | `Game.resize`, `src/core/save.js` |
| Toon steps | Three bands, nearest-filter gradient, values 90 / 180 / 255 | `toonGradient()` in `src/player/nobuPrims.js` |
| Story panel size | 1600 × 893 | every jpg in `public/assets/story/` |
| Comic frame | `inset: 4vh 6vw 26vh 6vw`, 8px ink border, cream outer line, cover, a slight frame tilt that is CSS, not part of the painting | `.cut-panel` in `src/ui/style.css` |
| Caption | Under the picture, not on it. Cream `#fff6e3` card, ink `#1a0a24` text, speaker in `#5a2399` | `.cut-caption` |
| Type in the UI (never inside the picture) | Luckiest Guy for display, Baloo 2 for body | `index.html` font link; `--font-display` and `--font-body` |
| Talk box portrait | 140 × 140, left of the line | `#textbox .tb-portrait` |
| Sky backdrops | 2048 wide panoramas on a cylinder, fog off on the sky mesh | `public/assets/backgrounds/`; `Stage` in `src/world/stage.js` |

Generate masters at **1600×893**. Drop PNGs in `art/cutscenes/` first. That folder is only an inbox. File finished jpgs later at `public/assets/story/<file>.jpg`, which is what `Assets.url()` loads once the id is in `public/assets/manifest.json` and in `LAZY` (`src/art/assetTiers.js`). Existing story ids are lazy on purpose: they are DOM pictures, not textures, except `story_ending`, which the credits also use as a sky.

**Safe area.** The line is not painted on the picture. It types under the art. On a 16:9 window the panel is wider than 1600×893, and `background-size: cover` crops the top and bottom. On a taller window it crops the sides. Keep faces, paws, and the one important prop inside the center 70 percent. Do not put a title, a name, or a letter anywhere in the picture. The speaker name already sits in `.cut-caption .speaker`.

## Palette pulled from code

UI (`src/ui/style.css` `:root`, and the hub feedback colors in `src/hub/feedback.js`):

| Hex | Role |
| --- | --- |
| `#ffc21a` | Gold. Titles, HUD, bones’ family |
| `#ff8a00` | Orange |
| `#3b1666` | Purple |
| `#5a2399` | Speaker name, second purple |
| `#1a0a24` | Ink. Panel border, caption text |
| `#fff6e3` | Cream. Caption card |
| `#e8322f` | Red |
| `#4cd964` | Green |
| `#000000` | Page behind the canvas |
| `#12051f` | Clear color when a state draws nothing (`Game` render path) |

Stage fog, sky light, and sun (`THEMES` in `src/world/stage.js`):

| Place | Fog | Sky light | Ground light | Sun |
| --- | --- | --- | --- | --- |
| Bark Jungle | `#a8dcff` | `#d8f0ff` | `#5a7a3a` | `#fff1d0` |
| Clifftop Nest | `#c98a8a` | `#ffd0b0` | `#4a3a5a` | `#ffc090` |
| Scratchpost Canyon | `#f5b98a` | `#ffe0c0` | `#8a4a2a` | `#ffd8a0` |
| Moonlit Litterbox | `#3a2a6a` | `#a0a0ff` | `#3a2040` | `#d8d8ff` |
| Cone Factory | `#2a1440` | `#c8a0ff` | `#2a1030` | `#ffe0f0` |
| Throne of Shame | `#2a0a30` | `#ffa0d0` | `#200820` | `#ffd0e0` |
| Laundry / the House | `#f0d6ae` | `#fff0d8` | `#8a5a32` | `#ffe0b0` |
| Titan Living Room | `#d8b890` | `#fff0d8` | `#8a5a32` | `#ffe0b0` |
| Glowworm Grotto | `#05040a` | `#3a3a66` | `#0a0812` | `#8a8acc` (very dim) |
| Smog Rapids | `#8fa89a` | `#d0e4d8` | `#4a5a3a` | `#f0e8c8` |
| Pump & Dump Pipeline | `#160a24` | `#8affc8` | `#2a0830` | `#ffd0f0` |
| The Candle Chart | `#1a0828` | `#ffa0d0` | `#062014` | `#c8ffd8` |

Smog Remix lerps any of those fogs 60 percent toward `#62516c` (`Stage` constructor). The stills use the daytime theme, not the remix, unless a prompt says otherwise.

Other paints used by name in the prompts:

| Hex | What it is | Where |
| --- | --- | --- |
| `#f7efe0` | Nobu’s fur, primitive and the cream of the paintings | `nobuPrims.js` `C.fur` |
| `#fffaf2` | Belly | `C.belly` |
| `#e02c28` | Sneakers | `C.shoe` |
| `#ffc52c` | Coin, bird beak | `C.coin`; Mecha Bird `yellow` |
| `#d00010` | Sproto Mask face, sampled from `sproto_mask.webp` | `public/assets/ui/sproto_mask.webp` |
| `#2a8cff` | Blue sphere | `breakables.js` sphere material |
| `#e8e4ff` | Dog cone, translucent | `dogs.js` `coneMat` |
| `#4fbf3a` / `#2f7d26` / `#a6d672` | Broccoli leaf, shade, stalk | `enemies.js` |
| `#c8b4ff` / `#5a1f9a` / `#ff2030` | Evil Cone plastic, purple, eyes | `evilCone.js` |
| `#6a3fb0` / `#c8ccd8` / `#d8dde8` / `#7af0ff` | Bird purple, silver, steel, jet rim | `mechaBird.js` |
| `#3a3d44` / `#64666d` / `#e62c3a` / `#40e0ff` / `#8b8990` / `#e1b751` | Titan body, lid, button, ring, bag, brushes | `roombaTitan.js` |
| `#d23cff` / `#ffcf4a` / `#4aff8a` | Queen body, crown, candles | `pumpQueen.js` |
| `#8affc8` / `#d8f0e8` | Lumi’s glow and stem | `glowworm.js` |
| `#ff5a5a` `#5ab0ff` `#5aff8a` `#bd8aff` `#ffe95a` | Red, blue, green, purple, yellow bones | `BONE_COLORS` in `secrets.js` |
| `#fff6e3` | The Voice, as light with no body | caption cream, used here as the ripple |

The Big Cat’s illustrated card (`public/assets/characters/big_cat.webp`) is an orange tabby with a cream belly, yellow eyes, a purple collar, and a gold bell. A dark primitive in `bigCat.js` uses `#2a1208`. Prompts follow the card.

## Line, light, mood

- Outlines are black and heavy on characters, thinner in the background. The shipped panels are illustrations, not screenshots of the toon shader. Stay in that illustration.
- Shading is two or three steps per material, the way the 3-step gradient reads. No soft studio beauty light.
- Light is local and practical: jungle sun, factory magenta practicals, a cyan ring on the titan, Lumi’s green-white glow, a candle that is a green column.
- The world is a bright dog-park island that is also a machine. Plastic, laundry, smog, and a market made of platforms. It should not look like a circuit board worn as skin, and it should not look like a realistic animal photo.
- Loop motif: the same cone, the same whirlpool, the same row of broccoli. Show the repetition. Do not label it.
- A seam, when a prompt asks for one, is a shifted board, a hinge under fur, or a slot in a door. It is not a HUD scanline and it contains no glyphs.
- Glitch, if it appears at all, is one repeated shape. No letters hiding in the noise.

## What may look mechanical

These are machines, and a prompt may draw them as machines:

- **Nobu**, only in CS-01. A cream Akita, about 1.5 m in the primitive rig (feet at the origin, faces +Z). Blue bandana, as in the story panels, `concept_keyart.jpg`, and the GLB after pull request 85. Red sneakers, white soles, a small gold coin on the chest. Under the chest fur, one soft hinge. He is not a robot skeleton, not a visor, not a sproto. The primitive orange bandana `#ff7418` is the fallback mesh only. Do not use it.
- **The Evil Cone.** A giant plastic cone with a face, red eyes, and thin metal arms. Lavender plastic, purple shadow. He is a machine. He is not a person in a hat.
- **Mecha Bird.** A purple and silver delivery bird, gold beak, red eye, jet wings, a cargo cage of blank cones. A machine.
- **Roomba Titan.** A charcoal disc the size of a room, red button, cyan ring, grey dust bag, brass brushes. A machine. The portrait is a tinted vacuum (`portrait_titan` aliases `vacuum` at `#3a3d44`). Draw the disc, not a face with a mouth.
- **Vacuum Bot, Pill Bot, Cone Drone.** Small house and factory machines. Steel, a colored band, no cute animal face pretending to be a mind. Pill Bot is a capsule. The Queen’s placeholder mesh is a pill bot scaled up and tinted `#d23cff`, so her body reads as a magenta capsule with a crown, not as a second animal.
- **Pump Queen.** Magenta capsule body, gold crown, green candle columns. A funder, theatrical, not a dog.
- **The Big Cat** is an animal, hired. Not a machine.
- **Broccoli Heads, Cone Troopers, Spiky Broccoli** are people with green floret heads and blue overalls, as in `intro_1.jpg`. Not machines. A Cone Trooper holds a blank cone. Spiky Broccoli has thorns and no overalls slogan.
- **The Sproto Mask** is a consciousness. Red face, yellow eyes, black pupils, spiky hair, pointed ears, a wide grin. He floats. He is not worn on a dog in these stills, including CS-01. He is not blue. The blue sphere is a separate prop, `#2a8cff`.
- **Lumi** is a small pale glowworm. She does not speak. Her light is `#8affc8`.
- **The other dogs** are animals: shiba, corgi, pug, dalmatian. About 1.25 m. Cones are translucent `#e8e4ff`. None of them is a cream Akita in a blue bandana. That combination is Nobu, and he is only in CS-01.
- **The Voice** has no body. Ripple or a speaker grille. No mouth, no eyes, no mask.

No creator, no Egregore, no “person who built the island,” no face in the white of the last door. The door’s far side is empty light.

## Who may be in the picture

**CS-01 only.** It plays before Bark Jungle, on a new game, inside the intro cutscene. Nobu may be in those three panels. Use his sheet below, and only for that batch. The negative line on those prompts is “no player other than the cream Akita Nobu.”

**Every other still.** Enemies, the mask, Lumi, the other dogs, machines, and objects. The camera can sit where he would stand: empty floor, an enemy looking toward the lens. Do not draw him, a stand-in, a silhouette, a hand, a shadow, an over-the-shoulder view, or a reflection.

A beat that was his dance, his leap, or his victory pose is redrawn as the pack, the popped cones, or the object he would have been holding. The caption can still say his name. The painting does not.

## Character sheets

Generate these **before** the scene batch that needs them. One chat per character. Then attach that sheet to later chats in the same batch. Plain dark backdrop `#1a0a24`. Same cartoon style. No floor text, no names, no turnaround labels, no arrows, no numbers.

Turnaround ask: three views on one 1600×893 sheet (front three-quarter, side, back three-quarter) plus three small heads (calm, shouting, hurt). For the Voice, do not make a sheet.

### Nobu — CS-01 only

Do not attach this sheet to any later batch.

Cream Akita, fur `#f7efe0`, belly `#fffaf2`, black nose, pink inner ear `#f2a0ae`, blue bandana, red sneakers `#e02c28` with white soles, small gold coin `#ffc52c` on the chest. One hinge visible at the chest, under the fur, the size of a coin. Expressive cartoon face, the face in `concept_keyart.jpg` and `intro_3.jpg`. Not a robot. Not a visor. Not a second dog beside him.

### Sproto Mask — CS-07 only

Red face about `#d00010`, yellow eyes, black pupils, spiky red hair, pointed ears, wide grin, no neck, no body. A floating mask. Not blue. Not metal. Not on a dog.

### Everyone else

Use the paints in the palette table. One sheet each for: a Broccoli Head in blue overalls, Mecha Bird, the Big Cat, the Evil Cone, Roomba Titan, the Pump Queen, Lumi, one dalmatian, one corgi, one shiba, one pug. Do not put Nobu on those sheets. Do not put a white Akita on the dog sheets.

## Style anchor

Paste this, then the scene, then the negative block from the still. Do not shorten it away.

> Cartoon cutscene still for NOBU: Saviour Dog. Match the shipped story panels in public/assets/story, 1600 by 893, thick black ink outlines, flat cel shading, big readable faces, saturated color, chunky shapes, the same family as intro_1.jpg and concept_keyart.jpg. Not a photograph, not anime, not pixel art, not an unprocessed 3D screenshot. The live game is a Three.js platformer with antialias off and a 3-step toon gradient; these stills stay illustrations in that cartoon family. Wide 1600×893. Keep faces and the one important prop in the center, because the comic panel cover-crops the edges. No words anywhere in the picture. Words are added later, under the panel.

## Negative block

Every prompt ends with this, except CS-01, which swaps the player line for the exception named in that still.

> NEGATIVE: no text, no letters, no numbers, no captions, no subtitles, no speech bubbles, no logos, no watermark, no signature, no UI, no health bars, no dialogue boxes, no maps with writing, no signs with writing, no tickets with marks, no charts with numerals. No player character, no white or cream Akita, no dog in a blue bandana and red sneakers, no hero, no hand, no shadow, no silhouette, no reflection, and no over-the-shoulder view of the player. Do not depict sprotos, dogs, cats, or broccoli-headed people as robots, androids, or metal people. The Sproto Mask, if present, is a red face with yellow eyes and is a consciousness, not a machine. Machines may look mechanical only when this scene names them: Mecha Bird, Roomba Titan, Vacuum Bot, Pill Bot, Cone Drone, the Pump Queen’s magenta capsule body, and the Evil Cone’s plastic body with metal arms. No creator, no maker, no author, no god, no face in the sky, no figure outside the world. The Voice, if present, is a ripple or a speaker grille with no mouth and no face. No writing on cones, bones, coins, crowns, cloth, or paper.
