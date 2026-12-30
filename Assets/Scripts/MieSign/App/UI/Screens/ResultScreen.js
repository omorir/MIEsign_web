// 計測の結果（元: App/UI/Screens/ResultScreen.cs。設計書の画面④）：判定、20試行の内訳（一致＝塗りつぶし、不一致＝白抜き）、
// 映像なしのときの動き、シリーズの進み具合、「目元の動画を見る」「書き出す」、注意書き。

import { Ui, u } from '../Ui.js';
import { Format } from '../Format.js';
import { MeasurementKind, SessionResult, StimulusMode, TrialKind, TrialOutcome } from '../../../Core/Models/Enums.js';
import { ResultTexts } from '../../../Core/Presentation/ResultTexts.js';
import { ValidationCatalog } from '../../../Core/Validation/ValidationCatalog.js';
import { fixed, roundHalfEven } from '../../../Core/Util/MathUtil.js';

/** 結果の画面に出すものと、ボタンの動き。 */
export class ResultView {
  constructor(o = {}) {
    this.record = null;
    this.series = null;
    this.error = null;
    this.notice = null;
    this.videoNote = null;
    this.hasVideo = false;
    this.onVideo = null;
    this.onExport = null;
    /** 記録の一覧から開いたときだけ（計測の直後は出さない）。 */
    this.onDelete = null;
    /** 目元の動画があるときだけ（記録は残して動画だけを消す）。 */
    this.onDeleteVideo = null;
    /** 検証の計測で目元の動画があるときだけ（盲検の採点用、V-05）。 */
    this.onBlindExport = null;
    this.onBack = null;
    this.backLabel = 'ホームへ';
    Object.assign(this, o);
  }
}

export const ResultScreen = {
  build(v) {
    const r = v.record;
    const series = v.series;
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('計測の結果'));
    if (r.simulated) root.appendChild(Ui.note('人工の対象者で通した計測です（開発用）。判定には使いません。'));
    else if (r.kind === MeasurementKind.Practice) root.appendChild(Ui.note(r.handheld ? ResultTexts.HandheldNote : '練習の計測です。シリーズには数えません。'));
    const handheldAdvice = ResultTexts.handheldAdvice(r);
    if (handheldAdvice) root.appendChild(Ui.note(handheldAdvice));
    if (r.kind === MeasurementKind.Validation)
      root.appendChild(Ui.note('検証の計測です（' + ValidationCatalog.label(r.validationTest, r.validationCondition) + '）。シリーズには数えません。'));
    if (v.error) {
      const e = Ui.body(v.error, Ui.Caution);
      e.setAttribute('role', 'alert');
      root.appendChild(e);
    }
    if (v.notice) root.appendChild(Ui.note(v.notice));

    const main = Ui.card();
    const title = Ui.label(r.analysisPending ? '解析待ち' : ResultTexts.sessionTitle(r.result), Ui.TitleSize, Ui.Text, 'p');
    title.style.fontWeight = 'bold';
    main.appendChild(title);
    if (!r.analysisPending) {
      main.appendChild(Ui.body(ResultTexts.sessionMessage(r)));
      if (r.result === SessionResult.Matched || r.result === SessionResult.NotConfirmed || r.result === SessionResult.Unmeasurable) {
        if (r.trials.length > 0) {
          main.appendChild(markers(r));
          main.appendChild(Ui.small('●＝映像の向きと一致　○＝一致しない　－＝判定できない試行'));
          main.appendChild(Ui.body(ResultTexts.blankDirectional(r.blankDirectional), Ui.SubText));
        }
      }
      main.appendChild(Ui.heading('次にすること'));
      main.appendChild(Ui.body(ResultTexts.sessionNextStep(r)));
    }
    root.appendChild(main);

    if (series) {
      const s = Ui.card();
      s.appendChild(Ui.heading('シリーズ'));
      s.appendChild(Ui.row('進み具合', ResultTexts.seriesProgress(series)));
      s.appendChild(Ui.row('シリーズの結果', ResultTexts.seriesTitle(series.status)));
      s.appendChild(Ui.body(ResultTexts.seriesMessage(series)));
      s.appendChild(Ui.body(ResultTexts.seriesNextStep(series, new Date()), Ui.SubText));
      root.appendChild(s);
    }

    const q = Ui.card();
    q.appendChild(Ui.heading('計測の記録'));
    q.appendChild(Ui.row('映像の種類', r.mode === StimulusMode.Grating ? '縞模様' : '自分の顔'));
    q.appendChild(Ui.row('時間', Format.monthDayTime(r.startUtc) + '（' + roundHalfEven((r.endUtc - r.startUtc) / 1000).toFixed(0) + ' 秒）'));
    q.appendChild(Ui.row('一時停止', r.pauseCount + ' 回（合計 ' + Format.fixed1(r.totalPauseSec) + ' 秒）'));
    if (!Number.isNaN(r.validFrameRatio)) q.appendChild(Ui.row('有効なコマ', fixed(r.validFrameRatio * 100, 0) + '%'));
    if (!Number.isNaN(r.measuredFps)) q.appendChild(Ui.row('コマ数', '毎秒 ' + Format.fixed1(r.measuredFps)));
    if (!Number.isNaN(r.medianDistanceCm)) q.appendChild(Ui.row('距離', fixed(r.medianDistanceCm, 0) + ' cm'));
    q.appendChild(Ui.row('計測の種類', r.simulated ? '人工の対象者（開発用）' : r.kind === MeasurementKind.Real ? '本番'
      : r.kind === MeasurementKind.Validation ? '検証' : r.handheld ? '手持ちの練習' : '練習'));
    if (r.handheld) q.appendChild(Ui.row('端末の揺れ', ResultTexts.shakeText(r)));
    if (r.kind === MeasurementKind.Validation) {
      q.appendChild(Ui.row('検証', ValidationCatalog.label(r.validationTest, r.validationCondition)));
      q.appendChild(Ui.row('パラメータの版', r.paramsVersion));
    }
    q.appendChild(Ui.row('目元の動画', v.videoNote ?? 'なし'));
    root.appendChild(q);

    root.appendChild(Ui.note(ResultTexts.Disclaimer));
    const buttons = [];
    if (v.onVideo && r.trials.length > 0) buttons.push(Ui.secondaryButton(v.hasVideo ? '目元の動画を見る' : '目の動きを見る', v.onVideo));
    if (v.onExport) buttons.push(Ui.secondaryButton('書き出す', v.onExport));
    if (v.onBlindExport) buttons.push(Ui.secondaryButton('盲検の採点用に書き出す', v.onBlindExport));
    if (buttons.length > 0) root.appendChild(Ui.buttonBar(...buttons));
    root.appendChild(Ui.primaryButton(v.backLabel, v.onBack));
    const danger = [];
    if (v.onDeleteVideo) danger.push(Ui.dangerButton('目元の動画だけを削除する', v.onDeleteVideo));
    if (v.onDelete) danger.push(Ui.dangerButton('この記録を削除する', v.onDelete));
    if (danger.length > 0) root.appendChild(Ui.buttonBar(...danger));
    return root;
  },
};

/** 向きのある20試行の丸印（試行の順）。 */
function markers(r) {
  const row = Ui.el('div', 'wrap');
  row.style.marginTop = u(12);
  row.style.marginBottom = u(4);
  let matched = 0, unmatched = 0, invalid = 0;
  const trials = r.trials.filter(t => t.kind !== TrialKind.Blank).sort((a, b) => a.index - b.index);
  for (const t of trials) {
    let mark, color;
    if (t.outcome === TrialOutcome.Invalid) { mark = '－'; color = Ui.SubText; invalid++; }
    else if (t.matched) { mark = '●'; color = Ui.Accent; matched++; }
    else { mark = '○'; color = Ui.Accent; unmatched++; }
    const l = Ui.label(mark, 44, color, 'span');
    l.style.width = u(52);
    l.style.textAlign = 'center';
    l.setAttribute('aria-hidden', 'true');
    row.appendChild(l);
  }
  const sr = Ui.el('span', 'sr-only');
  sr.textContent = '一致 ' + matched + '・一致しない ' + unmatched + '・判定できない ' + invalid;
  row.appendChild(sr);
  return row;
}
