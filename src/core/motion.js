// "Reduce motion": the player's choice in Settings (On or Off), or else the device's own setting. When it
// is on, menus stand still, the camera does not shake, and flashes and fast blinking are calmed. Warnings
// stay: a blinking tell becomes a steady light, never nothing. Nothing here changes timing or damage.
import { save } from './save.js';

export const MOTION_CHOICES = Object.freeze(['auto', 'on', 'off']);
let query = null, from = null;
/** The device's setting as a MediaQueryList, or null. Read every frame, so it is kept. */
export function systemMotion() {
  const match = globalThis.matchMedia;
  if (match !== from) { from = match; query = match?.call(globalThis, '(prefers-reduced-motion: reduce)') ?? null; }
  return query;
}
export function reducedMotion() {
  const choice = save.data?.reduceMotion;
  return choice === 'on' || (choice !== 'off' && !!systemMotion()?.matches);
}
/** A light that blinks as a warning: `on` as it is, or steadily on with reduced motion. */
export const blinkOn = (on) => reducedMotion() || !!on;
/** How many decorative particles to make. */
export const calmCount = (n) => (n > 1 && reducedMotion() ? Math.ceil(n * 0.4) : n);
/** A flash with reduced motion: this much of its brightness and size. */
export const CALM_FLASH = Object.freeze({ k: 0.3, size: 0.6 });
