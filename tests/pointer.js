// Fingers and mice for tests: the events a browser sends, in its order.
const at = (e, t) => { if (t !== undefined) Object.defineProperty(e, 'timeStamp', { value: t }); return e; };

/** One pointer event on `target`. */
export function pointer(type, target, { id = 1, x = 0, y = 0, t, pointerType = 'touch', button = 0 } = {}) {
  const e = at(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType, clientX: x, clientY: y, button }), t);
  target.dispatchEvent(e);
  return e;
}
/** A touchend with `left` fingers still on the glass. */
export function touchEnd(target, left = 0, type = 'touchend') {
  const e = new Event(type, { bubbles: true, cancelable: true });
  e.touches = { length: left };
  target.dispatchEvent(e);
  return e;
}
/** The end of a finger's tap. The browser sends the click only if nobody cancelled the touchend, to whatever is there by then.
 *  With `x` and `y` the click has a place, as in a browser. */
export function lift(target, { under = target, ...o } = {}) {
  pointer('pointerup', target, o);
  const end = touchEnd(target), place = 'x' in o ? { clientX: o.x, clientY: o.y, detail: 1 } : {};
  if (!end.defaultPrevented && under?.isConnected) under.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...place }));
  return end;
}
export function mouse(type, target, o) { return pointer(type, target, { pointerType: 'mouse', ...o }); }
