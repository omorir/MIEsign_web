// Web 版の書き出しで、複数のファイルを 1 つにまとめる ZIP（元: Tests/EditMode/StoredZipTests.cs）。
// .NET の ZipArchive の代わりに、下の小さな読み手で中身を読み戻す。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { StoredZip } from '../Core/IO/StoredZip.js';

const utf8 = s => new TextEncoder().encode(s);

/** 格納だけの ZIP を読む（中央ディレクトリから名前・日時・中身を取り出す）。 */
function readZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  assert.ok(eocd >= 0, '終わりの印がありません');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(dv.getUint32(p, true), 0x02014b50);
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const time = dv.getUint16(p + 12, true), date = dv.getUint16(p + 14, true);
    const crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(p + 46, p + 46 + nlen));
    assert.equal(dv.getUint32(lho, true), 0x04034b50);
    const lnlen = dv.getUint16(lho + 26, true), lelen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lelen;
    const data = bytes.slice(start, start + csize);
    assert.equal(method, 0, '格納だけ');
    assert.equal(csize, usize);
    assert.equal(StoredZip.crc32(data), crc, 'CRC');
    entries.push({
      name, flags, data,
      year: (date >> 9) + 1980, month: (date >> 5) & 15, day: date & 31, hour: time >> 11, minute: (time >> 5) & 63,
    });
    p += 46 + nlen + elen + clen;
  }
  return entries;
}

describe('StoredZipTests', () => {
  test('Crc32_MatchesTheStandardCheckValue', () => {
    assert.equal(StoredZip.crc32(utf8('123456789')), 0xCBF43926);
    assert.equal(StoredZip.crc32(new Uint8Array(0)), 0);
  });

  test('Zip_CanBeReadBackWithTheSameNamesAndContents', () => {
    const pdf = new Uint8Array(3000);
    for (let i = 0; i < pdf.length; i++) pdf[i] = (i * 7) & 0xFF;
    const csv = utf8('試行,反応\n1,あり\n');
    const zip = StoredZip.create([
      ['報告書.pdf', pdf],
      ['trials.csv', csv],
      ['empty.txt', new Uint8Array(0)],
    ], new Date(2026, 11, 26, 9, 30, 15));

    const entries = readZip(zip);
    assert.equal(entries.length, 3);
    assert.equal(entries[0].name, '報告書.pdf');
    assert.equal(entries[1].name, 'trials.csv');
    assert.equal(entries[2].name, 'empty.txt');
    assert.ok(entries.every(e => (e.flags & 0x0800) !== 0), 'ファイル名は UTF-8');
    assert.deepEqual(entries[0].data, pdf);
    assert.deepEqual(entries[1].data, csv);
    assert.equal(entries[2].data.length, 0);
    const t = entries[0];
    assert.equal(t.year, 2026);
    assert.equal(t.month, 12);
    assert.equal(t.day, 26);
    assert.equal(t.hour, 9);
    assert.equal(t.minute, 30);
  });

  test('Zip_RejectsFoldersDuplicatesAndEmptyLists', () => {
    const data = new Uint8Array([1, 2, 3]);
    assert.throws(() => StoredZip.create([], new Date()), RangeError);
    assert.throws(() => StoredZip.create([['a/b.csv', data]], new Date()), RangeError);
    assert.throws(() => StoredZip.create([['..', data]], new Date()), RangeError);
    assert.throws(() => StoredZip.create([['a.csv', data], ['A.csv', data]], new Date()), RangeError);
  });
});
