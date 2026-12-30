// 読み込みに失敗したとき（モジュールを読めない古いブラウザなど）に知らせる。モジュールより先に動く普通のスクリプト（古い書き方で書く）。
(function () {
  'use strict';
  var root = document.documentElement;
  var failed = false;

  function started() { return root.getAttribute('data-started') === '1'; }

  function fail() {
    if (failed || started()) return;
    failed = true;
    var host = document.getElementById('app');
    if (!host) return;
    var box = document.createElement('div');
    box.className = 'boot';
    box.setAttribute('role', 'alert');
    box.appendChild(document.createTextNode('みえサインを読み込めませんでした。新しいブラウザ（Safari・Chrome・Edge・Firefox の最新版）で開き直してください。'));
    while (host.firstChild) host.removeChild(host.firstChild);
    host.appendChild(box);
  }

  if (!('noModule' in document.createElement('script'))) {
    document.addEventListener('DOMContentLoaded', fail);
    return;
  }
  window.addEventListener('error', function (e) {
    if (started()) return;
    var t = e && e.target;
    // スクリプトを読めなかった、または書き方を読めなかった（古いブラウザ）
    if ((t && t.tagName === 'SCRIPT') || (e && e.error && e.error.name === 'SyntaxError')) fail();
  }, true);
  setTimeout(fail, 60000);
})();
