// 計測前の 7 項目の確かめ（元: Core/Flow/SetupCheck.cs）。すべてそろった状態が 3 秒続いたら始められる。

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

  constructor(p, profile) {
    if (!p) throw new TypeError('p がありません');
    if (!profile) throw new TypeError('profile がありません');
    this._p = p;
    this._profile = profile;
    this._pass = new Array(ITEMS.length).fill(false);
    this._hint = new Array(ITEMS.length).fill(null);
    this._stillSince = NaN;
    this._allSince = NaN;
    this.allPassed = false;
    this.stableSec = 0;
    this.expectedAngleDeg = 0;
  }

  get ready() { return this.allPassed && this.stableSec >= this._p.setup.requiredStableSec; }
  get requiredStableSec() { return this._p.setup.requiredStableSec; }

  passed(item) { return this._pass[ITEMS.indexOf(item)]; }

  hint(item) { const i = ITEMS.indexOf(item); return this._pass[i] ? null : this._hint[i]; }

  static label(item) {
    switch (item) {
      case SetupItem.FacePosition: return '顔の位置';
      case SetupItem.Distance: return '距離';
      case SetupItem.FaceAngle: return '顔の向き';
      case SetupItem.Brightness: return '明るさ';
      case SetupItem.EyesOpen: return '目の開き';
      case SetupItem.FrameRate: return 'コマ数';
      case SetupItem.DeviceStill: return '端末の固定';
      default: return String(item);
    }
  }

  reset() {
    this._stillSince = NaN;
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
      this._set(SetupItem.DeviceStill, true, null);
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

  _set(item, pass, hint) {
    const i = ITEMS.indexOf(item);
    this._pass[i] = pass;
    this._hint[i] = hint;
  }
}
