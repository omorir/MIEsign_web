// 計測の解析（元: Core/Analysis/SessionAnalyzer.cs）。保存したコマの記録と試行の時刻だけを入力にする。
// 同じ入力からはいつも同じ結果になる。

import { Stats } from '../Util/Stats.js';
import { roundHalfEven } from '../Util/MathUtil.js';
import { StimulusMode, TrialKind, TrialOutcome, FrameInvalidReason } from '../Models/Enums.js';
import { EyeSignal } from '../Signal/EyeSignal.js';
import { WindowSignal } from '../Signal/WindowSignal.js';
import { OknClassifier } from '../Classification/OknClassifier.js';
import { PursuitClassifier } from '../Classification/PursuitClassifier.js';
import { SessionJudge } from '../Judgment/SessionJudge.js';
import { TrialScheduler } from '../Randomization/TrialScheduler.js';

/**
 * 入力: { params, mode, subjectRightSign(-1), frames, trials, cameraHorizontalFovDeg(NaN), imageWidthPx(0) }
 */
export class SessionAnalysisInput {
  constructor(o = {}) {
    this.params = null;
    this.mode = StimulusMode.Grating;
    this.subjectRightSign = -1;
    this.frames = [];
    this.trials = [];
    this.cameraHorizontalFovDeg = NaN;
    this.imageWidthPx = 0;
    Object.assign(this, o);
  }
}

export class TrialAnalysis {
  constructor(o = {}) {
    this.index = 0;
    this.kind = TrialKind.Blank;
    this.outcome = TrialOutcome.Left; // C# の既定値（最初の値）
    this.validFrameRatio = 0;
    this.slowPhaseVelocity = NaN;
    this.quickPhases = 0;
    this.quickPositive = 0;
    this.quickNegative = 0;
    this.displacement = NaN;
    this.kendallTau = NaN;
    this.attempts = 1;
    this.onsetT = 0;
    Object.assign(this, o);
  }

  get matched() { return SessionJudge.isMatch(this.kind, this.outcome); }
}

export class QualitySummary {
  constructor() {
    this.totalFrames = 0;
    this.validFrameRatio = 0;
    this.eyesOpenRatio = 0;
    this.medianDistanceCm = NaN;
    this.measuredFps = 0;
    this.droppedFrames = 0;
    this.headMotionPercent = 0;
    this.mostCommonInvalidReason = FrameInvalidReason.None;
  }
}

export class SessionAnalysisResult {
  static Version = 'core-1.0.0';

  constructor() {
    this.analyzerVersion = SessionAnalysisResult.Version;
    this.trials = [];
    this.threshold = 0;
    this.thresholdFromBaseline = false;
    this.baselineBlankTrials = 0;
    this.judgment = null;
    this.quality = null;
  }
}

/** C# の double.CompareTo と同じ（NaN はいちばん小さい）。 */
function compareDouble(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  if (a === b) return 0;
  const na = Number.isNaN(a), nb = Number.isNaN(b);
  return na ? (nb ? 0 : -1) : 1;
}

export const SessionAnalyzer = {
  analyze(input) {
    const p = input.params;
    if (!p) throw new TypeError('params がありません');
    validateTrials(input.trials, p);

    // 時刻の順にそろえる（同じ時刻は元の順）
    const frames = [...input.frames];
    const order = frames.map((_, i) => i);
    order.sort((a, b) => { const c = compareDouble(frames[a].t, frames[b].t); return c !== 0 ? c : a - b; });
    const sorted = order.map(i => frames[i]);

    const ev = EyeSignal.evaluate(sorted, p, input.subjectRightSign, input.trials);
    const { fps, dropped } = SessionAnalyzer.measureFps(ev.t);

    const trials = [...input.trials].sort((a, b) => a.index - b.index);

    const result = new SessionAnalysisResult();
    const windows = [];
    for (const t of trials) {
      let start, end;
      if (input.mode === StimulusMode.Grating) {
        start = t.onsetT + p.window.oknStartAfterOnsetSec;
        end = t.onsetT + p.fixed.stimulusSec;
      } else {
        start = t.onsetT + p.window.pursuitStartSec;
        end = t.onsetT + p.window.pursuitEndSec;
      }
      windows.push(WindowSignal.build(ev, start, end, fps, p.frameValidity));
      result.trials.push(new TrialAnalysis({ index: t.index, kind: t.kind, attempts: t.attempts, onsetT: t.onsetT }));
    }

    for (let i = 0; i < trials.length; i++) result.trials[i].validFrameRatio = windows[i].validRatio;

    if (input.mode === StimulusMode.Grating) classifyOkn(result, windows, p);
    else classifyPursuit(result, windows, p);

    const kinds = result.trials.map(t => t.kind);
    const outcomes = result.trials.map(t => t.outcome);
    result.judgment = SessionJudge.judge(kinds, outcomes, p);
    result.quality = quality(sorted, ev, trials, windows, fps, dropped, input, p);
    return result;
  },

  /** コマの時刻から毎秒のコマ数（間隔の中央値から）と落ちたコマの数を求める。{ fps, dropped }。 */
  measureFps(t) {
    let dropped = 0;
    const dts = [];
    for (let i = 1; i < t.length; i++) { const d = t[i] - t[i - 1]; if (d > 0) dts.push(d); }
    if (dts.length === 0) return { fps: 0, dropped: 0 };
    const med = Stats.median(dts);
    for (const d of dts) if (d > 1.5 * med) dropped += Math.max(1, roundHalfEven(d / med) - 1);
    return { fps: med > 0 ? 1.0 / med : 0, dropped };
  },
};

function classifyOkn(r, windows, p) {
  const metrics = new Array(windows.length);
  const validBlank = [];
  for (let i = 0; i < windows.length; i++) {
    metrics[i] = OknClassifier.measure(windows[i], p.okn);
    const t = r.trials[i];
    t.slowPhaseVelocity = metrics[i].spv;
    t.quickPhases = metrics[i].quickPhases;
    t.quickPositive = metrics[i].quickPositive;
    t.quickNegative = metrics[i].quickNegative;
    if (t.kind === TrialKind.Blank && windows[i].validRatio >= p.minValidFrameRatio) validBlank.push(metrics[i]);
  }
  const th = OknClassifier.threshold(validBlank, p.okn);
  r.threshold = th.threshold; r.thresholdFromBaseline = th.fromBaseline; r.baselineBlankTrials = th.usedCount;
  for (let i = 0; i < windows.length; i++) {
    const t = r.trials[i];
    t.outcome = windows[i].validRatio < p.minValidFrameRatio
      ? TrialOutcome.Invalid
      : OknClassifier.classify(metrics[i], r.threshold, p.okn);
  }
}

function classifyPursuit(r, windows, p) {
  const metrics = new Array(windows.length);
  const validBlank = [];
  for (let i = 0; i < windows.length; i++) {
    metrics[i] = PursuitClassifier.measure(windows[i], p.window.pursuitEdgeMedianWindowSec);
    const t = r.trials[i];
    t.displacement = metrics[i].displacement;
    t.kendallTau = metrics[i].tau;
    if (t.kind === TrialKind.Blank && windows[i].validRatio >= p.minValidFrameRatio) validBlank.push(metrics[i]);
  }
  const th = PursuitClassifier.threshold(validBlank, p.pursuit);
  r.threshold = th.threshold; r.thresholdFromBaseline = th.fromBaseline; r.baselineBlankTrials = th.usedCount;
  for (let i = 0; i < windows.length; i++) {
    const t = r.trials[i];
    t.outcome = windows[i].validRatio < p.minValidFrameRatio
      ? TrialOutcome.Invalid
      : PursuitClassifier.classify(metrics[i], r.threshold, p.pursuit);
  }
}

function validateTrials(trials, p) {
  if (!trials || trials.length !== p.fixed.totalTrials)
    throw new RangeError('試行の数が ' + p.fixed.totalTrials + ' ではありません');
  const kinds = new Array(trials.length);
  const seen = new Array(trials.length).fill(false);
  for (const t of trials) {
    if (t.index < 0 || t.index >= trials.length || seen[t.index]) throw new RangeError('試行の番号が正しくありません');
    if (!t.completed) throw new RangeError('最後まで通していない試行があります（番号 ' + t.index + '）');
    seen[t.index] = true;
    kinds[t.index] = t.kind;
  }
  TrialScheduler.validate(kinds, p.fixed);
}

const REASONS = Object.keys(FrameInvalidReason); // 宣言順（None が 0）

function quality(frames, ev, trials, windows, fps, dropped, input, p) {
  const q = new QualitySummary();
  q.totalFrames = frames.length; q.measuredFps = fps; q.droppedFrames = dropped;
  let valid = 0, face = 0, closed = 0;
  const reasons = new Array(REASONS.length).fill(0);
  const cx = [];
  const tFirst = trials.length > 0 ? trials[0].startT : -Infinity;
  const tLast = trials.length > 0 ? trials[trials.length - 1].endT : Infinity;
  let inRange = 0;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].t < tFirst || frames[i].t > tLast) continue;
    inRange++;
    if (ev.valid[i]) valid++; else reasons[REASONS.indexOf(ev.reason[i])]++;
    if (frames[i].faceFound) {
      face++;
      if (ev.bothEyesClosed[i]) closed++;
      cx.push(frames[i].faceCenterX);
    }
  }
  q.validFrameRatio = inRange > 0 ? valid / inRange : 0;
  q.eyesOpenRatio = face > 0 ? 1.0 - closed / face : 0;
  q.headMotionPercent = cx.length >= 2 ? Stats.sampleSD(cx) * 100.0 : 0;
  let best = 0; // reasons[0]（None）は数えないので 0 のまま
  for (let k = 1; k < reasons.length; k++) if (reasons[k] > reasons[best]) best = k;
  q.mostCommonInvalidReason = REASONS[best];

  // 推定した距離：焦点距離（px）× 虹彩の幅（mm）÷ 虹彩の幅（px）
  if (!Number.isNaN(input.cameraHorizontalFovDeg) && input.imageWidthPx > 0) {
    const fpx = (input.imageWidthPx * 0.5) / Math.tan(input.cameraHorizontalFovDeg * 0.5 * Math.PI / 180.0);
    const irises = [];
    if (!Number.isNaN(ev.medianIrisA)) irises.push(ev.medianIrisA);
    if (!Number.isNaN(ev.medianIrisB)) irises.push(ev.medianIrisB);
    if (irises.length > 0) q.medianDistanceCm = fpx * p.geometry.irisDiameterMm / Stats.mean(irises) / 10.0;
  }
  return q;
}
