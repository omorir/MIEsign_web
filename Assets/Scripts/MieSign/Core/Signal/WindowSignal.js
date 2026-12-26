// 判定窓の信号（元: Core/Signal/WindowSignal.cs）。
// 100 ミリ秒以下の欠けは直線でつなぎ、長い欠けで区切る。5 点の中央値フィルタのあと、速度を位置の差分で求める。

import { roundHalfEven } from '../Util/MathUtil.js';

export class SignalSegment {
  constructor(t, x, v) { this.t = t; this.x = x; this.v = v; } // x は度、v は度/秒
  get length() { return this.t.length; }
}

export class WindowSignal {
  constructor() {
    this.start = 0; this.end = 0;
    this.framesInWindow = 0;
    this.validFrames = 0;
    this.expectedFrames = 0;
    this.validRatio = 0;
    this.segments = [];
  }

  get sampleCount() { let c = 0; for (const s of this.segments) c += s.length; return c; }

  static build(ev, start, end, sessionFps, fv) {
    const w = new WindowSignal();
    w.start = start; w.end = end;
    const first = lowerBound(ev.t, start);
    const last = upperBound(ev.t, end) - 1;
    const maxGap = fv.interpolateGapsUpToMs / 1000.0;

    const curT = [], curX = [];
    let pending = [];
    let lastValid = -1;

    for (let i = first; i <= last && i < ev.count; i++) {
      w.framesInWindow++;
      if (!ev.valid[i]) { if (lastValid >= 0) pending.push(i); continue; }
      w.validFrames++;
      if (lastValid >= 0) {
        const gap = ev.t[i] - ev.t[lastValid];
        if (gap > maxGap) {
          flush(w, curT, curX, fv);
        } else {
          for (const k of pending) {
            const a = (ev.t[k] - ev.t[lastValid]) / gap;
            curT.push(ev.t[k]);
            curX.push(ev.posDeg[lastValid] + a * (ev.posDeg[i] - ev.posDeg[lastValid]));
          }
        }
      }
      pending = [];
      curT.push(ev.t[i]);
      curX.push(ev.posDeg[i]);
      lastValid = i;
    }
    flush(w, curT, curX, fv);

    const expectedByTime = sessionFps > 0 ? roundHalfEven((end - start) * sessionFps) : 0;
    w.expectedFrames = Math.max(w.framesInWindow, expectedByTime);
    w.validRatio = w.expectedFrames > 0 ? w.validFrames / w.expectedFrames : 0.0;
    return w;
  }

  static medianFilter(x, window) {
    const y = new Array(x.length);
    const half = Math.max(0, Math.trunc((window - 1) / 2));
    const buf = [];
    for (let i = 0; i < x.length; i++) {
      const h = Math.min(half, Math.min(i, x.length - 1 - i));
      buf.length = 0;
      for (let k = i - h; k <= i + h; k++) buf.push(x[k]);
      buf.sort((a, b) => a - b);
      y[i] = buf[Math.trunc(buf.length / 2)];
    }
    return y;
  }

  static velocity(t, x) {
    const n = t.length;
    const v = new Array(n).fill(0);
    if (n < 2) return v;
    for (let i = 0; i < n; i++) {
      const a = i === 0 ? 0 : i - 1;
      const b = i === n - 1 ? n - 1 : i + 1;
      const dt = t[b] - t[a];
      v[i] = dt > 0 ? (x[b] - x[a]) / dt : 0.0;
    }
    return v;
  }
}

function flush(w, t, x, fv) {
  if (t.length >= 2) {
    const tt = [...t];
    const xx = WindowSignal.medianFilter([...x], fv.medianFilterSamples);
    w.segments.push(new SignalSegment(tt, xx, WindowSignal.velocity(tt, xx)));
  }
  t.length = 0;
  x.length = 0;
}

function lowerBound(a, v) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

function upperBound(a, v) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid] <= v) lo = mid + 1; else hi = mid; }
  return lo;
}
