// コマごとの目の位置（度）と、コマが有効かどうか（元: Core/Signal/EyeSignal.cs）。
// 虹彩の幅を 11.7mm とみなして長さに直し、回転半径で割って asin をとる。両目を平均し、片目が無効ならもう片方だけ。

import { Stats } from '../Util/Stats.js';
import { FrameInvalidReason } from '../Models/Enums.js';

export class FrameEvaluation {
  constructor(n) {
    this.t = new Array(n).fill(0);
    this.posDeg = new Array(n).fill(NaN);   // 両目の平均（片目が無効ならもう片方）。無効は NaN
    this.valid = new Array(n).fill(false);
    this.reason = new Array(n).fill(FrameInvalidReason.None);
    this.eyeAValid = new Array(n).fill(false);
    this.eyeBValid = new Array(n).fill(false);
    this.bothEyesClosed = new Array(n).fill(false);
    this.medianIrisA = NaN;
    this.medianIrisB = NaN;
  }

  get count() { return this.t.length; }
}

export const EyeSignal = {
  evaluate(frames, p, subjectRightSign, scaleSegments = null) {
    if (subjectRightSign !== 1 && subjectRightSign !== -1) throw new RangeError('subjectRightSign は +1 か -1');
    const n = frames.length;
    const fv = p.frameValidity;
    const ev = new FrameEvaluation(n);

    // 計測全体の虹彩の幅の中央値（顔があり、目が開いていて、顔の向きが許容内のコマ）
    const irisA = [], irisB = [];
    for (let i = 0; i < n; i++) {
      const f = frames[i];
      if (!f.faceFound || Math.abs(f.yawDeg) > fv.maxHeadYawDeg) continue;
      if (eyeUsable(f.eyeA, fv)) irisA.push(f.eyeA.irisWidthPx);
      if (eyeUsable(f.eyeB, fv)) irisB.push(f.eyeB.irisWidthPx);
    }
    ev.medianIrisA = Stats.median(irisA);
    ev.medianIrisB = Stats.median(irisB);

    // 換算に使う虹彩の幅：試行の区間ごとの中央値（無ければ計測全体の中央値）
    const scaleA = new Array(n).fill(ev.medianIrisA);
    const scaleB = new Array(n).fill(ev.medianIrisB);

    const eyeAOk = new Array(n), eyeBOk = new Array(n);
    for (let i = 0; i < n; i++) {
      const f = frames[i];
      eyeAOk[i] = f.faceFound && eyeUsable(f.eyeA, fv) && withinMedian(f.eyeA.irisWidthPx, ev.medianIrisA, fv.irisWidthMaxDeviationFromMedian);
      eyeBOk[i] = f.faceFound && eyeUsable(f.eyeB, fv) && withinMedian(f.eyeB.irisWidthPx, ev.medianIrisB, fv.irisWidthMaxDeviationFromMedian);
    }

    if (scaleSegments) {
      for (const seg of scaleSegments) {
        const a = [], b = [];
        for (let i = 0; i < n; i++) {
          const t = frames[i].t;
          if (t < seg.startT || t > seg.endT) continue;
          if (eyeAOk[i]) a.push(frames[i].eyeA.irisWidthPx);
          if (eyeBOk[i]) b.push(frames[i].eyeB.irisWidthPx);
        }
        const ma = a.length >= 10 ? Stats.median(a) : ev.medianIrisA;
        const mb = b.length >= 10 ? Stats.median(b) : ev.medianIrisB;
        for (let i = 0; i < n; i++) {
          const t = frames[i].t;
          if (t < seg.startT || t > seg.endT) continue;
          scaleA[i] = ma;
          scaleB[i] = mb;
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const f = frames[i];
      ev.t[i] = f.t;
      ev.posDeg[i] = NaN;
      const closedA = f.eyeA.valid && !Number.isNaN(f.eyeA.blink) && f.eyeA.blink >= fv.blinkClosedThreshold;
      const closedB = f.eyeB.valid && !Number.isNaN(f.eyeB.blink) && f.eyeB.blink >= fv.blinkClosedThreshold;
      ev.bothEyesClosed[i] = f.faceFound && (closedA || !f.eyeA.valid) && (closedB || !f.eyeB.valid) && (closedA || closedB);

      if (!f.faceFound) { ev.reason[i] = FrameInvalidReason.NoFace; continue; }
      if (Math.abs(f.yawDeg) > fv.maxHeadYawDeg) { ev.reason[i] = FrameInvalidReason.HeadYaw; continue; }

      const okA = eyeAOk[i] && scaleA[i] > 0;
      const okB = eyeBOk[i] && scaleB[i] > 0;
      ev.eyeAValid[i] = okA;
      ev.eyeBValid[i] = okB;
      if (!okA && !okB) {
        if (closedA || closedB) ev.reason[i] = FrameInvalidReason.Blink;
        else if ((f.eyeA.valid && !withinMedian(f.eyeA.irisWidthPx, ev.medianIrisA, fv.irisWidthMaxDeviationFromMedian)) ||
                 (f.eyeB.valid && !withinMedian(f.eyeB.irisWidthPx, ev.medianIrisB, fv.irisWidthMaxDeviationFromMedian)))
          ev.reason[i] = FrameInvalidReason.IrisSizeOutlier;
        else ev.reason[i] = FrameInvalidReason.NoEyeData;
        continue;
      }

      let sum = 0, cnt = 0;
      if (okA) { sum += EyeSignal.toDegrees(f.eyeA.offsetPx, scaleA[i], p.geometry); cnt++; }
      if (okB) { sum += EyeSignal.toDegrees(f.eyeB.offsetPx, scaleB[i], p.geometry); cnt++; }
      ev.posDeg[i] = subjectRightSign * (sum / cnt);
      ev.valid[i] = true;
      ev.reason[i] = FrameInvalidReason.None;
    }
    return ev;
  },

  toDegrees(offsetPx, irisWidthPx, g) {
    const mm = offsetPx * g.irisDiameterMm / irisWidthPx;
    const s = Stats.clamp(mm / g.eyeRotationRadiusMm, -1.0, 1.0);
    return Math.asin(s) * 180.0 / Math.PI;
  },
};

function eyeUsable(e, fv) {
  if (!e.valid || !(e.irisWidthPx > 0) || Number.isNaN(e.offsetPx)) return false;
  if (!Number.isNaN(e.blink) && e.blink >= fv.blinkClosedThreshold) return false;
  return true;
}

function withinMedian(v, median, maxDev) {
  if (Number.isNaN(median) || median <= 0) return false;
  return Math.abs(v - median) / median <= maxDev;
}
