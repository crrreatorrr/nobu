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
/** Trips that are settled on this page: the player has answered, or has been told. */
let answered = new Set();
/** The trip whose "Stay here" did not reach the hub. */
let unheard = null;

/** How this player's seat on a trip stands. `held`: the party waits for him. */
const seatOf = (trip) => {
  const me = hub.playerId();
  return trip?.seats.find((one) => one.userId === me)?.state;
};

/** The hub SDK for the social part, which also looks at each answer to its heartbeat: does the party still wait for someone who stays? */
const listening = (sdk) => ({
  getSession: () => sdk.getSession?.(),
  supports: (feature) => sdk.supports?.(feature),
  rpc: sdk.rpc && (async (id, body) => {
    const answer = await sdk.rpc(id, body), trip = answer?.party?.travel;
    if (id === 'social.beat' && unheard && trip?.travelId === unheard) {
      unheard = null; // once: he is not told either way, and the plaza asks him
      if (seatOf(trip) === 'held') social?.party.stay(trip.travelId).catch(notSent);
    }
    return answer;
  }),
});
const notSent = (err) => console.warn('[party] stay not sent', err?.code ?? err);

/** News of the party, once it is known how this player came here. */
function heard(now) {
  const trip = now?.travel;
  if (!now || (trip && trip.game !== GAME)) party.arrived = false; // it does not play here any more
  else if (trip && seatOf(trip) === 'held' && !answered.has(trip.travelId)) {
    // The party comes to where he already is. Only the plaza can take the seat, so it stays held.
    answered.add(trip.travelId);
    party.arrived = true;
  }
}

export const party = {
  /** His party plays here too, and he has not read yet what that means in NOBU. */
  arrived: false,

  /**
   * Once per page load, when the hub knows the player. Nothing waits for it. Without a hub visit, for a guest
   * or on a hub without friends it does nothing more.
   */
  begin() {
    party.end();
    if (hub.reach !== 'ready' || !hub.inSession || hub.profile?.account?.guest === true) return;
    const mine = social = socialFromSdk(listening(hub.sdk));
    if (!mine) return;
    mine.start();
    void runPartyArrival(mine, NO_ROOM).then(({ result }) => {
      if (social !== mine) return;
      party.arrived = result === 'solo';
      mine.onParty(heard);
      if (mine.party.current) heard(mine.party.current);
    });
  },

  end() {
    social?.stop();
    social = null;
    answered = new Set();
    unheard = null;
    party.arrived = false;
  },

  /** The trip he has not answered yet, or null. */
  trip() {
    const trip = social?.party.current?.travel;
    if (!trip || trip.game === GAME || hub.sessionOver()) return null;
    return seatOf(trip) === 'held' && !answered.has(trip.travelId) ? trip : null;
  },

  /**
   * What the hub last said about a trip: `on`, `over`, or `answered` when he has chosen on another page. When this
   * page's session has ended, it hears no more news. That does not end the trip, and the plaza knows how it stands.
   */
  fate({ travelId }) {
    if (hub.sessionOver()) return 'on';
    const trip = social?.party.current?.travel, seat = trip?.travelId === travelId ? seatOf(trip) : null;
    if (seat === 'held') return 'on';
    return !seat || seat === 'failed' ? 'over' : 'answered';
  },

  /** Asks the hub first: this page may have old news. Without an answer the old news counts. */
  async ask(trip) {
    await social?.party.get().catch(() => {});
    return party.fate(trip);
  },

  /** He goes. The plaza finds the seat and takes him along. */
  go({ travelId }) { answered.add(travelId); },

  /** He stays here, and the party hears it. */
  stay({ travelId }) {
    answered.add(travelId);
    social?.party.stay(travelId).catch((err) => { unheard = travelId; notSent(err); });
  },
};
