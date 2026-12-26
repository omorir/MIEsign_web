// 「自分の顔」の映像のもと（元: App/Stimulus/FaceImageSource.cs）。計測では内カメラの映像（CameraFaceSource）を使う。

import { EyeCropSmoother } from '../../Core/Tracking/FrameLuminance.js';
import { RoiMath } from '../../Core/Tracking/FaceRoi.js';
import { drawRoi } from './RoiDraw.js';

/**
 * カメラを使わない開発用の顔の代わりの図形。実在の人の顔は使わない（エビデンスの録画にも使える）。
 * 鮮やかな赤は使わない（S-04）。
 */
export class PlaceholderFaceSource {
  constructor() { this._canvas = null; }

  get texture() { return this._canvas || (this._canvas = PlaceholderFaceSource.build(256, 333)); }
  get mirrored() { return true; }
  get description() { return '顔の代わりの図形（開発用）'; }
  start() {}
  stop() {}

  static build(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const skin = [0.90, 0.78, 0.66], hair = [0.30, 0.22, 0.16], white = [0.97, 0.97, 0.95];
    const iris = [0.25, 0.18, 0.12], mouth = [0.55, 0.36, 0.30];
    const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h; // 0 = 下、1 = 上（Unity のテクスチャと同じ向きで計算し、書くときに上下を入れ替える）
      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        let c = scale(skin, 1.0 - 0.18 * ((u - 0.5) * (u - 0.5) + (v - 0.5) * (v - 0.5)) * 4);
        if (v > 0.80 - 0.10 * Math.cos((u - 0.5) * Math.PI)) c = hair;
        for (const ex of [0.34, 0.66]) {
          const dx = (u - ex) / 0.11, dy = (v - 0.55) / 0.055;
          if (dx * dx + dy * dy < 1) c = white;
          const ix = (u - ex) / 0.045, iy = (v - 0.55) / 0.045 * (h / w);
          if (ix * ix + iy * iy < 1) c = iris;
          const bx = (u - ex) / 0.12, by = (v - 0.645) / 0.018;
          if (bx * bx + by * by < 1) c = hair;
        }
        const nx = (u - 0.5) / 0.035, ny = (v - 0.43) / 0.07;
        if (nx * nx + ny * ny < 1) c = scale(c, 0.92);
        const mx = (u - 0.5) / 0.16, my = (v - (0.30 + 0.06 * mx * mx)) / 0.022;
        if (Math.abs(mx) < 1 && Math.abs(my) < 1) c = mouth;
        const p = ((h - 1 - y) * w + x) * 4;
        img.data[p] = Math.round(Math.min(1, c[0]) * 255);
        img.data[p + 1] = Math.round(Math.min(1, c[1]) * 255);
        img.data[p + 2] = Math.round(Math.min(1, c[2]) * 255);
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }
}

/**
 * 内カメラの映像から顔のまわりを切り出し、鏡のように左右を反転して見せる「自分の顔」（設計書の「自分の顔」）。
 * 顔の範囲は特徴点から求め、時間でならして揺れを抑える。顔が見つからないコマでは前の絵のままにする。
 * 画面に出すだけで、保存はしない。
 */
export class CameraFaceSource {
  static Width = 192;
  /** 楕円の縦横比 1.3 に合わせる。 */
  static Height = 250;
  /** 特徴点の範囲に対する切り出しの大きさ（髪や輪郭まで入れる）。 */
  static RoiScale = 1.25;

  constructor() {
    this._smoother = new EyeCropSmoother(0.2);
    this._canvas = null;
    this._ctx = null;
    this._running = false;
  }

  get texture() { return this._canvas; }
  get mirrored() { return true; }
  get description() { return '内カメラの映像（鏡のように左右を反転、保存しない）'; }

  start() {
    this._running = true;
    this._smoother.reset();
    if (!this._canvas) {
      this._canvas = document.createElement('canvas');
      this._canvas.width = CameraFaceSource.Width;
      this._canvas.height = CameraFaceSource.Height;
      this._ctx = this._canvas.getContext('2d');
      this._ctx.fillStyle = 'rgb(128,128,128)';
      this._ctx.fillRect(0, 0, CameraFaceSource.Width, CameraFaceSource.Height);
    }
  }

  stop() { this._running = false; }

  /** 追跡にかけたコマを渡す。lm は顔が見つかったときだけ（なければ null）。 */
  onFrame(source, width, height, lm) {
    if (!this._running || !this._canvas || !lm) return;
    const r = RoiMath.fromLandmarks(lm, width, height, CameraFaceSource.RoiScale);
    // 正方形の範囲を、縦長（横 1 : 縦 1.3）にする
    r.height = r.width * width / height * CameraFaceSource.Height / CameraFaceSource.Width;
    const roi = this._smoother.update(r);
    drawRoi(this._ctx, source, width, height, roi, CameraFaceSource.Width, CameraFaceSource.Height);
  }

  dispose() {
    this._canvas = null;
    this._ctx = null;
  }
}
