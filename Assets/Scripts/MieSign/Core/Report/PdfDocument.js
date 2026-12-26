// 報告書のための小さな PDF（1.4）の書き手（元: Core/Report/PdfDocument.cs）。文字・線・四角・丸だけを書く。
// 日本語は、フォントを埋め込まずに PDF の標準の日本語フォント（HeiseiKakuGo-W5、Adobe-Japan1、UniJIS-UCS2-H）で書く。
// 表示する側（iOS・macOS・Acrobat・Chrome など）が持っている日本語のフォントで描かれる。

import { roundHalfEven } from '../Util/MathUtil.js';

/** C# の Math.Round(v, 2).ToString("0.##") と同じ形の数。 */
function num(v) {
  const r = roundHalfEven(v * 100) / 100;
  if (Object.is(r, -0) || r === 0) return '0';
  let s = r.toFixed(2);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

/** UTF-16 の16進の文字列（PDF の <...>）。BMP の外の文字（サロゲート）は「?」にする。 */
function utf16Hex(text, bom) {
  const parts = ['<'];
  if (bom) parts.push('FEFF');
  const s = text ?? '';
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDFFF) c = 0x3F;
    parts.push(c.toString(16).toUpperCase().padStart(4, '0'));
  }
  parts.push('>');
  return parts.join('');
}

/** CID 1〜95（ASCII の空白〜「~」）の幅（1000 分率）。 */
const AsciiWidths = Object.freeze([
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]);

export class PdfDocument {
  static A4Width = 595.28;
  static A4Height = 841.89;
  static FontName = 'HeiseiKakuGo-W5';
  static AsciiWidths = AsciiWidths;
  static num = num;
  static utf16Hex = utf16Hex;

  constructor() {
    this._pages = [];
    /** 文書の題（PDF の情報欄）。 */
    this.title = '';
  }

  get pages() { return this._pages; }

  addPage() {
    const p = new PdfPage(PdfDocument.A4Width, PdfDocument.A4Height);
    this._pages.push(p);
    return p;
  }

  /** PDF のバイト列を作る。作成日時は渡した時刻（決定性のため、今の時刻は読まない）。 */
  save(createdUtc) {
    if (this._pages.length === 0) this.addPage();
    const F = PdfDocument.FontName;
    const objects = [];
    // 1: カタログ、2: ページの一覧、3〜5: フォント、6: 情報欄、7 以降: ページと中身
    const n = this._pages.length;
    let kids = '';
    for (let i = 0; i < n; i++) kids += (7 + i * 2) + ' 0 R ';
    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    objects.push('<< /Type /Pages /Kids [ ' + kids + '] /Count ' + n + ' >>');
    objects.push('<< /Type /Font /Subtype /Type0 /BaseFont /' + F + ' /Encoding /UniJIS-UCS2-H /DescendantFonts [4 0 R] >>');
    objects.push('<< /Type /Font /Subtype /CIDFontType0 /BaseFont /' + F
      + ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor 5 0 R /DW 1000 /W [1 ['
      + AsciiWidths.join(' ') + '] 231 632 500] >>');
    objects.push('<< /Type /FontDescriptor /FontName /' + F
      + ' /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 /Ascent 752 /Descent -221 /CapHeight 737 /StemV 114 >>');
    const d = createdUtc, p2 = v => String(v).padStart(2, '0');
    const stamp = `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}`;
    objects.push('<< /Title ' + utf16Hex(this.title, true) + ' /Producer (MieSign) /CreationDate (D:' + stamp + 'Z) >>');
    for (let i = 0; i < n; i++) {
      const p = this._pages[i];
      objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(p.width) + ' ' + num(p.height)
        + '] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (8 + i * 2) + ' 0 R >>');
      const content = p._content.join('');
      objects.push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream');
    }

    const chunks = [];
    let pos = 0;
    const ascii = s => {
      const b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0x7F;
      chunks.push(b);
      pos += b.length;
    };
    ascii('%PDF-1.4\n');
    chunks.push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A])); // バイナリを含むことを示す
    pos += 6;
    const offsets = [];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(pos);
      ascii((i + 1) + ' 0 obj\n' + objects[i] + '\nendobj\n');
    }
    const xref = pos;
    let tail = 'xref\n0 ' + (objects.length + 1) + '\n';
    tail += '0000000000 65535 f \n';
    for (const o of offsets) tail += String(o).padStart(10, '0') + ' 00000 n \n';
    tail += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R /Info 6 0 R >>\n';
    tail += 'startxref\n' + xref + '\n%%EOF\n';
    ascii(tail);

    const out = new Uint8Array(pos);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  }
}

const NoLineStart = '、。，．）」』】〕・ー！？!?,.)';

/** PDF の1ページ。座標はポイントで、左上が原点・下向きが正（書くときに PDF の左下が原点の座標に直す）。 */
export class PdfPage {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this._content = [];
    this._texts = [];
  }

  /** このページに書いた文字（テスト用）。 */
  get texts() { return this._texts; }

  /** 文字を書く。top は行の上端。gray は 0＝黒〜1＝白。 */
  text(x, top, size, text, gray = 0) {
    if (!text) return;
    this._texts.push(text);
    const baseline = this.height - (top + size * 0.88);
    this._content.push('BT /F1 ', num(size), ' Tf ', num(gray), ' g ', num(x), ' ', num(baseline), ' Td ', utf16Hex(text, false), ' Tj ET\n');
  }

  line(x1, y1, x2, y2, width = 0.75, gray = 0) {
    this._content.push(num(gray), ' G ', num(width), ' w ', num(x1), ' ', num(this.height - y1), ' m ',
      num(x2), ' ', num(this.height - y2), ' l S\n');
  }

  /** 四角を書く。fillGray か strokeGray が null ならその描き方はしない。 */
  rect(x, top, w, h, fillGray, strokeGray, lineWidth = 0.75) {
    const hasFill = fillGray !== null && fillGray !== undefined;
    const hasStroke = strokeGray !== null && strokeGray !== undefined;
    if (!hasFill && !hasStroke) return;
    if (hasFill) this._content.push(num(fillGray), ' g ');
    if (hasStroke) this._content.push(num(strokeGray), ' G ', num(lineWidth), ' w ');
    this._content.push(num(x), ' ', num(this.height - top - h), ' ', num(w), ' ', num(h), ' re ',
      hasFill && hasStroke ? 'B' : hasFill ? 'f' : 'S', '\n');
  }

  /** 丸を書く（4つのベジェ曲線）。fill なら塗りつぶし、そうでなければ輪郭だけ。 */
  circle(cx, cy, r, fill, gray = 0, lineWidth = 1) {
    const k = 0.5523;
    const y = this.height - cy;
    this._content.push(num(gray), fill ? ' g ' : ' G ', num(lineWidth), ' w ');
    this._content.push(num(cx + r), ' ', num(y), ' m ');
    this._curve(cx + r, y + k * r, cx + k * r, y + r, cx, y + r);
    this._curve(cx - k * r, y + r, cx - r, y + k * r, cx - r, y);
    this._curve(cx - r, y - k * r, cx - k * r, y - r, cx, y - r);
    this._curve(cx + k * r, y - r, cx + r, y - k * r, cx + r, y);
    this._content.push(fill ? 'h f\n' : 'h S\n');
  }

  _curve(x1, y1, x2, y2, x3, y3) {
    this._content.push(num(x1), ' ', num(y1), ' ', num(x2), ' ', num(y2), ' ', num(x3), ' ', num(y3), ' c ');
  }

  /** 文字の幅の見込み（ポイント）。ASCII は表の幅、半角カナは半分、ほかは全角。 */
  static textWidth(text, size) {
    let w = 0;
    const s = text ?? '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0x20 && c <= 0x7E) w += AsciiWidths[c - 0x20] / 1000.0;
      else if (c >= 0xFF61 && c <= 0xFF9F) w += 0.5;
      else w += 1.0;
    }
    return w * size;
  }

  /** 幅に収まるように行を分ける（文字ごと。句読点や閉じかっこは行の頭にしない）。 */
  static wrap(text, size, maxWidth) {
    const lines = [];
    for (const para of (text ?? '').split('\r\n').join('\n').split('\n')) {
      let line = '';
      let w = 0;
      for (let i = 0; i < para.length; i++) {
        const c = para[i];
        const cw = PdfPage.textWidth(c, size);
        if (line.length > 0 && w + cw > maxWidth && !NoLineStart.includes(c)) {
          lines.push(line);
          line = '';
          w = 0;
        }
        line += c;
        w += cw;
      }
      lines.push(line);
    }
    return lines;
  }
}
