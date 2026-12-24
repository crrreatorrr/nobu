// The shared items against the hub SDK's own pretend hub. The same rules on this repo's own one, which has
// cases that the SDK's cannot make: tests/shared-items.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MARINA_ANCHOR, OWN_REWARD, RACING_STRIPES, SPEED_TRAIL, SharedItems } from '../src/hub/sharedItems.js';
import { next as sdk } from './hubNextSdk.js';

const OWNED = [MARINA_ANCHOR, SPEED_TRAIL, RACING_STRIPES, OWN_REWARD, 'fighter_duelist_title'];

/** NOBU opened from this hub, as src/hub/hubBridge.js has it after init. */
async function visit(hub, hash) {
  const _sdk = sdk.createHubSdk(hub.page('nobu', { hash: hash ?? await hub.enter('nobu') }).env);
  return new SharedItems({ _sdk, profile: await _sdk.init('nobu'), reach: 'ready', inSession: hash !== '' });
}
function newHub(options) {
  const hub = sdk.createMockHub(options);
  for (const id of OWNED) hub.player().give(id);
  return hub;
}

describe('on the SDK\'s mock hub', () => {
  beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('the catalog has the three items where the game looks for them, and says which is a perk', async () => {
    const items = await visit(newHub()); await items.load();
    const { defs } = items.inventory;
    for (const [id, slot, kind] of [[SPEED_TRAIL, 'trail', 'look'], [RACING_STRIPES, 'raft', 'look'], [MARINA_ANCHOR, 'raft', 'perk']]) expect(defs.get(id).uses.nobu).toMatchObject({ slot, kind });
    expect([...defs.values()].filter((d) => d.uses.nobu).map((d) => d.id).sort()).toEqual([SPEED_TRAIL, MARINA_ANCHOR, RACING_STRIPES].sort()); // a fourth needs code here
    expect(items.listed().map((d) => d.id)).toEqual(expect.arrayContaining(OWNED));
  });

  it('puts an item on, and the next visit has it from the start', async () => {
    const hub = newHub(), items = await visit(hub); await items.load();
    expect(await items.wear('raft', MARINA_ANCHOR)).toBe('saved');
    expect(await items.wear('trail', SPEED_TRAIL)).toBe('saved');
    const next = await visit(hub, await hub.enter('nobu', { confirm: true }));
    expect([next.worn('raft'), next.worn('trail'), next.inventory]).toEqual([MARINA_ANCHOR, SPEED_TRAIL, null]);
    await next.load();
    expect(await next.wear('raft', null)).toBe('saved');
    expect([next.worn('raft'), next.worn('trail')]).toEqual(['', SPEED_TRAIL]);
  });

  it('a list asked for before a change does not undo it when it comes after', async () => {
    const hub = newHub(), { rpc } = hub.client;
    let gate = null, open;
    // The hub has answered, and its answer takes a while to arrive.
    hub.client.rpc = async (id, ...rest) => { const answer = await rpc(id, ...rest); if (id === 'inventory.get') await gate; return answer; };
    const items = await visit(hub);
    await items.load();
    gate = new Promise((done) => { open = done; });
    let came = false;
    const loading = items.load().then(() => { came = true; });
    await vi.waitFor(() => expect(hub.calls('inventory.get')).toHaveLength(2));
    expect(await items.wear('raft', RACING_STRIPES)).toBe('saved');
    expect(came).toBe(false);
    open();
    await loading;
    expect([items.state, items.worn('raft'), hub.calls('inventory.get').length]).toEqual(['ready', RACING_STRIPES, 2]);
  });

  it('tells the refusals apart, and a failed read from an empty inventory', async () => {
    const hub = newHub(), items = await visit(hub);
    hub.fail('*', 'offline', 9); await items.load();
    expect([items.state, items.inventory]).toEqual(['failed', null]);
    for (let i = 0; i < 9 && items.state === 'failed'; i++) await items.load();
    expect(items.owns(MARINA_ANCHOR)).toBe(true);
    expect(await items.wear('trail', MARINA_ANCHOR)).toBe('bad_slot');
    const poor = await visit(sdk.createMockHub()); await poor.load();
    expect(poor.state).toBe('ready');
    expect(await poor.wear('raft', MARINA_ANCHOR)).toBe('not_owned');
  });

  it('does not say "not saved" when both answers are lost: the hub has it, and the next list shows it', async () => {
    const hub = newHub(), items = await visit(hub); await items.load();
    hub.fail('loadout.equip', 'lost_answer'); hub.fail('inventory.get', 'offline');
    expect(await items.wear('trail', SPEED_TRAIL)).toBe('no_answer');
    expect(items.worn('trail')).toBe('');
    await items.load();
    expect(items.worn('trail')).toBe(SPEED_TRAIL);
    hub.fail('loadout.equip', 'offline'); // never reached the hub, and its list says so
    expect(await items.wear('raft', RACING_STRIPES)).toBe('not_saved');
  });

  it('tells the page when the visit ends', async () => {
    const hub = newHub(), items = await visit(hub), heard = vi.fn(); await items.load();
    items.onChange(heard);
    hub.advance(6 * 3600_000 + 1000); document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(items.ended).toBe(true));
    expect(heard).toHaveBeenCalled();
  });

  it('has nothing on a hub from before items, and nothing without a session', async () => {
    const old = await visit(newHub({ features: [] }));
    expect([old.offered, old.live, old.worn('raft')]).toEqual([false, false, '']);
    const alone = await visit(newHub(), '');
    expect([alone.offered, alone.live, alone.worn('raft'), await alone.wear('raft', MARINA_ANCHOR)]).toEqual([true, false, '', 'no_session']);
  });
});
