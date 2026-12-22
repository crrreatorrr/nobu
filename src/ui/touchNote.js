// The title screen's line for touch-only devices: NOBU has no touch controls, so it asks for a
// keyboard or a controller. The first sign of either takes the line away for the rest of the visit.
const NOT_KEYBOARD = /^(Audio|Volume|Media|Browser|Power|Sleep|WakeUp)/; // a phone's or tablet's own side buttons
const TEXT_FIELD = 'input, textarea, [contenteditable]';                 // the on-screen keyboard types here
let found = false;

const padConnected = () => {
  try { return [...(navigator.getGamepads?.() || [])].some((pad) => pad && pad.connected !== false); } catch { return false; }
};
/** Touch points and nothing that points finely or hovers: a phone or tablet, not a laptop with a touch screen. */
const touchOnly = () => navigator.maxTouchPoints > 0
  && !!globalThis.matchMedia && !matchMedia('(any-pointer: fine)').matches && !matchMedia('(any-hover: hover)').matches;

/** Whether the title should show the line now. */
export const needsTouchNote = () => !found && touchOnly() && !padConnected();

/** Watches for the first key press or controller. Returns a function that stops and forgets (tests). */
export function watchForControls(target = window) {
  const hide = () => {
    found = true;
    for (const el of document.querySelectorAll('.touch-note')) el.remove();
  };
  const onKey = (e) => {
    if (e.code && !NOT_KEYBOARD.test(e.code) && !e.target?.matches?.(TEXT_FIELD)) hide();
  };
  target.addEventListener('keydown', onKey, true);
  target.addEventListener('gamepadconnected', hide);
  return () => { found = false; target.removeEventListener('keydown', onKey, true); target.removeEventListener('gamepadconnected', hide); };
}
