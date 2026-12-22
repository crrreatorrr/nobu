// Standing still is never safe in a boss fight: when Nobu keeps to one spot too long, something falls on it.
// It uses the ordinary landing marker, so the way out is to step off the ring.
import { audio } from '../audio/audio.js';

export const IDLE_DROP = Object.freeze({
  radius: 1.6, // moving this far from the spot starts the count again
  first: 5,    // seconds on one spot before the first drop
  next: 3,     // seconds between drops after that
  delay: 1.2,  // from the marker to the impact
  size: 1.3,   // hit radius
});

export function resetIdleDrop(boss) { boss.idleSpot = null; boss.idleT = 0; }

export function idleDrop(boss, dt) {
  const p = boss.player;
  if (!p || p.dead) { resetIdleDrop(boss); return; }
  if (!boss.idleSpot || Math.hypot(p.pos.x - boss.idleSpot.x, p.pos.z - boss.idleSpot.z) > IDLE_DROP.radius) {
    boss.idleSpot = { x: p.pos.x, z: p.pos.z };
    boss.idleT = 0;
    return;
  }
  // The count waits while he cannot move or be hit, while the boss is open, and where the attack asks him to hold a spot.
  if (p.frozen || p.mode === 'trapped' || p.invulnT > 0 || boss.vulnerable || boss.holdingSpotIsRight) return;
  boss.idleT += dt;
  if (boss.idleT < IDLE_DROP.first) return;
  boss.idleT = IDLE_DROP.first - IDLE_DROP.next;
  const deck = p.body?.ground?.max ? p.body.ground : null;
  const { x, z } = p.pos;
  const groundY = deck ? deck.max.y : boss.stage.world?.groundBelow?.(x, p.pos.y + 0.1, z) ?? boss.ground ?? 0;
  if (!Number.isFinite(groundY)) return; // over a pit
  const pr = boss.idleDropShot(x, groundY, z);
  pr.deck = deck; // the Queen's candles rise and sink: the marker rides along
  audio.play('sfx_boss_charge', 1.5, { pos: p.pos });
}
