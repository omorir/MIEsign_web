// ホーム（元: App/UI/Screens/HomeScreen.cs。設計書の画面①）：上に「みえサイン」と対象者の呼び名、
// 中央にシリーズの進み具合と5つの枠と次に測れる時刻、その下に大きな「計測をはじめる」、いちばん下に映像の種類と「記録を見る」「設定」。
// 初めてのときは、ここで呼び名を登録する（取扱説明書「計測の手順」1）。

import { Ui, u } from '../Ui.js';
import { SeriesSlots } from '../SeriesSlots.js';
import { MeasurementKind, StimulusMode } from '../../../Core/Models/Enums.js';
import { ResultTexts } from '../../../Core/Presentation/ResultTexts.js';
import { PracticeReason, StartGate } from '../../../Core/Flow/StartGate.js';
import { ValidationCatalog } from '../../../Core/Validation/ValidationCatalog.js';
import { WebBridge } from '../../Platform/WebBridge.js';

export const HomeScreen = {
  /** series は、いまの対象者・映像の種類で判定中のシリーズ（なければ null）。 */
  build(flow, message, series) {
    const app = flow.app;
    const p = flow.params;
    const root = Ui.el('main', 've');

    const header = Ui.el('div', 'row');
    header.style.alignItems = 'flex-end';
    header.style.justifyContent = 'space-between';
    header.style.flexWrap = 'wrap';
    header.appendChild(Ui.title('みえサイン'));
    if (flow.subjectId != null) {
      const who = Ui.label(flow.subjectName(flow.subjectId) + ' さん', Ui.HeadingSize, Ui.Text);
      who.style.marginBottom = u(12);
      header.appendChild(who);
    }
    root.appendChild(header);
    if (message) root.appendChild(Ui.note(message));

    if (flow.subjects.length === 0) {
      root.appendChild(HomeScreen.registerCard(flow));
      root.appendChild(HomeScreen.bottomBar(app, false));
      return root;
    }

    if (flow.subjects.length > 1) {
      const chooser = Ui.wrap();
      chooser.setAttribute('aria-label', '対象の方');
      for (const s of flow.subjects) {
        const id = s.id;
        const b = Ui.choice(s.nickname, id === flow.subjectId, () => flow.selectSubject(id));
        b.style.minHeight = u(60);
        chooser.appendChild(b);
      }
      root.appendChild(chooser);
    }

    if (flow.validationActive) root.appendChild(HomeScreen.validationCard(flow));

    // シリーズの進み具合
    const card = Ui.card();
    card.appendChild(Ui.heading('シリーズ（' + (flow.mode === StimulusMode.Face ? '自分の顔' : '縞模様') + '）'));
    card.appendChild(Ui.body(ResultTexts.seriesProgress(series)));
    card.appendChild(SeriesSlots.build(SeriesSlots.from(series, p.fixed.seriesMaxValidSessions)));
    card.appendChild(Ui.small('■＝一致あり　灰色＝一致は確認できず　点線＝まだ測っていない'));
    if (series) {
      card.appendChild(Ui.body(ResultTexts.seriesMessage(series), Ui.SubText));
      card.appendChild(Ui.body(ResultTexts.seriesNextStep(series, new Date())));
    }
    if (!flow.validationActive) root.appendChild(card);

    // いま測れるか
    const gate = flow.gate;
    if (gate) {
      const practice = gate.kind === MeasurementKind.Practice && !flow.validationActive;
      if (practice || gate.blocks.length > 0 || gate.lowPowerModeNotice) {
        const g = Ui.card();
        if (practice) {
          g.appendChild(Ui.body('練習として測ります（結果に数えません）', Ui.Caution));
          for (const r of gate.practiceReasons) {
            let text = r === PracticeReason.UserChosePractice
              ? (flow.simulated ? '開発用：人工の対象者で通します。' : '設定で練習モードにしています。')
              : StartGate.practiceText(r, p);
            if (r === PracticeReason.IntervalNotElapsed && gate.nextRealAllowedUtc)
              text += '本番は' + ResultTexts.localTime(gate.nextRealAllowedUtc, new Date()) + '以降に測れます。';
            g.appendChild(Ui.small('・' + text));
          }
        }
        for (const b of gate.blocks) g.appendChild(Ui.body(StartGate.blockText(b, p), Ui.Caution));
        if (gate.lowPowerModeNotice) g.appendChild(Ui.body(StartGate.LowPowerModeText, Ui.Caution));
        root.appendChild(g);
      }
    }

    const start = Ui.primaryButton(flow.validationActive ? '検証の計測をはじめる' : '計測をはじめる', () => {
      // Web 版：押すと全画面にする（映像を出せる範囲を広くするため）。全画面は押した操作の中でないと頼めない
      WebBridge.requestFullscreen();
      flow.goToSetup();
    });
    start.style.minHeight = u(120);
    start.style.fontSize = u(Ui.TitleSize);
    Ui.setEnabled(start, flow.subjectId != null && gate != null && gate.canStart);
    root.appendChild(start);
    root.appendChild(Ui.small(flow.handheld
      ? '計測は約4分です。手持ちの練習では、端末を両手で持ってひじを机やひざにのせ、対象の方が楽な姿勢でいることを確かめてから始めます。'
      : '計測は約4分です。端末をアームやスタンドに固定し、対象の方が楽な姿勢でいることを確かめてから始めます。'));

    root.appendChild(HomeScreen.modeRow(flow));
    root.appendChild(HomeScreen.bottomBar(app, true));
    return root;
  },

  /** 検証用のモード：試験と条件を選ぶ（M6）。 */
  validationCard(flow) {
    const app = flow.app;
    const s = app.settings;
    const card = Ui.card();
    card.appendChild(Ui.heading('検証用のモード'));
    card.appendChild(Ui.small('検証の計測はシリーズに数えません。参加者は対象者として登録します（呼び名は参加者の番号にし、名前は入れません）。'
      + 'パラメータの版：' + flow.params.version));
    const tests = Ui.wrap();
    for (const t of ValidationCatalog.measuredTests) {
      const id = t.id;
      tests.appendChild(Ui.choice(t.id + ' ' + t.title, id === s.validationTest, () => app.setValidationCondition(id, null)));
    }
    card.appendChild(tests);
    const test = ValidationCatalog.find(s.validationTest);
    if (!test) {
      card.appendChild(Ui.body('試験を選んでください。', Ui.Caution));
      return card;
    }
    const conditions = Ui.wrap();
    for (const c of test.conditions) {
      const code = c.code;
      conditions.appendChild(Ui.choice(c.name, code === s.validationCondition, () => app.setValidationCondition(test.id, code)));
    }
    card.appendChild(conditions);
    const cond = ValidationCatalog.findCondition(test.id, s.validationCondition);
    card.appendChild(Ui.body(test.method, Ui.SubText));
    if (cond) card.appendChild(Ui.body('すること：' + cond.instruction));
    card.appendChild(Ui.body('合格基準：' + test.criterion, Ui.SubText));
    return card;
  },

  registerCard(flow) {
    const card = Ui.card();
    card.appendChild(Ui.heading('対象の方の呼び名を登録してください'));
    card.appendChild(Ui.body('呼び名だけを保存します。名前や生年月日は入れないでください。', Ui.SubText));
    const row = Ui.el('div', 'row');
    row.style.alignItems = 'center';
    row.style.marginTop = u(8);
    row.style.flexWrap = 'wrap';
    const field = document.createElement('input');
    field.type = 'text';
    field.className = 'text-field';
    field.maxLength = 20;
    field.autocomplete = 'off';
    field.spellcheck = false;
    field.placeholder = '呼び名（例：父）';
    field.setAttribute('aria-label', '呼び名');
    field.style.width = u(480);
    field.style.flex = '0 1 auto';
    const error = Ui.small('');
    error.setAttribute('role', 'alert');
    const submit = async () => {
      Ui.setEnabled(add, false);
      const e = await flow.addSubject(field.value);
      if (e != null) {
        error.textContent = e;
        Ui.setEnabled(add, true);
      }
    };
    const add = Ui.primaryButton('登録する', submit);
    add.style.marginLeft = u(16);
    add.style.minWidth = u(240);
    field.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        submit();
      }
    });
    row.appendChild(field);
    row.appendChild(add);
    card.appendChild(row);
    card.appendChild(error);
    return card;
  },

  /** 映像の種類（取扱説明書「計測の手順」2）。 */
  modeRow(flow) {
    const row = Ui.wrap();
    row.style.marginTop = u(16);
    const label = Ui.body('映像の種類', Ui.SubText);
    label.style.marginRight = u(16);
    row.appendChild(label);
    const gratingAllowed = !!(flow.profile && flow.profile.gratingAllowed);
    const grating = Ui.choice('縞模様', flow.mode === StimulusMode.Grating, () => flow.setMode(StimulusMode.Grating));
    Ui.setEnabled(grating, gratingAllowed);
    row.appendChild(grating);
    row.appendChild(Ui.choice('自分の顔', flow.mode === StimulusMode.Face, () => flow.setMode(StimulusMode.Face)));
    const box = Ui.el('div', 've');
    box.appendChild(row);
    if (!gratingAllowed) box.appendChild(Ui.small('この機器では縞模様を使えません。「自分の顔」の映像で測ります。'));
    box.appendChild(Ui.small('最初は「縞模様」のままで構いません。結果が出るまでは同じ種類で測ります。'));
    return box;
  },

  bottomBar(app, records) {
    const recordsButton = Ui.secondaryButton('記録を見る', () => app.showRecords());
    Ui.setEnabled(recordsButton, records);
    const bar = Ui.buttonBar(recordsButton, Ui.secondaryButton('設定', () => app.showSettings()));
    bar.style.marginTop = u(16);
    return bar;
  },
};
