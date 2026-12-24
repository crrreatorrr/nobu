// Racing another player's ghost in a time trial, as the player sees it: the row under "Time trial", the page to
// choose from, the line at the start and the one at the goal. What the hub says is in src/hub/ghostRaces.js.
//
// The trial shows the own best run whenever the rival's is not here, and the row says so. A list that did not
// load is never shown as an empty one. Names are other players' text: cut, cleaned and escaped.
import { device } from '../core/device.js';
import { save } from '../core/save.js';
import { fmtTime, trialVariant } from '../config/trials.js';
import { ghostRaces as races } from '../hub/ghostRaces.js';
import { ghosts } from './ghostStore.js';

export const RIVAL_TEXT = Object.freeze({
  row: 'Race against',
  own: 'My best run',
  note: 'A ghost only shows the way. It changes nothing in your run.',
  // What leaves this device, said where it does: here and at "Time trial ghost" in the settings.
  sent: 'Your best run goes to the hub with your name, so others can race it.',
  setting: Object.freeze({
    here: 'Race your best run on this device.',
    on: 'Race your best run. It also goes to the hub with your name, so others can race it.',
    off: 'No ghost is shown, and no new one of yours goes to the hub.',
  }),
  friend: 'Friend',
  best: 'One of the best',
  both: 'Friend and one of the best',
  chosen: 'Chosen',
  waiting: 'Loading',
  // A chosen rival who cannot be raced now.
  loading: 'Until it is here, you race your best run.',
  failed: 'It did not load, so you race your best run.',
  unreadable: 'It cannot be shown, so you race your best run.',
  // The same where this device has no best run to race.
  alone: Object.freeze({
    loading: 'Until it is here, there is no ghost.',
    failed: 'It did not load, so there is no ghost.',
    unreadable: 'It cannot be shown, so there is no ghost.',
  }),
  noOwn: 'No ghost on this device yet',
  asking: 'Asking the hub for ghosts…',
  empty: ['No other ghosts here yet', 'They come from friends and from the best on the board.'],
  noList: ['The ghosts did not load', 'The hub did not answer.'],
  oldList: 'The hub did not answer. This is the list from before.',
  again: 'Try again',
  trying: 'Trying again…',
  ended: 'Your hub visit has ended.',
  start: (name, time) => `Rival: ${name} · ${time}`,
  won: (name, by) => `You beat ${name} by ${by}!`,
  lost: (name, by) => `${name} was ${by} faster`,
  same: (name) => `Same time as ${name}!`,
});
const T = RIVAL_TEXT;
/** So long after an answer of the hub has moved the rows, a tap counts only for the row that was in its place before. */
const SETTLE_MS = 350;
const row = (id, label, run, extra = {}) => ({ id, label, run, ...extra });
const said = ([label, detail]) => row('status', label, null, { locked: true, detail });
const secs = (ms) => fmtTime(ms / 1000);
/** The own best time that has a ghost on this device, or 0. Read once for each page. */
const ownMs = (page, variant) => page.ownMs ??= ghosts.load(variant)?.ms ?? 0;
/** What a chosen rival who cannot be raced now means for the trial. */
const instead = (page, variant, { state }) => (ownMs(page, variant) ? T : T.alone)[state];

/** What the settings say under "Time trial ghost". */
export const ghostSetting = () => T.setting[races.takes ? (device.get('ghost') === false ? 'off' : 'on') : 'here'];

/** The row under "Time trial", or none: without a hub that keeps ghosts, for a trial that is not open, or with the ghost switched off. */
export function rivalRow(g, level) {
  const page = g.trail, variant = trialVariant(level.id);
  // Settled when the page opens. A row that came or went later would move the others under a finger.
  page.rivals ??= !!save.beatenOf(level.id) && device.get('ghost') !== false && races.offered(variant);
  if (!page.rivals) return [];
  watch(g);
  if (!races.offered(variant)) return [row('rival', T.row, null, { locked: true, readable: true, detail: T.ended })];
  const pick = races.pick(variant);
  return [row('rival', T.row, () => openRivals(g, variant), {
    value: pick ? `${pick.name} · ${secs(pick.time)}` : T.own, detail: pick && pick.state !== 'ready' ? instead(page, variant, pick) : '',
  })];
}

// An answer that comes while a page is up is drawn at once. One watcher for the whole visit.
function watch(g) {
  g._rivalWatch ||= races.onChange(() => {
    if (g.state !== 'map' || !['modes', 'rivals'].includes(g.trail?.page)) return;
    if (g.held) g.trail.due = true; // drawing would take the focus out of the feedback window
    else redraw(g);
  });
}

/** Draws what came while the game was held. updateTrail() calls it, which only runs once the game goes on. */
export function drawDue(g) {
  if (!g.trail.due) return;
  g.trail.due = false;
  redraw(g);
}

/** Draws the page again and leaves what the player looks at in its place: the row with the focus, or if he has scrolled on, the first one in view. */
function redraw(g) {
  const page = g.trail, now = performance.now(), leaf = () => g.ui.modal.querySelector('.trail-leaf');
  const places = () => [...g.ui.modal.querySelectorAll('.trail-leaf .trail-row')].map((el) => [el.dataset.action, el.getBoundingClientRect(), el]);
  const before = places(), view = leaf()?.getBoundingClientRect();
  page.was = { rows: now < page.was?.until ? page.was.rows : before, until: now + SETTLE_MS };
  const seen = before.filter(([id, at]) => id !== 'back' && at.bottom > view.top && at.top < view.bottom); // Back does not scroll
  g.drawTrail();
  const after = places(), find = (id) => after.find(([other]) => other === id);
  const keep = [...seen.filter(([id]) => id === page.focus), ...seen].find(([id]) => find(id));
  if (!keep) return;
  const [id, at, el] = find(keep[0]);
  leaf().scrollTop += at.top - keep[1].top;
  if (id === page.focus) el.scrollIntoView?.({ block: 'nearest' }); // it may be higher now
}

/** Whether this click was meant for something else: another row, or none, was there when the player aimed. */
export function movedUnder(page, id, { detail = 0, clientX: x, clientY: y } = {}) {
  if (!detail || !(performance.now() < page.was?.until)) return false; // 0: not a finger or a mouse
  return page.was.rows.findLast(([, at]) => x >= at.left && x < at.right && y >= at.top && y < at.bottom)?.[0] !== id;
}

const idOf = (userId) => `ghost-${userId}`;

function openRivals(g, variant) {
  const pick = races.pick(variant);
  races.load(variant); // first, so that the page opens as one that is asking
  g.showTrail('rivals', pick ? idOf(pick.userId) : 'own');
}

export function rivalsPage(g, back) {
  const page = g.trail, variant = trialVariant(g.mapSel);
  if (!races.offered(variant)) return { title: T.row, rows: [said([T.ended]), back] };
  const { state } = races.list(variant), choices = races.choices(variant), pick = races.pick(variant);
  const own = ownMs(page, variant);
  const rows = [row('own', T.own, () => races.choose(variant, null), {
    value: [own ? secs(own) : '', pick ? '' : T.chosen].filter(Boolean).join(' · '), detail: own ? '' : T.noOwn, current: !pick,
  })];
  // He stays on the page also when he has fallen out of the best.
  const missing = pick && !choices?.some((c) => c.userId === pick.userId) ? [pick] : [];
  for (const rival of [...missing, ...(choices ?? [])]) rows.push(rivalChoice(page, variant, rival, pick));
  // After a failure these two keep their places while it asks again, and the focus stays on the second.
  page.again = state === 'failed' || (page.again === true && state === 'loading');
  if (!choices) rows.push(said(page.again ? T.noList : [T.asking]));
  else if (!choices.length && !missing.length) rows.push(said(T.empty));
  if (state === 'failed') rows.push(row('again', T.again, () => races.load(variant)));
  else if (page.again) rows.push(row('again', T.trying, null, { locked: true, readable: true }));
  rows.push(back);
  return { title: T.row, rows, note: state === 'failed' && choices ? T.oldList : races.takes ? `${T.note} ${T.sent}` : T.note };
}

function rivalChoice(page, variant, rival, pick) {
  const mine = pick?.userId === rival.userId, state = mine ? pick.state : null;
  const value = [secs(mine ? pick.time : rival.time), state === 'loading' ? T.waiting : state === 'ready' ? T.chosen : ''].filter(Boolean).join(' · ');
  const detail = state && state !== 'ready' ? instead(page, variant, pick) : rival.friend ? (rival.best ? T.both : T.friend) : rival.best ? T.best : '';
  return row(idOf(rival.userId), rival.name, () => races.choose(variant, rival), { value, detail, current: mine });
}

/** Right after the ghost was prepared: { name, ms } of the rival this trial has, or null. The choice may change later. */
export function preparedRival(session) {
  const ghost = session.trialGhost;
  if (session._ghostOff || !ghost || ghost.rivalMs === null) return null;
  const pick = races.pick(ghost.variant);
  return pick ? { name: pick.name, ms: ghost.rivalMs } : null;
}

// Each sign as a number: nothing in a name can be markup, or be taken for a key that input.prompt() would rewrite.
// <bdi>: a name written from right to left does not turn the words around it.
const html = (name) => `<bdi>${[...name].map((sign) => `&#${sign.codePointAt(0)};`).join('')}</bdi>`;
/** A lead under a hundredth is shown in thousandths, never as nothing. */
const lead = (ms) => `${(ms / 1000).toFixed(ms < 10 ? 3 : 2)} s`;

/** The line under the trial's banner. HTML. */
export const startLine = (rival) => rival ? `<br><span class="banner-rival">${T.start(html(rival.name), secs(rival.ms))}</span>` : '';

/** Who won, and by how much. `race` as TrialGhost.finish() hands it out. HTML, or '' without a rival. */
export function goalLine(rival, race) {
  if (!rival || !race) return '';
  const name = html(rival.name);
  return race.winner === 'player' ? T.won(name, lead(race.byMs)) : race.winner === 'rival' ? T.lost(name, lead(race.byMs)) : T.same(name);
}
