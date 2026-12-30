// 記録の保存先の「パス → 中身」の決まり（Web 版で加えたもの）。
// Unity 版はフォルダとファイル（ブラウザでは Unity が IndexedDB に写す）だったので、同じパスの形（measurements/<ID>/record.json など）を
// キーにして中身を持つ。ブラウザでは App/Platform/AppStorage.js の IndexedDbFileSystem、テストではこのメモリ版を使う。
//
// どちらも次の非同期の操作をそろえる。
//   readText(path) → 文字列 | null、readBlob(path) → Blob | null、size(path) → バイト数 | -1、exists(path)
//   writeMany([[path, 文字列 | Blob], ...]) → 1 回でまとめて書く（途中で止まっても前の内容が残る）
//   delete(path)、deletePrefix(prefix)、keys(prefix) → その接頭辞で始まるパスの一覧（並びは文字コードの順）

const textEncoder = new TextEncoder();

/** 中身の大きさ（バイト）。 */
export function dataSize(data) {
  if (typeof data === 'string') return textEncoder.encode(data).length;
  if (data && typeof data.size === 'number') return data.size;
  if (data instanceof Uint8Array) return data.length;
  return 0;
}

export class MemoryFileSystem {
  constructor() { this._files = new Map(); }

  async readText(path) {
    const v = this._files.get(path);
    if (v === undefined) return null;
    if (typeof v === 'string') return v;
    if (v && typeof v.text === 'function') return await v.text();
    return null;
  }

  async readBlob(path) {
    const v = this._files.get(path);
    if (v === undefined) return null;
    return typeof v === 'string' ? new Blob([v], { type: 'text/plain' }) : v;
  }

  async size(path) { return this._files.has(path) ? dataSize(this._files.get(path)) : -1; }

  async exists(path) { return this._files.has(path); }

  async write(path, data) { return this.writeMany([[path, data]]); }

  async writeMany(entries) {
    for (const [path] of entries) checkPath(path);
    for (const [path, data] of entries) this._files.set(path, data);
  }

  async delete(path) { this._files.delete(path); }

  async deletePrefix(prefix) {
    for (const key of [...this._files.keys()]) if (key.startsWith(prefix)) this._files.delete(key);
  }

  async keys(prefix = '') {
    return [...this._files.keys()].filter(k => k.startsWith(prefix)).sort(ordinal);
  }
}

/** 文字コードの順（C# の StringComparer.Ordinal と同じ並び）。 */
export function ordinal(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

export function checkPath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.startsWith('/') || path.split('/').some(s => s === '' || s === '.' || s === '..')) {
    throw new RangeError('保存先のパスが正しくありません: ' + path);
  }
}
