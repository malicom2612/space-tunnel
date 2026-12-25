import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { EnemyKind, PickupKind, WeaponKind } from './config';

/** Things that happened, for the view, the audio and the HUD. The simulation never reads them. */
export type GameEvent =
  | { type: 'fire'; weapon: WeaponKind; position: Vector3; player: boolean }
  | { type: 'wallHit'; weapon: WeaponKind; position: Vector3; normal: Vector3 }
  | { type: 'hit'; position: Vector3; player: boolean; armored: boolean }
  | { type: 'explosion'; position: Vector3; size: number }
  | { type: 'kill'; kind: EnemyKind; position: Vector3 }
  | { type: 'hurt'; amount: number; from: Vector3 }
  | { type: 'died' }
  | { type: 'respawn' }
  | { type: 'pickup'; kind: PickupKind; position: Vector3 }
  | { type: 'door'; position: Vector3 }
  | { type: 'locked'; text: string }
  | { type: 'alert'; kind: EnemyKind; position: Vector3 }
  | { type: 'windup'; position: Vector3 }
  | { type: 'empty' }
  | { type: 'message'; text: string }
  /** A part (or with `big` all) of a lesson is done. */
  | { type: 'cue'; big: boolean }
  | { type: 'bossPhase'; hint: string }
  | { type: 'escape' }
  | { type: 'complete' };
