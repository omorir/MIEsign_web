// 試行の順番・計測の判定・シリーズの判定（元: Tests/EditMode/JudgeTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, TestRandom, near, utc, addHours } from './TestSupport.js';
import { TrialScheduler, CryptoRandomSource } from '../Core/Randomization/TrialScheduler.js';
import { SessionJudge } from '../Core/Judgment/SessionJudge.js';
import { SeriesJudge, MeasurementSummary } from '../Core/Judgment/SeriesJudge.js';
import { TrialKind, TrialOutcome, SessionResult, UnmeasurableReason, MeasurementKind, SeriesStatus } from '../Core/Models/Enums.js';

describe('TrialSchedulerTests', () => {
  test('CryptoSchedule_HasTenOfEach', () => {
    const f = TestSupport.params().fixed;
    const rng = new CryptoRandomSource();
    for (let n = 0; n < 50; n++) {
      const s = TrialScheduler.create(f, rng);
      assert.equal(s.length, 30);
      let l = 0, r = 0, b = 0;
      for (const k of s) { if (k === TrialKind.Left) l++; else if (k === TrialKind.Right) r++; else b++; }
      assert.equal(l, 10);
      assert.equal(r, 10);
      assert.equal(b, 10);
    }
  });

  test('SameRandomSource_GivesSameOrder', () => {
    const f = TestSupport.params().fixed;
    assert.deepEqual(TrialScheduler.create(f, new TestRandom(42)), TrialScheduler.create(f, new TestRandom(42)));
  });

  test('WrongCounts_AreRejected', () => {
    const f = TestSupport.params().fixed;
    const s = TrialScheduler.create(f, new TestRandom(7));
    for (let i = 0; i < s.length; i++)
      if (s[i] === TrialKind.Right) { s[i] = TrialKind.Left; break; }
    assert.throws(() => TrialScheduler.validate(s, f), { name: 'Error' });
  });

  test('EachPosition_IsBalanced', () => {
    const f = TestSupport.params().fixed;
    const rng = new TestRandom(2026);
    const runs = 6000;
    const left = new Array(30).fill(0);
    for (let n = 0; n < runs; n++) {
      const s = TrialScheduler.create(f, rng);
      for (let i = 0; i < 30; i++) if (s[i] === TrialKind.Left) left[i]++;
    }
    for (let i = 0; i < 30; i++) near(left[i] / runs, 1.0 / 3.0, 0.03, '位置 ' + i);
  });
});

describe('SessionJudgeTests', () => {
  /** 左10・右10・映像なし10。向きのある試行の先頭から matches 回を一致にし、invalid 回を無効にする。 */
  function judge(matches, invalid, otherwise = TrialOutcome.NoMovement) {
    const kinds = [], outcomes = [];
    let directional = 0;
    for (let i = 0; i < 30; i++) {
      const k = i < 10 ? TrialKind.Left : i < 20 ? TrialKind.Right : TrialKind.Blank;
      kinds.push(k);
      if (k === TrialKind.Blank) { outcomes.push(TrialOutcome.NoMovement); continue; }
      let o;
      if (directional < matches) o = k === TrialKind.Left ? TrialOutcome.Left : TrialOutcome.Right;
      else if (directional < matches + invalid) o = TrialOutcome.Invalid;
      else o = otherwise;
      outcomes.push(o);
      directional++;
    }
    return SessionJudge.judge(kinds, outcomes, TestSupport.params());
  }

  test('Matches14_IsNotConfirmed', () => assert.equal(judge(14, 0).result, SessionResult.NotConfirmed));
  test('Matches15_IsMatched', () => assert.equal(judge(15, 0).result, SessionResult.Matched));
  test('Matches20_IsMatched', () => assert.equal(judge(20, 0).result, SessionResult.Matched));

  test('Valid15_IsUnmeasurable_EvenWith15Matches', () => {
    const j = judge(15, 5);
    assert.equal(j.validDirectional, 15);
    assert.equal(j.result, SessionResult.Unmeasurable);
    assert.equal(j.reason, UnmeasurableReason.TooFewValidTrials);
  });

  test('Valid16_With15Matches_IsMatched', () => {
    const j = judge(15, 4);
    assert.equal(j.validDirectional, 16);
    assert.equal(j.result, SessionResult.Matched);
  });

  test('Valid16_With14Matches_IsNotConfirmed', () => {
    const j = judge(14, 4);
    assert.equal(j.validDirectional, 16);
    assert.equal(j.result, SessionResult.NotConfirmed);
  });

  test('NoMovement_IsValidButMismatch', () => {
    const j = judge(14, 0, TrialOutcome.NoMovement);
    assert.equal(j.validDirectional, 20);
    assert.equal(j.matches, 14);
  });

  test('OppositeDirection_IsMismatch', () => {
    const kinds = [], outcomes = [];
    for (let i = 0; i < 10; i++) { kinds.push(TrialKind.Left); outcomes.push(TrialOutcome.Right); }
    for (let i = 0; i < 10; i++) { kinds.push(TrialKind.Right); outcomes.push(TrialOutcome.Left); }
    const j = SessionJudge.judge(kinds, outcomes, TestSupport.params());
    assert.equal(j.matches, 0);
    assert.equal(j.result, SessionResult.NotConfirmed);
  });

  test('BlankTrials_CountDirectionalMovementsOnly', () => {
    const kinds = [], outcomes = [];
    for (let i = 0; i < 10; i++) { kinds.push(TrialKind.Left); outcomes.push(TrialOutcome.Left); }
    for (let i = 0; i < 10; i++) { kinds.push(TrialKind.Right); outcomes.push(TrialOutcome.Right); }
    const blankOutcomes = [TrialOutcome.Left, TrialOutcome.Right, TrialOutcome.Left, TrialOutcome.NoMovement, TrialOutcome.Invalid,
      TrialOutcome.NoMovement, TrialOutcome.NoMovement, TrialOutcome.NoMovement, TrialOutcome.NoMovement, TrialOutcome.NoMovement];
    for (const o of blankOutcomes) { kinds.push(TrialKind.Blank); outcomes.push(o); }
    const j = SessionJudge.judge(kinds, outcomes, TestSupport.params());
    assert.equal(j.blankDirectional, 3);
    assert.equal(j.validBlank, 9);
    assert.equal(j.matches, 20);
  });

  test('WrongNumberOfDirectionalTrials_Throws', () => {
    const kinds = [TrialKind.Left, TrialKind.Right];
    const outcomes = [TrialOutcome.Left, TrialOutcome.Right];
    assert.throws(() => SessionJudge.judge(kinds, outcomes, TestSupport.params()), { name: 'Error' });
  });
});

describe('SeriesJudgeTests', () => {
  const T0 = utc(2026, 12, 1, 9);
  const Key = 'ipad|iPad16,3|grating|1.1.0';
  const Y = SessionResult.Matched;
  const N = SessionResult.NotConfirmed;
  const ymd = d => d.toISOString().slice(0, 10);

  function M(hoursFromT0, r, kind = MeasurementKind.Real, key = Key) {
    const t = addHours(T0, hoursFromT0);
    return new MeasurementSummary({
      id: 'm' + String(hoursFromT0), subjectId: 's1', startUtc: t, startLocalDate: ymd(t), kind, result: r, seriesKey: key,
    });
  }

  const build = (now, ...ms) => SeriesJudge.build(ms, TestSupport.params(), now);
  const now = h => addHours(T0, h);
  const sameTime = (a, b) => assert.equal(a?.getTime(), b.getTime());

  test('TwoMatched_IsResponsive', () => {
    const s = build(now(10), M(0, Y), M(3, Y));
    assert.equal(s.length, 1);
    assert.equal(s[0].status, SeriesStatus.Responsive);
    sameTime(s[0].decidedUtc, addHours(T0, 3));
  });

  test('FourNotConfirmed_IsUnclearAtFourth', () => {
    let s = build(now(20), M(0, N), M(3, N), M(6, N));
    assert.equal(s[0].status, SeriesStatus.InProgress);
    s = build(now(20), M(0, N), M(3, N), M(6, N), M(9, N));
    assert.equal(s[0].status, SeriesStatus.Unclear);
    assert.equal(s[0].counted.length, 4);
  });

  test('OneMatchedThenFourNot_IsUnclearAtFifth', () => {
    let s = build(now(20), M(0, Y), M(3, N), M(6, N), M(9, N));
    assert.equal(s[0].status, SeriesStatus.InProgress);
    s = build(now(20), M(0, Y), M(3, N), M(6, N), M(9, N), M(12, N));
    assert.equal(s[0].status, SeriesStatus.Unclear);
  });

  test('SecondMatchAtFifth_IsResponsive', () => {
    const s = build(now(20), M(0, Y), M(3, N), M(6, N), M(9, N), M(12, Y));
    assert.equal(s[0].status, SeriesStatus.Responsive);
    assert.equal(s[0].counted.length, 5);
  });

  test('LessThanTwoHours_IsNotCounted', () => {
    const s = build(now(10), M(0, Y), M(2 - 1.0 / 60, Y));
    assert.equal(s[0].counted.length, 1);
    assert.equal(s[0].status, SeriesStatus.InProgress);
  });

  test('ExactlyTwoHours_IsCounted', () => {
    const s = build(now(10), M(0, Y), M(2, Y));
    assert.equal(s[0].counted.length, 2);
    assert.equal(s[0].status, SeriesStatus.Responsive);
  });

  test('ExactlySevenDays_IsInsideWindow', () => {
    const s = build(now(24 * 7 + 1), M(0, Y), M(24 * 7, Y));
    assert.equal(s.length, 1);
    assert.equal(s[0].status, SeriesStatus.Responsive);
  });

  test('JustOverSevenDays_StartsNewSeries', () => {
    const s = build(now(24 * 7 + 1), M(0, Y), M(24 * 7 + 1.0 / 3600, Y));
    assert.equal(s.length, 2);
    assert.equal(s[0].status, SeriesStatus.Expired);
    assert.equal(s[1].status, SeriesStatus.InProgress);
    assert.equal(s[1].counted.length, 1);
  });

  test('InProgressSeries_ExpiresAfterSevenDays', () => {
    assert.equal(build(now(24 * 7), M(0, Y))[0].status, SeriesStatus.InProgress);
    assert.equal(build(now(24 * 7 + 0.01), M(0, Y))[0].status, SeriesStatus.Expired);
  });

  test('UnmeasurableAbortedAndPractice_AreNotCounted', () => {
    const s = build(now(30),
      M(0, Y),
      M(3, SessionResult.Unmeasurable),
      M(6, SessionResult.Aborted),
      M(9, Y, MeasurementKind.Practice),
      M(12, N));
    assert.equal(s.length, 1);
    assert.equal(s[0].counted.length, 2);
    assert.equal(s[0].matched, 1);
    assert.equal(s[0].status, SeriesStatus.InProgress);
  });

  test('DifferentDeviceOrStimulus_AreSeparateSeries', () => {
    const s = build(now(30), M(0, Y), M(3, Y, MeasurementKind.Real, 'ipad|iPad16,3|face|1.1.0'));
    assert.equal(s.length, 2);
    assert.equal(s[0].status, SeriesStatus.InProgress);
    assert.equal(s[1].status, SeriesStatus.InProgress);
  });

  test('AfterDecision_NextMeasurementStartsNewSeries', () => {
    const s = build(now(30), M(0, Y), M(3, Y), M(6, N));
    assert.equal(s.length, 2);
    assert.equal(s[0].status, SeriesStatus.Responsive);
    assert.equal(s[1].counted.length, 1);
  });

  for (const [counted, matched, expected] of [[0, 0, 4], [1, 0, 3], [1, 1, 4], [2, 1, 3], [3, 0, 2], [3, 1, 2], [4, 1, 1]]) {
    test(`MaxRemaining(${counted}, ${matched}, ${expected})`, () => {
      assert.equal(SeriesJudge.maxRemaining(counted, matched, TestSupport.params().fixed), expected);
    });
  }

  test('MaxRemaining_IsZeroWhenDecided', () => {
    const f = TestSupport.params().fixed;
    assert.equal(SeriesJudge.maxRemaining(2, 2, f), 0);
    assert.equal(SeriesJudge.maxRemaining(4, 0, f), 0);
  });

  test('NextAllowed_IsTwoHoursAfterLastCounted', () => {
    const s = build(now(4), M(0, N), M(3, N));
    sameTime(s[0].nextAllowedUtc, addHours(T0, 5));
  });

  test('CheckStart_DailyLimitCountsAllStartedMeasurements', () => {
    const p = TestSupport.params();
    const list = [
      M(0, SessionResult.Aborted),
      M(0.5, Y, MeasurementKind.Practice),
      M(1, SessionResult.Unmeasurable),
    ];
    const today = ymd(T0);
    let c = SeriesJudge.checkStart(list, Key, today, now(5), p);
    assert.equal(c.todayCount, 3);
    assert.equal(c.dailyLimitReached, false);
    list.push(M(3, N));
    c = SeriesJudge.checkStart(list, Key, today, now(5), p);
    assert.equal(c.todayCount, 4);
    assert.equal(c.dailyLimitReached, true);
  });

  test('CheckStart_BeforeInterval_AllowsPracticeOnly', () => {
    const p = TestSupport.params();
    const list = [M(0, N)];
    const today = ymd(T0);
    let c = SeriesJudge.checkStart(list, Key, today, now(1.5), p);
    assert.equal(c.realAllowed, false);
    sameTime(c.nextRealAllowedUtc, addHours(T0, 2));
    c = SeriesJudge.checkStart(list, Key, today, now(2), p);
    assert.equal(c.realAllowed, true);
  });
});
