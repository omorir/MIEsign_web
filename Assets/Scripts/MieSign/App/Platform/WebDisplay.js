// Web 版の画面の大きさの設定（元: App/Platform/WebDisplay.cs）。
// ブラウザからは画面の実寸が分からないので、カード（ID-1 の大きさ：85.60 × 53.98 mm）を画面に当てて
// 枠の横幅を合わせてもらい、描く範囲の 1 cm あたりの画素数を決める。カメラの位置（画面の上か横か）も選んでもらう。
// 記録の保存先（このブラウザの中）に置く。画素は端末の画素（CSS の画素 × devicePixelRatio）で数えるので、
// ブラウザの拡大・縮小やウィンドウの大きさを変えても合わせ直さなくてよい。別の画面（モニター）に替えたときは合わせ直す。

import { WebBridge } from './WebBridge.js';

export const WebDisplay = {
  FileName: 'web-display.json',
  CameraTop: 'top',
  CameraSide: 'side',
  /** 1 cm あたりの画素数として受け付ける範囲（96 dpi の画面で約 38、スマートフォンで 150 前後）。 */
  MinPxPerCm: 10,
  MaxPxPerCm: 400,

  /** { pxPerCm, camera, devicePixelRatio, savedUtc } か null。 */
  current: null,

  get calibrated() { return WebDisplay.valid(WebDisplay.current); },

  valid(s) {
    return !!s && typeof s.pxPerCm === 'number' && s.pxPerCm >= WebDisplay.MinPxPerCm && s.pxPerCm <= WebDisplay.MaxPxPerCm
      && (s.camera === WebDisplay.CameraTop || s.camera === WebDisplay.CameraSide);
  },

  /** 保存した設定を読む（無い・読めないときは、合わせていない扱い）。 */
  async load(fs) {
    WebDisplay.current = null;
    try {
      const text = await fs.readText(WebDisplay.FileName);
      if (text == null) return;
      const o = JSON.parse(text);
      const s = {
        pxPerCm: Number(o?.pxPerCm),
        camera: typeof o?.camera === 'string' ? o.camera : '',
        devicePixelRatio: Number(o?.devicePixelRatio) || 0,
        savedUtc: typeof o?.savedUtc === 'string' ? o.savedUtc : '',
      };
      WebDisplay.current = WebDisplay.valid(s) ? s : null;
    } catch (e) {
      console.warn('[MieSign] 画面の大きさの設定を読めません: ' + e.message);
    }
  },

  /** 保存する。保存できなければ理由を返す（できたら null）。 */
  async save(fs, pxPerCm, camera) {
    const s = {
      pxPerCm,
      camera,
      devicePixelRatio: WebBridge.devicePixelRatio(),
      savedUtc: new Date().toISOString(),
    };
    if (!WebDisplay.valid(s)) return '画面の大きさの値が正しくありません。';
    try {
      await fs.writeMany([[WebDisplay.FileName, JSON.stringify(s, null, 4)]]);
      WebDisplay.current = s;
      return null;
    } catch (e) {
      return '画面の大きさの設定を保存できません：' + (e?.message || e);
    }
  },

  /** はじめに出す 1 cm あたりの画素数の見込み（合わせる前の枠の大きさ）。CSS の 1 インチは 96 画素。 */
  initialPxPerCm() {
    if (WebDisplay.calibrated) return WebDisplay.current.pxPerCm;
    const guess = 96.0 * WebBridge.devicePixelRatio() / 2.54;
    return Math.max(WebDisplay.MinPxPerCm, Math.min(WebDisplay.MaxPxPerCm, guess));
  },

  /** はじめに選んでおくカメラの位置：指で操作する小さな画面（スマートフォン）なら画面の横、それ以外は画面の上。 */
  defaultCamera(pxPerCm) {
    if (WebDisplay.calibrated) return WebDisplay.current.camera;
    const shortCm = Math.min(WebBridge.screenWidth(), WebBridge.screenHeight()) / Math.max(1e-6, pxPerCm);
    return WebBridge.isTouchDevice() && shortCm < 10.0 ? WebDisplay.CameraSide : WebDisplay.CameraTop;
  },
};
