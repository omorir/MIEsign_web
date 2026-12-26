// Web 版のページとしての作り（公開するファイルのそろい方・外部と通信しないこと・モジュールのつながり）。Web 版だけのテスト。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowedUrl } from '../App/Platform/NetworkGuard.js';
import { WebConfigLoader } from '../App/Config/AppConfig.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const scripts = path.resolve(here, '..');
const configDir = path.join(repo, 'Assets/StreamingAssets/MieSign/config');
const read = p => fs.readFileSync(p, 'utf8');

describe('WebSiteTests', () => {
  test('FilesJson_ListsEveryConfigFile', () => {
    // 公開したページはフォルダの中を見られないので、パラメータの切り替えの候補は files.json の一覧から読む
    const listed = JSON.parse(read(path.join(configDir, WebConfigLoader.IndexFile))).files;
    const actual = fs.readdirSync(configDir).filter(f => WebConfigLoader.isConfigFile(f)).sort();
    assert.deepEqual([...listed].sort(), actual);
    for (const f of listed) assert.ok(WebConfigLoader.isConfigFile(f), f);
  });

  test('ActiveManifest_FilesExist', () => {
    const active = JSON.parse(read(path.join(configDir, 'active.json')));
    for (const [key, value] of Object.entries(active)) {
      if (typeof value !== 'string' || !value.endsWith('.json')) continue;
      assert.ok(fs.existsSync(path.join(configDir, value)), key + ' → ' + value);
    }
  });

  test('NetworkGuard_AllowsOnlyThisSite', () => {
    const base = 'https://example.github.io/MIEsign_web/index.html';
    assert.ok(allowedUrl('Assets/StreamingAssets/MieSign/config/active.json?b=1', base));
    assert.ok(allowedUrl('/MIEsign_web/Assets/MieSign/Models/face_landmarker.task', base));
    assert.ok(allowedUrl('https://example.github.io/other', base), '同じサイト');
    assert.ok(allowedUrl('blob:https://example.github.io/0f2c', base));
    assert.ok(allowedUrl('data:text/plain,abc', base));
    // MediaPipe の使い方の統計の送り先など、ほかのサイトには送らない
    assert.ok(!allowedUrl('https://odml.pa.googleapis.com/v1/log', base));
    assert.ok(!allowedUrl('//evil.example.com/x', base));
    assert.ok(!allowedUrl('http://example.github.io/x', base), 'http は別のサイト扱い');
    assert.ok(!allowedUrl('https://example.github.io.evil.example/x', base));
    assert.ok(!allowedUrl('wss://example.github.io/socket', base));
    assert.ok(!allowedUrl('x', undefined), '基準の場所がなければ断る');
  });

  test('IndexHtml_HasStrictPolicy_AndExistingFiles', () => {
    const html = read(path.join(repo, 'index.html'));
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    const directive = name => csp.split(';').map(s => s.trim()).find(s => s.startsWith(name + ' ')) ?? '';
    assert.equal(directive('default-src'), "default-src 'self'");
    assert.equal(directive('connect-src'), "connect-src 'self'", '外部と通信しない');
    assert.ok(!directive('script-src').includes('unsafe-inline') && !/'unsafe-eval'/.test(directive('script-src')));
    assert.ok(directive('script-src').includes("'wasm-unsafe-eval'"), 'MediaPipe の WASM を動かす');
    assert.equal(directive('object-src'), "object-src 'none'");
    assert.ok(/<meta name="referrer" content="no-referrer">/.test(html));
    assert.ok(!/<script>(?!<)/.test(html) && !/\son[a-z]+="/i.test(html), 'インラインのスクリプトを置かない');
    for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^[a-z]+:/i.test(m[1])) continue;
      assert.ok(fs.existsSync(path.join(repo, m[1])), m[1]);
    }
  });

  test('Modules_ImportNamesThatExist', () => {
    // ブラウザでは読み込めない名前があると、ページ全体が動かない（テストでは読み込まない画面のファイルも確かめる）
    const files = [];
    const walk = d => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.js')) files.push(p);
      }
    };
    walk(scripts);
    const exportsOf = new Map();
    const getExports = f => {
      if (!exportsOf.has(f)) {
        const src = read(f);
        const names = new Set();
        for (const m of src.matchAll(/export\s+(?:async\s+)?(?:const|let|class|function\*?)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
        for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
          for (const part of m[1].split(',')) {
            const n = part.trim().split(/\s+as\s+/).pop().trim();
            if (n) names.add(n);
          }
        }
        exportsOf.set(f, names);
      }
      return exportsOf.get(f);
    };
    const problems = [];
    for (const f of files) {
      const src = read(f);
      for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]/g)) {
        const target = path.resolve(path.dirname(f), m[2]);
        if (!fs.existsSync(target)) {
          problems.push(path.relative(scripts, f) + ' → ' + m[2]);
          continue;
        }
        if (target.endsWith('.mjs')) continue; // 同梱のライブラリ（書き方が違う）
        for (const part of m[1].split(',')) {
          const n = part.trim().split(/\s+as\s+/)[0].trim();
          if (n && !getExports(target).has(n)) problems.push(path.relative(scripts, f) + ' → ' + m[2] + ' の ' + n);
        }
      }
      for (const m of src.matchAll(/import\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
        if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) problems.push(path.relative(scripts, f) + ' → ' + m[1]);
      }
    }
    assert.deepEqual(problems, []);
  });

  test('UserText_IsNeverWrittenAsHtml', () => {
    // 呼び名などの入力は textContent だけで出す（HTML として解釈させない）
    const offenders = [];
    const walk = d => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.js') && !p.includes(`${path.sep}Tests${path.sep}`)) {
          const src = read(p);
          if (/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write\(|\beval\(|new Function\(/.test(src)) offenders.push(path.relative(scripts, p));
        }
      }
    };
    walk(scripts);
    assert.deepEqual(offenders, []);
  });
});
