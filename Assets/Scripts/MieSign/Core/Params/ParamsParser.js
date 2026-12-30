// 判定パラメータ（params-*.json）を読む（元: Core/Params/ParamsParser.cs と MieSignParams.cs）。
// 範囲の外の値や企画書で固定の値の変更があれば読み込みを止める。できるオブジェクトは C# の MieSignParams と同じ形（名前は小文字始まり）。

import { jsonAt, jsonKind, JsonKind, parseJson } from '../Json/JsonValue.js';

export class ConfigException extends Error {
  constructor(message) { super(message); this.name = 'ConfigException'; }
}

const fmt = d => (d === Infinity ? '∞' : d === -Infinity ? '-∞' : String(d));

/** 点で区切った道筋で値を読み、間違いをためておく（元: ParamsParser.Reader）。 */
export class ConfigReader {
  constructor(root, what) { this._root = root; this._what = what; this._errors = []; }

  _get(path) {
    const v = jsonAt(this._root, path);
    if (v === undefined) this._errors.push(`'${path}' がありません`);
    return v;
  }

  str(path) {
    const v = this._get(path);
    if (v === undefined) return '';
    if (jsonKind(v) !== JsonKind.String) { this._errors.push(`'${path}' は文字列ではありません`); return ''; }
    return v;
  }

  bool(path) {
    const v = this._get(path);
    if (v === undefined) return false;
    if (jsonKind(v) !== JsonKind.Bool) { this._errors.push(`'${path}' は真偽値ではありません`); return false; }
    return v;
  }

  num(path, min = -Infinity, max = Infinity) {
    const v = this._get(path);
    if (v === undefined) return NaN;
    if (jsonKind(v) !== JsonKind.Number) { this._errors.push(`'${path}' は数値ではありません`); return NaN; }
    if (v < min - 1e-12 || v > max + 1e-12) this._errors.push(`'${path}' = ${fmt(v)} は範囲（${fmt(min)}〜${fmt(max)}）の外です`);
    return v;
  }

  numOrNaN(path, min, max) {
    const v = this._get(path);
    if (v === undefined || v === null) return NaN;
    return this.num(path, min, max);
  }

  int(path, min = -2147483648, max = 2147483647) {
    const v = this._get(path);
    if (v === undefined) return 0;
    if (jsonKind(v) !== JsonKind.Number) { this._errors.push(`'${path}' は数値ではありません`); return 0; }
    if (Math.abs(v - Math.round(v)) > 1e-9) { this._errors.push(`'${path}' は整数ではありません`); return 0; }
    const i = Math.round(v);
    if (i < min || i > max) this._errors.push(`'${path}' = ${i} は範囲（${min}〜${max}）の外です`);
    return i;
  }

  get errors() { return this._errors; }

  throwIfErrors() {
    if (this._errors.length > 0) throw new ConfigException(this._what + ' を読めません: ' + this._errors.join(' / '));
  }
}

export const ParamsParser = {
  parse(json) {
    const root = typeof json === 'string' ? parseJsonOrThrow(json, 'params') : json;
    const r = new ConfigReader(root, 'params');
    const p = {
      version: r.str('version'),
      fixed: {
        leftTrials: r.int('fixedByProposal.trials.left'),
        rightTrials: r.int('fixedByProposal.trials.right'),
        blankTrials: r.int('fixedByProposal.trials.blank'),
        trialDurationSec: r.num('fixedByProposal.trialDurationSec'),
        preGraySec: r.num('fixedByProposal.preGraySec'),
        stimulusSec: r.num('fixedByProposal.stimulusSec'),
        directionalTrials: r.int('fixedByProposal.directionalTrials'),
        sessionMatchThreshold: r.int('fixedByProposal.sessionMatchThreshold'),
        seriesMaxValidSessions: r.int('fixedByProposal.seriesMaxValidSessions'),
        seriesRequiredMatchedSessions: r.int('fixedByProposal.seriesRequiredMatchedSessions'),
        noMovementCountsAsMismatch: r.bool('fixedByProposal.noMovementCountsAsMismatch'),
        invalidCountsAsMismatch: r.bool('fixedByProposal.invalidCountsAsMismatch'),
        get totalTrials() { return this.leftTrials + this.rightTrials + this.blankTrials; },
      },
      session: {
        minValidDirectionalTrials: r.int('session.minValidDirectionalTrials', 14, 18),
        initialGraySec: r.num('session.initialGraySec', 0, 30),
        pauseAfterEyesClosedOrFaceLostSec: r.num('session.pauseAfterEyesClosedOrFaceLostSec', 2, 5),
        resumeAfterConditionsRestoredSec: r.num('session.resumeAfterConditionsRestoredSec', 0.5, 10),
        retryPausedTrialWithSameDirection: r.bool('session.retryPausedTrialWithSameDirection'),
        maxTotalPauseSec: r.num('session.maxTotalPauseSec', 60, 180),
        maxSessionDurationSec: r.num('session.maxSessionDurationSec', 600, 600),
        lowFpsAbortBelowFps: r.num('session.lowFpsAbort.belowFps', 10, 60),
        lowFpsAbortForSec: r.num('session.lowFpsAbort.forSec', 1, 30),
        minBatteryPercentToStart: r.num('session.minBatteryPercentToStart', 0, 100),
        blockAtThermalState: r.str('session.blockAtThermalState'),
      },
      series: {
        minIntervalHours: r.num('series.minIntervalHours', 1, 6),
        windowDays: r.num('series.windowDays', 3, 14),
        maxSessionsPerDay: r.int('series.maxSessionsPerDay', 1, 4),
        sameDeviceAndStimulusMode: r.bool('series.sameDeviceAndStimulusMode'),
        stopWhenDecided: r.bool('series.stopWhenDecided'),
        beforeIntervalAllowPracticeOnly: r.bool('series.beforeIntervalAllowPracticeOnly'),
      },
      window: {
        oknStartAfterOnsetSec: r.num('analysisWindow.oknStartAfterStimulusOnsetSec', 0.3, 1.0),
        oknEndAtStimulusEnd: r.bool('analysisWindow.oknEndAtStimulusEnd'),
        pursuitStartSec: r.num('analysisWindow.pursuitStartSec', 0, 6),
        pursuitEndSec: r.num('analysisWindow.pursuitEndSec', 0, 6),
        pursuitEdgeMedianWindowSec: r.num('analysisWindow.pursuitEdgeMedianWindowSec', 0.05, 1.0),
      },
      stimulus: {
        graySrgb: r.num('stimulus.gray.srgb', 0.2, 0.8),
        grating: {
          profile: r.str('stimulus.grating.profile'),
          orientation: r.str('stimulus.grating.orientation'),
          pairsAcrossWidth: r.int('stimulus.grating.lightDarkPairsAcrossWidth', 3, 5),
          maxPairsAcrossWidth: r.int('stimulus.grating.maxLightDarkPairsAcrossWidth', 5, 5),
          speedDegPerSec: r.num('stimulus.grating.speedDegPerSec', 8, 20),
          michelsonContrast: r.num('stimulus.grating.michelsonContrast', 0.3, 1.0),
          fadeInOutSec: r.num('stimulus.grating.fadeInOutSec', 0.2, 0.5),
          meanLuminanceEqualsGray: r.bool('stimulus.grating.meanLuminanceEqualsGray'),
        },
        face: {
          mirrored: r.bool('stimulus.face.mirrored'),
          widthDegIPad: r.num('stimulus.face.widthDegByFamily.iPad', 6, 12),
          widthDegIPhone: r.num('stimulus.face.widthDegByFamily.iPhone', 4, 8),
          centerHoldSec: r.num('stimulus.face.centerHoldSec', 0, 3),
          moveSec: r.num('stimulus.face.moveSec', 1, 5),
          edgeHoldSec: r.num('stimulus.face.edgeHoldSec', 0, 3),
          fadeInOutSec: r.num('stimulus.face.fadeInOutSec', 0, 0.5),
          edgeMarginDeg: r.num('stimulus.face.edgeMarginDeg', 0, 3),
        },
        fixBrightnessDuringSession: r.bool('stimulus.screenBrightness.fixDuringSessionThenRestore'),
        brightnessValue: r.numOrNaN('stimulus.screenBrightness.value', 0.1, 1.0),
      },
      frameValidity: {
        blinkClosedThreshold: r.num('frameValidity.blinkClosedThreshold', 0.3, 0.7),
        irisWidthMaxDeviationFromMedian: r.num('frameValidity.irisWidthMaxDeviationFromMedian', 0.05, 0.5),
        maxHeadYawDeg: r.num('frameValidity.maxHeadYawDeg', 5, 30),
        interpolateGapsUpToMs: r.num('frameValidity.interpolateGapsUpToMs', 0, 200),
        medianFilterSamples: r.int('frameValidity.medianFilterSamples', 1, 9),
      },
      minValidFrameRatio: r.num('trialValidity.minValidFrameRatio', 0.6, 0.8),
      okn: {
        firstPassSaccadeDegPerSec: r.num('okn.firstPassSaccadeDegPerSec', 30, 80),
        firstPassPadMs: r.num('okn.firstPassPadMs', 0, 200),
        secondPassSD: r.num('okn.secondPassSD', 1, 4),
        secondPassPadMs: r.num('okn.secondPassPadMs', 0, 200),
        minSlowPhaseVelocityDegPerSec: r.num('okn.minSlowPhaseVelocityDegPerSec', 2, 4),
        baselineFromBlankTrialsSD: r.num('okn.baselineFromBlankTrialsSD', 1, 4),
        minValidBlankTrialsForBaseline: r.int('okn.minValidBlankTrialsForBaseline', 2, 10),
        fallbackSlowPhaseVelocityDegPerSec: r.num('okn.fallbackSlowPhaseVelocityDegPerSec', 2, 6),
        minQuickPhases: r.int('okn.minQuickPhases', 1, 4),
        minOppositeQuickPhaseRatio: r.num('okn.minOppositeQuickPhaseRatio', 0.6, 0.8),
      },
      pursuit: {
        minDisplacementDeg: r.num('pursuit.minDisplacementDeg', 2, 5),
        baselineFromBlankTrialsSD: r.num('pursuit.baselineFromBlankTrialsSD', 1, 4),
        minAbsKendallTau: r.num('pursuit.minAbsKendallTau', 0.2, 0.5),
        minValidBlankTrialsForBaseline: r.int('pursuit.minValidBlankTrialsForBaseline', 2, 10),
        fallbackMinDisplacementDeg: r.num('pursuit.fallbackMinDisplacementDeg', 2, 8),
      },
      geometry: {
        irisDiameterMm: r.num('geometry.irisDiameterMm', 10, 13),
        eyeRotationRadiusMm: r.num('geometry.eyeRotationRadiusMm', 9, 12),
      },
      setup: {
        maxFaceYawPitchDegAfterCameraOffset: r.num('setup.maxFaceYawPitchDegAfterCameraOffset', 10, 20),
        requiredStableSec: r.num('setup.requiredStableSec', 1, 10),
        minMeasuredFps: r.num('setup.minMeasuredFps', 15, 60),
        deviceStillSec: r.num('setup.deviceStillSec', 0.5, 5),
        faceLuminanceMin: r.num('setup.faceLuminance.min', 0, 1),
        faceLuminanceMax: r.num('setup.faceLuminance.max', 0, 1),
        minFaceToBackgroundLuminanceRatio: r.num('setup.minFaceToBackgroundLuminanceRatio', 0, 2),
        faceCenterMaxOffsetRatio: r.num('setup.faceCenterMaxOffsetRatio', 0.05, 0.5),
        deviceStillMaxLinearAccelG: r.num('setup.deviceStillMaxLinearAccelG', 0.001, 0.2),
        deviceStillMaxRotationDegPerSec: r.num('setup.deviceStillMaxRotationDegPerSec', 0.1, 30),
      },
      safety: {
        maxFlashesPerSec: r.num('safety.maxFlashesPerSec', 0, 3),
        abortToGrayWithinSec: r.num('safety.abortToGrayWithinSec', 0, 0.5),
        twoFingerLongPressSec: r.num('safety.twoFingerLongPressSec', 0.5, 5),
        noVividRed: r.bool('safety.noVividRed'),
        noDirectionReversalOrOscillation: r.bool('safety.noDirectionReversalOrOscillation'),
        motionAbortLinearAccelG: r.num('safety.motionAbort.linearAccelG', 0.05, 2),
        motionAbortGravityChangeDeg: r.num('safety.motionAbort.gravityChangeDeg', 2, 60),
        motionAbortRotationRateDegPerSec: r.num('safety.motionAbort.rotationRateDegPerSec', 5, 500),
      },
      minFreeSpaceMB: r.num('storage.minFreeSpaceMB', 0, 100000),
      eyeVideo: {
        outputWidth: r.int('eyeVideo.outputWidth', 64, 1920),
        outputHeight: r.int('eyeVideo.outputHeight', 32, 1080),
        fps: r.int('eyeVideo.fps', 15, 120),
        bitrate: r.int('eyeVideo.bitrate', 100000, 20000000),
        cropWidthPerOuterEyeCornerDistance: r.num('eyeVideo.cropWidthPerOuterEyeCornerDistance', 1.0, 4.0),
      },
      tracking: {
        faceDetectionMinScore: r.num('tracking.faceDetectionMinScore', 0.1, 0.99),
        facePresenceMinScore: r.num('tracking.facePresenceMinScore', 0.1, 0.99),
        nmsIouThreshold: r.num('tracking.nmsIouThreshold', 0.05, 0.9),
        roiScaleFromDetection: r.num('tracking.roiScaleFromDetection', 1.0, 3.0),
        roiScaleFromLandmarks: r.num('tracking.roiScaleFromLandmarks', 1.0, 3.0),
      },
      // Web 版の「手に持って測る練習」（v1.2.0 で加えた）。この項目のない版では null にし、手持ちの練習を出さない
      handheld: jsonAt(root, 'handheld') === undefined ? null : {
        setupWindowSec: r.num('handheld.setup.windowSec', 0.1, 3),
        setupMaxMeanRotationDegPerSec: r.num('handheld.setup.maxMeanRotationDegPerSec', 0.5, 30),
        setupMaxMeanLinearAccelG: r.num('handheld.setup.maxMeanLinearAccelG', 0.005, 0.2),
        largeShakeMedianRotationDegPerSec: r.num('handheld.result.largeShakeMedianRotationDegPerSec', 0.5, 30),
      },
    };

    r.throwIfErrors();
    validateFixed(p.fixed);
    validateConsistency(p);
    return p;
  },
};

function parseJsonOrThrow(text, what) {
  try { return parseJson(text); } catch (e) { throw new ConfigException(what + ' を読めません: ' + e.message); }
}

function validateFixed(f) {
  const errors = [];
  const need = (ok, what) => { if (!ok) errors.push(what); };
  need(f.leftTrials === 10 && f.rightTrials === 10 && f.blankTrials === 10, '試行数は左10・右10・映像なし10');
  need(f.trialDurationSec === 8.0 && f.preGraySec === 2.0 && f.stimulusSec === 6.0, '1試行は8秒（灰色2秒＋映像6秒）');
  need(f.directionalTrials === 20, '向きのある試行は20回');
  need(f.sessionMatchThreshold === 15, '「一致あり」は15回以上');
  need(f.seriesMaxValidSessions === 5 && f.seriesRequiredMatchedSessions === 2, 'シリーズは最大5回中2回');
  need(f.noMovementCountsAsMismatch && f.invalidCountsAsMismatch, '動きなしと無効は不一致に数える');
  if (errors.length > 0) {
    throw new ConfigException('企画書で固定の値が変えられています: ' + errors.join('、') + '。変えるときは Docs/01_spec.md から見直してください。');
  }
}

function validateConsistency(p) {
  if (p.stimulus.grating.pairsAcrossWidth > p.stimulus.grating.maxPairsAcrossWidth)
    throw new ConfigException('縞の組数が上限（' + p.stimulus.grating.maxPairsAcrossWidth + '組）を超えています');
  if (p.window.pursuitEndSec <= p.window.pursuitStartSec)
    throw new ConfigException('目で追う動きの判定区間が正しくありません');
  if (p.setup.faceLuminanceMin >= p.setup.faceLuminanceMax)
    throw new ConfigException('顔の明るさの範囲が正しくありません');
  if (p.stimulus.grating.profile !== 'sine' || p.stimulus.grating.orientation !== 'vertical')
    throw new ConfigException('縞は縦の正弦波だけを使います（安全要件 S-01〜S-03）');
  if (!p.stimulus.grating.meanLuminanceEqualsGray || !p.safety.noDirectionReversalOrOscillation || !p.safety.noVividRed)
    throw new ConfigException('安全のための設定（平均の明るさ・向きの反転なし・赤なし）は外せません');
  if (p.fixed.preGraySec + p.fixed.stimulusSec !== p.fixed.trialDurationSec)
    throw new ConfigException('試行の長さが合いません');
  const h = p.handheld;
  if (h) {
    // 手持ちの位置合わせの基準は、固定の基準よりゆるく、大きく動いたときの中止の基準より厳しくする
    if (h.setupMaxMeanRotationDegPerSec < p.setup.deviceStillMaxRotationDegPerSec || h.setupMaxMeanLinearAccelG < p.setup.deviceStillMaxLinearAccelG)
      throw new ConfigException('手持ちの位置合わせの基準が、端末の固定の基準より厳しくなっています');
    if (h.setupMaxMeanRotationDegPerSec >= p.safety.motionAbortRotationRateDegPerSec || h.setupMaxMeanLinearAccelG >= p.safety.motionAbortLinearAccelG)
      throw new ConfigException('手持ちの位置合わせの基準が、大きく動いたときの中止の基準をこえています');
  }
}
