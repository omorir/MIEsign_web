// 外部と通信しないための守り（index.html の CSP「connect-src 'self'」に重ねる）。
// 同梱の MediaPipe（tasks-vision）には、使い方の統計を Google（odml.pa.googleapis.com）へ送る処理が入っているが、
// このアプリは記録も統計も外へ送らない。同じサイトのファイル（設定・モデル・WASM）を読むほかの通信を、ここで断る。

/** 通信してよい先か（同じサイトと、ページの中で作った blob: / data: だけ）。 */
export function allowedUrl(url, base = globalThis.location?.href) {
  try {
    const u = new URL(String(url), base);
    if (u.protocol === 'blob:' || u.protocol === 'data:') return true;
    return !!base && u.origin === new URL(base).origin;
  } catch {
    return false;
  }
}

const refuse = url => {
  let where = '';
  try {
    where = new URL(String(url), globalThis.location?.href).host;
  } catch {
    where = '（読めない宛先）';
  }
  console.warn('[MieSign] 外部への通信を止めました（' + where + '）。このアプリは外部と通信しません。');
};

export const NetworkGuard = {
  installed: false,

  /** fetch・XMLHttpRequest・sendBeacon で、同じサイトのほかへの通信を断る。ページを開いたらすぐに 1 回呼ぶ。 */
  install() {
    if (NetworkGuard.installed || typeof window === 'undefined') return;
    NetworkGuard.installed = true;
    const fetch0 = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
    if (fetch0) {
      window.fetch = function guardedFetch(input, init) {
        const url = typeof input === 'string' || input instanceof URL ? input : input?.url;
        if (!allowedUrl(url)) {
          refuse(url);
          return Promise.reject(new TypeError('このアプリは外部と通信しません'));
        }
        return fetch0(input, init);
      };
    }
    const XHR = window.XMLHttpRequest;
    if (XHR?.prototype?.open) {
      const open0 = XHR.prototype.open;
      XHR.prototype.open = function guardedOpen(method, url, ...rest) {
        if (!allowedUrl(url)) {
          refuse(url);
          throw new TypeError('このアプリは外部と通信しません');
        }
        return open0.call(this, method, url, ...rest);
      };
    }
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const beacon0 = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url, data) => {
        if (allowedUrl(url)) return beacon0(url, data);
        refuse(url);
        return false;
      };
    }
  },
};
