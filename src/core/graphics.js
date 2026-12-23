// Picture quality for this device: how many pixels are drawn, shadows and effects. The player's choice is
// device.get('graphics') ('auto', 'high', 'medium' or 'low'). It only changes what is drawn, never the simulation.
export const graphics = {
  /** The quality in use right now: 'high', 'medium' or 'low'. */
  tier() { return 'high'; },
  /** Renderer pixel ratio for a window `w` by `h` CSS pixels. */
  pixelRatio(w, h, { pixelated = false, dpr = 1 } = {}) { return pixelated ? Math.min(1, 900 / w) : Math.min(dpr, 1.5); },
  /** Called once per frame with its real length in ms, and whether a level was running. */
  frame(_ms, _playing) {},
  /** fn() when the quality in use changes. Returns an unsubscribe function. */
  onChange(_fn) { return () => {}; },
};
