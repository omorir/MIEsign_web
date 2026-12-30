// 目元の動画（元: App/Video/EyeVideo.cs）。
// カメラのコマから目元だけを切り出して、目元の動画に書く（params の eyeVideo：480×160、毎秒60コマ、1.5 Mbps）。
// 範囲は両目の目尻を結ぶ線にそろえ、時間でならして揺れを抑える。顔が見つからないコマは前の範囲のまま書く。
// 動画は見返すためだけのもので、解析には使わない。顔全体は保存しない（プライバシー）。
// Unity 版は iOS のネイティブの書き出し（MP4）だった。Web 版はブラウザの MediaRecorder で書く（MP4 を書けるブラウザは MP4、ほかは WebM）。

import { EyeCrop, EyeCropSmoother } from '../../Core/Tracking/FrameLuminance.js';
import { drawRoi } from '../Stimulus/RoiDraw.js';

export const EyeVideoState = Object.freeze({ Idle: 0, Writing: 1, Finishing: 2, Finished: 3, Failed: -1 });

/** 書ける動画の形式（MP4 を先に選ぶ）。書けなければ null。 */
function pickMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null;
  const candidates = [
    'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4',
    'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
  ];
  for (const t of candidates) if (MediaRecorder.isTypeSupported(t)) return t;
  return null;
}

/** 目元の動画をブラウザの MediaRecorder で書くもの。 */
export class WebEyeVideoWriter {
  /** 書き終えるのを待つ長さ（ミリ秒）。 */
  static FinishTimeoutMs = 8000;

  constructor() {
    this.state = EyeVideoState.Idle;
    this.frames = 0;
    this.error = null;
    this.mimeType = pickMimeType();
    this._recorder = null;
    this._chunks = [];
    this._canvas = null;
    this._ctx = null;
    this._stream = null;
    this._done = null;
    this.blob = null;
  }

  /** 保存するファイルの名前（eyes.mp4 か eyes.webm）。 */
  get fileName() { return this.mimeType && this.mimeType.startsWith('video/mp4') ? 'eyes.mp4' : 'eyes.webm'; }

  get canvas() { return this._canvas; }
  get context() { return this._ctx; }

  begin(width, height, fps, bitrate) {
    if (!this.mimeType) {
      this.state = EyeVideoState.Failed;
      this.error = 'このブラウザでは動画を書けません。';
      return false;
    }
    try {
      this._canvas = document.createElement('canvas');
      this._canvas.width = width;
      this._canvas.height = height;
      this._ctx = this._canvas.getContext('2d', { alpha: false });
      this._ctx.fillStyle = '#000';
      this._ctx.fillRect(0, 0, width, height);
      this._stream = this._canvas.captureStream(fps);
      this._chunks = [];
      this._recorder = new MediaRecorder(this._stream, { mimeType: this.mimeType, videoBitsPerSecond: bitrate });
      this._recorder.ondataavailable = e => { if (e.data && e.data.size > 0) this._chunks.push(e.data); };
      this._done = new Promise(resolve => {
        this._recorder.onstop = () => resolve();
        this._recorder.onerror = e => {
          this.error = '動画を書けませんでした：' + (e?.error?.message || e?.error?.name || '');
          this.state = EyeVideoState.Failed;
          resolve();
        };
      });
      this._recorder.start(1000);
      this.state = EyeVideoState.Writing;
      this.frames = 0;
      return true;
    } catch (e) {
      this.state = EyeVideoState.Failed;
      this.error = '動画を書き始められません：' + (e?.message || e);
      return false;
    }
  }

  /** canvas に描いたコマを 1 つ数える（canvas の中身が変わると、ブラウザが動画のコマにする）。 */
  appended() {
    if (this.state !== EyeVideoState.Writing) return false;
    this.frames++;
    return true;
  }

  /** 書き終える。書けた動画（Blob）を返す。書けなければ null。 */
  async finish() {
    if (this.state !== EyeVideoState.Writing) return null;
    this.state = EyeVideoState.Finishing;
    try {
      if (this._recorder.state !== 'inactive') this._recorder.stop();
      // 終わりの知らせが来ないときに止まったままにならないよう、待つのは決まった時間まで
      let timer = 0;
      const timedOut = await Promise.race([
        this._done.then(() => false),
        new Promise(resolve => { timer = setTimeout(() => resolve(true), WebEyeVideoWriter.FinishTimeoutMs); }),
      ]);
      clearTimeout(timer);
      if (timedOut) {
        this.error = '動画を書き終えられません（時間切れ）。';
        this.state = EyeVideoState.Failed;
      }
    } catch (e) {
      this.error = '動画を書き終えられません：' + (e?.message || e);
      this.state = EyeVideoState.Failed;
    }
    this._stream?.getTracks().forEach(t => t.stop());
    if (this.state === EyeVideoState.Failed) return null;
    const type = this.mimeType.split(';')[0];
    this.blob = this._chunks.length > 0 ? new Blob(this._chunks, { type }) : null;
    this._chunks = [];
    this.state = this.blob && this.frames > 0 ? EyeVideoState.Finished : EyeVideoState.Failed;
    if (this.state === EyeVideoState.Failed && !this.error) this.error = '動画に書いたコマがありません。';
    return this.state === EyeVideoState.Finished ? this.blob : null;
  }

  cancel() {
    try {
      if (this._recorder && this._recorder.state !== 'inactive') this._recorder.stop();
    } catch {
      // 止められなくても捨てるだけ
    }
    this._stream?.getTracks().forEach(t => t.stop());
    this._chunks = [];
    this.blob = null;
    this.state = EyeVideoState.Idle;
  }
}

export const EyeVideoWriters = {
  /** このブラウザで目元の動画を書けるか。 */
  get supported() { return pickMimeType() != null && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype; },

  /** 書けるなら書くもの、書けなければ null。 */
  create() { return EyeVideoWriters.supported ? new WebEyeVideoWriter() : null; },
};

export class EyeVideoRecorder {
  constructor(writer, vp) {
    if (!writer) throw new TypeError('writer がありません');
    if (!vp) throw new TypeError('vp がありません');
    this._writer = writer;
    this._vp = vp;
    this._smoother = new EyeCropSmoother();
    this._startT = 0;
    this._lastT = -Infinity;
    this.active = false;
  }

  get writer() { return this._writer; }

  begin(startT) {
    this._smoother.reset();
    this._startT = startT;
    this._lastT = -Infinity;
    this.active = this._writer.begin(this._vp.outputWidth, this._vp.outputHeight, this._vp.fps, this._vp.bitrate);
    return this.active;
  }

  /** 追跡にかけたコマを渡す。lm は顔が見つかったときだけ（なければ null）。 */
  onFrame(t, source, width, height, lm) {
    if (!this.active || t < this._startT) return;
    if (t - this._lastT < 0.5 / this._vp.fps) return;   // 頼んだコマ数より速く来たら間引く
    if (lm) {
      const roi = EyeCrop.tryRoi(lm, width, height, this._vp.cropWidthPerOuterEyeCornerDistance, this._vp.outputWidth, this._vp.outputHeight);
      if (roi) this._smoother.update(roi);
    }
    if (!this._smoother.hasRoi) return;
    drawRoi(this._writer.context, source, width, height, this._smoother.current, this._vp.outputWidth, this._vp.outputHeight);
    if (this._writer.appended()) this._lastT = t;
  }

  async finish() {
    if (!this.active) return null;
    this.active = false;
    return this._writer.finish();
  }

  cancel() {
    this.active = false;
    this._writer.cancel();
  }
}
