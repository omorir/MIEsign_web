// アプリの土台（元: App/MieSignApp.cs）。起動時に1つだけ作り、設定の読み込み、端末の判定、画面の表示を受け持つ。
// Web 版：設定ファイルは同じサイトの URL から読む。記録はこのブラウザの中（IndexedDB）に置く。外へは何も送らない。
// 保存先の読み書きは非同期なので、画面を出す前に読み終えてから出す（読むあいだに別の画面に移ったら、古い方は出さない）。

import { MeasurementKind } from '../Core/Models/Enums.js';
import { MeasurementStore } from '../Core/IO/MeasurementStore.js';
import { AppSettings } from '../Core/IO/AppSettings.js';
import { SeriesJudge } from '../Core/Judgment/SeriesJudge.js';
import { ReportBuilder, ReportInput } from '../Core/Report/ReportBuilder.js';
import { BlindScoring } from '../Core/Validation/BlindScoring.js';
import { ParamsComparison } from '../Core/Validation/ParamsComparison.js';
import { ValidationCatalog } from '../Core/Validation/ValidationCatalog.js';
import { ValidationCsv } from '../Core/Validation/ValidationCsv.js';
import { StimulusSequence } from '../Core/Stimulus/StimulusSequence.js';
import { StimulusSafety } from '../Core/Stimulus/StimulusSafety.js';
import { StimulusMode, TrialKind } from '../Core/Models/Enums.js';
import { AppConfig, WebConfigLoader } from './Config/AppConfig.js';
import { AppStorage } from './Platform/AppStorage.js';
import { AppVersions, DeviceContext } from './Platform/DeviceContext.js';
import { WebBridge } from './Platform/WebBridge.js';
import { WebDisplay } from './Platform/WebDisplay.js';
import { CueSound } from './Audio/CueSound.js';
import { EyeTrackingService } from './Tracking/EyeTrackingService.js';
import { PlaceholderFaceSource } from './Stimulus/FaceImageSource.js';
import { StimulusArea, StimulusPanel } from './Stimulus/StimulusPanel.js';
import { StimulusPlayer } from './Stimulus/StimulusPlayer.js';
import { SafetyInputReader } from './Safety/SafetyInputReader.js';
import { MeasurementFlow } from './Flow/MeasurementFlow.js';
import { UiRoot } from './UI/UiRoot.js';
import { Format } from './UI/Format.js';
import { LaunchScreen } from './UI/Screens/LaunchScreen.js';
import { ConfirmScreen, FirstRunScreen, LicenseScreen, LockScreen } from './UI/Screens/SimpleScreens.js';
import { WebDisplayScreen } from './UI/Screens/WebDisplayScreen.js';
import { SettingsScreen } from './UI/Screens/SettingsScreen.js';
import { RecordsScreen } from './UI/Screens/RecordsScreen.js';
import { ResultScreen, ResultView } from './UI/Screens/ResultScreen.js';
import { VideoReviewScreen } from './UI/Screens/VideoReviewScreen.js';
import { StimulusCheckScreen } from './UI/Screens/StimulusCheckScreen.js';
import { EyeTrackingCheckScreen } from './UI/Screens/EyeTrackingCheckScreen.js';
import { ValidationSummaryScreen } from './UI/Screens/ValidationSummaryScreen.js';

const message = e => (e && e.message) || String(e);
/** CSV などを UTF-8（BOM つき）で書く（C# の new UTF8Encoding(true) と同じ。表計算ソフトで文字化けしないように）。 */
const bom = s => '\uFEFF' + s;
/** その端末の時間帯（IANA の名前）。 */
const localTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

/** 端末の文字の大きさ（1.0 が標準）。iPhone・iPad は「さらに大きな文字」、ほかはブラウザの文字の大きさの設定。 */
function systemFontScale() {
  try {
    // iPadOS の Safari は Mac として名乗るので、タッチの点の数で見分ける
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios && typeof CSS !== 'undefined' && CSS.supports && CSS.supports('font', '-apple-system-body')) {
      const probe = document.createElement('span');
      probe.style.font = '-apple-system-body';
      probe.style.position = 'absolute';
      probe.style.visibility = 'hidden';
      document.body.appendChild(probe);
      const size = parseFloat(getComputedStyle(probe).fontSize);
      probe.remove();
      if (size > 0) return size / 17.0; // iOS の標準の本文の大きさ
    }
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return root > 0 ? root / 16.0 : 1.0;
  } catch {
    return 1.0;
  }
}

export class MieSignApp {
  /** 裏に回っていた時間がこれより長ければ、戻ったときにロックする（秒。Web 版ではロックを使わない）。 */
  static RelockAfterSec = 30;
  /** 映像の確認で、開始前の灰色の長さ（計測の 5 秒より短くする）。 */
  static CheckInitialGraySec = 1.0;

  static megabytes(bytes) { return Format.megabytes(bytes); }

  constructor(host, configBaseUrl, build) {
    this._configBaseUrl = configBaseUrl;
    this._build = build;
    this._nav = 0;
    this._unlocked = false;
    this.config = null;
    this.device = null;
    this.ui = new UiRoot(host);
    this.cues = new CueSound();
    this.stimulus = new StimulusPanel(document.body);
    this.player = new StimulusPlayer();
    /** 「自分の顔」の映像のもと（カメラがないときの代わりの図形）。 */
    this.faceSource = new PlaceholderFaceSource();
    this.tracking = new EyeTrackingService();
    /** 設定ファイルを読めなかったときの理由（読めたら null）。 */
    this.configError = null;
    this.store = null;
    this.flow = null;
    /** 起動時に知らせること（解析のやり直しなど）。なければ null。 */
    this.startupNotice = null;
    this.settings = new AppSettings();
    this._onStimulusCheckEnded = player => {
      player.ended.delete(this._onStimulusCheckEnded);
      this.showStimulusCheck(StimulusCheckScreen.summarize(player, this.config.params));
    };
  }

  // ---------------- 起動 ----------------

  async start() {
    this._hookPage();
    WebBridge.measureRefreshRate();
    SafetyInputReader.listen();
    this._show(LaunchScreen.buildLoading());
    let config = null, error = null;
    try {
      config = AppConfig.load(await WebConfigLoader.load(this._configBaseUrl, this._build));
    } catch (e) {
      error = message(e);
    }
    await this._finishStartup(config, error);
    this._loop();
  }

  /** 設定を読んだあとの起動の続き：端末の判定 → 保存先 → 最初の画面。 */
  async _finishStartup(config, error) {
    if (error == null) {
      try {
        this.config = config;
        this.device = DeviceContext.detect(config);
      } catch (e) {
        error = message(e);
      }
    }
    if (error != null) {
      this.configError = error;
      console.error('[MieSign] 設定ファイルを読めません: ' + error);
    }
    if (this.configError == null) await this._prepareStorage();
    if (this.configError != null) this._show(LaunchScreen.buildError(this.configError));
    else {
      // 目の追跡の部品は大きいので、先に読み込み始めておく（位置合わせを始めたときに待たないように）
      EyeTrackingService.preload(this.config.params).catch(e => console.warn('[MieSign] 目の追跡の部品を読み込めません: ' + message(e)));
      await this.showStart();
    }
  }

  /** 保存先を用意し、解析が終わっていない記録があれば解析し直す（設計書「状態と例外処理」）。 */
  async _prepareStorage() {
    const { fs, error } = await AppStorage.prepare();
    if (error != null) {
      this.configError = error;
      return;
    }
    this.store = new MeasurementStore(fs);
    this.settings = await this.store.loadSettings();
    await WebDisplay.load(fs);
    AppStorage.applyBackup(this.settings.backupEnabled);
    this._applyTextScale();
    this.flow = new MeasurementFlow(this);
    await this._applyValidationParams();
    try {
      // 記録の版のパラメータで解析し直す（検証でパラメータを切り替えていても）
      const n = await MeasurementFlow.reanalyzePending(this.store, v => this.config.paramsForVersion(v));
      if (n > 0) this.startupNotice = '前回、解析の途中で閉じた記録 ' + n + ' 件を、保存した記録から解析し直しました。';
    } catch (e) {
      console.error('[MieSign] 解析のやり直しに失敗しました: ' + message(e));
    }
  }

  /** 毎フレームの更新（目の追跡の人工の動き → 計測の流れ → 映像）。 */
  _loop() {
    const step = () => {
      requestAnimationFrame(step);
      try {
        this.tracking.update();
        this.flow?.update();
        this.player.update();
      } catch (e) {
        console.error(e);
      }
    };
    requestAnimationFrame(step);
  }

  /** ページが裏に回った・戻った・焦点が外れたときの知らせを受ける。 */
  _hookPage() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        // 計測中は映像の再生が中止を受け持つ。位置合わせとカウントダウンは計測の準備に戻す
        this.player.onAppHidden();
        this.tracking.onAppHidden();
        this.flow?.onAppHidden();
      } else {
        this.player.onAppVisible();
      }
    });
    window.addEventListener('blur', () => this.player.onFocusChanged(false));
    window.addEventListener('focus', () => this.player.onFocusChanged(true));
    window.addEventListener('resize', () => {
      if (this.settings.textSize === 'System') this._applyTextScale();
    });
  }

  // ---------------- 画面の行き来 ----------------

  /** 新しい画面へ移り始める（読み込みのあいだに別の画面へ移ったら、古い方を出さないための番号）。 */
  beginNav() { return ++this._nav; }
  stillNav(n) { return n === this._nav; }

  _show(screen, scroll = true) {
    this.beginNav();
    this.ui.show(screen, scroll);
  }

  /** 起動したとき：初回の注意と同意 → ロック → ホーム。 */
  async showStart() {
    if (!this.settings.consentDone) {
      this.showFirstRun(false);
      return;
    }
    // Web 版ではロックを使えない（AppLock.Available が false）
    await this.showHome();
  }

  _prepareUi() {
    this.stimulus.hide();
    this.tracking.stopAll();
    this.ui.setVisible(true);
  }

  /** ホーム（計測の準備）。画面の大きさの設定がまだのときや縦長のときは、その画面にする。 */
  async showHome() {
    this._prepareUi();
    if (this.device && this.flow) {
      if (!WebDisplay.calibrated) {
        this.showWebDisplay(false);
        return;
      }
      if (WebBridge.screenWidth() <= WebBridge.screenHeight()) {
        this._show(WebDisplayScreen.buildRotate(this));
        return;
      }
    }
    if (!this.device?.profile || !this.flow) {
      this._show(LaunchScreen.buildUnsupported(this.config, this.device, this.store ? () => this.showSettings() : null));
      return;
    }
    const notice = this.startupNotice;
    this.startupNotice = null;
    await this.flow.showHome(notice);
  }

  showFirstRun(readOnly) {
    this._prepareUi();
    this._show(FirstRunScreen.build(readOnly, async () => {
      this.settings.consentVersion = AppSettings.CurrentConsentVersion;
      this.settings.consentUtc = new Date();
      await this.saveSettings();
      this._unlocked = true; // 同意したばかりの人にはロックを求めない
      await this.showStart();
    }, () => this.showSettings()));
  }

  async showSettings(msg = null) {
    this._prepareUi();
    if (!this.store || !this.flow || !this.device?.profile) {
      this._show(LaunchScreen.buildDeviceInfo(this.config, this.device, () => this.showHome()));
      return;
    }
    const nav = this.beginNav();
    await this.flow.refreshSelection();
    const usage = await this.store.videoUsage();
    if (!this.stillNav(nav)) return;
    this.ui.show(SettingsScreen.build(this, msg, usage));
  }

  /** 画面の大きさの設定（カードで合わせる・カメラの位置）。 */
  showWebDisplay(fromSettings, msg = null) {
    this._prepareUi();
    this._show(WebDisplayScreen.build(this, fromSettings, msg));
  }

  /** 画面の大きさの設定を保存する。 */
  async saveWebDisplay(pxPerCm, camera, fromSettings) {
    const error = this.store ? await WebDisplay.save(this.store.fs, pxPerCm, camera) : '記録の保存先がありません。';
    if (error != null) {
      this.showWebDisplay(fromSettings, error);
      return;
    }
    if (fromSettings) await this.showSettings('画面の大きさの設定を保存しました。');
    else await this.showHome();
  }

  showDeviceInfo() {
    this._prepareUi();
    this._show(LaunchScreen.buildDeviceInfo(this.config, this.device, () => this.showSettings()));
  }

  showLicenses() {
    this._prepareUi();
    this._show(LicenseScreen.build(() => this.showSettings()));
  }

  async showRecords(msg = null) {
    this._prepareUi();
    const nav = this.beginNav();
    await this.flow.refreshSelection();
    const records = await this.store.loadAllRecords();
    if (!this.stillNav(nav)) return;
    this.ui.show(RecordsScreen.build(this, msg, records));
  }

  /** 計測の結果を出す（計測の直後と、記録から開いたとき）。 */
  async showRecord(r, error, fromRecords, notice = null) {
    this._prepareUi();
    const nav = this.beginNav();
    const series = await this.flow.seriesFor(r);
    const videoNote = await this.flow.videoNote(r);
    const videoPath = await this.store.findVideo(r.id);
    if (!this.stillNav(nav)) return;
    const back = fromRecords ? () => this.showRecords() : () => this.showHome();
    const view = new ResultView({
      record: r,
      series,
      error,
      notice,
      videoNote,
      hasVideo: !!r.videoFile && !!videoPath,
      onVideo: async () => {
        this._prepareUi();
        const nav2 = this.beginNav();
        const frames = (await this.store.loadFrames(r.id).catch(() => null)) ?? [];
        const path = await this.store.findVideo(r.id);
        const blob = path ? await this.store.fs.readBlob(path).catch(() => null) : null;
        if (!this.stillNav(nav2)) return;
        this.ui.show(VideoReviewScreen.build(this, r, frames, blob, () => this.showRecord(r, error, fromRecords)));
      },
      onExport: () => this.exportRecord(r, fromRecords),
      onDelete: fromRecords ? () => this.confirmDeleteRecord(r) : null,
      onDeleteVideo: videoPath ? () => this.confirmDeleteVideo(r, fromRecords) : null,
      onBlindExport: r.kind === MeasurementKind.Validation && BlindScoring.canExport(r) && videoPath
        ? () => this.exportBlindScoring(r, fromRecords) : null,
      onBack: back,
      backLabel: fromRecords ? '記録へもどる' : 'ホームへ',
    });
    this.ui.show(ResultScreen.build(view));
  }

  showLock(msg) {
    this._prepareUi();
    // Web 版ではロックを使えないので、解除はそのままホームへ進む
    this._show(LockScreen.build(msg, () => {
      this._unlocked = true;
      this.showHome();
    }));
  }

  /** 取り消せない操作の確認の画面。 */
  confirm(title, msg, okLabel, onOk, onCancel) {
    this._prepareUi();
    let done = false;
    const once = fn => async () => {
      if (done) return;
      done = true;
      await fn();
    };
    this._show(ConfirmScreen.build(title, msg, okLabel, once(onOk), once(onCancel)));
  }

  confirmDeleteRecord(r) {
    this.confirm('記録を削除しますか', Format.monthDayTime(r.startUtc) + ' の計測の記録と目元の動画を削除します。削除した記録は元に戻せません。', '削除する', async () => {
      try {
        await this.store.deleteMeasurement(r.id);
      } catch (e) {
        await this.showRecords('削除できませんでした：' + message(e));
        return;
      }
      await this.showRecords('記録を削除しました。');
    }, () => this.showRecord(r, null, true));
  }

  async confirmDeleteVideo(r, fromRecords) {
    const path = await this.store.findVideo(r.id);
    const size = path ? Math.max(0, await this.store.fs.size(path)) : 0;
    this.confirm('目元の動画を削除しますか', Format.monthDayTime(r.startUtc)
      + ' の計測の目元の動画（' + Format.megabytes(size) + '）を削除します。計測の記録と結果は残ります。削除した動画は元に戻せません。',
    '削除する', async () => {
      try {
        await this.store.deleteVideo(r.id, new Date());
      } catch (e) {
        await this.showRecord(r, '削除できませんでした：' + message(e), fromRecords);
        return;
      }
      await this.showRecord(r, null, fromRecords, '目元の動画を削除しました。記録と結果は残っています。');
    }, () => this.showRecord(r, null, fromRecords));
  }

  async confirmDeleteAllVideos() {
    const { count, bytes } = await this.store.videoUsage();
    this.confirm('目元の動画をすべて削除しますか', 'すべての計測の目元の動画 ' + count + ' 本（' + Format.megabytes(bytes) + '）を削除します。計測の記録と結果は残ります。削除した動画は元に戻せません。',
      'すべて削除する', async () => {
        try {
          const { count: n, bytes: freed } = await this.store.deleteAllVideos(new Date());
          await this.showSettings('目元の動画 ' + n + ' 本（' + Format.megabytes(freed) + '）を削除しました。');
        } catch (e) {
          await this.showSettings('削除できませんでした：' + message(e));
        }
      }, () => this.showSettings());
  }

  /** 対象者と、その方の記録をすべて消す（取扱説明書「記録の画面で、対象の方ごとに削除できます」。設定からも）。 */
  async confirmDeleteSubject(subjectId, fromRecords = false) {
    const back = fromRecords ? () => this.showRecords() : () => this.showSettings();
    await this.flow.refreshSelection();
    const name = this.flow.subjectName(subjectId);
    this.confirm('対象者を削除しますか', name + ' さんと、その計測の記録と目元の動画をすべて削除します。削除した記録は元に戻せません。', '削除する', async () => {
      let n;
      try {
        n = await this.store.deleteSubject(subjectId);
      } catch (e) {
        const fail = '削除できませんでした：' + message(e);
        if (fromRecords) await this.showRecords(fail);
        else await this.showSettings(fail);
        return;
      }
      if (this.settings.subjectId === subjectId) {
        this.settings.subjectId = '';
        await this.saveSettings();
      }
      const done = name + ' さんと、計測の記録 ' + n + ' 件を削除しました。';
      if (fromRecords) await this.showRecords(done);
      else await this.showSettings(done);
    }, back);
  }

  confirmDeleteAll() {
    this.confirm('すべての記録を削除しますか', 'すべての対象者と、計測の記録と目元の動画を削除します。削除した記録は元に戻せません。', 'すべて削除する', async () => {
      try {
        await this.store.deleteAllRecords();
      } catch (e) {
        await this.showSettings('削除できませんでした：' + message(e));
        return;
      }
      this.settings.subjectId = '';
      await this.saveSettings();
      await this.showSettings('すべての記録を削除しました。');
    }, () => this.showSettings());
  }

  // ---------------- 書き出し ----------------

  /** 計測の報告書（PDF）と目元の動画を書き出す（F-15。利用者が押したときだけ）。 */
  async exportRecord(r, fromRecords) {
    const [msg, ok] = await this._export(r.subjectId, r);
    await this.showRecord(r, ok ? null : msg, fromRecords, ok ? msg : null);
  }

  /** 対象者の記録すべての報告書を書き出す。 */
  async exportSubject(subjectId) {
    const [msg] = await this._export(subjectId, null);
    await this.showRecords(msg);
  }

  async _export(subjectId, target) {
    try {
      await this.flow.refreshSelection();
      const all = await this.store.loadAllRecords();
      const records = all.filter(m => m.subjectId === subjectId && !m.simulated);
      if (target && target.simulated) records.push(target);
      const now = new Date();
      const stamp = Format.stamp(target ? target.startUtc : now);
      const videoPath = target ? await this.store.findVideo(target.id) : null;
      const withVideo = !!target && !!target.videoFile && !!videoPath;
      const summaries = all.filter(m => m.subjectId === subjectId && !m.simulated).map(m => m.toSummary());
      const input = new ReportInput({
        subjectNickname: this.flow.subjectName(subjectId),
        target,
        measurements: records,
        series: SeriesJudge.build(summaries, this.config.params, now),
        nowUtc: now,
        timeZone: localTimeZone(),
        appVersion: AppVersions.App,
        videoIncluded: withVideo,
        videoDeleted: !!target && await this.store.videoDeleted(target.id),
      });
      const files = [{ name: 'みえサイン報告書_' + stamp + '.pdf', data: ReportBuilder.buildPdf(input) }];
      if (withVideo) {
        const blob = await this.store.fs.readBlob(videoPath);
        files.push({ name: '目元の動画_' + stamp + (videoPath.endsWith('.webm') ? '.webm' : '.mp4'), data: blob });
      }
      await WebBridge.downloadFiles(files);
      return [WebBridge.handedOffMessage(withVideo ? '報告書と目元の動画' : '報告書'), true];
    } catch (e) {
      console.error('[MieSign] 書き出せませんでした: ' + message(e));
      return ['書き出せませんでした：' + message(e), false];
    }
  }

  // ---------------- 検証用のモード（M6） ----------------

  async setValidationMode(on) {
    this.settings.validationMode = on;
    await this.saveSettings();
    const error = await this._applyValidationParams();
    await this.showSettings(error ?? (on ? '検証用のモードにしました。ホームで試験と条件を選んで測ります。' : '検証用のモードを切りました。ふだん使うパラメータに戻しました。'));
  }

  async setValidationParams(file) {
    this.settings.validationParamsFile = file === this.config.activeParamsFile ? '' : file;
    await this.saveSettings();
    const error = await this._applyValidationParams();
    await this.showSettings(error ?? '次の計測から、パラメータの版 ' + this.config.params.version + '（' + this.config.paramsFile + '）を使います。');
  }

  async setValidationCondition(test, condition) {
    const t = ValidationCatalog.find(test);
    if (!t) return;
    this.settings.validationTest = t.id;
    this.settings.validationCondition = t.conditions.some(c => c.code === condition) ? condition : t.conditions.length > 0 ? t.conditions[0].code : '';
    await this.saveSettings();
    await this.showHome();
  }

  /** 検証用のモードのときだけ、選んだパラメータを使う。読めなければふだんのものに戻し、理由を返す。 */
  async _applyValidationParams() {
    const use = this.settings.validationMode && MeasurementFlow.developmentOptionsAvailable;
    try {
      this.config.useParams(use ? this.settings.validationParamsFile : null);
      return null;
    } catch (e) {
      console.error('[MieSign] 検証用のパラメータを読めません: ' + message(e));
      this.config.useParams(null);
      this.settings.validationParamsFile = '';
      await this.saveSettings();
      return 'パラメータのファイルを読めないため、ふだん使うものに戻しました（' + message(e) + '）。';
    }
  }

  async showValidationSummary(msg = null) {
    this._prepareUi();
    const nav = this.beginNav();
    const records = await this.store.loadAllRecords();
    if (!this.stillNav(nav)) return;
    this.ui.show(ValidationSummaryScreen.build(this, msg, records));
  }

  async _validationRecords() {
    return (await this.store.loadAllRecords())
      .filter(r => r.kind === MeasurementKind.Validation && (MeasurementFlow.developmentOptionsAvailable || !r.simulated));
  }

  /** 検証の計測を CSV で書き出す（1行1計測の表と、1行1試行の表）。 */
  async exportValidationCsv() {
    try {
      await this.flow.refreshSelection();
      const records = await this._validationRecords();
      const stamp = Format.stamp(new Date());
      const name = id => this.flow.subjectName(id);
      await WebBridge.downloadFiles([
        { name: '検証の計測_' + stamp + '.csv', data: bom(ValidationCsv.sessions(records, name, localTimeZone())) },
        { name: '検証の試行_' + stamp + '.csv', data: bom(ValidationCsv.trials(records, name)) },
      ]);
      await this.showValidationSummary(WebBridge.handedOffMessage('検証の計測 ' + records.length + ' 件の表'));
    } catch (e) {
      await this.showValidationSummary('書き出せませんでした：' + message(e));
    }
  }

  /** 検証の計測を、いま選んでいるパラメータで解析し直し、保存してある結果と比べた表を書き出す。記録の結果は変えない。 */
  async compareParams() {
    try {
      await this.flow.refreshSelection();
      const p = this.config.params;
      const rows = await ParamsComparison.compare(await this._validationRecords(), r => this.store.analyzeWith(r, p));
      const file = 'パラメータの比較_' + p.version + '_' + Format.stamp(new Date()) + '.csv';
      await WebBridge.downloadFiles([{ name: file, data: bom(ParamsComparison.toCsv(rows, p.version, id => this.flow.subjectName(id))) }]);
      const summary = 'パラメータの版 ' + p.version + ' で解析し直しました。' + ParamsComparison.summary(rows) + '。';
      await this.showValidationSummary(summary + WebBridge.handedOffMessage('比べた表'));
    } catch (e) {
      await this.showValidationSummary('比べられませんでした：' + message(e));
    }
  }

  /** 盲検の採点用（V-05）：目元の動画、採点の表（試行の区間だけ）、答えの表、採点のしかたを書き出す。 */
  async exportBlindScoring(r, fromRecords) {
    try {
      const stamp = Format.stamp(r.startUtc);
      const path = await this.store.findVideo(r.id);
      if (!path) throw new Error('目元の動画がありません。');
      const video = '目元の動画_' + stamp + (path.endsWith('.webm') ? '.webm' : '.mp4');
      const p = this.config.params;
      const when = Format.yearMonthDayTime(r.startUtc);
      await WebBridge.downloadFiles([
        { name: video, data: await this.store.fs.readBlob(path) },
        { name: BlindScoring.SheetFile, data: bom(BlindScoring.sheet(r, p)) },
        { name: BlindScoring.KeyFile, data: bom(BlindScoring.key(r)) },
        { name: BlindScoring.ReadMeFile, data: bom(BlindScoring.readMe(r, p, video, when)) },
      ]);
      const msg = WebBridge.handedOffMessage('盲検の採点用のファイル');
      await this.showRecord(r, null, fromRecords, msg + '答えの表は、採点が終わるまで採点する人に渡さないでください。');
    } catch (e) {
      await this.showRecord(r, '書き出せませんでした：' + message(e), fromRecords);
    }
  }

  // ---------------- 設定 ----------------

  async saveSettings() {
    if (!this.store) return;
    try {
      await this.store.saveSettings(this.settings);
    } catch (e) {
      console.error('[MieSign] 設定を保存できません: ' + message(e));
    }
  }

  async setTextSize(size) {
    this.settings.textSize = size;
    await this.saveSettings();
    this._applyTextScale();
    await this.showSettings();
  }

  async setLock(_on) {
    // Web 版ではロックを使えない（AppLock.Available が false なので、入れても切る）
    this.settings.lockEnabled = false;
    this._unlocked = true;
    await this.saveSettings();
  }

  async setBackup(on) {
    this.settings.backupEnabled = on;
    await this.saveSettings();
    AppStorage.applyBackup(on);
  }

  _applyTextScale() { this.ui.setTextScale(AppSettings.textScale(this.settings.textSize, systemFontScale())); }

  // ---------------- 開発・検証用の画面 ----------------

  /** 目の追跡の確認（開発・検証用）。 */
  showEyeTrackingCheck() {
    this.stimulus.hide();
    this.ui.setVisible(true);
    this._show(EyeTrackingCheckScreen.build(this));
  }

  showStimulusCheck(lastResult = null) {
    this.stimulus.hide();
    this.ui.setVisible(true);
    this._show(StimulusCheckScreen.build(this, lastResult));
  }

  /** 映像の確認：短い並びを流す。計測ではないので記録は残さない。 */
  playStimulusCheck(mode) {
    if (this.player.isRunning || !this.device?.profile) return;
    this.cues.unlock();
    const p = this.config.params;
    const profile = this.device.profile;
    let g;
    try {
      g = StimulusArea.compute(p, profile, profile.distanceNominalCm);
    } catch (e) {
      this.showStimulusCheck('映像を出せません：' + message(e));
      return;
    }
    const problems = StimulusSafety.check(p, g, mode);
    if (problems.length > 0) {
      this.showStimulusCheck('映像を出せません：' + problems.join('、'));
      return;
    }
    const trials = mode === StimulusMode.Grating
      ? [TrialKind.Right, TrialKind.Left, TrialKind.Blank]
      : [TrialKind.Right, TrialKind.Left];
    const seq = new StimulusSequence(trials, MieSignApp.CheckInitialGraySec, p.fixed);
    this.ui.setVisible(false);
    this.player.play(p, g, mode, seq, this.stimulus, this.faceSource, DeviceContext.currentOrientation());
    this.player.ended.add(this._onStimulusCheckEnded);
  }

  /** 計測中：画面の読み上げの部品をなくす（ふだんの画面は隠れている）。 */
  enterMeasurement() {}

  /** 電池や空き容量が変わったとき（ホームは次に開いたときに読み直す）。 */
  onDeviceStateChanged() {}
}
