// 目の追跡（元: Tests/EditMode/TrackingTests.cs）。
//
// Unity 版の顔の検出と特徴点の推論（BlazeFace・ImageSampler・FaceTracker・FaceMesh.Decode・表情の入力の作り方）は、
// Web 版では MediaPipe Tasks Vision の FaceLandmarker が中で行うので移していない。そのため次のテストは移していない：
//   UprightAndSamplerTests の切り出し（ImageSampler）、RoiAndDetectionTests の Rotation・Transform・アンカー・Decode・TryBest・ToImage、
//   EyeMeasureTests の BlendshapeSubset と Decode、FaceTrackerTests のすべて。
// 代わりに、Web 版で使う部分（正立の変換、範囲の座標、MediaPipe の正規化座標からの変換、表情の値の並べ替え、同梱のモデルの確認）を確かめる。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TestSupport, near } from './TestSupport.js';
import { UprightTransform, FrameImage, PixelLayout } from '../Core/Tracking/FrameImage.js';
import { roi, RoiMath } from '../Core/Tracking/FaceRoi.js';
import { FaceLandmarks, FaceMesh, BlendshapeNames } from '../Core/Tracking/FaceMesh.js';
import { EyeMeasure } from '../Core/Tracking/EyeMeasure.js';
import { FrameRateMeter, StillEyeReport } from '../Core/Tracking/TrackingStats.js';
import { SyntheticEyeMotion } from '../Core/Tracking/SyntheticEyeMotion.js';
import { FaceModelInfo, TrackerInfo } from '../Core/Tracking/FaceModelInfo.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('UprightTransformTests', () => {
  /** 正立画像の画素 (i, j) の中心が、元の画像のどの画素の中心に当たるか。 */
  function sourcePixel(tf, i, j) {
    const { sx, sy } = tf.toSource(i + 0.5, j + 0.5);
    return [sx - 0.5, sy - 0.5];
  }

  test('Identity_KeepsPixels', () => {
    const tf = new UprightTransform(4, 2, 0, false, false);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4; i++) assert.deepEqual(sourcePixel(tf, i, j), [i, j]);
  });

  test('Rotation90_Mirror_AndBottomUpRows_MapToTheRightPixels', () => {
    const rot = new UprightTransform(4, 2, 90, false, false);
    assert.equal(rot.uprightWidth, 2);
    assert.equal(rot.uprightHeight, 4);
    // 時計回りに 90 度回すと、正立画像の (i, j) は元の (x = j, y = 1 − i)
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 2; i++) assert.deepEqual(sourcePixel(rot, i, j), [j, 1 - i]);

    const mirror = new UprightTransform(4, 2, 0, true, false);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4; i++) assert.deepEqual(sourcePixel(mirror, i, j), [3 - i, j]);

    const bottomUp = new UprightTransform(4, 2, 0, false, true);
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 4; i++) assert.deepEqual(sourcePixel(bottomUp, i, j), [i, 1 - j]);

    // 270 度：正立画像の (i, j) は元の (x = 3 − j, y = i)
    const r270 = new UprightTransform(4, 2, 270, false, false);
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 2; i++) assert.deepEqual(sourcePixel(r270, i, j), [3 - j, i]);
  });

  test('InvalidTransform_IsRejected', () => {
    assert.throws(() => new UprightTransform(0, 2), RangeError);
    assert.throws(() => new UprightTransform(4, 2, 45), RangeError);
    assert.equal(new UprightTransform(4, 2, -90).rotationCw, 270);
  });

  test('FrameImage_FromImageData_KeepsRgbaBytes', () => {
    const data = new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]);
    const img = FrameImage.fromImageData({ width: 2, height: 1, data });
    assert.equal(img.width, 2);
    assert.equal(img.height, 1);
    assert.equal(img.layout, PixelLayout.Rgba32);
    assert.deepEqual([...img.data], [...data]);
  });
});

describe('RoiTests', () => {
  /** Unity 版の RoiMath.ImageToRoi と同じ式（roiToImage の逆）。 */
  function imageToRoi(r, x, y, width, height) {
    const dx = (x - r.centerX) * width;
    const dy = (y - r.centerY) * height;
    const c = Math.cos(r.rotation), s = Math.sin(r.rotation);
    return { u: (dx * c + dy * s) / (r.width * width) + 0.5, v: (-dx * s + dy * c) / (r.height * height) + 0.5 };
  }

  test('RoiToImage_AndBack_RoundTrip_WithRotation', () => {
    const r = roi({ centerX: 0.4, centerY: 0.6, width: 0.3, height: 0.4, rotation: 0.7 });
    const { x, y } = RoiMath.roiToImage(r, 0.2, 0.9, 640, 480);
    const { u, v } = imageToRoi(r, x, y, 640, 480);
    near(u, 0.2, 1e-12);
    near(v, 0.9, 1e-12);
  });

  test('NormalizeRadians_WrapsIntoMinusPiToPi', () => {
    near(RoiMath.normalizeRadians(3 * Math.PI / 2), -Math.PI / 2, 1e-12);
    near(RoiMath.normalizeRadians(-3 * Math.PI / 2), Math.PI / 2, 1e-12);
    near(RoiMath.normalizeRadians(0.3), 0.3, 1e-12);
  });
});

/**
 * 正立画像の座標で、両目と虹彩を置いた特徴点。eyeOffset は虹彩の中心の目頭・目尻の中点からのずれ（px、画像の +x 向き）。
 * angleDeg だけ (cx, cy) を中心に回す。
 */
export function face(cx, cy, eyeOffset, angleDeg, irisR = 6) {
  const lm = new FaceLandmarks();
  const a = angleDeg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const set = (k, x, y, z = 0) => {
    lm.x[k] = cx + x * c - y * s;
    lm.y[k] = cy + x * s + y * c;
    lm.z[k] = z;
  };
  for (let k = 0; k < FaceLandmarks.Count; k++) set(k, 0, 0, 0);
  // 画像の左に MediaPipe の「右目」（鏡に映さない画像で対象者の右目）
  set(FaceMesh.RightEyeOuter, -60, 0); set(FaceMesh.RightEyeInner, -20, 0);
  set(FaceMesh.LeftEyeInner, 20, 0); set(FaceMesh.LeftEyeOuter, 60, 0);
  const iris = (idx, mx) => {
    const x = mx + eyeOffset;
    set(idx[0], x + irisR, 0); set(idx[1], x, -irisR); set(idx[2], x - irisR, 0); set(idx[3], x, irisR);
  };
  iris(FaceMesh.RightIris, -40);
  iris(FaceMesh.LeftIris, 40);
  set(FaceMesh.Forehead, 0, -80); set(FaceMesh.Chin, 0, 90);
  return lm;
}

describe('EyeMeasureTests', () => {
  test('Measure_GivesOffsetIrisWidthAndEyeWidth', () => {
    const lm = face(320, 240, 3, 0);
    const a = EyeMeasure.measure(lm, FaceMesh.RightEyeOuter, FaceMesh.RightEyeInner, FaceMesh.RightIris, 0.2);
    assert.equal(a.valid, true);
    near(a.offsetPx, 3.0, 1e-9);
    near(a.irisWidthPx, 12.0, 1e-9);
    near(a.eyeWidthPx, 40.0, 1e-9);
    near(a.blink, 0.2, 1e-12);
    const b = EyeMeasure.measure(lm, FaceMesh.LeftEyeOuter, FaceMesh.LeftEyeInner, FaceMesh.LeftIris, 0.1);
    near(b.offsetPx, 3.0, 1e-9);   // 左目も画像の +x 向きが正
  });

  for (const angle of [25.0, -40.0]) {
    test(`Measure_DoesNotChangeWhenTheHeadTilts(${angle})`, () => {
      const lm = face(300, 200, -4, angle);
      const a = EyeMeasure.measure(lm, FaceMesh.RightEyeOuter, FaceMesh.RightEyeInner, FaceMesh.RightIris, NaN);
      near(a.offsetPx, -4.0, 1e-9);
      near(a.irisWidthPx, 12.0, 1e-9);
      assert.ok(Number.isNaN(a.blink));
    });
  }

  test('Measure_IsInvalidWhenTheCornersCoincide', () => {
    const lm = face(300, 200, 0, 0);
    lm.x[FaceMesh.RightEyeInner] = lm.x[FaceMesh.RightEyeOuter];
    lm.y[FaceMesh.RightEyeInner] = lm.y[FaceMesh.RightEyeOuter];
    assert.equal(EyeMeasure.measure(lm, FaceMesh.RightEyeOuter, FaceMesh.RightEyeInner, FaceMesh.RightIris, 0).valid, false);
  });

  /** 立体の点を回す。yaw は鼻が画像の右へ、pitch は上へ、roll は画像の上で時計回り。 */
  function pose(yawDeg, pitchDeg, rollDeg) {
    const lm = new FaceLandmarks();
    const pts = new Map([
      [FaceMesh.RightEyeOuter, [-40.0, 0, 0]], [FaceMesh.LeftEyeOuter, [40.0, 0, 0]],
      [FaceMesh.Forehead, [0.0, -70, 10]], [FaceMesh.Chin, [0.0, 80, 10]],
    ]);
    const y = yawDeg * Math.PI / 180, p = pitchDeg * Math.PI / 180, r = rollDeg * Math.PI / 180;
    for (const [key, [px, py, pz]] of pts) {
      const x1 = px * Math.cos(y) - pz * Math.sin(y), z1 = px * Math.sin(y) + pz * Math.cos(y);
      const y2 = py * Math.cos(p) + z1 * Math.sin(p), z2 = -py * Math.sin(p) + z1 * Math.cos(p);
      const x3 = x1 * Math.cos(r) - y2 * Math.sin(r), y3 = x1 * Math.sin(r) + y2 * Math.cos(r);
      lm.x[key] = 300 + x3;
      lm.y[key] = 200 + y3;
      lm.z[key] = z2;
    }
    return lm;
  }

  test('HeadPose_RecoversYawPitchAndRoll', () => {
    let h = EyeMeasure.headPose(pose(0, 0, 0));
    near(h.yawDeg, 0.0, 1e-9); near(h.pitchDeg, 0.0, 1e-9); near(h.rollDeg, 0.0, 1e-9);
    h = EyeMeasure.headPose(pose(15, 0, 0));
    near(h.yawDeg, 15.0, 1e-9); near(h.pitchDeg, 0.0, 1e-9); near(h.rollDeg, 0.0, 1e-9);
    h = EyeMeasure.headPose(pose(0, 10, 0));
    near(h.yawDeg, 0.0, 1e-9); near(h.pitchDeg, 10.0, 1e-9);
    h = EyeMeasure.headPose(pose(0, 0, 20));
    near(h.yawDeg, 0.0, 1e-9); near(h.rollDeg, 20.0, 1e-9);
    h = EyeMeasure.headPose(pose(-25, 0, 0));
    near(h.yawDeg, -25.0, 1e-9);
  });

  test('ToSample_UsesBlendshapeBlinkPerEye_AndFaceCenter', () => {
    const lm = face(320, 240, 2, 0);
    const bs = new Float32Array(52);
    bs[FaceMesh.EyeBlinkRight] = 0.7;
    bs[FaceMesh.EyeBlinkLeft] = 0.2;
    const s = EyeMeasure.toSample(1.5, lm, bs, 640, 480);
    assert.equal(s.faceFound, true);
    near(s.t, 1.5, 1e-12);
    near(s.eyeA.blink, 0.7, 1e-6);   // eyeA は MediaPipe の「右」
    near(s.eyeB.blink, 0.2, 1e-6);
    near(s.eyeA.offsetPx, 2.0, 1e-9);
    assert.ok(s.faceCenterX > 0.0);
    assert.ok(s.faceCenterX < 1.0);
    const none = EyeMeasure.toSample(2.0, lm, null, 640, 480);
    assert.ok(Number.isNaN(none.eyeA.blink));
    assert.equal(EyeMeasure.noFace(3.0).faceFound, false);
  });

  test('FromNormalized_UsesPixelsAndWidthForDepth', () => {
    // MediaPipe JS の正規化座標（x・y は 0〜1、z は幅で割った値）から、Unity 版と同じピクセル座標にする
    const src = face(320, 240, 3, 10);
    const points = [];
    for (let i = 0; i < FaceLandmarks.Count; i++) points.push({ x: src.x[i] / 640, y: src.y[i] / 480, z: src.z[i] / 640 });
    points[5].z = 0.01;
    const lm = FaceLandmarks.fromNormalized(points, 640, 480);
    for (let i = 0; i < FaceLandmarks.Count; i++) {
      near(lm.x[i], src.x[i], 1e-9);
      near(lm.y[i], src.y[i], 1e-9);
    }
    near(lm.z[5], 6.4, 1e-12);
    const a = EyeMeasure.measure(lm, FaceMesh.RightEyeOuter, FaceMesh.RightEyeInner, FaceMesh.RightIris, 0);
    near(a.offsetPx, 3.0, 1e-9);
    assert.throws(() => FaceLandmarks.fromNormalized(points.slice(0, 468), 640, 480), RangeError);
  });

  test('BlendshapeArray_PutsScoresInMediaPipeOrder', () => {
    assert.equal(BlendshapeNames.length, 52);
    assert.equal(BlendshapeNames[FaceMesh.EyeBlinkLeft], 'eyeBlinkLeft');
    assert.equal(BlendshapeNames[FaceMesh.EyeBlinkRight], 'eyeBlinkRight');
    const arr = FaceMesh.blendshapeArray({
      categories: [
        { index: 10, score: 0.8, categoryName: 'eyeBlinkRight' },
        { score: 0.3, categoryName: 'eyeBlinkLeft' },          // 番号がなければ名前で探す
      ],
    });
    near(arr[FaceMesh.EyeBlinkRight], 0.8, 1e-6);
    near(arr[FaceMesh.EyeBlinkLeft], 0.3, 1e-6);
    assert.ok(Number.isNaN(arr[0]));
    assert.equal(FaceMesh.blendshapeArray(undefined), null);
    assert.equal(FaceMesh.blendshapeArray({ categories: [] }), null);
  });
});

describe('TrackingStatsTests', () => {
  test('FrameRateMeter_CountsDroppedFrames', () => {
    const m = new FrameRateMeter(60);
    m.add(0); m.add(1 / 60.0); m.add(2 / 60.0);
    m.add(5 / 60.0);                 // 2コマ落ちた
    m.add(5 / 60.0);                 // 同じ時刻は数えない
    assert.equal(m.frames, 4);
    assert.equal(m.dropped, 2);
    near(m.dropRatio, 2.0 / 6, 1e-12);
    near(m.fps, 3 / (5 / 60.0), 1e-9);
    m.add(5 / 60.0 + 3.0);             // 3 秒の途切れは落ちたコマに数えない
    assert.equal(m.dropped, 2);
    assert.equal(m.breaks, 1);
    assert.equal(m.frames, 5);
  });

  function synthetic(start, end) {
    const gen = new SyntheticEyeMotion();
    const list = [];
    for (let t = start; t < end; t += 1 / 60.0) list.push(gen.sample(t));
    return list;
  }

  test('StillEyes_GiveSmallSpread_AndNearZeroSlowPhase', () => {
    const p = TestSupport.params();
    const r = StillEyeReport.compute(synthetic(0.1, 5.9), p, 5.5, 60);
    assert.ok(r.validRatio > 0.9);
    near(r.positionSdDeg, 0.15, 0.05);
    assert.ok(Math.abs(r.spvDegPerSec) < 0.5);
    near(r.medianIrisPx, 30.0, 1e-9);
    assert.ok(r.spvNoiseDegPerSec(5.5, 60) < 0.05);
  });

  test('SyntheticNystagmus_GivesTheSlowPhaseSpeed', () => {
    const p = TestSupport.params();
    const r = StillEyeReport.compute(synthetic(6.0, 11.9), p, 5.5, 60);
    near(r.spvDegPerSec, 10.0, 1.5);
    assert.ok(r.quickPhases >= 5);
    const left = StillEyeReport.compute(synthetic(12.0, 17.9), p, 5.5, 60);
    near(left.spvDegPerSec, -10.0, 1.5);
  });

  test('SyntheticMotion_IsDeterministic', () => {
    const a = new SyntheticEyeMotion().sample(3.21);
    const b = new SyntheticEyeMotion().sample(3.21);
    assert.equal(a.eyeA.offsetPx, b.eyeA.offsetPx);
  });
});

/** 格納だけ（圧縮なし）の ZIP の中身を名前ごとに取り出す（同梱のモデルの確認用）。 */
function storedEntries(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  assert.ok(eocd >= 0);
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = Buffer.from(bytes.subarray(p + 46, p + 46 + nlen)).toString('utf8');
    assert.equal(method, 0, name + ' は格納だけのはず');
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    out.set(name, bytes.subarray(start, start + size));
    p += 46 + nlen + elen + clen;
  }
  return out;
}

const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

describe('FaceModelFileTests', () => {
  test('ModelBundle_MatchesTheRecordedSizeAndSha256', () => {
    const bytes = fs.readFileSync(path.join(repoRoot, FaceModelInfo.BundlePath));
    assert.equal(bytes.length, FaceModelInfo.BundleSize);
    assert.equal(sha256(bytes), FaceModelInfo.BundleSha256);
  });

  test('ModelBundle_HoldsTheSameTfliteFilesAsTheUnityVersion', () => {
    const entries = storedEntries(new Uint8Array(fs.readFileSync(path.join(repoRoot, FaceModelInfo.BundlePath))));
    for (const f of FaceModelInfo.Files) {
      const data = entries.get(f.name);
      assert.ok(data, f.name);
      assert.equal(data.length, f.size, f.name);
      assert.equal(sha256(data), f.sha256, f.name);
    }
  });

  test('TrackerLibrary_IsTheRecordedVersion', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, TrackerInfo.LibraryPath, 'package.json'), 'utf8'));
    assert.equal(pkg.name, TrackerInfo.Library);
    assert.equal(pkg.version, TrackerInfo.LibraryVersion);
    for (const f of ['vision_bundle.mjs', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm', 'LICENSE', 'NOTICE'])
      assert.ok(fs.existsSync(path.join(repoRoot, TrackerInfo.LibraryPath, f)), f);
  });
});
