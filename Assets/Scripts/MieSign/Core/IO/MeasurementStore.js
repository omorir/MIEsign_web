// 記録の保存（設計書「データ設計」。元: Core/IO/MeasurementStore.cs）。保存先（fs）に次の形で置く。
// ・subjects.json：対象者の一覧（呼び名だけ）
// ・measurements/<計測ID>/record.json：計測と試行の記録
// ・measurements/<計測ID>/frames.csv・trials.csv・stimulus.csv：目の位置の時系列、試行の時刻、映像の表示記録
// ・measurements/<計測ID>/eyes.mp4（または eyes.webm）：目元の動画（ブラウザの録画の形式による）
// 1 回の保存は 1 回の書き込み（IndexedDB の 1 つのトランザクション）にまとめ、途中で止まっても前の内容が壊れないようにする。
// Web 版ではファイルの読み書きが非同期なので、ここの操作はすべて Promise を返す。

import { JsonWriter } from '../Json/JsonWriter.js';
import { parseJson, jsonKind, JsonKind } from '../Json/JsonValue.js';
import { SubjectRecord, MeasurementRecord, iso } from '../Models/Records.js';
import { AppSettings } from './AppSettings.js';
import { CsvFiles } from './CsvFiles.js';
import { SessionAnalyzer, SessionAnalysisInput } from '../Analysis/SessionAnalyzer.js';

export class MeasurementStore {
  static SubjectsFile = 'subjects.json';
  static MeasurementsDir = 'measurements';
  static RecordFile = 'record.json';
  static FramesFile = 'frames.csv';
  static TrialsFile = 'trials.csv';
  static StimulusFile = 'stimulus.csv';
  /** 目元の動画のファイル名。ブラウザが MP4 で録れなければ WebM にする。 */
  static VideoFile = 'eyes.mp4';
  static VideoFiles = ['eyes.mp4', 'eyes.webm'];
  static SettingsFile = 'settings.json';
  /** 利用者が目元の動画だけを消したことを残す印のファイル。 */
  static VideoDeletedFile = 'video-deleted.txt';

  constructor(fs) {
    if (!fs) throw new RangeError('保存先がありません。');
    this.fs = fs;
  }

  get measurementsRoot() { return MeasurementStore.MeasurementsDir; }
  measurementDir(id) { return `${MeasurementStore.MeasurementsDir}/${checkId(id)}`; }
  videoPath(id, file = MeasurementStore.VideoFile) { return `${this.measurementDir(id)}/${checkVideoName(file)}`; }

  /** 計測ID：開始の時刻（UTC）と乱数の8文字。ファイル名に使える文字だけにする。 */
  static newId(startUtc) {
    const d = startUtc;
    const p2 = n => String(n).padStart(2, '0');
    const stamp = `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`;
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    return stamp + '-' + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ---------- 対象者 ----------

  async loadSubjects() {
    const text = await this.fs.readText(MeasurementStore.SubjectsFile);
    if (text === null) return [];
    const v = parseJson(text);
    const arr = v?.subjects;
    if (jsonKind(arr) !== JsonKind.Array) return [];
    return arr.map(s => SubjectRecord.read(s));
  }

  async saveSubjects(subjects) {
    const w = new JsonWriter();
    w.beginObject().prop('formatVersion', 1).name('subjects').beginArray();
    for (const s of subjects) s.write(w);
    w.endArray().endObject();
    await this.fs.writeMany([[MeasurementStore.SubjectsFile, w.toString()]]);
  }

  /** 呼び名を変える。うまくいかなければ理由を返す（よければ null）。 */
  async renameSubject(id, nickname) {
    const c = MeasurementStore.checkNickname(nickname);
    if (c.error !== null) return c.error;
    const list = await this.loadSubjects();
    const s = list.find(x => x.id === id);
    if (!s) return '対象者が見つかりません';
    s.nickname = c.nickname;
    await this.saveSubjects(list);
    return null;
  }

  /** 呼び名を確かめる（前後の空白を除き、1〜20文字）。{ error: よければ null, nickname: 整えた呼び名 }。 */
  static checkNickname(nickname) {
    const n = String(nickname ?? '').trim();
    if (n.length === 0) return { error: '呼び名を入れてください', nickname: n };
    if (n.length > 20) return { error: '呼び名は20文字までにしてください', nickname: n }; // C# と同じく UTF-16 の長さで数える
    return { error: null, nickname: n };
  }

  /** 対象者と、その対象者の計測を関係するファイルごと消す。消した計測の数を返す。 */
  async deleteSubject(id) {
    let n = 0;
    for (const r of await this.loadAllRecords()) {
      if (r.subjectId !== id) continue;
      await this.deleteMeasurement(r.id);
      n++;
    }
    const list = (await this.loadSubjects()).filter(x => x.id !== id);
    await this.saveSubjects(list);
    return n;
  }

  /** すべての対象者と計測を消す（端末を手放すとき）。設定は残す。 */
  async deleteAllRecords() {
    await this.fs.deletePrefix(MeasurementStore.MeasurementsDir + '/');
    await this.fs.delete(MeasurementStore.SubjectsFile);
  }

  // ---------- 目元の動画 ----------

  /** 利用者が目元の動画だけを消したか（記録と結果は残っている）。 */
  async videoDeleted(id) { return this.fs.exists(`${this.measurementDir(id)}/${MeasurementStore.VideoDeletedFile}`); }

  /** 計測の目元の動画のパス（なければ null）。 */
  async findVideo(id) {
    for (const f of MeasurementStore.VideoFiles) {
      const path = `${this.measurementDir(id)}/${f}`;
      if (await this.fs.exists(path)) return path;
    }
    return null;
  }

  /**
   * 目元の動画だけを消す（記録と結果は残す）。動画は自動では消さず、利用者が計測ごとか、すべてを消す
   * （未決事項「目元の動画の保存期間」）。消したことを印のファイルに残す。消した大きさ（バイト）を返す。
   */
  async deleteVideo(id, nowUtc) { return this._deleteVideoIn(this.measurementDir(id), nowUtc); }

  /** すべての計測の目元の動画を消す（記録は残す）。消した本数と大きさ（バイト）を返す。 */
  async deleteAllVideos(nowUtc) {
    let count = 0, bytes = 0;
    for (const dir of await this._videoDirs()) {
      bytes += await this._deleteVideoIn(dir, nowUtc);
      count++;
    }
    return { count, bytes };
  }

  /** 保存している目元の動画の本数と、合計の大きさ（バイト）。 */
  async videoUsage() {
    let count = 0, bytes = 0;
    for (const dir of await this._videoDirs()) {
      for (const f of MeasurementStore.VideoFiles) {
        const s = await this.fs.size(`${dir}/${f}`);
        if (s >= 0) { bytes += s; }
      }
      count++;
    }
    return { count, bytes };
  }

  async _videoDirs() {
    const dirs = new Set();
    for (const key of await this.fs.keys(MeasurementStore.MeasurementsDir + '/')) {
      const parts = key.split('/');
      if (parts.length === 3 && MeasurementStore.VideoFiles.includes(parts[2])) dirs.add(`${parts[0]}/${parts[1]}`);
    }
    return [...dirs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  async _deleteVideoIn(dir, nowUtc) {
    let size = 0, found = false;
    for (const f of MeasurementStore.VideoFiles) {
      const path = `${dir}/${f}`;
      const s = await this.fs.size(path);
      if (s < 0) continue;
      size += s;
      found = true;
      await this.fs.delete(path);
    }
    if (!found) return 0;
    await this.fs.writeMany([[`${dir}/${MeasurementStore.VideoDeletedFile}`, iso(nowUtc) + '\n']]);
    return size;
  }

  // ---------- 設定 ----------

  /** 設定を読む。ないときや読めないときは初期値。 */
  async loadSettings() {
    const text = await this.fs.readText(MeasurementStore.SettingsFile);
    if (text === null) return new AppSettings();
    try { return AppSettings.read(parseJson(text)); } catch { return new AppSettings(); }
  }

  async saveSettings(settings) {
    const w = new JsonWriter();
    settings.write(w);
    await this.fs.writeMany([[MeasurementStore.SettingsFile, w.toString()]]);
  }

  // ---------- 計測 ----------

  /**
   * 計測を書く。frames・trials・stimulus・video は渡したものだけ書く。すべてを 1 回の書き込みにまとめる。
   * video は { file: 'eyes.mp4' | 'eyes.webm', blob } 。
   */
  async saveMeasurement(record, frames = null, trials = null, stimulus = null, video = null) {
    if (!record) throw new TypeError('record がありません');
    const dir = this.measurementDir(record.id);
    const entries = [];
    if (frames) entries.push([`${dir}/${MeasurementStore.FramesFile}`, CsvFiles.framesToString(frames)]);
    if (trials) entries.push([`${dir}/${MeasurementStore.TrialsFile}`, CsvFiles.trialsToString(trials)]);
    if (stimulus) entries.push([`${dir}/${MeasurementStore.StimulusFile}`, CsvFiles.stimulusToString(stimulus)]);
    if (video && video.blob) entries.push([`${dir}/${checkVideoName(video.file)}`, video.blob]);
    entries.push([`${dir}/${MeasurementStore.RecordFile}`, record.toJson()]);
    await this.fs.writeMany(entries);
  }

  async loadRecord(id) {
    const text = await this.fs.readText(`${this.measurementDir(id)}/${MeasurementStore.RecordFile}`);
    return text === null ? null : MeasurementRecord.fromJson(text);
  }

  /** すべての計測の記録を読む（開始の時刻の順）。読めないものは errors に名前を入れて飛ばす。 */
  async loadAllRecords(errors = null) {
    const list = [];
    for (const key of await this.fs.keys(MeasurementStore.MeasurementsDir + '/')) {
      const parts = key.split('/');
      if (parts.length !== 3 || parts[2] !== MeasurementStore.RecordFile) continue;
      try {
        list.push(MeasurementRecord.fromJson(await this.fs.readText(key)));
      } catch (e) {
        errors?.push(parts[1] + '：' + e.message);
      }
    }
    // 開始の時刻の順（同じ時刻は読んだ順のまま）
    return list.map((r, i) => [r, i]).sort((a, b) => (a[0].startUtc - b[0].startUtc) || (a[1] - b[1])).map(x => x[0]);
  }

  async loadFrames(id) { return this._readCsv(id, MeasurementStore.FramesFile, CsvFiles.readFrames); }
  async loadTrials(id) { return this._readCsv(id, MeasurementStore.TrialsFile, CsvFiles.readTrials); }
  async loadStimulus(id) { return this._readCsv(id, MeasurementStore.StimulusFile, CsvFiles.readStimulus); }

  /** 計測を、関係するファイルごと消す（設計書「保存のルール」）。 */
  async deleteMeasurement(id) { await this.fs.deletePrefix(this.measurementDir(id) + '/'); }

  /** 解析が終わっていない記録（解析の途中でアプリが閉じたもの）。 */
  async findPendingAnalysis() { return (await this.loadAllRecords()).filter(r => r.analysisPending); }

  /**
   * 保存した時系列を、記録とは別の版のパラメータでも解析する（検証でパラメータを比べるためだけ。記録には書かない）。
   * ファイルがなければ null。
   */
  async analyzeWith(record, p) {
    if (!record || !p) return null;
    const frames = await this.loadFrames(record.id);
    const trials = await this.loadTrials(record.id);
    if (!frames || !trials) return null;
    return SessionAnalyzer.analyze(MeasurementStore.buildInput(record, p, frames, trials));
  }

  /**
   * 保存した時系列から解析をやり直す（設計書「状態と例外処理」：解析中にアプリが閉じた）。
   * パラメータの版が記録と違えば、同じ結果にならないため解析しない（null）。
   */
  async tryReanalyze(record, p) {
    if (!record || !p || record.paramsVersion !== p.version) return null;
    const frames = await this.loadFrames(record.id);
    const trials = await this.loadTrials(record.id);
    if (!frames || !trials) return null;
    return SessionAnalyzer.analyze(MeasurementStore.buildInput(record, p, frames, trials));
  }

  static buildInput(record, p, frames, trials) {
    return new SessionAnalysisInput({
      params: p,
      mode: record.mode,
      subjectRightSign: record.subjectRightSign,
      frames,
      trials,
      cameraHorizontalFovDeg: record.cameraFovDeg,
      imageWidthPx: record.cameraWidth,
    });
  }

  async _readCsv(id, file, parse) {
    const text = await this.fs.readText(`${this.measurementDir(id)}/${file}`);
    return text === null ? null : parse(text);
  }
}

function checkId(id) {
  if (typeof id !== 'string' || id.length === 0) throw new RangeError('計測IDがありません。');
  if (!/^[0-9A-Za-z_-]+$/.test(id)) throw new RangeError('計測IDに使えない文字があります：' + id);
  return id;
}

function checkVideoName(file) {
  if (!MeasurementStore.VideoFiles.includes(file)) throw new RangeError('目元の動画のファイル名が違います：' + file);
  return file;
}
