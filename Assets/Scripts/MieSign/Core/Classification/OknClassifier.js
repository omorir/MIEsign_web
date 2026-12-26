// 縞模様の試行の向き（視運動性眼振）（元: Core/Classification/OknClassifier.cs）。

import { Stats } from '../Util/Stats.js';
import { TrialOutcome } from '../Models/Enums.js';

export class OknMetrics {
  constructor() {
    this.hasSpv = false;
    this.spv = NaN;
    this.quickPhases = 0;
    this.quickPositive = 0;   // 右向きの速い戻り
    this.quickNegative = 0;   // 左向きの速い戻り
    this.samplesUsed = 0;
    this.samplesExcluded = 0;
  }
}

export const OknClassifier = {
  RatioTolerance: 1e-3,

  measure(w, p) {
    const m = new OknMetrics();
    const masks = [];

    // 1回目：速い動き（毎秒 firstPass 度を超える）を前後ごと除く
    for (const seg of w.segments) {
      const ex = new Array(seg.length).fill(false);
      for (let i = 0; i < seg.length; i++)
        if (Math.abs(seg.v[i]) > p.firstPassSaccadeDegPerSec) pad(seg.t, ex, i, p.firstPassPadMs / 1000.0);
      masks.push(ex);
    }

    // 2回目：窓全体の残りの点の「速さ」の 平均＋k×標準偏差 を超える点を前後ごと除く
    const speeds = [];
    for (let s = 0; s < w.segments.length; s++) {
      const seg = w.segments[s];
      for (let i = 0; i < seg.length; i++) if (!masks[s][i]) speeds.push(Math.abs(seg.v[i]));
    }
    if (speeds.length >= 2) {
      const thr = Stats.mean(speeds) + p.secondPassSD * Stats.sampleSD(speeds);
      for (let s = 0; s < w.segments.length; s++) {
        const seg = w.segments[s];
        const hit = [];
        for (let i = 0; i < seg.length; i++) if (!masks[s][i] && Math.abs(seg.v[i]) > thr) hit.push(i);
        for (const i of hit) pad(seg.t, masks[s], i, p.secondPassPadMs / 1000.0);
      }
    }

    const keptV = [];
    for (let s = 0; s < w.segments.length; s++) {
      const seg = w.segments[s];
      const ex = masks[s];
      let i = 0;
      while (i < seg.length) {
        if (!ex[i]) { keptV.push(seg.v[i]); m.samplesUsed++; i++; continue; }
        // ひとまとまりの除いた区間 ＝ 速い戻り1回。向きは区間の中でいちばん速い点の向き
        let j = i;
        let peak = 0;
        while (j < seg.length && ex[j]) {
          if (Math.abs(seg.v[j]) > Math.abs(peak)) peak = seg.v[j];
          m.samplesExcluded++;
          j++;
        }
        if (peak > 0) { m.quickPhases++; m.quickPositive++; }
        else if (peak < 0) { m.quickPhases++; m.quickNegative++; }
        i = j;
      }
    }

    if (keptV.length > 0) {
      m.hasSpv = true;
      m.spv = Stats.mean(keptV);
    }
    return m;
  },

  classify(m, spvThreshold, p) {
    if (!m.hasSpv) return TrialOutcome.NoMovement;
    if (Math.abs(m.spv) < spvThreshold) return TrialOutcome.NoMovement;
    if (m.quickPhases < p.minQuickPhases) return TrialOutcome.NoMovement;
    const opposite = m.spv > 0 ? m.quickNegative : m.quickPositive;
    const ratio = opposite / m.quickPhases;
    if (ratio < p.minOppositeQuickPhaseRatio - OknClassifier.RatioTolerance) return TrialOutcome.NoMovement;
    return m.spv > 0 ? TrialOutcome.Right : TrialOutcome.Left;
  },

  /** 映像なしの有効な試行から閾値を作る。{ threshold, fromBaseline, usedCount }。 */
  threshold(validBlank, p) {
    const vals = [];
    for (const b of validBlank) if (b.hasSpv) vals.push(Math.abs(b.spv));
    const usedCount = vals.length;
    if (vals.length >= p.minValidBlankTrialsForBaseline) {
      return {
        threshold: Math.max(p.minSlowPhaseVelocityDegPerSec, Stats.mean(vals) + p.baselineFromBlankTrialsSD * Stats.sampleSD(vals)),
        fromBaseline: true, usedCount,
      };
    }
    return { threshold: Math.max(p.minSlowPhaseVelocityDegPerSec, p.fallbackSlowPhaseVelocityDegPerSec), fromBaseline: false, usedCount };
  },
};

function pad(t, ex, center, padSec) {
  const t0 = t[center] - padSec, t1 = t[center] + padSec;
  for (let k = center; k >= 0 && t[k] >= t0 - 1e-12; k--) ex[k] = true;
  for (let k = center; k < t.length && t[k] <= t1 + 1e-12; k++) ex[k] = true;
}
