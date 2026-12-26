// この端末の機種と、当てはまる端末プロファイル（元: App/Platform/DeviceContext.cs、AppVersions.cs）。
// ブラウザでは機種が分からないので、画面の大きさの設定（WebDisplay）と Web 用の枠から、その場の端末プロファイルを作る
// （描く範囲の大きさが変わったら作り直す）。左右の対応が未確認のあいだは、本番の計測をさせない（練習だけ）。

import { WebCanvasProfile } from '../../Core/Device/WebCanvasProfile.js';
import { DeviceOrientation } from '../../Core/Models/Enums.js';
import { SessionAnalysisResult } from '../../Core/Analysis/SessionAnalyzer.js';
import { FaceModelInfo, TrackerInfo } from '../../Core/Tracking/FaceModelInfo.js';
import { WebDisplay } from './WebDisplay.js';
import { WebBridge } from './WebBridge.js';

/** 計測の記録に残す版（設計書「データ設計」）。 */
export const AppVersions = {
  App: '0.1.0',
  Engine: 'Web（JavaScript）',
  get Analyzer() { return SessionAnalysisResult.Version; },
  get Tracker() { return TrackerInfo.Signature; },
  SimulatedTracker: '人工の対象者（開発用）',
  get Model() { return FaceModelInfo.Signature; },
};

/** OS の名前（版や利用者の名前などは含まない）。シリーズの区別に使うので、同じ端末ではいつも同じ値にする。 */
export function osName() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPod/.test(ua)) return 'iOS';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1)) return 'iPadOS';
  if (/Android/.test(ua)) return 'Android';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'その他';
}

export class DeviceContext {
  constructor() {
    /** 機種の代わりに残す値（ブラウザでは OS の名前だけ）。 */
    this.modelIdentifier = '';
    this.profilesVersion = '';
    this.isEditor = false;
    this._config = null;
    this._webProfile = null;
    this._webKey = '';
  }

  static detect(config) {
    const ctx = new DeviceContext();
    ctx._config = config;
    ctx.modelIdentifier = 'Web（' + osName() + '）';
    ctx.profilesVersion = config.deviceProfiles.version;
    return ctx;
  }

  /** 設定の画面の大きさとカメラの位置から、いまの描く範囲に合わせた端末プロファイル。合わせていなければ null。 */
  get profile() {
    const s = WebDisplay.current;
    if (!WebDisplay.calibrated || !this._config) return null;
    const key = [WebBridge.screenWidth(), WebBridge.screenHeight(), s.pxPerCm, s.camera].join('|');
    if (this._webProfile && key === this._webKey) return this._webProfile;
    this._webProfile = DeviceContext.webProfile(this._config, s.camera, s.pxPerCm);
    this._webKey = key;
    return this._webProfile;
  }

  /** Web 用の枠の印（カメラの位置から）。 */
  static webMarker(camera) {
    return camera === WebDisplay.CameraSide ? WebCanvasProfile.SideCameraMarker : WebCanvasProfile.TopCameraMarker;
  }

  /** カメラの位置と 1 cm あたりの画素数から、いまの描く範囲に合わせた端末プロファイルを作る。枠が無ければ null。 */
  static webProfile(config, camera, pxPerCm, width = WebBridge.screenWidth(), height = WebBridge.screenHeight()) {
    const template = config?.deviceProfiles?.matchMarker(DeviceContext.webMarker(camera));
    if (!template || !(pxPerCm > 0) || width <= 0 || height <= 0) return null;
    return WebCanvasProfile.create(template, width / pxPerCm, height / pxPerCm);
  }

  /** 計測を始められない理由（始められれば null）。 */
  webStartBlocker() {
    if (!WebDisplay.calibrated) return '画面の大きさの設定がまだです。';
    if (WebBridge.screenWidth() <= WebBridge.screenHeight()) return '縦長の画面では測れません。横長（スマートフォンは横向き）にしてください。';
    if (!this.profile) return '設定ファイルに Web 用の枠がありません。';
    return null;
  }

  static currentOrientation() {
    const type = screen.orientation?.type;
    if (type === 'landscape-primary') return DeviceOrientation.LandscapeLeft;
    if (type === 'landscape-secondary') return DeviceOrientation.LandscapeRight;
    if (type === undefined && typeof window.orientation === 'number') {
      // 古い Safari：90 は反時計回りに回した横向き、-90 は時計回り
      if (window.orientation === 90) return DeviceOrientation.LandscapeLeft;
      if (window.orientation === -90) return DeviceOrientation.LandscapeRight;
    }
    // ブラウザ（とくにパソコン）では向きが分からないことがあるので、横長なら横向き（左）とみなす
    if (WebBridge.screenWidth() > WebBridge.screenHeight()) return DeviceOrientation.LandscapeLeft;
    return DeviceOrientation.Other;
  }

  /** 本番の計測ができない理由（空なら本番ができる）。 */
  realMeasurementBlockers() {
    const list = [];
    const profile = this.profile;
    if (!profile) {
      list.push('画面の大きさの設定がまだです。設定するまで計測できません');
      return list;
    }
    if (profile.practiceOnly) list.push('開発用の端末プロファイルです。練習としてだけ測れます');
    if (!profile.trackingVerified) list.push('画像と対象者の左右の対応が未確認です（検証V-01）。確かめるまで練習だけにします');
    return list;
  }

  get realMeasurementAllowed() { return this.realMeasurementBlockers().length === 0; }
}
