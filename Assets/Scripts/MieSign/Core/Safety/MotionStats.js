// 計測中の端末の揺れの集計（Web 版の「手に持って測る練習」で、結果と報告書に出す）。
// 動きのセンサーの値が届くたびに足し、回転の速さ（度/秒）と直線の加速度（g）の中央値と、大きいほうから 5% の値を出す。

import { MotionMonitor } from './MotionMonitor.js';
import { Stats } from '../Util/Stats.js';

export class MotionStats {
  /** 「大きいとき」として出す分位点（大きいほうから 5%）。 */
  static LargeQuantile = 0.95;

  constructor() {
    this._rotation = [];
    this._accel = [];
  }

  /** 動きのセンサーの値（motionSample）を足す。 */
  add(s) {
    if (!s) return;
    if (s.hasRotation) {
      const v = MotionMonitor.magnitude(s.rotationX, s.rotationY, s.rotationZ);
      if (Number.isFinite(v)) this._rotation.push(v);
    }
    if (s.hasLinearAccel) {
      const v = MotionMonitor.magnitude(s.linearAccelX, s.linearAccelY, s.linearAccelZ);
      if (Number.isFinite(v)) this._accel.push(v);
    }
  }

  /** 足した値の数（回転と加速度の多いほう）。 */
  get count() { return Math.max(this._rotation.length, this._accel.length); }

  summary() {
    return {
      samples: this.count,
      rotationMedianDegPerSec: Stats.median(this._rotation),
      rotationLargeDegPerSec: Stats.percentile(this._rotation, MotionStats.LargeQuantile),
      linearAccelMedianG: Stats.median(this._accel),
      linearAccelLargeG: Stats.percentile(this._accel, MotionStats.LargeQuantile),
    };
  }
}
