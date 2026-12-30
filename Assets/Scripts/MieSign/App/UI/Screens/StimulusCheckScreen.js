// 映像の確認（元: App/UI/Screens/StimulusCheckScreen.cs。開発・検証用）。計測ではなく、記録も残さない。
// 映像の大きさ・速さ・点滅の上限との比較（検証 V-08 の見込みの値）を示し、短い並びを流して止め方を試せるようにする。

import { Ui, u } from '../Ui.js';
import { fixed, fixedTrim } from '../../../Core/Util/MathUtil.js';
import { Stats } from '../../../Core/Util/Stats.js';
import { StimulusMode } from '../../../Core/Models/Enums.js';
import { ResultTexts } from '../../../Core/Presentation/ResultTexts.js';
import { GratingPattern } from '../../../Core/Stimulus/GratingPattern.js';
import { Srgb } from '../../../Core/Stimulus/Srgb.js';
import { StimulusSafety } from '../../../Core/Stimulus/StimulusSafety.js';
import { StimulusArea } from '../../Stimulus/StimulusPanel.js';
import { PlayState } from '../../Stimulus/StimulusPlayer.js';

export const StimulusCheckScreen = {
  build(app, lastResult) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('映像の確認'));
    root.appendChild(Ui.body('計測ではありません。映像の大きさ・速さと、止め方を確かめるための画面です（開発・検証用）。記録は残しません。', Ui.SubText));

    const profile = app.device?.profile;
    if (!profile) {
      root.appendChild(Ui.note('この端末は端末プロファイルに登録がないため、映像の大きさを決められません。'));
      root.appendChild(Ui.secondaryButton('もどる', () => app.showSettings()));
      return root;
    }

    const p = app.config.params;
    const distance = profile.distanceNominalCm;
    let g;
    try {
      g = StimulusArea.compute(p, profile, distance);
    } catch (e) {
      root.appendChild(Ui.note('映像の大きさを決められません：' + e.message));
      root.appendChild(Ui.secondaryButton('もどる', () => app.showSettings()));
      return root;
    }

    if (lastResult) {
      const last = Ui.card();
      last.appendChild(Ui.heading('いまの再生'));
      for (const line of lastResult.split('\n')) last.appendChild(Ui.body(line));
      root.appendChild(last);
    }

    const gr = p.stimulus.grating;
    const grating = Ui.card();
    grating.appendChild(Ui.heading('縞模様（距離 ' + fixedTrim(distance, 1) + ' cm のとき）'));
    grating.appendChild(Ui.row('画面が覆う範囲', fixed(g.fieldWidthDeg, 1) + '度 × ' + fixed(g.fieldHeightDeg, 1) + '度'));
    grating.appendChild(Ui.row('1度あたり', fixed(g.pixelsPerDeg, 1) + ' px（画面の中心）'));
    grating.appendChild(Ui.row('縞1組の幅', fixed(g.gratingPeriodDeg, 2) + '度（' + fixed(g.gratingPeriodPx, 1) + ' px）、画面の幅で' + fixedTrim(g.gratingPairs, 1) + '組'
      + (g.gratingPairs < gr.pairsAcrossWidth ? '（画面が狭いため、基準の機種の ' + gr.pairsAcrossWidth + ' 組を見える範囲の分だけにしています）' : '')));
    grating.appendChild(Ui.row('流れる速さ', '毎秒' + fixedTrim(gr.speedDegPerSec, 1) + '度（' + fixed(g.gratingSpeedPxPerSec, 0) + ' px）'));
    grating.appendChild(Ui.row('明暗の入れ替わり', '1か所で毎秒' + fixed(g.gratingTemporalHz, 2) + '回（上限 ' + fixed(p.safety.maxFlashesPerSec, 0) + '回）'));
    grating.appendChild(Ui.row('コントラスト', fixed(gr.michelsonContrast, 2) + '（' + fixed(gr.fadeInOutSec, 1) + '秒で出し入れ）'));
    grating.appendChild(Ui.row('平均の明るさ', '灰色との差 ' + signed2(meanLuminanceErrorPercent(p, g)) + '%'));
    addSafety(grating, p, g, StimulusMode.Grating);
    root.appendChild(grating);

    const face = Ui.card();
    face.appendChild(Ui.heading('自分の顔'));
    face.appendChild(Ui.row('顔の幅', fixed(g.faceWidthDeg, 1) + '度（' + fixed(g.faceWidthPx, 0) + ' px）'));
    face.appendChild(Ui.row('動く距離', '中央から' + fixed(g.faceEdgeTargetDeg, 1) + '度（' + fixedTrim(p.stimulus.face.moveSec, 1) + '秒）'));
    face.appendChild(Ui.row('映すもの', app.faceSource.description));
    addSafety(face, p, g, StimulusMode.Face);
    root.appendChild(face);

    const stop = Ui.card();
    stop.appendChild(Ui.heading('止め方'));
    stop.appendChild(Ui.body('2本指で画面を' + fixedTrim(p.safety.twoFingerLongPressSec, 1) + '秒長押しすると、映像を止めて灰色にします。'));
    stop.appendChild(Ui.small('端末が大きく動いたとき、アプリが裏に回ったとき、本体が熱いとき、端末の向きが変わったときも止めます。'));
    // Web 版：パソコンでは Esc キーを押し続けると2本指の長押しの代わりになる（全画面も解けるので、その場合は向きが変わったときと同じく止まる）
    stop.appendChild(Ui.small('パソコンでは、Esc キーを押し続けると2本指の長押しの代わりになります。'));
    root.appendChild(stop);

    const buttons = Ui.wrap();
    buttons.style.marginTop = u(16);
    buttons.appendChild(Ui.primaryButton('縞模様を流す（右・左・映像なし）', () => app.playStimulusCheck(StimulusMode.Grating)));
    buttons.appendChild(Ui.secondaryButton('顔の映像を動かす（右・左）', () => app.playStimulusCheck(StimulusMode.Face)));
    buttons.appendChild(Ui.secondaryButton('もどる', () => app.showSettings()));
    root.appendChild(buttons);
    return root;
  },

  /** 再生の結果を、確認のための短い文にする（計測ではないので向きを示してよい）。 */
  summarize(player, p) {
    const frames = player.frames;
    const intervals = [];
    for (let i = 1; i < frames.length; i++) intervals.push(frames[i].t - frames[i - 1].t);
    let timing = '表示の記録 ' + frames.length + 'コマ';
    if (intervals.length > 0) {
      const median = Stats.median(intervals);
      let max = 0, late = 0;
      for (const dt of intervals) {
        max = Math.max(max, dt);
        if (dt > median * 1.5) late++;
      }
      timing += '、間隔の中央値 ' + fixed(median * 1000, 1) + ' ms、最大 ' + fixed(max * 1000, 1)
        + ' ms、中央値の1.5倍を超えた間隔 ' + late + '回';
    }
    const mode = player.mode === StimulusMode.Grating ? '縞模様' : '顔の映像';
    if (player.state === PlayState.Aborted) {
      const reason = ResultTexts.abortMessage(player.abortReason);
      const ms = (player.grayT - player.abortDetectedT) * 1000.0;
      return mode + '：' + reason + '。\n止める条件がそろってから灰色になるまで ' + fixed(ms, 0) + ' ms（上限 '
        + fixed(p.safety.abortToGrayWithinSec * 1000, 0) + ' ms）\n' + timing;
    }
    return mode + '：最後まで流しました。\n' + timing;
  },
};

function addSafety(card, p, g, mode) {
  const v = StimulusSafety.check(p, g, mode);
  if (v.length === 0) {
    card.appendChild(Ui.row('安全の確認', '問題ありません'));
    return;
  }
  card.appendChild(Ui.row('安全の確認', 'この映像は出せません', Ui.Caution));
  for (const s of v) card.appendChild(Ui.small('・' + s));
}

/** 実際に作る 1 行分の画素から求めた、縞の平均の明るさと灰色の差（%）。 */
function meanLuminanceErrorPercent(p, g) {
  const row = new Uint8Array(g.screenWidthPx);
  GratingPattern.fillRow(row, row.length, g.gratingPeriodPx, 0, p.stimulus.grating.michelsonContrast, p.stimulus.graySrgb);
  let sum = 0;
  for (const b of row) sum += Srgb.byteToLinear(b);
  const gray = Srgb.toLinear(p.stimulus.graySrgb);
  return (sum / row.length - gray) / gray * 100.0;
}

/** C# の ToString("+0.00;-0.00;0.00")。 */
function signed2(x) {
  const s = fixed(Math.abs(x), 2);
  if (s === '0.00') return '0.00';
  return (x > 0 ? '+' : '-') + s;
}
