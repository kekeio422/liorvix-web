/* ATS 改动条目渲染与文本格式化（纯函数，≤250 行）：
   - 防御性格式化 JSON 数组/对象字符串（避免旧记录或模型偶发序列化把原始 JSON 暴露给用户）
   - 左右对照卡片：明确的「✓ 采纳 / ✕ 跳过」双态分段开关 + 无歧义状态徽章 + 跳过态清晰还原原文（不给原文加删除线） */
import { esc } from './ui.js';

function hasNumber(value) {
  return /\d/.test(String(value || ''));
}

/* 接口只给 before / after / evidence / jd_keywords / verification，没有改动类型字段。
   这里的「新增 / 强化 / 替换」是展示层按这些真实字段推导的，不写回服务端。 */
export function changeType(c) {
  if (c.add) return { key: 'add', text: '新增', issue: '缺失' };
  const strengthened = Boolean(c.evidence) || (hasNumber(c.after) && !hasNumber(c.before));
  if (strengthened) return { key: 'up', text: '强化', issue: '待强化' };
  return { key: 'replace', text: '替换', issue: '待替换' };
}

function tryParseJsonBlock(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const first = s.charAt(0);
  const last = s.charAt(s.length - 1);
  if (!((first === '[' && last === ']') || (first === '{' && last === '}'))) return null;
  try {
    const parsed = JSON.parse(s);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (e) {
    return null;
  }
}

function renderStructuredObjectHTML(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const headParts = [
    obj.name || obj.title || obj.degree || obj.school,
    obj.role || obj.company || obj.major,
    obj.location,
    obj.period,
  ].map((v) => String(v || '').trim()).filter(Boolean);
  const head = headParts.length ? '<div class="cvstruct-h">' + esc(headParts.join(' · ')) + '</div>' : '';
  const desc = obj.description ? '<div class="cvstruct-d">' + esc(String(obj.description)) + '</div>' : '';
  const list = Array.isArray(obj.highlights) ? obj.highlights
    : (Array.isArray(obj.outcomes) ? obj.outcomes : []);
  const bullets = list.map((x) => String(x || '').trim()).filter(Boolean);
  const ul = bullets.length
    ? '<ul class="cvstruct-ul">' + bullets.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul>'
    : '';
  if (head || desc || ul) return '<div class="cvstruct-item">' + head + desc + ul + '</div>';
  const pairs = Object.keys(obj).map((k) => {
    const v = obj[k];
    if (v == null || v === '') return '';
    const txt = Array.isArray(v) ? v.map(String).join(', ') : String(v);
    return '<div class="cvstruct-d"><b>' + esc(k) + ':</b> ' + esc(txt) + '</div>';
  }).filter(Boolean).join('');
  return pairs ? '<div class="cvstruct-item">' + pairs + '</div>' : '';
}

export function formatDiffTextHTML(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const parsed = tryParseJsonBlock(s);
  if (parsed) {
    if (Array.isArray(parsed)) {
      const allStrings = parsed.every((x) => typeof x === 'string' || typeof x === 'number');
      if (allStrings) {
        return '<div class="cvstruct">'
          + parsed.map((x) => '<div class="cvstruct-line">• ' + esc(String(x)) + '</div>').join('')
          + '</div>';
      }
      const items = parsed.map((x) => (
        typeof x === 'object' ? renderStructuredObjectHTML(x) : '<div class="cvstruct-line">' + esc(String(x)) + '</div>'
      )).filter(Boolean).join('');
      if (items) return '<div class="cvstruct">' + items + '</div>';
    } else {
      const one = renderStructuredObjectHTML(parsed);
      if (one) return '<div class="cvstruct">' + one + '</div>';
    }
  }
  if (s.indexOf('\n') > -1) {
    return '<div class="cvstruct">'
      + s.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
        .map((line) => '<div class="cvstruct-line">' + esc(line) + '</div>').join('')
      + '</div>';
  }
  return esc(s);
}

export function cvLineLeft(c, t) {
  const issue = c.label || c.title || '';
  const kind = changeType(c);
  return '<div class="cvline old">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<div class="cvtext"><div class="cvold">' + formatDiffTextHTML(t) + '</div>'
    + (issue
      ? '<span class="cvissue" title="' + esc(c.title || issue) + '"><b>⚠ ' + esc(kind.issue)
        + '</b>' + esc(issue) + '</span>'
      : '')
    + '</div></div>';
}

function whyDetailsHTML(c) {
  const why = [];
  if (c.rationale) why.push('<span class="cvwhy">理由：' + esc(c.rationale) + '</span>');
  if (c.evidence) why.push('<span class="cvwhy">依据：' + esc(c.evidence) + '</span>');
  else if (c.flagDetail) why.push('<span class="cvwhy empty">无原文依据 · 引擎已标记，默认跳过</span>');
  else why.push('<span class="cvwhy empty">接口未提供原文依据，采纳前请自行核对</span>');
  if (c.jdKeywords && c.jdKeywords.length) {
    why.push('<span class="cvwhy kw">对齐关键词：' + esc(c.jdKeywords.join(' · ')) + '</span>');
  }
  if (c.flagDetail) why.push('<span class="cvwhy flag">引擎校验：' + esc(c.flagDetail) + '</span>');
  return '<details class="cvmore"><summary>改动依据</summary>' + why.join('') + '</details>';
}

export function cvLineRight(c, t, on) {
  const kind = changeType(c);
  const stateCls = on ? 'on' : (c.flagDetail ? 'flag' : 'skip');
  const stateLabel = on
    ? '✓ 已采纳 · 写入优化版'
    : (c.flagDetail ? '⚠ 需复核 · 当前保留原文' : '✕ 已跳过 · 保留原文');

  const tags = [];
  if (c.title || c.label) {
    tags.push('<span class="cvkind">' + (on ? '✓ ' : '↺ ') + esc(c.title || c.label) + '</span>');
  }
  if (c.jdKeywords && c.jdKeywords.length) {
    tags.push('<span class="cvtag kw">' + (on ? '补齐关键词：' : '跳过关键词：')
      + esc(c.jdKeywords.join(' · ')) + '</span>');
  }
  if (c.flagDetail) tags.push('<span class="cvtag flag">⚠ 需复核</span>');

  const bodyHTML = on
    ? '<div class="cvnew">' + formatDiffTextHTML(c.after) + '</div>'
    : (t
      ? '<div class="cvrestored"><span class="cvrestored-lbl">当前保留原简历原文</span>'
        + '<div class="cvrestored-txt">' + formatDiffTextHTML(t) + '</div></div>'
        + '<details class="cvmore cvskipped-prev"><summary>查看被跳过的 AI 改写</summary>'
        + '<div class="cvskipped-body">' + formatDiffTextHTML(c.after) + '</div></details>'
      : '<div class="cvrestored"><span class="cvrestored-lbl">已跳过此条新增 · 不会写入优化版简历</span></div>'
        + '<details class="cvmore cvskipped-prev"><summary>查看被跳过的新增内容</summary>'
        + '<div class="cvskipped-body">' + formatDiffTextHTML(c.after) + '</div></details>');

  return '<div class="cvline mod' + (on ? ' is-accepted' : ' skip') + '" data-cvcard="' + c.id + '">'
    + '<div class="cvcard-head">'
    + '<div class="cvcard-meta">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<span class="cvtype ' + kind.key + '">' + kind.text + '</span>'
    + '<span class="cvstate ' + stateCls + '">' + stateLabel + '</span>'
    + '</div>'
    + '<div class="cvseg" role="group" aria-label="第 ' + (c.id + 1) + ' 处改动采纳状态">'
    + '<button class="cvseg-btn accept' + (on ? ' on' : '') + '" type="button" data-cvh="' + c.id
    + '" data-cvh-set="accept" aria-pressed="' + (on ? 'true' : 'false') + '">✓ 采纳</button>'
    + '<button class="cvseg-btn skip' + (!on ? ' on' : '') + '" type="button" data-cvh-id="' + c.id
    + '" data-cvh-set="skip" aria-pressed="' + (!on ? 'true' : 'false') + '">✕ 跳过</button>'
    + '</div></div>'
    + '<div class="cvtext">' + bodyHTML
    + (tags.length ? '<div class="cvtags">' + tags.join('') + '</div>' : '')
    + whyDetailsHTML(c)
    + '</div></div>';
}
