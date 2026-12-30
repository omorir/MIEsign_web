// 端末の状態（元: App/Platform/NativeDevice.cs、ScreenBrightnessLock.cs）。
// ブラウザから読めるものだけを使う。読めないものは分からない値として扱う（温度・低電力モード）。
//   電池の残り：Battery Status API（ある場合だけ。Chrome など）
//   空き容量：Storage API の見込み（このサイトに使ってよい量 − 使っている量）
//   画面を消さない：Screen Wake Lock API（計測と位置合わせのあいだ。画面の明るさを固定する代わり）

import { ThermalLevel } from '../../Core/Safety/SafetyMonitor.js';

let battery = null;
let batteryPromise = null;
let freeSpaceMB = NaN;
let refreshedAt = -Infinity;

export const NativeDevice = {
  get thermal() { return ThermalLevel.Unknown; },
  get lowPowerMode() { return false; },

  /**
   * 電池の残り（%）。分からなければ NaN（Battery Status API のないブラウザ）。
   * 電池のない機器（デスクトップ）は「満充電で充電中」と答えるので 100% になる。
   */
  get batteryPercent() {
    if (!battery) return NaN;
    return battery.level >= 0 ? battery.level * 100.0 : NaN;
  },

  /** 空き容量（MB）。分からなければ NaN。 */
  get freeSpaceMB() { return freeSpaceMB; },

  /** 電池と空き容量を読み直す（数秒に 1 回まで）。onChange は値が変わったときに呼ぶ。 */
  async refresh(onChange) {
    const now = performance.now();
    if (now - refreshedAt < 5000) return;
    refreshedAt = now;
    const before = NativeDevice.batteryPercent + '|' + freeSpaceMB;
    try {
      if (!battery && typeof navigator.getBattery === 'function') {
        batteryPromise = batteryPromise || navigator.getBattery();
        battery = await batteryPromise;
        if (onChange) battery.addEventListener('levelchange', () => onChange());
      }
    } catch {
      battery = null;
    }
    try {
      if (navigator.storage?.estimate) {
        const e = await navigator.storage.estimate();
        if (typeof e.quota === 'number' && typeof e.usage === 'number' && e.quota > 0)
          freeSpaceMB = Math.max(0, e.quota - e.usage) / (1024.0 * 1024.0);
      }
    } catch {
      freeSpaceMB = NaN;
    }
    if (onChange && before !== NativeDevice.batteryPercent + '|' + freeSpaceMB) onChange();
  },
};

/** 計測と位置合わせのあいだ、画面が暗くなったり消えたりしないようにする。 */
export class ScreenWakeLock {
  constructor() {
    this._wanted = false;
    this._sentinel = null;
    this._onVisible = () => {
      if (this._wanted && document.visibilityState === 'visible') this._request();
    };
  }

  get active() { return this._wanted; }

  begin() {
    if (this._wanted) return;
    this._wanted = true;
    document.addEventListener('visibilitychange', this._onVisible);
    this._request();
  }

  end() {
    this._wanted = false;
    document.removeEventListener('visibilitychange', this._onVisible);
    const s = this._sentinel;
    this._sentinel = null;
    if (s) s.release().catch(() => {});
  }

  async _request() {
    if (!navigator.wakeLock?.request || this._sentinel) return;
    try {
      const s = await navigator.wakeLock.request('screen');
      if (!this._wanted) {
        s.release().catch(() => {});
        return;
      }
      this._sentinel = s;
      s.addEventListener('release', () => {
        if (this._sentinel === s) this._sentinel = null;
      });
    } catch {
      // 許されなくても計測は続けられる（電池の節約の設定など）
    }
  }
}
