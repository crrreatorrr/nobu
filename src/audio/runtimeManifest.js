// The part of sound_manifest.json the game reads. `vite build` ships this instead of the whole file
// (vite.config.js): the rest is for authoring (generator prompts, job ids, notes on call sites).
// Named fields are removed rather than kept, so a new runtime field can never go missing in production only.

const AUTHORING = ['schema', 'game', 'spec', 'basePath', 'variantPick', 'legacyCallSiteOverrides'];
const AUTHORING_PER_SOUND = ['description', 'triggers', 'hook', 'legacy', 'source'];

const without = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

export function runtimeManifest(raw) {
  return {
    ...without(raw, AUTHORING),
    sounds: raw.sounds.map((s) => {
      const out = without(s, AUTHORING_PER_SOUND);
      // engine.js generated(): a `new` sound has files once its generation is recorded. Keep the fact, not the id.
      if (s.source?.generation_id) out.source = { generation_id: 1 };
      return out;
    }),
  };
}
