// Racing the ghosts of other players in a time trial: friends, and the best of the board. The hub keeps one
// ghost for each player and trial (feature `ghosts.v1`). Here is who can be raced, whom the player chose, and
// the sending of his own ghost. A ghost is only a picture (src/game/ghost.js): none of this reaches a run.
//
// A run never waits for this. The chosen rival's run goes into `rivals` once it is here and can be read; until
// then the trial shows the own best run. The choice is for this visit only: when the session ends, or when
// another player is signed in, it is gone, and so are the lists.
//
// The SDK has rpc() and supports() from 0.17.0 on. Both are looked for first: without them, or on a hub without the
// feature, nothing is offered and nothing is sent.
import { courseNumber } from '../config/trialLayouts.js';
import { trialMsInBounds } from '../config/trials.js';
import { device } from '../core/device.js';
import { rivals } from '../game/ghost.js';
import { GHOST_VERSION, decodeGhost, encodeGhost } from '../game/ghostStore.js';
import { hub } from './hubBridge.js';
import { postedBest } from './scoreQueue.js';

/** Trials without rivals: level 2 scatters solid stones anew on every visit, so no two runs have the same course. */
const NO_RIVALS = new Set(['2v2']);
/** Calls in so many ms, each a little under what the hub allows (30 a minute, and one ghost in 5 s). */
const LIMITS = { 'ghosts.list': [30, 61_000], 'ghosts.get': [30, 61_000], 'ghosts.put': [1, 5500] };
const FRIENDS_MAX = 20, BEST_MAX = 5;
/** A list this young (ms) is not asked for again when the page opens. */
const FRESH_MS = 10_000;
export const NAME_MAX = 24;
const ID = /^[\w-]{1,64}$/;

/**
 * Another player's name: one line, without signs that are unseen or turn the writing around, not over NAME_MAX.
 * It is still his text, so a page escapes it.
 */
export function cleanName(value) {
  const text = (typeof value === 'string' ? value : '').slice(0, 200).normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S}]|[\u115F\u1160\u2800\u3164\uFFA0]/gu, ' ')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/ +/g, ' ').trim();
  const signs = [...text];
  return (signs.length > NAME_MAX ? `${signs.slice(0, NAME_MAX - 1).join('').trimEnd()}…` : text) || 'Player';
}

function readRow(value, variant) {
  const { userId, name, time } = value ?? {};
  return typeof userId === 'string' && ID.test(userId) && trialMsInBounds(variant, time) ? { userId, name: cleanName(name), time } : null;
}

function readRows(value, variant, most) {
  if (!Array.isArray(value)) throw new Error('not a list');
  return value.map((row) => readRow(row, variant)).filter(Boolean).slice(0, most);
}

/** The answer to `ghosts.list`, from a hub nobody has checked. A row that makes no sense is left out. */
function readList(value, variant) {
  return { mine: readRow(value?.mine, variant), friends: readRows(value?.friends, variant, FRIENDS_MAX), best: readRows(value?.best, variant, BEST_MAX) };
}

export class GhostRaces {
  constructor(bridge) {
    this.hub = bridge;
    this.listeners = new Set();
    this._calls = {};
    this._visit = null; // the init answer all of this belongs to; null without a live session
    this._clear();
  }

  _clear() {
    /** Trial variant -> { state: 'idle' | 'loading' | 'ready' | 'failed', rows, at }. The last rows stay when later ones do not come. */
    this.lists = new Map();
    /** Trial variant -> { userId, name, time, state: 'loading' | 'ready' | 'failed' | 'unreadable' }: only 'ready' is raced. */
    this.picks = new Map();
    rivals.clear();
  }

  /** `fn()` runs when a list, the choice or the visit has changed. Returns an unsubscribe. */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _tell() {
    for (const fn of [...this.listeners]) {
      try { fn(); } catch (err) { console.warn('[ghosts] listener failed', err); }
    }
  }

  /** Forgets everything about the player before when the visit is over or another one. */
  follow() {
    const { hub } = this, sdk = hub._sdk;
    const live = hub.reach === 'ready' && hub.inSession && sdk?.sessionState?.()?.status !== 'ended';
    const visit = live ? hub.profile : null;
    if (visit === this._visit) return;
    this._visit = visit;
    this._clear();
    this._unwatch?.();
    // The session can end on an open page.
    this._unwatch = visit ? sdk?.onSessionState?.(() => { this.follow(); this._tell(); }) : null;
  }

  /** A live visit to a hub that keeps ghosts. */
  _live() {
    this.follow();
    const sdk = this.hub._sdk;
    return !!this._visit && typeof sdk?.rpc === 'function' && sdk.supports?.('ghosts.v1') === true;
  }

  /** The same, and a trial that has them. */
  _open(variant) { return !NO_RIVALS.has(variant) && courseNumber(variant) !== null && this._live(); }

  /** Whether this hub takes the ghosts of this player. A guest can only race those of others. */
  get takes() { return this._live() && this._visit.account?.guest === false; }

  /** Whether a rival can be chosen for this trial. */
  offered(variant) { return this._open(variant); }

  /** The chosen rival, or null for the own best run. */
  pick(variant) {
    this.follow();
    return this.picks.get(variant) ?? null;
  }

  list(variant) {
    this.follow();
    if (!this.lists.has(variant)) this.lists.set(variant, { state: 'idle', rows: null, at: 0 });
    return this.lists.get(variant);
  }

  /** Whom to race: friends first, then the best ones, each once and the fastest first. Null before a list has come. */
  choices(variant) {
    const { rows } = this.list(variant);
    if (!rows) return null;
    const best = new Set(rows.best.map((row) => row.userId)), seen = new Set([rows.mine?.userId, this.hub.playerId()]);
    const once = (row) => !seen.has(row.userId) && !!seen.add(row.userId);
    return [...rows.friends.filter(once).map((row) => ({ ...row, friend: true, best: best.has(row.userId) })),
      ...rows.best.filter(once).map((row) => ({ ...row, friend: false, best: true }))];
  }

  async _call(id, variant, body) {
    const [most, every] = LIMITS[id], now = performance.now();
    const calls = this._calls[id] = (this._calls[id] ?? []).filter((at) => now - at < every);
    if (calls.length >= most) throw new Error('too many calls');
    calls.push(now);
    return this.hub._sdk.rpc(id, { track: variant, course: courseNumber(variant), ...body });
  }

  /** Asks for the list. The last one stays in use meanwhile, and if this fails. A chosen rival who is not in the new one
   *  is asked for once more before it is shown: he may only have fallen out of the best, or the hub hides him now. */
  async load(variant) {
    if (!this._open(variant)) return;
    const list = this.list(variant);
    if (list.state === 'loading' || (list.state === 'ready' && performance.now() - list.at < FRESH_MS)) return;
    list.state = 'loading';
    this._tell();
    try {
      list.rows = readList(await this._call('ghosts.list', variant, { format: GHOST_VERSION }), variant);
      list.at = performance.now();
      list.state = 'ready';
    } catch (err) {
      console.info('[ghosts] the list did not load', err?.code ?? err);
      list.state = 'failed';
    }
    this.follow();
    if (this.lists.get(variant) !== list) return;
    const pick = this.picks.get(variant), { rows } = list;
    const missing = list.state === 'ready' && pick && ![...rows.friends, ...rows.best].some((row) => row.userId === pick.userId);
    if (missing && pick.state !== 'loading') await this._fetch(variant, pick);
    else this._tell();
  }

  /** Takes `row` of the list as the rival, or null for the own best run. He is raced once his run is here. */
  async choose(variant, row) {
    if (!this._open(variant)) return;
    const last = this.picks.get(variant);
    if (row && last?.userId === row.userId && last.time === row.time && ['loading', 'ready'].includes(last.state)) return;
    rivals.delete(variant);
    this.picks.delete(variant);
    const pick = row && { userId: row.userId, name: row.name, time: row.time, state: 'loading' };
    if (pick) this.picks.set(variant, pick);
    this._tell();
    if (pick) await this._fetch(variant, pick);
  }

  /**
   * Asks for the run of `pick`, the chosen rival. { time: null } is the hub's word for a player without a ghost and for
   * a block, whoever made it. Then he is off the choice and the list, and nobody is told why.
   */
  async _fetch(variant, pick) {
    let answer, failed = false;
    try {
      answer = await this._call('ghosts.get', variant, { format: GHOST_VERSION, userId: pick.userId });
    } catch (err) {
      console.info('[ghosts] the ghost did not load', err?.code ?? err);
      failed = true;
    }
    this.follow();
    if (this.picks.get(variant) !== pick) return; // another choice, or another player
    if (failed) {
      if (pick.state === 'loading') pick.state = 'failed'; // a run that is here already stays
    } else if (answer?.time === null) {
      const { rows } = this.list(variant);
      for (const part of rows ? ['friends', 'best'] : []) rows[part] = rows[part].filter((row) => row.userId !== pick.userId);
      this.picks.delete(variant);
      rivals.delete(variant);
    } else {
      const run = decodeGhost(answer?.text, variant);
      pick.state = run ? 'ready' : 'unreadable';
      if (run) {
        pick.time = run.ms; // he may have been faster since the list
        rivals.set(variant, { text: answer.text, course: courseNumber(variant) });
      } else rivals.delete(variant);
    }
    this._tell();
  }

  /**
   * Sends the ghost of a finished run, if it is faster than the one the hub has. `answered` settles when the hub
   * has answered for the score, which comes first: a ghost needs its time on the board. Asked once and never
   * queued: a ghost that is not taken is lost, and the next fast run sends another one. With "Time trial ghost" off
   * nothing is sent. Never rejects.
   */
  async send(variant, run, answered) {
    try {
      const may = () => this._open(variant) && this.takes && device.get('ghost') !== false;
      if (!run || !may()) return;
      const visit = this._visit, same = () => may() && this._visit === visit;
      await answered;
      if (!same()) return;
      const board = postedBest(this.hub.playerId(), variant);
      if (board === null || board > run.ms) return; // the score is still waiting here
      const list = this.list(variant);
      list.rows ??= readList(await this._call('ghosts.list', variant, { format: GHOST_VERSION }), variant);
      if (!same() || list.rows.mine?.time <= run.ms) return;
      const text = encodeGhost(run);
      if (!text) return;
      const answer = await this._call('ghosts.put', variant, { text });
      if (same() && trialMsInBounds(variant, answer?.time)) list.rows.mine = { ...list.rows.mine, time: answer.time };
    } catch (err) {
      console.info('[ghosts] not sent', err?.code ?? err);
    }
  }
}

export const ghostRaces = new GhostRaces(hub);
