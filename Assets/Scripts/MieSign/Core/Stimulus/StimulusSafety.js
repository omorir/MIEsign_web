// 映像の安全の確かめ（元: Core/Stimulus/StimulusSafety.cs）。破る項目があれば文言の一覧を返す（空なら出してよい）。

import { StimulusMode } from '../Models/Enums.js';
import { Srgb } from './Srgb.js';
import { fixed } from '../Util/MathUtil.js';

export const StimulusSafety = {
  check(p, g, mode) {
    const v = [];
    if (mode === StimulusMode.Grating) {
      const gr = p.stimulus.grating;
      if (g.gratingPairs > gr.maxPairsAcrossWidth)
        v.push('縞の明暗の組が ' + g.gratingPairs + ' 組で、上限の ' + gr.maxPairsAcrossWidth + ' 組を超えます');
      if (!(g.gratingTemporalHz <= p.safety.maxFlashesPerSec))
        v.push('縞の明暗が 1 か所で毎秒 ' + fixed(g.gratingTemporalHz, 1)
          + ' 回入れ替わり、上限の毎秒 ' + fixed(p.safety.maxFlashesPerSec, 0) + ' 回を超えます');
      if (!(gr.michelsonContrast > 0 && gr.michelsonContrast <= 1))
        v.push('縞のコントラストが 0 より大きく 1 以下の範囲にありません');
      if (Srgb.toLinear(p.stimulus.graySrgb) * (1 + gr.michelsonContrast) > 1)
        v.push('縞のいちばん明るい所が画面で出せる明るさを超え、平均の明るさを灰色にそろえられません');
    } else {
      if (!(g.faceEdgeTargetPx > 0))
        v.push('画面が狭く、顔の映像を動かせません');
      if (g.faceHeightPx > g.screenHeightPx)
        v.push('画面の高さが足りず、顔の映像が収まりません');
    }
    return v;
  },
};
