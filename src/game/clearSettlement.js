// A won stage is paid and saved the moment it is won (the boss's last hit, or the goal): leaving or
// reloading during the victory scene loses nothing. The results screen later shows this same result,
// so nothing is paid, counted or announced twice.
import { save } from '../core/save.js';
import { LEVELS, levelDef } from '../levels/registry.js';
import { boneContext, runBones, applyRunResults } from './bones.js';
import { bankChain } from './rewards.js';
import { bankPerfect } from './mastery.js';
import { noticeKennelMilestones } from './progress.js';
import { unlockFollowingMain } from './mainProgression.js';
import { bankAttempt, reportKennelClear } from './hubRewards.js';

function bankBoneResults(session, st) {
  const ctx = boneContext(session, st.godUsed || session.godUsed || save.data.godMode);
  if (ctx.trial || ctx.remix || ctx.rush) return [];
  const d = save.data;
  st.chainRecord = bankChain(d, session.level, st, ctx);
  const fresh = applyRunResults(d, session.level, runBones(st, ctx), { bonus: (session.def || levelDef(session.level)).bonus });
  for (const id of st.freedIds || []) {
    const localId = id.startsWith(`${session.level}:`) ? id.slice(String(session.level).length + 1) : id;
    if (Object.hasOwn((session.def || levelDef(session.level)).dogs || {}, localId)) d.dogsFreed[`${session.level}:${localId}`] = true;
  }
  if (Object.keys(d.dogsFreed).length) d.open.kennel = true;
  st.perfectFresh = !(session.def || levelDef(session.level)).bonus && bankPerfect(d, session.level, st.perfectCandidate === true, ctx);
  st.kennelFresh = noticeKennelMilestones(d, LEVELS);
  return fresh;
}

/**
 * Saves and banks this session's win, once. `kind` is 'boss', 'goal' (a main level without a boss)
 * or 'bonus'. Returns { n, st, fresh } for the results screen, the same object on every later call.
 */
export function settleClear(session, kind) {
  if (session.clearResult) return session.clearResult;
  const d = save.data, n = kind === 'boss' ? levelDef(session.level).id : session.level;
  const st = session.stats || { tickets: session.levelTickets, broken: 0, breakables: 0, dogs: 0, dogsTotal: 0 };
  const fresh = bankBoneResults(session, st);
  save.setBestDogs(n, st.dogs);
  if (kind === 'bonus') {
    d.bonus ||= {};
    d.bonus[n] = { ...d.bonus[n], beaten: true, best: Math.max(d.bonus[n]?.best || 0, st.tickets) };
    d.open[n] = true;
  } else {
    save.setBeaten(n);
    if (kind === 'boss') {
      d.unlocked = Math.max(d.unlocked, Math.min(3, n + 1));
      for (let id = 1; id <= d.unlocked; id++) d.open[id] = true;
      if (n === 1) d.open.ride = true;
      if (n === 2) d.open.cave = true;
      st.goldenEarned = save.boneOf(n);
      // `finished` and `seenFinale` wait for the credits: a player who leaves now still gets the
      // ending, on the next map visit (Game._playOwedEnding).
    }
    // The game announces the new chapters on the next map visit.
    if (session.game?._unlockMainChapters) session.game._unlockMainChapters();
    else unlockFollowingMain(d, LEVELS);
  }
  const result = session.clearResult = { n, st, fresh };
  save.write();
  bankAttempt(session);
  reportKennelClear(session);
  return result;
}
