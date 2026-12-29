// Web 版の画面の大きさの設定（元: App/UI/Screens/WebDisplayScreen.cs）。カードを画面に当てて枠の横幅を合わせ、カメラの位置を選ぶ。
// 枠は端末の画素で決める（CSS の画素 × devicePixelRatio）ので、表示の倍率に関係なくカードの実寸と比べられる。

import { Ui, u } from '../Ui.js';
import { fixed } from '../../../Core/Util/MathUtil.js';
import { WebCanvasProfile } from '../../../Core/Device/WebCanvasProfile.js';
import { DeviceContext } from '../../Platform/DeviceContext.js';
import { WebDisplay } from '../../Platform/WebDisplay.js';
import { WebBridge } from '../../Platform/WebBridge.js';

/** 「少し」「大きく」で変える割合。 */
const FineStep = 0.005, CoarseStep = 0.05;

export const WebDisplayScreen = {
  build(app, fromSettings, message = null) {
    let pxPerCm = WebDisplay.initialPxPerCm();
    let camera = WebDisplay.defaultCamera(pxPerCm);

    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('画面の大きさの設定'));
    if (message != null) root.appendChild(Ui.note(message));
    root.appendChild(Ui.body('ブラウザでは画面の大きさが分からないため、手元のカードで合わせます。映像の大きさと、端末を置く距離を決めるのに使います。', Ui.SubText));

    // 1. カードに合わせる
    const fit = Ui.card();
    fit.appendChild(Ui.heading('1. カードの横幅に枠を合わせる'));
    fit.appendChild(Ui.body('キャッシュカードやポイントカードなど、クレジットカードと同じ大きさのカード（横 8.56 cm）を画面に軽く当て、枠の横幅がカードの長い辺と同じになるように合わせてください。', Ui.SubText));
    fit.appendChild(Ui.small('カードの表に書かれたことは使いません。画面を強く押さないでください。'));
    const holder = Ui.el('div', 've');
    holder.style.alignItems = 'flex-start';
    holder.style.marginTop = u(16);
    holder.style.marginBottom = u(16);
    holder.style.overflow = 'hidden';
    const frame = Ui.el('div', 've');
    frame.style.border = '3px solid ' + Ui.Accent;
    frame.style.backgroundColor = 'rgba(38,102,153,0.08)';
    frame.style.justifyContent = 'center';
    frame.style.alignItems = 'center';
    frame.style.flexShrink = '0';
    frame.setAttribute('aria-label', 'カードに合わせる枠');
    frame.appendChild(Ui.small('カード（8.56 × 5.40 cm）'));
    holder.appendChild(frame);
    fit.appendChild(holder);
    const sliderRow = Ui.el('div', 'row');
    sliderRow.style.alignItems = 'center';
    const sliderLabel = Ui.label('おおまかに', Ui.SmallSize, Ui.Text, 'label');
    sliderLabel.style.marginRight = u(16);
    sliderLabel.style.flexShrink = '0';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'slider';
    slider.min = String(WebDisplay.MinPxPerCm);
    slider.max = String(WebDisplay.MaxPxPerCm);
    slider.step = 'any';
    slider.value = String(pxPerCm);
    slider.id = 'px-per-cm';
    sliderLabel.htmlFor = 'px-per-cm';
    sliderRow.appendChild(sliderLabel);
    sliderRow.appendChild(slider);
    sliderRow.style.marginBottom = u(12);
    fit.appendChild(sliderRow);
    const fine = Ui.el('div', 've');
    fit.appendChild(fine);
    root.appendChild(fit);

    // 2. カメラの位置
    const cam = Ui.card();
    cam.appendChild(Ui.heading('2. カメラの位置'));
    const choices = Ui.wrap();
    cam.appendChild(choices);
    cam.appendChild(Ui.small('スマートフォンは横向きにして使います（カメラが左右どちらかの端に来ます）。パソコンとタブレットは、カメラが画面の上の中央にあるものとして扱います。外付けのカメラは画面の上の中央に付けてください。'));
    root.appendChild(cam);

    // 3. この設定で測るとき
    const summary = Ui.card();
    summary.appendChild(Ui.heading('この設定で測るとき'));
    const canvasLabel = Ui.body('');
    const areaLabel = Ui.body('', Ui.SubText);
    const distanceLabel = Ui.body('');
    const orientationLabel = Ui.body('', Ui.Caution);
    summary.appendChild(canvasLabel);
    summary.appendChild(areaLabel);
    summary.appendChild(distanceLabel);
    summary.appendChild(orientationLabel);
    summary.appendChild(Ui.small('測るときは全画面にします（ブラウザのアドレスバーなどを隠して、映像を出せる範囲を広くするため）。別の画面（モニター）に替えたときは、合わせ直してください。'));
    root.appendChild(summary);

    const save = Ui.primaryButton('この設定で決める', () => app.saveWebDisplay(pxPerCm, camera, fromSettings));
    root.appendChild(fromSettings ? Ui.buttonBar(Ui.secondaryButton('もどる', () => app.showSettings()), save) : save);

    const refresh = () => {
      // 枠の大きさ（端末の画素 → CSS の画素）
      const dpr = WebBridge.devicePixelRatio();
      frame.style.width = (WebCanvasProfile.CardWidthCm * pxPerCm / dpr) + 'px';
      frame.style.height = (WebCanvasProfile.CardHeightCm * pxPerCm / dpr) + 'px';
      frame.style.borderRadius = (0.318 * pxPerCm / dpr) + 'px'; // カードの角の丸み（3.18 mm）

      const sw = WebBridge.screenWidth(), sh = WebBridge.screenHeight();
      const widthCm = sw / pxPerCm, heightCm = sh / pxPerCm;
      canvasLabel.textContent = '映像を出せる範囲（このブラウザの中）：横 ' + fixed(widthCm, 1) + ' cm × 縦 ' + fixed(heightCm, 1) + ' cm';
      const profile = app.config ? DeviceContext.webProfile(app.config, camera, pxPerCm) : null;
      if (!profile) {
        areaLabel.textContent = '設定ファイルに Web 用の枠がありません。';
        distanceLabel.textContent = '';
      } else {
        const template = app.config.deviceProfiles.matchMarker(DeviceContext.webMarker(camera));
        const scale = WebCanvasProfile.scale(template, widthCm, heightCm);
        areaLabel.textContent = '映像の範囲：横 ' + fixed(profile.displayWidthCm, 1) + ' cm × 縦 ' + fixed(profile.displayHeightCm, 1) + ' cm'
          + (scale < 0.999 ? '（画面が小さいので ' + fixed(scale * 100, 0) + '% に縮めます。置く距離は変えず、縞模様の見える範囲が少し狭くなります）' : '（まわりは灰色）');
        distanceLabel.textContent = '端末を置く距離の目安：' + fixed(profile.distanceMinCm, 0) + '〜' + fixed(profile.distanceMaxCm, 0) + ' cm';
      }
      orientationLabel.textContent = sw > sh ? '' : 'いまは縦長です。測るときは横長（スマートフォンは横向き）にしてください。';
      Ui.show(orientationLabel, sw <= sh);
    };

    const setPxPerCm = (value, fromSlider) => {
      pxPerCm = Math.max(WebDisplay.MinPxPerCm, Math.min(WebDisplay.MaxPxPerCm, value));
      if (!fromSlider) slider.value = String(pxPerCm);
      refresh();
    };

    const renderChoices = () => {
      choices.replaceChildren(
        Ui.choice('画面の上（パソコン・タブレット）', camera === WebDisplay.CameraTop, () => { camera = WebDisplay.CameraTop; renderChoices(); refresh(); }),
        Ui.choice('画面の横（スマートフォンを横向き）', camera === WebDisplay.CameraSide, () => { camera = WebDisplay.CameraSide; renderChoices(); refresh(); }));
    };

    slider.addEventListener('input', () => setPxPerCm(parseFloat(slider.value), true));
    fine.appendChild(Ui.buttonBar(
      Ui.secondaryButton('小さく', () => setPxPerCm(pxPerCm * (1 - CoarseStep), false)),
      Ui.secondaryButton('少し小さく', () => setPxPerCm(pxPerCm * (1 - FineStep), false)),
      Ui.secondaryButton('少し大きく', () => setPxPerCm(pxPerCm * (1 + FineStep), false)),
      Ui.secondaryButton('大きく', () => setPxPerCm(pxPerCm * (1 + CoarseStep), false))));
    renderChoices();
    app.ui.every(500, refresh); // 画面の向きやウィンドウの大きさが変わったとき
    refresh();
    return root;
  },

  /** 縦長のあいだに出す画面。横長になったら、自動でホームへ進む。 */
  buildRotate(app) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('みえサイン'));
    const card = Ui.card();
    card.appendChild(Ui.heading('横長にしてください'));
    card.appendChild(Ui.body('縦長の画面では測れません。スマートフォンは横向きにしてください。パソコンでは、ブラウザのウィンドウを横長にしてください。', Ui.SubText));
    root.appendChild(card);
    root.appendChild(Ui.secondaryButton('設定', () => app.showSettings()));
    app.ui.every(500, () => {
      if (WebBridge.screenWidth() > WebBridge.screenHeight()) app.showHome();
    });
    return root;
  },
};
