// A pretend hub with ghosts for the tests: rpc() answers ghosts.list, ghosts.get and ghosts.put by the rules of the
// hub's contract, and submitScore() keeps the board they hang on. tests/ghosts-contract.json has the contract's own
// samples for this game; tests/ghost-races.test.js runs them against this hub.
import { hub } from '../src/hub/hubBridge.js';
import { courseNumber } from '../src/config/trialLayouts.js';
import { decodeGhost } from '../src/game/ghostStore.js';
import { hubError } from './sdkState.js';

const TRACKS = ['1v2', '2v2', '3v2', '4', '6', '5'];
const LIMITS = { 'ghosts.put': [1, 5000], 'ghosts.list': [30, 60_000], 'ghosts.get': [30, 60_000] };
const LONGEST = 44_204, BODY_MAX = 4096;
const byTime = (a, b) => a.time - b.time;

export class GhostsHub {
  /** `others`: { id: { name, friend, blocksYou, blockedByYou } }, `ghosts`: { id: { track: { time, course, format, text, board } } }. */
  constructor({ others = {}, ghosts = {}, guest = false, me = 'player-1' } = {}) {
    this.others = structuredClone(others);
    Object.assign(this, { guest, me, features: true, status: 'live', gate: null, scoreGate: null, scoreError: null, calls: [], bodies: [] });
    /** The next calls go wrong like this, one each: 'offline', a code of the hub, or { answer } to say something else. */
    this.trouble = [];
    this.counts = {};
    this.watching = new Set();
    this.ghosts = new Map();
    this.board = new Map();
    for (const [id, tracks] of Object.entries(ghosts)) for (const [track, ghost] of Object.entries(tracks)) this.give(id, track, ghost);
  }

  give(id, track, { time, course = courseNumber(track), format = 1, text = 'ghost', board = time }) {
    this.ghosts.set(`${track}:${id}`, { time, course, format, text });
    if (board !== null) this.board.set(`${track}:${id}`, board);
  }

  /** The hub session is over, and the SDK has learned of it. */
  end() { this.status = 'ended'; for (const fn of [...this.watching]) fn({ status: 'ended' }); }

  // The ghost that counts: its player has a time on the board, and it is not faster than that.
  _ghost(track, id, course, format) {
    const ghost = this.ghosts.get(`${track}:${id}`), board = this.board.get(`${track}:${id}`);
    return ghost && board <= ghost.time && ghost.course === course && ghost.format === format ? ghost : null;
  }

  _blocked(id) { return !!(this.others[id]?.blocksYou || this.others[id]?.blockedByYou); }

  _list({ track, course, format }) {
    const row = (id, name) => { const ghost = this._ghost(track, id, course, format); return ghost && { userId: id, name, time: ghost.time }; };
    const rows = Object.entries(this.others).filter(([id]) => !this._blocked(id)).map(([id, o]) => row(id, String(o.name).replace(/[^A-Za-z0-9 _.-]/g, '').slice(0, 24) || id.slice(0, 8))).filter(Boolean).sort(byTime);
    return { mine: row(this.me, 'Me'), friends: rows.filter((r) => this.others[r.userId].friend).slice(0, 20), best: rows.slice(0, 5) };
  }

  _get({ track, course, format, userId }) {
    if (typeof userId !== 'string' || !userId) throw hubError('bad_json');
    const ghost = this.others[userId] && !this._blocked(userId) ? this._ghost(track, userId, course, format) : null;
    return ghost ? { time: ghost.time, text: ghost.text } : { time: null };
  }

  _put({ track, course, text }) {
    if (typeof text !== 'string' || !text) throw hubError('bad_json');
    let head = null;
    try { head = /^\{[A-Za-z0-9+/=[\]{}",:.-]+\}$/.test(text) && text.length <= LONGEST ? JSON.parse(text) : null; } catch { /* no ghost */ }
    if (!head || !decodeGhost(text, track)) throw hubError('bad_ghost'); // only what the game can read
    const key = `${track}:${this.me}`;
    if (!(this.board.get(key) <= head.ms)) throw hubError('no_score');
    const old = this._ghost(track, this.me, course, 1);
    if (old && old.time <= head.ms) return { kept: false, time: old.time };
    this.ghosts.set(key, { time: head.ms, course, format: 1, text });
    return { kept: true, time: head.ms };
  }

  async rpc(id, body) {
    this.calls.push(id);
    this.bodies.push(body);
    if (this.gate) await this.gate;
    const how = this.trouble.shift();
    if (how === 'offline') throw new TypeError('Failed to fetch');
    if (typeof how === 'string') throw hubError(how);
    if (how) return how.answer;
    const put = id === 'ghosts.put';
    if (!this.features) throw hubError('unsupported');
    if (this.status !== 'live') throw hubError('session_closed');
    if (put && this.guest) throw hubError('sign_in_required');
    const [most, every] = LIMITS[id], now = performance.now(), count = this.counts[id];
    if (!count || now - count.since >= every) this.counts[id] = { since: now, n: 1 };
    else if (++count.n > most) throw hubError('rate_limited');
    if (JSON.stringify(body).length > (put ? LONGEST + 2048 : BODY_MAX)) throw hubError('bad_json');
    if (!TRACKS.includes(body.track)) throw hubError('bad_track');
    if (!Number.isInteger(body.course) || (!put && !Number.isInteger(body.format))) throw hubError('bad_json');
    return put ? this._put(body) : id === 'ghosts.get' ? this._get(body) : this._list(body);
  }

  async submitScore(board, ms, meta) {
    this.calls.push('score.submit');
    if (this.scoreGate) await this.scoreGate;
    if (this.scoreError) throw hubError(this.scoreError);
    const key = `${meta.level}:${this.me}`, value = Math.min(ms, this.board.get(key) ?? Infinity);
    this.board.set(key, value);
    return { accepted: true, value };
  }

  /** `old`: an SDK from before 0.17.0, which has neither supports() nor rpc(). */
  sdk(old = false) {
    const submitScore = (...args) => this.submitScore(...args);
    if (old) return { submitScore };
    return {
      submitScore,
      supports: (feature) => this.features && feature === 'ghosts.v1',
      sessionState: () => ({ status: this.status }),
      onSessionState: (fn) => { this.watching.add(fn); return () => this.watching.delete(fn); },
      rpc: (id, body) => this.rpc(id, structuredClone(body)),
    };
  }
}

/** The game was opened from this hub, by this hub's player. */
export function enterGhosts(ghosts, { old = false, bridge = hub } = {}) {
  bridge._sdk = ghosts.sdk(old);
  bridge.reach = 'ready';
  bridge.inSession = true;
  bridge.profile = { playerId: ghosts.me, ranked: false, relics: [], ...(old ? {} : { account: { guest: ghosts.guest } }) };
  return ghosts;
}
