// Shared unchanged player tuning. Kept free of rendering and browser dependencies.
export const TUNING = {
  RUN: 8.0,
  ACCEL: 95,
  DECEL: 75,
  AIR_ACCEL: 42,
  GRAVITY: 36,
  FALL_MULT: 1.4,
  MAX_FALL: 28,
  JUMP: 12.6,
  DOUBLE_JUMP: 11.2,
  COYOTE: 0.11,
  BUFFER: 0.13,
  SLIDE_SPEED: 12.5,
  SLIDE_TIME: 0.5,
  SLIDE_JUMP_SPEED: 10.5,
  BITE_TIME: 0.34,
  BITE_RANGE: 0.95,
  FLOP_SPEED: 30,
  STOMP_BOUNCE: 10.5,
};
// The jump arcs above were tuned at 60 fps, one gravity step per frame. With shorter steps the same numbers
// jump higher (4% at 240 fps), so liftFor() is the climb speed, for this step's move only, that keeps the
// tuned arc. Longer steps stay as they are: frameSteps() splits slow frames, and none reaches 1/40 s.
const TUNED_STEP = 1 / 60;
export function liftFor(g, dt) {
  const d = dt - TUNED_STEP;
  return d > -1e-6 ? 0 : g * d / 2;
}
