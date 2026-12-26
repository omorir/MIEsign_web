// 開発・検証用の機能を出すか（元: MeasurementFlow.DevelopmentOptionsAvailable。Unity 版はエディタと開発用の版だけ）。
// Web 版は、ページのアドレスに ?dev=1 を付けて開いたときだけ出す（人工の対象者・検証用のモード・目の追跡の確認など）。
// 出しても、記録はこのブラウザの中だけで、外へは何も送らない。人工の対象者の計測はいつも練習として残す。

let enabled = false;

export const DevOptions = {
  get available() { return enabled; },

  /** ページのアドレスの問い合わせ（location.search）から決める。 */
  init(search) {
    try {
      enabled = new URLSearchParams(search || '').get('dev') === '1';
    } catch {
      enabled = false;
    }
  },
};
