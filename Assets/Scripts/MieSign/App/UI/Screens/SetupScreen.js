// 位置合わせ（元: App/UI/Screens/SetupScreen.cs。設計書の画面②）：左にカメラの映像と顔の枠、右に「準備の確認」の7項目。
// すべて合格した状態が3秒続くと「開始」を押せる。カメラの映像は画面に出すだけで保存しない。
// Web 版の「手に持って測る練習」では、題に「手持ちの練習」と出し、「端末の固定」の代わりに「端末の揺れ」を確かめる。

import { Ui, u } from '../Ui.js';
import { SetupCheck, SetupItem } from '../../../Core/Flow/SetupCheck.js';

const Pass = Ui.rgb(0.18, 0.55, 0.30);
const Wait = Ui.rgb(0.62, 0.62, 0.60);

export const SetupScreen = {
  build(flow) {
    const app = flow.app;
    const v = { marks: [], hints: [] };
    const root = Ui.el('main', 've');
    const handheld = flow.setup ? flow.setup.handheld : flow.handheld;
    root.appendChild(Ui.title(handheld ? '位置合わせ（手持ちの練習）' : '位置合わせ'));

    const columns = Ui.el('div', 'row');
    columns.style.alignItems = 'flex-start';
    root.appendChild(columns);

    // 左：カメラの映像と顔の枠
    const left = column(columns, 0.55);
    const frame = Ui.el('div', 've');
    frame.style.position = 'relative';
    frame.style.width = '100%';
    frame.style.aspectRatio = '16 / 9';
    frame.style.backgroundColor = Ui.rgb(0.20, 0.20, 0.20);
    frame.style.borderRadius = u(12);
    frame.style.overflow = 'hidden';
    const preview = document.createElement('video');
    preview.muted = true;
    preview.playsInline = true;
    preview.autoplay = true;
    preview.setAttribute('playsinline', '');
    preview.setAttribute('muted', '');
    preview.disablePictureInPicture = true;
    preview.setAttribute('aria-label', 'カメラの映像（鏡のように左右を反転）');
    // 鏡のように見せる
    preview.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1);';
    frame.appendChild(preview);
    const guide = document.createElement('canvas');
    guide.setAttribute('aria-hidden', 'true');
    guide.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
    frame.appendChild(guide);
    const previewNote = Ui.body('', '#fff');
    previewNote.style.position = 'absolute';
    previewNote.style.left = u(16);
    previewNote.style.right = u(16);
    previewNote.style.top = u(12);
    frame.appendChild(previewNote);
    left.appendChild(frame);
    left.appendChild(Ui.body('顔を枠に合わせてください。', Ui.SubText));
    if (handheld) left.appendChild(Ui.body('両手で持ち、ひじを机やひざにのせてください。大きく動かすと計測は止まります。', Ui.Caution));
    left.appendChild(Ui.small('カメラの映像は、ここに出すだけで保存しません。'));

    // 右：準備の確認
    const right = column(columns, 0.45);
    right.style.marginLeft = u(32);
    const card = Ui.card();
    card.appendChild(Ui.heading('準備の確認'));
    const list = Ui.el('ul', 've');
    list.style.listStyle = 'none';
    list.style.margin = '0';
    list.style.padding = '0';
    for (let i = 0; i < SetupCheck.Items.length; i++) {
      const row = Ui.el('li', 'row');
      row.style.alignItems = 'flex-start';
      row.style.marginBottom = u(6);
      const mark = Ui.label('○', Ui.HeadingSize, Wait, 'span');
      mark.style.width = u(48);
      mark.style.flexShrink = '0';
      mark.style.lineHeight = '1.1';
      mark.setAttribute('aria-hidden', 'true');
      const texts = Ui.el('div', 've');
      texts.style.flex = '1 1 auto';
      const name = Ui.body(SetupCheck.label(SetupCheck.Items[i], handheld));
      const state = Ui.el('span', 'sr-only');
      name.appendChild(state);
      texts.appendChild(name);
      const hint = Ui.small('');
      texts.appendChild(hint);
      row.appendChild(mark);
      row.appendChild(texts);
      list.appendChild(row);
      v.marks.push({ mark, state });
      v.hints.push(hint);
    }
    card.appendChild(list);
    v.status = Ui.body('');
    v.status.style.marginTop = u(8);
    v.status.setAttribute('aria-live', 'polite');
    card.appendChild(v.status);
    v.problem = Ui.body('', Ui.Caution);
    v.problem.setAttribute('role', 'alert');
    card.appendChild(v.problem);
    right.appendChild(card);
    v.start = Ui.primaryButton('開始', () => flow.startCountdown());
    right.appendChild(v.start);
    right.appendChild(Ui.secondaryButton('もどる', () => flow.cancelToHome()));

    let guideSize = '';
    const refresh = () => {
      if (flow.current !== 'Setup') return;
      const check = flow.setup;
      const tracking = flow.tracking;
      if (flow.simulated) {
        if (preview.srcObject) preview.srcObject = null;
        previewNote.textContent = '人工の対象者（開発用）：カメラは使っていません';
      } else {
        const stream = tracking.camera?.stream ?? null;
        if (preview.srcObject !== stream) {
          preview.srcObject = stream;
          if (stream) preview.play().catch(() => {});
        }
        previewNote.textContent = stream && tracking.camera.width > 0 && !tracking.trackerLoading ? ''
          : tracking.trackerLoading ? '目の追跡の準備をしています…' : 'カメラを起動しています…';
      }
      // 顔の枠（点線の楕円、縦横比 1.3）
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(guide.clientWidth * dpr), h = Math.round(guide.clientHeight * dpr);
      if (w > 0 && h > 0 && guideSize !== w + 'x' + h) {
        guideSize = w + 'x' + h;
        guide.width = w;
        guide.height = h;
        drawGuide(guide.getContext('2d'), w, h, dpr);
      }
      if (!check) return;
      for (let i = 0; i < SetupCheck.Items.length; i++) {
        const item = SetupCheck.Items[i];
        const ok = check.passed(item);
        v.marks[i].mark.textContent = ok ? '●' : '○';
        v.marks[i].mark.style.color = ok ? Pass : Wait;
        v.marks[i].state.textContent = ok ? '（よい）' : '（まだ）';
        let hint = ok ? '' : check.hint(item) ?? '';
        // 手持ちで動きのセンサーが使えないときは、揺れを確かめていないことを出す
        if (ok && handheld && item === SetupItem.DeviceStill && flow.lastSetupInput && !flow.lastSetupInput.motionAvailable)
          hint = '動きのセンサーが使えないため、揺れは確かめていません';
        v.hints[i].textContent = hint;
      }
      if (check.ready) v.status.textContent = '準備ができました。「開始」を押すと5秒後に始まります。';
      else if (check.allPassed)
        v.status.textContent = 'そのままお待ちください（あと ' + Math.ceil(Math.max(0, check.requiredStableSec - check.stableSec)) + ' 秒）';
      else v.status.textContent = 'すべての項目がそろうと「開始」を押せます。';
      v.problem.textContent = flow.setupProblem ?? '';
      Ui.setEnabled(v.start, flow.canStart);
    };
    app.ui.every(150, refresh);
    app.ui.onLeave(() => {
      preview.pause();
      preview.srcObject = null;
    });
    queueMicrotask(refresh);
    return root;
  },
};

function column(parent, grow) {
  const c = Ui.el('div', 've');
  c.style.flex = `${grow} 1 0`;
  c.style.minWidth = '0';
  parent.appendChild(c);
  return c;
}

function drawGuide(p, w, h, dpr) {
  p.clearRect(0, 0, w, h);
  p.strokeStyle = 'rgba(255,255,255,0.85)';
  const unit = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1;
  p.lineWidth = 4 * unit * dpr;
  const cx = w * 0.5, cy = h * 0.5;
  const ry = h * 0.36, rx = ry / 1.3;
  const segments = 48;
  for (let i = 0; i < segments; i += 2) {
    const a0 = i * Math.PI * 2 / segments, a1 = (i + 1) * Math.PI * 2 / segments;
    p.beginPath();
    p.moveTo(cx + rx * Math.cos(a0), cy + ry * Math.sin(a0));
    p.lineTo(cx + rx * Math.cos(a1), cy + ry * Math.sin(a1));
    p.stroke();
  }
}
