import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/game/kennelScene.js', () => ({ KennelYard: class { constructor() { this.hidden = 0; } update() {} dispose() {} } }));
vi.mock('../src/art/fallbacks.js', () => ({ drawFallback: (id) => ({ toDataURL: () => `data:drawn,${id}` }) }));
import { Game } from '../src/game/game.js';
import { Kennel } from '../src/game/kennel.js';
import { UI } from '../src/ui/ui.js';
import { ControlsScreen } from '../src/ui/controlsScreen.js';
import { Assets } from '../src/art/assets.js';
import { LEVELS } from '../src/levels/registry.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { audio } from '../src/audio/audio.js';
import { KENNEL_TEXT, REMIX_TEXT, TUTORIALS } from '../src/story/script.js';
import { resetWorld } from './helpers.js';

const css = readFileSync('src/ui/style.css', 'utf8');
const press = (...actions) => { input._pressed = new Set(actions); };
let root, ui;
beforeEach(() => {
  resetWorld(); input.clear(); input.lastDevice = 'keyboard';
  for (const name of ['play', 'playMusic', 'stopMusic', 'unlock']) vi.spyOn(audio, name).mockImplementation(() => {});
  root = document.createElement('div'); document.body.replaceChildren(root); ui = new UI(root);
});
afterEach(() => { input.clear(); input.captureKey = null; vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); document.documentElement.className = ''; });
const game = (extra = {}) => Object.assign(Object.create(Game.prototype), { ui, state: 'title', session: null }, extra);

describe('A-01: tutorial cards', () => {
  it('on a phone the card without words waits above the screen, from its lowest place too', () => {
    const rules = [...css.matchAll(/([^{}]*\.popup[^{}]*)\{([^{}]*)\}/g)].filter((r) => /html\.touch-controls.*\.popup\S*\s*$/.test(r[1])); // not the banner under it
    const lowest = Math.max(...rules.map((r) => Number(/top: calc\(var\(--line-3\) \+ (\d+)px\)/.exec(r[2])?.[1] ?? 0)));
    const up = rules.map((r) => /translateY\(calc\(-100% - (\d+)px - var\(--line-3\)\)\)/.exec(r[2])?.[1]).filter(Boolean);
    expect(lowest).toBeGreaterThan(0);
    expect(up).toHaveLength(1);
    expect(Number(up[0])).toBeGreaterThan(lowest + 6); // its shadow is 6px deep
  });

  it('waits, with its time stopped, while someone talks over the touch layout', () => {
    ui.tutorial('jump');
    ui.update(0.1);
    const left = ui.popupT;
    void ui.say([['nobu', 'Woof.']]);
    ui.update(0.1);
    expect(ui.popup.classList.contains('held')).toBe(false); // beside the dialogue on a computer
    expect(ui.popupT).toBeCloseTo(left - 0.1);
    document.documentElement.classList.add('touch-controls');
    ui.update(5);
    expect(ui.popup.classList.contains('held')).toBe(true);
    expect(ui.popupT).toBeCloseTo(left - 0.1);
    ui.dialog = null;
    ui.update(0.1);
    expect(ui.popup.classList.contains('held')).toBe(false);
    expect(ui.popup.classList.contains('show')).toBe(true);
  });
  it('every card a level, entity or session asks for has a text', () => {
    const missing = new Set();
    for (const dir of ['levels', 'entities', 'game', 'bosses', 'player']) for (const file of readdirSync(`src/${dir}`).filter((f) => f.endsWith('.js'))) {
      const text = readFileSync(`src/${dir}/${file}`, 'utf8');
      for (const m of text.matchAll(/\.tut\(\s*[^,()]+,\s*'(\w+)'|\btutorial\??\.?\(\s*'(\w+)'/g)) if (!TUTORIALS[m[1] || m[2]]) missing.add(m[1] || m[2]);
    }
    expect([...missing]).toEqual([]);
  });
  it.each(['pumpstone', 'smogwave', 'chimney', 'liquidation', 'arrowchain', 'mystery', 'chain'])('%s shows', (id) => {
    ui.tutorial(id);
    expect(ui.popup.classList.contains('show')).toBe(true);
    expect(save.data.tutorials[id]).toBe(true);
  });
});

describe('M-01: the Kennel with the mouse', () => {
  const kennel = (n = 60) => {
    const dogs = Object.values(LEVELS).flatMap((d) => Object.keys(d.dogs || {}).map((id) => `${d.id}:${id}`));
    save.data.dogsFreed = Object.fromEntries(dogs.slice(0, n).map((id) => [id, true]));
    const g = { ui, toMap: vi.fn() };
    return { g, k: new Kennel(g, KENNEL_TEXT) };
  };
  const click = (act) => root.querySelector(`[data-act="${act}"]`).click();
  it('the panel takes the pointer', () => expect(css).toMatch(/\.kennel-panel \{[^}]*pointer-events: auto/));
  it('goes from the golden scene through a page, both ways, and out to the map', () => {
    const { g, k } = kennel();
    expect(k.mode).toBe('golden'); click('choose'); expect(k.mode).toBe('main');
    root.querySelector('[data-kennel="buddy"]').click(); expect(k.mode).toBe('buddy');
    click('next'); expect(k.choice).toBe(1); click('choose'); expect(save.data.kennel.buddy).toBe(k.choices()[1]);
    click('prev'); expect(k.choice).toBe(0); click('back'); expect(k.mode).toBe('main');
    root.querySelector('[data-kennel="gallery"]').click(); click('next'); expect(k.choice).toBe(1); click('back');
    click('back'); expect(g.toMap).toHaveBeenCalledWith('kennel');
  });
  it('ignores clicks behind the feedback window', () => {
    const { g, k } = kennel(8); g.held = true;
    root.querySelector('[data-kennel="jukebox"]').click(); expect(k.mode).toBe('main');
  });
});

it('M-03: a click finishes the line, then goes on, like confirm', async () => {
  const talk = ui.say([['nobu', 'A long enough line'], ['nobu', 'Next']]);
  ui.clickDialog(); ui.update(0.05);                        // too early: the box has just opened
  expect(ui.dialog.shown).toBeLessThan(18);
  ui.update(0.2); ui.dialog.shown = 1; ui.clickDialog(); ui.update(0.001);
  expect(ui.dialog.shown).toBe(18);
  ui.update(0.05); expect(ui.dialog.i).toBe(0);             // one click, one step
  ui.clickDialog(); ui.update(0.01); expect(ui.dialog.i).toBe(1);
  ui.update(1); ui.clickDialog(); ui.update(0.01);
  await talk; expect(ui.talking).toBe(false);
});

describe('E-17: menus are real controls', () => {
  it('map menu: focus and selection are one', () => {
    const g = game({ state: 'map', mapJunction: false }); g.openSystemMenu('map');
    const rows = [...root.querySelectorAll('.modal [data-mi]')];
    expect(rows.every((r) => r.tagName === 'BUTTON')).toBe(true);
    expect(document.activeElement).toBe(rows[0]);
    rows[2].focus(); expect(g.sysMenu.sel).toBe(2); expect(rows[2].classList.contains('sel')).toBe(true); expect(rows[0].classList.contains('sel')).toBe(false);
    press('down'); g.updateSysMenu();
    expect(document.activeElement.dataset.mi).toBe('3');
  });
  it('game over: the same', () => {
    const g = game({ state: 'gameover', goSel: 1, goT: 5 }); g._drawGameOver();
    expect(document.activeElement.dataset.mi).toBe('1');
    root.querySelector('[data-mi="2"]').focus(); expect(g.goSel).toBe(2);
  });
  it('controller settings: named buttons, one focus with the selection, one action per press', () => {
    const s = new ControlsScreen({ ui, input, save, audio, onClose: vi.fn(), storage: { setItem() {}, getItem() {} } });
    const cell = root.querySelector('[data-ctl-row="4"] [data-ctl-col="0"]');
    expect(cell.tagName).toBe('BUTTON'); expect(cell.getAttribute('aria-label')).toMatch(/Jump.*KEY 1: SPACE/);
    cell.focus(); expect([s.row, s.col]).toEqual([4, 0]);
    input._rawKeys = new Set(['ArrowRight']); s.update(0.01);
    expect(document.activeElement.dataset.ctlCol).toBe('1');
    const down = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }); document.activeElement.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    const less = root.querySelector('[data-ctl-nudge="-1"]'), before = input.controls.leftDeadzone;
    less.focus(); input._rawKeys = new Set(['Enter']); s.update(0.01);
    expect(input.controls.leftDeadzone).toBeLessThan(before);
    expect(document.activeElement.dataset.ctlNudge).toBe('-1');
    s.close();
  });
});

describe('E-16: the system reduce-motion setting', () => {
  const system = (matches) => vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {} }));
  const row = () => { const g = game(); g.showTrail('settings'); g.trail.category = 'General'; g.drawTrail(); return root.querySelector('[data-action="motion"]'); };
  // Round 2: the row used to be locked while the device asked for less motion. The player's choice now wins.
  it('is the default, and the player can override it both ways', async () => {
    const { applyReducedMotion } = await import('../src/game/trailMenus.js');
    const shown = () => document.documentElement.classList.contains('trail-reduced-motion');
    system(true); applyReducedMotion();
    expect(shown()).toBe(true);
    expect(row().textContent).toMatch(/Reduce motion.*Device \(On\)/); expect(row().disabled).toBe(false);
    row().click(); expect(save.data.reduceMotion).toBe('on'); expect(shown()).toBe(true); expect(row().textContent).toMatch(/On/);
    row().click(); expect(save.data.reduceMotion).toBe('off'); expect(shown()).toBe(false); expect(row().textContent).toMatch(/Off/);
    row().click(); expect(save.data.reduceMotion).toBe('auto'); expect(shown()).toBe(true);
    system(false); applyReducedMotion();
    expect(shown()).toBe(false); expect(row().textContent).toMatch(/Device \(Off\)/);
  });
});

it('E-14: a picture that does not download is replaced by its drawing, once', () => {
  Assets.manifest = { assets: { ticket: { file: 'ui/ticket.webp' } } };
  const img = document.createElement('img'); img.src = '/play/nobu/assets/ui/ticket.webp?v=2'; root.append(img);
  img.dispatchEvent(new Event('error')); expect(img.getAttribute('src')).toBe('data:drawn,ticket');
  img.src = '/play/nobu/assets/ui/ticket.webp'; img.dispatchEvent(new Event('error'));
  expect(img.getAttribute('src')).toBe('/play/nobu/assets/ui/ticket.webp');
});

it('E-15: the page has its own text for a script that never arrives, without inline script', () => {
  const html = readFileSync('index.html', 'utf8');
  expect(html).toMatch(/<div id="ui">\s*<p class="boot-note boot-late">[^<]*reload the page/);
  expect(html).toMatch(/<noscript><p/); expect(html).not.toMatch(/\son\w+=|<script>/);
  expect(css).toMatch(/\.boot-late \{ visibility: hidden/);
});

it('A-04, A-06, P-01: texts name no art tool while loading, no level number, and the real sound source', () => {
  const src = readFileSync('src/game/game.js', 'utf8');
  expect(src).not.toMatch(/Loading Higgsfield/); expect(src).not.toMatch(/All sound synthesized live/);
  const g = game({ mapSel: 1 }); g.showTrail('modes');
  expect(root.querySelector('[data-action="remix"]').textContent).toContain(REMIX_TEXT.locked);
});
