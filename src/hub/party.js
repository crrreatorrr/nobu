// Friends and party trips, as this page knows them from the hub SDK. While the player is here, friends see
// that he is in NOBU, and the page learns when his party travels on. What he sees of it is in
// src/game/partyPages.js. NOBU has no room for a party: whoever comes along plays a run of his own.
// Nothing here has a timer. The SDK's one heartbeat brings the news, and stops itself where there is none.
import { runPartyArrival, socialFromSdk } from '@metaverse/hub-sdk';
import { hub } from './hubBridge.js';

const GAME = 'nobu';
/** The other games' names as the plaza has them (the hub's game registry). The SDK has only their ids. */
const NAMES = {
  hpos10i: 'HPOS10I',
  'peoples-bitcoin': "The People's Bitcoin",
  sproto: 'Sproto Duel',
  'sproto-fighter': 'Sproto Fighter',
  'sproto-arcade': 'Sproto Arcade',
  'sproto-coop-battle': 'Sproto Coop Battle',
  'sproto-open-world': 'Sproto Open World',
  'sproto-racer': 'Sproto Racer',
};
/** A game that is newer than this build has no name here. */
export const gameName = (id) => (Object.hasOwn(NAMES, id) ? NAMES[id] : 'another game');

// The hub leads nobody here into a room. If it ever did, the seat goes back instead of waiting for ever.
const NO_ROOM = { versions: {}, join: () => Promise.reject(Object.assign(new Error('NOBU has no party room'), { code: 'room_failed' })) };

let social = null;
/** Trips the player has answered on this page. */
let answered = new Set();

/** The trip to another game that has a seat waiting for this player, as the hub last told it. */
function seat() {
  const trip = social?.party.current?.travel;
  if (!trip || trip.game === GAME || hub.sessionOver()) return null;
  const me = hub.playerId();
  return trip.seats.some((one) => one.userId === me && one.state === 'held') ? trip : null;
}

export const party = {
  /** He came here with his party, and has not been told what that means in NOBU. */
  arrived: false,

  /**
   * Once per page load, when the hub knows the player. Nothing waits for it. Without a hub visit, for a guest
   * or on a hub without friends it does nothing more.
   */
  begin() {
    party.end();
    if (hub.reach !== 'ready' || !hub.inSession || hub.profile?.account?.guest === true) return;
    const mine = social = socialFromSdk(hub.sdk);
    if (!mine) return;
    mine.start();
    void runPartyArrival(mine, NO_ROOM).then(({ result }) => { if (social === mine) party.arrived = result === 'solo'; });
  },

  end() {
    social?.stop();
    social = null;
    answered = new Set();
    party.arrived = false;
  },

  /** The trip he has not answered yet, or null. */
  trip() {
    const trip = seat();
    return trip && !answered.has(trip.travelId) ? trip : null;
  },

  /** Asks the hub whether his seat is still there: this page may have old news. Without an answer it counts as there. */
  async stillOn({ travelId }) {
    await social?.party.get().catch(() => {});
    return seat()?.travelId === travelId;
  },

  /** He goes. The plaza finds the seat and takes him along. */
  go({ travelId }) { answered.add(travelId); },

  /** He stays here, and the party hears it. */
  stay({ travelId }) {
    answered.add(travelId);
    social?.party.stay(travelId).catch((err) => console.warn('[party] stay not sent', err?.code ?? err));
  },
};
