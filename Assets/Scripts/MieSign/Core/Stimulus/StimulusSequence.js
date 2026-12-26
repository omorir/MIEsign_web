// 30 試行の並びと時刻の対応（元: Core/Stimulus/StimulusSequence.cs）。

import { StimulusPhase } from '../Models/Samples.js';

export class StimulusSequence {
  constructor(trials, initialGraySec, f) {
    if (!trials || trials.length === 0) throw new RangeError('試行がありません。');
    if (initialGraySec < 0) throw new RangeError('開始前の灰色の長さが不正です。');
    this.trials = Object.freeze([...trials]);
    this.initialGraySec = initialGraySec;
    this.trialSec = f.trialDurationSec;
    this.preGraySec = f.preGraySec;
    this.stimulusSec = f.stimulusSec;
  }

  get totalSec() { return this.initialGraySec + this.trials.length * this.trialSec; }

  trialStartTime(index) { return this.initialGraySec + index * this.trialSec; }

  /** 時刻 t（計測の始まりから）の位置。 */
  locate(t) {
    if (t < this.initialGraySec)
      return { trialIndex: -1, timeInTrial: t - this.initialGraySec, phase: StimulusPhase.InitialGray, finished: false };
    const u = t - this.initialGraySec;
    const i = Math.floor(u / this.trialSec);
    if (i >= this.trials.length)
      return { trialIndex: this.trials.length - 1, timeInTrial: this.trialSec, phase: StimulusPhase.Finished, finished: true };
    const ti = u - i * this.trialSec;
    return { trialIndex: i, timeInTrial: ti, phase: ti < this.preGraySec ? StimulusPhase.PreGray : StimulusPhase.Stimulus, finished: false };
  }
}
