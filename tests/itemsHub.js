// A pretend hub with items for the tests: the calls hub SDK 0.17.0 adds (init's `worn` and `account`,
// supports, getInventory, equipItem), answered by the rules of the hub's contract, for one account.
// The hub's own mock comes with 0.17.0: tests/shared-items-sdk.test.js checks the same things on it.
import { hub } from '../src/hub/hubBridge.js';
import { hubError } from './sdkState.js';

const look = (slot, text) => ({ slot, kind: 'look', text });
const def = (row) => ({ howTo: '', uses: {}, mature: false, signedInOnly: false, status: 'live', ...row });
/** Rows as the hub has them, and made-up ones (test_) for the cases it has none of today. */
export const CATALOG = [
  def({ id: 'marina_anchor', name: 'Marina Anchor', sort: 160, howTo: 'Clear stage 1, Tidebreak Marina, alone or online.', uses: { nobu: { slot: 'raft', kind: 'perk', text: 'Saves you from one raft fall. Solo only.' }, 'sproto-racer': look('decal', 'An anchor on your kart.') } }),
  def({ id: 'hpos_speed_trail', name: 'Speed Trail', sort: 200, howTo: 'Collect all 8 emeralds in HPOS10I.', uses: { hub: look('trail', 'A speed trail behind you in the plaza.'), nobu: look('trail', 'A speed trail behind Nobu.') } }),
  def({ id: 'pet_kennel_pup', name: 'Kennel Pup', sort: 210, howTo: 'Free every dog in NOBU: Saviour Dog.', uses: { hub: look('pet', 'Follows you.'), hpos10i: look('pet', 'Follows you.') } }),
  def({ id: 'racer_racing_stripes', name: 'Racing Stripes', sort: 250, howTo: 'Win an online race in Sproto Racer.', signedInOnly: true, uses: { hpos10i: look('feet', 'Striped shoes.'), nobu: look('raft', 'A striped raft.') } }),
  def({ id: 'fighter_duelist_title', name: 'Duelist', sort: 260, howTo: 'Win an online duel in Sproto Fighter.', signedInOnly: true, uses: { hub: look('title', 'Shown with your name.') } }),
  def({ id: 'duel_warlock_robe', name: 'Warlock Robe', sort: 230, uses: { hub: look('outfit', 'Wear the robe.') } }), // nothing to do here
  def({ id: 'test_mature_trail', name: 'Grown-up Trail', sort: 201, mature: true, uses: { nobu: look('trail', 'A trail.') } }),
  def({ id: 'test_mature_title', name: 'Grown-up', sort: 261, mature: true, uses: { hub: look('title', 'A title.') } }),
  def({ id: 'test_soon', name: 'Soon', sort: 270, status: 'unreleased', uses: { nobu: look('raft', 'A new raft.') } }),
  def({ id: 'test_gone', name: 'Gone', sort: 271, status: 'retired', uses: { nobu: look('raft', 'An old raft.') } }),
];
export const ALL_THREE = ['hpos_speed_trail', 'racer_racing_stripes', 'marina_anchor'];
/** Every account has it, so a list without anything is one the hub could not read. */
const STARTER = 'pet_starter';
const targetNames = { hub: 'the plaza', nobu: 'NOBU: Saviour Dog', hpos10i: 'HPOS10I', 'sproto-racer': 'Sproto Racer' };

export class ItemsHub {
  constructor({ owned = ALL_THREE, row = {}, plaza = {}, ranked = false, guest = false, matureOk = false } = {}) {
    this.owned = new Set(owned);
    this.row = { ...row };   // what the player chose for this game; null is empty on purpose
    this.plaza = { ...plaza }; // what he wears in the plaza
    Object.assign(this, { ranked, guest, matureOk, session: true, features: true, status: 'live', gate: null, calls: [] });
    /** The next calls go wrong like this, one each: 'offline', 'lost_answer', 'empty', 'no_items', or a code. */
    this.trouble = { getInventory: [], equipItem: [] };
    this.watching = new Set();
  }

  /** The hub session is over, and the SDK has learned of it. */
  end() { this.status = 'ended'; for (const fn of [...this.watching]) fn({ status: 'ended' }); }

  shown() {
    const out = {};
    for (const slot of ['raft', 'trail', 'title']) {
      const id = slot in this.row && slot !== 'title' ? this.row[slot] : this.plaza[slot];
      if (id && this.owned.has(id)) out[slot] = id;
    }
    return out;
  }

  async _answer(call, work) {
    this.calls.push(call);
    if (this.gate) await this.gate;
    const how = this.trouble[call].shift();
    if (how === 'offline') throw new TypeError('Failed to fetch');
    if (how === 'empty') return { ...work(), defs: new Map(), items: [], shown: {} };
    if (how === 'no_items') return { ...work(), items: [], shown: {} };
    if (how && how !== 'lost_answer') throw hubError(how);
    const result = work();
    if (how === 'lost_answer') throw hubError('timeout');
    return result;
  }

  _equip({ slot, itemId }) {
    const refuse = (reason) => ({ ok: false, slots: { ...this.row }, reason });
    if (!this.session) return refuse('no_session');
    if (this.reason) { const reason = this.reason; this.reason = null; return refuse(reason); }
    if (itemId !== null && CATALOG.find((d) => d.id === itemId)?.uses.nobu?.slot !== slot) return refuse('bad_slot');
    if (itemId !== null && !this.owned.has(itemId)) return refuse('not_owned');
    this.row = { ...this.row, [slot]: itemId };
    return { ok: true, slots: { ...this.row } };
  }

  /** `old`: an SDK like the vendored 0.16.1, without any of the new members. */
  sdk(old = false) {
    if (old) return {};
    return {
      supports: (feature) => this.session && this.features && feature === 'items.v1',
      sessionState: () => ({ status: this.session ? this.status : 'none' }),
      onSessionState: (fn) => { this.watching.add(fn); return () => this.watching.delete(fn); },
      getInventory: () => this._answer('getInventory', () => (this.session
        ? { catalogVersion: 'v1', defs: new Map(CATALOG.map((d) => [d.id, d])), targetNames, matureOk: this.matureOk, items: [STARTER, ...this.owned].map((id) => ({ id, qty: 1 })), worn: { hub: { slots: this.plaza }, game: { slots: this.row } }, shown: this.shown() }
        : { catalogVersion: '', defs: new Map(), targetNames: {}, matureOk: false, items: [], worn: { hub: { slots: {} }, game: null }, shown: {} })),
      equipItem: (input) => this._answer('equipItem', () => this._equip(input)),
    };
  }
}

/** The game was opened from this hub. `old`: with an SDK that knows nothing of items. */
export function enterHub(items, { old = false, bridge = hub } = {}) {
  bridge._sdk = items.sdk(old);
  bridge.reach = 'ready';
  bridge.inSession = items.session;
  bridge.profile = { playerId: 'player-1', ranked: items.ranked, relics: [], ...(old ? {} : { account: { guest: items.guest }, worn: items.session ? items.shown() : undefined }) };
  return items;
}

/** Lets the answers that are ready arrive. */
export async function settle() { for (let i = 0; i < 20; i++) await Promise.resolve(); }
