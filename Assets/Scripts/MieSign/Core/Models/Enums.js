// 列挙型（元: Core/Models/Enums.cs）。値は C# の名前と同じ文字列にして、記録の JSON とそろえる。

const make = (...names) => Object.freeze(Object.fromEntries(names.map(n => [n, n])));

export const TrialKind = make('Left', 'Right', 'Blank');
export const TrialOutcome = make('Left', 'Right', 'NoMovement', 'Invalid');
export const StimulusMode = make('Grating', 'Face');
export const MeasurementKind = make('Real', 'Practice', 'Validation');
export const SessionResult = make('Matched', 'NotConfirmed', 'Unmeasurable', 'Aborted');
export const UnmeasurableReason = make('None', 'TooFewValidTrials', 'EyesClosedTooLong', 'Timeout', 'LowFrameRate');
export const AbortReason = make('None', 'UserLongPress', 'DeviceMoved', 'AppBackgrounded', 'Thermal', 'OrientationChanged', 'CameraError', 'UserCancelled');
export const FrameInvalidReason = make('None', 'NoFace', 'HeadYaw', 'Blink', 'IrisSizeOutlier', 'NoEyeData');
export const SeriesStatus = make('InProgress', 'Responsive', 'Unclear', 'Expired');
export const DeviceOrientation = make('LandscapeLeft', 'LandscapeRight', 'Other');

/** C# の enum の宣言順（Enum の値の大小や配列の添字に使っていたところ用）。 */
export function enumIndex(enumObj, value) { return Object.keys(enumObj).indexOf(value); }

/** 文字列を列挙の値として読む。読めなければ undefined。 */
export function tryParseEnum(enumObj, s) {
  return (typeof s === 'string' && Object.prototype.hasOwnProperty.call(enumObj, s)) ? s : undefined;
}

export const EnumText = {
  code(k) { return k === TrialKind.Left ? 'L' : k === TrialKind.Right ? 'R' : 'B'; },
  /** 'L'・'R'・'B' を読む。読めなければ { ok: false, kind: Blank }。 */
  tryParseTrialKind(s) {
    switch (s) {
      case 'L': return { ok: true, kind: TrialKind.Left };
      case 'R': return { ok: true, kind: TrialKind.Right };
      case 'B': return { ok: true, kind: TrialKind.Blank };
      default: return { ok: false, kind: TrialKind.Blank };
    }
  },
};
