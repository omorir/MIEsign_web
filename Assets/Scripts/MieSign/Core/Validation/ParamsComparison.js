// パラメータの切り替え（検証。元: Core/Validation/ParamsComparison.cs）：保存した計測（時系列のファイル）を別の版のパラメータで解析し直し、
// 保存してある結果と比べる。閾値を検証の結果で調整するときに使う（設計書「パラメータ一覧」）。比べるためだけで、記録には書かない。

import { SessionResult } from '../Models/Enums.js';
import { ValidationCsv } from './ValidationCsv.js';

export class ComparisonRow {
  constructor(record) {
    this.record = record;
    /** 解析し直せなかったとき（ファイルがない）は null。 */
    this.newResult = null;
    this.newMatches = 0;
    this.newValidDirectional = 0;
  }

  get changed() { return this.newResult !== null && (this.newResult !== this.record.result || this.newMatches !== this.record.matches); }
}

const ordinal = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const ParamsComparison = {
  /**
   * analyze は計測を新しいパラメータで解析する（ファイルがなければ null を返す。Promise でもよい）。中止と解析待ちは入れない。
   * @returns {Promise<ComparisonRow[]>}
   */
  async compare(records, analyze) {
    const rows = [];
    const list = [...records].filter(x => x.result !== SessionResult.Aborted && !x.analysisPending)
      .sort((a, b) => (a.startUtc - b.startUtc) || ordinal(a.id, b.id));
    for (const r of list) {
      const row = new ComparisonRow(r);
      const a = await analyze(r);
      if (a) {
        row.newResult = a.judgment.result;
        row.newMatches = a.judgment.matches;
        row.newValidDirectional = a.judgment.validDirectional;
      }
      rows.push(row);
    }
    return rows;
  },

  toCsv(rows, newParamsVersion, participant) {
    const F = ValidationCsv.F;
    const out = ['id,participant,kind,test,condition,mode,params,result,matches,valid_directional,new_params,new_result,new_matches,new_valid_directional,changed\n'];
    for (const x of rows) {
      const r = x.record;
      const has = x.newResult !== null;
      out.push([
        F(r.id), F(participant(r.subjectId)), r.kind, F(r.validationTest), F(r.validationCondition),
        r.mode, F(r.paramsVersion), r.result, String(r.matches), String(r.validDirectional),
        F(newParamsVersion), has ? x.newResult : '', has ? String(x.newMatches) : '',
        has ? String(x.newValidDirectional) : '', x.changed ? '1' : '0',
      ].join(','), '\n');
    }
    return out.join('');
  },

  /** 画面に出すまとめ（例「12件のうち、結果が変わったもの 2件、解析し直せなかったもの 1件」）。 */
  summary(rows) {
    const changed = rows.filter(x => x.changed).length;
    const missing = rows.filter(x => x.newResult === null).length;
    const resultChanged = rows.filter(x => x.newResult !== null && x.newResult !== x.record.result).length;
    return rows.length + ' 件のうち、一致の数か結果が変わったもの ' + changed + ' 件（結果が変わったもの ' + resultChanged + ' 件）'
      + (missing > 0 ? '、解析し直せなかったもの ' + missing + ' 件' : '');
  },
};
