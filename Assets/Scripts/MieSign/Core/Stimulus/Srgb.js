// sRGB と線形の明るさの変換（元: Core/Stimulus/Srgb.cs）。

export const Srgb = {
  toLinear(s) {
    if (s <= 0) return 0;
    if (s >= 1) return 1;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  },

  fromLinear(l) {
    if (l <= 0) return 0;
    if (l >= 1) return 1;
    return l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1.0 / 2.4) - 0.055;
  },

  /** 0〜1 を 0〜255 に（四捨五入は 0 から遠い側）。 */
  toByte(s) {
    if (s <= 0) return 0;
    if (s >= 1) return 255;
    return Math.floor(s * 255.0 + 0.5);
  },

  byteToLinear(b) { return Srgb.toLinear(b / 255.0); },
};
