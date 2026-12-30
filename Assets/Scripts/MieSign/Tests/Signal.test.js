// 目の位置の信号（元: Tests/EditMode/SignalTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near } from './TestSupport.js';
import { eyeObservation, frameSample } from '../Core/Models/Samples.js';
import { FrameInvalidReason } from '../Core/Models/Enums.js';
import { EyeSignal, FrameEvaluation } from '../Core/Signal/EyeSignal.js';
import { WindowSignal } from '../Core/Signal/WindowSignal.js';

const eye = (offsetPx, iris = 30, blink = 0.05) => eyeObservation({ valid: true, offsetPx, irisWidthPx: iris, eyeWidthPx: 66, blink });

const frame = (t, a, b, face = true, yaw = 0) => frameSample({ t, faceFound: face, eyeA: a, eyeB: b, yawDeg: yaw, faceCenterX: 0.5, faceCenterY: 0.5 });

function steady(n, offsetPx = 0) {
  const list = [];
  for (let i = 0; i < n; i++) list.push(frame(i / 60.0, eye(offsetPx), eye(offsetPx)));
  return list;
}

function evaluation(t, x, valid) {
  const ev = new FrameEvaluation(t.length);
  for (let i = 0; i < t.length; i++) {
    ev.t[i] = t[i];
    ev.valid[i] = valid[i];
    ev.posDeg[i] = valid[i] ? x[i] : NaN;
  }
  return ev;
}

function linear(n, slope, valid) {
  const t = [], x = [], v = [];
  for (let i = 0; i < n; i++) { t.push(i / 60.0); x.push(slope * i / 60.0); v.push(valid(i)); }
  return evaluation(t, x, v);
}

describe('SignalTests', () => {
  test('ToDegrees_UsesIrisDiameterAndRotationRadius', () => {
    const g = TestSupport.params().geometry;
    // 5mm ずれる → asin(5/10) = 30度
    const px = 5.0 * 30 / g.irisDiameterMm;
    near(EyeSignal.toDegrees(px, 30, g), 30.0, 1e-9);
    near(EyeSignal.toDegrees(-px, 30, g), -30.0, 1e-9);
    near(EyeSignal.toDegrees(1000, 30, g), 90.0, 1e-9, '回転半径を超えたら90度で止める');
  });

  test('SubjectRightSign_FlipsDirection', () => {
    const p = TestSupport.params();
    const frames = steady(30, 3.0);
    const plus = EyeSignal.evaluate(frames, p, +1);
    const minus = EyeSignal.evaluate(frames, p, -1);
    assert.ok(plus.posDeg[10] > 0);
    near(minus.posDeg[10], -plus.posDeg[10], 1e-12);
  });

  test('InvalidFrames_HaveReasons', () => {
    const p = TestSupport.params();
    const frames = steady(60);
    frames[10] = frame(frames[10].t, eye(0), eye(0), false);
    frames[11] = frame(frames[11].t, eye(0), eye(0), true, 25);
    frames[12] = frame(frames[12].t, eye(0, 30, 0.6), eye(0, 30, 0.7));
    frames[13] = frame(frames[13].t, eye(0, 40), eye(0, 40));
    const ev = EyeSignal.evaluate(frames, p, -1);
    assert.equal(ev.reason[10], FrameInvalidReason.NoFace);
    assert.equal(ev.reason[11], FrameInvalidReason.HeadYaw);
    assert.equal(ev.reason[12], FrameInvalidReason.Blink);
    assert.equal(ev.bothEyesClosed[12], true);
    assert.equal(ev.reason[13], FrameInvalidReason.IrisSizeOutlier);
    assert.equal(ev.valid[9], true);
    assert.equal(ev.valid[10] || ev.valid[11] || ev.valid[12] || ev.valid[13], false);
  });

  test('BothEyes_AreAveraged_AndOneEyeIsEnough', () => {
    const p = TestSupport.params();
    const frames = steady(30);
    frames[5] = frame(frames[5].t, eye(2.0), eye(4.0));
    frames[6] = frame(frames[6].t, eye(2.0, 30, 0.9), eye(4.0));
    const ev = EyeSignal.evaluate(frames, p, +1);
    const g = p.geometry;
    const expected = (EyeSignal.toDegrees(2.0, 30, g) + EyeSignal.toDegrees(4.0, 30, g)) / 2;
    near(ev.posDeg[5], expected, 1e-12);
    assert.equal(ev.valid[6], true);
    near(ev.posDeg[6], EyeSignal.toDegrees(4.0, 30, g), 1e-12);
  });

  test('ShortGap_IsInterpolated', () => {
    const fv = TestSupport.params().frameValidity;
    // 4コマ欠け → 有効なコマの間隔は 5/60 秒 = 83ms（100ms 以下）
    const ev = linear(120, 2.0, i => i < 50 || i > 53);
    const w = WindowSignal.build(ev, 0, 2, 60, fv);
    assert.equal(w.segments.length, 1);
    assert.equal(w.sampleCount, 120);
    assert.equal(w.validFrames, 116);
    const seg = w.segments[0];
    near(seg.x[51], 2.0 * 51 / 60.0, 1e-9);
  });

  test('LongGap_SplitsSegments', () => {
    const fv = TestSupport.params().frameValidity;
    // 7コマ欠け → 間隔は 8/60 秒 = 133ms（100ms を超える）
    const ev = linear(120, 2.0, i => i < 50 || i > 56);
    const w = WindowSignal.build(ev, 0, 2, 60, fv);
    assert.equal(w.segments.length, 2);
    assert.equal(w.sampleCount, 113);
  });

  test('ValidRatio_CountsDroppedFramesAsMissing', () => {
    const fv = TestSupport.params().frameValidity;
    const t = [], x = [], v = [];
    for (let i = 0; i < 120; i++) {
      if (i >= 40 && i < 60) continue; // 20コマが届かなかった（コマ落ち）
      t.push(i / 60.0); x.push(0); v.push(true);
    }
    const w = WindowSignal.build(evaluation(t, x, v), 0.5, 1.5, 60, fv);
    assert.equal(w.framesInWindow, 41);
    assert.equal(w.expectedFrames, 60);
    near(w.validRatio, 41.0 / 60.0, 1e-12);
    assert.ok(w.validRatio < 0.7);
  });

  test('ValidRatio_AllValid_IsOne', () => {
    const fv = TestSupport.params().frameValidity;
    const w = WindowSignal.build(linear(120, 0, () => true), 0.5, 1.5, 60, fv);
    near(w.validRatio, 1.0, 1e-12);
  });

  test('MedianFilter_RemovesSpike', () => {
    assert.deepEqual([...WindowSignal.medianFilter([0, 0, 10, 0, 0], 5)], [0, 0, 0, 0, 0]);
    assert.deepEqual([...WindowSignal.medianFilter([1, 2, 3, 4, 5], 5)], [1, 2, 3, 4, 5]);
  });

  test('Velocity_OfLine', () => {
    const t = [0, 0.1, 0.2, 0.3];
    const x = [0, 0.2, 0.4, 0.6];
    for (const v of WindowSignal.velocity(t, x)) near(v, 2.0, 1e-9);
  });
});
