# Id reconciliation: SOUND_ARCHITECTURE.md and sound_manifest.json

> **Update 00:39:** the final SOUND_ARCHITECTURE.md (rewritten 00:38) already uses the manifest ids directly. This table only matters for anyone who read the earlier draft, and it maps those draft ids to the manifest ids. Where the final doc and this table disagree, the final doc wins.

`src/audio/sound_manifest.json` (318 entries, keyed by the ids in `docs/audio/prompts.json`) is the **authority for ids**. Generated files are named after those ids. `SOUND_ARCHITECTURE.md` was written in parallel, and some of its ids name the same sound differently. Wherever the architecture doc uses an id in the left column, code must use the manifest id on the right.

The manifest's own `legacyMap`, `legacyResolvers` and `legacyCallSiteOverrides` replace the architecture doc's hand-written `ALIAS` table (§4.6). P1 builds `ALIAS` from `legacyMap` and implements `legacyResolvers` (per-boss or per-caller choice) through the `opts`/`variant` path.

| Architecture id | Manifest id |
|---|---|
| vo_blip / vo_blip_low | ui_dialog_blip / ui_dialog_blip_low (bus `voice` per the architecture doc) |
| sfx_gust | sfx_whoosh |
| sfx_chime | sfx_pickup_chime |
| sfx_beep | sfx_world_alarm_beep |
| sfx_break | sfx_break_backpack |
| sfx_ticket | sfx_pickup_ticket |
| sfx_one_up | sfx_pickup_1up |
| sfx_checkpoint | sfx_pickup_checkpoint |
| sfx_fade | sfx_checkpoint_lost (add as synth if absent) |
| sfx_mask_get | sfx_pickup_mask |
| sfx_invincible | sfx_pickup_invincible |
| sfx_boing | sfx_prop_boing |
| sfx_roll | sfx_prop_crumble_shake |
| sfx_whirr | sfx_world_motor_start |
| sfx_switch | sfx_prop_switch |
| sfx_clang | sfx_prop_clang |
| sfx_zip | sfx_prop_zip |
| sfx_bonk | sfx_prop_bonk |
| sfx_chomp_hit | sfx_nobu_bite_hit |
| sfx_sphere_break | sfx_break_sphere |
| sfx_stomp | sfx_impact_heavy (add as synth if absent) |
| sfx_splash | sfx_nobu_splash |
| sfx_suck | sfx_world_water_rise_start |
| sfx_gurgle | sfx_world_outflow_gurgle |
| sfx_sizzle | sfx_world_slick_sizzle_loop |
| sfx_charge / sfx_laser / sfx_shoot / sfx_missile | sfx_boss_charge / sfx_boss_laser / sfx_boss_shoot / sfx_boss_missile |
| sfx_slash | sfx_boss_claw_wave |
| sfx_world_tick | sfx_prop_timed_tick |
| sfx_boss_roar | per boss through `legacyResolvers.bossRoar`: vo_boss_bird_screech, vo_boss_cat_yowl, vo_boss_cone_roar, vo_boss_titan_voice, vo_boss_queen_laugh |
| sfx_boss_laugh | per boss through `legacyResolvers.laugh` |
| sfx_boss_riser | sfx_boss_phase_riser |
| sfx_boss_evolve_hit | sfx_boss_evolve_burst (sfx_boss_evolve_charge is the wind-up) |
| sfx_boss_ult_ready_loop | none: play the one-shot sfx_boss_ult_ready |
| sfx_boss_ult_start | sfx_boss_<bird\|cat\|cone\|titan\|queen>_ult_release (charge: sfx_boss_<b>_ult_charge) |
| sfx_heartbeat_loop | sfx_boss_heartbeat_loop |
| sfx_cat_pounce / catnip | sfx_boss_cat_pounce / sfx_boss_cat_catnip |
| sfx_cat_hiss / meow / yowl | vo_boss_cat_hiss / vo_boss_cat_meow / vo_boss_cat_yowl |
| sfx_cat_paw | sfx_chaser_cat_paw |
| sfx_cat_defeat_flop | sfx_boss_cat_defeat |
| sfx_bird_cage_rattle / sfx_bird_peck | sfx_boss_bird_cage_rattle / sfx_boss_bird_peck |
| sfx_bird_wind_lane_loop | none: add as `status: "synth"` with no files (silent if no recipe) or reuse sfx_boss_bird_wings_loop |
| sfx_queen_crash_siren | sfx_boss_queen_crash_siren |
| sfx_queen_deflate | sfx_boss_queen_bubble_pop |
| sfx_cone_rim_slam | sfx_boss_cone_rim_slam |
| sfx_titan_suction_loop | sfx_boss_titan_suction |
| sfx_titan_lights_out | sfx_boss_titan_lights_out |
| sfx_titan_ult_start | sfx_boss_titan_ult_release |
| sfx_titan_power_down | sfx_boss_titan_defeat |
| amb_arena_bird / cat / cone / titan / queen | the manifest's arena beds `amb_arena_cliff / litterbox / throne / livingroom / candle`. Confirm the boss-to-arena pairing from each bed's `hook` and `scope` in the manifest before wiring. |
| sfx_world_outflow_loop | sfx_world_outflow_gurgle |
| sfx_world_slick_loop | sfx_world_slick_sizzle_loop |
| sfx_world_rising_water_loop | sfx_world_water_rise_loop |
| sfx_world_bubble_loop | sfx_world_vat_bubble_loop |
| sfx_world_water_lap_loop | sfx_world_pond_loop |
| sfx_world_iron_hiss_loop | sfx_world_iron_hiss |
| sfx_world_ticker_loop | sfx_world_metronome_tick |
| sfx_world_glowworm_loop | sfx_world_glowworm_chime |
| sfx_world_coconut_roll_loop | sfx_enemy_coconut_roll_loop |
| sfx_enemy_cone_raise | sfx_enemy_trooper_raise |
| sfx_enemy_pill_windup | sfx_enemy_pillbot_windup |
| sfx_enemy_pill_hop | sfx_enemy_pumppill_hop |
| mus_level | (a pattern, not an id) |

For any other architecture id with no manifest entry, P1 adds a manifest entry with `status: "synth"` and a `fallback`. Packages P2–P4 must not edit `sound_manifest.json`; they list the ids they need in their final report.
