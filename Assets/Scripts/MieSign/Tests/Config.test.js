// パラメータと端末プロファイルの読み込み（元: Tests/EditMode/ConfigTests.cs）。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TestSupport, near } from './TestSupport.js';
import { parseJson, asString } from '../Core/Json/JsonValue.js';
import { ParamsParser, ConfigException } from '../Core/Params/ParamsParser.js';
import { DeviceProfileSet } from '../Core/Device/DeviceProfile.js';
import { DeviceOrientation } from '../Core/Models/Enums.js';

describe('ParamsTests', () => {
  test('ActiveManifest_PointsToExistingFiles', () => {
    const manifest = parseJson(TestSupport.readConfig('active.json'));
    assert.equal(asString(manifest.params), TestSupport.ParamsFile);
    assert.equal(asString(manifest.deviceProfiles), TestSupport.ProfilesFile);
    assert.equal(asString(manifest.developmentProfiles), TestSupport.DevProfilesFile);
    for (const key of ['params', 'deviceProfiles', 'developmentProfiles'])
      assert.ok(fs.existsSync(path.join(TestSupport.ConfigDir, asString(manifest[key]))), key);
  });

  test('Loads_V11_WithFixedValuesFromProposal', () => {
    const p = ParamsParser.parse(TestSupport.readConfig(TestSupport.ParamsV11File));
    assert.equal(p.version, '1.1.0');
    assert.equal(p.handheld, null, 'v1.1.0 には手持ちの練習の値がない');
    assert.equal(p.fixed.leftTrials, 10);
    assert.equal(p.fixed.rightTrials, 10);
    assert.equal(p.fixed.blankTrials, 10);
    assert.equal(p.fixed.totalTrials, 30);
    assert.equal(p.fixed.trialDurationSec, 8.0);
    assert.equal(p.fixed.preGraySec, 2.0);
    assert.equal(p.fixed.stimulusSec, 6.0);
    assert.equal(p.fixed.directionalTrials, 20);
    assert.equal(p.fixed.sessionMatchThreshold, 15);
    assert.equal(p.fixed.seriesMaxValidSessions, 5);
    assert.equal(p.fixed.seriesRequiredMatchedSessions, 2);
    assert.equal(p.session.minValidDirectionalTrials, 16);
    assert.equal(p.series.minIntervalHours, 2.0);
    assert.equal(p.series.windowDays, 7.0);
    assert.equal(p.series.maxSessionsPerDay, 4);
    assert.equal(p.session.maxSessionDurationSec, 600.0);
    assert.equal(p.window.oknStartAfterOnsetSec, 0.5);
    assert.equal(p.minValidFrameRatio, 0.7);
    assert.equal(p.safety.maxFlashesPerSec, 3.0);
    assert.equal(p.safety.abortToGrayWithinSec, 0.5);
    assert.equal(p.stimulus.grating.pairsAcrossWidth, 5);
    assert.equal(p.stimulus.graySrgb, 0.5);
    assert.equal(p.pursuit.fallbackMinDisplacementDeg, 4.5);
    assert.equal(p.okn.fallbackSlowPhaseVelocityDegPerSec, 3.0);
  });

  test('Loads_V12_AsV11PlusHandheld', () => {
    // v1.2.0 は v1.1.0 の値を変えずに handheld を加えた版（判定・安全の値は同じ）
    const v11 = parseJson(TestSupport.readConfig(TestSupport.ParamsV11File));
    const v12 = parseJson(TestSupport.readConfig(TestSupport.ParamsFile));
    const changed = new Set(['version', 'notes', 'addedIn12', 'handheld']);
    for (const key of new Set([...Object.keys(v11), ...Object.keys(v12)]))
      if (!changed.has(key)) assert.deepEqual(v12[key], v11[key], key);
    assert.deepEqual(v12.addedIn12, ['handheld']);
    const p = TestSupport.params();
    assert.equal(p.version, '1.2.0');
    assert.deepEqual(p.handheld, {
      setupWindowSec: 0.5, setupMaxMeanRotationDegPerSec: 6.0, setupMaxMeanLinearAccelG: 0.05, largeShakeMedianRotationDegPerSec: 3.0,
    });
    assert.deepEqual(p.safety, ParamsParser.parse(TestSupport.readConfig(TestSupport.ParamsV11File)).safety, '大きく動いたときの中止の基準は変えない');
  });

  test('BothParamFilesAreListedForTheWeb', () => {
    const list = parseJson(TestSupport.readConfig('files.json')).files;
    for (const f of [TestSupport.ParamsFile, TestSupport.ParamsV11File, TestSupport.ProfilesFile, TestSupport.DevProfilesFile, 'active.json'])
      assert.ok(list.includes(f), f);
  });

  for (const [key, value, why] of [
    ['maxMeanRotationDegPerSec', '2', '端末の固定の基準（毎秒3度）より厳しい'],
    ['maxMeanLinearAccelG', '0.01', '端末の固定の基準（0.02g）より厳しい'],
    ['maxMeanRotationDegPerSec', '31', '範囲の外'],
    ['windowSec', '5', '範囲の外'],
  ]) {
    test(`HandheldOutOfRange_StopsLoading(${key}, ${value})`, () => {
      const json = TestSupport.replaceNumber(TestSupport.readConfig(TestSupport.ParamsFile), key, value);
      assert.throws(() => ParamsParser.parse(json), ConfigException, why);
    });
  }

  test('HandheldLooserThanTheMotionAbort_StopsLoading', () => {
    let json = TestSupport.replaceNumber(TestSupport.readConfig(TestSupport.ParamsFile), 'rotationRateDegPerSec', '20');
    json = TestSupport.replaceNumber(json, 'maxMeanRotationDegPerSec', '25');
    assert.throws(() => ParamsParser.parse(json), /大きく動いたときの中止の基準/);
  });

  test('HandheldWithAMissingKey_StopsLoading', () => {
    const json = TestSupport.readConfig(TestSupport.ParamsFile).split('"largeShakeMedianRotationDegPerSec"').join('"largeShakeX"');
    assert.throws(() => ParamsParser.parse(json), ConfigException);
  });

  for (const [key, value] of [
    ['stimulusSec', '5.0'], ['preGraySec', '1.0'], ['trialDurationSec', '7.0'], ['sessionMatchThreshold', '14'],
    ['directionalTrials', '18'], ['seriesMaxValidSessions', '6'], ['seriesRequiredMatchedSessions', '3'], ['left', '11'],
  ]) {
    test(`FixedValueChanged_StopsLoading(${key}, ${value})`, () => {
      const json = TestSupport.replaceNumber(TestSupport.readConfig(TestSupport.ParamsFile), key, value);
      assert.throws(() => ParamsParser.parse(json), ConfigException);
    });
  }

  for (const [key, value] of [
    ['minValidDirectionalTrials', '13'], ['minValidDirectionalTrials', '19'], ['speedDegPerSec', '25'], ['michelsonContrast', '1.2'],
    ['lightDarkPairsAcrossWidth', '6'], ['maxFlashesPerSec', '4'], ['maxSessionDurationSec', '700'], ['maxSessionsPerDay', '5'],
    ['minValidFrameRatio', '0.5'],
  ]) {
    test(`OutOfDesignRange_StopsLoading(${key}, ${value})`, () => {
      const json = TestSupport.replaceNumber(TestSupport.readConfig(TestSupport.ParamsFile), key, value);
      assert.throws(() => ParamsParser.parse(json), ConfigException);
    });
  }

  test('InsideDesignRange_Loads', () => {
    const json = TestSupport.replaceNumber(TestSupport.readConfig(TestSupport.ParamsFile), 'minValidDirectionalTrials', '18');
    assert.equal(ParamsParser.parse(json).session.minValidDirectionalTrials, 18);
  });

  test('MissingKey_StopsLoading', () => {
    const json = TestSupport.readConfig(TestSupport.ParamsFile).split('"minValidFrameRatio"').join('"minValidFrameRatioX"');
    assert.throws(() => ParamsParser.parse(json), ConfigException);
  });
});

describe('DeviceProfileTests', () => {
  test('Loads_V13', () => {
    const set = TestSupport.profiles();
    assert.equal(set.version, '1.3.0');
    assert.ok(set.findById('web-side-camera'));
    assert.ok(set.findById('web-top-camera'));
    assert.ok(set.findById('android-phone-6.3in'));
    assert.ok(set.findById('iphone-17-pro'));
    assert.ok(set.findById('ipad-11in-landscape-top-camera'));
  });

  test('UnregisteredModel_HasNoProfile', () => {
    const set = TestSupport.profiles();
    assert.equal(set.match('iPhone18,1'), null, 'モデル識別子は実機で確かめるまで登録しない');
    assert.equal(set.match(''), null);
    assert.equal(set.match(null), null);
  });

  test('AndroidGenericProfile_IsUsedOnlyAsAFallback', () => {
    const set = TestSupport.profiles();
    assert.equal(set.match('Google Pixel 9'), null, '汎用の枠は機種IDとしては当てはめない（Android のときだけ使う）');
    assert.equal(set.match('*android*'), null, 'ワイルドカードは機種IDとして当てはめない');
    const p = set.matchAndroidGeneric();
    assert.ok(p);
    assert.equal(p.id, 'android-phone-6.3in');
    assert.equal(p.family, 'Android');
    assert.equal(p.trackingVerified, false, '左右の対応を確かめるまで練習だけ');
    assert.equal(p.isDevelopment, false);
    near(p.displayWidthCm, 14.59, 1e-9);
    near(p.displayHeightCm, 6.57, 1e-9);
    assert.equal(TestSupport.devProfiles().matchAndroidGeneric(), null);
  });

  test('DevelopmentProfile_IsPracticeOnlyAndUnverified', () => {
    const dev = TestSupport.devProfiles();
    assert.equal(dev.match('*editor*'), null, 'ワイルドカードは機種IDとして当てはめない');
    const p = dev.matchEditor();
    assert.ok(p);
    assert.equal(p.id, 'editor-webcam');
    assert.equal(p.practiceOnly, true);
    assert.equal(p.isDevelopment, true);
    assert.equal(p.trackingVerified, false);
  });

  test('SubjectRightSign_DefaultsToMinusOneAndUnverified', () => {
    for (const p of TestSupport.profiles().profiles) {
      assert.equal(p.subjectRightSign(DeviceOrientation.LandscapeLeft), -1, p.id);
      assert.equal(p.subjectRightSign(DeviceOrientation.LandscapeRight), -1, p.id);
      assert.equal(p.trackingVerified, false, p.id + '：V-01 で確かめるまで false');
    }
  });

  test('ZeroSign_StopsLoading', () => {
    const json = TestSupport.replaceNumber(TestSupport.readConfig(TestSupport.ProfilesFile), 'landscapeLeft', '0');
    assert.throws(() => DeviceProfileSet.parse(json), ConfigException);
  });

  test('HorizontalField_FromDisplayWidth', () => {
    const p = TestSupport.profiles().findById('ipad-11in-landscape-top-camera');
    const expected = 2 * Math.atan(p.displayWidthCm / 2 / 40.0) * 180 / Math.PI;
    near(p.horizontalFieldDeg(40), expected, 1e-9);
  });
});
