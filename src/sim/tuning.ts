/** Flight feel. These are the numbers to play with first. */
export const TUNING = {
  /** Units per second. The test tunnel is about 8 units wide. */
  maxSpeed: 16,
  /** How fast velocity reaches the stick target (1/s). Higher = snappier. */
  acceleration: 4,
  /** How fast the ship stops with no input (1/s). Lower = more drift. */
  damping: 2.5,
  /** rad/s at full stick or key. */
  turnRate: 2.2,
  rollRate: 2.4,
  /** How fast turn and roll rates follow the input (1/s). */
  turnResponse: 12,
  /** Time constant (s) that spreads mouse/touch look out. 0 = raw. */
  lookSmoothing: 0.04,
  shipRadius: 0.8,
  /** |forward · worldUp| above which auto-level is fully off (and where it starts fading). */
  levelCutoff: 0.92,
  levelFadeStart: 0.7,
  fireInterval: 0.18,
  boltSpeed: 70,
  boltLifetime: 1.5,
};
