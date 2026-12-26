// JSON の値を読むための小さな道具（元: Core/Json/JsonValue.cs の代わり）。
// ブラウザの JSON.parse で読んだ素のオブジェクトに対して、元と同じ「種類の確かめ」と「点で区切った道筋」を使えるようにする。

export class FormatError extends Error {
  constructor(message) { super(message); this.name = 'FormatError'; }
}

export const JsonKind = Object.freeze({ Null: 'Null', Bool: 'Bool', Number: 'Number', String: 'String', Array: 'Array', Object: 'Object', Missing: 'Missing' });

export function jsonKind(v) {
  if (v === undefined) return JsonKind.Missing;
  if (v === null) return JsonKind.Null;
  if (typeof v === 'boolean') return JsonKind.Bool;
  if (typeof v === 'number') return JsonKind.Number;
  if (typeof v === 'string') return JsonKind.String;
  if (Array.isArray(v)) return JsonKind.Array;
  return JsonKind.Object;
}

/** "a.b.c" の道筋で値を取り出す。途中が無ければ undefined。 */
export function jsonAt(root, path) {
  let v = root;
  for (const key of path.split('.')) {
    if (v === null || typeof v !== 'object' || Array.isArray(v) || !Object.prototype.hasOwnProperty.call(v, key)) return undefined;
    v = v[key];
  }
  return v;
}

/** JSON の文字列を読む。先頭の BOM は読み飛ばす（C# 版と同じ）。読めなければ FormatError。 */
export function parseJson(text) {
  if (typeof text !== 'string') throw new TypeError('text がありません');
  const s = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  try { return JSON.parse(s); } catch (e) { throw new FormatError('JSON を読めません: ' + e.message); }
}

export function asString(v, what = '値') {
  if (typeof v !== 'string') throw new FormatError(what + ' は文字列ではありません');
  return v;
}

export function asBool(v, what = '値') {
  if (typeof v !== 'boolean') throw new FormatError(what + ' は真偽値ではありません');
  return v;
}

export function asInt(v, what = '値') {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new FormatError(what + ' は数値ではありません');
  return Math.trunc(v);
}

export function asDouble(v, what = '値') {
  if (typeof v !== 'number') throw new FormatError(what + ' は数値ではありません');
  return v;
}

/** null・無いときは NaN。 */
export function numOrNaN(v) { return (v === null || v === undefined) ? NaN : asDouble(v); }

/** 文字列でなければ既定の値。 */
export function strOr(v, fallback = '') { return typeof v === 'string' ? v : fallback; }
