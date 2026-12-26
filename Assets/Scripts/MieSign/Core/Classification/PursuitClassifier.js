// 自分の顔の試行の向き（目で追う動き）（元: Core/Classification/PursuitClassifier.cs）。

import { Stats } from '../Util/Stats.js';
import { TrialOutcome } from '../Models/Enums.js';

export class PursuitMetrics {
  constructor() { this.ok = false; this.displacement = NaN; this.tau = NaN; }
}

export const PursuitClassifier = {
  measure(w, edgeSec) {
    const m = new PursuitMetrics();
    const times = [], pos = [];
    for (const seg of w.segments)
      for (let i = 0; i < seg.length; i++) { times.push(seg.t[i]); pos.push(seg.x[i]); }
    if (times.length < 2) return m;

    const head = [], tail = [];
    for (let i = 0; i < times.length; i++) {
      if (times[i] <= w.start + edgeSec) head.push(pos[i]);
      if (times[i] >= w.end - edgeSec) tail.push(pos[i]);
    }
    if (head.length === 0 || tail.length === 0) return m;
    m.ok = true;
    m.displacement = Stats.median(tail) - Stats.median(head);
    m.tau = Stats.kendallTauB(times, pos);
    return m;
  },

  classify(m, displacementThreshold, p) {
    if (!m.ok) return TrialOutcome.Invalid;
    if (Number.isNaN(m.tau) || Math.abs(m.displacement) < displacementThreshold) return TrialOutcome.NoMovement;
    if (Math.abs(m.tau) < p.minAbsKendallTau) return TrialOutcome.NoMovement;
    if (Math.sign(m.tau) !== Math.sign(m.displacement)) return TrialOutcome.NoMovement;
    return m.displacement > 0 ? TrialOutcome.Right : TrialOutcome.Left;
  },

  /** { threshold, fromBaseline, usedCount }。 */
  threshold(validBlank, p) {
    const vals = [];
    for (const b of validBlank) if (b.ok) vals.push(Math.abs(b.displacement));
    const usedCount = vals.length;
    if (vals.length >= p.minValidBlankTrialsForBaseline) {
      return {
        threshold: Math.max(p.minDisplacementDeg, Stats.mean(vals) + p.baselineFromBlankTrialsSD * Stats.sampleSD(vals)),
        fromBaseline: true, usedCount,
      };
    }
    return { threshold: Math.max(p.minDisplacementDeg, p.fallbackMinDisplacementDeg), fromBaseline: false, usedCount };
  },
};
