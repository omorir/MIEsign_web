// 範囲（中心・幅・高さは画像の大きさで割った値、回転はラジアン）と角度の小道具（元: Core/Tracking/FaceRoi.cs の Roi と RoiMath の一部）。
// Unity 版の顔の検出と特徴点の切り出しの計算（MediaPipe の手順の写し）は、Web 版では MediaPipe Tasks Vision が行うので移していない。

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
