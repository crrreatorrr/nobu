// The player's hub account, as NOBU uses it: how a page load began, when "Sign in" makes sense, and
// NOBU's own reward for the other games. What the player sees of it is in src/game/accountPages.js.
// Everything here needs hub SDK 0.17.0 (nextSdk.js) and does nothing with an older one.
import { save } from '../core/save.js';
import { LEVELS } from '../levels/registry.js';
import { kennelStatus } from '../game/kennelData.js';
import { hub, HUB_URL } from './hubBridge.js';
import { announceEarned, beginHubVisit, reportGoal } from './nextSdk.js';

/** Before anything reads the address: after a sign-in this puts back what stood there when the player left. */
export function beginVisit() {
  beginHubVisit?.('nobu', { hubUrl: HUB_URL });
}

/** What the button to the hub's sign-in says, or null for none: signed in already, not known yet, or an SDK that cannot. */
export function signInLabel() {
  if (!beginHubVisit || hub.reach === 'pending') return null;
  if (!hub.inSession || hub.sessionOver()) return 'SIGN IN';
  return hub.profile?.account?.guest === true ? 'CREATE ACCOUNT' : null;
}

const GOAL = 'nobu.kennel_complete';
/** The pet it gives. It has no use in NOBU; the hub's catalog has its name. */
const PUP = 'pet_kennel_pup';

/** Whether the save has every dog home, however long ago that was. */
export const kennelComplete = () => kennelStatus(save.data, LEVELS).unlocks.includes('golden');

/**
 * Tells the hub that every dog is home, which gives the Kennel Pup once per account. `show({ def, text })`
 * runs when the hub has confirmed that he got it now, and never before. True when the player has it.
 * Safe to call again: the SDK sends the goal once per page load, and once more only if no answer came.
 */
export async function reportKennel(show) {
  let init = hub.profile;
  const sdk = hub._sdk;
  if (!reportGoal || hub.reach !== 'ready' || !hub.inSession || !sdk || !init) return false;
  // A goal from before a reload can go out while init runs: then he has the pup already, but nobody told him.
  const isNew = init.newItems?.includes(PUP) === true;
  if (isNew) init = { ...init, items: init.items?.filter((id) => id !== PUP) };
  else if (init.items?.includes(PUP)) return true;
  const granted = isNew ? [PUP] : await reportGoal(sdk, init, GOAL);
  // Nothing granted can also mean a lost answer, or a first send that went through before a reload. Then the
  // inventory knows, but only next to a list of what was owned at the start: an empty one could not be read.
  const look = granted.length ? granted : init.items?.length ? [PUP] : [];
  let has = false;
  await announceEarned(sdk, init, (earned) => { has = true; show(earned); }, look);
  return has;
}

/** Whether this hub gives items at all. */
export const hubHasItems = () => hub._sdk?.supports?.('items.v1') === true;
