// 計測の流れ（元: App/Flow/MeasurementFlow.cs。設計書「計測の流れ」）：
// 計測の準備 → 位置合わせ → カウントダウン（5秒）→ 30試行 → 保存 → 解析 → 結果。
// 記録はまず「解析待ち」として保存し、解析が終わったら結果を書き足す（解析中にページが閉じても、次に開いたときにやり直せる）。
// 計測中は試行の向きを画面にもログにも出さない（盲検）。
// Web 版では保存先の読み書きが非同期なので、画面を出す前に読み終えてから出す（途中で別の画面に移ったら、古い方は出さない）。

import { AbortReason, MeasurementKind, SessionResult, StimulusMode } from '../../Core/Models/Enums.js';
import { MeasurementRecord, SubjectRecord } from '../../Core/Models/Records.js';
import { MeasurementStore } from '../../Core/IO/MeasurementStore.js';
import { SessionAnalyzer } from '../../Core/Analysis/SessionAnalyzer.js';
import { SeriesJudge } from '../../Core/Judgment/SeriesJudge.js';
import { StartBlock, StartGate, StartGateInput } from '../../Core/Flow/StartGate.js';
import { SetupCheck, setupInput } from '../../Core/Flow/SetupCheck.js';
import { CryptoRandomSource, TrialScheduler } from '../../Core/Randomization/TrialScheduler.js';
import { StimulusSequence } from '../../Core/Stimulus/StimulusSequence.js';
import { StimulusSafety } from '../../Core/Stimulus/StimulusSafety.js';
import { SimulatedSubject } from '../../Core/Tracking/SimulatedSubject.js';
import { EyeMeasure } from '../../Core/Tracking/EyeMeasure.js';
import { FrameLuminance } from '../../Core/Tracking/FrameLuminance.js';
import { FrameImage, UprightTransform } from '../../Core/Tracking/FrameImage.js';
import { CameraState } from '../Camera/WebCameraSource.js';
import { EyeTrackingService, SourceKind } from '../Tracking/EyeTrackingService.js';
import { CameraFaceSource } from '../Stimulus/FaceImageSource.js';
import { StimulusArea } from '../Stimulus/StimulusPanel.js';
import { PlayState, runConditions } from '../Stimulus/StimulusPlayer.js';
import { SafetyInputReader } from '../Safety/SafetyInputReader.js';
import { MotionStats } from '../../Core/Safety/MotionStats.js';
import { EyeVideoRecorder, EyeVideoWriters } from '../Video/EyeVideo.js';
import { AppVersions, DeviceContext } from '../Platform/DeviceContext.js';
import { NativeDevice } from '../Platform/NativeDevice.js';
import { AppStorage } from '../Platform/AppStorage.js';
import { HostClock } from '../Platform/WebBridge.js';
import { DevOptions } from './DevOptions.js';
import { HomeScreen } from '../UI/Screens/HomeScreen.js';
import { SetupScreen } from '../UI/Screens/SetupScreen.js';
import { CountdownScreen } from '../UI/Screens/SimpleScreens.js';

export const Step = Object.freeze({ None: 'None', Prep: 'Prep', Setup: 'Setup', Countdown: 'Countdown', Running: 'Running', Result: 'Result' });

const LuminanceEveryFrames = 6;

const message = e => (e && e.message) || String(e);

export class MeasurementFlow {
  /** 「開始」を押してから映像が始まるまで（介助者が画面の見えない位置へ移る時間）。 */
  static CountdownSec = 5.0;
  /** 人工の対象者で一時停止を確かめるとき、映像の始まりから目を閉じる時刻と長さ（秒）。 */
  static SimulatedCloseAfterSec = 40.0;
  static SimulatedCloseForSec = 5.5;

  static get developmentOptionsAvailable() { return DevOptions.available; }

  constructor(app) {
    this._app = app;
    this._motion = new SafetyInputReader();
    this._setup = null;
    this._setupProfile = null;
    this._simSubject = null;
    this._cameraFace = null;
    this._video = null;
    this._lumCounter = 0;
    this._faceLum = NaN;
    this._bgLum = NaN;
    this._lumT = -Infinity;
    this._lumCanvas = null;
    this._lumCtx = null;
    this._countdownEnd = 0;
    this._record = null;
    // 手持ちの計測のあいだの揺れの集計
    this._motionStats = null;
    this._onMotionSample = s => this._motionStats?.add(s);
    this._onTracked = (t, source, w, h, lm) => this._onTrackedFrame(t, source, w, h, lm);
    this._onRunEnded = player => { this._runEnded(player).catch(e => console.error(e)); };

    this.current = Step.None;
    this.subjects = [];
    this.subjectId = null;
    this.mode = StimulusMode.Grating;
    /** 開発用：カメラの代わりに人工の対象者で通す（いつも練習、記録に「人工」と残す）。 */
    this.simulated = false;
    /** 開発用：人工の対象者が途中で目を閉じる（一時停止とやり直しを確かめる）。 */
    this.simulatePause = false;
    /** 開発用：人工の対象者を映像に反応させない（V-02・V-03 の流れを確かめる）。 */
    this.simulateUnresponsive = false;
    this.gate = null;
    this.lastSetupInput = null;
    this.setupProblem = null;
  }

  get app() { return this._app; }
  get params() { return this._app.config.params; }
  get profile() { return this._app.device.profile; }
  get tracking() { return this._app.tracking; }
  get store() { return this._app.store; }
  get setup() { return this._setup; }
  get countdownRemaining() { return Math.max(0, this._countdownEnd - HostClock.now); }
  /** 練習モード（設定）。結果に数えない計測にする。 */
  get userPractice() { return this._app.settings.practiceMode; }
  /** 手に持って測る練習を選べるか（パラメータに handheld の項目がある版だけ）。 */
  get handheldAvailable() { return this.params?.handheld != null; }
  /** 手に持って測る（設定）。仕様の S-09（手で持たない）の外なので、いつも練習にする。 */
  get handheld() { return this._app.settings.handheldMode && this.handheldAvailable; }
  /** 検証用のモード（開発用の機能を出しているときだけ）。オンのあいだの計測は「検証」としてシリーズに数えない。 */
  get validationActive() { return this._app.settings.validationMode && MeasurementFlow.developmentOptionsAvailable; }

  // ---------------- ホーム（計測の準備） ----------------

  /** ホームを出す：対象者、シリーズの進み具合、次に測れる時刻、いま測れるか。 */
  async showHome(msg = null) {
    const nav = this._app.beginNav();
    this.stopSensing();
    this.current = Step.Prep;
    this._app.stimulus.hide();
    this._app.ui.setVisible(true);
    await this.refreshSelection();
    await NativeDevice.refresh(() => this._app.onDeviceStateChanged());
    const summaries = await this.subjectSummaries(this.subjectId);
    if (!this._app.stillNav(nav)) return;
    this.gate = this._evaluateGateWith(summaries);
    const series = this._activeSeriesWith(summaries);
    this._app.ui.show(HomeScreen.build(this, msg, series));
  }

  /** 保存してある対象者と映像の種類を読み、選んでいるものを決める。 */
  async refreshSelection() {
    const settings = this._app.settings;
    this.subjects = await this.store.loadSubjects();
    const found = this.subjects.find(x => x.id === settings.subjectId);
    this.subjectId = found ? found.id : (this.subjects.length > 0 ? this.subjects[0].id : null);
    this.mode = settings.mode;
    if (!this.profile || !this.profile.gratingAllowed) this.mode = StimulusMode.Face;
  }

  subjectName(id) {
    const s = this.subjects.find(x => x.id === id);
    return s ? s.nickname : '';
  }

  async selectSubject(id) {
    this._app.settings.subjectId = id ?? '';
    await this._app.saveSettings();
    await this.showHome();
  }

  /** 対象者を加える。呼び名だけを保存する。うまくいかなければ理由を返す。 */
  async addSubject(nickname, showHome = true) {
    const c = MeasurementStore.checkNickname(nickname);
    if (c.error != null) return c.error;
    try {
      const list = await this.store.loadSubjects();
      const s = new SubjectRecord({ id: newGuid(), nickname: c.nickname, createdUtc: new Date() });
      list.push(s);
      await this.store.saveSubjects(list);
      this._app.settings.subjectId = s.id;
      await this._app.saveSettings();
    } catch (e) {
      console.error('[MieSign] 対象者を保存できません: ' + message(e));
      return '保存できませんでした：' + message(e);
    }
    if (showHome) await this.showHome();
    else await this.refreshSelection();
    return null;
  }

  async setMode(mode, showHome = true) {
    if (mode === StimulusMode.Grating && !(this.profile && this.profile.gratingAllowed)) return;
    this.mode = mode;
    this._app.settings.mode = mode;
    await this._app.saveSettings();
    if (showHome) await this.showHome();
  }

  async setUserPractice(on) {
    this._app.settings.practiceMode = on;
    await this._app.saveSettings();
  }

  async setHandheld(on) {
    this._app.settings.handheldMode = on;
    await this._app.saveSettings();
  }

  setSimulated(on) { this.simulated = on && MeasurementFlow.developmentOptionsAvailable; }
  setSimulatePause(on) { this.simulatePause = on; }
  setSimulateUnresponsive(on) { this.simulateUnresponsive = on; }

  seriesKey(mode) {
    return SeriesJudge.makeKey(this.profile.id, this._app.device.modelIdentifier, mode, this.params.version);
  }

  /** 対象者の計測（人工の対象者の計測は除く）。 */
  async subjectSummaries(subjectId) {
    const list = [];
    if (subjectId == null) return list;
    for (const r of await this.store.loadAllRecords())
      if (r.subjectId === subjectId && !r.simulated) list.push(r.toSummary());
    return list;
  }

  /** いまの対象者・映像の種類で判定中のシリーズ（なければ null）。 */
  async activeSeries() {
    if (this.subjectId == null) return null;
    return this._activeSeriesWith(await this.subjectSummaries(this.subjectId));
  }

  _activeSeriesWith(summaries) {
    if (this.subjectId == null || !this.profile) return null;
    const series = SeriesJudge.build(summaries, this.params, new Date());
    return SeriesJudge.active(series, this.seriesKey(this.mode));
  }

  async evaluateGate() {
    return this._evaluateGateWith(await this.subjectSummaries(this.subjectId));
  }

  _evaluateGateWith(summaries) {
    const profile = this.profile;
    if (!profile) return null;
    const now = new Date();
    let series = null;
    if (this.subjectId != null)
      series = SeriesJudge.checkStart(summaries, this.seriesKey(this.mode), MeasurementFlow.localDate(now), now, this.params);
    const x = new StartGateInput({
      thermal: NativeDevice.thermal,
      batteryPercent: NativeDevice.batteryPercent,
      freeSpaceMB: NativeDevice.freeSpaceMB,
      lowPowerMode: NativeDevice.lowPowerMode,
      profilePracticeOnly: profile.practiceOnly,
      trackingVerified: profile.trackingVerified,
      userChosePractice: this.userPractice || this.simulated,
      handheld: this.handheld,
      series,
    });
    const gate = StartGate.evaluate(x, this.params);
    // 検証の計測はシリーズに数えないので、前回からの間隔では止めない（温度・電池・空き容量・1日の回数では止める）
    if (this.validationActive) gate.blocks = gate.blocks.filter(b => b !== StartBlock.IntervalNotElapsed);
    return gate;
  }

  // ---------------- 位置合わせ ----------------

  /**
   * 位置合わせへ進む（ホームの「計測をはじめる」）。利用者の操作の中で呼ぶ：
   * 動きのセンサーの許可（iPhone・iPad）と、合図の音を鳴らす準備は、操作の中でないとできない。
   */
  goToSetup() {
    SafetyInputReader.requestMotionPermission();
    this._app.cues.unlock();
    return this._goToSetup();
  }

  async _goToSetup() {
    // 画面の大きさの設定がまだのときと、縦長のときは始めない（ホームが理由を出す）
    if (this._app.device.webStartBlocker() != null) {
      this.stopSensing();
      this.current = Step.Prep;
      await this._app.showHome();
      return;
    }
    const nav = this._app.beginNav();
    this.stopSensing();
    this.current = Step.Prep;
    await NativeDevice.refresh(() => this._app.onDeviceStateChanged());
    const summaries = await this.subjectSummaries(this.subjectId);
    if (!this._app.stillNav(nav)) return;
    this.gate = this._evaluateGateWith(summaries);
    if (this.subjectId == null || !this.gate || !this.gate.canStart) {
      await this.showHome();
      return;
    }
    this.setupProblem = null;
    this._faceLum = this._bgLum = NaN;
    this._lumT = -Infinity;
    const profile = this.profile;
    this._setup = new SetupCheck(this.params, profile, { handheld: this.handheld });
    this._setupProfile = profile;
    const orientation = DeviceContext.currentOrientation();
    if (this.simulated) {
      this._simSubject = new SimulatedSubject(profile.subjectRightSign(orientation));
      this._simSubject.gratingSpeedDegPerSec = this.params.stimulus.grating.speedDegPerSec;
      this._simSubject.responsive = !this.simulateUnresponsive;
      this.tracking.startSimulated(this._simSubject, this.mode, null);
    } else {
      this.tracking.previewEnabled = true;
      this.tracking.startCamera(profile, this.params);
      this.tracking.frameProcessed.add(this._onTracked);
    }
    this._motion.begin();
    this.current = Step.Setup;
    this._app.ui.show(SetupScreen.build(this));
  }

  /** 「開始」を押せるか。 */
  get canStart() { return this.current === Step.Setup && this._setup != null && this._setup.ready && this.setupProblem == null; }

  startCountdown() {
    if (!this.canStart) return;
    this._app.cues.unlock();
    this.current = Step.Countdown;
    this._countdownEnd = HostClock.now + MeasurementFlow.CountdownSec;
    this._app.ui.show(CountdownScreen.build(this._app, this), false);
  }

  cancelToHome() { return this.showHome(); }

  /** 毎フレーム呼ぶ。 */
  update() {
    const now = HostClock.now;
    switch (this.current) {
      case Step.Setup:
      case Step.Countdown:
        // 描く範囲の大きさが変わって端末プロファイルが変わったら（全画面になったときなど）、位置合わせの基準を合わせ直す
        if (this.profile !== this._setupProfile) {
          if (!this.profile || this.current === Step.Countdown) {
            this._goToSetup();
            break;
          }
          this._setup = new SetupCheck(this.params, this.profile, { handheld: this.handheld });
          this._setupProfile = this.profile;
        }
        this._updateSetup(now);
        if (this.current === Step.Countdown) {
          if (this.setupProblem != null) {
            this._goToSetup();
            break;
          }
          if (now >= this._countdownEnd) this._startRun();
        }
        break;
      case Step.Running:
        // カメラが止まったら、そこで中止する
        if (!this.simulated && this.tracking.kind === SourceKind.None && this._app.player.state === PlayState.Playing)
          this._app.player.requestAbort(AbortReason.CameraError);
        break;
      default:
        break;
    }
  }

  _updateSetup(now) {
    this.setupProblem = this._cameraProblem();
    const x = this.simulated ? this._simulatedSetupInput(now) : this._cameraSetupInput(now);
    this.lastSetupInput = x;
    this._setup.update(now, x);
  }

  _cameraProblem() {
    if (this.simulated) return null;
    const tracking = this.tracking;
    if (tracking.error != null) return tracking.error;
    const cam = tracking.camera;
    if (!cam) return 'カメラを動かせません';
    switch (cam.state) {
      case CameraState.PermissionDenied:
        // Web 版：ブラウザでの許可のしかたを出す（Unity 版は端末の設定アプリでの許可のしかた）
        return cam.error || 'カメラの使用が許可されていません。ブラウザのアドレスバーの左のマークからカメラを許可して、ページを開き直してください。';
      case CameraState.Failed:
        return 'カメラを動かせません：' + (cam.error ?? '理由が分かりません');
      default:
        break;
    }
    if (cam.centerStageActive) return 'センターフレームを切れないため、計測を始められません。';
    return null;
  }

  _cameraSetupInput(now) {
    const tracking = this.tracking;
    const profile = this._setupProfile;
    const p = this.params;
    const s = tracking.last;
    const fresh = tracking.hasLast && now - s.t <= EyeTrackingService.StaleSec;
    const iris = fresh ? meanIris(s) : NaN;
    let fov = tracking.camera ? tracking.camera.horizontalFovDeg : NaN;
    if (Number.isNaN(fov)) fov = profile.horizontalFovDegFallback;
    const lumFresh = now - this._lumT <= 1.0;
    const m = this._motion.read(now).motion;
    return setupInput({
      faceFound: fresh && s.faceFound,
      eyeAValid: fresh && s.eyeA.valid,
      eyeBValid: fresh && s.eyeB.valid,
      faceCenterX: s ? s.faceCenterX : 0,
      faceCenterY: s ? s.faceCenterY : 0,
      irisWidthPx: iris,
      distanceCm: fresh ? EyeMeasure.estimateDistanceCm(iris, tracking.uprightWidth, fov, p.geometry.irisDiameterMm) : NaN,
      yawDeg: s ? s.yawDeg : 0,
      pitchDeg: s ? s.pitchDeg : 0,
      faceLuminance: lumFresh ? this._faceLum : NaN,
      backgroundLuminance: lumFresh ? this._bgLum : NaN,
      blinkA: s ? s.eyeA.blink : NaN,
      blinkB: s ? s.eyeB.blink : NaN,
      fps: tracking.currentFps(now),
      motionAvailable: this._motion.motionAvailable && (m.hasLinearAccel || m.hasRotation),
      linearAccelG: m.hasLinearAccel ? Math.sqrt(m.linearAccelX * m.linearAccelX + m.linearAccelY * m.linearAccelY + m.linearAccelZ * m.linearAccelZ) : 0,
      rotationDegPerSec: m.hasRotation ? Math.sqrt(m.rotationX * m.rotationX + m.rotationY * m.rotationY + m.rotationZ * m.rotationZ) : 0,
    });
  }

  /** 人工の対象者：顔と目は人工の値、距離・向き・明るさは合格する値にする（開発用）。 */
  _simulatedSetupInput(now) {
    const tracking = this.tracking;
    const profile = this._setupProfile;
    const s = tracking.last;
    const fresh = tracking.hasLast && now - s.t <= EyeTrackingService.StaleSec;
    const expected = this._setup.expectedAngle(profile.distanceNominalCm);
    const yaw = profile.expectedFaceAngleAxis === 'yaw';
    const iris = s ? meanIris(s) : NaN;
    return setupInput({
      faceFound: fresh && s.faceFound,
      eyeAValid: fresh && s.eyeA.valid,
      eyeBValid: fresh && s.eyeB.valid,
      faceCenterX: s ? s.faceCenterX : 0,
      faceCenterY: s ? s.faceCenterY : 0,
      // C# の Math.Max は NaN を返す（NaN のときは距離の項目が合格しない）
      irisWidthPx: Number.isNaN(iris) ? NaN : Math.max(iris, profile.minIrisWidthPx),
      distanceCm: profile.distanceNominalCm,
      yawDeg: yaw ? expected : 0,
      pitchDeg: yaw ? 0 : expected,
      faceLuminance: 0.5,
      backgroundLuminance: 0.5,
      blinkA: s ? s.eyeA.blink : NaN,
      blinkB: s ? s.eyeB.blink : NaN,
      fps: tracking.currentFps(now),
      motionAvailable: false,
    });
  }

  _onTrackedFrame(t, source, width, height, lm) {
    if (this.current === Step.Setup || this.current === Step.Countdown) {
      if (lm && ++this._lumCounter % LuminanceEveryFrames === 0) {
        const lum = this._measureLuminance(source, width, height, lm);
        this._faceLum = lum.face;
        this._bgLum = lum.background;
        this._lumT = HostClock.now;
      }
    }
    if (this.current === Step.Running) {
      this._video?.onFrame(t, source, width, height, lm);
      this._cameraFace?.onFrame(source, width, height, lm);
    }
  }

  /** カメラのコマの顔と背景の明るさ（コマを画素に写してから測る）。 */
  _measureLuminance(source, width, height, lm) {
    try {
      if (!this._lumCanvas) {
        this._lumCanvas = document.createElement('canvas');
        this._lumCtx = this._lumCanvas.getContext('2d', { willReadFrequently: true });
      }
      const c = this._lumCanvas;
      if (c.width !== width || c.height !== height) {
        c.width = width;
        c.height = height;
      }
      this._lumCtx.drawImage(source, 0, 0, width, height);
      const img = FrameImage.fromImageData(this._lumCtx.getImageData(0, 0, width, height));
      return FrameLuminance.measure(img, new UprightTransform(width, height), lm);
    } catch (e) {
      console.warn('[MieSign] 明るさを測れません: ' + message(e));
      return { face: NaN, background: NaN };
    }
  }

  // ---------------- 計測 ----------------

  _startRun() {
    const p = this.params;
    const profile = this.profile;
    const orientation = DeviceContext.currentOrientation();
    let g;
    try {
      g = StimulusArea.compute(p, profile, profile.distanceNominalCm);
    } catch (e) {
      this.showHome('映像を出せません：' + message(e));
      return;
    }
    const problems = StimulusSafety.check(p, g, this.mode);
    if (problems.length > 0) {
      this.showHome('映像を出せません：' + problems.join('、'));
      return;
    }

    const kinds = TrialScheduler.create(p.fixed, new CryptoRandomSource());
    const seq = new StimulusSequence(kinds, p.session.initialGraySec, p.fixed);

    const startUtc = new Date();
    const id = MeasurementStore.newId(startUtc);
    const gate = this.gate;
    const handheld = this.handheld;
    const kind = this.validationActive ? MeasurementKind.Validation
      : gate != null && gate.kind === MeasurementKind.Real && !this.simulated && !this.userPractice && !handheld ? MeasurementKind.Real : MeasurementKind.Practice;
    const tracking = this.tracking;
    const cam = tracking.camera;
    let fov = cam ? cam.horizontalFovDeg : NaN;
    if (Number.isNaN(fov)) fov = profile.horizontalFovDegFallback;
    const settings = this._app.settings;
    const r = new MeasurementRecord();
    Object.assign(r, {
      id,
      subjectId: this.subjectId,
      validationTest: kind === MeasurementKind.Validation ? settings.validationTest ?? '' : '',
      validationCondition: kind === MeasurementKind.Validation ? settings.validationCondition ?? '' : '',
      kind,
      mode: this.mode,
      startUtc,
      startLocalDate: MeasurementFlow.localDate(startUtc),
      seriesKey: this.seriesKey(this.mode),
      analysisPending: true,
      paramsVersion: p.version,
      deviceProfilesVersion: this._app.device.profilesVersion ?? '',
      deviceProfileId: profile.id,
      deviceModel: this._app.device.modelIdentifier ?? '',
      orientation,
      appVersion: AppVersions.App,
      engineVersion: AppVersions.Engine,
      trackerVersion: this.simulated ? AppVersions.SimulatedTracker : AppVersions.Tracker,
      modelVersion: this.simulated ? '' : AppVersions.Model,
      analyzerVersion: AppVersions.Analyzer,
      cameraName: this.simulated ? '人工の対象者（カメラなし）' : (cam?.description ?? ''),
      cameraWidth: tracking.uprightWidth,
      cameraHeight: tracking.uprightHeight,
      cameraFovDeg: fov,
      subjectRightSign: profile.subjectRightSign(orientation),
      trackingVerified: profile.trackingVerified,
      stimulusDistanceCm: profile.distanceNominalCm,
      pixelsPerDegree: g.pixelsPerDeg,
      // 映像を出した範囲の画素数（Web 版は描く範囲の中央の範囲）
      screenWidthPx: g.screenWidthPx,
      screenHeightPx: g.screenHeightPx,
      // ブラウザからは画面の明るさを読めない
      screenBrightness: NaN,
      simulated: this.simulated,
      handheld,
    });
    this._record = r;
    // 手持ちのときは、計測のあいだの端末の揺れを集めて記録に残す
    SafetyInputReader.removeMotionListener(this._onMotionSample);
    this._motionStats = handheld ? new MotionStats() : null;
    if (handheld) SafetyInputReader.addMotionListener(this._onMotionSample);

    let face = this._app.faceSource;
    if (!this.simulated) {
      cam?.lockAutoAdjust(true);
      if (this.mode === StimulusMode.Face) {
        if (!this._cameraFace) this._cameraFace = new CameraFaceSource();
        face = this._cameraFace;
      }
      const writer = EyeVideoWriters.create();
      if (writer) {
        this._video = new EyeVideoRecorder(writer, p.eyeVideo);
        const videoStart = HostClock.now;
        if (!this._video.begin(videoStart)) {
          console.warn('[MieSign] 目元の動画を始められません: ' + writer.error);
          this._video = null;
        } else {
          r.videoStartT = videoStart;
        }
      }
    }

    tracking.previewEnabled = false;
    tracking.beginRecording();
    const player = this._app.player;
    if (this.simulated) {
      tracking.setSimulatedStimulus(this.mode, () => player.current);
      const now = HostClock.now;
      if (this.simulatePause) {
        this._simSubject.closedFromT = now + MeasurementFlow.SimulatedCloseAfterSec;
        this._simSubject.closedUntilT = now + MeasurementFlow.SimulatedCloseAfterSec + MeasurementFlow.SimulatedCloseForSec;
      }
    }
    const thr = p.frameValidity.blinkClosedThreshold;
    const conditions = runConditions({
      eyesOk: () => tracking.eyesOpen(HostClock.now, thr),
      fps: () => tracking.currentFps(HostClock.now),
    });
    this._app.ui.setVisible(false);
    this._app.enterMeasurement();
    this.current = Step.Running;
    player.ended.add(this._onRunEnded);
    // 始まりの合図（取扱説明書「計測の手順」5）。向きは知らせない同じ音
    this._app.cues.playStart();
    player.play(p, g, this.mode, seq, this._app.stimulus, face, orientation, conditions);
  }

  async _runEnded(player) {
    player.ended.delete(this._onRunEnded);
    // 終わりの合図（取扱説明書「計測の手順」7）。中止・打ち切りでも鳴らし、介助者に画面の前へ戻ってもらう
    this._app.cues.playEnd();
    const tracking = this.tracking;
    tracking.endRecording();
    tracking.camera?.lockAutoAdjust(false);
    const r = this._record;
    // 終わりの時刻は、映像の時計で測った長さから決める（途中で端末の時計が合わせ直されても長さが狂わない）
    r.endUtc = new Date(r.startUtc.getTime() + Math.max(0, player.endT - player.startT) * 1000);
    r.pauseCount = player.pauseCount;
    r.totalPauseSec = player.totalPauseSec;
    this._endMotionStats(r);
    const frames = tracking.recorded.slice();
    const timings = player.timings.slice();
    const stimulus = player.frames.slice();

    let video = null;
    const recorder = this._video;
    this._video = null;
    if (recorder) {
      if (player.state === PlayState.Finished) {
        const blob = await recorder.finish();
        if (blob) {
          video = { file: recorder.writer.fileName, blob };
          r.videoFile = recorder.writer.fileName;
        } else {
          console.warn('[MieSign] 目元の動画を書けませんでした: ' + recorder.writer.error);
          r.videoStartT = NaN;
        }
      } else {
        // 中止・測定できずのときは、途中の動画を残さない
        recorder.cancel();
        r.videoStartT = NaN;
      }
    }

    switch (player.state) {
      case PlayState.Stopped:
        r.analysisPending = false;
        r.result = SessionResult.Unmeasurable;
        r.unmeasurableReason = player.stopReason;
        break;
      case PlayState.Aborted:
        r.analysisPending = false;
        r.result = SessionResult.Aborted;
        r.abortReason = player.abortReason;
        break;
      default:
        break;
    }

    let error = null;
    try {
      await this.store.saveMeasurement(r, frames, timings, stimulus, video);
    } catch (e) {
      if (video) {
        // 動画が大きくて保存できないときは、動画を除いて記録だけを残す
        console.warn('[MieSign] 目元の動画ごと保存できないため、記録だけを保存します: ' + message(e));
        r.videoFile = '';
        r.videoStartT = NaN;
        try {
          await this.store.saveMeasurement(r, frames, timings, stimulus);
        } catch (e2) {
          error = '記録を保存できませんでした：' + message(e2);
        }
      } else {
        error = '記録を保存できませんでした：' + message(e);
      }
      if (error) console.error('[MieSign] ' + error);
    }

    if (error == null && r.analysisPending) {
      try {
        const result = SessionAnalyzer.analyze(MeasurementStore.buildInput(r, this.params, frames, timings));
        r.applyAnalysis(result);
        await this.store.saveMeasurement(r);
      } catch (e) {
        error = '解析できませんでした（次に開いたときにやり直します）：' + message(e);
        console.error('[MieSign] ' + error);
      }
    }
    // ブラウザが空き容量の不足で記録を消さないよう頼む（できないブラウザもある）
    if (error == null) AppStorage.requestPersistence();

    this.stopSensing();
    this._app.stimulus.hide();
    await this.showResult(r, error);
  }

  // ---------------- 結果 ----------------

  showResult(r, error = null) {
    this.current = Step.Result;
    return this._app.showRecord(r, error, false);
  }

  /** 計測を数えているシリーズ（本番で、人工の対象者でないとき）。なければ null。 */
  async seriesFor(r) {
    if (r.kind !== MeasurementKind.Real || r.simulated) return null;
    for (const s of SeriesJudge.build(await this.subjectSummaries(r.subjectId), this.params, new Date()))
      for (const m of s.counted)
        if (m.id === r.id) return s;
    return null;
  }

  /** 目元の動画の説明（なければ null）。 */
  async videoNote(r) {
    if (!r.videoFile) return null;
    const path = await this.store.findVideo(r.id);
    if (path) {
      const size = await this.store.fs.size(path);
      return '保存しています（' + (size / (1024.0 * 1024.0)).toFixed(1) + ' MB）';
    }
    if (await this.store.videoDeleted(r.id)) return '削除しました（記録は残っています）';
    if (!EyeVideoWriters.supported) return 'この端末では、まだ保存しません';
    return (Date.now() - r.endUtc.getTime()) / 60000 < 5 ? '書いています' : 'ありません';
  }

  /**
   * 解析が終わっていない記録の解析をやり直す（起動時）。パラメータの版が違う記録は、同じ結果にならないため残す。
   * 戻り値はやり直した数。
   */
  static async reanalyzePending(store, paramsForVersion) {
    let n = 0;
    for (const r of await store.findPendingAnalysis()) {
      try {
        const p = paramsForVersion(r.paramsVersion);
        const result = p ? await store.tryReanalyze(r, p) : null;
        if (!result) {
          console.warn('[MieSign] 解析をやり直せない記録があります（パラメータの版が違うか、ファイルがありません）: ' + r.id);
          continue;
        }
        r.applyAnalysis(result);
        await store.saveMeasurement(r);
        n++;
      } catch (e) {
        console.error('[MieSign] 解析のやり直しに失敗しました: ' + r.id + ' ' + message(e));
      }
    }
    return n;
  }

  /** その端末の時刻での日付（yyyy-MM-dd）。 */
  static localDate(utc) {
    const d = utc;
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /** 手持ちの計測の揺れの集計を止め、記録に書く。 */
  _endMotionStats(r) {
    SafetyInputReader.removeMotionListener(this._onMotionSample);
    const stats = this._motionStats;
    this._motionStats = null;
    if (!stats || !r?.handheld) return;
    const m = stats.summary();
    r.motionSamples = m.samples;
    r.rotationMedianDegPerSec = m.rotationMedianDegPerSec;
    r.rotationLargeDegPerSec = m.rotationLargeDegPerSec;
    r.linearAccelMedianG = m.linearAccelMedianG;
    r.linearAccelLargeG = m.linearAccelLargeG;
    const limit = this.params.handheld?.largeShakeMedianRotationDegPerSec;
    r.largeShake = Number.isFinite(limit) && m.rotationMedianDegPerSec > limit;
  }

  stopSensing() {
    SafetyInputReader.removeMotionListener(this._onMotionSample);
    this._motionStats = null;
    const tracking = this.tracking;
    tracking.frameProcessed.delete(this._onTracked);
    tracking.previewEnabled = false;
    tracking.stopAll();
    this._motion.end();
    this._video?.cancel();
    this._video = null;
    this._simSubject = null;
  }

  /** ページが裏に回ったとき：位置合わせやカウントダウンの途中なら、計測の準備に戻る（計測中は映像の再生が中止を受け持つ）。 */
  onAppHidden() {
    if (this.current === Step.Setup || this.current === Step.Countdown) this.showHome('アプリが裏に回ったため、位置合わせをやめました。');
  }
}

function meanIris(s) {
  let sum = 0, n = 0;
  if (s.eyeA.valid && s.eyeA.irisWidthPx > 0) { sum += s.eyeA.irisWidthPx; n++; }
  if (s.eyeB.valid && s.eyeB.irisWidthPx > 0) { sum += s.eyeB.irisWidthPx; n++; }
  return n > 0 ? sum / n : NaN;
}

/** C# の Guid.NewGuid().ToString("N") と同じ形（32 文字の 16 進。版 4 の乱数）。 */
export function newGuid() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
