// Hub payouts (Hub Tickets through hub.bank, boss defeats through hub.reportBoss: the cross-game
// cones_tip Relic and the Bird and Cat pets)
// are only sent for runs God Mode never touched. A run is God-assisted when God Mode was on at its
// start, was switched on at any point during it (session.godUsed, see Session.markGodUsed), or is on
// now. Local progress (the save's Tickets, medals, unlocks) is unchanged; only the hub sends stop.
// hub.submitScore already skips God-assisted trials in Session._finishTrial.
import { save } from '../core/save.js';
import { hub } from '../hub/hubBridge.js';

export function hubRewardsBlocked(session, data = save.data) {
  return !!(data?.godMode || session?.godUsed || session?.stats?.godUsed || session?.game?.player?.god);
}

// hub.bank for this attempt's whole Tickets, unless the run is God-assisted.
export function bankAttempt(session, { amount = session?.levelTickets, durable = session?.attemptDurable } = {}) {
  if (!session || hubRewardsBlocked(session)) return Promise.resolve(false);
  return hub.bank(session.attemptId, amount, durable)
    .then(() => true, (err) => { console.warn('[hub] bank failed', err); return false; });
}

// Every dog is home since this clear: the hub's own reward for it. An assisted run sends nothing itself;
// the save it leaves counts on the next visit (src/game/accountPages.js).
export function reportKennelClear(session) {
  if (!session || hubRewardsBlocked(session) || !session.clearResult?.st.kennelFresh?.includes('golden')) return;
  session.game?.kennelDone?.();
}

// Story bosses the hub has a nobu.boss_defeated rule for (metaverse-hub item_grant.ts RULES and
// game.event_rule): bird -> pet_mecha_sproto, cat -> pet_conehead_sproto, cone -> cones_tip.
export const HUB_BOSSES = ['bird', 'cat', 'cone'];

// hub.reportBoss for this session's boss, unless the run is God-assisted.
export function reportBossDefeat(session) {
  if (!session || hubRewardsBlocked(session)) return Promise.resolve(false);
  return hub.reportBoss(session.attemptId, session.def.bossKey, session.attemptDurable)
    .then(() => true, (err) => { console.warn('[hub] relic failed', err); return false; });
}
