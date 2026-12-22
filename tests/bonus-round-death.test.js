// R-01: dying inside a bonus round ends the round, and the checkpoint's Tickets, not the round
// entry's, are what the player has. Also R-04 (1UPs where a death is free) and R-10 (the 99 cap).
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Session } from '../src/game/session.js';
import { createChain } from '../src/game/rewards.js';
import { TreatTray } from '../src/entities/secrets.js';
import { rawTicketsForWhole } from '../src/config/tickets.js';
import { audio } from '../src/audio/audio.js';
import { save } from '../src/core/save.js';
import { resetWorld } from './helpers.js';

const ONE = rawTicketsForWhole(1);
beforeEach(() => { resetWorld(); vi.restoreAllMocks(); });

function play({ trial = false, onFoot = false } = {}) {
  const s = Object.create(Session.prototype);
  const player = { pos: new THREE.Vector3(), facing: 0, dead: false, frozen: false, ride: onFoot ? { speed: 12, lift: 3 } : null,
    setRide(r) { this.ride = r; }, spawnAt(p) { this.pos.copy(p); } };
  s.game = { player, state: 'play', session: s, ui: { fade: vi.fn(async () => {}), banner: vi.fn(), setHud() {} },
    camera: { snap() {} }, mask: { snapTo() {} }, fx: { clear() {} } };
  s.stage = s.game.stage = { entities: [], update() {} };
  Object.assign(s, { level: 2, def: {}, trial, phase: 'level', chain: createChain(), seq: 0, fieldRaw: 0, coconutRaw: 0, levelTickets: 0,
    snack: { raw: 0, potential: 0 }, freedIds: new Set(), deathsAtCp: 0, dogsTotal: 0, projectiles: { clear() {} }, setMask() {} });
  s.lifeLine = 0;
  s.tickets = { restored: [], restoreAfter(seq) { this.restored.push(seq); }, clearFlying() {} };
  const tray = { used: false, round: { start: new THREE.Vector3(0, 12, 46), back: new THREE.Vector3(0, 0, 146), floorY: 10, facing: 0, onFoot } };
  s.checkpoint(new THREE.Vector3(0, 0, 100));
  return { s, player, tray };
}
/** The check Session.update makes every frame. */
const floorCheck = (s) => { if (s.bonusRound && !s.busy && !s.game.player.dead && s.game.player.pos.y < s.bonusRound.R.floorY - 4) s._leaveBonusRound(false); };

describe('R-01: death inside a bonus round', () => {
  it('ends the round at the checkpoint with the checkpoint\'s Tickets', async () => {
    const { s, player, tray } = play();
    s.addTickets(5 * ONE, 'field');       // after the checkpoint, before the round
    await s.enterBonusRound(tray);
    s.addTickets(3 * ONE, 'field');
    s.respawn();
    expect(s.bonusRound).toBeNull();
    floorCheck(s);
    await Promise.resolve();
    expect(player.pos.z).toBe(100);
    expect([save.data.tickets, s.levelTickets, s.fieldRaw]).toEqual([0, 0, 0]);
    expect(s.game.ui.banner).not.toHaveBeenCalledWith('BONUS LOST', expect.anything(), expect.anything());
    s.addTickets(5 * ONE, 'field');       // the restored field Tickets again: counted once
    expect([save.data.tickets, s.levelTickets]).toEqual([5, 5]);
    await s.enterBonusRound(tray);        // and the round is open again
    expect(s.bonusRound.tray).toBe(tray);
  });

  it('gives the vacuum back after a death on the sofa loop', async () => {
    const { s, player, tray } = play({ onFoot: true });
    await s.enterBonusRound(tray);
    expect(player.ride).toBeNull();
    s.respawn();
    expect(player.ride).toMatchObject({ speed: 12, lift: 3 });
  });

  it('a round cleared after the checkpoint can be played again when a later death undoes its haul', async () => {
    const { s } = play();
    const stage = { fx: {}, game: s.game, session: s };
    const make = (o) => Object.assign(Object.create(TreatTray.prototype), { stage, used: false, onRespawn: null }, o);
    const entry = make({ exit: false, round: play().tray.round }), exit = make({ exit: true, round: null });
    s.stage.entities.push(entry, exit);
    await s.enterBonusRound(entry);
    exit.used = true;                     // TreatTray.onTouch
    await s._leaveBonusRound(true);
    expect(entry.used).toBe(true);
    s.checkpoint(new THREE.Vector3(0, 0, 150));
    s.respawn();
    expect([entry.used, exit.used]).toEqual([true, true]); // the checkpoint kept that haul

    entry.used = exit.used = false; s.checkpoint(new THREE.Vector3(0, 0, 100));
    await s.enterBonusRound(entry); exit.used = true; await s._leaveBonusRound(true);
    s.respawn();
    expect([entry.used, exit.used]).toEqual([false, false]);
  });

  it('a lost round takes its 1UP\'s life back, as it takes back the haul', async () => {
    const { s, tray } = play();
    for (let i = 0; i < 3; i++) {
      await s.enterBonusRound(tray);
      s.addLife(1);
      await s._leaveBonusRound(false);
    }
    expect(save.data.lives).toBe(4);
    await s.enterBonusRound(tray); s.addLife(1); await s._leaveBonusRound(true);
    expect(save.data.lives).toBe(5);
  });
});

describe('R-04: a 1UP where dying costs no life', () => {
  it('pays one life per 1UP in a time trial, however often the run dies', () => {
    const { s } = play({ trial: true });
    for (let i = 0; i < 4; i++) { s.addLife(1); s.respawn(); }
    expect(save.data.lives).toBe(4);
    s.addLife(1);
    expect(save.data.lives).toBe(5);
    s.checkpoint(new THREE.Vector3(0, 0, 200));
    s.respawn();
    expect(save.data.lives).toBe(5);
  });

  it('leaves story deaths as they are: the 1UP pays for the life the death costs', () => {
    const { s } = play();
    s.addLife(1);
    save.data.lives -= 1; s.respawn();    // onPlayerDeath
    expect(save.data.lives).toBe(4);
  });
});

describe('R-10: the 99-life cap', () => {
  it('rolling back a hundred that gave no life takes none, silently', () => {
    const { s } = play();
    save.data.lives = 99; save.data.tickets = 99; s.lifeLine = 0;
    s.checkpoint(new THREE.Vector3());
    const sound = vi.spyOn(audio, 'play');
    s.addTickets(ONE, 'field');
    expect([s.lifeLine, save.data.lives]).toEqual([1, 99]);
    sound.mockClear(); s.game.ui.banner.mockClear();
    s._undoLifeLinesAbove(0);
    expect(save.data.lives).toBe(99);
    expect(sound).not.toHaveBeenCalled();
    expect(s.game.ui.banner).not.toHaveBeenCalled();
  });

  it('takes back only the lives it gave when the cap is reached half way', () => {
    const { s } = play();
    save.data.lives = 98; save.data.tickets = 0;
    s.lifeLine = 0;
    s.addTickets(300 * ONE, 'field');
    expect(save.data.lives).toBe(99);
    s._undoLifeLinesAbove(0);
    expect(save.data.lives).toBe(98);
  });
});
