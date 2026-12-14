# Asset QA, batch 1: the 16 missing models

Batch 1 adds all 16 rows of [MISSING-MODELS.md](MISSING-MODELS.md). Every row passed in game. None were parked.

- **Concept art:** Higgsfield GPT Image 2.6, 2K, high, blank background, with the game's style references.
- **3D:** Tripo P2 (smart mesh, matte). Tripo credits ran out partway through, so the last six models used Tripo P2 through Higgsfield; see [Credits](#credits).
- **Processing:** headless Blender, one process per asset: clean-up, scale, base origin, +Z front. Then `tools/optimize_glbs.mjs`.
- **QA:** a dev build at `localhost:5210` in the built-in browser. The camera was frozen and placed by hand next to each object in the level where it appears.

Concepts are in [asset-pipeline/nobu/concepts](asset-pipeline/nobu/concepts), as 1024 px JPEGs. The 2K originals stay on Higgsfield under the job ids in the asset ledger. In-game shots are in [asset-pipeline/nobu/ingame](asset-pipeline/nobu/ingame).

## Status

| # | Model | Status | Triangles | GLB | 3D source | In-game shot | Animations |
| --- | --- | --- | ---: | ---: | --- | --- | --- |
| 1 | Pump Queen (`model_pump_queen`) | PASS | 9,309 | 184 KB | Tripo | [01](asset-pipeline/nobu/ingame/01_pump_queen.jpg) | none: one static mesh; `autoRig` re-rigs it at runtime |
| 2 | Roomba Titan (`model_roomba_titan`) | PASS | 8,439 | 160 KB | Tripo | [02](asset-pipeline/nobu/ingame/02_roomba_titan.jpg) | none: boss code drives every move |
| 3 | Mini Roomba (`model_mini_roomba`) | PASS | 6,438 | 100 KB | Tripo | [03](asset-pipeline/nobu/ingame/03_mini_roomba.jpg) | none: the chase rig spins `wheel_*`/`brush_*` in code; a clip would fight it |
| 4 | Ghost cat (`model_ghost_cat`) | PASS | 6,860 | 151 KB | Tripo | [04](asset-pipeline/nobu/ingame/04_ghost_cat.jpg) | `idle` 1.8 s loop: breathing (scale on `idle_pivot`) |
| 5 | Dust bunny (`model_dust_bunny`) | PASS | 6,369 | 83 KB | Tripo | [05](asset-pipeline/nobu/ingame/05_dust_bunny.jpg) | none: `glbMotion` waddles and breathes it; a clip would switch that off |
| 6 | Wizard Hat (`model_nobu_wizard_hat`) | PASS | 2,940 | 48 KB | Tripo | [06/07](asset-pipeline/nobu/ingame/06_07_wizard_hat_golden_collar.jpg) | none: rides Nobu's head bone |
| 7 | Golden Collar (`model_nobu_golden_collar`) | PASS | 2,939 | 43 KB | Tripo | [06/07](asset-pipeline/nobu/ingame/06_07_wizard_hat_golden_collar.jpg) | none: rides Nobu's neck bone; glow is code |
| 8 | Clown-Nose Collar (`model_nobu_clown_collar`) | PASS | 2,886 | 70 KB | Tripo | [08](asset-pipeline/nobu/ingame/08_clown_collar.jpg) | none: rides Nobu's neck bone |
| 9 | Dust Wall (`model_dust_wall`) | PASS | 1,959 | 35 KB | Tripo | [09](asset-pipeline/nobu/ingame/09_dust_wall.jpg) | `idle` 2.6 s loop: fuzz puffs in and out (scale on `idle_pivot`) |
| 10 | Moon Ledge (`model_moon_ledge`) | PASS | 1,959 | 37 KB | Tripo | [10](asset-pipeline/nobu/ingame/10_moon_ledge.jpg) | none: a platform; the moon dots pulse in code |
| 11 | Smog Vent (`model_smog_vent`) | PASS | 1,838 | 34 KB | Tripo | [11](asset-pipeline/nobu/ingame/11_smog_vent.jpg) | none: smoke is code |
| 12 | Zipline: post, pulley, wind sock | PASS | 588 + 685 + 686 | 24 + 36 + 49 KB | Tripo, Tripo, HF Tripo P2 | [12](asset-pipeline/nobu/ingame/12_zipline.jpg) | sock: `idle` 2.4 s loop, sways from its peg (rotation on `idle_pivot`); post and pulley: none, the pulley rides the cable in code |
| 13 | Spin Drum: hub, platform | PASS | 1,784 + 1,179 | 56 + 32 KB | HF Tripo P2 | [13](asset-pipeline/nobu/ingame/13_spin_drum.jpg) | none: the drum turns in code |
| 14 | Toaster: body, toast | PASS | 2,156 + 784 | 57 + 29 KB | HF Tripo P2 | [14](asset-pipeline/nobu/ingame/14_toaster.jpg) | none: toast pops and body glow are code |
| 15 | Shellback (`model_shellback`) | PASS | 6,860 | 180 KB | Tripo | [walk](asset-pipeline/nobu/ingame/15_shellback.jpg), [flipped](asset-pipeline/nobu/ingame/15_shellback_flipped.jpg) | none: code drives the head and four legs |
| 16 | Lumi (`model_lumi`) | PASS | 2,940 | 64 KB | HF Tripo P2 | [16](asset-pipeline/nobu/ingame/16_lumi.jpg) | `idle` 0.8 s loop: squash and stretch along the body (scale on `idle_pivot`), under the code's wriggle |

"HF Tripo P2" is Higgsfield's `tripo_p2_image_to_3d` model, used only after the Tripo account ran out of credits.

Clips are baked in headless Blender (see [Animations](#animations)). Each mesh is parented to an `idle_pivot` empty, and the empty is keyframed. The mesh nodes keep their names, and a clip only moves the pivot. The code that owns each model calls `Assets.animate` and updates the mixer every frame. Each copy starts at a random phase, so the four socks on a line don't swing in step. The Golden Collar's charge glow stays in code.

## What each check covered

| # | Where it was checked | Result |
| --- | --- | --- |
| 1 | Level 5 boss | Faces the player, arms out, crown on, feet on the plinth. |
| 2 | Level 4 boss | Sits flat on the arena floor at boss size. |
| 3 | Level 4 Roomba Stampede chase | Three Roombas face the chase direction, wheels and brushes are on the floor. Their names (`wheel_L`/`R`, `brush_L`/`R`) are found by the chase rig, so they spin. |
| 4 | Big Cat fight, ghost leap | Translucent, the same size as the cat. |
| 5 | Level 4 | Faces forward and stands on the floor. |
| 6–8 | Gear dressed on Nobu in the Level 2 boss arena | The hat sits on the head. The golden collar's medallion sits at the throat and glows when charged. The clown ruff circles the neck. |
| 9–14 | Level 4 and the props test strip (`T.props()`) | All sit on the floor or the track and line up with their colliders. |
| 15 | Level 4 | Walk pose has the head out and four legs on the floor. Flip lands it on its shell with its legs paddling. |
| 16 | Level 4 dark zone | Glows, keeps some shading, and the face points the way it moves. |

## Animations

Every model went through Blender. Only four got a clip, because the rest are either driven by code or are static set pieces where motion would fight the collider:

- Pump Queen: re-rigged by `autoRig`.
- Mini Roomba, Shellback, Roomba Titan: code drives their moving parts.
- Dust bunny: its `glbMotion` treats any clip as a walk cycle.
- Moon Ledge, Smog Vent, Spin Drum, Toaster, Zipline post and pulley: static set pieces.

| Model | Clip (index 0) | Length | Loop | Checked in game |
| --- | --- | ---: | --- | --- |
| Ghost cat | `idle`: breathing, ±2.5 % height | 1.8 s | yes | Breathes while the ghost waits and leaps. The leap path stays in code. |
| Dust Wall | `idle`: fuzz puffs, ±3 % height | 2.6 s | yes | Breathes in place. The collider stays the same size. |
| Zipline sock | `idle`: ±11° swing on the line, ±6° twist | 2.4 s | yes | Hangs from its peg and swings from the top ([shot](asset-pipeline/nobu/ingame/12_zipline_socks_sway.jpg)). |
| Lumi | `idle`: ±6 % squash and stretch along the body | 0.8 s | yes | Runs under the code's whole-body wriggle without fighting it. |

The script that bakes the clips is a scratch tool from this batch, not in the repo. It is short: import the processed GLB, parent the meshes to an empty at a pivot (top centre for a sway, base centre for breathing), keyframe 12 steps of a sine with a Cycles modifier, and export with animations. Then re-run `tools/optimize_glbs.mjs`.

## Code changes

- **Rows 1–5:** the placeholder entries are gone from `src/art/placeholders.js`. Tests that used them as alias fixtures now set their own test-only entries.
- **Rows 6–8:** `src/player/accessories.js` loads the two collar GLBs (`COLLAR_GLB`) and clones their materials per wear. `setCollarGlow` lights the GLB collar with an emissive gold. The wizard hat GLB uses the existing `takeMesh` path.
- **Rows 9–14:** new `src/art/fitModel.js` stretches a unit-height model into an object's collider box.
  - `gatedObjects.js` uses it for Dust Wall, Moon Ledge and Smog Vent.
  - `props2.js` uses it for Spin Drum, Toaster and Zipline.
  - The procedural meshes stay as the fallback when a model has not loaded.
- **Smog Vent:** Level 4's vent sits on a 1-in-6 slope. The thin grate now tilts to match the track floor so its uphill edge doesn't sink out of sight. It stays flat on platforms.
- **Toaster:** with the GLB, the old floating glow slab is hidden, and the body glows orange through its own emissive as the toaster heats.
- **Shellback (`enemies.js`):** uses the GLB's `shellback_head` and four `leg_*` nodes for its existing bob and walk animation. The head offset and flip lift come from the model. It falls back to the procedural body if a node is missing.
- **Idle clips:** `Zipline`, `DustWall`, `Glowworm` and the Big Cat's ghosts (`catPowers.js`) start the GLB's clip 0 with `Assets.animate` and update the mixer every frame. A ghost stops its mixer when it is retired.
- **Lumi (`glowworm.js`):** one mesh. It glows through its own texture (emissive map, no fog) and wriggles as a whole body in place of the old separate sphere segments.

## Checks

- `npm test`: 183 files, 1,934 tests, all pass.
- `npm run lint`: 0 errors. 2 warnings, both already in `src/game/session.js`.
- `npm run build`: passes.

## Credits

| Pool | Spent | Balance after |
| --- | ---: | ---: |
| Higgsfield concept art (49 images × 2) | 98 | |
| Higgsfield 3D (6 × `tripo_p2_image_to_3d` × 34) | 204 | 2,664 |
| Tripo account (14 image-to-model tasks) | not readable | 0: the 15th submit was refused for insufficient balance |

- Higgsfield total: 302 credits, within the 250 concept cap and the 300 3D cap. The balance stayed well above the 300 floor.
- Higgsfield 3D started only after Tripo refused a task for insufficient balance.
- The Tripo MCP does not report a balance or per-task cost, so the ledger rows for those tasks say `unknown`.

## Notes for the owner

- **Batch 1 used the old tool rule.** The new rule (Tripo only for characters, bosses and animals; Higgsfield H3.1 standard for everything else; one concept per asset) came in after all 16 models were generated. Nothing was regenerated. Batch 2 should follow the new rule.
- **Tripo is at 0.** Top it up before batch 2, or later 3D work goes through Higgsfield at 34 credits a model.
- **Lumi is a single mesh.** Splitting it into its segments left holes, so the body wriggles as one piece in place of the old per-segment wave. A rigged or segmented Lumi would be a separate task.
- **Nobu's bandana stays visible under a collar.** Nobu's current GLB bakes the bandana into the body, so `dressNobuModel` has no separate bandana mesh to hide. This was already true before this batch.
