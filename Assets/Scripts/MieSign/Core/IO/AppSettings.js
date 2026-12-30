// アプリの設定（記録と同じ保存先の settings.json。元: Core/IO/AppSettings.cs）。
// 対象者の呼び名や計測の中身は持たない。

import { JsonKind, jsonKind } from '../Json/JsonValue.js';
import { StimulusMode } from '../Models/Enums.js';
import { iso, parseIso } from '../Models/Records.js';

/** 文字の大きさの設定。 */
export const TextSizeSetting = Object.freeze({ System: 'System', Standard: 'Standard', Large: 'Large', ExtraLarge: 'ExtraLarge' });

export class AppSettings {
  /** 初回の注意と同意の版。文面を変えて確認し直してもらうときに上げる。 */
  static CurrentConsentVersion = 1;
  /** 文字の大きさの上限（画面がはみ出さない範囲）。 */
  static MaxTextScale = 1.4;

  constructor() {
    this.consentVersion = 0;
    /** @type {Date|null} */
    this.consentUtc = null;
    /** 選んでいる対象者（いなければ空）。 */
    this.subjectId = '';
    this.mode = StimulusMode.Grating;
    /** 練習モード：結果に数えない計測にする（取扱説明書「練習したいとき」）。 */
    this.practiceMode = false;
    /** 手に持って測る（Web 版の手持ちの練習）。仕様の S-09 の外なので、オンのあいだの計測はいつも練習にする。 */
    this.handheldMode = false;
    /** アプリを開くときにパスコードや顔認証を求める（Web 版では使わない）。 */
    this.lockEnabled = false;
    /** 記録をクラウドへの自動バックアップに含める（Web 版では使わない）。 */
    this.backupEnabled = false;
    this.textSize = TextSizeSetting.System;
    /** 検証用のモード（開発用の版だけ）。オンのあいだの計測は「検証」としてシリーズに数えない。 */
    this.validationMode = false;
    this.validationTest = 'V-04';
    this.validationCondition = 'viewing';
    /** 検証用のモードで使うパラメータのファイル。空なら active.json が指すもの。 */
    this.validationParamsFile = '';
  }

  get consentDone() { return this.consentVersion >= AppSettings.CurrentConsentVersion; }

  /** 文字の大きさの倍率。「端末の設定に合わせる」では端末の文字の大きさ（1.0 が標準）を使う。 */
  static textScale(s, systemScale) {
    switch (s) {
      case TextSizeSetting.Standard: return 1.0;
      case TextSizeSetting.Large: return 1.2;
      case TextSizeSetting.ExtraLarge: return AppSettings.MaxTextScale;
      default:
        if (Number.isNaN(systemScale) || systemScale <= 1.0) return 1.0;
        return Math.min(systemScale, AppSettings.MaxTextScale);
    }
  }

  static textSizeLabel(s) {
    switch (s) {
      case TextSizeSetting.Standard: return '標準';
      case TextSizeSetting.Large: return '大きい';
      case TextSizeSetting.ExtraLarge: return 'とても大きい';
      default: return '端末の設定に合わせる';
    }
  }

  write(w) {
    w.beginObject()
      .prop('formatVersion', 1)
      .prop('consentVersion', this.consentVersion)
      .prop('consentUtc', this.consentUtc ? iso(this.consentUtc) : '')
      .prop('subjectId', this.subjectId ?? '')
      .prop('mode', this.mode === StimulusMode.Face ? 'face' : 'grating')
      .prop('practiceMode', this.practiceMode)
      .prop('handheldMode', this.handheldMode)
      .prop('lockEnabled', this.lockEnabled)
      .prop('backupEnabled', this.backupEnabled)
      .prop('textSize', this.textSize)
      .prop('validationMode', this.validationMode)
      .prop('validationTest', this.validationTest ?? '')
      .prop('validationCondition', this.validationCondition ?? '')
      .prop('validationParamsFile', this.validationParamsFile ?? '')
      .endObject();
  }

  /** 読めない項目は初期値のままにする（壊れた設定で起動できなくならないように）。 */
  static read(v) {
    const s = new AppSettings();
    if (jsonKind(v) !== JsonKind.Object) return s;
    const is = (key, kind) => Object.prototype.hasOwnProperty.call(v, key) && jsonKind(v[key]) === kind;
    if (is('consentVersion', JsonKind.Number)) s.consentVersion = Math.trunc(v.consentVersion);
    if (is('consentUtc', JsonKind.String) && v.consentUtc.length > 0) {
      try { s.consentUtc = parseIso(v.consentUtc); } catch { s.consentUtc = null; }
    }
    if (is('subjectId', JsonKind.String)) s.subjectId = v.subjectId;
    if (is('mode', JsonKind.String)) s.mode = v.mode === 'face' ? StimulusMode.Face : StimulusMode.Grating;
    if (is('practiceMode', JsonKind.Bool)) s.practiceMode = v.practiceMode;
    if (is('handheldMode', JsonKind.Bool)) s.handheldMode = v.handheldMode;
    if (is('lockEnabled', JsonKind.Bool)) s.lockEnabled = v.lockEnabled;
    if (is('backupEnabled', JsonKind.Bool)) s.backupEnabled = v.backupEnabled;
    if (is('textSize', JsonKind.String) && Object.prototype.hasOwnProperty.call(TextSizeSetting, v.textSize)) s.textSize = v.textSize;
    if (is('validationMode', JsonKind.Bool)) s.validationMode = v.validationMode;
    if (is('validationTest', JsonKind.String)) s.validationTest = v.validationTest;
    if (is('validationCondition', JsonKind.String)) s.validationCondition = v.validationCondition;
    if (is('validationParamsFile', JsonKind.String)) s.validationParamsFile = v.validationParamsFile;
    return s;
  }
}
