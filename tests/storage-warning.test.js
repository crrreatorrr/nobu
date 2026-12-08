// NOBU-009: a browser that cannot keep the save (storage full or blocked) says so, once, with a
// banner, and the title's status line carries a note. In a hub session progress still reaches the
// account's cloud save, and the wording says that instead.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game/game.js';
import { save } from '../src/core/save.js';
import { SAVE_TEXT } from '../src/story/script.js';
import { resetWorld } from './helpers.js';

function fakeUi() {
  const screen = document.createElement('div');
  return {
    screen, bannerT: 0,
    setScreen(html) { screen.innerHTML = html; }, clearScreen() { screen.innerHTML = ''; },
    banner: vi.fn(function banner(text, sub, dur) { this.bannerT = dur; }),
    godBadge: vi.fn(),
  };
}

function titleGame() {
  const g = Object.create(Game.prototype);
  Object.assign(g, { ui: fakeUi(), state: 'title', titleMenu: true, titleSel: 0, session: null });
  return g;
}

/** localStorage refuses every write, like a full quota. sessionStorage keeps working. */
function fillLocalStorage() {
  const real = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
    if (this === globalThis.localStorage) {
      const err = new Error('The quota has been exceeded.');
      err.name = 'QuotaExceededError';
      throw err;
    }
    return real.call(this, key, value);
  });
}

const titleNote = (g) => g.ui.screen.querySelector('.trail-hint')?.textContent || '';
const cloud = { async loadSave() { return { data: null, updatedAt: 0 }; }, async writeSave() { return { data: null, updatedAt: 0 }; } };

beforeEach(() => {
  resetWorld();
  save.write(); // storage works again: the last write landed
});
afterEach(() => {
  vi.restoreAllMocks();
  save.release();
});

describe('a save this browser cannot keep (NOBU-009)', () => {
  it('save.storageOk() turns false on a failed write and back once a write lands', () => {
    const seen = [];
    const off = save.onStorage((ok) => seen.push(ok));
    expect(save.storageOk()).toBe(true);
    const full = fillLocalStorage();
    save.write();
    save.write();
    expect(save.storageOk()).toBe(false);
    full.mockRestore();
    save.write();
    expect(save.storageOk()).toBe(true);
    expect(seen).toEqual([false, true]);
    off();
  });

  it('shows one banner and a title note, worded for this browser only', () => {
    const g = titleGame();
    g._watchStorage();
    g._drawTitleMenu();
    expect(g.ui.banner).not.toHaveBeenCalled();
    expect(titleNote(g)).not.toContain(SAVE_TEXT.noteLocal);

    fillLocalStorage();
    save.write();
    expect(g.ui.banner).toHaveBeenCalledTimes(1);
    expect(g.ui.banner).toHaveBeenCalledWith(SAVE_TEXT.banner, SAVE_TEXT.bannerLocal, 4);
    expect(titleNote(g)).toContain(SAVE_TEXT.noteLocal);

    // Later failures, and a page that recovers and fails again, show no second banner.
    g.ui.bannerT = 0;
    save.write();
    vi.restoreAllMocks();
    save.write();
    fillLocalStorage();
    save.write();
    expect(g.ui.banner).toHaveBeenCalledTimes(1);
    g._unwatchStorage();
  });

  it('a hub session says progress still saves to the hub account', async () => {
    save.hold();
    await save.attach(cloud, 'player-1');
    const g = titleGame();
    g._watchStorage();
    fillLocalStorage();
    save.write();
    expect(g.ui.banner).toHaveBeenCalledWith(SAVE_TEXT.banner, SAVE_TEXT.bannerHub, 4);
    expect(titleNote(g)).toContain(SAVE_TEXT.noteHub);
    expect(titleNote(g)).not.toContain(SAVE_TEXT.noteLocal);
    g._unwatchStorage();
  });

  it('a failure found at boot (before the game watches) still shows the banner', () => {
    fillLocalStorage();
    save.write();
    const g = titleGame();
    g._watchStorage();
    expect(g.ui.banner).toHaveBeenCalledTimes(1);
    g._unwatchStorage();
  });

  it('waits for a banner already on screen', () => {
    vi.useFakeTimers();
    try {
      const g = titleGame();
      g.ui.bannerT = 2.4; // "Gear unavailable" at boot
      fillLocalStorage();
      save.write();
      g._watchStorage();
      expect(g.ui.banner).not.toHaveBeenCalled();
      g.ui.bannerT = 0;
      vi.advanceTimersByTime(2600);
      expect(g.ui.banner).toHaveBeenCalledWith(SAVE_TEXT.banner, SAVE_TEXT.bannerLocal, 4);
      g._unwatchStorage();
    } finally {
      vi.useRealTimers();
    }
  });
});
