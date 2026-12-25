import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';

/** Rotation that turns +z toward `forward` and +y as close to `up` as possible. */
export function lookRotation(forward: Vector3, up = Vector3.Up()): Quaternion {
  const f = forward.normalizeToNew();
  let r = Vector3.Cross(up, f);
  if (r.lengthSquared() < 1e-6) r = Vector3.Cross(Math.abs(f.y) < 0.9 ? Vector3.Up() : Z, f);
  r.normalize();
  return Quaternion.RotationQuaternionFromAxis(r, Vector3.Cross(f, r), f);
}

const Z = new Vector3(0, 0, 1);
