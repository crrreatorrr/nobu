// What the player won in the hub's other games and uses here: the Speed Trail (slot `trail`), and on
// the raft either Racing Stripes or the Marina Anchor (slot `raft`, so one at a time).
//
// What is worn comes with init(), so a level never waits for it. The inventory (names, texts, what is
// owned) loads in the background and is asked for again when the Items page opens. The hub owns all of
// it: nothing here is ever written to the save, and none of it is wardrobe gear (src/gear).
//
// The vendored SDK 0.16.1 has none of these calls. Each is looked for first: without them nothing is
// worn and the Island map has no Items row. Once 0.17.0 is vendored this starts by itself.
import { checkpointHelpAllowed } from '../game/dda.js';
import { hub } from './hubBridge.js';

export const TARGET = 'nobu';
export const SPEED_TRAIL = 'hpos_speed_trail';
export const RACING_STRIPES = 'racer_racing_stripes';
export const MARINA_ANCHOR = 'marina_anchor';
/** What this game gives (free every dog). It has no use here, but the page lists it. */
export const OWN_REWARD = 'pet_kennel_pup';
/** Known to change play even before the catalog is here to say so. */
const PERKS = new Set([MARINA_ANCHOR]);

/**
 * `saved`, a refusal by the hub, `not_saved`: the answer was lost and the hub's list does not have it, or
 * `no_answer`: the list did not come either, so nobody knows.
 */
const REFUSALS = {
  not_owned: 'not_owned', bad_slot: 'bad_slot', stale_seq: 'stale_seq', rate_limited: 'too_many',
  no_session: 'no_session', session_closed: 'no_session', unauthorized: 'no_session', unauthenticated: 'no_session',
};
const ID = /^[a-z0-9_]{1,48}$/;

/** Slot to item id, from an answer nobody has checked. Anything else in it is dropped. */
export function readLook(value) {
  const look = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return look;
  for (const [slot, id] of Object.entries(value)) if (ID.test(slot) && typeof id === 'string' && ID.test(id)) look[slot] = id;
  return look;
}

/** How this game uses the item now, or null: no use here, or a perk in `competitive` play. As the SDK's own from 0.17.0 on. */
export function usableHere(def, target, competitive) {
  const use = def?.uses?.[target];
  return use && !(competitive && use.kind === 'perk') ? use : null;
}

/** Titles are worn in the plaza and go with the player's name everywhere. */
export const isTitle = (def) => def?.uses?.hub?.slot === 'title';

/**
 * Perks are off: time trials, Smog Remix, Boss Rush, Box Gauntlets, boss fights, whatever a medal or a
 * board hangs on, and all of a Ranked visit. Sessions never carry `ranked`: the loadout knows it.
 */
export function competitiveRun(session, loadout) {
  return !checkpointHelpAllowed(session || {}) || !!session?.def?.gauntlet || loadout?.ranked === true;
}

export class SharedItems {
  constructor(bridge) {
    this.hub = bridge;
    this.listeners = new Set();
    this._source = null; // the init answer all of this belongs to; null without a session
    this._stamp = 0;     // a new visit and every change raise it: an inventory asked for before that is dropped
    this._clear();
  }

  _clear() {
    /** The last inventory that did load. It stays when a later one does not. */
    this.inventory = null;
    /** 'idle' | 'loading' | 'ready' | 'failed' */
    this.state = 'idle';
    /** The item being put on or taken off, until the hub has answered. */
    this.saving = null;
    this.look = {};
  }

  /** `fn()` runs when what is worn, the inventory or how loading it goes has changed. Returns an unsubscribe. */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _tell() {
    for (const fn of [...this.listeners]) {
      try { fn(); } catch (err) { console.warn('[items] listener failed', err); }
    }
  }

  // A visit began or is another one: what was known about the player before is not about this one.
  _follow() {
    const hub = this.hub, source = hub.reach === 'ready' && hub.inSession ? hub.profile : null;
    if (source === this._source) return;
    this._source = source;
    // The visit can end while the Items page is open: then the page has to say so (SDK 0.17.0).
    this._unwatch?.();
    this._unwatch = source ? hub._sdk?.onSessionState?.(() => this._tell()) : null;
    this._stamp++;
    this._clear();
    this.look = readLook(source?.worn);
  }

  /** The hub session is over: play goes on with what is worn, but nothing can be changed. */
  get ended() { return this.hub._sdk?.sessionState?.()?.status === 'ended'; }

  /** A live visit to a hub that has items. */
  get live() {
    this._follow();
    return !!this._source && !this.ended && this.hub._sdk?.supports?.('items.v1') === true;
  }

  /** Whether the map has an Items row: not with an SDK, nor on a hub, from before there were items. */
  get offered() {
    this._follow();
    const sdk = this.hub._sdk;
    return typeof sdk?.getInventory === 'function' && (!this._source || this.ended || sdk.supports?.('items.v1') === true);
  }

  /** The item in a slot ('' for none), whether or not it does anything now. */
  worn(slot) {
    this._follow();
    return this.look[slot] ?? '';
  }

  /** Whether this game draws or uses `id` now. */
  shows(slot, id, competitive = false) {
    if (this.worn(slot) !== id) return false;
    const def = this.inventory?.defs.get(id);
    // Before the catalog is here: these three ids are the only ones the game knows, and none is 18+.
    if (!def) return !(competitive && PERKS.has(id));
    return usableHere(def, TARGET, competitive) !== null && this._mayShow(def);
  }

  owns(id) { return this.inventory?.items.some((item) => item.id === id) === true; }

  get guest() { return this._source?.account?.guest === true; }

  /**
   * What the Items page lists: what has a use here, the titles, and this game's own reward. Not on it:
   * 18+ items until the account has said yes, what is not out yet or gone, and, for a guest, what
   * guests cannot win.
   */
  listed() {
    return [...(this.inventory?.defs.values() ?? [])]
      .filter((def) => (this.useHere(def) || def.id === OWN_REWARD) && this._mayShow(def) && def.status === 'live' &&
        !(this.guest && def.signedInOnly && !this.owns(def.id)))
      .sort((a, b) => a.sort - b.sort);
  }

  /** What an item does here, whether or not it is off right now. A title only goes with the name. */
  useHere(def) { return usableHere(def, TARGET, false) ?? (isTitle(def) ? def.uses.hub : null); }

  /** The slot of this game it goes in, or null: a title, or this game's own reward. */
  slotOf(def) { return def?.uses?.[TARGET]?.slot ?? null; }

  isWorn(def) {
    const slot = this.slotOf(def) ?? (isTitle(def) ? 'title' : null);
    return slot !== null && this.worn(slot) === def.id;
  }

  // Anything but a clear yes is a no.
  _mayShow(def) { return !def.mature || this.inventory?.matureOk === true; }

  /** Asks the hub for the inventory. The last copy stays in use meanwhile, and if this fails. */
  async load() {
    if (!this.live || this.state === 'loading' || this.saving !== null) return;
    const stamp = ++this._stamp;
    this.state = 'loading';
    this._tell();
    const inventory = await this._ask();
    if (stamp === this._stamp) this._take(inventory);
  }

  // The inventory, or null when there is none to trust: no answer, no session behind it, no catalog in it, or
  // nothing owned, because every account has the starter items.
  async _ask() {
    try {
      const inventory = await this.hub._sdk.getInventory();
      return inventory?.worn?.game && inventory.defs?.size > 0 && inventory.items?.length > 0 ? inventory : null;
    } catch (err) {
      console.info('[items] the inventory did not load', err?.code ?? err);
      return null;
    }
  }

  _take(inventory) {
    this._follow();
    if (inventory) {
      this.inventory = inventory;
      this.look = readLook(inventory.shown);
    }
    this.state = inventory ? 'ready' : 'failed';
    this._tell();
  }

  /** Puts `id` in a slot of this game, or empties it (null). It is worn once the hub has saved it. */
  async wear(slot, id) {
    if (!this.live) return 'no_session';
    if (this.saving !== null) return 'too_many';
    const stamp = ++this._stamp;
    this.saving = id ?? this.worn(slot);
    this.state = this.inventory ? 'ready' : 'idle';
    this._tell();
    let result, row = null;
    try {
      const answer = await this.hub._sdk.equipItem({ target: TARGET, slot, itemId: id });
      result = answer?.ok ? 'saved' : REFUSALS[answer?.reason] ?? 'no_answer';
      row = answer?.slots;
    } catch (err) {
      result = REFUSALS[err?.code] ?? 'no_answer';
    }
    this._follow();
    if (stamp !== this._stamp) return 'no_session';
    // The answer has the hub's own row also when it refused: another device may have changed it.
    if (row && result !== 'no_session') this._applyRow(row);
    if (result === 'no_answer' || result === 'not_owned') {
      // Saved with the answer lost, or this list is old: the hub knows, if it answers now.
      const inventory = await this._ask();
      this._follow();
      if (stamp !== this._stamp) return 'no_session';
      this.saving = null;
      this._take(inventory);
      if (!inventory || result !== 'no_answer') return result;
      return this.worn(slot) === (id ?? '') ? 'saved' : 'not_saved';
    }
    this.saving = null;
    this._tell();
    return result;
  }

  _applyRow(slots) {
    const look = { ...this.look };
    // A slot the row does not have still shows what is worn in the plaza.
    for (const slot of Object.keys(slots)) delete look[slot];
    this.look = { ...look, ...readLook(slots) };
  }
}

export const sharedItems = new SharedItems(hub);
