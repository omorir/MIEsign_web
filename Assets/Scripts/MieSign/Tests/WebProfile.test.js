// Web 版の端末プロファイル（画面の大きさの設定から作る、その場の枠。元: Tests/EditMode/WebProfileTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near } from './TestSupport.js';
import { WebCanvasProfile } from '../Core/Device/WebCanvasProfile.js';
import { StimulusGeometry } from '../Core/Stimulus/StimulusGeometry.js';
import { roundHalfEven } from '../Core/Util/MathUtil.js';

const side = () => TestSupport.profiles().matchMarker(WebCanvasProfile.SideCameraMarker);
const top = () => TestSupport.profiles().matchMarker(WebCanvasProfile.TopCameraMarker);

describe('WebProfileTests', () => {
  test('WebTemplates_FollowTheReferenceDevices_AndArePracticeOnly', () => {
    const set = TestSupport.profiles();
    assert.equal(set.match(WebCanvasProfile.SideCameraMarker), null, '印は機種IDとしては当てはめない');
    assert.equal(set.match(WebCanvasProfile.TopCameraMarker), null);
    for (const p of [side(), top()]) {
      assert.ok(p);
      assert.equal(p.family, 'Web');
      assert.equal(p.trackingVerified, false, '左右の対応を確かめるまで練習だけ');
      assert.equal(p.isDevelopment, false);
    }
    assert.equal(side().expectedFaceAngleAxis, 'yaw');
    assert.equal(top().expectedFaceAngleAxis, 'pitch');
    // 基準の機種（iPhone 17 Pro と iPad）と同じ画面の実寸・距離・顔の幅
    const iphone = set.findById('iphone-17-pro');
    const ipad = set.findById('ipad-11in-landscape-top-camera');
    near(side().displayWidthCm, iphone.displayWidthCm, 1e-9);
    near(side().displayHeightCm, iphone.displayHeightCm, 1e-9);
    near(side().distanceNominalCm, iphone.distanceNominalCm, 1e-9);
    near(side().cameraOffsetXCm, iphone.cameraOffsetXCm, 1e-9);
    near(side().faceWidthDeg, iphone.faceWidthDeg, 1e-9);
    near(top().displayWidthCm, ipad.displayWidthCm, 1e-9);
    near(top().displayHeightCm, ipad.displayHeightCm, 1e-9);
    near(top().distanceNominalCm, ipad.distanceNominalCm, 1e-9);
    near(top().cameraOffsetYCm, ipad.cameraOffsetYCm, 1e-9);
    near(top().faceWidthDeg, ipad.faceWidthDeg, 1e-9);
    assert.equal(TestSupport.devProfiles().matchMarker(WebCanvasProfile.TopCameraMarker), null);
  });

  test('LargeCanvas_UsesTheReferenceScreenSizeAndDistance', () => {
    const t = top();
    const p = WebCanvasProfile.create(t, 34.0, 19.0); // ノートパソコンの全画面
    near(WebCanvasProfile.scale(t, 34.0, 19.0), 1.0, 1e-12);
    near(p.displayWidthCm, t.displayWidthCm, 1e-9, '映像は基準の画面と同じ実寸の範囲に出す');
    near(p.displayHeightCm, t.displayHeightCm, 1e-9);
    near(p.distanceNominalCm, t.distanceNominalCm, 1e-9);
    near(p.distanceMinCm, t.distanceMinCm, 1e-9);
    near(p.distanceMaxCm, t.distanceMaxCm, 1e-9);
    // カメラは、キャンバスの上の端から基準の機種と同じだけ上
    const gap = t.cameraOffsetYCm - t.displayHeightCm * 0.5;
    near(p.cameraOffsetYCm, 19.0 * 0.5 + gap, 1e-9);
    near(p.cameraOffsetXCm, 0.0, 1e-9);
    near(p.expectedFaceAngleMinDeg, Math.atan2(p.cameraOffsetYCm, p.distanceMaxCm) * 180 / Math.PI, 1e-9);
    near(p.expectedFaceAngleMaxDeg, Math.atan2(p.cameraOffsetYCm, p.distanceMinCm) * 180 / Math.PI, 1e-9);
    assert.notEqual(p, t);
    near(t.displayWidthCm, top().displayWidthCm, 1e-9, '枠そのものは書き換えない');
  });

  test('SmallCanvas_ShrinksTheAreaAndTheDistanceTogether', () => {
    const t = side();
    const w = 12.0, h = 5.5; // 横向きのスマートフォン（ブラウザの表示で画面が少し狭い）
    const p = WebCanvasProfile.create(t, w, h);
    const s = Math.min(w / t.displayWidthCm, h / t.displayHeightCm);
    assert.ok(s < 1.0);
    near(WebCanvasProfile.scale(t, w, h), s, 1e-12);
    near(p.displayWidthCm, t.displayWidthCm * s, 1e-9);
    near(p.displayHeightCm, t.displayHeightCm * s, 1e-9);
    near(p.distanceNominalCm, t.distanceNominalCm * s, 1e-9);
    near(p.distanceMinCm, t.distanceMinCm * s, 1e-9);
    near(p.distanceMaxCm, t.distanceMaxCm * s, 1e-9);
    assert.ok(p.displayWidthCm <= w + 1e-9);
    assert.ok(p.displayHeightCm <= h + 1e-9);
    near(p.horizontalFieldDeg(p.distanceNominalCm), t.horizontalFieldDeg(t.distanceNominalCm), 1e-9, '画面の視角は基準の機種と同じ');
    // カメラは画面の横。キャンバスの端から基準の機種と同じだけ内側（画面の中のカメラ）
    const gap = Math.abs(t.cameraOffsetXCm) - t.displayWidthCm * 0.5;
    near(p.cameraOffsetXCm, w * 0.5 + gap, 1e-9);
    near(p.cameraOffsetYCm, t.cameraOffsetYCm, 1e-9);
    near(p.minIrisWidthPx, t.minIrisWidthPx, 1e-9);
    near(p.faceWidthDeg, t.faceWidthDeg, 1e-9);
  });

  test('StimulusGeometry_OnTheWeb_MatchesTheReferenceDeviceInDegrees', () => {
    const prm = TestSupport.params();
    const pxPerCm = 45.0; // 画面の大きさの設定で測った値（例）
    for (const [t, w, h] of [[top(), 34.0, 19.0], [top(), 20.0, 12.0], [side(), 12.0, 5.5], [side(), 15.5, 7.0]]) {
      const p = WebCanvasProfile.create(t, w, h);
      const aw = roundHalfEven(p.displayWidthCm * pxPerCm), ah = roundHalfEven(p.displayHeightCm * pxPerCm);
      const g = StimulusGeometry.compute(prm, p, aw, ah, p.distanceNominalCm);
      const rw = roundHalfEven(t.displayWidthCm * pxPerCm), rh = roundHalfEven(t.displayHeightCm * pxPerCm);
      const r = StimulusGeometry.compute(prm, t, rw, rh, t.distanceNominalCm);
      near(g.faceWidthDeg, r.faceWidthDeg, 1e-9, t.id);
      near(g.fieldWidthDeg, r.fieldWidthDeg, 1e-6, t.id);
      near(g.gratingPeriodDeg, r.gratingPeriodDeg, 0.02, t.id);
      near(g.faceEdgeTargetDeg, r.faceEdgeTargetDeg, 0.02, t.id);
    }
  });

  test('InvalidCanvas_IsRejected', () => {
    assert.throws(() => WebCanvasProfile.create(top(), 0, 10), RangeError);
    assert.throws(() => WebCanvasProfile.create(top(), 10, NaN), RangeError);
    assert.throws(() => WebCanvasProfile.create(top(), Infinity, 10), RangeError);
    assert.throws(() => WebCanvasProfile.create(null, 10, 10), TypeError);
  });
});
