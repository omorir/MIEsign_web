// ブラウザの機能（元: App/Platform/WebBridge.cs と Assets/Plugins/WebGL/MieSignWeb.jslib、ShareService.cs、HostClock.cs）。
// ダウンロード・全画面・画面の画素数・時計。

import { StoredZip } from '../../Core/IO/StoredZip.js';

const pad = (n, w = 2) => String(n).padStart(w, '0');

export const HostClock = {
  /** 映像の表示とカメラのコマに共通の時計（秒）。requestAnimationFrame の時刻と同じ基準。 */
  get now() { return performance.now() / 1000; },
};

let refreshHz = NaN;

export const WebBridge = {
  /** 画面の書き換えの速さ（Hz）の見込み。起動のときに requestAnimationFrame の間隔から求める。分からなければ NaN。 */
  get refreshRate() { return refreshHz; },

  /** requestAnimationFrame の間隔の中央値から、画面の書き換えの速さを求める（起動のときに 1 回）。 */
  measureRefreshRate(frames = 90) {
    const times = [];
    const step = t => {
      times.push(t);
      if (times.length <= frames) {
        requestAnimationFrame(step);
        return;
      }
      const d = [];
      for (let i = 1; i < times.length; i++) d.push(times[i] - times[i - 1]);
      d.sort((a, b) => a - b);
      const median = d[Math.floor(d.length / 2)];
      if (median > 0) refreshHz = 1000 / median;
    };
    requestAnimationFrame(step);
  },

  /** ブラウザの devicePixelRatio（CSS の 1 ピクセルあたりの端末の画素数）。 */
  devicePixelRatio() {
    const r = window.devicePixelRatio;
    return r > 0 ? r : 1.0;
  },

  /** 描く範囲（キャンバス）の大きさ（端末の画素）。Unity の Screen.width・Screen.height にあたる。 */
  screenWidth() { return Math.max(1, Math.round(window.innerWidth * WebBridge.devicePixelRatio())); },
  screenHeight() { return Math.max(1, Math.round(window.innerHeight * WebBridge.devicePixelRatio())); },

  /** 指で操作する端末か（スマートフォン・タブレット）。 */
  isTouchDevice() { return (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window); },

  /** カメラを使えるページ（https か localhost）か。 */
  isSecureContext() { return window.isSecureContext !== false; },

  isFullscreen() { return !!(document.fullscreenElement || document.webkitFullscreenElement); },

  /** 全画面にする。ブラウザは利用者の操作（ボタンを押す）の中でしか全画面にさせないので、ボタンの処理の中で呼ぶ。 */
  requestFullscreen() {
    if (WebBridge.isFullscreen()) return;
    const el = document.documentElement;
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!request) return; // iPhone の Safari は全画面にできない
    try {
      const p = request.call(el, { navigationUI: 'hide' });
      if (p && typeof p.then === 'function') p.catch(() => {});
    } catch {
      // 全画面にできなくても計測は続けられる
    }
  },

  /** ダウンロードするファイルの種類（拡張子から）。 */
  mimeType(fileName) {
    const m = /\.[^.]*$/.exec(fileName || '');
    switch ((m ? m[0] : '').toLowerCase()) {
      case '.pdf': return 'application/pdf';
      case '.csv': return 'text/csv';
      case '.txt':
      case '.md': return 'text/plain';
      case '.json': return 'application/json';
      case '.mp4': return 'video/mp4';
      case '.webm': return 'video/webm';
      case '.mov': return 'video/quicktime';
      case '.zip': return 'application/zip';
      default: return 'application/octet-stream';
    }
  },

  /** 「yyyyMMdd-HHmmss」（端末の時刻）。 */
  stamp(d = new Date()) {
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  },

  /**
   * ファイルをダウンロードさせる。files は [{ name, data: Uint8Array | Blob | 文字列 }]。2 つ以上なら 1 つの ZIP（圧縮しない）にまとめる。
   */
  async downloadFiles(files) {
    if (!files || files.length === 0) throw new Error('書き出すファイルがありません。');
    const bytes = async d => {
      if (d instanceof Uint8Array) return d;
      if (typeof d === 'string') return new TextEncoder().encode(d);
      return new Uint8Array(await d.arrayBuffer());
    };
    let name, mime, blob;
    if (files.length === 1) {
      name = files[0].name;
      mime = WebBridge.mimeType(name);
      const d = files[0].data;
      blob = d instanceof Blob ? new Blob([d], { type: mime }) : new Blob([await bytes(d)], { type: mime });
    } else {
      const entries = [];
      for (const f of files) entries.push([f.name, await bytes(f.data)]);
      const now = new Date();
      name = 'MieSign-' + WebBridge.stamp(now) + '.zip';
      mime = 'application/zip';
      blob = new Blob([StoredZip.create(entries, now)], { type: mime });
    }
    WebBridge.saveBlob(blob, name);
  },

  saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 30000);
  },

  /** ダウンロードで渡したときに出す知らせ。 */
  handedOffMessage(what) {
    return what + 'をダウンロードしました。ブラウザのダウンロードの一覧（保存先）を確かめてください。';
  },
};
