// 端末プロファイル（元: Core/Device/DeviceProfile.cs）。機種ごとの画面・カメラ・置く距離・映像・左右の対応。

import { ConfigException, ConfigReader } from '../Params/ParamsParser.js';
import { jsonAt, jsonKind, JsonKind, parseJson, asString } from '../Json/JsonValue.js';
import { DeviceOrientation } from '../Models/Enums.js';

export class DeviceProfile {
  constructor(o = {}) {
    this.id = '';
    this.displayName = '';
    this.family = '';            // "iPhone" / "iPad" / "Android" / "Web" / "Editor"
    this.modelIdentifiers = [];
    this.practiceOnly = false;   // 開発用：いつも練習として扱う

    this.displayWidthCm = NaN;
    this.displayHeightCm = NaN;
    this.maxRefreshHz = 60;
    // Web 版で、映像の範囲が基準の機種の画面より狭いときの倍率（1 以下。機種のプロファイルは 1）。
    // 縞の組数をこの割合で減らし、縞1組の幅と速さを基準の機種と同じ角度に保つ（WebCanvasProfile）。
    this.areaScale = 1;

    this.preferredCameraTypes = [];
    this.cameraWidth = 0; this.cameraHeight = 0; this.cameraFps = 0;
    this.centerStageMustBeOff = false;
    this.cameraOffsetXCm = 0; this.cameraOffsetYCm = 0;
    this.cameraOffsetVerified = false;
    this.horizontalFovDegFallback = NaN; // 未定は NaN

    this.distanceMinCm = NaN; this.distanceMaxCm = NaN; this.distanceNominalCm = NaN;
    this.expectedFaceAngleMinDeg = 0; this.expectedFaceAngleMaxDeg = 0;
    this.expectedFaceAngleAxis = 'yaw'; // "yaw" / "pitch"

    this.minIrisWidthPx = NaN;
    this.faceWidthDeg = NaN;
    this.gratingAllowed = false;

    this.subjectRightSignLandscapeLeft = -1;
    this.subjectRightSignLandscapeRight = -1;
    this.trackingVerified = false;
    Object.assign(this, o);
  }

  get isDevelopment() { return this.family === 'Editor'; }

  clone() {
    const p = new DeviceProfile(this);
    p.modelIdentifiers = [...this.modelIdentifiers];
    p.preferredCameraTypes = [...this.preferredCameraTypes];
    return p;
  }

  subjectRightSign(o) {
    return o === DeviceOrientation.LandscapeRight ? this.subjectRightSignLandscapeRight : this.subjectRightSignLandscapeLeft;
  }

  expectedCameraAngleDeg(distanceCm) {
    const offset = this.expectedFaceAngleAxis === 'yaw' ? Math.abs(this.cameraOffsetXCm) : Math.abs(this.cameraOffsetYCm);
    if (!(distanceCm > 0)) distanceCm = this.distanceNominalCm;
    return Math.atan2(offset, distanceCm) * 180.0 / Math.PI;
  }

  horizontalFieldDeg(distanceCm) { return 2.0 * Math.atan2(this.displayWidthCm * 0.5, distanceCm) * 180.0 / Math.PI; }
}

export class DeviceProfileSet {
  constructor() { this.version = ''; this.profiles = []; }

  match(modelIdentifier) {
    if (!modelIdentifier) return null;
    for (const p of this.profiles)
      for (const id of p.modelIdentifiers)
        if (!id.startsWith('*') && id === modelIdentifier) return p;
    return null;
  }

  matchEditor() { return this.matchMarker('*editor*'); }
  matchAndroidGeneric() { return this.matchMarker('*android*'); }

  matchMarker(marker) {
    if (!marker || !marker.startsWith('*')) return null;
    for (const p of this.profiles)
      for (const id of p.modelIdentifiers)
        if (id === marker) return p;
    return null;
  }

  findById(id) { return this.profiles.find(p => p.id === id) ?? null; }

  static parse(json) {
    let root;
    try { root = typeof json === 'string' ? parseJson(json) : json; } catch (e) { throw new ConfigException('端末プロファイルを読めません: ' + e.message); }
    const set = new DeviceProfileSet();
    if (typeof root?.version !== 'string') throw new ConfigException('端末プロファイルに version がありません');
    set.version = root.version;
    const arr = root.profiles;
    if (jsonKind(arr) !== JsonKind.Array) throw new ConfigException('端末プロファイルに profiles がありません');
    arr.forEach((item, index) => {
      const r = new ConfigReader(item, '端末プロファイル[' + index + ']');
      const p = new DeviceProfile({
        id: r.str('id'),
        displayName: r.str('displayName'),
        family: r.str('family'),
        modelIdentifiers: stringArray(item?.modelIdentifiers),
        practiceOnly: item?.practiceOnly === true,
        displayWidthCm: r.num('display.widthCm', 1, 200),
        displayHeightCm: r.num('display.heightCm', 1, 200),
        maxRefreshHz: r.int('display.maxRefreshHz', 24, 240),
        preferredCameraTypes: stringArray(jsonAt(item, 'camera.preferredDeviceTypes')),
        cameraWidth: r.int('camera.format.width', 160, 8000),
        cameraHeight: r.int('camera.format.height', 120, 8000),
        cameraFps: r.int('camera.format.fps', 15, 240),
        centerStageMustBeOff: r.bool('camera.centerStageMustBeOff'),
        cameraOffsetXCm: r.num('camera.cameraOffsetFromDisplayCenterCm.x'),
        cameraOffsetYCm: r.num('camera.cameraOffsetFromDisplayCenterCm.y'),
        cameraOffsetVerified: r.bool('camera.cameraOffsetFromDisplayCenterCm.verified'),
        horizontalFovDegFallback: r.numOrNaN('camera.horizontalFovDegFallback', 20, 160),
        distanceMinCm: r.num('placement.distanceCm.min', 5, 200),
        distanceMaxCm: r.num('placement.distanceCm.max', 5, 200),
        distanceNominalCm: r.num('placement.distanceCm.nominal', 5, 200),
        expectedFaceAngleMinDeg: r.num('placement.expectedFaceAngleFromCameraDeg.min', 0, 45),
        expectedFaceAngleMaxDeg: r.num('placement.expectedFaceAngleFromCameraDeg.max', 0, 45),
        expectedFaceAngleAxis: r.str('placement.expectedFaceAngleFromCameraDeg.axis'),
        minIrisWidthPx: r.num('setup.minIrisWidthPx', 5, 200),
        faceWidthDeg: r.num('stimulus.faceWidthDeg', 2, 20),
        gratingAllowed: r.bool('stimulus.gratingAllowed'),
        subjectRightSignLandscapeLeft: r.int('tracking.imageXToSubjectRightSign.landscapeLeft', -1, 1),
        subjectRightSignLandscapeRight: r.int('tracking.imageXToSubjectRightSign.landscapeRight', -1, 1),
        trackingVerified: r.bool('tracking.verified'),
      });
      r.throwIfErrors();
      if (p.subjectRightSignLandscapeLeft === 0 || p.subjectRightSignLandscapeRight === 0)
        throw new ConfigException('端末プロファイル ' + p.id + ' の imageXToSubjectRightSign は +1 か -1 にしてください');
      if (p.expectedFaceAngleAxis !== 'yaw' && p.expectedFaceAngleAxis !== 'pitch')
        throw new ConfigException('端末プロファイル ' + p.id + ' の axis は yaw か pitch にしてください');
      set.profiles.push(p);
    });
    return set;
  }
}

function stringArray(v) {
  if (jsonKind(v) !== JsonKind.Array) return [];
  return v.map(item => asString(item, '端末プロファイルの文字列'));
}
