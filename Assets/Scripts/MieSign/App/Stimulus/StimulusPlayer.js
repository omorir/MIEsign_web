// 試行の進行（TrialRunner）にそって映像を出し、画面を更新するたびに表示の記録（StimulusFrame）を残す（元: App/Stimulus/StimulusPlayer.cs）。
// 毎コマ安全の条件を見張り、中止の条件がそろったらすぐに動きを止めて 0.2 秒で灰色にする（S-05）。
// 一時停止のときも同じように止めて灰色にし、戻ったらその試行を最初から出し直す。
// 「測定できず」の条件（時間切れ・一時停止の合計・コマ数の不足）がそろったときも灰色にして終える。
// 計測中は向きを画面にもログにも出さない（盲検）。

import { AbortReason, StimulusMode, UnmeasurableReason } from '../../Core/Models/Enums.js';
import { StimulusPhase, stimulusFrame } from '../../Core/Models/Samples.js';
import { RunPhase, TrialRunner } from '../../Core/Flow/TrialRunner.js';
import { SafetyMonitor } from '../../Core/Safety/SafetyMonitor.js';
import { StimulusFreeze, StimulusTimeline, stimulusState } from '../../Core/Stimulus/StimulusTimeline.js';
import { SafetyInputReader } from '../Safety/SafetyInputReader.js';
import { HostClock } from '../Platform/WebBridge.js';
import { ScreenWakeLock } from '../Platform/NativeDevice.js';

export const PlayState = Object.freeze({
  Idle: 'Idle', Playing: 'Playing', Stopping: 'Stopping', Finished: 'Finished', Aborted: 'Aborted', Stopped: 'Stopped',
});

/**
 * 計測中に、目の状態とコマ数を試行の進行へ渡すためのもの。どちらも null なら、その見張りはしない（映像の確認など）。
 * eyesOk：顔が見つかり、片目以上が開いているか。fps：いまのコマ数（毎秒）。分からなければ NaN。
 */
export function runConditions(o = {}) { return { eyesOk: null, fps: null, ...o }; }

export class StimulusPlayer {
  /** 描いてから画面に出るまでのコマ数の見込み。映像の状態は、表示される見込みの時刻で決める。 */
  static DisplayLatencyFrames = 1;

  constructor() {
    this._input = new SafetyInputReader();
    this._wake = new ScreenWakeLock();
    this.state = PlayState.Idle;
    this.abortReason = AbortReason.None;
    this.startT = 0;
    this.endT = 0;
    /** 中止の条件がそろった時刻（中止しなければ NaN）。 */
    this.abortDetectedT = NaN;
    /** 中止したあと、灰色の画面が表示される見込みの時刻（中止しなければ NaN）。 */
    this.grayT = NaN;
    this.frames = [];
    this.timings = [];
    /** いま出している映像（開発用の人工の対象者が、これに合わせて目を動かす）。 */
    this.current = stimulusFrame({ trialIndex: -1, phase: StimulusPhase.InitialGray });
    this.ended = new Set();
    this._runner = null;
    this._run = null;
    this._freeze = null;
    this._pauseFreeze = null;
    this._last = stimulusState({ phase: StimulusPhase.InitialGray });
    this._endState = PlayState.Idle;
    this._p = null;
    this._g = null;
    this._mode = StimulusMode.Grating;
    this._seq = null;
    this._panel = null;
    this._face = null;
    this._safety = null;
    this._conditions = null;
  }

  get mode() { return this._mode; }
  get geometry() { return this._g; }
  /** 「測定できず」で打ち切った理由（打ち切らなければ None）。 */
  get stopReason() { return this._runner?.stopReason ?? UnmeasurableReason.None; }
  get pauseCount() { return this._runner?.pauseCount ?? 0; }
  get totalPauseSec() { return this._runner?.completedPauseSec ?? 0; }
  /** いま一時停止しているか（計測中の画面には出さない。開発用の確認に使う）。 */
  get paused() { return this._run?.phase === RunPhase.Paused; }
  get motionSensorsAvailable() { return this._input.motionAvailable; }
  get isRunning() { return this.state === PlayState.Playing || this.state === PlayState.Stopping; }

  static get latencySec() { return StimulusPlayer.DisplayLatencyFrames / 60.0; }

  play(p, g, mode, seq, panel, face, orientation, conditions = null) {
    if (this.isRunning) throw new Error('映像を再生中です。');
    if (!p) throw new TypeError('p がありません');
    if (!g) throw new TypeError('g がありません');
    if (!seq) throw new TypeError('seq がありません');
    if (!panel) throw new TypeError('panel がありません');
    this._p = p;
    this._g = g;
    this._seq = seq;
    this._panel = panel;
    this._mode = mode;
    this._face = face;
    this._conditions = conditions;
    this.frames = [];
    this.timings = [];
    this.abortReason = AbortReason.None;
    this.abortDetectedT = NaN;
    this.grayT = NaN;
    this._freeze = null;
    this._pauseFreeze = null;
    this._last = stimulusState({ phase: StimulusPhase.InitialGray });
    this.current = stimulusFrame({ trialIndex: -1, phase: StimulusPhase.InitialGray });

    this._safety = new SafetyMonitor(p, orientation);
    this._input.begin();
    if (this._mode === StimulusMode.Face) this._face?.start();
    this._panel.show();
    this.startT = HostClock.now;
    this._runner = new TrialRunner(seq, p.session, this.startT + StimulusPlayer.latencySec,
      conditions?.eyesOk != null, conditions?.fps != null);
    this._run = this._runner.state;
    this._wake.begin(); // 画面の明るさを固定する代わりに、計測のあいだ画面を消さない
    this.state = PlayState.Playing;
  }

  /** 外から中止する（画面の操作など）。 */
  requestAbort(reason) {
    if (this.state === PlayState.Playing) this._beginAbort(reason, HostClock.now);
  }

  /** 毎フレーム呼ぶ。 */
  update() {
    if (!this.isRunning) return;
    const now = HostClock.now;
    const tDisplay = now + StimulusPlayer.latencySec;

    if (this.state === PlayState.Playing) {
      const reason = this._safety.update(this._input.read(now));
      if (reason !== AbortReason.None) this._beginAbort(reason, now);
    }

    if (this.state === PlayState.Stopping) {
      const s = this._freeze.evaluate(tDisplay);
      this._apply(s);
      this._record(tDisplay, this._run.trialIndex, this._run.attempt, s);
      if (this._freeze.isGray(tDisplay)) {
        this.grayT = tDisplay;
        this._end(this._endState, tDisplay);
      }
      return;
    }

    const eyesOk = this._conditions?.eyesOk == null || this._conditions.eyesOk();
    const fps = this._conditions?.fps != null ? this._conditions.fps() : NaN;
    this._run = this._runner.update(tDisplay, eyesOk, fps);
    this._syncTimings();

    switch (this._run.phase) {
      case RunPhase.Finished:
        this._panel.showGray();
        this._record(tDisplay, -1, 0, stimulusState({ phase: StimulusPhase.Finished }));
        this._end(PlayState.Finished, tDisplay);
        return;

      case RunPhase.Stopped:
        // 「測定できず」：中止と同じく動きを止めて灰色にしてから終える
        this._endState = PlayState.Stopped;
        this._freeze = new StimulusFreeze(tDisplay, this._pauseFreeze ? this._pauseFreeze.evaluate(tDisplay) : this._last);
        this.state = PlayState.Stopping;
        return;

      case RunPhase.Paused: {
        if (!this._pauseFreeze) this._pauseFreeze = new StimulusFreeze(tDisplay, this._last);
        const s = this._pauseFreeze.evaluate(tDisplay);
        s.phase = StimulusPhase.Paused;
        this._apply(s);
        this._record(tDisplay, this._run.trialIndex, this._run.attempt, s);
        break;
      }

      default: {
        this._pauseFreeze = null;
        const st = this._run.trialIndex < 0 || this._run.phase === RunPhase.InitialGray
          ? stimulusState({ phase: StimulusPhase.InitialGray })
          : StimulusTimeline.evaluate(this._mode, this._seq.trials[this._run.trialIndex], this._run.timeInTrial, this._p, this._g.faceEdgeTargetDeg);
        this._last = st;
        this._apply(st);
        this._record(tDisplay, this._run.phase === RunPhase.InitialGray ? -1 : this._run.trialIndex, this._run.attempt, st);
        break;
      }
    }
  }

  _beginAbort(reason, now) {
    this.abortReason = reason;
    this.abortDetectedT = now;
    this._endState = PlayState.Aborted;
    this._runner.abort(now + StimulusPlayer.latencySec);
    this._syncTimings();
    this._freeze = new StimulusFreeze(now + StimulusPlayer.latencySec,
      this._pauseFreeze ? this._pauseFreeze.evaluate(now + StimulusPlayer.latencySec) : this._last);
    this.state = PlayState.Stopping;
  }

  _apply(s) {
    if (s.contrast <= 0) {
      this._panel.showGray();
      return;
    }
    const shiftPx = s.positionDeg * this._g.pixelsPerDeg;
    if (this._mode === StimulusMode.Grating)
      this._panel.showGrating(this._g, shiftPx, this._p.stimulus.grating.michelsonContrast * s.contrast, this._p.stimulus.graySrgb);
    else
      this._panel.showFace(this._g, this._face?.texture, !this._face || this._face.mirrored, shiftPx, s.contrast);
  }

  _record(t, trial, attempt, s) {
    const f = stimulusFrame({
      t,
      trialIndex: trial,
      attempt: trial < 0 ? 0 : attempt,
      phase: s.phase,
      positionDeg: s.positionDeg,
      contrast: s.contrast,
    });
    this.frames.push(f);
    this.current = f;
  }

  _syncTimings() {
    const src = this._runner.timings;
    // やり直した試行は最後の行が置き換わるため、最後の行は毎回写し直す
    while (this.timings.length > src.length) this.timings.pop();
    for (let i = Math.max(0, this.timings.length - 1); i < src.length; i++) {
      if (i < this.timings.length) this.timings[i] = { ...src[i] };
      else this.timings.push({ ...src[i] });
    }
  }

  _end(state, t) {
    this.state = state;
    this.endT = t;
    this._syncTimings();
    this._input.end();
    this._wake.end();
    this._face?.stop();
    for (const fn of [...this.ended]) {
      try {
        fn(this);
      } catch (e) {
        console.error(e);
      }
    }
  }

  /** ページが裏に回ったとき：コマの更新が止まるため、待たずにすぐ灰色にして中止する（S-10）。 */
  onAppHidden() {
    this._input.setAppActive(false);
    if (!this.isRunning) return;
    const now = HostClock.now;
    const stoppingUnmeasurable = this.state === PlayState.Stopping && this._endState === PlayState.Stopped;
    if (this.state === PlayState.Playing) {
      this.abortReason = AbortReason.AppBackgrounded;
      this.abortDetectedT = now;
      this._runner.abort(now);
    }
    this._panel.showGray();
    this._record(now, this._run.trialIndex, this._run.attempt, stimulusState({ phase: StimulusPhase.Aborted, positionDeg: this._last.positionDeg }));
    this.grayT = now;
    this._end(stoppingUnmeasurable ? PlayState.Stopped : PlayState.Aborted, now);
  }

  onAppVisible() { this._input.setAppActive(true); }

  /** ウィンドウの焦点が外れた・戻ったとき（ほかのアプリやウィンドウに移った）。 */
  onFocusChanged(focused) { this._input.setAppActive(focused); }
}
