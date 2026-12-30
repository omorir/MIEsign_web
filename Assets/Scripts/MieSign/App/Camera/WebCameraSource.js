// 前面カメラの取り込み（元: App/Camera/ICameraSource.cs・CameraSources.cs・WebCamCameraSource.cs）。
// ブラウザの getUserMedia でカメラを使う。コマは正立していて鏡に映さない向き（カメラから見たまま）で届く。
// コマの時刻は、ブラウザが教える撮影の時刻（requestVideoFrameCallback の captureTime）。なければ、ブラウザが新しいコマに気づいた時刻。
// 露出などの固定とセンターフレームの制御はできない。
// パソコンでは仮想カメラ（スマートフォンや配信ソフトの映像）が先に並ぶことがあるので、名前で見分けて実物のカメラを先に選ぶ。

import { WebBridge } from '../Platform/WebBridge.js';

export const CameraState = Object.freeze({
  Stopped: 'Stopped', Starting: 'Starting', PermissionPending: 'PermissionPending', Running: 'Running',
  PermissionDenied: 'PermissionDenied', Failed: 'Failed',
});

/** 仮想カメラの名前に含まれやすい語（小文字）。 */
const VirtualHints = ['virtual', 'ivcam', 'obs', 'vmc', 'vcam', 'droidcam', 'snap camera', 'manycam'];

/** 取り込みに使う video 要素を、見えない小さな入れ物に入れてページに置く。 */
function attachHidden(video) {
  if (video.isConnected) return;
  let holder = document.getElementById('camera-holder');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'camera-holder';
    holder.setAttribute('aria-hidden', 'true');
    holder.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0.01;pointer-events:none;z-index:-1;';
    document.body.appendChild(holder);
  }
  video.style.cssText = 'width:2px;height:2px;';
  holder.appendChild(video);
}

export class WebCameraSource {
  /** 端末プロファイルに合わせて作る。 */
  static create(profile) {
    return new WebCameraSource(profile?.cameraWidth ?? 1280, profile?.cameraHeight ?? 720, profile?.cameraFps ?? 30);
  }

  constructor(width, height, fps) {
    this._width = width;
    this._height = height;
    this._fps = fps;
    this.state = CameraState.Stopped;
    /** 止まった理由（日本語）。なければ null。 */
    this.error = null;
    this._stream = null;
    this._deviceId = null;
    this._label = '';
    this._devices = [];
    this._generation = 0;
    this._onFrame = null;
    this._vfcHandle = 0;
    this._rafHandle = 0;
    this._lastMediaTime = -1;
    this._timestampSource = 'ブラウザが新しいコマに気づいた時刻';
    /** 取り込みに使う video 要素（画面には出さない。確認の画面などはここから描く）。 */
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('muted', '');
    this.video.disablePictureInPicture = true;
  }

  get description() {
    const v = this.video;
    if (!this._stream || !(v.videoWidth > 0)) return 'Webカメラ（ブラウザ）';
    return (this._label || 'カメラ') + '（' + v.videoWidth + '×' + v.videoHeight + '、頼んだコマ数 毎秒' + this._fps + '）';
  }

  get nominalFps() { return this._fps; }
  get deviceDroppedFrames() { return 0; }
  get timestampSource() { return this._timestampSource; }
  get canLockAutoAdjust() { return false; }
  get autoAdjustLocked() { return false; }
  get centerStageActive() { return false; }
  /** カメラの画角。ブラウザからは読めないため NaN（端末プロファイルの値 horizontalFovDegFallback を使う）。 */
  get horizontalFovDeg() { return NaN; }
  /** カメラの映像の流れ（確認の画面に別の video 要素で出すため）。止まっていれば null。 */
  get stream() { return this._stream; }
  get width() { return this.video.videoWidth; }
  get height() { return this.video.videoHeight; }
  get canSwitchDevice() { return this._devices.length > 1; }

  /** 新しいコマが届いたら onFrame(t（秒）) を呼ぶ。 */
  set onFrame(fn) { this._onFrame = fn; }

  async start() {
    if (this._stream) return;
    const gen = ++this._generation;
    this.error = null;
    if (!WebBridge.isSecureContext() || !navigator.mediaDevices?.getUserMedia) {
      this.state = CameraState.Failed;
      this.error = !WebBridge.isSecureContext()
        ? 'カメラを使えません。このページは https ではないため、ブラウザがカメラを使わせません。https の URL で開いてください。'
        : 'カメラが見つかりません。';
      return;
    }
    this.state = CameraState.PermissionPending;
    const video = {
      width: { ideal: this._width },
      height: { ideal: this._height },
      frameRate: { ideal: this._fps },
      resizeMode: 'none',
    };
    if (this._deviceId) video.deviceId = { exact: this._deviceId };
    else video.facingMode = 'user';
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      if (gen !== this._generation) return;
      const name = e?.name || '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.state = CameraState.PermissionDenied;
        this.error = 'カメラの使用が許可されていません。ブラウザのアドレスバーの左のマークからカメラを許可して、ページを開き直してください。';
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        this.state = CameraState.Failed;
        this.error = 'カメラが見つかりません。';
      } else {
        this.state = CameraState.Failed;
        this.error = 'カメラを開けません：' + (e?.message || name || '理由は分かりません');
      }
      return;
    }
    if (gen !== this._generation) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    // 仮想カメラらしいものが選ばれたら、実物のカメラに替える（はじめの 1 回だけ。許可のあとでないと名前が読めない）
    const track = stream.getVideoTracks()[0];
    await this._refreshDevices();
    if (gen !== this._generation) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    if (!this._deviceId && track && WebCameraSource.looksVirtual(track.label)) {
      const index = WebCameraSource.pickDevice(this._devices);
      const better = this._devices[index];
      if (better && better.deviceId && better.deviceId !== track.getSettings?.().deviceId) {
        stream.getTracks().forEach(t => t.stop());
        this._deviceId = better.deviceId;
        this.state = CameraState.Stopped;
        return this.start();
      }
    }
    this._stream = stream;
    this._deviceId = track?.getSettings?.().deviceId || this._deviceId;
    this._label = track?.label || 'カメラ';
    track?.addEventListener('ended', () => {
      if (this._stream !== stream) return;
      this.state = CameraState.Failed;
      this.error = 'カメラが止まりました（ほかのアプリがカメラを使い始めたか、カメラが外されました）。';
    });
    this.state = CameraState.Starting;
    // ページの中に置いておく（ページにない video 要素は、ブラウザによってはコマを更新しない）。見えないように小さくする
    attachHidden(this.video);
    this.video.srcObject = stream;
    try {
      await this.video.play();
    } catch (e) {
      if (gen !== this._generation) return;
      this.state = CameraState.Failed;
      this.error = 'カメラの映像を再生できません：' + (e?.message || e?.name || '');
      return;
    }
    if (gen !== this._generation) return;
    this._watch(gen);
  }

  stop() {
    this._generation++;
    if (this._vfcHandle && this.video.cancelVideoFrameCallback) this.video.cancelVideoFrameCallback(this._vfcHandle);
    if (this._rafHandle) cancelAnimationFrame(this._rafHandle);
    this._vfcHandle = 0;
    this._rafHandle = 0;
    if (this._stream) this._stream.getTracks().forEach(t => t.stop());
    this._stream = null;
    this.video.pause();
    this.video.srcObject = null;
    this.video.remove();
    this._lastMediaTime = -1;
    this.state = CameraState.Stopped;
  }

  dispose() { this.stop(); }

  /** 次のカメラに切り替える。 */
  async switchDevice() {
    await this._refreshDevices();
    if (this._devices.length < 2) return;
    let index = this._devices.findIndex(d => d.deviceId === this._deviceId);
    index = ((index < 0 ? 0 : index) + 1) % this._devices.length;
    this.stop();
    this._deviceId = this._devices[index].deviceId;
    await this.start();
  }

  lockAutoAdjust() {}
  refreshOrientation() {}

  async _refreshDevices() {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      this._devices = list.filter(d => d.kind === 'videoinput');
    } catch {
      this._devices = [];
    }
  }

  _watch(gen) {
    const v = this.video;
    if (typeof v.requestVideoFrameCallback === 'function') {
      const cb = (now, meta) => {
        if (gen !== this._generation) return;
        this._vfcHandle = v.requestVideoFrameCallback(cb);
        let t = now;
        if (typeof meta?.captureTime === 'number' && meta.captureTime > 0 && Math.abs(meta.captureTime - now) < 1000) {
          t = meta.captureTime;
          this._timestampSource = 'カメラが撮った時刻（ブラウザの captureTime）';
        } else {
          this._timestampSource = 'ブラウザが新しいコマに気づいた時刻（撮影の時刻ではない）';
        }
        this._frame(t / 1000);
      };
      this._vfcHandle = v.requestVideoFrameCallback(cb);
    } else {
      this._timestampSource = 'ブラウザが新しいコマに気づいた時刻（撮影の時刻ではない）';
      const loop = now => {
        if (gen !== this._generation) return;
        this._rafHandle = requestAnimationFrame(loop);
        if (v.readyState < 2 || v.currentTime === this._lastMediaTime) return;
        this._lastMediaTime = v.currentTime;
        this._frame(now / 1000);
      };
      this._rafHandle = requestAnimationFrame(loop);
    }
  }

  _frame(t) {
    const v = this.video;
    if (!(v.videoWidth >= 32) || !(v.videoHeight >= 32)) return;
    if (this.state !== CameraState.Failed) this.state = CameraState.Running;
    if (this._onFrame) this._onFrame(t);
  }

  /** 前面のカメラのうち、仮想カメラらしくないものを先に選ぶ（ブラウザは前面かどうかを教えないので、名前だけで見る）。 */
  static pickDevice(devices) {
    for (let i = 0; i < devices.length; i++) if (!WebCameraSource.looksVirtual(devices[i].label)) return i;
    return 0;
  }

  static looksVirtual(name) {
    const n = (name ?? '').toLowerCase();
    return VirtualHints.some(h => n.includes(h));
  }
}
