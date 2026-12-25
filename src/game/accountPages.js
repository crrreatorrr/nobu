// What the hub account has to ask or to tell the player: whether this browser's progress may go to the
// account, that the hub session has ended, and that every dog brought home gave a pet for the plaza.
// Such a page opens by itself, but only over the title menu or the Island map, never during play. The question
// before leaving for the hub opens over any menu with that exit, and only when the player has chosen it.
// What needs an answer from the hub is asked for in the background; play never waits for it.
// Game.prototype gets ACCOUNT_METHODS (see the end of game.js), so `this` is the Game. The pages are drawn
// and steered like the other trail pages (trailMenus.js). Texts the games share come from the SDK.
import { IMPORT_TEXT } from '@metaverse/hub-sdk';
import { audio } from '../audio/audio.js';
import { save } from '../core/save.js';
import { hub } from '../hub/hubBridge.js';
import { hubHasItems, kennelComplete, reportKennel, signInLabel } from '../hub/account.js';
import { SAVE_TEXT } from '../story/script.js';

export const ACCOUNT_TEXT = Object.freeze({
  importTitle: 'Your progress',
  later: 'Not now',
  adding: 'Adding your progress...',
  imported: 'Added. The progress from this device is on your account now. This device keeps its own copy too.',
  pending: 'Added here, but your account does not have all of it yet. The game tries again the next time you come from the hub.',
  failed: 'That did not work, and nothing was changed. The game asks again another time.',
  endedTitle: 'Hub session ended',
  signIn: 'Sign in',
  earnedTitle: 'Every dog is home',
  // The pet's own name is the hub's to say, once it has confirmed it.
  unconfirmed: 'The hub has not confirmed your reward yet. The game asks again by itself.',
  goOn: 'Keep playing',
  leaveTitle: 'Leave without saving?',
  leaveText: 'This browser cannot save. Signing in leaves this page, and your unsaved progress is lost.',
  leaveTickets: 'This browser cannot save. Signing in leaves this page, and Tickets the hub has not paid yet are lost.',
  leave: 'Sign in anyway',
  hubText: 'This browser cannot save. Going to the hub leaves this page, and your unsaved progress is lost.',
  hubTickets: 'This browser cannot save. Going to the hub leaves this page, and Tickets the hub has not paid yet are lost.',
  leaveHub: 'Leave anyway',
});
const T = ACCOUNT_TEXT;

/** A page nobody asked for hears nothing at first: that press was meant for what was there before. */
export const QUIET_MS = 500;
export const tooSoon = (page) => performance.now() < (page?.quietUntil ?? 0);
/** How often one page load asks about the Kennel's reward. The next visit starts again. */
const GOAL_TRIES = 5;

/** The last row of the title and the map menu, so that it never moves another one. */
export function signInRow() {
  const label = signInLabel();
  return label ? [{ id: 'signin', label }] : [];
}

const row = (id, label, run) => ({ id, label, run });
/** Leaves for the hub's page. */
export const toHub = () => hub.exit('exit_to_hub');
const goOn = (g, label = T.goOn) => row('back', label, () => g.closeAccountPage());
const note = (g, title, text) => ({ title, text, rows: [goOn(g)] });

/** What waits for the next menu. */
const desk = (g) => (g._account ||= { notes: [], offer: null, asked: false, endShown: false, due: false, fresh: false, has: false, tries: 0, askedAt: null, busy: false, watching: false });
const atMenu = (g) => (g.state === 'title' && !!g.titleMenu && !g.trail)
  || (g.state === 'map' && !g.exchangeOpen && (!g.trail || g.trail.page === 'junction'));

// The way out has the focus: closing a page stores nothing and changes nothing.
function open(g, model) {
  g.trail = { page: 'account', model, focus: 'back', quietUntil: performance.now() + QUIET_MS };
  audio.play('ui_move');
  g.drawTrail('back');
}

// Where new progress would be lost, the text of this note says so already.
const endedPage = (g, over) => ({ title: T.endedTitle, text: over.text,
  rows: [...(signInLabel() ? [row('signin', T.signIn, () => g.leaveToSignIn(over.text === SAVE_TEXT.endedUnsaved))] : []), goOn(g)] });

const leavePage = (g, text, label, run) => ({ title: T.leaveTitle, text, rows: [row('leave', label, run), goOn(g)] });
/** `progress` or `tickets`: what only this page has. Null when nothing is lost by leaving it. */
const lostText = (progress, tickets) => (save.onlyHere() ? progress : hub.ticketsOnlyHere() ? tickets : null);

const importPage = (g, offer) => ({ title: T.importTitle, text: IMPORT_TEXT.question(offer), rows: [
  row('add', IMPORT_TEXT.accept, () => { void addProgress(g, offer); }),
  row('decline', IMPORT_TEXT.decline, () => { void offer.decline(); g.closeAccountPage(); }),
  goOn(g, T.later),
] });

async function addProgress(g, offer) {
  open(g, note(g, T.importTitle, T.adding));
  const page = g.trail, d = desk(g);
  const result = await offer.accept().catch((err) => { console.warn('[account] import failed', err); return 'failed'; });
  if (result !== 'failed' && kennelComplete()) Object.assign(d, { due: true, askedAt: null });
  const said = note(g, T.importTitle, T[result] ?? T.failed);
  if (g.trail === page) open(g, said);
  else d.notes.unshift(said); // the player went on meanwhile
}

async function askKennel(g) {
  const d = desk(g);
  if (d.has || d.busy || d.tries >= GOAL_TRIES) return;
  d.busy = true;
  d.tries++;
  d.has = await reportKennel(({ text }) => d.notes.push(note(g, T.earnedTitle, text)))
    .catch((err) => { console.warn('[account] goal not reported', err); return false; });
  d.busy = false;
  if (d.fresh && !d.has && hub.inSession && hubHasItems()) d.notes.push(note(g, T.earnedTitle, T.unconfirmed));
  d.fresh = false;
}

/** Questions to the hub that do not wait for the player, each at most once per arrival at a menu. */
function askHub(g, d) {
  if (hub.reach !== 'ready' || !hub.inSession) return;
  if (!d.watching) {
    d.watching = true;
    // Dogs that came home before this visit count too, also those of assisted runs.
    void Promise.resolve(hub.progressReady).then(() => { d.due ||= kennelComplete(); });
  }
  if (!d.asked && save.sync() === 'synced') {
    d.asked = true;
    void save.importOffer().then((offer) => { d.offer = offer; });
  }
  if (d.due && !d.busy && d.askedAt !== g._launchEpoch) {
    d.askedAt = g._launchEpoch;
    void askKennel(g);
  }
}

export const ACCOUNT_METHODS = {
  /** Every frame of a menu. True when a page has opened over it. */
  accountTick() {
    if (!atMenu(this)) return false;
    const d = desk(this), over = hub.sessionOver();
    let page = null;
    if (over && !d.endShown) { d.endShown = true; page = endedPage(this, over); }
    askHub(this, d);
    if (over) d.offer = null; // it comes back with the next session
    page ||= d.notes.shift() ?? null;
    if (!page && d.offer) { page = importPage(this, d.offer); d.offer = null; }
    if (page) open(this, page);
    return !!page;
  },

  /** Back to the menu the page was opened over. */
  closeAccountPage() {
    this.dismissTrail();
    this._redrawProgress();
    if (this.state === 'pause') this._drawPause();
    else if (this.state === 'gameover') this._drawGameOver();
  },

  /** A run without God Mode has just brought the last dog home (clearSettlement.js). */
  kennelDone() {
    Object.assign(desk(this), { due: true, fresh: true });
    void askKennel(this);
  },

  /** Whether SIGN IN is offered now. For a page on the map that needs a hub visit: the Items page (itemsMenu.js) asks. */
  canSignIn() { return signInLabel() === 'SIGN IN'; },

  /**
   * To the hub's sign-in page and back to this address. Offered where no run can be lost: the title and the map.
   * Where neither the browser nor the hub has the whole save or all Tickets by then, the player is asked first.
   * `told`: he knows.
   */
  leaveToSignIn(told = false) {
    return this.exitToHub(() => {
      // Asked only now: the hub has just had its chance to take the save.
      const lost = told ? null : lostText(T.leaveText, T.leaveTickets);
      if (lost) { open(this, leavePage(this, lost, T.leave, () => this.leaveToSignIn(true))); return false; }
      if (!hub.signIn()) return false;
      // "Back" to this page as the browser kept it: the player may be signed in by now, so it loads again.
      window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); }, { once: true });
      return true;
    });
  },

  /** RETURN TO HUB and EXIT TO HUB (exitToHub in game.js), by the same rules. False when there is nothing to ask. */
  askBeforeHub() {
    const lost = lostText(T.hubText, T.hubTickets);
    if (lost) open(this, leavePage(this, lost, T.leaveHub, () => this.exitToHub(toHub)));
    return !!lost;
  },
};
