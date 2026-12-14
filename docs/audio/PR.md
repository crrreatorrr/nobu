# Audio overhaul: sample engine, music director, §9 mixer, and 30 generated music tracks

This replaces NOBU's synth-only audio with a manifest-driven sample engine and a music director. The synth stays as the fallback for every sound that has no file yet, so nothing goes silent. Gameplay is unchanged; the only timing change is called out below.

## What changed

**Music (30 generated tracks, 60 files, 36 MB, `public/audio/music/`)**
- 12 loops: the levels, the map, the kennel, cutscenes, victory, the ride and the cave.
- The title track, and each boss's p1 and p2 (5 bosses).
- 7 stingers.
- Every loop is cut to whole bars. Its `music: {bpm, beatsPerBar, bars, loopSeconds}` lives in `src/audio/sound_manifest.json`.
- Generation records (prompt, settings, generation id, flow, credits) are in `docs/audio/generation_log.jsonl`. No signed URLs are committed.

**Engine (`src/audio/engine.js`, `spatial.js`, `voices.js`)**
- **Routing:** buses music, ambience, sfx, ui and voice, then one limiter (−6 dB, knee 0, 8:1, 3 ms / 250 ms), then the output stage.
- **Ducks:** keyed, and the deepest one wins.
  - voice −6 dB
  - impact −4 dB
  - stinger −8 dB, 50 ms in, held, 500 ms out
  - The UI bus is never ducked.
  - Final-blow near-silence: music and ambience −30 dB, other SFX −12 dB.
- **Voice caps:** 32 at once (24 on phones), with per-id, group and bus limits. A new sound is admitted first and a victim stolen after, with a 15 ms steal fade and a 25 ms repeat gap.
- **Positional SFX:** at most 8 HRTF panners (off on phones), inverse rolloff with cull distances, and the listener follows the camera.
- **Housekeeping:** pooled nodes and no per-frame allocations.
- **Fallback:** a missing or failed file falls back to the synth once, logged once.

**Music director (`src/audio/director.js`)**
- Transitions land on the next bar line, worked out from the real loop length.
- Boss stages:
  - stage 2 keeps the p1 track and moves it up a semitone on the evolve burst;
  - stage 3 brings p2 in on the next bar with the play offset carried over and a 0.4 s crossfade;
  - the queen adds stage 4, p2 up a semitone.
- Low health: a 4 kHz low-pass plus the shared heartbeat at −8 dB.
- The last hit builds tension, then the final blow hushes the mix, plays the defeat stinger and hands off to victory.
- Pause ducks music, and ambience by −10 dB.
- A dead music stream falls back to the synth.
- `?audiolog=1` logs transitions to `window.__audioLog`.

**MarketClock on game time (Level 5).** The review asked for this.
- **Before:** the platforms stepped on `audio.musicTime()`, the audio clock.
- **Now:** `t += dt × session tempo`. The tempo is ×1.35 while invincible, ×1.08 in a gauntlet, else 1. Those are the same rates the music runs at, so platform timing during play is identical. The music now follows the clock and re-locks on the next bar if it drifts over 30 ms.
- **One difference:** after a pause or hitstop, the platforms resume where they stopped. Before, they jumped ahead to wherever the music had got to.
- **Test:** `tests/music-clock.test.js` checks that the clock gives an identical 600-frame trace with no audio context, a suspended one and a running one. `tests/pipeline-clocks.test.js` checks that gameplay never reads `musicTime`.
- **Browser check:** music stayed within ±21 ms of the clock, and the clock froze during pause.

**Robustness and settings (`audio.js`, `main.js`, `save.js`, `trailMenus.js`)**
- The `AudioContext` is created in try/catch: no audio means a silent game, not a crash.
- Gesture listeners are never removed, any gesture resumes a stopped context, and a gamepad press can unlock audio.
- When the tab is hidden, audio fades out over 50 ms and suspends; it fades back in over 150 ms on return. On iOS the session uses `ambient`, so the silent switch is respected.
- Volume sliders now follow a v² curve, and there's a new Master slider plus Ambience and Mute all. Old saves convert their linear volumes once, so existing players keep the same loudness.

**Call sites**
- 151 gameplay call sites now use manifest ids instead of legacy synth names. The legacy map went from 70 to 14 names; the ones left are allow-listed with a reason in `tests/audio-coverage.test.js`.

**Docs**
- `docs/audio/SOUND_ARCHITECTURE.md` matches the code. It now includes "Deviations from AUDIO_SPEC §9" (the 4 kHz low-health filter, low health defined as mask 0, the 31-bar Level 5 loop) and "Not built yet".

## Checks
- `npm test`: 2107/2107
- `npm run build`: passes; only the existing chunk-size warning
- `npm run lint`: 0 errors; 2 warnings that predate this branch, in `session.js`
- `npm run audio:check`: 62 files, 0 failed
- Browser playtest:
  - The bird boss fight end to end: intro, low health, death, the stage 2 key change, p2 on the bar at stage 3, the final blow, then victory.
  - Level 5: music locked to the clock, including through a pause.

## Budget
- `dist` grows by the 36 MB of music. Nothing loads before the title: sounds load per scope, and the boot scope is 40 requests.
- Streamed music plays from `<audio>` elements; Level 5's track is decoded so it can lock to the clock.

## Still pending (later PRs)
- **403 SFX and ambience sounds:**
  - **Planned:** all 403 are prompted and queued on the ElevenLabs flow. 402 are still to generate (see `docs/audio/gen_plan/README.md`); the low-health heartbeat comes from the shared pack instead, so it's already in this PR.
  - **Blocked:** the account-wide daily generation limit.
  - **Until then:** each one plays its synth fallback.
  - **Landing:** they come on a fresh branch.
- **Streamed `.m4a` loops in Safari** have a small gap at the loop point (AAC priming).
- **Settings changed in another tab** don't reach a tab that's already open.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
