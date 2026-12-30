// 設定（元: App/UI/Screens/SettingsScreen.cs。設計書の画面一覧）：対象者、映像の種類、練習モード、文字の大きさ、
// 記録の管理と削除、画面の大きさ（Web 版）、このアプリについて（ライセンス）。開発・検証用の画面への入り口は、開発用の機能を出したときだけ。

import { Ui, u } from '../Ui.js';
import { Format } from '../Format.js';
import { fixed } from '../../../Core/Util/MathUtil.js';
import { StimulusMode } from '../../../Core/Models/Enums.js';
import { AppSettings, TextSizeSetting } from '../../../Core/IO/AppSettings.js';
import { MeasurementFlow } from '../../Flow/MeasurementFlow.js';
import { WebDisplay } from '../../Platform/WebDisplay.js';
import { AppVersions } from '../../Platform/DeviceContext.js';

export const SettingsScreen = {
  /** usage は目元の動画の { count, bytes }。 */
  build(app, message, usage) {
    const flow = app.flow;
    const settings = app.settings;
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('設定'));
    if (message) root.appendChild(Ui.note(message));

    // 対象者
    const who = Ui.card();
    who.appendChild(Ui.heading('対象者'));
    who.appendChild(Ui.small('保存するのは呼び名だけです。名前や生年月日は入れないでください。'));
    for (const s of flow.subjects) {
      const id = s.id;
      const row = Ui.el('div', 'wrap');
      const field = textField(s.nickname, '呼び名');
      const error = Ui.small('');
      error.setAttribute('role', 'alert');
      const rename = Ui.secondaryButton('呼び名を変える', async () => {
        const e = await app.store.renameSubject(id, field.value).catch(x => '保存できませんでした：' + (x?.message || x));
        if (e != null) error.textContent = e;
        else app.showSettings('呼び名を変えました。');
      });
      rename.style.marginLeft = u(16);
      const del = Ui.dangerButton('削除する', () => app.confirmDeleteSubject(id));
      del.style.marginLeft = u(16);
      row.appendChild(field);
      row.appendChild(rename);
      row.appendChild(del);
      who.appendChild(row);
      who.appendChild(error);
    }
    const add = Ui.el('div', 'wrap');
    add.style.marginTop = u(12);
    const newField = textField('', '新しい対象者の呼び名');
    newField.placeholder = '呼び名（例：父）';
    const addError = Ui.small('');
    addError.setAttribute('role', 'alert');
    const addButton = Ui.secondaryButton('対象者を加える', async () => {
      const e = await flow.addSubject(newField.value, false);
      if (e != null) addError.textContent = e;
      else app.showSettings('対象者を加えました。');
    });
    addButton.style.marginLeft = u(16);
    add.appendChild(newField);
    add.appendChild(addButton);
    who.appendChild(add);
    who.appendChild(addError);
    root.appendChild(who);

    // 映像の種類と練習モード（Web 版は手に持って測る練習も）
    const measure = Ui.card();
    measure.appendChild(Ui.heading('計測'));
    const modes = Ui.wrap();
    const gratingAllowed = !!(flow.profile && flow.profile.gratingAllowed);
    const grating = Ui.choice('縞模様', flow.mode === StimulusMode.Grating, async () => {
      await flow.setMode(StimulusMode.Grating, false);
      app.showSettings();
    });
    Ui.setEnabled(grating, gratingAllowed);
    const modeLabel = Ui.body('映像の種類', Ui.SubText);
    modeLabel.style.marginRight = u(12);
    modes.appendChild(modeLabel);
    modes.appendChild(grating);
    modes.appendChild(Ui.choice('自分の顔', flow.mode === StimulusMode.Face, async () => {
      await flow.setMode(StimulusMode.Face, false);
      app.showSettings();
    }));
    measure.appendChild(modes);
    if (!gratingAllowed) measure.appendChild(Ui.small('この機器では縞模様を使えません。「自分の顔」の映像で測ります。'));
    measure.appendChild(Ui.small('1つのシリーズでは、同じ端末と同じ映像の種類で測ります。'));
    const practice = Ui.toggle('練習モード（結果に数えない計測にする）', settings.practiceMode, v => flow.setUserPractice(v));
    practice.style.marginTop = u(12);
    measure.appendChild(practice);
    measure.appendChild(Ui.small('置き方の練習や、前回から時間がたっていないときに使います。練習の計測はシリーズに数えません。'));
    // Web 版：手に持って測る練習（仕様では端末をアームかスタンドに固定する。手持ちはいつも練習にする）
    if (flow.handheldAvailable) {
      const hand = Ui.toggle('手に持って測る（練習として記録します）', settings.handheldMode, v => flow.setHandheld(v));
      hand.style.marginTop = u(12);
      measure.appendChild(hand);
      measure.appendChild(Ui.small('アームやスタンドがないときに使います。手の揺れで正しく測れないことがあるため、結果に「手持ち」と揺れの大きさを出し、シリーズに数えません。両手で持ち、ひじを机やひざにのせると揺れが小さくなります。大きく動かすと計測は止まります。'));
    }
    root.appendChild(measure);

    // 見やすさ
    const view = Ui.card();
    view.appendChild(Ui.heading('文字の大きさ'));
    const sizes = Ui.wrap();
    for (const t of Object.values(TextSizeSetting))
      sizes.appendChild(Ui.choice(AppSettings.textSizeLabel(t), settings.textSize === t, () => app.setTextSize(t)));
    view.appendChild(sizes);
    // Web 版：端末の「さらに大きな文字」の代わりに、ブラウザ（端末）の文字の大きさの設定を使う
    view.appendChild(Ui.small('「端末の設定に合わせる」では、ブラウザ（端末）の文字の大きさの設定を使います。画面の読み上げ機能（VoiceOver など）で画面の文字とボタンを読み上げられます。'));
    root.appendChild(view);

    // 記録を守る
    const protect = Ui.card();
    protect.appendChild(Ui.heading('記録の管理'));
    const lockToggle = Ui.toggle('アプリを開くときにパスコードや顔認証を求める', settings.lockEnabled, v => app.setLock(v));
    Ui.setEnabled(lockToggle.input, settings.lockEnabled);
    lockToggle.classList.toggle('disabled', !settings.lockEnabled);
    protect.appendChild(lockToggle);
    protect.appendChild(Ui.small('Web 版ではロックを使えません。端末やパソコンの画面ロックを使ってください。'));
    const backup = Ui.toggle('記録をクラウドへの自動バックアップに含める', settings.backupEnabled, v => app.setBackup(v));
    backup.style.marginTop = u(12);
    Ui.setEnabled(backup.input, false);
    backup.classList.add('disabled');
    protect.appendChild(backup);
    protect.appendChild(Ui.small('Web 版では、記録をこのブラウザの中（サイトのデータ）だけに保存し、自動でどこかへ送ることはありません。ブラウザの閲覧データやサイトのデータを消すと、記録も消えます。共用のパソコンでは、使い終わったら記録を削除してください。'));
    protect.appendChild(Ui.body('目元の動画：' + usage.count + ' 本（' + Format.megabytes(usage.bytes) + '）', Ui.SubText));
    const deleteVideos = Ui.dangerButton('目元の動画をすべて削除する（記録は残す）', () => app.confirmDeleteAllVideos());
    Ui.setEnabled(deleteVideos, usage.count > 0);
    protect.appendChild(deleteVideos);
    protect.appendChild(Ui.small('動画は自動では消えません。空き容量が足りないときは、動画だけを消すと記録と結果を残したまま空きを増やせます。'));
    protect.appendChild(Ui.dangerButton('すべての記録を削除する', () => app.confirmDeleteAll()));
    protect.appendChild(Ui.small('端末を手放すときは、すべての記録を削除してください。削除した記録は元に戻せません。'));
    root.appendChild(protect);

    // Web 版：画面の大きさの設定
    const web = Ui.card();
    web.appendChild(Ui.heading('画面の大きさ（Web 版）'));
    if (WebDisplay.calibrated) {
      const s = WebDisplay.current;
      web.appendChild(Ui.row('1 cm あたりの画素数', fixed(s.pxPerCm, 1)));
      web.appendChild(Ui.row('カメラの位置', s.camera === WebDisplay.CameraSide ? '画面の横（スマートフォンを横向き）' : '画面の上（パソコン・タブレット）'));
    }
    web.appendChild(Ui.secondaryButton('画面の大きさを合わせ直す', () => app.showWebDisplay(true)));
    web.appendChild(Ui.small('別の画面（モニター）に替えたときや、カメラの位置を変えたときは、合わせ直してください。'));
    root.appendChild(web);

    // このアプリについて
    const about = Ui.card();
    about.appendChild(Ui.heading('このアプリについて'));
    about.appendChild(Ui.row('アプリの版', AppVersions.App));
    about.appendChild(Ui.row('パラメータの版', app.config.params.version));
    about.appendChild(Ui.row('端末', (app.device.profile ? app.device.profile.displayName : '対応していない機種') + '（' + app.device.modelIdentifier + '）'));
    about.appendChild(Ui.buttonBar(
      Ui.secondaryButton('初回の注意をもう一度読む', () => app.showFirstRun(true)),
      Ui.secondaryButton('この端末の情報', () => app.showDeviceInfo()),
      Ui.secondaryButton('使っている第三者のもの', () => app.showLicenses())));
    root.appendChild(about);

    if (MeasurementFlow.developmentOptionsAvailable) {
      const dev = Ui.card();
      dev.appendChild(Ui.heading('開発・検証用'));
      dev.appendChild(Ui.small('開発用の機能を出したとき（ページのアドレスに ?dev=1 を付けたとき）だけに出ます。'));
      dev.appendChild(Ui.buttonBar(
        Ui.secondaryButton('目の追跡の確認', () => app.showEyeTrackingCheck()),
        Ui.secondaryButton('映像の確認', () => app.showStimulusCheck())));
      dev.appendChild(Ui.toggle('人工の対象者で通す（カメラを使わない。いつも練習）', flow.simulated, v => {
        flow.setSimulated(v);
        app.showSettings();
      }));
      if (flow.simulated) {
        dev.appendChild(Ui.toggle('途中で目を閉じる（映像の始まりから' + fixed(MeasurementFlow.SimulatedCloseAfterSec, 0) + '秒後に'
          + fixed(MeasurementFlow.SimulatedCloseForSec, 1) + '秒。一時停止とやり直しの確認）', flow.simulatePause, v => flow.setSimulatePause(v)));
        dev.appendChild(Ui.toggle('映像に反応しない（V-02・V-03 の流れの確認）', flow.simulateUnresponsive, v => flow.setSimulateUnresponsive(v)));
      }
      dev.appendChild(Ui.small('人工の対象者は映像の向きを知って動くため、記録に「人工」と残し、判定には使いません。'));
      root.appendChild(dev);
      root.appendChild(validationCard(app));
    }

    root.appendChild(Ui.primaryButton('ホームへ', () => app.showHome()));
    return root;
  },
};

/** 検証用のモード（M6）：オンオフ、パラメータの切り替え、集計、書き出し、パラメータの比較。 */
function validationCard(app) {
  const s = app.settings;
  const card = Ui.card();
  card.appendChild(Ui.heading('検証用のモード'));
  card.appendChild(Ui.toggle('検証用のモード（計測を「検証」として残し、シリーズに数えない）', s.validationMode, v => app.setValidationMode(v)));
  card.appendChild(Ui.small('仕様書の検証要件（V-01〜V-11）を行うときだけ使います。手順は Docs/06_validation_procedures.md にあります。'));
  if (!s.validationMode) return card;

  card.appendChild(Ui.body('計測に使うパラメータ（いま：' + app.config.params.version + '、' + app.config.paramsFile + '）', Ui.SubText));
  const files = Ui.wrap();
  for (const file of app.config.availableParamsFiles()) {
    const label = file === app.config.activeParamsFile ? file + '（ふだん使うもの）' : file;
    files.appendChild(Ui.choice(label, file === app.config.paramsFile, () => app.setValidationParams(file)));
  }
  card.appendChild(files);
  card.appendChild(Ui.small('判定の基準（企画書の値）は変えられません。検証用のモードを切ると、ふだん使うパラメータに戻ります。'));
  card.appendChild(Ui.buttonBar(
    Ui.secondaryButton('検証の集計を見る', () => app.showValidationSummary()),
    Ui.secondaryButton('検証の記録を書き出す（CSV）', () => app.exportValidationCsv()),
    Ui.secondaryButton('いまのパラメータで解析し直して比べる', () => app.compareParams())));
  card.appendChild(Ui.small('解析し直して比べるときは、保存した記録の結果を変えずに、比べた表だけを書き出します。'));
  return card;
}

function textField(value, label) {
  const f = document.createElement('input');
  f.type = 'text';
  f.className = 'text-field';
  f.maxLength = 20;
  f.autocomplete = 'off';
  f.spellcheck = false;
  f.value = value;
  f.setAttribute('aria-label', label);
  f.style.width = u(420);
  f.style.flex = '0 1 auto';
  return f;
}
