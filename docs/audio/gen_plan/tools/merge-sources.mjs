// Copies generation records from docs/audio/sfx_sources_a.json into the manifest's `source` blocks.
// An entry gets its record only when every one of its files (all variants) was generated, so the
// engine never fetches a half-made entry. Safe to re-run: entries that already have a record are kept.
// usage: node docs/audio/gen_plan/tools/merge-sources.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const MF = W + '/src/audio/sound_manifest.json';
const SF = W + '/docs/audio/sfx_sources_a.json';
const man = JSON.parse(fs.readFileSync(MF, 'utf8'));
const src = fs.existsSync(SF) ? JSON.parse(fs.readFileSync(SF, 'utf8')) : {};

const HELD = W + '/docs/audio/gen_plan/held';
// toHeld: move this entry's existing files public/ -> held/; otherwise move held files back.
function hold(files, toHeld) {
  for (const f of files) {
    const pub = W + '/public/' + f, held = HELD + '/' + path.basename(f);
    const [from, to] = toHeld ? [pub, held] : [held, pub];
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  }
}

let merged = 0, waiting = 0;
for (const e of man.sounds) {
  if (e.status !== 'new' || e.source?.generation_id) continue;
  const ids = [...new Set(e.files.map((f) => path.basename(f).replace(/\.[^.]+$/, '')))];
  const recs = ids.map((id) => src[id] && { id, ...src[id] });
  if (!recs.some(Boolean)) continue;
  // A variant group cut short (e.g. by a 429) is held out of public/ until every variant exists,
  // because the engine and tests treat a half-present entry as broken.
  if (!recs.every(Boolean)) { waiting++; hold(e.files, true); console.log('held until all variants exist:', e.id); continue; }
  hold(e.files, false);
  const one = (r) => ({ prompt: r.prompt, settings: r.settings, node_id: r.node_id, generation_id: r.generation_id, credits: r.credits });
  e.source = recs.length === 1
    ? { generator: 'elevenlabs', model: recs[0].model, ...one(recs[0]), flow_id: recs[0].flow_id, take: 1 }
    : {
        generator: 'elevenlabs', model: recs[0].model, flow_id: recs[0].flow_id,
        generation_id: recs[0].generation_id, credits: recs.reduce((a, r) => a + r.credits, 0), take: 1,
        variants: recs.map((r) => ({ id: r.id, ...one(r) })),
      };
  merged++;
}
fs.writeFileSync(MF, JSON.stringify(man, null, 2) + '\n');
console.log(`merged ${merged} entries, ${waiting} waiting for variants`);
