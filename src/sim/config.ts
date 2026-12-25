import bossJson from '../config/boss.json';
import enemiesJson from '../config/enemies.json';
import playerJson from '../config/player.json';
import weaponsJson from '../config/weapons.json';

/** Typed views of src/config/*.json. Balance changes belong in the JSON files. */

export type EnemyKind = keyof typeof enemiesJson;
export type WeaponKind = keyof typeof weaponsJson;
export type SecondaryKind = 'homing' | 'rocket' | 'scatter';
export type PickupKind =
  'health' | 'energy' | 'homing' | 'rockets' | 'scatter' | 'keyRed' | 'keyBlue';

export interface EnemyConfig {
  health: number;
  radius: number;
  speed: number;
  acceleration: number;
  turnRate: number;
  sight: number;
  /** Half angle of the view cone while patrolling, in degrees. */
  sightAngle: number;
  /** Hears the player's guns within this distance. */
  hearing: number;
  /** Seconds between seeing the player and acting. */
  reaction: number;
  /** Preferred distance to the player: [closest, farthest]. */
  range: number[];
  weapon: string | null;
  interval: number;
  burst: number;
  burstGap: number;
  /** Degrees. */
  aimError: number;
  ram?: { windup: number; speed: number; time: number; damage: number };
  /** Share of health below which it retreats (once). */
  retreatBelow: number;
  retreatTime: number;
  score: number;
  /** Chance to leave a pickup. */
  drop: number;
}

export interface WeaponConfig {
  damage: number;
  speed: number;
  life: number;
  radius: number;
  interval?: number;
  energy?: number;
  /** Explosion radius. */
  splash?: number;
  /** Homing, rad/s. */
  turnRate?: number;
  pellets?: number;
  /** Degrees. */
  spread?: number;
}

export type AttackKind = 'volley' | 'sweep' | 'missiles' | 'drones' | 'nova' | 'charge';
export type WeakPointId = keyof typeof bossJson.weakPoints;

export const ENEMIES: Record<EnemyKind, EnemyConfig> = enemiesJson;
export const WEAPONS: Record<WeaponKind, WeaponConfig> = weaponsJson;
export const PLAYER = playerJson;
export const BOSS = bossJson as Omit<typeof bossJson, 'phases'> & {
  phases: {
    hint: string;
    weak: WeakPointId[];
    attacks: AttackKind[];
    pause: number;
    speed: number;
    turnRate: number;
  }[];
};
export const SECONDARIES: SecondaryKind[] = ['homing', 'rocket', 'scatter'];
