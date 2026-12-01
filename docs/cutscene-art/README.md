# Cutscene artwork briefs — NOBU: Saviour Dog

Artwork planning only. No gameplay code, no dialogue wired into the game, no captions inside pictures. Ken generates the stills in ChatGPT from these prompts. A later change can show them. This pull request does not.

On-screen name is NOBU: Saviour Dog. In the saga this game is Act 3, *Pieces of the escape*: Nobu is the guide, and he is the playable character here. The index still sorts stills by the four saga themes, because the island echoes all four: a first waking, a funded lie, the pieces of a way out, and a local door that is not the real-world exit.

## What this folder is

| File | Job |
| --- | --- |
| [STYLE_GUIDE.md](STYLE_GUIDE.md) | Measured look, palette, character sheets, the style anchor |
| [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md) | Every story surface the game already plays, with KEEP / EXTEND / REPLACE, and a proposed line only where shipped text fights the picture or the story |
| [CUTSCENE_INDEX.md](CUTSCENE_INDEX.md) | The set, by saga act, with the lead, plus which theme each still carries |
| [IMPLEMENTATION_MAP.md](IMPLEMENTATION_MAP.md) | Hook, file, asset path, and whether it replaces a picture or is new |
| [cutscenes/](cutscenes/) | One file per act. Every still has a shot, a hook, and a prompt |

`art/cutscenes/` is an empty inbox (`.gitkeep` only). Finished PNG masters go there. The path a later change would load is `public/assets/story/<file>.jpg`, registered in `public/assets/manifest.json` and named in `LAZY` inside `src/art/assetTiers.js`, the same contract as `story_intro_1` → `story/intro_1.jpg`. Nothing in this pull request adds those files, those ids, or an `img` change in `src/story/script.js`.

The inbox is not under `public/`. Vite copies `public/` into the build, and `tests/asset-tiers.test.js` treats `public/assets/manifest.json` as the runtime art list. A stray file under `public/assets/` would ship even if the game never asks for it. `art/cutscenes/` is outside `public/`, outside the manifest, and outside the ESLint `js` set. Do not hotlink a chat image into the build.

## How to generate

1. Read [STYLE_GUIDE.md](STYLE_GUIDE.md). Generate the character sheets first, one chat per character. Keep that picture. Generate the Nobu sheet only for CS-01, and do not attach it to any later chat.
2. New chat per batch of one place (the factory cage, the jungle, the canyon, the throne, the house, the river, the pipeline, the kennel). Attach the sheets for whoever is in frame. Paste one scene prompt. Do not paste two scenes into the same message.
3. Ask for a single picture, 1600×893. That is the size of every shipped story jpg in `public/assets/story/`. The game canvas is the window (`#game` is `inset: 0` in `src/ui/style.css`). There is no fixed 1280×720 buffer. The comic panel cover-crops the jpg.
4. If a cone, a map, a bone, a ticket, a crown, or a chart comes back with writing, reject it and send the same prompt again with the negative block repeated. Do not paint the letters out by hand in a way that leaves a scar of text.
5. Save the PNG under `art/cutscenes/<id>-<panel>.png`. The brief’s “target path” is the jpg a later change would load. This PR does not add those jpgs.

The caption is not part of the picture. Today it types **under** the art in `.cut-caption` (`Game.playCutscene` in `src/game/game.js`). Talk-box lines type in `#textbox`. Banners type in the HUD. Each brief keeps faces and the key prop in the center so cover-crop and a later overlay cannot eat them.

## Rules that bind every prompt

- Sprotos are consciousnesses trapped in a digital world. They are not robots. In this game the sproto on screen is the Sproto Mask: a red face with yellow eyes, a mind, not a machine. Dogs other than Nobu are animals. Broccoli Heads are people with floret heads, the same face as in the other games, not machines.
- Nobu, the Evil Cone’s plastic body and metal arms, Mecha Bird, Roomba Titan, Vacuum Bots, Pill Bots, and Cone Drones are genuinely mechanical. Draw them as machines only when a prompt names them. Do not turn a dog, a cat, or a broccoli into a robot to make the point.
- Do not depict, name, or hint at a creator. No Egregore, no maker, no author at a desk, no face in the sky, no one standing outside the island. Unease is a repeated cone, a repeated whirlpool, a seam in a wall, or a ripple with no source.
- The Voice is unnamed and faceless. It is a sourceless ripple of cream `#fff6e3`, or a round speaker grille with no mouth. It has no body and no mask. It does not recolour anyone’s eyes. Magenta eyes are Arena’s signal, not this island’s.
- Sprotel is on the sprotos’ side. He is not in this repo and he is not drawn. The heartbeat door has no bartender.
- No text, letters, numbers, captions, bubbles, logos, watermarks, or UI in the picture. Cones are blank plastic. Bones are blank. Maps are stained paper with no marks. Charts and tickers are dark boards with no numerals. Tickets, if one appears at all, are blank gold.
- **No player character in frame.** That line is on every prompt except CS-01. No cream Akita, no blue bandana, no red sneakers, no hand, no shadow, no silhouette, no reflection, no over-the-shoulder view, and no likeness of him on a page or in a mirror. The player’s presence, when a beat needs it, is only what he leaves or what an NPC looks toward: an empty cage, a popped cone, a warm shard, a path with nobody on it.
- **Exception, before the first level only: CS-01 The One Who Got Away.** The first level is Bark Jungle (`id: 1` in `src/levels/registry.js`). CS-01 plays on a new game, inside `INTRO`, before `toMap(1)`. Nobu may be in those panels. No other still may show him. There is no “without the player” alternate. CS-01 is the picture with him. Every other picture is the picture without him.

## Story decisions

The writer drafts were read against this repo. Where they differ, the still follows the repo, and the difference is named here.

Checked on `main` at `b041f7c`. The approved dialogue is already in the game (`e9439f7`, pull request 89, “Let Nobu speak”).

- Nobu speaks. `src/story/script.js` opens with “Nobu speaks too.” `SPEAKERS.nobu` uses portrait `nobu_head`. Drafts that say “Nobu never speaks” are stale. The stills do not put him back into silence, and they do not put him back into the pictures after CS-01. His lines stay captions.
- The playable character is Nobu, a cream Akita and a talking mechanical pet. He is not a sproto. The Sproto Mask is the riding companion. High Sproto’s arrival is the mask’s own intro line (“The name’s Sproto”), which is shipped. The mask’s picture is the red face in `public/assets/ui/sproto_mask.webp`, not a blue mask. Blue is the sphere (`#2a8cff` in `src/entities/breakables.js`). Drafts that call the mask blue are wrong for this art. CS-07 draws the red face, floating, with no dog under it.
- The illustrated bandana is blue. Pull request 85 matched the GLB handkerchief to that design. The primitive fallback in `src/player/nobuPrims.js` is still orange `#ff7418`. CS-01 follows the illustration and the GLB, not the primitive.
- Quantum Cell pieces, the Cone Master rematch, Shiny Treats, and the hub Quantum Door are not in the code. There is no `qc_piece` flag and no second cone boss in `src/levels/registry.js`. `THEMES.boss3` in `src/world/stage.js` is already named Throne of Shame, and it is the first Evil Cone arena, not an unused stage. The shipped queen and chapter-1 endings already say he can smell the last piece. CS-24 shows the empty throne and an incomplete scatter of warm shards, with no second cone and no count painted on them. CS-25 shows the door as an object. Neither still pretends the fight or the door already plays.
- Rescue and ending jpgs are shared, and several of them star Nobu. `RESCUE[1]` and `RESCUE[4]` both use `story_rescue_1`. `RESCUE[3]`, `RESCUE[5]`, and the queen ending’s mood share `story_rescue_3` or `story_ending`. `CHAPTER2` does not have its own paintings: `story_ch2_1` aliases `story_ending` and `story_ch2_2` aliases `story_rescue_3` (`src/art/placeholders.js`). The new files split those beats so a later change can point each panel at its own picture. This PR does not point them.
- `onBossDefeated` in `src/game/session.js` plays `BOSS_TALK[bossKey].death` whenever that array exists. Bird, cat, titan, cone, and queen all have death lines, and all five play. Older notes that said titan’s death line never plays are stale.
- Sprotel, HUB Bar’s interior, the Egregore, a press with an operator, and a hatchery room are other games. This island’s echoes are the ones the plan allows here: empty cones on a belt (CS-23), a ledge the funder did not sell (CS-19), a door with no handle (CS-25), and a ripple with no mouth (CS-11).
- The first thing the player does in a level is Bark Jungle, not a boss. Mecha Bird is the first boss, at the end of that level. CS-01 is before the jungle. From CS-02 on, including the bird, he is not drawn.

## Theme coverage

Motifs are drawn in this island’s own pictures. A loop is a repeated cone, a repeated whirlpool, a row of broccoli doing the same job. Waking is a cone coming apart, or a dog who is not Nobu looking up. The Voice is a cream ripple or a speaker with no mouth. A knowledge object is a prop with no label. The wall is a dust-grey barrier with no opening, or a door that is only a slot. The Printer and the Hatchery are not rooms here. Their echo is a stamp over an empty belt, and a ledge that was always above the loop. A hollow echo is a cone with no dog in it.

| Id | Lead | Waking | Loop | Voice | Knowledge | Wall or way out | Printer, Hatchery, or hollow echo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CS-01 | Nobu | the cage, the shattered cone | | | | the corridor out of the plant | a hinge under the fur, not a robot body |
| CS-02 | Broccoli Heads | | one cone for every dog | | | | |
| CS-03 | Mecha Bird | | a timed delivery | | the cage of cones | | a machine courier |
| CS-04 | Mecha Bird | the cage bursts | | | a warm shard in the scrap | | |
| CS-05 | a dalmatian | the cone comes off | | | | a grey wall with no opening | |
| CS-06 | Lumi | a light that waits | the glow fades | | the nest refills it | | |
| CS-07 | Sproto Mask | a mind arrives | | | | | he is not a machine |
| CS-08 | Big Cat | | | | | | |
| CS-09 | Big Cat | | tuna, again | | a sticky shard | | |
| CS-10 | Evil Cone | | every dog, he says | | | the throne is a factory | plastic and arms, a machine |
| CS-11 | the Voice | | | ripple, no mouth | | | |
| CS-12 | Evil Cone | the network pops | | | Cone’s Tip, unlabeled | he leaves into smog | |
| CS-13 | the Owner’s House | | the sky goes grey again | | | no one is home | a machine in the doorway |
| CS-14 | Pump Queen | | number go up, as a place | | | | |
| CS-15 | Pump Queen | | the boards go dark | | a shard in the crown | the pipe falls quiet | |
| CS-16 | Roomba Titan | | dirt, again | | | | a machine that files dogs as dirt |
| CS-17 | Roomba Titan | | | | a blank soggy map | the river is the way | |
| CS-18 | the raft | | the same whirlpool | | | an empty basket | |
| CS-19 | a moon ledge | | | | height that was always there | | the climb the funder hid |
| CS-20 | the colored bones | | | | five bones, no labels | old paths | |
| CS-21 | Cone’s Tip | a cage, remembered | | | the tip, alone | | |
| CS-22 | Vacuum Bot | | | | | a door it will not be allowed to choose | a machine |
| CS-23 | empty cones | | a row of casts | | | | a stamp, no operator, one hollow cone |
| CS-24 | the shards | | | | five warm pieces, one gap | the throne is empty | |
| CS-25 | the heartbeat door | | | a hum, no mouth | | a slot, no handle, no one beyond | |
| CS-26 | a corgi | the false dawn | popped cones | | | | |
| CS-27 | a shiba | the pack looks up | | | | the moon, not a maker | |

Counts: Act 1, 7. Act 2, 7. Act 3, 8. Act 4, 5. 27 stills. 18 must, 8 should, 1 nice. CS-01 is the only still with the player. Ten stills replace a picture the game already shows. The rest are new plates on hooks that today are talk boxes, banners, or nothing.

Player in frame: **CS-01 only.**
