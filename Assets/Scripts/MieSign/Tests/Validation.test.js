// 検証のモード（一覧・集計・書き出し・盲検の採点・パラメータの比較）（元: Tests/EditMode/ValidationTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near, utc, addMinutes } from './TestSupport.js';
import { parseJson } from '../Core/Json/JsonValue.js';
import { JsonWriter } from '../Core/Json/JsonWriter.js';
import { AppSettings } from '../Core/IO/AppSettings.js';
import { MeasurementStore } from '../Core/IO/MeasurementStore.js';
import { SessionJudge, SessionJudgment } from '../Core/Judgment/SessionJudge.js';
import { SessionAnalysisResult } from '../Core/Analysis/SessionAnalyzer.js';
import { MeasurementRecord, TrialRecord } from '../Core/Models/Records.js';
import { MeasurementKind, StimulusMode, SessionResult, DeviceOrientation, TrialKind, TrialOutcome } from '../Core/Models/Enums.js';
import { ResultTexts } from '../Core/Presentation/ResultTexts.js';
import { ValidationCatalog } from '../Core/Validation/ValidationCatalog.js';
import { ValidationSummary, ValidationVerdict } from '../Core/Validation/ValidationSummary.js';
import { ValidationCsv } from '../Core/Validation/ValidationCsv.js';
import { BlindScoring } from '../Core/Validation/BlindScoring.js';
import { ParamsComparison } from '../Core/Validation/ParamsComparison.js';

const T0 = utc(2026, 12, 25, 1);
let n = 0;

/** 検証の計測（向きのある20試行のうち correct 回が映像の向きと一致、映像なし10試行）。 */
function session(testId, condition, result, correct,
  { subject = 'p1', pauses = 0, device = 'iPad16,3', o = DeviceOrientation.LandscapeLeft, minutes = 0 } = {}) {
  n++;
  const r = new MeasurementRecord({
    id: '20261225T010000Z-' + n.toString(16).padStart(8, '0'), subjectId: subject, kind: MeasurementKind.Validation, mode: StimulusMode.Grating,
    startUtc: addMinutes(T0, minutes), endUtc: addMinutes(T0, minutes + 4), startLocalDate: '2026-12-25', seriesKey: 'k',
    result, pauseCount: pauses, deviceModel: device, orientation: o, validationTest: testId, validationCondition: condition,
    subjectRightSign: -1, videoStartT: 1.0, videoFile: MeasurementStore.VideoFile,
  });
  let idx = 0;
  for (let i = 0; i < 20; i++) {
    const kind = i % 2 === 0 ? TrialKind.Left : TrialKind.Right;
    const wrong = kind === TrialKind.Left ? TrialOutcome.Right : TrialOutcome.Left;
    const outcome = i < correct ? (kind === TrialKind.Left ? TrialOutcome.Left : TrialOutcome.Right) : (i % 3 === 0 ? TrialOutcome.Invalid : wrong);
    r.trials.push(new TrialRecord({ index: idx, kind, outcome, onsetT: 5 + idx * 8.0 }));
    idx++;
  }
  for (let i = 0; i < 10; i++) {
    r.trials.push(new TrialRecord({ index: idx, kind: TrialKind.Blank, outcome: TrialOutcome.NoMovement, onsetT: 5 + idx * 8.0 }));
    idx++;
  }
  r.matches = r.trials.filter(t => SessionJudge.isMatch(t.kind, t.outcome)).length;
  return r;
}

describe('ValidationCatalogTests', () => {
  test('Catalog_HasV01ToV11_AndConditionsForTheMeasuredTests', () => {
    assert.deepEqual(ValidationCatalog.Tests.map(t => t.id), Array.from({ length: 11 }, (_, i) => 'V-' + String(i + 1).padStart(2, '0')));
    assert.deepEqual(ValidationCatalog.measuredTests.map(t => t.id), ['V-02', 'V-03', 'V-04', 'V-06', 'V-07']);
    for (const t of ValidationCatalog.Tests) {
      assert.ok(t.measured ? t.conditions.length > 0 : t.howInApp.length > 0, t.id);
      for (const s of [t.title, t.method, t.criterion, t.howInApp, ...t.conditions.flatMap(c => [c.name, c.instruction])])
        assert.equal(ResultTexts.findForbidden(s), null, s);
    }
    assert.equal(ValidationCatalog.label('V-02', 'photo'), 'V-02 動かない目（顔写真）');
    assert.equal(ValidationCatalog.label('V-04', 'unknown'), 'V-04 見える条件');
    assert.ok(ValidationCatalog.find('V-03').criterion.includes('5%以下'));
  });

  test('ValidationFields_RoundTrip_AndOnlyValidationRecordsWriteThem', () => {
    const r = session('V-02', 'photo', SessionResult.NotConfirmed, 3);
    const back = MeasurementRecord.fromJson(r.toJson());
    assert.equal(back.kind, MeasurementKind.Validation);
    assert.equal(back.validationTest, 'V-02');
    assert.equal(back.validationCondition, 'photo');
    r.kind = MeasurementKind.Practice;
    assert.equal(r.toJson().includes('"validation"'), false);
    assert.equal(MeasurementRecord.fromJson(r.toJson()).validationTest, '');
  });

  test('ValidationSettings_RoundTrip', () => {
    const s = Object.assign(new AppSettings(), { validationMode: true, validationTest: 'V-06', validationCondition: 'dark', validationParamsFile: 'params-v1.2.json' });
    const w = new JsonWriter();
    s.write(w);
    const back = AppSettings.read(parseJson(w.toString()));
    assert.equal(back.validationMode, true);
    assert.equal(back.validationTest, 'V-06');
    assert.equal(back.validationCondition, 'dark');
    assert.equal(back.validationParamsFile, 'params-v1.2.json');
    assert.equal(new AppSettings().validationMode, false);
  });
});

describe('ValidationSummaryTests', () => {
  function one(list, byOrientation = false) {
    const groups = ValidationSummary.build(list, TestSupport.params(), byOrientation);
    assert.equal(groups.length, 1);
    return groups[0];
  }

  test('V02_PassesOnlyWithNoMatchedSession_AndSkipsAbortedAndSimulated', () => {
    const list = [
      session('V-02', 'photo', SessionResult.NotConfirmed, 2),
      session('V-02', 'photo', SessionResult.Unmeasurable, 0),
      session('V-02', 'photo', SessionResult.Aborted, 0),
    ];
    const sim = session('V-02', 'photo', SessionResult.Matched, 20);
    sim.simulated = true;
    list.push(sim);
    const g = one(list);
    assert.equal(g.sessions, 2);
    assert.equal(g.aborted, 1);
    assert.equal(g.verdict, ValidationVerdict.Pass);
    list.push(session('V-02', 'photo', SessionResult.Matched, 16));
    assert.equal(one(list).verdict, ValidationVerdict.Fail);
    const simOnly = ValidationSummary.build([sim], TestSupport.params(), false, true);
    assert.equal(simOnly.length, 1);
    assert.equal(simOnly[0].verdict, ValidationVerdict.Fail);
  });

  test('V04_NeedsTrialAccuracyAndMatchedSessions_AtLeast80Percent', () => {
    const list = [
      session('V-04', 'viewing', SessionResult.Matched, 18),
      session('V-04', 'viewing', SessionResult.Matched, 17),
    ];
    let g = one(list);
    assert.equal(g.directionalTrials, 40);
    assert.equal(g.correctTrials, 35);
    near(g.trialAccuracy, 0.875, 1e-9);
    assert.equal(g.verdict, ValidationVerdict.Pass);
    // 「測定できず」も分母に入れる（判定できなかった試行は正しくないとして数える）
    list.push(session('V-04', 'viewing', SessionResult.Unmeasurable, 0));
    g = one(list);
    near(g.trialAccuracy, 35.0 / 60, 1e-9);
    near(g.matchedRate, 2.0 / 3, 1e-9);
    assert.equal(g.verdict, ValidationVerdict.Fail);
  });

  test('V03_CountsParticipantsLikeTheSeries_AndWaitsFor20People', () => {
    const list = [];
    for (let p = 0; p < 19; p++)
      for (let k = 0; k < 5; k++)
        list.push(session('V-03', 'covered', SessionResult.NotConfirmed, 10, { subject: 'p' + p, minutes: k * 10 }));
    assert.equal(one(list).verdict, ValidationVerdict.NotEnoughData);
    for (let k = 0; k < 5; k++)
      list.push(session('V-03', 'covered', k < 2 ? SessionResult.Matched : SessionResult.NotConfirmed, 15, { subject: 'p19', minutes: k * 10 }));
    let g = one(list);
    assert.equal(g.participants, 20);
    assert.equal(g.participantsResponded, 1);
    assert.equal(g.verdict, ValidationVerdict.Pass); // 1/20 = 5%
    // 6回目以降の「一致あり」は数えない（判定できた最初の5回だけ）
    list.push(session('V-03', 'covered', SessionResult.Matched, 15, { subject: 'p0', minutes: 60 }));
    list.push(session('V-03', 'covered', SessionResult.Matched, 15, { subject: 'p0', minutes: 70 }));
    assert.equal(one(list).participantsResponded, 1);
    for (let k = 0; k < 2; k++) list.push(session('V-03', 'covered', SessionResult.Matched, 15, { subject: 'p20', minutes: k * 10 }));
    g = one(list);
    assert.equal(g.participantsResponded, 2);
    assert.equal(g.verdict, ValidationVerdict.Fail); // 2/21 > 5%
  });

  test('V06_FailsWhenASessionWasNeitherPausedNorUnmeasurable', () => {
    const list = [
      session('V-06', 'eyes-closed', SessionResult.NotConfirmed, 5, { pauses: 1 }),
      session('V-06', 'eyes-closed', SessionResult.Unmeasurable, 0),
    ];
    assert.equal(one(list).verdict, ValidationVerdict.Pass);
    list.push(session('V-06', 'eyes-closed', SessionResult.NotConfirmed, 5));
    const g = one(list);
    assert.equal(g.qualityMissed, 1);
    assert.equal(g.verdict, ValidationVerdict.Fail);
  });

  test('Groups_SplitByConditionDeviceAndOrientation', () => {
    const list = [
      session('V-02', 'photo', SessionResult.NotConfirmed, 1, { o: DeviceOrientation.LandscapeLeft }),
      session('V-02', 'photo', SessionResult.NotConfirmed, 1, { o: DeviceOrientation.LandscapeRight }),
      session('V-02', 'model', SessionResult.NotConfirmed, 1),
      session('V-02', 'photo', SessionResult.NotConfirmed, 1, { device: 'iPhone18,1' }),
      session('V-07', 'patient', SessionResult.Matched, 16),
    ];
    const p = TestSupport.params();
    assert.equal(ValidationSummary.build(list, p).length, 4);
    assert.equal(ValidationSummary.build(list, p, true).length, 5);
    assert.equal(ValidationSummary.build(list, p).at(-1).verdict, ValidationVerdict.RecordOnly);
  });
});

/** 引用符を考えて CSV の1行を欄に分ける。 */
function fields(line) {
  const list = [];
  let sb = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && i + 1 < line.length && line[i + 1] === '"') { sb += '"'; i++; }
      else if (c === '"') quoted = false;
      else sb += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { list.push(sb); sb = ''; }
    else sb += c;
  }
  list.push(sb);
  return list;
}

const lines = text => text.replace(/\n+$/, '').split('\n');

describe('ValidationExportTests', () => {
  test('Csv_HasOneRowPerSessionAndTrial_WithTheSameColumns', () => {
    const a = session('V-04', 'viewing', SessionResult.Matched, 18, { subject: 'P,01' });
    const b = session('V-02', 'photo', SessionResult.NotConfirmed, 2, { subject: 'P02' });
    const names = { 'P,01': '参加者"1"', P02: 'P02' };
    const sessions = lines(ValidationCsv.sessions([b, a], id => names[id], 'UTC'));
    assert.equal(sessions.length, 3);
    assert.equal(sessions[0], ValidationCsv.SessionsHeader);
    assert.ok(sessions.some(l => l.includes('"参加者""1"""')));
    const columns = fields(sessions[0]).length;
    assert.equal(fields(sessions.find(l => l.includes('V-02'))).length, columns);
    const row = fields(sessions.find(l => l.includes('V-04')));
    assert.equal(row.length, columns);
    assert.equal(row[1], '参加者"1"');
    assert.equal(row[4], 'iPad16,3'); // 機種の識別子のカンマは引用符で囲む
    const trials = lines(ValidationCsv.trials([a, b], () => 'x'));
    assert.equal(trials.length, 1 + 60);
    assert.equal(fields(trials[1]).length, ValidationCsv.TrialsHeader.split(',').length);
  });

  test('BlindSheet_HasNoDirections_AndTheKeyUsesVideoSides', () => {
    const p = TestSupport.params();
    const r = session('V-04', 'viewing', SessionResult.Matched, 20);
    assert.equal(BlindScoring.canExport(r), true);
    const sheet = lines(BlindScoring.sheet(r, p));
    assert.equal(sheet.length, 31);
    for (const line of sheet.slice(1))
      assert.equal(line.includes('右') || line.includes('左') || line.includes('なし'), false, line);
    // 番号1（index 0）：onsetT 5、動画の0秒が1.0 → 4.00から10.00
    assert.equal(sheet[1], '1,4.00,' + (4 + p.fixed.stimulusSec).toFixed(2) + ',,');
    const key = lines(BlindScoring.key(r));
    assert.equal(key.length, 31);
    assert.equal(key[1], '1,左,右,右,1'); // 番号1は左。subjectRightSign −1 なので、対象の方の左は動画の右
    assert.equal(key[2], '2,右,左,左,1');
    assert.equal(key[21], '21,なし,なし,なし,0');
    assert.equal(BlindScoring.videoSide(TrialKind.Left, +1), '左');
    assert.equal(BlindScoring.videoSideOutcome(TrialOutcome.Invalid, -1), '判定できない');
    r.videoStartT = NaN;
    assert.equal(BlindScoring.canExport(r), false);
    assert.equal(ResultTexts.findForbidden(BlindScoring.readMe(r, p, 'eyes.mp4', '12月25日')), null);
  });

  test('ParamsComparison_ReportsChangedAndMissing_AndSkipsAborted', async () => {
    const a = session('V-04', 'viewing', SessionResult.Matched, 18);
    const b = session('V-04', 'viewing', SessionResult.NotConfirmed, 12, { minutes: 10 });
    const c = session('V-04', 'viewing', SessionResult.Matched, 16, { minutes: 20 });
    const d = session('V-04', 'viewing', SessionResult.Aborted, 0, { minutes: 30 });
    function analyze(r) {
      if (r === c) return null;
      const j = Object.assign(new SessionJudgment(), { result: r === b ? SessionResult.Matched : r.result, matches: r === b ? 15 : r.matches, validDirectional: 20 });
      return Object.assign(new SessionAnalysisResult(), { judgment: j });
    }
    const rows = await ParamsComparison.compare([d, c, b, a], analyze);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].record, a);
    assert.equal(rows[0].changed, false);
    assert.equal(rows[1].changed, true);
    assert.equal(rows[2].newResult, null);
    assert.equal(ParamsComparison.summary(rows), '3 件のうち、一致の数か結果が変わったもの 1 件（結果が変わったもの 1 件）、解析し直せなかったもの 1 件');
    const csv = lines(ParamsComparison.toCsv(rows, '1.2.0', id => id));
    assert.equal(csv.length, 4);
    assert.ok(csv[2].endsWith(',1.2.0,Matched,15,20,1'), csv[2]);
  });
});
