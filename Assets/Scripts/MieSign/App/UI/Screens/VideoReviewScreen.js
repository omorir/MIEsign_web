// 動画の確認（元: App/UI/Screens/VideoReviewScreen.cs。F-13）：目元の動画と、そのとき出ていた映像の向き、試行ごとの判定を並べて見る。
// スロー再生できる。映像の向きを出すのは、計測が終わったあとのこの画面だけ（設計書「画面設計」）。
// 目元の動画がない計測（中止など）でも、保存した目の位置の波形で試行ごとの動きを見られる。
// Web 版では、保存先（ブラウザの中）の動画を、このページの中だけで使える一時的な URL（blob:）にして再生する。

import { Ui, u } from '../Ui.js';
import { WaveformView } from '../WaveformView.js';
import { fixed } from '../../../Core/Util/MathUtil.js';
import { TrialKind, TrialOutcome } from '../../../Core/Models/Enums.js';
import { EyeSignal } from '../../../Core/Signal/EyeSignal.js';

export const VideoReviewScreen = {
  /** frames は保存した目の位置の時系列（なければ空）、video は動画の Blob（なければ null）。 */
  build(app, record, frames, video, back) {
    const p = app.config.params;
    const trials = record.trials.slice().sort((a, b) => a.index - b.index);
    const hasVideo = !!video && !!record.videoFile && !Number.isNaN(record.videoStartT);
    let selected = -1;
    let player = null;
    let url = null;
    let videoState = null;

    const root = Ui.el('main', 've');
    root.appendChild(Ui.title(hasVideo ? '目元の動画' : '目の動き'));
    root.appendChild(Ui.small('映像の向きと判定は、計測が終わったあとのこの画面でだけ出します。'));

    if (hasVideo) {
      player = document.createElement('video');
      player.muted = true;
      player.playsInline = true;
      player.setAttribute('playsinline', '');
      player.disablePictureInPicture = true;
      player.preload = 'auto';
      player.setAttribute('aria-label', '目元の動画');
      player.style.height = u(360);
      player.style.width = '100%';
      player.style.objectFit = 'contain';
      player.style.background = '#000';
      player.style.borderRadius = u(12);
      root.appendChild(player);
      videoState = Ui.small('動画を読み込んでいます');
      root.appendChild(videoState);
      const play = Ui.secondaryButton('再生・一時停止', () => {
        if (!(player.readyState >= 1)) return;
        if (player.paused) player.play().catch(() => {});
        else player.pause();
      });
      const speeds = [[1.0, 'ふつうの速さ'], [0.5, '1/2の速さ'], [0.25, '1/4の速さ']];
      root.appendChild(Ui.buttonBar(play, ...speeds.map(([s, label]) => Ui.secondaryButton(label, () => { player.playbackRate = s; }))));
      url = URL.createObjectURL(video);
      player.addEventListener('loadedmetadata', () => {
        const len = Number.isFinite(player.duration) ? player.duration : NaN;
        videoState.textContent = Number.isNaN(len) ? '動画を読み込みました' : '動画の長さ ' + fixed(len, 0) + ' 秒';
        seek();
      });
      player.addEventListener('error', () => {
        videoState.textContent = '動画を再生できません：' + (player.error?.message || 'このブラウザでは、この形式の動画を再生できません');
      });
      player.src = url;
    } else {
      root.appendChild(Ui.note('この計測には目元の動画がありません（動画は、最後まで終わった計測だけに残ります。動画を書けないブラウザでは残りません）。下の波形で目の動きを見られます。'));
    }

    const info = Ui.body('');
    info.style.fontWeight = 'bold';
    info.setAttribute('aria-live', 'polite');
    root.appendChild(info);
    const wave = new WaveformView(300);
    wave.windowSec = p.fixed.preGraySec + p.fixed.stimulusSec;
    wave.range = 10;
    wave.gridStep = 5;
    root.appendChild(wave.element);
    root.appendChild(Ui.small('目の位置（度。上が対象の方の右）。左の' + fixed(p.fixed.preGraySec, 0) + '秒は映像の前の灰色、そのあと'
      + fixed(p.fixed.stimulusSec, 0) + '秒が映像です。細い縦の線は映像の始まり'
      + (hasVideo ? '、赤い線は動画のいまの位置です。' : 'です。')));
    const trialInfo = Ui.body('', Ui.SubText);
    root.appendChild(trialInfo);

    root.appendChild(Ui.heading('試行を選ぶ'));
    const chips = Ui.wrap();
    root.appendChild(chips);
    root.appendChild(Ui.small('●＝映像の向きと一致　○＝一致しない　－＝判定できない　◇＝映像なし'));
    root.appendChild(Ui.primaryButton('結果へもどる', () => back()));

    /** 両目の位置の平均（度、対象の方の右が正）。どちらも無効なら NaN。 */
    const eyeDeg = f => {
      let sum = 0, n = 0;
      for (const e of [f.eyeA, f.eyeB]) {
        if (!e.valid || !(e.irisWidthPx > 0)) continue;
        sum += EyeSignal.toDegrees(e.offsetPx, e.irisWidthPx, p.geometry) * record.subjectRightSign;
        n++;
      }
      return n > 0 ? sum / n : NaN;
    };

    const updateWave = cursor => {
      wave.lines = [];
      if (selected >= 0) {
        const tr = trials[selected];
        const start = tr.onsetT - p.fixed.preGraySec, end = tr.onsetT + p.fixed.stimulusSec;
        const ts = [], vs = [];
        for (const f of frames) {
          if (f.t < start || f.t > end) continue;
          ts.push(f.t);
          vs.push(eyeDeg(f));
        }
        wave.endT = end;
        wave.lines.push({ color: Ui.Accent, lineWidth: 3, t: ts, v: vs });
        wave.lines.push({ color: Ui.SubText, lineWidth: 1.5, t: [tr.onsetT, tr.onsetT], v: [-wave.range, wave.range] });
        if (!Number.isNaN(cursor) && cursor >= start && cursor <= end)
          wave.lines.push({ color: Ui.Danger, lineWidth: 2, t: [cursor, cursor], v: [-wave.range, wave.range] });
      }
      wave.repaint();
    };

    const seek = () => {
      if (!player || !(player.readyState >= 1) || selected < 0) return;
      const t = trials[selected].onsetT - p.fixed.preGraySec - record.videoStartT;
      const len = Number.isFinite(player.duration) ? player.duration : t;
      player.currentTime = Math.max(0, Math.min(t, len));
    };

    /** 試行を選ぶ：波形をその試行にし、動画をその試行の灰色の始まりに合わせる。 */
    const select = (index, doSeek = true) => {
      selected = index;
      chips.replaceChildren();
      for (let i = 0; i < trials.length; i++) {
        const t = trials[i];
        const b = Ui.choice((t.index + 1) + ' ' + kindShort(t.kind) + ' ' + mark(t), i === selected, () => select(i));
        b.style.minWidth = u(150);
        b.style.minHeight = u(60);
        b.style.fontSize = u(Ui.SmallSize);
        b.setAttribute('aria-label', '試行 ' + (t.index + 1) + '、' + kindText(t.kind) + '、' + outcomeText(t.outcome));
        chips.appendChild(b);
      }
      if (index < 0) return;
      const tr = trials[index];
      trialInfo.textContent = '試行 ' + (tr.index + 1) + '：' + kindText(tr.kind) + '。判定：' + outcomeText(tr.outcome)
        + (tr.kind !== TrialKind.Blank ? (tr.outcome === TrialOutcome.Invalid ? '' : tr.matched ? '（一致）' : '（一致しない）') : '')
        + (tr.attempts > 1 ? '。やり直し ' + (tr.attempts - 1) + ' 回' : '');
      updateWave(NaN);
      if (doSeek) seek();
    };

    /** その時刻に出ていた映像（灰色・右向き・左向き・映像なし）と試行。 */
    const phaseAt = t => {
      for (let i = 0; i < trials.length; i++) {
        const tr = trials[i];
        if (t >= tr.onsetT - p.fixed.preGraySec && t < tr.onsetT) return ['試行 ' + (tr.index + 1) + '：灰色（映像の前）', i];
        if (t >= tr.onsetT && t < tr.onsetT + p.fixed.stimulusSec) return ['試行 ' + (tr.index + 1) + '：' + kindText(tr.kind), i];
      }
      return ['灰色', -1];
    };

    const tick = () => {
      let now = NaN;
      if (player && player.readyState >= 1) now = record.videoStartT + player.currentTime;
      if (Number.isNaN(now)) {
        info.textContent = selected >= 0 ? '試行 ' + (trials[selected].index + 1) + ' を表示しています' : '試行がありません';
        return;
      }
      const [phase, trial] = phaseAt(now);
      info.textContent = phase;
      if (trial >= 0 && trial !== selected && !player.paused) select(trial, false);
      updateWave(now);
    };

    app.ui.every(100, tick);
    app.ui.onLeave(() => {
      if (player) {
        player.pause();
        player.removeAttribute('src');
        player.load();
      }
      if (url) URL.revokeObjectURL(url);
      url = null;
    });
    select(trials.length > 0 ? 0 : -1, false);
    requestAnimationFrame(() => updateWave(NaN));
    return root;
  },
};

const kindShort = k => (k === TrialKind.Right ? '右' : k === TrialKind.Left ? '左' : 'なし');
const kindText = k => (k === TrialKind.Right ? '映像は右向き' : k === TrialKind.Left ? '映像は左向き' : '映像なし');

function mark(t) {
  if (t.kind === TrialKind.Blank) return '◇';
  if (t.outcome === TrialOutcome.Invalid) return '－';
  return t.matched ? '●' : '○';
}

function outcomeText(o) {
  switch (o) {
    case TrialOutcome.Right: return '右向きの動き';
    case TrialOutcome.Left: return '左向きの動き';
    case TrialOutcome.NoMovement: return '動きなし';
    default: return '判定できない';
  }
}
