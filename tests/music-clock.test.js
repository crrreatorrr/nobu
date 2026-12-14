import { afterEach, expect, it, vi } from 'vitest';
import { audio } from '../src/audio/audio.js';
import { SONGS } from '../src/audio/songs.js';
import { MarketClock } from '../src/entities/market.js';
import * as THREE from 'three';

const original = { ctx: audio.ctx, song: audio.song, songName: audio.songName, rate: audio.rate, muted: audio.muted };
afterEach(() => { Object.assign(audio, original); vi.restoreAllMocks(); });

const marketStage = (session = null, music = 'level5') => ({ theme: { music }, game: { player: { pos: new THREE.Vector3() }, session } });

it('keeps the legacy transport contract, and the market runs on game time across pauses, tempo and respawn', () => {
  const name = Object.keys(SONGS)[0], bpm = SONGS[name].bpm;
  audio.ctx = { currentTime: 10 }; audio.songName = null; audio.rate = 1;
  const start = audio.playMusic(name);
  expect(start).toBe(10.05); expect(audio.playMusic(name)).toBe(start);
  expect(audio.musicTime('other-song')).toBeNull(); // musicTime stays, read-only, for the transport
  const musicTime = vi.spyOn(audio, 'musicTime');
  const session = { invincibleT: 0, def: {} };
  const clock = new MarketClock(marketStage(session, name));
  expect(clock.step).toBe(120 / bpm);
  clock.update(clock.step * 0.5); expect(clock.k).toBe(0);
  clock.update(clock.step * 0.5); expect(clock.k).toBe(1);
  // Paused: the game sends no updates, so the market stands still while the audio clock runs on.
  audio.ctx.currentTime += clock.step * 3;
  clock.update(0); expect(clock.k).toBe(1);
  const before = clock.t; clock.onRespawn(); clock.update(0);
  expect(clock.t).toBe(before);
  // The game tempo (the rates the session gives audio.setRate) comes from the session: invincible ×1.35.
  session.invincibleT = 5;
  clock.update(clock.step / 1.35); expect(clock.k).toBe(2); expect(clock.rate).toBe(1.35);
  session.invincibleT = 0; session.def.gauntlet = true;
  clock.update(clock.step / 1.08); expect(clock.k).toBe(3);
  session.def.gauntlet = false;
  clock.update(clock.step); expect(clock.k).toBe(4);
  expect(clock.t).toBeCloseTo(clock.step * 4, 9);
  expect(musicTime).not.toHaveBeenCalled(); // rule 4: gameplay never reads the audio clock
});

it('advances MarketClock identically with no audio context, a suspended one and a running one', () => {
  audio.songName = null; audio.rate = 1;
  const dts = Array.from({ length: 600 }, (_, i) => [1 / 60, 1 / 30, 0.05, 0, 1 / 144][i % 5]);
  const run = (ctx, startMusic) => {
    audio.ctx = ctx; audio.songName = null;
    if (startMusic) audio.playMusic('level5');
    const session = { invincibleT: 0, def: {} };
    const clock = new MarketClock(marketStage(session));
    const trace = [];
    dts.forEach((dt, i) => {
      if (i === 200) session.invincibleT = 3;
      if (i === 400) session.invincibleT = 0;
      if (ctx?.state === 'running') ctx.currentTime += dt * 3.7; // the audio clock runs at its own pace
      clock.update(dt);
      trace.push(clock.k, clock.t, clock.value('a'));
    });
    return trace;
  };
  const none = run(null, false);
  const suspended = run({ state: 'suspended', currentTime: 0 }, true);
  const running = run({ state: 'running', currentTime: 5 }, true);
  expect(suspended).toEqual(none);
  expect(running).toEqual(none);
  expect(none.at(-3)).toBeGreaterThan(10); // it did advance
});

it('rejoins the music grid after a delayed scheduler instead of shifting the bar phase', () => {
  const name = Object.keys(SONGS)[0];
  audio.ctx = { currentTime: 20 }; audio.songName = null; audio.rate = 1;
  const start = audio.playMusic(name), sixteenth = 60 / SONGS[name].bpm / 4;
  audio.ctx.currentTime = start + sixteenth * 37.4;
  vi.spyOn(audio, '_playStep').mockImplementation(() => {});
  audio._schedule();
  const onGrid = (audio.song.nextTime - start) / sixteenth;
  expect(onGrid).toBeCloseTo(Math.round(onGrid));
  expect(audio.song.nextTime).toBeGreaterThanOrEqual(audio.ctx.currentTime + 0.12);
});

it('applies per-call prop sound volume without changing shared gain or later sounds', () => {
  audio.ctx = {}; audio.muted = false;
  const noise = vi.spyOn(audio, '_noise').mockImplementation(() => {});
  const osc = vi.spyOn(audio, '_osc').mockImplementation(() => {});
  audio.play('explosion', 1, { volume: 0.6 });
  expect(noise.mock.calls[0][1]).toBeCloseTo(0.48);
  expect(osc.mock.calls[0][4]).toBeCloseTo(0.36);
  audio.play('explosion'); expect(noise.mock.calls[1][1]).toBe(0.8);
  audio.play('whirr', 1, { volume: 0.4 }); expect(noise.mock.calls[2][1]).toBeCloseTo(0.08);
  audio.play('roll', 1, { volume: 0.3 }); expect(noise.mock.calls[3][1]).toBeCloseTo(0.09);
});

it('ends a nonloop sting after scheduler lag or a rate change beyond its last note', () => {
  const name = Object.keys(SONGS).find(key => SONGS[key].loop === false);
  audio.ctx = { currentTime: 30 }; audio.songName = null; audio.rate = 1;
  let start = audio.playMusic(name);
  const duration = audio.song.tracks[0].steps.length * 60 / SONGS[name].bpm / 4;
  const play = vi.spyOn(audio, '_playStep').mockImplementation(() => {});
  audio.ctx.currentTime = start + duration + 1; audio._schedule();
  expect(audio.song).toBeNull(); expect(play).not.toHaveBeenCalled();
  start = audio.playMusic(name); audio.ctx.currentTime = start + duration + 1;
  audio.setRate(0.5); expect(audio.song).toBeNull();
});

it('does not schedule a duplicate note in the queued lookahead when the rate changes', () => {
  const name = Object.keys(SONGS)[0];
  audio.ctx = { currentTime: 40 }; audio.songName = null; audio.rate = 1;
  const start = audio.playMusic(name);
  const play = vi.spyOn(audio, '_playStep').mockImplementation(() => {});
  audio.ctx.currentTime = start; audio._schedule();
  const lastQueued = play.mock.calls.at(-1)[2]; play.mockClear();
  audio.ctx.currentTime += 0.02; audio.setRate(0.5); audio._schedule();
  for (const [, , when] of play.mock.calls) expect(when).toBeGreaterThan(lastQueued);
  expect(audio.song.nextTime).toBeGreaterThan(lastQueued);
});


it('compiles and schedules the eight-bar Market song with bounded voices and even-beat pumps', () => {
  audio.ctx = { currentTime: 0 }; audio.songName = null; audio.rate = 1;
  audio.playMusic('level5');
  const song = audio.song, [arp, lead, bass, pump] = song.tracks;
  expect(song.def.bpm).toBe(128);
  const clock = new MarketClock({ theme: { music: 'level5' }, game: { player: { pos: new THREE.Vector3() } } });
  expect(clock.step).toBe(.9375);
  expect(song.tracks.every(track => track.steps.length === 128)).toBe(true);
  expect(Object.values(song.drums).every(pattern => pattern.length === 128)).toBe(true);
  for (const track of song.tracks) for (const step of track.steps) if (step) {
    expect(step.freqs.every(freq => Number.isFinite(freq) && freq > 0)).toBe(true);
    expect(step.len).toBeLessThanOrEqual(16);
  }
  expect(arp.steps.every(Boolean)).toBe(true);
  expect(lead.steps.slice(0, 64).every(step => step === null)).toBe(true);
  expect(lead.steps[64].len).toBe(8); expect(lead.gate).toBe(.9);
  for (let bar = 0; bar < 8; bar++) {
    expect(bass.steps[bar * 16].len).toBe(16);
    for (const beat of [0, 8]) {
      const motif = pump.steps.slice(bar * 16 + beat, bar * 16 + beat + 4);
      expect(motif.every((step, i) => step && (!i || step.freqs[0] > motif[i - 1].freqs[0]))).toBe(true);
    }
  }
  const events = [];
  vi.spyOn(audio, '_osc').mockImplementation((_wave, f0, f1, duration, gain, delay) => {
    expect([f0, f1, duration, gain, delay].every(Number.isFinite)).toBe(true);
    events.push({ start: delay, end: delay + duration, gain });
  });
  vi.spyOn(audio, '_noise').mockImplementation((duration, gain, delay) => {
    events.push({ start: delay, end: delay + duration, gain });
  });
  const stepDuration = 60 / song.def.bpm / 4;
  for (let step = 0; step < 128; step++) audio._playStep(song, step, step * stepDuration, stepDuration);
  // Conservative sum of every overlapping envelope peak, before the existing
  // music bus's maximum0.5 gain and master compressor. No new gain/filter nodes.
  for (const { start } of events) {
    const peak = events.filter(event => event.start <= start && event.end > start).reduce((sum, event) => sum + event.gain, 0);
    expect(peak * .5).toBeLessThan(1);
  }
});
