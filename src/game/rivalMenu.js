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
  friend: 'Friend',
  best: 'One of the best',
  both: 'Friend and one of the best',
  chosen: 'Chosen',
  waiting: 'Loading',
  // A chosen rival who cannot be raced now.
  loading: 'Until it is here, you race your best run.',
  failed: 'It did not load, so you race your best run.',
  unreadable: 'It cannot be shown, so you race your best run.',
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
/** Rows that have just come or moved under the finger do not take a tap that was meant for what was there before. */
const SETTLE_MS = 350;
const row = (id, label, run, extra = {}) => ({ id, label, run, ...extra });
const said = ([label, detail]) => row('status', label, null, { locked: true, detail });
const secs = (ms) => fmtTime(ms / 1000);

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
    value: pick ? `${pick.name} · ${secs(pick.time)}` : T.own, detail: pick && pick.state !== 'ready' ? T[pick.state] : '',
  })];
}

// An answer that comes while a page is up is drawn at once. One watcher for the whole visit.
function watch(g) {
  g._rivalWatch ||= races.onChange(() => { if (g.state === 'map' && ['modes', 'rivals'].includes(g.trail?.page)) g.drawTrail(); });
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
  page.ownMs ??= ghosts.load(variant)?.ms ?? 0;
  const rows = [row('own', T.own, () => choose(g, variant, null), {
    value: [page.ownMs ? secs(page.ownMs) : '', pick ? '' : T.chosen].filter(Boolean).join(' · '), detail: page.ownMs ? '' : T.noOwn, current: !pick,
  })];
  // He stays on the page also when a newer list does not have him.
  const missing = pick && !choices?.some((c) => c.userId === pick.userId) ? [pick] : [];
  for (const rival of [...missing, ...(choices ?? [])]) rows.push(rivalChoice(g, variant, rival, pick));
  // After a failure these two keep their places while it asks again, and the focus stays on the second.
  page.again = state === 'failed' || (page.again === true && state === 'loading');
  if (!choices) rows.push(said(page.again ? T.noList : [T.asking]));
  else if (!choices.length && !missing.length) rows.push(said(T.empty));
  if (state === 'failed') rows.push(row('again', T.again, () => races.load(variant)));
  else if (page.again) rows.push(row('again', T.trying, null, { locked: true, readable: true }));
  rows.push(back);
  const ids = rows.map(({ id }) => id).join();
  if (page.ids !== undefined && page.ids !== ids) page.since = performance.now();
  page.ids = ids;
  return { title: T.row, rows, note: state === 'failed' && choices ? T.oldList : T.note };
}

function rivalChoice(g, variant, rival, pick) {
  const mine = pick?.userId === rival.userId, state = mine ? pick.state : null;
  const value = [secs(mine ? pick.time : rival.time), state === 'loading' ? T.waiting : state === 'ready' ? T.chosen : ''].filter(Boolean).join(' · ');
  const detail = state && state !== 'ready' ? T[state] : rival.friend ? (rival.best ? T.both : T.friend) : rival.best ? T.best : '';
  return row(idOf(rival.userId), rival.name, () => choose(g, variant, rival), { value, detail, current: mine });
}

function choose(g, variant, rival) {
  if (performance.now() - (g.trail.since ?? -Infinity) >= SETTLE_MS) races.choose(variant, rival);
}

/** Right after the ghost was prepared: { name, ms } of the rival this trial shows, or null. The choice may change later. */
export function shownRival(session) {
  const ghost = session.trialGhost;
  if (session._ghostOff || !ghost?.on || ghost.rivalMs === null) return null;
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
