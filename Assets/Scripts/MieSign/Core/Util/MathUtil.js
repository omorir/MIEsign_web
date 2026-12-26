// C# の Math と同じ丸め方（JS の Math.round とは .5 の扱いが違う）。

/** C# の Math.Round(x)（既定は偶数への丸め＝MidpointRounding.ToEven）。 */
export function roundHalfEven(x) {
  if (!Number.isFinite(x)) return x;
  const r = Math.round(x);
  // ちょうど .5 のときだけ偶数の側に寄せる
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return r;
}

/** C# の Math.Round(x, MidpointRounding.AwayFromZero)。 */
export function roundAwayFromZero(x) {
  if (!Number.isFinite(x)) return x;
  return Math.sign(x) * Math.floor(Math.abs(x) + 0.5);
}

/** C# の (int) への変換（0 の方向へ切り捨て）。 */
export function toInt(x) { return Math.trunc(x); }

/** C# の double.ToString("0.0") などに近い小数の書き方（0 から遠い側に丸める）。 */
export function fixed(x, digits) {
  if (!Number.isFinite(x)) return String(x);
  const k = Math.pow(10, digits);
  const v = roundAwayFromZero(x * k) / k;
  return v.toFixed(digits);
}

/** C# の ToString("0.#")・("0.##") に近い書き方（末尾の 0 と小数点を省く）。 */
export function fixedTrim(x, digits) {
  if (!Number.isFinite(x)) return String(x);
  const s = fixed(x, digits);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}
