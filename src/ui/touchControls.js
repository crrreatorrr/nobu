// The on-screen controls for a phone or tablet: a stick that appears under one thumb, a cluster of
// buttons under the other, a camera drag on the rest of that side, and PAUSE in the corner. One layer
// (#touch) between the canvas and #ui; the HUD lets touches through to it. It shows only while the
// level takes input, and whenever it goes away everything it held is let go.
// What the fingers hold goes into Input (src/core/input.js), so the game never knows it was touched.
import './touch.css';
import { input } from '../core/input.js';
import { device } from '../core/device.js';
import { radialDeadzone } from '../core/gamepad.js';

// Centres and radii in px at normal size, measured from the bottom corner on the button side.
// SLIDE and BITE sit against JUMP, so one thumb rolls between them. All fit in CLUSTER x CLUSTER.
export const BUTTONS = {
  jump: { x: 44, y: 44, r: 40 },
  slide: { x: 120, y: 36, r: 31 },
  bite: { x: 36, y: 120, r: 31 },
  bark: { x: 106, y: 106, r: 27 },
  dash: { x: 173, y: 75, r: 27 },
};
export const CLUSTER = 200;
const SCALE = { small: 0.85, normal: 1, large: 1.2 };
const SLOP = 14;          // px outside a button that still press it
const HOLD_SLOP = 40;     // px a pressed button's finger may drift off it before it lets go
const STICK_RADIUS = 52, STICK_DEADZONE = 0.16;
const STICK_WIDTH = 0.42; // of the screen, on the stick side
const STICK_TOP = 0.18;   // of the height: above it is the HUD
const LOOK_RADIUS = 70, LOOK_DEADZONE = 0.1;
const EDGE = 4;           // px a thumb cannot reach at the edge of the glass
const TURN_MS = 5000, TURN_MAX_WIDTH = 600; // the "turn your phone" line, on phones only
const PAUSE_ONLY = 'pause'; // what `shown` says when "Touch buttons" is Off
const ROLLS = ['jump', 'bite']; // rolled onto from SLIDE, these keep SLIDE held: Moon Jump, slide-jump, Dust Dash

/** Whether the level takes input right now: not in a menu, a dialogue, a loading screen or a death. */
export function playable(g) {
  const s = g.session, ui = g.ui;
  return g.state === 'play' && !!s && !s.dying && !s.disposed && !s.loading
    && !g.held && !g.still && !g._hubExiting && !g.pictureLost && !g.isEntering?.()
    && !g.trail && !g.sysMenu && !g.controlsScreen && !ui?.modalOpen && !ui?.talking && !ui?.loadingShown?.();
}

/** The buttons that do something for this player now, in BUTTONS order. */
export function buttonsFor(player) {
  if (player?.ride) return ['jump'];
  const has = player?.abilities || {};
  return ['jump', 'slide', 'bite', ...(has.bark ? ['bark'] : []), ...(has.airDash ? ['dash'] : [])];
}

const el = (tag, cls, html = '') => { const n = document.createElement(tag); n.className = cls; n.innerHTML = html; return n; };

export class TouchControls {
  /** `uiRoot` is #ui: the layer goes right before it, outside what booting clears. */
  constructor(game, uiRoot) {
    this.game = game;
    this.fingers = new Map(); // pointerId -> { kind: 'stick' | 'look' | 'button' | 'pause', ... }
    this.parked = new Set();  // stick thumbs still down when the layer went away: they pick up again when it returns
    this.shown = '';          // the buttons on show, PAUSE_ONLY, or '' while the layer is hidden
    this.turnUntil = null;    // when the "turn your phone" line goes away; null until it has been shown

    this.el = el('div', '');
    this.el.id = 'touch';
    this.safe = el('div', 'touch-safe'); // the layer inside the phone's rounded corners and cut-out
    this.ring = el('div', 'touch-ring', '<div class="touch-knob"></div>');
    this.knob = this.ring.firstChild;
    this.buttons = {};
    for (const [act, b] of Object.entries(BUTTONS)) {
      const n = this.buttons[act] = el('div', `touch-btn touch-${act}`, act.toUpperCase());
      n.setAttribute('aria-hidden', 'true');
      for (const k of ['x', 'y', 'r']) n.style.setProperty(`--${k}`, b[k]);
    }
    this.pause = el('button', 'touch-pause', '<i></i><i></i>');
    this.pause.type = 'button';
    this.pause.setAttribute('aria-label', 'Pause');
    this.turn = el('div', 'touch-turn');
    this.turn.setAttribute('role', 'status');
    this.safe.append(this.ring, ...Object.values(this.buttons), this.pause, this.turn);
    this.el.append(this.safe);
    uiRoot.before(this.el);

    // No scrolling, no focus change and no late click on whatever is under the finger by then.
    this.el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    this.el.addEventListener('pointerdown', (e) => this._down(e));
    this.el.addEventListener('pointermove', (e) => this._move(e));
    this.el.addEventListener('pointerup', (e) => this._up(e, true));
    this.el.addEventListener('pointercancel', (e) => this._up(e));
    this.el.addEventListener('lostpointercapture', (e) => this._up(e));
    // A finger's PAUSE is handled in _up; this one is a mouse, a screen reader or a switch.
    this.pause.addEventListener('click', (e) => { this.pause.blur(); if (this.shown) input.press(['pause'], e); });

    const forget = (e) => { this.release(e); this.parked.clear(); };
    // A browser can lose a pointerup. With no finger left on the glass, nothing is held.
    const allUp = (e) => { if (e.touches?.length === 0) forget(e); };
    window.addEventListener('touchend', allUp, true);
    window.addEventListener('touchcancel', allUp, true);
    window.addEventListener('blur', forget);
    window.addEventListener('pagehide', forget);
    document.addEventListener('visibilitychange', (e) => { if (document.visibilityState === 'hidden') forget(e); });
    window.addEventListener('resize', (e) => {
      // Turned: every thumb is somewhere else now. A change of height alone is only the address bar.
      if (innerWidth !== this.width) this.release(e);
      this.width = innerWidth;
    });
    this.width = innerWidth;
    device.onChange((key) => { if (key.startsWith('touch')) { this.release(); this.layout(); this.update(); } });
    this.layout();
    this.update();
  }

  get left() { return device.get('touchHand') === 'left'; }

  /** Size and side, for touch.css and for the stylesheet of the HUD. */
  layout() {
    this.scale = SCALE[device.get('touchSize')] || 1;
    const root = document.documentElement;
    root.style.setProperty('--touch-scale', this.scale);
    root.style.setProperty('--touch-cluster', `${CLUSTER * this.scale}px`);
    root.classList.toggle('touch-left', this.left);
  }

  /**
   * Every frame, after the game's own update: shows what fits this moment and hides the rest.
   * `touch-controls` on <html> lays the HUD out around the buttons (style.css). It stays for the whole
   * level, pause menu included, so the HUD does not jump each time a dialogue or a death hides them.
   * With "Touch buttons" Off, a player whose device is touch still gets PAUSE: without it nothing in a
   * level leads back to that setting. The HUD keeps clear of it, or it would cover the lives.
   */
  update(now = performance.now()) {
    const mode = device.get('touch'), root = document.documentElement.classList;
    const wanted = mode === 'on' || input.lastDevice === 'touch', bare = mode === 'off';
    const inLevel = wanted && (this.game.state === 'play' || this.game.state === 'pause');
    if (inLevel !== this.inLevel) root.toggle('touch-controls', this.inLevel = inLevel);
    const on = wanted && playable(this.game);
    const shown = !on ? '' : bare ? PAUSE_ONLY : buttonsFor(this.game.player).join(' ');
    if (shown !== this.shown) {
      this.shown = shown;
      const list = shown.split(' ');
      for (const [act, n] of Object.entries(this.buttons)) n.hidden = !list.includes(act);
      this.ring.hidden = bare;
      this.el.classList.toggle('on', on);
      if (!on) this.release();
      else for (const [id, f] of this.fingers) if (f.on && !list.includes(f.on)) this._hold(id, f, null);
    }
    const touching = input.shownDevice === 'touch';
    if (touching !== this.touching) root.toggle('touch-device', this.touching = touching);

    const upright = on && !bare && innerHeight > innerWidth && innerWidth < TURN_MAX_WIDTH;
    if (upright) this.turnUntil ??= now + TURN_MS;
    const turn = upright && now < this.turnUntil ? 'Turn your phone for a wider view' : '';
    if (turn !== this.turn.textContent) this.turn.textContent = turn;
  }

  /** Lets go of everything. A stick thumb that stays down goes on once it moves on a visible layer. */
  release(e) {
    for (const [id, f] of this.fingers) if (f.kind === 'stick') this.parked.add(id);
    this.fingers.clear();
    input.touchRelease(e);
    this._draw();
  }

  // ---------- fingers ----------
  /** The nearest button on show, and how far outside it the point is (negative: inside). */
  _nearest(x, y) {
    const bx = (this.left ? x - this.box.left : this.box.right - x) / this.scale, by = (this.box.bottom - y) / this.scale;
    let best = null;
    for (const act of this.shown.split(' ')) {
      const b = BUTTONS[act], d = (Math.hypot(bx - b.x, by - b.y) - b.r) * this.scale;
      if (!best || d < best.d) best = { act, d };
    }
    return best;
  }

  /** What a finger landing here is for, or null. */
  _start(x, y) {
    if (this.shown === PAUSE_ONLY) return null;
    this.box = this.safe.getBoundingClientRect();
    const side = this.left ? x >= innerWidth * (1 - STICK_WIDTH) : x <= innerWidth * STICK_WIDTH;
    const stick = side && y > innerHeight * STICK_TOP;
    const hit = this._nearest(x, y);
    // Held upright a big cluster reaches into the stick's side: there only the button itself counts.
    if (hit.d <= (stick ? 0 : SLOP)) return { kind: 'button', on: null, acts: [], hit: hit.act };
    if (side && !stick) return null;
    return { kind: stick ? 'stick' : 'look', x, y };
  }

  _down(e) {
    if (!this.shown || e.button > 0) return;
    const pause = !!e.target.closest?.('.touch-pause');
    if (pause && e.pointerType === 'mouse') return; // its click does it
    const f = pause ? { kind: 'pause' } : this._start(e.clientX, e.clientY);
    if (f) this._take(e, f);
  }

  _take(e, f) {
    try { this.el.setPointerCapture(e.pointerId); } catch { /* already lifted */ }
    // One stick and one camera drag: the newest finger has it. The one before waits, and gets it back when that one
    // lifts: a palm that brushes the glass must not leave Nobu standing under a thumb that never let go.
    if (f.kind === 'stick' || f.kind === 'look') for (const other of this.fingers.values()) if (other.kind === f.kind) other.waits = true;
    this.fingers.set(e.pointerId, f);
    if (f.kind === 'button') this._hold(e.pointerId, f, f.hit, e);
    else if (f.kind !== 'pause') this._drag(f, e.clientX, e.clientY);
    this._draw();
  }

  _move(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) {
      if (!this.shown || !this.parked.delete(e.pointerId)) return;
      const again = this._start(e.clientX, e.clientY);
      if (again?.kind === 'stick') this._take(e, again);
      return;
    }
    if (f.kind === 'button') {
      const hit = this._nearest(e.clientX, e.clientY);
      // Rolled right onto another button: that one now. The way from SLIDE to BITE passes close by JUMP, so no slop here.
      if (hit.act !== f.on && hit.d <= 0) this._hold(e.pointerId, f, hit.act, e);
      else if (f.on && hit.d > HOLD_SLOP) this._hold(e.pointerId, f, null, e);
      else return;
    } else if (f.waits) {
      f.px = e.clientX; f.py = e.clientY;
      return;
    } else if (f.kind !== 'pause') this._drag(f, e.clientX, e.clientY);
    this._draw();
  }

  _up(e, lifted = false) {
    this.parked.delete(e.pointerId);
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.waits) return; // the newer finger goes on
    if (f.kind === 'stick' || f.kind === 'look') {
      const next = [...this.fingers.values()].filter((other) => other.kind === f.kind).pop();
      if (next) { next.waits = false; this._drag(next, next.px, next.py); }
      else input.touch[f.kind] = [0, 0];
    } else if (f.kind === 'button') this._hold(e.pointerId, f, null, e);
    else if (lifted) {
      const r = this.pause.getBoundingClientRect(), { clientX: x, clientY: y } = e;
      if (x >= r.left - SLOP && x <= r.right + SLOP && y >= r.top - SLOP && y <= r.bottom + SLOP) input.press(['pause'], e);
    }
    this._draw();
  }

  /** Finger `id` is now on button `act` (or on none). Only what it did not hold yet counts as a press. */
  _hold(id, f, act, e) {
    const had = f.acts;
    f.on = act;
    f.acts = !act ? [] : ROLLS.includes(act) && had.includes('slide') ? ['slide', act] : [act];
    input.finger(id, f.acts, f.acts.filter((a) => !had.includes(a)), e);
  }

  /** A stick or camera finger is at x, y. Past full tilt its base follows, so turning back is quick. */
  _drag(f, x, y) {
    const stick = f.kind === 'stick', r = stick ? STICK_RADIUS * this.scale : LOOK_RADIUS;
    // A thumb that lands by the edge has less room on that side: full tilt is where the glass ends.
    const reach = (room) => Math.max(20, Math.min(r, room - EDGE));
    const dx = x - f.x, dy = y - f.y;
    const px = dx / reach(dx < 0 ? f.x : innerWidth - f.x), py = dy / reach(dy < 0 ? f.y : innerHeight - f.y);
    const far = Math.hypot(px, py);
    if (far > 1) { f.x = x - dx / far; f.y = y - dy / far; }
    input.touch[f.kind] = radialDeadzone(px, py, stick ? STICK_DEADZONE : LOOK_DEADZONE);
    f.px = x; f.py = y;
  }

  _draw() {
    let stick = null;
    const down = new Set();
    for (const f of this.fingers.values()) {
      if (f.kind === 'stick' && !f.waits) stick = f;
      for (const a of f.acts || []) down.add(a);
      if (f.kind === 'pause') down.add('pause');
    }
    for (const [act, n] of Object.entries(this.buttons)) n.classList.toggle('down', down.has(act));
    this.pause.classList.toggle('down', down.has('pause'));
    this.ring.classList.toggle('on', !!stick);
    if (!stick) return;
    this.ring.style.setProperty('--sx', `${stick.x - this.box.left}px`);
    this.ring.style.setProperty('--sy', `${stick.y - this.box.top}px`);
    this.knob.style.setProperty('--kx', `${stick.px - stick.x}px`);
    this.knob.style.setProperty('--ky', `${stick.py - stick.y}px`);
  }
}
