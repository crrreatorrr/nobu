// What the hub says about the player's items, and what the game makes of it (src/hub/sharedItems.js).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARINA_ANCHOR, RACING_STRIPES, SPEED_TRAIL, competitiveRun, readLook, sharedItems } from '../src/hub/sharedItems.js';
import { hub } from '../src/hub/hubBridge.js';
import { save } from '../src/core/save.js';
import { resetWorld } from './helpers.js';
import { ALL_THREE, ItemsHub, enterHub, settle } from './itemsHub.js';

beforeEach(() => { resetWorld(); vi.spyOn(console, 'info').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
const ids = () => sharedItems.listed().map((d) => d.id);

describe('what is worn', () => {
  it('comes with init, before and without the inventory', () => {
    const items = enterHub(new ItemsHub({ row: { raft: RACING_STRIPES }, plaza: { trail: SPEED_TRAIL } }));
    expect(sharedItems.shows('trail', SPEED_TRAIL)).toBe(true);
    expect(sharedItems.shows('raft', RACING_STRIPES)).toBe(true);
    expect(sharedItems.shows('raft', MARINA_ANCHOR)).toBe(false);
    expect(items.calls).toEqual([]);
  });

  it('is nothing with the vendored SDK, without a session, or before the hub has answered', () => {
    const worn = { row: { raft: MARINA_ANCHOR, trail: SPEED_TRAIL } }, items = new ItemsHub(worn);
    enterHub(items, { old: true });
    expect([sharedItems.worn('raft'), sharedItems.worn('trail'), sharedItems.offered, sharedItems.live]).toEqual(['', '', false, false]);
    items.session = false; enterHub(items);
    expect([sharedItems.worn('raft'), sharedItems.worn('trail'), sharedItems.live]).toEqual(['', '', false]);
    items.session = true; enterHub(items); hub.reach = 'pending';
    expect([sharedItems.worn('raft'), sharedItems.live]).toEqual(['', false]);
  });

  it('belongs to one visit: another account starts from its own', async () => {
    enterHub(new ItemsHub({ row: { raft: MARINA_ANCHOR } })); await sharedItems.load();
    expect(sharedItems.owns(MARINA_ANCHOR)).toBe(true);
    enterHub(new ItemsHub({ owned: [] }));
    expect([sharedItems.worn('raft'), sharedItems.owns(MARINA_ANCHOR), sharedItems.inventory, sharedItems.state]).toEqual(['', false, null, 'idle']);
  });

  it('is read from an answer nobody has checked', () => {
    for (const bad of [null, undefined, 'raft', 5, ['marina_anchor']]) expect(readLook(bad)).toEqual({});
    expect(readLook({ raft: 'marina_anchor', trail: null, 'a b': 'x', title: '<b>', pet: { id: 'x' } })).toEqual({ raft: 'marina_anchor' });
  });

  it('stays as it is when the session ends, and nothing can be changed any more', async () => {
    const items = enterHub(new ItemsHub({ row: { raft: RACING_STRIPES } })); await sharedItems.load();
    items.status = 'ended';
    expect(sharedItems.shows('raft', RACING_STRIPES)).toBe(true);
    expect(await sharedItems.wear('raft', null)).toBe('no_session');
    expect([sharedItems.live, sharedItems.offered, items.calls]).toEqual([false, true, ['getInventory']]);
  });
});

describe('perks', () => {
  it('are off in competitive play and looks are not, with and without the catalog', async () => {
    enterHub(new ItemsHub({ row: { raft: MARINA_ANCHOR, trail: SPEED_TRAIL } }));
    for (let loaded = 0; loaded < 2; loaded++) {
      expect([sharedItems.shows('raft', MARINA_ANCHOR, false), sharedItems.shows('raft', MARINA_ANCHOR, true)]).toEqual([true, false]);
      expect([sharedItems.shows('trail', SPEED_TRAIL, false), sharedItems.shows('trail', SPEED_TRAIL, true)]).toEqual([true, true]);
      await sharedItems.load();
    }
  });

  it.each([['a time trial', { trial: true }], ['Smog Remix', { remix: true }], ['Boss Rush', { rush: true }],
    ['a Box Gauntlet', { def: { gauntlet: true } }], ['a boss fight', { phase: 'boss' }]])('%s is competitive', (_, session) => {
    expect(competitiveRun(session, { ranked: false })).toBe(true);
  });
  it('a Ranked visit is, and a story level is not', () => {
    expect(competitiveRun({ phase: 'level', def: {} }, { ranked: true })).toBe(true);
    expect(competitiveRun(null, { ranked: true })).toBe(true);
    expect(competitiveRun({ phase: 'level', def: {} }, { ranked: false })).toBe(false);
    expect(competitiveRun({ phase: 'level', def: {} }, undefined)).toBe(false);
  });
});

describe('the inventory', () => {
  it('that is slow holds nothing up, and changes nothing until it is here', async () => {
    const items = enterHub(new ItemsHub({ row: { trail: SPEED_TRAIL } }));
    let open; items.gate = new Promise((r) => { open = r; });
    const loading = sharedItems.load();
    expect([sharedItems.state, sharedItems.inventory, sharedItems.shows('trail', SPEED_TRAIL)]).toEqual(['loading', null, true]);
    void sharedItems.load(); // a second call does not ask twice
    open(); await loading;
    expect([sharedItems.state, sharedItems.shows('trail', SPEED_TRAIL), items.calls]).toEqual(['ready', true, ['getInventory']]);
  });

  it.each(['offline', 'timeout', 'session_closed', 'inventory_unavailable', 'empty', 'no_items'])('that failed (%s) is not an empty one', async (how) => {
    const items = enterHub(new ItemsHub({ row: { trail: SPEED_TRAIL } }));
    items.trouble.getInventory.push(how); await sharedItems.load();
    expect([sharedItems.state, sharedItems.inventory, sharedItems.shows('trail', SPEED_TRAIL)]).toEqual(['failed', null, true]);
    await sharedItems.load();
    expect([sharedItems.state, sharedItems.owns(MARINA_ANCHOR)]).toEqual(['ready', true]);
    items.trouble.getInventory.push(how); await sharedItems.load();
    expect([sharedItems.state, sharedItems.owns(MARINA_ANCHOR), sharedItems.shows('trail', SPEED_TRAIL)]).toEqual(['failed', true, true]);
  });

  it('is dropped when it was asked for before a change or by another visit', async () => {
    const items = enterHub(new ItemsHub({ row: {} }));
    const late = []; const ask = hub._sdk.getInventory;
    hub._sdk.getInventory = async () => { const inv = await ask(); await new Promise((r) => late.push(r)); return inv; };
    void sharedItems.load(); await settle();
    expect(await sharedItems.wear('raft', RACING_STRIPES)).toBe('saved');
    late.shift()(); await settle();
    expect(sharedItems.worn('raft')).toBe(RACING_STRIPES);
    void sharedItems.load(); await settle();
    enterHub(new ItemsHub({ owned: [] })); sharedItems.worn('raft');
    late.shift()(); await settle();
    expect(sharedItems.inventory).toBeNull();
    expect(items.calls).toHaveLength(3);
  });
});

describe('the list', () => {
  it('has what is of use here, the titles and this game\'s own reward, and nothing 18+, unreleased or retired', async () => {
    enterHub(new ItemsHub({ owned: ['test_mature_trail', 'test_soon', 'test_gone'] })); await sharedItems.load();
    expect(ids()).toEqual(['marina_anchor', 'hpos_speed_trail', 'pet_kennel_pup', 'racer_racing_stripes', 'fighter_duelist_title']);
  });
  it('has 18+ items once the account has said yes, and only then does the game draw them', async () => {
    const worn = { owned: ['test_mature_trail'], row: { trail: 'test_mature_trail' } };
    const no = enterHub(new ItemsHub(worn)); await sharedItems.load();
    expect(sharedItems.shows('trail', 'test_mature_trail')).toBe(false);
    for (const unclear of [undefined, null, 1, 'true']) { no.matureOk = unclear; await sharedItems.load(); expect(ids()).not.toContain('test_mature_trail'); }
    enterHub(new ItemsHub({ ...worn, matureOk: true })); await sharedItems.load();
    expect(ids()).toEqual(expect.arrayContaining(['test_mature_trail', 'test_mature_title']));
    expect(sharedItems.shows('trail', 'test_mature_trail')).toBe(true);
  });
  it('offers a guest nothing that guests cannot win', async () => {
    enterHub(new ItemsHub({ owned: [], guest: true })); await sharedItems.load();
    expect(ids()).toEqual(['marina_anchor', 'hpos_speed_trail', 'pet_kennel_pup']);
  });
});

describe('a change', () => {
  const ready = async (o) => { const items = enterHub(new ItemsHub(o)); await sharedItems.load(); return items; };

  it('counts once the hub has saved it, for a guest too', async () => {
    const items = await ready({ guest: true });
    const saving = sharedItems.wear('raft', MARINA_ANCHOR);
    expect([sharedItems.saving, sharedItems.worn('raft')]).toEqual([MARINA_ANCHOR, '']);
    expect(await sharedItems.wear('trail', SPEED_TRAIL)).toBe('too_many');
    expect(await saving).toBe('saved');
    expect([sharedItems.saving, sharedItems.worn('raft'), items.row]).toEqual([null, MARINA_ANCHOR, { raft: MARINA_ANCHOR }]);
    expect(await sharedItems.wear('raft', RACING_STRIPES)).toBe('saved'); // the raft holds one
    expect([sharedItems.shows('raft', RACING_STRIPES), sharedItems.shows('raft', MARINA_ANCHOR)]).toEqual([true, false]);
  });

  it('empties a slot on purpose, also when the plaza has something in it', async () => {
    await ready({ plaza: { trail: SPEED_TRAIL } });
    expect(sharedItems.worn('trail')).toBe(SPEED_TRAIL);
    expect(await sharedItems.wear('trail', null)).toBe('saved');
    expect(sharedItems.worn('trail')).toBe('');
    expect(await sharedItems.wear('raft', RACING_STRIPES)).toBe('saved');
    expect(sharedItems.worn('trail')).toBe('');
  });

  it.each([['not_owned', 'not_owned'], ['bad_slot', 'bad_slot'], ['stale_seq', 'stale_seq'], ['no_session', 'no_session']])(
    'refused in the answer (%s) is told apart and takes over what the hub has', async (reason, result) => {
      const items = await ready({});
      items.reason = reason; items.row = { raft: RACING_STRIPES }; // changed on another device meanwhile
      expect(await sharedItems.wear('raft', MARINA_ANCHOR)).toBe(result);
      expect([sharedItems.saving, sharedItems.worn('raft')]).toEqual([null, reason === 'no_session' ? '' : RACING_STRIPES]);
    });

  it.each([['session_closed', 'no_session'], ['unauthorized', 'no_session'], ['rate_limited', 'too_many'], ['offline', 'not_saved'], ['inventory_unavailable', 'not_saved']])(
    'refused by an error (%s) is told apart and leaves what is worn', async (how, result) => {
      const items = await ready({ row: { raft: RACING_STRIPES } });
      items.trouble.equipItem.push(how);
      expect(await sharedItems.wear('raft', MARINA_ANCHOR)).toBe(result);
      expect([sharedItems.saving, sharedItems.worn('raft'), sharedItems.owns(MARINA_ANCHOR)]).toEqual([null, RACING_STRIPES, true]);
    });

  it('whose answer was lost asks the hub what became of it', async () => {
    const items = await ready({});
    items.trouble.equipItem.push('lost_answer');
    expect(await sharedItems.wear('raft', MARINA_ANCHOR)).toBe('saved');
    expect(sharedItems.worn('raft')).toBe(MARINA_ANCHOR);
    items.trouble.equipItem.push('lost_answer'); items.trouble.getInventory.push('offline');
    expect(await sharedItems.wear('raft', null)).toBe('no_answer');
    expect([sharedItems.worn('raft'), sharedItems.state, sharedItems.owns(MARINA_ANCHOR)]).toEqual([MARINA_ANCHOR, 'failed', true]);
  });

  it('a page that is open hears that the visit has ended, and only of its own visit', async () => {
    const heard = vi.fn(), off = sharedItems.onChange(heard);
    const before = await ready({}), items = await ready({});
    heard.mockClear();
    before.end(); expect(heard).not.toHaveBeenCalled();
    items.end(); expect(heard).toHaveBeenCalledOnce();
    expect(sharedItems.live).toBe(false);
    off();
  });
});

it('never reaches the save', async () => {
  const before = JSON.stringify(save.data), write = vi.spyOn(save, 'write');
  enterHub(new ItemsHub({ row: { trail: SPEED_TRAIL } })); await sharedItems.load();
  await sharedItems.wear('raft', MARINA_ANCHOR); await sharedItems.wear('raft', RACING_STRIPES);
  expect(JSON.stringify(save.data)).toBe(before);
  expect(write).not.toHaveBeenCalled();
  const stored = JSON.stringify({ ...localStorage });
  for (const id of ALL_THREE) expect(stored).not.toContain(id);
});
