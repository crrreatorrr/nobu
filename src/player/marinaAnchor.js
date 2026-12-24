// The Marina Anchor (Coop Battle's Relic, worn in the `raft` slot; src/hub/sharedItems.js): one fall off
// the raft per level run is not the end. Nobu is back on the water a run-up before the drop, and must
// still make the jump. It counts as a death for Good Boy and Perfect, and costs no life. It is a perk, so
// it is off in time trials, Smog Remix, Boss Rush, Gauntlets and Ranked. God Mode has its own rescue,
// and this is not it: the run is not marked as assisted.
import { audio } from '../audio/audio.js';
import { MARINA_ANCHOR, competitiveRun, sharedItems } from '../hub/sharedItems.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const RUN_UP = 10, SPEED = 0.5; // metres before the drop and share of full speed: both falls can be made from there

/** Worn, allowed in this run and not used yet. The raft shows the anchor just as long. */
export function anchorReady(session, loadout = session?.game?.loadout) {
  return !!session && !session.anchorUsed && sharedItems.shows('raft', MARINA_ANCHOR, competitiveRun(session, loadout));
}

/** Called where Nobu would die below the water. True when the Anchor has pulled him out. */
export function anchorSave(player, stage) {
  const session = player.game.session, ride = player.ride, span = ride?.raftSpan;
  if (player.god || ride?.meshKind !== 'raft' || !span || !anchorReady(session, player.game.loadout)) return false;
  session.anchorUsed = true;
  session.deaths++;
  // Back to the water he last rode on, and far enough before a waterfall's lip to reach full speed again.
  const safe = player.lastSafe || player.pos, from = stage.track.project(safe.x, safe.z).s;
  const fall = span.falls.find(([lip, landing]) => from <= landing && (player.body.s ?? from) >= lip);
  const to = Math.max(span.d0 + 1.5, fall ? Math.min(from, fall[0] - RUN_UP) : from);
  const half = span.cfg.w / 2 - 1.2, u = Math.max(-half, Math.min(half, player.body.u ?? 0));
  audio.play('sfx_nobu_splash');
  player.popBack(stage.track.toWorld(to, u, span.cfg.y + 0.02));
  Object.assign(player.body, { s: to, u });
  ride.speedK = SPEED;
  const name = sharedItems.inventory?.defs.get(MARINA_ANCHOR)?.name;
  player.game.ui?.banner('SAVED!', name ? `${esc(name)}: used for this run` : 'Used for this run', 1.8);
  player.game.feedback?.breadcrumb('anchor_save', { s: Math.round(to) });
  return true;
}
