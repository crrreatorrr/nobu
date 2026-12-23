// CONTROLLER SETTINGS: every action with its keyboard keys and gamepad buttons, press-to-bind
// remapping, vibration on/off, the left stick dead zone and Reset to defaults. Opened from every menu
// (Game.openControls); it draws in the UI's modal layer over whatever menu opened it.
//
// It navigates with fixed physical inputs (arrows/WASD, Enter/Space, Esc/Backspace, Delete; pad
// D-pad/left stick, A/START, B, X) rather than the remappable actions, so a bad binding can always
// be repaired here. Bindings live in src/core/controls.js and are applied through Input.setBindings.
import {
  ACTION_IDS, bind, unbind, setDeadzone, saveControls, defaultControls, normalizeControls,
  keyLabel, buttonLabel, actionLabel, DEADZONE_STEP,
} from '../core/controls.js';
import { PAD } from '../core/gamepad.js';

export const LISTEN_TIMEOUT_SEC = 5;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const COLS = [
  { device: 'keys', slot: 0, head: 'KEY 1' },
  { device: 'keys', slot: 1, head: 'KEY 2' },
  { device: 'pad', slot: 0, head: 'PAD 1' },
  { device: 'pad', slot: 1, head: 'PAD 2' },
];
const clone = (c) => normalizeControls(JSON.parse(JSON.stringify(c)));

export class ControlsScreen {
  /**
   * deps: { ui, input, save, audio, onClose, storage? }. ui needs setModal(html, cls, { raw }) and
   * clearModal(); input is the shared Input; save is the progress save (rumble lives there).
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.rows = [
      ...ACTION_IDS.map((id) => ({ kind: 'bind', action: id })),
      { kind: 'vibration' }, { kind: 'deadzone' }, { kind: 'reset' }, { kind: 'back' },
    ];
    this.row = 0;
    this.col = 0;
    this.nudge = 1; // which dead zone arrow has the focus
    this.listening = null; // { device, action, slot, t, code? }
    this.msg = '';
    this.closed = false;
    this.draw();
  }

  get controls() { return this.input.controls; }

  _apply(controls) {
    this.input.setBindings(controls);
    saveControls(controls, this.storage);
  }

  // ---------- binding ----------
  listen(action, col) {
    const { device, slot } = COLS[col];
    this.listening = { device, action, slot, t: 0 };
    this.msg = '';
    // Keyboard keys come straight from keydown, before the game's key map sees them.
    this.input.captureKey = (code) => { if (this.listening) this.listening.code = code; };
    this.audio?.play?.('ui_move');
    this.draw();
  }

  stopListening(msg = '') {
    this.listening = null;
    this.input.captureKey = null;
    this.input.clear(); // the bound key's own press must not also act on the menu
    this.msg = msg;
    this.draw();
  }

  _commit(device, value) {
    const { action, slot } = this.listening;
    const next = clone(this.controls);
    const label = device === 'keys' ? keyLabel(value) : buttonLabel(value);
    const res = bind(next, device, action, slot, value);
    if (!res.ok) {
      const why = res.reason === 'reserved' ? `${label} is reserved` : res.reason === 'conflict' ? `${label} is the last ${device === 'keys' ? 'key' : 'button'} of ${actionLabel(res.with).toUpperCase()}` : 'Not bound';
      this.audio?.play?.('ui_error');
      this.stopListening(why);
      return res;
    }
    this._apply(next);
    this.audio?.play?.('ui_confirm');
    const other = res.swapped && actionLabel(res.swapped).toUpperCase();
    this.stopListening(`${label}: ${actionLabel(action).toUpperCase()}${other ? ` · ${res.kept ? 'taken from' : 'swapped with'} ${other}` : ''}${res.kept ? ' · ESC still pauses' : ''}`);
    return res;
  }

  _updateListening(dt) {
    const l = this.listening;
    l.t += dt;
    if (l.code !== undefined) {
      const code = l.code;
      l.code = undefined;
      if (code === 'Escape') { this.stopListening('Cancelled'); return; }
      if (l.device === 'keys') { this._commit('keys', code); return; }
    }
    const buttons = [...this.input.padButtons()];
    if (buttons.length) {
      if (l.device === 'pad') { this._commit('pad', buttons[0]); return; }
      if (buttons.includes(PAD.B)) { this.stopListening('Cancelled'); return; }
    }
    if (l.t >= LISTEN_TIMEOUT_SEC) this.stopListening('Cancelled');
    else {
      // The countdown changes in place: a redraw would take the buttons away from under a click.
      const count = this.ui.modal?.querySelector?.('.ctl-count'), left = String(Math.ceil(LISTEN_TIMEOUT_SEC - l.t));
      if (count && count.textContent !== left) count.textContent = left;
    }
  }

  // ---------- other rows ----------
  clearSelected() {
    const r = this.rows[this.row];
    if (r.kind !== 'bind') return false;
    const { device, slot } = COLS[this.col];
    const next = clone(this.controls);
    if (!unbind(next, device, r.action, slot)) { this.msg = this.controls[device][r.action]?.[slot] === 'Escape' ? 'ESC always pauses' : slot === 0 ? 'The first slot cannot be empty' : 'Nothing to clear'; this.draw(); return false; }
    this._apply(next);
    this.msg = 'Cleared';
    this.audio?.play?.('ui_move');
    this.draw();
    return true;
  }

  toggleVibration() {
    this.save.data.rumble = this.save.data.rumble === false;
    this.save.write();
    if (this.save.data.rumble) this.input.rumble?.(220, 0.6, 0.8); // a sample, like the pause menu's RUMBLE
    this.audio?.play?.('ui_move');
    this.draw();
  }

  nudgeDeadzone(dir) {
    const next = clone(this.controls);
    setDeadzone(next, next.leftDeadzone + dir * DEADZONE_STEP);
    this._apply(next);
    this.audio?.play?.('ui_move');
    this.draw();
  }

  reset() {
    this._apply(defaultControls());
    this.msg = 'Controls reset to defaults';
    this.audio?.play?.('ui_confirm');
    this.draw();
  }

  finishReset(confirmed) {
    this.resetChoice = null;
    if (confirmed) this.reset();
    else this.draw();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.input.captureKey = null;
    this.ui.clearModal();
    this.audio?.play?.('ui_back');
    this.onClose?.();
  }

  activate() {
    const r = this.rows[this.row];
    if (r.kind === 'bind') this.listen(r.action, this.col);
    else if (r.kind === 'vibration') this.toggleVibration();
    else if (r.kind === 'deadzone') this.nudgeDeadzone(this.nudge);
    else if (r.kind === 'reset') { this.resetChoice = 0; this.draw(); }
    else if (r.kind === 'back') this.close();
  }

  // ---------- frame ----------
  update(dt) {
    if (this.closed) return;
    if (this.listening) { this._updateListening(dt); return; }
    const i = this.input;
    const key = (...codes) => codes.some((c) => i.rawKey(c));
    const up = key('ArrowUp', 'KeyW') || i.padDir('up');
    const down = key('ArrowDown', 'KeyS') || i.padDir('down');
    const left = key('ArrowLeft', 'KeyA') || i.padDir('left');
    const right = key('ArrowRight', 'KeyD') || i.padDir('right');
    if (this.resetChoice != null) {
      if (up || down || left || right) { this.resetChoice = 1 - this.resetChoice; this.draw(); }
      if (key('Escape', 'Backspace') || i.padButton(PAD.B)) this.finishReset(false);
      else if (key('Enter', 'NumpadEnter', 'Space') || i.padButton(PAD.A) || i.padButton(PAD.START)) this.finishReset(this.resetChoice === 1);
      return;
    }
    const n = this.rows.length;
    if (up || down) { this.row = (this.row + (down ? 1 : -1) + n) % n; this.msg = ''; this.nudge = 1; this.audio?.play?.('ui_move'); this.draw(); }
    const r = this.rows[this.row];
    if (left || right) {
      const d = right ? 1 : -1;
      if (r.kind === 'bind') { this.col = (this.col + d + COLS.length) % COLS.length; this.audio?.play?.('ui_move'); this.draw(); }
      else if (r.kind === 'deadzone') this.nudgeDeadzone(d);
      else if (r.kind === 'vibration') this.toggleVibration();
    }
    if (key('Escape', 'Backspace') || i.padButton(PAD.B)) { this.close(); return; }
    if (key('Delete') || i.padButton(PAD.X)) { this.clearSelected(); return; }
    if (key('Enter', 'NumpadEnter', 'Space') || i.padButton(PAD.A) || i.padButton(PAD.START)) this.activate();
  }

  /** Mouse and touch: a cell binds (or clears, while it waits), a row toggles or adjusts, Back closes. */
  click(e) {
    if (this.resetChoice != null) {
      const choice = e.target?.closest?.('[data-reset-choice]');
      if (choice) this.finishReset(choice.dataset.resetChoice === '1');
      return !!choice;
    }
    const wait = this.listening && e.target?.closest?.('[data-ctl-wait]');
    if (wait) {
      this.stopListening('Cancelled');
      if (wait.dataset.ctlWait === 'clear') this.clearSelected();
      return true;
    }
    const el = e.target?.closest?.('[data-ctl-row]');
    if (!el) return false;
    if (this.listening) { this.stopListening('Cancelled'); return true; }
    this.row = Number(el.dataset.ctlRow);
    const cell = e.target.closest('[data-ctl-col]');
    if (cell) this.col = Number(cell.dataset.ctlCol);
    const r = this.rows[this.row];
    if (r.kind === 'bind' && !cell) { this.draw(); return true; }
    if (r.kind === 'deadzone') {
      const nudge = e.target.closest('[data-ctl-nudge]');
      this.nudge = nudge ? Number(nudge.dataset.ctlNudge) : 1;
      this.nudgeDeadzone(this.nudge);
      return true;
    }
    this.activate();
    return true;
  }

  // ---------- drawing ----------
  _cell(r, col, ri) {
    const { device, slot } = COLS[col];
    const list = this.controls[device][r.action] || [];
    const label = device === 'keys' ? keyLabel(list[slot]) : buttonLabel(list[slot]);
    const extra = slot === 1 && list.length > 2 ? ` <small>+${list.slice(2).map(device === 'keys' ? keyLabel : buttonLabel).join(' +')}</small>` : '';
    const sel = ri === this.row && col === this.col;
    const waiting = sel && this.listening;
    const text = waiting ? (device === 'keys' ? 'PRESS A KEY…' : 'PRESS A BUTTON…') : `${esc(label)}${extra}`;
    const name = `${actionLabel(r.action)}, ${COLS[col].head}: ${list[slot] === undefined ? 'none' : label}`;
    return `<button type="button" class="ctl-cell${sel ? ' sel' : ''}${waiting ? ' wait' : ''}${list[slot] === undefined ? ' empty' : ''}" data-ctl-col="${col}"${waiting ? '' : ` aria-label="${esc(name)}"`}>${text}</button>`;
  }

  html() {
    const rows = this.rows.map((r, ri) => {
      const sel = ri === this.row ? ' sel' : '';
      if (r.kind === 'bind') return `<div class="ctl-row${sel}" data-ctl-row="${ri}"><div class="ctl-name">${esc(actionLabel(r.action))}</div>${COLS.map((_, c) => this._cell(r, c, ri)).join('')}</div>`;
      if (r.kind === 'vibration') return `<button type="button" class="ctl-row ctl-wide${sel}" data-ctl-row="${ri}"><span class="ctl-name">VIBRATION</span><span class="ctl-value">${this.save.data.rumble === false ? 'OFF' : 'ON'}</span></button>`;
      if (r.kind === 'deadzone') {
        const dz = this.controls.leftDeadzone;
        return `<div class="ctl-row ctl-wide${sel}" data-ctl-row="${ri}"><div class="ctl-name">LEFT STICK DEAD ZONE</div><div class="ctl-value"><button type="button" data-ctl-nudge="-1" aria-label="Smaller dead zone">◀</button> ${dz.toFixed(2)} <button type="button" data-ctl-nudge="1" aria-label="Larger dead zone">▶</button><span class="ctl-bar"><span style="width:${Math.round(dz / 0.5 * 100)}%"></span></span></div></div>`;
      }
      if (r.kind === 'reset') return `<button type="button" class="ctl-row ctl-wide ctl-action${sel}" data-ctl-row="${ri}"><span class="ctl-name">RESET TO DEFAULTS</span></button>`;
      return `<button type="button" class="ctl-row ctl-wide ctl-action${sel}" data-ctl-row="${ri}"><span class="ctl-name">BACK</span></button>`;
    }).join('');
    const pad = this.input.lastDevice === 'pad', touch = this.input.lastDevice === 'touch';
    const l = this.listening;
    const cancel = touch ? '' : ` · ESC${pad && l?.device === 'keys' ? ' / B' : ''} cancel`;
    // While a slot waits, these do what Esc and DEL do. Tab and the arrows never reach them: every key goes to the slot.
    const wait = (id, label) => `<button type="button" tabindex="-1" data-ctl-wait="${id}">${label}</button>`;
    const hint = l
      ? `<span class="ctl-listen">Press a ${l.device === 'keys' ? 'key' : 'button'} for ${esc(actionLabel(l.action).toUpperCase())}${cancel} · <span class="ctl-count">${Math.ceil(LISTEN_TIMEOUT_SEC - l.t)}</span>${wait('clear', 'Clear')}${wait('cancel', 'Cancel')}</span>`
      : pad ? 'D-pad choose · A bind / toggle · X clear · B back'
        : touch ? 'Tap a slot to change or clear it' : '↑ ↓ ← → choose · ENTER bind / toggle · DEL clear · ESC back';
    return `<div class="ctl-panel">
      <div class="sub-title">CONTROLLER SETTINGS</div>
      <div class="ctl-row ctl-head"><div class="ctl-name">ACTION</div>${COLS.map((c) => `<div class="ctl-cell">${c.head}</div>`).join('')}</div>
      <div class="ctl-list">${rows}</div>
      <div class="hint ctl-msg">${esc(this.msg)}</div>
      <div class="hint ctl-hint">${hint}</div>
      <div class="hint ctl-fixed">Left stick moves · right stick peeks the camera · D-pad and left stick always move through menus${touch ? '' : ' · 9 9 God Mode · N N feedback'}</div>
    </div>`;
  }

  /** Focus and selection are one thing: Tab moves the selection, and the arrows move the focus. */
  _syncFocus() {
    const list = this.ui.modal?.querySelector?.('.ctl-list');
    if (!list) return;
    for (const el of list.querySelectorAll('button')) {
      const row = el.closest('[data-ctl-row]');
      el.onfocus = () => {
        this.row = Number(row.dataset.ctlRow);
        if (el.dataset.ctlCol) this.col = Number(el.dataset.ctlCol);
        this.nudge = Number(el.dataset.ctlNudge || 1);
        for (const other of list.querySelectorAll('.sel')) other.classList.remove('sel');
        row.classList.add('sel');
        el.classList.toggle('sel', el === row || !!el.dataset.ctlCol);
      };
      // update() reads Enter and Space itself; the button's own click would act a second time.
      el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); };
    }
    const row = list.querySelector('.ctl-row.sel');
    (row?.querySelector('.ctl-cell.sel') || row?.querySelector(`[data-ctl-nudge="${this.nudge}"]`) || row)?.focus?.({ preventScroll: true });
  }

  draw() {
    if (this.closed) return;
    if (this.resetChoice != null) {
      const choices = ['Keep my bindings', 'Restore defaults'].map((label,i) =>
        `<button type="button" class="trail-row" data-reset-choice="${i}">${label}</button>`).join('');
      this.ui.setModal(`<section class="trail-book"><header><span>CONTROLLER SETTINGS</span><h1>Restore defaults?</h1></header><div class="trail-leaf"><div class="trail-rows">${choices}</div></div><footer>This replaces your keyboard and controller bindings and restores the default stick dead zone.</footer></section>`, 'trail-paper', {raw:true});
      const buttons = this.ui.modal?.querySelectorAll?.('[data-reset-choice]') || [];
      for (const button of buttons) button.onfocus = () => { this.resetChoice = Number(button.dataset.resetChoice); };
      buttons[this.resetChoice]?.focus();
      return;
    }
    this.ui.setModal(this.html(), 'controls-screen', { raw: true, list: 'controls' });
    this._syncFocus();
    // Keep the selected row in view inside the list (never scroll the page).
    const list = this.ui.modal?.querySelector?.('.ctl-list');
    const sel = list?.querySelector?.('.ctl-row.sel');
    if (list && sel && list.clientHeight) {
      // On a small screen BACK sticks to the bottom edge, over the rows: the padding is its height.
      const covered = sel === list.lastElementChild ? 0 : parseFloat(getComputedStyle(list).scrollPaddingBottom) || 0;
      const bottom = sel.offsetTop + sel.offsetHeight - (list.clientHeight - covered);
      if (sel.offsetTop < list.scrollTop) list.scrollTop = sel.offsetTop;
      else if (bottom > list.scrollTop) list.scrollTop = bottom;
    }
  }
}
