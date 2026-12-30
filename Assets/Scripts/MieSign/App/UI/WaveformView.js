// 時系列の折れ線（元: App/UI/WaveformView.cs。目の位置の波形）。値が NaN のところは線を切る。上が正。

import { Ui, u } from './Ui.js';

const GridColor = Ui.rgb(0.85, 0.85, 0.83);
const AxisColor = Ui.rgb(0.55, 0.55, 0.53);

export class WaveformView {
  constructor(height) {
    this.lines = [];
    /** 横軸の長さ（秒）。右端が endT。 */
    this.windowSec = 10.0;
    /** 縦軸の半分の高さ（値の単位）。 */
    this.range = 15.0;
    /** 縦軸の目盛りの間隔（値の単位）。 */
    this.gridStep = 5.0;
    this.endT = 0;
    this.element = document.createElement('canvas');
    this.element.className = 'ui-canvas';
    this.element.style.height = u(height);
    this.element.style.background = '#fff';
    this.element.style.border = '1px solid ' + Ui.Border;
    this.element.setAttribute('role', 'img');
    this.element.setAttribute('aria-label', '目の位置の波形');
  }

  /** 線 { color, lineWidth, t: [], v: [] } を描き直す。 */
  repaint() {
    const c = this.element;
    const dpr = window.devicePixelRatio || 1;
    const cssW = c.clientWidth, cssH = c.clientHeight;
    if (cssW <= 1 || cssH <= 1) return;
    const W = Math.round(cssW * dpr), H = Math.round(cssH * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const p = c.getContext('2d');
    p.setTransform(dpr, 0, 0, dpr, 0, 0);
    p.clearRect(0, 0, cssW, cssH);
    const w = cssW, h = cssH, mid = h / 2;
    const unit = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;

    p.lineWidth = 1;
    p.strokeStyle = GridColor;
    p.beginPath();
    for (let g = this.gridStep; g < this.range + 1e-9; g += this.gridStep) {
      const dy = g / this.range * mid;
      p.moveTo(0, mid - dy); p.lineTo(w, mid - dy);
      p.moveTo(0, mid + dy); p.lineTo(w, mid + dy);
    }
    const start = this.endT - this.windowSec;
    for (let s = Math.ceil(start); s <= this.endT; s += 1.0) {
      const x = (s - start) / this.windowSec * w;
      p.moveTo(x, 0); p.lineTo(x, h);
    }
    p.stroke();

    p.strokeStyle = AxisColor;
    p.beginPath();
    p.moveTo(0, mid); p.lineTo(w, mid);
    p.stroke();

    for (const line of this.lines) {
      p.lineWidth = (line.lineWidth ?? 3) * unit;
      p.strokeStyle = line.color;
      p.lineJoin = 'round';
      p.beginPath();
      let pen = false;
      const n = Math.min(line.t.length, line.v.length);
      for (let i = 0; i < n; i++) {
        const t = line.t[i], v = line.v[i];
        if (t < start || Number.isNaN(v)) { pen = false; continue; }
        const x = (t - start) / this.windowSec * w;
        const y = mid - Math.max(-this.range, Math.min(this.range, v)) / this.range * mid;
        if (pen) p.lineTo(x, y); else p.moveTo(x, y);
        pen = true;
      }
      p.stroke();
    }
  }
}
