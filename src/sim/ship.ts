import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { InputState } from '../input/inputState';
import { moveSphere, type Walls } from './collision';
import { TUNING } from './tuning';

export interface Ship {
  position: Vector3;
  velocity: Vector3;
  orientation: Quaternion;
  /** Smoothed turn rates in rad/s. */
  yawRate: number;
  pitchRate: number;
  rollRate: number;
  /** Look input not yet applied (rad). */
  pendingYaw: number;
  pendingPitch: number;
}

export interface FlightOptions {
  autoLevel: boolean;
  autoLevelStrength: number;
}

export function createShip(position = Vector3.Zero()): Ship {
  return {
    position: position.clone(),
    velocity: Vector3.Zero(),
    orientation: Quaternion.Identity(),
    yawRate: 0,
    pitchRate: 0,
    rollRate: 0,
    pendingYaw: 0,
    pendingPitch: 0,
  };
}

export function localAxis(q: Quaternion, x: number, y: number, z: number): Vector3 {
  const out = new Vector3();
  new Vector3(x, y, z).applyRotationQuaternionToRef(q, out);
  return out;
}

const approach = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Babylon is left-handed: +x rotation is nose-down, +z rotation is roll-left. */
function rotateLocal(ship: Ship, yaw: number, pitch: number, roll: number): void {
  const delta = Quaternion.RotationAxis(Vector3.Up(), yaw)
    .multiply(Quaternion.RotationAxis(Vector3.Right(), -pitch))
    .multiply(Quaternion.RotationAxis(Vector3.Forward(), -roll));
  ship.orientation.multiplyInPlace(delta);
  ship.orientation.normalize();
}

/** Roll toward world-up around the forward axis; fades out when looking up or down. */
function autoLevel(ship: Ship, strength: number, dt: number): void {
  const forward = localAxis(ship.orientation, 0, 0, 1);
  const steepness = Math.abs(forward.y);
  if (steepness >= TUNING.levelCutoff) return;
  const fade = Math.min(
    1,
    (TUNING.levelCutoff - steepness) / (TUNING.levelCutoff - TUNING.levelFadeStart),
  );
  const up = localAxis(ship.orientation, 0, 1, 0);
  const right = localAxis(ship.orientation, 1, 0, 0);
  const target = Vector3.Up().subtractInPlace(forward.scale(forward.y)).normalize();
  // Positive when world-up lies to the ship's right, i.e. we need to roll right.
  const error = Math.atan2(Vector3.Dot(target, right), Vector3.Dot(target, up));
  rotateLocal(ship, 0, 0, error * approach(strength * fade, dt));
}

export function stepShip(
  ship: Ship,
  input: InputState,
  options: FlightOptions,
  walls: Walls,
  dt: number,
): void {
  const turn = approach(TUNING.turnResponse, dt);
  ship.yawRate += (clamp1(input.yaw) * TUNING.turnRate - ship.yawRate) * turn;
  ship.pitchRate += (clamp1(input.pitch) * TUNING.turnRate - ship.pitchRate) * turn;
  ship.rollRate += (clamp1(input.roll) * TUNING.rollRate - ship.rollRate) * turn;

  ship.pendingYaw += input.lookYaw;
  ship.pendingPitch += input.lookPitch;
  input.lookYaw = 0;
  input.lookPitch = 0;
  const share = TUNING.lookSmoothing > 0 ? approach(1 / TUNING.lookSmoothing, dt) : 1;
  const lookYaw = ship.pendingYaw * share;
  const lookPitch = ship.pendingPitch * share;
  ship.pendingYaw -= lookYaw;
  ship.pendingPitch -= lookPitch;

  let yaw = ship.yawRate * dt;
  if (input.climb !== null) {
    // The angle above the horizon is set separately, so turning must not change it: go around
    // the world's up instead of the ship's. Matters in shafts, looking almost straight up.
    Quaternion.RotationAxis(Vector3.Up(), yaw).multiplyToRef(ship.orientation, ship.orientation);
    yaw = 0;
  }
  rotateLocal(ship, yaw + lookYaw, ship.pitchRate * dt + lookPitch, ship.rollRate * dt);
  if (options.autoLevel && Math.abs(input.roll) < 0.05) {
    autoLevel(ship, options.autoLevelStrength, dt);
  }

  const wish = new Vector3(input.moveX, input.moveY, input.moveZ);
  const amount = wish.length();
  if (amount > 1) wish.scaleInPlace(1 / amount);
  const target = localAxis(ship.orientation, wish.x, wish.y, wish.z).scaleInPlace(TUNING.maxSpeed);
  const rate = amount > 0.01 ? TUNING.acceleration : TUNING.damping;
  ship.velocity.addInPlace(target.subtractInPlace(ship.velocity).scaleInPlace(approach(rate, dt)));

  moveSphere(walls, ship.position, ship.velocity, TUNING.shipRadius, dt);
}
