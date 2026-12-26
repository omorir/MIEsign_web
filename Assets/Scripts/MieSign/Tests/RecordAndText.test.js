// JSON・記録・結果の文言（元: Tests/EditMode/RecordAndTextTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { utc, addHours } from './TestSupport.js';
import { parseJson, jsonAt, asDouble, asString, asBool, FormatError } from '../Core/Json/JsonValue.js';
import { JsonWriter } from '../Core/Json/JsonWriter.js';
import { CsvFiles } from '../Core/IO/CsvFiles.js';
import { SeriesJudge, SeriesState } from '../Core/Judgment/SeriesJudge.js';
import { MeasurementRecord, TrialRecord } from '../Core/Models/Records.js';
import { trialTiming, stimulusFrame, StimulusPhase } from '../Core/Models/Samples.js';
import {
  MeasurementKind, StimulusMode, SessionResult, UnmeasurableReason, AbortReason, FrameInvalidReason, DeviceOrientation,
  TrialKind, TrialOutcome, SeriesStatus,
} from '../Core/Models/Enums.js';
import { ResultTexts } from '../Core/Presentation/ResultTexts.js';

describe('JsonTests', () => {
  test('ParsesNestedValues', () => {
    const v = parseJson('\uFEFF{"a": {"b": [1, 2.5, -3e2]}, "s": "日本語\\n\\u3042", "t": true, "n": null}');
    assert.equal(asDouble(jsonAt(v, 'a.b')[1]), 2.5);
    assert.equal(asDouble(jsonAt(v, 'a.b')[2]), -300.0);
    assert.equal(asString(v.s), '日本語\nあ');
    assert.equal(asBool(v.t), true);
    assert.equal(v.n, null);
    assert.equal(v.missing, undefined);
  });

  test('RejectsBrokenJson', () => {
    assert.throws(() => parseJson('{"a": 1,}'), FormatError);
    assert.throws(() => parseJson('{"a": 1} x'), FormatError);
  });

  test('WriterRoundTripsNumbersExactly', () => {
    const w = new JsonWriter(false);
    w.beginObject().prop('x', 0.1 + 0.2).prop('nan', NaN).prop('s', '"引用"').endObject();
    const v = parseJson(w.toString());
    assert.equal(asDouble(v.x), 0.1 + 0.2);
    assert.equal(v.nan, null);
    assert.equal(asString(v.s), '"引用"');
  });
});

describe('RecordTests', () => {
  test('MeasurementRecord_JsonRoundTrip', () => {
    const m = new MeasurementRecord({
      id: '20261225-090000-ab12', subjectId: 'subj-1', kind: MeasurementKind.Real, mode: StimulusMode.Face,
      startUtc: utc(2026, 12, 25), endUtc: utc(2026, 12, 25, 0, 4, 30),
      startLocalDate: '2026-12-25', seriesKey: SeriesJudge.makeKey('iphone-17-pro', 'iPhone18,1', StimulusMode.Face, '1.1.0'),
      result: SessionResult.Unmeasurable, unmeasurableReason: UnmeasurableReason.TooFewValidTrials, abortReason: AbortReason.None,
      matches: 12, validDirectional: 14, blankDirectional: 2, threshold: 3.0, thresholdFromBaseline: true, baselineBlankTrials: 9,
      validFrameRatio: 0.61, eyesOpenRatio: 0.83, medianDistanceCm: NaN, measuredFps: 59.9, droppedFrames: 12,
      headMotionPercent: 1.5, mostCommonInvalidReason: FrameInvalidReason.Blink, pauseCount: 2, totalPauseSec: 14.5,
      paramsVersion: '1.1.0', deviceProfilesVersion: '1.1.0', deviceProfileId: 'iphone-17-pro', deviceModel: 'iPhone18,1',
      orientation: DeviceOrientation.LandscapeRight, appVersion: '0.1', engineVersion: 'Unity 6000.5.3f1', trackerVersion: 't1',
      modelVersion: 'sha256:abc', analyzerVersion: 'core-1.0.0', cameraName: 'front', cameraWidth: 1920, cameraHeight: 1080,
      cameraFovDeg: 101.5, subjectRightSign: -1, trackingVerified: false, stimulusDistanceCm: 30, pixelsPerDegree: 52.3,
      screenWidthPx: 2622, screenHeightPx: 1206, screenBrightness: 0.8, simulated: true, videoFile: 'eyes.mp4',
    });
    m.trials.push(new TrialRecord({ index: 0, kind: TrialKind.Right, outcome: TrialOutcome.Right, onsetT: 7.0, validFrameRatio: 0.9, displacement: 6.2, kendallTau: 0.71 }));
    m.trials.push(new TrialRecord({ index: 1, kind: TrialKind.Blank, outcome: TrialOutcome.Invalid, onsetT: 15.0, validFrameRatio: 0.2 }));
    const json = m.toJson();
    const back = MeasurementRecord.fromJson(json);
    assert.equal(back.toJson(), json);
    assert.equal(back.orientation, DeviceOrientation.LandscapeRight);
    assert.ok(Number.isNaN(back.medianDistanceCm));
    assert.equal(back.trials[1].kind, TrialKind.Blank);
    assert.equal(back.trials[0].matched, true);
  });

  test('TrialCsv_RoundTrip', () => {
    const trials = [
      trialTiming({ index: 0, kind: TrialKind.Left, attempts: 2, startT: 5, onsetT: 7.0166666666666666, endT: 13.016, completed: true }),
      trialTiming({ index: 1, kind: TrialKind.Blank, attempts: 1, startT: 13.5, onsetT: 15.5, endT: 21.5, completed: false }),
    ];
    const back = CsvFiles.readTrials(CsvFiles.trialsToString(trials));
    assert.equal(back.length, 2);
    assert.equal(back[0].onsetT, trials[0].onsetT);
    assert.equal(back[1].kind, TrialKind.Blank);
    assert.equal(back[1].completed, false);
    assert.equal(back[0].attempts, 2);
  });

  test('StimulusCsv_RoundTrip', () => {
    const frames = [
      stimulusFrame({ t: 1.0 / 3.0, trialIndex: -1, attempt: 0, phase: StimulusPhase.InitialGray, positionDeg: NaN, contrast: 0 }),
      stimulusFrame({ t: 7.5, trialIndex: 0, attempt: 1, phase: StimulusPhase.Stimulus, positionDeg: 3.25, contrast: 0.6 }),
    ];
    const back = CsvFiles.readStimulus(CsvFiles.stimulusToString(frames));
    assert.equal(back[0].t, frames[0].t);
    assert.ok(Number.isNaN(back[0].positionDeg));
    assert.equal(back[1].phase, StimulusPhase.Stimulus);
    assert.equal(back[1].contrast, 0.6);
  });

  test('FrameCsv_RejectsWrongHeader', () => {
    assert.throws(() => CsvFiles.readFrames('t,x\n1,2\n'), FormatError);
  });
});

/** 結果の文言に使わない言葉が入っていないか（CLAUDE.md の表示のルール）。 */
describe('ResultTextTests', () => {
  const JST = 'Asia/Tokyo';

  function assertClean(text) {
    assert.ok(text, '文言が空です');
    const w = ResultTexts.findForbidden(text);
    assert.equal(w, null, '使わない言葉「' + w + '」：' + text);
  }

  test('Disclaimer_IsExact', () => {
    assert.equal(ResultTexts.Disclaimer, 'この結果は診断ではありません。視力や理解の程度は分かりません');
  });

  test('SessionTexts_HaveNoForbiddenWords', () => {
    for (const r of Object.values(SessionResult))
      for (const u of Object.values(UnmeasurableReason))
        for (const f of Object.values(FrameInvalidReason))
          for (const a of Object.values(AbortReason)) {
            const m = new MeasurementRecord({ result: r, unmeasurableReason: u, mostCommonInvalidReason: f, abortReason: a, matches: 15 });
            assertClean(ResultTexts.sessionTitle(r));
            assertClean(ResultTexts.sessionMessage(m));
            assertClean(ResultTexts.sessionNextStep(m));
          }
  });

  test('SeriesTexts_HaveNoForbiddenWords', () => {
    const now = utc(2026, 12, 25, 3);
    for (const st of Object.values(SeriesStatus)) {
      const s = new SeriesState({ status: st, maxRemaining: 3, nextAllowedUtc: addHours(now, 1) });
      assertClean(ResultTexts.seriesTitle(st));
      assertClean(ResultTexts.seriesMessage(s));
      assertClean(ResultTexts.seriesNextStep(s, now, JST));
      assertClean(ResultTexts.seriesProgress(s));
    }
    assertClean(ResultTexts.blankDirectional(3));
  });

  test('SpecWording_IsUsed', () => {
    let m = new MeasurementRecord({ result: SessionResult.Matched, matches: 17 });
    assert.equal(ResultTexts.sessionMessage(m), '映像の向きに合った目の動きが、20回中17回ありました');
    m = new MeasurementRecord({ result: SessionResult.NotConfirmed, matches: 11 });
    assert.equal(ResultTexts.sessionMessage(m), '映像の向きとの一致は、偶然と区別できませんでした（20回中11回）');
    assert.equal(ResultTexts.seriesMessage(new SeriesState({ status: SeriesStatus.InProgress, maxRemaining: 3 })), 'あと最大3回の計測で結果が出ます');
    assert.equal(ResultTexts.seriesMessage(new SeriesState({ status: SeriesStatus.Unclear })),
      '反応は確かめられませんでした。見えていないという意味ではありません');
  });

  test('NextAllowedTime_IsShownInLocalTime', () => {
    const now = utc(2026, 12, 25, 3);       // 日本時間 12:00
    const s = new SeriesState({ status: SeriesStatus.InProgress, nextAllowedUtc: addHours(now, 2) });
    assert.equal(ResultTexts.seriesNextStep(s, now, JST), '次に測れるのは14:00以降です');
    s.nextAllowedUtc = addHours(now, 13);   // 翌日の 1:00
    assert.equal(ResultTexts.seriesNextStep(s, now, JST), '次に測れるのは明日の1:00以降です');
    s.nextAllowedUtc = addHours(now, -1);
    assert.equal(ResultTexts.seriesNextStep(s, now, JST), 'いつでも次の計測ができます');
  });

  test('FindForbidden_DetectsWords', () => {
    assert.equal(ResultTexts.findForbidden('結果は正常です'), '正常');
    assert.equal(ResultTexts.findForbidden(ResultTexts.Disclaimer), null);
  });
});
