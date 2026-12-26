// 指で長く押したことの検出（元: Core/Safety/LongPressDetector.cs）。中止は 2 本指で 2 秒。

export class LongPressDetector {
  constructor(minTouches, holdSec) {
    this._minTouches = minTouches;
    this._holdSec = holdSec;
    this._since = NaN;
  }

  update(t, touchCount) {
    if (touchCount < this._minTouches) {
      this._since = NaN;
      return false;
    }
    if (Number.isNaN(this._since)) this._since = t;
    return t - this._since >= this._holdSec - 1e-9;
  }

  heldSec(t) { return Number.isNaN(this._since) ? 0 : t - this._since; }

  reset() { this._since = NaN; }
}
