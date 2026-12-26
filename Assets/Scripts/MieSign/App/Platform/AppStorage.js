// 記録の保存先（元: App/Platform/AppStorage.cs）。このブラウザの中（IndexedDB）だけに置き、ネットワークには送らない。
// Unity 版はフォルダとファイル（ブラウザでは Unity が IndexedDB に写す）だったので、同じパスの形（measurements/<ID>/record.json など）を
// キーにして中身を持つ（Core/IO/MemoryFileSystem.js と同じ操作をそろえる）。
// 1 回の保存（writeMany）は 1 つのトランザクションで書くので、途中で止まっても前の内容が残る。

import { checkPath, dataSize } from '../../Core/IO/MemoryFileSystem.js';

const DbName = 'MieSign';
const DbVersion = 1;
const Store = 'files';

function promise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('保存が取り消されました'));
    tx.onerror = () => reject(tx.error);
  });
}

/** 接頭辞で始まるキーの範囲（文字コードの順）。 */
function prefixRange(prefix) {
  if (!prefix) return undefined;
  return IDBKeyRange.bound(prefix, prefix + '\uffff', false, false);
}

export class IndexedDbFileSystem {
  constructor(db, blobAsBuffer) {
    this._db = db;
    // Blob をそのまま入れられないブラウザ（古い Safari など）では、ArrayBuffer にして入れる
    this._blobAsBuffer = blobAsBuffer;
  }

  static async open(name = DbName) {
    if (typeof indexedDB === 'undefined') throw new Error('このブラウザでは記録を保存できません（IndexedDB がありません）。');
    const req = indexedDB.open(name, DbVersion);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(Store)) db.createObjectStore(Store);
    };
    const db = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('ほかのタブでこのページが開いているため、記録を開けません。ほかのタブを閉じてください。'));
    });
    db.onversionchange = () => db.close();
    let blobAsBuffer = false;
    try {
      const tx = db.transaction(Store, 'readwrite');
      tx.objectStore(Store).put({ data: new Blob(['x'], { type: 'text/plain' }), size: 1 }, '.probe');
      tx.objectStore(Store).delete('.probe');
      await done(tx);
    } catch (e) {
      blobAsBuffer = true;
    }
    return new IndexedDbFileSystem(db, blobAsBuffer);
  }

  _tx(mode) { return this._db.transaction(Store, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined); }

  async _get(path) {
    const v = await promise(this._tx('readonly').objectStore(Store).get(path));
    return v === undefined ? null : v;
  }

  async readText(path) {
    const v = await this._get(path);
    if (!v) return null;
    if (typeof v.data === 'string') return v.data;
    if (v.data instanceof ArrayBuffer) return new TextDecoder('utf-8').decode(v.data);
    if (v.data && typeof v.data.text === 'function') return await v.data.text();
    return null;
  }

  async readBlob(path) {
    const v = await this._get(path);
    if (!v) return null;
    if (typeof v.data === 'string') return new Blob([v.data], { type: 'text/plain' });
    if (v.data instanceof ArrayBuffer) return new Blob([v.data], { type: v.type || 'application/octet-stream' });
    return v.data;
  }

  async size(path) {
    const v = await this._get(path);
    return v ? v.size : -1;
  }

  async exists(path) {
    const key = await promise(this._tx('readonly').objectStore(Store).getKey(path));
    return key !== undefined;
  }

  async write(path, data) { return this.writeMany([[path, data]]); }

  async writeMany(entries) {
    for (const [path] of entries) checkPath(path);
    // Blob を ArrayBuffer にするのはトランザクションの外で（トランザクションは await のあいだに閉じるため）
    const values = [];
    for (const [path, data] of entries) {
      let stored = data;
      let type;
      if (typeof data !== 'string' && this._blobAsBuffer && data && typeof data.arrayBuffer === 'function') {
        type = data.type;
        stored = await data.arrayBuffer();
      } else if (data instanceof Uint8Array) {
        stored = data.slice().buffer;
      }
      values.push([path, { data: stored, size: dataSize(data), type }]);
    }
    const tx = this._tx('readwrite');
    const os = tx.objectStore(Store);
    for (const [path, v] of values) os.put(v, path);
    await done(tx);
  }

  async delete(path) {
    const tx = this._tx('readwrite');
    tx.objectStore(Store).delete(path);
    await done(tx);
  }

  async deletePrefix(prefix) {
    const tx = this._tx('readwrite');
    tx.objectStore(Store).delete(prefixRange(prefix) ?? IDBKeyRange.lowerBound(''));
    await done(tx);
  }

  async keys(prefix = '') {
    // IndexedDB の文字列のキーは UTF-16 の符号単位の順に並ぶ（StringComparer.Ordinal と同じ）
    const list = await promise(this._tx('readonly').objectStore(Store).getAllKeys(prefixRange(prefix)));
    return list.filter(k => typeof k === 'string' && k.startsWith(prefix) && k !== '.probe');
  }
}

export const AppStorage = {
  /** 保存先を開く。開けなければ理由を返す。 */
  async prepare() {
    try {
      return { fs: await IndexedDbFileSystem.open(), error: null };
    } catch (e) {
      return { fs: null, error: '記録の保存先を作れません：' + (e?.message || e) };
    }
  },

  /** 記録をクラウドへの自動バックアップに含めるかの設定は iOS のアプリだけで働く。ブラウザでは使えない。 */
  backupSettingAvailable: false,
  applyBackup() {},

  /**
   * 記録を、ブラウザが空き容量の不足のときに消さないようにしてもらう（計測を保存したあとに 1 回）。
   * 許すかどうかはブラウザが決める。許されなくても保存はできる。
   */
  async requestPersistence() {
    try {
      if (!navigator.storage?.persist || !navigator.storage?.persisted) return false;
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  },
};
