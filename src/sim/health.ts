import type { Vector3 } from '@babylonjs/core/Maths/math.vector';

export type Team = 'player' | 'enemy';

/** Anything that can be shot. One set of rules for the player, enemies and the boss. */
export interface Target {
  readonly team: Team;
  readonly position: Vector3;
  readonly velocity: Vector3;
  readonly radius: number;
  health: number;
  readonly maxHealth: number;
  /** Stops shots, but takes no damage. */
  armored: boolean;
  /** Homing missiles and the sight ignore it when false. */
  readonly lockable: boolean;
  /** Multiplies damage taken; 1 when missing. */
  readonly weakness?: number;
  /** Seconds since the last damage, for the hit flash. */
  sinceHit: number;
  /** Runs after health went down. `from` is where the damage came from. */
  onDamage(amount: number, from: Vector3): void;
}

/** Returns the damage actually dealt. */
export function damage(target: Target, amount: number, from: Vector3): number {
  if (target.armored || target.health <= 0) return 0;
  const dealt = Math.min(target.health, amount * (target.weakness ?? 1));
  target.health -= dealt;
  target.sinceHit = 0;
  target.onDamage(dealt, from);
  return dealt;
}

export function heal(target: Target, amount: number): boolean {
  if (target.health >= target.maxHealth) return false;
  target.health = Math.min(target.maxHealth, target.health + amount);
  return true;
}
