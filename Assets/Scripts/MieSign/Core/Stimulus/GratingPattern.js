// 縦の正弦波の縞（元: Core/Stimulus/GratingPattern.cs）。
// 線形の明るさで「灰色×(1＋c×sin)」を求めて sRGB にする。平均の明るさは灰色と同じになる。

import { Srgb } from './Srgb.js';

export const GratingPattern = {
  linearAt(x, periodPx, shiftPx, contrast, grayLinear) {
    const s = Math.sin(2.0 * Math.PI * (x + 0.5 - shiftPx) / periodPx);
    return grayLinear * (1.0 + contrast * s);
  },

  /** 1 行分の画素（0〜255）を row に書く。 */
  fillRow(row, width, periodPx, shiftPx, contrast, graySrgb) {
    if (!row || row.length < width) throw new RangeError('行のバッファが足りません。');
    if (!(periodPx > 0)) throw new RangeError('縞の幅が不正です。');
    if (contrast < 0) contrast = 0;
    if (contrast > 1) contrast = 1;
    const grayLinear = Srgb.toLinear(graySrgb);
    const shift = shiftPx % periodPx; // 大きな値での誤差を避ける
    for (let x = 0; x < width; x++)
      row[x] = Srgb.toByte(Srgb.fromLinear(GratingPattern.linearAt(x, periodPx, shift, contrast, grayLinear)));
  },
};
