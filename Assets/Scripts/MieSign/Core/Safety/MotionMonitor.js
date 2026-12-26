// 端末の大きな動きの検出（元: Core/Safety/MotionMonitor.cs）。
// 直線の加速度・回転の速さ・重力の向きの変化（始めた時の向きから）のどれかが上限を超えたら中止する。

/** C# の struct と同じく、指定しない値は false / 0。加速度は g、回転は度/秒。 */
export function motionSample(o) {
  return {
    hasGravity: false, gravityX: 0, gravityY: 0, gravityZ: 0,
    hasLinearAccel: false, linearAccelX: 0, linearAccelY: 0, linearAccelZ: 0,
    hasRotation: false, rotationX: 0, rotationY: 0, rotationZ: 0,
    ...o,
  };
}

export class MotionMonitor {
  constructor(p) {
    if (!p) throw new TypeError('p がありません');
    this._p = p; // SafetyParams
    this._hasReference = false;
    this._rx = 0; this._ry = 0; this._rz = 0;
  }

  get hasReference() { return this._hasReference; }

  resetReference() { this._hasReference = false; }

  /** out を渡すと、何が上限を超えたかを out.what に入れる（"linearAccel" / "rotation" / "gravity"）。 */
  isLargeMotion(s, out = null) {
    if (out) out.what = null;
    const p = this._p;
    if (s.hasLinearAccel && MotionMonitor.magnitude(s.linearAccelX, s.linearAccelY, s.linearAccelZ) > p.motionAbortLinearAccelG) {
      if (out) out.what = 'linearAccel';
      return true;
    }
    if (s.hasRotation && MotionMonitor.magnitude(s.rotationX, s.rotationY, s.rotationZ) > p.motionAbortRotationRateDegPerSec) {
      if (out) out.what = 'rotation';
      return true;
    }
    if (s.hasGravity) {
      const m = MotionMonitor.magnitude(s.gravityX, s.gravityY, s.gravityZ);
      if (m > 1e-6) {
        const x = s.gravityX / m, y = s.gravityY / m, z = s.gravityZ / m;
        if (!this._hasReference) {
          this._rx = x; this._ry = y; this._rz = z;
          this._hasReference = true;
        } else if (MotionMonitor.angleDeg(x, y, z, this._rx, this._ry, this._rz) > p.motionAbortGravityChangeDeg) {
          if (out) out.what = 'gravity';
          return true;
        }
      }
    }
    return false;
  }

  static magnitude(x, y, z) { return Math.sqrt(x * x + y * y + z * z); }

  static angleDeg(ax, ay, az, bx, by, bz) {
    let dot = ax * bx + ay * by + az * bz;
    if (dot > 1) dot = 1;
    if (dot < -1) dot = -1;
    return Math.acos(dot) * 180.0 / Math.PI;
  }
}
