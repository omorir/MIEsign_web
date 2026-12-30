// 結果の文言（Docs/01_spec.md「結果表示」と Docs/03_manual.md に合わせる。元: Core/Presentation/ResultTexts.cs）。
// 使わない言葉（「見えています」「見えていません」「失明」「視力」「診断」「正常」「異常」）を結果の説明に入れない。
// 確率を強調しない。例外は決まった注意書き Disclaimer だけ。

import { SessionResult, UnmeasurableReason, FrameInvalidReason, AbortReason, SeriesStatus } from '../Models/Enums.js';
import { fixed } from '../Util/MathUtil.js';

export const ResultTexts = {
  /** 結果画面にいつも出す注意書き（この文だけは「診断」「視力」を含んでよい）。 */
  Disclaimer: 'この結果は診断ではありません。視力や理解の程度は分かりません',

  /** 結果の説明に使わない言葉。 */
  ForbiddenWords: Object.freeze(['見えています', '見えていません', '失明', '視力', '診断', '正常', '異常']),

  sessionTitle(r) {
    switch (r) {
      case SessionResult.Matched: return '一致あり';
      case SessionResult.NotConfirmed: return '一致は確認できず';
      case SessionResult.Unmeasurable: return '測定できず';
      default: return '中止';
    }
  },

  /** 計測ごとの説明の文。 */
  sessionMessage(m) {
    switch (m.result) {
      case SessionResult.Matched: return '映像の向きに合った目の動きが、20回中' + m.matches + '回ありました';
      case SessionResult.NotConfirmed: return '映像の向きとの一致は、偶然と区別できませんでした（20回中' + m.matches + '回）';
      case SessionResult.Unmeasurable: return ResultTexts.unmeasurableMessage(m.unmeasurableReason, m.mostCommonInvalidReason);
      default: return ResultTexts.abortMessage(m.abortReason);
    }
  },

  /** 計測ごとの「次にすること」。 */
  sessionNextStep(m) {
    switch (m.result) {
      case SessionResult.Matched: return '別の時間帯にもう一度測ってください';
      case SessionResult.NotConfirmed: return '時間帯を変えて測ってください';
      case SessionResult.Unmeasurable: return ResultTexts.unmeasurableFix(m.unmeasurableReason, m.mostCommonInvalidReason);
      default: return '落ち着いてから、もう一度測ってください。やめた計測は結果に数えません';
    }
  },

  unmeasurableMessage(reason, frameReason) {
    switch (reason) {
      case UnmeasurableReason.EyesClosedTooLong: return '目が閉じていた時間が長く、判定できませんでした';
      case UnmeasurableReason.Timeout: return '計測が10分を超えたため、判定できませんでした';
      case UnmeasurableReason.LowFrameRate: return '端末の処理が追いつかず、判定できませんでした';
    }
    switch (frameReason) {
      case FrameInvalidReason.NoFace: return '顔が映っていない時間が長く、判定できませんでした';
      case FrameInvalidReason.HeadYaw: return '顔の向きが正面から外れていた時間が長く、判定できませんでした';
      case FrameInvalidReason.IrisSizeOutlier: return '目の写り方が安定せず、判定できませんでした';
      case FrameInvalidReason.NoEyeData: return '目の位置をとらえられない時間が長く、判定できませんでした';
      default: return '目が閉じていた時間が長く、判定できませんでした';
    }
  },

  unmeasurableFix(reason, frameReason) {
    switch (reason) {
      case UnmeasurableReason.EyesClosedTooLong: return '目が開いている時間を選んで、測り直してください';
      case UnmeasurableReason.Timeout: return '目が開いている時間を選んで、測り直してください';
      case UnmeasurableReason.LowFrameRate: return 'ほかのアプリを閉じ、端末を再起動してから測り直してください';
    }
    switch (frameReason) {
      case FrameInvalidReason.NoFace: return '顔が枠に入るように端末の位置を直し、頭を枕で支えてください';
      case FrameInvalidReason.HeadYaw: return '端末を顔の正面に向け、頭を枕で支えてください';
      case FrameInvalidReason.IrisSizeOutlier:
      case FrameInvalidReason.NoEyeData: return '部屋を明るくし、置く距離を確かめてください。眼鏡の反射があれば外して試してください';
      default: return '目が開いている時間を選んで、測り直してください';
    }
  },

  abortMessage(reason) {
    switch (reason) {
      case AbortReason.UserLongPress: return '2本指の長押しで中止しました';
      case AbortReason.DeviceMoved: return '端末が動いたため中止しました';
      case AbortReason.AppBackgrounded: return '着信や通知などでアプリが裏に回ったため中止しました';
      case AbortReason.Thermal: return '本体が熱くなったため中止しました';
      case AbortReason.OrientationChanged: return '端末の向きが変わったため中止しました';
      case AbortReason.CameraError: return 'カメラが使えなくなったため中止しました';
      default: return '中止しました';
    }
  },

  // ---------------- 手持ち（Web 版の「手に持って測る練習」） ----------------

  HandheldNote: '手に持って測った練習の計測です。手の揺れで正しく測れないことがあるため、シリーズには数えません。',

  /** 計測中の端末の揺れ（手持ちの計測だけに使う）。detailed：報告書向けに直線の加速度も出す。 */
  shakeText(r, detailed = false) {
    const rot = Number.isFinite(r.rotationMedianDegPerSec);
    const acc = Number.isFinite(r.linearAccelMedianG);
    if (!(r.motionSamples > 0) || (!rot && !acc)) return '分かりません（動きのセンサーの値が届きませんでした）';
    const parts = [];
    if (rot) parts.push('回転の速さ ふだん毎秒' + fixed(r.rotationMedianDegPerSec, 1) + '度・大きいとき毎秒' + fixed(r.rotationLargeDegPerSec, 1) + '度');
    if (acc && (detailed || !rot)) parts.push('加速度 ふだん' + fixed(r.linearAccelMedianG, 3) + 'g・大きいとき' + fixed(r.linearAccelLargeG, 3) + 'g');
    return parts.join('、') + (r.largeShake ? '（大きめ）' : '');
  },

  /** 手持ちの計測のあとの助言（なければ null）。 */
  handheldAdvice(r) {
    if (!r.handheld) return null;
    if (r.result === SessionResult.Aborted && r.abortReason === AbortReason.DeviceMoved)
      return '手持ちでは、端末を大きく傾けたり動かしたりすると止まります。両手で持ち、ひじを机やひざにのせて測り直してください。';
    if (r.largeShake) return '揺れが大きめでした。両手で持ち、ひじを机やひざにのせると揺れが小さくなります。';
    return null;
  },

  // ---------------- シリーズ ----------------

  seriesTitle(s) {
    switch (s) {
      case SeriesStatus.Responsive: return '反応あり';
      case SeriesStatus.Unclear: return 'はっきりしない';
      case SeriesStatus.Expired: return '期限切れ';
      default: return '判定中';
    }
  },

  seriesMessage(s) {
    switch (s.status) {
      case SeriesStatus.Responsive: return '目が映像に反応していました。別の時間帯にも同じ反応がありました';
      case SeriesStatus.Unclear: return '反応は確かめられませんでした。見えていないという意味ではありません';
      case SeriesStatus.Expired: return '最初の計測から7日が過ぎたため、次の計測から新しいシリーズとして数え直します';
      default: return 'あと最大' + s.maxRemaining + '回の計測で結果が出ます';
    }
  },

  /** tz は IANA の時間帯の名前（省くとブラウザの時間帯）。 */
  seriesNextStep(s, nowUtc, tz) {
    switch (s.status) {
      case SeriesStatus.Responsive: return '動画で見返せます。眼科の診察がまだなら、受診をおすすめします';
      case SeriesStatus.Unclear: return '眼科の診察をおすすめします。映像の種類を変えて新しいシリーズも始められます';
      case SeriesStatus.Expired: return '新しいシリーズとして測り直せます';
      default:
        return s.nextAllowedUtc <= nowUtc
          ? 'いつでも次の計測ができます'
          : '次に測れるのは' + ResultTexts.localTime(s.nextAllowedUtc, nowUtc, tz) + '以降です';
    }
  },

  /** シリーズの進み具合（例「2回終了・一致あり1回」）。 */
  seriesProgress(s) {
    return !s ? 'まだ計測していません' : s.counted.length + '回終了・一致あり' + s.matched + '回';
  },

  blankDirectional(n) { return '映像なしのとき、向きのある動き ' + n + '回'; },

  localTime(utc, nowUtc, tz) {
    const local = localParts(utc, tz);
    const today = localParts(nowUtc, tz);
    const hm = local.hour + ':' + String(local.minute).padStart(2, '0');
    const dayNo = p => Date.UTC(p.year, p.month - 1, p.day) / 86400000;
    if (dayNo(local) === dayNo(today)) return hm;
    if (dayNo(local) === dayNo(today) + 1) return '明日の' + hm;
    return local.month + '月' + local.day + '日 ' + hm;
  },

  /** 文に使わない言葉が入っていないかを調べる（注意書きの文は除く）。見つからなければ null。 */
  findForbidden(text) {
    if (!text) return null;
    const t = text.split(ResultTexts.Disclaimer).join('');
    for (const w of ResultTexts.ForbiddenWords) if (t.includes(w)) return w;
    return null;
  },
};

/** その時間帯での年・月・日・時・分。 */
export function localParts(date, tz) {
  if (!tz) {
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate(), hour: date.getHours(), minute: date.getMinutes() };
  }
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  });
  const o = {};
  for (const p of f.formatToParts(date)) if (p.type !== 'literal') o[p.type] = parseInt(p.value, 10);
  return { year: o.year, month: o.month, day: o.day, hour: o.hour % 24, minute: o.minute };
}
