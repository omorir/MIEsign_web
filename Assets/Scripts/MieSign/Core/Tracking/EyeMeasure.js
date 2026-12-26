// 特徴点から、片目の観測値と顔の向きを求める（設計書「解析処理 1. コマごとに目の位置を求める」の 2。元: Core/Tracking/EyeMeasure.cs）。
// ・目頭と目尻を結ぶ線を基準に、虹彩の中心の位置を測る。頭が動いても目頭と目尻が一緒に動くので、頭に対する目の向きが残る
// ・虹彩の中心は輪郭の 4 点の平均とする（中心の点は使わない。白く飛んだ反射に引かれにくくするため）
// ・虹彩の幅は、輪郭の 4 点を目頭と目尻を結ぶ線に投影したときの広がり

import { eyeObservation, frameSample } from '../Models/Samples.js';
import { FaceLandmarks, FaceMesh } from './FaceMesh.js';

const R2D = 180.0 / Math.PI;

export const EyeMeasure = {
  get invalid() {
    return eyeObservation({ valid: false, offsetPx: NaN, irisWidthPx: NaN, eyeWidthPx: NaN, blink: NaN });
  },

  measure(lm, outer, inner, iris, blink) {
    const ox = lm.x[outer], oy = lm.y[outer], ix = lm.x[inner], iy = lm.y[inner];
    const ex = ix - ox, ey = iy - oy;
    const len = Math.sqrt(ex * ex + ey * ey);
    if (!(len > 1e-6)) return EyeMeasure.invalid;
    let ux = ex / len, uy = ey / len;
    if (ux < 0) { ux = -ux; uy = -uy; }   // 画像の +x 向きにそろえる
    const mx = (ox + ix) * 0.5, my = (oy + iy) * 0.5;

    let cx = 0, cy = 0, min = Number.MAX_VALUE, max = -Number.MAX_VALUE;
    for (const k of iris) {
      cx += lm.x[k];
      cy += lm.y[k];
      const p = (lm.x[k] - mx) * ux + (lm.y[k] - my) * uy;
      if (p < min) min = p;
      if (p > max) max = p;
    }
    cx /= iris.length;
    cy /= iris.length;
    const width = max - min;
    if (!(width > 0)) return EyeMeasure.invalid;
    return eyeObservation({
      valid: true,
      offsetPx: (cx - mx) * ux + (cy - my) * uy,
      irisWidthPx: width,
      eyeWidthPx: len,
      blink,
    });
  },

  /**
   * 顔の向き（度）。両目の外側の端（33→263）を横の軸、額から顎（10→152）を縦の軸にとり、顔の前向きを求める。
   * Yaw：正は鼻が画像の右を向く（鏡に映さない画像なので、対象者が自分の左を向く）。
   * Pitch：正は上を向く。Roll：正は両目を結ぶ線が画像の上で時計回りに傾く。
   * 奥行き（Z）はモデルの推定なので、目安の値として使う（実機で確かめる）。
   * @returns {{yawDeg:number, pitchDeg:number, rollDeg:number}}
   */
  headPose(lm) {
    const nan = { yawDeg: NaN, pitchDeg: NaN, rollDeg: NaN };
    let xx = lm.x[FaceMesh.LeftEyeOuter] - lm.x[FaceMesh.RightEyeOuter];
    let xy = lm.y[FaceMesh.LeftEyeOuter] - lm.y[FaceMesh.RightEyeOuter];
    let xz = lm.z[FaceMesh.LeftEyeOuter] - lm.z[FaceMesh.RightEyeOuter];
    let n = Math.sqrt(xx * xx + xy * xy + xz * xz);
    if (!(n > 1e-9)) return nan;
    xx /= n; xy /= n; xz /= n;

    let yx = lm.x[FaceMesh.Chin] - lm.x[FaceMesh.Forehead];
    let yy = lm.y[FaceMesh.Chin] - lm.y[FaceMesh.Forehead];
    let yz = lm.z[FaceMesh.Chin] - lm.z[FaceMesh.Forehead];
    const d = yx * xx + yy * xy + yz * xz;
    yx -= d * xx; yy -= d * xy; yz -= d * xz;
    n = Math.sqrt(yx * yx + yy * yy + yz * yz);
    if (!(n > 1e-9)) return nan;
    yx /= n; yy /= n; yz /= n;

    // 後ろ向きの軸 Z = X × Y（正面ならカメラから遠ざかる向き）。顔の前向きは −Z
    const zx = xy * yz - xz * yy;
    const zy = xz * yx - xx * yz;
    const zz = xx * yy - xy * yx;
    return {
      yawDeg: Math.atan2(-zx, zz) * R2D,
      pitchDeg: Math.atan2(zy, Math.sqrt(zx * zx + zz * zz)) * R2D,
      rollDeg: Math.atan2(xy, xx) * R2D,
    };
  },

  /**
   * 虹彩の幅から距離（cm）を推定する：焦点距離（px）× 虹彩の直径（mm）÷ 虹彩の幅（px）。
   * 焦点距離はカメラの横の画角と画像の幅から求める。値がそろわなければ NaN。
   */
  estimateDistanceCm(irisWidthPx, imageWidthPx, horizontalFovDeg, irisDiameterMm) {
    if (!(irisWidthPx > 0) || imageWidthPx <= 0 || !(horizontalFovDeg > 0) || horizontalFovDeg >= 180) return NaN;
    const fpx = imageWidthPx * 0.5 / Math.tan(horizontalFovDeg * 0.5 * Math.PI / 180.0);
    return fpx * irisDiameterMm / irisWidthPx / 10.0;
  },

  /** 1コマ分の記録を作る。blendshapes は表情の値（52 個）で、ないときは null（まばたきは NaN になる）。 */
  toSample(t, lm, blendshapes, width, height) {
    const blinkRight = blendshapes ? blendshapes[FaceMesh.EyeBlinkRight] : NaN;
    const blinkLeft = blendshapes ? blendshapes[FaceMesh.EyeBlinkLeft] : NaN;
    const pose = EyeMeasure.headPose(lm);
    let sx = 0, sy = 0;
    for (let i = 0; i < FaceLandmarks.Count; i++) { sx += lm.x[i]; sy += lm.y[i]; }
    return frameSample({
      t,
      faceFound: true,
      eyeA: EyeMeasure.measure(lm, FaceMesh.RightEyeOuter, FaceMesh.RightEyeInner, FaceMesh.RightIris, blinkRight),
      eyeB: EyeMeasure.measure(lm, FaceMesh.LeftEyeOuter, FaceMesh.LeftEyeInner, FaceMesh.LeftIris, blinkLeft),
      yawDeg: pose.yawDeg,
      pitchDeg: pose.pitchDeg,
      rollDeg: pose.rollDeg,
      faceCenterX: sx / FaceLandmarks.Count / width,
      faceCenterY: sy / FaceLandmarks.Count / height,
    });
  },

  /** 顔が見つからなかったコマの記録。 */
  noFace(t) {
    return frameSample({
      t, faceFound: false, eyeA: EyeMeasure.invalid, eyeB: EyeMeasure.invalid,
      yawDeg: NaN, pitchDeg: NaN, rollDeg: NaN, faceCenterX: NaN, faceCenterY: NaN,
    });
  },
};
