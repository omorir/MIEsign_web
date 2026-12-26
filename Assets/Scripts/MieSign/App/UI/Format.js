// 画面とファイル名に使う日時の書き方（その端末の時刻で書く。C# の DateTime.ToLocalTime().ToString(...) に合わせる）。

const p2 = n => String(n).padStart(2, '0');

export const Format = {
  /** 「M月d日 H:mm」 */
  monthDayTime(d) { return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + d.getHours() + ':' + p2(d.getMinutes()); },

  /** 「yyyy年M月d日 H:mm」 */
  yearMonthDayTime(d) { return d.getFullYear() + '年' + Format.monthDayTime(d); },

  /** 「yyyyMMdd_HHmm」（ファイル名） */
  stamp(d) { return d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()); },

  /** C# の ToString("0.0", InvariantCulture)（0 から遠い側に丸める）。 */
  fixed1(x) { return (Math.sign(x) * Math.floor(Math.abs(x) * 10 + 0.5) / 10).toFixed(1); },

  /** バイト数を「x.x MB」に。 */
  megabytes(bytes) { return Format.fixed1(bytes / (1024.0 * 1024.0)) + ' MB'; },
};
