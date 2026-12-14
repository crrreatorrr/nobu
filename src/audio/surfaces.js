// Footstep surfaces (SOUND_ARCHITECTURE.md §8.2). Pure: no audio, no DOM.
// Each surface has a manifest family `sfx_nobu_step_<surface>` with 4 variants.

export const SURFACES = Object.freeze(['grass', 'wood', 'sand', 'metal', 'tile', 'rock', 'grating', 'carpet']);

// ground = the track floor and static `ground` blocks; platform = every other Solid.
// The manifest's step descriptions win over the architecture table: L4's parquet and checker
// floors are `tile`, the Clifftop arena is `grass`, the Throne arena is `tile`.
export const THEME_SURFACES = Object.freeze({
  1: { ground: 'grass', platform: 'wood' },
  boss1: { ground: 'grass', platform: 'wood' },
  2: { ground: 'sand', platform: 'wood' },
  boss2: { ground: 'sand', platform: 'wood' },
  cave: { ground: 'rock', platform: 'rock' },
  3: { ground: 'metal', platform: 'metal' },
  boss3: { ground: 'tile', platform: 'metal' },
  4: { ground: 'tile', platform: 'wood' },
  boss4: { ground: 'carpet', platform: 'wood' },
  house: { ground: 'carpet', platform: 'wood' },
  5: { ground: 'metal', platform: 'metal' },
  boss5: { ground: 'metal', platform: 'metal' },
  river: { ground: 'rock', platform: 'wood' },
  kennel: { ground: 'grass', platform: 'grass' },
});

const FALLBACK = THEME_SURFACES[1];
const SPAN_STYLES = Object.freeze({ grating: 'grating', ceramic: 'tile', inlay: 'tile' });
const valid = (s) => SURFACES.includes(s) ? s : null;

/** The surface Nobu stands on. `stage` needs `themeKey`; `body` is the player's physics body. */
export function surfaceFor(stage, body) {
  const theme = THEME_SURFACES[String(stage?.themeKey)] || FALLBACK;
  const ground = body?.ground;
  // 1. an entity standing in for the ground can name its own surface
  const own = valid(ground?.ref?.surface);
  if (own) return own;
  // 2. authored track floor styles
  const span = body?.groundSpan;
  if (ground?.kind === 'track' || !ground) {
    const styled = SPAN_STYLES[span?.style];
    if (styled) return styled;
    // 3. conveyor track spans are tread decks
    if (span?.conveyor) return 'metal';
    // 4. the track floor
    return theme.ground;
  }
  // 3. conveyor Solids
  if (ground.conveyor) return 'metal';
  // 4. static ground blocks
  if (ground.kind === 'static' && ground.style === 'ground') return theme.ground;
  // 5. any other Solid: platforms, moving and breakable blocks
  return theme.platform;
}

/** The manifest id of a footstep on this surface. */
export const stepId = (surface) => `sfx_nobu_step_${valid(surface) || 'grass'}`;
