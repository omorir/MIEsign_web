// tools/chance_probability.py と同じ確率を JS でも確かめる（設計書「判定ロジック」。元: Tests/EditMode/ProbabilityTests.cs）。
// できるだけアプリの判定のコード（SessionJudge・SeriesJudge）を通して数える。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near, utc, addHours } from './TestSupport.js';
import { SessionJudge } from '../Core/Judgment/SessionJudge.js';
import { SeriesJudge, MeasurementSummary } from '../Core/Judgment/SeriesJudge.js';
import { MeasurementKind, SessionResult, SeriesStatus, TrialKind, TrialOutcome } from '../Core/Models/Enums.js';

function comb(n, k) {
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return r;
}

function binomTail(k, n, p) {
  let s = 0;
  for (let i = k; i <= n; i++) s += comb(n, i) * Math.pow(p, i) * Math.pow(1 - p, n - i);
  return s;
}

const seriesProb = ps => binomTail(2, 5, ps);

function popCount(v) {
  let c = 0;
  while (v !== 0) { v &= v - 1; c++; }
  return c;
}

/** 目の応答（左 a 回・右 b 回・残りは動きなし、並びは固定）に対し、刺激（左10・右10）の並べ方をすべて試す。 */
function fixedPatternProbability(a, b) {
  const prm = TestSupport.params();
  const eye = [];
  for (let i = 0; i < 20; i++) eye.push(i < a ? TrialOutcome.Left : i < a + b ? TrialOutcome.Right : TrialOutcome.NoMovement);
  const kinds = new Array(20);
  let hits = 0, count = 0;
  for (let mask = 0; mask < 1 << 20; mask++) {
    if (popCount(mask) !== 10) continue;
    count++;
    for (let i = 0; i < 20; i++) kinds[i] = ((mask >> i) & 1) === 1 ? TrialKind.Left : TrialKind.Right;
    if (SessionJudge.judge(kinds, eye, prm).result === SessionResult.Matched) hits++;
  }
  return { p: hits / count, count };
}

/** Python と同じ組合せの式。 */
function fixedPatternFormula(a, b) {
  const c = 20 - a - b;
  let hits = 0;
  for (let x = 0; x <= Math.min(a, 10); x++)
    for (let y = 0; y <= Math.min(b, 10 - x); y++) {
      const z = 10 - x - y;
      if (z < 0 || z > c) continue;
      if (x + (b - y) >= 15) hits += comb(a, x) * comb(b, y) * comb(c, z);
    }
  return hits / comb(20, 10);
}

describe('ProbabilityTests', () => {
  test('RandomEyes_SessionAndSeries', () => {
    const p = binomTail(15, 20, 0.5);
    near(p, 0.0207, 1e-4);
    near(p, 21700.0 / 1048576.0, 1e-15);
    near(seriesProb(p), 0.0041, 1e-4);
  });

  test('SeeingPerson_At80Percent', () => {
    near(binomTail(15, 20, 0.80), 0.804, 1e-3);
  });

  /** 結果が決まった時点で終える規則（SeriesJudge）でも、5回中2回以上と同じ確率になる。 */
  test('EarlyStopSeries_ThroughSeriesJudge_EqualsBinomial', () => {
    const prm = TestSupport.params();
    const ps = binomTail(15, 20, 0.5);
    const t0 = utc(2026, 12, 1);
    let total = 0;
    for (let mask = 0; mask < 32; mask++) {
      const ms = [];
      for (let i = 0; i < 5; i++) {
        ms.push(new MeasurementSummary({
          id: 'm' + i, subjectId: 's', startUtc: addHours(t0, 3 * i), startLocalDate: 'x',
          kind: MeasurementKind.Real, result: ((mask >> i) & 1) === 1 ? SessionResult.Matched : SessionResult.NotConfirmed, seriesKey: 'k',
        }));
      }
      const series = SeriesJudge.build(ms, prm, addHours(t0, 20));
      if (series[0].status !== SeriesStatus.Responsive) continue;
      let prob = 1;
      for (let i = 0; i < 5; i++) prob *= ((mask >> i) & 1) === 1 ? ps : 1 - ps;
      total += prob;
    }
    near(total, seriesProb(ps), 1e-12);
  });

  /** いつも同じ向きに動く目は、左右が10回ずつなので一致は最大10回。 */
  test('AlwaysSameDirection_NeverMatches', () => {
    assert.equal(fixedPatternProbability(20, 0).p, 0.0);
  });

  /** 理論上もっとも不利な並び方（左11・右9）：1回 3.49%、シリーズ 1.13%。刺激の並べ方をすべて（20C10 通り）数え、SessionJudge で判定する。 */
  test('WorstFixedPattern_BruteForceThroughSessionJudge', () => {
    const { p, count } = fixedPatternProbability(11, 9);
    assert.equal(count, 184756);
    near(p, 0.0349, 1e-4);
    near(seriesProb(p), 0.0113, 1e-4);
  });

  test('WorstFixedPattern_IsTheMaximum', () => {
    let worst = 0, wa = -1, wb = -1;
    for (let a = 0; a <= 20; a++)
      for (let b = 0; a + b <= 20; b++) {
        const v = fixedPatternFormula(a, b);
        if (v > worst) { worst = v; wa = a; wb = b; }
      }
    near(worst, 0.0349, 1e-4);
    assert.equal(Math.max(wa, wb), 11);
    assert.equal(Math.min(wa, wb), 9);
  });
});
