/* ATS 改动条目渲染与文本格式化（纯函数，≤250 行）：
   - 防御性格式化 JSON 数组/对象字符串（避免旧记录或模型偶发序列化把原始 JSON 暴露给用户）
   - 左右对照卡片：明确的「✓ 采纳 / ✕ 跳过」双态分段开关 + 无歧义状态徽章 + 跳过态清晰还原原文（不给原文加删除线） */
import { esc } from './ui.js';
import { t } from './i18n-mod.js';

function hasNumber(value) {
  return /\d/.test(String(value || ''));
}

/* 接口只给 before / after / evidence / jd_keywords / verification，没有改动类型字段。
   这里的「新增 / 强化 / 替换」是展示层按这些真实字段推导的，不写回服务端。 */
export function changeType(c) {
  if (c.add) return { key: 'add', text: t('ats.diff.typeAdd'), issue: t('ats.diff.issueMissing') };
  const strengthened = Boolean(c.evidence) || (hasNumber(c.after) && !hasNumber(c.before));
  if (strengthened) return { key: 'up', text: t('ats.diff.typeUp'), issue: t('ats.diff.issueUp') };
  return { key: 'replace', text: t('ats.diff.typeReplace'), issue: t('ats.diff.issueReplace') };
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

const MATCH_STOP = new Set([
  'with', 'from', 'into', 'that', 'this', 'have', 'been', 'using', 'through', 'across',
  'their', 'about', 'while', 'where', 'which', 'under', 'over', 'more', 'most', 'also',
  'including', 'ensure', 'ensuring', 'based', 'between', 'within', 'such', 'high', 'work',
  'worked', 'team', 'data', 'system', 'systems', 'code', 'project', 'projects',
]);

function normMatchText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/^[-•*·\s]+/, '')
    .replace(/[→⇒➔➜]|->/g, ' ')
    .replace(/[—–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitJoinedBullets(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  const prepared = s
    .replace(/([.!?]),\s+(?=[A-Z0-9\u4e00-\u9fff])/g, '$1\n')
    .replace(/([。！？])[,，]\s*/g, '$1\n');
  return prepared
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

function extractMatchTokens(raw) {
  const s = normMatchText(raw);
  const out = new Set();
  const latin = s.match(/[a-z0-9][a-z0-9._+-]{1,}/g) || [];
  latin.forEach((tok) => {
    const clean = tok.replace(/[.,;:!?]+$/g, '');
    if (!clean) return;
    if (/\d/.test(clean) && clean.length >= 2) { out.add(clean.replace(/,/g, '')); return; }
    if (clean.length >= 4 && !MATCH_STOP.has(clean)) out.add(clean);
  });
  const cjk = s.match(/[\u4e00-\u9fff]{2,}/g) || [];
  cjk.forEach((chunk) => {
    if (chunk.length <= 4) { out.add(chunk); return; }
    for (let i = 0; i <= chunk.length - 2; i += 2) out.add(chunk.slice(i, i + 2));
  });
  return out;
}

function tokenOverlapCount(aSet, bSet) {
  let n = 0;
  aSet.forEach((tok) => { if (bSet.has(tok)) n++; });
  return n;
}

function entryHeadForLine(sec, li) {
  const roles = sec && sec.roles;
  if (!roles || li < 0) return '';
  for (let i = li; i >= 0; i--) {
    if (roles[i] === 'head') return String(sec.lines[i] || '').trim();
  }
  return '';
}

function buildEntryGroups(sec) {
  const lines = (sec && sec.lines) || [];
  const roles = (sec && sec.roles) || [];
  const groups = [];
  let cur = null;
  lines.forEach((_, li) => {
    if (roles[li] === 'head') {
      cur = { headIdx: li, head: String(lines[li] || '').trim(), bullets: [] };
      groups.push(cur);
    } else {
      if (!cur) { cur = { headIdx: -1, head: '', bullets: [] }; groups.push(cur); }
      cur.bullets.push(li);
    }
  });
  return groups;
}

/* 将 change_item 归位到原简历 section 的对应行（支持单行、多要点合并及项目/经历词元重合匹配），
   防止整段改写误判为「新增」而在右侧重复堆叠原简历旧要点。 */
export function matchChangeToSectionLines(sec, item, claimed) {
  const lines = (sec && sec.lines) || [];
  const roles = (sec && sec.roles) || [];
  const used = claimed || new Set();
  const before = String((item && item.before) || '').trim();
  const after = String((item && item.after) || '').trim();
  const evidence = String((item && item.evidence) || '').trim();
  const matched = [];

  if (before) {
    const normBefore = normMatchText(before);
    const segs = splitJoinedBullets(before).map(normMatchText).filter((x) => x.length >= 4);
    lines.forEach((text, li) => {
      if (used.has(li)) return;
      const nt = normMatchText(text);
      if (!nt) return;
      const isHead = roles[li] === 'head';
      if (nt === normBefore) { matched.push(li); return; }
      if (isHead) return;
      if (nt.indexOf(normBefore) > -1 || (nt.length >= 12 && normBefore.indexOf(nt) > -1)) {
        matched.push(li);
        return;
      }
      if (segs.length > 1 && segs.some((seg) => nt === seg || nt.indexOf(seg) > -1 || (nt.length >= 12 && seg.indexOf(nt) > -1))) {
        matched.push(li);
      }
    });
  }

  if (!matched.length && lines.length) {
    const secKey = String((sec && sec.key) || '');
    if (secKey === 'summary' && lines.length === 1 && !used.has(0)) {
      matched.push(0);
    } else if (secKey === 'projects' || secKey === 'experience') {
      const candToks = extractMatchTokens([before, after, evidence].filter(Boolean).join(' '));
      const afterBullets = splitJoinedBullets(after);
      const groups = buildEntryGroups(sec);
      let best = null;
      groups.forEach((g) => {
        const free = g.bullets.filter((li) => !used.has(li));
        if (!free.length) return;
        const hitLines = [];
        const groupToks = new Set();
        free.forEach((li) => {
          const lt = extractMatchTokens(lines[li]);
          lt.forEach((tk) => groupToks.add(tk));
          if (tokenOverlapCount(lt, candToks) >= 2) hitLines.push(li);
        });
        const shared = tokenOverlapCount(groupToks, candToks);
        const ratio = groupToks.size ? shared / groupToks.size : 0;
        const singleGroup = groups.length === 1;
        const strong = hitLines.length >= 2
          || shared >= 4
          || (shared >= 3 && ratio >= 0.3)
          || (singleGroup && shared >= 2 && afterBullets.length >= 2);
        if (!strong) return;
        if (!best || shared > best.shared) {
          const takeAll = afterBullets.length >= 2 || hitLines.length >= 2 || (singleGroup && free.length <= 4);
          best = { shared, lines: takeAll ? free : (hitLines.length ? hitLines : free) };
        }
      });
      if (best) best.lines.forEach((li) => matched.push(li));
    }
  }

  matched.sort((a, b) => a - b);
  matched.forEach((li) => used.add(li));
  const origText = matched.length ? matched.map((li) => lines[li]).join('\n') : before;
  const entryHead = matched.length ? entryHeadForLine(sec, matched[0]) : '';
  return { matchedLines: matched, origText, entryHead, add: matched.length === 0 };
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
  const parts = splitJoinedBullets(s);
  if (parts.length > 1) {
    return '<div class="cvstruct">'
      + parts.map((line) => '<div class="cvstruct-line"><i aria-hidden="true">•</i><span>' + esc(line) + '</span></div>').join('')
      + '</div>';
  }
  return esc(s);
}

export function cvLineLeft(c, origText) {
  const issue = c.label || c.title || '';
  const kind = changeType(c);
  return '<div class="cvline old">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<div class="cvtext"><div class="cvold">' + formatDiffTextHTML(origText) + '</div>'
    + (issue
      ? '<span class="cvissue" title="' + esc(c.title || issue) + '"><b>⚠ ' + esc(kind.issue)
        + '</b>' + esc(issue) + '</span>'
      : '')
    + '</div></div>';
}

function whyDetailsHTML(c) {
  const why = [];
  if (c.rationale) why.push('<span class="cvwhy">' + esc(t('ats.diff.rationale', { text: c.rationale })) + '</span>');
  if (c.evidence) why.push('<span class="cvwhy">' + esc(t('ats.diff.evidence', { text: c.evidence })) + '</span>');
  else if (c.flagDetail) why.push('<span class="cvwhy empty">' + esc(t('ats.diff.noEvidenceFlagged')) + '</span>');
  else why.push('<span class="cvwhy empty">' + esc(t('ats.diff.noEvidenceUnverified')) + '</span>');
  if (c.jdKeywords && c.jdKeywords.length) {
    why.push('<span class="cvwhy kw">' + esc(t('ats.diff.alignedKeywords', { list: c.jdKeywords.join(' · ') })) + '</span>');
  }
  if (c.flagDetail) why.push('<span class="cvwhy flag">' + esc(t('ats.diff.engineCheck', { detail: c.flagDetail })) + '</span>');
  return '<details class="cvmore"><summary>' + esc(t('ats.diff.whySummary')) + '</summary>' + why.join('') + '</details>';
}

export function cvLineRight(c, origText, on) {
  const kind = changeType(c);
  const stateCls = on ? 'on' : (c.flagDetail ? 'flag' : 'skip');
  const stateLabel = on
    ? t('ats.diff.stateAccepted')
    : (c.flagDetail ? t('ats.diff.stateFlagged') : t('ats.diff.stateSkipped'));

  const tags = [];
  if (c.title || c.label) {
    tags.push('<span class="cvkind">' + (on ? '✓ ' : '↺ ') + esc(c.title || c.label) + '</span>');
  }
  if (c.jdKeywords && c.jdKeywords.length) {
    const kwText = on
      ? t('ats.diff.kwAdded', { list: c.jdKeywords.join(' · ') })
      : t('ats.diff.kwSkipped', { list: c.jdKeywords.join(' · ') });
    tags.push('<span class="cvtag kw">' + esc(kwText) + '</span>');
  }
  if (c.flagDetail) tags.push('<span class="cvtag flag">' + esc(t('ats.diff.needsReview')) + '</span>');

  const bodyHTML = on
    ? '<div class="cvnew">' + formatDiffTextHTML(c.after) + '</div>'
    : (origText
      ? '<div class="cvrestored"><span class="cvrestored-lbl">' + esc(t('ats.diff.keepingOrig')) + '</span>'
        + '<div class="cvrestored-txt">' + formatDiffTextHTML(origText) + '</div></div>'
        + '<details class="cvmore cvskipped-prev"><summary>' + esc(t('ats.diff.viewSkippedRewrite')) + '</summary>'
        + '<div class="cvskipped-body">' + formatDiffTextHTML(c.after) + '</div></details>'
      : '<div class="cvrestored"><span class="cvrestored-lbl">' + esc(t('ats.diff.skippedAddition')) + '</span></div>'
        + '<details class="cvmore cvskipped-prev"><summary>' + esc(t('ats.diff.viewSkippedAdd')) + '</summary>'
        + '<div class="cvskipped-body">' + formatDiffTextHTML(c.after) + '</div></details>');

  return '<div class="cvline mod' + (on ? ' is-accepted' : ' skip') + '" data-cvcard="' + c.id + '">'
    + '<div class="cvcard-head">'
    + '<div class="cvcard-meta">'
    + '<b class="cnum">' + (c.id + 1) + '</b>'
    + '<span class="cvtype ' + kind.key + '">' + esc(kind.text) + '</span>'
    + '<span class="cvstate ' + stateCls + '">' + esc(stateLabel) + '</span>'
    + '</div>'
    + '<div class="cvseg" role="group" aria-label="' + esc(t('ats.diff.ariaChangeGroup', { n: c.id + 1 })) + '">'
    + '<button class="cvseg-btn accept' + (on ? ' on' : '') + '" type="button" data-cvh="' + c.id
    + '" data-cvh-set="accept" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(t('ats.diff.acceptBtn')) + '</button>'
    + '<button class="cvseg-btn skip' + (!on ? ' on' : '') + '" type="button" data-cvh-id="' + c.id
    + '" data-cvh-set="skip" aria-pressed="' + (!on ? 'true' : 'false') + '">' + esc(t('ats.diff.skipBtn')) + '</button>'
    + '</div></div>'
    + '<div class="cvtext">' + bodyHTML
    + (tags.length ? '<div class="cvtags">' + tags.join('') + '</div>' : '')
    + whyDetailsHTML(c)
    + '</div></div>';
}
