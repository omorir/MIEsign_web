// 画面の部品を同じ見た目で作るための小道具（元: App/UI/Ui.cs）。文字は大きめにする（取扱説明書：大きな文字）。
// 大きさの単位は Unity 版と同じ「基準の画面（高さ 1080）の 1 単位」。CSS の --u が 1 単位の大きさ（UiRoot.js が決める）。
// 利用者の書いた文字（呼び名など）は textContent で入れ、HTML として読まない。

const rgb = (r, g, b) => `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;

/** 単位の数を CSS の長さにする。 */
export const u = n => `calc(${n} * var(--u))`;

export const Ui = {
  Background: rgb(0.95, 0.95, 0.93),
  Surface: rgb(1, 1, 1),
  Text: rgb(0.12, 0.12, 0.12),
  SubText: rgb(0.36, 0.36, 0.36),
  Accent: rgb(0.15, 0.40, 0.60),
  Border: rgb(0.82, 0.82, 0.80),
  NoteBackground: rgb(1.00, 0.96, 0.85),
  /** 注意の色。鮮やかな赤は使わない（映像の安全）。 */
  Caution: rgb(0.55, 0.36, 0.05),
  Danger: rgb(0.70, 0.18, 0.15),
  rgb,

  TitleSize: 52,
  HeadingSize: 36,
  BodySize: 30,
  SmallSize: 24,

  /** 要素を作る（Unity の VisualElement と同じく、縦に並べる箱）。 */
  el(tag = 'div', className = 've') {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return e;
  },

  title(text) {
    const l = Ui.label(text, Ui.TitleSize, Ui.Text, 'h1');
    l.style.fontWeight = 'bold';
    l.style.marginBottom = u(8);
    return l;
  },

  heading(text) {
    const l = Ui.label(text, Ui.HeadingSize, Ui.Text, 'h2');
    l.style.fontWeight = 'bold';
    l.style.marginTop = u(12);
    l.style.marginBottom = u(6);
    return l;
  },

  body(text, color = null) { return Ui.label(text, Ui.BodySize, color ?? Ui.Text); },

  small(text) { return Ui.label(text, Ui.SmallSize, Ui.SubText); },

  label(text, size, color, tag = 'p') {
    const l = Ui.el(tag, 'lbl');
    l.textContent = text ?? '';
    l.style.fontSize = u(size);
    l.style.color = color;
    return l;
  },

  card() {
    const v = Ui.el('section', 've card');
    return v;
  },

  note(text) {
    const v = Ui.el('div', 've note');
    v.setAttribute('role', 'note');
    v.appendChild(Ui.body(text));
    return v;
  },

  /** 「項目：値」の行。値の要素は row.value で取れる。 */
  row(label, value, valueColor = null) {
    const row = Ui.el('div', 'row');
    const l = Ui.label(label, Ui.BodySize, Ui.SubText, 'span');
    l.classList.add('row-label');
    const v = Ui.label(value, Ui.BodySize, valueColor ?? Ui.Text, 'span');
    v.classList.add('row-value');
    row.appendChild(l);
    row.appendChild(v);
    row.labelElement = l;
    row.value = v;
    return row;
  },

  button(text, onClick, className) {
    const b = Ui.el('button', 'btn ' + className);
    b.type = 'button';
    b.textContent = text;
    if (onClick) b.addEventListener('click', e => {
      e.preventDefault();
      if (b.disabled) return;
      onClick(e);
    });
    return b;
  },

  primaryButton(text, onClick) { return Ui.button(text, onClick, 'btn-primary'); },

  secondaryButton(text, onClick) { return Ui.button(text, onClick, 'btn-secondary'); },

  /** 消すなど、取り消せない操作のボタン。 */
  dangerButton(text, onClick) { return Ui.button(text, onClick, 'btn-secondary btn-danger'); },

  /** 選ぶボタン（選んでいるものは塗りつぶし）。 */
  choice(text, selected, onClick) {
    const b = Ui.button(text, onClick, (selected ? 'btn-primary' : 'btn-secondary') + ' btn-choice');
    b.setAttribute('aria-pressed', selected ? 'true' : 'false');
    return b;
  },

  /** 横に並べる（はみ出したら折り返す）。 */
  wrap() { return Ui.el('div', 'wrap'); },

  /** 横に同じ幅で並べるボタンの列。 */
  buttonBar(...buttons) {
    const row = Ui.el('div', 'button-bar');
    for (const b of buttons) if (b) row.appendChild(b);
    return row;
  },

  /** 切り替え（ラベルつきのチェックボックス）。onChange(値) を呼ぶ。 */
  toggle(text, value, onChange) {
    const wrap = Ui.el('label', 'toggle');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!value;
    box.addEventListener('change', () => onChange?.(box.checked));
    const span = Ui.label(text, Ui.BodySize, Ui.Text, 'span');
    wrap.appendChild(box);
    wrap.appendChild(span);
    wrap.input = box;
    return wrap;
  },

  setEnabled(el, enabled) {
    el.disabled = !enabled;
    el.classList.toggle('disabled', !enabled);
  },

  show(el, visible) { el.style.display = visible ? '' : 'none'; },
};
