// Friends and party trips in the real game, on the SDK's own fake hub: who is seen as playing NOBU, the line for
// a player who came with a party, and the card when the party goes to another game.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@metaverse/hub-sdk', async () => (await import('./hubNextSdk.js')).mockedSdk());
import { GAME_IDS } from '../vendor/hub-sdk/dist/index.js';
import { hub as bridge } from '../src/hub/hubBridge.js';
import { gameName, party } from '../src/hub/party.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { ACCOUNT_TEXT } from '../src/game/accountPages.js';
import { LINE_READ, LINE_SHOWN, PARTY_TEXT as T } from '../src/game/partyPages.js';
import { resetWorld } from './helpers.js';
import { newHub, next } from './hubNext.js';
import { closePage, cutWires, openGame, settle } from './nextGame.js';
import { lift, pointer } from './pointer.js';

const ME = 'player-1', FRIEND = 'friend';
const COOP = 'Your party is going to Sproto Coop Battle.';
const LINE = 'Your party plays here too. Everyone has their own run.';
const all = (ids) => Object.fromEntries(ids.map((id) => [id, true]));

let hub, later;
beforeEach(() => {
  resetWorld();
  later = 0;
  const now = Date.now;
  vi.spyOn(Date, 'now').mockImplementation(() => now() + later);
  hub = newHub();
});
afterEach(() => { closePage(); party.end(); input.releaseAll(); input.lastDevice = 'keyboard'; vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

const inParty = (others = []) => next.seedSocial(hub, { party: { leader: FRIEND, members: [FRIEND, ME, ...others] } });
const travel = (game = 'sproto-coop-battle') => hub.plaza(FRIEND).rpc('party.travel', { game });
const tripNow = async () => (await hub.plaza(FRIEND).rpc('party.get')).party.travel;
const callOff = () => hub.plaza(FRIEND).rpc('party.travel', { cancel: true });
const seat = async () => (await tripNow())?.seats.find((one) => one.userId === ME).state;
/** The next heartbeat brings the news. The SDK has its own timer for it; coming back to the tab is another way to it. */
async function beat(page) {
  later += 46_000;
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  await page.frames(2);
}
const fromPlaza = async (opts) => openGame(hub, await hub.enter('nobu', opts), opts);
const line = () => document.querySelector('.party-line');
const card = (page) => (page.game.trail?.page === 'party' ? page.text() : null);
const choices = () => [...document.querySelectorAll('.modal.show button')].map((el) => el.textContent);
const focused = () => document.activeElement?.textContent;
/** The half second in which a page nobody asked for hears nothing. */
const listen = (page) => page.frames(35);
function hero() {
  Object.assign(save.data, { beaten: all([1, 2, 3, 4, 5]), seenCh2: true, finished: true, seenFinale: true, secretSeen: true, seenIntro: true });
  save.write();
}
async function key(page, code) {
  for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
  await page.frames(3);
}
/** A controller whose buttons are pressed one after another. The first look at it finds none down. */
async function pad(page, ...buttons) {
  let down = null;
  vi.stubGlobal('navigator', { getGamepads: () => [{ index: 0, id: 'pad', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === down, value: i === down ? 1 : 0 })) }] });
  for (const i of [null, ...buttons.flatMap((button) => [button, null])]) { down = i; await page.frames(4); }
}
async function toMap(page) { hero(); page.game.toMap(1); await page.frames(2); }
/** A level is on, as far as the menus know. */
function level(page, extra = {}) {
  const g = page.game;
  page.game.trail = null;
  g.ui.clearModal();
  g.session = { level: 1, def: { name: 'Bark Jungle' }, phase: 'level', update: vi.fn(), dispose: vi.fn(() => { g.session.disposed = true; }), ...extra };
  g.state = 'play';
  g.updatePlay = vi.fn();
  return g.session;
}
/** He is on the title, and his party leaves for another game. */
async function asked(where = async () => {}, game) {
  inParty();
  const page = await fromPlaza();
  await page.ready();
  await where(page);
  await travel(game);
  await beat(page);
  return page;
}
/** Nothing more gets into this browser's storage, and the hub takes no save. */
function noRoom() {
  const real = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(...args) {
    if (this === globalThis.localStorage) throw new DOMException('full', 'QuotaExceededError');
    return real.apply(this, args);
  });
}

describe('friends see that the player is in NOBU', () => {
  it('from the start, and until the page is gone', async () => {
    next.seedSocial(hub, { others: { [FRIEND]: {} } });
    hub.player(FRIEND).befriend(ME);
    const page = await fromPlaza();
    const place = async () => (await hub.plaza(FRIEND).social.friends.list()).find((one) => one.userId === ME).place;
    expect(await place()).toMatchObject({ where: 'game', game: 'nobu' });
    hub.advance(100_000); // less than what makes him go away
    await beat(page);
    hub.advance(100_000);
    expect(await place()).toMatchObject({ where: 'game', game: 'nobu' });
  });

  it('nothing is sent for a guest, on a page of its own, or on a hub without friends', async () => {
    const social = () => ['social.beat', 'party.get', 'party.arrival'].flatMap((rpc) => hub.calls(rpc));
    let page = await openGame(hub);
    await page.ready();
    expect(social()).toEqual([]);

    hub = newHub(next, { player: { guest: true } });
    page = await fromPlaza();
    await page.ready();
    expect(bridge.inSession).toBe(true);
    expect(social()).toEqual([]);

    // From before friends, or with both switches off: no heartbeat, one question at the start, and nothing to see.
    for (const features of [[], ['items.v1']]) {
      resetWorld();
      hub = newHub(next, { features });
      page = await fromPlaza();
      await beat(page);
      await page.ready();
      expect(hub.calls('social.beat')).toEqual([]);
      expect(hub.calls('party.arrival').length).toBeLessThanOrEqual(1);
      expect(line()).toBeNull();
      expect(page.game.trail).toBeFalsy();
    }
  });
});

describe('a player who comes with a party', () => {
  /** The first of two friends who travelled to NOBU. */
  async function arrive(change = (arrival) => arrival) {
    const trip = await next.mockArrival({ game: 'nobu', size: 2 });
    hub = trip.hub;
    const { rpc } = hub.client;
    hub.client.rpc = async (id, ...rest) => {
      const answer = await rpc(id, ...rest);
      return id === 'party.arrival' ? change(answer) : answer;
    };
    return openGame(hub, trip.page.address().slice(trip.page.address().indexOf('#')));
  }

  it('reads one line, which goes by itself and leaves the menu alone', async () => {
    const page = await arrive();
    expect(line().textContent).toBe(LINE);
    expect(line().getAttribute('role')).toBe('status');
    expect(page.game.titleMenu).toBe(true);
    expect(page.game.ui.modalOpen).toBe(false);
    expect(line().contains(document.activeElement)).toBe(false);
    await page.frames(Math.ceil((LINE_SHOWN - 1) / 0.016));
    expect(line()).not.toBeNull();
    await page.frames(Math.ceil(1.2 / 0.016));
    expect(line()).toBeNull();
    await page.ready();
    expect(line()).toBeNull(); // once
  });

  it.each([
    ['a key', (page) => key(page, 'ArrowDown')],
    ['a controller', (page) => pad(page, 13)],
    ['a tap on it', async (page) => {
      const el = line().querySelector('button');
      pointer('pointerdown', el); await page.frames(2); lift(el); await page.frames(2);
    }],
  ])('closes it with %s, and nothing else is chosen', async (_, act) => {
    const page = await arrive();
    await page.frames(Math.ceil((LINE_READ + 0.2) / 0.016));
    expect(line()).not.toBeNull();
    await act(page);
    expect(line()).toBeNull();
    expect(page.game.state).toBe('title');
    expect(page.game.trail).toBeFalsy();
  });

  it('a press right at the start does not take it away unread', async () => {
    const page = await arrive();
    await key(page, 'ArrowDown');
    expect(line()).not.toBeNull();
  });

  it('comes before the question about old progress, never together with it', async () => {
    save.load();
    Object.assign(save.data, { beaten: all([1, 2]), seenIntro: true, tickets: 30 });
    save.write();
    const page = await arrive();
    for (let i = 0; i < 40 && line(); i++) {
      expect(page.game.trail).toBeFalsy();
      await page.frames(20);
    }
    expect(line()).toBeNull();
    await page.ready();
    expect(page.game.trail.page).toBe('account');
    expect(page.text()).toContain(ACCOUNT_TEXT.importTitle);
  });

  it('comes back on the next menu when the player left this one before it could be read', async () => {
    const page = await arrive();
    await page.frames(10);
    expect(line()).not.toBeNull();
    await page.click('NEW GAME');
    expect(page.game.state).not.toBe('title');
    expect(line()).toBeNull();
    await toMap(page);
    expect(line().textContent).toBe(LINE);
    await page.frames(Math.ceil((LINE_READ + 0.2) / 0.016));
    level(page); // read by now
    await page.frames(2);
    expect(line()).toBeNull();
    await toMap(page);
    expect(line()).toBeNull();
  });

  it('a tap closes it for good, also right at the start', async () => {
    const page = await arrive();
    await page.click(LINE);
    await page.ready();
    expect(line()).toBeNull();
  });

  it('is not put up under a loading screen', async () => {
    const page = await arrive();
    await page.click(LINE);
    const entering = vi.spyOn(page.game, 'isEntering').mockReturnValue(true);
    party.arrived = true;
    await page.frames(5);
    expect(line()).toBeNull();
    entering.mockReturnValue(false);
    await page.frames(2);
    expect(line()).not.toBeNull();
  });

  it('also reads it when the party comes after him to NOBU, once', async () => {
    const page = await asked(toMap, 'nobu');
    expect(line().textContent).toBe(LINE);
    expect(card(page)).toBeNull();
    await page.click(LINE);
    await hub.plaza(FRIEND).rpc('portal.enter', { game: 'nobu', travel: (await tripNow()).travelId }); // the same trip has news
    await beat(page);
    expect(party.arrived).toBe(false);
    expect(line()).toBeNull();
  });

  it('also when he was on the way here by himself while his party set out for NOBU', async () => {
    inParty();
    await travel('nobu');
    await fromPlaza(); // through the portal, not with the party
    expect(await seat()).toBe('held');
    expect(line().textContent).toBe(LINE);
  });

  it('is not shown any more when the party has gone on before he could read it', async () => {
    const page = await asked(level, 'nobu');
    expect(party.arrived).toBe(true);
    await travel();
    await beat(page);
    await toMap(page);
    expect(card(page)).toContain(COOP);
    await listen(page);
    await page.press('back');
    await page.frames(3);
    expect(card(page)).toBeNull();
    expect(line()).toBeNull();
  });

  it('says nothing to a player who came alone, or when the trip is over', async () => {
    inParty();
    let page = await fromPlaza();
    await page.ready();
    expect(line()).toBeNull();
    page = await arrive(({ arrival }) => ({ arrival: { ...arrival, state: 'ended', code: 'party_too_small' } }));
    await page.ready();
    expect(line()).toBeNull();
    expect(page.game.trail).toBeFalsy();
  });
});

describe('the party goes to another game', () => {
  it('every other game of the hub has its name, and an unknown one gets neutral words', () => {
    for (const id of GAME_IDS) if (id !== 'nobu') expect(gameName(id), id).not.toBe('another game');
    expect(gameName('sproto-racer')).toBe('Sproto Racer');
    expect(gameName('constructor')).toBe('another game');
  });

  it('a card on the title names the game, and the choice that changes nothing has the focus', async () => {
    const page = await asked();
    expect(card(page)).toContain(COOP);
    expect(choices()).toEqual([T.go, T.stay]);
    expect(focused()).toBe(T.stay);
    expect(card(page)).not.toContain(T.attempt);
  });

  it('it hears nothing for the first half second', async () => {
    const page = await asked();
    await page.press('confirm');
    await page.press('back');
    page.button(T.go).click();
    await settle();
    expect(card(page)).toContain(COOP);
    expect(page.went).toEqual([]);
    expect(await seat()).toBe('held');
  });

  it('a finger that was down before the card could be read does not choose from it', async () => {
    const page = await asked(level);
    const g = page.game;
    const at = { x: 40, y: 200 };
    party.go(await tripNow()); // nothing to ask yet
    g.openPause();
    await page.frames(40);
    pointer('pointerdown', page.button('RESUME'), at);
    await travel('sproto-racer');
    await beat(page);
    await listen(page);
    expect(card(page)).toContain('Sproto Racer');
    lift(g.ui.modal, { under: page.button(T.go), ...at });
    await settle();
    await page.frames(3);
    expect(card(page)).toContain('Sproto Racer');
    expect(page.went).toEqual([]);

    // A click without a press is a screen reader's. A finger that scrolled has not left one behind.
    pointer('pointerdown', page.button(T.stay), at);
    pointer('pointercancel', page.button(T.stay), at);
    page.game.trail.quietUntil = performance.now() + 1;
    await page.frames(2);
    page.button(T.go).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    await settle();
    expect(page.went).toHaveLength(1);
  });

  it('the next tap after such a finger counts', async () => {
    const page = await asked();
    const at = { x: 40, y: 200 }, go = page.button(T.go);
    pointer('pointerdown', go, at);
    await listen(page);
    lift(go, at);
    await settle();
    expect(page.went).toEqual([]);
    pointer('pointerdown', go, at);
    await page.frames(2);
    lift(go, at);
    await settle();
    expect(page.went).toHaveLength(1);
  });

  it.each([
    ['of a screen reader, after the finger has lifted', 1, (go, at) => lift(go, at)],
    ['of a key, while the finger still rests', 0, () => {}],
  ])('a click without a press counts: one %s', async (_, detail, before) => {
    const page = await asked();
    const at = { x: 40, y: 200 }, go = page.button(T.go);
    pointer('pointerdown', go, at);
    await listen(page);
    before(go, at);
    await settle();
    expect(page.went).toEqual([]);
    go.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
    await settle();
    expect(page.went).toHaveLength(1);
  });

  it('Stay here tells the party, closes the card, and it does not come back', async () => {
    const page = await asked(toMap);
    await listen(page);
    await page.press('confirm');
    expect(hub.calls('party.stay').map((call) => call.body)).toHaveLength(1);
    expect(await seat()).toBe('declined');
    expect(page.game.trail.page).toBe('junction'); // the map menu is back
    await beat(page);
    await page.ready();
    expect(card(page)).toBeNull();
    expect(page.went).toEqual([]);

    await travel('sproto-racer'); // the next trip is a new question
    await beat(page);
    expect(card(page)).toContain('Sproto Racer');
  });

  it('a hub that does not hear "Stay here" is not asked for ever, and the card stays closed', async () => {
    const wires = cutWires(hub);
    const page = await asked();
    wires.add('party.stay');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await listen(page);
    await page.press('back');
    await page.ready();
    expect(card(page)).toBeNull();
    expect(page.rows()).toContain('SETTINGS');
  });

  it('a "Stay here" that was lost goes out once more with the next heartbeat that gets through', async () => {
    const wires = cutWires(hub);
    const page = await asked(toMap);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sent = () => hub.calls('party.stay').length;
    wires.add('party.stay').add('social.beat');
    await listen(page);
    await page.press('back');
    wires.delete('party.stay');
    await beat(page);
    expect(sent()).toBe(0);
    wires.delete('social.beat');
    await beat(page);
    expect(sent()).toBe(1);
    expect(await seat()).toBe('declined');
    await beat(page);
    expect(sent()).toBe(1);
    expect(card(page)).toBeNull();
  });

  it.each([
    ['is lost again', async () => { throw new TypeError('Failed to fetch'); }, 2, 'held'],
    ['got through, and only its answer was lost', async (send) => { await send(); throw new TypeError('Failed to fetch'); }, 1, 'declined'],
  ])('it is sent no more than that when it %s', async (_, wire, times, state) => {
    const { rpc } = hub.client;
    let sent = 0;
    hub.client.rpc = (id, ...rest) => {
      if (id !== 'party.stay') return rpc(id, ...rest);
      sent++;
      return wire(() => rpc(id, ...rest));
    };
    const page = await asked(toMap);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await listen(page);
    await page.press('back');
    for (let i = 0; i < 3; i++) await beat(page);
    expect(sent).toBe(times);
    expect(await seat()).toBe(state);
  });

  it('Go stores the save first and then leaves once, to the plaza', async () => {
    const { rpc } = hub.client, order = [];
    let page;
    hub.client.rpc = async (id, ...rest) => {
      const answer = await rpc(id, ...rest);
      if (id === 'save.put') order.push(page?.went.length);
      return answer;
    };
    page = await asked(toMap);
    save.data.tutorials.jump = true;
    save.write();
    order.length = 0;
    await listen(page);
    const go = page.button(T.go);
    go.click();
    go.click();
    await page.frames(3);
    expect(order).toEqual([0]);
    expect(page.went).toHaveLength(1);
    expect(page.went[0]).toMatch(/^https:\/\/play\.hub\.test\/hub\//);
    expect(await seat()).toBe('held'); // the plaza finds it
    expect(hub.player().save('nobu').data.tutorials.jump).toBe(true);
    await beat(page);
    expect(card(page)).toBeNull();
  });

  it.each([
    ['keys', async (page) => { await key(page, 'ArrowUp'); await key(page, 'Enter'); }],
    ['a finger', async (page) => { const el = page.button(T.go); pointer('pointerdown', el); await page.frames(3); lift(el); await page.frames(3); }],
    ['a controller', (page) => pad(page, 12, 0)],
  ])('Go can be chosen with %s', async (_, act) => {
    const page = await asked();
    await listen(page);
    await act(page);
    await settle();
    expect(page.went).toHaveLength(1);
  });

  it('never opens in a level: it waits for the pause, says what is lost, and the pause menu is there after it', async () => {
    const page = await asked(level);
    const g = page.game;
    await page.ready();
    expect(g.state).toBe('play');
    expect(g.updatePlay).toHaveBeenCalled();
    expect(g.ui.modalOpen).toBe(false);
    g.openPause();
    await page.frames(2);
    expect(card(page)).toContain(`${COOP} ${T.attempt}`);
    await listen(page);
    await page.press('back');
    expect(g.state).toBe('pause');
    expect(page.rows()).toContain('RESUME');
    expect(focused()).toBe('RESUME');
    expect(await seat()).toBe('declined');
    expect(g.session.dispose).not.toHaveBeenCalled();
  });

  it('waits in the pause menu until a list, a page or a cutscene is closed', async () => {
    const page = await asked(level);
    const g = page.game;
    g.openPause();
    for (const [key, value, off] of [['pauseMoves', true, false], ['pauseExitSel', 0, null], ['leavingSession', g.session, null]]) {
      g[key] = value;
      expect(g.partyTick(0.016), key).toBe(false);
      g[key] = off;
    }
    for (const state of ['play', 'cutscene', 'wardrobe', 'kennel', 'credits']) {
      g.state = state;
      expect(g.partyTick(0.016), state).toBe(false);
    }
    Object.assign(g, { state: 'complete', completeMode: 'tally', completeNext: { n: 1, bonus: false }, completeT: 99, tallyFinished: false });
    expect(g.partyTick(0.016), 'counting up').toBe(false);
    Object.assign(g, { tallyFinished: true, completeNext: null });
    expect(g.partyTick(0.016), 'the talk after the results').toBe(false);
    g.state = 'map';
    g.exchangeOpen = true;
    expect(g.partyTick(0.016)).toBe(false);
    g.exchangeOpen = false;
    expect(g.partyTick(0.016)).toBe(true);
  });

  it('opens over the results once they are counted up, and staying keeps them', async () => {
    const page = await asked(level);
    const g = page.game;
    Object.assign(g, { state: 'complete', completeMode: 'trial', completeT: 0, completeMinT: 2.3, completeNext: { n: 1, bonus: true } });
    g.ui.setScreen('<div class="big-title">TIME TRIAL</div>', 'dim');
    await page.frames(20);
    expect(card(page)).toBeNull();
    await page.frames(130);
    expect(card(page)).toContain(COOP);
    expect(card(page)).not.toContain(T.attempt);
    await listen(page);
    await page.press('back');
    expect(g.state).toBe('complete');
    expect(g.completeNext).toEqual({ n: 1, bonus: true });
    expect(page.text()).toContain('TIME TRIAL');
  });

  it('Go from the results keeps what the ending would have stored, and Go from a game over gives the lives back', async () => {
    let page = await asked(level);
    let g = page.game;
    Object.assign(g, { state: 'complete', completeMode: 'trial', completeT: 3, completeMinT: 2.3, completeNext: { n: 3, bonus: false } });
    await page.frames(2);
    await listen(page);
    await page.click(T.go);
    await settle();
    expect(page.went).toHaveLength(1);
    expect(save.data.finished).toBe(true);

    resetWorld();
    hub = newHub();
    page = await asked(level);
    g = page.game;
    save.data.lives = 0;
    g.gameOver(g.session);
    await page.frames(2);
    expect(card(page)).toContain(COOP);
    await listen(page);
    await page.click(T.go);
    await settle();
    expect(page.went).toHaveLength(1);
    expect(save.data.lives).toBeGreaterThan(0);
  });

  it('asks before something is lost, while the run still stands, and staying loses nothing', async () => {
    const wires = cutWires(hub);
    const page = await asked((p) => { level(p, { rush: {} }); });
    const g = page.game;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    noRoom();
    wires.add('save.put');
    save.data.beaten = all([1]);
    save.write();
    g.openPause();
    await page.frames(2);
    await listen(page);
    await page.click(T.go);
    await page.frames(2);
    expect(card(page)).toContain(T.lostTitle);
    expect(card(page)).toContain(T.lostSave);
    expect(choices()).toEqual([T.goAnyway, T.stay]);
    expect(focused()).toBe(T.stay);
    expect(g.session.disposed).toBeFalsy();
    expect(page.went).toEqual([]);
    await listen(page);
    await page.press('back');
    expect(g.state).toBe('pause');
    expect(g.session.disposed).toBeFalsy();
    expect(await seat()).toBe('declined');
  });

  it('names Tickets that the hub has not paid, and Go anyway leaves', async () => {
    const page = await asked();
    vi.spyOn(bridge, 'ticketsOnlyHere').mockReturnValue(true);
    await listen(page);
    await page.click(T.go);
    await page.frames(2);
    expect(card(page)).toContain(T.lostTickets);
    await listen(page);
    await page.click(T.goAnyway);
    await settle();
    expect(page.went).toHaveLength(1);
  });

  it('says that the trip is over when it was called off under the open card, or before the news came', async () => {
    let page = await asked();
    await callOff();
    await beat(page);
    expect(card(page)).toContain(T.over);
    expect(choices()).toEqual([T.goOn]);
    await listen(page);
    await page.press('confirm');
    expect(page.game.trail).toBeFalsy();
    expect(page.rows()).toContain('SETTINGS');
    expect(hub.calls('party.stay')).toEqual([]);

    await travel('sproto-racer');
    await beat(page);
    await listen(page);
    await callOff(); // this page has not heard of it
    await page.click(T.go);
    await page.frames(2);
    expect(card(page)).toContain(T.over);
    expect(page.went).toEqual([]);
  });

  it('a seat that was given away because he came too late is not "answered"', async () => {
    const { rpc } = hub.client;
    let late = false;
    hub.client.rpc = async (id, ...rest) => {
      const answer = await rpc(id, ...rest);
      const mine = late && answer?.party?.travel?.seats.find((one) => one.userId === ME);
      if (mine) mine.state = 'failed';
      return answer;
    };
    const page = await asked(toMap);
    expect(card(page)).toContain(COOP);
    late = true;
    await beat(page);
    expect(card(page)).toContain(T.over);
  });

  it('says so when he has answered on another page, under the open card or before the news came', async () => {
    const elsewhere = async () => hub.plaza(ME).rpc('party.stay', { travelId: (await tripNow()).travelId });
    const page = await asked(toMap);
    await elsewhere();
    await beat(page);
    expect(card(page)).toContain(T.answered);
    expect(choices()).toEqual([T.goOn]);
    await listen(page);
    await page.press('back');
    expect(page.game.trail.page).toBe('junction');

    await travel('hpos10i');
    await beat(page);
    await listen(page);
    await elsewhere();
    await page.click(T.go);
    await page.frames(2);
    expect(card(page)).toContain(T.answered);
    expect(page.went).toEqual([]);
  });

  it.each([['before this page knows it', false], ['and this page knows it', true]])('Go still leaves when the hub session has ended, %s', async (_, knows) => {
    const page = await asked(toMap);
    await hub.client.rpc('session.close', {}, { token: JSON.parse(sessionStorage.getItem('hub:nobu:session')).token });
    if (knows) {
      await beat(page);
      expect(bridge.sessionOver()).not.toBeNull();
    }
    expect(card(page)).toContain(COOP);
    await listen(page);
    await page.click(T.go);
    await settle();
    expect(page.went).toHaveLength(1);
    expect(await seat()).toBe('held');
  });

  it('shows the new game when the party changes its mind', async () => {
    const page = await asked();
    await travel('sproto-racer');
    await beat(page);
    expect(card(page)).toContain('Sproto Racer');
    expect(choices()).toEqual([T.go, T.stay]);
    await page.press('back'); // meant for the card that was there before
    expect(hub.calls('party.stay')).toEqual([]);
  });

  it('asks nothing about a trip to NOBU, one without a seat for him, or after the session has ended', async () => {
    const page = await asked(undefined, 'nobu');
    await page.ready();
    expect(card(page)).toBeNull();

    await hub.plaza(FRIEND).rpc('party.travel', { game: 'hpos10i', members: [] }); // the friend goes alone
    await beat(page);
    await page.ready();
    expect(card(page)).toBeNull();

    await travel('sproto-racer');
    vi.spyOn(bridge, 'sessionOver').mockReturnValue({ text: 'x' });
    await beat(page);
    expect(party.trip()).toBeNull();
  });

  it('"Stay here" right after Go still counts, and so does the feedback window: nothing leaves under it', async () => {
    const { rpc } = hub.client;
    let answer = null;
    hub.client.rpc = async (id, ...rest) => {
      if (answer && id === 'party.get') await answer.wait;
      return rpc(id, ...rest);
    };
    const page = await asked();
    const slow = () => { let go; answer = { wait: new Promise((done) => { go = done; }) }; answer.come = go; };
    await listen(page);
    slow();
    await page.click(T.go);
    const token = page.game.hold();
    answer.come();
    await settle();
    page.game.release(token);
    expect(page.went).toEqual([]);
    expect(choices()).toEqual([T.go, T.stay]);

    slow();
    await page.click(T.go);
    await page.click(T.stay);
    answer.come();
    await settle();
    await page.frames(2);
    expect(page.went).toEqual([]);
    expect(page.game.trail).toBeFalsy();
    expect(hub.calls('party.stay')).toHaveLength(1);
  });

  it('goes on without an answer from the hub: Go leaves within the time of every exit', async () => {
    const { rpc } = hub.client;
    let silent = false;
    hub.client.rpc = (id, ...rest) => (silent && id === 'party.get' ? new Promise(() => {}) : rpc(id, ...rest));
    const page = await asked();
    silent = true;
    await listen(page);
    await page.click(T.go);
    expect(page.went).toEqual([]);
    await new Promise((done) => { setTimeout(done, 900); });
    await settle();
    expect(page.went).toHaveLength(1);
  });
});
