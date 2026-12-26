// 人工の波形で、試行の向きの判定を確かめる（設計書「テスト計画：合成データテスト」。元: Tests/EditMode/ClassifierTests.cs）。

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, TestRandom, near } from './TestSupport.js';
import { TrialOutcome } from '../Core/Models/Enums.js';
import { FrameEvaluation } from '../Core/Signal/EyeSignal.js';
import { WindowSignal } from '../Core/Signal/WindowSignal.js';
import { OknClassifier, OknMetrics } from '../Core/Classification/OknClassifier.js';
import { PursuitClassifier, PursuitMetrics } from '../Core/Classification/PursuitClassifier.js';
import { Stats } from '../Core/Util/Stats.js';

const okn = o => Object.assign(new OknMetrics(), o);
const pursuit = o => Object.assign(new PursuitMetrics(), o);

describe('OknClassifierTests', () => {
  let p;
  beforeEach(() => { p = TestSupport.params(); });

  /** 判定窓（0.5〜6.0秒）の信号を、位置の関数から作る。 */
  function window(pos, noiseDeg = 0.02, seed = 11, fps = 60) {
    const rng = new TestRandom(seed);
    const n = Math.trunc(7.0 * fps);
    const ev = new FrameEvaluation(n);
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      ev.t[i] = t;
      ev.posDeg[i] = pos(t) + noiseDeg * rng.nextGaussian();
      ev.valid[i] = true;
    }
    return WindowSignal.build(ev, 0.5, 6.0, fps, p.frameValidity);
  }

  /** のこぎり波の眼振（dir=+1 でゆっくり右へ動き、速く左へ戻る）。 */
  function sawtooth(dir, spv = 8, period = 0.4, quick = 0.04) {
    const slow = period - quick, amp = spv * slow;
    return t => {
      const ph = t % period;
      const x = ph < slow ? -amp / 2 + spv * ph : amp / 2 - amp * (ph - slow) / quick;
      return dir * x;
    };
  }

  function classify(w) {
    const m = OknClassifier.measure(w, p.okn);
    return { outcome: OknClassifier.classify(m, 2.0, p.okn), m };
  }

  test('RightwardNystagmus_IsRight', () => {
    const { outcome, m } = classify(window(sawtooth(+1)));
    assert.equal(outcome, TrialOutcome.Right);
    near(m.spv, 8.0, 1.0);
    assert.ok(m.quickPhases >= 10);
    assert.ok(m.quickNegative / m.quickPhases >= 2.0 / 3.0);
  });

  test('LeftwardNystagmus_IsLeft', () => {
    const { outcome, m } = classify(window(sawtooth(-1)));
    assert.equal(outcome, TrialOutcome.Left);
    near(m.spv, -8.0, 1.0);
  });

  test('NoiseOnly_IsNoMovement', () => {
    const { outcome, m } = classify(window(() => 0.0, 0.05));
    assert.equal(outcome, TrialOutcome.NoMovement);
    assert.ok(Math.abs(m.spv) < 2.0);
  });

  test('SlowDriftWithoutQuickPhases_IsNoMovement', () => {
    // 一方向へゆっくり流れるだけ（速い戻りがない）
    assert.equal(classify(window(t => 3.0 * t)).outcome, TrialOutcome.NoMovement);
  });

  test('QuickPhasesInSameDirection_IsNoMovement', () => {
    // 階段状：ゆっくり右へ動き、速い動きも右へ跳ぶ（眼振の形ではない）
    const stairs = t => {
      const ph = t % 0.4, k = Math.floor(t / 0.4);
      return ph < 0.36 ? k * 6.0 + 8 * ph : k * 6.0 + 2.88 + (6.0 - 2.88) * (ph - 0.36) / 0.04;
    };
    assert.equal(classify(window(stairs)).outcome, TrialOutcome.NoMovement);
  });

  test('SlowPhaseBelowThreshold_IsNoMovement', () => {
    assert.equal(classify(window(sawtooth(+1, 1.5, 1.0, 0.02))).outcome, TrialOutcome.NoMovement);
  });

  test('OppositeRatio_ExactlyTwoThirdsPasses', () => {
    let m = okn({ hasSpv: true, spv: 5, quickPhases: 3, quickNegative: 2, quickPositive: 1 });
    assert.equal(OknClassifier.classify(m, 2.0, p.okn), TrialOutcome.Right);
    m = okn({ hasSpv: true, spv: -5, quickPhases: 3, quickNegative: 1, quickPositive: 2 });
    assert.equal(OknClassifier.classify(m, 2.0, p.okn), TrialOutcome.Left);
  });

  for (const [quick, opposite] of [[3, 1], [5, 3], [1, 1]]) {
    test(`OppositeRatio_BelowTwoThirdsOrTooFewFails(${quick}, ${opposite})`, () => {
      const m = okn({ hasSpv: true, spv: 5, quickPhases: quick, quickNegative: opposite, quickPositive: quick - opposite });
      assert.equal(OknClassifier.classify(m, 2.0, p.okn), TrialOutcome.NoMovement);
    });
  }

  test('Threshold_FromBlankTrials', () => {
    const vals = [3.0, 3.5, 2.5, 4.0, 3.0, 3.2];
    const blanks = vals.map(v => okn({ hasSpv: true, spv: v }));
    const r = OknClassifier.threshold(blanks, p.okn);
    assert.equal(r.fromBaseline, true);
    assert.equal(r.usedCount, 6);
    const expected = Stats.mean(vals) + 2 * Stats.sampleSD(vals);
    near(r.threshold, expected, 1e-12);
  });

  test('Threshold_NeverBelowMinimum', () => {
    const blanks = [0.1, -0.2, 0.15, -0.1, 0.05, 0.0].map(v => okn({ hasSpv: true, spv: v }));
    near(OknClassifier.threshold(blanks, p.okn).threshold, 2.0, 1e-12);
  });

  test('Threshold_FallbackWhenFewerThanSixBlanks', () => {
    const blanks = [];
    for (let i = 0; i < 5; i++) blanks.push(okn({ hasSpv: true, spv: 0.1 }));
    const r = OknClassifier.threshold(blanks, p.okn);
    assert.equal(r.fromBaseline, false);
    near(r.threshold, 3.0, 1e-12);
  });
});

describe('PursuitClassifierTests', () => {
  let p;
  beforeEach(() => { p = TestSupport.params(); });

  /** 判定窓（1.2〜5.0秒）の信号。valid が false のコマは欠ける。 */
  function window(pos, valid = null, noiseDeg = 0.03, seed = 5) {
    const rng = new TestRandom(seed);
    const n = 7 * 60;
    const ev = new FrameEvaluation(n);
    for (let i = 0; i < n; i++) {
      const t = i / 60.0;
      ev.t[i] = t;
      ev.valid[i] = valid === null || valid(t);
      ev.posDeg[i] = ev.valid[i] ? pos(t) + noiseDeg * rng.nextGaussian() : NaN;
    }
    return WindowSignal.build(ev, p.window.pursuitStartSec, p.window.pursuitEndSec, 60, p.frameValidity);
  }

  /** 中央で1秒止まり、3秒で端まで動き、端で止まる映像を、0.15秒遅れて目で追う。 */
  function follow(dir, amp = 8) {
    return t => {
      const s = t - 0.15 - 1.0;
      if (s < 0) return 0;
      const u = Math.min(1, s / 3.0);
      return dir * amp * u * u * (3 - 2 * u);
    };
  }

  function classify(w) {
    const m = PursuitClassifier.measure(w, p.window.pursuitEdgeMedianWindowSec);
    return { outcome: PursuitClassifier.classify(m, 3.0, p.pursuit), m };
  }

  test('FollowingRight_IsRight', () => {
    const { outcome, m } = classify(window(follow(+1)));
    assert.equal(outcome, TrialOutcome.Right);
    assert.ok(m.displacement > 6.0);
    assert.ok(m.tau > 0.3);
  });

  test('FollowingLeft_IsLeft', () => {
    const { outcome, m } = classify(window(follow(-1)));
    assert.equal(outcome, TrialOutcome.Left);
    assert.ok(m.displacement < -6.0);
    assert.ok(m.tau < -0.3);
  });

  test('SmallMovement_IsNoMovement', () => {
    assert.equal(classify(window(follow(+1, 2))).outcome, TrialOutcome.NoMovement);
  });

  test('BackAndForth_IsNoMovement', () => {
    // 行ったり来たり：端の位置の差はあっても、一方向へ進んではいない
    const wobble = t => 6.0 * Math.sin(2 * Math.PI * (t - 1.2) / 0.95);
    const { outcome, m } = classify(window(wobble));
    assert.equal(outcome, TrialOutcome.NoMovement);
    assert.ok(Math.abs(m.tau) < 0.3);
  });

  test('MissingEdges_IsInvalid', () => {
    // 区間の始めの 0.2 秒が欠けている
    const { outcome, m } = classify(window(follow(+1), t => t > 1.6));
    assert.equal(outcome, TrialOutcome.Invalid);
    assert.equal(m.ok, false);
  });

  test('Threshold_FallbackWhenFewerThanSixBlanks', () => {
    const blanks = [];
    for (let i = 0; i < 5; i++) blanks.push(pursuit({ ok: true, displacement: 0.2, tau: 0 }));
    let r = PursuitClassifier.threshold(blanks, p.pursuit);
    near(r.threshold, 4.5, 1e-12);
    assert.equal(r.fromBaseline, false);
    blanks.push(pursuit({ ok: true, displacement: -0.2, tau: 0 }));
    r = PursuitClassifier.threshold(blanks, p.pursuit);
    near(r.threshold, 3.0, 1e-12);
    assert.equal(r.fromBaseline, true);
  });
});
