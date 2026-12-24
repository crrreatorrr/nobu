// The course number of each time trial (COURSE in src/config/trialLayouts.js) and a pinned hash of the level
// behind it. The hash covers what decides a time: where the ground, the walls, the things and the finish are,
// and how fast things move, push and throw. It leaves out what only looks or sounds.
import * as THREE from 'three';
import { createHash } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { COURSE, courseNumber } from '../src/config/trialLayouts.js';
import { TRIAL_LEVELS, trialVariant } from '../src/config/trials.js';
import { L1_COCONUT } from '../src/levels/data/l1-layout2.js';

vi.mock('../src/art/assets.js', () => ({ Assets: { has: () => false, model: () => null, animate: () => null, aspect: () => 1, tex: () => new THREE.Texture(), tiled: () => new THREE.Texture(), url: () => '' } }));
const gradient = { addColorStop() {} };
const context = new Proxy({ measureText: () => ({ width: 100 }), createLinearGradient: () => gradient, createRadialGradient: () => gradient, getImageData: () => ({ data: new Uint8ClampedArray(16) }) }, { get: (o, k) => o[k] || (() => {}), set: (o, k, v) => (o[k] = v, true) });
HTMLCanvasElement.prototype.getContext = () => context;
HTMLCanvasElement.prototype.toDataURL = () => '';
const { Stage } = await import('../src/world/stage.js');
const { TicketSystem } = await import('../src/entities/tickets.js');
const { LEVELS } = await import('../src/levels/registry.js');
const { Session } = await import('../src/game/session.js');
const { MARKET_PATTERNS } = await import('../src/entities/market.js');
vi.spyOn(Stage.prototype, 'decor').mockImplementation(() => {});
const random = vi.spyOn(Math, 'random');

// What each course number stands for. Raise a number only when the route changed; pin the hash after every change.
const PINNED = {
  '1v2': { course: 1, hash: '388fe8af9c18d2d2' },
  '2v2': { course: 1, hash: '86da26ec283c0774' },
  '3v2': { course: 1, hash: '644ac58a523b5191' },
  4: { course: 1, hash: '521a0b5047d09f35' },
  6: { course: 1, hash: '83059c0a8f937fec' },
  5: { course: 1, hash: 'c02e2dffa6141562' },
};

// Everything with a hit box or a solid counts. These have neither and still push, carry, open or chase.
const NO_BOX = new Set(['CanyonChase', 'Chaser', 'CoconutRoller', 'Detour', 'L1CoconutChase', 'MarketClock', 'Outflow', 'PipelineShutter',
  'ReversingFactoryBelt', 'RisingHazard', 'RugPull', 'Slick', 'SpinDrum', 'Whirlpool', 'YarnAvalanche', 'Zipline']);
// The values that count. It is a list of what counts and not of what to leave out, so new art, colours and sounds
// never change a hash. The price: a new kind of thing without a hit box belongs in NO_BOX, and a speed or strength
// under a new name belongs here. Numbers inside an update() are not seen, nor how Nobu himself moves.
const VALUES = ['A', 'B', 'airJumps', 'ambush', 'amp', 'arrow', 'at', 'axis', 'bank', 'boost', 'catchAt', 'catchUp', 'catchUpSpeed', 'cfg',
  'chase', 'conveyor', 'count', 'crumble', 'cuts', 'd', 'd0', 'd1', 'dd', 'delay', 'dir', 'dirV', 'disabled', 'drop', 'dy', 'enabled',
  'entryD', 'every', 'exit', 'exitD', 'exitPos', 'falls', 'float', 'group', 'h', 'height', 'home', 'hop', 'hopEvery', 'hover', 'kill',
  'kind', 'lanes', 'len', 'lift', 'max', 'maxHits', 'maxPump', 'min', 'n', 'off', 'on', 'openDuration', 'opts', 'oy', 'period',
  'phase', 'plateD', 'platforms', 'power', 'pull', 'push', 'r', 'radius', 'range', 'rate', 'secs', 'side', 'sign', 'size',
  'skip', 'slippery', 'speed', 'speed0', 'startPos', 'steer', 'step', 'still', 'supports', 'target', 'tell', 'top', 'trigger', 'triggerOnAnyTile',
  'u', 'u0', 'u1', 'until', 'variant', 'w', 'width', 'x', 'y', 'y0', 'y1', 'yaw', 'z'];

// Whole thousandths. Computers may differ in the last digit of a sine; the odd offset keeps the round numbers
// that levels are written in away from the point where rounding tips over.
const round = (n) => Number.isFinite(n) ? Math.round(n * 1000 + 0.2137) || 0 : String(n);
function text(v) {
  if (typeof v === 'number') return String(round(v));
  if (typeof v === 'string' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `[${v.map(text).join(' ')}]`;
  if (v?.isVector3) return text(v.toArray());
  if (v?.home) return text(v.home); // another thing: where it stands
  return v && Object.getPrototypeOf(v) === Object.prototype ? `{${values(v)}}` : '';
}
const values = (o) => VALUES.filter((k) => text(o[k])).map((k) => `${k}=${text(o[k])}`).join(' ');

function build(level) {
  const g = { player: { pos: new THREE.Vector3(), body: { s: 0, u: 0 }, abilities: {} }, ui: { tutorial() {}, banner() {}, trialTime() {} }, fx: new Proxy({}, { get: () => () => {} }), camera: { shake() {} } };
  g.session = { game: g, level, deaths: 0, runSeed: 42, trial: true, nextSeq: () => 1, onBreak() {}, addTickets() {}, _ghost() {}, cp: { pos: new THREE.Vector3() } };
  const stage = new Stage(g, LEVELS[level].theme), tickets = new TicketSystem(g, stage);
  g.tickets = g.session.tickets = tickets;
  g.stage = g.session.stage = stage;
  const info = LEVELS[level].build(g, stage, tickets);
  tickets.finalize();
  Session.prototype._setupTrial.call(g.session); // the Freeze Packs stop the clock, so they count too
  return { g, stage, info };
}

// One line per fact, sorted, so the order in which a level is written down does not matter.
function facts({ g, stage, info }) {
  const { track } = stage, lines = [`start ${text(info.spawn)} ${text(info.facing)}`];
  const add = (name, list) => { for (const o of list || []) lines.push(`${name} ${values(o)}`); };
  for (let i = 0; i <= track.n; i++) lines.push(`path ${i} ${text([track.px[i], track.py[i], track.pz[i], stage.killYAt(null, { s: i * track.step })])}`);
  for (const w of track.wallKeys) lines.push(`wall ${text([w.d, w.left, w.right])}`); // its height is only a look
  add('floor', track.spans); add('water', track.waters); add('warp', track.secrets);
  add('raft', stage.raftSpans); add('solid', stage.world.all);
  for (const e of stage.entities) if (e.box || e.solid || NO_BOX.has(e.constructor.name)) add(e.constructor.name, [e]);
  // Two things keep a number that counts where VALUES cannot see it. A flipping plank has its phase only in its
  // clock (which is a random number on many other things), and the giant coconut reads its head start on the way.
  for (const e of stage.entities) if (e.constructor.name === 'FlipPlank') lines.push(`phase ${text(e.home)} ${text(e.t)}`);
  if (stage.l1CoconutChase) lines.push(`coconut ${text([L1_COCONUT.checkpoint, L1_COCONUT.delay])}`);
  for (const { group } of stage.marketClock?.platforms || []) lines.push(`beat ${group} ${MARKET_PATTERNS[group]}`);
  // The finish is where the track ends the run. Tutorial cards on the track are not part of the course.
  let finished = 0;
  g.session.reachBossGate = g.session.reachGoal = () => { finished++; };
  for (const t of track.triggers) {
    if (t.tut) continue;
    const before = finished;
    t.fn(g.player);
    lines.push(`${finished > before ? 'finish' : 'trigger'} ${text(t.d)}`);
  }
  return { lines: lines.sort(), finished };
}

// Built twice with other random numbers. What is not the same in both is scenery that the game rolls anew on every
// visit (stones scattered along the walls, the shape of a palm or a rock), so it cannot be part of the course.
function course(level) {
  const [one, other] = [0.5, 0.123].map((number) => { random.mockReturnValue(number); return facts(build(level)); });
  const both = new Set(other.lines);
  return { ...one, lines: one.lines.filter((line) => both.has(line)) };
}

test('every trial has a course number, and an unknown one has none', () => {
  expect(Object.keys(COURSE).sort(), 'COURSE needs a number for every trial that can be played, and for no other').toEqual(TRIAL_LEVELS.map((level) => trialVariant(level)).sort());
  for (const variant of Object.keys(COURSE)) expect(courseNumber(variant), `Trial ${variant} needs the same number in COURSE and in PINNED`).toBe(PINNED[variant]?.course);
  for (const unknown of ['1', '9', '', undefined, 'toString']) expect(courseNumber(unknown)).toBeNull();
});

test.each(TRIAL_LEVELS.map((level) => [trialVariant(level), level]))('trial %s is still the course its number stands for', (variant, level) => {
  const { lines, finished } = course(level);
  expect(finished, `Trial ${variant} should have one finish`).toBe(1);
  const hash = createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
  expect(hash, `
The level behind trial ${variant} has changed.
- Did the route change (the ground, a wall, the start or the finish, a Freeze Pack, or anything that moves, throws,
  pushes, blocks or chases)? Then raise its number in COURSE in src/config/trialLayouts.js, and in PINNED in
  tests/trial-course.test.js.
- Is the route the same (the code was only tidied up, a collectible moved, or a new trigger on the track only plays
  a sound)? Then leave the number as it is.
In both cases pin the new hash in PINNED: '${hash}'
`).toBe(PINNED[variant]?.hash);
});
