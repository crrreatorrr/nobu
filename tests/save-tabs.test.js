// Two tabs of one browser share the wallet (E-01, R-05): each stores only what it earned or spent
// itself, so an idle or older tab never puts an old wallet back. Also R-06, R-08 and R-09.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_KEY, PROGRESS_KEY, SAVE_KEY, SETTINGS_KEY } from '../src/core/save.js';

const disk = () => JSON.parse(localStorage.getItem(LOCAL_KEY));
const wallet = () => [disk().tickets, disk().lives];
/** Another page of the game: its own copy of the save module over the same storage. */
async function openTab() {
  vi.resetModules();
  const { save } = await import('../src/core/save.js');
  save.load();
  return save;
}
/** The `storage` events the other tabs get after a write. */
const hear = (tab) => { for (const key of [PROGRESS_KEY, SETTINGS_KEY, LOCAL_KEY]) tab.storageChanged(key); };
const mute = (tab) => { tab.data.muted = !tab.data.muted; tab.write(); };

let A, B;
beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem(LOCAL_KEY, JSON.stringify({ tickets: 250, lifeLine: 2, lives: 4, lastLevel: 2 }));
  A = await openTab();
  B = await openTab();
  expect(A).not.toBe(B);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('E-01: a second tab and the wallet', () => {
  it.each([[80, 3], [-120, -2]])('a settings change keeps what the other tab earned or spent (%i Tickets, %i lives)', (tickets, lives) => {
    A.data.tickets += tickets; A.data.lives += lives; A.write();
    mute(B);
    expect(wallet()).toEqual([250 + tickets, 4 + lives]);
    expect([B.data.tickets, B.data.lives]).toEqual([250 + tickets, 4 + lives]);
  });

  it('a settings change does not write the wallet record at all', () => {
    A.write();
    const set = vi.spyOn(Storage.prototype, 'setItem');
    mute(B);
    expect(set.mock.calls.map(([key]) => key)).toContain(SETTINGS_KEY);
    expect(set.mock.calls.map(([key]) => key)).not.toContain(LOCAL_KEY);
    set.mockRestore();
  });

  it('adds up gains and spends from both tabs, in any order', () => {
    A.data.tickets += 80; A.write();
    B.data.tickets -= 50; B.data.lives -= 1; B.write();
    expect(wallet()).toEqual([280, 3]);
    A.data.lives -= 1; A.write();
    B.data.tickets += 5; B.write();
    mute(A); mute(B);
    expect(wallet()).toEqual([285, 2]);
    expect(A.data.tickets).toBe(285);
  });

  it('shows the other tab\'s wallet when its write is heard, and tells the open screen', () => {
    const redraw = vi.fn();
    B.subscribe(redraw);
    A.data.tickets += 80; A.write();
    B.storageChanged(LOCAL_KEY);
    expect(B.data.tickets).toBe(330);
    expect(redraw).toHaveBeenCalledOnce();
    B.storageChanged(LOCAL_KEY);
    expect(redraw).toHaveBeenCalledOnce();
  });

  it('keeps an unsaved gain when the other tab writes first', () => {
    B.data.tickets += 7;
    A.data.tickets -= 200; A.write(); hear(B);
    expect(B.data.tickets).toBe(57);
    B.write();
    expect(wallet()).toEqual([57, 4]);
  });

  it('never stores a negative wallet when both tabs spend the same Tickets', () => {
    A.data.tickets -= 200; A.data.lives -= 3; A.write();
    B.data.tickets -= 200; B.data.lives -= 3; B.write();
    expect(wallet()).toEqual([0, 0]);
  });

  it('a running session keeps its own view, so a checkpoint rollback takes back only its own pickups', () => {
    const run = {};
    B.holdWallet(run);
    B.data.tickets += 30; B.write();             // pause menu, a setting
    A.data.tickets += 80; A.write(); hear(B);
    expect(B.data.tickets).toBe(280);
    B.data.tickets = 250; B.data.lives -= 1;     // death: back to the checkpoint's Tickets
    B.write();
    expect(wallet()).toEqual([330, 3]);
    B.releaseWallet(run);
    expect([B.data.tickets, B.data.lives]).toEqual([330, 3]);
  });

  it('a 1UP hundred paid in each tab is counted, not raised twice by opening a session', () => {
    for (const tab of [A, B]) tab.data.lifeLine = 2; // startingLifeLine of 250
    A.data.tickets += 60; A.data.lifeLine = 3; A.data.lives += 1; A.write();
    B.write();
    expect(disk()).toMatchObject({ tickets: 310, lifeLine: 3, lives: 5 });
    B.data.tickets -= 210; B.data.lifeLine = 1; B.write();
    expect(disk()).toMatchObject({ tickets: 100, lifeLine: 1 });
  });

  it('gear picked in one tab survives a write in the other', () => {
    A.data.loadout = { slots: { head: 'nobu_wizard_hat', neck: null, back: null, body: null } }; A.write();
    mute(B);
    expect(disk().loadout.slots.head).toBe('nobu_wizard_hat');
  });

  it('a Game Over is stored as the new set of lives, once', () => {
    B.holdWallet({});
    B.data.lives = -1; B.write();
    expect(wallet()).toEqual([250, 4]);
    B.data.lives = 4; B.write();
    expect(wallet()).toEqual([250, 4]);
  });

  it('the hub balance replaces the wallet instead of being added to it', () => {
    A.setTickets(500); A.write();
    B.setTickets(500); B.write();
    expect(disk().tickets).toBe(500);
    B.data.tickets += 5; B.write();
    A.setTickets(480); A.write();
    expect(disk().tickets).toBe(480);
  });
});

describe('R-05: NEW GAME in one tab', () => {
  it.each(['heard', 'not heard'])('is not undone by the other tab\'s next save (event %s)', (event) => {
    B.data.tickets += 10; B.data.lives += 2;
    A.reset();
    if (event === 'heard') hear(B);
    mute(B);
    expect(wallet()).toEqual([0, 4]);
    expect([B.data.tickets, B.data.lives]).toEqual([0, 4]);
    B.data.tickets += 6; B.write(); // played after it: counts
    expect(wallet()).toEqual([6, 4]);
  });

  it('is not touched by a level still running in the other tab', () => {
    const run = {};
    B.holdWallet(run);
    B.data.tickets += 40; B.data.lives -= 2; B.write();
    A.reset(); hear(B);
    A.data.tickets += 15; A.write();
    B.data.tickets = 250; B.data.lives -= 1; B.write();
    expect(wallet()).toEqual([15, 4]);
    B.releaseWallet(run);
    expect([B.data.tickets, B.data.lives]).toEqual([15, 4]);
  });

  it('works both ways and across a reload', async () => {
    A.reset(); hear(B);
    B.data.tickets += 20; B.write();
    B.reset();
    mute(A);
    expect(wallet()).toEqual([0, 4]);
    const C = await openTab();
    expect([C.data.tickets, C.data.lives, C.data.playthrough]).toEqual([0, 4, 2]);
  });

  // The browser is full: it still has the wallet of the adventure that was given up.
  it.each([
    ['a level starts', (tab) => { tab.holdWallet({}); }],
    ['another tab is heard', (tab) => { hear(tab); }],
    ['a Boss Rush is stored', (tab) => { tab.write({ progressOnly: true }); }],
    ['a Gauntlet ends', (tab) => tab.withGauntletEnd(() => ({ medals: [] }))],
  ])('in a full browser the old wallet does not come back when %s, nor once there is room', async (_, happens) => {
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    A.reset();
    A.data.tickets += 12; A.data.lives -= 1;
    await happens(A);
    expect([A.data.tickets, A.data.lives]).toEqual([12, 3]);
    expect(wallet()).toEqual([250, 4]);
    full.mockRestore();
    A.write();
    expect(wallet()).toEqual([12, 3]);
    expect(disk().playthrough).toBe(1);
  });
});

describe('stored values', () => {
  it('R-06: a refused settings write still stores the wallet, and is still reported', () => {
    const real = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === SETTINGS_KEY) throw new Error('quota');
      return real.call(this, key, value);
    });
    A.data.tickets = 99; A.write();
    expect(disk().tickets).toBe(99);
    expect(A.storageOk()).toBe(false);
    set.mockRestore();
    A.write();
    expect(A.storageOk()).toBe(true);
  });

  it('a refused wallet write is delivered by the next one that works', () => {
    const real = Storage.prototype.setItem;
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === LOCAL_KEY) throw new Error('quota');
      return real.call(this, key, value);
    });
    A.data.tickets += 9; A.write();
    set.mockRestore();
    B.data.tickets += 1; B.write();
    A.write();
    expect(disk().tickets).toBe(260);
  });

  it.each([[1e9, 99], [-5, 4], [2.5, 2], ['x', 4], [0, 0]])('R-08: stored lives %s load as %i', async (stored, lives) => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ tickets: 1, lives: stored }));
    expect((await openTab()).data.lives).toBe(lives);
  });

  it.each([[1.5, 1], ['ride', 'ride'], ['cave', 'cave'], [6, 6], ['3', 3], ['g1', 1], [null, 1], ['toString', 1]])(
    'R-08, R-09: the last level %s loads as %s', async (stored, level) => {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ tickets: 1, lives: 4, lastLevel: stored }));
      expect((await openTab()).data.lastLevel).toBe(level);
    });

  it('R-09: a bonus stage stays the last level played after a reload', async () => {
    A.data.lastLevel = 'ride'; A.write();
    expect((await openTab()).data.lastLevel).toBe('ride');
  });

  it('a save from before the split seeds both tabs once', async () => {
    localStorage.clear();
    localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 2, tickets: 93, lives: 7, lastLevel: 3 }));
    const C = await openTab(), D = await openTab();
    C.data.tickets += 7; C.write();
    mute(D);
    expect(wallet()).toEqual([100, 7]);
    expect(disk().lastLevel).toBe(3);
  });
});
