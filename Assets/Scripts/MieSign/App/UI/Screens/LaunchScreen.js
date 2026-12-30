// 起動のときの画面と、この端末の情報（元: App/UI/Screens/LaunchScreen.cs）。

import { Ui } from '../Ui.js';
import { fixed } from '../../../Core/Util/MathUtil.js';
import { AppVersions } from '../../Platform/DeviceContext.js';
import { WebDisplay } from '../../Platform/WebDisplay.js';
import { WebBridge } from '../../Platform/WebBridge.js';

export const LaunchScreen = {
  /** この端末の情報（設定から開く）。端末プロファイル、本番の計測ができるか、版。 */
  buildDeviceInfo(config, device, onBack) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('この端末'));
    if (device) root.appendChild(LaunchScreen.deviceCard(device));
    if (config && device) root.appendChild(LaunchScreen.versionCard(config, device));
    root.appendChild(Ui.primaryButton('もどる', onBack));
    return root;
  },

  /** 端末プロファイルに当てはまらない機種では計測を始めない（F-18）。 */
  buildUnsupported(config, device, onSettings) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('みえサイン'));
    const card = Ui.card();
    card.appendChild(Ui.heading('この機種には対応していません'));
    card.appendChild(Ui.body('画面の大きさやカメラの位置が確かめられていない機種では、計測を始められません。', Ui.SubText));
    root.appendChild(card);
    if (device) root.appendChild(LaunchScreen.deviceCard(device));
    if (config && device) root.appendChild(LaunchScreen.versionCard(config, device));
    if (onSettings) root.appendChild(Ui.secondaryButton('設定', onSettings));
    return root;
  },

  deviceCard(device) {
    const dev = Ui.card();
    dev.appendChild(Ui.heading('この端末'));
    dev.appendChild(Ui.row('モデル識別子', device.modelIdentifier || '（取得できません）'));
    const profile = device.profile;
    if (profile) {
      dev.appendChild(Ui.row('端末プロファイル', profile.displayName + '（' + profile.id + '）'));
      dev.appendChild(Ui.row('置く距離の目安', fixed(profile.distanceMinCm, 0) + '〜' + fixed(profile.distanceMaxCm, 0) + ' cm'));
      dev.appendChild(Ui.row('映像の種類', profile.gratingAllowed ? '縞模様・自分の顔' : '自分の顔だけ'));
    } else {
      dev.appendChild(Ui.row('端末プロファイル', '当てはまるものがありません', Ui.Caution));
    }
    const hz = WebBridge.refreshRate;
    dev.appendChild(Ui.row('画面', WebBridge.screenWidth() + ' × ' + WebBridge.screenHeight() + ' px、' + (hz > 0 ? fixed(hz, 0) : '-') + ' Hz'));
    if (WebDisplay.calibrated) {
      const s = WebDisplay.current;
      dev.appendChild(Ui.row('画面の大きさの設定', fixed(s.pxPerCm, 1) + ' 画素/cm、カメラは' + (s.camera === WebDisplay.CameraSide ? '画面の横' : '画面の上')));
      if (profile) dev.appendChild(Ui.row('映像の範囲', fixed(profile.displayWidthCm, 1) + ' × ' + fixed(profile.displayHeightCm, 1) + ' cm'));
    }
    const blockers = device.realMeasurementBlockers();
    if (blockers.length === 0) {
      dev.appendChild(Ui.row('本番の計測', 'できます'));
    } else {
      dev.appendChild(Ui.row('本番の計測', 'できません（練習だけ）', Ui.Caution));
      for (const b of blockers) dev.appendChild(Ui.small('・' + b));
    }
    return dev;
  },

  versionCard(config, device) {
    const ver = Ui.card();
    ver.appendChild(Ui.heading('設定と版'));
    ver.appendChild(Ui.row('判定パラメータ', config.params.version + '（' + config.paramsFile + '）'));
    ver.appendChild(Ui.row('端末プロファイル', device.profilesVersion || '-'));
    ver.appendChild(Ui.row('アプリ', AppVersions.App));
    ver.appendChild(Ui.row('エンジン', AppVersions.Engine));
    ver.appendChild(Ui.row('解析', AppVersions.Analyzer));
    ver.appendChild(Ui.row('目の追跡', AppVersions.Tracker));
    ver.appendChild(Ui.row('文字', '端末の日本語のフォント（ブラウザの既定）'));
    return ver;
  },

  /** 設定ファイルを読み込んでいるあいだの画面。 */
  buildLoading() {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('みえサイン'));
    const card = Ui.card();
    card.appendChild(Ui.heading('読み込んでいます'));
    card.appendChild(Ui.body('設定を読み込んでいます。しばらくお待ちください。', Ui.SubText));
    root.appendChild(card);
    return root;
  },

  buildError(message) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('みえサイン'));
    const card = Ui.card();
    card.appendChild(Ui.heading('設定ファイルを読めませんでした'));
    card.appendChild(Ui.body(message, Ui.Caution));
    card.appendChild(Ui.body('このままでは計測できません。通信の状態を確かめてページを開き直すか、開発者に連絡してください。', Ui.SubText));
    root.appendChild(card);
    return root;
  },
};
