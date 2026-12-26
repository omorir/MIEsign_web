// JSON を書く道具（元: Core/Json/JsonWriter.cs）。字下げと区切りを元と同じにする（記録のファイルをそろえるため）。

export class JsonWriter {
  constructor(indent = true) {
    this._parts = [];
    this._first = [];
    this._indent = indent;
    this._afterName = false;
  }

  toString() { return this._parts.join(''); }

  beginObject() { this._beforeValue(); this._parts.push('{'); this._first.push(true); return this; }
  endObject() { const empty = this._first.pop(); if (!empty) this._newLine(); this._parts.push('}'); return this; }
  beginArray() { this._beforeValue(); this._parts.push('['); this._first.push(true); return this; }
  endArray() { const empty = this._first.pop(); if (!empty) this._newLine(); this._parts.push(']'); return this; }

  name(name) {
    this._separator();
    this._writeString(name);
    this._parts.push(this._indent ? ': ' : ':');
    this._afterName = true;
    return this;
  }

  /** 文字列・真偽値・数値・null を書く。数値の NaN と無限大は null。 */
  value(v) {
    this._beforeValue();
    if (v === null || v === undefined) this._parts.push('null');
    else if (typeof v === 'string') this._writeString(v);
    else if (typeof v === 'boolean') this._parts.push(v ? 'true' : 'false');
    else this._parts.push(JsonWriter.formatNumber(v));
    return this;
  }

  null() { this._beforeValue(); this._parts.push('null'); return this; }

  prop(name, v) { return this.name(name).value(v); }

  static formatNumber(d) {
    if (typeof d !== 'number' || !Number.isFinite(d)) return 'null';
    if (Object.is(d, -0)) return '-0';
    return String(d);
  }

  _beforeValue() {
    if (this._afterName) { this._afterName = false; return; }
    if (this._first.length > 0) this._separator();
  }

  _separator() {
    if (this._first.length === 0) return;
    if (this._first[this._first.length - 1]) this._first[this._first.length - 1] = false;
    else this._parts.push(',');
    this._newLine();
  }

  _newLine() {
    if (!this._indent) return;
    this._parts.push('\n' + ' '.repeat(this._first.length * 2));
  }

  _writeString(s) {
    let out = '"';
    for (const c of s) {
      switch (c) {
        case '"': out += '\\"'; break;
        case '\\': out += '\\\\'; break;
        case '\n': out += '\\n'; break;
        case '\r': out += '\\r'; break;
        case '\t': out += '\\t'; break;
        case '\b': out += '\\b'; break;
        case '\f': out += '\\f'; break;
        default: {
          const code = c.codePointAt(0);
          out += code < 0x20 ? '\\u' + code.toString(16).padStart(4, '0') : c;
        }
      }
    }
    this._parts.push(out + '"');
  }
}
