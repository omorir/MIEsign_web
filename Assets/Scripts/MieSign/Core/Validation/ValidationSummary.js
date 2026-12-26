// 検証の計測の、試験・条件・機種・映像の種類（と向き）ごとのまとめ（元: Core/Validation/ValidationSummary.cs）。
// 中止した計測は数えない（aborted に別に数える）。

import { MeasurementKind, SessionResult, TrialKind, TrialOutcome, StimulusMode, DeviceOrientation, enumIndex } from '../Models/Enums.js';
import { SessionJudge } from '../Judgment/SessionJudge.js';

export const ValidationVerdict = Object.freeze({ NotEnoughData: 'NotEnoughData', Pass: 'Pass', Fail: 'Fail', RecordOnly: 'RecordOnly' });

export class ValidationGroup {
  constructor(o = {}) {
    this.test = ''; this.condition = ''; this.deviceModel = '';
    this.mode = StimulusMode.Grating;
    /** 向きごとに分けないときは null。 */
    this.orientation = null;
    this.sessions = 0;
    this.aborted = 0;
    this.matched = 0; this.notConfirmed = 0; this.unmeasurable = 0;
    /** 一時停止も「測定できず」もなかった計測（V-06 では、あれば不合格）。 */
    this.qualityMissed = 0;
    /** 向きのある試行の数（計測ごとに20）。判定できなかった試行も含む。 */
    this.directionalTrials = 0;
    /** 映像の向きと同じ向きと判定された試行。 */
    this.correctTrials = 0;
    /** 向きのある試行のうち判定できた試行。 */
    this.validDirectionalTrials = 0;
    this.participants = 0;
    /** 判定できた計測の最初の5回のうち2回以上が「一致あり」の参加者（シリーズの「反応あり」と同じ基準）。 */
    this.participantsResponded = 0;
    this.verdict = ValidationVerdict.NotEnoughData;
    this.verdictText = '';
    Object.assign(this, o);
  }

  /** 試行ごとの正しい判定の割合（判定できなかった試行は正しくないとして数える）。 */
  get trialAccuracy() { return this.directionalTrials === 0 ? NaN : this.correctTrials / this.directionalTrials; }
  get validTrialAccuracy() { return this.validDirectionalTrials === 0 ? NaN : this.correctTrials / this.validDirectionalTrials; }
  /** 「一致あり」の計測の割合（「測定できず」も分母に入れる）。 */
  get matchedRate() { return this.sessions === 0 ? NaN : this.matched / this.sessions; }
  get respondedRate() { return this.participants === 0 ? NaN : this.participantsResponded / this.participants; }
}

const ordinal = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const orientationOrder = o => (o === null ? -1 : enumIndex(DeviceOrientation, o));

export const ValidationSummary = {
  /** V-03 の参加者の目安（仕様書「健康な人20人程度」）。これより少ないうちは合否を出さない。 */
  V03MinParticipants: 20,

  /**
   * 検証の計測をまとめる。byOrientation が真なら向きごとにも分ける（V-11）。
   * 人工の対象者の計測は includeSimulated が真のときだけ入れる（開発用）。
   */
  build(records, p, byOrientation = false, includeSimulated = false) {
    const list = [...records].filter(r => r.kind === MeasurementKind.Validation && (includeSimulated || !r.simulated) && !r.analysisPending);
    const map = new Map();
    for (const r of list) {
      const key = [r.validationTest ?? '', r.validationCondition ?? '', r.deviceModel ?? '', r.mode, byOrientation ? r.orientation : null];
      const k = JSON.stringify(key);
      if (!map.has(k)) map.set(k, { key, items: [] });
      map.get(k).items.push(r);
    }
    const groups = [...map.values()].sort((a, b) =>
      ordinal(a.key[0], b.key[0]) || ordinal(a.key[1], b.key[1]) || ordinal(a.key[2], b.key[2])
      || (enumIndex(StimulusMode, a.key[3]) - enumIndex(StimulusMode, b.key[3]))
      || (orientationOrder(a.key[4]) - orientationOrder(b.key[4])));

    const result = [];
    for (const g of groups) {
      const v = new ValidationGroup({ test: g.key[0], condition: g.key[1], deviceModel: g.key[2], mode: g.key[3], orientation: g.key[4] });
      for (const r of g.items) {
        if (r.result === SessionResult.Aborted) { v.aborted++; continue; }
        v.sessions++;
        if (r.result === SessionResult.Matched) v.matched++;
        else if (r.result === SessionResult.NotConfirmed) v.notConfirmed++;
        else if (r.result === SessionResult.Unmeasurable) v.unmeasurable++;
        if (r.pauseCount === 0 && r.result !== SessionResult.Unmeasurable) v.qualityMissed++;
        for (const t of r.trials) {
          if (t.kind === TrialKind.Blank) continue;
          v.directionalTrials++;
          if (t.outcome !== TrialOutcome.Invalid) v.validDirectionalTrials++;
          if (SessionJudge.isMatch(t.kind, t.outcome)) v.correctTrials++;
        }
      }
      const people = new Map();
      for (const r of g.items) {
        if (r.result === SessionResult.Aborted) continue;
        const id = r.subjectId ?? '';
        if (!people.has(id)) people.set(id, []);
        people.get(id).push(r);
      }
      for (const person of people.values()) {
        v.participants++;
        const judged = person.filter(r => r.result === SessionResult.Matched || r.result === SessionResult.NotConfirmed)
          .sort((a, b) => a.startUtc - b.startUtc).slice(0, p.fixed.seriesMaxValidSessions);
        if (judged.filter(r => r.result === SessionResult.Matched).length >= p.fixed.seriesRequiredMatchedSessions) v.participantsResponded++;
      }
      ValidationSummary.evaluate(v);
      result.push(v);
    }
    return result;
  },

  /** 仕様書の合格基準で合否を出す。 */
  evaluate(v) {
    const P = ValidationSummary.percent;
    switch (v.test) {
      case 'V-02':
        v.verdict = v.sessions === 0 ? ValidationVerdict.NotEnoughData : v.matched === 0 ? ValidationVerdict.Pass : ValidationVerdict.Fail;
        v.verdictText = '「一致あり」の計測 ' + v.matched + ' / ' + v.sessions + ' 回（基準：0回）';
        break;
      case 'V-03': {
        const min = ValidationSummary.V03MinParticipants;
        v.verdict = v.participants < min ? ValidationVerdict.NotEnoughData
          : v.respondedRate <= 0.05 ? ValidationVerdict.Pass : ValidationVerdict.Fail;
        v.verdictText = '「反応あり」と同じ基準に当たる参加者 ' + v.participantsResponded + ' / ' + v.participants + ' 人（' + P(v.respondedRate)
          + '、基準：5%以下）' + (v.participants < min ? '。参加者が目安の ' + min + ' 人に届くまで合否を出しません' : '');
        break;
      }
      case 'V-04':
        v.verdict = v.sessions === 0 ? ValidationVerdict.NotEnoughData
          : v.trialAccuracy >= 0.8 && v.matchedRate >= 0.8 ? ValidationVerdict.Pass : ValidationVerdict.Fail;
        v.verdictText = '試行の正しい判定 ' + v.correctTrials + ' / ' + v.directionalTrials + '（' + P(v.trialAccuracy)
          + '）、「一致あり」の計測 ' + v.matched + ' / ' + v.sessions + ' 回（' + P(v.matchedRate) + '）。基準：どちらも80%以上';
        break;
      case 'V-06':
        v.verdict = v.sessions === 0 ? ValidationVerdict.NotEnoughData
          : v.matched === 0 && v.qualityMissed === 0 ? ValidationVerdict.Pass : ValidationVerdict.Fail;
        v.verdictText = '「一致あり」 ' + v.matched + ' 回、一時停止も「測定できず」もなかった計測 ' + v.qualityMissed + ' / ' + v.sessions
          + ' 回（基準：どちらも0回）';
        break;
      default:
        v.verdict = ValidationVerdict.RecordOnly;
        v.verdictText = '「一致あり」 ' + v.matched + '、「一致は確認できず」 ' + v.notConfirmed + '、「測定できず」 ' + v.unmeasurable
          + '（合否は出さず、所見と比べて記録する）';
        break;
    }
  },

  verdictName(v) {
    switch (v) {
      case ValidationVerdict.Pass: return '合格';
      case ValidationVerdict.Fail: return '不合格';
      case ValidationVerdict.NotEnoughData: return 'まだ判断できない';
      default: return '記録のみ';
    }
  },

  orientationName(o) {
    return o === DeviceOrientation.LandscapeLeft ? '横向き（左）' : o === DeviceOrientation.LandscapeRight ? '横向き（右）' : 'その他の向き';
  },

  percent(x) { return Number.isNaN(x) ? '－' : (x * 100).toFixed(1) + '%'; },
};
