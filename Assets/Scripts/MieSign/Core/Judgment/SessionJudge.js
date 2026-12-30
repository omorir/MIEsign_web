// 計測の判定（元: Core/Judgment/SessionJudge.cs）。
// 有効試行が 16 回未満なら「測定できず」。向きのある 20 試行のうち 15 回以上一致すれば「一致あり」。

import { TrialKind, TrialOutcome, SessionResult, UnmeasurableReason } from '../Models/Enums.js';

export class SessionJudgment {
  constructor() {
    this.result = SessionResult.Matched; // C# の既定値（最初の値）。judge で必ず決める
    this.reason = UnmeasurableReason.None;
    this.matches = 0;
    this.validDirectional = 0;
    this.directionalTotal = 0;
    this.blankDirectional = 0;
    this.validBlank = 0;
  }
}

export const SessionJudge = {
  judge(kinds, outcomes, p) {
    if (kinds.length !== outcomes.length) throw new RangeError('試行の数が合いません');
    const j = new SessionJudgment();
    for (let i = 0; i < kinds.length; i++) {
      const k = kinds[i];
      const o = outcomes[i];
      if (k === TrialKind.Blank) {
        if (o !== TrialOutcome.Invalid) j.validBlank++;
        if (o === TrialOutcome.Left || o === TrialOutcome.Right) j.blankDirectional++;
        continue;
      }
      j.directionalTotal++;
      if (o !== TrialOutcome.Invalid) j.validDirectional++;
      if (SessionJudge.isMatch(k, o)) j.matches++;
    }
    if (j.directionalTotal !== p.fixed.directionalTrials)
      throw new Error('向きのある試行が ' + p.fixed.directionalTrials + ' 回ではありません（' + j.directionalTotal + '）');

    if (j.validDirectional < p.session.minValidDirectionalTrials) {
      j.result = SessionResult.Unmeasurable;
      j.reason = UnmeasurableReason.TooFewValidTrials;
    } else {
      j.result = j.matches >= p.fixed.sessionMatchThreshold ? SessionResult.Matched : SessionResult.NotConfirmed;
      j.reason = UnmeasurableReason.None;
    }
    return j;
  },

  isMatch(k, o) {
    return (k === TrialKind.Left && o === TrialOutcome.Left) || (k === TrialKind.Right && o === TrialOutcome.Right);
  },
};
