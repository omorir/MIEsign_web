// 統計の小さな道具（元: Core/Util/Stats.cs）。

export const Stats = {
  mean(xs) {
    if (!xs || xs.length === 0) return NaN;
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[i];
    return s / xs.length;
  },

  /** 標本の標準偏差（n−1）。 */
  sampleSD(xs) {
    if (!xs || xs.length < 2) return NaN;
    const m = Stats.mean(xs);
    let s = 0;
    for (let i = 0; i < xs.length; i++) { const d = xs[i] - m; s += d * d; }
    return Math.sqrt(s / (xs.length - 1));
  },

  median(xs) {
    const list = Array.from(xs);
    if (list.length === 0) return NaN;
    list.sort((a, b) => a - b);
    const n = list.length;
    return (n % 2 === 1) ? list[(n - 1) / 2] : 0.5 * (list[n / 2 - 1] + list[n / 2]);
  },

  /** q（0〜1）の分位点。並べた値の間は直線で補う（q = 0.5 は中央値と同じ）。 */
  percentile(xs, q) {
    const list = Array.from(xs);
    if (list.length === 0 || !(q >= 0 && q <= 1)) return NaN;
    list.sort((a, b) => a - b);
    const pos = q * (list.length - 1);
    const i = Math.floor(pos);
    const f = pos - i;
    return i + 1 < list.length ? list[i] + (list[i + 1] - list[i]) * f : list[i];
  },

  /** ケンドールの τb。 */
  kendallTauB(x, y) {
    const n = Math.min(x.length, y.length);
    if (n < 2) return NaN;
    let concordant = 0, discordant = 0, tiesX = 0, tiesY = 0;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = Math.sign(x[j] - x[i]);
        const dy = Math.sign(y[j] - y[i]);
        if (dx === 0 && dy === 0) continue;
        if (dx === 0) { tiesX++; continue; }
        if (dy === 0) { tiesY++; continue; }
        if (dx === dy) concordant++; else discordant++;
      }
    }
    const denom = Math.sqrt((concordant + discordant + tiesX) * (concordant + discordant + tiesY));
    if (!(denom > 0)) return NaN;
    return (concordant - discordant) / denom;
  },

  clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); },
};
