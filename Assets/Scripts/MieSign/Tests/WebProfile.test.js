// Web 版の端末プロファイル（画面の大きさの設定から作る、その場の枠。元: Tests/EditMode/WebProfileTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { TestSupport, near } from './TestSupport.js';
import { WebCanvasProfile } from '../Core/Device/WebCanvasProfile.js';
import { StimulusGeometry } from '../Core/Stimulus/StimulusGeometry.js';
import { StimulusSafety } from '../Core/Stimulus/StimulusSafety.js';
import { SetupCheck, SetupItem, setupInput } from '../Core/Flow/SetupCheck.js';
import { StimulusMode } from '../Core/Models/Enums.js';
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
    near(p.areaScale, 1.0, 1e-12);
    // カメラは、キャンバスの上の端から基準の機種と同じだけ上
    const gap = t.cameraOffsetYCm - t.displayHeightCm * 0.5;
    near(p.cameraOffsetYCm, 19.0 * 0.5 + gap, 1e-9);
    near(p.cameraOffsetXCm, 0.0, 1e-9);
    near(p.expectedFaceAngleMinDeg, Math.atan2(p.cameraOffsetYCm, p.distanceMaxCm) * 180 / Math.PI, 1e-9);
    near(p.expectedFaceAngleMaxDeg, Math.atan2(p.cameraOffsetYCm, p.distanceMinCm) * 180 / Math.PI, 1e-9);
    assert.notEqual(p, t);
    near(t.displayWidthCm, top().displayWidthCm, 1e-9, '枠そのものは書き換えない');
  });

  test('SmallCanvas_ShrinksOnlyTheArea_AndKeepsTheDistance', () => {
    const t = side();
    const w = 12.0, h = 5.5; // 横向きのスマートフォン（ブラウザの表示で画面が少し狭い）
    const p = WebCanvasProfile.create(t, w, h);
    const s = Math.min(w / t.displayWidthCm, h / t.displayHeightCm);
    assert.ok(s < 1.0);
    near(WebCanvasProfile.scale(t, w, h), s, 1e-12);
    near(p.areaScale, s, 1e-12);
    near(p.displayWidthCm, t.displayWidthCm * s, 1e-9);
    near(p.displayHeightCm, t.displayHeightCm * s, 1e-9);
    assert.ok(p.displayWidthCm <= w + 1e-9);
    assert.ok(p.displayHeightCm <= h + 1e-9);
    // 置く距離は基準の機種のまま（近づけすぎないと位置合わせが通らない、ということがないように）
    near(p.distanceNominalCm, t.distanceNominalCm, 1e-9);
    near(p.distanceMinCm, t.distanceMinCm, 1e-9);
    near(p.distanceMaxCm, t.distanceMaxCm, 1e-9);
    // 見える範囲だけが狭くなる
    near(p.horizontalFieldDeg(p.distanceNominalCm), 2 * Math.atan2(t.displayWidthCm * s * 0.5, t.distanceNominalCm) * 180 / Math.PI, 1e-9);
    assert.ok(p.horizontalFieldDeg(p.distanceNominalCm) < t.horizontalFieldDeg(t.distanceNominalCm));
    // カメラは画面の横。キャンバスの端から基準の機種と同じだけ内側（画面の中のカメラ）
    const gap = Math.abs(t.cameraOffsetXCm) - t.displayWidthCm * 0.5;
    near(p.cameraOffsetXCm, w * 0.5 + gap, 1e-9);
    near(p.cameraOffsetYCm, t.cameraOffsetYCm, 1e-9);
    near(p.expectedFaceAngleMinDeg, Math.atan2(p.cameraOffsetXCm, t.distanceMaxCm) * 180 / Math.PI, 1e-9);
    near(p.expectedFaceAngleMaxDeg, Math.atan2(p.cameraOffsetXCm, t.distanceMinCm) * 180 / Math.PI, 1e-9);
    near(p.minIrisWidthPx, t.minIrisWidthPx, 1e-9);
    near(p.faceWidthDeg, t.faceWidthDeg, 1e-9);
    near(t.areaScale, 1.0, 1e-12, '枠そのものは書き換えない');
  });

  test('StimulusGeometry_OnTheWeb_KeepsStripeWidthSpeedAndFlickerOfTheReferenceDevice', () => {
    const prm = TestSupport.params();
    const pxPerCm = 45.0; // 画面の大きさの設定で測った値（例）
    for (const [t, w, h] of [[top(), 34.0, 19.0], [top(), 20.0, 12.0], [side(), 12.0, 5.5], [side(), 15.5, 7.0], [side(), 9.0, 4.2]]) {
      const p = WebCanvasProfile.create(t, w, h);
      const aw = roundHalfEven(p.displayWidthCm * pxPerCm), ah = roundHalfEven(p.displayHeightCm * pxPerCm);
      const g = StimulusGeometry.compute(prm, p, aw, ah, p.distanceNominalCm);
      const rw = roundHalfEven(t.displayWidthCm * pxPerCm), rh = roundHalfEven(t.displayHeightCm * pxPerCm);
      const r = StimulusGeometry.compute(prm, t, rw, rh, t.distanceNominalCm);
      const label = t.id + ' ' + w + '×' + h;
      near(g.distanceCm, r.distanceCm, 1e-9, label);
      near(g.pixelsPerDeg, r.pixelsPerDeg, 0.05, label); // 範囲を画素に丸める分だけずれる
      // 縞1組の幅・速さ・1か所の明暗の入れ替わりの回数は基準の機種と同じ
      near(g.gratingPeriodDeg, r.gratingPeriodDeg, 0.02, label);
      near(g.gratingSpeedPxPerSec, r.gratingSpeedPxPerSec, 0.6, label);
      near(g.gratingTemporalHz, r.gratingTemporalHz, 0.01, label);
      near(g.faceWidthDeg, r.faceWidthDeg, 1e-9, label);
      // 組数は見える範囲の分だけ（5 組を超えない）
      near(g.gratingPairs, prm.stimulus.grating.pairsAcrossWidth * p.areaScale, 1e-9, label);
      assert.ok(g.gratingPairs <= prm.stimulus.grating.maxPairsAcrossWidth + 1e-9, label);
      // 見える範囲と顔の動く範囲は、基準の機種と同じか狭い
      assert.ok(g.fieldWidthDeg <= r.fieldWidthDeg + 1e-6, label);
      assert.ok(g.faceEdgeTargetDeg <= r.faceEdgeTargetDeg + 0.02, label);
      if (p.areaScale >= 1) near(g.fieldWidthDeg, r.fieldWidthDeg, 1e-6, label);
      // 安全の条件（S-02 組数・S-03 明暗の入れ替わり）を満たす
      assert.deepEqual(StimulusSafety.check(prm, g, StimulusMode.Grating), [], label);
    }
  });

  test('SetupOnASmallPhoneCanvas_PassesTheDistanceAtTheReferenceDistance', () => {
    // 横向きのスマートフォンで、ブラウザの表示のために画面が狭い（iPhone の Safari など）
    const p = WebCanvasProfile.create(side(), 12.4, 5.5);
    assert.ok(p.areaScale < 0.9);
    const at = (distanceCm, irisWidthPx) => {
      const c = new SetupCheck(TestSupport.params(), p);
      c.update(0, setupInput({ faceFound: true, eyeAValid: true, eyeBValid: true, faceCenterX: 0.5, faceCenterY: 0.5, distanceCm, irisWidthPx }));
      return c;
    };
    assert.equal(at(27.5, 35).passed(SetupItem.Distance), true, '基準の機種と同じ距離（顔が点線の枠にほぼ収まる）で通る');
    assert.equal(at(25.0, 38).passed(SetupItem.Distance), true);
    assert.equal(at(30.0, 32).passed(SetupItem.Distance), true);
    const near22 = at(22.0, 44);
    assert.equal(near22.passed(SetupItem.Distance), false, '近づけすぎ');
    assert.equal(near22.hint(SetupItem.Distance), 'もう少し離してください');
    assert.equal(at(33.0, 29).hint(SetupItem.Distance), 'もう少し近づけてください');
  });

  test('InvalidCanvas_IsRejected', () => {
    assert.throws(() => WebCanvasProfile.create(top(), 0, 10), RangeError);
    assert.throws(() => WebCanvasProfile.create(top(), 10, NaN), RangeError);
    assert.throws(() => WebCanvasProfile.create(top(), Infinity, 10), RangeError);
    assert.throws(() => WebCanvasProfile.create(null, 10, 10), TypeError);
  });
});
