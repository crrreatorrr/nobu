// Menus by finger: the real Game screens, UI and Input. Everything a key does has something to tap.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/game/kennelScene.js', () => ({ KennelYard: class { constructor() { this.hidden = 0; } update() {} dispose() {} } }));
vi.mock('../src/art/fallbacks.js', () => ({ drawFallback: (id) => ({ toDataURL: () => `data:drawn,${id}` }) }));
import { Game } from '../src/game/game.js';
import { Kennel } from '../src/game/kennel.js';
import { Session } from '../src/game/session.js';
import { UI } from '../src/ui/ui.js';
import { TouchControls } from '../src/ui/touchControls.js';
import { device } from '../src/core/device.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { defaultControls } from '../src/core/controls.js';
import { audio } from '../src/audio/audio.js';
import { LEVELS } from '../src/levels/registry.js';
import { KENNEL_TEXT } from '../src/story/script.js';
import { resetWorld } from './helpers.js';
import { lift, mouse, pointer } from './pointer.js';
import { ITEMS_TEXT } from '../src/game/itemsMenu.js';
import { ItemsHub, enterHub, settle } from './itemsHub.js';
import { RIVAL_TEXT, startLine } from '../src/game/rivalMenu.js';
import { ghostRaces } from '../src/hub/ghostRaces.js';
import { hub } from '../src/hub/hubBridge.js';
import { GhostsHub, enterGhosts } from './ghostsHub.js';
import { rivals } from '../src/game/ghost.js';
import { GHOST_PREFIX } from '../src/game/ghostStore.js';
import samples from './ghosts-contract.json';

let ui, canvas, now, g;
const $ = (q) => document.querySelector(q);
const frame = (n = 1) => { for (let i = 0; i < n; i++) { now += 16; g.loop(now, true); } };
const tap = (el) => { pointer('pointerdown', el); frame(5); lift(el); frame(); };
const game = (extra = {}) => {
  g = Object.assign(Object.create(Game.prototype), { ui, state: 'title', session: null, last: now, render() {}, player: { abilities: {} },
    crash: { halted: false, frameOk() {}, frameFailed(e) { throw e; } }, toTitle: vi.fn(), toMap: vi.fn(), exitToHub: vi.fn() }, extra);
  ui.onClick = (e) => g._onMenuClick(e);
  return g;
};
const rest = () => { window.dispatchEvent(new Event('blur')); input.releaseAll(); input.captureKey = null; for (let i = 0; i < 20; i++) input.poll(1000); input.clear(); };

beforeEach(() => {
  resetWorld(); now = 1000;
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  for (const name of ['play', 'playMusic', 'stopMusic', 'unlock']) vi.spyOn(audio, name).mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"><canvas></canvas><div id="ui"></div></div>';
  canvas = $('canvas'); ui = new UI($('#ui'));
  input.lastDevice = 'touch'; rest();
});
afterEach(() => { input.lastDevice = 'keyboard'; rest(); input.setBindings(defaultControls()); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('cutscenes and credits', () => {
  const PANELS = ['a', 'b', 'c'].map((img) => ({ img, text: img }));

  it.each([['finger', pointer], ['mouse', mouse]])('Skip scene with a %s skips, and never turns the panel first', (_, send) => {
    const done = vi.fn(); game(); g.playCutscene(PANELS, done); frame(40);
    const skip = $('.cut-skip-button');
    send('pointerdown', skip); frame(6);
    expect(g.cut.i).toBe(0); expect(skip.isConnected).toBe(true);
    if (send === pointer) lift(skip); else { mouse('pointerup', skip); skip.click(); }
    expect(done).toHaveBeenCalledOnce();
  });

  it('a tap anywhere else turns one panel', () => {
    game(); g.playCutscene(PANELS, vi.fn()); frame(40);
    expect($('.cut-skip').textContent).toBe('Tap to continue');
    tap(canvas); expect(g.cut.i).toBe(1); frame(60); expect(g.cut.i).toBe(1);
  });

  it('the credits end with a tap, not with a drag', () => {
    game({ state: 'credits', creditsT: 3, titleAnim: { update: () => ({}) }, titleNobu: { apply() {} }, titleMask: { position: {}, rotation: { y: 0 } } });
    pointer('pointerdown', canvas, { x: 10, y: 300 }); lift(canvas, { x: 10, y: 200 }); frame(); expect(g.toTitle).not.toHaveBeenCalled();
    tap(canvas); expect(g.toTitle).toHaveBeenCalledOnce();
  });
});

describe('results', () => {
  const results = () => {
    game({ state: 'complete', completeMode: 'trial', completeT: 9, completeNext: { n: 1, bonus: true } });
    ui.setScreen('<div class="big-title">TIME TRIAL</div>', 'dim'); frame();
  };

  it.each([['finger', pointer], ['mouse', mouse]])('MENU is a button: a %s opens the menu and the results stay', (_, send) => {
    results();
    const tip = $('.menu-tip'); expect(tip.tagName).toBe('BUTTON');
    send('pointerdown', tip); frame(6); expect(g.toMap).not.toHaveBeenCalled();
    if (send === pointer) lift(tip); else { mouse('pointerup', tip); tip.click(); }
    frame(3);
    expect(g.sysMenu?.kind).toBe('complete'); expect(g.toMap).not.toHaveBeenCalled(); expect(ui.modal.textContent).toContain('CONTINUE');
    tap(ui.modal.querySelector('[data-id="resume"]')); expect(g.sysMenu).toBeNull(); frame(20); expect(g.toMap).not.toHaveBeenCalled();
  });

  it('a tap anywhere else goes on, and does not press what the next screen has there', () => {
    results();
    const pressed = vi.fn();
    g.toMap = vi.fn(() => { ui.setScreen('<button class="next">x</button>'); $('.next').onclick = pressed; });
    pointer('pointerdown', canvas); frame(3); pointer('pointerup', canvas); frame();
    expect(g.toMap).toHaveBeenCalledOnce();
    pointer('pointerdown', canvas); lift(canvas, { under: $('.next') }); expect(pressed).not.toHaveBeenCalled();
  });
});

describe('the volume sliders', () => {
  const slide = (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); };

  it('keep their value when the finger on them scrolls the list, and take it when it slides', () => {
    save.data.sfxVol = 0.89; game(); g.showTrail('settings');
    const slider = $('[data-action="sfxVol"]'), shown = () => slider.parentElement.querySelector('output').textContent;
    pointer('pointerdown', slider); slide(slider, 30); expect(save.data.sfxVol).toBe(0.3);
    pointer('pointercancel', slider); expect(save.data.sfxVol).toBe(0.89); expect(shown()).toBe('89%');
    pointer('pointerdown', slider); slide(slider, 40); pointer('pointerup', slider);
    expect(save.data.sfxVol).toBe(0.4); expect(shown()).toBe('40%');
    pointer('pointerdown', slider); slide(slider, 100); pointer('pointercancel', slider); expect(save.data.sfxVol).toBe(0.4);
  });
});

describe('the Kennel', () => {
  const kennel = () => {
    const dogs = Object.values(LEVELS).flatMap((d) => Object.keys(d.dogs || {}).map((id) => `${d.id}:${id}`));
    save.data.dogsFreed = Object.fromEntries(dogs.slice(0, 60).map((id) => [id, true]));
    save.data.kennel.goldenSeen = true;
    game({ state: 'kennel' }); return (g.kennel = new Kennel(g, KENNEL_TEXT));
  };

  it('has a tappable Menu (Esc) and Sniffer (L / E), and Back from every mode', () => {
    const k = kennel();
    for (const mode of k.options) {
      tap($(`[data-kennel="${mode}"]`)); expect(k.mode).toBe(mode);
      expect($('.kennel-panel').textContent).not.toMatch(/SPACE|ENTER|ESC/);
      tap($('[data-act="back"]')); expect(k.mode).toBe('main');
    }
    expect(k.options).toContain('sniffer');
    tap($('[data-act="menu"]')); expect(g.sysMenu?.kind).toBe('kennel');
  });
});

describe('the island atlas', () => {
  const atlas = () => { game({ state: 'map', mapSel: 1, mapJunction: false, mapRemix: false }); g._drawMap(); };

  it('has a Menu button (Esc)', () => {
    atlas(); tap($('[data-atlas="menu"]')); expect(g.sysMenu?.kind).toBe('map');
  });

  it('has a Smog Remix switch (R) once remixes are open', () => {
    atlas(); expect($('[data-atlas="remix"]')).toBeNull();
    save.data.beaten[1] = true; save.data.beaten[5] = true; g._drawMap();
    tap($('[data-atlas="remix"]')); expect(g.mapRemix).toBe(true); expect($('[data-atlas="remix"]').textContent).toBe('Smog Remix: On');
    tap($('[data-atlas="remix"]')); expect(g.mapRemix).toBe(false);
  });
});

describe('the Items page', () => {
  const map = (items) => { if (items) enterHub(items); game({ state: 'map', mapSel: 1, loadout: { ranked: false } }); g.showTrail('junction', 'levels'); return items; };
  const planks = () => [...document.querySelectorAll('.trail-planks [data-action]')].map((b) => b.dataset.action);
  const rowOf = (id) => $(`.trail-rows [data-action="${id}"]`);
  const value = (id) => rowOf(id)?.querySelector('b')?.textContent;
  const shut = (b) => b.getAttribute('aria-disabled') === 'true'; // reads, but cannot be chosen
  const key = (action) => { input._pressed.add(action); g.updateTrail(); input._pressed.clear(); };
  const focused = () => document.activeElement.dataset.action;
  const settled = async () => { await settle(); frame(); };
  // The list takes no tap in its first moment (its own test below), so the others come a little later.
  const later = () => { const now = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(now + 1000); };
  const open = async () => { tap($('[data-action="items"]')); await settled(); later(); };
  const wearable = { owned: ['marina_anchor', 'hpos_speed_trail', 'fighter_duelist_title', 'pet_kennel_pup'], plaza: { title: 'fighter_duelist_title' } };

  it('has its plank beside the Wardrobe, only where the hub has items', () => {
    map(new ItemsHub()); expect(planks()).toEqual(['levels', 'kennel', 'wardrobe', 'items', 'exchange', 'atlas', 'system']);
    const before = new ItemsHub(); before.features = false; map(before); expect(planks()).not.toContain('items');
  });

  it.each([['finger', pointer], ['mouse', mouse]])('lists each item with its words, and a %s puts it on and takes it off', async (_, send) => {
    const press = (el) => { send('pointerdown', el); frame(5); if (send === pointer) lift(el); else { mouse('pointerup', el); el.click(); } frame(); };
    const items = map(new ItemsHub(wearable)); await open();
    expect([...document.querySelectorAll('.trail-rows [data-action]')].map((b) => [b.dataset.action, b.querySelector('b')?.textContent, shut(b)])).toEqual([
      ['marina_anchor', 'Owned', false], ['hpos_speed_trail', 'Owned', false], ['pet_kennel_pup', 'Owned', true],
      ['racer_racing_stripes', 'Locked', true], ['fighter_duelist_title', 'Worn', true], ['back', undefined, false]]);
    for (const id of ['pet_kennel_pup', 'racer_racing_stripes', 'fighter_duelist_title']) { press(rowOf(id)); await settled(); }
    expect([items.calls, items.row]).toEqual([['getInventory'], {}]); // a press on these does nothing
    expect(rowOf('marina_anchor').textContent).toContain('Saves you from one raft fall. Solo only.');
    expect(rowOf('marina_anchor').textContent).toContain(ITEMS_TEXT.perk);
    expect(rowOf('racer_racing_stripes').textContent).toContain('Win an online race in Sproto Racer.');
    expect(rowOf('fighter_duelist_title').textContent).toContain('Titles are chosen in the plaza.');
    expect(rowOf('pet_kennel_pup').textContent).toContain('Use it in the plaza, HPOS10I.');
    press(rowOf('marina_anchor')); expect(value('marina_anchor')).toBe('Saving…'); await settled();
    expect([value('marina_anchor'), rowOf('marina_anchor').getAttribute('aria-pressed'), items.row]).toEqual(['Worn', 'true', { raft: 'marina_anchor' }]);
    press(rowOf('marina_anchor')); await settled();
    expect([value('marina_anchor'), items.row]).toEqual(['Owned', { raft: null }]);
    press(rowOf('back')); expect(g.trail.page).toBe('junction'); expect(document.activeElement.dataset.action).toBe('items');
  });

  it('works with keys: Items, an item, Back', async () => {
    const items = map(new ItemsHub(wearable));
    for (let i = 0; i < 9 && document.activeElement.dataset.action !== 'items'; i++) key('down');
    key('confirm'); await settled(); later();
    expect(document.activeElement.dataset.action).toBe('back'); // the list came while Back had the focus, and it kept it
    for (const id of ['fighter_duelist_title', 'racer_racing_stripes', 'pet_kennel_pup', 'hpos_speed_trail']) { key('up'); expect(focused()).toBe(id); }
    key('confirm'); await settled(); expect(items.row).toEqual({ trail: 'hpos_speed_trail' });
    expect(document.activeElement.dataset.action).toBe('hpos_speed_trail');
    key('back'); expect(g.trail.page).toBe('junction');
  });

  it.each([['who owns none of it', { owned: [] }, false], ['whose visit has ended', wearable, true]])(
    'opens at its top for a player %s, and keys go to every row and back', async (_, o, over) => {
      const items = map(new ItemsHub(o)), scrolled = [];
      Element.prototype.scrollIntoView = function () { if (this.isConnected) scrolled.push(this.dataset.action); };
      try {
        await open(); if (over) { items.end(); later(); }
        expect(focused()).toBe('back'); expect(scrolled.slice(scrolled.lastIndexOf('items') + 1)).toEqual([]); // the list came under Back: it does not run to its end
        const rows = ['marina_anchor', 'hpos_speed_trail', 'pet_kennel_pup', 'racer_racing_stripes', 'fighter_duelist_title'];
        for (const id of [...(over ? ['signin'] : []), ...rows, 'back']) { key('down'); expect(focused()).toBe(id); }
        for (const id of rows.toReversed()) { key('up'); expect(focused()).toBe(id); key('confirm'); }
        await settled(); expect([items.calls, focused()]).toEqual([['getInventory'], 'marina_anchor']);
        expect(rows.every((id) => shut(rowOf(id)))).toBe(true);
        g.showTrail('items'); expect(focused()).toBe('marina_anchor'); // opened again, the list is there already
      } finally { delete Element.prototype.scrollIntoView; }
    });

  it('that did not load says so and offers Try again; a later failure keeps the list', async () => {
    const items = map(new ItemsHub(wearable));
    items.trouble.getInventory.push('empty'); await open();
    expect($('.trail-leaf').textContent).toContain('Your items did not load'); expect(rowOf('marina_anchor')).toBeNull();
    tap(rowOf('again')); expect($('.trail-leaf').textContent).toContain(ITEMS_TEXT.loading); await settled();
    expect(value('marina_anchor')).toBe('Owned'); expect(rowOf('again')).toBeNull();
    tap(rowOf('back')); items.trouble.getInventory.push('offline'); await open();
    expect(value('marina_anchor')).toBe('Owned'); expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.oldList); expect(rowOf('again')).not.toBeNull();
  });

  it('gives each refusal its own words', async () => {
    const items = map(new ItemsHub(wearable)); await open();
    for (const [how, words] of [['not_owned', 'not_owned'], ['bad_slot', 'bad_slot'], ['stale_seq', 'stale_seq']]) {
      items.reason = how; tap(rowOf('marina_anchor')); await settled(); expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.refused[words]);
    }
    for (const [how, words] of [['rate_limited', 'too_many'], ['inventory_unavailable', 'not_saved'], ['session_closed', 'no_session']]) {
      items.trouble.equipItem.push(how); tap(rowOf('marina_anchor')); await settled(); expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.refused[words]);
    }
    tap(rowOf('marina_anchor')); await settled(); expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.note); // said once
  });

  it('says "not saved" only when that is known', async () => {
    const items = map(new ItemsHub(wearable)); await open(); const footer = () => $('.trail-book footer').textContent;
    items.trouble.equipItem.push('lost_answer'); items.trouble.getInventory.push('offline');
    tap(rowOf('hpos_speed_trail')); await settled();
    expect(items.row).toEqual({ trail: 'hpos_speed_trail' }); // the hub did save it
    expect(footer()).toBe(ITEMS_TEXT.refused.no_answer); expect(footer()).not.toMatch(/not saved/i);
    tap(rowOf('again')); await settled(); expect(value('hpos_speed_trail')).toBe('Worn'); expect(footer()).toBe(ITEMS_TEXT.note);
    items.trouble.equipItem.push('offline'); tap(rowOf('marina_anchor')); await settled(); // the list came, without it
    expect(footer()).toBe(ITEMS_TEXT.refused.not_saved); expect(footer()).toMatch(/^Not saved/);
  });

  it('offers signing in, and does it: without a visit, and once it has ended', async () => {
    const items = new ItemsHub(wearable); items.session = false; map(items); g.leaveToSignIn = vi.fn(); await open();
    expect($('.trail-leaf').textContent).toContain(ITEMS_TEXT.noVisit[1]);
    tap(rowOf('signin')); expect(g.leaveToSignIn).toHaveBeenCalledOnce();
    items.session = true; map(items); g.leaveToSignIn = vi.fn(); await open(); expect(rowOf('signin')).toBeNull(); expect(value('marina_anchor')).toBe('Owned');
    items.trouble.equipItem.push('session_closed'); tap(rowOf('marina_anchor')); await settled();
    expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.refused.no_session);
    items.end(); // the SDK learns the reason a moment later, and nobody has pressed anything
    expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.endedSignIn); expect($('.trail-book').textContent).not.toContain('Enter NOBU from the hub');
    later(); tap(rowOf('signin')); expect(g.leaveToSignIn).toHaveBeenCalledOnce();
  });

  it('a visit that ends on the open page puts no way out of the game under a tap meant for Back', async () => {
    const items = map(new ItemsHub(wearable)); g.leaveToSignIn = vi.fn(); await open();
    const ids = () => [...document.querySelectorAll('.trail-rows [data-action]')].map((b) => b.dataset.action), before = ids(), back = rowOf('back');
    pointer('pointerdown', back); items.end(); lift(back, { under: rowOf('signin') }); await settled();
    expect(ids()).toEqual([...before, 'signin']); // Back and every other row keep their places
    tap(rowOf('signin')); key('down'); key('confirm'); expect(g.leaveToSignIn).not.toHaveBeenCalled(); // and it hears nothing at first
    later(); key('down'); expect(focused()).toBe('signin'); key('confirm'); expect(g.leaveToSignIn).toHaveBeenCalledOnce();
    tap(rowOf('back')); expect(g.trail.page).not.toBe('items');
  });

  it('says why without a hub visit, while connecting, and once the visit has ended', async () => {
    const items = new ItemsHub(wearable); items.session = false; map(items); await open();
    expect($('.trail-leaf').textContent).toContain(ITEMS_TEXT.noVisit[1]); expect(rowOf('again')).toBeNull(); expect(items.calls).toEqual([]);
    const { hub } = await import('../src/hub/hubBridge.js');
    hub.reach = 'pending'; g.drawTrail(); expect($('.trail-leaf').textContent).toContain(ITEMS_TEXT.connecting);
    const live = map(new ItemsHub(wearable)); await open(); live.status = 'ended'; g.drawTrail();
    expect(shut(rowOf('marina_anchor'))).toBe(true); expect($('.trail-book footer').textContent).toBe(ITEMS_TEXT.endedSignIn);
  });

  it('a list that comes under the finger takes no tap meant for Back', async () => {
    const items = map(new ItemsHub(wearable)); let let_; items.gate = new Promise((r) => { let_ = r; });
    tap($('[data-action="items"]')); const back = rowOf('back');
    pointer('pointerdown', back); let_(); items.gate = null; await settled();
    lift(back, { under: rowOf('marina_anchor') }); await settled();
    expect(items.calls).toEqual(['getInventory']);
    later(); tap(rowOf('marina_anchor')); await settled(); expect(items.row).toEqual({ raft: 'marina_anchor' });
  });

  it('writes its texts as text', async () => {
    const { CATALOG } = await import('./itemsHub.js'); const row = CATALOG.find((d) => d.id === 'hpos_speed_trail'), { name } = row;
    row.name = '<img src=x onerror=alert(1)>'; map(new ItemsHub(wearable)); await open(); row.name = name;
    expect($('.trail-leaf img')).toBeNull(); expect(rowOf('hpos_speed_trail').textContent).toContain('<img');
  });

  it('shows the Anchor as off in a Ranked visit', async () => {
    map(new ItemsHub({ ...wearable, row: { raft: 'marina_anchor' } })); g.loadout.ranked = true; await open();
    expect(value('marina_anchor')).toBe('Worn, off in Ranked');
  });
});

describe('Race against', () => {
  // A whole run that the game can read, from the hub's contract: trial 4, 0:26.02.
  const RUN = samples.find((s) => s.name === 'a ghost to race, as its own page sent it').answer.text;
  const PEOPLE = {
    others: { ann: { name: 'Ann', friend: true }, bob: { name: 'Bob' }, cat: { name: 'Cat', friend: true } },
    ghosts: { ann: { 4: { time: 31000 } }, bob: { 4: { time: 26017, text: RUN } }, cat: { 4: { time: 30000, text: RUN } } },
  };
  const MAIN = ['story', 'trial', 'remix', 'gauntlet', 'atlas', 'back'], WITH = MAIN.toSpliced(2, 0, 'rival');
  const trail = (level = 4) => { save.data.beaten = { 1: true, 2: true, 3: true, 4: true }; game({ state: 'map', mapSel: level, loadout: { ranked: false }, startLevel: vi.fn() }); g.showTrail('modes'); };
  const ids = () => [...document.querySelectorAll('.trail-rows [data-action]')].map((b) => b.dataset.action);
  const rowOf = (id) => $(`.trail-rows [data-action="${id}"]`);
  const words = (id) => [...rowOf(id).children].map((part) => part.textContent);
  const focused = () => document.activeElement.dataset.action;
  const key = (action) => { input._pressed.add(action); g.updateTrail(); input._pressed.clear(); };
  const settled = async () => { await settle(); frame(); };
  let clock; const later = (ms = 1000) => { clock += ms; };
  const visit = (o = PEOPLE, how) => { const pretend = enterGhosts(new GhostsHub(o), how); trail(); return pretend; };
  const open = async () => { tap(rowOf('rival')); await settled(); later(); };

  beforeEach(() => {
    clock = performance.now(); vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.spyOn(console, 'info').mockImplementation(() => {}); device.set('ghost', true); ghostRaces._calls = {}; ghostRaces.follow();
  });
  afterEach(() => { hub._sdk = null; hub.reach = 'offline'; ghostRaces.follow(); ghostRaces.listeners.clear(); device.set('ghost', true); });

  it('has its row under the time trial, and only where a rival can be raced', () => {
    trail(); expect(ids()).toEqual(MAIN); // without a hub
    const main = ui.modal.innerHTML;
    visit(PEOPLE, { old: true }); expect(ui.modal.innerHTML).toBe(main); // an SDK from before 0.17.0
    enterGhosts(new GhostsHub(PEOPLE)).features = false; trail(); expect(ui.modal.innerHTML).toBe(main);
    enterGhosts(new GhostsHub(PEOPLE)); hub.reach = 'pending'; trail(); expect(ui.modal.innerHTML).toBe(main);
    enterGhosts(new GhostsHub(PEOPLE)).end(); trail(); expect(ui.modal.innerHTML).toBe(main);
    visit(); expect(ids()).toEqual(WITH); expect(words('rival')).toEqual([RIVAL_TEXT.row, RIVAL_TEXT.own]);
    trail(2); expect(ids()).toContain('trial'); expect(ids()).not.toContain('rival'); // its stones lie differently on every visit
    device.set('ghost', false); trail(); expect(ids()).toEqual(MAIN); device.set('ghost', true);
    save.data.beaten = {}; g.showTrail('modes'); expect(ids()).toEqual(MAIN); // the trial itself is still locked
    enterGhosts(new GhostsHub({ ...PEOPLE, guest: true })); trail(); expect(ids()).toEqual(WITH);
  });

  it('never moves the rows of an open page: a hub that answers late, a visit that ends', () => {
    trail(); enterGhosts(new GhostsHub(PEOPLE)); g._redrawProgress(); expect(ids()).toEqual(MAIN);
    g.showTrail('modes'); expect(ids()).toEqual(WITH);
    rowOf('rival').focus(); hub._sdk.sessionState = () => ({ status: 'ended' }); g._redrawProgress();
    expect([ids(), focused(), words('rival')]).toEqual([WITH, 'rival', [RIVAL_TEXT.row, RIVAL_TEXT.ended]]);
    tap(rowOf('rival')); expect(g.trail.page).toBe('modes');
  });

  it.each([['finger', pointer], ['mouse', mouse]])('lists friends and the best ones, and a %s chooses one and takes it back', async (_, send) => {
    const press = (el) => { send('pointerdown', el); frame(5); if (send === pointer) lift(el); else { mouse('pointerup', el); el.click(); } frame(); };
    visit(); press(rowOf('rival')); await settled(); later();
    expect(ids()).toEqual(['own', 'ghost-cat', 'ghost-ann', 'ghost-bob', 'back']);
    expect([words('own'), words('ghost-cat'), words('ghost-bob')]).toEqual([
      [RIVAL_TEXT.own, 'Chosen', RIVAL_TEXT.noOwn], ['Cat', '0:30.00', RIVAL_TEXT.both], ['Bob', '0:26.02', RIVAL_TEXT.best]]);
    press(rowOf('ghost-bob')); expect(words('ghost-bob')).toEqual(['Bob', '0:26.02 · Loading', RIVAL_TEXT.alone.loading]);
    await settled();
    expect(words('ghost-bob')).toEqual(['Bob', '0:26.02 · Chosen', RIVAL_TEXT.best]);
    expect(['own', 'ghost-bob', 'ghost-cat'].map((id) => rowOf(id).getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(rivals.get('4').text).toBe(RUN);
    press(rowOf('back')); expect([g.trail.page, focused(), words('rival')]).toEqual(['modes', 'rival', [RIVAL_TEXT.row, 'Bob · 0:26.02']]);
    press(rowOf('rival')); expect(focused()).toBe('ghost-bob'); later(); press(rowOf('own')); expect(rivals.size).toBe(0);
    press(rowOf('back')); expect(words('rival')).toEqual([RIVAL_TEXT.row, RIVAL_TEXT.own]);
    press(rowOf('trial')); expect(g.startLevel).toHaveBeenCalledWith(4, { trial: true });
  });

  it('works with keys: every row down and up again, a rival, Back, and the trial', async () => {
    visit(); for (let i = 0; i < 6 && focused() !== 'rival'; i++) key('down');
    key('confirm'); await settled(); later();
    const all = ['own', 'ghost-cat', 'ghost-ann', 'ghost-bob', 'back'];
    expect(focused()).toBe('own');
    for (const id of [...all.slice(1), 'own']) { key('down'); expect(focused()).toBe(id); }
    for (const id of all.toReversed()) { key('up'); expect(focused()).toBe(id); }
    key('up'); key('up'); expect(focused()).toBe('ghost-bob'); key('confirm'); await settled();
    expect([rivals.size, focused()]).toEqual([1, 'ghost-bob']);
    key('back'); expect([g.trail.page, focused()]).toEqual(['modes', 'rival']);
    key('up'); key('confirm'); expect(g.startLevel).toHaveBeenCalledWith(4, { trial: true });
  });

  it('says that a rival did not load or cannot be shown, on both pages', async () => {
    localStorage.setItem(GHOST_PREFIX + '4', RUN);
    const pretend = visit(); await open();
    pretend.trouble.push('offline'); tap(rowOf('ghost-bob')); await settled();
    expect(words('ghost-bob')).toEqual(['Bob', '0:26.02', RIVAL_TEXT.failed]);
    tap(rowOf('ghost-ann')); await settled(); expect(words('ghost-ann')).toEqual(['Ann', '0:31.00', RIVAL_TEXT.unreadable]); // no run in it
    tap(rowOf('back')); expect(words('rival')).toEqual([RIVAL_TEXT.row, 'Ann · 0:31.00', RIVAL_TEXT.unreadable]);
    expect(rivals.size).toBe(0);
  });

  it('promises the own best run only where this device has one', async () => {
    const pretend = visit(), said = () => words('ghost-bob')[2]; await open();
    let answer; pretend.gate = new Promise((done) => { answer = done; }); pretend.trouble.push('offline');
    tap(rowOf('ghost-bob')); expect(said()).toBe(RIVAL_TEXT.alone.loading);
    answer(); pretend.gate = null; await settled(); expect(said()).toBe(RIVAL_TEXT.alone.failed);
    tap(rowOf('back')); expect(words('rival')[2]).toBe(RIVAL_TEXT.alone.failed);
    localStorage.setItem(GHOST_PREFIX + '4', RUN); g.showTrail('modes'); expect(words('rival')[2]).toBe(RIVAL_TEXT.failed);
    tap(rowOf('rival')); expect(said()).toBe(RIVAL_TEXT.failed);
  });

  it('keeps an empty list, one on its way and a failed one apart, and Try again keeps the focus', async () => {
    const pretend = visit({}); let answer; pretend.gate = new Promise((done) => { answer = done; });
    await open(); expect([ids(), words('status')]).toEqual([['own', 'status', 'back'], [RIVAL_TEXT.asking]]);
    answer(); pretend.gate = null; await settled(); expect(words('status')).toEqual(RIVAL_TEXT.empty);
    enterGhosts(new GhostsHub(PEOPLE)).trouble.push('rate_limited', 'offline'); g.showTrail('modes'); await open();
    expect([ids(), words('status')]).toEqual([['own', 'status', 'again', 'back'], RIVAL_TEXT.noList]);
    rowOf('again').focus(); key('confirm'); expect([words('again'), focused(), ids()]).toEqual([[RIVAL_TEXT.trying], 'again', ['own', 'status', 'again', 'back']]);
    await settled(); expect([words('again'), focused()]).toEqual([[RIVAL_TEXT.again], 'again']);
    key('confirm'); await settled(); expect(ids()).toEqual(['own', 'ghost-cat', 'ghost-ann', 'ghost-bob', 'back']);
  });

  it('keeps the rows of before when a later list does not come, and says how old they are', async () => {
    const pretend = visit(); await open(); tap(rowOf('back')); later(20_000);
    pretend.trouble.push('offline'); await open();
    expect(ids()).toEqual(['own', 'ghost-cat', 'ghost-ann', 'ghost-bob', 'again', 'back']);
    expect($('.trail-book footer').textContent).toBe(RIVAL_TEXT.oldList);
  });

  it('starts a list at its top when it comes while Back has the focus', async () => {
    const pretend = visit(), scrolled = []; let answer; pretend.gate = new Promise((done) => { answer = done; });
    tap(rowOf('rival')); key('up'); expect(focused()).toBe('back');
    Element.prototype.scrollIntoView = function () { if (this.isConnected) scrolled.push(this.dataset.action); };
    try {
      answer(); pretend.gate = null; await settled(); expect([ids().length, focused(), scrolled]).toEqual([5, 'back', []]);
      key('up'); expect(focused()).toBe('ghost-bob');
    } finally { delete Element.prototype.scrollIntoView; }
  });

  describe('with an answer that comes while the page is in use', () => {
    // The rows stand one under the other in a page `view` high, and the small text makes a row higher. Back stays at its lower edge.
    let view;
    const box = (top, height) => ({ left: 0, right: 200, top, bottom: top + height });
    const high = (row) => 50 + 15 * Math.ceil((row.querySelector('small')?.textContent.length ?? 0) / 14), leaf = () => $('.trail-leaf');
    const place = (el) => {
      if (el === leaf()) return box(0, view);
      const rows = [...leaf().querySelectorAll('.trail-row')], top = rows.slice(0, rows.indexOf(el)).reduce((sum, r) => sum + high(r), 0) - leaf().scrollTop;
      return box(el.dataset.action === 'back' ? Math.min(top, view - high(el)) : top, high(el));
    };
    const at = (y) => [...leaf().querySelectorAll('.trail-row')].findLast((r) => { const b = place(r); return y >= b.top && y < b.bottom; });
    const top = (id) => place(rowOf(id)).top;
    const MANY = { others: {}, ghosts: {} };
    for (let i = 10; i < 30; i++) { MANY.others[`p${i}`] = { name: `P${i}`, friend: true }; MANY.ghosts[`p${i}`] = { 4: { time: 30000 + i * 1000, text: RUN } }; }
    let answer;
    const wait = (pretend) => { pretend.gate = new Promise((done) => { answer = () => { pretend.gate = null; done(); }; }); };

    beforeEach(() => {
      view = 300;
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () { return place(this); });
      Element.prototype.scrollIntoView = function () {
        const b = place(this), l = leaf();
        if (b.top < 0) l.scrollTop += b.top; else if (b.bottom > view) l.scrollTop += b.bottom - view;
      };
    });
    afterEach(() => { delete Element.prototype.scrollIntoView; });

    it('takes no tap that was meant for what was there', async () => {
      const pretend = visit(); wait(pretend); tap(rowOf('rival')); expect(ids()).toEqual(['own', 'status', 'back']);
      const back = at(140); expect(back.dataset.action).toBe('back');
      pointer('pointerdown', back, { x: 9, y: 140 }); answer(); await settled();
      expect(at(140).dataset.action).toBe('ghost-cat'); lift(back, { under: at(140), x: 9, y: 140 }); await settled();
      expect(at(200).dataset.action).toBe('ghost-ann'); lift(leaf(), { under: at(200), x: 9, y: 200 }); await settled(); // nothing was there
      expect([pretend.calls, g.trail.page]).toEqual([['ghosts.list'], 'rivals']);
      later(); lift(rowOf('ghost-cat'), { x: 9, y: 140 }); await settled(); expect(rivals.size).toBe(1);
    });

    it('starts no other mode when the row above has become lower', async () => {
      view = 600; save.data.gauntlets = { g3: { found: true, polaroid: true } };
      const pretend = visit(); await open(); wait(pretend); tap(rowOf('ghost-bob')); tap(rowOf('back'));
      const y = place(rowOf('remix')).bottom - 5, before = at(y); expect(before.dataset.action).toBe('remix');
      pointer('pointerdown', before, { x: 9, y }); answer(); await settled();
      expect(words('rival')).toEqual([RIVAL_TEXT.row, 'Bob · 0:26.02']); expect([at(y).dataset.action, at(y).disabled]).toEqual(['gauntlet', false]);
      lift(before, { under: at(y), x: 9, y }); expect(g.startLevel).not.toHaveBeenCalled(); expect(g.trail.page).toBe('modes');
      const trial = top('trial') + 9; lift(rowOf('trial'), { x: 9, y: trial }); expect(g.startLevel).toHaveBeenCalledWith(4, { trial: true }); // it has not moved
    });

    it('takes a quick tap on a row that is where it was when the page changed', async () => {
      view = 600; visit(); await open(); const y = top('back') + 5; tap(rowOf('ghost-bob'));
      expect(top('back')).toBeGreaterThan(y); await settled(); expect(at(y).dataset.action).toBe('back');
      lift(rowOf('back'), { x: 9, y }); expect(g.trail.page).toBe('modes');
    });

    it('leaves the list where a finger has scrolled it', async () => {
      const pretend = visit(MANY); await open(); wait(pretend); tap(rowOf('ghost-p10'));
      leaf().scrollTop = 700; const seen = at(120).dataset.action, y = top(seen);
      expect(seen).not.toBe('ghost-p10');
      answer(); await settled();
      expect([words('ghost-p10')[1], at(120).dataset.action, top(seen)]).toEqual(['0:26.02 · Chosen', seen, y]);
      // The same for a later list, in which a new friend stands above.
      tap(rowOf('back')); later(20_000); pretend.others.new = { name: 'New', friend: true }; pretend.give('new', '4', { time: 29000, text: RUN });
      wait(pretend); tap(rowOf('rival')); leaf().scrollTop = 700;
      const other = at(120).dataset.action, there = top(other); answer(); await settled();
      expect(ids()).toContain('ghost-new'); expect([at(120).dataset.action, top(other)]).toEqual([other, there]);
    });

    it('keeps the row that keys or a pad stand on in its place', async () => {
      const pretend = visit(MANY); await open(); wait(pretend); for (let i = 0; i < 9; i++) key('down');
      rowOf(focused()).scrollIntoView(); const id = focused(), y = top(id); expect(y).toBeGreaterThan(0);
      later(20_000); pretend.others.new = { name: 'New', friend: true }; pretend.give('new', '4', { time: 29000, text: RUN });
      ghostRaces.load('4'); answer(); await settled();
      expect([ids().includes('ghost-new'), focused(), top(id)]).toEqual([true, id, y]);
      key('confirm'); expect(ghostRaces.pick('4').userId).toBe(id.slice('ghost-'.length)); // at once
      expect(words(id)[2]).toBe(RIVAL_TEXT.alone.loading); expect(place(rowOf(id)).bottom).toBeLessThanOrEqual(view);
    });
  });

  it('forgets everything on the open page when the visit ends', async () => {
    const pretend = visit(); await open(); tap(rowOf('ghost-bob')); await settled();
    pretend.end();
    expect([ids(), words('status'), rivals.size]).toEqual([['status', 'back'], [RIVAL_TEXT.ended], 0]);
    tap(rowOf('back')); expect([g.trail.page, ids()]).toEqual(['modes', MAIN]);
  });

  it('shows a chosen rival who has only fallen out of the best five', async () => {
    const pretend = visit(); await open(); tap(rowOf('ghost-bob')); await settled(); tap(rowOf('back'));
    for (let i = 0; i < 5; i++) { pretend.others[`f${i}`] = { name: `F${i}` }; pretend.give(`f${i}`, '4', { time: 25000 + i }); }
    later(20_000); await open();
    expect(ids()).toEqual(['own', 'ghost-bob', 'ghost-cat', 'ghost-ann', 'ghost-f0', 'ghost-f1', 'ghost-f2', 'ghost-f3', 'ghost-f4', 'back']);
    expect(words('ghost-bob')).toEqual(['Bob', '0:26.02 · Chosen']); expect(rivals.size).toBe(1);
  });

  it.each([
    ['blocks the player', (pretend) => { pretend.others.bob.blocksYou = true; }], ['is blocked', (pretend) => { pretend.others.bob.blockedByYou = true; }],
    ['has no ghost any more', (pretend) => { pretend.ghosts.delete('4:bob'); }],
  ])('says nothing more about a chosen rival who %s, on both pages', async (_name, change) => {
    localStorage.setItem(GHOST_PREFIX + '4', RUN);
    const gone = () => {
      expect([ids(), focused(), rivals.size]).toEqual([['own', 'ghost-cat', 'ghost-ann', 'back'], 'own', 0]);
      expect(words('own')).toEqual([RIVAL_TEXT.own, '0:26.02 · Chosen']); expect(ui.modal.textContent).not.toContain('Bob');
      tap(rowOf('back')); expect(words('rival')).toEqual([RIVAL_TEXT.row, RIVAL_TEXT.own]);
    };
    const pretend = visit(); await open(); tap(rowOf('ghost-bob')); await settled(); expect(words('ghost-bob')[1]).toContain('Chosen');
    tap(rowOf('back')); change(pretend); later(20_000); await open(); gone();
    // The same when it comes between the list and the choice.
    const again = visit(); await open(); change(again);
    tap(rowOf('ghost-bob')); await settled(); gone();
  });

  it('tells the player what goes to the hub, there and in the settings, and only where something does', () => {
    const footer = () => $('.trail-book footer').textContent;
    const setting = () => { g.showTrail('settings'); g.trail.category = 'Display'; g.drawTrail(); return words('ghost').at(-1); };
    trail(); expect(setting()).toBe(RIVAL_TEXT.setting.here);
    visit(PEOPLE, { old: true }); expect(setting()).toBe(RIVAL_TEXT.setting.here);
    visit({ ...PEOPLE, guest: true }); tap(rowOf('rival')); expect(footer()).toBe(RIVAL_TEXT.note); expect(setting()).toBe(RIVAL_TEXT.setting.here);
    visit(); tap(rowOf('rival')); expect(footer()).toBe(`${RIVAL_TEXT.note} ${RIVAL_TEXT.sent}`);
    expect(setting()).toBe(RIVAL_TEXT.setting.on); tap(rowOf('ghost')); expect(words('ghost').at(-1)).toBe(RIVAL_TEXT.setting.off);
  });

  it('draws nothing behind the feedback window, and what came meanwhile once it is closed', async () => {
    const pretend = visit(); await open(); let answer; pretend.gate = new Promise((done) => { answer = done; });
    rowOf('ghost-bob').focus(); key('confirm'); const token = g.hold(), note = document.body.appendChild(document.createElement('textarea')); note.focus();
    answer(); pretend.gate = null; await settled();
    expect(rivals.size).toBe(1); expect(document.activeElement).toBe(note); expect(words('ghost-bob')[1]).toBe('0:26.02 · Loading');
    note.remove(); g.release(token); frame();
    expect([words('ghost-bob')[1], focused()]).toEqual(['0:26.02 · Chosen', 'ghost-bob']);
    const drawn = rowOf('ghost-bob'); frame(3); expect(rowOf('ghost-bob')).toBe(drawn); // once
    // The visit ends behind the window: that is shown too.
    const again = g.hold(); pretend.end(); expect(ids()).toContain('ghost-bob'); g.release(again); frame();
    expect([ids(), words('status')]).toEqual([['status', 'back'], [RIVAL_TEXT.ended]]);
  });

  it('writes names as text, cut to one line, and never as a key of another device', async () => {
    const list = (name) => ({ answer: { mine: null, friends: [], best: [{ userId: 'x', name, time: 30000 }] } });
    for (const [name, shown] of [['<img src=x onerror=alert(1)>', '<img src=x onerror=aler…'], ['with SPACE', 'with SPACE'], ['A&amp;B "q"', 'A&amp;B "q"']]) {
      const pretend = visit(); pretend.trouble.push(list(name)); await open();
      expect(words('ghost-x')[0]).toBe(shown); expect($('.trail-leaf img')).toBeNull();
      const rival = { name: shown, ms: 30000 };
      for (const lastDevice of ['touch', 'pad', 'keyboard']) {
        input.lastDevice = lastDevice;
        g.session = { level: 4, rival, race: { winner: 'player', byMs: 1230 } }; g.fade = () => {};
        g.trialDone(g.session, 28.77, 'gold', true);
        expect($('.trial-race').textContent).toBe(`You beat ${shown} by 1.23 s!`); expect($('.trial-race img')).toBeNull();
        ui.banner('X', `TIME TRIAL${startLine(rival)}`); expect(ui.bannerEl.textContent).toContain(`Rival: ${shown} · 0:30.00`);
      }
      g.session = null; g.completeMode = null; ui.clearScreen(); hub._sdk = null; ghostRaces.follow();
    }
  });

  it.each([
    [{ winner: 'player', byMs: 12340 }, 'You beat Bob by 12.34 s!'], [{ winner: 'rival', byMs: 4 }, 'Bob was 0.004 s faster'],
    [{ winner: null, byMs: 0 }, 'Same time as Bob!'], [null, null],
  ])('the result says how the race went: %j', (race, line) => {
    game(); g.session = { level: 4, rival: { name: 'Bob', ms: 30000 }, race };
    g.trialDone(g.session, 28, 'gold', false);
    expect($('.trial-race')?.textContent ?? null).toBe(line);
    delete g.session.rival; g.trialDone(g.session, 28, 'gold', false); expect($('.trial-race')).toBeNull();
  });
});

describe('CONTROLLER SETTINGS', () => {
  const slot = (row, col) => document.querySelectorAll('[data-ctl-row]')[row].querySelector(`[data-ctl-col="${col}"]`);
  const row = () => g.controlsScreen.rows.findIndex((r) => r.action === 'bite');

  it('a waiting slot can be cleared or left with a tap, and its countdown keeps those buttons in place', () => {
    game(); g.openControls();
    expect(input.controls.keys.bite.length).toBeGreaterThan(1);
    const second = input.controls.keys.bite[1];
    tap(slot(row(), 1));
    const clear = $('[data-ctl-wait="clear"]');
    frame(70); expect(clear.isConnected).toBe(true); expect($('.ctl-count').textContent).toBe('4');
    tap($('[data-ctl-wait="cancel"]')); expect(g.controlsScreen.listening).toBeNull(); expect(input.controls.keys.bite[1]).toBe(second);
    tap(slot(row(), 1)); tap($('[data-ctl-wait="clear"]'));
    expect(g.controlsScreen.listening).toBeNull(); expect(input.controls.keys.bite).not.toContain(second);
  });
});

it('a hint that only listed keys is really empty, so it can be hidden', () => {
  game({ state: 'map', mapSel: 1, session: null, loadout: { slots: {}, options: () => [null], linked: true } });
  const screens = [
    [() => g.openSystemMenu('map'), '.sys-panel .hint'], [() => g._drawMoves(), '.moves ~ .hint'],
    [() => g._drawWardrobe(), '.wardrobe-panel .hint'], [() => { g.exchangeOpen = true; g._drawMap(); }, '.exchange-panel .hint:last-child'],
  ];
  for (const [open, hint] of screens) { open(); expect($(hint).matches(':empty'), hint).toBe(true); }
});

describe('a tap on the picture during play', () => {
  it('turns a line of dialogue, once, and is not "any key" as well', () => {
    game({ state: 'play' }); void ui.say([['mask', 'one'], ['mask', 'two']]); ui.update(1); // the first line is all there
    const e = pointer('pointerdown', canvas); g.pressAnywhere(e); ui.update(0.016);
    expect(ui.dialog.i).toBe(1);
    lift(canvas); input.poll(now += 16); expect(input.anyPressed()).toBe(false);
  });

  it('skips the death card as Jump does; a mouse click there does nothing, as before', () => {
    game({ state: 'play', session: { dying: true } });
    const skip = (send) => {
      const done = vi.fn();
      g.pressAnywhere(send('pointerdown', canvas)); input.poll(now += 16);
      Session.prototype._updateDeathCard.call({ _deathCard: { t: 400, skipAfterMs: 250, done } }, 0.016);
      return done.mock.calls.length;
    };
    expect(skip(pointer)).toBe(1); expect(skip(mouse)).toBe(0);
  });
});

it('PAUSE opens the pause menu, also with "Touch buttons" Off, so the setting can be reached again', () => {
  for (const mode of ['auto', 'off']) {
    device.set('touch', mode);
    game({ state: 'play', session: { update() {}, def: {} }, flyingMasks: [] });
    g.touch = new TouchControls(g, $('#ui')); frame();
    tap($('.touch-pause'));
    expect(g.state, mode).toBe('pause'); expect($('#touch').classList.contains('on')).toBe(false);
    tap($('.trail-row[data-id="settings"], [data-mi][data-id="settings"]')); expect(g.trail?.page).toBe('settings');
    ui.clearModal(); $('#touch').remove();
  }
  device.set('touch', 'auto');
});
