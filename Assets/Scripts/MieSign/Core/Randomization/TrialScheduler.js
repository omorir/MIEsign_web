// 試行の順番（元: Core/Randomization/TrialScheduler.cs）。
// 暗号学的乱数で左 10・右 10・映像なし 10 を並べ替える（Fisher–Yates 法）。

import { TrialKind } from '../Models/Enums.js';

/** ブラウザの暗号学的乱数（crypto.getRandomValues）。偏りが出ないよう、余りの出る範囲は捨てる。 */
export class CryptoRandomSource {
  constructor() { this._buf = new Uint32Array(1); }

  nextInt(maxExclusive) {
    if (maxExclusive <= 0) throw new RangeError('maxExclusive');
    if (maxExclusive === 1) return 0;
    const range = maxExclusive >>> 0;
    const uintMax = 0xFFFFFFFF;
    const limit = uintMax - (uintMax % range); // これ以上は捨てる
    for (;;) {
      crypto.getRandomValues(this._buf);
      const v = this._buf[0];
      if (v < limit) return v % range;
    }
  }
}

export const TrialScheduler = {
  create(f, rng) {
    if (!rng) throw new TypeError('rng がありません');
    const list = [];
    for (let i = 0; i < f.leftTrials; i++) list.push(TrialKind.Left);
    for (let i = 0; i < f.rightTrials; i++) list.push(TrialKind.Right);
    for (let i = 0; i < f.blankTrials; i++) list.push(TrialKind.Blank);
    for (let i = list.length - 1; i > 0; i--) {
      const j = rng.nextInt(i + 1);
      const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    TrialScheduler.validate(list, f);
    return list;
  },

  validate(schedule, f) {
    let l = 0, r = 0, b = 0;
    for (const t of schedule) {
      if (t === TrialKind.Left) l++; else if (t === TrialKind.Right) r++; else b++;
    }
    if (l !== f.leftTrials || r !== f.rightTrials || b !== f.blankTrials)
      throw new Error('試行の順番の内訳が正しくありません（左' + l + '・右' + r + '・映像なし' + b + '）');
  },
};
