# Implementation map

Nothing in this table is wired. Paths are where a later change would point. Dialogue beside each still is already in `src/story/script.js` unless the row says the line is only a proposal in [EXISTING_CUTSCENES.md](EXISTING_CUTSCENES.md).

The hooks do not have to change shape. What the picture contains does. **CS-01** is the only pre-level still and may show Nobu. Every other row is enemies, animals that are not him, and objects. No player figure.

“Replace” means the brief is the new art for an entry in the audit. Do not register a second comic on that hook. “New” means there is no painting on that beat today. A plate in front of a talk box is still one moment: the picture, then the lines that already exist.

Save keys, for the person wiring this later:

- Progress: `nobu-saviour-dog-progress-v1` (`PROGRESS_KEY` in `src/core/save.js`).
- `seenIntro` — intro comic finished.
- `finished` — credits reached. Together with level 4 shipped, queues Chapter 2.
- `seenCh2` — Chapter 2 comic finished.
- `seenFinale` — credits reached after the Queen. Until then her ending plays on the next map visit.
- `secretSeen` — true ending finished.
- `heardVoice` — the Cone fight’s one banner has been scheduled.
- `kennel.goldenSeen` — the 54-dog card has been closed.
- `beaten[id]` — level cleared. Abilities: `beatenOf` 1 glide, 2 zoom, 3 bark, 4 dust dash, 5 moon jump (`src/player/player.js`).

Shared functions, which stay:

- `Game.playCutscene`, `_nextPanel`, `updateCutscene`, `_startNewAdventure`, `toMap`, `levelCleared`, `updateComplete`, `_trySecretEnding`, `toCredits` in `src/game/game.js`.
- `Session.startBoss`, `onBossDefeated`, `_voiceSting`, `rescueDog` in `src/game/session.js`.
- `UI.say`, `UI.banner` in `src/ui/ui.js`.

Masters live in `art/cutscenes/` under the filenames in each brief. The game will not see them there. `Assets.url` only reads ids from `public/assets/manifest.json`. A later change adds the jpg under `public/assets/story/`, adds the id to the manifest and to `LAZY` in `src/art/assetTiers.js`, and points `img` at that id. Story panels are lazy on purpose.

Panel size for every row: 1600×893. Presentation for a comic row: `.cut-panel` full frame, caption under it, any key after 0.45s, Esc or Skip scene ends the scene.

| ID | Kind | Trigger | Hook | Asset, later | Beside this text |
| --- | --- | --- | --- | --- | --- |
| CS-01 | Replace EX-04 | New game, before `toMap(1)` | `playCutscene(INTRO)` | `public/assets/story/cs-01-*.jpg` | `INTRO` cage lines. Player allowed |
| CS-02 | Replace EX-04 | Same intro, the army panel | `INTRO` img for the Cone’s opening line and the sweep line | `public/assets/story/cs-02-01-sweep.jpg` | `INTRO` first two captions |
| CS-07 | Replace EX-04 | Same intro, the mask panels | `INTRO` img for the three `intro_4` captions | `public/assets/story/cs-07-01-mask.jpg` | Mask intro and “This way.” His line is a caption. He is not drawn |
| CS-03 | Extend EX-08 | Level 1 boss, before `ui.say` | `Session.startBoss`, `bossKey === 'bird'` | `public/assets/story/cs-03-01-bird.jpg` | `BOSS_TALK.bird.intro` |
| CS-04 | Replace EX-06 | Level 1 cleared | `playCutscene(RESCUE[1])` | `public/assets/story/cs-04-01-scrap.jpg` | `RESCUE[1]` |
| CS-05 | New | First story rescue banner | In front of `Session.rescueDog`, once | `public/assets/story/cs-05-01-pop.jpg` | `rescues.js` dalmatian lines. Proposed flag `seenRescueStill` |
| CS-06 | Extend EX-07 | Cave intro | Before `ui.say(LEVEL_INTRO.cave)` | `public/assets/story/cs-06-01-lumi.jpg` | `LEVEL_INTRO.cave` |
| CS-08 | Extend EX-08 | Level 2 boss | `startBoss`, `bossKey === 'cat'` | `public/assets/story/cs-08-01-tuna.jpg` | `BOSS_TALK.cat.intro` |
| CS-09 | Replace EX-06 | Level 2 cleared | `playCutscene(RESCUE[2])` | `public/assets/story/cs-09-01-hairball.jpg` | `RESCUE[2]` |
| CS-10 | Extend EX-08 | Level 3 boss | `startBoss`, `bossKey === 'cone'` | `public/assets/story/cs-10-01-throne.jpg` | `BOSS_TALK.cone.intro` |
| CS-11 | Extend EX-12 | First Cone fight, once | Before the `heardVoice` banner | `public/assets/story/cs-11-01-ripple.jpg` | `VOICE_STING` |
| CS-12 | Replace EX-06 | Level 3 cleared | `playCutscene(RESCUE[3])` | `public/assets/story/cs-12-*.jpg` | `RESCUE[3]` |
| CS-13 | Replace EX-05 | Next map after credits | `playCutscene(CHAPTER2)` | `public/assets/story/cs-13-*.jpg` | `CHAPTER2` |
| CS-14 | Extend EX-08 | Level 5 boss | `startBoss`, `bossKey === 'queen'` | `public/assets/story/cs-14-01-queen.jpg` | `BOSS_TALK.queen.intro` |
| CS-15 | Replace EX-06 and EX-10 | Level 5 cleared, and the queen ending | `RESCUE[5]`, then `QUEEN_ENDING` uses panel 2 | `public/assets/story/cs-15-*.jpg` | `RESCUE[5]`, `QUEEN_ENDING` |
| CS-16 | Extend EX-08 | Level 4 boss | `startBoss`, `bossKey === 'titan'` | `public/assets/story/cs-16-01-titan.jpg` | `BOSS_TALK.titan.intro` |
| CS-17 | Replace EX-06 | Level 4 cleared | `playCutscene(RESCUE[4])` | `public/assets/story/cs-17-*.jpg` | `RESCUE[4]` |
| CS-18 | Extend EX-07 | Rapids intro | Before `ui.say(LEVEL_INTRO[6])` | `public/assets/story/cs-18-01-basket.jpg` | `LEVEL_INTRO[6]` |
| CS-19 | New | First return to a moon ledge after `beatenOf(5)` | A new once-only plate at the ledge. No hook today | `public/assets/story/cs-19-01-ledge.jpg` | `BETWEEN[5]` is the tip, not this picture |
| CS-20 | New | All five `colorBones` set | No painting today. Banner is `Game.collectBone` | `public/assets/story/cs-20-01-bones.jpg` | `COLOR_BONE_NOBU` |
| CS-21 | New | First Cone defeat, `reportBossDefeat` | `onBossDefeated` when `bossKey === 'cone'`, no card today | `public/assets/story/cs-21-01-tip.jpg` | Cone’s Tip has no flavor card. Optional caption is his existing rescue line about the tip |
| CS-22 | Extend EX-07 | Ride intro | Before `ui.say(LEVEL_INTRO.ride)` | `public/assets/story/cs-22-01-vacuum.jpg` | `LEVEL_INTRO.ride` |
| CS-23 | New | A later visit to the factory | No hook. Proposed once, on entering level 3 after `finished` | `public/assets/story/cs-23-01-casts.jpg` | No new spoken line required |
| CS-24 | New | After the queen, the missing piece | No cell flag exists. Proposed once, after `QUEEN_ENDING`, before credits | `public/assets/story/cs-24-01-gap.jpg` | Shipped line “I can smell the last piece.” No rematch boss |
| CS-25 | New | After the true ending | No door in this repo. Proposed once, after `SECRET_ENDING`, before credits | `public/assets/story/cs-25-*.jpg` | Proposed flag `seenDoor`. No Sprotel |
| CS-26 | Replace EX-09 | Level 3 ending | `playCutscene(ENDING)` | `public/assets/story/cs-26-01-pack.jpg` | `ENDING`. Dance line is the proposal in the audit |
| CS-27 | Replace EX-10 | True ending | `playCutscene(SECRET_ENDING)` | `public/assets/story/cs-27-*.jpg` | `SECRET_ENDING`. Leap line is the proposal in the audit |

Neighboring systems that stay put:

- Cone’s Tip grant: `reportBossDefeat` → `hub.reportBoss` on the first Cone defeat. CS-21 does not change the grant.
- 54 dogs: ids in the level data, barks in `src/story/rescues.js`. CS-05 does not add a bark.
- Kennel milestones: banners from `BONE_TEXT.kennel`. No still per milestone.
- Gallery: `GALLERY` in `src/game/kennelData.js`. Adding a story id there is a later choice, not this map’s requirement.
- Boss rush: `src/game/rushSession.js` keeps the talk and does not gain these plates.

In-level HUD, the boss bar, death cards, and the title mascot stay. See the audit.
