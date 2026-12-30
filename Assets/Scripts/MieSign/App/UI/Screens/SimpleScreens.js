// 小さな画面（元: App/UI/Screens/SimpleScreens.cs、CountdownScreen.cs、FirstRunScreen.cs）。

import { Ui, u } from '../Ui.js';
import { GuideTexts } from '../../../Core/Presentation/GuideTexts.js';
import { ResultTexts } from '../../../Core/Presentation/ResultTexts.js';

/** アプリのロックの画面：解除するまで記録を出さない（ブラウザでは使えないが、形はそろえておく）。 */
export const LockScreen = {
  build(message, onUnlock) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('みえサイン'));
    root.appendChild(Ui.body('記録を守るため、ロックしています。'));
    if (message) root.appendChild(Ui.body(message, Ui.Caution));
    root.appendChild(Ui.primaryButton('ロックを解除する', onUnlock));
    return root;
  },
};

/** 取り消せない操作の確認（削除など）。 */
export const ConfirmScreen = {
  build(title, message, okLabel, onOk, onCancel) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title(title));
    const card = Ui.card();
    card.appendChild(Ui.body(message));
    root.appendChild(card);
    root.appendChild(Ui.buttonBar(Ui.secondaryButton('やめる', onCancel), Ui.dangerButton(okLabel, onOk)));
    return root;
  },
};

/** 使っている第三者のもの（ライセンスの全文）。 */
export const LicenseScreen = {
  Path: 'Assets/MieSign/Licenses/ThirdPartyNotices.txt',

  build(onBack) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('使っている第三者のもの'));
    const card = Ui.card();
    root.appendChild(card);
    root.appendChild(Ui.primaryButton('もどる', onBack));
    fetch(new URL(LicenseScreen.Path, document.baseURI), { cache: 'no-cache', credentials: 'same-origin' })
      .then(r => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
      .then(text => {
        // 長い文は段落ごとに分ける
        for (const para of text.replace(/\r\n/g, '\n').split('\n\n')) {
          const t = para.replace(/^\n+|\n+$/g, '');
          if (!t) continue;
          const l = Ui.label(t, Ui.SmallSize, Ui.Text);
          l.style.marginBottom = u(10);
          card.appendChild(l);
        }
      })
      .catch(() => card.appendChild(Ui.body('ライセンスの文を読めません。', Ui.Caution)));
    return root;
  },
};

/** 「開始」を押してから映像が始まるまでの5秒。介助者は画面の見えない位置へ移る。 */
export const CountdownScreen = {
  build(app, flow) {
    const root = Ui.el('main', 've');
    root.style.flexGrow = '1';
    root.style.alignItems = 'center';
    root.style.justifyContent = 'center';
    root.style.padding = u(32);
    const number = Ui.label('', 220, Ui.Text, 'p');
    number.style.fontWeight = 'bold';
    number.style.textAlign = 'center';
    number.setAttribute('aria-live', 'polite');
    root.appendChild(number);
    const h = Ui.el('h1', 'sr-only');
    h.textContent = 'カウントダウン';
    root.appendChild(h);
    // Web 版の「手に持って測る練習」では、持っている人は離れられないので、画面が見えない側から持つように伝える
    const handheld = flow.setup ? flow.setup.handheld : flow.handheld;
    const text = Ui.body(handheld
      ? '合図の音が鳴るまでに、端末を両手で持って対象の方の顔に向け、画面が見えない側から支えてください。'
      : '合図の音が鳴るまでに、画面の見えない位置へ移ってください。');
    text.style.textAlign = 'center';
    root.appendChild(text);
    const sub = Ui.body(handheld
      ? '合図の音のあと、声をかけたり物音を立てたりせずに、そのまま持って終わりの合図の音まで約4分待ちます。'
      : '合図の音のあと、声をかけたり物音を立てたりせずに、終わりの合図の音まで約4分待ちます。', Ui.SubText);
    sub.style.textAlign = 'center';
    root.appendChild(sub);
    const stop = Ui.secondaryButton('やめる', () => flow.cancelToHome());
    stop.style.marginTop = u(32);
    stop.style.minWidth = u(320);
    root.appendChild(stop);
    const refresh = () => { number.textContent = String(Math.ceil(flow.countdownRemaining)); };
    app.ui.every(100, refresh);
    refresh();
    return root;
  },
};

/**
 * 初回の注意と同意（F-02）：安全上の注意、判定しないこと、データの扱いを示し、確認を得てから使えるようにする。
 * 文面は取扱説明書の「このアプリについて」「安全上の注意」「記録の管理と共有」に合わせる。
 * readOnly では確認の印と「確認して進む」を出さず、「もどる」だけにする（設定から読むとき）。
 */
export const FirstRunScreen = {
  /** Web 版で「記録の扱い」の最初の文の代わりに出す文（ブラウザの中の保存はアプリが暗号化していないため）。 */
  WebDataText: '記録はこのブラウザの中（サイトのデータ）だけに保存し、自動でどこかへ送ることはありません。',

  build(readOnly, onAgree, onBack) {
    const root = Ui.el('main', 've');
    root.appendChild(Ui.title('はじめに'));
    root.appendChild(Ui.body('みえサインは、画面に動く模様を映し、そのときの目の動きを内カメラで記録して、目が映像に反応しているかを自動で判定するアプリです。'));

    const about = Ui.card();
    about.appendChild(Ui.heading('わかること'));
    for (const t of GuideTexts.Knows) about.appendChild(Ui.body('・' + t));
    about.appendChild(Ui.heading('わからないこと'));
    for (const t of GuideTexts.DoesNotKnow) about.appendChild(Ui.body('・' + t));
    about.appendChild(Ui.note(ResultTexts.Disclaimer + '。'));
    root.appendChild(about);

    const safety = Ui.card();
    safety.appendChild(Ui.heading('使う前に'));
    for (const t of GuideTexts.BeforeUse) safety.appendChild(Ui.body('・' + t));
    safety.appendChild(Ui.heading('すぐにやめるとき'));
    safety.appendChild(Ui.body('次のような様子があれば、画面を2本指で長押しして止めてください（端末を動かしても止まります）。アプリの操作より対象の方の安全を優先し、すぐに医療者を呼んでください。'));
    for (const t of GuideTexts.StopNow) safety.appendChild(Ui.body('・' + t));
    safety.appendChild(Ui.heading('ふだんの注意'));
    for (const t of GuideTexts.Everyday) safety.appendChild(Ui.body('・' + t));
    root.appendChild(safety);

    const data = Ui.card();
    data.appendChild(Ui.heading('記録の扱い'));
    GuideTexts.Data.forEach((t, i) => data.appendChild(Ui.body('・' + (i === 0 ? FirstRunScreen.WebDataText : t))));
    root.appendChild(data);

    if (readOnly) {
      root.appendChild(Ui.primaryButton('もどる', onBack));
      return root;
    }
    const agree = Ui.primaryButton('確認して進む', onAgree);
    Ui.setEnabled(agree, false);
    const check = Ui.toggle('上の注意を読み、確認しました', false, v => Ui.setEnabled(agree, v));
    check.querySelector('span').style.fontSize = u(Ui.HeadingSize);
    check.style.marginTop = u(8);
    root.appendChild(check);
    root.appendChild(agree);
    return root;
  },
};
