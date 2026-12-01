import { afterEach, expect, it, vi } from 'vitest';
import { ConedDog } from '../src/entities/dogs.js';
import { Session } from '../src/game/session.js';
import { save } from '../src/core/save.js';
import { LEVEL_DOGS } from '../src/levels/metadata.js';
import { rescueSpeech, RESCUE_FIRST } from '../src/story/rescues.js';
import {
  BETWEEN, BOSS_TALK, CHAPTER2, ENDING, INTRO, LEVEL_INTRO, QUEEN_ENDING, RESCUE, SECRET_ENDING, SPEAKERS, VOICE_STING,
} from '../src/story/script.js';

const BANNED = /\b(egregore|maker|the creator)\b/i;

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => strings(item, out));
  return out;
}

afterEach(() => { save.data.heardVoice = false; vi.restoreAllMocks(); vi.useRealTimers(); });

it('names Nobu in the talk box and keeps the Voice unnamed', () => {
  expect(SPEAKERS.nobu).toMatchObject({ name: 'NOBU', portrait: 'nobu_head' });
  expect(SPEAKERS.voice.name).toBe('');
  expect(SPEAKERS.mask.name).toBe('SPROTO MASK');
});

it('keeps Option A: the Mask introduces himself as Sproto, and Nobu speaks in the opening', () => {
  const said = INTRO.map((card) => `${card.speaker}: ${card.text}`).join('\n');
  expect(said).toContain("The name's Sproto");
  expect(said).not.toContain('Call me the Sproto Mask');
  expect(said).toContain('NOBU: That cone is done.');
  expect(said).toContain('NOBU: Good. I can smell them.');
});

it('gives every stage intro and between-card one Nobu line, and keeps the how-tos', () => {
  for (const [id, lines] of Object.entries(LEVEL_INTRO)) {
    expect(lines.at(-1)[0], id).toBe('nobu');
    expect(lines.some((line) => line[0] === 'mask'), id).toBe(true);
  }
  for (const [id, lines] of Object.entries(BETWEEN)) expect(lines.at(-1)[0], id).toBe('nobu');
  expect(CHAPTER2.at(-1)).toMatchObject({ speaker: 'NOBU' });
});

it('adds Nobu to each boss intro and plays a death line for every boss, including the Titan', () => {
  for (const key of ['bird', 'cat', 'cone', 'titan', 'queen']) {
    expect(BOSS_TALK[key].intro.some((line) => line[0] === 'nobu'), key).toBe(true);
    expect(BOSS_TALK[key].death?.length, key).toBeGreaterThan(0);
  }
  expect(BOSS_TALK.titan.death[0][1]).toContain('dock');
  expect(BOSS_TALK.cone_master).toBeUndefined();
});

it('replaces the silent endings and leaves the cell count for later', () => {
  const endings = strings({ ENDING, QUEEN_ENDING, SECRET_ENDING, RESCUE }).join('\n');
  expect(endings).not.toContain('Nobu says nothing');
  expect(endings).toContain("No more cones. That's the speech.");
  expect(endings).toContain('Zoomies. All of us. To the moon.');
  expect(endings).toContain('I know that one from experience.');
  expect(endings).not.toMatch(/Piece one|Two of six|Five of six|quantum cell/i);
  expect(RESCUE[1]).toHaveLength(2);
});

it('never names the Egregore, a Maker, or the creator in spoken lines', () => {
  const spoken = [
    ...strings({ INTRO, RESCUE, ENDING, QUEEN_ENDING, SECRET_ENDING, BOSS_TALK, LEVEL_INTRO, BETWEEN, CHAPTER2, VOICE_STING }),
    ...strings(RESCUE_FIRST),
    ...strings(rescueSpeech({ dogId: '1:shiba-a', breed: 'shiba' }, 0)),
    ...strings(rescueSpeech({ dogId: '1:shiba-a', breed: 'shiba' }, 7)),
  ];
  const hit = spoken.filter((line) => BANNED.test(line));
  expect(hit).toEqual([]);
});

it('has a first bark for every one of the 54 dogs, and a later free cycles', () => {
  const ids = Object.entries(LEVEL_DOGS).flatMap(([level, dogs]) => Object.keys(dogs).map((id) => `${level}:${id}`));
  expect(ids).toHaveLength(54);
  expect(new Set(ids).size).toBe(54);
  for (const id of ids) expect(RESCUE_FIRST[id]?.text, id).toBeTruthy();
  const first = rescueSpeech({ dogId: '1:shiba-a', breed: 'shiba' }, 0);
  const again = rescueSpeech({ dogId: '1:shiba-a', breed: 'shiba' }, 1);
  expect(first.text).toBe("Cone off. Name's back.");
  expect(first.nobu).toBe('I found you.');
  expect(again.text).not.toBe(first.text);
  expect(rescueSpeech({ dogId: '5:pug-b', breed: 'pug' }, 0).text).toBe("Someone said we shouldn't be awake.");
  expect(rescueSpeech({ dogId: '1:shiba-c', breed: 'shiba' }, 0).pack).toBe("That's everyone on this trail. Good pack.");
  expect(rescueSpeech({ dogId: 'cave:dalmatian-a', breed: 'dalmatian' }, 0).pack).toContain('Lumi');
});

it('shows a rescue as a banner and stays quiet in a remix, trial, or rush', () => {
  const banner = vi.fn();
  const dog = Object.create(ConedDog.prototype);
  Object.assign(dog, { freed: true, dogId: '1:shiba-a', breed: 'shiba' });
  const other = Object.create(ConedDog.prototype);
  Object.assign(other, { freed: false, dogId: '1:pug-a', breed: 'pug' });
  const session = (flags) => Object.assign(Object.create(Session.prototype), {
    game: { ui: { banner, setHud: vi.fn() } }, stage: { entities: [dog, other] },
    freedIds: new Set(), dogsTotal: 2, level: 1, ...flags,
  });
  session({}).rescueDog(dog, rescueSpeech(dog, 0));
  expect(banner).toHaveBeenCalledWith("Cone off. Name's back.", 'NOBU: I found you.', 2);
  banner.mockClear();
  for (const flag of ['remix', 'trial', 'rush']) {
    session({ [flag]: true }).rescueDog(dog, rescueSpeech(dog, 0));
    expect(banner, flag).not.toHaveBeenCalled();
  }
  banner.mockClear();
  other.freed = true;
  session({}).rescueDog(other, rescueSpeech(other, 0));
  expect(banner).toHaveBeenCalledWith('ALL DOGS FREE!', "NOBU: That's everyone on this trail. Good pack.", 2);
});

it('plays the Voice once, as a banner, and never in a remix', () => {
  vi.useFakeTimers();
  vi.spyOn(save, 'write').mockImplementation(() => {});
  const banner = vi.fn();
  const sting = (flags) => {
    const s = Object.assign(Object.create(Session.prototype), {
      disposed: false, over: false, def: { bossKey: 'cone' }, stage: {}, boss: {},
      game: { ui: { banner } }, ...flags,
    });
    s._voiceSting(s.boss);
    return s;
  };
  sting({});
  expect(save.data.heardVoice).toBe(true);
  vi.advanceTimersByTime(1400);
  expect(banner).toHaveBeenCalledWith(VOICE_STING.text, 'NOBU: Watch me.', 2.4, { avoidBoss: true });
  banner.mockClear();
  sting({});
  vi.advanceTimersByTime(1400);
  expect(banner).not.toHaveBeenCalled();
  save.data.heardVoice = false;
  sting({ remix: true });
  expect(save.data.heardVoice).toBe(false);
});
