// コマ数の計測と、目を止めているときの揺れ（元: Core/Tracking/TrackingStats.cs）。

import { Stats } from '../Util/Stats.js';
import { roundHalfEven } from '../Util/MathUtil.js';
import { EyeSignal } from '../Signal/EyeSignal.js';
import { WindowSignal } from '../Signal/WindowSignal.js';
import { OknClassifier } from '../Classification/OknClassifier.js';

/**
 * コマの時刻から、実際のコマ数と落ちたコマを数える。
 * 間隔が決めたコマの間隔の 1.5 倍を超えたら、その間に落ちたコマを round(間隔 × コマ数) − 1 とみなす。
 * 間隔が BreakSec を超えたら、落ちたコマではなく途切れ（一時停止や準備の待ち）として別に数える。
 */
export class FrameRateMeter {
  /** この長さを超える間隔は、落ちたコマではなく途切れとして数える（秒）。 */
  static BreakSec = 1.0;

  constructor(nominalFps, windowSec = 2.0) {
    if (!(nominalFps > 0)) throw new RangeError('コマ数は正の値');
    this._nominalFps = nominalFps;
    this._windowSec = windowSec;
    this._recent = [];
    this._last = NaN;
    this.frames = 0;
    this.dropped = 0;
    this.breaks = 0;
  }

  /** 落ちたコマの割合（落ちたコマ ÷（届いたコマ＋落ちたコマ））。 */
  get dropRatio() { return this.frames + this.dropped > 0 ? this.dropped / (this.frames + this.dropped) : 0; }

  /** 直近 windowSec 秒の実際のコマ数（毎秒）。 */
  get fps() {
    if (this._recent.length < 2) return 0;
    const span = this._last - this._recent[0];
    return span > 0 ? (this._recent.length - 1) / span : 0;
  }

  add(t) {
    if (!Number.isNaN(this._last)) {
      const dt = t - this._last;
      if (dt <= 0) return;   // 同じ時刻・戻った時刻は数えない
      if (dt > FrameRateMeter.BreakSec) {
        this.breaks++;
        this._recent.length = 0;
      } else if (dt > 1.5 / this._nominalFps) {
        this.dropped += Math.max(0, roundHalfEven(dt * this._nominalFps) - 1);
      }
    }
    this.frames++;
    this._last = t;
    this._recent.push(t);
    while (this._recent.length > 2 && t - this._recent[0] > this._windowSec) this._recent.shift();
  }

  reset() {
    this.frames = 0;
    this.dropped = 0;
    this.breaks = 0;
    this._last = NaN;
    this._recent.length = 0;
  }
}

/** 目を止めているときの揺れ（M1 の完了条件：揺れの度数と、毎秒2度の動きを見分けられるか）。 */
export class StillEyeReport {
  constructor() {
    this.frames = 0;
    this.validRatio = 0;
    /** 目の位置（度、両目の平均）の標準偏差。 */
    this.positionSdDeg = NaN;
    this.positionSdEyeADeg = NaN;
    this.positionSdEyeBDeg = NaN;
    /** 判定と同じ手順で求めた、ゆっくりした動きの速さ（度/秒）。目を止めていれば 0 に近いはず。 */
    this.spvDegPerSec = NaN;
    this.quickPhases = 0;
    this.medianIrisPx = NaN;
  }

  /**
   * 揺れの大きさの見積もり：判定窓の長さで位置の揺れから生じる見かけの速さ（度/秒）の目安。
   * 白色雑音の位置に直線を当てはめたときの傾きの標準偏差 = σ × √(12 / (N × T²))。
   */
  spvNoiseDegPerSec(windowSec, fps) {
    if (Number.isNaN(this.positionSdDeg) || !(windowSec > 0) || !(fps > 0)) return NaN;
    const n = windowSec * fps;
    return this.positionSdDeg * Math.sqrt(12.0 / (n * windowSec * windowSec));
  }

  static compute(frames, p, windowSec, fps) {
    const r = new StillEyeReport();
    if (!frames || frames.length < 3) return r;
    const end = frames[frames.length - 1].t, start = end - windowSec;
    let first = 0;
    while (first < frames.length && frames[first].t < start) first++;
    const window = frames.slice(first);
    r.frames = window.length;
    if (window.length < 3) return r;

    const ev = EyeSignal.evaluate(window, p, 1);
    const pos = [], posA = [], posB = [];
    for (let i = 0; i < ev.count; i++) {
      if (!ev.valid[i]) continue;
      pos.push(ev.posDeg[i]);
      if (ev.eyeAValid[i]) posA.push(EyeSignal.toDegrees(window[i].eyeA.offsetPx, ev.medianIrisA, p.geometry));
      if (ev.eyeBValid[i]) posB.push(EyeSignal.toDegrees(window[i].eyeB.offsetPx, ev.medianIrisB, p.geometry));
    }
    r.validRatio = pos.length / window.length;
    if (pos.length >= 2) r.positionSdDeg = Stats.sampleSD(pos);
    if (posA.length >= 2) r.positionSdEyeADeg = Stats.sampleSD(posA);
    if (posB.length >= 2) r.positionSdEyeBDeg = Stats.sampleSD(posB);
    const irises = [];
    if (!Number.isNaN(ev.medianIrisA)) irises.push(ev.medianIrisA);
    if (!Number.isNaN(ev.medianIrisB)) irises.push(ev.medianIrisB);
    if (irises.length > 0) r.medianIrisPx = Stats.mean(irises);

    const w = WindowSignal.build(ev, start, end, fps, p.frameValidity);
    const m = OknClassifier.measure(w, p.okn);
    if (m.hasSpv) r.spvDegPerSec = m.spv;
    r.quickPhases = m.quickPhases;
    return r;
  }
}
