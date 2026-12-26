// 開発用の人工の対象者（元: Core/Tracking/SimulatedSubject.cs）。いま出ている映像に合わせて目が動く（縞なら眼振、顔なら追視）。
// カメラも顔もないところで、位置合わせのあとの計測の流れ（30試行・一時停止・解析・保存）を最後まで通して確かめるために使う。
// 映像の向きを知って動くので、ここで作った計測は必ず練習として扱い、記録に simulated を付ける。
// 目の位置は対象者から見て右を正として作り、imageSign（画像の +x が対象者の右なら +1）で画像の向きに直す。

import { eyeObservation, frameSample, StimulusPhase } from '../Models/Samples.js';
import { StimulusMode } from '../Models/Enums.js';
import { gauss12 } from './XorShift.js';

const IrisMm = 11.7, RadiusMm = 10.0;
const QuickPhaseDegPerSec = 400.0;

export class SimulatedSubject {
  constructor(imageSign) {
    this.irisWidthPx = 30.0;
    this.noiseSdDeg = 0.15;
    /** 縞の速さに対する、ゆっくりした動きの割合。 */
    this.oknGain = 0.8;
    /** 縞の速さ（params の stimulus.grating.speedDegPerSec）。向きは、出ている縞の位置の符号から知る。 */
    this.gratingSpeedDegPerSec = 12.0;
    /** この幅（度）まで流れたら、速く戻る。 */
    this.oknAmplitudeDeg = 4.0;
    /** 顔の動きに対する、目で追う動きの割合。 */
    this.pursuitGain = 0.9;
    /** 映像に反応するか（false なら目は止まったまま。反応しない対象者の試し）。 */
    this.responsive = true;
    /** この時刻の区間は目を閉じる（一時停止の確かめ）。 */
    this.closedFromT = NaN;
    this.closedUntilT = NaN;

    this._imageSign = imageSign >= 0 ? 1 : -1;
    this._posDeg = 0;
    this._lastT = NaN;
    this._quick = false;
    this._quickTarget = 0;
    this._rng = 0x9E3779B97F4A7C15n;
  }

  /**
   * 時刻 t の目の観測を作る。phase・mode・stimulusPositionDeg は、いま出ている映像（StimulusFrame）の値。
   * 縞の位置は流れた量、顔の位置は中央からのずれ（どちらも対象者から見て右が正）。
   */
  sample(t, phase, mode, stimulusPositionDeg, contrast) {
    const dt = Number.isNaN(this._lastT) ? 0 : Math.max(0, t - this._lastT);
    this._lastT = t;
    const showing = phase === StimulusPhase.Stimulus && contrast > 0.5 && this.responsive;
    // 縞の動く速さは、位置の差ではなく「向き × 決まった速さ」で求める（画面の更新が粗くても滑らかに追えるように）
    const stimulusVel = Math.sign(stimulusPositionDeg) * this.gratingSpeedDegPerSec;

    const half = this.oknAmplitudeDeg * 0.5;
    if (showing && mode === StimulusMode.Grating) {
      // ゆっくり縞と同じ向きへ流れ、幅の端に来たら反対の端へ速く戻る（毎秒400度、行き過ぎない）
      if (this._quick) {
        const step = QuickPhaseDegPerSec * dt;
        const d = this._quickTarget - this._posDeg;
        if (Math.abs(d) <= step) { this._posDeg = this._quickTarget; this._quick = false; } else this._posDeg += Math.sign(d) * step;
      } else {
        this._posDeg += this.oknGain * stimulusVel * dt;
        if (this._posDeg > half) { this._quick = true; this._quickTarget = -half; } else if (this._posDeg < -half) { this._quick = true; this._quickTarget = half; }
      }
    } else if (showing && mode === StimulusMode.Face) {
      this._quick = false;
      this._posDeg = this.pursuitGain * stimulusPositionDeg;
    } else {
      // 映像がないときは、ゆっくり正面へ戻る
      this._quick = false;
      this._posDeg -= this._posDeg * Math.min(1.0, 2.0 * dt);
    }

    const g = gauss12(this._rng);
    this._rng = g.state;
    const deg = this._posDeg + g.value * this.noiseSdDeg;
    const offset = this._imageSign * Math.sin(deg * Math.PI / 180.0) * RadiusMm / IrisMm * this.irisWidthPx;
    const closed = !Number.isNaN(this.closedFromT) && t >= this.closedFromT && t < this.closedUntilT;
    const blink = closed ? 0.95 : 0.05;
    const eye = () => eyeObservation({
      valid: true,   // 閉じていても目は見つかる（まばたきの値で無効になる）
      offsetPx: offset,
      irisWidthPx: this.irisWidthPx,
      eyeWidthPx: this.irisWidthPx * 2.6,
      blink,
    });
    return frameSample({ t, faceFound: true, eyeA: eye(), eyeB: eye(), faceCenterX: 0.5, faceCenterY: 0.5 });
  }
}
