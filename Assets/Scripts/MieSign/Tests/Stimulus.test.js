// 映像の大きさ・縞・時間の流れ・点滅の安全（元: Tests/EditMode/StimulusTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near } from './TestSupport.js';
import { StimulusMode, TrialKind } from '../Core/Models/Enums.js';
import { StimulusPhase } from '../Core/Models/Samples.js';
import { StimulusGeometry } from '../Core/Stimulus/StimulusGeometry.js';
import { StimulusSafety } from '../Core/Stimulus/StimulusSafety.js';
import { GratingPattern } from '../Core/Stimulus/GratingPattern.js';
import { Srgb } from '../Core/Stimulus/Srgb.js';
import { StimulusTimeline, StimulusFreeze, stimulusState } from '../Core/Stimulus/StimulusTimeline.js';
import { StimulusSequence } from '../Core/Stimulus/StimulusSequence.js';

const iPad = () => TestSupport.profiles().findById('ipad-11in-landscape-top-camera');
const iPhone = () => TestSupport.profiles().findById('iphone-17-pro');
const editor = () => TestSupport.devProfiles().findById('editor-webcam');

/** 端末プロファイルと、試算に使う画面の画素数（iPad は 11 インチ級の例）。 */
const allProfiles = () => [[iPad(), 2360, 1640], [iPhone(), 2622, 1206], [editor(), 1920, 1080]];

describe('StimulusGeometryTests', () => {
  test('IPad_MatchesSpecTable', () => {
    const p = TestSupport.params();
    const g = StimulusGeometry.compute(p, iPad(), 2360, 1640, 35);
    // 仕様書「機器による大きさの違い」：約36度×25度、縞1組 約7度、顔の幅 約9度、3秒で動く距離 約13度
    near(g.fieldWidthDeg, 36, 1.0);
    near(g.fieldHeightDeg, 25, 1.0);
    near(g.gratingPeriodDeg, 7, 0.6);
    near(g.faceWidthDeg, 9, 1e-9);
    near(g.faceEdgeTargetDeg, 13, 1.0);
  });

  test('IPhone_MatchesSpecTable', () => {
    const p = TestSupport.params();
    const g = StimulusGeometry.compute(p, iPhone(), 2622, 1206, 27.5);
    // 仕様書：約29度×14度、縞1組 約6度、顔の幅 約6度、3秒で動く距離 約11度
    near(g.fieldWidthDeg, 29, 1.0);
    near(g.fieldHeightDeg, 14, 1.0);
    near(g.gratingPeriodDeg, 6, 0.6);
    near(g.faceWidthDeg, 6, 1e-9);
    near(g.faceEdgeTargetDeg, 11, 1.0);
  });

  test('GratingIsFivePairsAcrossWidth_AndMoves12DegPerSec', () => {
    const p = TestSupport.params();
    for (const [profile, w, h] of allProfiles()) {
      const g = StimulusGeometry.compute(p, profile, w, h, profile.distanceNominalCm);
      assert.equal(g.gratingPairs, 5);
      near(g.gratingPeriodPx * 5, w, 1e-9);
      near(g.gratingSpeedPxPerSec / g.pixelsPerDeg, 12.0, 1e-9);
    }
  });

  test('PixelsPerDeg_DoesNotDependOnPixelCount', () => {
    const p = TestSupport.params();
    const a = StimulusGeometry.compute(p, iPhone(), 2622, 1206, 27.5);
    const b = StimulusGeometry.compute(p, iPhone(), 1311, 603, 27.5);
    near(b.gratingPeriodDeg, a.gratingPeriodDeg, 1e-9);
    near(b.faceEdgeTargetDeg, a.faceEdgeTargetDeg, 1e-9);
    near(b.pixelsPerDeg, a.pixelsPerDeg / 2, 1e-9);
  });

  test('SafetyCheck_PassesForAllProfilesAndDistances', () => {
    const p = TestSupport.params();
    for (const [profile, w, h] of allProfiles()) {
      for (let d = profile.distanceMinCm; d <= profile.distanceMaxCm + 1e-9; d += 1) {
        const g = StimulusGeometry.compute(p, profile, w, h, d);
        assert.ok(g.gratingTemporalHz <= p.safety.maxFlashesPerSec, profile.id + ' ' + d + 'cm: ' + g.gratingTemporalHz);
        assert.equal(StimulusSafety.check(p, g, StimulusMode.Grating).length, 0, profile.id + ' ' + d + 'cm 縞');
        assert.equal(StimulusSafety.check(p, g, StimulusMode.Face).length, 0, profile.id + ' ' + d + 'cm 顔');
      }
    }
  });

  test('SafetyCheck_FlagsTooManyPairs', () => {
    const p = TestSupport.params();
    p.stimulus.grating.pairsAcrossWidth = 6;
    const g = StimulusGeometry.compute(p, iPhone(), 2622, 1206, 27.5);
    const v = StimulusSafety.check(p, g, StimulusMode.Grating);
    assert.ok(v.some(s => s.includes('組')), v.join(' / '));
  });

  test('SafetyCheck_FlagsFlickerAboveThreePerSecond', () => {
    const p = TestSupport.params();
    p.stimulus.grating.speedDegPerSec = 20; // iPhone の 27.5cm では 1 か所で毎秒約 3.3 回
    const g = StimulusGeometry.compute(p, iPhone(), 2622, 1206, 27.5);
    assert.ok(g.gratingTemporalHz > 3.0);
    const v = StimulusSafety.check(p, g, StimulusMode.Grating);
    assert.ok(v.some(s => s.includes('毎秒')), v.join(' / '));
  });

  test('SafetyCheck_FlagsFaceThatCannotMove', () => {
    const p = TestSupport.params();
    const g = StimulusGeometry.compute(p, iPhone(), 2622, 1206, 27.5);
    g.faceEdgeTargetPx = 0;
    assert.equal(StimulusSafety.check(p, g, StimulusMode.Face).length, 1);
  });

  test('InvalidInput_Throws', () => {
    const p = TestSupport.params();
    assert.throws(() => StimulusGeometry.compute(p, iPhone(), 0, 1206, 27.5), RangeError);
    assert.throws(() => StimulusGeometry.compute(p, iPhone(), 2622, 1206, 0), RangeError);
  });
});

describe('GratingPatternTests', () => {
  test('MeanLuminanceEqualsGray_ContrastAndPairsAsSpecified', () => {
    const p = TestSupport.params();
    const w = 2622;
    const period = w / 5.0;
    const row = new Uint8Array(w);
    const grayLin = Srgb.toLinear(p.stimulus.graySrgb);
    for (const shift of [0.0, 17.3, 250.0, 1000.7, -333.3]) {
      GratingPattern.fillRow(row, w, period, shift, p.stimulus.grating.michelsonContrast, p.stimulus.graySrgb);
      let sum = 0, max = 0, min = 1;
      for (let x = 0; x < w; x++) {
        const l = Srgb.byteToLinear(row[x]);
        sum += l;
        max = Math.max(max, l);
        min = Math.min(min, l);
      }
      near(sum / w, grayLin, grayLin * 0.01, '平均の明るさ（shift=' + shift + '）');
      near((max - min) / (max + min), p.stimulus.grating.michelsonContrast, 0.02, 'コントラスト');

      let pairs = 0;
      let prev = Srgb.byteToLinear(row[w - 1]) > grayLin;
      for (let x = 0; x < w; x++) {
        const cur = Srgb.byteToLinear(row[x]) > grayLin;
        if (cur && !prev) pairs++;
        prev = cur;
      }
      assert.equal(pairs, 5, '明暗の組の数');
    }
  });

  test('ZeroContrast_IsUniformGray', () => {
    const row = new Uint8Array(640);
    GratingPattern.fillRow(row, 640, 128, 3.3, 0, 0.5);
    for (let x = 0; x < 640; x++) assert.equal(row[x], 128);
  });

  test('PositiveShift_MovesPatternTowardSubjectsRight', () => {
    const w = 1920;
    const a = new Uint8Array(w);
    const b = new Uint8Array(w);
    GratingPattern.fillRow(a, w, 384, 0, 0.6, 0.5);
    GratingPattern.fillRow(b, w, 384, 10, 0.6, 0.5);
    for (let x = 10; x < w; x++) assert.ok(Math.abs(a[x - 10] - b[x]) <= 1, 'x=' + x);
  });

  test('SrgbConversions_RoundTrip', () => {
    for (let i = 0; i <= 255; i++) {
      const s = i / 255.0;
      near(Srgb.fromLinear(Srgb.toLinear(s)), s, 1e-9);
    }
    assert.equal(Srgb.toByte(0.5), 128);
    near(Srgb.toLinear(0.5), 0.214, 0.001);
  });
});

describe('StimulusTimelineTests', () => {
  const evaluate = (mode, kind, t, p, target = 13) => StimulusTimeline.evaluate(mode, kind, t, p, target);

  test('PreGray_IsGrayForTwoSeconds', () => {
    const p = TestSupport.params();
    for (const mode of [StimulusMode.Grating, StimulusMode.Face])
      for (let t = 0; t < 2.0; t += 0.05) {
        const s = evaluate(mode, TrialKind.Right, t, p);
        assert.equal(s.phase, StimulusPhase.PreGray);
        assert.equal(s.contrast, 0.0);
      }
  });

  test('BlankTrial_StaysGray', () => {
    const p = TestSupport.params();
    for (const mode of [StimulusMode.Grating, StimulusMode.Face])
      for (let t = 0; t <= 8.0; t += 0.01) assert.equal(evaluate(mode, TrialKind.Blank, t, p).contrast, 0.0);
  });

  test('Fade_AppearsAndDisappearsOver03Sec', () => {
    const p = TestSupport.params();
    for (const mode of [StimulusMode.Grating, StimulusMode.Face]) {
      near(evaluate(mode, TrialKind.Right, 2.0, p).contrast, 0.0, 1e-12);
      near(evaluate(mode, TrialKind.Right, 2.15, p).contrast, 0.5, 1e-9);
      near(evaluate(mode, TrialKind.Right, 2.3, p).contrast, 1.0, 1e-9);
      near(evaluate(mode, TrialKind.Right, 5.0, p).contrast, 1.0, 1e-12);
      near(evaluate(mode, TrialKind.Right, 7.85, p).contrast, 0.5, 1e-9);
      near(evaluate(mode, TrialKind.Right, 8.0, p).contrast, 0.0, 1e-9);
    }
  });

  test('Grating_Moves12DegPerSec_InOneDirectionOnly', () => {
    const p = TestSupport.params();
    for (const kind of [TrialKind.Right, TrialKind.Left]) {
      const dir = kind === TrialKind.Right ? 1 : -1;
      let prev = 0;
      for (let t = 2.0; t <= 8.0; t += 1.0 / 120) {
        const x = dir * evaluate(StimulusMode.Grating, kind, t, p).positionDeg;
        assert.ok(x >= prev - 1e-12, '向きが反転しない t=' + t);
        prev = x;
      }
      const d = evaluate(StimulusMode.Grating, kind, 4.0, p).positionDeg - evaluate(StimulusMode.Grating, kind, 3.0, p).positionDeg;
      near(d, dir * 12.0, 1e-9);
    }
  });

  test('Face_HoldsAtCenter_MovesToEdge_ThenHolds', () => {
    const p = TestSupport.params();
    const target = 13;
    near(evaluate(StimulusMode.Face, TrialKind.Right, 2.5, p, target).positionDeg, 0.0, 1e-12);
    near(evaluate(StimulusMode.Face, TrialKind.Right, 3.0, p, target).positionDeg, 0.0, 1e-12);
    near(evaluate(StimulusMode.Face, TrialKind.Right, 4.5, p, target).positionDeg, 6.5, 1e-9);
    near(evaluate(StimulusMode.Face, TrialKind.Right, 6.0, p, target).positionDeg, 13.0, 1e-9);
    near(evaluate(StimulusMode.Face, TrialKind.Right, 7.9, p, target).positionDeg, 13.0, 1e-9);
    near(evaluate(StimulusMode.Face, TrialKind.Left, 7.0, p, target).positionDeg, -13.0, 1e-9);

    let prev = 0;
    for (let t = 2.0; t <= 8.0; t += 1.0 / 120) {
      const x = evaluate(StimulusMode.Face, TrialKind.Right, t, p, target).positionDeg;
      assert.ok(x >= prev - 1e-12, '戻らない t=' + t);
      prev = x;
    }
  });

  test('Freeze_StopsMotionAndReachesGrayWithinAbortLimit', () => {
    const p = TestSupport.params();
    assert.ok(StimulusFreeze.FadeSec <= p.safety.abortToGrayWithinSec);
    const f = new StimulusFreeze(10.0, stimulusState({ phase: StimulusPhase.Stimulus, contrast: 1, positionDeg: 30 }));
    let prev = 1;
    for (let t = 10.0; t <= 10.6; t += 0.01) {
      const s = f.evaluate(t);
      assert.equal(s.positionDeg, 30.0);
      assert.equal(s.phase, StimulusPhase.Aborted);
      assert.ok(s.contrast <= prev + 1e-12);
      prev = s.contrast;
    }
    near(f.evaluate(10.0 + StimulusFreeze.FadeSec).contrast, 0.0, 1e-12);
    assert.equal(f.isGray(10.0 + p.safety.abortToGrayWithinSec), true);
    assert.equal(f.isGray(10.05), false);
  });
});

describe('StimulusSequenceTests', () => {
  test('Locate_InitialGray_Trials_End', () => {
    const p = TestSupport.params();
    const seq = new StimulusSequence([TrialKind.Right, TrialKind.Blank, TrialKind.Left], 5.0, p.fixed);
    near(seq.totalSec, 29.0, 1e-12);

    const a = seq.locate(4.999);
    assert.equal(a.trialIndex, -1);
    assert.equal(a.phase, StimulusPhase.InitialGray);

    const b = seq.locate(5.0);
    assert.equal(b.trialIndex, 0);
    assert.equal(b.phase, StimulusPhase.PreGray);
    near(b.timeInTrial, 0.0, 1e-12);

    const c = seq.locate(7.0);
    assert.equal(c.trialIndex, 0);
    assert.equal(c.phase, StimulusPhase.Stimulus);

    const d = seq.locate(13.0);
    assert.equal(d.trialIndex, 1);
    assert.equal(d.phase, StimulusPhase.PreGray);

    const e = seq.locate(28.99);
    assert.equal(e.trialIndex, 2);
    assert.equal(e.finished, false);

    assert.equal(seq.locate(29.0).finished, true);
    near(seq.trialStartTime(2), 21.0, 1e-12);
  });

  test('EmptyTrials_Throw', () => {
    const p = TestSupport.params();
    assert.throws(() => new StimulusSequence([], 5.0, p.fixed), RangeError);
  });
});

/**
 * 検証 V-08（点滅がないこと）のうち、計算で確かめられる部分。
 * WCAG の一般の点滅の考え方に合わせ、明るさの差が最大の 10% 以上ある逆向きの変化の組を 1 回の点滅と数える。
 */
describe('FlashSafetyTests', () => {
  const MinDelta = 0.1;

  function transitionTimes(t, l) {
    const ext = [[t[0], l[0]]];
    for (let i = 1; i < l.length - 1; i++) {
      const peak = l[i] > l[i - 1] && l[i] >= l[i + 1];
      const trough = l[i] < l[i - 1] && l[i] <= l[i + 1];
      if (peak || trough) ext.push([t[i], l[i]]);
    }
    ext.push([t[l.length - 1], l[l.length - 1]]);
    const times = [];
    for (let i = 1; i < ext.length; i++)
      if (Math.abs(ext[i][1] - ext[i - 1][1]) >= MinDelta) times.push(ext[i][0]);
    return times;
  }

  function maxPerWindow(times, window) {
    let best = 0;
    for (let i = 0; i < times.length; i++) {
      let n = 0;
      for (let j = i; j < times.length && times[j] < times[i] + window; j++) n++;
      best = Math.max(best, n);
    }
    return best;
  }

  test('FixedPoint_FlashesAtMostThreePerSecond', () => {
    const p = TestSupport.params();
    const grayLin = Srgb.toLinear(p.stimulus.graySrgb);
    for (const [profile, w, h] of allProfiles()) {
      for (const d of [profile.distanceMinCm, profile.distanceNominalCm, profile.distanceMaxCm]) {
        const g = StimulusGeometry.compute(p, profile, w, h, d);
        const n = 8 * 240;
        const ts = new Array(n), ls = new Array(n);
        for (const x of [0.0, w * 0.37, w * 0.5]) {
          for (let i = 0; i < n; i++) {
            const t = i / 240.0;
            const s = StimulusTimeline.evaluate(StimulusMode.Grating, TrialKind.Right, t, p, g.faceEdgeTargetDeg);
            ts[i] = t;
            ls[i] = GratingPattern.linearAt(x, g.gratingPeriodPx, s.positionDeg * g.pixelsPerDeg,
              p.stimulus.grating.michelsonContrast * s.contrast, grayLin);
          }
          const transitions = maxPerWindow(transitionTimes(ts, ls), 1.0);
          assert.ok(transitions <= 2 * p.safety.maxFlashesPerSec, profile.id + ' ' + d + 'cm x=' + x + ': 1秒間の変化 ' + transitions + ' 回');
        }
      }
    }
  });

  test('ScreenMean_StaysAtGray_ThroughOnsetAndOffset', () => {
    const p = TestSupport.params();
    const g = StimulusGeometry.compute(p, iPhone(), 2622, 1206, 27.5);
    const grayLin = Srgb.toLinear(p.stimulus.graySrgb);
    const row = new Uint8Array(g.screenWidthPx);
    for (let t = 1.9; t <= 8.1; t += 1.0 / 60) {
      const s = StimulusTimeline.evaluate(StimulusMode.Grating, TrialKind.Left, t, p, g.faceEdgeTargetDeg);
      GratingPattern.fillRow(row, g.screenWidthPx, g.gratingPeriodPx, s.positionDeg * g.pixelsPerDeg,
        p.stimulus.grating.michelsonContrast * s.contrast, p.stimulus.graySrgb);
      let sum = 0;
      for (let x = 0; x < row.length; x++) sum += Srgb.byteToLinear(row[x]);
      near(sum / row.length, grayLin, grayLin * 0.01, 't=' + t);
    }
  });
});
