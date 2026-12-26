// 計測の進行（元: Core/Flow/TrialRunner.cs）。
// 目を閉じた・顔が外れた状態が 3 秒続いたら灰色で止め、2 秒よい状態が続いたら同じ試行をやり直す。
// 止まった時間の合計が上限を超える・計測が長すぎる・コマ数が低い状態が続くと「測定できず」で止める。

import { UnmeasurableReason } from '../Models/Enums.js';
import { trialTiming } from '../Models/Samples.js';

export const RunPhase = Object.freeze({
  InitialGray: 'InitialGray', PreGray: 'PreGray', Stimulus: 'Stimulus', Paused: 'Paused', Finished: 'Finished', Stopped: 'Stopped',
});

export class RunState {
  constructor(phase = RunPhase.InitialGray, trialIndex = 0, attempt = 0, timeInTrial = 0) {
    this.phase = phase;
    this.trialIndex = trialIndex;
    this.attempt = attempt;
    this.timeInTrial = timeInTrial;
  }

  get over() { return this.phase === RunPhase.Finished || this.phase === RunPhase.Stopped; }
}

export class TrialRunner {
  constructor(seq, sp, startT, pauseEnabled = true, lowFpsEnabled = true) {
    if (!seq) throw new TypeError('seq がありません');
    if (!sp) throw new TypeError('sp がありません');
    this._seq = seq;
    this._sp = sp;
    this._pauseEnabled = pauseEnabled;
    this._lowFpsEnabled = lowFpsEnabled;
    this._attempts = new Array(seq.trials.length).fill(0);
    this._timings = [];

    this._phase = RunPhase.InitialGray;
    this._trial = -1;
    this._segmentStart = startT;
    this._badSince = NaN;
    this._goodSince = NaN;
    this._lowFpsSince = NaN;
    this._pauseStart = NaN;
    this._lastT = startT;

    this.startT = startT;
    this.endT = NaN;
    this.pauseCount = 0;
    this.completedPauseSec = 0;
    this.stopReason = UnmeasurableReason.None;
    this.aborted = false;
    this.state = this._makeState(startT);
  }

  get sequence() { return this._seq; }
  get phase() { return this._phase; }
  get timings() { return this._timings; }

  totalPauseSec(t) {
    return this.completedPauseSec + (this._phase === RunPhase.Paused ? Math.max(0, t - this._pauseStart) : 0);
  }

  update(t, eyesOk, fps) {
    if (this.state.over) return this.state;
    if (t < this._lastT) t = this._lastT;   // 時刻は戻さない
    this._lastT = t;
    const sp = this._sp;

    if (t - this.startT > sp.maxSessionDurationSec) return this._stop(t, UnmeasurableReason.Timeout);

    if (this._lowFpsEnabled && !Number.isNaN(fps) && fps < sp.lowFpsAbortBelowFps) {
      if (Number.isNaN(this._lowFpsSince)) this._lowFpsSince = t;
      if (t - this._lowFpsSince >= sp.lowFpsAbortForSec) return this._stop(t, UnmeasurableReason.LowFrameRate);
    } else {
      this._lowFpsSince = NaN;
    }

    if (this._phase === RunPhase.Paused) {
      if (this.totalPauseSec(t) > sp.maxTotalPauseSec) return this._stop(t, UnmeasurableReason.EyesClosedTooLong);
      if (eyesOk) {
        if (Number.isNaN(this._goodSince)) this._goodSince = t;
      } else {
        this._goodSince = NaN;
      }
      if (Number.isNaN(this._goodSince) || t - this._goodSince < sp.resumeAfterConditionsRestoredSec)
        return (this.state = this._makeState(t));

      const resumeT = this._goodSince + sp.resumeAfterConditionsRestoredSec;
      this.completedPauseSec += resumeT - this._pauseStart;
      this._pauseStart = NaN;
      this._goodSince = NaN;
      this._badSince = NaN;
      this._resume(resumeT);
    } else if (this._pauseEnabled) {
      if (!eyesOk) {
        if (Number.isNaN(this._badSince)) this._badSince = t;
      } else {
        this._badSince = NaN;
      }
      if (!Number.isNaN(this._badSince) && t - this._badSince >= sp.pauseAfterEyesClosedOrFaceLostSec) {
        const pauseT = this._badSince + sp.pauseAfterEyesClosedOrFaceLostSec;
        this._advance(pauseT);
        if (this._phase !== RunPhase.Finished) {
          this._phase = RunPhase.Paused;
          this._pauseStart = pauseT;
          this._goodSince = NaN;
          this.pauseCount++;
          if (this.totalPauseSec(t) > sp.maxTotalPauseSec) return this._stop(t, UnmeasurableReason.EyesClosedTooLong);
        }
        return (this.state = this._makeState(t));
      }
    }

    this._advance(t);
    return (this.state = this._makeState(t));
  }

  abort(t) {
    if (this.state.over) return this.state;
    this.aborted = true;
    return this._stop(Math.max(t, this._lastT), UnmeasurableReason.None);
  }

  _advance(t) {
    const seq = this._seq;
    while (this._phase !== RunPhase.Finished && this._phase !== RunPhase.Stopped && this._phase !== RunPhase.Paused) {
      if (this._trial < 0) {
        const end = this._segmentStart + seq.initialGraySec;
        if (t < end) {
          this._phase = RunPhase.InitialGray;
          return;
        }
        this._startTrial(0, end);
      } else {
        const end = this._segmentStart + seq.trialSec;
        if (t < end) {
          this._phase = t - this._segmentStart < seq.preGraySec ? RunPhase.PreGray : RunPhase.Stimulus;
          return;
        }
        this._completeTrial();
        if (this._trial + 1 >= seq.trials.length) {
          this._phase = RunPhase.Finished;
          this.endT = end;
          return;
        }
        this._startTrial(this._trial + 1, end);
      }
    }
  }

  _resume(resumeT) {
    if (this._trial < 0) {
      this._segmentStart = resumeT;
      this._phase = RunPhase.InitialGray;
      return;
    }
    if (this._sp.retryPausedTrialWithSameDirection) {
      this._startTrial(this._trial, resumeT);
      return;
    }
    // やり直さない設定のときは、止まった試行を通さなかったものとして次へ進む
    if (this._trial + 1 >= this._seq.trials.length) {
      this._phase = RunPhase.Finished;
      this.endT = resumeT;
      return;
    }
    this._startTrial(this._trial + 1, resumeT);
  }

  _startTrial(index, at) {
    this._trial = index;
    this._attempts[index]++;
    this._segmentStart = at;
    this._phase = RunPhase.PreGray;
    const timing = trialTiming({
      index,
      kind: this._seq.trials[index],
      attempts: this._attempts[index],
      startT: at,
      onsetT: at + this._seq.preGraySec,
      endT: at + this._seq.trialSec,
      completed: false,
    });
    // やり直した試行は、最後に通した回の時刻だけを残す
    const n = this._timings.length;
    if (n > 0 && this._timings[n - 1].index === index) this._timings[n - 1] = timing;
    else this._timings.push(timing);
  }

  _completeTrial() {
    const n = this._timings.length;
    if (n === 0) return;
    this._timings[n - 1] = { ...this._timings[n - 1], completed: true };
  }

  _stop(t, reason) {
    if (this._phase === RunPhase.Paused && !Number.isNaN(this._pauseStart)) {
      this.completedPauseSec += Math.max(0, t - this._pauseStart);
      this._pauseStart = NaN;
    }
    this._phase = RunPhase.Stopped;
    this.stopReason = reason;
    this.endT = t;
    return (this.state = this._makeState(t));
  }

  _makeState(t) {
    const inTrial = this._trial >= 0 && (this._phase === RunPhase.PreGray || this._phase === RunPhase.Stimulus);
    return new RunState(
      this._phase,
      this._trial,
      this._trial >= 0 ? this._attempts[this._trial] : 0,
      inTrial ? t - this._segmentStart : NaN,
    );
  }
}
