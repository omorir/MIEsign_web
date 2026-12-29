// Web 版の画面の枠（元: Core/Device/WebCanvasProfile.cs）。
// 基準の機種と同じ実寸の範囲をキャンバスの中央に作り、置く距離も基準の機種と同じにする。
// キャンバスが小さいときは範囲だけを小さくし、置く距離は変えない（Unity 版は距離も同じ割合で近くしていたが、
// スマートフォンのブラウザは全画面にできず範囲が基準の 8 割ほどになるため、位置合わせの枠より顔が大きく映るまで
// 近づけないと「距離」が通らなかった。そのため変えた）。
// そのとき縞の組数を範囲と同じ割合で減らすので（areaScale。StimulusGeometry）、縞1組の幅・速さ・明暗の入れ替わりの
// 回数は基準の機種と同じで、見える範囲だけが狭くなる。

export const WebCanvasProfile = {
  SideCameraMarker: '*web-side*',
  TopCameraMarker: '*web-top*',

  /** カード（ID-1）の実寸。 */
  CardWidthCm: 8.560,
  CardHeightCm: 5.398,

  create(template, canvasWidthCm, canvasHeightCm) {
    if (!template) throw new TypeError('template がありません');
    if (!(canvasWidthCm > 0) || !(canvasHeightCm > 0) || !Number.isFinite(canvasWidthCm) || !Number.isFinite(canvasHeightCm))
      throw new RangeError('画面の大きさが不正です。');
    const s = WebCanvasProfile.scale(template, canvasWidthCm, canvasHeightCm);
    const p = template.clone();
    p.displayWidthCm = template.displayWidthCm * s;
    p.displayHeightCm = template.displayHeightCm * s;
    p.areaScale = s;
    // 置く距離は基準の機種のまま（distanceMinCm・distanceMaxCm・distanceNominalCm は template の値）
    if (template.expectedFaceAngleAxis === 'yaw') {
      // カメラは画面の横。画面の端からカメラまでの長さは基準の機種と同じとみなす（キャンバスの端から測る）
      const gap = Math.abs(template.cameraOffsetXCm) - template.displayWidthCm * 0.5;
      p.cameraOffsetXCm = Math.max(0.0, canvasWidthCm * 0.5 + gap) * (template.cameraOffsetXCm < 0 ? -1 : 1);
      p.cameraOffsetYCm = template.cameraOffsetYCm;
    } else {
      // カメラは画面の上。画面の上の端からカメラまでの長さは基準の機種と同じとみなす
      const gap = Math.abs(template.cameraOffsetYCm) - template.displayHeightCm * 0.5;
      p.cameraOffsetXCm = template.cameraOffsetXCm;
      p.cameraOffsetYCm = Math.max(0.0, canvasHeightCm * 0.5 + gap) * (template.cameraOffsetYCm < 0 ? -1 : 1);
    }
    p.cameraOffsetVerified = false;
    const offset = template.expectedFaceAngleAxis === 'yaw' ? Math.abs(p.cameraOffsetXCm) : Math.abs(p.cameraOffsetYCm);
    p.expectedFaceAngleMinDeg = Math.atan2(offset, p.distanceMaxCm) * 180.0 / Math.PI;
    p.expectedFaceAngleMaxDeg = Math.atan2(offset, p.distanceMinCm) * 180.0 / Math.PI;
    return p;
  },

  scale(template, canvasWidthCm, canvasHeightCm) {
    if (!template) throw new TypeError('template がありません');
    return Math.min(1.0, Math.min(canvasWidthCm / template.displayWidthCm, canvasHeightCm / template.displayHeightCm));
  },
};
