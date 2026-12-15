// Every tunable number in one place. The reticle drop marks, tests and the
// simulation all read from here, so retuning a value keeps them consistent.

export const DEG = Math.PI / 180;

/** Fixed simulation step. */
export const TICK_RATE = 64;
export const DT = 1 / TICK_RATE;

/** Source-style units, used only for the movement numbers ported from CS Web. */
export const U = 0.0254;

export const PLAYER = {
  gravity: 800 * U, // 20.32 m/s², player only (bullets use RIFLE.gravity)
  jumpSpeed: 301.993 * U,
  runSpeed: 240 * U, // 6.10 m/s
  scopedSpeed: 110 * U, // 2.79 m/s
  crouchFactor: 0.34,
  radius: 16 * U,
  standHalf: 20 * U, // capsule half-height (segment), total height 1.83 m
  crouchHalf: 11 * U, // total height 1.37 m
  eyeStand: 1.6256,
  eyeCrouch: 1.17,
  health: 100,
  stepSpacing: 2.15,
} as const;

/** Slide: tap the slide key while running to drop low and skid. */
export const SLIDE = {
  /** Horizontal speed needed to start (most of a run). */
  minSpeed: 4.6,
  /** Speed at the start of the slide (at least). */
  boost: 8.6,
  /** Seconds a slide lasts at most, and from its start until the next is allowed. */
  duration: 0.85,
  cooldown: 1.6,
  /** Deceleration while sliding (m/s²) and how fast the input turns the slide (rad/s at full input). */
  friction: 6.5,
  steer: 1.2,
  /** The slide ends below this speed. */
  endSpeed: 2.6,
} as const;

export const RIFLE = {
  /** Close to a real rifle bullet (was 300 m/s, which felt sluggish). */
  muzzleVelocity: 800,
  /**
   * Bullet gravity is much stronger than real (9.81) so drop still matters at 100–200 m:
   * about 0.9 m at 150 m, close to the old 300 m/s bullet's 1.2 m, but it gets there in a
   * fifth of a second instead of half.
   */
  gravity: 50,
  boltCycle: 1.3,
  magazine: 3,
  reload: 2.5,
  /** Zoom factors for scope levels 0 (off), 1 and 2. */
  zooms: [1, 4, 8] as const,
  /** Cone half-angles. */
  hipSpread: 4 * DEG,
  moveSpread: 2.5 * DEG,
  airSpread: 6 * DEG,
  /** Below this horizontal speed a scoped player counts as still. */
  stillSpeed: 0.4,
  /** Bullets expire after this long (about 960 m of flight). */
  lifetime: 1.2,
  /** Drop marks on the scope reticle. */
  dropMarks: [100, 150, 200] as const,
} as const;

export const DAMAGE = { head: 100, body: 50 } as const;

export const ROUND = {
  countdown: 3,
  result: 4,
  limit: 120,
} as const;

export const TARGET_SCORES = [3, 5, 10] as const;
export const DEFAULT_TARGET = 5;
/** Bots a host can add. Slots in a match are capped at 32 (people and bots); see DECISIONS.md. */
export const MAX_BOTS = 28;

export const SOUND_SPEED = 343;
export const NEAR_MISS_RADIUS = 3;
export const FOOTSTEP_RANGE = 30;

export const GLINT = {
  cone: 15 * DEG,
} as const;

export const NET = {
  /** Snapshot every N ticks: 64/3 ≈ 21 per second direct, 64/5 ≈ 13 on the relay. */
  snapshotTicksDirect: 3,
  snapshotTicksRelay: 5,
  /** Guest command packets: every tick direct, about every 80 ms on the relay. */
  commandTicksDirect: 1,
  commandTicksRelay: 5,
  interpDelay: 0.1,
  lagCompCap: 0.2,
  /** Commands repeated in each guest packet so a lost packet costs nothing. */
  commandRedundancy: 10,
  /** Leaves room for the relay envelope under the hub relay's 16000-character limit. */
  maxPacket: 15000,
  /** Host tolerance for guest bolt and reload timing. */
  timingSlack: 8 * (1 / 64),
} as const;
