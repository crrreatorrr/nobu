# NOBU: Saviour Dog

A PS1-era-style 3D platformer in Three.js (no engine) with $Bitcoin meme lore. Nobu, a white Akita,
rescues **54 dogs** across six main levels and two bonus stages, confronts five bosses and returns
with new moves to uncover the island's secrets.

```bash
npm ci
npm run dev
```

Open the printed URL, normally **http://localhost:5173/play/nobu/**. `npm run build` creates the
static production build in `dist/`; `npm test` runs the automated checks and `npm run lint` runs ESLint.

`node tools/playtest.mjs [physics|respawn|tutorials|framing|markers|layout|attacks]` is a headless playtest
harness: it starts the dev server, turns rendering off, steps the simulation at 60 Hz and prints jump
distances, respawn times, tutorial order, boss arena framing, layout checks and, for every boss attack
(`attacks`), marker ring width, projectile size and Nobu's height in pixels as JSON, with
screenshots in `tools/_raw/playtest/`. It needs Playwright with a Chromium it can launch, which is
not a dependency of this repo.

## Controls

Play on the keyboard, on any standard-mapping gamepad (Xbox, PlayStation or Switch Pro buttons
by position) or by touch, with no setup. Plug a pad in at any time; the last device used decides
whether on-screen prompts show keys, pad buttons or the on-screen buttons. Touch has its own section below.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Move | WASD / Arrows | Left stick / D-pad |
| Look around (camera peek) | — | Right stick |
| Jump; press again for Double Jump | Space | A |
| Bite | J / Shift | X / RB |
| Slide on ground; Belly Flop in air | K / Ctrl | B / LB / LT / RT |
| Mega Bark, once unlocked | L / E | Y |
| Clown Collar air dash, when equipped | Q / U | LT |
| Pause / resume | Esc / P | Start (B also resumes) |
| Menus: move, confirm, back | Arrows or W/S, Enter or Space, Esc (Backspace) | D-pad or left stick, A, B |
| Island map: open the highlighted sign | Space / Enter | A |
| Island atlas: play the selected stage | Space / Enter | A |
| God Mode on/off during play | 9 9 (twice quickly) | — |
| Send feedback (hub players; the game freezes while the window is open) | N N (twice quickly) · Pause: SEND FEEDBACK | Pause: SEND FEEDBACK |
| Island atlas: time trial on a beaten level | T | Y |
| Island atlas: Box Gauntlet on its unlocked host level | G | RB |
| Island atlas: toggle Smog Remix after the Queen | R | RT |
| Map: wardrobe | I | LB |
| Map: Ticket exchange | X | LT |
| Island atlas: Sniffer, once unlocked | L / E | View |
| Exit to the hub | Map: H · any menu: EXIT TO HUB / RETURN TO HUB | Any menu: EXIT TO HUB / RETURN TO HUB |
| Menu on the map, in the Kennel and on results screens | Esc (Backspace on the island map too) | B on the map · Start in the Kennel and on results |
| Island atlas: back to the island map | Backspace | B, then TRAIL JUNCTION |

The map opens on the **Island map** signpost (stages, the Kennel, wardrobe, Ticket exchange, map menu);
its **Island atlas** sign opens the picture map, where the atlas keys above work. Stage selection
offers the same modes (story, time trial, Smog Remix, Box Gauntlet) as a list.

The game over menu, and the menu that Esc opens on the map, in the Kennel and on results screens, offer
**MAIN MENU**, **EXIT TO HUB** (standalone, it opens the hub page), **SETTINGS**, **CONTROLLER SETTINGS**
and **FULL SCREEN**. The title and pause menus are shorter: FULL SCREEN (and, on the title,
the controller settings) is inside **Settings** (Audio, Display, Controls, General). Leaving a level from the pause menu asks first.
The game always fills the browser window; FULL SCREEN switches the browser's full screen on and off
(the item is hidden where the browser does not allow it, and Esc or F11 also leave it; in full
screen, Esc only leaves full screen). CONTROLLER SETTINGS lists every action with two keyboard and
two gamepad slots: pick a slot and press the new key or button to bind it (a key another action of
the same kind uses is swapped; Esc cancels, Delete or pad X clears an extra slot). It also has
vibration on/off, the left stick dead zone and Reset to defaults. Bindings apply at once and are kept
in `localStorage` under `nobu-saviour-dog-controls-v1` (`src/core/controls.js`); the screen itself
always answers to the arrows, Enter, Esc, the D-pad, A and B, so a bad binding can be undone. On-screen
prompts still name the default keys.

Movement is camera-relative. In Scratchpost Canyon's front-facing chase, hold **Down / S** to run
away from the cat. `K` avoids browser shortcuts such as Ctrl+W. With the Clown Collar equipped,
LT spends an available air dash instead of starting a Belly Flop; B/LB/RT remain slide/flop inputs.

The keyboard has two complete hands: the left alone (WASD, Space, Shift bite, Ctrl slide, E bark,
Q dash), or WASD/Arrows with J/K/L/U on the right. Shift stays Bite rather than a run key because
NOBU has no run button; Zoomies (hold Slide) is its sprint.

A jump out of a slide is a **long jump**: hold the stick the way Nobu faces and the slide's speed
carries through the air, fading as it goes (about 15% further than a running jump). It is off in
time trials, Box Gauntlets, Boss Rush and boss fights, whose targets, clocks and patterns were set
without it. The pause menu has a
**MOVES** page listing every move you currently have, and a **RUMBLE** toggle for gamepads. Enemy
kills, boss hits and lost masks freeze the action for a few frames (hitstop); that is also off in
time trials, Boss Rush and Box Gauntlets, so no recorded clock is affected.

Why this pad layout: Jump is the most frequent action, so it sits on A, with Bite, Slide and Bark
on the other face buttons as in classic mascot platformers. Slide is also on LB and both
triggers because three earned moves hold Slide while pressing something else (Zoomies, Moon Jump
with A, Dust Dash with X); a finger holds Slide while the thumb stays on the face buttons. The
camera is authored per section, so the right stick only peeks: it swings the view up to about 30°
and eases back when released, and movement keeps following the authored framing. The mouse does
not look around for the same reason, and so Esc always pauses. A button still held when the game
loads (such as the hub's portal confirm) is ignored until released. Unplugging the pad during
a level, or leaving the window or tab, pauses it. The left stick has a 0.2 radial deadzone by default (CONTROLLER SETTINGS changes it) and the right stick 0.15; held menu
directions repeat after 350 ms, then every 120 ms. The layout lives in `src/core/gamepad.js` and
the prompt rewrites in `src/core/prompts.js`.

### Touch

On a phone or tablet the on-screen controls appear with the first touch and go away when a key or a pad
button is used. They show only while the level takes input; dialogue, menus and maps are tapped directly.

| Action | Touch |
| --- | --- |
| Move | Put a thumb down anywhere on the lower left: the stick appears there. A small push walks, a full push runs |
| Jump, Bite, Slide / Belly Flop | JUMP, BITE, SLIDE |
| Mega Bark; Clown Collar air dash | BARK and DASH, shown once Nobu has them |
| Zoomies | Hold SLIDE |
| Moon Jump, slide-jump, Dust Dash | Roll the thumb from SLIDE onto JUMP or BITE without lifting it: SLIDE stays held |
| Look around (camera peek) | Drag anywhere else on the button side |
| Pause | The pause button in the top corner |
| Dialogue, cutscenes, death card, results | Tap; cutscenes also have a Skip button, results a MENU button |
| Menus, maps, wardrobe, Kennel, Ticket exchange | Tap an item; drag a long list |

- Every finger is followed on its own, so moving, jumping and biting at once works. If a second finger or a palm takes the
  stick, the thumb that had it gets it back when that one lifts. A press is timed like a key,
  so a quick tap still counts, and still makes a short hop, when frames are slow.
- Everything is let go when a touch is cancelled, the page loses focus or is hidden, the phone is turned, or a menu opens.
- **Settings → Controls** has Touch buttons (Automatic, Always, Off), their size (Small, Normal, Large) and their side
  (Right, Left). Off still leaves the pause button to a touch player, so the setting can be reached again.
- Controls and HUD keep clear of a phone's rounded corners, camera cut-out and home bar.
- Prompts name the on-screen buttons. The wooden signs beside a trail are painted for the device in use as the level loads.
- The page does not zoom, scroll or pull to refresh under the thumbs (`src/ui/pageGuards.js` and `touch-action`).
  Held upright the game still plays, and suggests once per visit to turn the phone. FULL SCREEN turns it
  sideways where the browser allows that; Safari on iPhone does not offer full screen to web pages.
- God Mode's quick 9 9 is a switch in Settings → General. The hub's feedback window is in the pause menu.

The layer is `src/ui/touchControls.js` with `touch.css`. It puts what the fingers hold into `src/core/input.js`, so the
game reads one input and never knows which device it came from.

### Picture quality

**Settings → Display → Picture quality** changes only what is drawn, never the simulation (`src/core/graphics.js`).

| Quality | Pixels drawn | Sun shadows | Particles |
| --- | --- | --- | --- |
| High | Up to 1.5 per CSS pixel | 2048 map | All |
| Medium | At most 0.9 million | 1024 map | All |
| Low | At most 0.5 million | Off; the round shadow under each character stays | Half of the decorative ones; warnings are always whole |

**Automatic**, the default, starts at High on a computer, Medium on a phone or tablet, and Low on a phone that reports
little memory. On a phone or tablet, after a few seconds of play slower than about 36 frames a second it goes one step down,
and goes back if that did not help. On a computer it stays at High. Changing the setting applies at once.

### Earned moves

| Earned move | Unlock | Input |
| --- | --- | --- |
| Tail Glide | Mecha Bird | Once out of air jumps, press Jump again and hold it to descend slowly. |
| Zoomies | Big Cat | Slide, then keep holding Slide to sprint. |
| Mega Bark | Evil Cone | L / E / pad Y; opens Bark Rocks and clears Smog Vents. |
| Dust Dash | Roomba Titan | Start a ground slide, then press Bite before the slide ends. Breaks Dust Walls. |
| Moon Jump | Pump Queen | Stand still and hold Slide for **0.6 seconds**. Keep Slide held while pressing Jump; a normal air jump can follow. |

The Champion's Crown adds a third jump. God Mode gives a ground jump plus three air jumps; the
Crown does not add another on top of those.

## Main route and bosses

The story order is **1 → 2 → 3 → 4 → 6 → 5**. Smog Rapids has a level goal instead of a boss.

| Level | Stage | Finish |
| --- | --- | --- |
| 1 | Bark Jungle | Mecha Bird |
| 2 | Scratchpost Canyon | Big Cat |
| 3 | The Cone Factory | Evil Cone |
| 4 | Laundry Day | Roomba Titan |
| 6 | Smog Rapids | Reach the Pipeline; steer and hop a drifting raft. |
| 5 | Pump & Dump Pipeline | Pump Queen |

Bird, Cat, Cone and Titan each have three evolving stages; the Queen has four. Attacks use
animation, sound and arena tells rather than on-screen attack countdowns. A retry in any ordinary
boss fight resumes at the stage Nobu died in. Earned Mega Bark still
works on bosses that explicitly accept it, including while wearing a Wizard Hat.

Deaths inside a boss fight cost no lives. After three deaths the fight gives quiet help (one Sproto
Mask, slightly longer tells and punish windows), which voids that attempt's medals. The three
deaths are counted per stage.

Two optional bonus stages open after the first two bosses: **Roomba Rush** after Bird, and
**Glowworm Grotto** after Cat. Roomba Rush's vacuum drives itself: steer, hop, ram backpacks and
dodge hazards; its Sofa bonus loop is explored on foot. In the Grotto, Lumi lights the route and
recharges at glow nests. Secret warps can reveal these bonus stages early.

## How to play and return visits

- Bite, slide, stomp and Belly Flop through backpacks; free coned dogs and reach Snacks checkpoints.
  Death rolls back pickups and rescues since the checkpoint. A missed-backpack rain at the gate helps
  recover skipped breakables before the boss or goal result.
- Each ordinary stage has a bone board: **Golden** for all counted breakables and all dogs in one run,
  **Good Boy** for reaching the gate with at most three deaths, **Hidden** for its secret, and up to
  three **Snack Bones** at 40/60/80% of the eligible snack supply. Bonus stages omit Snack tiers.
  Later moves unlock optional secrets; they are not required for the ordinary Golden route.
- **Perfect Run** records require all breakables and dogs with zero deaths at the gate. Chomp Chains
  reward quick consecutive hits; a chain of 15 earns a badge. Bones and chain milestones do not add
  Ticket payouts. Good Boy paw routes and Treat Tray sky rounds offer optional rewards; falling out
  of a Treat Tray round loses its haul without costing a life.
- Replay with Dust Dash, Glide, Bark and Moon Jump. Moon platforms are permanent geometry, and some
  rewards require the earned jump height. The Pipeline's Hidden Bone is a post-Queen return reward.
- Five colored bones make their matching ghost paths solid:

  | Bone | Found in | Opens paths in |
  | --- | --- | --- |
  | Red | Glowworm Grotto | Bark Jungle |
  | Blue | Cone Factory fan catwalk | Scratchpost Canyon |
  | Green | Laundry Day | Pipeline and Bark Jungle |
  | Purple | Smog Rapids | Cone Factory |
  | Yellow | Pipeline | Scratchpost Canyon |

Breakable variants include Blue Spheres (Sproto Masks), 1UP heads, Trampolines, Snacks checkpoints,
Cats with a 3–2–1 fuse, explosive Rugs, three-hit Zipped Backpacks, Mystery Backpacks, Lint Roller
and Vacuum Dock switches, and unbreakable Lunchbox steps/arrow launchers. Timed Blink/Fall/Slide/Arrow
boxes, Pump Stones, market platforms, drums, ziplines, fans, conveyors and rising hazards add new routes.

A Sproto Mask absorbs a hit; two give a gold aura; three give about 20 seconds of invincibility.
Normal checkpoints can offer masks, slower hazards and Pity checkpoints after repeated deaths.
That checkpoint assistance is disabled in trials, Remix and Boss Rush.

## Kennel, Box Gauntlets and post-game modes

The Kennel opens after a rescued dog is banked in ordinary progress. Its milestones use unique
rescues across all eight stages:

| Dogs rescued | Unlock |
| --- | --- |
| 8 | Jukebox |
| 16 | Cosmetic Buddy, chosen from rescued breeds |
| 24 | Fur tints |
| 32 | Art gallery |
| 42 | Sniffer hints for missing dogs and Hidden Bones |
| All 54 | Golden Kennel scene |

The Buddy follows ordinary on-foot field play; it does not fight, collect items or appear in bosses,
trials, Remix, Rush, mounted sections or Treat Tray rounds. Five Chomp Chain badges also unlock the
Chomp Gold tint. In the Kennel, use directions to choose, Jump/Enter to select, Bark for Sniffer and
Esc/B to return; on the map, L/E or pad View also opens Sniffer once unlocked.

**Box Gauntlets:** find a Polaroid in a deathless normal visit to L1, L3 or L4 to unlock **Jungle
Crates**, **Assembly Rush** or **Hamper Hop**. Select that host on the map and press G/RB. Earn Clear,
All Boxes and Flawless medals; Flawless requires every counted box and zero deaths. The first eligible
clear pays **5 Tickets once per Gauntlet**, with no repeat-clear farming. Medals also unlock cosmetic
collars, finishes or trails, and cleared courses appear on the Kennel photo wall. God-assisted and
competitive-mode attempts cannot unlock Polaroids or earn Gauntlet records/rewards.

After defeating the Queen:

- **Cone Gauntlet (Boss Rush):** select its map pin and press Jump/Enter. Fight Bird → Cat → Cone →
  Titan → Queen. Masks carry between bosses, deaths clear masks and restart the current boss from
  stage 1, and retries are unlimited without spending lives. Earn a Clear medal, No-Hit medal and
  local best time. Rush provides no field Ticket haul, ordinary bone board or ordinary boss medals.
- **Smog Remix:** select a main level and toggle R/RT before starting. The course is mirrored, field
  enemies use the next difficulty tier, and assistance is disabled. Break every counted backpack and
  rescue every dog in one run, then defeat the retained boss (or finish the Rapids goal) for that
  level's separate Remix Golden Bone. Remix does not overwrite ordinary dog, bone, story or trial
  progress; New Game clears Remix records.

**Reduce motion** (Settings, General) follows the device's setting until the player picks On or Off. It stops
menu and HUD animation and camera shake, dims flashes, and turns fast blinking into a steady light.

**God Mode** is a saved toggle in Settings, General: damage is ignored, falls recover to recent solid ground,
and extra jumps make practice easier. Typing 9 twice quickly switches it on or off during play;
switching it on mid-level marks that run as God-assisted even if it is switched off again. It can still advance ordinary story progress, but cannot earn
Good Boy Bones, Perfect Runs, boss medals, Rush records, Remix Golden Bones, Gauntlet records/rewards,
trial Platinum tags or public scores. Ordinary boss assistance also voids boss medals. Practice trial
bests can remain local, with eligibility tracked separately from clean records. Under the badge, a HITS · DEATHS
tally counts what God Mode absorbed this level (a death is a pit, a crusher, or a hit with no mask
or collar charge left). It resets each level and is never saved or scored.

## Time trials and public-board status

Press T/pad Y on a beaten main level. Trials finish at the boss gate or stage goal, cost no lives
on death, disable gear effects and retain earned story moves. Freeze Packs pause the clock for
1–3 seconds **once per pack per attempt**; dying does not restore consumed time credit. Trials have
Bronze/Silver/Gold tags and an eligible Platinum target.

The current extended L1–3 layouts are **layout 2**; previous layout-1 records are retained separately
as **Classic**. All six main levels keep local bests and support eligible public submissions to
`nobu_trial_time`: variants `1v2`, `2v2`, `3v2`, `4`, `6` and `5`. This client gate must ship only
after the owner confirms the matching hub deployment and the SDK is synchronized; merging server
code alone does not deploy or enable the boards. Classic records remain archived separately.

Client validation floors, in seconds, are:

| Layout | L1 | L2 | L3 | L4 | L6 | L5 |
| --- | --- | --- | --- | --- | --- | --- |
| Classic layout 1 | 15 | 15 | 12 | — | — | — |
| Current layouts | 25.7 | 26 | 20.6 | 24 | 30 | 21 |

The ceiling is 30 minutes. These bounds are separate from medal targets; source values live in
`src/config/trials.js`. Public submission, when enabled, also requires a hub player session and an
eligible run. Standalone times are never uploaded retroactively. Eligible score-queue rows remain
scoped to player and variant, with network retries; an accepted acknowledgement confirms the board
holds that time or a better one.
The map can show Classic records and a total of all six current trial bests once each exists.

Each variant also has a **course number** (`COURSE` in `src/config/trialLayouts.js`), which goes up when a change
to its level can change a time. The variant, its board and its records stay as they are. The number tells whether
another player's ghost ran the same route: a rival with another number is not shown.
`tests/trial-course.test.js` pins a hash of each level (the ground, the walls, the finish and whatever moves,
throws, pushes or chases, but not art or sound) and says what to do when one changes.

### The ghost of your best run

The fastest finished run of each trial is recorded on this device, and the next attempt shows it as a
see-through blue Nobu. Settings → Display → **Time trial ghost** turns it off; runs are still recorded, so turning
it on later shows one at once.

- It is only a picture (`src/game/ghost.js`): it reads the player and the clock and changes neither. It has no
  collision, sound or particles, and medals, records and the public board never see it.
- It follows the trial clock, so it shows where the best run was at this time. Where that run's Freeze Pack
  held the clock, it catches up at up to four times its speed.
- A God Mode run is never kept. A run over five minutes has no ghost.
- It keeps its own best time. A record set before this feature, or on another device, has no ghost until a run is
  finished here, and that first run is kept even if it is slower than the record.
- It fades out close to Nobu and to the camera, so it never covers the way ahead.
- A rival's run can take its place (`rivals` in `src/game/ghost.js`), for this visit only. One that cannot be read or
  ran another course gives way to the own best, which a rival never changes.

### Racing other players' ghosts

On a visit from a hub that keeps ghosts (feature `ghosts.v1`, hub SDK 0.17.0), **Race against** stands under "Time
trial" on the page of a trail. It lists the ghosts of friends and of the best on the board. The rival's name and time
are in the banner at the start, and the results say who was faster. Ghosts give nothing: no Tickets, tags or records.

- The start never waits for the hub. While the rival's run is not here, or cannot be read, the trial shows the own
  best run, or no ghost where this device has none, and the row says which.
- An answer of the hub that comes while a page is open leaves the list where the player has scrolled it. For a moment
  after it a tap counts only for the row that was in its place before.
- The own ghost goes to the hub after the score has its answer, and only if it is faster than the one there. A God Mode
  run and a guest's run are never sent. A ghost that is not taken is not queued: a later fast run sends its own.
- With the ghost switched off none is sent, only the time. One that the hub has already stays there. Where the hub
  takes ghosts, the setting and the page say that the best run goes there with the player's name.
- A new list comes when the page opens and when a trial against a rival starts. If the chosen rival is not in it, the
  hub is asked for his ghost once more. If there is none (he may have blocked the player or been blocked), he is off
  the page and the own best run is back, without a message. If he has only fallen out of the best, he stays chosen.
- Nothing is drawn behind the feedback window. What came meanwhile is shown once it is closed.
- The choice and the lists belong to this visit of this player. They are not saved, and go when the session ends.
- Level 2 has no rivals, because its loose stones lie differently on every visit. Boss arenas have no ghosts at all.
- Without such a hub, or with the ghost switched off, there is no row, and the game is as it was.

The code is `src/hub/ghostRaces.js` (what is asked, chosen and sent) and `src/game/rivalMenu.js` (the row, the page
and the words). `tests/ghostsHub.js` is a pretend hub that answers as `tests/ghosts-contract.json` says, which are the
samples of the hub's contract for this game.

## Saves and New Game

Progress belongs to whoever earned it (`src/core/save.js`):

- **Progress** (unlocks, clears, dogs, bones, trials, medals, Gauntlet claims) is kept by the hub SDK's
  progress store. Play outside the hub keeps it in this browser (`nobu-saviour-dog-progress-v1`). In a
  hub session it belongs to the hub account (`nobu-saviour-dog-progress-v1@<playerId>` plus the account's
  cloud save), so it loads on any device; a new account starts empty and may take over this browser's progress once. Every copy (tabs, devices,
  the cloud) merges and only keeps or improves records.
- **Settings** (volumes, rumble, model, pixels, reduced motion, God Mode) stay with this browser
  (`nobu-saviour-dog-settings-v1`).
- **Device settings** (picture quality, on-screen buttons, ghost on/off) describe this screen, not the player, so
  they have their own key (`nobu-saviour-dog-device-v1`, `src/core/device.js`) and never sync.
- **Ghosts** are one key per trial (`nobu-saviour-dog-ghost-v1:<variant>`, `src/game/ghostStore.js`), usually under
  20 KB each. They are not part of the progress save or its cloud copy, New Game keeps them, and a damaged or
  unknown one counts as no ghost. A ghost is stored only while 64 KB stay free after it, and all of them are deleted
  if the save would not fit otherwise.
- **Hub Tickets** are paid only for clears played inside a hub session (opened from the hub). A clear
  in a standalone tab keeps its local Tickets (and their extra lives) but queues nothing for the hub, so
  a later hub visit does not bank it. A session whose hub is briefly unreachable still queues its clears.
  What is over the hub's limit for the visit or the day waits (up to 100, until the hub's day ends) and goes out
  when there is room. Waiting Tickets keep their keys when they are split, so they are paid exactly once.
- **Wallet and run state** (local Tickets, lives, last level and its misses, equipped gear, the Kennel
  buddy and fur) can go down, so they never sync. Each owner keeps its own copy in this browser
  (`nobu-saviour-dog-local-v1`, or `...@<playerId>` for an account).

This browser's progress moves into an account in one way only: the player says yes to the question under
[Hub account](#hub-account). Then it is merged in, and the copy in this browser stays as it is. The single
save from before (`nobu-saviour-dog-save-v1`, version 3) is only read: it is part of this browser's progress,
and it seeds this browser's settings and wallet once.
Older saves migrate without renaming released dog IDs; previous trial layouts are archived as Classic.
Unreadable data is backed up at `nobu-saviour-dog-save-v1.corrupt`.

On a save that has progress, NEW GAME opens a **Replace story progress?** page first: "Keep my adventure"
goes back, "Start a new adventure" starts over. A fresh save starts at once.

**New Game resets story unlocks, rescues, ordinary bone boards, colors, Remix progress and local Tickets.** It keeps
current/Classic trial records, boss medals, Perfect Runs, Rush records and Gauntlet progress, including
its one-time reward claims. Model/render/audio preferences, God Mode and equipped-item choices also
remain. In a hub account, New Game starts a new playthrough on every device the account plays on. Start with God Mode off when pursuing eligible records.

## Hub account

- **Sign in.** The title and the map's system menu have **SIGN IN** when there is no hub session, **CREATE
  ACCOUNT** for a guest, and nothing for a signed-in player. It is not offered in a level, so no run can be lost.
  The save is stored first, then the page goes to the hub's own sign-in and comes back to the address it had,
  with nothing of the sign-in left in it. Changing one's mind there changes nothing here. Where the browser keeps
  no save, and the hub account does not have all of it either, the game asks **Leave without saving?** before it
  goes, but only when something was played that would be lost (`save.onlyHere()`), or Tickets that the hub has not
  paid yet (`hub.ticketsOnlyHere()`). **Keep playing** has the focus.
- **Leaving for the hub.** **RETURN TO HUB** and **EXIT TO HUB** ask the same question by the same rules, from every
  menu that has them. **Keep playing** goes back to that menu; a paused level is still there.
- **Old progress.** After an arrival from the hub, the title or the map asks whether this browser's progress
  may be added to the account. **Add it** merges it, best of both, and never takes anything
  away from the account (`progressImport` in `src/core/save.js`). It moves no Tickets, sends no trial time, boss or
  reward, and whether a Gauntlet reward was already claimed stays as the account has it.
  **Not mine** is final for this account on this device. **Not now** stores nothing, so the next page
  load asks again. Guests are not asked.
- **The session ends** (time is up, another device took over, signed out). Play goes on without a break. The
  next menu says it once, with the hub's own words and a way to sign in again. "Saved" is only said when the
  last save has arrived. Until the next sign-in no reward and no exchange is sent; what is played stays with the
  account and is there after signing in again. The one exception is a browser that cannot store anything, after a
  sign-out: what is played then is gone when the page is left, also to sign in, and the note says so.
- **Kennel Pup.** With every dog home, the hub gives this pet for the plaza, once per account. It counts from
  the save, so dogs freed earlier or on another device count too. A God Mode run sends nothing itself, but the
  dogs it saved count on the next visit. The game says "earned" only when the hub has confirmed it.

These pages (`src/game/accountPages.js`) open only over the title or the map, never during play, and ignore
every key and tap for their first half second.

## Friends and party trips

Nothing of this shows until the hub switches friends and parties on.

- **In NOBU.** While a signed-in player is here, the page tells the hub every 45 seconds, and friends see "In NOBU".
  Nothing is sent for a guest or on a page opened without the hub.
- **Coming with a party.** NOBU has no shared room. Everyone who travels here plays a run of their own, and the title
  or the map says so in one line. It needs no answer: a tap on it, or any press once it could be read, takes it away,
  and it goes by itself after 8 seconds. Left unread, it comes again on the next title or map. The same line comes when
  the party travels to NOBU while the player is already here.
- **The party goes to another game.** A card names the game and offers **Go** and **Stay here**, which has the focus.
  It opens only over a menu: the title, the map, the pause menu, the finished results, a game over. In a level nothing
  shows until then. **Go** stores the save and leaves like **EXIT TO HUB**. The plaza finds the seat and takes the
  player along. In a pause the card says that the attempt ends. Where the browser keeps no save and something would be
  lost, the game asks first, as it does before signing in. **Stay here** tells the party. Esc and B do the same. If that
  does not reach the hub, it goes out once more with the next heartbeat that does.
- News comes with the SDK's heartbeat, so a card can be up to 45 seconds late. **Go** asks the hub once more whether
  the trip is still on. When it is over, or was answered on another page, the card says so. When the hub session has
  ended, the page hears no more news, and **Go** still leads to the plaza.
- A finger that was already down when the card opened chooses nothing on it. The account pages do the same.

The code is `src/hub/party.js` (the link to the SDK) and `src/game/partyPages.js` (what the player sees).

## Wardrobe and hub items

A Relic earned in another hub game unlocks one NOBU item. Open it from the
title, the map (`I` / LB) or the pause menu. Each slot holds one item. In Ranked, items are cosmetic only.
Items come from the hub session, so the wardrobe says so when NOBU has no hub connection. A production
build needs `VITE_NAKAMA_SERVER_KEY`; under `vite dev`, or when a build is served from `localhost`
(for example from the dev hub's `public/play/nobu/`), NOBU uses the local stack's stock key instead.
A build given a key leaves the stock key out, and fails if a development value is still in `dist/`.

| Item | Slot | Unlocked by | While equipped |
| --- | --- | --- | --- |
| Wizard Hat | Head | Archmage's Crown (Sproto) | Spell Bark: Mega Bark unlocked, longer (9 m vs 6.5 m), wider and faster. Spell Bark does not damage bosses; fights are retained. |
| Wizard Hat II | Head | Breakwater Coin (Sproto Arcade) | Same as the Wizard Hat: Spell Bark, and the same hat mesh. |
| Champion's Crown | Head | Tidebreaker Belt (Sproto Fighter) | Triple jump (one more air jump) and a 1.4x bite radius (0.95 m to 1.33 m). |
| Golden Collar | Neck | Genesis Block Shard (People's Bitcoin) | Absorbs one hit per spawn or checkpoint. Pits still kill. |
| Clown-Nose Collar | Neck | HPOS10I Core (HPOS10I) | One horizontal air dash (3 m) per jump. |

Both Wizard Hats and the Champion's Crown share the head slot, so Nobu wears one of them. Cone's Tip is
NOBU's own Relic, so it unlocks nothing here. Items live in `src/gear/catalog.js`. The Champion's Crown is a
Tripo model (`public/assets/models/nobu_champions_crown.glb`, asset id `model_nobu_champions_crown`). The other
meshes are procedural (`src/player/accessories.js`) until a GLB is added as `public/assets/models/<item id>.glb`
under the asset id `model_<item id>`. Every item keeps its procedural mesh as the fallback when its GLB is missing.

### Items from the other games

Three things won in the hub's other games can be used here. They are not wardrobe gear: the hub keeps
them, and nothing about them is written to the save. The Island map has an **Items** plank beside the
Wardrobe. It lists them with the hub's own names and texts, the player's titles (chosen in the plaza), and
the Kennel Pup, which this game gives for use in others.

| Item | Slot | Won in | Here |
| --- | --- | --- | --- |
| Speed Trail | `trail` | HPOS10I | A look: a ribbon of light behind Nobu. A trail won in the Box Gauntlets is not drawn with it. |
| Racing Stripes | `raft` | Sproto Racer | A look: stripes on the raft. |
| Marina Anchor | `raft` | Sproto Coop Battle | A perk: saves one fall off the raft per level run. |

The Anchor puts Nobu back on the water before the drop. That costs no life, counts as a death for Good Boy
and Perfect, and does not mark the run as assisted. It is off, and not drawn, in time trials, Smog Remix,
Boss Rush, Box Gauntlets and Ranked. Looks stay on everywhere, and a run or a fight with them is tick for
tick the same as without (`tests/shared-same-run.test.js`). What is worn comes with the hub's answer at the
start, so a level never waits for the list; a list that did not load says so and is never shown as empty.

Rows that cannot be chosen (locked, titles, or all of them once the visit has ended) still take the focus, so
that keys and pads can scroll the whole list. Without a hub visit, or once it has ended, the page says how to
come in, and offers **Sign in** where the title does ([Hub account](#hub-account)). That row is the last one:
when the visit ends on the open page, Back keeps its place in the list, and no press counts for half a second.

The code is `src/hub/sharedItems.js` (what is worn, owned and listed), `src/game/itemsMenu.js` (the page),
`src/player/sharedLook.js` and `src/player/marinaAnchor.js`. All three looks are drawn in code until there is
art for them. On a hub without items there is no Items plank and nothing is worn.

## Code map

```
src/
  main.js              boot (+ dev-only test helpers in dev.js)
  game/game.js         renderer, main loop, title/map/cutscene/pause/complete/game-over/ending states
  game/session.js      one level + its boss/goal: checkpoints, lives, masks, stats; Rush and Remix helpers
  game/ghost.js        the time trial ghost: recording, playback and looks; ghostStore.js keeps it on this device
  core/                input.js (keyboard, pad and touch as one input), save.js, device.js (settings of this screen),
                       graphics.js (picture quality)
  world/track.js       spline track: (d, lateral) coordinates, ground spans, ramps, walls, water, meshes
  world/physics.js     AABB solids + track collision for bodies
  world/stage.js       scene, lights + shadows, sky, merged decor (with wind sway), steam/bubble emitters
  world/decor.js       procedural scenery: palms, bushes, ferns, grass, flowers, rocks, yarn, pipes, vats, vents
  levels/              kit.js (authoring helpers) + levels 1–6, boss arenas, bonus stages and Box Gauntlets
  player/              player controller, procedural animator, GLB rig + primitive "classic" Nobu
  camera/camera.js     rail cameras (behind / facing for the chase), arena framing, cinematics, shake
  entities/            breakables, tickets, enemies, dogs, mask, props/interactions, ride.js (vacuum ride
                       hazards), glowworm.js (Lumi), secrets.js (Bark Rocks, Good Boy / colored paths, colored
                       bones, Treat Trays, warp sparkles, Freeze Packs),
                       particles (fx.js: cartoon smoke, explosions, dust, shockwaves)
  bosses/              Mecha Bird, Big Cat (+ chase), Evil Cone, Roomba Titan, Pump Queen, shared boss tech
  art/procedural.js    code-drawn textures for the bonus stages and the newer tutorial icons
  gear/                hub Relic items: catalog, ownership (from hub init), local loadout
  hub/                 hubBridge.js (SDK wrapper, Ticket outbox), scoreQueue.js (offline trial score queue),
                       ghostRaces.js (rivals for time trials; its page is game/rivalMenu.js),
                       feedback.js (adapter for the hub SDK's feedback window: N twice), account.js (signing in,
                       the Kennel Pup); its pages are game/accountPages.js; party.js (friends and party trips;
                       its pages are game/partyPages.js)
  config/              tickets.js (Ticket tuning), trials.js (trial board, bounds, medal targets)
  ui/                  HUD, text boxes, pop-ups, menus (DOM); touchControls.js (on-screen stick and buttons),
                       pageGuards.js (no zoom or scroll under the thumbs)
  audio/               Web Audio engine: recorded music and effects (public/audio), with a synth behind them
  story/script.js      all dialogue, cutscene text, tutorials, death captions
```

## Art pipeline (Higgsfield)

The existing asset library combines Higgsfield concept/image generations, Meshy/Tripo models and procedural
meshes/textures. A saved **Nobu** Element kept the generated Nobu images consistent. Expansion mechanics
also use procedural placeholders; running the game does not require generating new media.

- `public/assets/manifest.json` lists every asset: file, what it's used for, model, job id and full prompt.
- `tools/build_asset_list.py` (+ `tools/asset_list_extra.json`) is the source of truth.
  `python3 tools/process_assets.py [ids]` downloads generations and cuts out backgrounds, then resizes and
  converts them.
- **3D models:**
  - Nobu: Meshy image-to-3D, rigged. Bones are driven procedurally; the Pause/Title menu can switch to the
    primitive "Classic" Nobu.
  - Items, dogs, enemies, bosses and the mask: Tripo image-to-3D from the 2D art.
  - The Champion's Crown: Tripo image-to-3D from its approved concept. The loader scales a model to a set height
    with its base at y = 0 and its front facing +z. A GLB whose front faces elsewhere gets a `rot:AXIS:DEG` op in
    its asset entry (the raw crown faces +x, so it has `rot:y:-90`). The crown loads 0.28 m tall and sits 3 cm
    higher than the procedural one (`CROWN_GLB` in `src/player/accessories.js`) because its band is narrower.
  - Two-legged enemies and the freed dogs: Meshy rigging with walk/dance clips.
- `tools/fix_nobu_eyes.py` retouches the GLB texture: the generator painted extra pupils (a third one, plus a crescent
  on a second eye island). `--cleanup` paints out the leftovers and redraws the right pupil as a clean dot.
- **Your files:** `backpack.webp` (the backpack print) and `mask.avif` (the Sproto face, cut out down to the
  collar) are your source images.
