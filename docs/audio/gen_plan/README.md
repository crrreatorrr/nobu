# SFX generation plan (403 queued ElevenLabs nodes)

- `../sfx_nodes.json`: id → flow node on flow `7dsUTM5OtxMi5EHEK7R5` (created, not run).
- `tools/queue.json`: the 402 ids to generate, in priority order: bosses (shared combat cues, then per boss), nobu (core moves first), dogs, ambience (spots, then beds), pickups/props, enemies, world, ui. `sfx_boss_heartbeat_loop` comes from the shared pack instead.
- `a_plan.json` / `b_plan.json`: for each id, its kind, loop/xfade flags and output folder.
- `tools/next.mjs` gives the next ≤5 untried ids (`mark` records them, so no node runs twice). `tools/post.mjs` logs the actual credits, runs process-audio, appends to `generation_log.jsonl` and writes `sfx_sources_a.json`. Both set their state folder at the top (`S`); point it at a scratch folder before use. Signed URLs must stay in scratch, never in the repo.
- Rules: batches of ≤5, `generations_count: 1`, `ledger.mjs check --game nobu --need <n>` before each batch, and stop at the first 429. Generate only when the orchestrator says it's nobu's turn.
- After each run, `node tools/merge-sources.mjs` (from this folder, or by path) copies the records into the manifest's `source` blocks. The engine plays a `new` entry only once it has `source.generation_id`, and an entry with variants is merged only when all of them exist. If a 429 stops a batch after `next.mjs ... mark`, clear those ids from the scratch `attempted.json` (only ids also in `done.json` were really run).
- Progress (2026-12-14, first rotation turn): 35 of 402 generated (boss shared cues, bird, cat, and cone up to rim slam), 87 credits. The next batch starts at `sfx_boss_cone_vortex_loop`.
