// テストで使う設定ファイルと、決まった乱数（元: Tests/EditMode/TestSupport.cs）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { ParamsParser } from '../Core/Params/ParamsParser.js';
import { DeviceProfileSet } from '../Core/Device/DeviceProfile.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export const TestSupport = {
  /** active.json が指すパラメータ（v1.2.0 は v1.1.0 に Web 版の手持ちの練習の値を加えた版）。 */
  ParamsFile: 'params-v1.2.json',
  /** ひとつ前の版（その版で測った記録の解析をやり直すために残す）。 */
  ParamsV11File: 'params-v1.1.json',
  ProfilesFile: 'device-profiles-v1.3.json',
  DevProfilesFile: 'device-profiles-dev.json',

  ConfigDir: path.resolve(here, '../../../StreamingAssets/MieSign/config'),

  readConfig(file) { return fs.readFileSync(path.join(TestSupport.ConfigDir, file), 'utf8'); },

  /** 毎回読み直したパラメータ（テストの中で値を書き換えてもほかのテストに響かない）。 */
  params() { return ParamsParser.parse(TestSupport.readConfig(TestSupport.ParamsFile)); },

  profiles() { return DeviceProfileSet.parse(TestSupport.readConfig(TestSupport.ProfilesFile)); },
  devProfiles() { return DeviceProfileSet.parse(TestSupport.readConfig(TestSupport.DevProfilesFile)); },

  /** JSON の数値を1つ書き換える（"key": 値 の形）。 */
  replaceNumber(json, key, newValue) {
    const re = new RegExp('"' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"\\s*:\\s*-?[0-9.]+');
    if (!re.test(json)) throw new Error('キーがありません: ' + key);
    return json.replace(re, '"' + key + '": ' + newValue);
  },
};

const MASK = (1n << 64n) - 1n;
const MUL = 2685821657736338717n;

/** 種を決めた乱数（xorshift64*）。テストの人工データだけに使う。C# の ulong と同じ値を出すため BigInt で計算する。 */
export class TestRandom {
  constructor(seed) {
    const s = BigInt.asUintN(64, BigInt(seed));
    this._s = s === 0n ? 0x9E3779B97F4A7C15n : s;
    this._hasSpare = false;
    this._spare = 0;
  }

  nextULong() {
    let s = this._s;
    s ^= s >> 12n;
    s = (s ^ (s << 25n)) & MASK;
    s ^= s >> 27n;
    this._s = s;
    return (s * MUL) & MASK;
  }

  nextDouble() { return Number(this.nextULong() >> 11n) * (1.0 / 9007199254740992.0); }

  nextInt(maxExclusive) { return Math.trunc(this.nextDouble() * maxExclusive); }

  /** 平均0・標準偏差1の正規乱数（Box–Muller）。 */
  nextGaussian() {
    if (this._hasSpare) { this._hasSpare = false; return this._spare; }
    let u, v, s;
    do {
      u = this.nextDouble() * 2 - 1;
      v = this.nextDouble() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2.0 * Math.log(s) / s);
    this._spare = v * m;
    this._hasSpare = true;
    return u * m;
  }
}

/** NUnit の Assert.AreEqual(expected, actual, delta) に当たるもの。 */
export function near(actual, expected, delta, message) {
  const ok = Number.isNaN(expected) ? Number.isNaN(actual) : Math.abs(actual - expected) <= delta;
  assert.ok(ok, (message ? message + '：' : '') + `期待 ${expected}（±${delta}）、実際 ${actual}`);
}

/** UTC の日時（月は 1 から）。 */
export function utc(y, mo, d, h = 0, mi = 0, s = 0, ms = 0) { return new Date(Date.UTC(y, mo - 1, d, h, mi, s, ms)); }

export function addHours(date, h) { return new Date(date.getTime() + h * 3600000); }
export function addMinutes(date, m) { return new Date(date.getTime() + m * 60000); }
export function addSeconds(date, s) { return new Date(date.getTime() + s * 1000); }
export function addDays(date, d) { return new Date(date.getTime() + d * 86400000); }
