// 人工の計測データ（目の位置の時系列と試行の時刻）を作る（元: Tests/EditMode/SyntheticSession.cs）。
// 角度 θ（対象者から見て右が正）を、虹彩の幅と回転半径から画像上のずれ（px）に戻して frameSample にする。

import { TrialKind } from '../Core/Models/Enums.js';
import { eyeObservation, frameSample, trialTiming } from '../Core/Models/Samples.js';
import { TestRandom } from './TestSupport.js';

/** 試行ごとの人工の目の反応。 */
export const EyeResponse = Object.freeze({
  /** 動かない（小さな揺れだけ）。 */
  None: 'None',
  OknRight: 'OknRight',
  OknLeft: 'OknLeft',
  PursuitRight: 'PursuitRight',
  PursuitLeft: 'PursuitLeft',
  /** 試行の間ずっと顔が見つからない。 */
  FaceLost: 'FaceLost',
  /** 試行の間ずっと目を閉じている。 */
  EyesClosed: 'EyesClosed',
});

export class SyntheticSession {
  constructor(p, schedule) {
    this.fps = 60;
    this.initialGraySec = 5;
    this.irisPx = 30;
    /** 片目ごとの位置の揺れ（度、標準偏差）。 */
    this.noiseDeg = 0.03;
    this.subjectRightSign = -1;
    this.seed = 1n;

    this.oknSpv = 8;            // 度/秒
    this.oknPeriodSec = 0.4;    // 速い戻りの間隔
    this.oknQuickSec = 0.04;    // 速い戻りの長さ
    this.latencySec = 0.2;

    this.pursuitAmplitudeDeg = 8;
    this.pursuitLagSec = 0.15;

    this.p = p;
    this.schedule = schedule;
    this.response = (i, k) => SyntheticSession.oknFor(k);
    this.frames = null;
    this.trials = null;
  }

  static oknFor(k) { return k === TrialKind.Right ? EyeResponse.OknRight : k === TrialKind.Left ? EyeResponse.OknLeft : EyeResponse.None; }

  static pursuitFor(k) { return k === TrialKind.Right ? EyeResponse.PursuitRight : k === TrialKind.Left ? EyeResponse.PursuitLeft : EyeResponse.None; }

  build() {
    const f = this.p.fixed;
    this.trials = [];
    const responses = new Array(this.schedule.length);
    for (let i = 0; i < this.schedule.length; i++) {
      const start = this.initialGraySec + i * f.trialDurationSec;
      this.trials.push(trialTiming({
        index: i, kind: this.schedule[i], attempts: 1, startT: start,
        onsetT: start + f.preGraySec, endT: start + f.preGraySec + f.stimulusSec, completed: true,
      }));
      responses[i] = this.response(i, this.schedule[i]);
    }

    const rng = new TestRandom(this.seed);
    const end = this.initialGraySec + this.schedule.length * f.trialDurationSec + 0.5;
    const n = Math.floor(end * this.fps) + 1;
    this.frames = [];
    for (let k = 0; k < n; k++) {
      const t = k / this.fps;
      // 試行は隙間なく並ぶ（i 番目は startT から 8 秒間）
      const idx = Math.floor((t - this.initialGraySec) / f.trialDurationSec);
      let resp = EyeResponse.None;
      let tt = trialTiming();
      if (idx >= 0 && idx < this.trials.length) { tt = this.trials[idx]; resp = responses[idx]; }
      const theta = this._angle(resp, t, tt);
      const face = resp !== EyeResponse.FaceLost;
      const blink = resp === EyeResponse.EyesClosed ? 0.9 : 0.05;
      // C# と同じ順に乱数を引く（目 A、目 B、顔の中心）
      const eyeA = this._eye(theta + this.noiseDeg * rng.nextGaussian(), blink, face);
      const eyeB = this._eye(theta + this.noiseDeg * rng.nextGaussian(), blink, face);
      const cx = 0.5 + 0.001 * rng.nextGaussian();
      this.frames.push(frameSample({
        t, faceFound: face, eyeA, eyeB,
        yawDeg: 2.0, pitchDeg: 10.0, rollDeg: 0.0,
        faceCenterX: cx, faceCenterY: 0.5,
      }));
    }
    return this;
  }

  _eye(deg, blink, face) {
    if (!face) return eyeObservation({ valid: false, offsetPx: NaN, irisWidthPx: NaN, eyeWidthPx: NaN, blink: NaN });
    const g = this.p.geometry;
    const px = this.subjectRightSign * Math.sin(deg * Math.PI / 180.0) * g.eyeRotationRadiusMm / g.irisDiameterMm * this.irisPx;
    return eyeObservation({ valid: true, offsetPx: px, irisWidthPx: this.irisPx, eyeWidthPx: 2.2 * this.irisPx, blink });
  }

  _angle(r, t, tt) {
    switch (r) {
      case EyeResponse.OknRight: return this._okn(t - tt.onsetT - this.latencySec, +1);
      case EyeResponse.OknLeft: return this._okn(t - tt.onsetT - this.latencySec, -1);
      case EyeResponse.PursuitRight: return this._pursuit(t - tt.onsetT - this.pursuitLagSec, +1);
      case EyeResponse.PursuitLeft: return this._pursuit(t - tt.onsetT - this.pursuitLagSec, -1);
      default: return 0;
    }
  }

  /** のこぎり波の眼振：ゆっくり動いて、速く戻る。 */
  _okn(s, dir) {
    if (s < 0) return 0;
    const slow = this.oknPeriodSec - this.oknQuickSec;
    const amp = this.oknSpv * slow;
    const ph = s % this.oknPeriodSec;
    const x = ph < slow ? -amp / 2 + this.oknSpv * ph : amp / 2 - amp * (ph - slow) / this.oknQuickSec;
    return dir * x;
  }

  /** 顔の映像を目で追う：中央で止まり、端まで動き、端で止まる。 */
  _pursuit(s, dir) {
    const face = this.p.stimulus.face;
    if (s < face.centerHoldSec) return 0;
    const u = Math.min(1.0, (s - face.centerHoldSec) / face.moveSec);
    const smooth = u * u * (3 - 2 * u);
    return dir * this.pursuitAmplitudeDeg * smooth;
  }
}
