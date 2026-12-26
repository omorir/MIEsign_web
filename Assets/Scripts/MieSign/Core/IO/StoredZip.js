// 圧縮しない ZIP（格納だけ）を作る（元: Core/IO/StoredZip.cs）。
// Web 版で、書き出す複数のファイル（報告書と表など）を 1 つにまとめてダウンロードするために使う。
// 報告書（PDF）や動画はもともと圧縮されているので、圧縮しなくても大きさはほとんど変わらない。
// ファイル名は UTF-8（汎用フラグの 11 番）で書く。4 GB を超える ZIP（ZIP64）は作らない。

const LocalHeaderSignature = 0x04034b50;
const CentralHeaderSignature = 0x02014b50;
const EndSignature = 0x06054b50;
const Version = 20;        // 2.0
const Utf8Flag = 0x0800;   // ファイル名が UTF-8
const MethodStored = 0;
const MaxU32 = 0xFFFFFFFF;

const encoder = new TextEncoder();

const Table = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

export const StoredZip = {
  /**
   * ZIP を作る。entries は [ファイル名, 中身（Uint8Array）] の組。ファイル名はフォルダを含まない名前だけ（同じ名前は不可）。
   * modified は ZIP に書く更新日時（その地域の時刻）。
   * @returns {Uint8Array}
   */
  create(entries, modified) {
    if (!entries) throw new TypeError('entries がありません');
    if (entries.length === 0) throw new RangeError('まとめるファイルがありません。');
    if (entries.length > 0xFFFF) throw new RangeError('ファイルが多すぎます。');
    const names = new Set();
    for (const [name, data] of entries) {
      checkName(name);
      if (!(data instanceof Uint8Array)) throw new RangeError('ファイルの中身がありません: ' + name);
      const key = name.toUpperCase();
      if (names.has(key)) throw new RangeError('同じ名前のファイルがあります: ' + name);
      names.add(key);
    }

    const time = dosTime(modified), date = dosDate(modified);
    const nameBytes = entries.map(([name]) => encoder.encode(name));
    const crcs = entries.map(([, data]) => StoredZip.crc32(data));
    let total = 22;
    for (let i = 0; i < entries.length; i++) total += 30 + nameBytes[i].length + entries[i][1].length + 46 + nameBytes[i].length;
    if (total > MaxU32) throw new RangeError('まとめたファイルが大きすぎます（4 GB まで）。');

    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    let p = 0;
    const u16 = v => { view.setUint16(p, v, true); p += 2; };
    const u32 = v => { view.setUint32(p, v >>> 0, true); p += 4; };
    const bytes = b => { out.set(b, p); p += b.length; };

    const offsets = [];
    for (let i = 0; i < entries.length; i++) {
      const data = entries[i][1];
      offsets.push(p);
      u32(LocalHeaderSignature); u16(Version); u16(Utf8Flag); u16(MethodStored); u16(time); u16(date);
      u32(crcs[i]);
      u32(data.length); // 圧縮後の大きさ（格納なので同じ）
      u32(data.length);
      u16(nameBytes[i].length);
      u16(0);           // 拡張フィールドなし
      bytes(nameBytes[i]);
      bytes(data);
    }

    const centralStart = p;
    for (let i = 0; i < entries.length; i++) {
      const data = entries[i][1];
      u32(CentralHeaderSignature);
      u16(Version);     // 作った版（上位 0 = MS-DOS 互換）
      u16(Version);     // 展開に要る版
      u16(Utf8Flag); u16(MethodStored); u16(time); u16(date);
      u32(crcs[i]); u32(data.length); u32(data.length);
      u16(nameBytes[i].length);
      u16(0); u16(0); u16(0); u16(0); // 拡張フィールド・コメント・ディスク番号・内部属性
      u32(0);                         // 外部属性
      u32(offsets[i]);
      bytes(nameBytes[i]);
    }
    const centralSize = p - centralStart;

    u32(EndSignature);
    u16(0); u16(0);                   // このディスクの番号・中央ディレクトリのあるディスク
    u16(entries.length); u16(entries.length);
    u32(centralSize); u32(centralStart);
    u16(0);                           // コメントの長さ
    return out;
  },

  /** CRC-32（ZIP と同じ多項式 0xEDB88320）。 */
  crc32(data) {
    if (!(data instanceof Uint8Array)) throw new TypeError('data がありません');
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) crc = Table[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  },
};

function checkName(name) {
  if (typeof name !== 'string' || name.length === 0) throw new RangeError('ファイル名がありません。');
  if (name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
    throw new RangeError('ファイル名にフォルダを含めないでください: ' + name);
  }
  if (encoder.encode(name).length > 0xFFFF) throw new RangeError('ファイル名が長すぎます。');
}

function dosTime(t) { return ((t.getHours() << 11) | (t.getMinutes() << 5) | Math.floor(t.getSeconds() / 2)) & 0xFFFF; }

function dosDate(t) {
  const year = Math.max(1980, Math.min(2107, t.getFullYear()));
  return (((year - 1980) << 9) | ((t.getMonth() + 1) << 5) | t.getDate()) & 0xFFFF;
}
