# Missing 3D models

- **Date:** 2026-12-10
- **Checked:** `main` at `a9bf127d9b69fffbf020c47d8216e6c455e69143` ("Hub SDK 0.13.0; full storage still pays, a save
  warning, neutral crash copy")
- **Starting point:** `docs/BLENDER-TASKS.md` on `origin/claude/blender-fixes` (2026-11-24). Its five models are
  re-checked below, with corrections, and eleven more are added.

**How this was searched.** Every model path in the repo (`.glb`, `.gltf`, `.fbx`, `.obj`, `.vrm` in `src/`,
`tools/`, `tests/`, `docs/`, the handoff files and `public/assets/manifest.json`) was checked against the files on
disk. Every `model_*` id the code asks for (`Assets.model`, `useModel`, `attachGlb`, the chaser `model` option, the
gear `model_<item id>` lookup) was checked against the manifest and against `src/art/placeholders.js`. Every
entity class in `src/entities/`, `src/bosses/` and `src/levels/` was read to see whether it draws a GLB, a
reused GLB or only code-built geometry. The placeholder tables and model specs in `README.md`,
`docs/gameplay-expansion-plan.md`, `docs/expansion/` and the handoff files were checked against the code. The GLB
headers were read with a short Python script (node names, skins, clips, triangle counts). Nothing was checked in
a running game: no screenshots were taken, so "what is drawn today" comes from the code.

All 183 manifest entries have their file, all 26 GLBs in `public/assets/models/` parse and have a mesh, and every
model path written anywhere in the repo exists. So nothing is missing as a broken path. Every gap below is an
asset id or object the code draws with a stand-in.

## Summary

Status key:

- **file missing**: the code asks for this asset id, the manifest has no entry and no file exists, so a stand-in
  is drawn.
- **placeholder**: the code asks for no asset at all; the object is built from code primitives. Adding a model
  needs a code change, not only a manifest entry.

The last column says whether the repo itself asks for a model.

| # | Model | Kind | Status | Where it appears | Repo asks for a model? |
| --- | --- | --- | --- | --- | --- |
| 1 | Pump Queen (`model_pump_queen`) | boss | file missing | Level 5 boss, Boss Rush | yes: `placeholders.js`, plan 9.2 |
| 2 | Roomba Titan (`model_roomba_titan`) | boss | file missing | Level 4 boss, Boss Rush | yes: `placeholders.js`, plan 9.2 |
| 3 | Mini Roomba (`model_mini_roomba`) | enemy | file missing | Level 4 Roomba Stampede chase | yes: `placeholders.js`, plan 9.2 |
| 4 | Ghost cat (`model_ghost_cat`) | enemy | file missing | Big Cat fight, stage 3 | yes: `placeholders.js`, plan 9.2 |
| 5 | Dust bunny (`model_dust_bunny`) | enemy | file missing | Level 4 | yes: `placeholders.js`, plan 9.2 |
| 6 | Wizard Hat (`model_nobu_wizard_hat`) | other (wearable) | file missing | On Nobu, Wizard Hat and Wizard Hat II | yes: `README.md`, `accessories.js` |
| 7 | Golden Collar (`model_nobu_golden_collar`) | other (wearable) | file missing | On Nobu | yes: `README.md`, `accessories.js` |
| 8 | Clown-Nose Collar (`model_nobu_clown_collar`) | other (wearable) | file missing | On Nobu | yes: `README.md`, `accessories.js` |
| 9 | Dust Wall | environment | placeholder | Level 4 | yes: plan 9.2 |
| 10 | Moon Ledge | environment | placeholder | Levels 1, 5 and 6, Moon Jump routes | yes: plan 9.2 |
| 11 | Smog Vent | environment | placeholder | Level 4 | yes: plan 9.2 |
| 12 | Zipline | prop | placeholder | Levels 1, 3, 4, 5 and 6 | yes: plan 9.2 |
| 13 | Spin Drum | environment | placeholder | Level 4 | yes: plan 9.2 |
| 14 | Toaster | prop | placeholder | Level 4 | yes: plan 9.2 |
| 15 | Shellback | enemy | placeholder | Levels 1, 2, 3 and 4, Glowworm Grotto | no (see section) |
| 16 | Lumi the glowworm | NPC | placeholder | Glowworm Grotto bonus stage | no (see section) |

Totals: 8 file missing, 8 placeholder, 0 partial. Of the 16, 14 are asked for by the repo; Shellback and Lumi
are listed only because they are characters drawn from primitives while every other enemy, boss and dog has a
model. The owner may decide they are deliberate.

Common facts for rows 1 to 8:

- `Assets.model(id, height)` returns the GLB scaled to `height` metres, feet at y = 0 and centred on x and z
  (`src/art/assets.js:134-145`, `164-171`). When the id has no model it uses the placeholder entry instead: the
  `from` model, multiplied by `scale`, with `tint` and `opacity` applied to cloned materials
  (`src/art/assets.js:165-198`). In a dev build it logs `[assets] <id> uses placeholder <from>` once per id
  (`src/art/assets.js:202-206`).
- To add one: put the GLB in `public/assets/models/`, add it to `tools/build_asset_list.py` /
  `tools/asset_list_extra.json` (README.md "Art pipeline") so it lands in the manifest under the id, compress it
  with `tools/optimize_glbs.mjs`, then delete its line in `src/art/placeholders.js`. The delete is required:
  `tests/placeholders.test.js:40-42` fails if a placeholder id is also a manifest id.
- `tools/optimize_glbs.mjs` resizes textures to 512² unless the file id is in `TEXTURE_SIZE` (1024² for Nobu,
  the bosses, `vacuum` and `pill_bot`), and quantizes geometry unless the id is in `FLOAT_GEOMETRY`
  (`tools/optimize_glbs.mjs:37-44`). Its header says bosses keep 1024² (`tools/optimize_glbs.mjs:9-12`).
- The repo sets no polygon budget. For comparison, the manifest records the existing Tripo props and enemies at
  about 8k faces and `nobu.glb` at 15k triangles (`public/assets/manifest.json`, the `model` field of each
  `model_*` entry); the GLBs read here hold 5.5k to 10k triangles (`vacuum` 6,688, `mouse` 6,858, `small_cat`
  7,628, `pill_bot` 6,554, `evil_cone` 9,966).
- Every model loaded by `Assets` is drawn matte: roughness 0.9, metalness 0, no environment map
  (`src/art/assets.js:129-130`), so normal and ORM maps change nothing on screen.

---

## 1. Pump Queen

- **Expected asset:** manifest id `model_pump_queen` (asked for at `src/bosses/pumpQueen.js:147`). The repo names
  no file path; by the convention of the others it would be `public/assets/models/pump_queen.glb`.
- **Spec from the repo:**
  - Fitted to exactly 5.5 m tall, feet at y = 0, centred (`fitQueenModel`, `src/bosses/pumpQueen.js:59-72`,
    called at `:156`).
  - Rigged at runtime, not in Blender. If the GLB is skinned its rest pose is baked into plain geometry
    (`bakeQueenRestPose`, `src/bosses/pumpQueen.js:77-100`), then `autoRig` builds a new 6-joint skeleton:
    `root, body, top, head, armL, armR` (`src/bosses/pumpQueen.js:41-49`, `:167`). The pill bot's own 24-joint
    skeleton is thrown away, so the new model needs no rig and no clips.
  - `autoRig` keeps only the **first mesh** it finds and that mesh's material (`src/bosses/autorig.js:38-39`,
    `:73-80`). A model made of several meshes loses all but one.
  - `autoRig` turns the model by yaw -π/2 to face +z (`src/bosses/pumpQueen.js:167`; `src/bosses/autorig.js:36`
    documents `yaw` as "rotation that turns the raw model to face +z"), the same turn applied to `pill_bot.glb`
    today. Author it facing the same way as `pill_bot.glb`.
  - Skin weights by height in "model units" (model scaled to 4 tall): above 3.2 the head, 2.4 to 3.2 the top,
    |x| > 0.8 and above 1.6 an arm, else the body (`src/bosses/pumpQueen.js:50-57`). Arms are expected out to
    the sides around 2.2 units up; the intro waves `armR` (`src/bosses/pumpQueen.js:720`).
  - The crown is not part of her: `model_nobu_champions_crown` at 1.1 m is parented to a crown anchor on the
    head bone (`src/bosses/pumpQueen.js:174-178`, `:190-210`). The crown is her only hit point; the fight's
    crown height is 8.2 m with the boss at y = 3 (`tests/queen-real-model.test.js`, `crownPosition().y`).
  - Positions are re-written at runtime, so the id must be added to `FLOAT_GEOMETRY` in
    `tools/optimize_glbs.mjs:44` (the comment at `:41-43` says quantized positions clamp there; the status file
    notes int8 normals once turned her black, `CLAUDE_HANDOFF_STATUS.md` §1.4.3). Add it to `TEXTURE_SIZE` too
    for a 1024² texture like the other bosses.
  - Design notes: plan 9.2 and `docs/expansion/bosses-spec.md:751-762` (placeholder build, joints);
    `docs/cutscene-art/STYLE_GUIDE.md` and `docs/cutscene-art/cutscenes/act-2-the-lies.md:235` describe her
    as a magenta capsule with a crown.
- **Drawn today:** `pill_bot.glb`, tinted `#d23cff` (`src/art/placeholders.js:7`), re-fitted to 5.5 m and
  re-rigged. The placeholder's `scale: 5` has no effect because `fitQueenModel` rescales to 5.5 m. If no model
  loads at all, a magenta capsule is drawn (`src/bosses/pumpQueen.js:150-155`).
- **See it:** `npm run dev`, then in the console `await T.go(5)` and `await T.boss()` (`src/dev.js:27-33`,
  `:157-163`).
- **Evidence:** `ls public/assets/models/pump_queen.glb` (no such file); `grep -c model_pump_queen
  public/assets/manifest.json` prints 0; `src/art/placeholders.js:7`.
- **Corrections to `BLENDER-TASKS.md`:** it says to keep the pill bot's 24-joint skeleton and its joint names.
  The code discards that skeleton and builds its own six joints, so a static single-mesh model is what fits.

## 2. Roomba Titan

- **Expected asset:** manifest id `model_roomba_titan` (`src/bosses/roombaTitan.js:157`). No path is named in
  the repo; by convention `public/assets/models/roomba_titan.glb`.
- **Spec from the repo:**
  - Loaded at 1.8 m, then `normalizeTitanModel` scales it **non-uniformly** to 6 m × 1.8 m × 6 m and recentres
    it with its base at y = 0 (`src/bosses/roombaTitan.js:46-61`, `:157-166`). Its half-width becomes the boss
    radius `R` used by every hitbox (`:161`, `:232-238`). Proportions and origin in the file do not matter; a
    round disc that reads well when squashed to that box does.
  - Static. No rig, no clips: "a disc has no limbs, so the parts are animated directly"
    (`docs/expansion/bosses-spec.md:546`).
  - The code always adds these on top of the model, so the model should leave room for them rather than
    include them: front bumper half-torus r 3.05 at y 0.4 (`src/bosses/roombaTitan.js:168`), two spinning
    brushes at (±2.2, 0.1, 2) (`:170-179`), the red button r 0.55 at (0, 1.65, 0) (`:181-182`), a cyan LED ring
    r 2.5 at y 1.62 (`:183-188`), a dust bag sphere at (0, 1, -2.3) (`:189`), and later stage parts (antenna,
    vents, flames, hazard stripes, `:191-215`).
  - The Belly Flop lands only within `0.55 × stageScale + 0.3` m of the centre, on a top at `1.8 × stageScale`
    m (`src/bosses/roombaTitan.js:610-616`). The procedural button marks that spot.
  - Texture: 1024² like the other bosses needs an entry in `TEXTURE_SIZE` (`tools/optimize_glbs.mjs:37-39`).
  - Look: "a charcoal disc the size of a room, red button, cyan ring, grey dust bag, brass brushes. A machine."
    (`docs/cutscene-art/STYLE_GUIDE.md:101`).
- **Drawn today:** `vacuum.glb` tinted `#3a3d44` (`src/art/placeholders.js:5`), squashed to the 6 × 1.8 × 6 box;
  the placeholder's `scale: 4.5` has no effect after the normalize. If no model loads, two grey cylinders are
  drawn (`src/bosses/roombaTitan.js:152-155`).
- **See it:** `await T.go(4)` then `await T.boss()`.
- **Evidence:** `ls public/assets/models/roomba_titan.glb`; `grep -c model_roomba_titan
  public/assets/manifest.json` prints 0; `src/art/placeholders.js:5`.
- **Corrections to `BLENDER-TASKS.md`:** the load is at line 157, not 155. It asks for "a visible button on
  top" and an origin "at the centre of its base"; the button is always added by the code and the origin is
  overwritten by the normalize.

## 3. Mini Roomba

- **Expected asset:** manifest id `model_mini_roomba`, used as the chaser model in Level 4
  (`src/levels/level4.js:139`, data copy `src/levels/data/laundry.js:21`).
- **Spec from the repo:**
  - Three of them, lanes x = -2.2, 0, 2.2, chasing from distance 254 to 328 at 7.2 m/s
    (`src/levels/level4.js:139`).
  - The chaser loads it at 1 m and then multiplies by the chase option `scale: 1.4`
    (`src/entities/chaser.js:33-34`), so a real model will stand **1.4 m** tall.
  - Static. The chaser spins any child node whose name matches `/wheel|brush/i` about x
    (`src/entities/chaser.js:36-38`, `:42`), so naming wheel and brush nodes that way animates them for free.
    `vacuum.glb` has a single node (`tripo_node_…`), so nothing spins today.
  - Facing and origin as for `vacuum.glb`; nothing in the repo states more.
- **Drawn today:** `vacuum.glb` (`src/art/placeholders.js:6`). The placeholder `scale: 1.4` and the chase
  `scale: 1.4` multiply, so today's stand-in is about 1.96 m tall, larger than a real model would be.
- **See it:** `await T.go(4)` then `T.at(256)`.
- **Evidence:** `ls public/assets/models/mini_roomba.glb`; `src/art/placeholders.js:6`;
  `src/entities/chaser.js:33`.
- **Doc claim not true:** plan 9.2 lists it for "L4 chase, Titan adds". The Titan's adds are `TitanVacuum`, a
  `Vacuum` enemy that loads `model_vacuum` (`src/bosses/roombaTitan.js:412-424`, `src/entities/enemies.js:486`).
  Only the chase uses `model_mini_roomba`.

## 4. Ghost cat

- **Expected asset:** manifest id `model_ghost_cat` (`src/bosses/catPowers.js:52`).
- **Spec from the repo:**
  - Loaded at **1 m** (`src/bosses/catPowers.js:52`). The small cats it echoes are also loaded at 1 m
    (`src/entities/breakables.js:367`).
  - The code makes it see-through itself: every material is set to colour `#80ffff`, opacity 0.45, no depth
    write, also for a real model (`src/bosses/catPowers.js:55-63`). Author it opaque.
  - Static. At most two at a time; each replays the Big Cat's last pounce 1.5 s later, then disappears
    (`src/bosses/catPowers.js:124-127`; `docs/expansion/bosses-spec.md:351`).
- **Drawn today:** `small_cat.glb` ×1.6 (so 1.6 m), tinted cyan at 45% opacity (`src/art/placeholders.js:9`).
  If nothing loads, a cyan sphere (`src/bosses/catPowers.js:53`).
- **See it:** `await T.go(2)`, `await T.boss()`, then reach stage 3; ghosts spawn on hits in stage 3
  (`src/bosses/bigCat.js:584`, `:692`).
- **Evidence:** `ls public/assets/models/ghost_cat.glb`; `src/art/placeholders.js:9`.
- **Correction to `BLENDER-TASKS.md`:** the line is 52, not 49. A real model will show at 1 m, smaller than
  today's 1.6 m stand-in.

## 5. Dust bunny

- **Expected asset:** manifest id `model_dust_bunny` (`src/entities/laundry.js:58`).
- **Spec from the repo:**
  - Loaded at **1.15 m** through `Enemy.useModel` (`src/entities/laundry.js:58`), the same height as the Bandit
    Mouse it extends (`src/entities/enemies.js:519`).
  - When bitten it splits into two half-size copies: the whole model is scaled by 0.5
    (`src/entities/laundry.js:64`, `:76-80`). It must still read at about 0.6 m.
  - Static is fine: `useModel` plays clip 0 if the GLB has clips, else the code waddles the whole model
    (`src/entities/enemies.js:91-125`).
  - The code adds its own fuzz puffs (`src/entities/laundry.js:74`).
  - Plan 9.2 describes it as patrolling and splitting in two when bitten.
- **Drawn today:** `mouse.glb` ×1.3 (about 1.5 m), tinted `#999999` (`src/art/placeholders.js:10`): a grey Bandit
  Mouse.
- **See it:** `await T.go(4)`; the first one is at distance 44 (`src/levels/level4.js:40`), so `T.at(40)`. More
  at 110 and a pair at 372-373 (`:74`, `:173`).
- **Evidence:** `ls public/assets/models/dust_bunny.glb`; `src/art/placeholders.js:10`.

## 6. Wizard Hat

- **Expected asset:** asset id `model_nobu_wizard_hat`, file `public/assets/models/nobu_wizard_hat.glb`
  (convention stated in `src/player/accessories.js:5` and `README.md:288-290`). Wizard Hat II draws the same
  mesh (`src/gear/catalog.js:51-52`), so this one model covers both items.
- **Spec from the repo:**
  - Loaded at 0.55 m (`src/player/accessories.js:190`), parented to Nobu's head socket and lifted by
    `hatLift` (0.22 on the GLB Nobu, 0.46 on Classic Nobu: `src/player/nobuGlb.js:88`,
    `src/player/nobuPrims.js:126`).
  - Base at y = 0, front facing +z (`README.md:335-337`; a GLB facing elsewhere gets a `rot:AXIS:DEG` op in its
    asset entry).
  - The procedural hat it replaces: purple cone r 0.16 × 0.42 on a brim r 0.28, three star gems
    (`src/player/accessories.js:15-32`).
- **Drawn today:** that procedural hat (`src/player/accessories.js:142-146`, fallback when the GLB is missing).
- **See it:** equip Wizard Hat in the wardrobe (title, map `I` / LB, or pause). It is offered only with a hub
  session that owns the Archmage's Crown or Breakwater Coin Relic (`src/gear/loadout.js:36-41`,
  `README.md:270-284`). Not reachable standalone.
- **Evidence:** `ls public/assets/models/nobu_wizard_hat.glb`; `grep -c model_nobu_wizard_hat
  public/assets/manifest.json` prints 0.

## 7. Golden Collar

- **Expected asset:** `model_nobu_golden_collar`, file `public/assets/models/nobu_golden_collar.glb` (same
  convention).
- **Spec from the repo:**
  - Loaded at 0.2 m (`src/player/accessories.js:205`), parented to the neck socket (`neck` bone, else
    `Spine01`: `src/player/nobuGlb.js:87`). Equipping any collar hides the bandana (`:215-217`).
  - The procedural collar: gold torus r 0.16, tube 0.035, with a coin at the front (`src/player/accessories.js:112-123`).
  - **Code note:** the charged / spent glow (`setCollarGlow`, `src/player/accessories.js:221-230`) only runs
    when `userData.kind === 'golden'`. The procedural collar sets that (`:121`); `takeMesh` returns a GLB
    without it (`:142-146`). A GLB collar would therefore lose the glow that shows whether the guard is still
    charged, unless the code sets `kind` as it already does for the crown (`:197`).
- **Drawn today:** the procedural collar.
- **See it:** equip it in the wardrobe; needs a hub session owning the Genesis Block Shard.
- **Evidence:** `ls public/assets/models/nobu_golden_collar.glb`; `src/player/accessories.js:205`.

## 8. Clown-Nose Collar

- **Expected asset:** `model_nobu_clown_collar`, file `public/assets/models/nobu_clown_collar.glb`.
- **Spec from the repo:**
  - Loaded at 0.22 m (`src/player/accessories.js:210`), on the neck socket like the Golden Collar.
  - The procedural collar: white ruff torus r 0.18 and a red nose sphere r 0.07 at the front
    (`src/player/accessories.js:125-140`).
- **Drawn today:** the procedural collar.
- **See it:** equip it in the wardrobe; needs a hub session owning the HPOS10I Core.
- **Evidence:** `ls public/assets/models/nobu_clown_collar.glb`; `src/player/accessories.js:210`.

---

## 9 to 14. Procedural props the expansion plan lists as placeholders

`docs/gameplay-expansion-plan.md:845` puts "Dust Wall, Moon Ledge, Smog Vent, Zipline, Spin Drum, Toaster" in
the placeholder table ("Placeholders: reuse now, replace later", `:817`) with "procedural (`toon` materials)".
All six are still procedural. None of them asks `Assets` for a model, so the replace step in plan 9.1 (add a
manifest entry, delete the placeholder line) does not apply: each needs code to load a GLB. The plan gives no
size, budget or look beyond the names, so the sizes below are what the code builds today. They are all
gameplay geometry (solids, hit boxes, moving parts), and a model would have to match those.

### 9. Dust Wall

- **Today:** a box of the given size (default 3 × 2.6 × 0.9 m) with a fuzz material and a pulsing outline; a
  Dust Dash breaks it (`src/entities/gatedObjects.js:39-81`).
- **See it:** `await T.go(4)`, `T.at(380)`; one at distance 384, 2.4 × 2.6 m (`src/levels/level4.js:181`).

### 10. Moon Ledge

- **Today:** a `StaticPlatform` 2.4 × 0.5 × 2.4 m tinted `#dfe8ff` with six orbiting dots
  (`src/entities/gatedObjects.js:83-92`).
- **See it:** Level 6 at distance 259 (`src/levels/riverRoutes.js:122`), Level 5 at 327
  (`src/levels/pipelineMoon.js:10`), Level 1 extension (`src/levels/l1Extensions.js:25`). Reaching them needs
  Moon Jump.

### 11. Smog Vent

- **Today:** a 1.54 × 0.11 × 1.54 m grate with five bars and ten smoke cards; barking clears it into an updraft
  (`src/entities/gatedObjects.js:94-127`).
- **See it:** `await T.go(4)`, `T.at(336)`; vent at distance 340 (`src/levels/level4.js:157`).

### 12. Zipline

- **Today:** a tube cable r 0.035 between two box posts 0.22 × 1.76 m, a pulley torus and four box socks
  (`src/entities/props2.js:231-256`).
- **See it:** `await T.go(4)`, `T.at(85)`; lines at 87.5, 96, 80 and 449.5 (`src/levels/level4.js:65-71`,
  `:215`).

### 13. Spin Drum

- **Today:** a rotating hub cylinder r 0.58 with spokes and `n` platforms on radius `r` (defaults r 3.2, n 4,
  platforms 2.2 × 2.2 m) (`src/entities/props2.js:32-60`).
- **See it:** `await T.go(4)`, `T.at(60)`; drums at 64 and 79 (`src/levels/level4.js:52`, `:60`).

### 14. Toaster

- **Today:** a 1.6 × 1 × 1.2 m box body with toast slices 0.42 × 0.7 × 0.75 m and a glowing slot; it launches
  Nobu (`src/entities/props2.js:106-125`).
- **See it:** `await T.go(4)`, `T.at(184)`; toasters at 187 and 200 (`src/levels/level4.js:102`, `:107`).

---

## 15. Shellback

- **Expected asset:** none. No asset id, no doc asks for a model.
- **Why listed:** it is the only enemy with a face and body that has no model. `README.md:334` says
  "Items, dogs, enemies, bosses and the mask: Tripo image-to-3D from the 2D art", and the other enemies'
  primitive bodies are only hidden stand-ins under their GLBs (`Enemy.useModel`, "Swap the primitive body for
  a Higgsfield GLB", `src/entities/enemies.js:89-102`).
- **Today:** a cone-collared tortoise of primitives: half-sphere shell r 0.62 with a hex canvas texture, rim
  torus, belly cylinder, sphere head, four cylinder legs (`src/entities/enemies.js:914-953`). Hit box
  1.25 × 0.95 × 1.25 m (`:950`).
- **What a model must support (from the code):** the code animates the legs, head and whole body separately
  (leg swing, head bob, flip onto its back and paddle: `src/entities/enemies.js:955-976`). A single static mesh
  would lose that; it would need separate leg and head parts or a rig, plus code changes.
- **See it:** `await T.go(1)`, `T.at(35)` (one at distance 38, `src/levels/level1.js:58`), or Level 4 at 116,
  214, 232, 368 (`src/levels/level4.js:75`, `:113`, `:115`, `:172`), or Glowworm Grotto
  (`src/levels/bonusCave.js:41`).

## 16. Lumi the glowworm

- **Expected asset:** none. No asset id, no doc asks for a model.
- **Why listed:** a named NPC drawn only from primitives. `docs/cutscene-art/STYLE_GUIDE.md:107` describes her
  as "a small pale glowworm"; the same guide asks for a 2D character sheet of her (`:139`), not a 3D model.
- **Today:** four glowing spheres (r 0.1 to 0.15) in a row with two eye spheres and an additive glow sprite 2.2
  m across, plus a point light (`src/entities/glowworm.js:33-48`). Her nests are cylinder-and-half-sphere
  mushrooms (`:50-62`).
- **See it:** `await T.go('cave')` (Glowworm Grotto, `src/levels/registry.js:64`).

---

## Declared but not used

- **`model_candle_bot`** (`src/art/placeholders.js:8`, plan 9.2 "L5 enemy variant", `pill_bot` tinted green).
  Nothing in `src/` asks for this id (`grep -rn candle_bot src` finds only the placeholder line), so no candle
  bot is drawn anywhere. Either the enemy was never built or it was dropped. Not counted above.

## Checked and fine

These look like placeholders but are deliberate, or are only fallbacks for a model that exists:

- **Procedural fallbacks behind existing GLBs.** Mecha Bird, Big Cat (and its chase rig), Evil Cone
  (`src/bosses/common.js:28-36` hides the primitives when the GLB loads), the enemy primitive bodies
  (`src/entities/enemies.js:91-102`), coned and freed dogs as sprites (`src/entities/dogs.js:16-27`,
  `src/game/kennelScene.js:36-40`), the 1UP head sprite (`src/entities/breakables.js:183`), the chaser cylinder
  (`src/entities/chaser.js:33`), the procedural Champion's Crown (`src/player/accessories.js:195-196`) and the
  Queen's procedural crown (`src/bosses/pumpQueen.js:179-189`). All their GLBs exist, so these draw only if a
  load fails.
- **Classic Nobu.** The primitive Nobu (`src/player/nobuPrims.js`) is a menu option, and the fallback if
  `nobu.glb` fails (`README.md:332-333`, `src/art/assets.js:256-265`).
- **Reused models that are the real thing.** The ride vacuum and the vacuum switch use `vacuum.glb`
  (`src/entities/ride.js:15`, `src/entities/breakables.js:698`): they are robot vacuums. Titan adds, Bird
  escorts and Queen pills reuse the enemy classes and models of `Vacuum`, `ConeDrone` and `PillBot`. The
  Lid Knight is the broccoli model wearing a procedural pot lid and colander that the code animates as a shield
  (`src/entities/enemies.js:845-880`). None is labelled a stand-in.
- **Yarn Ball.** A textured sphere (`src/entities/enemies.js:532-556`); it is a ball of yarn.
- **Smog wall and giant coconut chasers.** Procedural ids by design (`src/entities/chaser.js:15-31`;
  `docs/expansion/new-levels-spec.md:140` lists them as "the procedural ids").
- **House art.** "House art is deliberately procedural" (`src/art/placeholders.js:3`); world decor is
  procedural scenery (`README.md:302`, `src/world/decor.js`).
- **Nobu's bones.** Every bone `src/player/nobuGlb.js` drives (`Left`/`Right` + `Arm`, `ForeArm`, `UpLeg`, `Leg`,
  `Foot`, `Head`, `Hips`, `Spine`, `Spine01`, `neck`) is in `nobu.glb` (read from the GLB node names).
- **Dogs.** Every dog id and `breed:` value in the levels is one of the four breeds that have both a coned and
  a freed GLB (`src/entities/dogs.js:12`).
- **Stale comment, not a gap.** `src/gear/catalog.js:73` still says the Champion's Crown is "Procedural until the
  Higgsfield model lands"; the model is in the manifest and loads.
- **Small corrections to the older lists.** `BLENDER-TASKS.md` says "all 98 files" are in the manifest; there are
  now 183, all present. It says the code picks clips only by index; the Kennel picks a clip whose name matches
  `/dance|celebrat/` first (`src/game/kennelScene.js:42`). Plan 9.2 says the Queen's crown is the Champion's
  Crown "×4"; the code loads it at 1.1 m (`src/bosses/pumpQueen.js:178`).

## Not checked

- Nothing was looked at in a running game. Sizes, positions and "drawn today" come from reading the code.
- The many other procedural props, hazards and platforms (platforms, crushers, hammers, fans, Iron, rugs, lint
  rollers, lunchboxes, Treat Trays, Bark Rocks, colour bones, river logs and discs, the raft, the arenas) were
  not listed. No asset id or doc asks for a model of any of them. `README.md:324-325` says in general that
  "Expansion mechanics also use procedural placeholders"; the only concrete list is plan 9.2, which is what
  rows 9 to 14 follow. If the owner wants all procedural props modelled, that is a much longer list.
- 2D art was out of scope: `portrait_titan` and `portrait_queen` are 2D aliases of `vacuum` and `pill_bot`
  (`src/art/placeholders.js:11-12`), and the golden and hidden bones are sprites (`src/entities/hiddenBone.js:11`).
- The credits-layout note at the end of `BLENDER-TASKS.md` is not about models and was not re-checked.
