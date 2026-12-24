// The Items page of the Island map, beside the Wardrobe: what the player won in the hub's other games and
// can use here, his titles, and what this game gives for the others. Names and texts are the hub's own.
// One row an item: Worn, Owned or Locked, and what it does or how to get it. Choosing an owned one puts it
// on or takes it off, and the row changes once the hub has saved that. A title is chosen in the plaza.
//
// A list that did not load is never shown as an empty one: the page says so and offers Try again.
// Rows that cannot be chosen take the focus all the same: keys and pads scroll by it, and each says how to
// get the item.
import { audio } from '../audio/audio.js';
import { QUIET_MS } from './accountPages.js';
import { TARGET, competitiveRun, isTitle, sharedItems as items, usableHere } from '../hub/sharedItems.js';

export const ITEMS_TEXT = Object.freeze({
  title: 'Items',
  note: 'Choose an item to wear it or take it off. The raft holds one at a time.',
  connecting: 'Connecting to the hub…',
  loading: 'Asking the hub for your items…',
  noVisit: ['No items without the hub', 'Enter NOBU from the hub to use what you won in the other games.'],
  noVisitSignIn: ['No items without the hub', 'Sign in, or enter NOBU from the hub, to use what you won in the other games.'],
  endedSignIn: 'Your hub visit has ended. Sign in again to change items.',
  signIn: 'Sign in',
  failed: ['Your items did not load', 'Nothing is lost. The hub did not answer.'],
  oldList: 'The hub did not answer. This is the list from before.',
  again: 'Try again',
  perk: 'Off in time trials, Smog Remix, Boss Rush, Gauntlets and Ranked.',
  titles: 'Titles are chosen in the plaza.',
  use: (places) => `Yours. Use it in ${places}.`,
  // What became of a change, unless it was saved.
  refused: Object.freeze({
    not_owned: 'Not saved: the hub says you do not have this item.',
    bad_slot: 'Not saved: the hub says this cannot be worn here.',
    stale_seq: 'Not saved: it was changed on another device meanwhile. Try again.',
    no_session: 'Your hub visit has ended. Enter NOBU from the hub again to change items.',
    too_many: 'Not saved: too many changes at once. Wait a moment.',
    not_saved: 'Not saved: the hub did not answer. Try again.',
    no_answer: 'The hub did not answer, so we do not know if this was saved. Try again.',
  }),
});
const T = ITEMS_TEXT;
const SETTLE_MS = 350;
const row = (id, label, run, extra = {}) => ({ id, label, run, ...extra });
const said = ([label, detail]) => row('status', label, null, { locked: true, detail });

/** The row of the Island map, or none where the hub has no items at all. */
export function itemsRow(g) {
  return items.offered ? [row('items', T.title, () => openItems(g))] : [];
}

function openItems(g) {
  // An answer that comes while the page is up is drawn at once. One watcher for the whole visit.
  g._itemsWatch ||= items.onChange(() => { if (g.trail?.page === 'items') g.drawTrail(); });
  g.showTrail('items');
  items.load();
}

export function itemsPage(g, back) {
  const page = g.trail, listed = items.inventory ? items.listed() : null, rows = [];
  const signIn = !items.live && g.canSignIn(), ended = signIn ? T.endedSignIn : T.refused.no_session;
  if (!listed) page.waited = true;
  // The list has just come under the player's finger: a tap on its way to Back must not put something on.
  else if (page.waited && !page.since) page.since = performance.now();
  // The visit has just ended on the open page: a tap on its way to Back must not leave the game.
  if (signIn && page.signIn === false) page.quietUntil = performance.now() + QUIET_MS;
  page.signIn = signIn;
  let note = page.said || '';
  if (listed) {
    rows.push(...listed.map((def) => itemRow(g, def)));
    if (items.state === 'failed') note ||= T.oldList;
    if (!items.live) note = ended;
  } else if (items.hub.reach === 'pending') rows.push(said([T.connecting]));
  else if (!items.live) rows.push(said(items.ended ? [ended] : signIn ? T.noVisitSignIn : T.noVisit));
  else if (items.state === 'failed') rows.push(said(T.failed));
  else rows.push(said([T.loading]));
  if (items.live && items.state === 'failed') rows.push(row('again', T.again, () => { page.said = ''; items.load(); }));
  rows.push(back);
  // The last row, as on the title: it can come while the page is open, and moves no other one.
  if (signIn) rows.push(row('signin', T.signIn, () => g.leaveToSignIn()));
  return { title: T.title, rows, note: note || (listed ? T.note : '') };
}

function itemRow(g, def) {
  const owned = items.owns(def.id), slot = items.slotOf(def), worn = items.isWorn(def), use = items.useHere(def);
  const off = slot && use.kind === 'perk' && !usableHere(def, TARGET, competitiveRun(null, g.loadout));
  const value = items.saving === def.id ? 'Saving…' : worn ? (off ? 'Worn, off in Ranked' : 'Worn') : owned ? 'Owned' : 'Locked';
  const extra = { value, detail: about(def, owned, slot, use), current: worn };
  if (!owned || !slot || !items.live) return row(def.id, def.name, null, { ...extra, locked: true, readable: true });
  return row(def.id, def.name, () => choose(g, def, slot, worn), extra);
}

function about(def, owned, slot, use) {
  if (!owned) return def.howTo;
  if (slot) return use.kind === 'perk' ? `${use.text} ${T.perk}` : use.text;
  if (isTitle(def)) return T.titles;
  const names = items.inventory.targetNames ?? {};
  return T.use(Object.keys(def.uses).map((target) => names[target]).filter(Boolean).join(', '));
}

async function choose(g, def, slot, worn) {
  const page = g.trail;
  if (items.saving !== null || performance.now() - (page.since ?? -Infinity) < SETTLE_MS) return;
  page.said = '';
  const result = await items.wear(slot, worn ? null : def.id);
  if (g.trail !== page) return; // he has left the page
  page.said = result === 'saved' ? '' : T.refused[result];
  audio.play(result === 'saved' ? 'ui_confirm' : 'ui_error');
  g.drawTrail();
}
