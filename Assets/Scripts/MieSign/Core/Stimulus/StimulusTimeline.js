// 試行の中の映像の状態（元: Core/Stimulus/StimulusTimeline.cs）。
// 出し入れは正弦の形でなめらかに変える。縞は出た瞬間から一定の速さで流れる。

import { StimulusMode, TrialKind } from '../Models/Enums.js';
import { StimulusPhase } from '../Models/Samples.js';

export function stimulusState(o) { return { phase: StimulusPhase.PreGray, contrast: 0, positionDeg: 0, ...o }; }

export const StimulusTimeline = {
  fade(t, durationSec, fadeSec) {
    if (t < 0 || t > durationSec) return 0;
    if (fadeSec <= 0) return 1;
    const a = Math.min(t, durationSec - t) / fadeSec;
    if (a >= 1) return 1;
    return 0.5 - 0.5 * Math.cos(Math.PI * a);
  },

  direction(kind) { return kind === TrialKind.Right ? 1 : kind === TrialKind.Left ? -1 : 0; },

  faceOffset(t, fp, edgeTargetDeg) {
    if (t <= fp.centerHoldSec) return 0;
    const u = (t - fp.centerHoldSec) / fp.moveSec;
    if (u >= 1) return edgeTargetDeg;
    return edgeTargetDeg * (1.0 - Math.cos(Math.PI * u)) * 0.5;
  },

  evaluate(mode, kind, tInTrial, p, faceEdgeTargetDeg) {
    const f = p.fixed;
    const t = tInTrial - f.preGraySec;
    if (t < 0) return stimulusState({ phase: StimulusPhase.PreGray });
    const st = stimulusState({ phase: StimulusPhase.Stimulus });
    const dir = StimulusTimeline.direction(kind);
    if (dir === 0 || t > f.stimulusSec) return st; // 映像なしの試行は灰色のまま
    if (mode === StimulusMode.Grating) {
      st.contrast = StimulusTimeline.fade(t, f.stimulusSec, p.stimulus.grating.fadeInOutSec);
      st.positionDeg = dir * p.stimulus.grating.speedDegPerSec * t;
    } else {
      const fp = p.stimulus.face;
      st.contrast = StimulusTimeline.fade(t, f.stimulusSec, fp.fadeInOutSec);
      st.positionDeg = dir * StimulusTimeline.faceOffset(t, fp, faceEdgeTargetDeg);
    }
    return st;
  },
};

/** 中止のとき、動きをすぐ止めて 0.2 秒かけて灰色にする。 */
export class StimulusFreeze {
  static FadeSec = 0.2;

  constructor(startT, from) {
    this.startT = startT;
    this.from = { ...from };
  }

  evaluate(t) {
    const u = (t - this.startT) / StimulusFreeze.FadeSec;
    const k = u <= 0 ? 1 : u >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * u);
    return stimulusState({ phase: StimulusPhase.Aborted, contrast: this.from.contrast * k, positionDeg: this.from.positionDeg });
  }

  isGray(t) { return t - this.startT >= StimulusFreeze.FadeSec || this.from.contrast <= 0; }
}
