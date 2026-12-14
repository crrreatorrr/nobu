# SFX generation plan (403 queued ElevenLabs nodes)

- `../sfx_nodes.json`: id → flow node on flow `7dsUTM5OtxMi5EHEK7R5` (created, not run).
- `tools/queue.json`: the 402 ids to generate, in priority order: bosses (shared combat cues, then per boss), nobu (core moves first), dogs, ambience (spots, then beds), pickups/props, enemies, world, ui. `sfx_boss_heartbeat_loop` comes from the shared pack instead.
- `a_plan.json` / `b_plan.json`: for each id, its kind, loop/xfade flags and output folder.
- `tools/next.mjs` gives the next ≤5 untried ids (`mark` records them, so no node runs twice). `tools/post.mjs` logs the actual credits, runs process-audio, appends to `generation_log.jsonl` and writes `sfx_sources_a.json`. Both set their state folder at the top (`S`); point it at a scratch folder before use. Signed URLs must stay in scratch, never in the repo.
- Rules: batches of ≤5, `generations_count: 1`, `ledger.mjs check --game nobu --need <n>` before each batch, and stop at the first 429. Generate only when the orchestrator says it's nobu's turn.
