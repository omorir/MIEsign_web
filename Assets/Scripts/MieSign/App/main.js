// みえサイン Web 版の入り口。index.html から読み込む。
// サーバーを介さず、このブラウザの中だけで動く（記録はこのブラウザの中に保存し、外へは送らない）。

import { NetworkGuard } from './Platform/NetworkGuard.js';

// MediaPipe などを読み込むより前に、外部への通信を断つ
NetworkGuard.install();
document.documentElement.setAttribute('data-started', '1');

/** 設定ファイルのフォルダ（index.html からの相対の場所）。 */
const ConfigBaseUrl = 'Assets/StreamingAssets/MieSign/config';

function fatal(text) {
  const host = document.getElementById('app');
  if (!host) return;
  const box = document.createElement('div');
  box.className = 'boot';
  box.setAttribute('role', 'alert');
  box.textContent = text;
  host.replaceChildren(box);
}

try {
  const [{ DevOptions }, { MieSignApp }, { AppVersions }] = await Promise.all([
    import('./Flow/DevOptions.js'),
    import('./MieSignApp.js'),
    import('./Platform/DeviceContext.js'),
  ]);
  DevOptions.init(location.search);
  const app = new MieSignApp(document.getElementById('app'), ConfigBaseUrl, AppVersions.App);
  // 開発用（?dev=1 のときだけ）：ブラウザの開発ツールから状態を見られるようにする
  if (DevOptions.available) window.mieSignApp = app;
  await app.start();
} catch (e) {
  console.error(e);
  fatal('みえサインを始められませんでした：' + ((e && e.message) || e) + '。ページを読み込み直すか、新しいブラウザで開いてください。');
}
