// 計測を始めてよいか、本番か練習か（元: Core/Flow/StartGate.cs）。

import { MeasurementKind } from '../Models/Enums.js';
import { SafetyMonitor, ThermalLevel } from '../Safety/SafetyMonitor.js';
import { fixedTrim } from '../Util/MathUtil.js';

export const StartBlock = Object.freeze({
  Thermal: 'Thermal', LowBattery: 'LowBattery', LowStorage: 'LowStorage', DailyLimit: 'DailyLimit', IntervalNotElapsed: 'IntervalNotElapsed',
});

export const PracticeReason = Object.freeze({
  DevelopmentProfile: 'DevelopmentProfile', TrackingNotVerified: 'TrackingNotVerified',
  IntervalNotElapsed: 'IntervalNotElapsed', UserChosePractice: 'UserChosePractice', Handheld: 'Handheld',
});

export class StartGateInput {
  constructor(o = {}) {
    this.thermal = ThermalLevel.Unknown;
    this.batteryPercent = NaN;
    this.freeSpaceMB = NaN;
    this.lowPowerMode = false;
    this.profilePracticeOnly = false;
    this.trackingVerified = false;
    this.userChosePractice = false;
    /** 手に持って測る（Web 版の手持ちの練習）。 */
    this.handheld = false;
    this.series = null; // SeriesJudge.checkStart の結果
    Object.assign(this, o);
  }
}

export class StartGateResult {
  constructor() {
    this.blocks = [];
    this.practiceReasons = [];
    this.lowPowerModeNotice = false;
    this.nextRealAllowedUtc = null;
  }

  get canStart() { return this.blocks.length === 0; }
  get kind() { return this.practiceReasons.length > 0 ? MeasurementKind.Practice : MeasurementKind.Real; }
}

const hours = (p) => fixedTrim(p.series.minIntervalHours, 1);

export const StartGate = {
  LowPowerModeText: '低電力モードがオンです。処理が遅くなることがあるため、オフにしてから測ってください。',

  evaluate(x, p) {
    if (!x) throw new TypeError('x がありません');
    const r = new StartGateResult();
    if (SafetyMonitor.blocksStart(p, x.thermal)) r.blocks.push(StartBlock.Thermal);
    if (!Number.isNaN(x.batteryPercent) && x.batteryPercent < p.session.minBatteryPercentToStart) r.blocks.push(StartBlock.LowBattery);
    if (!Number.isNaN(x.freeSpaceMB) && x.freeSpaceMB < p.minFreeSpaceMB) r.blocks.push(StartBlock.LowStorage);
    if (x.series && x.series.dailyLimitReached) r.blocks.push(StartBlock.DailyLimit);
    r.lowPowerModeNotice = x.lowPowerMode;

    if (x.profilePracticeOnly) r.practiceReasons.push(PracticeReason.DevelopmentProfile);
    if (!x.trackingVerified) r.practiceReasons.push(PracticeReason.TrackingNotVerified);
    if (x.series && !x.series.realAllowed) {
      // 間隔が足りないときは本番にしない。練習も許さない設定なら始めない
      r.nextRealAllowedUtc = x.series.nextRealAllowedUtc;
      if (p.series.beforeIntervalAllowPracticeOnly) r.practiceReasons.push(PracticeReason.IntervalNotElapsed);
      else r.blocks.push(StartBlock.IntervalNotElapsed);
    }
    if (x.userChosePractice) r.practiceReasons.push(PracticeReason.UserChosePractice);
    if (x.handheld) r.practiceReasons.push(PracticeReason.Handheld);
    return r;
  },

  blockText(b, p) {
    switch (b) {
      case StartBlock.Thermal: return '本体が熱くなっています。しばらく冷ましてから測ってください。';
      case StartBlock.LowBattery: return '電池の残りが' + p.session.minBatteryPercentToStart + '%未満です。充電してから測ってください。';
      case StartBlock.LowStorage: return '空き容量が足りません。古い記録や動画を消して、空き容量を増やしてください。';
      case StartBlock.DailyLimit: return '今日はもう' + p.series.maxSessionsPerDay + '回測りました。負担を抑えるため、明日また測ってください。';
      case StartBlock.IntervalNotElapsed: return '前回の計測から' + hours(p) + '時間たっていません。時間をおいてから測ってください。';
      default: return String(b);
    }
  },

  practiceText(r, p) {
    switch (r) {
      case PracticeReason.DevelopmentProfile: return '開発用の端末のため、練習として測ります。';
      case PracticeReason.TrackingNotVerified: return 'この端末では左右の対応（検証 V-01）をまだ確かめていないため、練習として測ります。';
      case PracticeReason.IntervalNotElapsed: return '前回の計測から' + hours(p) + '時間たっていないため、練習として測ります。';
      case PracticeReason.UserChosePractice: return '練習として測ります。';
      case PracticeReason.Handheld: return '手に持って測るため、練習として測ります（手の揺れで正しく測れないことがあるため）。';
      default: return String(r);
    }
  },
};
