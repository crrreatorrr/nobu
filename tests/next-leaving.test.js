// RETURN TO HUB and EXIT TO HUB in a browser that cannot save, in the real game on the SDK's fake hub: from every
// menu that has one, the player is asked before something is lost, and whoever stays finds that menu as it was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@metaverse/hub-sdk', async () => (await import('./hubNextSdk.js')).mockedSdk());
import { hub as bridge } from '../src/hub/hubBridge.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { ACCOUNT_TEXT as T, QUIET_MS } from '../src/game/accountPages.js';
import { levelDef } from '../src/levels/registry.js';
import { resetWorld } from './helpers.js';
import { newHub } from './hubNext.js';
import { closePage, cutWires, openGame, settle } from './nextGame.js';

let hub;
beforeEach(() => { resetWorld(); hub = newHub(); });
afterEach(() => { closePage(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

/** Nothing more gets into this browser's storage. */
function noRoom() {
  const real = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(...args) {
    if (this === globalThis.localStorage) throw new DOMException('full', 'QuotaExceededError');
    return real.apply(this, args);
  });
}
const fromPlaza = async (opts) => openGame(hub, await hub.enter('nobu', opts), opts);
const played = () => { Object.assign(save.data, { seenIntro: true, seenCh2: true, seenFinale: true, secretSeen: true }); save.data.beaten[1] = true; save.write(); };
const clear = async (level, amount) => { const { id, ok } = await bridge.beginAttempt(level); await bridge.bank(id, amount, ok); };
const TO_HUB = [expect.stringMatching(/^https:\/\/play\.hub\.test\/hub\/(#from=nobu)?$/)];
const inLevel = (more = {}) => ({ level: 1, def: levelDef(1), stats: { tickets: 0 }, tickets: { collected: 0 }, disposed: false, dispose() { this.disposed = true; }, ...more });

/** Every way to the hub: `open` shows the menu, `go` takes the exit, `stays` says that the menu is there and works. */
const EXITS = [
  ['the title', {
    open: async (page) => { page.game._drawTitleMenu(); },
    go: (page) => page.click('RETURN TO HUB'),
    stays: async (page) => { await page.click('SETTINGS'); expect(page.game.trail.page).toBe('settings'); },
  }],
  ['the map, with its key', {
    open: async (page) => { page.game.toMap(1); await page.frames(2); },
    go: (page) => page.press('hub'),
    stays: async (page) => { expect(page.game.trail.page).toBe('junction'); await page.press('exchange'); expect(page.game.exchangeOpen).toBe(true); },
  }],
  ['the atlas, with its key', {
    open: async (page) => { page.game.toMap(1); page.game.leaveAtlas(); page.game.dismissTrail(); page.game.mapJunction = false; page.game._drawMap(); await page.frames(2); },
    go: (page) => page.press('hub'),
    stays: async (page) => { expect(page.game.trail).toBeNull(); await page.press('exchange'); expect(page.game.exchangeOpen).toBe(true); },
  }],
  ['the map menu', {
    open: async (page) => { page.game.toMap(1); await page.frames(2); page.game.openSystemMenu('map'); },
    go: (page) => page.click('EXIT TO HUB'),
    stays: async (page) => { expect(page.game.trail.page).toBe('junction'); },
  }],
  ['the Kennel', {
    open: async (page) => {
      page.game.state = 'kennel';
      page.game.kennel = { disposed: false, frames: 0, dispose() { this.disposed = true; }, update() { this.frames += 1; }, draw() {}, yard: {} };
      page.game.openSystemMenu('kennel');
    },
    go: (page) => page.click('EXIT TO HUB'),
    stays: async (page) => {
      const { kennel } = page.game, { frames } = kennel;
      await page.frames(1);
      expect([page.game.state, kennel.disposed, kennel.frames]).toEqual(['kennel', false, frames + 1]);
    },
  }],
  ['the results', {
    open: async (page) => {
      Object.assign(page.game, { state: 'complete', completeMode: 'trial', completeT: 9, completeNext: { n: 1, bonus: true } });
      page.game.ui.setScreen('<div class="big-title">RESULTS</div>');
      page.game.openSystemMenu('complete');
    },
    go: (page) => page.click('EXIT TO HUB'),
    stays: async (page) => {
      expect(page.text()).toContain('RESULTS');
      page.game.completeT = 9;
      vi.spyOn(input, 'anyPressed').mockReturnValueOnce(true).mockReturnValueOnce(true);
      await page.frames(1);
      expect(page.game.state).toBe('map');
    },
  }],
  ...[['a level', {}], ['a level that ends with its menu', { rush: true }]].map(([name, more]) => [name, {
    open: async (page) => { Object.assign(page.game, { state: 'pause', session: inLevel(more), pauseSel: 0 }); page.game._pauseActivate({ id: 'leave' }); },
    go: (page) => page.click('Return to hub'),
    stays: async (page) => {
      expect([page.game.state, page.game.session.disposed]).toEqual(['pause', false]);
      vi.spyOn(page.game, 'updatePlay').mockImplementation(() => {});
      await page.click('RESUME');
      expect(page.game.state).toBe('play');
    },
  }]),
  ['GAME OVER', {
    open: async (page) => { Object.assign(page.game, { session: inLevel({ rush: true }), camera: {} }); page.game.gameOver(page.game.session); page.game.goT = 5; },
    go: (page) => page.click('EXIT TO HUB'),
    stays: async (page) => {
      const start = vi.spyOn(page.game, 'startLevel').mockImplementation(() => {});
      expect(page.game.session.disposed).toBe(false);
      await page.click('RETRY LEVEL');
      expect(start).toHaveBeenCalledOnce();
    },
  }],
];

describe.each(EXITS)('leaving for the hub from %s', (_, { open, go, stays }) => {
  const asked = (page) => page.game.ui.modalOpen && page.text().includes(T.hubText);

  it('asks before the game is lost, staying goes on there, and he may still go', async () => {
    noRoom();
    const page = await openGame(hub);
    played();
    await open(page);
    await go(page);
    await page.game._hubExiting;
    expect(asked(page)).toBe(true);
    expect(page.text()).toContain(T.leaveTitle);
    expect(document.activeElement.textContent).toBe(T.goOn);
    await page.click(T.leaveHub); // a second press on the way: the page hears nothing yet
    expect([asked(page), page.went]).toEqual([true, []]);
    await page.ready();
    await page.press('back');
    expect(asked(page)).toBe(false);
    await stays(page);
    expect(save.data.beaten).toEqual({ 1: true });

    if (page.game.trail) page.game.dismissTrail();
    page.game.exchangeOpen = false;
    await open(page);
    await go(page);
    await page.game._hubExiting;
    await page.ready();
    const { session } = page.game;
    await page.click(T.leaveHub);
    await settle();
    expect(page.went).toEqual(TO_HUB);
    if (session?.rush) expect([session.disposed, page.game.session]).toEqual([true, null]);
  });

  it.each([
    ['the browser saves', async () => { const page = await openGame(hub); played(); return page; }],
    ['nothing was played', async () => { noRoom(); return openGame(hub); }],
    ['the account has everything', async () => { noRoom(); const page = await fromPlaza(); played(); return page; }],
  ])('goes at once when %s', async (__, play) => {
    const page = await play();
    await open(page);
    await go(page);
    await page.game._hubExiting;
    expect(asked(page)).toBe(false);
    expect(page.went).toEqual(TO_HUB);
  });
});

describe('leaving for the hub', () => {
  /** An account in a full browser, whose saves no longer reach the hub. */
  async function cutOff(answers) {
    noRoom();
    const down = cutWires(hub);
    if (!answers) { const { rpc } = hub.client; hub.client.rpc = (id, ...rest) => (id.startsWith('save.') && down.size ? new Promise(() => {}) : rpc(id, ...rest)); }
    const page = await fromPlaza();
    down.add('save.put').add('save.get');
    played();
    return { page, down };
  }
  const exit = async (page) => {
    page.game._drawTitleMenu();
    await page.click('RETURN TO HUB');
    await page.game._hubExiting;
  };

  it('is asked about when the last save is refused, and no longer once it has arrived', async () => {
    const { page, down } = await cutOff(true);
    await exit(page);
    expect(page.text()).toContain(T.hubText);
    expect(page.went).toEqual([]);
    await page.ready();
    await page.click(T.goOn);
    down.clear();
    save.write();
    await exit(page);
    expect(page.went).toEqual(TO_HUB);
  });

  it('is asked about when the last save gets no answer at all, and he may go', async () => {
    const { page } = await cutOff(false);
    await exit(page);
    expect(page.text()).toContain(T.hubText);
    await page.ready();
    await page.click(T.leaveHub);
    await page.game._hubExiting;
    expect(page.went).toEqual(TO_HUB);
  });

  it('goes without a question when the save arrives on the way', async () => {
    noRoom();
    const page = await fromPlaza();
    played();
    expect(save.onlyHere()).toBe(true); // it goes out 1.5 s after the last change
    await exit(page);
    expect(page.game.ui.modalOpen).toBe(false);
    expect(page.went).toEqual(TO_HUB);
  });

  it('asks about Tickets the hub has not paid, in words of its own', async () => {
    noRoom();
    const page = await fromPlaza();
    await clear(1, 150);
    await clear(2, 90); // a visit pays 200
    await exit(page);
    expect(page.text()).toContain(T.hubTickets);
    expect(page.went).toEqual([]);
    await page.ready();
    await page.click(T.leaveHub);
    await page.game._hubExiting;
    expect(page.went).toEqual(TO_HUB);
  });

  it('asks, and lets him go, where the browser blocks its storage altogether', async () => {
    for (const name of ['getItem', 'setItem', 'removeItem']) {
      const real = Storage.prototype[name];
      vi.spyOn(Storage.prototype, name).mockImplementation(function blocked(...args) {
        if (this === globalThis.localStorage) throw new DOMException('blocked', 'SecurityError');
        return real.apply(this, args);
      });
    }
    const page = await openGame(hub);
    played();
    await exit(page);
    expect(page.text()).toContain(T.hubText);
    await page.ready();
    await page.click(T.leaveHub);
    await page.game._hubExiting;
    expect(page.went).toEqual(TO_HUB);
  });

  /** From `hold(rpc)` until `open(rpc)` these calls do not reach the hub. Before the page is opened. */
  function slowHub() {
    const { client } = hub, { rpc: real } = client, gates = new Map();
    client.rpc = async (id, ...rest) => { await gates.get(id)?.shut; return real(id, ...rest); };
    return {
      real,
      hold(id) { let open; gates.set(id, { shut: new Promise((done) => { open = done; }), open }); },
      open(id) { gates.get(id).open(); gates.delete(id); },
    };
  }
  const paidOut = () => hub.player('player-1').tickets.nobu ?? 0;

  it('asks about a clear whose room the hub has not told yet, and whoever stays is paid', async () => {
    noRoom();
    const wire = slowHub(), page = await fromPlaza();
    wire.hold('tickets.balance');
    const { id, ok } = await bridge.beginAttempt(1);
    const banked = bridge.bank(id, 180, ok);
    await settle();
    await exit(page);
    expect(page.text()).toContain(T.hubTickets);
    expect([page.went, paidOut()]).toEqual([[], 0]);
    wire.open('tickets.balance');
    await banked;
    expect(paidOut()).toBe(180);
    await page.ready();
    await page.click(T.goOn);
    await exit(page);
    expect(page.went).toEqual(TO_HUB);
  });

  it('asks when the hub refuses, on the way out, the part that it still had', async () => {
    noRoom();
    const wire = slowHub(), page = await fromPlaza();
    wire.hold('tickets.earn');
    wire.hold('save.put');
    const { id, ok } = await bridge.beginAttempt(1);
    const banked = bridge.bank(id, 20, ok);
    await settle();
    // Another tab gets all that this visit pays.
    const { token } = JSON.parse(sessionStorage.getItem('hub:nobu:session'));
    for (let i = 0; i < 10; i++) await wire.real('tickets.earn', { amount: 20, reason: 'level_end', key: `tab-${i}` }, { token });
    save.data.seenIntro = true; // nothing to lose, but it has to be sent
    save.write();
    page.game._drawTitleMenu();
    expect([save.onlyHere(), bridge.ticketsOnlyHere()]).toEqual([false, false]);
    await page.click('RETURN TO HUB');
    wire.open('tickets.earn');
    await banked;
    wire.open('save.put');
    await page.game._hubExiting;
    expect(page.text()).toContain(T.hubTickets);
    expect([page.went, paidOut()]).toEqual([[], 200]);
  });

  it('says nothing of a browser that cannot save where it can, also while the hub is slow', async () => {
    const wire = slowHub(), page = await fromPlaza();
    wire.hold('tickets.balance');
    const { id, ok } = await bridge.beginAttempt(1);
    void bridge.bank(id, 180, ok);
    await settle();
    expect(paidOut()).toBe(0);
    await exit(page);
    expect(page.went).toEqual(TO_HUB);
  });

  it('goes at once when all Tickets are paid', async () => {
    noRoom();
    const page = await fromPlaza();
    await clear(1, 90);
    await exit(page);
    expect(page.went).toEqual(TO_HUB);
    expect(hub.player('player-1').tickets.nobu).toBe(90);
  });

  it('a double press asks once, and the page stays quiet for a moment', async () => {
    noRoom();
    const page = await openGame(hub);
    played();
    page.game._drawTitleMenu();
    const button = page.button('RETURN TO HUB');
    button.click();
    button.click();
    await page.game._hubExiting;
    expect(page.text()).toContain(T.hubText);
    expect(page.game.trail.quietUntil).toBe(performance.now() + QUIET_MS);
    expect(page.went).toEqual([]);
  });
});
