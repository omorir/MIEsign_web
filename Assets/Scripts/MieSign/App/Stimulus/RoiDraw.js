// 範囲（roi：正規化座標の中心・幅・高さと回転）を切り出して、別の canvas に描く（元: Core/Tracking/ImageSampler.cs の SampleRoiBgra）。
// 出力の (u, v)（0〜1）が、正立画像の RoiMath.roiToImage(roi, u, v) の位置になるように、canvas の変換を合わせて描く。

/**
 * source（video・canvas など。幅 width・高さ height の正立画像）から roi を切り出し、ctx の outW × outH に描く。
 * 範囲の外は黒にする。
 */
export function drawRoi(ctx, source, width, height, roi, outW, outH) {
  const c = Math.cos(roi.rotation), s = Math.sin(roi.rotation);
  const cx = roi.centerX * width, cy = roi.centerY * height;
  const kx = outW / (roi.width * width), ky = outH / (roi.height * height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, outW, outH);
  if (!(kx > 0) || !(ky > 0) || !Number.isFinite(kx) || !Number.isFinite(ky)) return;
  // 正立画像の点 (x, y) → 出力の点：o = D⁻¹ R⁻¹ (p − C) + 出力の中心
  ctx.setTransform(
    kx * c, -ky * s,
    kx * s, ky * c,
    -kx * (c * cx + s * cy) + outW / 2,
    ky * (s * cx - c * cy) + outH / 2);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(source, 0, 0, width, height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
