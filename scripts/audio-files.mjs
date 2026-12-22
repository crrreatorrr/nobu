// Which manifest sounds have files on disk. Used by check-audio.mjs and tests/audio-files.test.js.

/**
 * Ids that have no recording and play their synth fallback only, with the reason. Every other id must
 * have its files: a sound is never left out of the check just because its manifest status says "synth".
 */
export const SYNTH_ONLY = Object.freeze({
  ui_dialog_blip: 'dialogue typewriter blip, a synth sound by design',
  ui_dialog_blip_low: 'low dialogue blip, a synth sound by design',
  sfx_boss_cone_summon: 'not recorded yet (A-02): plays the synth double jump',
});

/**
 * { missing, synthOnly, stale } for the manifest's `sounds`. `exists(rel)` says whether public/<rel> is
 * there. missing: [{ id, files }], the absent files of an id (files is empty when the entry names none).
 * synthOnly: ids excused by SYNTH_ONLY. stale: ids excused there that now have files, or are gone.
 */
export function auditFiles(sounds, exists, excused = SYNTH_ONLY) {
  const missing = [], synthOnly = [], complete = new Set();
  for (const e of sounds) {
    const absent = (e.files || []).filter((f) => !exists(f));
    if (e.files?.length && !absent.length) complete.add(e.id);
    else if (e.id in excused) synthOnly.push(e.id);
    else missing.push({ id: e.id, files: absent });
  }
  const ids = new Set(sounds.map((e) => e.id));
  return { missing, synthOnly, stale: Object.keys(excused).filter((id) => complete.has(id) || !ids.has(id)) };
}
