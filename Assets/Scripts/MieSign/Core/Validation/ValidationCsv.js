// 検証の計測の書き出し（CSV、UTF-8。元: Core/Validation/ValidationCsv.cs）。1行1計測の表と、1行1試行の表。
// 参加者は呼び名（参加者の番号）で書き、名前などは入れない。

import { CsvFiles } from '../IO/CsvFiles.js';
import { SessionJudge } from '../Judgment/SessionJudge.js';
import { EnumText } from '../Models/Enums.js';
import { localParts } from '../Presentation/ResultTexts.js';

const ordinal = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byStartThenId = (a, b) => (a.startUtc - b.startUtc) || ordinal(a.id, b.id);

export const ValidationCsv = {
  SessionsHeader:
    'id,participant,test,condition,device_model,device_profile,orientation,mode,params,app,start_local,result,unmeasurable_reason,abort_reason,'
    + 'matches,valid_directional,blank_directional,correct_trials,pause_count,total_pause_sec,valid_frame_ratio,measured_fps,median_distance_cm,simulated,video',

  TrialsHeader:
    'id,participant,test,condition,trial_index,kind,outcome,matched,valid_frame_ratio,slow_phase_velocity,quick_phases,displacement,kendall_tau,attempts',

  /** tz は IANA の時間帯の名前（省くとブラウザの時間帯）。 */
  sessions(records, participant, tz) {
    const F = ValidationCsv.F, N = CsvFiles.N;
    const out = [ValidationCsv.SessionsHeader, '\n'];
    for (const r of [...records].sort(byStartThenId)) {
      const correct = r.trials.filter(t => SessionJudge.isMatch(t.kind, t.outcome)).length;
      const lp = localParts(r.startUtc, tz);
      // 時間帯のずれは分単位なので、秒は UTC と同じ。
      const p2 = v => String(v).padStart(2, '0');
      const local = `${lp.year}-${p2(lp.month)}-${p2(lp.day)} ${p2(lp.hour)}:${p2(lp.minute)}:${p2(r.startUtc.getUTCSeconds())}`;
      out.push([
        F(r.id), F(participant(r.subjectId)), F(r.validationTest), F(r.validationCondition), F(r.deviceModel), F(r.deviceProfileId),
        r.orientation, r.mode, F(r.paramsVersion), F(r.appVersion), local,
        r.result, r.unmeasurableReason, r.abortReason,
        String(r.matches), String(r.validDirectional), String(r.blankDirectional), String(correct),
        String(r.pauseCount), N(r.totalPauseSec), N(r.validFrameRatio), N(r.measuredFps), N(r.medianDistanceCm),
        r.simulated ? '1' : '0', !r.videoFile ? '0' : '1',
      ].join(','), '\n');
    }
    return out.join('');
  },

  trials(records, participant) {
    const F = ValidationCsv.F, N = CsvFiles.N;
    const out = [ValidationCsv.TrialsHeader, '\n'];
    for (const r of [...records].sort(byStartThenId)) {
      for (const t of [...r.trials].sort((a, b) => a.index - b.index)) {
        out.push([
          F(r.id), F(participant(r.subjectId)), F(r.validationTest), F(r.validationCondition), String(t.index), EnumText.code(t.kind),
          t.outcome, SessionJudge.isMatch(t.kind, t.outcome) ? '1' : '0', N(t.validFrameRatio), N(t.slowPhaseVelocity),
          String(t.quickPhases), N(t.displacement), N(t.kendallTau), String(t.attempts),
        ].join(','), '\n');
      }
    }
    return out.join('');
  },

  /** CSV の1つの欄。カンマ・引用符・改行を含むときは引用符で囲む。 */
  F(s) {
    if (s === null || s === undefined || s === '') return '';
    s = String(s);
    if (!/[,"\n\r]/.test(s)) return s;
    return '"' + s.split('"').join('""') + '"';
  },
};
