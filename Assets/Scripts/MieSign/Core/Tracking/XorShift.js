// C# の ulong（64 ビット符号なし）の xorshift* と同じ値を出す乱数（SimulatedSubject と SyntheticEyeMotion で使う）。
// JS の数値は 64 ビットの整数を正確に持てないので BigInt で計算する。

const MASK = (1n << 64n) - 1n;
const MUL = 0x2545F4914F6CDD1Dn;
const TWO53 = 2 ** 53;

/** 状態を 1 回進めて、新しい状態と 0〜1 の値を返す。 */
export function xorshiftStep(x) {
  x ^= x >> 12n;
  x = (x ^ (x << 25n)) & MASK;
  x ^= x >> 27n;
  const v = Number(((x * MUL) & MASK) >> 11n) / TWO53;
  return { state: x, value: v };
}

/** 12 個の一様乱数の和 − 6（標準正規分布に近い値）。 */
export function gauss12(state) {
  let x = state, sum = 0;
  for (let i = 0; i < 12; i++) {
    const r = xorshiftStep(x);
    x = r.state;
    sum += r.value;
  }
  return { state: x, value: sum - 6.0 };
}

/** 64 ビットで切り詰める（C# の ulong の掛け算・足し算の桁あふれと同じ）。 */
export function u64(v) { return BigInt.asUintN(64, v); }
