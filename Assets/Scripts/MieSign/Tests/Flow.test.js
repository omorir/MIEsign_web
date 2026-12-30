// 計測の進行・計測前の確かめ・開始の判定・明るさと目元の範囲・記録の保存（元: Tests/EditMode/FlowTests.cs）。
// Unity 版の ImageSampler.SampleRoiBgra（目元の動画の切り出し）は、Web 版では Canvas の描画で行うので、そのテストは移していない。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near, utc, addHours } from './TestSupport.js';
import { TrialRunner, RunPhase } from '../Core/Flow/TrialRunner.js';
import { SetupCheck, SetupItem, setupInput } from '../Core/Flow/SetupCheck.js';
import { StartGate, StartGateInput, StartBlock, PracticeReason } from '../Core/Flow/StartGate.js';
import { StimulusSequence } from '../Core/Stimulus/StimulusSequence.js';
import { StimulusTimeline, stimulusState } from '../Core/Stimulus/StimulusTimeline.js';
import { ThermalLevel, ThermalLevels } from '../Core/Safety/SafetyMonitor.js';
import { StartCheck } from '../Core/Judgment/SeriesJudge.js';
import { DeviceProfile } from '../Core/Device/DeviceProfile.js';
import { ResultTexts } from '../Core/Presentation/ResultTexts.js';
import { FrameImage, PixelLayout, UprightTransform } from '../Core/Tracking/FrameImage.js';
import { FrameLuminance, EyeCrop } from '../Core/Tracking/FrameLuminance.js';
import { FaceLandmarks, FaceMesh } from '../Core/Tracking/FaceMesh.js';
import { EyeMeasure } from '../Core/Tracking/EyeMeasure.js';
import { SimulatedSubject } from '../Core/Tracking/SimulatedSubject.js';
import { MeasurementStore } from '../Core/IO/MeasurementStore.js';
import { MemoryFileSystem } from '../Core/IO/MemoryFileSystem.js';
import { SessionAnalyzer } from '../Core/Analysis/SessionAnalyzer.js';
import { MeasurementRecord, SubjectRecord } from '../Core/Models/Records.js';
import { MeasurementKind, StimulusMode, SessionResult, TrialKind, UnmeasurableReason } from '../Core/Models/Enums.js';
import { eyeObservation, frameSample, trialTiming, stimulusFrame, StimulusPhase } from '../Core/Models/Samples.js';

const Dt = 1.0 / 60.0;
const KindOrder = [TrialKind.Left, TrialKind.Right, TrialKind.Blank];

export function kinds() {
  const k = [];
  for (let i = 0; i < 30; i++) k.push(KindOrder[i % 3]);
  return k;
}

describe('TrialRunnerTests', () => {
  function runner(sp = null, pause = true, lowFps = true) {
    const p = TestSupport.params();
    const seq = new StimulusSequence(kinds(), p.session.initialGraySec, p.fixed);
    return new TrialRunner(seq, sp ?? p.session, 0, pause, lowFps);
  }

  /** 1/60 秒ごとに進める。終わるか until に達したら止める。 */
  function run(r, until, eyesOk = null, fps = null) {
    for (let n = 1; ; n++) {
      const t = n * Dt;
      if (t > until) break;
      const s = r.update(t, eyesOk ? eyesOk(t) : true, fps ? fps(t) : 60);
      if (s.over) break;
    }
  }

  test('AndroidThermalStatus_MapsToTheSafeSide', () => {
    assert.equal(ThermalLevels.fromAndroidStatus(-1), ThermalLevel.Unknown);
    assert.equal(ThermalLevels.fromAndroidStatus(0), ThermalLevel.Nominal);
    assert.equal(ThermalLevels.fromAndroidStatus(1), ThermalLevel.Fair);
    assert.equal(ThermalLevels.fromAndroidStatus(2), ThermalLevel.Serious, '中くらいから止める側');
    for (let s = 3; s <= 6; s++) assert.equal(ThermalLevels.fromAndroidStatus(s), ThermalLevel.Critical);
  });

  test('WithoutPauses_RunsInitialGrayAndAllTrials', () => {
    const r = runner();
    run(r, 1000);
    assert.equal(r.phase, RunPhase.Finished);
    near(r.endT, 5 + 30 * 8.0, 1e-9);
    assert.equal(r.timings.length, 30);
    for (let i = 0; i < 30; i++) {
      const t = r.timings[i];
      assert.equal(t.index, i);
      assert.equal(t.kind, kinds()[i]);
      assert.equal(t.attempts, 1);
      assert.equal(t.completed, true);
      near(t.onsetT, 5 + 8.0 * i + 2, 1e-9);
    }
    assert.equal(r.pauseCount, 0);
  });

  test('Phases_FollowTheTimeline', () => {
    const r = runner();
    assert.equal(r.update(4.99, true, 60).phase, RunPhase.InitialGray);
    let s = r.update(5.01, true, 60);
    assert.equal(s.phase, RunPhase.PreGray);
    assert.equal(s.trialIndex, 0);
    assert.equal(s.attempt, 1);
    near(s.timeInTrial, 0.01, 1e-9);
    assert.equal(r.update(7.01, true, 60).phase, RunPhase.Stimulus);
    s = r.update(13.01, true, 60);
    assert.equal(s.phase, RunPhase.PreGray);
    assert.equal(s.trialIndex, 1);
  });

  test('EyesClosedThreeSeconds_PausesAndRetriesTheSameTrial', () => {
    // 試行3は 29〜37 秒（映像は31秒から）。30秒に閉じて34秒に開く → 33秒に止まり、36秒に試行3をやり直す
    const r = runner();
    run(r, 1000, t => t < 30.0 || t >= 34.0);
    assert.equal(r.phase, RunPhase.Finished);
    assert.equal(r.pauseCount, 1);
    near(r.completedPauseSec, 3.0, 0.02);
    const t3 = r.timings[3];
    assert.equal(t3.index, 3);
    assert.equal(t3.attempts, 2);
    assert.equal(t3.kind, kinds()[3]);
    near(t3.startT, 36.0, 0.02);
    assert.equal(r.timings.length, 30);
    near(r.endT, 245 + (36.0 - 29.0), 0.02);
  });

  test('ShortClosure_DoesNotPause', () => {
    const r = runner();
    run(r, 1000, t => t < 30.0 || t >= 32.9);
    assert.equal(r.pauseCount, 0);
    near(r.endT, 245.0, 1e-9);
  });

  test('PauseDuringInitialGray_RestartsTheInitialGray', () => {
    // 1秒に閉じて4.5秒に開く → 4秒に止まり、6.5秒に開始前の灰色からやり直す → 試行0は11.5秒から
    const r = runner();
    run(r, 20, t => t < 1.0 || t >= 4.5);
    assert.equal(r.pauseCount, 1);
    near(r.timings[0].startT, 11.5, 0.02);
    assert.equal(r.timings[0].attempts, 1);
  });

  test('PausesLongerThanTwoMinutesInTotal_StopAsEyesClosedTooLong', () => {
    const r = runner();
    run(r, 1000, t => t < 10.0);
    assert.equal(r.phase, RunPhase.Stopped);
    assert.equal(r.stopReason, UnmeasurableReason.EyesClosedTooLong);
    near(r.endT, 13.0 + 120.0, 0.02);
    assert.ok(r.completedPauseSec > 120.0);
  });

  test('SessionLongerThanTheLimit_StopsAsTimeout', () => {
    const sp = { ...TestSupport.params().session, maxSessionDurationSec: 100 };
    const r = runner(sp);
    run(r, 1000);
    assert.equal(r.stopReason, UnmeasurableReason.Timeout);
    near(r.endT, 100.0, 0.02);
    assert.equal(r.timings[r.timings.length - 1].completed, false);
  });

  test('LowFrameRateForFiveSeconds_Stops', () => {
    const r = runner();
    run(r, 1000, null, t => (t >= 50.0 ? 20 : 60));
    assert.equal(r.stopReason, UnmeasurableReason.LowFrameRate);
    near(r.endT, 55.0, 0.02);
  });

  test('ShortFrameRateDip_AndUnknownRate_DoNotStop', () => {
    const r = runner();
    run(r, 1000, null, t => (t >= 50.0 && t < 54.9 ? 20 : t >= 100 && t < 120 ? NaN : 60));
    assert.equal(r.phase, RunPhase.Finished);
  });

  test('WithoutPauseOrLowRateChecks_ClosedEyesDoNotPause', () => {
    const r = runner(null, false, false);
    run(r, 1000, t => t < 10.0, () => 5);
    assert.equal(r.phase, RunPhase.Finished);
    assert.equal(r.pauseCount, 0);
  });

  test('Abort_StopsWithoutAnUnmeasurableReason', () => {
    const r = runner();
    run(r, 50);
    const s = r.abort(50.5);
    assert.equal(s.over, true);
    assert.equal(r.aborted, true);
    assert.equal(r.stopReason, UnmeasurableReason.None);
    near(r.endT, 50.5, 1e-9);
  });

  test('SameInputs_GiveSameTimings', () => {
    const eyes = t => !(t >= 60 && t < 65) && !(t >= 120 && t < 124.5);
    const a = runner();
    const b = runner();
    run(a, 1000, eyes);
    run(b, 1000, eyes);
    assert.equal(a.timings.length, b.timings.length);
    for (let i = 0; i < a.timings.length; i++) {
      assert.equal(a.timings[i].startT, b.timings[i].startT);
      assert.equal(a.timings[i].attempts, b.timings[i].attempts);
    }
    assert.equal(a.pauseCount, 2);
  });
});

describe('SetupCheckTests', () => {
  const profile = (axis = 'pitch') => new DeviceProfile({
    id: 'test', family: 'iPad', distanceMinCm: 30, distanceMaxCm: 40, distanceNominalCm: 35, minIrisWidthPx: 12,
    expectedFaceAngleAxis: axis, expectedFaceAngleMinDeg: 12, expectedFaceAngleMaxDeg: 16,
    cameraOffsetXCm: NaN, cameraOffsetYCm: NaN,
  });

  const good = () => setupInput({
    faceFound: true, eyeAValid: true, eyeBValid: true, faceCenterX: 0.5, faceCenterY: 0.5, distanceCm: 35, irisWidthPx: 20,
    yawDeg: 0, pitchDeg: 14, faceLuminance: 0.5, backgroundLuminance: 0.5, blinkA: 0.05, blinkB: 0.05, fps: 60,
    motionAvailable: true, linearAccelG: 0.001, rotationDegPerSec: 0.1,
  });

  test('AllItemsPassingForThreeSeconds_IsReady', () => {
    const c = new SetupCheck(TestSupport.params(), profile());
    for (let n = 0; n <= 25; n++) c.update(n * 0.1, good());
    assert.equal(c.allPassed, true);
    assert.equal(c.ready, false);   // 端末の固定に1秒、そこから3秒続く必要がある
    for (let n = 26; n <= 41; n++) c.update(n * 0.1, good());
    assert.equal(c.ready, true);
  });

  test('AFailingItem_GivesItsHint_AndRestartsTheWait', () => {
    const p = TestSupport.params();
    const cases = [
      [SetupItem.FacePosition, x => { x.faceCenterX = 0.9; return x; }, '端末を顔の正面に動かしてください'],
      [SetupItem.FacePosition, x => { x.eyeBValid = false; return x; }, '端末を顔の正面に動かしてください'],
      [SetupItem.Distance, x => { x.distanceCm = 45; return x; }, 'もう少し近づけてください'],
      [SetupItem.Distance, x => { x.distanceCm = 25; return x; }, 'もう少し離してください'],
      [SetupItem.Distance, x => { x.irisWidthPx = 11; return x; }, 'もう少し近づけてください'],
      [SetupItem.Distance, x => { x.distanceCm = NaN; return x; }, 'カメラの画角が分からないため、距離を確かめられません'],
      [SetupItem.FaceAngle, x => { x.yawDeg = 16; return x; }, '端末を顔の正面に向けてください'],
      [SetupItem.Brightness, x => { x.faceLuminance = 0.2; return x; }, '部屋を明るくしてください'],
      [SetupItem.Brightness, x => { x.faceLuminance = 0.3; x.backgroundLuminance = 0.6; return x; }, '部屋を明るくしてください'],
      [SetupItem.Brightness, x => { x.faceLuminance = 0.9; return x; }, '顔に強い光が当たっています。光を弱めてください'],
      [SetupItem.EyesOpen, x => { x.blinkA = 0.8; x.blinkB = 0.8; return x; }, '目が開くまで待っています'],
      [SetupItem.FrameRate, x => { x.fps = 29; return x; }, 'ほかのアプリを閉じてください'],
    ];
    for (const [item, change, hint] of cases) {
      const c = new SetupCheck(p, profile());
      for (let n = 0; n <= 50; n++) c.update(n * 0.1, good());
      assert.equal(c.ready, true, item + ' の前');
      c.update(5.1, change(good()));
      assert.equal(c.passed(item), false, item);
      assert.equal(c.hint(item), hint, item);
      assert.equal(c.ready, false);
      assert.equal(c.stableSec, 0.0);
      for (const other of SetupCheck.Items)
        if (other !== item && other !== SetupItem.FacePosition && item !== SetupItem.FacePosition)
          assert.equal(c.passed(other), true, item + ' で ' + other);
    }
  });

  test('OneEyeOpen_IsEnough', () => {
    const c = new SetupCheck(TestSupport.params(), profile());
    const x = good();
    x.blinkA = 0.9;
    c.update(0, x);
    assert.equal(c.passed(SetupItem.EyesOpen), true);
  });

  test('FaceAngle_SubtractsTheExpectedCameraAngle_EitherSign', () => {
    const c = new SetupCheck(TestSupport.params(), profile('pitch'));
    for (const [pitch, pass] of [[14.0, true], [29.0, true], [29.5, false], [-14.0, true], [-29.0, true], [-29.5, false], [0.0, true]]) {
      const x = good();
      x.pitchDeg = pitch;
      c.update(0, x);
      assert.equal(c.passed(SetupItem.FaceAngle), pass, 'pitch ' + pitch);
    }
    near(c.expectedAngleDeg, 14.0, 1e-9);   // 実寸が未定なので範囲（12〜16度）の中ほど

    const yaw = new SetupCheck(TestSupport.params(), profile('yaw'));
    const y = good();
    y.pitchDeg = 0;
    y.yawDeg = -28;
    yaw.update(0, y);
    assert.equal(yaw.passed(SetupItem.FaceAngle), true);
    y.pitchDeg = 16;
    yaw.update(0.1, y);
    assert.equal(yaw.passed(SetupItem.FaceAngle), false);
  });

  test('DeviceStill_NeedsOneSecond_AndAJoltRestartsIt', () => {
    const c = new SetupCheck(TestSupport.params(), profile());
    c.update(0, good());
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    c.update(0.99, good());
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    c.update(1.0, good());
    assert.equal(c.passed(SetupItem.DeviceStill), true);
    const jolt = good();
    jolt.linearAccelG = 0.05;
    c.update(1.1, jolt);
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    assert.equal(c.hint(SetupItem.DeviceStill), '端末を固定してください');
    c.update(1.2, good());
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    c.update(2.2, good());
    assert.equal(c.passed(SetupItem.DeviceStill), true);
  });

  test('WithoutMotionSensors_DeviceStillIsNotChecked', () => {
    const c = new SetupCheck(TestSupport.params(), profile());
    const x = good();
    x.motionAvailable = false;
    x.linearAccelG = 1;
    c.update(0, x);
    assert.equal(c.passed(SetupItem.DeviceStill), true);
  });

  test('NoFace_FailsTheFaceItems', () => {
    const c = new SetupCheck(TestSupport.params(), profile());
    c.update(0, setupInput({ fps: 60, blinkA: NaN, blinkB: NaN, irisWidthPx: NaN, distanceCm: NaN, faceLuminance: NaN, backgroundLuminance: NaN }));
    assert.equal(c.passed(SetupItem.FacePosition), false);
    assert.equal(c.passed(SetupItem.Distance), false);
    assert.equal(c.passed(SetupItem.FaceAngle), false);
    assert.equal(c.passed(SetupItem.Brightness), false);
    assert.equal(c.passed(SetupItem.EyesOpen), false);
    assert.equal(c.passed(SetupItem.FrameRate), true);
  });
});

describe('StartGateTests', () => {
  const ok = () => new StartGateInput({
    thermal: ThermalLevel.Nominal, batteryPercent: 80, freeSpaceMB: 4000, trackingVerified: true,
    series: Object.assign(new StartCheck(), { todayCount: 0, realAllowed: true }),
  });

  test('AllFine_StartsAsReal', () => {
    const r = StartGate.evaluate(ok(), TestSupport.params());
    assert.equal(r.canStart, true);
    assert.equal(r.kind, MeasurementKind.Real);
    assert.equal(r.lowPowerModeNotice, false);
  });

  test('HeatLowBatteryLowStorageAndDailyLimit_BlockTheStart', () => {
    const p = TestSupport.params();
    let x = ok(); x.thermal = ThermalLevel.Serious;
    assert.deepEqual(StartGate.evaluate(x, p).blocks, [StartBlock.Thermal]);
    x = ok(); x.thermal = ThermalLevel.Fair;
    assert.equal(StartGate.evaluate(x, p).canStart, true);
    x = ok(); x.batteryPercent = 19.9;
    assert.deepEqual(StartGate.evaluate(x, p).blocks, [StartBlock.LowBattery]);
    x = ok(); x.batteryPercent = 20;
    assert.equal(StartGate.evaluate(x, p).canStart, true);
    x = ok(); x.batteryPercent = NaN;
    assert.equal(StartGate.evaluate(x, p).canStart, true);
    x = ok(); x.freeSpaceMB = 499;
    assert.deepEqual(StartGate.evaluate(x, p).blocks, [StartBlock.LowStorage]);
    x = ok(); x.series.dailyLimitReached = true;
    assert.deepEqual(StartGate.evaluate(x, p).blocks, [StartBlock.DailyLimit]);
    for (const b of Object.values(StartBlock)) assert.equal(ResultTexts.findForbidden(StartGate.blockText(b, p)), null);
  });

  test('LowPowerMode_OnlyShowsANotice', () => {
    const x = ok();
    x.lowPowerMode = true;
    const r = StartGate.evaluate(x, TestSupport.params());
    assert.equal(r.canStart, true);
    assert.equal(r.lowPowerModeNotice, true);
  });

  test('DevelopmentProfile_UnverifiedTracking_AndShortInterval_MakeItPractice', () => {
    const p = TestSupport.params();
    let x = ok(); x.profilePracticeOnly = true;
    assert.equal(StartGate.evaluate(x, p).kind, MeasurementKind.Practice);
    x = ok(); x.trackingVerified = false;
    assert.deepEqual(StartGate.evaluate(x, p).practiceReasons, [PracticeReason.TrackingNotVerified]);
    x = ok();
    const next = utc(2026, 12, 25, 12);
    x.series = Object.assign(new StartCheck(), { realAllowed: false, nextRealAllowedUtc: next });
    const r = StartGate.evaluate(x, p);
    assert.equal(r.kind, MeasurementKind.Practice);
    assert.equal(r.nextRealAllowedUtc.getTime(), next.getTime());
    assert.equal(r.canStart, true);
    for (const pr of Object.values(PracticeReason)) assert.equal(ResultTexts.findForbidden(StartGate.practiceText(pr, p)), null);
    assert.equal(StartGate.practiceText(PracticeReason.IntervalNotElapsed, p), '前回の計測から2時間たっていないため、練習として測ります。');
  });

  test('ShortInterval_WhenPracticeIsNotAllowed_BlocksTheStart', () => {
    const p = TestSupport.params();
    p.series.beforeIntervalAllowPracticeOnly = false;
    const x = ok();
    x.series = Object.assign(new StartCheck(), { realAllowed: false, nextRealAllowedUtc: addHours(new Date(), 1) });
    const r = StartGate.evaluate(x, p);
    assert.deepEqual(r.blocks, [StartBlock.IntervalNotElapsed]);
    assert.equal(r.canStart, false);
  });
});

describe('LuminanceAndCropTests', () => {
  function rect(x0, y0, x1, y1) {
    const lm = new FaceLandmarks();
    for (let k = 0; k < FaceLandmarks.Count; k++) {
      const u = (k % 22) / 21.0, v = Math.trunc(k / 22) / 21.0;
      lm.x[k] = x0 + (x1 - x0) * u;
      lm.y[k] = y0 + (y1 - y0) * Math.min(1.0, v);
    }
    return lm;
  }

  test('FaceAndBackgroundLuminance_AreMeasuredSeparately', () => {
    const w = 320, h = 240;
    for (const layout of [PixelLayout.Bgra32, PixelLayout.Rgba32]) {
      const img = new FrameImage(w, h, layout);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const face = x >= 110 && x < 210 && y >= 70 && y < 170;
          const v = face ? 102 : 204;
          const p = (y * w + x) * 4;
          img.data[p] = v; img.data[p + 1] = v; img.data[p + 2] = v; img.data[p + 3] = 255;
        }
      const tf = new UprightTransform(w, h, 0, false, false);
      const m = FrameLuminance.measure(img, tf, rect(110, 70, 210, 170), 4);
      near(m.face, 0.4, 1e-6);
      near(m.background, 0.8, 1e-6);
    }
  });

  test('EyeCrop_FollowsTheLineBetweenTheOuterCorners', () => {
    const lm = new FaceLandmarks();
    lm.x[FaceMesh.RightEyeOuter] = 100; lm.y[FaceMesh.RightEyeOuter] = 100;
    lm.x[FaceMesh.LeftEyeOuter] = 200; lm.y[FaceMesh.LeftEyeOuter] = 100;
    let r = EyeCrop.tryRoi(lm, 400, 300, 2.0, 480, 160);
    assert.ok(r);
    near(r.centerX, 150 / 400.0, 1e-9);
    near(r.centerY, 100 / 300.0, 1e-9);
    near(r.width, 200 / 400.0, 1e-9);
    near(r.height, 200.0 / 3 / 300.0, 1e-9);
    near(r.rotation, 0.0, 1e-9);

    lm.y[FaceMesh.LeftEyeOuter] = 150;
    r = EyeCrop.tryRoi(lm, 400, 300, 2.0, 480, 160);
    assert.ok(r);
    near(r.rotation, Math.atan2(50, 100), 1e-9);

    // 目尻の左右が逆でも、切り出しは逆さまにならない
    lm.x[FaceMesh.RightEyeOuter] = 200; lm.y[FaceMesh.RightEyeOuter] = 100;
    lm.x[FaceMesh.LeftEyeOuter] = 100; lm.y[FaceMesh.LeftEyeOuter] = 100;
    r = EyeCrop.tryRoi(lm, 400, 300, 2.0, 480, 160);
    assert.ok(r);
    near(Math.abs(r.rotation), 0.0, 1e-9);

    lm.x[FaceMesh.LeftEyeOuter] = 200.5;
    assert.equal(EyeCrop.tryRoi(lm, 400, 300, 2.0, 480, 160), null);
  });

  test('Distance_FromIrisWidthAndFieldOfView', () => {
    near(EyeMeasure.estimateDistanceCm(11.7, 1000, 90, 11.7), 50.0, 1e-9);
    near(EyeMeasure.estimateDistanceCm(23.4, 1000, 90, 11.7), 25.0, 1e-9);
    assert.ok(Number.isNaN(EyeMeasure.estimateDistanceCm(11.7, 1000, NaN, 11.7)));
    assert.ok(Number.isNaN(EyeMeasure.estimateDistanceCm(0, 1000, 90, 11.7)));
  });
});

/** 試行の進行と人工の対象者を 60 コマ/秒で動かし、時系列と試行の時刻を作る。updateEvery は画面の更新が何コマおきか。 */
export function simulatedRun(p, responsive, { closeFrom = NaN, closeUntil = NaN, mode = StimulusMode.Grating, updateEvery = 1 } = {}) {
  const seq = new StimulusSequence(kinds(), p.session.initialGraySec, p.fixed);
  const runner = new TrialRunner(seq, p.session, 0);
  const subject = Object.assign(new SimulatedSubject(-1), {
    responsive, closedFromT: closeFrom, closedUntilT: closeUntil, gratingSpeedDegPerSec: p.stimulus.grating.speedDegPerSec,
  });
  const frames = [];
  const thr = p.frameValidity.blinkClosedThreshold;
  let eyesOk = true;
  let st = stimulusState({ phase: StimulusPhase.InitialGray });
  for (let n = 1; n < 60 * 400; n++) {
    const t = n / 60.0;
    if (n % updateEvery === 0) {
      const s = runner.update(t, eyesOk, 60);
      if (s.over) break;
      st = s.phase === RunPhase.PreGray || s.phase === RunPhase.Stimulus
        ? StimulusTimeline.evaluate(mode, seq.trials[s.trialIndex], s.timeInTrial, p, 13)
        : stimulusState({ phase: StimulusPhase.InitialGray });
    }
    const f = subject.sample(t, st.phase, mode, st.positionDeg, st.contrast);
    frames.push(f);
    eyesOk = f.faceFound && (f.eyeA.blink < thr || f.eyeB.blink < thr);
  }
  return { frames, timings: [...runner.timings] };
}

describe('MeasurementStoreTests', () => {
  const record = (id, start, pending = false) => new MeasurementRecord({
    id, subjectId: 's1', kind: MeasurementKind.Practice, mode: StimulusMode.Grating, startUtc: start,
    endUtc: new Date(start.getTime() + 4 * 60000), startLocalDate: '2026-12-25', seriesKey: 'k',
    result: SessionResult.NotConfirmed, analysisPending: pending, paramsVersion: TestSupport.params().version,
  });

  test('SubjectsAndMeasurements_RoundTrip_AndDeleteRemovesTheFolder', async () => {
    const store = new MeasurementStore(new MemoryFileSystem());
    assert.equal((await store.loadSubjects()).length, 0);
    await store.saveSubjects([new SubjectRecord({ id: 's1', nickname: 'たろう', createdUtc: utc(2026, 12, 25) })]);
    const subjects = await store.loadSubjects();
    assert.equal(subjects.length, 1);
    assert.equal(subjects[0].nickname, 'たろう');

    const t0 = utc(2026, 12, 25, 3);
    const frames = [frameSample({ t: 1.5, faceFound: true, eyeA: eyeObservation({ valid: true, offsetPx: 1.25, irisWidthPx: 30, eyeWidthPx: 70, blink: 0.1 }) })];
    const trials = [trialTiming({ index: 0, kind: TrialKind.Left, attempts: 2, startT: 5, onsetT: 7, endT: 13, completed: true })];
    const stim = [stimulusFrame({ t: 7.1, trialIndex: 0, attempt: 2, phase: StimulusPhase.Stimulus, positionDeg: -1.2, contrast: 1 })];
    await store.saveMeasurement(record('b', addHours(t0, 3)));
    await store.saveMeasurement(record('a', t0, true), frames, trials, stim);

    const all = await store.loadAllRecords();
    assert.equal(all.length, 2);
    assert.equal(all[0].id, 'a');   // 開始の時刻の順
    const pending = await store.findPendingAnalysis();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].id, 'a');
    near((await store.loadFrames('a'))[0].eyeA.offsetPx, 1.25, 1e-9);
    assert.equal((await store.loadTrials('a'))[0].attempts, 2);
    near((await store.loadStimulus('a'))[0].positionDeg, -1.2, 1e-9);
    assert.equal(await store.loadFrames('b'), null);

    await store.deleteMeasurement('a');
    assert.equal((await store.fs.keys(store.measurementDir('a') + '/')).length, 0);
    assert.equal((await store.loadAllRecords()).length, 1);
  });

  test('MeasurementIds_CannotLeaveTheFolder', () => {
    const store = new MeasurementStore(new MemoryFileSystem());
    assert.throws(() => store.measurementDir('../x'), RangeError);
    assert.throws(() => store.measurementDir(''), RangeError);
    assert.throws(() => store.measurementDir('a/b'), RangeError);
    const id = MeasurementStore.newId(utc(2026, 12, 25, 3, 4, 5));
    assert.ok(id.startsWith('20261225T030405Z-'));
    assert.match(id, /^20261225T030405Z-[0-9a-f]{8}$/);
    assert.equal(store.measurementDir(id), store.measurementsRoot + '/' + id);
    assert.throws(() => store.videoPath(id, '../eyes.mp4'), RangeError);
  });

  test('SimulatedSession_ReanalyzedFromTheSavedFiles_GivesTheSameResult', async () => {
    const p = TestSupport.params();
    const { frames, timings } = simulatedRun(p, true, { closeFrom: 40, closeUntil: 44 });
    const rec = record('sim', utc(2026, 12, 25, 3), true);
    rec.subjectRightSign = -1;
    rec.cameraWidth = 1280;
    rec.cameraFovDeg = 70;
    const direct = SessionAnalyzer.analyze(MeasurementStore.buildInput(rec, p, frames, timings));
    assert.equal(direct.judgment.result, SessionResult.Matched);
    assert.ok(direct.judgment.matches >= 18);
    assert.equal(timings.filter(t => t.index === 4).length, 1);
    assert.equal(timings.find(t => t.index === 4).attempts, 2);   // 目を閉じた試行はやり直した

    const store = new MeasurementStore(new MemoryFileSystem());
    await store.saveMeasurement(rec, frames, timings);
    const again = await store.tryReanalyze(await store.loadRecord('sim'), p);
    assert.ok(again);
    assert.equal(again.judgment.result, direct.judgment.result);
    assert.equal(again.judgment.matches, direct.judgment.matches);
    assert.equal(again.judgment.validDirectional, direct.judgment.validDirectional);

    const other = await store.loadRecord('sim');
    other.paramsVersion = '9.9.9';
    assert.equal(await store.tryReanalyze(other, p), null);
  });

  test('SimulatedSubjectFollowingTheFace_IsMatched', () => {
    const p = TestSupport.params();
    const { frames, timings } = simulatedRun(p, true, { mode: StimulusMode.Face });
    const rec = record('sim', new Date());
    rec.mode = StimulusMode.Face;
    rec.subjectRightSign = -1;
    const r = SessionAnalyzer.analyze(MeasurementStore.buildInput(rec, p, frames, timings));
    assert.equal(r.judgment.result, SessionResult.Matched);
  });

  test('SimulatedSubject_WithCoarseScreenUpdates_IsStillMatched', () => {
    // 録画で早送りすると、画面の更新が 0.27 秒おきになる。それでも人工の対象者の目は滑らかに動く
    const p = TestSupport.params();
    const { frames, timings } = simulatedRun(p, true, { updateEvery: 16 });
    const rec = record('sim', new Date());
    rec.subjectRightSign = -1;
    const r = SessionAnalyzer.analyze(MeasurementStore.buildInput(rec, p, frames, timings));
    assert.equal(r.judgment.result, SessionResult.Matched);
  });

  test('SimulatedSubjectThatDoesNotRespond_IsNotMatched', () => {
    const p = TestSupport.params();
    const { frames, timings } = simulatedRun(p, false);
    const rec = record('sim', new Date());
    rec.subjectRightSign = -1;
    const r = SessionAnalyzer.analyze(MeasurementStore.buildInput(rec, p, frames, timings));
    assert.notEqual(r.judgment.result, SessionResult.Matched);
    assert.ok(r.judgment.matches < 15);
  });
});
