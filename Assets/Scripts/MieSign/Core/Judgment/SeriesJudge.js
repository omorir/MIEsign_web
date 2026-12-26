// シリーズの判定（元: Core/Judgment/SeriesJudge.cs）。
// 同じ機器・同じ映像・同じパラメータの版で、前回から 2 時間以上あけ、最初から 7 日以内の計測を最大 5 回まとめる。
// 2 回「一致あり」で「反応あり」、残りで 2 回に届かなくなったら「はっきりしない」。

import { MeasurementKind, SessionResult, SeriesStatus, StimulusMode } from '../Models/Enums.js';

export class MeasurementSummary {
  constructor(o = {}) {
    this.id = ''; this.subjectId = ''; this.startUtc = new Date(0); this.startLocalDate = '';
    this.kind = MeasurementKind.Real; this.result = SessionResult.Matched; this.seriesKey = ''; // C# の既定値（最初の値）
    Object.assign(this, o);
  }
}

export class SeriesState {
  constructor(o = {}) {
    this.key = '';
    this.startUtc = new Date(0);
    this.counted = [];
    this.matched = 0;
    this.status = SeriesStatus.InProgress;
    this.decidedUtc = null;
    this.expiresUtc = new Date(0);
    this.nextAllowedUtc = new Date(0);
    this.maxRemaining = 0;
    Object.assign(this, o);
  }

  get isDecided() { return this.status === SeriesStatus.Responsive || this.status === SeriesStatus.Unclear; }
}

export class StartCheck {
  constructor() {
    this.todayCount = 0;
    this.dailyLimitReached = false;
    this.realAllowed = false;
    this.nextRealAllowedUtc = null;
    this.active = null;
  }
}

const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const ordinal = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const SeriesJudge = {
  makeKey(deviceProfileId, deviceModel, mode, paramsVersion) {
    return deviceProfileId + '|' + deviceModel + '|' + (mode === StimulusMode.Grating ? 'grating' : 'face') + '|' + paramsVersion;
  },

  counts(m) {
    return m.kind === MeasurementKind.Real && (m.result === SessionResult.Matched || m.result === SessionResult.NotConfirmed);
  },

  build(measurements, p, nowUtc) {
    const windowMs = p.series.windowDays * DAY_MS;
    const intervalMs = p.series.minIntervalHours * HOUR_MS;
    const f = p.fixed;

    const ordered = [];
    for (const m of measurements) if (SeriesJudge.counts(m)) ordered.push(m);
    ordered.sort((a, b) => {
      const c = a.startUtc.getTime() - b.startUtc.getTime();
      return c !== 0 ? Math.sign(c) : ordinal(a.id, b.id);
    });

    const result = [];
    const current = new Map();
    for (const m of ordered) {
      let cur = current.get(m.seriesKey) ?? null;
      if (cur && cur.status === SeriesStatus.InProgress && m.startUtc - cur.startUtc > windowMs) {
        cur.status = SeriesStatus.Expired;
        cur.decidedUtc = cur.expiresUtc;
        cur = null;
      }
      if (!cur || cur.status !== SeriesStatus.InProgress) {
        cur = new SeriesState({ key: m.seriesKey, startUtc: m.startUtc, expiresUtc: new Date(m.startUtc.getTime() + windowMs) });
        current.set(m.seriesKey, cur);
        result.push(cur);
      }
      if (cur.counted.length > 0 && m.startUtc - cur.counted[cur.counted.length - 1].startUtc < intervalMs)
        continue; // 前回から間隔が足りない計測は数えない（アプリは練習としてしか始めさせない）

      cur.counted.push(m);
      if (m.result === SessionResult.Matched) cur.matched++;
      if (cur.matched >= f.seriesRequiredMatchedSessions) {
        cur.status = SeriesStatus.Responsive;
        cur.decidedUtc = m.startUtc;
      } else if (cur.matched + (f.seriesMaxValidSessions - cur.counted.length) < f.seriesRequiredMatchedSessions) {
        cur.status = SeriesStatus.Unclear;
        cur.decidedUtc = m.startUtc;
      }
    }

    for (const s of result) {
      if (s.status === SeriesStatus.InProgress && nowUtc - s.startUtc > windowMs) {
        s.status = SeriesStatus.Expired;
        s.decidedUtc = s.expiresUtc;
      }
      s.nextAllowedUtc = s.counted.length > 0 ? new Date(s.counted[s.counted.length - 1].startUtc.getTime() + intervalMs) : s.startUtc;
      s.maxRemaining = s.status === SeriesStatus.InProgress ? SeriesJudge.maxRemaining(s.counted.length, s.matched, f) : 0;
    }
    return result;
  },

  /** 「あと最大何回」：残りがすべて一致ありの場合とすべて一致なしの場合の大きいほう。 */
  maxRemaining(counted, matched, f) {
    const need = f.seriesRequiredMatchedSessions, max = f.seriesMaxValidSessions;
    if (matched >= need || matched + (max - counted) < need) return 0;
    const untilUnclear = max - need + matched + 1 - counted;
    const untilResponsive = need - matched;
    return Math.max(untilUnclear, untilResponsive);
  },

  active(series, key) {
    let found = null;
    for (const s of series) if (s.key === key && s.status === SeriesStatus.InProgress) found = s;
    return found;
  },

  checkStart(subjectMeasurements, seriesKey, todayLocalDate, nowUtc, p) {
    const list = [...subjectMeasurements];
    const check = new StartCheck();
    for (const m of list) if (m.startLocalDate === todayLocalDate) check.todayCount++;
    check.dailyLimitReached = check.todayCount >= p.series.maxSessionsPerDay;
    const series = SeriesJudge.build(list, p, nowUtc);
    check.active = SeriesJudge.active(series, seriesKey);
    if (check.active) {
      check.nextRealAllowedUtc = check.active.nextAllowedUtc;
      check.realAllowed = nowUtc >= check.active.nextAllowedUtc;
    } else check.realAllowed = true;
    return check;
  },
};
