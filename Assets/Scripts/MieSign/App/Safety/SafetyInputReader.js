// 安全の見張りに渡す入力を、タッチと動きのセンサーから集める（元: App/Safety/SafetyInputReader.cs）。
// 動きのセンサーはブラウザの devicemotion（加速度は m/s²、回転の速さは度/秒）。iPhone・iPad の Safari では、
// 利用者の操作の中で requestMotionPermission を呼んで許可をもらう（位置合わせを始めるボタン）。
// Esc キーを押し続けると 2 本指の長押しの代わりになる（キーボードのある端末。Unity 版のエディタと同じ）。

import { motionSample } from '../../Core/Safety/MotionMonitor.js';
import { safetyInput } from '../../Core/Safety/SafetyMonitor.js';
import { DeviceOrientation } from '../../Core/Models/Enums.js';
import { DeviceContext } from '../Platform/DeviceContext.js';
import { NativeDevice } from '../Platform/NativeDevice.js';
import { WebBridge } from '../Platform/WebBridge.js';

const G = 9.80665;

/** 画面に触れている指の数とキーの状態（ページ全体で 1 つ）。 */
const touchState = { touches: 0, escape: false, hooked: false };

function hookTouches() {
  if (touchState.hooked) return;
  touchState.hooked = true;
  const onTouch = e => { touchState.touches = e.touches ? e.touches.length : 0; };
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'])
    window.addEventListener(type, onTouch, { capture: true, passive: true });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') touchState.escape = true; }, true);
  window.addEventListener('keyup', e => { if (e.key === 'Escape') touchState.escape = false; }, true);
  window.addEventListener('blur', () => { touchState.escape = false; touchState.touches = 0; });
}

/** 最後に届いた動きのセンサーの値（ページ全体で 1 つ）。listeners には届くたびに渡す（手持ちの揺れの集計）。 */
const motionState = { listening: false, available: false, sample: null, listeners: new Set() };

function onMotion(e) {
  const s = motionSample();
  const inc = e.accelerationIncludingGravity;
  const lin = e.acceleration;
  const rot = e.rotationRate;
  const has = v => v && v.x != null && v.y != null && v.z != null;
  if (has(lin)) {
    s.hasLinearAccel = true;
    s.linearAccelX = lin.x / G;
    s.linearAccelY = lin.y / G;
    s.linearAccelZ = lin.z / G;
  }
  if (has(inc)) {
    // 重力＝重力を含む加速度 − 直線の加速度（直線の加速度がなければ、重力を含む加速度をそのまま使う）
    const gx = inc.x - (s.hasLinearAccel ? lin.x : 0);
    const gy = inc.y - (s.hasLinearAccel ? lin.y : 0);
    const gz = inc.z - (s.hasLinearAccel ? lin.z : 0);
    if (Math.sqrt(gx * gx + gy * gy + gz * gz) > 1e-6) {
      s.hasGravity = true;
      s.gravityX = gx / G;
      s.gravityY = gy / G;
      s.gravityZ = gz / G;
    }
  }
  if (rot && rot.alpha != null && rot.beta != null && rot.gamma != null) {
    s.hasRotation = true;
    s.rotationX = rot.beta;
    s.rotationY = rot.gamma;
    s.rotationZ = rot.alpha;
  }
  if (s.hasGravity || s.hasLinearAccel || s.hasRotation) {
    motionState.available = true;
    motionState.sample = s;
    for (const f of motionState.listeners) {
      try { f(s); } catch (err) { console.warn('[MieSign] 動きの値を渡せません: ' + (err?.message ?? err)); }
    }
  }
}

export class SafetyInputReader {
  constructor() {
    this._appActive = true;
    this._startWidth = 0;
    this._startHeight = 0;
    hookTouches();
  }

  /**
   * 動きのセンサーの許可を求める（iPhone・iPad の Safari。利用者の操作の中で呼ぶ）。ほかのブラウザでは何もしない。
   * 許可されたか（求める必要がなければ true）を返す。
   */
  static async requestMotionPermission() {
    hookTouches();
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== 'granted') return false;
      }
    } catch {
      return false;
    }
    SafetyInputReader.listen();
    return true;
  }

  /** 動きのセンサーの値を受け取り始める（ページを閉じるまで続ける）。 */
  static listen() {
    if (motionState.listening || typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') return;
    motionState.listening = true;
    window.addEventListener('devicemotion', onMotion, { passive: true });
  }

  /** 動きのセンサーの値が届くたびに fn(motionSample) を呼ぶ（removeMotionListener で止める）。 */
  static addMotionListener(fn) { motionState.listeners.add(fn); }

  static removeMotionListener(fn) { motionState.listeners.delete(fn); }

  /** 最後に届いた動き（位置合わせの「端末が動いていない」に使う）。届いていなければ null。 */
  static latestMotion() { return motionState.sample; }

  /** 動きのセンサーが 1 つでも使えるか。 */
  get motionAvailable() { return motionState.available; }

  setAppActive(active) { this._appActive = active; }

  begin() {
    this.end();
    this._appActive = true;
    this._startWidth = WebBridge.screenWidth();
    this._startHeight = WebBridge.screenHeight();
    SafetyInputReader.listen();
  }

  end() {}

  read(now) {
    return safetyInput({
      t: now,
      touchCount: SafetyInputReader.touchCount(),
      motion: motionState.sample ? { ...motionState.sample } : motionSample(),
      appActive: this._appActive,
      thermal: NativeDevice.thermal,
      orientation: this._orientation(),
    });
  }

  /**
   * 端末の向き。計測のあいだに描く範囲の大きさが変わったら（ウィンドウの大きさの変更・全画面の解除・回転）、
   * 映像の大きさが合わなくなるので、向きが変わったときと同じく中止させる（はじめと違う向きを返す）。
   */
  _orientation() {
    const o = DeviceContext.currentOrientation();
    if (WebBridge.screenWidth() === this._startWidth && WebBridge.screenHeight() === this._startHeight) return o;
    return o === DeviceOrientation.LandscapeLeft ? DeviceOrientation.LandscapeRight : DeviceOrientation.LandscapeLeft;
  }

  static touchCount() {
    let n = touchState.touches;
    if (touchState.escape) n = Math.max(n, 2);
    return n;
  }
}
