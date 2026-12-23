#!/usr/bin/env node
/**
 * Liorvix-web i18n static auditor (zero dependencies, Node >= 20).
 *
 * Verifies:
 *   1. All locale files under js/locales/*.js load cleanly and register valid 3-tuples [en, zh-TW, zh-CN].
 *   2. Every key has identical placeholder tokens ({name}) across en / zh-TW / zh-CN.
 *   3. en dictionary contains zero unexpected CJK characters.
 *   4. zh-TW dictionary contains zero common Simplified-Chinese-only characters.
 *   5. Every data-i18n* attribute and static t('...') call in HTML/JS resolves to a registered key.
 *   6. Reports any remaining unlocalized CJK strings in product HTML/JS outside js/locales/ and explicit allowlists.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRICT = process.argv.includes('--strict');

// Intentional native language names allowed inside EN values
const EN_CJK_ALLOW = /繁體中文|简体中文|中文（普通話）|中文（普通话）|中文/;

// High-confidence Simplified-only characters that should NEVER appear in Traditional Chinese (zh-TW).
// Note: 需 (需要/無需) and 准 (核准/批准) are valid Traditional Chinese characters and excluded here.
const VERIFIED_SIMP_ONLY = new Set([
  '录', '简', '历', '试', '岗', '筛', '设', '删', '载', '确', '败', '网', '链', '积', '优',
  '换', '关', '闭', '页', '数', '据', '态', '码', '请', '输', '错', '务', '标', '验', '单',
  '评', '复', '议', '习', '训', '业', '职', '览', '荐', '详', '选', '钟', '区', '国', '语',
  '陆', '体', '隐', '无', '边', '顶', '栏', '钮', '弹', '续', '经', '结', '构', '动', '发',
  '现', '进', '点', '击', '说', '问', '题', '开', '报', '统', '计', '总', '实', '时', '离',
  '线', '缓', '账', '号', '邮', '认', '证', '备', '规', '则', '范', '围', '级', '类', '声',
  '麦', '风', '摄', '头', '识', '转', '写', '读', '导', '传', '档', '诊', '断', '对', '纳',
  '过', '销', '处', '连', '暂', '继', '归', '记', '趋', '势', '盖', '热', '门', '环',
  '节', '轮', '价', '馈', '护', '签', '担', '远', '资', '学', '专', '毕', '届', '项', '奖',
  '书', '联', '电', '余', '冻', '订', '浅', '侧', '帮', '们', '条', '权', '仅', '个', '这',
  '为', '从', '与', '让', '给', '还', '没', '会', '来', '后', '里', '应', '该',
  '将', '种', '样', '双', '极', '较', '虽', '尽', '当', '长', '旧', '万',
]);

// 1. Load i18n.js + all js/locales/*.js inside a sandboxed VM
const sandbox = {
  window: {},
  globalThis: {},
  document: {
    documentElement: { lang: 'en', setAttribute() {} },
    cookie: '',
    readyState: 'complete',
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener() {},
  },
  localStorage: { getItem: () => null, setItem() {} },
  Intl,
  URLSearchParams,
  CustomEvent: class {},
  console,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

function runScript(relPath) {
  const full = path.join(ROOT, relPath);
  const code = fs.readFileSync(full, 'utf8');
  vm.runInContext(code, sandbox, { filename: relPath });
}

runScript('js/i18n.js');

const localesDir = path.join(ROOT, 'js', 'locales');
const localeFiles = fs.existsSync(localesDir)
  ? fs.readdirSync(localesDir).filter((f) => f.endsWith('.js')).sort()
  : [];

for (const f of localeFiles) {
  runScript(path.join('js', 'locales', f));
}

const msgs = sandbox.window.LXR_I18N._messages;
const enKeys = Object.keys(msgs['en']);
const twKeys = Object.keys(msgs['zh-TW']);
const cnKeys = Object.keys(msgs['zh-CN']);
const allKeys = new Set([...enKeys, ...twKeys, ...cnKeys]);

let errors = 0;
let warnings = 0;
const reportErr = (msg) => { errors++; console.error('ERROR:', msg); };
const reportWarn = (msg) => { warnings++; console.warn('WARN: ', msg); };

function placeholders(str) {
  return [...new Set((String(str).match(/\{(\w+)\}/g) || []).sort())].join(',');
}

// 2. Validate key completeness, placeholders, EN purity, zh-TW purity
for (const k of allKeys) {
  const en = msgs['en'][k];
  const tw = msgs['zh-TW'][k];
  const cn = msgs['zh-CN'][k];
  if (typeof en !== 'string') reportErr(`Missing EN for key "${k}"`);
  if (typeof tw !== 'string') reportErr(`Missing zh-TW for key "${k}"`);
  if (typeof cn !== 'string') reportErr(`Missing zh-CN for key "${k}"`);
  if (typeof en === 'string' && typeof tw === 'string' && typeof cn === 'string' && !en.length && !tw.length && !cn.length) {
    reportErr(`All empty translations for key "${k}"`);
  }
  if (typeof en === 'string' && typeof tw === 'string' && typeof cn === 'string') {
    const pEn = placeholders(en);
    const pTw = placeholders(tw);
    const pCn = placeholders(cn);
    if (pEn !== pTw || pEn !== pCn) {
      reportErr(`Placeholder mismatch for "${k}": en=[${pEn}] zh-TW=[${pTw}] zh-CN=[${pCn}]`);
    }
    if (/[\u4e00-\u9fff]/.test(en) && !EN_CJK_ALLOW.test(en)) {
      reportErr(`CJK character in EN key "${k}": ${en}`);
    }
    const badSimp = [...tw].filter((ch) => VERIFIED_SIMP_ONLY.has(ch));
    if (badSimp.length) {
      reportErr(`Simplified char(s) [${[...new Set(badSimp)].join('')}] in zh-TW key "${k}": ${tw}`);
    }
  }
}

// 3. Scan HTML and JS files for key usage and leftover CJK UI text
const targetFiles = [
  'home.html', 'about.html', 'about.js', 'login.html', 'index.html', 'bridge.js',
  ...fs.readdirSync(path.join(ROOT, 'js'))
    .filter((f) => f.endsWith('.js') && f !== 'i18n.js' && f !== 'i18n-mod.js')
    .map((f) => path.join('js', f)),
];

const usedKeys = new Set();
const missingKeyHits = [];
const residualCjkFiles = [];

function stripComments(src, isHtml) {
  if (isHtml) {
    return src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  }
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

// Canonical backend DB query tokens or regexes that intentionally contain Chinese
const ALLOW_LINE_RE = /ALLOWED\s*=|['"`](实习|校招|社招|兼职|合同)['"`]|\/.*[\u4e00-\u9fff].*\/|pick\(\{|registerTriples|COUNTRY_OVERRIDES|繁體中文|简体中文|中文（普通|placeholder|data-i18n/;

for (const rel of targetFiles) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const raw = fs.readFileSync(full, 'utf8');
  const isHtml = rel.endsWith('.html');

  // Check data-i18n* attributes
  const attrRe = /data-i18n(?:-(?:html|placeholder|aria|title|content))?="([^"]+)"/g;
  let m;
  while ((m = attrRe.exec(raw)) !== null) {
    const key = m[1];
    usedKeys.add(key);
    if (!allKeys.has(key)) {
      missingKeyHits.push(`${rel}: missing data-i18n key "${key}"`);
    }
  }

  // Check static t('key') or LXR_I18N.t('key') calls (skip dynamic prefix concatenations like t('foo.' + bar))
  const tCallRe = /\b(?:LXR_I18N\.)?t\(\s*['"]([a-zA-Z0-9_.-]+)['"]\s*(?:,|\))/g;
  while ((m = tCallRe.exec(raw)) !== null) {
    const key = m[1];
    usedKeys.add(key);
    if (!allKeys.has(key)) {
      missingKeyHits.push(`${rel}: missing t() key "${key}"`);
    }
  }

  // Check leftover CJK outside comments
  const cleaned = stripComments(raw, isHtml);
  const lines = cleaned.split(/\r?\n/);
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/[\u4e00-\u9fff]/.test(line)) continue;
    // Skip pure CSS/JS comments inside <style>/<script> in HTML
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
    if (ALLOW_LINE_RE.test(line)) continue;
    hits.push({ line: i + 1, text: trimmed.slice(0, 120) });
  }
  if (hits.length) {
    residualCjkFiles.push({ file: rel, count: hits.length, sample: hits.slice(0, 5) });
  }
}

for (const hit of missingKeyHits) reportErr(hit);

console.log(`\ni18n Audit Summary:`);
console.log(`  Locale files: ${localeFiles.length} (${localeFiles.join(', ') || 'none'})`);
console.log(`  Total keys:   ${allKeys.size} (EN=${enKeys.length}, zh-TW=${twKeys.length}, zh-CN=${cnKeys.length})`);
console.log(`  Used keys:    ${usedKeys.size}`);
console.log(`  Errors:       ${errors}`);
console.log(`  Residual CJK: ${residualCjkFiles.reduce((a, b) => a + b.count, 0)} lines across ${residualCjkFiles.length} files`);

if (residualCjkFiles.length) {
  console.log('\nFiles with remaining CJK lines:');
  for (const r of residualCjkFiles) {
    console.log(`  ${String(r.count).padStart(4)}  ${r.file}`);
    if (STRICT) {
      for (const s of r.sample) console.log(`        L${s.line}: ${s.text}`);
    }
  }
}

if (errors > 0 || (STRICT && residualCjkFiles.length > 0)) {
  process.exit(1);
}
