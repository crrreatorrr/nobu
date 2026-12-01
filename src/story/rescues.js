// One-line barks when a cone pops. Non-blocking: the session shows them as a banner.
// First free of each dog uses the pinned line. A later free in the same visit cycles the breed pool.
// Rare memories stay off the first bark unless that dog's pinned line is already one.

const BREED_POOLS = {
  shiba: ['I remember running.', "Cone off. Name's back.", "Nobu! I knew you'd come."],
  corgi: ['My legs! I can see them!', 'I was stuck in a loop. Rude.', 'Zoomies. Immediately.'],
  pug: ['The cone made me forget snacks. Never again.', 'I can breathe. Also: snacks.', "You're a good mechanical boy."],
  dalmatian: ['Spots are back. Thanks, Nobu.', 'I dreamed about a bar. With a beach.', "There's a wall somewhere. It shouldn't be."],
};

const RARE = [
  "I heard a car that isn't from here.",
  "Someone said we shouldn't be awake.",
  "There's a door shaped like a heartbeat. I don't know how I know.",
];

const NOBU_POOL = [
  "You're safe. Stay with the pack.",
  'Good dog.',
  'No more cones. I promise.',
  'I found you.',
];

// `${level}:${id}` -> first bark. `nobu` is the occasional comfort line, not every dog.
export const RESCUE_FIRST = {
  '1:shiba-a': { text: "Cone off. Name's back.", nobu: 'I found you.' },
  '1:pug-a': { text: 'The cone made me forget snacks. Never again.' },
  '1:dalmatian-a': { text: 'Spots are back. Thanks, Nobu.' },
  '1:shiba-b': { text: 'I remember running.', nobu: 'Good dog.' },
  '1:corgi-a': { text: 'My legs! I can see them!' },
  '1:pug-b': { text: 'I can breathe. Also: snacks.' },
  '1:dalmatian-b': { text: "There's a wall somewhere. It shouldn't be." },
  '1:corgi-b': { text: 'I was stuck in a loop. Rude.' },
  '1:shiba-c': { text: "Nobu! I knew you'd come.", nobu: "You're safe. Stay with the pack." },
  '2:corgi-a': { text: 'My legs! I can see them!' },
  '2:pug-a': { text: 'I can breathe. Also: snacks.' },
  '2:shiba-a': { text: "Cone off. Name's back." },
  '2:corgi-b': { text: 'I was stuck in a loop. Rude.' },
  '2:shiba-b': { text: 'I remember running.' },
  '2:dalmatian-a': { text: 'Spots are back. Thanks, Nobu.' },
  '2:pug-b': { text: 'The cone made me forget snacks. Never again.' },
  '3:pug-a': { text: 'The cone made me forget snacks. Never again.' },
  '3:dalmatian-a': { text: 'Spots are back. Thanks, Nobu.' },
  '3:corgi-a': { text: 'My legs! I can see them!' },
  '3:shiba-a': { text: 'I remember running.' },
  '3:dalmatian-b': { text: "There's a door shaped like a heartbeat. I don't know how I know." },
  '3:shiba-b': { text: "Nobu! I knew you'd come." },
  '3:pug-b': { text: "You're a good mechanical boy." },
  '3:corgi-b': { text: 'I was stuck in a loop. Rude.' },
  '3:dalmatian-c': { text: 'I dreamed about a bar. With a beach.' },
  'ride:shiba-a': { text: 'I remember running.' },
  'ride:corgi-a': { text: 'Zoomies. Immediately.' },
  'ride:pug-a': { text: "You're a good mechanical boy." },
  'ride:dalmatian-a': { text: 'I dreamed about a bar. With a beach.' },
  'cave:pug-a': { text: 'I can breathe. Also: snacks.' },
  'cave:shiba-a': { text: "Cone off. Name's back." },
  'cave:corgi-a': { text: 'Zoomies. Immediately.' },
  'cave:dalmatian-a': { text: 'I dreamed about a bar. With a beach.' },
  '4:corgi-a': { text: 'My legs! I can see them!' },
  '4:pug-a': { text: 'I can breathe. Also: snacks.' },
  '4:dalmatian-a': { text: 'Spots are back. Thanks, Nobu.' },
  '4:shiba-a': { text: 'I remember running.' },
  '4:corgi-b': { text: 'I was stuck in a loop. Rude.' },
  '4:dalmatian-b': { text: "There's a wall somewhere. It shouldn't be." },
  '4:shiba-b': { text: "Nobu! I knew you'd come." },
  '6:shiba-a': { text: 'I remember running.' },
  '6:pug-a': { text: 'The cone made me forget snacks. Never again.' },
  '6:dalmatian-a': { text: 'Spots are back. Thanks, Nobu.' },
  '6:corgi-a': { text: 'Zoomies. Immediately.' },
  '6:shiba-b': { text: "Cone off. Name's back." },
  '6:pug-b': { text: 'I can breathe. Also: snacks.' },
  '6:dalmatian-b': { text: "I heard a car that isn't from here." },
  '5:shiba-a': { text: "Cone off. Name's back." },
  '5:pug-a': { text: 'The cone made me forget snacks. Never again.' },
  '5:corgi-a': { text: 'I was stuck in a loop. Rude.' },
  '5:dalmatian-a': { text: 'Spots are back. Thanks, Nobu.' },
  '5:shiba-b': { text: 'I remember running.' },
  '5:corgi-b': { text: 'My legs! I can see them!' },
  '5:pug-b': { text: "Someone said we shouldn't be awake." },
};

export const PACK_CLEAR = {
  1: "That's everyone on this trail. Good pack.",
  2: "That's everyone on this trail. Good pack.",
  3: 'This plant took them. This plant gives them back.',
  4: "That's everyone in the house. Good pack.",
  5: "That's everyone on this trail. Now the Queen.",
  6: 'River pack is safe. The pipe is not.',
  ride: 'House pack is safe. Keep going.',
  cave: 'Dark trail, bright pack. Thank you, Lumi.',
  default: "That's everyone on this trail. Good pack.",
};

export function rescueSpeech(dog, times = 0) {
  const id = String(dog?.dogId || '');
  const level = id.split(':')[0];
  const local = id.split(':')[1] || '';
  const breed = dog?.breed || local.split('-')[0];
  const pinned = RESCUE_FIRST[id];
  const pool = BREED_POOLS[breed] || BREED_POOLS.shiba;
  const n = Math.max(0, times | 0);
  let text;
  if (n === 0 && pinned?.text) text = pinned.text;
  else if (n > 0 && n % 8 === 7) text = RARE[n % RARE.length];
  else text = pool[Math.max(0, n - (pinned ? 1 : 0)) % pool.length];
  let nobu = null;
  if (n === 0 && pinned?.nobu) nobu = pinned.nobu;
  else if (n > 0 && n % 4 === 3) nobu = NOBU_POOL[n % NOBU_POOL.length];
  return { text, nobu, pack: PACK_CLEAR[level] || PACK_CLEAR.default };
}
