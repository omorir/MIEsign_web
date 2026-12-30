// 開発用の人工の目の動き（カメラも顔もなしで、目の追跡の確認画面を試すため。元: Core/Tracking/SyntheticEyeMotion.cs）。
// 24 秒をくり返す：止まる 6 秒 → 縞を右へ追う眼振 6 秒 → 左へ 6 秒 → 顔を右へ追う動き 6 秒。
// 位置は虹彩の幅 30 ピクセル、回転半径 10 mm、虹彩 11.7 mm として画像上のずれに直す。
// 目の位置は「画像の +x 向きが正」で作る（左右の対応は確認画面で端末プロファイルから決める）。
// 揺れは決まった種の乱数で、同じ時刻からはいつも同じ値が出る。

import { eyeObservation, frameSample } from '../Models/Samples.js';
import { roundHalfEven } from '../Util/MathUtil.js';
import { gauss12, u64 } from './XorShift.js';

const IrisMm = 11.7, RadiusMm = 10.0;

export class SyntheticEyeMotion {
  static CycleSec = 24.0;

  constructor() {
    this.irisWidthPx = 30.0;
    this.noiseSdDeg = 0.15;
    this.slowPhaseDegPerSec = 10.0;
    this.quickPhaseIntervalSec = 0.45;
    this.pursuitDeg = 12.0;
  }

  /** 時刻 t の目の位置（度）と、いまの区間の名前。 */
  position(t) {
    const C = SyntheticEyeMotion.CycleSec;
    const c = ((t % C) + C) % C;
    const noise = noiseAt(t) * this.noiseSdDeg;
    if (c < 6) return { deg: noise, segment: '止まる' };
    if (c < 12) return { deg: this._okn(c - 6, +1) + noise, segment: '右への眼振' };
    if (c < 18) return { deg: this._okn(c - 12, -1) + noise, segment: '左への眼振' };
    const s = c - 18;
    const x = s < 1 ? 0 : s < 4 ? this.pursuitDeg * 0.5 * (1 - Math.cos(Math.PI * (s - 1) / 3)) : this.pursuitDeg;
    return { deg: x + noise, segment: '右へ追う' };
  }

  positionDeg(t) { return this.position(t).deg; }

  sample(t) {
    const deg = this.positionDeg(t);
    const offset = Math.sin(deg * Math.PI / 180.0) * RadiusMm / IrisMm * this.irisWidthPx;
    const C = SyntheticEyeMotion.CycleSec;
    const c = ((t % C) + C) % C;
    const blink = (c % 8.0) > 7.85;   // 8 秒ごとに 0.15 秒のまばたき
    const eye = () => eyeObservation({
      valid: true, offsetPx: offset, irisWidthPx: this.irisWidthPx, eyeWidthPx: this.irisWidthPx * 2.6, blink: blink ? 0.9 : 0.05,
    });
    return frameSample({
      t, faceFound: true, eyeA: eye(), eyeB: eye(), yawDeg: 0, pitchDeg: 0, rollDeg: 0, faceCenterX: 0.5, faceCenterY: 0.5,
    });
  }

  _okn(s, dir) {
    // ゆっくり dir の向きへ流れ、quickPhaseIntervalSec ごとに逆向きへ速く戻る（のこぎり波）
    const phase = s % this.quickPhaseIntervalSec;
    return dir * (this.slowPhaseDegPerSec * phase - this.slowPhaseDegPerSec * this.quickPhaseIntervalSec * 0.5);
  }
}

/** 標準正規分布に近い値（時刻から決まる。12 個の一様乱数の和 − 6）。 */
function noiseAt(t) {
  const ms = u64(BigInt(roundHalfEven(t * 1000.0)));
  const x = u64(ms * 0x9E3779B97F4A7C15n + 0xD1B54A32D192ED03n);
  return gauss12(x).value;
}
