# MIEsign_web

みえサイン（MIEsign）の Web 版です。デスクトップ・モバイル版（Unity）と同じ計測の流れ・判定・画面を、ブラウザだけで動くように作り直したものです。

- サーバーは使いません。静的なファイルを置くだけで動きます（GitHub Pages など）。
- 記録はこのブラウザの中（サイトのデータ・IndexedDB）だけに保存します。外部へは何も送りません（ページの CSP と通信の制限で止めています。同梱の MediaPipe が持つ使い方の統計の送信も止めています）。
- 目の追跡は、同梱の MediaPipe Face Landmarker（WebAssembly）で、ブラウザの中で行います。

## 使い方（手元で試す）

ES モジュールとカメラを使うため、`file://` ではなく http で開きます。

```sh
python3 -m http.server 8000
# ブラウザで http://localhost:8000/ を開く
```

カメラは https か localhost のページでしか使えません。

- `?dev=1` を付けて開くと、設定に開発・検証用の機能（目の追跡の確認・映像の確認・人工の対象者）が出ます。
- Web 版の端末プロファイルは左右の対応（検証 V-01）がまだ確かめられていないため、計測はすべて練習として扱います（Unity 版と同じ扱い）。

## 対応するブラウザ

想定しているのは Safari 15 以降（iPhone・iPad・Mac）、Chrome・Edge・Firefox の最新版です。横向きで使います。
これまでに動作を確かめたのは Chromium（ヘッドレス、偽のカメラ）だけです。Safari・Firefox と実機（実際のカメラと顔）での確認はこれからです。

## テスト

```sh
npm test
```

Node.js 22 以降で、解析・判定・進行・保存などのテスト（Unity 版のテストを移したもの）と、Web 版のページとしてのテストを行います。

## ファイルの置き場所

- `index.html`：入り口
- `Assets/Scripts/MieSign/Core/`：解析・判定・進行・保存・報告書（Unity 版の Core を移したもの）
- `Assets/Scripts/MieSign/App/`：カメラ・目の追跡・映像・画面・計測の流れ（ブラウザ用）
- `Assets/StreamingAssets/MieSign/config/`：判定パラメータと端末プロファイル（Unity 版と同じ JSON）
- `Assets/MieSign/`：画面の見た目（CSS）・モデル・第三者のライセンス
- `Assets/Plugins/MediaPipe/`：MediaPipe Tasks Vision（npm の配布物を変えずに同梱）
