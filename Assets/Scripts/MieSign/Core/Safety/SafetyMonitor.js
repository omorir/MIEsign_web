// 計測中の中止の判断（元: Core/Safety/SafetyMonitor.cs）。
// 2 本指の長押し・アプリが裏に回った・端末が動いた・本体が熱い・画面の向きが変わった、のどれかで中止する。

import { AbortReason, DeviceOrientation } from '../Models/Enums.js';
import { LongPressDetector } from './LongPressDetector.js';
import { MotionMonitor, motionSample } from './MotionMonitor.js';
import { FormatError } from '../Json/JsonValue.js';

/** 本体の温度の段階。大小を比べるので数にしている（C# と同じ値）。 */
export const ThermalLevel = Object.freeze({ Unknown: -1, Nominal: 0, Fair: 1, Serious: 2, Critical: 3 });

export function thermalName(level) {
  for (const [k, v] of Object.entries(ThermalLevel)) if (v === level) return k;
  return String(level);
}

export const ThermalLevels = {
  fromAndroidStatus(status) {
    if (status < 0) return ThermalLevel.Unknown;
    if (status === 0) return ThermalLevel.Nominal;
    if (status === 1) return ThermalLevel.Fair;
    if (status === 2) return ThermalLevel.Serious;
    return ThermalLevel.Critical;
  },
};

export const Thermal = {
  parse(s) {
    switch (String(s ?? '').trim().toLowerCase()) {
      case 'nominal': return ThermalLevel.Nominal;
      case 'fair': return ThermalLevel.Fair;
      case 'serious': return ThermalLevel.Serious;
      case 'critical': return ThermalLevel.Critical;
      default: throw new FormatError('温度の状態の名前が不正です: ' + s);
    }
  },
};

/** C# の struct と同じく、指定しない値は 0 / false（thermal は Nominal、orientation は LandscapeLeft）。 */
export function safetyInput(o) {
  return {
    t: 0, touchCount: 0, motion: motionSample(), appActive: false,
    thermal: ThermalLevel.Nominal, orientation: DeviceOrientation.LandscapeLeft,
    ...o,
  };
}

export class SafetyMonitor {
  static LongPressFingers = 2;

  constructor(p, startOrientation) {
    if (!p) throw new TypeError('p がありません');
    this._longPress = new LongPressDetector(SafetyMonitor.LongPressFingers, p.safety.twoFingerLongPressSec);
    this._motion = new MotionMonitor(p.safety);
    this._abortThermal = Thermal.parse(p.session.blockAtThermalState);
    this._startOrientation = startOrientation;
  }

  get longPress() { return this._longPress; }

  update(input) {
    if (this._longPress.update(input.t, input.touchCount)) return AbortReason.UserLongPress;
    if (!input.appActive) return AbortReason.AppBackgrounded;
    if (this._motion.isLargeMotion(input.motion)) return AbortReason.DeviceMoved;
    if (input.thermal !== ThermalLevel.Unknown && input.thermal >= this._abortThermal) return AbortReason.Thermal;
    if (this._startOrientation !== DeviceOrientation.Other && input.orientation !== this._startOrientation) return AbortReason.OrientationChanged;
    return AbortReason.None;
  }

  static blocksStart(p, level) {
    return level !== ThermalLevel.Unknown && level >= Thermal.parse(p.session.blockAtThermalState);
  }
}
