// The hub account in the real game, on the SDK's own fake hub: signing in and changing one's mind, the
// question about this device's progress, every way a session can end, and the pet for a full Kennel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@metaverse/hub-sdk', async () => (await import('./hubNextSdk.js')).mockedSdk());
import { hub as bridge } from '../src/hub/hubBridge.js';
import { PROGRESS_KEY, progressImport, progressModel, save } from '../src/core/save.js';
import { settleClear } from '../src/game/clearSettlement.js';
import { ACCOUNT_TEXT } from '../src/game/accountPages.js';
import { ITEMS_TEXT } from '../src/game/itemsMenu.js';
import { LEVELS, levelDef } from '../src/levels/registry.js';
import { LEVEL_DOGS } from '../src/levels/metadata.js';
import { SAVE_TEXT } from '../src/story/script.js';
import { resetWorld, SESSION_KEY } from './helpers.js';
import { asGame, keysOf, newHub, next, visit } from './hubNext.js';
import { closePage, cutWires, openGame, settle } from './nextGame.js';

const { IMPORT_TEXT, SESSION_ENDED_TEXT } = next;
const T = ACCOUNT_TEXT;
const ME = 'player-1', PUP = 'pet_kennel_pup', GOAL = 'nobu.kennel_complete';
const DOGS = Object.entries(LEVEL_DOGS).flatMap(([id, dogs]) => Object.keys(dogs).map((dog) => `${id}:${dog}`));
const LAST = '1:' + Object.keys(LEVEL_DOGS[1])[0];
const all = (ids) => Object.fromEntries(ids.map((id) => [id, true]));

let hub;
beforeEach(() => { resetWorld(); hub = newHub(); });
afterEach(() => { closePage(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

/** What this browser has from playing without the hub. */
function devicePlay(progress = { beaten: { 1: true, 2: true, 3: true }, seenIntro: true, dogsFreed: all(DOGS.slice(0, 12)) }) {
  save.load();
  Object.assign(save.data, structuredClone(progress), { tickets: 340 });
  save.write();
}
const deviceCopy = () => localStorage.getItem(PROGRESS_KEY);
/** Whatever was sent that could pay or grant something. */
const paid = () => ['tickets.earn', 'session.event', 'score.submit', 'tickets.exchange', 'verse.exchange'].flatMap((rpc) => hub.calls(rpc));
const goals = () => hub.calls('session.event').filter((call) => JSON.stringify(call.body).includes(GOAL));
const fromPlaza = async (opts) => openGame(hub, await hub.enter('nobu', opts), opts);
/** Signs in from the open page, as the player does it, and comes back. */
async function signIn(page, opts = {}) {
  await page.click('SIGN IN');
  return openGame(hub, await hub.signIn(page.went.at(-1), opts), opts);
}
/** A tab that was closed: only what the device keeps is left. */
const closeTab = () => sessionStorage.clear();
/** The player comes back to the tab, and the SDK asks whether the session still runs. */
const asks = () => { hub.advance(61_000); document.dispatchEvent(new Event('visibilitychange')); };
/** Nothing more gets into this browser's storage. */
function noRoom() {
  const real = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(...args) {
    if (this === globalThis.localStorage) throw new DOMException('full', 'QuotaExceededError');
    return real.apply(this, args);
  });
}

/** How often the page had left already, each time the hub had stored a save. Before the page is opened. */
function whenSaved(page) {
  const { rpc } = hub.client, left = [];
  hub.client.rpc = async (id, ...rest) => {
    const answer = await rpc(id, ...rest);
    if (id === 'save.put') left.push(page().went.length);
    return answer;
  };
  return left;
}

/** The clear that brings home the last dog. */
function lastDog(page, { god = false } = {}) {
  save.data.dogsFreed = all(DOGS.filter((id) => id !== LAST));
  save.data.beaten = all([1, 2, 3, 4, 5, 6]);
  save.data.kennel.seenMilestones = all(['jukebox', 'buddy', 'fur', 'gallery', 'sniffer']);
  save.write();
  page.game.state = 'complete';
  const session = { level: 1, def: levelDef(1), game: page.game, godUsed: god, levelTickets: 0, attemptId: null,
    stats: { tickets: 0, broken: 0, breakables: 0, dogs: 1, dogsTotal: 1, freedIds: [LAST], godUsed: god } };
  settleClear(session, 'goal');
  return session;
}
/** The player goes on from the results to the map. */
async function toMap(page) {
  Object.assign(save.data, { seenCh2: true, finished: true, seenFinale: true, secretSeen: true });
  page.game.toMap(1);
  await page.frames(2);
}

describe('signing in', () => {
  it('the title and the map menu offer it on a page without a session, and it leads to the hub\'s sign-in once', async () => {
    const page = await openGame(hub);
    expect(page.rows()).toContain('SIGN IN');
    await toMap(page);
    page.game.openSystemMenu('map');
    expect(page.rows()).toContain('SIGN IN');
    const button = page.button('SIGN IN');
    button.click();
    button.click(); // a second press while the save is still going out
    await settle();
    expect(page.went).toHaveLength(1);
    expect(page.went[0]).toMatch(/^https:\/\/play\.hub\.test\/hub\/#signin=nobu&state=[A-Za-z0-9_-]{43}$/);
  });

  it('comes back to the same address, signed in, with nothing of it left in the address', async () => {
    devicePlay({ beaten: {} });
    const page = await openGame(hub, '#look=left', { search: '?debug=1' });
    const back = await signIn(page);
    expect(back.address()).toBe('/nobu/?debug=1#look=left');
    expect(back.whileLoading).toBe('/nobu/?debug=1#look=left'); // before the art is there, not only after the hub's answer
    expect(bridge.playerId()).toBe(ME);
    expect(save.owner()).toEqual({ kind: 'account', playerId: ME });
    expect(back.rows()).not.toContain('SIGN IN');
    expect(back.rows()).not.toContain('CREATE ACCOUNT');
  });

  it('changing one\'s mind changes nothing: same address, same progress, and it is offered again', async () => {
    devicePlay();
    const before = deviceCopy();
    const page = await openGame(hub, '#look=left');
    const back = await signIn(page, { cancel: true });
    expect(back.address()).toBe('/nobu/#look=left');
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    expect(save.owner()).toEqual({ kind: 'device' });
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
    expect(deviceCopy()).toBe(before);
    expect(back.rows()).toContain('SIGN IN');
    await back.ready();
    expect(back.game.ui.modalOpen).toBe(false);
  });

  it('a ticket in a link from another site starts no visit: it is out of the address, and the save waits for nothing', async () => {
    devicePlay();
    const hold = vi.spyOn(save, 'hold');
    const page = await openGame(hub, await hub.enter('nobu'), { referrer: 'https://elsewhere.example/' });
    expect(page.whileLoading).toBe('/nobu/');
    expect(hold).not.toHaveBeenCalled();
    expect(hub.calls('authenticateCustom')).toEqual([]);
    expect(save.owner()).toEqual({ kind: 'device' });
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
    expect(page.rows()).toContain('SIGN IN');
  });

  it('a guest is offered an account instead, and what he has is saved before he leaves', async () => {
    hub.player('visitor').guest = true;
    const leftWhenSaved = whenSaved(() => page);
    const page = await fromPlaza({ player: 'visitor' });
    expect(page.rows()).toContain('CREATE ACCOUNT');
    expect(page.rows()).not.toContain('SIGN IN');
    save.data.beaten[1] = true;
    save.write(); // in the cloud after 1.5 s, but he leaves at once
    page.game._drawTitleMenu();
    await page.click('CREATE ACCOUNT');
    await settle();
    expect(page.went).toHaveLength(1);
    expect(hub.calls('save.put').at(-1).body.data.beaten).toEqual({ 1: true });
    expect(leftWhenSaved).toEqual([0]); // the page waited for the answer
    expect(sessionStorage.getItem(SESSION_KEY)).toBeTruthy(); // Back in the browser is still the visit
  });

  it('"Back" to a page the browser had kept loads it again after a sign-in; after RETURN TO HUB it goes on as before', async () => {
    const back = () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    let page = await openGame(hub);
    back();
    await page.click('RETURN TO HUB');
    back();
    expect(page.went).toEqual([expect.stringContaining('#from=nobu')]);
    page = await openGame(hub);
    await page.click('SIGN IN');
    back();
    expect(page.went).toEqual([expect.stringContaining('#signin=nobu'), 'reload']);
  });

  it('a sign-in that could not start leaves the game as it was: closing the tab in a level asks again', async () => {
    const page = await openGame(hub);
    vi.spyOn(bridge.sdk, 'signIn').mockImplementation(() => { throw new Error('blocked'); });
    await page.click('SIGN IN');
    expect(page.went).toEqual([]);
    page.game.state = 'play';
    expect(page.game.unloadWarns()).toBe(true);
  });

  describe('in a browser that cannot save', () => {
    const asked = (page) => page.text().includes(T.leaveText);
    /** The intro, the map, and back to the title. */
    async function begun(page) {
      await page.click('Skip scene');
      expect([page.game.state, save.data.seenIntro, save.data.beaten]).toEqual(['map', true, {}]);
      page.game.toTitle();
      await page.frames();
    }
    const played = () => { Object.assign(save.data, { seenIntro: true }); save.data.beaten[1] = true; save.write(); };

    it.each([
      ['the title', async () => 'SIGN IN'],
      ['the map menu', async (page) => { await toMap(page); page.game.openSystemMenu('map'); return 'SIGN IN'; }],
      ['the Items page', async (page) => { await toMap(page); await page.click('Items'); return 'Sign in'; }],
    ])('%s asks before the game is lost, and staying keeps it', async (_, goTo) => {
      noRoom();
      const page = await openGame(hub);
      played();
      const label = await goTo(page);
      await page.click(label);
      await page.click(T.leave); // a second press on the way: the page hears nothing yet
      expect(asked(page)).toBe(true);
      expect(document.activeElement.textContent).toBe(T.goOn);
      await page.ready();
      await page.press('back');
      expect(page.game.ui.modalOpen && asked(page)).toBe(false);
      expect(page.went).toEqual([]);
      expect(save.data.beaten).toEqual({ 1: true });

      await page.click(await goTo(page));
      await page.ready();
      await page.click(T.leave);
      await settle();
      expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
    });

    it.each([
      ['nothing has been played', async () => {}],
      ['only the intro has been seen', async (page) => { await page.click('NEW GAME'); await begun(page); }],
      ['everything was stored while there was room', async () => {}, () => devicePlay()],
      ['a new adventure has only been started', async (page) => { await page.click('NEW GAME'); await page.ready(); await page.click('Start a new adventure'); await begun(page); }, () => devicePlay()],
    ])('it goes at once when %s', async (_, play, before) => {
      before?.();
      noRoom();
      const page = await openGame(hub);
      save.write();
      await play(page);
      expect(save.storageOk()).toBe(false);
      await page.click('SIGN IN');
      await settle();
      expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
    });

    it('it asks when something was played after the room ran out, a time or Tickets alone too', async () => {
      devicePlay();
      const page = await openGame(hub);
      noRoom();
      for (const more of [() => { save.data.beaten[4] = true; }, () => { save.data.tickets += 40; }]) {
        save.load();
        expect(save.onlyHere()).toBe(false);
        more();
        save.write();
        expect(save.onlyHere()).toBe(true);
      }
      await page.click('SIGN IN');
      expect(asked(page)).toBe(true);
      expect(page.went).toEqual([]);
    });

    it('Tickets of a new adventure count alone, however many the old one had', async () => {
      devicePlay();
      noRoom();
      const page = await openGame(hub);
      await page.click('NEW GAME');
      await page.ready();
      await page.click('Start a new adventure');
      await begun(page);
      save.data.tickets += 120; // from a level that was left before the goal
      save.write();
      await page.click('SIGN IN');
      expect(asked(page)).toBe(true);
      expect(page.went).toEqual([]);
    });

    // The hub account has the save as soon as the hub has taken it, and not before.
    describe.each([
      ['a guest', 'CREATE ACCOUNT', async () => { hub.player(ME).guest = true; return fromPlaza(); }, async () => {}],
      ['a player whose session has run out', 'SIGN IN', () => fromPlaza(), async (page) => {
        hub.advance(6 * 3600_000 + 1000);
        asks();
        await page.ready();
        await page.click(T.goOn);
      }],
    ])('%s', (_, label, arrive, then) => {
      let page, down;
      beforeEach(async () => {
        noRoom();
        down = cutWires(hub);
        page = await arrive();
        played();
        await save.flush();
        await then(page);
        page.game.toTitle();
        await page.frames();
      });
      const more = () => { save.data.beaten[2] = true; save.write(); };
      const cut = () => down.add('save.get').add('save.put');

      it.each([
        ['the hub has everything', () => {}],
        ['the hub has everything, but does not answer now', () => { cut(); }],
        ['the hub takes the rest on the way out', () => { more(); }],
        ['the hub did not answer before, but takes it on the way out', async () => { cut(); more(); await save.flush(); down.clear(); }],
      ])('goes at once when %s', async (__, before) => {
        await before();
        await page.click(label);
        await settle();
        expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
        expect(hub.calls('save.put').at(-1).body.data.beaten).toEqual(save.data.beaten);
      });

      it.each([
        ['refused', () => { cut(); }],
        ['not answered at all', () => { const { rpc } = hub.client; hub.client.rpc = (id, ...rest) => (id.startsWith('save.') && down.size ? new Promise(() => {}) : rpc(id, ...rest)); cut(); }],
      ])('is asked when the last save is %s, and staying keeps it', async (__, fail) => {
        fail();
        more();
        await page.click(label);
        await page.game._hubExiting;
        expect(asked(page)).toBe(true);
        expect(page.went).toEqual([]);
        expect(document.activeElement.textContent).toBe(T.goOn);
        await page.ready();
        await page.press('back');
        expect(page.game.unloadWarns()).toBe(false);
        expect(save.data.beaten).toEqual({ 1: true, 2: true });
        // He knows now, and may still go.
        await page.click(label);
        await page.game._hubExiting;
        await page.ready();
        await page.click(T.leave);
        await page.game._hubExiting;
        expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
      });
    });

    // The SDK takes one part of a clear at a time and keeps that one itself. The others are the game's to keep.
    describe('Tickets the hub has not paid', () => {
      let full;
      const fill = () => { full = noRoom(); };
      const clear = async (level, amount) => { const { id, ok } = await bridge.beginAttempt(level); await bridge.bank(id, amount, ok); };
      const ended = async () => { const page = await fromPlaza(); hub.advance(6 * 3600_000 + 1000); asks(); await page.ready(); await page.click(T.goOn); return page; };
      const guest = () => { hub.player(ME).guest = true; return fromPlaza(); };
      const paidOut = () => hub.player(ME).tickets.nobu ?? 0;
      const leave = async (page) => { page.game.toTitle(); await page.frames(); await page.click(page.rows().at(-1)); await page.game._hubExiting; await settle(); };

      it.each([
        ['a clear after the session has run out', 0, async () => { fill(); const page = await ended(); await clear(1, 90); return page; }],
        ['more than one visit pays', 200, async () => { fill(); const page = await guest(); await clear(1, 150); await clear(2, 90); return page; }],
        ['the last part was refused, because another tab was paid first', 200, async () => {
          fill();
          const { rpc } = hub.client;
          let parts = 0;
          hub.client.rpc = async (id, ...rest) => { if (id === 'tickets.earn' && (parts += 1) === 10) await rpc(id, { ...rest[0], key: 'tab' }, ...rest.slice(1)); return rpc(id, ...rest); };
          const page = await guest();
          await clear(1, 200);
          return page;
        }],
        ['more than the visit pays, while the rest of the last visit has no answer yet', 400, async () => {
          const down = cutWires(hub);
          await guest();
          await clear(1, 240);
          down.add('tickets.earn');
          const page = await fromPlaza();
          down.clear();
          fill();
          await clear(2, 205);
          return page;
        }],
      ])('%s: he is asked, and once the browser has room again he is not', async (_, sent, play) => {
        const page = await play();
        await leave(page);
        expect(page.went).toEqual([]);
        expect(page.text()).toContain(T.leaveTickets);
        expect(document.activeElement.textContent).toBe(T.goOn);
        expect(paidOut()).toBe(sent);
        await page.ready();
        await page.click(T.goOn);

        full.mockRestore();
        await clear(3, 10); // the next thing written takes the rest along
        await leave(page);
        expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
      });

      it('a clear whose room the hub has not told yet: he is asked', async () => {
        fill();
        const { rpc } = hub.client;
        let slow = false;
        hub.client.rpc = (id, ...rest) => (slow && id === 'tickets.balance' ? new Promise(() => {}) : rpc(id, ...rest));
        const page = await guest();
        slow = true;
        const { id, ok } = await bridge.beginAttempt(1);
        void bridge.bank(id, 90, ok);
        await settle();
        await leave(page);
        expect([page.went, paidOut()]).toEqual([[], 0]);
        expect(page.text()).toContain(T.leaveTickets);
      });

      it.each([
        ['everything is paid', 90, async () => { fill(); const page = await guest(); await clear(1, 90); return page; }],
        ['the SDK has the rest', 20, async () => { fill(); const page = await ended(); await clear(1, 20); return page; }],
        ['the browser has the rest from before it was full', 110, async () => { const page = await ended(); await clear(1, 90); fill(); await clear(2, 20); return page; }],
        ['the browser has what the visit did not pay', 240, async () => { const page = await guest(); await clear(1, 240); fill(); await bridge.beginAttempt(2); return page; }],
        ['the day pays no more', 1000, async () => {
          for (let n = 0; n < 50; n++) { if (n % 10 === 0) await visit(hub); await asGame(hub, 'tickets.earn', { amount: 20, reason: 'level_end', key: `early-${n}` }); }
          fill();
          const page = await guest();
          await clear(1, 90);
          return page;
        }],
      ])('goes at once when %s', async (_, paid, play) => {
        const page = await play();
        expect(bridge.view().inSession).toBe(true);
        await leave(page);
        expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
        const back = await openGame(hub, await hub.signIn(page.went[0]));
        await back.ready();
        expect(paidOut()).toBe(paid);
      });
    });
  });

  it('a page on the map can ask whether signing in helps: without a session, and once it has ended', async () => {
    let page = await openGame(hub);
    expect(page.game.canSignIn()).toBe(true);
    page = await fromPlaza();
    expect(page.game.canSignIn()).toBe(false);
    hub.advance(6 * 3600_000 + 1000);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(page.game.canSignIn()).toBe(true);
    hub.player('visitor').guest = true;
    page = await fromPlaza({ player: 'visitor' });
    expect(page.game.canSignIn()).toBe(false); // CREATE ACCOUNT is not what an item page needs
  });

  it('the Items page offers it too, without a visit and once it has ended, and lists the items after it', async () => {
    let page = await openGame(hub);
    await toMap(page);
    await page.click('Items');
    expect(page.text()).toContain(ITEMS_TEXT.noVisit[1]);
    await page.click('Sign in');
    page = await openGame(hub, await hub.signIn(page.went[0]));
    await toMap(page);
    await page.click('Items');
    expect(page.text()).toContain('Speed Trail');
    expect(page.button('Sign in')).toBeNull();
    await asGame(hub, 'session.close');
    hub.advance(61_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await page.ready(); // nobody has pressed anything
    expect(page.text()).toContain(ITEMS_TEXT.endedSignIn);
    expect(page.button('Sign in')).not.toBeNull();
  });

  it('while the hub has not answered yet nothing is offered', async () => {
    const page = await openGame(hub);
    bridge.reach = 'pending';
    page.game._drawTitleMenu();
    expect(page.rows()).not.toContain('SIGN IN');
  });

  it('a level has no sign-in: only the title and the map do', async () => {
    const page = await openGame(hub);
    for (const kind of ['kennel', 'complete']) expect(page.game._sysItems(kind).map((it) => it.id)).not.toContain('signin');
    expect(page.game._pauseItems().map((it) => it.id)).not.toContain('signin');
  });

  it('leaving for the hub still closes the session and loads it once', async () => {
    const page = await fromPlaza();
    await page.click('RETURN TO HUB');
    expect(page.went).toEqual(['https://play.hub.test/hub/#from=nobu']);
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });
});

describe('this device\'s progress', () => {
  const question = () => IMPORT_TEXT.question({ accountName: hub.player(ME).name, summary: ['3 levels', '12 dogs'] });
  /** The question is on the screen and listens. */
  async function asked(opts) {
    const page = await fromPlaza(opts);
    await page.ready();
    expect(page.text()).toContain(question());
    return page;
  }

  it('is asked about on the title, in the hub\'s words, with three ways out and the focus on the one that does nothing', async () => {
    devicePlay();
    await asked();
    expect([...document.querySelectorAll('.modal button')].map((el) => el.textContent)).toEqual([IMPORT_TEXT.accept, IMPORT_TEXT.decline, T.later]);
    expect(document.activeElement.textContent).toBe(T.later);
  });

  it('hears no key, click or button for the first half second', async () => {
    devicePlay();
    const page = await fromPlaza({ early: true });
    while (!page.game.ui.modalOpen) await page.frames();
    for (const label of [IMPORT_TEXT.accept, IMPORT_TEXT.decline, T.later]) await page.click(label);
    for (const action of ['confirm', 'back', 'up', 'bite', 'pause']) await page.press(action);
    expect(page.text()).toContain(question());
    expect(document.activeElement.textContent).toBe(T.later);
    expect(hub.calls('account.import_decide')).toHaveLength(0);
    await page.ready();
    await page.press('back');
    expect(page.game.ui.modalOpen).toBe(false);
  });

  it('"Not now" stores nothing: the next visit asks again', async () => {
    devicePlay();
    const stored = () => JSON.stringify(Object.entries(localStorage).filter(([key]) => key.startsWith(PROGRESS_KEY)));
    const page = await asked();
    const before = stored();
    await page.click(T.later);
    expect(page.game.ui.modalOpen).toBe(false);
    expect(stored()).toBe(before);
    expect(save.data.beaten).toEqual({});
    await page.ready();
    expect(page.game.ui.modalOpen).toBe(false); // once a visit
    closeTab();
    await asked();
  });

  it('"Add it" moves the progress and nothing else, says so, and never asks again', async () => {
    devicePlay({ beaten: { 1: true, 2: true, 3: true }, dogsFreed: all(DOGS.slice(0, 12)), gauntlets: { g1: { found: true, firstPaid: true } } });
    const before = deviceCopy();
    const page = await asked();
    await page.click(IMPORT_TEXT.accept);
    await page.ready();
    expect(page.text()).toContain(T.imported);
    await page.click(T.goOn);
    expect(page.rows()).toContain('CONTINUE'); // the title shows it at once
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
    expect(save.data.tickets).toBe(0);
    const stored = hub.calls('save.put').at(-1).body.data;
    expect(stored.beaten).toEqual({ 1: true, 2: true, 3: true });
    expect(stored.gauntlets.g1).toMatchObject({ found: true, firstPaid: false });
    expect(deviceCopy()).toBe(before);
    expect(paid()).toEqual([]); // no Tickets, bosses, times or goal

    closeTab();
    const later = await fromPlaza();
    await later.ready();
    expect(later.game.ui.modalOpen).toBe(false);
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
  });

  it('"Not mine" is final on this device, for this account', async () => {
    devicePlay();
    const page = await asked();
    await page.click(IMPORT_TEXT.decline);
    expect(page.game.ui.modalOpen).toBe(false);
    expect(save.data.beaten).toEqual({});
    closeTab();
    const later = await fromPlaza();
    await later.ready();
    expect(later.game.ui.modalOpen).toBe(false);
    // Somebody else on this device is still asked.
    closeTab();
    const other = await fromPlaza({ player: 'player-2' });
    await other.ready();
    expect(other.rows()).toContain(IMPORT_TEXT.decline);
  });

  it('is added although the hub does not take the save, says that it is still waiting, and gets there on the next visit', async () => {
    devicePlay();
    const down = cutWires(hub);
    const page = await asked();
    down.add('save.put');
    await page.click(IMPORT_TEXT.accept);
    await page.ready();
    expect(page.text()).toContain(T.pending);
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
    expect(hub.calls('save.put')).toHaveLength(0);
    down.clear();
    closeTab();
    const later = await fromPlaza();
    await later.ready();
    expect(later.game.ui.modalOpen).toBe(false);
    expect(hub.calls('save.put').at(-1).body.data.beaten).toEqual({ 1: true, 2: true, 3: true });
    // The account has it now: a device that holds nothing else gets it from there.
    localStorage.clear();
    closeTab();
    await fromPlaza();
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
  });

  // The SDK reads the account's save first.
  it('is not added while the hub cannot be reached at all: it says so, and asks again next time', async () => {
    devicePlay();
    const down = cutWires(hub), before = deviceCopy();
    const page = await asked();
    down.add('save.put').add('save.get');
    await page.click(IMPORT_TEXT.accept);
    await page.ready();
    expect(page.text()).toContain(T.failed);
    expect(save.data.beaten).toEqual({});
    expect(deviceCopy()).toBe(before);
    down.clear();
    closeTab();
    const later = await asked();
    await later.click(IMPORT_TEXT.accept);
    await later.ready();
    expect(later.text()).toContain(T.imported);
    expect(save.data.beaten).toEqual({ 1: true, 2: true, 3: true });
  });

  it('says so when it did not work, changes nothing, and asks again', async () => {
    devicePlay();
    const page = await asked();
    const from = vi.spyOn(progressImport, 'from').mockImplementation(() => { throw new Error('broken'); });
    await page.click(IMPORT_TEXT.accept);
    await page.ready();
    expect(page.text()).toContain(T.failed);
    expect(save.data.beaten).toEqual({});
    from.mockRestore();
    closeTab();
    await asked();
  });

  it('is never asked about during play or over another page, only at the next menu', async () => {
    devicePlay();
    let answer;
    vi.spyOn(save, 'importOffer').mockReturnValue(new Promise((done) => { answer = done; }));
    const page = await fromPlaza();
    page.game.state = 'play';
    page.game.session = null;
    answer({ accountName: 'Player One', summary: [], accept: vi.fn(), decline: vi.fn() });
    await page.ready();
    expect(page.game.ui.modalOpen).toBe(false);
    for (const state of ['pause', 'complete', 'gameover', 'credits', 'cutscene', 'wardrobe', 'kennel']) {
      page.game.state = state;
      expect(page.game.accountTick(), state).toBe(false);
    }
    // On the map, but with something open: the exchange, the stages, the settings.
    await toMap(page);
    expect(page.text()).toContain(IMPORT_TEXT.accept);
    await page.ready();
    await page.click(T.later);
    page.game._account.offer = { accountName: 'Player One', summary: [] };
    page.game.showTrail('stages');
    expect(page.game.accountTick()).toBe(false);
    page.game.dismissTrail();
    page.game.openExchange();
    expect(page.game.accountTick()).toBe(false);
    page.game.exchangeOpen = false;
    page.game._drawMap();
    expect(page.game.accountTick()).toBe(true);
  });

  it('closing it on the map brings the map back', async () => {
    devicePlay();
    const page = await openGame(hub, await hub.enter('nobu'));
    await page.ready();
    page.game._account.offer = null;
    await page.click(T.later);
    await toMap(page);
    expect(page.game.trail.page).toBe('junction');
    page.game._account.offer = { accountName: 'Player One', summary: [], accept: vi.fn(), decline: vi.fn() };
    await page.frames(1);
    await page.ready();
    await page.press('back');
    expect(page.game.trail.page).toBe('junction');
    expect(page.game.state).toBe('map');
  });

  it.each([
    ['a guest', async () => { hub.player(ME).guest = true; return fromPlaza(); }],
    ['an older hub', async () => { hub = newHub(undefined, { features: [] }); return fromPlaza(); }],
    ['a link that did not come from the hub', async () => openGame(hub, await hub.enter('nobu'), { referrer: '' })],
    ['a cloud save that could not be read', async () => { hub.fail('save.get', 'offline', 50); return fromPlaza(); }],
    ['no session', async () => openGame(hub)],
  ])('is not asked about with %s', async (_, open) => {
    devicePlay();
    const page = await open();
    await page.ready();
    expect(page.game.ui.modalOpen).toBe(false);
  });
});

describe('a session that ends', () => {
  const ENDINGS = {
    expired: ['saved', async () => { hub.advance(6 * 3600_000 + 1000); }],
    superseded: ['saved', async () => { await openElsewhere(); }],
    closed: ['saved', async () => { await asGame(hub, 'session.close'); }],
    signed_out: ['device', async () => { await hub.plaza().rpc('account.sign_out'); }],
  };
  /** The player opens the game on another device. */
  async function openElsewhere() {
    const other = hub.page('nobu', { hash: await hub.enter('nobu'), device: 'phone' });
    await next.createHubSdk({ ...other.env }).init('nobu');
  }

  it.each(Object.entries(ENDINGS))('%s: said once at the next menu, never during play, and play goes on', async (reason, [words, end]) => {
    const page = await fromPlaza();
    page.game.state = 'play';
    await end();
    asks();
    await page.ready();
    expect(bridge.sessionOver()?.reason).toBe(reason);
    expect(page.game.ui.modalOpen).toBe(false);
    await toMap(page);
    await page.ready();
    expect(page.text()).toContain(SESSION_ENDED_TEXT[words]);
    expect(document.activeElement.textContent).toBe(T.goOn);
    await page.click(T.goOn);
    await page.ready();
    expect(page.game.trail.page).toBe('junction');
    // The menu keeps the way back in.
    page.game.openSystemMenu('map');
    expect(page.rows()).toContain('SIGN IN');
  });

  it.each(Object.entries(ENDINGS))('%s: what is played after it stays the account\'s and is there after signing in again', async (reason, [, end]) => {
    devicePlay({ beaten: { 6: true } });
    const page = await fromPlaza();
    await page.ready();
    await page.click(IMPORT_TEXT.decline);
    save.data.beaten[1] = true;
    save.write();
    await save.flush();
    await end();
    asks();
    await page.ready();
    expect(save.owner()).toEqual({ kind: 'account', playerId: ME });
    save.data.beaten[2] = true;
    save.write();
    await save.flush();
    // Through the note's own button.
    await page.click(T.signIn);
    expect(page.went).toHaveLength(1);
    const back = await openGame(hub, await hub.signIn(page.went[0]));
    await back.ready();
    expect(save.owner()).toEqual({ kind: 'account', playerId: ME });
    expect(bridge.sessionOver()).toBeNull();
    expect(save.data.beaten).toEqual({ 1: true, 2: true });
    await save.flush();
    expect(hub.calls('save.put').at(-1).body.data.beaten).toEqual({ 1: true, 2: true });
    expect(JSON.parse(deviceCopy()).beaten).toEqual({ 6: true });
  });

  // Then what is played after the end is only in this page. Signing in leaves the page, so the words must say it.
  it.each([
    ['closed', () => SESSION_ENDED_TEXT.saved, { 1: true, 2: true }],
    ['signed_out', () => SAVE_TEXT.endedUnsaved, { 1: true }],
  ])('%s in a browser that cannot save: the words are true of what signing in brings back', async (reason, words, beaten) => {
    noRoom();
    const page = await fromPlaza();
    save.data.beaten[1] = true;
    save.write();
    await save.flush();
    await ENDINGS[reason][1]();
    asks();
    await page.ready();
    expect(page.text()).toContain(words());
    save.data.beaten[2] = true;
    save.write();
    await page.click(T.signIn);
    const back = await openGame(hub, await hub.signIn(page.went[0]));
    await back.ready();
    expect(save.data.beaten).toEqual(beaten);
  });

  it.each([['nothing', false], ['a level', true]])('signed out in a browser that cannot save, %s played since: SIGN IN asks only when it would be lost', async (_, more) => {
    noRoom();
    const page = await fromPlaza();
    save.data.beaten[1] = true;
    save.write();
    await save.flush();
    await ENDINGS.signed_out[1]();
    asks();
    await page.ready();
    await page.click(T.goOn);
    page.game.toTitle();
    await page.frames();
    if (more) save.data.beaten[2] = true;
    save.write();
    await page.click('SIGN IN');
    expect(page.text().includes(T.leaveText)).toBe(more);
    expect(page.went).toHaveLength(more ? 0 : 1);
  });

  it.each([
    ['the note', async () => 'Sign in'],
    ['the title', async (page) => { await page.click(T.goOn); return 'SIGN IN'; }],
    ['the map menu', async (page) => { await page.click(T.goOn); await toMap(page); page.game.openSystemMenu('map'); return 'SIGN IN'; }],
    ['the Items page', async (page) => { await page.click(T.goOn); await toMap(page); await page.click('Items'); return 'Sign in'; }],
  ])('signing in from %s waits until the last save has arrived', async (_, goTo) => {
    const left = whenSaved(() => page);
    const page = await fromPlaza();
    save.data.beaten[1] = true;
    save.write();
    await save.flush();
    await ENDINGS.closed[1]();
    asks();
    await page.ready();
    const label = await goTo(page);
    left.length = 0;
    save.data.beaten[2] = true;
    save.write(); // in the cloud after 1.5 s, but he leaves at once
    await page.click(label);
    await settle();
    expect(page.went).toEqual([expect.stringContaining('#signin=nobu')]);
    expect(hub.calls('save.put').at(-1).body.data.beaten).toEqual({ 1: true, 2: true });
    expect(left).toEqual([0]);
  });

  // Whoever loads the page after a sign-out may be somebody else: he gets this browser's own progress.
  it.each([
    ['expired', 'learned before', { kind: 'account', playerId: ME }, 'saved'],
    ['closed', 'not yet known', { kind: 'account', playerId: ME }, 'saved'],
    ['signed_out', 'learned before', { kind: 'device' }, null],
    ['signed_out', 'not yet known', { kind: 'device' }, 'loaded'],
  ])('%s (%s), then a reload: the right save, and the right words', async (reason, when, owner, words) => {
    devicePlay({ beaten: { 6: true } });
    const page = await fromPlaza();
    await page.ready();
    await page.click(IMPORT_TEXT.decline);
    save.data.beaten[1] = true;
    save.write();
    await save.flush();
    await ENDINGS[reason][1]();
    if (when === 'learned before') { asks(); await page.ready(); }
    const again = await openGame(hub, page.address());
    await again.ready();
    expect(save.owner()).toEqual(owner);
    expect(save.data.beaten).toEqual(owner.kind === 'account' ? { 1: true } : { 6: true });
    if (words) expect(again.text()).toContain(SESSION_ENDED_TEXT[words]);
    else expect(again.game.ui.modalOpen).toBe(false);
    again.game.closeAccountPage();
    expect(again.rows()).toContain('SIGN IN');
  });

  it('does not say "saved" while the last save has not arrived', async () => {
    const down = cutWires(hub), page = await fromPlaza();
    down.add('save.put').add('save.get');
    save.data.beaten[1] = true;
    save.write();
    await save.flush();
    hub.advance(6 * 3600_000 + 1000);
    asks();
    await page.ready();
    expect(page.text()).toContain(SESSION_ENDED_TEXT.device);
  });

  it('the exchange says why it is closed, and nothing is written down or sent', async () => {
    hub.player(ME).tickets.nobu = 50;
    const page = await fromPlaza();
    hub.advance(6 * 3600_000 + 1000);
    asks();
    await page.ready();
    await page.click(T.goOn);
    await toMap(page);
    page.game.dismissTrail();
    page.game.openExchange();
    expect(page.text()).toContain(SESSION_ENDED_TEXT.saved);
    expect(document.querySelector('[data-exchange="confirm"]').disabled).toBe(true);
    await bridge.exchange(10);
    expect(bridge.view().pending).toBeNull();
    expect([...hub.calls()].filter((call) => call.rpc.includes('exchange'))).toEqual([]);
  });

  describe('with the exchange open', () => {
    const closed = () => document.querySelector('[data-exchange="confirm"]').disabled;
    const endNow = async (page) => { await asGame(hub, 'session.close'); asks(); await page.ready(); };
    const status = () => document.querySelector('.exchange-panel').textContent;
    async function atExchange() {
      hub.player(ME).tickets.nobu = 50;
      const page = await fromPlaza();
      await toMap(page);
      page.game.dismissTrail();
      page.game.openExchange();
      return page;
    }
    async function openAgain(page) {
      await page.click('Back');
      page.game.dismissTrail();
      page.game.openExchange();
    }

    it.each([
      ['went through', 'Exchanged', null],
      ['was refused', 'Exchange failed.', { error: 'insufficient_tickets' }],
    ])('says why it closes, also when an exchange before that %s', async (_, before, refusal) => {
      const page = await atExchange();
      if (refusal) hub.fail('tickets.exchange', refusal);
      await page.click('EXCHANGE');
      expect(status()).toContain(before);
      expect(closed()).toBe(false);
      await endNow(page); // nobody has pressed anything since
      for (let i = 0; i < 2; i++) {
        expect(status()).toContain(SESSION_ENDED_TEXT.saved);
        expect(status()).not.toContain(before);
        expect(closed()).toBe(true);
        await openAgain(page);
      }
    });

    it('an exchange that is only answered after the end still says that it went through', async () => {
      const page = await atExchange();
      hub.fail('tickets.exchange', 'lost_answer');
      await page.click('EXCHANGE');
      expect(status()).toContain('Exchange pending');
      await endNow(page);
      expect(status()).toContain('Exchange pending');
      await openAgain(page); // asks again under the same key
      await settle();
      expect(bridge.view().pending).toBeNull();
      expect(status()).toContain('Exchanged. ' + SESSION_ENDED_TEXT.saved);
      expect(closed()).toBe(true);
      expect(hub.player(ME).tickets.nobu).toBe(40);
    });
  });
});

describe('every dog home', () => {
  const earned = 'You earned Kennel Pup.';
  const owned = (player = ME) => hub.player(player).items.filter((id) => id === PUP);
  const full = () => ({ beaten: all([1, 2, 3, 4, 5, 6]), seenIntro: true, dogsFreed: all(DOGS) });

  it('gives the pup once, and says so at the next menu', async () => {
    const page = await fromPlaza();
    lastDog(page);
    await settle();
    await page.ready();
    expect(page.game.ui.modalOpen).toBe(false); // the results are still on the screen
    await toMap(page);
    expect(page.text()).toContain(earned);
    expect(owned()).toEqual([PUP]);
    expect(keysOf(hub, 'session.event')).toHaveLength(1);
    // Not again: on the next menu, after a reload, or on the next visit.
    await page.ready();
    await page.click(T.goOn);
    await toMap(page);
    expect(page.game.trail.page).toBe('junction');
    for (const open of [() => openGame(hub, page.address()), async () => { closeTab(); return fromPlaza(); }]) {
      const later = await open();
      await later.ready();
      expect(later.game.ui.modalOpen).toBe(false);
    }
    expect(keysOf(hub, 'session.event')).toHaveLength(1);
  });

  it('says nothing about "earned" before the hub has confirmed it, and tells it on the next visit', async () => {
    const down = cutWires(hub);
    const page = await fromPlaza();
    down.add('session.event');
    lastDog(page);
    await vi.waitFor(() => expect(page.game._account.notes).toHaveLength(1), { timeout: 8000 });
    await toMap(page);
    expect(page.text()).toContain(T.unconfirmed);
    expect(page.text()).not.toContain('earned');
    expect(owned()).toEqual([]);
    await page.ready();
    await page.click(T.goOn);
    // The hub answers again: the next arrival at the map is enough.
    down.clear();
    await toMap(page);
    await vi.waitFor(async () => { await page.frames(1); expect(page.text()).toContain(earned); }, { timeout: 8000 });
    expect(owned()).toEqual([PUP]);
    expect(keysOf(hub, 'session.event')).toHaveLength(1);
  });

  it('a page closed before the hub answered loses nothing: the next visit asks again', async () => {
    const down = cutWires(hub);
    const page = await fromPlaza();
    down.add('session.event');
    lastDog(page);
    await save.flush();
    closeTab();
    localStorage.removeItem('nobu-hub-writes-v2');
    down.clear();
    const later = await fromPlaza();
    await vi.waitFor(async () => { await later.frames(1); expect(later.text()).toContain(earned); }, { timeout: 8000 });
    expect(owned()).toEqual([PUP]);
  });

  it('an answer that got lost is found in the inventory, and nothing is granted twice', async () => {
    const page = await fromPlaza();
    hub.fail('session.event', 'lost_answer');
    lastDog(page);
    await vi.waitFor(() => expect(page.game._account.notes).toHaveLength(1), { timeout: 8000 });
    await toMap(page);
    expect(page.text()).toContain(earned);
    expect(owned()).toEqual([PUP]);
  });

  // The SDK sends what waited while init runs. `init().newItems` names what that gave.
  it('a pup that arrived while the page was starting is told once, and nothing is sent for it', async () => {
    let newItems = [PUP];
    hub = newHub({ ...next, createHubSdk: (env) => { const sdk = next.createHubSdk(env); return { ...sdk, init: async (game) => ({ ...await sdk.init(game), newItems }) }; } });
    hub.player(ME).give(PUP);
    hub.player(ME).save('nobu', { ...progressModel.toCloud(progressModel.empty()), ...full() });
    const page = await fromPlaza();
    await page.ready();
    expect(page.text()).toContain(earned);
    expect(goals()).toEqual([]);
    await page.click(T.goOn);
    await toMap(page);
    await page.ready();
    expect(page.game.trail.page).toBe('junction');
    newItems = [];
    closeTab();
    const later = await fromPlaza();
    await later.ready();
    expect(later.game.ui.modalOpen).toBe(false);
  });

  it('counts dogs that came home before: on another device, or while the game could not tell the hub', async () => {
    hub.player(ME);
    const first = await fromPlaza();
    Object.assign(save.data, full());
    save.write();
    await save.flush();
    expect(first.game._account.due).toBe(false);
    expect(owned()).toEqual([]);
    // Another device: nothing stored there but what the account brings.
    localStorage.clear();
    closeTab();
    const page = await fromPlaza({ device: 'phone' });
    await page.ready();
    expect(page.text()).toContain(earned);
    expect(owned()).toEqual([PUP]);
    // And back on the first one: nothing more is sent.
    const sent = goals().length;
    closeTab();
    const later = await fromPlaza();
    await later.ready();
    expect(later.game.ui.modalOpen).toBe(false);
    expect(goals()).toHaveLength(sent);
  });

  it.each([['on the same page', false], ['on a later visit', true]])('New Game keeps it, and filling the Kennel again %s asks for nothing and says nothing', async (_, later) => {
    let page = await fromPlaza();
    lastDog(page);
    await settle();
    await toMap(page);
    await page.ready();
    await page.click(T.goOn);
    if (later) {
      await save.flush();
      closeTab();
      page = await fromPlaza();
      await page.ready();
    }
    save.reset();
    lastDog(page);
    await settle();
    await toMap(page);
    await page.ready();
    expect(page.game.trail.page).toBe('junction');
    expect(page.game._account.notes).toEqual([]);
    expect(keysOf(hub, 'session.event')).toHaveLength(1);
    expect(owned()).toEqual([PUP]);
  });

  it('a run with God Mode sends nothing itself; what it saved counts on the next visit', async () => {
    const page = await fromPlaza();
    lastDog(page, { god: true });
    await settle();
    await toMap(page);
    await page.ready();
    expect(page.game.trail.page).toBe('junction');
    expect(goals()).toEqual([]);
    await save.flush();
    closeTab();
    const later = await fromPlaza();
    await later.ready();
    expect(later.text()).toContain(earned);
    expect(owned()).toEqual([PUP]);
  });

  it('progress from this device gives it after "Add it", and no other reward', async () => {
    devicePlay(full());
    const page = await fromPlaza();
    await page.ready();
    expect(goals()).toEqual([]);
    await page.click(IMPORT_TEXT.accept);
    await page.ready();
    expect(page.text()).toContain(T.imported);
    await page.click(T.goOn);
    await page.ready();
    expect(page.text()).toContain(earned);
    expect(owned()).toEqual([PUP]);
    expect(paid().filter((call) => !goals().includes(call))).toEqual([]);
  });

  it('a guest gets it too', async () => {
    hub.player('visitor').guest = true;
    const page = await fromPlaza({ player: 'visitor' });
    lastDog(page);
    await settle();
    await toMap(page);
    expect(page.text()).toContain(earned);
    expect(owned('visitor')).toEqual([PUP]);
  });

  it('without a session nothing is sent and nothing is said', async () => {
    const page = await openGame(hub);
    lastDog(page);
    await settle();
    await toMap(page);
    await page.ready();
    expect(page.game.trail.page).toBe('junction');
    expect(hub.calls('session.event')).toEqual([]);
  });

  it('a hub without items promises nothing', async () => {
    hub = newHub(undefined, { features: [] });
    const page = await fromPlaza();
    lastDog(page);
    await vi.waitFor(() => expect(page.game._account.busy).toBe(false), { timeout: 8000 }); // it looks twice
    await toMap(page);
    await page.ready();
    expect(page.game.trail.page).toBe('junction');
  });

  it('after the session has ended it waits, and comes once with the next one', async () => {
    const page = await fromPlaza();
    hub.advance(6 * 3600_000 + 1000);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    lastDog(page);
    await settle();
    await toMap(page);
    await page.ready();
    expect(page.text()).toContain(SESSION_ENDED_TEXT.saved);
    expect(owned()).toEqual([]);
    await page.click(T.signIn);
    const back = await openGame(hub, await hub.signIn(page.went[0]));
    await vi.waitFor(async () => { await back.frames(1); expect(back.text()).toContain(earned); }, { timeout: 8000 });
    expect(owned()).toEqual([PUP]);
  });
});

it('the Kennel is full with the dogs of every level', () => {
  expect(DOGS.length).toBe(Object.values(LEVELS).filter((def) => def.shipped && !def.gauntlet).reduce((n, def) => n + Object.keys(def.dogs || {}).length, 0));
});
