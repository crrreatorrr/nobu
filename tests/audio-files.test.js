// A-02: every sound id has its files, except an explicit list of synth-only ids (scripts/audio-files.mjs).
// A-03: the build ships the sound manifest without its authoring data (src/audio/runtimeManifest.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import RAW from '../src/audio/sound_manifest.json';
import { SYNTH_ONLY, auditFiles } from '../scripts/audio-files.mjs';
import { runtimeManifest } from '../src/audio/runtimeManifest.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const exists = (f) => fs.existsSync(path.join(PUBLIC, f));

describe('A-02: sounds without files', () => {
  it('only the listed synth-only ids have no files, and the list has no stale entry', () => {
    const r = auditFiles(RAW.sounds, exists);
    expect(r.missing).toEqual([]);
    expect(r.stale).toEqual([]);
    expect(r.synthOnly.sort()).toEqual(Object.keys(SYNTH_ONLY).sort());
  });

  it('reports an unlisted id whatever its status says, a half-present one, and a stale excuse', () => {
    const sounds = [
      { id: 'a', status: 'synth', files: ['a.ogg', 'a.m4a'] }, { id: 'b', status: 'synth', files: [] },
      { id: 'c', status: 'new', files: ['c.ogg', 'c.m4a'] }, { id: 'd', status: 'synth', files: ['d.ogg'] },
    ];
    const r = auditFiles(sounds, (f) => f === 'c.ogg' || f === 'd.ogg', { d: 'why', gone: 'why' });
    expect(r.missing).toEqual([{ id: 'a', files: ['a.ogg', 'a.m4a'] }, { id: 'b', files: [] }, { id: 'c', files: ['c.m4a'] }]);
    expect(r.stale).toEqual(['d', 'gone']);
  });
});

describe('A-03: the shipped sound manifest', () => {
  const slim = JSON.parse(JSON.stringify(runtimeManifest(RAW)));

  it('has no prompts, generation ids or authoring notes', () => {
    const text = JSON.stringify(slim);
    for (const s of RAW.sounds) {
      if (s.source?.generation_id) expect(text).not.toContain(String(s.source.generation_id));
      if (s.source?.prompt) expect(text).not.toContain(JSON.stringify(s.source.prompt).slice(1, -1));
    }
    expect(text).not.toMatch(/"(prompt|description|hook|triggers|spec|flow|model|legacyCallSiteOverrides)"/);
    expect(text.length).toBeLessThan(JSON.stringify(RAW).length / 2);
  });

  it('gives the game the same sounds: every lookup, file and has() answer', async () => {
    const load = async (raw) => {
      vi.resetModules();
      vi.doMock('../src/audio/sound_manifest.json', () => ({ default: raw }));
      return { m: await import('../src/audio/manifest.js'), e: await import('../src/audio/engine.js'), d: await import('../src/audio/director.js') };
    };
    try {
      const full = await load(RAW), short = await load(slim);
      const strip = (e) => Object.fromEntries(Object.entries(e).filter(([k]) => !['description', 'triggers', 'hook', 'legacy', 'source'].includes(k)));
      expect([...short.m.MANIFEST.keys()]).toEqual([...full.m.MANIFEST.keys()]);
      for (const [id, e] of full.m.MANIFEST) {
        const s = short.m.MANIFEST.get(id);
        expect(strip(s), id).toEqual(strip(e));
        expect(short.e.generated(s), id).toBe(full.e.generated(e));
        for (const ext of ['ogg', 'm4a']) expect(short.m.urlsFor(s, ext), id).toEqual(full.m.urlsFor(e, ext));
        expect(short.m.defaultsFor(s), id).toEqual(full.m.defaultsFor(e));
      }
      for (const k of ['ALIAS', 'GROUP_DEFAULTS', 'FAMILIES', 'BUSES', 'SCOPES']) expect(short.m[k], k).toEqual(full.m[k]);
      expect(short.d.MUSIC_META).toEqual(full.d.MUSIC_META);
      for (const boss of ['bird', 'cat', 'cone', 'titan', 'queen']) expect(short.m.resolve('bossRoar', { bossKey: boss }).id).toBe(full.m.resolve('bossRoar', { bossKey: boss }).id);
    } finally { vi.doUnmock('../src/audio/sound_manifest.json'); vi.resetModules(); }
  });
});
