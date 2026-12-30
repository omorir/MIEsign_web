// 計測中の画面と映像を出す範囲（元: App/Stimulus/StimulusPanel.cs、StimulusArea.cs）。
// 灰色の画面・縞模様・自分の顔だけを全画面に出し、文字やボタンは出さない（設計書「画面設計」③）。
// ふだんの画面より手前に、端末の画素と 1 対 1 の canvas を重ねる。
// 縞は縦向きなので、1 行分の画素を毎コマ作り、縦に引き伸ばして描く。
// 映像は「映像を出す範囲」（StimulusGeometry の screenWidthPx × screenHeightPx 画素）の中に出す。
// Web 版では、端末プロファイルの画面の実寸（基準の機種と同じ大きさ。描く範囲が小さければ縮めた大きさ）の範囲を、
// 描く範囲の中央に作る（まわりは同じ灰色）。画面の大きさの設定で決めた 1 cm あたりの画素数で、実寸を画素に直す。

import { GratingPattern } from '../../Core/Stimulus/GratingPattern.js';
import { StimulusGeometry } from '../../Core/Stimulus/StimulusGeometry.js';
import { Srgb } from '../../Core/Stimulus/Srgb.js';
import { WebDisplay } from '../Platform/WebDisplay.js';
import { WebBridge } from '../Platform/WebBridge.js';

export const StimulusArea = {
  /** 範囲の画素数（横・縦）。 */
  pixels(profile) {
    let width = WebBridge.screenWidth();
    let height = WebBridge.screenHeight();
    if (!profile || !WebDisplay.calibrated) return { width, height };
    const pxPerCm = WebDisplay.current.pxPerCm;
    width = Math.min(Math.max(Math.round(profile.displayWidthCm * pxPerCm), 1), Math.max(1, WebBridge.screenWidth()));
    height = Math.min(Math.max(Math.round(profile.displayHeightCm * pxPerCm), 1), Math.max(1, WebBridge.screenHeight()));
    return { width, height };
  },

  /** 範囲に合わせて映像の大きさを決める（StimulusGeometry.compute に範囲の画素数を渡す）。 */
  compute(p, profile, distanceCm) {
    const { width, height } = StimulusArea.pixels(profile);
    return StimulusGeometry.compute(p, profile, width, height, distanceCm);
  },
};

const GrayByte = Srgb.toByte(0.5);
const GrayCss = `rgb(${GrayByte},${GrayByte},${GrayByte})`;

export class StimulusPanel {
  constructor(parent = document.body) {
    this._root = document.createElement('div');
    this._root.className = 'stimulus-root';
    this._root.setAttribute('aria-hidden', 'true');
    this._canvas = document.createElement('canvas');
    this._canvas.className = 'stimulus-canvas';
    this._root.appendChild(this._canvas);
    parent.appendChild(this._root);
    this._ctx = this._canvas.getContext('2d', { alpha: false, desynchronized: false });
    this._rowCanvas = document.createElement('canvas');
    this._rowCanvas.height = 1;
    this._rowCtx = this._rowCanvas.getContext('2d');
    this._row = null;
    this._rowImage = null;
    this._grayDrawn = false;
    this.visible = false;
    // 画面に触れても後ろの画面に届かないようにし、拡大や選択もさせない
    const stop = e => { if (this.visible) e.preventDefault(); };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'contextmenu', 'dblclick'])
      this._root.addEventListener(type, stop, { passive: false });
    this.hide();
  }

  show() {
    this._root.style.display = 'block';
    this.visible = true;
    document.documentElement.classList.add('stimulus-on');
    this._grayDrawn = false;
    this.showGray();
  }

  hide() {
    this._root.style.display = 'none';
    this.visible = false;
    document.documentElement.classList.remove('stimulus-on');
  }

  /** canvas の画素を、描く範囲（端末の画素）にそろえる。 */
  _fit() {
    const w = WebBridge.screenWidth(), h = WebBridge.screenHeight();
    if (this._canvas.width !== w || this._canvas.height !== h) {
      this._canvas.width = w;
      this._canvas.height = h;
      this._grayDrawn = false;
    }
    return { w, h };
  }

  /** 灰色の画面だけにする。 */
  showGray() {
    const { w, h } = this._fit();
    if (this._grayDrawn) return;
    const ctx = this._ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = GrayCss;
    ctx.fillRect(0, 0, w, h);
    this._grayDrawn = true;
  }

  /** 縞を出す。shiftPx は対象者から見て右へずらす量、contrast はミケルソンのコントラスト。 */
  showGrating(g, shiftPx, contrast, graySrgb) {
    const { w: sw, h: sh } = this._fit();
    const w = g.screenWidthPx;
    this._ensureRow(w);
    GratingPattern.fillRow(this._row, w, g.gratingPeriodPx, shiftPx, contrast, graySrgb);
    const d = this._rowImage.data;
    for (let x = 0, i = 0; x < w; x++, i += 4) {
      const b = this._row[x];
      d[i] = b; d[i + 1] = b; d[i + 2] = b; d[i + 3] = 255;
    }
    this._rowCtx.putImageData(this._rowImage, 0, 0);
    const area = this._area(g, sw, sh);
    const ctx = this._ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    if (!this._grayDrawn || area.w < sw || area.h < sh) {
      ctx.fillStyle = GrayCss;
      ctx.fillRect(0, 0, sw, sh);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this._rowCanvas, 0, 0, w, 1, area.x, area.y, area.w, area.h);
    this._grayDrawn = false;
  }

  /** 顔の映像を出す。offsetPx は中央から対象者から見て右へのずれ、opacity は出し入れの係数。 */
  showFace(g, texture, mirrored, offsetPx, opacity) {
    const { w: sw, h: sh } = this._fit();
    const area = this._area(g, sw, sh);
    const ctx = this._ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = GrayCss;
    ctx.fillRect(0, 0, sw, sh);
    this._grayDrawn = false;
    if (!texture) {
      this._grayDrawn = true;
      return;
    }
    const fw = g.faceWidthPx, fh = g.faceHeightPx;
    const cx = area.x + g.screenWidthPx * 0.5 + offsetPx;
    const cy = area.y + g.screenHeightPx * 0.5;
    ctx.save();
    // 映像を出す範囲の外にははみ出さない
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.w, area.h);
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(cx, cy, fw * 0.5, fh * 0.5, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = Math.min(1, Math.max(0, opacity));
    // 枠いっぱいに、縦横比を保って切り取る（ScaleAndCrop）
    const tw = texture.width, th = texture.height;
    const s = Math.max(fw / tw, fh / th);
    const dw = tw * s, dh = th * s;
    ctx.translate(cx, cy);
    if (mirrored) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(texture, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }

  /** 映像を出す範囲。描く範囲より小さければ中央に置く。 */
  _area(g, sw, sh) {
    const w = Math.min(g.screenWidthPx, sw), h = Math.min(g.screenHeightPx, sh);
    return { x: Math.round((sw - w) * 0.5), y: Math.round((sh - h) * 0.5), w, h };
  }

  _ensureRow(width) {
    if (this._row && this._row.length === width) return;
    this._row = new Uint8Array(width);
    this._rowCanvas.width = width;
    this._rowImage = this._rowCtx.createImageData(width, 1);
  }
}
