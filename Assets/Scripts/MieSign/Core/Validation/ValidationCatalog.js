// 検証要件の一覧（仕様書「検証要件」。元: Core/Validation/ValidationCatalog.cs）。合格基準の文は仕様書のまま。
// 検証用のモードでは、計測で行う試験（V-02・V-03・V-04・V-06・V-07）の条件を選んで測り、記録に試験と条件を残す。

const cond = (code, name, instruction) => Object.freeze({ code, name, instruction });
const test = o => Object.freeze({ measured: false, howInApp: '', conditions: Object.freeze([]), ...o });

export const ValidationCatalog = {
  Tests: Object.freeze([
    test({
      id: 'V-01', title: '向きの対応',
      method: '健康な人が合図に合わせて左右を見る。画像の左右と対象者の左右の対応を確かめる',
      criterion: 'どの端末でも向きの取り違えが0件',
      howInApp: '設定の「目の追跡の確認」で、左右の対応を確かめる',
    }),
    test({
      id: 'V-02', title: '動かない目', measured: true,
      method: '顔写真や模型の目を置いて計測する。画面の映り込みだけで一致が出ないか確かめる',
      criterion: '「一致あり」の計測が0回',
      conditions: Object.freeze([
        cond('photo', '顔写真', '実物大の顔写真（目の高さを合わせ、光沢のある紙）を顔の位置に固定する。計測中は写真を動かさない'),
        cond('model', '模型の目', '模型の目（義眼や人形の頭など）を顔の位置に固定する。計測中は動かさない'),
      ]),
    }),
    test({
      id: 'V-03', title: '見えない条件', measured: true,
      method: '健康な人20人程度で、画面を覆って見えなくして計測する',
      criterion: '「反応あり」が5%以下（企画書の基準）',
      conditions: Object.freeze([
        cond('covered', '画面を覆う', '「開始」を押したら、カウントダウンのあいだに画面を不透明な紙で覆う（内カメラは覆わない）。参加者には画面の位置を見ていてもらう'),
      ]),
    }),
    test({
      id: 'V-04', title: '見える条件', measured: true,
      method: '同じ人がふつうに画面を見る',
      criterion: '試行ごとの正しい判定が80%以上、「一致あり」の計測が80%以上',
      conditions: Object.freeze([
        cond('viewing', 'ふつうに見る', '参加者には画面を楽に見ていてもらう（縞を目で追うよう求めない）'),
      ]),
    }),
    test({
      id: 'V-05', title: '自動判定と人の判定',
      method: '映像の向きを知らない2人が録画を見て、試行ごとに目の動きの向きを判定する',
      criterion: '自動判定と人の判定の一致が90%以上',
      howInApp: 'V-04 の計測の結果の画面で「盲検の採点用に書き出す」。採点の表を tools/blind_scoring_agreement.py で答えと比べる',
    }),
    test({
      id: 'V-06', title: '計測の質の判定', measured: true,
      method: 'まぶたを閉じる、顔を外す、暗くする、頭を動かす条件を作る',
      criterion: '一時停止か「測定できず」になり、誤った一致が出ない',
      conditions: Object.freeze([
        cond('eyes-closed', 'まぶたを閉じる', '映像が始まったら、参加者にまぶたを閉じてもらう（10秒以上）'),
        cond('face-away', '顔を外す', '映像が始まったら、参加者に顔を横へ向けるか、枠の外へ動いてもらう（10秒以上）'),
        cond('dark', '暗くする', '映像が始まったら、部屋の照明を落とす（顔に光が当たらないようにする）'),
        cond('head-moving', '頭を動かす', '映像が始まったら、参加者に頭をゆっくり左右に動かしてもらう'),
      ]),
    }),
    test({
      id: 'V-07', title: '見え方が分かっている患者', measured: true,
      method: '眼科で見え方を確認済みの人で計測する。目を動かす神経の麻痺や半側空間無視のある人も含める',
      criterion: '眼科の所見との食い違いを記録し、判定の限界を説明文に反映する',
      conditions: Object.freeze([
        cond('patient', '眼科で確認済み', '医師の協力と倫理審査の承認を得てから行う。眼科の所見は別の用紙に記録する（アプリには入れない）'),
      ]),
    }),
    test({
      id: 'V-08', title: '映像の実測',
      method: '縞の速さ、組数、明るさの変化を測る',
      criterion: '仕様どおりで、1秒に3回を超える点滅がない',
      howInApp: '設定の「映像の確認」で、見込みの値と比べながら実測する',
    }),
    test({
      id: 'V-09', title: '端末ごとの確認',
      method: 'iPadの対応予定機種とiPhone 17 Proで、それぞれV-01〜V-06を行う',
      criterion: '合格した機種だけを対応機種にする',
      howInApp: '検証の集計を機種ごとに見る',
    }),
    test({
      id: 'V-10', title: '機器による違い',
      method: '同じ健康な人がiPadとiPhone 17 Proの両方で、映像の種類ごとに計測する',
      criterion: '機器ごとにV-04を満たす。iPhoneの縞模様が満たさなければ、iPhoneでは自分の顔の映像だけを使う',
      howInApp: 'V-04 を機器と映像の種類ごとに測り、集計で比べる',
    }),
    test({
      id: 'V-11', title: 'iPhoneの向きとカメラの位置',
      method: 'iPhoneを左右どちらの横向きにしても計測し、V-01とV-02を確かめる',
      criterion: 'どちらの向きでも向きの取り違えが0件で、動かない目で一致が出ない',
      howInApp: 'V-01 と V-02 を両方の横向きで行い、集計を向きごとに見る',
    }),
  ]),

  get measuredTests() { return ValidationCatalog.Tests.filter(t => t.measured); },

  find(id) { return ValidationCatalog.Tests.find(t => t.id === id) ?? null; },

  findCondition(testId, code) { return ValidationCatalog.find(testId)?.conditions.find(c => c.code === code) ?? null; },

  /** 画面と記録に出す名前（例「V-02 動かない目（顔写真）」）。 */
  label(testId, code) {
    const t = ValidationCatalog.find(testId);
    if (!t) return !testId ? '' : testId;
    const c = ValidationCatalog.findCondition(testId, code);
    return t.id + ' ' + t.title + (c ? '（' + c.name + '）' : '');
  },
};
