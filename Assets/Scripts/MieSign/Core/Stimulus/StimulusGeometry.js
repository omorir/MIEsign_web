// 映像の大きさ（元: Core/Stimulus/StimulusGeometry.cs）。
// 視角とピクセルの換算は、画面の中心での 1 度あたりのピクセル数（px/cm × 距離 × tan1°）で行う。

export class StimulusGeometry {
  static FaceHeightToWidth = 1.3;

  static compute(p, profile, screenWidthPx, screenHeightPx, distanceCm) {
    if (!p) throw new TypeError('p がありません');
    if (!profile) throw new TypeError('profile がありません');
    if (screenWidthPx <= 0 || screenHeightPx <= 0) throw new RangeError('画面の大きさが不正です。');
    if (!(distanceCm > 0)) throw new RangeError('距離が不正です。');
    if (!(profile.displayWidthCm > 0)) throw new RangeError('端末プロファイルに画面の横幅がありません。');

    const g = new StimulusGeometry();
    g.screenWidthPx = screenWidthPx;
    g.screenHeightPx = screenHeightPx;
    g.displayWidthCm = profile.displayWidthCm;
    g.distanceCm = distanceCm;

    const pxPerCm = screenWidthPx / profile.displayWidthCm;
    const heightCm = screenHeightPx / pxPerCm; // 実際に描く範囲の高さ
    g.pixelsPerDeg = pxPerCm * distanceCm * Math.tan(Math.PI / 180.0);
    g.fieldWidthDeg = 2.0 * Math.atan2(profile.displayWidthCm * 0.5, distanceCm) * 180.0 / Math.PI;
    g.fieldHeightDeg = 2.0 * Math.atan2(heightCm * 0.5, distanceCm) * 180.0 / Math.PI;

    const gr = p.stimulus.grating;
    // Web 版で範囲が基準の機種より狭いときは、組数を同じ割合で減らす（縞1組の幅は基準の機種と同じ実寸・同じ角度。
    // 組数は 5 組を超えず、1 か所の明暗の入れ替わりの回数も基準の機種と同じになる）
    const areaScale = profile.areaScale > 0 && profile.areaScale < 1 ? profile.areaScale : 1;
    g.gratingPairs = gr.pairsAcrossWidth * areaScale;
    g.gratingPeriodPx = g.gratingPairs > 0 ? screenWidthPx / g.gratingPairs : NaN;
    g.gratingPeriodDeg = g.gratingPeriodPx / g.pixelsPerDeg;
    g.gratingSpeedPxPerSec = gr.speedDegPerSec * g.pixelsPerDeg;
    g.gratingTemporalHz = g.gratingSpeedPxPerSec / g.gratingPeriodPx;

    const face = p.stimulus.face;
    const faceDeg = profile.faceWidthDeg > 0
      ? profile.faceWidthDeg
      : (profile.family === 'iPad' ? face.widthDegIPad : face.widthDegIPhone);
    g.faceWidthDeg = faceDeg;
    g.faceWidthPx = faceDeg * g.pixelsPerDeg;
    g.faceHeightPx = g.faceWidthPx * StimulusGeometry.FaceHeightToWidth;
    g.faceEdgeTargetPx = screenWidthPx * 0.5 - g.faceWidthPx * 0.5 - face.edgeMarginDeg * g.pixelsPerDeg;
    g.faceEdgeTargetDeg = g.faceEdgeTargetPx / g.pixelsPerDeg;
    return g;
  }

  degToPx(deg) { return deg * this.pixelsPerDeg; }
}
