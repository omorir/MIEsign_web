// 画面の土台（元: App/UI/UiRoot.cs）。画面（要素）を差し替えて表示する。
// 大きさは Unity 版の「高さ 1080 の基準の画面に合わせて拡大・縮小」と同じにする：1 単位＝画面の高さ ÷ 1080 × 文字の大きさの倍率。

export class UiRoot {
  constructor(host) {
    this._host = host;
    this.textScale = 1;
    /** 画面を出したときに呼ぶ。 */
    this.screenShown = new Set();
    /** いまの画面を離れるときに呼ぶ（画面ごとの更新を止める）。 */
    this._leave = [];
    /** 次に出す画面を作るあいだに登録したもの（その画面を出したときに働かせる）。 */
    this._pending = [];
    this._apply = () => this._applyUnit();
    window.addEventListener('resize', this._apply);
    window.visualViewport?.addEventListener('resize', this._apply);
    this._applyUnit();
  }

  get root() { return this._host; }

  /**
   * 文字の大きさを変える。基準の画面の大きさを小さくして、文字もボタンも同じ割合で大きくする
   * （はみ出した分は縦に送って見る）。計測中の映像は別の画面なので変わらない。
   */
  setTextScale(scale) {
    if (Number.isNaN(scale) || !(scale >= 1)) scale = 1;
    this.textScale = scale;
    this._applyUnit();
  }

  _applyUnit() {
    const h = window.innerHeight || document.documentElement.clientHeight || 800;
    document.documentElement.style.setProperty('--u', (h / 1080 * this.textScale).toFixed(4) + 'px');
  }

  /** ふだんの画面を出すか隠すか（計測中の映像の間は隠す）。 */
  setVisible(visible) { this._host.style.display = visible ? '' : 'none'; }

  /**
   * 画面を離れるときにすることを登録する（タイマーを止めるなど）。画面を作るあいだ（show の前）に呼ぶ。
   * Unity 版の「画面の要素に付けた予定」と同じく、その画面を出しているあいだだけ働く。
   */
  onLeave(fn) { this._pending.push({ leave: fn }); }

  /** 画面を差し替える。中身が長いときはスクロールできるようにする。 */
  show(screen, scroll = true) {
    const leave = this._leave;
    this._leave = [];
    for (const fn of leave) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
    screen.classList.add('screen');
    this._host.classList.toggle('no-scroll', !scroll);
    this._host.replaceChildren(screen);
    this._host.scrollTop = 0;
    // 画面を作るあいだに登録した更新は、画面を出したここから働かせ、この画面を離れるときに止める
    const pending = this._pending;
    this._pending = [];
    for (const p of pending) {
      if (p.leave) {
        this._leave.push(p.leave);
        continue;
      }
      const id = setInterval(() => {
        try {
          p.fn();
        } catch (e) {
          console.error(e);
        }
      }, p.ms);
      this._leave.push(() => clearInterval(id));
    }
    // 読み上げの利用者が新しい画面の先頭から読めるよう、見出しに焦点を移す
    const h = screen.querySelector('h1');
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
    for (const fn of this.screenShown) fn(screen);
  }

  /** 画面ごとの繰り返しの更新。画面を作るあいだ（show の前）に呼ぶ。画面を出したときから働き、画面を離れたら止める。 */
  every(ms, fn) { this._pending.push({ ms, fn }); }
}
