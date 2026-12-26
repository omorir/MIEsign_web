// 顔の特徴点 478 点（虹彩を含む）と、表情の値（52 個）の約束ごと（元: Core/Tracking/FaceMesh.cs）。
// 点の番号は MediaPipe の呼び名に合わせる（「右」は MediaPipe が right と呼ぶ側）。
// Unity 版はモデルの出力をここで座標に直していた（Decode）。Web 版は MediaPipe Tasks Vision が直した値（0〜1 の正規化座標）を
// fromNormalized で正立画像のピクセル座標にする。Z は Unity 版と同じく X と同じ尺度（画像の幅を掛ける）で、カメラから遠いほど大きい。

export class FaceLandmarks {
  static Count = 478;

  constructor() {
    this.x = new Float64Array(FaceLandmarks.Count);
    this.y = new Float64Array(FaceLandmarks.Count);
    this.z = new Float64Array(FaceLandmarks.Count);
    /** 顔がある確からしさ（0〜1。MediaPipe JS は出さないので NaN）。 */
    this.presence = NaN;
  }

  copyFrom(o) {
    this.x.set(o.x); this.y.set(o.y); this.z.set(o.z);
    this.presence = o.presence;
  }

  /** MediaPipe の正規化座標（x・y は画像の幅・高さで割った値、z は幅で割った値）から作る。 */
  static fromNormalized(points, width, height, dst = new FaceLandmarks()) {
    if (!points || points.length < FaceLandmarks.Count) throw new RangeError('特徴点の数が足りません');
    for (let i = 0; i < FaceLandmarks.Count; i++) {
      const p = points[i];
      dst.x[i] = p.x * width;
      dst.y[i] = p.y * height;
      dst.z[i] = p.z * width;
    }
    return dst;
  }
}

export const FaceMesh = Object.freeze({
  RightEyeOuter: 33, RightEyeInner: 133, RightIrisCenter: 468,
  RightIris: Object.freeze([469, 470, 471, 472]),
  LeftEyeOuter: 263, LeftEyeInner: 362, LeftIrisCenter: 473,
  LeftIris: Object.freeze([474, 475, 476, 477]),
  NoseTip: 1, Forehead: 10, Chin: 152,

  /** 表情の値のうち、まばたきの番号（MediaPipe の kBlendshapeNames）。 */
  BlendshapeCount: 52, EyeBlinkLeft: 9, EyeBlinkRight: 10,

  /** MediaPipe JS の表情の値（categories）を、番号の順の 52 個の配列にする。なければ null。 */
  blendshapeArray(classifications) {
    const cats = classifications?.categories;
    if (!cats || cats.length === 0) return null;
    const out = new Float32Array(FaceMesh.BlendshapeCount).fill(NaN);
    for (const c of cats) {
      const i = Number.isInteger(c.index) ? c.index : BlendshapeNames.indexOf(c.categoryName);
      if (i >= 0 && i < FaceMesh.BlendshapeCount) out[i] = c.score;
    }
    return out;
  },
});

/** MediaPipe の表情の値の名前（番号の順）。 */
export const BlendshapeNames = Object.freeze([
  '_neutral', 'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft',
  'cheekSquintRight', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
  'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight',
  'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight',
  'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft',
  'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight',
]);
