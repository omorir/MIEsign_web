// 計測前の 7 項目の確かめ（元: Core/Flow/SetupCheck.cs）。すべてそろった状態が 3 秒続いたら始められる。
// Web 版の「手に持って測る練習」では、「端末の固定」の代わりに「端末の揺れ」を確かめる（直近の揺れの平均で見る）。

import { Stats } from '../Util/Stats.js';

export const SetupItem = Object.freeze({
  FacePosition: 'FacePosition', Distance: 'Distance', FaceAngle: 'FaceAngle', Brightness: 'Brightness',
  EyesOpen: 'EyesOpen', FrameRate: 'FrameRate', DeviceStill: 'DeviceStill',
});

const ITEMS = Object.freeze([
  SetupItem.FacePosition, SetupItem.Distance, SetupItem.FaceAngle, SetupItem.Brightness,
  SetupItem.EyesOpen, SetupItem.FrameRate, SetupItem.DeviceStill,
]);

/** C# の struct と同じく、指定しない値は 0 / false。 */
export function setupInput(o) {
  return {
    faceFound: false, eyeAValid: false, eyeBValid: false,
    faceCenterX: 0, faceCenterY: 0, distanceCm: 0, irisWidthPx: 0,
    yawDeg: 0, pitchDeg: 0, faceLuminance: 0, backgroundLuminance: 0,
    blinkA: 0, blinkB: 0, fps: 0, motionAvailable: false, linearAccelG: 0, rotationDegPerSec: 0,
    ...o,
  };
}

export class SetupCheck {
  static Items = ITEMS;

  /** options.handheld：手に持って測る（パラメータに handheld の項目がある版だけ）。 */
  constructor(p, profile, options = {}) {
    if (!p) throw new TypeError('p がありません');
    if (!profile) throw new TypeError('profile がありません');
    this._p = p;
    this._profile = profile;
    this._handheld = options?.handheld === true && p.handheld != null;
    // 手持ちのときの直近の揺れ（時刻・回転の速さ・直線の加速度）
    this._motionT = [];
    this._motionRotation = [];
    this._motionAccel = [];
    /** 手持ちのときの、直近 handheld.setup.windowSec の回転の速さ（度/秒）と直線の加速度（g）の平均。 */
    this.meanRotationDegPerSec = NaN;
    this.meanLinearAccelG = NaN;
    this._pass = new Array(ITEMS.length).fill(false);
    this._hint = new Array(ITEMS.length).fill(null);
    this._stillSince = NaN;
    this._allSince = NaN;
    this.allPassed = false;
    this.stableSec = 0;
    this.expectedAngleDeg = 0;
  }

  get ready() { return this.allPassed && this.stableSec >= this._p.setup.requiredStableSec; }
  get handheld() { return this._handheld; }
  get requiredStableSec() { return this._p.setup.requiredStableSec; }

  passed(item) { return this._pass[ITEMS.indexOf(item)]; }

  hint(item) { const i = ITEMS.indexOf(item); return this._pass[i] ? null : this._hint[i]; }

  /** この確かめでの項目の名前（手持ちのときは「端末の揺れ」）。 */
  labelOf(item) { return SetupCheck.label(item, this._handheld); }

  static label(item, handheld = false) {
    switch (item) {
      case SetupItem.FacePosition: return '顔の位置';
      case SetupItem.Distance: return '距離';
      case SetupItem.FaceAngle: return '顔の向き';
      case SetupItem.Brightness: return '明るさ';
      case SetupItem.EyesOpen: return '目の開き';
      case SetupItem.FrameRate: return 'コマ数';
      case SetupItem.DeviceStill: return handheld ? '端末の揺れ' : '端末の固定';
      default: return String(item);
    }
  }

  reset() {
    this._stillSince = NaN;
    this._clearMotion();
    this._allSince = NaN;
    this.allPassed = false;
    this.stableSec = 0;
    for (let i = 0; i < this._pass.length; i++) { this._pass[i] = false; this._hint[i] = null; }
  }

  update(t, x) {
    const s = this._p.setup;
    const prof = this._profile;

    // 顔の位置：顔が枠の中にあり、両目が写っている
    const centered = Math.abs(x.faceCenterX - 0.5) <= s.faceCenterMaxOffsetRatio
      && Math.abs(x.faceCenterY - 0.5) <= s.faceCenterMaxOffsetRatio;
    this._set(SetupItem.FacePosition, x.faceFound && x.eyeAValid && x.eyeBValid && centered,
      '端末を顔の正面に動かしてください');

    // 距離：推定の距離が範囲内で、虹彩の幅が下限を超える
    if (!x.faceFound || Number.isNaN(x.irisWidthPx) || x.irisWidthPx < prof.minIrisWidthPx)
      this._set(SetupItem.Distance, false, 'もう少し近づけてください');
    else if (Number.isNaN(x.distanceCm))
      this._set(SetupItem.Distance, false, 'カメラの画角が分からないため、距離を確かめられません');
    else if (x.distanceCm < prof.distanceMinCm)
      this._set(SetupItem.Distance, false, 'もう少し離してください');
    else if (x.distanceCm > prof.distanceMaxCm)
      this._set(SetupItem.Distance, false, 'もう少し近づけてください');
    else
      this._set(SetupItem.Distance, true, null);

    // 顔の向き：左右・上下とも上限以内（カメラのずれの分を差し引く）
    this.expectedAngleDeg = this.expectedAngle(x.distanceCm);
    const yawAxis = prof.expectedFaceAngleAxis === 'yaw';
    const onAxis = yawAxis ? x.yawDeg : x.pitchDeg;
    const offAxis = yawAxis ? x.pitchDeg : x.yawDeg;
    const dev = Math.min(Math.abs(onAxis - this.expectedAngleDeg), Math.abs(onAxis + this.expectedAngleDeg));
    const lim = s.maxFaceYawPitchDegAfterCameraOffset;
    this._set(SetupItem.FaceAngle, x.faceFound && dev <= lim && Math.abs(offAxis) <= lim,
      '端末を顔の正面に向けてください');

    // 明るさ：顔の明るさが範囲内で、背景より暗すぎない
    const lumOk = !Number.isNaN(x.faceLuminance)
      && x.faceLuminance >= s.faceLuminanceMin && x.faceLuminance <= s.faceLuminanceMax;
    const ratioOk = Number.isNaN(x.backgroundLuminance) || x.backgroundLuminance <= 1e-6
      || x.faceLuminance / x.backgroundLuminance >= s.minFaceToBackgroundLuminanceRatio;
    if (!Number.isNaN(x.faceLuminance) && x.faceLuminance > s.faceLuminanceMax)
      this._set(SetupItem.Brightness, false, '顔に強い光が当たっています。光を弱めてください');
    else
      this._set(SetupItem.Brightness, x.faceFound && lumOk && ratioOk, '部屋を明るくしてください');

    // 目の開き：片目以上が開いている
    const thr = this._p.frameValidity.blinkClosedThreshold;
    let open;
    if (Number.isNaN(x.blinkA) && Number.isNaN(x.blinkB)) open = x.eyeAValid || x.eyeBValid;
    else open = (!Number.isNaN(x.blinkA) && x.blinkA < thr) || (!Number.isNaN(x.blinkB) && x.blinkB < thr);
    this._set(SetupItem.EyesOpen, x.faceFound && open, '目が開くまで待っています');

    // コマ数
    this._set(SetupItem.FrameRate, !Number.isNaN(x.fps) && x.fps >= s.minMeasuredFps, 'ほかのアプリを閉じてください');

    // 端末の固定：deviceStillSec のあいだ、ほとんど動いていない
    if (!x.motionAvailable) {
      this._stillSince = NaN;
      this._clearMotion();
      this._set(SetupItem.DeviceStill, true, null);
    } else if (this._handheld) {
      // 手持ち：直近 windowSec の揺れの平均が上限以内の状態が deviceStillSec 続く（手の細かいふるえで数え直さないように平均で見る）
      const h = this._p.handheld;
      this._addMotion(t, x.rotationDegPerSec, x.linearAccelG, h.setupWindowSec);
      const still = this.meanRotationDegPerSec <= h.setupMaxMeanRotationDegPerSec && this.meanLinearAccelG <= h.setupMaxMeanLinearAccelG;
      if (!still) this._stillSince = NaN;
      else if (Number.isNaN(this._stillSince)) this._stillSince = t;
      this._set(SetupItem.DeviceStill, still && t - this._stillSince >= s.deviceStillSec, 'ひじを机やひざにのせて、揺らさずに持ってください');
    } else {
      const still = x.linearAccelG <= s.deviceStillMaxLinearAccelG && x.rotationDegPerSec <= s.deviceStillMaxRotationDegPerSec;
      if (!still) this._stillSince = NaN;
      else if (Number.isNaN(this._stillSince)) this._stillSince = t;
      this._set(SetupItem.DeviceStill, still && t - this._stillSince >= s.deviceStillSec, '端末を固定してください');
    }

    let all = true;
    for (let i = 0; i < this._pass.length; i++) all = all && this._pass[i];
    this.allPassed = all;
    if (!all) this._allSince = NaN;
    else if (Number.isNaN(this._allSince)) this._allSince = t;
    this.stableSec = all ? t - this._allSince : 0;
  }

  expectedAngle(distanceCm) {
    const fromOffset = this._profile.expectedCameraAngleDeg(distanceCm);
    if (!Number.isNaN(fromOffset)) return fromOffset;
    const lo = this._profile.expectedFaceAngleMinDeg, hi = this._profile.expectedFaceAngleMaxDeg;
    if (!Number.isNaN(lo) && !Number.isNaN(hi)) return (lo + hi) * 0.5;
    if (!Number.isNaN(lo)) return lo;
    if (!Number.isNaN(hi)) return hi;
    return 0;
  }

  _addMotion(t, rotation, accel, windowSec) {
    this._motionT.push(t);
    this._motionRotation.push(rotation);
    this._motionAccel.push(accel);
    let k = 0;
    while (k < this._motionT.length && this._motionT[k] < t - windowSec) k++;
    if (k > 0) {
      this._motionT.splice(0, k);
      this._motionRotation.splice(0, k);
      this._motionAccel.splice(0, k);
    }
    this.meanRotationDegPerSec = Stats.mean(this._motionRotation);
    this.meanLinearAccelG = Stats.mean(this._motionAccel);
  }

  _clearMotion() {
    this._motionT.length = 0;
    this._motionRotation.length = 0;
    this._motionAccel.length = 0;
    this.meanRotationDegPerSec = NaN;
    this.meanLinearAccelG = NaN;
  }

  _set(item, pass, hint) {
    const i = ITEMS.indexOf(item);
    this._pass[i] = pass;
    this._hint[i] = hint;
  }
}
