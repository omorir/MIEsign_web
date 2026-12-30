// 計測ごとのファイル（目の位置の時系列、映像の表示記録、試行の時刻）を CSV で読み書きする（元: Core/IO/CsvFiles.cs）。
// 数値は往復できる形で書くので、読み直して解析しても同じ結果になる。NaN は空欄。

import { FormatError } from '../Json/JsonValue.js';
import { EnumText, tryParseEnum } from '../Models/Enums.js';
import { frameSample, eyeObservation, trialTiming, stimulusFrame, StimulusPhase } from '../Models/Samples.js';

export const CsvFiles = {
  FramesHeader:
    't,face,a_valid,a_offset_px,a_iris_px,a_eye_px,a_blink,b_valid,b_offset_px,b_iris_px,b_eye_px,b_blink,yaw_deg,pitch_deg,roll_deg,face_x,face_y',
  TrialsHeader: 'index,kind,attempts,start_t,onset_t,end_t,completed',
  StimulusHeader: 't,trial,attempt,phase,position_deg,contrast',

  // ---------------- 目の位置の時系列 ----------------

  framesToString(frames) {
    const out = [CsvFiles.FramesHeader, '\n'];
    for (const f of frames) {
      out.push(N(f.t), ',', f.faceFound ? '1' : '0', ',', eye(f.eyeA), ',', eye(f.eyeB), ',',
        N(f.yawDeg), ',', N(f.pitchDeg), ',', N(f.rollDeg), ',', N(f.faceCenterX), ',', N(f.faceCenterY), '\n');
    }
    return out.join('');
  },

  readFrames(text) {
    const list = [];
    const lines = splitLines(text);
    if (lines.length === 0 || lines[0] !== CsvFiles.FramesHeader) throw new FormatError('目の位置の時系列の見出しが違います');
    for (let li = 1; li < lines.length; li++) {
      const c = lines[li].split(',');
      if (c.length !== 17) throw new FormatError('目の位置の時系列の ' + (li + 1) + ' 行目の列の数が違います');
      list.push(frameSample({
        t: P(c[0]), faceFound: c[1] === '1',
        eyeA: eyeObservation({ valid: c[2] === '1', offsetPx: P(c[3]), irisWidthPx: P(c[4]), eyeWidthPx: P(c[5]), blink: P(c[6]) }),
        eyeB: eyeObservation({ valid: c[7] === '1', offsetPx: P(c[8]), irisWidthPx: P(c[9]), eyeWidthPx: P(c[10]), blink: P(c[11]) }),
        yawDeg: P(c[12]), pitchDeg: P(c[13]), rollDeg: P(c[14]), faceCenterX: P(c[15]), faceCenterY: P(c[16]),
      }));
    }
    return list;
  },

  // ---------------- 試行の時刻（試行の種類を含むので、計測の終了後にだけ書く） ----------------

  trialsToString(trials) {
    const out = [CsvFiles.TrialsHeader, '\n'];
    for (const t of trials) {
      out.push(String(t.index), ',', EnumText.code(t.kind), ',', String(t.attempts), ',', N(t.startT), ',',
        N(t.onsetT), ',', N(t.endT), ',', t.completed ? '1' : '0', '\n');
    }
    return out.join('');
  },

  readTrials(text) {
    const list = [];
    const lines = splitLines(text);
    if (lines.length === 0 || lines[0] !== CsvFiles.TrialsHeader) throw new FormatError('試行の時刻の見出しが違います');
    for (let li = 1; li < lines.length; li++) {
      const c = lines[li].split(',');
      const k = c.length === 7 ? EnumText.tryParseTrialKind(c[1]) : { ok: false };
      if (!k.ok) throw new FormatError('試行の時刻の ' + (li + 1) + ' 行目を読めません');
      list.push(trialTiming({
        index: I(c[0]), kind: k.kind, attempts: I(c[2]),
        startT: P(c[3]), onsetT: P(c[4]), endT: P(c[5]), completed: c[6] === '1',
      }));
    }
    return list;
  },

  // ---------------- 映像の表示記録 ----------------

  stimulusToString(frames) {
    const out = [CsvFiles.StimulusHeader, '\n'];
    for (const s of frames) {
      out.push(N(s.t), ',', String(s.trialIndex), ',', String(s.attempt), ',', s.phase, ',', N(s.positionDeg), ',', N(s.contrast), '\n');
    }
    return out.join('');
  },

  readStimulus(text) {
    const list = [];
    const lines = splitLines(text);
    if (lines.length === 0 || lines[0] !== CsvFiles.StimulusHeader) throw new FormatError('映像の表示記録の見出しが違います');
    for (let li = 1; li < lines.length; li++) {
      const c = lines[li].split(',');
      const phase = c.length === 6 ? tryParseEnum(StimulusPhase, c[3]) : undefined;
      if (phase === undefined) throw new FormatError('映像の表示記録の ' + (li + 1) + ' 行目を読めません');
      list.push(stimulusFrame({ t: P(c[0]), trialIndex: I(c[1]), attempt: I(c[2]), phase, positionDeg: P(c[4]), contrast: P(c[5]) }));
    }
    return list;
  },

  N, P,
};

/** 数値を往復できる形で書く。NaN と無限大は空欄。 */
function N(d) {
  return (typeof d !== 'number' || !Number.isFinite(d)) ? '' : String(d);
}

/** 空欄は NaN。読めない値は FormatError。 */
function P(s) {
  if (s === undefined || s === null || s.length === 0) return NaN;
  const t = s.trim();
  if (t === 'NaN') return NaN;
  const d = Number(t);
  if (t.length === 0 || Number.isNaN(d)) throw new FormatError('数値を読めません: ' + s);
  return d;
}

function I(s) {
  if (!/^[+-]?\d+$/.test(s ?? '')) throw new FormatError('整数を読めません: ' + s);
  return parseInt(s, 10);
}

function eye(e) {
  return `${e.valid ? '1' : '0'},${N(e.offsetPx)},${N(e.irisWidthPx)},${N(e.eyeWidthPx)},${N(e.blink)}`;
}

function splitLines(text) {
  const list = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/\r+$/, '');
    if (line.length > 0) list.push(line);
  }
  if (list.length > 0 && list[0].charCodeAt(0) === 0xFEFF) list[0] = list[0].slice(1);
  return list;
}
