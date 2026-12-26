// 中止の操作と安全の見張り（元: Tests/EditMode/SafetyTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport } from './TestSupport.js';
import { LongPressDetector } from '../Core/Safety/LongPressDetector.js';
import { MotionMonitor, motionSample } from '../Core/Safety/MotionMonitor.js';
import { SafetyMonitor, safetyInput, ThermalLevel, Thermal, thermalName } from '../Core/Safety/SafetyMonitor.js';
import { FormatError } from '../Core/Json/JsonValue.js';
import { AbortReason, DeviceOrientation } from '../Core/Models/Enums.js';

describe('LongPressTests', () => {
  test('TwoFingers_ForTwoSeconds_Triggers', () => {
    const d = new LongPressDetector(2, 2.0);
    assert.equal(d.update(0.0, 2), false);
    assert.equal(d.update(1.99, 2), false);
    assert.equal(d.update(2.0, 2), true);
  });

  test('OneFinger_NeverTriggers', () => {
    const d = new LongPressDetector(2, 2.0);
    for (let t = 0; t <= 5; t += 0.1) assert.equal(d.update(t, 1), false);
  });

  test('ThreeFingers_Count', () => {
    const d = new LongPressDetector(2, 2.0);
    assert.equal(d.update(0.0, 3), false);
    assert.equal(d.update(2.0, 3), true);
  });

  test('Release_RestartsCount', () => {
    const d = new LongPressDetector(2, 2.0);
    for (let t = 0; t <= 1.5; t += 0.1) assert.equal(d.update(t, 2), false);
    assert.equal(d.update(1.6, 0), false);
    assert.equal(d.heldSec(1.6), 0.0);
    assert.equal(d.update(1.7, 2), false);
    assert.equal(d.update(3.6, 2), false);
    assert.equal(d.update(3.7, 2), true);
  });
});

describe('MotionMonitorTests', () => {
  const linear = g => motionSample({ hasLinearAccel: true, linearAccelX: g });
  const rotation = degPerSec => motionSample({ hasRotation: true, rotationZ: degPerSec });
  function gravityTilted(deg) {
    const r = deg * Math.PI / 180.0;
    return motionSample({ hasGravity: true, gravityX: Math.sin(r), gravityY: -Math.cos(r) });
  }

  test('LinearAcceleration_Boundary', () => {
    const m = new MotionMonitor(TestSupport.params().safety);
    assert.equal(m.isLargeMotion(linear(0.25)), false, 'ちょうどは含めない');
    assert.equal(m.isLargeMotion(linear(0.2501)), true);
  });

  test('RotationRate_Boundary', () => {
    const m = new MotionMonitor(TestSupport.params().safety);
    assert.equal(m.isLargeMotion(rotation(60)), false);
    assert.equal(m.isLargeMotion(rotation(60.01)), true);
    assert.equal(m.isLargeMotion(rotation(-61)), true);
  });

  test('GravityDirection_ComparedWithFirstReading', () => {
    const m = new MotionMonitor(TestSupport.params().safety);
    assert.equal(m.hasReference, false);
    assert.equal(m.isLargeMotion(gravityTilted(0)), false);
    assert.equal(m.hasReference, true);
    assert.equal(m.isLargeMotion(gravityTilted(14.9)), false);
    const out = {};
    assert.equal(m.isLargeMotion(gravityTilted(15.1), out), true);
    assert.equal(out.what, 'gravity');
  });

  test('GravityMagnitude_DoesNotMatter', () => {
    const m = new MotionMonitor(TestSupport.params().safety);
    assert.equal(m.isLargeMotion(motionSample({ hasGravity: true, gravityY: -9.81 })), false);
    assert.equal(m.isLargeMotion(motionSample({ hasGravity: true, gravityY: -1 })), false);
  });

  test('NoSensors_NeverTrigger', () => {
    const m = new MotionMonitor(TestSupport.params().safety);
    assert.equal(m.isLargeMotion(motionSample()), false);
  });
});

describe('SafetyMonitorTests', () => {
  const calm = t => safetyInput({ t, appActive: true, thermal: ThermalLevel.Nominal, orientation: DeviceOrientation.LandscapeLeft });
  const monitor = () => new SafetyMonitor(TestSupport.params(), DeviceOrientation.LandscapeLeft);

  test('Calm_Continues', () => {
    const m = monitor();
    for (let t = 0; t < 10; t += 0.5) assert.equal(m.update(calm(t)), AbortReason.None);
  });

  test('TwoFingerLongPress_Aborts', () => {
    const m = monitor();
    const i = calm(10);
    i.touchCount = 2;
    assert.equal(m.update(i), AbortReason.None);
    i.t = 11.9;
    assert.equal(m.update(i), AbortReason.None);
    i.t = 12.0;
    assert.equal(m.update(i), AbortReason.UserLongPress);
  });

  test('AppGoingToBackground_Aborts', () => {
    const i = calm(0);
    i.appActive = false;
    assert.equal(monitor().update(i), AbortReason.AppBackgrounded);
  });

  test('LargeMotion_Aborts', () => {
    const i = calm(0);
    i.motion = motionSample({ hasLinearAccel: true, linearAccelZ: 0.3 });
    assert.equal(monitor().update(i), AbortReason.DeviceMoved);
  });

  test('Thermal_SeriousOrAbove_Aborts', () => {
    for (const [level, expected] of [
      [ThermalLevel.Unknown, AbortReason.None],
      [ThermalLevel.Nominal, AbortReason.None],
      [ThermalLevel.Fair, AbortReason.None],
      [ThermalLevel.Serious, AbortReason.Thermal],
      [ThermalLevel.Critical, AbortReason.Thermal],
    ]) {
      const i = calm(0);
      i.thermal = level;
      assert.equal(monitor().update(i), expected, thermalName(level));
    }
  });

  test('OrientationChange_Aborts', () => {
    const i = calm(0);
    i.orientation = DeviceOrientation.LandscapeRight;
    assert.equal(monitor().update(i), AbortReason.OrientationChanged);
    i.orientation = DeviceOrientation.Other;
    assert.equal(monitor().update(i), AbortReason.OrientationChanged);
  });

  test('UnknownStartOrientation_IsNotChecked', () => {
    const m = new SafetyMonitor(TestSupport.params(), DeviceOrientation.Other);
    const i = calm(0);
    i.orientation = DeviceOrientation.LandscapeRight;
    assert.equal(m.update(i), AbortReason.None);
  });

  test('ThermalNames_Parse', () => {
    assert.equal(Thermal.parse('serious'), ThermalLevel.Serious);
    assert.equal(Thermal.parse(' Critical '), ThermalLevel.Critical);
    assert.throws(() => Thermal.parse('hot'), FormatError);
  });

  test('ThermalBlocksStart_FromSerious', () => {
    const p = TestSupport.params();
    assert.equal(SafetyMonitor.blocksStart(p, ThermalLevel.Unknown), false);
    assert.equal(SafetyMonitor.blocksStart(p, ThermalLevel.Fair), false);
    assert.equal(SafetyMonitor.blocksStart(p, ThermalLevel.Serious), true);
  });
});
