// The trail sign and notebook share one set of buttons for mouse, touch, keyboard and gamepad.
import '../ui/trail.css';
import { tooSoon } from './accountPages.js';
import { audio } from '../audio/audio.js';
import { input } from '../core/input.js';
import { save } from '../core/save.js';
import { device } from '../core/device.js';
import { graphics } from '../core/graphics.js';
import { MOTION_CHOICES, reducedMotion, systemMotion } from '../core/motion.js';
import { buttonLabel, keyLabel, saveControls, setDeadzone } from '../core/controls.js';
import { LEVELS, MAP_ORDER, isOpen, levelDef } from '../levels/registry.js';
import { MAIN_STORY_ORDER } from './mainProgression.js';
import { REMIX_TEXT, RUSH_TEXT } from '../story/script.js';
import { remixAvailable } from './remix.js';
import { itemsPage, itemsRow } from './itemsMenu.js';
import { drawDue, ghostSetting, movedUnder, rivalRow, rivalsPage } from './rivalMenu.js';
import { fullscreen } from '../ui/fullscreen.js';

const sections = ['Audio', 'Display', 'Controls', 'General'];
const esc = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const action = (id, label, run, extra = {}) => ({ id, label, run, ...extra });
const toggleText = (value) => (value ? 'On' : 'Off');
const updateOption = (key, value) => {
  save.data[key] = value;
  save.write();
};
export const applyReducedMotion = () => {
  document.documentElement.classList.toggle('trail-reduced-motion', reducedMotion());
};
export const onSystemMotion = (fn) => systemMotion()?.addEventListener?.('change', fn);
const QUALITY = { high: 'High', medium: 'Medium', low: 'Low' };
const TOUCH_LABEL = { auto: 'Automatic', on: 'Always', off: 'Off' };
const SIZE_LABEL = { small: 'Small', normal: 'Normal', large: 'Large' };
const menuHint = () => {
  if (input.lastDevice === 'touch') return 'Tap to choose';
  const pad = input.lastDevice === 'pad',
    names = pad ? input.controls.pad : input.controls.keys;
  const label = pad ? buttonLabel : keyLabel;
  return (
    (pad ? 'D-pad' : [names.up?.[0], names.down?.[0], names.left?.[0], names.right?.[0]].map(label).join('/')) +
    ' move · ' +
    label(names.confirm?.[0]) +
    ' select · ' +
    label(names.back?.[0]) +
    ' back'
  );
};

export function signpost(title, menu, note = '') {
  return (
    '<section class="trail-junction"><header><span>NOBU / SAVIOUR DOG</span><h1>' +
    esc(title) +
    '</h1></header>' +
    menu +
    (note ? '<p class="trail-hint">' + esc(note) + '</p>' : '') +
    '</section>'
  );
}
export function notebook(title, body, note = '') {
  return (
    '<section class="trail-book"><header><span>NOBU / TRAIL NOTEBOOK</span><h1>' +
    esc(title) +
    '</h1></header>' +
    '<div class="trail-leaf">' +
    body +
    '</div><footer>' +
    esc(note || menuHint()) +
    '</footer></section>'
  );
}
// A slider tick on the bus being set, so the new level is what you hear (throttled to 80 ms).
let lastTick = 0;
const TICK_BUS = { masterVol: 'ui', musicVol: 'music', sfxVol: 'sfx', ambVol: 'ambience' };
function sliderTick(key) {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastTick < 80) return;
  lastTick = now;
  audio.play('ui_slider_tick', 1, { bus: TICK_BUS[key] });
}
function settingsRows(g, category) {
  if (category === 'Audio')
    return [
      ...[
        ['masterVol', 'Master'],
        ['musicVol', 'Music'],
        ['sfxVol', 'Sound effects'],
        ['ambVol', 'Ambience'],
      ].map(([key, label]) => ({
        id: key,
        label,
        value: Math.round((save.data[key] ?? 1) * 100) + '%',
        range: { min: 0, max: 100, step: 10, value: Math.round((save.data[key] ?? 1) * 100) },
        set(value) {
          updateOption(key, value / 100);
          audio.setVolumes(save.data.musicVol, save.data.sfxVol, save.data.ambVol, save.data.masterVol);
          sliderTick(key);
        },
      })),
      action(
        'mute',
        'Mute all',
        () => {
          updateOption('muted', !save.data.muted);
          audio.setMuted(save.data.muted);
        },
        { value: toggleText(save.data.muted) },
      ),
    ];
  if (category === 'Display')
    return [
      action('graphics', 'Picture quality', () => device.cycle('graphics'), {
        value: device.get('graphics') === 'auto' ? 'Automatic (' + QUALITY[graphics.tier()] + ')' : QUALITY[device.get('graphics')],
        detail: 'Lower runs smoother on phones.',
      }),
      action('ghost', 'Time trial ghost', () => device.cycle('ghost'), {
        value: toggleText(device.get('ghost')),
        detail: ghostSetting(),
      }),
      action(
        'pixel',
        'PS1 pixels',
        () => {
          updateOption('pixelated', !save.data.pixelated);
          g.resize();
        },
        { value: toggleText(save.data.pixelated) },
      ),
      action(
        'model',
        'Nobu model',
        () => {
          updateOption('nobuModel', save.data.nobuModel === 'glb' ? 'classic' : 'glb');
          g._refreshTitleNobu();
          g.player.rebuildModel(save.data.nobuModel);
        },
        { value: save.data.nobuModel === 'glb' ? '3D scan' : 'Classic' },
      ),
      ...(fullscreen.supported()
        ? [action('fullscreen', 'Full screen', () => fullscreen.activate(), { value: toggleText(fullscreen.isOn()) })]
        : []),
    ];
  if (category === 'Controls')
    return [
      action('touch', 'Touch buttons', () => device.cycle('touch'), { value: TOUCH_LABEL[device.get('touch')] }),
      action('touchSize', 'Touch button size', () => device.cycle('touchSize'), { value: SIZE_LABEL[device.get('touchSize')] }),
      action('touchHand', 'Touch buttons on the', () => device.cycle('touchHand'), {
        value: device.get('touchHand') === 'left' ? 'Left' : 'Right',
      }),
      action(
        'rumble',
        'Controller vibration',
        () => {
          updateOption('rumble', save.data.rumble === false);
          if (save.data.rumble) input.rumble(100, 0.35, 0.2);
        },
        { value: toggleText(save.data.rumble !== false) },
      ),
      {
        id: 'deadzone',
        label: 'Left stick dead zone',
        value: Math.round(input.controls.leftDeadzone * 100) + '%',
        range: { min: 5, max: 50, step: 5, value: Math.round(input.controls.leftDeadzone * 100) },
        set(value) {
          const next = { ...input.controls };
          setDeadzone(next, value / 100);
          input.setBindings(next);
          saveControls(next);
        },
      },
      action('bindings', 'Controller settings', () => g.openControls(() => g.drawTrail())),
    ];
  return [
    action(
      'motion',
      'Reduce motion',
      () => {
        const next = MOTION_CHOICES[(MOTION_CHOICES.indexOf(save.data.reduceMotion) + 1) % MOTION_CHOICES.length];
        save.data.reduceMenuMotion = next === 'on';
        updateOption('reduceMotion', next);
        applyReducedMotion();
      },
      {
        value: save.data.reduceMotion === 'auto' ? 'Device (' + toggleText(reducedMotion()) + ')' : toggleText(reducedMotion()),
        detail: 'Calms menus, camera shake and flashes.',
      },
    ),
    action('god', 'God Mode', () => g.toggleGod(), {
      value: toggleText(save.data.godMode),
      detail: 'Assisted runs cannot earn Hub Tickets or Relics.',
    }),
  ];
}
function lockHint(id) {
  if (id === 'rush') return RUSH_TEXT.locked;
  const previous = id === 'ride' ? 1 : id === 'cave' ? 2 : MAIN_STORY_ORDER[MAIN_STORY_ORDER.indexOf(id) - 1];
  return previous ? 'Clear ' + levelDef(previous).name + '.' : 'Locked';
}
function trailInfo(g) {
  const { page } = g.trail;
  if (page === 'account' || page === 'party') return g.trail.model;
  const back = action('back', 'Back', () => g.backTrail());
  if (page === 'overwrite')
    return {
      title: 'Replace story progress?',
      note: 'Starting over replaces your story progress and local Tickets.',
      rows: [
        action('keep', 'Keep my adventure', () => g.backTrail()),
        action('replace', 'Start a new adventure', () => {
          g.dismissTrail();
          g._startNewAdventure();
        }),
      ],
    };
  if (page === 'settings') {
    const category = g.trail.category;
    return {
      title: 'Settings',
      tabs: sections.map((name) =>
        action(
          name,
          name,
          () => {
            g.trail.category = name;
            g.drawTrail(name);
          },
          { current: name === category },
        ),
      ),
      rows: [...settingsRows(g, category), back],
    };
  }
  if (page === 'junction')
    return {
      title: 'Island map',
      sign: true,
      rows: [
        action('levels', levelDef(g.mapSel)?.name || 'Choose stage', () => g.showTrail('stages'), {
          detail: 'Stage selection',
        }),
        action(
          'kennel',
          'The Kennel',
          () => {
            g.dismissTrail();
            g.openKennel();
          },
          { locked: !isOpen('kennel', save.data) },
        ),
        action('wardrobe', 'Wardrobe', () => {
          g.dismissTrail();
          g.openWardrobe('map');
        }),
        ...itemsRow(g),
        action('exchange', 'Ticket exchange', () => {
          g.dismissTrail();
          g.openExchange();
        }),
        action('atlas', 'Island atlas', () => {
          g.dismissTrail();
          g.mapJunction = false;
          g._drawMap();
        }),
        action('system', 'Map menu', () => g.openSystemMenu('map')),
      ],
    };
  if (page === 'items') return itemsPage(g, back);
  if (page === 'rivals') return rivalsPage(g, back);
  if (page === 'stages')
    return {
      title: 'Choose a trail',
      rows: [
        ...MAP_ORDER.filter((id) => id !== 'kennel').map((id) => {
          const level = levelDef(id),
            locked = !isOpen(id, save.data);
          return action(
            String(id),
            level.name,
            () => {
              g.mapSel = id;
              g.mapRemix = false;
              g.showTrail('modes');
            },
            {
              locked,
              detail: locked
                ? lockHint(id)
                : level.rush
                  ? 'Boss rush'
                  : level.bonus
                    ? 'Bonus trail'
                    : save.beatenOf(id)
                      ? 'Completed'
                      : 'Story trail',
            },
          );
        }),
        back,
      ],
    };
  const level = levelDef(g.mapSel),
    gauntlet = Object.values(LEVELS).find((x) => x.gauntlet && x.host === level.id);
  const start = (id, opts = {}) => {
    g.dismissTrail();
    g.startLevel(id, opts);
  };
  return {
    title: level.name,
    rows: [
      action('story', level.rush ? 'Start Boss Rush' : level.bonus ? 'Start bonus trail' : 'Start story level', () =>
        start(level.id),
      ),
      ...(level.trial
        ? [
            action('trial', 'Time trial', () => start(level.id, { trial: true }), {
              locked: !save.beatenOf(level.id),
              detail: save.beatenOf(level.id) ? 'Race the clock' : 'Finish this level first.',
            }),
            ...rivalRow(g, level),
          ]
        : []),
      ...(!level.bonus && !level.meta
        ? [
            action('remix', 'Smog Remix', () => start(level.id, { remix: true }), {
              locked: !remixAvailable(save.data, level),
              detail: remixAvailable(save.data, level) ? 'Remixed stage' : REMIX_TEXT.locked,
            }),
          ]
        : []),
      ...(gauntlet
        ? [
            action('gauntlet', gauntlet.name, () => start(gauntlet.id), {
              locked: !isOpen(gauntlet.id, save.data),
              detail: isOpen(gauntlet.id, save.data) ? 'Box Gauntlet' : 'Find the hidden Polaroid.',
            }),
          ]
        : []),
      action('atlas', 'Stage records & atlas', () => {
        g.dismissTrail();
        g.mapJunction = false;
        g._drawMap();
      }),
      back,
    ],
  };
}
function itemHtml(it, i) {
  const meta = it.detail ? '<small>' + esc(it.detail) + '</small>' : '';
  if (it.range) {
    const r = it.range;
    return (
      '<label class="trail-row volume"><span>' +
      esc(it.label) +
      '</span><output>' +
      esc(it.value) +
      '</output><input type="range" data-trail="' +
      i +
      '" data-action="' +
      esc(it.id) +
      '" min="' +
      r.min +
      '" max="' +
      r.max +
      '" step="' +
      r.step +
      '" value="' +
      r.value +
      '" aria-label="' +
      esc(it.label) +
      '"></label>'
    );
  }
  return (
    '<button type="button" class="trail-row" data-trail="' +
    i +
    '" data-action="' +
    esc(it.id) +
    '"' +
    (!it.locked ? '' : it.readable ? ' aria-disabled="true"' : ' disabled') +
    (it.current != null ? ' aria-pressed="' + it.current + '"' : '') +
    '><span>' +
    esc(it.label) +
    '</span>' +
    (it.value ? '<b>' + esc(it.value) + '</b>' : '') +
    meta +
    '</button>'
  );
}
export const TRAIL_METHODS = {
  showTrail(page, focus) {
    this.trail = { page, category: 'Audio', focus };
    audio.play('menu');
    this.drawTrail(focus);
  },
  dismissTrail() {
    this.trail = null;
    this.ui.clearModal();
    input.clear();
  },
  backTrail() {
    const { page } = this.trail;
    if (page === 'account') {
      this.closeAccountPage();
      return;
    }
    if (page === 'party') {
      this.trail.items.find((it) => it.id === 'back').run();
      return;
    }
    if (this.trail.parentSystem) {
      const { sys, trail } = this.trail.parentSystem;
      this.dismissTrail();
      this.trail = trail;
      this.sysMenu = sys;
      this._drawSysMenu();
      return;
    }
    if (page === 'modes') {
      this.showTrail('stages', String(this.mapSel));
      return;
    }
    if (page === 'rivals') {
      this.showTrail('modes', 'rival');
      return;
    }
    if (page === 'stages' || page === 'items') {
      this.showTrail('junction', page === 'items' ? 'items' : 'levels');
      return;
    }
    if (page === 'junction') {
      this.openSystemMenu('map');
      return;
    }
    this.dismissTrail();
    if (this.state === 'pause') this._drawPause();
    else if (this.state === 'title') this._drawTitleMenu();
    else if (this.state === 'gameover') this._drawGameOver();
  },
  drawTrail(focus = this.trail?.focus) {
    if (!this.trail) return;
    const model = trailInfo(this),
      tabs = model.tabs || [],
      all = [...tabs, ...model.rows];
    this.trail.items = all;
    const tabHtml = tabs.length
      ? '<div class="trail-tabs" role="group" aria-label="Settings categories">' +
        tabs.map(itemHtml).join('') +
        '</div>'
      : '';
    const textHtml = model.text ? '<p class="trail-text">' + esc(model.text) + '</p>' : '';
    const rows =
      '<div class="' +
      (model.sign ? 'trail-planks' : 'trail-rows') +
      '">' +
      model.rows.map((it, i) => itemHtml(it, tabs.length + i)).join('') +
      '</div>';
    this.ui.setModal(
      model.sign ? signpost(model.title, rows, menuHint()) : notebook(model.title, textHtml + tabHtml + rows, model.note),
      'trail-overlay ' + (model.sign ? 'trail-scenic' : 'trail-paper'),
      { raw: true, list: `${this.trail.page}/${this.trail.category}` },
    );
    const modal = this.ui.modal;
    if (!modal?.querySelectorAll) return;
    const buttons = [...modal.querySelectorAll('[data-trail]:not(:disabled)')];
    const selected = buttons.find((b) => b.dataset.action === focus) || buttons[0];
    for (const btn of buttons) {
      const it = all[Number(btn.dataset.trail)];
      btn.onfocus = () => {
        this.trail.focus = it.id;
      };
      if (it.range) {
        let level = it.range.value, before = level;
        const setLevel = (value) => {
          it.set((level = value));
          btn.parentElement.querySelector('output').textContent = value + '%';
        };
        btn.oninput = () => setLevel(btn.valueAsNumber);
        // A finger that scrolls the list from a slider: Chrome has moved the slider to it at the touch, so it goes back.
        btn.onpointerdown = () => { before = level; };
        btn.onpointercancel = () => {
          if (level === before) return;
          btn.value = before;
          setLevel(before);
        };
      } else
        btn.onclick = (e) => {
          if (input.pressedAt(e) < this.trail?.quietUntil) return; // a finger from before the page listened
          if (this.held || this.controlsScreen || !this.trail || movedUnder(this.trail, it.id, e)) return;
          if (it.id === 'fullscreen') fullscreen.toggle(true);
          this.activateTrail(it);
        };
    }
    selected?.focus({ preventScroll: true });
    // A list that comes from the hub while Back has the focus starts at its top, not at its end.
    if (['items', 'rivals'].includes(this.trail.page) && selected?.dataset.action === 'back') return;
    selected?.scrollIntoView?.({ block: 'nearest' });
  },
  activateTrail(it) {
    if (!it || it.locked || it.range || tooSoon(this.trail)) return;
    if (this.trail.page === 'junction') this.junctionFocus = it.id;
    audio.unlock();
    audio.play(it.id === 'back' ? 'ui_back' : 'menu');
    input.clear();
    const page = this.trail;
    it.run();
    if (
      this.trail === page &&
      !this.controlsScreen &&
      !this.sysMenu &&
      page.page === 'settings' &&
      !sections.includes(it.id)
    )
      this.drawTrail(it.id);
  },
  updateTrail() {
    drawDue(this);
    if (tooSoon(this.trail)) return;
    if (this.trail.page === 'junction') {
      for (const id of ['exchange', 'wardrobe', 'hub'])
        if (input.pressed(id)) {
          if (id === 'hub') {
            this.dismissTrail();
            this.exitToHub();
          } else this.activateTrail(this.trail.items.find((it) => it.id === id));
          return;
        }
    }
    if ((input.pressed('pause') && !input.confirmPressed()) || input.pressed('back')) {
      audio.play('ui_back');
      this.backTrail();
      return;
    }
    const controls = [...this.ui.modal.querySelectorAll('[data-trail]:not(:disabled)')];
    const curr = controls.findIndex((b) => b === document.activeElement || b.dataset.action === this.trail.focus);
    const el = controls[curr] || controls[0],
      it = this.trail.items[Number(el?.dataset.trail)];
    const dir = input.pressed('up') ? -1 : input.pressed('down') ? 1 : 0;
    const side = input.pressed('left') ? -1 : input.pressed('right') ? 1 : 0;
    if (it?.range && side) {
      el.value = Number(el.value) + side * it.range.step;
      el.dispatchEvent(new Event('input'));
      return;
    }
    if ((dir || side) && controls.length) {
      audio.play('ui_move');
      controls[(Math.max(0, curr) + (dir || side) + controls.length) % controls.length].focus();
      return;
    }
    if (input.confirmPressed() || input.pressed('bite')) this.activateTrail(it);
  },
};

export function trailList(kind, items, selected) {
  return (
    '<div data-menu="' +
    kind +
    '" class="' +
    (kind === 'title' ? 'trail-planks' : 'trail-rows') +
    '">' +
    items
      .map(
        (it, i) =>
          '<button type="button" data-mi="' +
          i +
          '" data-id="' +
          it.id +
          '" class="trail-row' +
          (i === selected ? ' sel' : '') +
          '"><span>' +
          esc(it.label) +
          '</span></button>',
      )
      .join('') +
    '</div>'
  );
}
export function bindTrailList(game, kind, selected) {
  const rows = [...(game.ui.screen?.querySelectorAll?.('[data-mi]') || [])];
  for (const el of rows)
    el.onfocus = () => {
      const index = Number(el.dataset.mi);
      game[kind + 'Sel'] = index;
      for (const row of rows) row.classList.toggle('sel', row === el);
    };
  rows[selected]?.focus({ preventScroll: true });
  rows[selected]?.scrollIntoView?.({ block: 'nearest' });
}
