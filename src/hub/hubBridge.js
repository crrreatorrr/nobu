// Hub bridge for NOBU. Wraps @metaverse/hub-sdk and a localStorage key store (kept in memory for
// the page when storage refuses it, NOBU-ON-007). Keys are written before any RPC. If the hub is unreachable, play continues
// and unacked writes stay queued for the next init. Only clears played inside a
// hub session are queued: standalone play keeps its Tickets locally and pays none.
import { createHubSdk, HubEvent, SESSION_ENDED_TEXT, TICKETS_PER_VERSE, VERSE_DAILY_CAP } from '@metaverse/hub-sdk';
import { save } from '../core/save.js';
import { SAVE_TEXT } from '../story/script.js';
import { CARRY_MAX, LEVEL_END_MAX_AMOUNT } from '../config/tickets.js';
import { TRIAL_BOARD, trialLayout, trialVariant, canUploadTrial } from '../config/trials.js';
import { enqueue as enqueueScore, flushQueue as flushScoreQueue, knownBest, retryDelay } from './scoreQueue.js';

const GAME_ID = 'nobu';
const EARN_REASON = 'level_end';
// A carry is its own earnTickets call, never added to a level clear's amount.
// The hub rejects one level_end call above LEVEL_END_MAX_AMOUNT with
// amount_over_rule, and that code is terminal. Larger earns and carries are
// split into chunks of at most that size so the tickets are not dropped.
const STORAGE_KEY = 'nobu-hub-writes-v2';
const LEGACY_STORAGE_KEY = 'nobu-hub-writes-v1';
const SESSION_KEY = 'hub:nobu:session';
const LOCK_NAME = 'nobu-hub-writes';
// The SDK's own default (15 s), named here so the boot wait in game.js can be read against it.
export const HUB_REQUEST_TIMEOUT_MS = 15_000;

// The key store belongs to one hub account, like the save's wallet. Earn keys are bare UUIDs and
// the hub keys idempotency per player, so a row queued under player A and sent from player B's
// session credits B. The bare key belongs to the first account that writes it (`owner`); this
// tab's account uses `${STORAGE_KEY}@<playerId>` while the bare key is another player's.
// A standalone tab (no session) keeps using the bare key. Module state: each tab has its own.
let tabOwner = null;

export { TICKETS_PER_VERSE };
export const MAX_EXCHANGE_TICKETS = VERSE_DAILY_CAP * TICKETS_PER_VERSE;

// Origin path, not the Vite base. /nobu/ and /play/nobu/ both return to /hub/#from=nobu
// unless VITE_HUB_URL sets another hub page.
export const HUB_URL = import.meta.env.VITE_HUB_URL || '/hub/';

// Nakama's client server key. Custom-auth ticket redeem sends it as Basic auth; it is
// not the runtime HTTP key and not a secret. A production build takes
// VITE_NAKAMA_SERVER_KEY, or every redeem is refused and the game runs without a hub
// session (no Tickets banked, no Relic sent, no Relic gear in the wardrobe).
// `vite dev` falls back to the compose default, like the hub. So does a build served
// from this machine: the dev hub serves a NOBU build from its public/play/nobu/, and
// metaverse-hub's server/scripts/dev-env.sh keeps Nakama's stock key for local stacks.
// A build given a key never needs it, and the hub refuses to publish a dist holding it: the
// condition is known at build time, so the bundler drops the text (vite.config.js checks).
const LOCAL_SERVER_KEY = import.meta.env.VITE_NAKAMA_SERVER_KEY ? '' : 'defaultkey';
const LOOPBACK_HOST = /^(localhost|[\w-]+\.localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1)$/i;

export function nakamaServerKey({ envKey, dev, hostname } = {}) {
  if (envKey) return envKey;
  if (dev) return LOCAL_SERVER_KEY;
  return LOOPBACK_HOST.test(String(hostname || '')) ? LOCAL_SERVER_KEY : '';
}

const NAKAMA_SERVER_KEY = nakamaServerKey({
  envKey: import.meta.env.VITE_NAKAMA_SERVER_KEY,
  dev: import.meta.env.DEV,
  hostname: typeof location !== 'undefined' ? location.hostname : '',
});

/**
 * The warning for a portal visit (a `#t=` ticket in the URL) that this build cannot redeem
 * because it was built without VITE_NAKAMA_SERVER_KEY, or null. Without it the visit silently
 * plays standalone: no Tickets banked, no Relic sent, no Relic gear.
 */
export function missingServerKeyWarning({ serverKey, hash } = {}) {
  if (serverKey) return null;
  const raw = String(hash || '').replace(/^#/, '');
  if (!raw || !new URLSearchParams(raw).get('t')) return null;
  return 'This build has no VITE_NAKAMA_SERVER_KEY: the hub ticket cannot be redeemed, so this visit plays offline (no Tickets, Relics or Relic gear).';
}

export const KEY_WARNING_STATUS = 'Hub sign-in unavailable in this build';

// Sent in trial score meta so the board can tell builds apart. Optional at build time.
const BUILD_ID = import.meta.env.VITE_BUILD_ID || import.meta.env.MODE || 'unknown';
// The map screen asks the hub for each level's world record at most once a minute.
const TOP_CACHE_MS = 60_000;

/** Terminal earn/exchange codes are acked and dropped. `rpc_failed` and transport errors stay queued. */

export function maxExchangeTickets(balance) {
  const stepped = Math.floor(Math.max(0, Number(balance) || 0) / TICKETS_PER_VERSE) * TICKETS_PER_VERSE;
  return Math.min(MAX_EXCHANGE_TICKETS, stepped);
}

export function hubExitUrl() {
  const base = String(HUB_URL).replace(/\/+$/, '');
  return `${base}/#from=${GAME_ID}`;
}

function uuidv7() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const ms = BigInt(Date.now());
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function emptyStore() {
  return {
    v: 1,
    owner: null,
    attempts: {},
    earns: {},
    relics: {},
    held: {},
    carry: null,
    carryClearedKey: null,
    carryQueue: [],
    carryApplied: {},
    exchange: null,
    receipts: [],
  };
}

function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function asIdList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => typeof id === 'string' && id))];
}

function sanitize(parsed) {
  const store = emptyStore();
  if (!parsed || typeof parsed !== 'object') return store;
  if (typeof parsed.owner === 'string' && parsed.owner) store.owner = parsed.owner;
  for (const [id, rec] of Object.entries(asRecord(parsed.attempts))) {
    if (rec && (typeof rec.level === 'string' || typeof rec.level === 'number')) {
      const attempt = { level: String(rec.level) };
      if (rec.settled) attempt.settled = true;
      store.attempts[id] = attempt;
    }
  }
  for (const [id, rec] of Object.entries(asRecord(parsed.earns))) {
    if (!rec || !Number.isFinite(Number(rec.amount))) continue;
    const dropped = !!rec.dropped;
    const amount = Math.floor(Number(rec.amount));
    const row = { amount, acked: !!rec.acked || dropped, dropped, covers: asIdList(rec.covers) };
    const credited = Math.floor(Number(rec.credited));
    if (Number.isFinite(credited) && credited > 0) row.credited = Math.min(amount, credited);
    const parked = Math.floor(Number(rec.parked));
    if (Number.isFinite(parked) && parked > 0) row.parked = parked;
    // Frozen at the first save so a later cap change cannot reshape this earn's keys.
    const chunkSize = Math.floor(Number(rec.chunkSize));
    if (Number.isFinite(chunkSize) && chunkSize > 0) row.chunkSize = chunkSize;
    // Halted: a chunk was refused, and what comes after it moves to the carry.
    if (!dropped && rec.halted) row.halted = true;
    // Refused: where the chunk ends that a Ticket cap refused, and the day of that. See `waitsForRoom`.
    const refused = Math.floor(Number(rec.refused));
    if (Number.isFinite(refused) && refused > 0) row.refused = Math.min(amount, refused);
    if (carryDay(rec.day)) row.day = rec.day;
    store.earns[id] = row;
  }
  for (const [id, rec] of Object.entries(asRecord(parsed.held))) {
    if (!rec || !Number.isFinite(Number(rec.amount))) continue;
    store.held[id] = { amount: Math.floor(Number(rec.amount)), dropped: !!rec.dropped };
  }
  const carry = parsed.carry;
    if (carry && typeof carry === 'object' && typeof carry.key === 'string' && carry.key && Number.isFinite(Number(carry.amount)) && typeof carry.day === 'string') {
    store.carry = { key: carry.key, amount: Math.floor(Number(carry.amount)), day: carry.day };
  }
  store.carryClearedKey = typeof parsed.carryClearedKey === 'string' ? parsed.carryClearedKey : null;
  store.carryQueue = sanitizeCarryQueue(parsed.carryQueue);
  store.carryApplied = sanitizeApplied(parsed.carryApplied);
  for (const [id, rec] of Object.entries(asRecord(parsed.relics))) {
    if (!rec || typeof rec.key !== 'string' || !rec.key) continue;
    // Rows written before Bird and Cat were reported carry no boss: they are all the Cone.
    const boss = typeof rec.boss === 'string' && rec.boss ? rec.boss : 'cone';
    store.relics[id] = { key: rec.key, boss, acked: !!rec.acked, dropped: !!rec.dropped };
  }
  const ex = parsed.exchange;
  if (ex && typeof ex === 'object' && typeof ex.id === 'string' && ex.id && Number.isFinite(Number(ex.tickets))) {
    store.exchange = { id: ex.id, tickets: Math.floor(Number(ex.tickets)), acked: !!ex.acked, dropped: !!ex.dropped };
  }
  if (Array.isArray(parsed.receipts)) store.receipts = [...new Set(parsed.receipts.filter((id) => typeof id === 'string' && id))];
  return store;
}

function carryDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function sanitizeCarryQueue(value) {
  const out = new Map();
  if (!Array.isArray(value)) return [];
  for (const entry of value) {
    if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
    const amount = Math.floor(Number(entry.amount));
    if (!(amount > 0)) continue;
    const day = carryDay(entry.day);
    const prev = out.get(entry.id);
    if (!prev || amount >= prev.amount) out.set(entry.id, { amount, day: day || prev?.day || null });
    else if (!prev.day && day) prev.day = day;
  }
  return [...out.entries()].map(([id, rec]) => {
    const entry = { id, amount: rec.amount };
    if (rec.day) entry.day = rec.day;
    return entry;
  });
}

function appliedRecord(raw) {
  if (typeof raw === 'number') return { amount: Math.floor(raw), day: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const amount = Math.floor(Number(raw.amount));
  if (!(amount > 0)) return null;
  return { amount, day: carryDay(raw.day) };
}

function sanitizeApplied(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [id, raw] of Object.entries(value)) {
    const rec = appliedRecord(raw);
    if (id && rec) out[id] = rec;
  }
  return out;
}

function mergeApplied(left, right) {
  const out = sanitizeApplied(left);
  for (const [id, rec] of Object.entries(sanitizeApplied(right))) {
    const prev = out[id];
    if (!prev || rec.amount >= prev.amount) out[id] = { amount: rec.amount, day: rec.day || prev?.day || null };
    else if (!prev.day && rec.day) prev.day = rec.day;
  }
  return out;
}

function appliedAmount(value) {
  const rec = appliedRecord(value);
  return rec ? rec.amount : 0;
}

// Queue entries stay in the store. `carryApplied` is how much of each id already
// moved onto a carry, so a merge that unions the queue cannot apply it twice.
function pendingTotal(store) {
  const applied = sanitizeApplied(store?.carryApplied);
  return sanitizeCarryQueue(store?.carryQueue).reduce((sum, entry) => {
    return sum + Math.max(0, entry.amount - appliedAmount(applied[entry.id]));
  }, 0);
}

function markQueueApplied(store) {
  store.carryApplied = sanitizeApplied(store.carryApplied);
  for (const entry of sanitizeCarryQueue(store.carryQueue)) {
    const prev = store.carryApplied[entry.id];
    const rec = { amount: Math.max(appliedAmount(prev), entry.amount) };
    const day = entry.day || prev?.day;
    if (day) rec.day = day;
    store.carryApplied[entry.id] = rec;
  }
}

// Drop queued tails from a previous server day, and the applied marks for those tails.
function pruneCarryDays(store, today) {
  if (!today) return;
  const queue = sanitizeCarryQueue(store.carryQueue);
  const stale = new Set(queue.filter((entry) => entry.day && entry.day !== today).map((entry) => entry.id));
  store.carryQueue = queue.filter((entry) => !entry.day || entry.day === today);
  const applied = sanitizeApplied(store.carryApplied);
  for (const [id, rec] of Object.entries(applied)) {
    if (stale.has(id) || (rec.day && rec.day !== today)) delete applied[id];
  }
  store.carryApplied = applied;
}

// `amount` is a delta computed from the earn inside the write, never a stale remainder.
function enqueueCarry(store, id, amount, day) {
  if (!(amount > 0)) return;
  if (!Array.isArray(store.carryQueue)) store.carryQueue = [];
  const qid = id || uuidv7();
  const prior = store.carryQueue.find((entry) => entry.id === qid);
  if (prior) {
    prior.amount += amount;
    if (day) prior.day = day;
  } else {
    const entry = { id: qid, amount };
    if (day) entry.day = day;
    store.carryQueue.push(entry);
  }
}

// Unsent Cone relic rows from a v1 store. Each is a { key } the hub has not acked.
function legacyRelics(raw) {
  try {
    const parsed = JSON.parse(raw);
    return Object.entries(asRecord(parsed?.relics))
      .filter(([, rec]) => rec && typeof rec.key === 'string' && rec.key && !rec.acked && !rec.dropped)
      .map(([id, rec]) => [id, { key: rec.key, boss: 'cone', acked: false, dropped: false }]);
  } catch {
    return [];
  }
}

// v1 rows were one level_end call. Replaying one over 20 is amount_over_rule and
// the tickets are dropped, so those rows are not copied forward. An unsent relic is
// one session.event with no amount, so it moves to v2 under its own key and is sent
// on the next hub init. The hub grants Cone's Tip once per player, so a resend is safe.
function discardLegacyStore() {
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw == null) return;
    const relics = legacyRelics(raw);
    if (relics.length) {
      let next = emptyStore();
      try {
        const cur = localStorage.getItem(STORAGE_KEY);
        if (cur) next = sanitize(JSON.parse(cur));
      } catch { /* an unreadable v2 store reads as empty anyway */ }
      for (const [id, rec] of relics) if (!next.relics[id]) next.relics[id] = rec;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    console.warn('[hub] discarded nobu-hub-writes-v1');
  } catch (err) {
    console.warn('[hub] discarded nobu-hub-writes-v1', err);
  }
}

// NOBU-ON-007: a key store that localStorage refused to save (full, or blocked) is kept here, per
// storage key, for the rest of this page, and read over whatever storage still holds. Sends then
// go out under the same keys they would have had on disk: each key is still made once per attempt
// and kept until the page closes, so the hub's idempotency holds, and the SDK outbox (IndexedDB)
// keeps a queued write under its key across a reload. What a reload loses is only nobu's own record
// of the attempt, so that write is not retried by nobu: a lost retry, never a second key for one
// clear. The first write storage accepts again carries the kept rows to disk and ends this.
const memoryStores = new Map();
let memoryWarned = false;

/** Test hook: forget the in-memory key stores (a new page). */
export function forgetMemoryKeyStores() {
  memoryStores.clear();
  memoryWarned = false;
}

/** True while this page keeps its hub keys in memory because storage refused them. */
export function keyStoreInMemory() {
  return memoryStores.size > 0;
}

function keepInMemory(key, store, err) {
  memoryStores.set(key, store);
  if (memoryWarned) return;
  memoryWarned = true;
  console.warn('[hub] key store could not be saved in this browser; keys are kept in memory for this page and still sent', err);
}

function bareOwner() {
  let owner = null;
  try { owner = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')?.owner; } catch { /* unreadable */ }
  if (!(typeof owner === 'string' && owner)) owner = memoryStores.get(STORAGE_KEY)?.owner;
  return typeof owner === 'string' && owner ? owner : null;
}

// This tab's store: the bare key unless it is owned by a different account than this tab's.
function activeKey() {
  if (!tabOwner) return STORAGE_KEY;
  const owner = bareOwner();
  return owner && owner !== tabOwner ? `${STORAGE_KEY}@${tabOwner}` : STORAGE_KEY;
}

function readDisk(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return emptyStore();
    return sanitize(JSON.parse(raw));
  } catch {
    return emptyStore();
  }
}

function readStore(key = activeKey()) {
  discardLegacyStore();
  const disk = readDisk(key);
  const kept = memoryStores.get(key);
  return kept ? mergeStore(disk, kept) : disk;
}

function mergeAttempts(disk = {}, ours = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(disk), ...Object.keys(ours)])) {
    const left = disk[id];
    const right = ours[id];
    const level = left?.level ?? right?.level;
    if (level == null || level === '') continue;
    const attempt = { level: String(level) };
    if (left?.settled || right?.settled) attempt.settled = true;
    out[id] = attempt;
  }
  return out;
}

function mergeEarns(disk = {}, ours = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(disk), ...Object.keys(ours)])) {
    const left = disk[id];
    const right = ours[id];
    const covers = [...new Set([...(left?.covers || []), ...(right?.covers || [])])];
    // A dropped row stays dropped. A later write must not replace it.
    const amount = left && Number.isFinite(left.amount) ? left.amount : right?.amount;
    if (!Number.isFinite(amount)) continue;
    const dropped = !!(left?.dropped || right?.dropped);
    const credited = Math.max(paidTickets(left?.credited), paidTickets(right?.credited));
    const parked = Math.max(paidTickets(left?.parked), paidTickets(right?.parked));
    const leftSize = Math.floor(Number(left?.chunkSize));
    const rightSize = Math.floor(Number(right?.chunkSize));
    const chunkSize = leftSize > 0 ? leftSize : rightSize > 0 ? rightSize : 0;
    const row = { amount, acked: dropped || !!(left?.acked || right?.acked), dropped, covers };
    if (credited > 0) row.credited = Math.min(amount, credited);
    if (parked > 0) row.parked = parked;
    if (chunkSize > 0) row.chunkSize = chunkSize;
    if (!dropped && (left?.halted || right?.halted)) row.halted = true;
    const refused = Math.max(paidTickets(left?.refused), paidTickets(right?.refused));
    if (refused > 0) row.refused = Math.min(amount, refused);
    if (left?.day || right?.day) row.day = left?.day || right.day;
    out[id] = row;
  }
  return out;
}

function mergeHeld(disk = {}, ours = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(disk), ...Object.keys(ours)])) {
    const left = disk[id];
    const right = ours[id];
    const amount = left && Number.isFinite(left.amount) ? left.amount : right?.amount;
    if (!Number.isFinite(amount)) continue;
    out[id] = { amount, dropped: !!(left?.dropped || right?.dropped) };
  }
  return out;
}

function mergeRelics(disk = {}, ours = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(disk), ...Object.keys(ours)])) {
    const left = disk[id];
    const right = ours[id];
    const key = left?.key || right?.key;
    if (!key) continue;
    const dropped = !!(left?.dropped || right?.dropped);
    const boss = left?.boss || right?.boss || 'cone';
    out[id] = { key, boss, acked: dropped || !!(left?.acked || right?.acked), dropped };
  }
  return out;
}

function mergeExchange(disk, ours) {
  if (disk?.dropped && (!ours || ours.id === disk.id)) return { ...disk, tickets: disk.tickets, dropped: true, acked: true };
  if (ours?.dropped && (!disk || disk.id === ours.id)) {
    const tickets = disk && disk.id === ours.id ? disk.tickets : ours.tickets;
    return { id: ours.id, tickets, dropped: true, acked: true };
  }
  if (disk && ours && disk.id === ours.id) {
    return { id: disk.id, tickets: disk.tickets, acked: !!(disk.acked || ours.acked), dropped: false };
  }
  if (disk && !disk.acked && !disk.dropped) return disk;
  if (ours && !ours.acked && !ours.dropped) return ours;
  return ours || disk || null;
}

function mergeCarry(disk, ours, diskClearedKey, oursClearedKey) {
  // Day expiry is applied only when a server day is known. The device clock must not drop a carry here.
  const live = (carry) => (carry && carry.key && carry.amount > 0 ? carry : null);
  const left = live(disk);
  const right = live(ours);
  if (oursClearedKey && (!left || left.key === oursClearedKey)) return right && right.key !== oursClearedKey ? right : null;
  if (!left) return right;
  if (!right) return left;
  if (left.key === right.key) return { key: left.key, amount: Math.min(CARRY_MAX, Math.max(left.amount, right.amount)), day: left.day };
  if (diskClearedKey && left.key === diskClearedKey) return right;
  return left;
}

// Hub #12 adds serverTime (epoch milliseconds) on InitResult and TicketBalanceResult.
// SDK 0.2.0 does not send it. Absent means the server day is unknown, so expiry stays off.
function serverDayFrom(source) {
  if (!source || typeof source !== 'object' || source.serverTime == null || source.serverTime === '') return null;
  const value = source.serverTime;
  let ms = null;
  // 0 is the SDK's "no clock" sentinel (standalone getTicketBalance). It is not 1970-01-01.
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) ms = value;
  else if (typeof value === 'string' && /^\d+$/.test(value) && Number(value) > 0) ms = Number(value);
  else if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (ms == null) return null;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function mergeStore(disk, ours) {
  const left = sanitize(disk);
  const right = sanitize(ours);
  return {
    v: 1,
    owner: left.owner || right.owner || null,
    attempts: mergeAttempts(left.attempts, right.attempts),
    earns: mergeEarns(left.earns, right.earns),
    held: mergeHeld(left.held, right.held),
    carry: mergeCarry(left.carry, right.carry, left.carryClearedKey, right.carryClearedKey),
    carryClearedKey: right.carryClearedKey || left.carryClearedKey || null,
    carryQueue: sanitizeCarryQueue([...(left.carryQueue || []), ...(right.carryQueue || [])]),
    carryApplied: mergeApplied(left.carryApplied, right.carryApplied),
    relics: mergeRelics(left.relics, right.relics),
    exchange: mergeExchange(left.exchange, right.exchange),
    receipts: [...new Set([...(left.receipts || []), ...(right.receipts || [])])],
  };
}

// True once the change is in the key store: on disk, or (storage refused it) in this page's memory.
function writeMerged(produce) {
  const run = () => {
    let key, finalStore;
    try {
      // Chosen inside the lock, so two accounts cannot both claim an unowned bare key.
      key = activeKey();
      const disk = readStore(key);
      const draft = produce(structuredClone(disk)) || disk;
      const latest = readStore(key);
      finalStore = mergeStore(latest, draft);
      if (tabOwner && !finalStore.owner) finalStore.owner = tabOwner;
    } catch (err) {
      console.warn('[hub] key store was not saved', err);
      return false;
    }
    try {
      localStorage.setItem(key, JSON.stringify(finalStore));
      // Everything kept in memory is in finalStore, so the disk copy now has it.
      memoryStores.delete(key);
    } catch (err) {
      keepInMemory(key, finalStore, err);
    }
    return true;
  };
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(LOCK_NAME, run);
  }
  return Promise.resolve(run());
}

function pendingExchange() {
  const ex = readStore().exchange;
  if (!ex || !ex.id || ex.acked || ex.dropped || !(ex.tickets > 0)) return null;
  return ex;
}

function paidTickets(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Split a level_end earn into calls the hub will accept. Chunk i of a multi-chunk
// earn uses idempotency key `${baseKey}:${i}` with i starting at 0. The split is a
// pure function of the saved amount, so a retry repeats the same keys and amounts.
// A single chunk keeps baseKey: an earn that already fits must retry under the key
// it was first sent with, or the hub would pay it twice.
function earnChunks(amount, chunkSize) {
  const total = Math.floor(Number(amount)) || 0;
  const saved = Math.floor(Number(chunkSize));
  const limit = saved > 0 ? saved : Math.floor(LEVEL_END_MAX_AMOUNT);
  if (total <= 0 || limit <= 0) return [];
  const chunks = [];
  let offset = 0;
  while (offset < total) {
    const size = Math.min(limit, total - offset);
    chunks.push({ index: chunks.length, amount: size, offset });
    offset += size;
  }
  return chunks;
}

function chunkKey(baseKey, index, count) {
  if (!(count > 1)) return baseKey;
  return `${baseKey}:${index}`;
}

// Tickets that were sent once keep their key and their amount, also after a refusal: the SDK may still
// hold that key in its own outbox, and a second key for the same Tickets would be paid as well. So the
// chunk a cap refused stays in its row (`refused` is where it ends, `credited` where it starts) and goes
// out again under the same key when there is room. Only Tickets that were never sent get a new key.
function waitsForRoom(row) {
  return !!row && !row.dropped && !row.acked && paidTickets(row.refused) > paidTickets(row.credited);
}

// How far this row's Tickets are its own business, paid or waiting. What lies behind is free for the carry.
function keptUnderKey(row) {
  return Math.max(paidTickets(row?.credited), paidTickets(row?.refused));
}

function earnBaseId(id) {
  if (typeof id !== 'string') return id;
  const cut = id.lastIndexOf(':');
  if (cut <= 0) return id;
  if (!/^\d+$/.test(id.slice(cut + 1))) return id;
  return id.slice(0, cut);
}

function isCarryEarn(id) {
  if (!id) return false;
  const store = readStore();
  const base = earnBaseId(id);
  return !store.attempts[base] && !!store.earns[base];
}

function sessionPlayerId() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    return parsed && parsed.token && typeof parsed.playerId === 'string' && parsed.playerId ? parsed.playerId : null;
  } catch {
    return null;
  }
}

function hasSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return !!(parsed && parsed.token && parsed.playerId);
  } catch {
    return false;
  }
}

function wholeNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null;
}

// Ticket account from SDK 0.2.0.
// getTicketBalance() returns { balance, sessionCapLeft, dailyCapLeft }.
// HubSdkError carries sessionCapLeft, dailyCapLeft, and capLeft.
// Allowance is the min of every present session and daily cap. capLeft counts
// only when neither of those is present. The inactive SDK no-op is not queried.
function namedNumber(source, key) {
  if (!source || typeof source !== 'object') return null;
  return wholeNumber(source[key]);
}

function tightest(values) {
  const nums = values.filter((n) => n != null);
  return nums.length ? Math.min(...nums) : null;
}

async function readTicketAccount(sdk, payload, { query = true } = {}) {
  let hooked = null;
  if (query && sdk && typeof sdk.getTicketBalance === 'function') {
    try { hooked = await sdk.getTicketBalance(); } catch { hooked = null; }
  }
  let parsed = null;
  const message = payload && typeof payload.message === 'string' ? payload.message : '';
  if (message) {
    try {
      const body = JSON.parse(message);
      if (body && typeof body === 'object') parsed = body;
    } catch { /* not a JSON payload */ }
  }
  const sessionCapLeft = tightest([
    namedNumber(hooked, 'sessionCapLeft'),
    namedNumber(payload, 'sessionCapLeft'),
    namedNumber(parsed, 'sessionCapLeft'),
  ]);
  const dailyCapLeft = tightest([
    namedNumber(hooked, 'dailyCapLeft'),
    namedNumber(payload, 'dailyCapLeft'),
    namedNumber(parsed, 'dailyCapLeft'),
  ]);
  const capLeft = tightest([
    namedNumber(hooked, 'capLeft'),
    namedNumber(payload, 'capLeft'),
    namedNumber(parsed, 'capLeft'),
  ]);
  let balance = namedNumber(hooked, 'balance');
  if (balance == null) balance = namedNumber(payload, 'balance');
  const caps = [sessionCapLeft, dailyCapLeft].filter((n) => n != null);
  if (!caps.length && capLeft != null) caps.push(capLeft);
  const capsFromHook = hooked != null && (
    namedNumber(hooked, 'sessionCapLeft') != null || namedNumber(hooked, 'dailyCapLeft') != null
  );
  const serverTime = hooked?.serverTime ?? payload?.serverTime ?? parsed?.serverTime ?? null;
  return {
    balance,
    sessionCapLeft,
    dailyCapLeft,
    capLeft,
    allowance: caps.length ? Math.min(...caps) : null,
    capsFromHook,
    serverTime,
  };
}

function errorInfo(err) {
  const code = err && typeof err.code === 'string' ? err.code : 'rejected';
  const message = err && err.message ? String(err.message) : String(err);
  return { code, message };
}

function isCap(code) {
  return typeof code === 'string' && code.endsWith('_cap');
}

// An exchange the hub has refused for good. It stays refused: sent again days later, when the wallet has
// filled up, it would be a purchase nobody asked for any more.
const EXCHANGE_REFUSED = new Set(['insufficient_tickets', 'below_rate', 'bad_amount', 'exchange_not_allowed']);
/** An exchange that the end of the session stopped. */
const NOT_EXCHANGED = 'Session ended. Nothing was exchanged.';

function isTerminal(code) {
  if (typeof code !== 'string' || code === 'rpc_failed' || code === 'rejected') return false;
  return code === 'idempotency_mismatch' || code === 'amount_over_rule' || code === 'zero_value' || code === 'unknown_reason' || isCap(code);
}

function normalizeExchange(result) {
  const receiptId = result && typeof result.receiptId === 'string' ? result.receiptId : '';
  let wallet = null;
  if (result && Number.isFinite(Number(result.balance))) wallet = Math.max(0, Math.floor(Number(result.balance)));
  else if (result && Number.isFinite(Number(result.ticketsLeft))) wallet = Math.max(0, Math.floor(Number(result.ticketsLeft)));
  let debited = null;
  if (result && Number.isFinite(Number(result.ticketsDebited))) debited = Math.max(0, Math.floor(Number(result.ticketsDebited)));
  let verseCredited = null;
  if (result && Number.isFinite(Number(result.verseCredited))) verseCredited = Number(result.verseCredited);
  // No floor(verseCredited) * 10. A Verse credit converts at 10 Tickets, including fractions.
  if (wallet == null && debited == null && verseCredited != null) {
    debited = Math.max(0, Math.round(verseCredited * TICKETS_PER_VERSE));
  }
  let verseCapLeft = null;
  if (result && Object.prototype.hasOwnProperty.call(result, 'verseCapLeft') && result.verseCapLeft != null && result.verseCapLeft !== '') {
    const n = Number(result.verseCapLeft);
    if (Number.isFinite(n)) verseCapLeft = n;
  }
  return { receiptId, debited, wallet, verseCredited, verseCapLeft };
}

class HubBridge {
  constructor() {
    this.reach = 'offline';
    this.inSession = false;
    this.profile = null;
    this.verseCapLeft = null;
    this.sessionCapLeft = null;
    this.dailyCapLeft = null;
    this.rejectionRemaining = null;
    this.sessionAllowance = null;
    this.serverBalance = null;
    this.serverDay = null;
    this.status = '';
    this._late = false; // status is how an exchange went that was answered after the session had ended
    this.keyWarning = null; // shown instead of status: see missingServerKeyWarning
    this.serverKey = NAKAMA_SERVER_KEY;
    this._sdk = null;
    this._signingIn = false;
    this._initing = null;
    this._carryJob = null;
    this._scoreJob = null;
    this._scoreDirty = false;
    this._scoreFailures = 0;
    this._scoreTimer = null;
    this._topCache = new Map();
    this._balanceListeners = new Set();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => { this.flushScores().catch(() => {}); });
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.flushScores().catch(() => {});
      });
    }
  }

  /** Hub player id for this tab's game session, or null when playing standalone. */
  playerId() {
    if (!this.inSession) return null;
    const id = this.profile?.playerId;
    return typeof id === 'string' && id ? id : sessionPlayerId();
  }

  get sdk() {
    // Same-origin /v2. The SDK redeems #t= with custom auth (server key only) and then
    // sends only the session token.
    // Every hub request gives up after HUB_REQUEST_TIMEOUT_MS (SDK 0.12.0), so a hung init settles
    // as `timeout`: the visit plays on with progress released to this browser instead of held.
    if (!this._sdk) this._sdk = createHubSdk({ serverUrl: '', serverKey: this.serverKey, hubUrl: HUB_URL, requestTimeoutMs: HUB_REQUEST_TIMEOUT_MS,
      // The SDK navigates in signIn(), and in exit(), where exit() below does it itself.
      assign: (url) => { if (this._signingIn) window.location.assign(url); } });
    return this._sdk;
  }

  /**
   * The hub session of this visit has ended (hub-sdk 0.17.0): `{ reason, savesContinue, text }`, with the
   * hub's words for the player, or NOBU's own where the browser keeps nothing. Play goes on, rewards wait
   * for the next session, and the progress stays the account's (never save.release() here). Null while the
   * session is live, and without one.
   */
  sessionOver() {
    const state = this._sdk?.sessionState?.();
    if (state?.status !== 'ended') return null;
    // Later saves go on, but that does not say that the last one arrived.
    const saved = state.savesContinue && !['offline', 'error'].includes(save.sync());
    const words = saved ? 'saved' : state.atLoad && !state.savesContinue ? 'loaded' : 'device';
    const text = saved || save.storageOk() ? SESSION_ENDED_TEXT[words]
      : state.savesContinue ? SAVE_TEXT.ended : SAVE_TEXT.endedUnsaved;
    return { reason: state.reason, savesContinue: state.savesContinue, text };
  }

  /**
   * Whether Tickets the hub has not paid are in this page's memory alone: the browser refused the key store, and
   * they are lost when the page is left. The SDK gets one part of a clear at a time, the next one only after an
   * answer. That one part it keeps itself, so it does not count here (the SDK does not say whether IndexedDB
   * took it). What waits for room under a cap counts, unless the day's cap is full: then it ends with the day.
   */
  ticketsOnlyHere() {
    if (!keyStoreInMemory()) return false;
    // What the browser still has from before it was full, the next page sends under the same keys.
    const { earns, carry, ...rest } = readStore(), disk = readDisk(activeKey());
    const rows = Object.keys(earns).filter((id) => !disk.earns[id]).map((id) => earns[id]).filter((row) => !row.acked && !row.dropped);
    if (rows.some((row) => !row.halted && row.amount - paidTickets(row.credited) > (row.chunkSize || LEVEL_END_MAX_AMOUNT))) return true;
    if (this.dailyCapLeft === 0) return false;
    const elsewhere = Math.max(paidTickets(earns[carry?.key]?.amount), disk.carry?.key === carry?.key ? paidTickets(disk.carry?.amount) : 0);
    return rows.some(waitsForRoom) || pendingTotal(rest) > 0 || paidTickets(carry?.amount) > elsewhere;
  }

  // Resolves once init has fully finished, including the outbox, carry and score flushes.
  // Every hub write waits for this.
  init() {
    if (!this._initing) {
      this.reach = 'pending';
      let authed, failed;
      this._authReady = new Promise((resolve, reject) => { authed = resolve; failed = reject; });
      this._authReady.catch(() => {});
      this._authed = authed;
      this._initing = this._doInit();
      // A failure after the account is known (a flush) leaves authReady resolved.
      this._initing.then(() => authed(), failed);
    }
    return this._initing;
  }

  /**
   * Resolves as soon as init knows the account (reach, inSession, profile and the progress owner),
   * before the ticket sync and the outbox / score flushes that follow it. Boot waits for this only,
   * so the title is not held by those writes. Rejects only if init fails before that point.
   */
  authReady() {
    this.init().catch(() => {});
    return this._authReady;
  }

  _noteServerDay(source) {
    const day = serverDayFrom(source);
    if (day) this.serverDay = day;
    return this.serverDay;
  }

  // Re-read getTicketBalance().serverTime so a carry expires at 00:00 UTC on the server clock.
  async _refreshServerDay() {
    if (!(this.reach === 'ready' && this.inSession) || typeof this._sdk?.getTicketBalance !== 'function') {
      return this.serverDay;
    }
    try {
      this._noteServerDay(await this._sdk.getTicketBalance());
    } catch { /* keep the last server day */ }
    return this.serverDay;
  }

  async _doInit() {
    // Read before sdk.init, which strips the ticket from the URL. init still runs: a session saved
    // earlier in this tab needs no server key.
    const keyWarning = missingServerKeyWarning({
      serverKey: this.serverKey,
      hash: typeof location !== 'undefined' ? location.hash : '',
    });
    this.keyWarning = null;
    tabOwner = sessionPlayerId();
    this.sessionCapLeft = null;
    this.dailyCapLeft = null;
    this.rejectionRemaining = null;
    this.serverBalance = null;
    this.serverDay = null;
    try {
      this.profile = await this.sdk.init(GAME_ID);
      this._noteServerDay(this.profile);
      this.reach = 'ready';
      this.inSession = hasSession();
    } catch (err) {
      const info = errorInfo(err);
      console.warn('[hub] unreachable, play continues', info.code, info.message);
    }
    if (this.reach !== 'ready') {
      this.reach = 'offline';
      this.inSession = hasSession();
    }
    if (keyWarning && !(this.reach === 'ready' && this.inSession)) {
      console.warn(`[hub] ${keyWarning}`);
      this.keyWarning = KEY_WARNING_STATUS;
    }
    // Rows written from now on (and the flush below) belong to this account, or stay unowned standalone.
    tabOwner = this.inSession ? this.playerId() : null;
    this._claimProgress();
    this._authed?.();
    if (this.reach === 'ready' && this.inSession) {
      await this._syncTicketAccount();
      await this.flush();
      await this.flushScores();
    }
  }

  // Progress belongs to the hub account only while init gave a live session. Otherwise (standalone,
  // offline, or init failed) it is this browser's. Runs before the wallet sync below, so the server
  // balance lands in the account's local wallet, not in the held one.
  _claimProgress() {
    const playerId = this.reach === 'ready' && this.inSession ? this.profile?.playerId : null;
    if (typeof playerId === 'string' && playerId) {
      this.progressReady = save.attach(this._sdk, playerId).catch((err) => console.warn('[hub] progress not attached', err));
    } else {
      save.release();
      this.progressReady = Promise.resolve();
    }
  }

  // `query: false` reads only `payload` (an earnTickets result), with no tickets.balance RPC.
  async _syncTicketAccount(payload, { applyBalance = true, query = true } = {}) {
    const live = this.reach === 'ready' && this.inSession;
    const account = await readTicketAccount(live ? this._sdk : null, payload, { query: live && query });
    this._noteServerDay(account);
    this._noteServerDay(payload);
    if (account.capsFromHook) this.rejectionRemaining = null;
    if (account.sessionCapLeft != null) this.sessionCapLeft = account.sessionCapLeft;
    if (account.dailyCapLeft != null) this.dailyCapLeft = account.dailyCapLeft;
    if (account.allowance != null && !account.capsFromHook) this.rejectionRemaining = account.allowance;
    if (live && account.balance != null) this.serverBalance = account.balance;
    if (applyBalance && live && account.balance != null) {
      const changed = save.data.tickets !== account.balance;
      save.setTickets(account.balance);
      save.write();
      if (changed) this._notifyBalance();
    }
    return account;
  }

  /** `fn()` runs after the hub changes the local wallet, so an open screen can redraw. Returns an unsubscribe. */
  onBalance(fn) {
    this._balanceListeners.add(fn);
    return () => this._balanceListeners.delete(fn);
  }

  _notifyBalance() {
    for (const fn of [...this._balanceListeners]) {
      try { fn(); } catch (err) { console.warn('[hub] balance listener failed', err); }
    }
  }

  // In a hub session the exchangeable amount is the server wallet only.
  // Unbanked local Tickets, including a quit haul, are not spendable.
  exchangeableTickets() {
    if (!this.inSession) return Math.max(0, Math.floor(Number(save.data.tickets) || 0));
    if (this.serverBalance == null) return 0;
    return Math.max(0, Math.floor(this.serverBalance));
  }

  /** How an exchange went. */
  _exchangeWent(status) {
    this.status = status;
    this._late = !!this.sessionOver();
  }

  // Once the session is over, that is why nothing can be exchanged, and how an exchange before it went is old
  // news. One that was answered only after the end is not, and NOT_EXCHANGED names the end itself.
  _statusLine(over) {
    if (this.keyWarning) return this.keyWarning;
    if (!over?.text || this.status === NOT_EXCHANGED) return this.status;
    return this._late && this.status ? `${this.status.replace(/\.$/, '')}. ${over.text}` : over.text;
  }

  view() {
    const pending = pendingExchange(), over = this.sessionOver();
    return {
      pending,
      status: pending ? 'Exchange pending' : this._statusLine(over),
      verseCapLeft: this.verseCapLeft,
      reach: over && this.reach === 'ready' ? 'ended' : this.reach,
      inSession: this.inSession,
    };
  }

  async beginAttempt(level) {
    const id = uuidv7();
    const levelId = String(level);
    const wrote = await writeMerged((s) => {
      s.attempts[id] = { level: levelId };
      return s;
    });
    // `ok`: the id is in the key store, so its earn and relic can be sent under it. When storage
    // is full that store is this page's memory (keyStoreInMemory), and they are still sent.
    const saved = wrote && readStore().attempts[id]?.level === levelId;
    if (!saved) console.warn('[hub] level attempt id was not saved; earnTickets will not be sent');
    return { id, ok: !!saved };
  }

  // Quit, game over, and secret warp do not call this. A finished time trial does.
  // Level start calls this instead of awaiting bankCarry, so a slow or unreachable hub
  // never holds the next level on a black screen. bank() waits for the job, so a carry
  // from an earlier clear still banks before this attempt's own Tickets.
  startCarry() {
    const job = this.bankCarry().catch((err) => console.warn('[hub] carry failed', err));
    this._carryJob = job;
    job.then(() => { if (this._carryJob === job) this._carryJob = null; });
    return job;
  }

  async bank(attemptId, amount, durable) {
    const earned = Math.floor(Number(amount)) || 0;
    if (!attemptId || earned <= 0) return;
    if (this._carryJob) await this._carryJob;
    // Only a clear played inside a hub session pays (owner decision, 2026-12-01). A standalone
    // tab keeps its local Tickets and queues nothing, so a later hub visit cannot bank it.
    // A session whose hub is unreachable right now still queues: that clear was in a session.
    await this.init();
    if (!this.inSession) return;
    const attempt = readStore().attempts[attemptId];
    if (!durable || !attempt) {
      console.warn('[hub] earn not sent; attempt id was not saved');
      return;
    }
    // Settled once the row was terminally dropped or its remainder moved to the carry.
    if (attempt.settled) return;
    const existing = readStore().earns[attemptId];
    if (existing?.dropped) {
      // Refused for good. What was never sent is parked before settling, or the tickets are lost.
      await this._addCarry(Math.max(0, earned - paidTickets(existing.credited)), attemptId);
      return;
    }
    if (existing?.halted) {
      await this._parkOnce(attemptId, earned);
      return;
    }
    if (existing && !existing.dropped) {
      let accepted = existing.acked ? existing.amount : 0;
      if (!existing.acked) {
        const sent = await this._bankAmount(attemptId, existing.amount);
        if (sent.halted || readStore().earns[attemptId]?.halted) {
          await this._parkOnce(attemptId, earned);
          return;
        }
        accepted = sent.accepted ?? 0;
      }
      const rest = earned - accepted;
      if (rest > 0) await this._addCarry(rest, attemptId);
      else if (readStore().earns[attemptId]?.dropped) await this._settleAttempt(attemptId);
      return;
    }
    const sent = await this._bankAmount(attemptId, earned);
    if (sent.halted || readStore().earns[attemptId]?.halted) {
      await this._parkOnce(attemptId, earned);
      return;
    }
    // Allowance 0 writes no earn row. The whole haul still has to reach the carry.
    const accepted = sent.accepted || 0;
    const rest = earned - accepted;
    if (rest > 0) await this._addCarry(rest, attemptId);
    else if (readStore().earns[attemptId]?.dropped) await this._settleAttempt(attemptId);
  }

  _settleAttempt(id) {
    return writeMerged((s) => {
      if (s.attempts[id]) s.attempts[id].settled = true;
      return s;
    });
  }

  // Carry from an earlier clear banks before this attempt's own tickets.
  // Its body is only the carry, under the carry's own key. A carry can be up to
  // CARRY_MAX, so the send is split into level_end chunks of LEVEL_END_MAX_AMOUNT.
  async bankCarry() {
    // A carry is an in-session remainder. A standalone tab never sends or re-keys it.
    if (!this._flushing) await this.init();
    if (!this.inSession) return;
    await this._expireCarry();
    let carry = readStore().carry;
    if (!carry || !(carry.amount > 0)) return;
    const prior = readStore().earns[carry.key];
    if (prior?.dropped) {
      // That key can never be earned again. What it has not used up stays, under a new key.
      await this._replaceCarry(carry.key, carry.day);
      carry = readStore().carry;
      if (!carry || !(carry.amount > 0)) return;
    }
    const fromKey = carry.key;
    const day = carry.day;
    const { accepted, code } = await this._bankAmount(fromKey, carry.amount);
    // A cap is full. The carry stays as it is, under its key: some of it may have been sent before, with
    // an answer that got lost or a row the SDK still holds. A new key here paid the same Tickets twice.
    if (isCap(code)) return;
    if (readStore().earns[fromKey]?.dropped) {
      console.warn('[hub] carry dropped', code, fromKey);
      await this._clearCarry(fromKey);
      return;
    }
    if (accepted <= 0) return;
    await this._replaceCarry(fromKey, day);
    // Without a server day, leave the row. Deleting it here is indistinguishable
    // from the device clock expiring a carry the server day still allows.
    // Clear only once the earn is acked. A queued chunk sequence can still halt
    // on a later chunk; the carry has to remain so that unpaid tail is not lost.
    if (this.serverDay && readStore().earns[fromKey]?.acked) await this._clearCarry(fromKey);
  }

  // nobu.boss_defeated {boss} for one attempt (one level, so one boss). The hub matches the boss:
  // bird -> pet_mecha_sproto, cat -> pet_conehead_sproto, cone -> cones_tip.
  async reportBoss(attemptId, boss, durable) {
    if (!durable || !attemptId || !readStore().attempts[attemptId]) {
      console.warn('[hub] relic not sent; attempt id was not saved');
      return;
    }
    const rec = await this._commitRelic(attemptId, boss);
    if (!rec) {
      console.warn('[hub] relic not sent; key was not saved');
      return;
    }
    if (rec.acked || rec.dropped) return;
    await this.init();
    if (this.reach !== 'ready' || !this.inSession) return;
    await this._sendRelic(attemptId);
  }

  /**
   * Queue a trial time (integer ms) for the hub board, then try to send it. No-op without
   * a hub session: standalone scores stay in the local save only. Callers skip god mode.
   */
  submitScore(ms, level, meta = {}) {
    const pid = this.playerId();
    const variant = trialVariant(level), layout = trialLayout(level);
    if (!pid || !Number.isInteger(ms) || !canUploadTrial(variant)) return Promise.resolve(false);
    const queued = enqueueScore(pid, variant, ms, { ...meta, level: layout === 1 ? Number(level) : variant,
      ...(layout > 1 ? { layout } : {}), build: BUILD_ID, v: layout });
    if (queued) this._scoreDirty = true;
    return this.flushScores().then(() => queued, () => queued);
  }

  /** Fastest time this player has queued or posted for `level`, or null. */
  knownTrialBest(level) {
    const pid = this.playerId();
    return pid ? knownBest(pid, trialVariant(level)) : null;
  }

  /** Send queued trial scores. Safe to call any time; one run at a time. */
  flushScores() {
    if (this._scoreJob) return this._scoreJob;
    this._scoreJob = (async () => {
      // While init is pending this returns; init flushes the queue itself when it finishes.
      const pid = this.playerId();
      if (this.reach !== 'ready' || !pid || typeof this._sdk?.submitScore !== 'function') return;
      let res;
      do {
        // A row queued while a send is in flight is picked up by the next pass.
        this._scoreDirty = false;
        res = await flushScoreQueue(this._sdk, pid);
      } while (this._scoreDirty && res.kept === 0);
      if (res.kept > 0) {
        this._scoreFailures += 1;
        this._scheduleScoreRetry();
      } else {
        this._scoreFailures = 0;
        this.cancelScoreRetry();
      }
    })().finally(() => { this._scoreJob = null; });
    return this._scoreJob;
  }

  _scheduleScoreRetry() {
    if (this._scoreTimer) return;
    this._scoreTimer = setTimeout(() => {
      this._scoreTimer = null;
      this.flushScores().catch(() => {});
    }, retryDelay(this._scoreFailures));
    this._scoreTimer?.unref?.();
  }

  cancelScoreRetry() {
    if (this._scoreTimer) clearTimeout(this._scoreTimer);
    this._scoreTimer = null;
  }

  /**
   * World record for one trial level, as { value (ms), name, me: { rank, value } | null } or null.
   * Cached for a minute.
   * Null when standalone, offline, or when the vendored SDK has no getLeaderboard.
   */
  trialTop(level) { return this._trialTopVariant(trialVariant(level)); }
  trialTopClassic(level) { return this._trialTopVariant(trialVariant(level, 1)); }

  async _trialTopVariant(key) {
    const hit = this._topCache.get(key);
    if (hit && Date.now() - hit.at < TOP_CACHE_MS) return hit.top;
    if (this.reach !== 'ready' || !this.inSession || typeof this._sdk?.getLeaderboard !== 'function') return null;
    let top = null;
    try {
      const board = await this._sdk.getLeaderboard(TRIAL_BOARD, { variant: key, limit: 1 });
      const row = Array.isArray(board?.rows) ? board.rows[0] : null;
      const me = board?.me && Number.isFinite(board.me.rank) && Number.isFinite(board.me.value) ? { rank: board.me.rank, value: board.me.value } : null;
      if (row && Number.isFinite(row.value)) top = { value: row.value, name: typeof row.name === 'string' ? row.name : '', me };
    } catch (err) {
      const info = errorInfo(err);
      console.warn('[hub] board read failed', info.code, info.message);
    }
    this._topCache.set(key, { at: Date.now(), top });
    return top;
  }

  async exchange(tickets) {
    const existing = pendingExchange();
    if (existing) {
      this.status = 'Exchange pending';
      await this.init();
      await this._sendExchange(existing);
      return this.view();
    }
    if (this.reach === 'pending') await this.init();
    if (this.reach !== 'ready' || !this.inSession) {
      this.status = this.reach === 'pending'
        ? 'Connecting to the hub…'
        : 'Open this game from the hub to exchange.';
      return this.view();
    }
    if (this.sessionOver()) return this.view(); // the hub would refuse it: do not even write it down
    const whole = Math.floor(Number(tickets));
    if (!(whole > 0)) return this.view();
    const slot = { id: uuidv7(), tickets: whole, acked: false, dropped: false };
    const wrote = await writeMerged((s) => {
      const cur = s.exchange;
      if (cur && cur.id && !cur.acked && !cur.dropped) return s;
      s.exchange = slot;
      return s;
    });
    const disk = readStore().exchange;
    if (!wrote || !disk || disk.id !== slot.id || disk.tickets !== whole || disk.acked || disk.dropped) {
      if (disk && !disk.acked && !disk.dropped) {
        this.status = 'Exchange pending';
        await this._sendExchange(disk);
      } else {
        console.warn('[hub] exchange not sent; the key was not saved');
      }
      return this.view();
    }
    await this._sendExchange(disk, { first: true });
    return this.view();
  }

  resendExchange() {
    const slot = pendingExchange();
    if (!slot) return Promise.resolve(this.view());
    this.status = 'Exchange pending';
    return this.init().then(() => this._sendExchange(slot)).then(() => this.view());
  }

  // The SDK closes the session; the page change is always made here, once. The SDK's own one would load
  // the hub twice, and it makes none without a session (standalone, hub unreachable at the start).
  exit(reason = 'exit_to_hub') {
    try { this.sdk.exit(reason); } catch (err) {
      console.warn('[hub] exit failed', errorInfo(err).message);
    }
    const target = hubExitUrl();
    try {
      const abs = new URL(target, window.location.href);
      if (window.location.href !== abs.href) window.location.assign(abs.href);
    } catch {
      window.location.assign(target);
    }
  }

  /** Leaves for the hub's sign-in page, which brings the player back to this address. False when that failed. */
  signIn() {
    this._signingIn = true;
    try {
      this.sdk.signIn(GAME_ID);
      return true;
    } catch (err) {
      console.warn('[hub] sign-in failed', errorInfo(err).message);
      return false;
    } finally {
      this._signingIn = false;
    }
  }

  async flush() {
    this._flushing = true;
    try {
      await this.bankCarry();
    } finally {
      this._flushing = false;
    }
    await this._applyQueuedCarry();
    const store = readStore();
    for (const [id, rec] of Object.entries(store.earns)) {
      if (rec.dropped || !(rec.amount > 0)) continue;
      // A halted non-carry row stays in this loop. _parkOnce is safe to repeat:
      // `parked` is the part already handed to the carry or its queue.
      if (rec.halted) {
        if (!isCarryEarn(id)) await this._parkOnce(id, rec.amount);
        if (!waitsForRoom(rec)) continue;
      }
      if (rec.acked) continue;
      const sent = await this._sendEarn(id);
      const row = readStore().earns[id] || rec;
      if (row.halted) {
        if (!isCarryEarn(id)) await this._parkOnce(id, row.amount);
        continue;
      }
      const accepted = sent.accepted ?? 0;
      // A carry earn is already the carry. Do not add its unsent amount on again.
      if (accepted < rec.amount && !isCarryEarn(id)) await this._addCarry(rec.amount - accepted, id);
    }
    for (const [id, rec] of Object.entries(store.relics)) {
      if (!rec.acked && !rec.dropped && rec.key) await this._sendRelic(id);
    }
    const ex = pendingExchange();
    if (ex) await this._sendExchange(ex);
    await this._applyQueuedCarry();
    await this._clearAckedCarry();
  }

  _knownAllowance() {
    const caps = [this.sessionCapLeft, this.dailyCapLeft, this.rejectionRemaining].filter((n) => n != null);
    if (caps.length) return Math.min(...caps);
    if (this.sessionAllowance != null && this.sessionAllowance !== '') {
      const n = Number(this.sessionAllowance);
      if (Number.isFinite(n)) return Math.max(0, Math.floor(n));
    }
    return null;
  }

  _spendAllowance(amount) {
    const n = Math.floor(Number(amount));
    if (!(n > 0)) return;
    if (this.sessionCapLeft != null) this.sessionCapLeft = Math.max(0, this.sessionCapLeft - n);
    if (this.dailyCapLeft != null) this.dailyCapLeft = Math.max(0, this.dailyCapLeft - n);
    if (this.rejectionRemaining != null) this.rejectionRemaining = Math.max(0, this.rejectionRemaining - n);
  }

  async _bankAmount(key, earned) {
    if (!this._flushing) await this.init();
    if (this.reach === 'ready' && this.inSession) {
      await this._syncTicketAccount(undefined, { applyBalance: false });
    }
    const allowance = this._knownAllowance();
    // A row that exists may have been sent, so it is sent again whatever the cap says: the hub looks the
    // key up first, and an earn whose answer got lost is answered now.
    const open = readStore().earns[key];
    if (!open && allowance === 0) return { accepted: 0, code: 'session_ticket_cap' };
    // The per-call ceiling is applied in _sendEarn. Carries up to CARRY_MAX and
    // any planned earn above LEVEL_END_MAX_AMOUNT go out as chunks of that size.
    const planned = open ? open.amount : Math.min(earned, allowance ?? earned);
    if (!(planned > 0)) return { accepted: 0 };
    const committed = await this._commitEarn(key, planned);
    if (!committed) return { accepted: 0, code: 'persist' };
    if (committed.dropped) return { accepted: 0, code: 'dropped' };
    if (committed.halted) return { accepted: keptUnderKey(committed), halted: true };
    if (committed.acked) return { accepted: committed.amount };
    if (this.reach !== 'ready' || !this.inSession) return { accepted: committed.amount, queued: true };
    const sent = await this._sendEarn(key);
    if (sent.halted) return { accepted: sent.accepted ?? 0, halted: true, code: sent.code };
    if (sent.ok || sent.queued) return { accepted: sent.accepted ?? committed.amount, queued: !!sent.queued, code: sent.code };
    return { accepted: sent.accepted ?? 0, code: sent.code };
  }

  _carryStamp() {
    if (this.serverDay) return this.serverDay;
    // serverTime is absent. This label is stored once and is not compared to the device clock.
    return new Date(Date.now()).toISOString().slice(0, 10);
  }

  // `earned` is the haul. The amount queued is decided inside the write from
  // the fresh earn, so two tabs cannot each add the same tail.
  async _parkOnce(id, earned) {
    const whole = Math.floor(Number(earned)) || 0;
    if (!id || !(whole > 0)) return;
    await this._addCarry(0, id, whole);
  }

  // `parkEarned`, when set, is that haul. The producer queues only
  // owed - parked from its own copy of the earn, and records parked there.
  async _addCarry(amount, settleAttemptId, parkEarned) {
    const explicit = Math.floor(Number(amount)) || 0;
    const parking = parkEarned != null && !!settleAttemptId;
    if (!parking && !(explicit > 0) && !pendingTotal(readStore())) return false;
    await this._refreshServerDay();
    let discarded = 0;
    let parked = false;
    let queued = false;
    const today = this.serverDay;
    const wrote = await writeMerged((s) => {
      if (!Array.isArray(s.carryQueue)) s.carryQueue = [];
      pruneCarryDays(s, today);
      let add = explicit;
      if (parking) {
        const row = s.earns[settleAttemptId];
        if (!row || row.dropped) return s;
        const owed = Math.max(0, Math.floor(Number(parkEarned)) - keptUnderKey(row));
        const delta = owed - paidTickets(row.parked);
        if (delta > 0) {
          add = delta;
          row.parked = owed;
        } else {
          add = 0;
        }
      }
      const previous = s.carry;
      const cur = previous && previous.amount > 0 && (today == null || previous.day === today) ? previous : null;
      if (previous && !cur && previous.key) s.carryClearedKey = previous.key;
      const earn = cur ? s.earns[cur.key] : null;
      const inFlight = earn && !earn.acked && !earn.dropped && !earn.halted;
      if (inFlight) {
        if (!(add > 0)) return s;
        enqueueCarry(s, settleAttemptId, add, today);
        if (settleAttemptId && s.attempts[settleAttemptId]) s.attempts[settleAttemptId].settled = true;
        queued = true;
        return s;
      }
      if (add > 0) enqueueCarry(s, settleAttemptId, add, today);
      const total = pendingTotal(s);
      markQueueApplied(s);
      if (settleAttemptId && s.attempts[settleAttemptId] && add > 0) s.attempts[settleAttemptId].settled = true;
      const settled = earn && (earn.acked || earn.dropped);
      const base = cur && !settled ? cur.amount : 0;
      const accepted = Math.min(Math.max(0, CARRY_MAX - base), total);
      discarded = total - accepted;
      if (!(accepted > 0)) return s;
      const key = cur && !settled ? cur.key : uuidv7();
      // An acked carry is already paid. Replacing it has to clear that key,
      // or the merge keeps the old amount and the queued tail is marked applied
      // without ever landing on the carry.
      if (cur && settled) s.carryClearedKey = cur.key;
      s.carry = { key, amount: base + accepted, day: cur?.day || today || this._carryStamp() };
      // Settle only in the same write as the carry, so a failed persist can be retried.
      parked = true;
      return s;
    });
    if (discarded > 0) console.warn('[hub] discarded tickets above carry cap', discarded);
    if (!wrote) return false;
    if (queued) return true;
    if (!parked) return false;
    const stored = readStore();
    return !!(stored.carry && stored.carry.amount > 0);
  }

  // Move a queued tail onto the carry once that carry is no longer in flight.
  _applyQueuedCarry() {
    if (!pendingTotal(readStore())) return false;
    return this._addCarry(0);
  }

  async _expireCarry() {
    await this._refreshServerDay();
    const today = this.serverDay;
    if (!today) return;
    await writeMerged((s) => {
      pruneCarryDays(s, today);
      if (s.carry && s.carry.day && s.carry.day !== today) {
        s.carryClearedKey = s.carry.key;
        s.carry = null;
      }
      // Refused Tickets wait as long as a carry does, no longer.
      for (const row of Object.values(s.earns)) {
        if (waitsForRoom(row) && row.day && row.day !== today) { row.dropped = true; row.acked = true; }
      }
      return s;
    });
  }

  async _clearCarry(key) {
    await writeMerged((s) => {
      if (!s.carry || !key || s.carry.key === key) {
        s.carry = null;
        s.carryClearedKey = key || s.carryClearedKey;
      }
      return s;
    });
  }

  // Re-key `fromKey` only. The unpaid amount is read inside the write, so a
  // halted carry that grew under this key is not replaced with a stale remainder.
  _replaceCarry(fromKey, day) {
    return writeMerged((s) => {
      if (!fromKey || s.carry?.key !== fromKey) return s;
      const row = s.earns[fromKey];
      let paid = row?.dropped ? paidTickets(row.credited) : keptUnderKey(row);
      // An open earn is still going to send its whole body. A halted or dropped
      // earn will not, so only the part it keeps counts.
      if (row && !row.dropped && !row.halted) paid = Math.max(paid, paidTickets(row.amount));
      const next = Math.min(CARRY_MAX, s.carry.amount - paid);
      if (!(next > 0)) return s;
      s.carryClearedKey = fromKey;
      s.carry = { key: uuidv7(), amount: next, day: s.carry.day || day };
      return s;
    });
  }

  async _commitEarn(id, amount) {
    const wrote = await writeMerged((s) => {
      const existing = s.earns[id];
      if (existing && Number.isFinite(existing.amount)) return s;
      s.earns[id] = {
        amount,
        acked: false,
        dropped: false,
        covers: existing?.covers || [],
        chunkSize: Math.floor(LEVEL_END_MAX_AMOUNT),
      };
      return s;
    });
    if (!wrote) return null;
    const rec = readStore().earns[id];
    if (!rec || !Number.isFinite(rec.amount)) return null;
    return rec;
  }

  async _commitRelic(attemptId, boss) {
    const wrote = await writeMerged((s) => {
      const existing = s.relics[attemptId];
      if (existing?.key) return s;
      s.relics[attemptId] = { key: uuidv7(), boss, acked: false, dropped: false };
      return s;
    });
    if (!wrote) return null;
    const rec = readStore().relics[attemptId];
    if (!rec?.key) return null;
    return rec;
  }

  _markEarn(id, patch) {
    return writeMerged((s) => {
      const cur = s.earns[id];
      if (!cur || cur.dropped) return s;
      if (patch.credited != null) {
        const next = paidTickets(patch.credited);
        if (next > 0) cur.credited = Math.max(paidTickets(cur.credited), Math.min(cur.amount, next));
      }
      if (patch.parked != null) {
        const next = paidTickets(patch.parked);
        if (next > 0) cur.parked = Math.max(paidTickets(cur.parked), next);
      }
      if (patch.refused != null) {
        cur.refused = Math.min(cur.amount, Math.max(paidTickets(cur.refused), paidTickets(patch.refused)));
        if (!cur.day) cur.day = this._carryStamp();
      }
      if (patch.halted) cur.halted = true;
      if (patch.acked && !cur.halted) cur.acked = true;
      return s;
    });
  }

  // Carry was fully acked after a queued send. Drop it so the next bankCarry
  // does not treat the paid amount as still waiting.
  async _clearAckedCarry() {
    if (!this.serverDay) return;
    const carry = readStore().carry;
    if (!carry?.key) return;
    const earn = readStore().earns[carry.key];
    if (earn?.acked && !earn.dropped && !earn.halted) await this._clearCarry(carry.key);
  }

  async _noteCap(err, info) {
    const live = this.reach === 'ready' && this.inSession;
    const account = await readTicketAccount(live ? this._sdk : null, err, { query: live });
    this._noteServerDay(err);
    if (account.sessionCapLeft != null) this.sessionCapLeft = account.sessionCapLeft;
    if (account.dailyCapLeft != null) this.dailyCapLeft = account.dailyCapLeft;
    const ticketCap = info.code === 'session_ticket_cap' || info.code === 'daily_ticket_cap';
    if (ticketCap) {
      const allowance = account.allowance == null ? 0 : account.allowance;
      if (info.code === 'session_ticket_cap' && this.sessionCapLeft == null) this.sessionCapLeft = allowance;
      if (info.code === 'daily_ticket_cap' && this.dailyCapLeft == null) this.dailyCapLeft = allowance;
      this.rejectionRemaining = allowance;
    }
  }

  async _sendEarn(id) {
    const rec = readStore().earns[id];
    if (!rec || !(rec.amount > 0)) return { ok: false, accepted: 0 };
    if (rec.acked && !rec.dropped) return { ok: true, accepted: rec.amount };
    const waits = waitsForRoom(rec);
    if (rec.halted && !waits) return { ok: false, accepted: keptUnderKey(rec), halted: true };
    if (rec.dropped || this.reach !== 'ready' || !this.inSession) return { queued: !rec.dropped, accepted: rec.dropped ? 0 : rec.amount };
    let credited = Math.min(rec.amount, paidTickets(rec.credited));
    const allowance = this._knownAllowance();
    if (waits && allowance != null && allowance < rec.refused - credited) {
      return { ok: false, accepted: keptUnderKey(rec), halted: !!rec.halted, code: 'session_ticket_cap' };
    }
    const chunks = earnChunks(rec.amount, rec.chunkSize);
    // Each chunk's earnTickets result updates the wallet and caps; tickets.balance is read once,
    // after the last chunk this call sent (it was one RPC per chunk: 20 for a 200-Ticket clear).
    let lastPaid = null, res = null;
    // A carry banked at level start (startCarry) settles while the level is played: its balance
    // does not hold this level's unbanked pickups, so it must not replace the wallet mid-level.
    // The level's own bank (or the next init) applies the balance.
    const applyBalance = this._flushing || !isCarryEarn(id);
    try {
      res = await this._sendEarnChunks(id, rec, chunks, credited, (result) => { lastPaid = result; }, applyBalance);
      return res;
    } finally {
      // After a cap refusal _noteCap holds the newer caps: the last paid result would undo them.
      const capped = isCap(res?.code);
      if (lastPaid && !capped) await this._syncTicketAccount(lastPaid, { applyBalance });
    }
  }

  async _sendEarnChunks(id, rec, chunks, credited, paid, applyBalance = true) {
    // The Tickets behind a halted row's refused chunk have moved to the carry.
    const last = rec.halted ? paidTickets(rec.refused) : rec.amount;
    for (const chunk of chunks) {
      const end = chunk.offset + chunk.amount;
      if (credited >= end) continue;
      if (chunk.offset >= last) break;
      const key = chunkKey(id, chunk.index, chunks.length);
      try {
        const result = await this.sdk.earnTickets(chunk.amount, EARN_REASON, key);
        // SDK 0.12.0 answers { ok: false, reason: 'no_session' } when it has no live session and
        // sends nothing; the row stays queued. A server answer has no `ok`.
        if (!result || result.ok === false || typeof result.balance !== 'number' || !hasSession()) {
          return { queued: true, accepted: rec.amount };
        }
        // Boundary, not +=, so an idempotent replay of this same chunk cannot
        // count the tickets twice. A retry that lost `credited` resends `key`.
        credited = end;
        await this._markEarn(id, { credited });
        paid(result);
        const account = await this._syncTicketAccount(result, { query: false, applyBalance });
        // Caps the earn result carries are already net of this chunk.
        const capsInPayload = account.sessionCapLeft != null || account.dailyCapLeft != null;
        if (!account.capsFromHook && !capsInPayload) this._spendAllowance(chunk.amount);
      } catch (err) {
        const info = errorInfo(err);
        if (isCap(info.code)) {
          await this._noteCap(err, info);
          // Stop here, with this chunk under its key. A carry stays whole and goes on from this chunk;
          // a level clear hands what it has not sent yet to the carry, which has a limit and a day.
          const halted = !isCarryEarn(id);
          await this._markEarn(id, { credited, refused: end, halted });
          return { ok: false, accepted: end, halted, code: info.code };
        }
        if (isTerminal(info.code)) {
          // This key is used up. `idempotency_mismatch` says it was paid, with another amount, and the
          // other codes refuse the same Tickets under any key. Only an amount that is too large may try
          // again in smaller parts.
          const used = info.code === 'amount_over_rule' ? credited : end;
          if (credited > 0) {
            // Later chunks are not sent. The caller carries them.
            await this._markEarn(id, { credited: used, halted: true });
            return { ok: false, accepted: used, halted: true, code: info.code };
          }
          await this._failWrite(err, id, used);
          return { ok: false, accepted: used, code: info.code };
        }
        console.warn('[hub] write not acked', info.code, key, info.message);
        return { queued: true, accepted: rec.amount, code: info.code };
      }
    }
    if (rec.halted) return { ok: false, accepted: last, halted: true };
    await this._markEarn(id, { credited: rec.amount, acked: true });
    return { ok: true, accepted: rec.amount };
  }

  async _sendRelic(attemptId) {
    const rec = readStore().relics[attemptId];
    if (!rec || rec.acked || rec.dropped || !rec.key) return;
    if (this.reach !== 'ready' || !this.inSession) return;
    try {
      await this.sdk.reportEvent(HubEvent.NobuBossDefeated, { boss: rec.boss || 'cone' }, rec.key);
      if (!hasSession()) return;
      await writeMerged((s) => {
        const cur = s.relics[attemptId];
        if (!cur || cur.dropped || cur.key !== rec.key) return s;
        cur.acked = true;
        return s;
      });
    } catch (err) {
      await this._failWrite(err, rec.key);
    }
  }

  /**
   * Sends the exchange that is stored. The Verse are bought only while the player is there to see it, so
   * the slot stays only when an answer is missing: then the hub may have done it, and the same key asks.
   * `first`: this key has not been sent before.
   */
  async _sendExchange(slot, { first = false } = {}) {
    const current = readStore().exchange;
    if (!current || current.id !== slot.id || current.acked || current.dropped) return;
    if (this.reach !== 'ready' || !this.inSession) return;
    try {
      const result = await this.sdk.exchange(current.tickets, current.id);
      this._noteVerseCap(result);
      const norm = normalizeExchange(result, current.tickets);
      if (norm.receiptId === 'noop' && first) await this._forgetExchange(current.id); // no session: nothing was sent
      if (!norm.receiptId || norm.receiptId === 'noop') return;
      if (!hasSession()) return;
      await this._applyReceipt(current.id, norm);
      await this._syncTicketAccount(result);
    } catch (err) {
      // SDK 0.12.0 keeps the server's error fields in `details` (a Verse cap refusal names verseCapLeft).
      if (err?.details) this._noteVerseCap(err.details);
      // 0.17.0 says whether it still holds the exchange. Then it may send it again, whatever this refusal was:
      // the key stays, and no other amount goes out. If not, the session was over and nothing is left to answer.
      if (err?.details?.queued === true) return;
      if (err?.details?.queued === false) return this._forgetExchange(current.id);
      if (EXCHANGE_REFUSED.has(err?.code)) return this._forgetExchange(current.id, 'Exchange failed.');
      const dropped = await this._failWrite(err, current.id);
      if (dropped && pendingExchange()?.id !== current.id) {
        const info = errorInfo(err);
        this._exchangeWent(info.code.endsWith('_cap') ? 'Daily Verse cap reached.' : 'Exchange failed.');
      }
    }
  }

  async _forgetExchange(id, status = NOT_EXCHANGED) {
    await this._dropKey(id);
    if (pendingExchange()?.id !== id) this._exchangeWent(status);
  }

  async _applyReceipt(slotId, norm) {
    let first = false;
    const wrote = await writeMerged((s) => {
      if (!s.receipts.includes(norm.receiptId)) {
        s.receipts.push(norm.receiptId);
        first = true;
      }
      if (s.exchange && s.exchange.id === slotId && !s.exchange.dropped) s.exchange.acked = true;
      return s;
    });
    if (!wrote) return;
    if (first) {
      if (norm.wallet != null) {
        save.setTickets(norm.wallet);
        this.serverBalance = norm.wallet;
      } else if (norm.debited != null) {
        const debited = Math.max(0, Math.floor(Number(norm.debited) || 0));
        save.data.tickets = Math.max(0, save.data.tickets - debited);
        if (this.serverBalance != null) this.serverBalance = Math.max(0, this.serverBalance - debited);
      }
      // A spend: the hundreds above the new wallet can pay a 1UP again (src/game/session.js).
      save.data.lifeLine = Math.min(Math.floor(Number(save.data.lifeLine) || 0), Math.floor(save.data.tickets / 100));
      save.write();
      this._notifyBalance();
    }
    this._exchangeWent(Number.isFinite(norm.verseCredited) ? `Verse +${norm.verseCredited}` : 'Exchanged');
  }

  _noteVerseCap(result) {
    const norm = normalizeExchange(result, 0);
    if (norm.verseCapLeft != null) this.verseCapLeft = norm.verseCapLeft;
  }

  // `used`: how many of an earn's Tickets this key has used up. They never get another key.
  async _failWrite(err, key, used = 0) {
    const info = errorInfo(err);
    if (!isTerminal(info.code)) {
      console.warn('[hub] write not acked', info.code, key, info.message);
      return false;
    }
    console.warn('[hub] acking and dropping write', info.code, key, info.message);
    await this._dropKey(key, used);
    return true;
  }

  _dropKey(key, used = 0) {
    return writeMerged((s) => {
      const row = s.earns[key];
      if (row) {
        s.earns[key] = { ...row, dropped: true, acked: true };
        if (used > 0) s.earns[key].credited = Math.max(paidTickets(row.credited), used);
      }
      for (const rec of Object.values(s.relics)) {
        if (rec && rec.key === key) { rec.dropped = true; rec.acked = true; }
      }
      if (s.exchange && s.exchange.id === key) s.exchange = { ...s.exchange, dropped: true, acked: true };
      return s;
    });
  }
}

export const hub = new HubBridge();
