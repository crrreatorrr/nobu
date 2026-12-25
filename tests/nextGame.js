// The real game on the hub SDK's own fake hub: real boot, menus, save, bridge and SDK. Only the pictures,
// the sound and the 3D player are left out.
import { vi } from 'vitest';
import { Assets } from '../src/art/assets.js';
import { audio } from '../src/audio/audio.js';
import { input } from '../src/core/input.js';
import { save } from '../src/core/save.js';
import { hub as bridge } from '../src/hub/hubBridge.js';
import { Game } from '../src/game/game.js';
import { loadPage } from './hubNext.js';

const realWindow = globalThis.window, realInterval = globalThis.setInterval;
/** Puts the page on `location`, for `window.location` and the bare name alike. */
function browseAt(location) {
  vi.stubGlobal('location', location);
  vi.stubGlobal('window', new Proxy(realWindow, {
    get: (o, k) => {
      if (k === 'location') return location;
      const v = Reflect.get(o, k, o);
      return typeof v === 'function' && /^[a-z]/.test(k) ? v.bind(o) : v;
    },
  }));
}

/** A drawing context that takes everything and draws nothing. */
const paper = () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paper()), set: (o, k, v) => { o[k] = v; return true; } });

const wait = globalThis.setTimeout;
/** What the open page has started and listens to. */
let alive = [];
/** The page is gone: like a real one, it neither wakes up nor hears anything any more. */
export function closePage() {
  for (const end of alive.splice(0)) end();
}
/** Timers and listeners belong to the page that made them. */
function own() {
  for (const [start, stop] of [['setTimeout', 'clearTimeout'], ['setInterval', 'clearInterval']]) {
    const begin = start === 'setTimeout' ? wait : realInterval, end = globalThis[stop];
    vi.stubGlobal(start, (...args) => { const id = begin(...args); alive.push(() => end(id)); return id; });
  }
  vi.mocked(realWindow.addEventListener).mockRestore?.();
  vi.mocked(document.addEventListener).mockRestore?.();
  for (const target of [realWindow, document]) {
    const add = target.addEventListener;
    vi.spyOn(target, 'addEventListener').mockImplementation((...args) => {
      add.apply(target, args);
      alive.push(() => target.removeEventListener(...args));
    });
  }
}

/** Everything that is ready to arrive arrives, a few answers after another included. */
export const settle = async (times = 30) => { for (let i = 0; i < times; i++) await new Promise((done) => { wait(done, 0); }); };

/** The calls in the returned set get no answer until they are taken out again. Before the page is opened. */
export function cutWires(hub) {
  const down = new Set(), { rpc } = hub.client;
  hub.client.rpc = (id, ...rest) => (down.has(id) ? Promise.reject(new TypeError('Failed to fetch')) : rpc(id, ...rest));
  return down;
}

/**
 * Opens the game at `fragment` in this tab and boots it up to the title. `opts.search` is its query,
 * `opts.device` whose outbox it uses. Returns the page, as the player has it.
 */
export async function openGame(hub, fragment = '', opts = {}) {
  closePage();
  const mock = loadPage(hub, fragment, opts);
  const location = mock.visit.location, went = [];
  Object.defineProperties(location, {
    hostname: { get: () => location.host },
    href: { get: () => `https://${location.host}${mock.address()}` },
    assign: { value: (url) => { went.push(new URL(url, location.href).href); } },
    reload: { value: () => { went.push('reload'); } },
  });
  browseAt(location);
  own();
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(paper);
  let whileLoading = null;
  vi.spyOn(Assets, 'initBoot').mockImplementation(async () => { whileLoading = mock.address(); });
  vi.spyOn(Assets, 'loadRest').mockReturnValue(new Promise(() => {}));
  vi.spyOn(Assets, 'tex').mockReturnValue(null);
  for (const name of ['play', 'playMusic', 'stopMusic', 'unlock', 'setVolumes']) vi.spyOn(audio, name).mockImplementation(() => {});
  document.body.innerHTML = '<div id="app"><canvas></canvas><div id="ui"></div></div>';
  let now = 1000;
  const game = Object.assign(Object.create(Game.prototype), {
    uiRoot: document.querySelector('#ui'), canvas: document.querySelector('canvas'), session: null, last: now, hubExit: false, flyingMasks: [],
    crash: { halted: false, frameOk() {}, frameFailed(err) { throw err; } }, camera: {}, titleScene: {},
    render() {}, resize() {}, _buildTitleScene() {}, _refreshTitleNobu() {}, applyKennelTint() {}, _applyHubGear() {},
  });
  // The page's clock, which only runs when frames do.
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  await game.boot();
  const page = {
    game, mock, went, clock, whileLoading,
    /** What the address bar shows. */
    address: () => mock.address(),
    async frames(count = 1) {
      for (let i = 0; i < count; i++) { now += 16; game.loop(now, true); }
      await settle();
    },
    /** What the hub has answered is on the screen, and a page that has just opened listens. */
    async ready() { for (let i = 0; i < 4; i++) await page.frames(20); },
    async press(action) { input.press([action]); await page.frames(2); },
    text: () => (game.ui.modalOpen ? game.ui.modal : game.ui.screen).textContent,
    rows: () => [...document.querySelectorAll('.modal.show button, .screen:not(.modal) button')].map((el) => el.textContent),
    button: (label) => [...document.querySelectorAll('button')].find((el) => el.textContent === label) ?? null,
    async click(label) {
      const el = page.button(label);
      if (!el) throw new Error(`no button "${label}" in: ${page.rows().join(' | ')}`);
      el.click();
      await page.frames(2);
    },
  };
  await bridge.init().catch(() => {});
  // The Ticket balance and the saved progress are read at the same time. When the balance comes first, the store sends
  // the progress once more 1.5 s later, and only then may the page ask about old progress. Here that is now.
  if (!opts.early) { await bridge.progressReady; await save.flush(); }
  if (!opts.early) for (let i = 0; i < 3; i++) await page.frames();
  return page;
}
