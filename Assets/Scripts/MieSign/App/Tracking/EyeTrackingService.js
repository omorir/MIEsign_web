// カメラのコマを受け取り、目の追跡にかけて、1コマごとの記録（FrameSample）をためる（元: App/Tracking/EyeTrackingService.cs、
// Core/Tracking/FaceTracker.cs、App/Tracking/InferenceFaceModels.cs）。
// Web 版の目の追跡は MediaPipe Tasks Vision の Face Landmarker（同梱。外部には何も送らない）。
// 開発用に、カメラの代わりに人工の目の動き（決まった動き、または映像に合わせて動く人工の対象者）を流すこともできる。
// 映像は保存しない（記録するのは目の位置などの数値だけ。目元の動画は計測の流れが別に書く）。

import { FaceLandmarker } from '../../../../Plugins/MediaPipe/tasks-vision-1.4.0/vision_bundle.mjs';
import { FaceLandmarks, FaceMesh } from '../../Core/Tracking/FaceMesh.js';
import { EyeMeasure } from '../../Core/Tracking/EyeMeasure.js';
import { FaceModelInfo, TrackerInfo } from '../../Core/Tracking/FaceModelInfo.js';
import { FrameRateMeter } from '../../Core/Tracking/TrackingStats.js';
import { SyntheticEyeMotion } from '../../Core/Tracking/SyntheticEyeMotion.js';
import { StimulusPhase, stimulusFrame } from '../../Core/Models/Samples.js';
import { WebCameraSource } from '../Camera/WebCameraSource.js';
import { HostClock } from '../Platform/WebBridge.js';

export const SourceKind = Object.freeze({ None: 'None', Camera: 'Camera', Synthetic: 'Synthetic', Simulated: 'Simulated' });

/** ページの場所からの相対の URL。 */
function assetUrl(path) { return new URL(path, document.baseURI).href; }

/** MediaPipe の Face Landmarker（作るのに数秒かかるので、アプリの中で 1 つだけ作って使い回す）。 */
let landmarkerPromise = null;
let landmarkerBackend = '';

async function createLandmarker(p) {
  const wasm = assetUrl(TrackerInfo.LibraryPath + '/wasm');
  // SIMD のない WASM は同梱していないので、ファイルの場所を直接渡す（FilesetResolver は使わない）
  const fileset = { wasmLoaderPath: wasm + '/vision_wasm_internal.js', wasmBinaryPath: wasm + '/vision_wasm_internal.wasm' };
  const tp = p?.tracking;
  const options = delegate => ({
    baseOptions: { modelAssetPath: assetUrl(FaceModelInfo.BundlePath), delegate },
    runningMode: 'VIDEO',
    // 顔を 2 つまで探す（1 つにすると MediaPipe が特徴点をなめらかにする。決定ログ「なめらか化はしない」）。使うのはいちばん大きな顔
    numFaces: 2,
    minFaceDetectionConfidence: tp?.faceDetectionMinScore ?? 0.5,
    minFacePresenceConfidence: tp?.facePresenceMinScore ?? 0.5,
    minTrackingConfidence: tp?.facePresenceMinScore ?? 0.5,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: false,
  });
  try {
    const lm = await FaceLandmarker.createFromOptions(fileset, options('GPU'));
    landmarkerBackend = 'GPU（WebGL）';
    return lm;
  } catch (e) {
    console.warn('[MieSign] GPU で目の追跡を始められないため、CPU で行います: ' + (e?.message || e));
    const lm = await FaceLandmarker.createFromOptions(fileset, options('CPU'));
    landmarkerBackend = 'CPU（WebAssembly）';
    return lm;
  }
}

/** 目の追跡の部品（MediaPipe の結果を、Unity 版と同じ座標と値の記録にする）。 */
export class FaceTracker {
  constructor(landmarker) {
    this._landmarker = landmarker;
    this.landmarks = new FaceLandmarks();
    this.lastFound = false;
    this.landmarkRuns = 0;
    this.blendshapesAvailable = true;
    this._lastTs = -1;
  }

  get backend() { return landmarkerBackend; }

  reset() { this.lastFound = false; }

  /** 1 コマを追跡にかける。source は video 要素などの画像、width・height はその画素数。 */
  process(t, source, width, height) {
    this.lastFound = false;
    // VIDEO の時刻はミリ秒で、前より大きくなければならない
    const ts = Math.max(this._lastTs + 1, Math.round(t * 1000));
    this._lastTs = ts;
    this.landmarkRuns++;
    const r = this._landmarker.detectForVideo(source, ts);
    const faces = r?.faceLandmarks ?? [];
    let best = -1, bestArea = 0;
    for (let i = 0; i < faces.length; i++) {
      const pts = faces[i];
      if (!pts || pts.length < FaceLandmarks.Count) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const q of pts) {
        if (q.x < minX) minX = q.x;
        if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.y > maxY) maxY = q.y;
      }
      const area = (maxX - minX) * width * (maxY - minY) * height;
      if (area > bestArea) { bestArea = area; best = i; }
    }
    if (best < 0) return EyeMeasure.noFace(t);
    FaceLandmarks.fromNormalized(faces[best], width, height, this.landmarks);
    const bs = FaceMesh.blendshapeArray(r.faceBlendshapes?.[best]);
    this.blendshapesAvailable = bs != null;
    this.lastFound = true;
    return EyeMeasure.toSample(t, this.landmarks, bs, width, height);
  }
}

export class EyeTrackingService {
  /** この長さ（秒）より新しいコマが届かなければ、コマ数を 0 とみなす。 */
  static StaleSec = 0.5;
  /** 直近の記録を残す長さ（秒）。 */
  static RecentSec = 30.0;

  constructor() {
    this.kind = SourceKind.None;
    this.camera = null;
    this.tracker = null;
    /** 目の追跡の部品を読み込んでいるところか。 */
    this.trackerLoading = false;
    /** 動かせなかった理由（日本語）。なければ null。 */
    this.error = null;
    this._recent = [];
    this._recentStart = 0;
    this.recorded = [];
    this.recording = false;
    this.rate = null;
    this.lastProcessMs = 0;
    this.averageProcessMs = 0;
    this.hasLast = false;
    this.last = null;
    this.uprightWidth = 0;
    this.uprightHeight = 0;
    this.previewEnabled = false;
    /** 追跡にかけたコマを受け取る（目元の動画・自分の顔の映像・明るさに使う）。カメラのときだけ呼ぶ。 */
    this.frameProcessed = new Set();
    this._synthetic = null;
    this._simulated = null;
    this._simulatedStimulus = null;
    this._simulatedMode = null;
    this._syntheticStart = 0;
    this._syntheticLast = 0;
    this._generation = 0;
    this._params = null;
  }

  get models() { return { backend: landmarkerBackend }; }

  /** 目の追跡の部品を先に読み込んでおく（位置合わせを始めたときに待たないように）。 */
  static preload(p) {
    if (!landmarkerPromise) landmarkerPromise = createLandmarker(p).catch(e => {
      landmarkerPromise = null;
      throw e;
    });
    return landmarkerPromise;
  }

  startCamera(profile, p) {
    this.stopAll();
    this.error = null;
    const gen = ++this._generation;
    this._params = p;
    this.camera = WebCameraSource.create(profile);
    this.rate = new FrameRateMeter(this.camera.nominalFps);
    this.kind = SourceKind.Camera;
    this.trackerLoading = true;
    EyeTrackingService.preload(p).then(lm => {
      if (gen !== this._generation) return;
      this.trackerLoading = false;
      this.tracker = new FaceTracker(lm);
    }, e => {
      if (gen !== this._generation) return;
      this.trackerLoading = false;
      this.error = '目の追跡を始められません：' + (e?.message || e);
      this.stopAll();
    });
    this.camera.onFrame = t => this._onCameraFrame(gen, t);
    this.camera.start();
  }

  startSynthetic() {
    this.stopAll();
    this.error = null;
    this._synthetic = new SyntheticEyeMotion();
    this._syntheticStart = HostClock.now;
    this._syntheticLast = this._syntheticStart;
    this.rate = new FrameRateMeter(60);
    this.kind = SourceKind.Synthetic;
  }

  /**
   * 開発用：映像に合わせて目が動く人工の対象者を流す（カメラは使わない）。
   * stimulus は、いま出している映像を返す（映像を出していなければ灰色の画面）。
   */
  startSimulated(subject, mode, stimulus) {
    this.stopAll();
    this.error = null;
    if (!subject) throw new TypeError('subject がありません');
    this._simulated = subject;
    this._simulatedMode = mode;
    this._simulatedStimulus = stimulus;
    this._syntheticStart = HostClock.now;
    this._syntheticLast = this._syntheticStart;
    this.rate = new FrameRateMeter(60);
    this.uprightWidth = 1280;
    this.uprightHeight = 720;
    this.kind = SourceKind.Simulated;
  }

  /** 人工の対象者の目に合わせて出す映像を変える（位置合わせのあと、計測の映像が決まったとき）。 */
  setSimulatedStimulus(mode, stimulus) {
    this._simulatedMode = mode;
    this._simulatedStimulus = stimulus;
  }

  /** いまのコマ数（毎秒）。StaleSec より長くコマが届いていなければ 0。 */
  currentFps(now) {
    if (!this.rate || !this.hasLast) return 0;
    if (now - this.last.t > EyeTrackingService.StaleSec) return 0;
    return this.rate.fps;
  }

  /** 顔が見つかり、片目以上が開いているか（一時停止の判断に使う）。古いコマしかなければ false。 */
  eyesOpen(now, blinkClosedThreshold) {
    if (!this.hasLast || now - this.last.t > EyeTrackingService.StaleSec) return false;
    const s = this.last;
    if (!s.faceFound) return false;
    const a = s.eyeA.valid && !(s.eyeA.blink >= blinkClosedThreshold);
    const b = s.eyeB.valid && !(s.eyeB.blink >= blinkClosedThreshold);
    return a || b;
  }

  /** 止める。止めた理由（error）は消さない（次に始めるときに消す）。 */
  stopAll() {
    this._generation++;
    if (this.camera) this.camera.dispose();
    this.camera = null;
    this.tracker = null;
    this.trackerLoading = false;
    this._synthetic = null;
    this._simulated = null;
    this._simulatedStimulus = null;
    this.kind = SourceKind.None;
    this.recording = false;
    this.hasLast = false;
    this._recent = [];
    this._recentStart = 0;
  }

  /** 次のカメラに切り替える（パソコンで複数のカメラがあるとき）。 */
  async switchCamera() {
    if (!this.camera || !this.camera.canSwitchDevice) return;
    await this.camera.switchDevice();
    this.tracker?.reset();
    this.rate?.reset();
    this.hasLast = false;
    this._recent = [];
    this._recentStart = 0;
  }

  beginRecording() {
    this.recorded = [];
    this.recording = true;
  }

  endRecording() { this.recording = false; }

  /** 毎フレーム呼ぶ（人工の目の動きを流す）。カメラのコマは届いたときに処理する。 */
  update() {
    if (this.kind === SourceKind.Synthetic && this._synthetic) this._pollSynthetic();
    else if (this.kind === SourceKind.Simulated && this._simulated) this._pollSimulated();
  }

  _onCameraFrame(gen, t) {
    if (gen !== this._generation || !this.tracker || !this.camera) return;
    const cam = this.camera;
    const w = cam.width, h = cam.height;
    const started = performance.now();
    let s;
    try {
      s = this.tracker.process(t, cam.video, w, h);
    } catch (e) {
      this.error = '目の追跡でエラーが起きました：' + (e?.message || e);
      console.error(e);
      this.stopAll();
      return;
    }
    this.lastProcessMs = performance.now() - started;
    this.averageProcessMs = this.averageProcessMs <= 0 ? this.lastProcessMs : this.averageProcessMs * 0.95 + this.lastProcessMs * 0.05;
    this.uprightWidth = w;
    this.uprightHeight = h;
    this._add(s);
    const lm = this.tracker.lastFound ? this.tracker.landmarks : null;
    for (const fn of this.frameProcessed) {
      try {
        fn(t, cam.video, w, h, lm);
      } catch (e) {
        console.error(e);
      }
    }
  }

  _pollSynthetic() {
    // 毎秒 60 コマで、前の時刻から今までの分をまとめて作る
    const now = HostClock.now;
    let n = 0;
    while (this._syntheticLast + 1.0 / 60 <= now && n < 30) {
      this._syntheticLast += 1.0 / 60;
      this._add(this._synthetic.sample(this._syntheticLast - this._syntheticStart));
      n++;
    }
    if (n === 30) this._syntheticLast = now;
  }

  _pollSimulated() {
    const now = HostClock.now;
    let n = 0;
    while (this._syntheticLast + 1.0 / 60 <= now && n < 30) {
      this._syntheticLast += 1.0 / 60;
      const st = this._simulatedStimulus ? this._simulatedStimulus() : stimulusFrame({ trialIndex: -1, phase: StimulusPhase.InitialGray });
      this._add(this._simulated.sample(this._syntheticLast, st.phase, this._simulatedMode, st.positionDeg, st.contrast));
      n++;
    }
    if (n === 30) this._syntheticLast = now;
  }

  _add(s) {
    this.rate.add(s.t);
    this.last = s;
    this.hasLast = true;
    this._recent.push(s);
    if (this.recording) this.recorded.push(s);
    // 古いものをまとめて捨てる（毎コマ先頭から消さない）
    while (this._recentStart < this._recent.length && s.t - this._recent[this._recentStart].t > EyeTrackingService.RecentSec) this._recentStart++;
    if (this._recentStart > 600) {
      this._recent.splice(0, this._recentStart);
      this._recentStart = 0;
    }
  }

  /** 直近 seconds 秒の記録を新しく作った配列で返す。 */
  window(seconds) {
    const list = [];
    if (this._recent.length === 0) return list;
    const end = this._recent[this._recent.length - 1].t;
    for (let i = this._recentStart; i < this._recent.length; i++)
      if (end - this._recent[i].t <= seconds) list.push(this._recent[i]);
    return list;
  }

  /** アプリが裏に回ったとき（カメラを止める）。 */
  onAppHidden() {
    if (this.kind !== SourceKind.None) {
      this.error = 'アプリが裏に回ったため、カメラを止めました。';
      this.stopAll();
    }
  }
}
