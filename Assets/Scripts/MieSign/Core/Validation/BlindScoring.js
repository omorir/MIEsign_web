// 盲検の採点（検証 V-05）の書き出し（元: Core/Validation/BlindScoring.cs）。
// 採点する人には、目元の動画と採点の表（試行の区間だけ）を渡す。映像の向きと自動の判定は、別の答えの表に書き、採点が終わるまで渡さない。
// 左右は動画の中の左右で書く（動画は目の追跡と同じ正立の画像から切り出しているので、対象の方の右は記録の subjectRightSign の向きに写る）。

import { TrialKind, TrialOutcome, StimulusMode } from '../Models/Enums.js';
import { SessionJudge } from '../Judgment/SessionJudge.js';
import { ValidationCatalog } from './ValidationCatalog.js';

export const BlindScoring = {
  SheetFile: '採点の表.csv',
  KeyFile: '答え（採点が終わるまで採点者に渡さない）.csv',
  ReadMeFile: '採点のしかた.txt',
  AnswerChoices: '右・左・なし・判定できない',

  /** 目元の動画と試行の時刻があるか。 */
  canExport(r) { return !!r && r.trials.length > 0 && !Number.isNaN(r.videoStartT) && !!r.videoFile; },

  /** 採点の表：番号（画面と同じく1から）と動画の中の区間だけ（映像の向きは書かない）。 */
  sheet(r, p) {
    const out = ['番号,始まり（動画の秒）,終わり（動画の秒）,答え（' + BlindScoring.AnswerChoices + '）,メモ\n'];
    for (const t of r.trials.filter(x => !Number.isNaN(x.onsetT)).sort((a, b) => a.index - b.index)) {
      const start = t.onsetT - r.videoStartT;
      out.push(String(t.index + 1), ',', start.toFixed(2), ',', (start + p.fixed.stimulusSec).toFixed(2), ',,\n');
    }
    return out.join('');
  },

  /** 答えの表：映像の向き（対象の方から見て・動画の中で）と、自動の判定（動画の中で）。 */
  key(r) {
    const out = ['番号,映像の向き（対象の方から見て）,映像の向き（動画の中で）,自動の判定（動画の中で）,自動の判定が映像の向きと一致\n'];
    for (const t of r.trials.filter(x => !Number.isNaN(x.onsetT)).sort((a, b) => a.index - b.index)) {
      out.push(String(t.index + 1), ',', BlindScoring.subjectSide(t.kind), ',', BlindScoring.videoSide(t.kind, r.subjectRightSign), ',',
        BlindScoring.videoSideOutcome(t.outcome, r.subjectRightSign), ',', SessionJudge.isMatch(t.kind, t.outcome) ? '1' : '0', '\n');
    }
    return out.join('');
  },

  readMe(r, p, videoFile, when) {
    const pre = p.fixed.preGraySec.toFixed(0), stim = p.fixed.stimulusSec.toFixed(0);
    return 'みえサイン 盲検の採点（検証 V-05）\n\n'
      + 'このフォルダには、目元の動画（' + videoFile + '）、採点の表（' + BlindScoring.SheetFile + '）、答えの表（' + BlindScoring.KeyFile + '）が入っています。\n'
      + '採点する人には、動画と採点の表だけを渡してください。答えの表は、採点が終わるまで渡さないでください。\n'
      + '採点する人は、映像の向きを知らない人にします。2人で、相談せずに別々に採点します。\n\n'
      + '採点のしかた\n'
      + '1. 採点の表の行ごとに、動画を「始まり」から「終わり」まで再生します（1つの区間は' + stim + '秒。区間の前の' + pre + '秒は灰色の画面のときです）。スロー再生を使ってかまいません。\n'
      + '2. 黒目がゆっくり一方へ動いては速く戻る動き、またはゆっくり一方へ動き続ける動きがあれば、ゆっくり動く向きを答えます。\n'
      + '   左右は、動画の中の左右（画面で見て左・右）で書きます。\n'
      + '3. 目立った動きがなければ「なし」、目が閉じている・写っていないなどで分からなければ「判定できない」と書きます。\n'
      + '4. 答えは「' + BlindScoring.AnswerChoices + '」のどれかを、そのまま書きます。\n\n'
      + '答えとの比べ方\n'
      + '採点が終わったら、リポジトリの tools/blind_scoring_agreement.py に答えの表と採点の表を渡すと、自動の判定と人の判定の一致の割合（基準：90%以上）が出ます。\n\n'
      + '動画には目元が写っています。採点が終わったら、渡した先でも消してもらってください。\n\n'
      + '計測：' + when + '　映像の種類：' + (r.mode === StimulusMode.Face ? '自分の顔' : '縞模様')
      + '　試験：' + ValidationCatalog.label(r.validationTest, r.validationCondition) + '　計測の番号：' + r.id + '\n';
  },

  subjectSide(k) { return k === TrialKind.Right ? '右' : k === TrialKind.Left ? '左' : 'なし'; },

  /** 対象の方から見た向きを、動画の中の左右に直す（subjectRightSign が −1 なら、対象の方の右は動画の左）。 */
  videoSide(k, subjectRightSign) {
    if (k === TrialKind.Blank) return 'なし';
    const sign = k === TrialKind.Right ? subjectRightSign : -subjectRightSign;
    return sign > 0 ? '右' : '左';
  },

  videoSideOutcome(o, subjectRightSign) {
    switch (o) {
      case TrialOutcome.Right: return BlindScoring.videoSide(TrialKind.Right, subjectRightSign);
      case TrialOutcome.Left: return BlindScoring.videoSide(TrialKind.Left, subjectRightSign);
      case TrialOutcome.NoMovement: return 'なし';
      default: return '判定できない';
    }
  },
};
