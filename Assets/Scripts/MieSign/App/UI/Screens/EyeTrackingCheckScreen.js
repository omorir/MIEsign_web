// 目の追跡の確認（元: App/UI/Screens/EyeTrackingCheckScreen.cs。開発・検証用。M1 の完了条件を確かめる画面）。計測ではない。
// ・カメラのコマ数と落ちたコマ、1コマの処理時間
// ・目の位置の波形（目A・目B と、対象者から見て右を正にした両目の平均）
// ・目を止めたときの揺れ（度）と、判定と同じ手順で求めた見かけのゆっくりした動き
// ・左右の対応（V-01）を確かめる手順
// カメラの映像は保存しない。CSV（目の位置などの数値だけ）は、ボタンを押したときだけダウンロードする。

import { Ui, u } from '../Ui.js';
import { WaveformView } from '../WaveformView.js';
import { fixed } from '../../../Core/Util/MathUtil.js';
import { DeviceOrientation } from '../../../Core/Models/Enums.js';
import { EyeSignal } from '../../../Core/Signal/EyeSignal.js';
import { StillEyeReport } from '../../../Core/Tracking/TrackingStats.js';
import { FaceMesh } from '../../../Core/Tracking/FaceMesh.js';
import { CsvFiles } from '../../../Core/IO/CsvFiles.js';
import { CameraState } from '../../Camera/WebCameraSource.js';
import { SourceKind } from '../../Tracking/EyeTrackingService.js';
import { DeviceContext } from '../../Platform/DeviceContext.js';
import { HostClock, WebBridge } from '../../Platform/WebBridge.js';

const WaveWindowSec = 10.0;
/** 揺れを測る長さ。判定窓（映像 6 秒 − 0.5 秒）と同じにする。 */
const StillWindowSec = 5.5;
/** 目を止めたときの見かけの速さの目安（判定の下限 2 °/秒の半分）。 */
const StillSpvGuide = 1.0;
const PreviewDisplayWidth = 640;
const RowLabelWidth = 290;

const ColorA = Ui.rgb(0.16, 0.45, 0.75);
const ColorB = Ui.rgb(0.85, 0.50, 0.10);
const ColorSubject = Ui.rgb(0.15, 0.15, 0.15);

export const EyeTrackingCheckScreen = {
  build(app) {
    const v = { app, svc: app.tracking, p: app.config.params, profile: app.device?.profile, lastStillAt: -1 };
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('目の追跡の確認'));
    root.appendChild(Ui.body('計測ではありません。カメラで目の位置を追えているか、揺れの大きさと落ちたコマの割合を確かめる画面です（開発・検証用）。カメラの映像は保存しません。', Ui.SubText));
    const leave = () => {
      v.svc.stopAll();
      app.showSettings();
    };
    if (!v.profile) {
      root.appendChild(Ui.note('この端末は端末プロファイルに登録がないため、カメラの設定を決められません。'));
      root.appendChild(Ui.secondaryButton('もどる', leave));
      return root;
    }

    const controls = Ui.wrap();
    controls.appendChild(Ui.secondaryButton('カメラで追う', () => v.svc.startCamera(v.profile, v.p)));
    controls.appendChild(Ui.secondaryButton('人工の目の動きで試す', () => v.svc.startSynthetic()));
    controls.appendChild(Ui.secondaryButton('止める', () => v.svc.stopAll()));
    root.appendChild(controls);

    // 横長の画面に収まりやすいよう、左に「カメラと処理・顔と目・左右の対応」、右に「波形・揺れ・記録」を並べる
    const columns = Ui.el('div', 'row');
    columns.style.alignItems = 'flex-start';
    const left = column();
    left.style.marginRight = u(16);
    const right = column();
    columns.appendChild(left);
    columns.appendChild(right);
    root.appendChild(columns);

    const status = Ui.card();
    status.appendChild(Ui.heading('カメラと処理'));
    v.source = dynRow(status, '取り込み');
    v.state = dynRow(status, '状態');
    v.timestamp = dynRow(status, 'コマの時刻');
    v.fps = dynRow(status, '毎秒のコマ数');
    v.drops = dynRow(status, '落ちたコマ');
    v.process = dynRow(status, '1コマの処理');
    v.detector = dynRow(status, 'モデルの実行回数');
    v.centerStage = dynRow(status, 'センターフレーム');
    v.switchButton = Ui.secondaryButton('カメラを切り替える', () => v.svc.switchCamera());
    status.appendChild(v.switchButton);
    left.appendChild(status);

    const face = Ui.card();
    face.appendChild(Ui.heading('顔と目'));
    v.face = dynRow(face, '顔');
    v.iris = dynRow(face, '虹彩の幅');
    v.distance = dynRow(face, '推定の距離');
    v.pose = dynRow(face, '顔の向き');
    v.blink = dynRow(face, 'まばたきの値');
    v.previewBox = Ui.el('div', 've');
    v.previewBox.style.display = 'none';
    v.previewBox.style.position = 'relative';
    v.previewBox.style.width = '100%';
    v.previewBox.style.maxWidth = u(PreviewDisplayWidth);
    v.previewBox.style.aspectRatio = '16 / 9';
    v.previewBox.style.marginTop = u(8);
    v.previewBox.style.background = '#000';
    v.preview = document.createElement('video');
    v.preview.muted = true;
    v.preview.playsInline = true;
    v.preview.autoplay = true;
    v.preview.setAttribute('playsinline', '');
    v.preview.setAttribute('aria-label', 'カメラの映像（鏡に映さない向き）');
    v.preview.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:fill;';
    v.overlay = document.createElement('canvas');
    v.overlay.setAttribute('aria-hidden', 'true');
    v.overlay.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
    v.previewBox.appendChild(v.preview);
    v.previewBox.appendChild(v.overlay);
    const toggle = Ui.toggle('カメラの映像を出す（この画面だけに出し、保存しません）', false, on => {
      v.svc.previewEnabled = on;
      v.previewBox.style.display = on ? '' : 'none';
      if (!on) v.preview.srcObject = null;
    });
    face.appendChild(toggle);
    face.appendChild(v.previewBox);
    face.appendChild(Ui.small('映像は鏡に映さない向き（カメラから見たまま）です。点は目頭・目尻と虹彩の輪郭です。'));
    left.appendChild(face);

    const wave = Ui.card();
    wave.appendChild(Ui.heading('目の位置の波形（直近 10 秒、縦は ±15 度）'));
    v.wave = new WaveformView(360);
    v.wave.windowSec = WaveWindowSec;
    v.wave.range = 15;
    v.wave.gridStep = 5;
    v.a = { color: ColorA, lineWidth: 2, t: [], v: [] };
    v.b = { color: ColorB, lineWidth: 2, t: [], v: [] };
    v.subject = { color: ColorSubject, lineWidth: 3, t: [], v: [] };
    v.wave.lines.push(v.a, v.b, v.subject);
    wave.appendChild(v.wave.element);
    wave.appendChild(legend());
    right.appendChild(wave);

    const still = Ui.card();
    still.appendChild(Ui.heading('目を止めたときの揺れ（直近 5.5 秒）'));
    still.appendChild(Ui.small('画面の中央の一点を、顔を動かさずに 6 秒以上見つめてから値を読みます。'));
    v.stillSd = dynRow(still, '位置の揺れ（両目）');
    v.stillSdEyes = dynRow(still, '目ごとの揺れ');
    v.stillSpv = dynRow(still, '見かけのゆっくりした動き');
    v.stillValid = dynRow(still, '有効なコマ');
    v.stillGuide = Ui.body('');
    still.appendChild(v.stillGuide);
    right.appendChild(still);

    const map = Ui.card();
    map.appendChild(Ui.heading('左右の対応（V-01）'));
    v.orientation = dynRow(map, 'いまの向き');
    v.mapping = dynRow(map, '端末プロファイル');
    map.appendChild(Ui.small('顔を動かさずに、目だけで自分の右（端末を持つ人から見て左）を見ます。黒い線が上に動けば、端末プロファイルの左右の対応どおりです。両方の横向きで確かめます。'));
    left.appendChild(map);

    const rec = Ui.card();
    rec.appendChild(Ui.heading('記録'));
    v.recordState = Ui.body('');
    rec.appendChild(v.recordState);
    const recButtons = Ui.wrap();
    v.recordButton = Ui.secondaryButton('記録を始める', () => {
      if (v.svc.recording) v.svc.endRecording();
      else v.svc.beginRecording();
    });
    v.exportButton = Ui.secondaryButton('CSV に書き出す', () => exportCsv(v));
    recButtons.appendChild(v.recordButton);
    recButtons.appendChild(v.exportButton);
    rec.appendChild(recButtons);
    v.exportNote = Ui.small('CSV には目の位置などの数値だけを書き、この端末にダウンロードします（外部には送りません）。');
    rec.appendChild(v.exportNote);
    right.appendChild(rec);

    root.appendChild(Ui.secondaryButton('もどる', leave));
    app.ui.every(100, () => refresh(v));
    app.ui.onLeave(() => {
      v.preview.srcObject = null;
      v.svc.previewEnabled = false;
    });
    queueMicrotask(() => refresh(v));
    return root;
  },
};

async function exportCsv(v) {
  if (v.svc.recorded.length === 0) return;
  try {
    const name = 'eye-tracking-' + WebBridge.stamp(new Date()) + '.csv';
    await WebBridge.downloadFiles([{ name, data: CsvFiles.framesToString(v.svc.recorded) }]);
    v.exportNote.textContent = WebBridge.handedOffMessage('CSV（' + v.svc.recorded.length + ' 行）');
  } catch (e) {
    v.exportNote.textContent = '書き出せませんでした：' + (e?.message || e);
  }
}

function refresh(v) {
  const svc = v.svc;
  const p = v.p;
  refreshStatus(v, svc);

  const frames = svc.window(WaveWindowSec);
  refreshFace(v, svc);
  refreshWave(v, frames, p);

  const now = HostClock.now;
  if (now - v.lastStillAt >= 0.5) {
    v.lastStillAt = now;
    refreshStill(v, svc, p);
  }

  const o = DeviceContext.currentOrientation();
  v.orientation.textContent = orientationText(o);
  v.mapping.textContent = '画像の右向き（+x）が、対象者から見て' + (v.profile.subjectRightSign(o) > 0 ? '右' : '左')
    + (v.profile.trackingVerified ? '（確かめ済み）' : '（まだ確かめていません）');

  v.recordButton.textContent = svc.recording ? '記録を止める' : '記録を始める';
  Ui.setEnabled(v.exportButton, !svc.recording && svc.recorded.length > 0);
  const rec = svc.recorded;
  v.recordState.textContent = rec.length === 0
    ? '記録はまだありません。'
    : (svc.recording ? '記録しています：' : '記録：') + rec.length + ' コマ（' + fixed(rec[rec.length - 1].t - rec[0].t, 1) + ' 秒）';
}

function refreshStatus(v, svc) {
  const cam = svc.camera;
  switch (svc.kind) {
    case SourceKind.Camera:
      v.source.textContent = cam.description;
      v.state.textContent = svc.error ?? (svc.trackerLoading ? '目の追跡の準備をしています' : cameraStateText(cam));
      v.timestamp.textContent = cam.timestampSource;
      break;
    case SourceKind.Synthetic:
      v.source.textContent = '人工の目の動き（開発用、毎秒 60 コマ。止まる→右への眼振→左への眼振→右へ追う、をくり返す）';
      v.state.textContent = '動いています';
      v.timestamp.textContent = 'アプリの時計';
      break;
    default:
      v.source.textContent = '止まっています';
      v.state.textContent = svc.error ?? '「カメラで追う」か「人工の目の動きで試す」を押してください。';
      v.timestamp.textContent = '-';
      break;
  }
  const rate = svc.rate;
  if (svc.kind !== SourceKind.None && rate) {
    const nominal = cam?.nominalFps ?? 60;
    v.fps.textContent = fixed(rate.fps, 1) + '（頼んだ値 ' + fixed(nominal, 0) + '）';
    const device = cam && cam.deviceDroppedFrames > 0 ? '、カメラ側で落ちた ' + cam.deviceDroppedFrames + ' コマを含む' : '';
    const breaks = rate.breaks > 0 ? '。1 秒を超える途切れ ' + rate.breaks + ' 回は数えない' : '';
    v.drops.textContent = rate.dropped + ' コマ（' + fixed(rate.dropRatio * 100, 1) + '%、届いた ' + rate.frames + ' コマ' + device + breaks + '）';
  } else {
    v.fps.textContent = '-';
    v.drops.textContent = '-';
  }
  if (svc.kind === SourceKind.Camera && svc.tracker) {
    v.process.textContent = fixed(svc.averageProcessMs, 1) + ' ms（平均。' + svc.models.backend + '）';
    v.detector.textContent = '特徴点 ' + svc.tracker.landmarkRuns + ' 回（顔の検出は MediaPipe の中で必要なときだけ行う）'
      + (svc.tracker.blendshapesAvailable ? '' : '（表情の値のモデルなし）');
  } else {
    v.process.textContent = '-';
    v.detector.textContent = '-';
  }
  v.switchButton.style.display = cam && cam.canSwitchDevice ? '' : 'none';
  v.centerStage.textContent = cam ? 'このカメラでは制御できません' : '-';
}

function refreshFace(v, svc) {
  if (!svc.hasLast) {
    v.face.textContent = v.iris.textContent = v.distance.textContent = v.pose.textContent = v.blink.textContent = '-';
    clearOverlay(v);
    return;
  }
  const s = svc.last;
  v.face.textContent = s.faceFound ? '見つかっています' : '見つかりません';
  if (!s.faceFound) {
    v.iris.textContent = v.distance.textContent = v.pose.textContent = v.blink.textContent = '-';
  } else {
    const min = v.profile.minIrisWidthPx;
    v.iris.textContent = '目A ' + px(s.eyeA) + '・目B ' + px(s.eyeB) + '（下限 ' + fixed(min, 0) + ' px）';
    v.distance.textContent = distanceText(v, s, svc);
    v.pose.textContent = '左右 ' + deg(s.yawDeg) + '・上下 ' + deg(s.pitchDeg) + '・傾き ' + deg(s.rollDeg);
    v.blink.textContent = '目A ' + num(s.eyeA.blink) + '・目B ' + num(s.eyeB.blink) + '（'
      + fixedTrim2(v.p.frameValidity.blinkClosedThreshold) + ' 以上で閉じたとみなす）';
  }
  if (svc.previewEnabled && svc.kind === SourceKind.Camera) {
    const stream = svc.camera?.stream ?? null;
    if (v.preview.srcObject !== stream) {
      v.preview.srcObject = stream;
      if (stream) v.preview.play().catch(() => {});
    }
    if (svc.uprightWidth > 0) v.previewBox.style.aspectRatio = svc.uprightWidth + ' / ' + svc.uprightHeight;
    if (svc.tracker && svc.tracker.lastFound) drawOverlay(v, svc.tracker.landmarks, svc.uprightWidth, svc.uprightHeight);
    else clearOverlay(v);
  }
}

function refreshWave(v, frames, p) {
  const n = frames.length;
  if (n === 0) {
    v.a.t = v.a.v = v.b.t = v.b.v = v.subject.t = v.subject.v = [];
    v.wave.repaint();
    return;
  }
  const sign = v.profile.subjectRightSign(DeviceContext.currentOrientation());
  const ev = EyeSignal.evaluate(frames, p, sign);
  const t = new Array(n), a = new Array(n), b = new Array(n);
  for (let i = 0; i < n; i++) {
    t[i] = frames[i].t;
    a[i] = ev.eyeAValid[i] ? EyeSignal.toDegrees(frames[i].eyeA.offsetPx, ev.medianIrisA, p.geometry) : NaN;
    b[i] = ev.eyeBValid[i] ? EyeSignal.toDegrees(frames[i].eyeB.offsetPx, ev.medianIrisB, p.geometry) : NaN;
  }
  v.a.t = t; v.a.v = a;
  v.b.t = t; v.b.v = b;
  v.subject.t = ev.t; v.subject.v = ev.posDeg;
  v.wave.endT = t[n - 1];
  v.wave.repaint();
}

function refreshStill(v, svc, p) {
  const frames = svc.window(StillWindowSec + 0.2);
  if (frames.length < 30) {
    v.stillSd.textContent = v.stillSdEyes.textContent = v.stillSpv.textContent = v.stillValid.textContent = '-';
    v.stillGuide.textContent = '';
    return;
  }
  const fps = svc.rate && svc.rate.fps > 0 ? svc.rate.fps : 60;
  const r = StillEyeReport.compute(frames, p, StillWindowSec, fps);
  v.stillSd.textContent = deg2(r.positionSdDeg) + '（標準偏差）';
  v.stillSdEyes.textContent = '目A ' + deg2(r.positionSdEyeADeg) + '・目B ' + deg2(r.positionSdEyeBDeg);
  v.stillSpv.textContent = Number.isNaN(r.spvDegPerSec)
    ? '求められません'
    : signed(r.spvDegPerSec, 2) + ' °/秒（判定の下限 2 °/秒。速い戻り ' + r.quickPhases + ' 回）';
  v.stillValid.textContent = fixed(r.validRatio * 100, 0) + '%（' + r.frames + ' コマ）';
  if (Number.isNaN(r.spvDegPerSec))
    v.stillGuide.textContent = '有効なコマが足りません。顔と両目が写るようにしてください。';
  else if (Math.abs(r.spvDegPerSec) < StillSpvGuide)
    v.stillGuide.textContent = '目を止めていたなら、見かけの動きは目安（1 °/秒未満）に収まっています。毎秒 2 度の動きと見分けられる見込みです。';
  else
    v.stillGuide.textContent = '見かけの動きが目安（1 °/秒未満）を超えています。目を止めていたなら、揺れが大きく毎秒 2 度の動きと見分けにくい可能性があります。';
}

function distanceText(v, s, svc) {
  const hfov = v.profile.horizontalFovDegFallback;
  const irises = [];
  if (s.eyeA.valid) irises.push(s.eyeA.irisWidthPx);
  if (s.eyeB.valid) irises.push(s.eyeB.irisWidthPx);
  if (Number.isNaN(hfov) || irises.length === 0 || svc.uprightWidth <= 0) return '-（カメラの画角が分かりません）';
  const iris = irises.reduce((x, y) => x + y, 0) / irises.length;
  const f = svc.uprightWidth * 0.5 / Math.tan(hfov * 0.5 * Math.PI / 180.0);
  const cm = f * v.p.geometry.irisDiameterMm / 10.0 / iris;
  return fixed(cm, 0) + ' cm（目安。画角 ' + fixed(hfov, 0) + ' 度と虹彩 ' + fixed(v.p.geometry.irisDiameterMm, 1) + ' mm から）';
}

function cameraStateText(cam) {
  switch (cam.state) {
    case CameraState.Starting: return '始めています';
    case CameraState.PermissionPending: return 'カメラの使用の許可を待っています';
    case CameraState.Running: return '動いています';
    // Web 版：ブラウザでの許可のしかたを出す
    case CameraState.PermissionDenied: return cam.error || 'カメラの使用が許可されていません。ブラウザのアドレスバーの左のマークからカメラを許可してください。';
    case CameraState.Failed: return '止まりました：' + (cam.error ?? '理由は分かりません');
    default: return '止まっています';
  }
}

function orientationText(o) {
  switch (o) {
    case DeviceOrientation.LandscapeLeft: return '横向き（LandscapeLeft）';
    case DeviceOrientation.LandscapeRight: return '横向き（LandscapeRight）';
    default: return '横向きではありません';
  }
}

function legend() {
  const row = Ui.wrap();
  row.style.marginTop = u(8);
  row.appendChild(swatch(ColorA, '目A（MediaPipe の右。画像の右向きが正）'));
  row.appendChild(swatch(ColorB, '目B（MediaPipe の左。画像の右向きが正）'));
  row.appendChild(swatch(ColorSubject, '両目の平均（対象者から見て右が正。解析と同じ値）'));
  return row;
}

function swatch(c, text) {
  const item = Ui.el('div', 'row');
  item.style.alignItems = 'center';
  item.style.marginRight = u(24);
  const box = Ui.el('span', '');
  box.style.display = 'inline-block';
  box.style.width = u(28);
  box.style.height = u(6);
  box.style.backgroundColor = c;
  box.style.marginRight = u(8);
  box.style.flexShrink = '0';
  item.appendChild(box);
  item.appendChild(Ui.small(text));
  return item;
}

function column() {
  const c = Ui.el('div', 've');
  c.style.flex = '1 1 0';
  c.style.minWidth = '0';
  return c;
}

function dynRow(parent, label) {
  const row = Ui.row(label, '-');
  row.labelElement.style.width = u(RowLabelWidth); // 2 列に並べるので、項目名の幅を狭める
  parent.appendChild(row);
  return row.value;
}

/** カメラの映像の上に、目頭・目尻と虹彩の輪郭の点を描く。 */
function drawOverlay(v, lm, width, height) {
  const c = v.overlay;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
  if (w <= 0 || h <= 0 || width <= 0 || height <= 0) return;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.fillStyle = Ui.rgb(0.1, 0.9, 0.3);
  const unit = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;
  const keys = [FaceMesh.RightEyeOuter, FaceMesh.RightEyeInner, FaceMesh.LeftEyeOuter, FaceMesh.LeftEyeInner, ...FaceMesh.RightIris, ...FaceMesh.LeftIris];
  for (const k of keys) {
    g.beginPath();
    g.arc(lm.x[k] / width * w, lm.y[k] / height * h, 3 * unit * dpr, 0, Math.PI * 2);
    g.fill();
  }
  v.overlayDrawn = true;
}

function clearOverlay(v) {
  if (!v.overlayDrawn) return;
  const c = v.overlay;
  c.getContext('2d').clearRect(0, 0, c.width, c.height);
  v.overlayDrawn = false;
}

const px = e => (e.valid ? fixed(e.irisWidthPx, 1) + ' px' : '-');
const deg = d => (Number.isNaN(d) ? '-' : signed(d, 1) + '°');
const deg2 = d => (Number.isNaN(d) ? '-' : fixed(d, 2) + '°');
const num = d => (Number.isNaN(d) ? '-' : fixed(d, 2));

/** C# の "+0.0;-0.0;0.0" など（0 のときは符号なし）。 */
function signed(x, digits) {
  const s = fixed(Math.abs(x), digits);
  if (Number(s) === 0) return s;
  return (x > 0 ? '+' : '-') + s;
}

/** C# の "0.0#"。 */
function fixedTrim2(x) {
  const s = fixed(x, 2);
  return s.endsWith('0') ? s.slice(0, -1) : s;
}
