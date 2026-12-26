// シリーズの5つの枠（元: App/UI/SeriesSlots.cs。設計書の画面①）：一致あり＝塗りつぶし、一致は確認できず＝灰色、未計測＝点線。

import { SessionResult } from '../../Core/Models/Enums.js';
import { Ui, u } from './Ui.js';

export const Slot = Object.freeze({ Empty: 'Empty', Matched: 'Matched', NotConfirmed: 'NotConfirmed' });

export const SeriesSlots = {
  NotConfirmedColor: Ui.rgb(0.72, 0.72, 0.70),

  build(slots, size = 52) {
    const row = Ui.el('div', 'wrap');
    row.style.marginTop = u(8);
    row.style.marginBottom = u(8);
    row.setAttribute('role', 'img');
    const counts = { Matched: 0, NotConfirmed: 0, Empty: 0 };
    for (const s of slots) {
      counts[s]++;
      const box = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      box.setAttribute('viewBox', `0 0 ${size} ${size}`);
      box.style.width = u(size);
      box.style.height = u(size);
      box.style.marginRight = u(size * 0.3);
      box.style.flexShrink = '0';
      const inset = 3, w = size - inset * 2;
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', inset);
      rect.setAttribute('y', inset);
      rect.setAttribute('width', w);
      rect.setAttribute('height', w);
      if (s === Slot.Empty) {
        rect.setAttribute('fill', 'none');
        rect.setAttribute('stroke', Ui.SubText);
        rect.setAttribute('stroke-width', '2.5');
        rect.setAttribute('stroke-dasharray', '7 6');
      } else {
        rect.setAttribute('fill', s === Slot.Matched ? Ui.Accent : SeriesSlots.NotConfirmedColor);
      }
      box.appendChild(rect);
      row.appendChild(box);
    }
    row.setAttribute('aria-label', '一致あり ' + counts.Matched + '・一致は確認できず ' + counts.NotConfirmed + '・未計測 ' + counts.Empty);
    return row;
  },

  /** シリーズから枠を作る（まだない枠は未計測）。 */
  from(s, max) {
    const list = [];
    if (s) for (const m of s.counted) list.push(m.result === SessionResult.Matched ? Slot.Matched : Slot.NotConfirmed);
    while (list.length < Math.max(max, 1)) list.push(Slot.Empty);
    return list;
  },
};
