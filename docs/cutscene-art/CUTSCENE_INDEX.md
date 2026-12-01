# Cutscene index

27 stills. 10 replace a picture the game already shows. The other 17 are new plates. Acts are the saga’s themes inside this island. The island itself is Act 3 of the saga. Later games own the real portal and the creator. Theme coverage is in [README.md](README.md).

Priority: **must** is the spine. **should** is the set a full pass wants. **nice** is a strong beat that can wait.

**Before the first level:** CS-01 only may show Nobu. The first level is Bark Jungle, `id: 1`, opened by `toMap(1)` after `INTRO` (`Game._startNewAdventure` in `src/game/game.js`). Every other row is an enemy, an NPC, an animal that is not him, or an object. No player, no hand, no shadow, no silhouette.

| ID | Player in frame |
| --- | --- |
| CS-01 | yes, Nobu, before Bark Jungle |
| CS-02 through CS-27 | no |

**Leads.** One lead each, except five pairs the plan ties to one fight’s before and after: Mecha Bird (CS-03, CS-04), the Big Cat (CS-08, CS-09), the Evil Cone (CS-10, CS-12), the Pump Queen (CS-14, CS-15), Roomba Titan (CS-16, CS-17). The Voice (CS-11) is its own lead. The Cone is in that room and is not the face of it. Nobu leads CS-01 and nothing else.

| ID | Title | Act | Lead | Where | Trigger | Priority | Hook |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CS-01 | The One Who Got Away | 1 Waking | Nobu | Cone Factory cage | New game, `INTRO`, before the map | must | REPLACE EX-04. Player allowed |
| CS-02 | Zero Tail Wags | 1 Waking | Broccoli Heads | The island sweep | Same intro, the army panel | must | REPLACE EX-04 |
| CS-03 | Special Delivery | 1 Waking | Mecha Bird | Clifftop Nest | Boss intro, level 1 | must | EXTEND EX-08 |
| CS-04 | The Cage Bursts | 1 Waking | Mecha Bird | Nest, after the fall | `RESCUE[1]` | must | REPLACE EX-06 |
| CS-05 | The Cone Comes Off | 1 Waking | a dalmatian | Any trail, one picture | First rescue banner | should | EXTEND EX-11 |
| CS-06 | She Waits | 1 Waking | Lumi | Glowworm Grotto | Level intro `cave` | should | EXTEND EX-07 |
| CS-07 | The Name’s Sproto | 1 Waking | Sproto Mask | Over the jungle, no dog | Intro mask lines | should | REPLACE EX-04 |
| CS-08 | Paid in Tuna | 2 The lies | the Big Cat | Moonlit Litterbox | Boss intro, level 2 | must | EXTEND EX-08 |
| CS-09 | One Last Hairball | 2 The lies | the Big Cat | Litterbox, after | `RESCUE[2]` | must | REPLACE EX-06 |
| CS-10 | I Am the Cone | 2 The lies | the Evil Cone | Throne of Shame | Boss intro, level 3 | must | EXTEND EX-08 |
| CS-11 | You Shouldn’t | 2 The lies | the Voice | Same throne, a ripple | `heardVoice` banner | must | EXTEND EX-12 |
| CS-12 | Lampshade | 2 The lies | the Evil Cone | Throne, then the island | `RESCUE[3]` | must | REPLACE EX-06 |
| CS-13 | Grey Again | 2 The lies | the Owner’s House | The hill, the doorway | `CHAPTER2` | must | REPLACE EX-05 |
| CS-14 | Her Bag | 2 The lies | the Pump Queen | The Candle Chart | Boss intro, level 5 | must | EXTEND EX-08 |
| CS-15 | It Was Supposed to Go Up | 3 Escape pieces | the Pump Queen | Chart, then the quiet pipe | `RESCUE[5]`, then `QUEEN_ENDING` | must | REPLACE EX-06 and EX-10 |
| CS-16 | Classification | 3 Escape pieces | Roomba Titan | Titan Living Room | Boss intro, level 4 | must | EXTEND EX-08 |
| CS-17 | In the Bag | 3 Escape pieces | Roomba Titan | Living room, the map | `RESCUE[4]` | must | REPLACE EX-06 |
| CS-18 | The Basket Is Empty | 3 Escape pieces | the raft | Smog Rapids | Level intro, level 6 | should | EXTEND EX-07 |
| CS-19 | Something Up | 3 Escape pieces | a moon ledge | Above Bark Jungle | After Moon Jump, a return visit | should | NEW |
| CS-20 | Five Colors | 3 Escape pieces | the colored bones | A shelf of bones | After the set exists | should | NEW |
| CS-21 | The Tip | 3 Escape pieces | Cone’s Tip | Factory floor, then alone | First cone defeat, the relic | must | NEW |
| CS-22 | Not a Friend of Dogs | 3 Escape pieces | Vacuum Bot | The Owner’s House hallway | Bonus `ride` intro | nice | EXTEND EX-07 |
| CS-23 | Casts | 4 Breakthrough | empty cones | Cone Factory belt | A return to the plant | should | NEW |
| CS-24 | The Gap | 4 Breakthrough | the shards | Empty Throne of Shame | After the queen, the missing piece | should | NEW |
| CS-25 | No Handle | 4 Breakthrough | the heartbeat door | After the true ending | Proposed once-only plate | must | NEW |
| CS-26 | The Speech | 4 Breakthrough | a corgi | The beach, popped cones | `ENDING` after level 3 | must | REPLACE EX-09 |
| CS-27 | To the Moon | 4 Breakthrough | a shiba | The Kennel, under stars | `SECRET_ENDING` | must | REPLACE EX-10 |

Counts: Act 1, 7. Act 2, 7. Act 3, 8. Act 4, 5.

Must: 18. Should: 8. Nice: 1.

The queen’s before and after sit in different acts on purpose. CS-14 is the lie. CS-15 is the piece that falls out of it. They are still one fight’s pair, and she leads no third still.

Files: [act-1-waking.md](cutscenes/act-1-waking.md), [act-2-the-lies.md](cutscenes/act-2-the-lies.md), [act-3-escape-pieces.md](cutscenes/act-3-escape-pieces.md), [act-4-breakthrough.md](cutscenes/act-4-breakthrough.md).

Playback, when a later change wires them, follows the route `1 → 2 → 3 → 4 → 6 → 5`:

1. CS-01, CS-02, CS-07, then the map, then Bark Jungle.
2. CS-03 before the bird, CS-04 after.
3. CS-08 before the cat, CS-09 after. CS-06 the first time the cave intro plays. CS-22 the first time the ride intro plays.
4. CS-10 before the cone, CS-11 once during that fight, CS-12 and CS-21 after, CS-26 on the false ending.
5. CS-13 on the next map visit. CS-16 before the titan, CS-17 after. CS-18 on the rapids intro. CS-14 before the queen, CS-15 after.
6. CS-05 the first time a rescue banner plays, any trail. CS-19 on a later visit, once. CS-20 once the five bones exist. CS-23 on a return to the factory. CS-24 once, after the queen, if the still is used. CS-27 when the true ending plays. CS-25 after that, once.

Not illustrated, on purpose:

- Title, loading, the map, tutorials, the talk-box chrome, death cards, the results tally, the wardrobe, the credits sky as a menu. They stay UI. Death cards depict Nobu because they are the fail state, not a story still. This set does not redraw them.
- A Cone Master rematch. The repo has no second cone boss. CS-24 is the empty throne, not a new fight.
- Sprotel, the inside of HUB Bar, the Egregore, a press with an operator, a hatchery room. CS-23 and CS-25 are the echoes this island is allowed.
- One still per dog. There are 54. CS-05 is the rescue. CS-26 and CS-27 are two other breeds, once each.
