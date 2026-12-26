// コマごとの観測と映像の記録（元: Core/Models/Samples.cs）。
// C# では値型（struct）だったので、JS では作るたびに新しいオブジェクトにする（共有して書き換えない）。

export function eyeObservation(o) {
  return { valid: false, offsetPx: 0, irisWidthPx: 0, eyeWidthPx: 0, blink: 0, ...o };
}

export function frameSample(o) {
  const s = {
    t: 0, faceFound: false, eyeA: eyeObservation(), eyeB: eyeObservation(),
    yawDeg: 0, pitchDeg: 0, rollDeg: 0, faceCenterX: 0, faceCenterY: 0, ...o,
  };
  s.eyeA = eyeObservation(s.eyeA);
  s.eyeB = eyeObservation(s.eyeB);
  return s;
}

export const StimulusPhase = Object.freeze({
  InitialGray: 'InitialGray', PreGray: 'PreGray', Stimulus: 'Stimulus', Paused: 'Paused', Aborted: 'Aborted', Finished: 'Finished',
});

export function stimulusFrame(o) {
  return { t: 0, trialIndex: -1, attempt: 0, phase: StimulusPhase.InitialGray, positionDeg: 0, contrast: 0, ...o };
}

/**
 * 試行の時刻。index は 0〜29、attempts は 1＋やり直しの回数、startT は試行（灰色2秒）の始まり、
 * onsetT は映像が出た時刻（映像なしの試行は出るはずだった時刻）、endT は映像が終わった時刻、completed は最後まで通したか。
 */
export function trialTiming(o) {
  return { index: 0, kind: 'Blank', attempts: 1, startT: 0, onsetT: 0, endT: 0, completed: false, ...o };
}
