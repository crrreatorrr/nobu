// Settings that belong to this device, not to the player's progress: picture quality, touch buttons and
// the time trial ghost. Kept in localStorage under DEVICE_KEY, apart from the progress save, so a phone
// and a desktop on one account each keep their own. Read defensively: old, damaged or blocked storage
// gives the defaults, and a change that cannot be stored still holds for this visit.
export const DEVICE_KEY = 'nobu-saviour-dog-device-v1';

export const GRAPHICS_CHOICES = Object.freeze(['auto', 'high', 'medium', 'low']);
export const TOUCH_CHOICES = Object.freeze(['auto', 'on', 'off']);
export const TOUCH_SIZES = Object.freeze(['small', 'normal', 'large']);
export const TOUCH_HANDS = Object.freeze(['right', 'left']); // the hand that has the buttons

const FIELDS = Object.freeze({
  graphics: { choices: GRAPHICS_CHOICES, value: 'auto' }, // picture quality; 'auto' picks for the device
  touch: { choices: TOUCH_CHOICES, value: 'auto' },       // on-screen buttons; 'auto' shows them once the screen is touched
  touchSize: { choices: TOUCH_SIZES, value: 'normal' },
  touchHand: { choices: TOUCH_HANDS, value: 'right' },
  ghost: { choices: [true, false], value: true },         // show the best time trial run as a ghost
});

export const defaultDevice = () => Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, f.value]));

/** A settings object from untrusted data: unknown fields dropped, bad values replaced by defaults. */
export function normalizeDevice(raw) {
  const out = defaultDevice();
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, field] of Object.entries(FIELDS)) if (field.choices.includes(raw[key])) out[key] = raw[key];
  return out;
}

class DeviceSettings {
  constructor() { this.data = null; this.listeners = new Set(); }

  load(storage) {
    let raw = null;
    try {
      storage ??= globalThis.localStorage;
      raw = JSON.parse(storage?.getItem(DEVICE_KEY) || 'null');
    } catch { /* blocked storage or damaged text: the defaults */ }
    this.data = normalizeDevice(raw);
    return this.data;
  }

  get(key) { return (this.data || this.load())[key]; }

  /** Changes one setting, stores it and tells the listeners. A value that is not one of its choices is refused. */
  set(key, value, storage) {
    if (!FIELDS[key]?.choices.includes(value)) return false;
    if (!this.data) this.load(storage);
    if (this.data[key] === value) return true;
    this.data = { ...this.data, [key]: value };
    try {
      storage ??= globalThis.localStorage;
      storage?.setItem(DEVICE_KEY, JSON.stringify(this.data));
    } catch { /* private mode or full storage: it still applies for this visit */ }
    for (const fn of [...this.listeners]) fn(key, value);
    return true;
  }

  /** The next choice after the current one, for a menu row that cycles. */
  cycle(key) {
    const { choices } = FIELDS[key];
    const next = choices[(choices.indexOf(this.get(key)) + 1) % choices.length];
    this.set(key, next);
    return next;
  }

  /** fn(key, value) after every change. Returns an unsubscribe function. */
  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

export const device = new DeviceSettings();

const PHONE_PX = 500; // the short side of the screen: phones are narrower, laptops and tablets are not

/**
 * A phone or tablet: touch points and nothing that points finely or hovers, so not a laptop with a touch
 * screen. A phone with a pen reports both, so a phone-sized screen meant for fingers counts as well.
 */
export function touchOnly() {
  const { matchMedia: match, navigator: nav, screen } = globalThis;
  if (!(nav?.maxTouchPoints > 0) || !match) return false;
  const is = (query) => match.call(globalThis, query).matches;
  const side = Math.min(screen?.width || Infinity, screen?.height || Infinity);
  return (side <= PHONE_PX && is('(pointer: coarse)')) || (!is('(any-pointer: fine)') && !is('(any-hover: hover)'));
}
