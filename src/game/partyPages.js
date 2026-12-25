// What the player sees of his party (src/hub/party.js): a card when the party goes to another game, and one
// line when he came here with it. The card opens by itself, but only over a menu, never during play: in a
// level it waits for the next pause, the results or the map. It is drawn and steered like the other trail
// pages (trailMenus.js). Game.prototype gets PARTY_METHODS (see the end of game.js), so `this` is the Game.
import '../ui/party.css';
import { audio } from '../audio/audio.js';
import { input } from '../core/input.js';
import { save, START_LIVES } from '../core/save.js';
import { hub } from '../hub/hubBridge.js';
import { gameName, party } from '../hub/party.js';
import { QUIET_MS } from './accountPages.js';
import { flushBeforeExit } from './exitFlush.js';

export const PARTY_TEXT = Object.freeze({
  arrived: 'Your party plays here too. Everyone has their own run.',
  title: 'Party trip',
  going: (name) => `Your party is going to ${name}.`,
  attempt: 'If you go, this attempt ends. Tickets collected in this level have not been banked.',
  go: 'Go',
  stay: 'Stay here',
  over: 'This trip is over.',
  answered: 'You have answered this on another page.',
  goOn: 'Keep playing',
  lostTitle: 'Leave without saving?',
  lostSave: 'This browser cannot save. If you go, your unsaved progress is lost.',
  lostTickets: 'This browser cannot save. If you go, Tickets the hub has not paid yet are lost.',
  goAnyway: 'Go anyway',
});
const T = PARTY_TEXT;

/** The line counts as read after the first, and goes by itself after the second (seconds of the game's own clock). */
export const LINE_READ = 1.5;
export const LINE_SHOWN = 8;

const row = (id, label, run) => ({ id, label, run });

/** Menus the card may open over. Results have to be counted up first, and a list or a page has to be closed. */
const FITS = {
  title: (g) => !g.trail,
  map: (g) => !g.exchangeOpen && (!g.trail || g.trail.page === 'junction'),
  pause: (g) => !g.trail && g.pauseExitSel == null && !g.pauseMoves && !g.leavingSession,
  complete: (g) => !g.trail && g.completeNext && (g.completeMode === 'tally' ? g.tallyFinished : g.completeT > (g.completeMinT || 2.3)),
  gameover: (g) => !g.trail,
};

// Like every page nobody asked for, it hears nothing at first, and the choice that changes nothing has the focus.
function open(g, model, trip = null) {
  hideLine(g);
  g.trail = { page: 'party', model, trip, focus: 'back', quietUntil: performance.now() + QUIET_MS };
  audio.play('ui_move');
  g.drawTrail('back');
}

const stayRow = (g, trip) => row('back', T.stay, () => { party.stay(trip); g.closePartyPage(); });

const tripPage = (g, trip) => ({ title: T.title,
  text: T.going(gameName(trip.game)) + (g.state === 'pause' ? ` ${T.attempt}` : ''),
  rows: [row('go', T.go, () => { void go(g, trip); }), stayRow(g, trip)] });

const lostPage = (g, trip, text) => ({ title: T.lostTitle, text, rows: [row('go', T.goAnyway, () => leave(g, trip)), stayRow(g, trip)] });

/** `fate` is not `on`: there is nothing left to choose. */
const endPage = (g, fate) => ({ title: T.title, text: T[fate], rows: [row('back', T.goOn, () => g.closePartyPage())] });

const lost = () => (save.onlyHere() ? T.lostSave : hub.ticketsOnlyHere() ? T.lostTickets : null);

/**
 * Asked before anything ends: the hub gets the save and says whether the trip is still on, both within the
 * time that leaving may take. "Stay here" counts until then.
 */
async function go(g, trip) {
  const page = g.trail;
  page.trip = null;
  let fate = 'on';
  await flushBeforeExit(() => Promise.all([save.flush(), party.ask(trip).then((now) => { fate = now; })]));
  if (g.trail !== page) return;
  if (g.held) { page.trip = trip; return; } // the feedback window has opened: he can choose again after it
  const text = lost();
  if (fate !== 'on') open(g, endPage(g, fate));
  else if (text) open(g, lostPage(g, trip, text), trip);
  else leave(g, trip);
}

/** Leaves for the hub as the menu below does. What would be lost has been asked by now, so nothing asks again. */
function leave(g, trip) {
  party.go(trip);
  g.dismissTrail();
  if (g.state === 'gameover') { save.data.lives = START_LIVES; save.write(); }
  if (g.state === 'complete') g._leaveResults();
  void g.exitToHub(() => hub.exit('exit_to_hub'));
}

function showLine(g) {
  const box = document.createElement('div');
  box.className = 'party-line';
  box.setAttribute('role', 'status');
  g.ui.root.appendChild(box);
  // A tap on it only closes it. It is never part of the menu below: keys and pads do not reach it, and it takes no focus.
  const line = document.createElement('button');
  line.type = 'button';
  line.tabIndex = -1;
  line.textContent = T.arrived;
  line.onmousedown = (e) => e.preventDefault();
  line.onclick = () => { party.arrived = false; hideLine(g); };
  box.appendChild(line);
  return { box, t: 0 };
}

function hideLine(g) {
  g.partyLine?.box.remove();
  g.partyLine = null;
}

/**
 * The line belongs to the title and the map. A page that asks something comes before it or after it, never under it.
 * When he leaves that menu before it could be read, it comes again on the next one.
 */
function lineTick(g, dt) {
  const at = (g.state === 'title' || g.state === 'map') && !g.isEntering();
  if (g.partyLine) {
    g.partyLine.t += dt;
    if (at && g.partyLine.t > LINE_READ) party.arrived = false;
    if (!at || g.partyLine.t > LINE_SHOWN || (g.partyLine.t > LINE_READ && input.anyPressed())) hideLine(g);
  } else if (party.arrived && at && !g.exchangeOpen && !g.controlsScreen && !g.sysMenu && (!g.trail || g.trail.page === 'junction')) {
    g.partyLine = showLine(g);
  }
}

export const PARTY_METHODS = {
  /** Every frame. True when a page has opened over the menu. */
  partyTick(dt) {
    lineTick(this, dt);
    if (this.controlsScreen || this.sysMenu || this.isEntering()) return false;
    const trip = party.trip();
    if (this.trail?.page === 'party') {
      // Called off, answered on another page, or the party has picked another game meanwhile.
      const fate = this.trail.trip ? party.fate(this.trail.trip) : 'on';
      if (fate === 'on') return false;
      open(this, trip ? tripPage(this, trip) : endPage(this, fate), trip);
      return true;
    }
    if (!trip || !FITS[this.state]?.(this)) return false;
    open(this, tripPage(this, trip), trip);
    return true;
  },

  closePartyPage() {
    this.dismissTrail();
    if (this.state === 'pause') this._drawPause();
    else if (this.state === 'gameover') this._drawGameOver();
    else this._redrawProgress();
  },
};
