// Keeps the page still under the player's thumbs. The stylesheet stops scrolling, pull-to-refresh and
// double-tap zoom (touch-action, overscroll-behavior); this stops what is left: Safari's own pinch
// gesture, the menu Android opens on a long press, and the page Safari leaves shifted after its
// on-screen keyboard closes. Text fields and the hub's feedback window (outside #app) keep working.

/** Installs the guards for the whole page. Returns a function that takes them away (tests). */
export function install(win = window) {
  const doc = win.document;
  let touched = false; // the last press came from a finger: a mouse keeps its right-click menu
  const onPointer = (e) => { touched = e.pointerType === 'touch'; };
  const onGesture = (e) => e.preventDefault();
  const onMenu = (e) => {
    if (touched && e.target?.closest?.('#app')) e.preventDefault();
  };
  const onBlur = () => { if (win.scrollX || win.scrollY) win.scrollTo(0, 0); };
  const all = [
    ['pointerdown', onPointer, { capture: true, passive: true }],
    ['gesturestart', onGesture, { passive: false }],
    ['gesturechange', onGesture, { passive: false }],
    ['contextmenu', onMenu, { capture: true }],
    ['focusout', onBlur, { passive: true }],
  ];
  for (const [type, fn, opts] of all) doc.addEventListener(type, fn, opts);
  return () => { for (const [type, fn, opts] of all) doc.removeEventListener(type, fn, opts); };
}
