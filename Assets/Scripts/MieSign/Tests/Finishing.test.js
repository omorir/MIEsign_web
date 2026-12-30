// 設定・対象者の管理・動画の削除・使い方の文・PDF・報告書（元: Tests/EditMode/FinishingTests.cs）。
// Unity 版の一時フォルダの代わりに、メモリ上の保存先（MemoryFileSystem）を使う。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near, utc, addHours, addMinutes, addSeconds, addDays } from './TestSupport.js';
import { parseJson } from '../Core/Json/JsonValue.js';
import { AppSettings, TextSizeSetting } from '../Core/IO/AppSettings.js';
import { MeasurementStore } from '../Core/IO/MeasurementStore.js';
import { MemoryFileSystem } from '../Core/IO/MemoryFileSystem.js';
import { SeriesJudge } from '../Core/Judgment/SeriesJudge.js';
import { MeasurementRecord, SubjectRecord, TrialRecord } from '../Core/Models/Records.js';
import { MeasurementKind, StimulusMode, SessionResult, AbortReason, TrialKind, TrialOutcome } from '../Core/Models/Enums.js';
import { GuideTexts } from '../Core/Presentation/GuideTexts.js';
import { ResultTexts } from '../Core/Presentation/ResultTexts.js';
import { PdfDocument, PdfPage } from '../Core/Report/PdfDocument.js';
import { ReportBuilder, ReportInput } from '../Core/Report/ReportBuilder.js';

const newStore = () => new MeasurementStore(new MemoryFileSystem());
const dirGone = async (store, id) => (await store.fs.keys(store.measurementDir(id) + '/')).length === 0;

describe('AppSettingsTests', () => {
  test('Defaults_AskForConsent_AndKeepBackupAndLockOff', () => {
    const s = new AppSettings();
    assert.equal(s.consentDone, false);
    assert.equal(s.backupEnabled, false);
    assert.equal(s.lockEnabled, false);
    assert.equal(s.practiceMode, false);
    assert.equal(s.mode, StimulusMode.Grating);
    assert.equal(s.textSize, TextSizeSetting.System);
  });

  test('Settings_RoundTrip_ThroughTheStore', async () => {
    const store = newStore();
    assert.equal((await store.loadSettings()).consentDone, false);
    const s = Object.assign(new AppSettings(), {
      consentVersion: AppSettings.CurrentConsentVersion,
      consentUtc: utc(2026, 12, 25, 1, 2, 3),
      subjectId: 'abc',
      mode: StimulusMode.Face,
      practiceMode: true,
      lockEnabled: true,
      backupEnabled: true,
      textSize: TextSizeSetting.ExtraLarge,
    });
    await store.saveSettings(s);
    const r = await store.loadSettings();
    assert.equal(r.consentDone, true);
    assert.equal(r.consentUtc.getTime(), s.consentUtc.getTime());
    assert.equal(r.subjectId, 'abc');
    assert.equal(r.mode, StimulusMode.Face);
    assert.equal(r.practiceMode, true);
    assert.equal(r.lockEnabled, true);
    assert.equal(r.backupEnabled, true);
    assert.equal(r.textSize, TextSizeSetting.ExtraLarge);
  });

  test('BrokenOrOddSettings_FallBackToDefaults', async () => {
    const store = newStore();
    await store.fs.write(MeasurementStore.SettingsFile, '{ not json');
    assert.equal((await store.loadSettings()).consentDone, false);
    const odd = AppSettings.read(parseJson('{"consentVersion":"x","textSize":"Huge","mode":3,"lockEnabled":1}'));
    assert.equal(odd.consentVersion, 0);
    assert.equal(odd.textSize, TextSizeSetting.System);
    assert.equal(odd.mode, StimulusMode.Grating);
    assert.equal(odd.lockEnabled, false);
  });

  test('TextScale_FollowsTheChoice_AndCapsTheSystemSize', () => {
    near(AppSettings.textScale(TextSizeSetting.Standard, 2), 1.0, 1e-6);
    near(AppSettings.textScale(TextSizeSetting.Large, 1), 1.2, 1e-6);
    near(AppSettings.textScale(TextSizeSetting.ExtraLarge, 1), 1.4, 1e-6);
    near(AppSettings.textScale(TextSizeSetting.System, 0.8), 1.0, 1e-6);
    near(AppSettings.textScale(TextSizeSetting.System, NaN), 1.0, 1e-6);
    near(AppSettings.textScale(TextSizeSetting.System, 1.25), 1.25, 1e-6);
    near(AppSettings.textScale(TextSizeSetting.System, 3.1), 1.4, 1e-6);
  });
});

describe('SubjectManagementTests', () => {
  const record = (id, subject, start) => new MeasurementRecord({
    id, subjectId: subject, kind: MeasurementKind.Real, mode: StimulusMode.Grating, startUtc: start,
    endUtc: addMinutes(start, 4), startLocalDate: '2026-12-25', seriesKey: 'k', result: SessionResult.Matched,
    paramsVersion: TestSupport.params().version,
  });

  test('Nickname_IsTrimmed_AndLimitedTo20Characters', () => {
    const a = MeasurementStore.checkNickname('  父  ');
    assert.equal(a.error, null);
    assert.equal(a.nickname, '父');
    assert.equal(MeasurementStore.checkNickname('   ').error, '呼び名を入れてください');
    assert.equal(MeasurementStore.checkNickname('あ'.repeat(21)).error, '呼び名は20文字までにしてください');
  });

  test('RenameAndDeleteSubject_RemoveOnlyThatSubjectsRecords', async () => {
    const store = newStore();
    const t = utc(2026, 12, 25, 1);
    await store.saveSubjects([
      new SubjectRecord({ id: 's1', nickname: '父', createdUtc: t }),
      new SubjectRecord({ id: 's2', nickname: '母', createdUtc: t }),
    ]);
    await store.saveMeasurement(record('20261225T010000Z-aaaaaaaa', 's1', t));
    await store.saveMeasurement(record('20261225T030000Z-bbbbbbbb', 's1', addHours(t, 2)));
    await store.saveMeasurement(record('20261225T050000Z-cccccccc', 's2', addHours(t, 4)));

    assert.equal(await store.renameSubject('s2', ' おかあさん '), null);
    assert.equal((await store.loadSubjects()).find(s => s.id === 's2').nickname, 'おかあさん');
    assert.equal(await store.renameSubject('zz', 'だれか'), '対象者が見つかりません');

    assert.equal(await store.deleteSubject('s1'), 2);
    const subjects = await store.loadSubjects();
    assert.equal(subjects.length, 1);
    assert.equal(subjects[0].id, 's2');
    const left = await store.loadAllRecords();
    assert.equal(left.length, 1);
    assert.equal(left[0].subjectId, 's2');
    assert.ok(await dirGone(store, '20261225T010000Z-aaaaaaaa'));
  });

  test('DeleteAllRecords_KeepsTheSettings', async () => {
    const store = newStore();
    const t = utc(2026, 12, 25, 1);
    await store.saveSubjects([new SubjectRecord({ id: 's1', nickname: '父', createdUtc: t })]);
    await store.saveMeasurement(record('20261225T010000Z-aaaaaaaa', 's1', t));
    await store.saveSettings(Object.assign(new AppSettings(), { consentVersion: AppSettings.CurrentConsentVersion }));
    await store.deleteAllRecords();
    assert.equal((await store.loadSubjects()).length, 0);
    assert.equal((await store.loadAllRecords()).length, 0);
    assert.equal((await store.loadSettings()).consentDone, true);
  });
});

describe('VideoDeletionTests', () => {
  test('DeletingVideos_KeepsTheRecords_AndLeavesAMark', async () => {
    const store = newStore();
    const t = utc(2026, 12, 25, 1);
    const ids = ['20261225T010000Z-aaaaaaaa', '20261225T030000Z-bbbbbbbb', '20261225T050000Z-cccccccc'];
    for (const id of ids) {
      await store.saveMeasurement(new MeasurementRecord({
        id, subjectId: 's1', kind: MeasurementKind.Real, startUtc: t, endUtc: addMinutes(t, 4),
        startLocalDate: '2026-12-25', seriesKey: 'k', result: SessionResult.Matched, videoFile: MeasurementStore.VideoFile,
      }));
    }
    await store.fs.write(store.videoPath(ids[0]), new Blob([new Uint8Array(1000)]));
    await store.fs.write(store.videoPath(ids[1]), new Blob([new Uint8Array(500)]));
    const usage = await store.videoUsage();
    assert.equal(usage.count, 2);
    assert.equal(usage.bytes, 1500);

    assert.equal(await store.deleteVideo(ids[0], t), 1000);
    assert.equal(await store.fs.exists(store.videoPath(ids[0])), false);
    assert.equal(await store.videoDeleted(ids[0]), true);
    assert.equal(await store.videoDeleted(ids[1]), false);
    assert.equal(await store.deleteVideo(ids[2], t), 0);
    assert.equal(await store.videoDeleted(ids[2]), false);

    const all = await store.deleteAllVideos(t);
    assert.equal(all.count, 1);
    assert.equal(all.bytes, 500);
    assert.equal((await store.videoUsage()).count, 0);
    assert.equal((await store.loadAllRecords()).length, 3);
    assert.ok(await store.loadRecord(ids[1]));
  });
});

describe('GuideTextTests', () => {
  test('FirstRunTexts_HaveNoForbiddenWords_AndCoverSafetyAndData', () => {
    for (const t of GuideTexts.all()) assert.equal(ResultTexts.findForbidden(t), null, t);
    assert.ok(GuideTexts.BeforeUse.some(t => t.includes('てんかん')));
    assert.ok(GuideTexts.Data.some(t => t.includes('自動でどこかへ送ることはありません')));
    assert.ok(GuideTexts.Everyday.some(t => t.includes('1日に4回')));
  });
});

describe('PdfTests', () => {
  const ascii = b => Buffer.from(b).toString('latin1');

  test('Pdf_HasHeaderTrailer_AndCorrectCrossReference', () => {
    const doc = new PdfDocument();
    doc.title = '題';
    const p = doc.addPage();
    p.text(50, 50, 12, 'あいうABC');
    p.line(50, 80, 300, 80);
    p.rect(50, 100, 100, 40, 0.9, 0.2);
    p.circle(200, 200, 10, true);
    doc.addPage().text(50, 50, 12, '2ページ目');
    const bytes = doc.save(utc(2026, 12, 25));
    const s = ascii(bytes);
    assert.ok(s.startsWith('%PDF-1.4\n'));
    assert.ok(s.trimEnd().endsWith('%%EOF'));

    const sx = s.lastIndexOf('startxref\n');
    const xref = parseInt(s.substring(sx + 10).split('\n')[0], 10);
    assert.ok(s.substring(xref).startsWith('xref\n'));
    const lines = s.substring(xref).split('\n');
    const count = parseInt(lines[1].split(' ')[1], 10);
    assert.equal(count, 6 + 2 * 2 + 1);
    for (let i = 1; i < count; i++) {
      const entry = lines[2 + i];
      assert.equal(entry.trimEnd().length, 18);
      const offset = parseInt(entry.substring(0, 10), 10);
      assert.ok(s.substring(offset).startsWith(i + ' 0 obj\n'), 'object ' + i);
    }
    // 中身の長さ（/Length）が stream と endstream の間の長さと合う
    const at = s.indexOf('/Length ');
    const len = parseInt(s.substring(at + 8).split(' ')[0], 10);
    const start = s.indexOf('stream\n', at) + 7;
    assert.equal(s.substring(start + len, start + len + 10), '\nendstream');
    assert.ok(s.includes('<304230443046004100420043> Tj'));
    assert.ok(s.includes('/Encoding /UniJIS-UCS2-H'));
  });

  test('Pdf_IsDeterministic', () => {
    const make = () => {
      const d = new PdfDocument();
      d.title = 't';
      d.addPage().text(10, 10, 10, '同じ');
      return d.save(utc(2026, 1, 1));
    };
    assert.deepEqual(make(), make());
  });

  test('Wrap_KeepsLinesInsideTheWidth_AndDoesNotStartWithPunctuation', () => {
    const lines = PdfPage.wrap('あいうえおかきくけこ、さしすせそ。', 10, 50);
    for (const l of lines) assert.ok(PdfPage.textWidth(l, 10) <= 60 + 1e-9, l);
    for (const l of lines) assert.ok(!(l.startsWith('、') || l.startsWith('。')), l);
    assert.equal(lines.join(''), 'あいうえおかきくけこ、さしすせそ。');
    assert.equal(PdfPage.wrap('一行目\n二行目', 10, 500).length, 2);
    near(PdfPage.textWidth('0', 10), 5.56, 1e-9);
    near(PdfPage.textWidth('あ', 10), 10.0, 1e-9);
  });
});

describe('ReportTests', () => {
  const T0 = utc(2026, 12, 25, 1);

  function matched(id, start, matches) {
    const r = new MeasurementRecord({
      id, subjectId: 's1', kind: MeasurementKind.Real, mode: StimulusMode.Grating, startUtc: start,
      endUtc: addSeconds(start, 256), startLocalDate: '2026-12-25', seriesKey: 'p|m|grating|1',
      result: matches >= 15 ? SessionResult.Matched : SessionResult.NotConfirmed, matches, validDirectional: 20,
      blankDirectional: 1, validFrameRatio: 0.97, measuredFps: 60, medianDistanceCm: 35, pauseCount: 1, totalPauseSec: 4.5,
      paramsVersion: '1', appVersion: '0.1', deviceModel: 'iPad', videoFile: 'eyes.mp4',
    });
    for (let i = 0; i < 30; i++) {
      const kind = i % 3 === 0 ? TrialKind.Left : i % 3 === 1 ? TrialKind.Right : TrialKind.Blank;
      let outcome;
      if (kind === TrialKind.Blank) outcome = TrialOutcome.NoMovement;
      else if (i < Math.trunc(3 * (20 - matches) / 2) + 1 && i !== 0) outcome = kind === TrialKind.Left ? TrialOutcome.Right : TrialOutcome.Left;
      else outcome = kind === TrialKind.Left ? TrialOutcome.Left : TrialOutcome.Right;
      r.trials.push(new TrialRecord({ index: i, kind, outcome }));
    }
    return r;
  }

  function input(extraRecords = 0) {
    const p = TestSupport.params();
    const list = [matched('20261225T010000Z-aaaaaaaa', T0, 18), matched('20261225T040000Z-bbbbbbbb', addHours(T0, 3), 12)];
    for (let i = 0; i < extraRecords; i++)
      list.push(new MeasurementRecord({
        id: 'x' + i, subjectId: 's1', kind: MeasurementKind.Practice, startUtc: addMinutes(addDays(T0, -1), i), endUtc: addMinutes(addDays(T0, -1), i + 1),
        result: SessionResult.Aborted, abortReason: AbortReason.UserLongPress,
      }));
    const series = SeriesJudge.build(list.map(m => m.toSummary()), p, addHours(T0, 4));
    return new ReportInput({
      subjectNickname: '父', target: list[0], measurements: list, series, nowUtc: addHours(T0, 5),
      timeZone: 'UTC', appVersion: '0.1', videoIncluded: true,
    });
  }

  const allTexts = doc => doc.pages.flatMap(pg => pg.texts);

  test('Report_HasTheResultTheDisclaimerAndNoForbiddenWords', () => {
    const texts = allTexts(ReportBuilder.build(input()));
    assert.ok(texts.includes(ReportBuilder.Title));
    assert.ok(texts.some(t => t.includes(ResultTexts.Disclaimer)));
    assert.ok(texts.some(t => t.includes('対象者：父')));
    assert.ok(texts.includes('一致あり'));
    assert.ok(texts.some(t => t.includes('20回中18回')));
    assert.ok(texts.some(t => t.includes('判定中')));
    assert.ok(texts.includes('一緒に書き出しました'));
    for (const t of texts) {
      if (t.includes(ResultTexts.Disclaimer)) continue;
      assert.equal(ResultTexts.findForbidden(t), null, t);
    }
  });

  test('Report_SaysWhenTheVideoWasDeleted', () => {
    const x = input();
    x.videoIncluded = false;
    assert.ok(allTexts(ReportBuilder.build(x)).includes('端末に保存しています'));
    x.videoDeleted = true;
    assert.ok(allTexts(ReportBuilder.build(x)).includes('削除しました（記録は残っています）'));
  });

  test('LongLists_ContinueOnNewPages_WithPageNumbers', () => {
    const doc = ReportBuilder.build(input(90));
    assert.ok(doc.pages.length > 1);
    const n = doc.pages.length;
    for (let i = 0; i < n; i++) assert.ok(doc.pages[i].texts.includes((i + 1) + ' / ' + n));
    assert.ok(doc.pages.every(pg => pg.texts.includes(ReportBuilder.PrivacyNote)));
  });

  test('Report_IsDeterministic_AndWithoutTargetListsOnly', () => {
    assert.deepEqual(ReportBuilder.buildPdf(input()), ReportBuilder.buildPdf(input()));
    const x = input();
    x.target = null;
    const texts = allTexts(ReportBuilder.build(x));
    assert.equal(texts.includes('この計測'), false);
    assert.ok(texts.includes('計測の一覧'));
  });
});
