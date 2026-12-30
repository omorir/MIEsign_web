// カメラの1コマの画素と、正立画像との対応（元: Core/Tracking/FrameImage.cs）。
// ブラウザのカメラのコマは正立していて鏡に映さない向きで届く（表示の左右反転は CSS だけ）ので、Web 版の UprightTransform はふつう回転 0・反転なし。

/** 1画素4バイトの並び。 */
export const PixelLayout = Object.freeze({ Rgba32: 'Rgba32', Bgra32: 'Bgra32' });

/** カメラの1コマの画素（8bit×4ch）。 */
export class FrameImage {
  constructor(width = 0, height = 0, layout = PixelLayout.Rgba32, data = null) {
    this.data = new Uint8ClampedArray(0);
    this.width = 0;
    this.height = 0;
    this.layout = layout;
    if (width > 0 && height > 0) this.resize(width, height, layout);
    if (data) this.data = data;
  }

  get stride() { return this.width * 4; }

  /** 大きさが変わったときだけ確保し直す。 */
  resize(width, height, layout) {
    if (width <= 0 || height <= 0) throw new RangeError('画像の大きさは正の値');
    this.width = width;
    this.height = height;
    this.layout = layout;
    if (this.data.length !== width * height * 4) this.data = new Uint8ClampedArray(width * height * 4);
  }

  /** canvas の ImageData（RGBA）から作る（画素は写さずにそのまま使う）。 */
  static fromImageData(imageData) {
    return new FrameImage(imageData.width, imageData.height, PixelLayout.Rgba32, imageData.data);
  }
}

/**
 * 保存されている画素と「正立していて、鏡に映さない画像（カメラから見たままの画像）」との対応。
 * 目の追跡は正立画像の座標で行う（MediaPipe の左右の呼び名は、鏡に映さない画像を前提にしている）。
 * 座標は連続値のピクセル座標で、画素 (i, j) は [i, i+1) × [j, j+1) を占める（中心は i+0.5）。
 * 正立画像 → 左右反転（mirrorX）→ 回転を戻す（rotationCw）→ 行の上下（rowsBottomUp）の順にたどる。
 */
export class UprightTransform {
  constructor(sourceWidth, sourceHeight, rotationCw = 0, mirrorX = false, rowsBottomUp = false) {
    if (sourceWidth <= 0 || sourceHeight <= 0) throw new RangeError('画像の大きさは正の値');
    const r = ((rotationCw % 360) + 360) % 360;
    if (r % 90 !== 0) throw new RangeError('回転は 90 度単位');
    this.sourceWidth = sourceWidth;
    this.sourceHeight = sourceHeight;
    this.rotationCw = r;
    this.mirrorX = mirrorX;
    this.rowsBottomUp = rowsBottomUp;
    Object.freeze(this);
  }

  get uprightWidth() { return this.rotationCw % 180 === 0 ? this.sourceWidth : this.sourceHeight; }
  get uprightHeight() { return this.rotationCw % 180 === 0 ? this.sourceHeight : this.sourceWidth; }

  /** 正立画像のピクセル座標を、保存されている画像のピクセル座標に移す。 */
  toSource(ux, uy) {
    const rx = this.mirrorX ? this.uprightWidth - ux : ux;
    const ry = uy;
    let sx, sy;
    switch (this.rotationCw) {
      case 90: sx = ry; sy = this.sourceHeight - rx; break;
      case 180: sx = this.sourceWidth - rx; sy = this.sourceHeight - ry; break;
      case 270: sx = this.sourceWidth - ry; sy = rx; break;
      default: sx = rx; sy = ry; break;
    }
    if (this.rowsBottomUp) sy = this.sourceHeight - sy;
    return { sx, sy };
  }
}
