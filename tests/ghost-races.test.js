// Racing other players' ghosts: what the game asks the hub, what it makes of the answers, and when the own ghost is
// sent. The page is in tests/touch-menus.test.js, whole trials are in tests/trial-ghost-session.test.js.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import samples from './ghosts-contract.json';
import { cleanName, GhostRaces, NAME_MAX } from '../src/hub/ghostRaces.js';
import { hub } from '../src/hub/hubBridge.js';
import { pendingRows } from '../src/hub/scoreQueue.js';
import { GhostRecorder, rivals } from '../src/game/ghost.js';
import { decodeGhost, encodeGhost } from '../src/game/ghostStore.js';
import { COURSE, courseNumber } from '../src/config/trialLayouts.js';
import { enterGhosts, GhostsHub } from './ghostsHub.js';
import { resetWorld } from './helpers.js';
import { hubError } from './sdkState.js';

const DT = 1 / 60;
/** A finished run of `ms`, as TrialGhost.finish() hands it out. */
function run(ms, variant = '4') {
  const p = { pos: new THREE.Vector3(), facing: 0, mode: 'normal', body: { grounded: true }, jumpT: 1, landT: 1, flipT: -1, biteT: -1 };
  const rec = new GhostRecorder(variant, p);
  let clock = 0;
  while (clock * 1000 < ms - 1e-6) { const dt = Math.min(DT, ms / 1000 - clock); clock += dt; p.pos.x = Math.sin(clock) * 6; rec.step(dt, clock, p); }
  return rec.finish(ms, p);
}
const text = (ms, variant) => encodeGhost(run(ms, variant));
const PEOPLE = {
  others: { ann: { name: 'Ann', friend: true }, bob: { name: 'Bob' }, cat: { name: 'Cat', friend: true } },
  ghosts: { ann: { 4: { time: 31000, text: text(31000) } }, bob: { 4: { time: 29000, text: text(29000) } }, cat: { 4: { time: 30000, text: text(30000) } } },
};
let races;
const enter = (o, how) => enterGhosts(new GhostsHub(o), how);
const names = () => races.choices('4')?.map((r) => [r.name, r.time, r.friend, r.best]);
const pickOf = (variant = '4') => races.pick(variant) && [races.pick(variant).name, races.pick(variant).time, races.pick(variant).state];
const row = (id) => races.choices('4').find((r) => r.userId === id);
/** A run that ended just now: its score goes to the hub, and its ghost after that. */
const finish = (ms, { variant = '4', level = 4 } = {}) => races.send(variant, run(ms, variant), hub.submitScore(ms, level));

beforeEach(() => { resetWorld(); races = new GhostRaces(hub); vi.spyOn(console, 'info').mockImplementation(() => {}); });
afterEach(() => { hub.cancelScoreRetry(); vi.restoreAllMocks(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('the pretend hub', () => {
  it.each(samples.map((sample) => [sample.name, sample]))('answers as the contract says: %s', async (_name, { rpc, request, steps = [], given = {}, answer }) => {
    const pretend = new GhostsHub(given);
    const value = (v) => (v?.$text ? 'x'.repeat(v.$text) : v);
    const ask = async (id, body) => {
      if (id === 'score.submit') return pretend.submitScore(body.boardId, body.value, body.meta);
      return pretend.rpc(id, Object.fromEntries(Object.entries(body).map(([k, v]) => [k, value(v)]))).catch((err) => ({ error: err.code }));
    };
    for (const step of steps) {
      if (step.as === 'guest') pretend.guest = true;
      else if (step.rpc === 'session.close') pretend.end();
      else expect(await ask(step.rpc, step.request)).toMatchObject(step.answer);
    }
    const got = await ask(rpc, request), like = structuredClone(answer);
    for (const part of [like.mine, ...(like.friends ?? []), ...(like.best ?? [])]) if (part?.name === '*') delete part.name;
    if (like.time === null) { expect(got).toEqual({ time: null }); return; }
    expect(got).toMatchObject(like);
  });

  it('keeps and hands out only what the game can read', () => {
    const texts = samples.flatMap(({ steps = [], ...last }) => [...steps, last]).filter(({ answer }) => answer?.kept || answer?.text)
      .map(({ request, answer }) => [answer.text ?? request.text, request.track, answer.time]);
    expect(texts.length).toBeGreaterThan(1);
    for (const [text_, track, time] of texts) expect(decodeGhost(text_, track)?.ms).toBe(time);
  });
});

describe('where rivals are offered', () => {
  const offered = () => Object.keys(COURSE).filter((variant) => races.offered(variant));

  it('is for every trial but level 2, on a live visit to a hub that keeps ghosts', () => {
    enter();
    expect(offered().sort()).toEqual(['1v2', '3v2', '4', '5', '6']);
    expect(Object.keys(COURSE)).toContain('2v2');
    for (const classic of ['1', '2', '3', '9', '', undefined]) expect(races.offered(classic)).toBe(false);
  });

  it.each([
    ['without a hub', () => {}],
    ['with an SDK from before 0.17.0', () => enter({}, { old: true })],
    ['on a hub without the feature', () => { enter().features = false; }],
    ['before the hub has answered', () => { enter(); hub.reach = 'pending'; }],
    ['without a session', () => { enter(); hub.inSession = false; }],
    ['once the session has ended', () => { enter().end(); }],
    ['with an SDK that has no rpc()', () => { enter(); delete hub._sdk.rpc; }],
  ])('is nowhere %s, and nothing is asked or sent', async (_name, arrive) => {
    arrive();
    const rpc = vi.fn(async () => { throw hubError('no_session'); });
    if (hub._sdk?.rpc) hub._sdk.rpc = rpc;
    expect(offered()).toEqual([]);
    await races.load('4'); await races.choose('4', { userId: 'ann', name: 'Ann', time: 30000 });
    await races.send('4', run(26000), Promise.resolve(true));
    expect([rpc.mock.calls, races.pick('4'), rivals.size]).toEqual([[], null, 0]);
  });

  it('stays away from level 2 when something asks for it all the same', async () => {
    const pretend = enter({ others: PEOPLE.others, ghosts: { ann: { '2v2': { time: 30000, text: text(30000, '2v2') } } } });
    await races.load('2v2'); await races.choose('2v2', { userId: 'ann', name: 'Ann', time: 30000 });
    await finish(27000, { variant: '2v2', level: 2 });
    expect(pretend.calls).toEqual(['score.submit']);
    expect(rivals.size).toBe(0);
  });
});

describe('the list', () => {
  it('has friends first, then the best, each once and without the player himself', async () => {
    const pretend = enter({ others: PEOPLE.others, ghosts: { ...PEOPLE.ghosts, 'player-1': { 4: { time: 40000 } } } });
    expect(races.choices('4')).toBe(null);
    const loading = races.load('4');
    expect([races.list('4').state, races.choices('4')]).toEqual(['loading', null]);
    await loading;
    expect(names()).toEqual([['Cat', 30000, true, true], ['Ann', 31000, true, true], ['Bob', 29000, false, true]]);
    expect(pretend.bodies).toEqual([{ track: '4', course: courseNumber('4'), format: 1 }]);
    await races.load('4');
    expect(pretend.calls).toHaveLength(1); // still fresh
  });

  it('that fails is not an empty one, and a later failure keeps the last', async () => {
    const pretend = enter(PEOPLE);
    pretend.trouble.push('rate_limited');
    await races.load('4');
    expect([races.list('4').state, races.choices('4')]).toEqual(['failed', null]);
    await races.load('4');
    expect(names()).toHaveLength(3);
    const at = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(at + 11_000);
    pretend.trouble.push('offline');
    await races.load('4');
    expect([races.list('4').state, names().length]).toEqual(['failed', 3]);
  });

  it('drops rows that make no sense, and an answer that is no list has failed', async () => {
    const pretend = enter(), fine = { userId: 'ann', name: 'Ann', time: 30000 };
    pretend.trouble.push({ answer: { mine: 7, best: [], friends: [null, 5, 'x', {}, { ...fine, userId: 9 }, { ...fine, userId: '<b>' }, { ...fine, time: '30000' }, { ...fine, time: 1 }, { ...fine, time: 1e9 }, fine, fine, ...Array.from({ length: 40 }, (_, i) => ({ ...fine, userId: `p${i}` }))] } });
    await races.load('4');
    expect(races.list('4').rows.mine).toBe(null);
    expect(names().length).toBeLessThanOrEqual(20);
    expect(new Set(races.choices('4').map((r) => r.userId)).size).toBe(names().length);
    for (const answer of [null, undefined, 'x', {}, { mine: null, friends: {}, best: [] }]) {
      races = new GhostRaces(hub); pretend.trouble.push({ answer });
      await races.load('4');
      expect([races.list('4').state, races.choices('4')]).toEqual(['failed', null]);
    }
  });
});

describe('names', () => {
  it('are one short line of signs that can be seen', () => {
    expect(NAME_MAX).toBe(24);
    for (const [raw, clean] of [
      ['Mika', 'Mika'], ['  A \n\t B  ', 'A B'], ['', 'Player'], [null, 'Player'], [{ a: 1 }, 'Player'], ['\u200b\u3164\u2800', 'Player'],
      ['abc\u202Ecba', 'abc cba'], ['a\u200bb', 'a b'], ['Zoë 2_x-y.z', 'Zoë 2_x-y.z'], ['日本語', '日本語'], ['e\u0301', '\u00e9'],
      ['Z' + '\u0335'.repeat(60), 'Z\u0335\u0335'], ['W'.repeat(24), 'W'.repeat(24)], ['W'.repeat(25), 'W'.repeat(23) + '…'],
      ['😀'.repeat(30), '😀'.repeat(23) + '…'], ['x'.repeat(1e6), 'x'.repeat(23) + '…'], ['a\uD800b', 'a b'], ['<b>&"', '<b>&"'],
    ]) expect(cleanName(raw), JSON.stringify(raw)?.slice(0, 40)).toBe(clean);
  });
});

describe('the choice', () => {
  it('is raced once his run is here, and not before', async () => {
    const pretend = enter(PEOPLE); await races.load('4');
    let answer; pretend.gate = new Promise((done) => { answer = done; });
    const choosing = races.choose('4', row('bob'));
    expect(pickOf()).toEqual(['Bob', 29000, 'loading']);
    expect(rivals.size).toBe(0);
    answer(); await choosing;
    expect(pickOf()).toEqual(['Bob', 29000, 'ready']);
    expect(rivals.get('4')).toEqual({ text: PEOPLE.ghosts.bob[4].text, course: courseNumber('4') });
    expect(pretend.bodies.at(-1)).toEqual({ track: '4', course: courseNumber('4'), format: 1, userId: 'bob' });
    await races.choose('4', row('bob'));
    expect(pretend.calls).toEqual(['ghosts.list', 'ghosts.get']); // he is here already
    await races.choose('4', null);
    expect([races.pick('4'), rivals.size]).toEqual([null, 0]);
  });

  it('is the last one, whatever comes later', async () => {
    const pretend = enter(PEOPLE); await races.load('4');
    let answer; pretend.gate = new Promise((done) => { answer = done; });
    const both = [races.choose('4', row('bob')), races.choose('4', row('cat'))];
    answer(); await Promise.all(both);
    expect([pickOf(), JSON.parse(rivals.get('4').text).ms]).toEqual([['Cat', 30000, 'ready'], 30000]);
    pretend.gate = new Promise((done) => { answer = done; });
    const late = races.choose('4', row('bob')); await races.choose('4', null);
    answer(); await late;
    expect([races.pick('4'), rivals.size]).toEqual([null, 0]);
  });

  it.each([
    ['no answer', 'offline', 'failed'], ['a refusal', 'rate_limited', 'failed'],
    ['no ghost any more', { answer: { time: null } }, 'unreadable'], ['nothing', { answer: null }, 'unreadable'],
    ['a damaged text', { answer: { time: 29000, text: PEOPLE.ghosts.bob[4].text.slice(0, -40) } }, 'unreadable'],
    ['a text of another trial', { answer: { time: 29000, text: text(29000, '6') } }, 'unreadable'],
  ])('with %s leaves the own best run, and can be made again', async (_name, how, state) => {
    const pretend = enter(PEOPLE); await races.load('4');
    await races.choose('4', row('cat'));
    pretend.trouble.push(how);
    await races.choose('4', row('bob'));
    expect(pickOf()).toEqual(['Bob', 29000, state]);
    expect(rivals.size).toBe(0); // not Cat either
    await races.choose('4', row('bob'));
    expect([pickOf()[2], rivals.size]).toEqual(['ready', 1]);
  });

  it('shows the time of the run that came, when he has been faster since the list', async () => {
    const pretend = enter(PEOPLE); await races.load('4');
    pretend.give('bob', '4', { time: 28000, text: text(28000) });
    await races.choose('4', row('bob'));
    expect(pickOf()).toEqual(['Bob', 28000, 'ready']);
  });

  it('asks no more often than the hub allows', async () => {
    const pretend = enter(PEOPLE); await races.load('4');
    for (let i = 0; i < 40; i++) await races.choose('4', row(i % 2 ? 'bob' : 'cat'));
    expect(pretend.calls.filter((id) => id === 'ghosts.get')).toHaveLength(30);
    expect(pickOf()[2]).toBe('failed');
    const at = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(at + 62_000);
    await races.choose('4', row('bob'));
    expect(pickOf()[2]).toBe('ready');
  });
});

describe('the end of a visit', () => {
  const chosen = async () => { const pretend = enter(PEOPLE); await races.load('4'); await races.choose('4', row('bob')); expect(rivals.size).toBe(1); return pretend; };

  it('takes the rival and the lists with it, at once', async () => {
    const pretend = await chosen(), told = vi.fn(); races.onChange(told);
    pretend.end();
    expect([rivals.size, races.picks.size, races.lists.size, told.mock.calls.length]).toEqual([0, 0, 0, 1]);
  });

  it('is also another player on the same page', async () => {
    await chosen();
    enter({ me: 'player-2', others: { dan: { name: 'Dan' } }, ghosts: { dan: { 4: { time: 33000 } } } });
    races.follow();
    expect([rivals.size, races.pick('4'), races.choices('4')]).toEqual([0, null, null]);
    await races.load('4');
    expect(names()).toEqual([['Dan', 33000, false, true]]);
  });

  it('drops the answers that were still on their way', async () => {
    const pretend = enter(PEOPLE); await races.load('4'); await races.load('6');
    let answer; pretend.gate = new Promise((done) => { answer = done; });
    const ghost = races.choose('4', row('bob')), list = races.load('5');
    enter({ me: 'player-2' });
    answer(); await Promise.all([ghost, list]);
    expect([rivals.size, races.pick('4'), races.choices('4'), races.choices('5')]).toEqual([0, null, null, null]);
  });
});

describe('the own ghost', () => {
  it('goes out once, after the score has its answer, with the text of this run', async () => {
    const pretend = enter();
    let answer; pretend.scoreGate = new Promise((done) => { answer = done; });
    const sending = finish(27000);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(pretend.calls).toEqual(['score.submit']);
    answer(); await sending;
    expect(pretend.calls).toEqual(['score.submit', 'ghosts.list', 'ghosts.put']);
    expect(pretend.bodies.at(-1)).toEqual({ track: '4', course: courseNumber('4'), text: text(27000) });
    expect(pretend.ghosts.get('4:player-1').time).toBe(27000);
    expect(races.list('4').rows.mine.time).toBe(27000);
  });

  it('goes out only when it is faster than the one the hub has', async () => {
    const pretend = enter({ ghosts: { 'player-1': { 4: { time: 27000 } } } });
    await finish(28000); await finish(27000);
    expect(pretend.calls.filter((id) => id === 'ghosts.put')).toEqual([]);
    await finish(26500);
    expect(pretend.ghosts.get('4:player-1').time).toBe(26500);
    expect(pretend.calls.filter((id) => id === 'ghosts.list')).toHaveLength(1); // known since then
    await finish(26500);
    expect(pretend.calls.filter((id) => id === 'ghosts.put')).toHaveLength(1);
  });

  it('may be slower than the time on the board, as after a level has changed', async () => {
    const pretend = enter(); pretend.board.set('4:player-1', 25000);
    await finish(30000);
    expect(pretend.ghosts.get('4:player-1').time).toBe(30000);
  });

  it.each([
    ['a guest', { guest: true }, () => {}],
    ['a player the hub does not call signed in', {}, () => { delete hub.profile.account; }],
    ['a score that got no answer', {}, (pretend) => { pretend.scoreError = 'network'; }],
    ['a score that waits for the hub', {}, () => { hub.flushScores = async () => {}; }],
    ['no list to compare with', {}, (pretend) => { pretend.trouble.push('offline'); }],
    ['a visit that ends meanwhile', {}, (pretend) => { const submit = pretend.submitScore; pretend.submitScore = async function (...a) { const r = await submit.apply(this, a); this.end(); return r; }; }],
    ['another player meanwhile', {}, (pretend) => { const submit = pretend.submitScore; pretend.submitScore = async function (...a) { const r = await submit.apply(this, a); enter({ me: 'player-2' }); return r; }; }],
  ])('is not sent for %s', async (name, o, change) => {
    const flush = Object.getOwnPropertyDescriptor(hub, 'flushScores');
    try {
      const pretend = enter(o); change(pretend);
      await finish(27000);
      expect(pretend.calls).not.toContain('ghosts.put');
      if (name.endsWith('meanwhile')) expect(pretend.calls).toEqual(['score.submit']);
      expect(pretend.ghosts.size).toBe(0);
    } finally { if (!flush) delete hub.flushScores; }
  });

  it('is not sent without a recording, nor when the score itself was refused', async () => {
    const pretend = enter();
    await races.send('4', null, Promise.resolve(true));
    await races.send('4', undefined, Promise.resolve(true));
    pretend.submitScore = async () => ({ accepted: false, reason: 'unranked' });
    await finish(27000);
    expect(pendingRows('player-1')).toEqual([]); // answered, and not on the board
    expect(pretend.calls).toEqual([]);
  });

  it.each(['offline', 'rate_limited', 'no_score', 'bad_ghost', 'sign_in_required'])('is lost without a word when the hub says %s, and the next fast run sends its own', async (how) => {
    const pretend = enter(), told = vi.fn(); await races.load('4'); races.onChange(told); console.warn.mockClear();
    pretend.trouble.push(how);
    await finish(27000);
    expect(pretend.calls.filter((id) => id === 'ghosts.put')).toHaveLength(1);
    expect([told.mock.calls, console.warn.mock.calls]).toEqual([[], []]);
    expect(JSON.stringify({ ...localStorage })).not.toContain('ghosts.put');
    const at = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(at + 6000);
    await finish(26800);
    expect(pretend.ghosts.get('4:player-1').time).toBe(26800);
  });

  it('leaves at least five seconds between two', async () => {
    const pretend = enter();
    await finish(27000); await finish(26900);
    expect(pretend.calls.filter((id) => id === 'ghosts.put')).toHaveLength(1);
    const at = performance.now(); vi.spyOn(performance, 'now').mockReturnValue(at + 6000);
    await finish(26800);
    expect(pretend.ghosts.get('4:player-1').time).toBe(26800);
  });
});
