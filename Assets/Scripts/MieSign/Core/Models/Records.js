// 対象者・試行・計測の記録（元: Core/Models/Records.cs）。JSON の形は元と同じにする。

import { JsonWriter } from '../Json/JsonWriter.js';
import { FormatError, parseJson, asString, asBool, asInt, numOrNaN, strOr, jsonKind, JsonKind } from '../Json/JsonValue.js';
import {
  TrialKind, TrialOutcome, StimulusMode, MeasurementKind, SessionResult, UnmeasurableReason, AbortReason,
  FrameInvalidReason, DeviceOrientation, EnumText, tryParseEnum,
} from './Enums.js';
import { SessionJudge } from '../Judgment/SessionJudge.js';

/** C# の DateTime.ToString("o")（UTC）と同じ形の文字列。 */
export function iso(date) {
  const s = date.toISOString(); // 2026-12-25T10:00:00.123Z
  return s.slice(0, -1) + '0000Z';
}

/** ISO 8601 の日時を読む（小数点以下が 4 桁以上でも Safari で読めるよう 3 桁にそろえる）。 */
export function parseIso(s) {
  if (typeof s !== 'string') throw new FormatError('日時を読めません');
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(s.trim());
  if (!m) {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) throw new FormatError('日時を読めません: ' + s);
    return d;
  }
  const frac = (m[2] || '').padEnd(3, '0').slice(0, 3);
  const d = new Date(`${m[1]}.${frac}${m[3] || 'Z'}`);
  if (Number.isNaN(d.getTime())) throw new FormatError('日時を読めません: ' + s);
  return d;
}

export class SubjectRecord {
  constructor(o = {}) {
    this.id = o.id ?? '';
    this.nickname = o.nickname ?? '';
    this.createdUtc = o.createdUtc ?? new Date();
    this.memo = o.memo ?? '';
  }

  write(w) {
    w.beginObject().prop('id', this.id).prop('nickname', this.nickname).prop('createdUtc', iso(this.createdUtc)).prop('memo', this.memo).endObject();
  }

  static read(v) {
    return new SubjectRecord({
      id: asString(v.id, 'id'),
      nickname: asString(v.nickname, 'nickname'),
      createdUtc: parseIso(v.createdUtc),
      memo: jsonKind(v.memo) === JsonKind.String ? v.memo : '',
    });
  }
}

export class TrialRecord {
  constructor(o = {}) {
    this.index = 0;
    this.kind = TrialKind.Blank;
    this.outcome = TrialOutcome.Invalid;
    this.onsetT = 0;
    this.validFrameRatio = 0;
    this.slowPhaseVelocity = NaN;
    this.quickPhases = 0; this.quickPositive = 0; this.quickNegative = 0;
    this.displacement = NaN;
    this.kendallTau = NaN;
    this.attempts = 1;
    Object.assign(this, o);
  }

  get matched() { return SessionJudge.isMatch(this.kind, this.outcome); }

  static from(t) {
    return new TrialRecord({
      index: t.index, kind: t.kind, outcome: t.outcome, onsetT: t.onsetT, validFrameRatio: t.validFrameRatio,
      slowPhaseVelocity: t.slowPhaseVelocity, quickPhases: t.quickPhases, quickPositive: t.quickPositive,
      quickNegative: t.quickNegative, displacement: t.displacement, kendallTau: t.kendallTau, attempts: t.attempts,
    });
  }
}

function parseEnum(enumObj, v, typeName) {
  const e = tryParseEnum(enumObj, v);
  if (e === undefined) throw new FormatError('記録の値を読めません: ' + typeName);
  return e;
}

export class MeasurementRecord {
  static FormatVersion = 1;

  constructor(o = {}) {
    this.id = '';
    this.subjectId = '';
    this.kind = MeasurementKind.Practice;
    this.mode = StimulusMode.Grating;
    this.startUtc = new Date(0);
    this.endUtc = new Date(0);
    this.startLocalDate = '';
    this.seriesKey = '';

    this.result = SessionResult.Aborted;
    this.unmeasurableReason = UnmeasurableReason.None;
    this.abortReason = AbortReason.None;
    this.analysisPending = false;

    this.matches = 0;
    this.validDirectional = 0;
    this.blankDirectional = 0;
    this.threshold = NaN;
    this.thresholdFromBaseline = false;
    this.baselineBlankTrials = 0;

    // 計測の質
    this.validFrameRatio = NaN;
    this.eyesOpenRatio = NaN;
    this.medianDistanceCm = NaN;
    this.measuredFps = NaN;
    this.droppedFrames = 0;
    this.headMotionPercent = NaN;
    this.mostCommonInvalidReason = FrameInvalidReason.None;
    this.pauseCount = 0;
    this.totalPauseSec = 0;

    // 版と機器
    this.paramsVersion = '';
    this.deviceProfilesVersion = '';
    this.deviceProfileId = '';
    this.deviceModel = '';
    this.orientation = DeviceOrientation.LandscapeLeft;
    this.appVersion = '';
    this.engineVersion = '';
    this.trackerVersion = '';
    this.modelVersion = '';
    this.analyzerVersion = '';

    // カメラと映像
    this.cameraName = '';
    this.cameraWidth = 0; this.cameraHeight = 0;
    this.cameraFovDeg = NaN;
    this.subjectRightSign = -1;
    this.trackingVerified = false;
    this.stimulusDistanceCm = NaN;
    this.pixelsPerDegree = NaN;
    this.screenWidthPx = 0; this.screenHeightPx = 0;
    this.screenBrightness = NaN;
    this.simulated = false;

    // 持ち方と計測中の端末の揺れ（Web 版の「手に持って測る練習」。手持ちで測ったときだけ残す）
    this.handheld = false;
    this.motionSamples = 0;
    this.rotationMedianDegPerSec = NaN;
    this.rotationLargeDegPerSec = NaN; // 大きいほうから 5% の値
    this.linearAccelMedianG = NaN;
    this.linearAccelLargeG = NaN;
    /** 揺れが大きめだった（回転の速さの中央値が handheld.result.largeShakeMedianRotationDegPerSec を超えた）。 */
    this.largeShake = false;

    this.videoFile = '';
    this.videoStartT = NaN;
    this.validationTest = '';
    this.validationCondition = '';
    this.trials = [];
    Object.assign(this, o);
  }

  toSummary() {
    return {
      id: this.id, subjectId: this.subjectId, startUtc: this.startUtc, startLocalDate: this.startLocalDate, kind: this.kind,
      result: this.result, seriesKey: this.seriesKey,
    };
  }

  applyAnalysis(r) {
    this.analysisPending = false;
    this.analyzerVersion = r.analyzerVersion;
    this.result = r.judgment.result;
    this.unmeasurableReason = r.judgment.reason;
    this.matches = r.judgment.matches;
    this.validDirectional = r.judgment.validDirectional;
    this.blankDirectional = r.judgment.blankDirectional;
    this.threshold = r.threshold;
    this.thresholdFromBaseline = r.thresholdFromBaseline;
    this.baselineBlankTrials = r.baselineBlankTrials;
    this.validFrameRatio = r.quality.validFrameRatio;
    this.eyesOpenRatio = r.quality.eyesOpenRatio;
    this.medianDistanceCm = r.quality.medianDistanceCm;
    this.measuredFps = r.quality.measuredFps;
    this.droppedFrames = r.quality.droppedFrames;
    this.headMotionPercent = r.quality.headMotionPercent;
    this.mostCommonInvalidReason = r.quality.mostCommonInvalidReason;
    this.trials = r.trials.map(t => TrialRecord.from(t));
  }

  // ---------------- JSON ----------------

  toJson() {
    const w = new JsonWriter();
    w.beginObject();
    w.prop('format', MeasurementRecord.FormatVersion);
    w.prop('id', this.id).prop('subjectId', this.subjectId);
    w.prop('kind', this.kind).prop('mode', this.mode);
    w.prop('startUtc', iso(this.startUtc)).prop('endUtc', iso(this.endUtc));
    w.prop('startLocalDate', this.startLocalDate).prop('seriesKey', this.seriesKey);
    w.prop('result', this.result).prop('unmeasurableReason', this.unmeasurableReason).prop('abortReason', this.abortReason);
    w.prop('analysisPending', this.analysisPending);
    w.prop('matches', this.matches).prop('validDirectional', this.validDirectional).prop('blankDirectional', this.blankDirectional);
    w.prop('threshold', this.threshold).prop('thresholdFromBaseline', this.thresholdFromBaseline).prop('baselineBlankTrials', this.baselineBlankTrials);
    w.name('quality').beginObject()
      .prop('validFrameRatio', this.validFrameRatio).prop('eyesOpenRatio', this.eyesOpenRatio).prop('medianDistanceCm', this.medianDistanceCm)
      .prop('measuredFps', this.measuredFps).prop('droppedFrames', this.droppedFrames).prop('headMotionPercent', this.headMotionPercent)
      .prop('mostCommonInvalidReason', this.mostCommonInvalidReason).prop('pauseCount', this.pauseCount).prop('totalPauseSec', this.totalPauseSec)
      .endObject();
    w.name('versions').beginObject()
      .prop('params', this.paramsVersion).prop('deviceProfiles', this.deviceProfilesVersion).prop('deviceProfileId', this.deviceProfileId)
      .prop('deviceModel', this.deviceModel).prop('orientation', this.orientation).prop('app', this.appVersion).prop('engine', this.engineVersion)
      .prop('tracker', this.trackerVersion).prop('model', this.modelVersion).prop('analyzer', this.analyzerVersion)
      .endObject();
    w.name('capture').beginObject()
      .prop('cameraName', this.cameraName).prop('cameraWidth', this.cameraWidth).prop('cameraHeight', this.cameraHeight).prop('cameraFovDeg', this.cameraFovDeg)
      .prop('subjectRightSign', this.subjectRightSign).prop('trackingVerified', this.trackingVerified)
      .prop('stimulusDistanceCm', this.stimulusDistanceCm).prop('pixelsPerDegree', this.pixelsPerDegree)
      .prop('screenWidthPx', this.screenWidthPx).prop('screenHeightPx', this.screenHeightPx).prop('screenBrightness', this.screenBrightness)
      .prop('simulated', this.simulated).prop('videoFile', this.videoFile).prop('videoStartT', this.videoStartT)
      .endObject();
    if (this.handheld) {
      w.name('holding').beginObject()
        .prop('handheld', true).prop('motionSamples', this.motionSamples)
        .prop('rotationMedianDegPerSec', this.rotationMedianDegPerSec).prop('rotationLargeDegPerSec', this.rotationLargeDegPerSec)
        .prop('linearAccelMedianG', this.linearAccelMedianG).prop('linearAccelLargeG', this.linearAccelLargeG)
        .prop('largeShake', this.largeShake)
        .endObject();
    }
    if (this.kind === MeasurementKind.Validation) {
      w.name('validation').beginObject().prop('test', this.validationTest ?? '').prop('condition', this.validationCondition ?? '').endObject();
    }
    w.name('trials').beginArray();
    for (const t of this.trials) {
      w.beginObject()
        .prop('index', t.index).prop('kind', EnumText.code(t.kind)).prop('outcome', t.outcome)
        .prop('onsetT', t.onsetT).prop('validFrameRatio', t.validFrameRatio).prop('spv', t.slowPhaseVelocity)
        .prop('quick', t.quickPhases).prop('quickPos', t.quickPositive).prop('quickNeg', t.quickNegative)
        .prop('displacement', t.displacement).prop('tau', t.kendallTau).prop('attempts', t.attempts)
        .endObject();
    }
    w.endArray();
    w.endObject();
    return w.toString();
  }

  static fromJson(json) {
    const v = parseJson(json);
    const need = (o, key) => {
      if (o === null || typeof o !== 'object' || !(key in o)) throw new FormatError('記録の値を読めません: ' + key);
      return o[key];
    };
    const r = new MeasurementRecord({
      id: asString(need(v, 'id'), 'id'),
      subjectId: asString(need(v, 'subjectId'), 'subjectId'),
      kind: parseEnum(MeasurementKind, v.kind, 'MeasurementKind'),
      mode: parseEnum(StimulusMode, v.mode, 'StimulusMode'),
      startUtc: parseIso(v.startUtc),
      endUtc: parseIso(v.endUtc),
      startLocalDate: asString(need(v, 'startLocalDate'), 'startLocalDate'),
      seriesKey: asString(need(v, 'seriesKey'), 'seriesKey'),
      result: parseEnum(SessionResult, v.result, 'SessionResult'),
      unmeasurableReason: parseEnum(UnmeasurableReason, v.unmeasurableReason, 'UnmeasurableReason'),
      abortReason: parseEnum(AbortReason, v.abortReason, 'AbortReason'),
      analysisPending: asBool(need(v, 'analysisPending'), 'analysisPending'),
      matches: asInt(need(v, 'matches'), 'matches'),
      validDirectional: asInt(need(v, 'validDirectional'), 'validDirectional'),
      blankDirectional: asInt(need(v, 'blankDirectional'), 'blankDirectional'),
      threshold: numOrNaN(v.threshold),
      thresholdFromBaseline: asBool(need(v, 'thresholdFromBaseline'), 'thresholdFromBaseline'),
      baselineBlankTrials: asInt(need(v, 'baselineBlankTrials'), 'baselineBlankTrials'),
    });
    const q = need(v, 'quality');
    r.validFrameRatio = numOrNaN(q.validFrameRatio);
    r.eyesOpenRatio = numOrNaN(q.eyesOpenRatio);
    r.medianDistanceCm = numOrNaN(q.medianDistanceCm);
    r.measuredFps = numOrNaN(q.measuredFps);
    r.droppedFrames = asInt(need(q, 'droppedFrames'), 'droppedFrames');
    r.headMotionPercent = numOrNaN(q.headMotionPercent);
    r.mostCommonInvalidReason = parseEnum(FrameInvalidReason, q.mostCommonInvalidReason, 'FrameInvalidReason');
    r.pauseCount = asInt(need(q, 'pauseCount'), 'pauseCount');
    r.totalPauseSec = numOrNaN(q.totalPauseSec);
    const ver = need(v, 'versions');
    r.paramsVersion = asString(need(ver, 'params'), 'params');
    r.deviceProfilesVersion = asString(need(ver, 'deviceProfiles'), 'deviceProfiles');
    r.deviceProfileId = asString(need(ver, 'deviceProfileId'), 'deviceProfileId');
    r.deviceModel = asString(need(ver, 'deviceModel'), 'deviceModel');
    r.orientation = parseEnum(DeviceOrientation, ver.orientation, 'DeviceOrientation');
    r.appVersion = asString(need(ver, 'app'), 'app');
    r.engineVersion = asString(need(ver, 'engine'), 'engine');
    r.trackerVersion = asString(need(ver, 'tracker'), 'tracker');
    r.modelVersion = asString(need(ver, 'model'), 'model');
    r.analyzerVersion = asString(need(ver, 'analyzer'), 'analyzer');
    const c = need(v, 'capture');
    r.cameraName = asString(need(c, 'cameraName'), 'cameraName');
    r.cameraWidth = asInt(need(c, 'cameraWidth'), 'cameraWidth');
    r.cameraHeight = asInt(need(c, 'cameraHeight'), 'cameraHeight');
    r.cameraFovDeg = numOrNaN(c.cameraFovDeg);
    r.subjectRightSign = asInt(need(c, 'subjectRightSign'), 'subjectRightSign');
    r.trackingVerified = asBool(need(c, 'trackingVerified'), 'trackingVerified');
    r.stimulusDistanceCm = numOrNaN(c.stimulusDistanceCm);
    r.pixelsPerDegree = numOrNaN(c.pixelsPerDegree);
    r.screenWidthPx = asInt(need(c, 'screenWidthPx'), 'screenWidthPx');
    r.screenHeightPx = asInt(need(c, 'screenHeightPx'), 'screenHeightPx');
    r.screenBrightness = numOrNaN(c.screenBrightness);
    r.simulated = asBool(need(c, 'simulated'), 'simulated');
    r.videoFile = asString(need(c, 'videoFile'), 'videoFile');
    r.videoStartT = numOrNaN(c.videoStartT);
    const hold = v.holding;
    if (jsonKind(hold) === JsonKind.Object && hold.handheld === true) {
      r.handheld = true;
      r.motionSamples = typeof hold.motionSamples === 'number' && Number.isFinite(hold.motionSamples) ? Math.trunc(hold.motionSamples) : 0;
      r.rotationMedianDegPerSec = numOrNaN(hold.rotationMedianDegPerSec);
      r.rotationLargeDegPerSec = numOrNaN(hold.rotationLargeDegPerSec);
      r.linearAccelMedianG = numOrNaN(hold.linearAccelMedianG);
      r.linearAccelLargeG = numOrNaN(hold.linearAccelLargeG);
      r.largeShake = hold.largeShake === true;
    }
    const val = v.validation;
    if (jsonKind(val) === JsonKind.Object) {
      r.validationTest = strOr(val.test);
      r.validationCondition = strOr(val.condition);
    }
    for (const t of need(v, 'trials')) {
      const kind = EnumText.tryParseTrialKind(asString(t.kind, 'kind')).kind;
      r.trials.push(new TrialRecord({
        index: asInt(t.index, 'index'), kind, outcome: parseEnum(TrialOutcome, t.outcome, 'TrialOutcome'),
        onsetT: numOrNaN(t.onsetT), validFrameRatio: numOrNaN(t.validFrameRatio), slowPhaseVelocity: numOrNaN(t.spv),
        quickPhases: asInt(t.quick, 'quick'), quickPositive: asInt(t.quickPos, 'quickPos'), quickNegative: asInt(t.quickNeg, 'quickNeg'),
        displacement: numOrNaN(t.displacement), kendallTau: numOrNaN(t.tau), attempts: asInt(t.attempts, 'attempts'),
      }));
    }
    return r;
  }
}
