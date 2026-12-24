// Random plays of the Ticket bridge on the SDK's fake hub: several tabs, reloads, a browser that is full for a
// while or for good, lost answers, a hub that is away, the caps of the visit and of the day, and midnight.
// After every step each Ticket that was earned is counted: paid once, still kept somewhere, or lost for a reason.
import { vi } from 'vitest';
import { save } from '../src/core/save.js';
import { HUB_STORAGE_KEY, SESSION_KEY } from './helpers.js';
import { newHub, next } from './hubNext.js';
import { page as current } from './hubNextSdk.js';

const MINUTE = 60_000, DAY = 86_400_000;
/** A `sessionStorage` of its own: every tab has one. */
function sessionOf() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => { items.set(key, String(value)); },
    removeItem: (key) => { items.delete(key); },
  };
}

let elsewhere = 0;
/**
 * Another device of the same player earns up to `most` Tickets, in a visit of its own, and leaves room for `leave`
 * in the day. How many it got.
 */
export async function earnElsewhere(hub, { most = Infinity, leave = 0 }) {
  const session = sessionOf(), wallet = () => hub.player().tickets.nobu ?? 0;
  let got = 0;
  try {
    const { env, visit } = hub.page('nobu', { hash: await hub.enter('nobu'), device: 'other' });
    await next.createHubSdk({ serverUrl: '', serverKey: 'k', ...env, session, visit: { ...visit, session } }).init('nobu');
    const { token } = JSON.parse(session.getItem(SESSION_KEY));
    while (got < most) {
      const { sessionCapLeft, dailyCapLeft } = await hub.client.rpc('tickets.balance', { game: 'nobu' }, { token });
      const amount = Math.min(20, most - got, sessionCapLeft, dailyCapLeft - leave), before = wallet();
      if (amount <= 0) break;
      try {
        await hub.client.rpc('tickets.earn', { amount, reason: 'level_end', key: `other-${elsewhere += 1}` }, { token });
      } finally { got += wallet() - before; }
    }
  } catch { /* this device meets the outage that was planned */ }
  return got;
}

const { setTimeout: later, setInterval: often } = globalThis;

let players = 0;

/** Which Tickets of which clear a key is for: `<clear>:<part>`, or `<clear>+<first Ticket>:<part>`. */
function ticketsOf(key, amount, partSize = 20) {
  const [name, part] = key.split(':');
  const [clear, ...from] = name.split('+');
  const first = from.reduce((sum, n) => sum + Number(n), 0) + (part ? Number(part) * partSize : 0);
  return { clear, first, end: first + amount };
}

const STEPS = ['clear', 'clear', 'clear', 'clear', 'long', 'lost', 'away', 'other', 'meanwhile', 'level', 'level', 'reload', 'visit', 'visit', 'visit', 'storage', 'almost', 'midnight'];
/** A player who clears one long level and then only comes back. */
export const COMING_BACK = ['lost', 'away', 'other', 'level', 'reload', 'visit', 'visit', 'visit', 'almost', 'almost', 'midnight'];

/**
 * One play. `bridges` are the tabs' own copies of src/hub/hubBridge.js. `browser` is 'room', 'full' (after the first
 * clear) or 'both', in turn. Returns what was earned, paid, and lost to what.
 */
export async function play(bridges, seed, { steps = 40, browser = 'both', what: choice = STEPS } = {}) {
  let state = (seed * 2654435761) % 2 ** 32;
  const random = (n) => {
    state = (Math.imul(state ^ (state >>> 15), 2246822507) + 0x6d2b79f5) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) % n;
  };
  localStorage.clear();
  save.load();
  const me = `play-${players += 1}`;
  const hub = newHub(next, { player: { id: me } });
  const account = () => hub.player().tickets.nobu ?? 0;

  // The browser. What it refuses is what the page then has in its memory alone.
  let full = false, tab = null;
  const write = Storage.prototype.setItem;
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
    if (this !== globalThis.localStorage) { write.call(this, key, value); return; }
    const mine = key === HUB_STORAGE_KEY;
    if (full) {
      if (mine) tab.memory = JSON.parse(value);
      throw new DOMException('full', 'QuotaExceededError');
    }
    if (mine) tab.memory = null;
    write.call(this, key, value);
  });
  let discarded = 0;
  const warn = vi.spyOn(console, 'warn').mockImplementation((text, n) => {
    if (String(text).includes('discarded tickets above carry cap')) discarded += n;
  });

  // What the hub pays, whoever asks: the game, or the SDK for a send that had no answer. `between` runs before a call.
  const payments = [];
  let others = 0, between = null;
  const { rpc } = hub.client;
  hub.client.rpc = async (id, body, ...rest) => {
    if (id !== 'tickets.earn') return rpc(id, body, ...rest);
    const run = between;
    between = null;
    await run?.();
    const before = account();
    try { return await rpc(id, body, ...rest); } finally {
      if (account() > before && !body.key.startsWith('other-')) payments.push({ key: body.key, amount: body.amount });
    }
  };

  const tabs = bridges.map((module) => ({ module, storage: sessionOf(), timers: [], open: false, memory: null, loads: 0 }));
  for (const [name, start] of [['setTimeout', later], ['setInterval', often]]) {
    vi.stubGlobal(name, (...args) => { const id = start(...args); tab.timers.push(id); return id; });
  }
  /** This tab runs; the others stand still. */
  function front(next) {
    tab = next;
    vi.stubGlobal('sessionStorage', tab.storage);
  }
  function close(page) {
    for (const id of page.timers.splice(0)) clearTimeout(id);
  }
  async function load(fragment = '') {
    const mock = hub.page('nobu', { hash: fragment });
    const { assign, hubUrl, ...env } = mock.env; // eslint-disable-line no-unused-vars
    const { hubUrl: visitHub, ...visit } = mock.visit; // eslint-disable-line no-unused-vars
    current.visit = { ...visit, session: tab.storage };
    current.env = { ...env, session: tab.storage, local: localStorage, visit: current.visit };
    close(tab);
    tab.memory = null;
    tab.loads += 1;
    tab.open = true;
    tab.module.forgetMemoryKeyStores();
    const { hub: bridge } = tab.module;
    bridge.cancelScoreRetry();
    Object.assign(bridge, { _sdk: null, _initing: null, reach: 'offline', inSession: false, profile: null, _carryJob: null });
    await bridge.init();
  }
  const visit = async () => load(await hub.enter('nobu'));
  const other = async (limits) => {
    const got = await earnElsewhere(hub, limits);
    others += got;
    return got;
  };

  const clears = new Map(); // attempt id -> how many of its Tickets were earned
  const gone = new Map(); // "clear#n" -> why
  const lost = { day: 0, limit: 0, page: 0 };
  const log = [];
  const where = () => `play ${seed} after ${log.join(', ')}`;

  /** Who still has which Ticket: the browser, a page that is open, the SDK. With the day it ends on there. `over`: who gave it up. */
  function holders() {
    const now = new Map(), over = new Map();
    const note = (list, clear, from, to, holder) => {
      for (let n = from; n < to; n += 1) {
        const ticket = `${clear}#${n}`;
        if (!list.has(ticket)) list.set(ticket, []);
        list.get(ticket).push(holder);
      }
    };
    for (const page of [null, ...tabs]) {
      const store = page ? page.memory : JSON.parse(localStorage.getItem(HUB_STORAGE_KEY) ?? 'null');
      for (const [id, row] of Object.entries(store?.earns ?? {})) {
        if (row.acked && !row.dropped) continue;
        const { clear, first } = ticketsOf(id, 0), credited = row.credited ?? 0;
        // What is on its way does not end with the day.
        const day = row.sends % 2 === 1 ? null : row.day ?? null;
        note(row.dropped ? over : now, clear, first + credited, first + (row.halted ? row.refused : row.amount), { day, page, loads: page?.loads, sends: row.sends ?? 0 });
      }
    }
    // The SDK sends its rows again by itself, but gives one up that a cap refuses.
    for (const { rpc: id, body, key } of hub.client.outbox.values()) {
      if (id !== 'tickets.earn') continue;
      const { clear, first, end } = ticketsOf(key, body.amount);
      note(now, clear, first, end, { sdk: true });
    }
    return { now, over };
  }

  let before = new Map();
  const newest = new Map(); // ticket -> the copy of its row that knows most
  function count() {
    const paid = new Set();
    for (const { key, amount } of payments) {
      const { clear, first, end } = ticketsOf(key, amount);
      for (let n = first; n < end; n += 1) {
        const ticket = `${clear}#${n}`;
        if (paid.has(ticket)) throw new Error(`Ticket ${ticket} was paid twice: ${where()}`);
        if (n >= (clears.get(clear) ?? 0)) throw new Error(`Ticket ${ticket} was paid and never earned: ${where()}`);
        paid.add(ticket);
      }
    }
    const today = new Date(hub.now()).toISOString().slice(0, 10);
    const { now, over } = holders();
    for (const [clear, earned] of clears) {
      for (let n = 0; n < earned; n += 1) {
        const ticket = `${clear}#${n}`;
        if (paid.has(ticket) || now.has(ticket)) { gone.delete(ticket); continue; }
        if (gone.has(ticket)) continue;
        // Each place that had it needs a reason of its own. It ended with the day if that copy says so, or a newer one.
        const late = (copy) => copy?.day && copy.day < today;
        const whys = (before.get(ticket) ?? over.get(ticket) ?? [{}]).map((copy) => (copy.sdk || (copy.page && copy.page.loads !== copy.loads) ? 'page' : late(copy) || late(newest.get(ticket)) ? 'day' : 'limit'));
        gone.set(ticket, ['limit', 'day', 'page'].find((why) => whys.includes(why)));
      }
    }
    // Tickets over the limit are given up with a warning, which has their number. Each page of a full browser has
    // its own list, so there two may give up the same ones, and the browser may still have them.
    const missing = [...gone.values()].filter((why) => why === 'limit').length;
    if (browser === 'room' ? missing !== discarded : missing > discarded) throw new Error(`${missing} Tickets are missing, ${discarded} were given up: ${where()}`);
    for (const [ticket, had] of now) for (const copy of had) if (copy.sends >= (newest.get(ticket)?.sends ?? 0)) newest.set(ticket, copy);
    before = now;
    return { paid, now };
  }

  const clear = async (amount) => {
    const { hub: bridge } = tab.module;
    const attempt = await bridge.beginAttempt(1);
    clears.set(attempt.id, amount);
    await bridge.bank(attempt.id, amount, attempt.ok);
  };
  const midnight = () => { hub.advance(DAY - (hub.now() % DAY) + MINUTE); };

  try {
    front(tabs[0]);
    await visit();
    if (browser === 'full') { await clear(150 + random(150)); count(); full = true; }
    for (let i = 0; i < steps; i += 1) {
      const next = tabs[random(tabs.length)];
      if (next !== tab) { front(next); if (!tab.open) { log.push('new tab'); await visit(); count(); } }
      const what = choice[random(choice.length)];
      log.push(what);
      if (what === 'clear') await clear(1 + random(60));
      else if (what === 'long') await clear(80 + random(180));
      else if (what === 'lost') hub.fail('tickets.earn', 'lost_answer', 1 + random(3));
      else if (what === 'away') hub.fail(['tickets.earn', 'tickets.earn', 'tickets.balance'][random(3)], ['offline', 'timeout'][random(2)], 1 + random(3));
      else if (what === 'other') await other({ most: 1 + random(200) });
      else if (what === 'meanwhile') { // while one tab waits for an answer, another one loads and sends the same rows
        const mine = tab, two = tabs[(tabs.indexOf(tab) + 1) % tabs.length];
        const amount = 1 + random(90);
        if (two !== mine) between = async () => { front(two); await visit(); front(mine); };
        await clear(amount);
        between = null;
      } else if (what === 'level') await tab.module.hub.startCarry();
      else if (what === 'reload') await load();
      else if (what === 'visit') await visit();
      else if (what === 'storage') { if (browser === 'both') full = !full; }
      else if (what === 'almost') { // the day's limit comes close
        const leave = random(120);
        while (await other({ leave }));
      } else if (random(3) === 0) midnight();
      count();
    }
    // The hub answers again. Every tab's page comes back, and a last tab has visits until nothing moves.
    hub.fail('*', 'offline', 0);
    log.push('end');
    for (const one of tabs) { front(one); await visit(); count(); }
    for (let i = 0; i < 4; i += 1) { await visit(); count(); }
    const { paid, now } = count();
    const { dailyCapLeft } = await rpc('tickets.balance', { game: 'nobu' }, { token: JSON.parse(sessionStorage.getItem(SESSION_KEY)).token });
    for (const why of gone.values()) lost[why] += 1;
    const earned = [...clears.values()].reduce((sum, n) => sum + n, 0);
    return { earned, paid: paid.size, account: account() - others, waiting: [...now.keys()].filter((ticket) => !paid.has(ticket)).length, lost, room: dailyCapLeft, log };
  } finally {
    for (const page of tabs) { close(page); page.module.forgetMemoryKeyStores(); }
    vi.unstubAllGlobals();
    setItem.mockRestore();
    warn.mockRestore();
  }
}
