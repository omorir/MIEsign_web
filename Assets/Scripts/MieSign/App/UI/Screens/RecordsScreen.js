// 記録（元: App/UI/Screens/RecordsScreen.cs。F-14）：対象者ごとに、シリーズと計測の一覧を日時・映像の種類・結果とともに出す。
// 「測定できず」や中止も理由と一緒に出す。開くと結果の画面になり、そこで削除できる（F-16）。

import { Ui, u } from '../Ui.js';
import { Format } from '../Format.js';
import { SeriesSlots } from '../SeriesSlots.js';
import { SessionResult } from '../../../Core/Models/Enums.js';
import { ResultTexts } from '../../../Core/Presentation/ResultTexts.js';
import { ReportBuilder } from '../../../Core/Report/ReportBuilder.js';
import { SeriesJudge } from '../../../Core/Judgment/SeriesJudge.js';
import { MeasurementFlow } from '../../Flow/MeasurementFlow.js';

export const RecordsScreen = {
  /** records は保存してあるすべての計測（読み終えたもの）。 */
  build(app, message, records) {
    const flow = app.flow;
    const p = flow.params;
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('記録'));
    if (message) root.appendChild(Ui.note(message));

    if (flow.subjects.length > 1) {
      const chooser = Ui.wrap();
      chooser.setAttribute('aria-label', '対象の方');
      for (const s of flow.subjects) {
        const id = s.id;
        const b = Ui.choice(s.nickname, id === flow.subjectId, async () => {
          app.settings.subjectId = id;
          await app.saveSettings();
          app.showRecords();
        });
        b.style.minHeight = u(60);
        chooser.appendChild(b);
      }
      root.appendChild(chooser);
    }

    const all = records.filter(r => r.subjectId === flow.subjectId);
    const dev = MeasurementFlow.developmentOptionsAvailable;
    const shown = all.filter(r => dev || !r.simulated).sort((a, b) => b.startUtc - a.startUtc);

    // シリーズ
    const seriesCard = Ui.card();
    seriesCard.appendChild(Ui.heading('シリーズ'));
    const summaries = all.filter(r => !r.simulated).map(r => r.toSummary());
    const series = SeriesJudge.build(summaries, p, new Date()).sort((a, b) => b.startUtc - a.startUtc);
    if (series.length === 0) seriesCard.appendChild(Ui.body('本番の計測はまだありません。練習と中止はシリーズに数えません。', Ui.SubText));
    for (const s of series) {
      const mode = s.key && s.key.includes('|face|') ? '自分の顔' : '縞模様';
      seriesCard.appendChild(Ui.body((s.startUtc.getMonth() + 1) + '月' + s.startUtc.getDate() + '日から・' + mode + '：' + ResultTexts.seriesTitle(s.status)
        + '（' + ResultTexts.seriesProgress(s) + '）'));
      seriesCard.appendChild(SeriesSlots.build(SeriesSlots.from(s, p.fixed.seriesMaxValidSessions), 40));
      seriesCard.appendChild(Ui.small(ResultTexts.seriesMessage(s)));
    }
    root.appendChild(seriesCard);

    // 計測
    const list = Ui.card();
    list.appendChild(Ui.heading('計測（新しい順）'));
    if (shown.length === 0) list.appendChild(Ui.body('計測はまだありません。', Ui.SubText));
    for (const r of shown) list.appendChild(row(r, () => app.showRecord(r, null, true)));
    root.appendChild(list);

    const exportButton = Ui.secondaryButton('報告書を書き出す（この方の記録すべて）', () => app.exportSubject(flow.subjectId));
    Ui.setEnabled(exportButton, shown.length > 0);
    root.appendChild(exportButton);
    root.appendChild(Ui.primaryButton('ホームへ', () => app.showHome()));
    if (flow.subjectId) {
      // 取扱説明書「記録の画面で、計測ごと、または対象の方ごとに削除できます」
      root.appendChild(Ui.small('計測ごとに削除するときは、上の一覧から計測を開きます。'));
      const subjectId = flow.subjectId;
      root.appendChild(Ui.dangerButton(flow.subjectName(subjectId) + ' さんと記録をすべて削除する', () => app.confirmDeleteSubject(subjectId, true)));
    }
    return root;
  },
};

/** 1行：日時、映像の種類、種類、結果（と理由）。押すと開く。読み上げでは、行全体を1つのボタンとして中の文字を読む。 */
function row(r, open) {
  const b = Ui.button('', open, 'record-row');
  b.style.display = 'flex';
  b.style.flexDirection = 'column';
  b.style.alignItems = 'stretch';
  b.style.textAlign = 'left';
  b.style.background = Ui.Surface;
  b.style.border = '1px solid ' + Ui.Border;
  b.style.borderRadius = u(12);
  b.style.padding = u(14);
  b.style.margin = u(6) + ' 0';
  b.style.minHeight = '0';
  let result = r.analysisPending ? '解析待ち' : ResultTexts.sessionTitle(r.result);
  if (!r.analysisPending && (r.result === SessionResult.Matched || r.result === SessionResult.NotConfirmed))
    result += '（20回中' + r.matches + '回）';
  b.appendChild(Ui.label(Format.monthDayTime(r.startUtc) + '　' + ReportBuilder.modeName(r.mode) + '　' + ReportBuilder.kindShort(r) + '　' + result,
    Ui.BodySize, Ui.Text, 'span'));
  if (!r.analysisPending && (r.result === SessionResult.Unmeasurable || r.result === SessionResult.Aborted))
    b.appendChild(Ui.label(ResultTexts.sessionMessage(r), Ui.SmallSize, Ui.SubText, 'span'));
  return b;
}
