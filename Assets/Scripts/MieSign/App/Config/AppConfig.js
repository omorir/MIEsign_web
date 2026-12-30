// アプリに同梱した設定ファイルの読み込み（元: App/Config/AppConfig.cs と WebConfigLoader.cs）。
// 使う版は active.json が指す。読めない・企画書の値と違うときは例外を投げ、計測をさせない。
// ブラウザでは設定のフォルダがファイルではなく URL なので、先に fetch で読み込んでから AppConfig.load に渡す。
// 読む順：active.json → そこに書かれたファイル → 一覧（files.json）に載ったパラメータのファイル（検証で切り替える候補）。

import { ConfigException, ParamsParser } from '../../Core/Params/ParamsParser.js';
import { DeviceProfileSet } from '../../Core/Device/DeviceProfile.js';
import { FormatError, JsonKind, jsonKind, parseJson } from '../../Core/Json/JsonValue.js';
import { ordinal } from '../../Core/IO/MemoryFileSystem.js';

/** 先に読み込んでおいた設定ファイルの置き場所。 */
export class MemoryConfigFiles {
  constructor() { this._texts = new Map(); }

  add(file, text) {
    text = text ?? '';
    this._texts.set(file, text.length > 0 && text.charCodeAt(0) === 0xFEFF ? text.substring(1) : text); // BOM を除く
  }

  contains(file) { return file != null && this._texts.has(file); }

  readText(file) {
    if (file != null && this._texts.has(file)) return this._texts.get(file);
    throw new ConfigException('設定ファイル ' + file + ' を読めません（読み込まれていません）');
  }

  fileNames() { return [...this._texts.keys()]; }
}

export class AppConfig {
  static ConfigFolder = 'MieSign/config';
  static ManifestFile = 'active.json';

  constructor() {
    this.params = null;
    this.deviceProfiles = null;
    this.developmentProfiles = null;
    this.paramsFile = null;
    /** active.json が指すパラメータ（検証で切り替えても変わらない）。 */
    this.activeParams = null;
    this.activeParamsFile = null;
    this.deviceProfilesFile = null;
    this.developmentProfilesFile = null;
    this._files = null;
  }

  /** active.json が指すファイルの名前（パラメータ、端末プロファイル、あれば開発用の端末プロファイル）。 */
  static manifestFiles(manifestText) {
    const manifest = parseJson(manifestText);
    const list = [requireName(manifest, 'params'), requireName(manifest, 'deviceProfiles')];
    const dev = manifest?.developmentProfiles;
    if (typeof dev === 'string' && dev.length > 0) list.push(requireName(manifest, 'developmentProfiles'));
    return list;
  }

  static load(files) {
    const manifest = parseJson(files.readText(AppConfig.ManifestFile));
    const cfg = new AppConfig();
    cfg.paramsFile = requireName(manifest, 'params');
    cfg.deviceProfilesFile = requireName(manifest, 'deviceProfiles');
    cfg.developmentProfilesFile = typeof manifest?.developmentProfiles === 'string' ? manifest.developmentProfiles : null;
    cfg._files = files;
    cfg.params = ParamsParser.parse(files.readText(cfg.paramsFile));
    cfg.activeParams = cfg.params;
    cfg.activeParamsFile = cfg.paramsFile;
    cfg.deviceProfiles = DeviceProfileSet.parse(files.readText(cfg.deviceProfilesFile));
    if (cfg.developmentProfilesFile)
      cfg.developmentProfiles = DeviceProfileSet.parse(files.readText(cfg.developmentProfilesFile));
    return cfg;
  }

  /** 設定のフォルダにあるパラメータのファイル（params-*.json）。検証で切り替える候補。 */
  availableParamsFiles() {
    const list = this._files.fileNames()
      .filter(n => n.startsWith('params-') && n.endsWith('.json'))
      .sort(ordinal);
    if (list.length === 0) list.push(this.activeParamsFile);
    return list;
  }

  /** パラメータのファイルを読む。企画書の値と違うときは例外（判定の基準は変えさせない）。 */
  loadParams(file) {
    if (!file || file.includes('/') || file.includes('\\') || file.includes('..'))
      throw new ConfigException('パラメータのファイル名が正しくありません: ' + file);
    return ParamsParser.parse(this._files.readText(file));
  }

  /** 検証用：計測に使うパラメータを切り替える。空か active.json のものなら元に戻す。 */
  useParams(file) {
    if (!file || file === this.activeParamsFile) {
      this.params = this.activeParams;
      this.paramsFile = this.activeParamsFile;
      return;
    }
    this.params = this.loadParams(file);
    this.paramsFile = file;
  }

  /** 記録の版のパラメータ（解析のやり直しに使う）。見つからなければ null。 */
  paramsForVersion(version) {
    if (this.params.version === version) return this.params;
    if (this.activeParams.version === version) return this.activeParams;
    for (const f of this.availableParamsFiles()) {
      try {
        const p = this.loadParams(f);
        if (p.version === version) return p;
      } catch (e) {
        if (!(e instanceof ConfigException) && !(e instanceof FormatError)) throw e;
        console.warn('[MieSign] パラメータのファイルを読めません: ' + f + ' ' + e.message);
      }
    }
    return null;
  }
}

function requireName(manifest, key) {
  const v = manifest?.[key];
  if (typeof v !== 'string' || v.length === 0)
    throw new ConfigException(AppConfig.ManifestFile + ' に ' + key + ' がありません');
  if (v.includes('/') || v.includes('\\') || v.includes('..'))
    throw new ConfigException(AppConfig.ManifestFile + ' の ' + key + ' はファイル名だけを書いてください');
  return v;
}

/** Web 版の設定の読み込み。 */
export const WebConfigLoader = {
  /** 設定のフォルダのファイルの一覧（公開のときに置く）。 */
  IndexFile: 'files.json',
  TimeoutSec: 30,

  /** 設定のフォルダに置いてよいファイル名か（フォルダを含まない .json）。 */
  isConfigFile(name) {
    return typeof name === 'string' && name.length > 0 && name.endsWith('.json')
      && !name.includes('/') && !name.includes('\\') && !name.includes('..') && name !== WebConfigLoader.IndexFile;
  },

  /**
   * 読み込む。読み込んだもの（MemoryConfigFiles）を返す。読めなければ理由を message にした Error を投げる。
   * baseUrl は設定のフォルダの URL（末尾の / なし）。build は公開ごとに変える値（古い設定が残らないようにする）。
   */
  async load(baseUrl, build, fetchFn = globalThis.fetch?.bind(globalThis)) {
    const files = new MemoryConfigFiles();
    const get = async file => {
      let res;
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), WebConfigLoader.TimeoutSec * 1000) : null;
      try {
        const url = baseUrl + '/' + encodeURIComponent(file) + (build ? '?b=' + encodeURIComponent(build) : '');
        res = await fetchFn(url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'error', signal: ctrl?.signal });
      } catch (e) {
        throw new Error('設定ファイル ' + file + ' を読めません（' + (e?.name === 'AbortError' ? '時間切れ' : (e?.message || 'ネットワーク')) + '）');
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (!res.ok) throw new Error('設定ファイル ' + file + ' を読めません（HTTP ' + res.status + '）');
      // サーバーの文字コードの指定に頼らず UTF-8 として読む
      const buf = await res.arrayBuffer();
      return new TextDecoder('utf-8').decode(buf);
    };

    files.add(AppConfig.ManifestFile, await get(AppConfig.ManifestFile));
    let needed;
    try {
      needed = AppConfig.manifestFiles(files.readText(AppConfig.ManifestFile));
    } catch (e) {
      if (e instanceof ConfigException || e instanceof FormatError) throw new Error(e.message);
      throw e;
    }
    for (const f of needed) files.add(f, await get(f));

    // パラメータを切り替える候補（読めなくても計測はできるので、読めないものは飛ばす）
    let listed = [];
    try {
      const list = parseJson(await get(WebConfigLoader.IndexFile))?.files;
      if (jsonKind(list) === JsonKind.Array)
        listed = list.filter(item => typeof item === 'string' && WebConfigLoader.isConfigFile(item));
    } catch (e) {
      console.warn('[MieSign] 設定ファイルの一覧を読めません（パラメータの切り替えの候補は使っている版だけにします）: ' + e.message);
    }
    for (const f of listed) {
      if (files.contains(f) || !f.startsWith('params-') || !f.endsWith('.json')) continue;
      try {
        files.add(f, await get(f));
      } catch (e) {
        console.warn('[MieSign] ' + e.message);
      }
    }
    return files;
  },
};
