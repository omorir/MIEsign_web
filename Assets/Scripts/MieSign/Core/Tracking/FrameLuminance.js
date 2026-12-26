// 位置合わせの「明るさ」に使う顔と背景の明るさと、目元の動画の範囲（元: Core/Tracking/FrameLuminance.cs）。

import { FaceLandmarks, FaceMesh } from './FaceMesh.js';
import { PixelLayout } from './FrameImage.js';
import { roi, RoiMath } from './FaceRoi.js';

/**
 * 位置合わせの「明るさ」に使う、顔と背景の明るさ（設計書「位置合わせの合格条件」）。
 * 明るさは sRGB の値に Rec.709 の重みをかけた輝度（0〜1、ガンマを外さない値）。
 * 顔は特徴点の外接長方形の中央 60%（髪や背景が混ざりにくい）、背景は外接長方形を縦横 1.6 倍に広げた外側。
 * 正立画像の上に step ピクセルおきの格子で点を取り、数を抑える。
 */
export const FrameLuminance = {
  FaceInnerRatio: 0.6,
  BackgroundOuterRatio: 1.6,

  /** @returns {{face:number, background:number}} */
  measure(img, tf, lm, step = 8) {
    const out = { face: NaN, background: NaN };
    if (!img || !lm || img.width !== tf.sourceWidth || img.height !== tf.sourceHeight) return out;
    if (step < 1) step = 1;

    let minX = Number.MAX_VALUE, minY = Number.MAX_VALUE, maxX = -Number.MAX_VALUE, maxY = -Number.MAX_VALUE;
    for (let k = 0; k < FaceLandmarks.Count; k++) {
      const x = lm.x[k], y = lm.y[k];
      if (Number.isNaN(x) || Number.isNaN(y)) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (!(maxX > minX) || !(maxY > minY)) return out;
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5;
    const hw = (maxX - minX) * 0.5, hh = (maxY - minY) * 0.5;
    const inX = hw * FrameLuminance.FaceInnerRatio, inY = hh * FrameLuminance.FaceInnerRatio;
    const outX = hw * FrameLuminance.BackgroundOuterRatio, outY = hh * FrameLuminance.BackgroundOuterRatio;

    let ri, gi, bi;
    if (img.layout === PixelLayout.Bgra32) { ri = 2; gi = 1; bi = 0; } else { ri = 0; gi = 1; bi = 2; }
    const data = img.data;
    const wu = tf.uprightWidth, hu = tf.uprightHeight, stride = img.stride;
    let fs = 0, bs = 0, fn = 0, bn = 0;
    for (let uy = Math.trunc(step / 2); uy < hu; uy += step) {
      for (let ux = Math.trunc(step / 2); ux < wu; ux += step) {
        const dx = Math.abs(ux + 0.5 - cx), dy = Math.abs(uy + 0.5 - cy);
        const inFace = dx <= inX && dy <= inY;
        const inBackground = dx > outX || dy > outY;
        if (!inFace && !inBackground) continue;
        const { sx, sy } = tf.toSource(ux + 0.5, uy + 0.5);
        const px = Math.floor(sx), py = Math.floor(sy);
        if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
        const p = py * stride + px * 4;
        const l = (0.2126 * data[p + ri] + 0.7152 * data[p + gi] + 0.0722 * data[p + bi]) / 255.0;
        if (inFace) { fs += l; fn++; } else { bs += l; bn++; }
      }
    }
    if (fn > 0) out.face = fs / fn;
    if (bn > 0) out.background = bs / bn;
    return out;
  },
};

/**
 * 目元の動画に使う、両目の周りの範囲（設計書「データ設計」の目元の動画、params の eyeVideo）。
 * 両目の目尻（33・263）を結ぶ線にそろえ、幅は目尻の間の長さ × cropWidthPerOuterEyeCornerDistance、
 * 高さは出力の縦横比に合わせる。顔は保存しない（プライバシー）。
 */
export const EyeCrop = {
  /** @returns 範囲（roi）か、作れなければ null */
  tryRoi(lm, width, height, widthPerCornerDistance, outW, outH) {
    if (!lm || width <= 0 || height <= 0 || outW <= 0 || outH <= 0) return null;
    const x0 = lm.x[FaceMesh.RightEyeOuter], y0 = lm.y[FaceMesh.RightEyeOuter];
    const x1 = lm.x[FaceMesh.LeftEyeOuter], y1 = lm.y[FaceMesh.LeftEyeOuter];
    if (Number.isNaN(x0) || Number.isNaN(y0) || Number.isNaN(x1) || Number.isNaN(y1)) return null;
    const dx = x1 - x0, dy = y1 - y0;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1) return null;
    let angle = Math.atan2(dy, dx);
    if (dx < 0) angle = RoiMath.normalizeRadians(angle + Math.PI);   // 切り出しの上下が逆さまにならないように
    const wPx = widthPerCornerDistance * d;
    const hPx = wPx * outH / outW;
    return roi({
      centerX: (x0 + x1) * 0.5 / width,
      centerY: (y0 + y1) * 0.5 / height,
      width: wPx / width,
      height: hPx / height,
      rotation: angle,
    });
  },
};

/** 目元の範囲を時間でならす（動画が揺れないように。解析には使わない）。顔が見つからない間は前の範囲を保つ。 */
export class EyeCropSmoother {
  constructor(alpha = 0.15) {
    this._alpha = alpha;
    this._has = false;
    this._roi = roi();
  }

  get hasRoi() { return this._has; }
  get current() { return { ...this._roi }; }

  reset() { this._has = false; }

  update(measured) {
    if (!this._has) {
      this._roi = { ...measured };
      this._has = true;
      return { ...this._roi };
    }
    const a = this._alpha, r = this._roi;
    r.centerX += (measured.centerX - r.centerX) * a;
    r.centerY += (measured.centerY - r.centerY) * a;
    r.width += (measured.width - r.width) * a;
    r.height += (measured.height - r.height) * a;
    r.rotation = RoiMath.normalizeRadians(r.rotation + RoiMath.normalizeRadians(measured.rotation - r.rotation) * a);
    return { ...r };
  }
}
