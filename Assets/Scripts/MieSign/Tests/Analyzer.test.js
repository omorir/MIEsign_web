// 人工の計測データを、解析から計測の判定まで通して確かめる（元: Tests/EditMode/AnalyzerTests.cs）。

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, TestRandom, near, utc } from './TestSupport.js';
import { SyntheticSession, EyeResponse } from './SyntheticSession.js';
import { SessionAnalyzer, SessionAnalysisInput } from '../Core/Analysis/SessionAnalyzer.js';
import { CsvFiles } from '../Core/IO/CsvFiles.js';
import { MeasurementRecord } from '../Core/Models/Records.js';
import { TrialKind, StimulusMode, SessionResult, UnmeasurableReason, FrameInvalidReason } from '../Core/Models/Enums.js';
import { TrialScheduler } from '../Core/Randomization/TrialScheduler.js';

function record(r) {
  const m = new MeasurementRecord({
    id: 'x', subjectId: 's', startUtc: utc(2026, 12, 25), endUtc: utc(2026, 12, 25, 0, 5), startLocalDate: '2026-12-25', seriesKey: 'k',
  });
  m.applyAnalysis(r);
  return m.toJson();
}

describe('SessionAnalyzerTests', () => {
  let p, schedule;
  beforeEach(() => {
    p = TestSupport.params();
    schedule = TrialScheduler.create(p.fixed, new TestRandom(20261225));
  });

  const session = (o = {}) => Object.assign(new SyntheticSession(p, schedule), o).build();

  const analyze = (s, mode = StimulusMode.Grating, sign = null) => SessionAnalyzer.analyze(new SessionAnalysisInput({
    params: p, mode, subjectRightSign: sign ?? s.subjectRightSign, frames: s.frames, trials: s.trials,
    cameraHorizontalFovDeg: 70, imageWidthPx: 1280,
  }));

  function directionalIndices() {
    const list = [];
    for (let i = 0; i < schedule.length; i++) if (schedule[i] !== TrialKind.Blank) list.push(i);
    return list;
  }

  test('OknInStimulusDirection_IsMatched', () => {
    const r = analyze(session());
    assert.equal(r.judgment.result, SessionResult.Matched);
    assert.equal(r.judgment.matches, 20);
    assert.equal(r.judgment.validDirectional, 20);
    assert.equal(r.judgment.blankDirectional, 0);
    assert.equal(r.thresholdFromBaseline, true);
    near(r.threshold, 2.0, 1e-9);
    for (const t of r.trials) assert.ok(t.validFrameRatio > 0.95, '試行 ' + t.index);
    near(r.quality.measuredFps, 60.0, 0.01);
    assert.equal(r.quality.droppedFrames, 0);
  });

  test('NoEyeMovement_IsNotConfirmed', () => {
    const r = analyze(session({ response: () => EyeResponse.None }));
    assert.equal(r.judgment.result, SessionResult.NotConfirmed);
    assert.equal(r.judgment.matches, 0);
    assert.equal(r.judgment.validDirectional, 20);
  });

  test('WrongLeftRightSign_GivesNoMatches', () => {
    // 左右の対応を取り違えると、すべて逆向きになる（V-01 で確かめる理由）
    const s = session();
    const r = analyze(s, StimulusMode.Grating, -s.subjectRightSign);
    assert.equal(r.judgment.matches, 0);
    assert.equal(r.judgment.result, SessionResult.NotConfirmed);
  });

  test('FaceLostInFiveDirectionalTrials_IsUnmeasurable', () => {
    const lost = new Set(directionalIndices().slice(0, 5));
    const r = analyze(session({ response: (i, k) => (lost.has(i) ? EyeResponse.FaceLost : SyntheticSession.oknFor(k)) }));
    assert.equal(r.judgment.validDirectional, 15);
    assert.equal(r.judgment.matches, 15);
    assert.equal(r.judgment.result, SessionResult.Unmeasurable);
    assert.equal(r.judgment.reason, UnmeasurableReason.TooFewValidTrials);
    assert.equal(r.quality.mostCommonInvalidReason, FrameInvalidReason.NoFace);
  });

  test('FaceLostInFourDirectionalTrials_IsMatched', () => {
    const lost = new Set(directionalIndices().slice(0, 4));
    const r = analyze(session({ response: (i, k) => (lost.has(i) ? EyeResponse.FaceLost : SyntheticSession.oknFor(k)) }));
    assert.equal(r.judgment.validDirectional, 16);
    assert.equal(r.judgment.matches, 16);
    assert.equal(r.judgment.result, SessionResult.Matched);
  });

  test('EyesClosed_IsUnmeasurableWithBlinkReason', () => {
    const closed = new Set(directionalIndices().slice(0, 8));
    const r = analyze(session({ response: (i, k) => (closed.has(i) ? EyeResponse.EyesClosed : SyntheticSession.oknFor(k)) }));
    assert.equal(r.judgment.result, SessionResult.Unmeasurable);
    assert.equal(r.quality.mostCommonInvalidReason, FrameInvalidReason.Blink);
    assert.ok(r.quality.eyesOpenRatio < 0.8);
  });

  test('FewValidBlankTrials_UseStricterFallback', () => {
    let blanksLost = 0;
    const r = analyze(session({
      response: (i, k) => {
        if (k === TrialKind.Blank && blanksLost < 5) { blanksLost++; return EyeResponse.FaceLost; }
        return SyntheticSession.oknFor(k);
      },
    }));
    assert.equal(r.thresholdFromBaseline, false);
    assert.equal(r.baselineBlankTrials, 5);
    near(r.threshold, 3.0, 1e-12);
    assert.equal(r.judgment.result, SessionResult.Matched, '毎秒8度の眼振は予備の閾値（毎秒3度）でも通る');
  });

  test('PursuitOfFace_IsMatched', () => {
    const r = analyze(session({ response: (i, k) => SyntheticSession.pursuitFor(k) }), StimulusMode.Face);
    assert.equal(r.judgment.result, SessionResult.Matched);
    assert.equal(r.judgment.matches, 20);
    near(r.threshold, 3.0, 1e-9);
  });

  test('EstimatedDistance_FromIrisWidth', () => {
    const r = analyze(session());
    const fpx = 640.0 / Math.tan(35.0 * Math.PI / 180.0);
    near(r.quality.medianDistanceCm, fpx * 11.7 / 30.0 / 10.0, 1e-6);
  });

  test('SameInput_GivesSameRecord', () => {
    const s = session({ noiseDeg: 0.08 });
    assert.equal(record(analyze(s)), record(analyze(s)));
  });

  test('ShuffledFrameOrder_GivesSameResult', () => {
    const s = session();
    const expected = record(analyze(s));
    const shuffled = [...s.frames];
    const rng = new TestRandom(3);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = rng.nextInt(i + 1);
      const tmp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = tmp;
    }
    const r = SessionAnalyzer.analyze(new SessionAnalysisInput({
      params: p, mode: StimulusMode.Grating, subjectRightSign: s.subjectRightSign, frames: shuffled, trials: s.trials,
      cameraHorizontalFovDeg: 70, imageWidthPx: 1280,
    }));
    assert.equal(record(r), expected);
  });

  test('CsvRoundTrip_GivesSameResult', () => {
    const s = session({ noiseDeg: 0.05 });
    const expected = record(analyze(s));
    const frames = CsvFiles.readFrames(CsvFiles.framesToString(s.frames));
    const trials = CsvFiles.readTrials(CsvFiles.trialsToString(s.trials));
    assert.equal(frames.length, s.frames.length);
    const r = SessionAnalyzer.analyze(new SessionAnalysisInput({
      params: p, mode: StimulusMode.Grating, subjectRightSign: s.subjectRightSign, frames, trials,
      cameraHorizontalFovDeg: 70, imageWidthPx: 1280,
    }));
    assert.equal(record(r), expected);
  });

  test('IncompleteTrials_AreRejected', () => {
    const s = session();
    const trials = s.trials.map(t => ({ ...t }));
    trials[3].completed = false;
    assert.throws(() => SessionAnalyzer.analyze(new SessionAnalysisInput({
      params: p, mode: StimulusMode.Grating, subjectRightSign: -1, frames: s.frames, trials,
    })), RangeError);
    assert.throws(() => SessionAnalyzer.analyze(new SessionAnalysisInput({
      params: p, mode: StimulusMode.Grating, subjectRightSign: -1, frames: s.frames, trials: s.trials.slice(0, 29),
    })), RangeError);
  });
});
