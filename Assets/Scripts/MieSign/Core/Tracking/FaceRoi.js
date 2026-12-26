// 範囲（中心・幅・高さは画像の大きさで割った値、回転はラジアン）と角度の小道具（元: Core/Tracking/FaceRoi.cs の Roi と RoiMath の一部）。
// Unity 版の顔の検出と特徴点の切り出しの計算（MediaPipe の手順の写し）は、Web 版では MediaPipe Tasks Vision が行うので移していない。
// 特徴点から顔の範囲を求める計算（fromLandmarks）は、自分の顔の映像を切り出すのに使うので移した。

import { FaceLandmarks, FaceMesh } from './FaceMesh.js';

export function roi(o = {}) {
  return { centerX: 0, centerY: 0, width: 0, height: 0, rotation: 0, ...o };
}

export const RoiMath = {
  /** 範囲を広げる倍率の既定値（MediaPipe の scale_x・scale_y）。 */
  Scale: 1.5,

  /** 角度を −π〜π に直す。 */
  normalizeRadians(a) {
    return a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
  },

  /** 2点（正規化座標）を結ぶ線が水平になるような回転。 */
  rotation(x0, y0, x1, y1, width, height) {
    return RoiMath.normalizeRadians(-Math.atan2(-(y1 - y0) * height, (x1 - x0) * width));
  },

  /** 正方形にしてから倍率をかける（中心は動かさない）。 */
  transform(r, scale, width, height) {
    const longSide = Math.max(r.width * width, r.height * height);
    return roi({
      centerX: r.centerX,
      centerY: r.centerY,
      width: longSide / width * scale,
      height: longSide / height * scale,
      rotation: r.rotation,
    });
  },

  /** 特徴点（正立画像のピクセル座標）を囲む範囲を、両目の外側の端を結ぶ線が水平になる向きで求め、正方形にして広げる。 */
  fromLandmarks(lm, width, height, scale = RoiMath.Scale) {
    let minX = Number.MAX_VALUE, minY = Number.MAX_VALUE, maxX = -Number.MAX_VALUE, maxY = -Number.MAX_VALUE;
    for (let i = 0; i < FaceLandmarks.Count; i++) {
      if (lm.x[i] < minX) minX = lm.x[i];
      if (lm.x[i] > maxX) maxX = lm.x[i];
      if (lm.y[i] < minY) minY = lm.y[i];
      if (lm.y[i] > maxY) maxY = lm.y[i];
    }
    const r = roi({
      centerX: (minX + maxX) * 0.5 / width,
      centerY: (minY + maxY) * 0.5 / height,
      width: (maxX - minX) / width,
      height: (maxY - minY) / height,
      rotation: RoiMath.rotation(
        lm.x[FaceMesh.RightEyeOuter] / width, lm.y[FaceMesh.RightEyeOuter] / height,
        lm.x[FaceMesh.LeftEyeOuter] / width, lm.y[FaceMesh.LeftEyeOuter] / height,
        width, height),
    });
    return RoiMath.transform(r, scale, width, height);
  },

  /** 範囲の中の座標（0〜1、範囲の向きに沿う）を、画像の正規化座標に移す。 */
  roiToImage(r, u, v, width, height) {
    const dxPx = (u - 0.5) * r.width * width;
    const dyPx = (v - 0.5) * r.height * height;
    const c = Math.cos(r.rotation), s = Math.sin(r.rotation);
    return {
      x: r.centerX + (dxPx * c - dyPx * s) / width,
      y: r.centerY + (dxPx * s + dyPx * c) / height,
    };
  },
};
