// 報告書（PDF）を組み立てる（元: Core/Report/ReportBuilder.cs）。判定の文言は結果の画面と同じもの（ResultTexts）を使い、注意書きを必ず載せる。
// 使わない言葉（ResultTexts.ForbiddenWords）は注意書きのほかには入れない。

import { TrialKind, TrialOutcome, SessionResult, SeriesStatus, StimulusMode, MeasurementKind } from '../Models/Enums.js';
import { ResultTexts, localParts } from '../Presentation/ResultTexts.js';
import { roundHalfEven } from '../Util/MathUtil.js';
import { PdfDocument, PdfPage } from './PdfDocument.js';

/** 報告書に載せるもの。 */
export class ReportInput {
  constructor(o = {}) {
    this.subjectNickname = '';
    /** 中心に載せる計測（結果の画面から書き出したもの）。null なら一覧だけ。 */
    this.target = null;
    /** 対象者の計測（練習・中止も含む）。 */
    this.measurements = [];
    /** 対象者のシリーズ（SeriesJudge.build の結果）。 */
    this.series = [];
    this.nowUtc = new Date();
    /** 時間帯（IANA の名前。C# の既定と同じく UTC）。 */
    this.timeZone = 'UTC';
    this.appVersion = '';
    /** 目元の動画も一緒に書き出すか。 */
    this.videoIncluded = false;
    /** 利用者が目元の動画だけを消したか（記録は残っている）。 */
    this.videoDeleted = false;
    Object.assign(this, o);
  }
}

const Margin = 50, Bottom = 785;
const Columns = [Margin, Margin + 110, Margin + 165, Margin + 220, Margin + 310, Margin + 360, Margin + 420];

const byStartDesc = (a, b) => b.startUtc - a.startUtc;

export const ReportBuilder = {
  Title: 'みえサイン 報告書',
  PrivacyNote: '利用者の操作で書き出した報告書です。共有するときは、相手をよく確かめてください。',

  buildPdf(x) { return ReportBuilder.build(x).save(x.nowUtc); },

  build(x) {
    const doc = new PdfDocument();
    doc.title = ReportBuilder.Title;
    const w = new Writer(doc);
    w.text(ReportBuilder.Title, 20);
    w.gap(4);
    w.text('作成：' + local(x.nowUtc, x.timeZone, 'ymdhm') + '　　対象者：' + x.subjectNickname, 10.5, 0.25);
    w.gap(10);
    w.boxed(ResultTexts.Disclaimer, 11);
    w.gap(8);

    if (x.target) targetSection(w, x, x.target);
    seriesSection(w, x);
    listSection(w, x);
    if (x.target) versionSection(w, x.target, x.appVersion);

    w.finish();
    return doc;
  },

  modeName(m) { return m === StimulusMode.Face ? '自分の顔' : '縞模様'; },

  kindName(r) {
    return r.simulated ? '人工の対象者（開発用。判定には使いません）' : r.kind === MeasurementKind.Real ? '本番（シリーズに数えます）'
      : r.kind === MeasurementKind.Validation ? '検証（シリーズに数えません）'
        : r.handheld ? '手持ちの練習（シリーズに数えません）' : '練習（シリーズに数えません）';
  },

  kindShort(r) {
    return r.simulated ? '人工' : r.kind === MeasurementKind.Real ? '本番' : r.kind === MeasurementKind.Validation ? '検証'
      : r.handheld ? '手持ち練習' : '練習';
  },
};

function targetSection(w, x, r) {
  w.heading('この計測');
  w.row('日時', local(r.startUtc, x.timeZone, 'ymdhm') + '（' + seconds(r) + '）');
  w.row('映像の種類', ReportBuilder.modeName(r.mode));
  w.row('計測の種類', ReportBuilder.kindName(r));
  w.row('結果', r.analysisPending ? '解析待ち' : ResultTexts.sessionTitle(r.result));
  if (!r.analysisPending) {
    w.row('説明', ResultTexts.sessionMessage(r));
    const directional = r.trials.filter(t => t.kind !== TrialKind.Blank).sort((a, b) => a.index - b.index);
    if (directional.length > 0 && r.result !== SessionResult.Aborted) {
      w.markers(directional);
      w.text('●＝映像の向きと一致　○＝一致しない　－＝判定できない試行', 9, 0.35, Margin + 110);
      w.row('映像なし', ResultTexts.blankDirectional(r.blankDirectional));
    }
    w.row('次にすること', ResultTexts.sessionNextStep(r));
  }
  w.row('一時停止', r.pauseCount + '回（合計' + r.totalPauseSec.toFixed(1) + '秒）');
  if (!Number.isNaN(r.validFrameRatio)) w.row('有効なコマ', (r.validFrameRatio * 100).toFixed(0) + '%');
  if (!Number.isNaN(r.measuredFps)) w.row('コマ数', '毎秒' + r.measuredFps.toFixed(1));
  if (!Number.isNaN(r.medianDistanceCm)) w.row('距離', r.medianDistanceCm.toFixed(0) + 'cm');
  if (r.handheld) {
    // Web 版の「手に持って測る練習」：仕様では端末をアームかスタンドに固定する（S-09）
    w.row('持ち方', '手に持って測りました（アームやスタンドに固定していません）');
    w.row('端末の揺れ', ResultTexts.shakeText(r, true));
    const advice = ResultTexts.handheldAdvice(r);
    if (advice) w.row('手持ちの注意', advice);
  }
  w.row('目元の動画', !r.videoFile ? 'なし'
    : x.videoIncluded ? '一緒に書き出しました'
      : x.videoDeleted ? '削除しました（記録は残っています）'
        : '端末に保存しています');
  w.gap(8);
}

function seriesSection(w, x) {
  w.heading('シリーズ');
  const list = [...x.series].sort(byStartDesc);
  if (list.length === 0) {
    w.text('本番の計測はまだありません（練習と中止はシリーズに数えません）。', 10.5);
    w.gap(8);
    return;
  }
  for (const s of list) {
    w.need(64);
    const mode = s.key && s.key.includes('|face|') ? '自分の顔' : '縞模様';
    w.text(local(s.startUtc, x.timeZone, 'ymd') + 'から・' + mode + '：' + ResultTexts.seriesTitle(s.status)
      + '（' + ResultTexts.seriesProgress(s) + '）', 11);
    w.slots(s);
    w.paragraph(ResultTexts.seriesMessage(s), 10, 0.25);
    if (!s.isDecided && s.status !== SeriesStatus.Expired) w.paragraph(ResultTexts.seriesNextStep(s, x.nowUtc, x.timeZone), 10, 0.25);
    w.gap(6);
  }
  w.gap(4);
}

function listSection(w, x) {
  w.heading('計測の一覧');
  const rows = [...x.measurements].sort(byStartDesc);
  if (rows.length === 0) {
    w.text('計測はまだありません。', 10.5);
    return;
  }
  const head = ['日時', '映像', '種類', '結果', '一致', '映像なし', '有効なコマ'];
  w.tableRow(head, Columns, 9.5, 0.35);
  for (const m of rows) {
    const none = m.analysisPending || m.result === SessionResult.Aborted || m.trials.length === 0;
    const matches = none ? '－' : m.matches + '/20';
    const blank = none ? '－' : m.blankDirectional + '回';
    const valid = Number.isNaN(m.validFrameRatio) ? '－' : (m.validFrameRatio * 100).toFixed(0) + '%';
    w.tableRow([
      local(m.startUtc, x.timeZone, 'slash'), ReportBuilder.modeName(m.mode), ReportBuilder.kindShort(m),
      m.analysisPending ? '解析待ち' : ResultTexts.sessionTitle(m.result), matches, blank, valid,
    ], Columns, 9.5, 0);
  }
  w.gap(8);
}

function versionSection(w, r, appVersion) {
  w.heading('記録の版');
  w.paragraph('アプリ ' + or(r.appVersion, appVersion) + '　パラメータ ' + or(r.paramsVersion) + '　端末プロファイル '
    + or(r.deviceProfileId) + '（' + or(r.deviceProfilesVersion) + '）　端末 ' + or(r.deviceModel)
    + '　解析 ' + or(r.analyzerVersion) + '　計測の番号 ' + r.id, 9, 0.35);
}

function or(s, fallback = null) { return !s ? (!fallback ? '－' : fallback) : s; }

function seconds(r) { return roundHalfEven(Math.max(0, (r.endUtc - r.startUtc) / 1000)).toFixed(0) + '秒'; }

/** 日時を時間帯の時刻で書く。ymdhm＝「yyyy年M月d日 H:mm」、ymd＝「yyyy年M月d日」、slash＝「yyyy/M/d H:mm」。 */
function local(utc, tz, format) {
  const p = localParts(utc, tz || 'UTC');
  const hm = p.hour + ':' + String(p.minute).padStart(2, '0');
  switch (format) {
    case 'ymd': return `${p.year}年${p.month}月${p.day}日`;
    case 'slash': return `${p.year}/${p.month}/${p.day} ${hm}`;
    default: return `${p.year}年${p.month}月${p.day}日 ${hm}`;
  }
}

/** 上から順に書き、ページの下に届いたら次のページにする。 */
class Writer {
  constructor(doc) {
    this._doc = doc;
    this._newPage();
  }

  _newPage() {
    this._page = this._doc.addPage();
    this._y = Margin;
  }

  need(h) { if (this._y + h > Bottom) this._newPage(); }

  gap(h) { this._y += h; }

  text(text, size, gray = 0, x = Margin) {
    this.need(size * 1.5);
    this._page.text(x, this._y, size, text, gray);
    this._y += size * 1.5;
  }

  paragraph(text, size, gray = 0, x = Margin) {
    for (const line of PdfPage.wrap(text, size, PdfDocument.A4Width - Margin - x)) this.text(line, size, gray, x);
  }

  heading(text) {
    this.need(40);
    this._y += 4;
    this._page.text(Margin, this._y, 14, text);
    this._y += 20;
    this._page.line(Margin, this._y, PdfDocument.A4Width - Margin, this._y, 0.75, 0.6);
    this._y += 8;
  }

  boxed(text, size) {
    const lines = PdfPage.wrap(text, size, PdfDocument.A4Width - Margin * 2 - 24);
    const h = lines.length * size * 1.5 + 16;
    this.need(h);
    this._page.rect(Margin, this._y, PdfDocument.A4Width - Margin * 2, h, 0.94, null);
    let y = this._y + 8;
    for (const l of lines) {
      this._page.text(Margin + 12, y, size, l);
      y += size * 1.5;
    }
    this._y += h;
  }

  /** 左に項目名、右に中身（長ければ折り返す）。 */
  row(label, value) {
    const size = 10.5, valueX = Margin + 110;
    const lines = PdfPage.wrap(value, size, PdfDocument.A4Width - Margin - valueX);
    this.need(size * 1.5 * lines.length);
    this._page.text(Margin, this._y, size, label, 0.35);
    for (const l of lines) {
      this._page.text(valueX, this._y, size, l);
      this._y += size * 1.5;
    }
  }

  markers(trials) {
    const r = 6.5, step = 19;
    this.need(2 * r + 10);
    const cy = this._y + r + 3;
    let x = Margin + 110 + r;
    for (const t of trials) {
      if (t.outcome === TrialOutcome.Invalid) this._page.line(x - r * 0.6, cy, x + r * 0.6, cy, 1.2, 0.45);
      else this._page.circle(x, cy, r, t.matched, 0.15, 1.0);
      x += step;
    }
    this._y += 2 * r + 10;
  }

  /** シリーズの5つの枠（一致あり＝塗りつぶし、一致は確認できず＝灰色、未計測＝枠だけ）。 */
  slots(s) {
    const size = 14, gap = 6;
    this.need(size + 10);
    let x = Margin;
    const max = Math.max(5, s.counted.length);
    for (let i = 0; i < max; i++) {
      if (i < s.counted.length) {
        const matched = s.counted[i].result === SessionResult.Matched;
        this._page.rect(x, this._y + 2, size, size, matched ? 0.15 : 0.75, 0.15, 0.75);
      } else this._page.rect(x, this._y + 2, size, size, null, 0.6, 0.75);
      x += size + gap;
    }
    this._y += size + 10;
  }

  tableRow(cells, columns, size, gray) {
    this.need(size * 1.6);
    for (let i = 0; i < cells.length && i < columns.length; i++) this._page.text(columns[i], this._y, size, cells[i], gray);
    this._y += size * 1.6;
  }

  /** すべてのページの下に、ページ番号と共有の注意を書く。 */
  finish() {
    const n = this._doc.pages.length;
    for (let i = 0; i < n; i++) {
      const p = this._doc.pages[i];
      p.line(Margin, Bottom + 12, PdfDocument.A4Width - Margin, Bottom + 12, 0.5, 0.7);
      p.text(Margin, Bottom + 18, 8.5, ReportBuilder.PrivacyNote, 0.4);
      const page = (i + 1) + ' / ' + n;
      p.text(PdfDocument.A4Width - Margin - PdfPage.textWidth(page, 8.5), Bottom + 18, 8.5, page, 0.4);
    }
  }
}
