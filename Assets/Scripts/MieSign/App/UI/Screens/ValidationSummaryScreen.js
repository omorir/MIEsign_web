// 検証の集計（元: App/UI/Screens/ValidationSummaryScreen.cs。M6）：試験・条件・機種・映像の種類ごとの数と、仕様書の合格基準での合否。
// 人工の対象者の計測は別に出し、合否には使わない。

import { Ui, u } from '../Ui.js';
import { MeasurementKind, StimulusMode } from '../../../Core/Models/Enums.js';
import { ValidationCatalog } from '../../../Core/Validation/ValidationCatalog.js';
import { ValidationSummary, ValidationVerdict } from '../../../Core/Validation/ValidationSummary.js';
import { MeasurementFlow } from '../../Flow/MeasurementFlow.js';

export const ValidationSummaryScreen = {
  /** records は保存してあるすべての計測。 */
  build(app, message, allRecords) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('検証の集計'));
    if (message) root.appendChild(Ui.note(message));
    root.appendChild(Ui.small('中止した計測は数えません。合否は仕様書の合格基準で出します。機種ごとに見て、合格した機種だけを対応機種にします（V-09）。'));

    const p = app.config.params;
    const records = allRecords.filter(r => r.kind === MeasurementKind.Validation);
    const groups = ValidationSummary.build(records, p);
    if (groups.length === 0) root.appendChild(Ui.body('検証の計測（人工の対象者を除く）はまだありません。', Ui.SubText));
    for (const g of groups) root.appendChild(groupCard(g));

    const still = ValidationSummary.build(records.filter(r => r.validationTest === 'V-02'), p, true);
    if (still.length > 0) {
      root.appendChild(Ui.heading('動かない目を向きごとに（V-11）'));
      for (const g of still) root.appendChild(groupCard(g));
    }

    if (MeasurementFlow.developmentOptionsAvailable) {
      const sim = ValidationSummary.build(records.filter(r => r.simulated), p, false, true);
      if (sim.length > 0) {
        root.appendChild(Ui.heading('人工の対象者（開発用。合否には使いません）'));
        for (const g of sim) root.appendChild(groupCard(g));
      }
    }

    const other = Ui.card();
    other.appendChild(Ui.heading('計測のほかで行う試験'));
    for (const t of ValidationCatalog.Tests.filter(t => !t.measured))
      other.appendChild(Ui.body(t.id + ' ' + t.title + '：' + t.howInApp, Ui.SubText));
    root.appendChild(other);

    root.appendChild(Ui.buttonBar(
      Ui.secondaryButton('検証の記録を書き出す（CSV）', () => app.exportValidationCsv()),
      Ui.secondaryButton('いまのパラメータで解析し直して比べる', () => app.compareParams())));
    root.appendChild(Ui.primaryButton('設定へもどる', () => app.showSettings()));
    return root;
  },
};

function groupCard(g) {
  const card = Ui.card();
  card.appendChild(Ui.heading(ValidationCatalog.label(g.test, g.condition)));
  card.appendChild(Ui.row('機種', g.deviceModel || '－'));
  card.appendChild(Ui.row('映像の種類', g.mode === StimulusMode.Face ? '自分の顔' : '縞模様'));
  if (g.orientation != null) card.appendChild(Ui.row('向き', ValidationSummary.orientationName(g.orientation)));
  card.appendChild(Ui.row('計測', g.sessions + ' 回（ほかに中止 ' + g.aborted + ' 回）・参加者 ' + g.participants + ' 人'));
  card.appendChild(Ui.row('結果', '一致あり ' + g.matched + '・一致は確認できず ' + g.notConfirmed + '・測定できず ' + g.unmeasurable));
  card.appendChild(Ui.row('試行の正しい判定', g.correctTrials + ' / ' + g.directionalTrials + '（' + ValidationSummary.percent(g.trialAccuracy) + '）'));
  const color = g.verdict === ValidationVerdict.Pass ? Ui.Accent : g.verdict === ValidationVerdict.Fail ? Ui.Danger : Ui.SubText;
  const verdict = Ui.body(ValidationSummary.verdictName(g.verdict), color);
  verdict.style.fontWeight = 'bold';
  verdict.style.marginTop = u(8);
  card.appendChild(verdict);
  card.appendChild(Ui.body(g.verdictText, Ui.SubText));
  return card;
}
