/** The only thing the simulation knows about input. Every scheme writes into this shape. */
export interface InputState {
  /** Strafe: -1 left .. +1 right. */
  moveX: number;
  /** -1 down .. +1 up. */
  moveY: number;
  /** -1 back .. +1 forward. */
  moveZ: number;
  /** Turn rate from sticks/keys: -1 left .. +1 right. */
  yaw: number;
  /** Turn rate: -1 nose down .. +1 nose up. */
  pitch: number;
  /** Look at this angle above the horizon, in radians; null = steered by `pitch` alone. */
  climb: number | null;
  /** -1 roll left .. +1 roll right. */
  roll: number;
  /** Pointer-style look since the last read, in radians (+ right / + nose up). */
  lookYaw: number;
  lookPitch: number;
  fire: boolean;
  /** Secondary weapon. */
  fire2: boolean;
  /** Weapon changes not yet applied: +1 = next, -1 = previous. */
  cycle: number;
}

export function createInputState(): InputState {
  return {
    moveX: 0,
    moveY: 0,
    moveZ: 0,
    yaw: 0,
    pitch: 0,
    climb: null,
    roll: 0,
    lookYaw: 0,
    lookPitch: 0,
    fire: false,
    fire2: false,
    cycle: 0,
  };
}
