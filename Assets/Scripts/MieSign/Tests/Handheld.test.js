// Web 版の「手に持って測る練習」（params v1.2.0 の handheld）。
// 仕様（S-09）では端末をアームかスタンドに固定する。手持ちはいつも練習にし、大きく動いたときの中止（S-05）は変えない。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near, utc, addSeconds, addHours } from './TestSupport.js';
import { parseJson } from '../Core/Json/JsonValue.js';
import { JsonWriter } from '../Core/Json/JsonWriter.js';
import { ParamsParser } from '../Core/Params/ParamsParser.js';
import { AppSettings } from '../Core/IO/AppSettings.js';
import { StartGate, StartGateInput, PracticeReason } from '../Core/Flow/StartGate.js';
import { StartCheck, SeriesJudge } from '../Core/Judgment/SeriesJudge.js';
import { ThermalLevel } from '../Core/Safety/SafetyMonitor.js';
import { SetupCheck, SetupItem, setupInput } from '../Core/Flow/SetupCheck.js';
import { DeviceProfile } from '../Core/Device/DeviceProfile.js';
import { MotionStats } from '../Core/Safety/MotionStats.js';
import { MotionMonitor, motionSample } from '../Core/Safety/MotionMonitor.js';
import { Stats } from '../Core/Util/Stats.js';
import { MeasurementRecord } from '../Core/Models/Records.js';
import { MeasurementKind, SessionResult, AbortReason, StimulusMode } from '../Core/Models/Enums.js';
import { ResultTexts } from '../Core/Presentation/ResultTexts.js';
import { ReportBuilder, ReportInput } from '../Core/Report/ReportBuilder.js';

const v11 = () => ParamsParser.parse(TestSupport.readConfig(TestSupport.ParamsV11File));

describe('HandheldSetupTests', () => {
  const profile = () => new DeviceProfile({
    id: 'test', family: 'iPad', distanceMinCm: 30, distanceMaxCm: 40, distanceNominalCm: 35, minIrisWidthPx: 12,
    expectedFaceAngleAxis: 'pitch', expectedFaceAngleMinDeg: 12, expectedFaceAngleMaxDeg: 16,
    cameraOffsetXCm: NaN, cameraOffsetYCm: NaN,
  });

  /** 端末の揺れのほかはすべて合格する入力。 */
  const input = (rotationDegPerSec, linearAccelG = 0.001, motionAvailable = true) => setupInput({
    faceFound: true, eyeAValid: true, eyeBValid: true, faceCenterX: 0.5, faceCenterY: 0.5, distanceCm: 35, irisWidthPx: 20,
    yawDeg: 0, pitchDeg: 14, faceLuminance: 0.5, backgroundLuminance: 0.5, blinkA: 0.05, blinkB: 0.05, fps: 60,
    motionAvailable, linearAccelG, rotationDegPerSec,
  });

  const Step = 0.05; // 画面の更新（毎秒20回）

  /** t0 から seconds 秒、rotationAt(t) の揺れで更新する。 */
  function run(c, t0, seconds, rotationAt, accelAt = () => 0.001) {
    const n = Math.round(seconds / Step);
    for (let i = 0; i <= n; i++) {
      const t = t0 + i * Step;
      c.update(t, input(rotationAt(t, i), accelAt(t, i)));
    }
    return t0 + n * Step;
  }

  test('HandTremor_PassesWhenHandheld_ButNotWhenFixed', () => {
    // 手の細かいふるえ：毎秒3度と7度をくり返す（直近0.5秒の平均は6度以下。固定の基準の毎秒3度は超える）
    const tremor = (t, i) => (i % 2 === 0 ? 3 : 7);
    const hand = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    const fixed = new SetupCheck(TestSupport.params(), profile());
    run(hand, 0, 5, tremor);
    run(fixed, 0, 5, tremor);
    assert.equal(hand.handheld, true);
    assert.equal(hand.passed(SetupItem.DeviceStill), true);
    assert.equal(hand.ready, true, '手持ち：1秒で揺れの項目が通り、そこから3秒で始められる');
    assert.ok(hand.meanRotationDegPerSec <= 6 && hand.meanRotationDegPerSec >= 4, String(hand.meanRotationDegPerSec));
    assert.equal(fixed.handheld, false);
    assert.equal(fixed.passed(SetupItem.DeviceStill), false, '固定：基準は変えない');
    assert.equal(fixed.hint(SetupItem.DeviceStill), '端末を固定してください');
  });

  test('ItTakesOneSecondOfSteadyHolding', () => {
    const c = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    run(c, 0, 0.9, () => 2);
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    run(c, 0.95, 0.1, () => 2);
    assert.equal(c.passed(SetupItem.DeviceStill), true);
  });

  test('ShakeAboveTheLimit_GivesTheHandheldHint', () => {
    const c = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    run(c, 0, 3, () => 10);
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    assert.equal(c.hint(SetupItem.DeviceStill), 'ひじを机やひざにのせて、揺らさずに持ってください');
    assert.equal(c.labelOf(SetupItem.DeviceStill), '端末の揺れ');
    assert.equal(SetupCheck.label(SetupItem.DeviceStill), '端末の固定');
    near(c.meanRotationDegPerSec, 10, 1e-9);
  });

  test('LinearAccelAboveTheLimit_Fails', () => {
    const c = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    run(c, 0, 3, () => 1, () => 0.08);
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    near(c.meanLinearAccelG, 0.08, 1e-9);
  });

  test('OneSpike_DoesNotRestartTheWait_WhenHandheld', () => {
    // 毎秒1度で持っていて、一度だけ毎秒15度の揺れ（固定なら数え直しになる）
    const spikeAt = 40;
    const rotation = (t, i) => (i === spikeAt ? 15 : 1);
    const hand = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    const fixed = new SetupCheck(TestSupport.params(), profile());
    run(hand, 0, 6, rotation);
    run(fixed, 0, 6, rotation);
    assert.equal(hand.ready, true);
    assert.ok(hand.stableSec >= 5 - 1e-9, '手持ち：揺れの平均は上限以内なので、そろった状態が続いている');
    assert.equal(fixed.ready, false, '固定：揺れたところから数え直す');
  });

  test('TheWindowForgetsOldShake', () => {
    const c = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    const end = run(c, 0, 2, () => 20);
    assert.equal(c.passed(SetupItem.DeviceStill), false);
    run(c, end + Step, 0.6, () => 1);
    near(c.meanRotationDegPerSec, 1, 1e-9, '0.5秒より前の揺れは平均に入れない');
  });

  test('NoMotionSensor_PassesAsInTheFixedMode', () => {
    const c = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    for (let i = 0; i <= 10; i++) c.update(i * Step, input(50, 0.5, false));
    assert.equal(c.passed(SetupItem.DeviceStill), true);
    assert.ok(Number.isNaN(c.meanRotationDegPerSec));
  });

  test('ParamsWithoutHandheld_KeepTheFixedCheck', () => {
    const c = new SetupCheck(v11(), profile(), { handheld: true });
    assert.equal(c.handheld, false);
    assert.equal(c.labelOf(SetupItem.DeviceStill), '端末の固定');
    run(c, 0, 3, (t, i) => (i % 2 === 0 ? 3 : 7));
    assert.equal(c.passed(SetupItem.DeviceStill), false);
  });

  test('Reset_ForgetsTheShake', () => {
    const c = new SetupCheck(TestSupport.params(), profile(), { handheld: true });
    run(c, 0, 1, () => 20);
    c.reset();
    assert.ok(Number.isNaN(c.meanRotationDegPerSec));
    run(c, 2, 1.5, () => 1);
    assert.equal(c.passed(SetupItem.DeviceStill), true);
  });
});

describe('HandheldStartTests', () => {
  const ok = o => new StartGateInput({
    thermal: ThermalLevel.Nominal, batteryPercent: 80, freeSpaceMB: 4000, trackingVerified: true,
    series: Object.assign(new StartCheck(), { todayCount: 0, realAllowed: true }), ...o,
  });

  test('Handheld_IsAlwaysPractice', () => {
    const p = TestSupport.params();
    assert.equal(StartGate.evaluate(ok(), p).kind, MeasurementKind.Real);
    const r = StartGate.evaluate(ok({ handheld: true }), p);
    assert.equal(r.canStart, true);
    assert.equal(r.kind, MeasurementKind.Practice);
    assert.deepEqual(r.practiceReasons, [PracticeReason.Handheld]);
    assert.ok(StartGate.practiceText(PracticeReason.Handheld, p).includes('手に持って測る'));
  });

  test('HandheldSetting_RoundTrip', () => {
    assert.equal(new AppSettings().handheldMode, false);
    const s = Object.assign(new AppSettings(), { handheldMode: true });
    const w = new JsonWriter();
    s.write(w);
    assert.equal(AppSettings.read(parseJson(w.toString())).handheldMode, true);
    // 手持ちの設定がない前の版の設定は、固定のまま
    assert.equal(AppSettings.read(parseJson('{"formatVersion":1,"practiceMode":true}')).handheldMode, false);
  });

  test('LargeMotion_StillAbortsWithTheSameLimits', () => {
    // 手持ちでも大きく動いたときの中止（S-05）は同じ：毎秒60度・0.25g を超えたら止める
    const m = new MotionMonitor(TestSupport.params().safety);
    assert.equal(m.isLargeMotion(motionSample({ hasRotation: true, rotationX: 59 })), false);
    assert.equal(m.isLargeMotion(motionSample({ hasRotation: true, rotationX: 61 })), true);
    assert.equal(m.isLargeMotion(motionSample({ hasLinearAccel: true, linearAccelZ: 0.26 })), true);
  });
});

describe('MotionStatsTests', () => {
  test('MedianAndLargeEnd_OfRotationAndAccel', () => {
    const s = new MotionStats();
    // 回転の速さ 1〜100 度/秒（3 軸に分けても大きさで数える）、加速度 0.001〜0.100 g
    for (let i = 1; i <= 100; i++) {
      const a = i / Math.sqrt(3);
      s.add(motionSample({ hasRotation: true, rotationX: a, rotationY: -a, rotationZ: a, hasLinearAccel: true, linearAccelY: i / 1000 }));
    }
    const m = s.summary();
    assert.equal(m.samples, 100);
    near(m.rotationMedianDegPerSec, 50.5, 1e-9);
    near(m.rotationLargeDegPerSec, 95.05, 1e-9);
    near(m.linearAccelMedianG, 0.0505, 1e-12);
    near(m.linearAccelLargeG, 0.09505, 1e-12);
  });

  test('OnlyAccel_LeavesRotationUnknown', () => {
    const s = new MotionStats();
    s.add(null);
    s.add(motionSample({ hasGravity: true, gravityZ: 1 }));
    s.add(motionSample({ hasLinearAccel: true, linearAccelX: 0.02 }));
    const m = s.summary();
    assert.equal(m.samples, 1);
    assert.ok(Number.isNaN(m.rotationMedianDegPerSec));
    near(m.linearAccelMedianG, 0.02, 1e-12);
  });

  test('NoSamples_AllUnknown', () => {
    const m = new MotionStats().summary();
    assert.equal(m.samples, 0);
    for (const k of ['rotationMedianDegPerSec', 'rotationLargeDegPerSec', 'linearAccelMedianG', 'linearAccelLargeG'])
      assert.ok(Number.isNaN(m[k]), k);
  });

  test('Percentile', () => {
    assert.ok(Number.isNaN(Stats.percentile([], 0.5)));
    assert.ok(Number.isNaN(Stats.percentile([1, 2], 1.5)));
    assert.equal(Stats.percentile([7], 0.95), 7);
    assert.equal(Stats.percentile([3, 1, 2], 0.5), Stats.median([3, 1, 2]));
    assert.equal(Stats.percentile([4, 1, 3, 2], 0.5), Stats.median([4, 1, 3, 2]));
    assert.equal(Stats.percentile([1, 2, 3], 0), 1);
    assert.equal(Stats.percentile([1, 2, 3], 1), 3);
  });
});

describe('HandheldRecordTests', () => {
  const T0 = utc(2026, 12, 30, 1);

  function handheldRecord(o = {}) {
    return new MeasurementRecord({
      id: '20261230T010000Z-hhhhhhhh', subjectId: 's1', kind: MeasurementKind.Practice, mode: StimulusMode.Grating,
      startUtc: T0, endUtc: addSeconds(T0, 250), startLocalDate: '2026-12-30', seriesKey: 'web-side-camera|web|grating|1.2.0',
      result: SessionResult.Matched, matches: 17, validDirectional: 20, blankDirectional: 1, validFrameRatio: 0.9,
      measuredFps: 30, medianDistanceCm: 27, paramsVersion: '1.2.0', appVersion: '0.1',
      handheld: true, motionSamples: 15000, rotationMedianDegPerSec: 1.84, rotationLargeDegPerSec: 4.16,
      linearAccelMedianG: 0.0123, linearAccelLargeG: 0.0345, largeShake: false, ...o,
    });
  }

  test('HandheldRecord_JsonRoundTrip', () => {
    const r = handheldRecord();
    const json = r.toJson();
    assert.ok(json.includes('"holding"'));
    const back = MeasurementRecord.fromJson(json);
    assert.equal(back.toJson(), json);
    assert.equal(back.handheld, true);
    assert.equal(back.motionSamples, 15000);
    near(back.rotationMedianDegPerSec, 1.84, 1e-12);
    near(back.linearAccelLargeG, 0.0345, 1e-12);
    assert.equal(back.largeShake, false);
  });

  test('UnknownShake_IsKeptAsUnknown', () => {
    const r = handheldRecord({ motionSamples: 0, rotationMedianDegPerSec: NaN, rotationLargeDegPerSec: NaN, linearAccelMedianG: NaN, linearAccelLargeG: NaN });
    const back = MeasurementRecord.fromJson(r.toJson());
    assert.equal(back.handheld, true);
    assert.ok(Number.isNaN(back.rotationMedianDegPerSec));
    assert.equal(ResultTexts.shakeText(back), '分かりません（動きのセンサーの値が届きませんでした）');
  });

  test('FixedRecord_KeepsTheSameFormat', () => {
    const r = handheldRecord({ handheld: false });
    assert.equal(r.toJson().includes('"holding"'), false, '固定で測った記録は前と同じ形');
    assert.equal(MeasurementRecord.fromJson(r.toJson()).handheld, false);
  });

  test('ShakeTexts', () => {
    const r = handheldRecord();
    assert.equal(ResultTexts.shakeText(r), '回転の速さ ふだん毎秒1.8度・大きいとき毎秒4.2度');
    assert.equal(ResultTexts.shakeText(r, true), '回転の速さ ふだん毎秒1.8度・大きいとき毎秒4.2度、加速度 ふだん0.012g・大きいとき0.035g');
    assert.equal(ResultTexts.shakeText(handheldRecord({ rotationMedianDegPerSec: NaN })), '加速度 ふだん0.012g・大きいとき0.035g');
    assert.ok(ResultTexts.shakeText(handheldRecord({ largeShake: true })).endsWith('（大きめ）'));
    assert.equal(ResultTexts.handheldAdvice(r), null);
    assert.ok(ResultTexts.handheldAdvice(handheldRecord({ largeShake: true })).includes('ひじを机やひざにのせる'));
    const aborted = handheldRecord({ result: SessionResult.Aborted, abortReason: AbortReason.DeviceMoved });
    assert.ok(ResultTexts.handheldAdvice(aborted).includes('大きく傾けたり動かしたりすると止まります'));
    assert.equal(ResultTexts.handheldAdvice(handheldRecord({ handheld: false, largeShake: true })), null);
    const forbidden = ['見えています', '見えていません', '失明', '視力', '診断', '正常', '異常'];
    for (const t of [ResultTexts.HandheldNote, ResultTexts.shakeText(r, true), ResultTexts.handheldAdvice(aborted), ResultTexts.handheldAdvice(handheldRecord({ largeShake: true }))])
      for (const w of forbidden) assert.equal(t.includes(w), false, w + ' : ' + t);
  });

  test('Report_ShowsTheHoldingAndTheShake', () => {
    const r = handheldRecord({ largeShake: true, rotationMedianDegPerSec: 3.6 });
    const p = TestSupport.params();
    const input = new ReportInput({
      subjectNickname: '父', target: r, measurements: [r], series: SeriesJudge.build([r.toSummary()], p, addHours(T0, 1)),
      nowUtc: addHours(T0, 1), timeZone: 'UTC', appVersion: '0.1',
    });
    const texts = ReportBuilder.build(input).pages.flatMap(pg => pg.texts);
    assert.ok(texts.includes('手持ちの練習（シリーズに数えません）'));
    assert.ok(texts.includes('手に持って測りました（アームやスタンドに固定していません）'));
    assert.ok(texts.some(t => t.startsWith('回転の速さ ふだん毎秒3.6度')), texts.join(' | '));
    assert.ok(texts.some(t => t.includes('揺れが大きめでした')));
    assert.ok(texts.includes('手持ち練習'), '計測の一覧の「種類」');
    assert.equal(ReportBuilder.kindShort(handheldRecord({ handheld: false })), '練習');
  });
});
