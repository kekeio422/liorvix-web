/* ATS 左右对比页的辅助标签视图（完整诊断报告 / 关键词覆盖雷达 / 历史版本）与评分状态读取。
   全部只读服务端返回的真实字段，不前端算分、不编造通过率。 */
import { esc } from './ui.js';
import { getAtsHistoryState } from './ats-workspace.js';

export const COMPARE_TABS = [
  { k: 'compare', label: '左右双栏对比' },
  { k: 'report', label: '完整诊断报告' },
  { k: 'keywords', label: '关键词覆盖雷达' },
  { k: 'history', label: '历史版本' },
];

const TAB_ICONS = {
  compare: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  report: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 14v4M12 10v8M17 6v12"/></svg>',
  keywords: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v4M21 12h-4"/></svg>',
  history: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
};

const DIM_LABEL = {
  ats: 'ATS 规范', keywords: '关键词覆盖', experience: '经历相关性',
  evidence: '量化证据', region: '地区适配', profile_fit: '画像契合',
};
const DIM_ORDER = ['ats', 'keywords', 'experience', 'evidence', 'region', 'profile_fit'];
const CHECK_LABEL = { pass: '通过', warn: '需留意', fail: '不通过' };

export function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function scoreState(st) {
  const d = (st && st.diagnosis) || {};
  const db = diagSide(d.before) || {};
  const da = diagSide(d.after) || {};
  const cmp = (st && st.comparison) || {};
  const cmpBefore = numOrNull(cmp.original && cmp.original.match_score);
  const cmpAfter = numOrNull(cmp.optimized && cmp.optimized.match_score);
  let before = null;
  let after = null;
  let afterSource = '';
  /* 同口径重评存在时，before/after 成对从 comparison 取值，保证页头与评分卡完全一致。 */
  if (cmpBefore != null && cmpAfter != null) {
    before = cmpBefore;
    after = cmpAfter;
    afterSource = 'comparison';
  } else {
    before = numOrNull(db.overall);
    if (cmpAfter != null) { after = cmpAfter; afterSource = 'comparison'; }
    if (after == null) {
      const daNum = numOrNull(da.overall);
      if (daNum != null) { after = daNum; afterSource = 'diagnosis'; }
    }
    if (before == null) before = cmpBefore;
  }
  if (before == null) before = numOrNull(st && st.originalScore);
  if (after == null) after = numOrNull(st && st.optimizedScore);
  return {
    before, after, afterSource,
    beforeGrade: db.grade || '',
    afterGrade: da.grade || '',
    beforeLabel: db.label || '',
    afterLabel: da.label || '',
    beforeVerdict: db.verdict || '',
  };
}

export function flaggedList(st) {
  const v = (st && st.verification)
    || (st && st.diagnosis && st.diagnosis.verification)
    || null;
  return v && Array.isArray(v.flagged) ? v.flagged : [];
}

export function diagSide(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const score = obj.score && typeof obj.score === 'object'
    ? obj.score
    : (obj.overall != null ? obj : null);
  if (!score) return null;
  return {
    overall: numOrNull(score.overall),
    grade: score.grade || '',
    label: score.label || '',
    verdict: score.verdict || '',
    dimensions: Array.isArray(score.dimensions) ? score.dimensions : [],
    keywords: obj.keywords || null,
    format: obj.format || null,
    impact: obj.impact || null,
  };
}

export function tabOf(st) {
  const list = COMPARE_TABS.map((t) => t.k);
  return list.indexOf(st && st.tab) > -1 ? st.tab : 'compare';
}

export function tabsHTML(st) {
  const active = tabOf(st);
  return '<div class="atsx-tabs" role="tablist" aria-label="ATS 优化结果视图">'
    + COMPARE_TABS.map((t) => (
      '<button class="atsx-tab' + (active === t.k ? ' on' : '') + '" type="button" role="tab"'
      + ' data-atsx-tab="' + t.k + '" aria-selected="' + (active === t.k ? 'true' : 'false') + '">'
      + (TAB_ICONS[t.k] || '') + '<span>' + t.label + '</span></button>'
    )).join('')
    + '</div>';
}

function dimsOf(st) {
  const b = diagSide(st && st.diagnosis && st.diagnosis.before);
  const a = diagSide(st && st.diagnosis && st.diagnosis.after);
  const map = {};
  const order = [];
  function add(key, label, before, after) {
    if (!key) return;
    if (!map[key]) {
      map[key] = { key, label: label || DIM_LABEL[key] || key, before: null, after: null };
      order.push(key);
    }
    if (before != null && map[key].before == null) map[key].before = before;
    if (after != null && map[key].after == null) map[key].after = after;
  }
  (b ? b.dimensions : []).forEach((d) => { if (d) add(d.key, d.label || d.labelEn, numOrNull(d.score), null); });
  (a ? a.dimensions : []).forEach((d) => { if (d) add(d.key, d.label || d.labelEn, null, numOrNull(d.score)); });
  const cb = st && st.comparison && st.comparison.original && st.comparison.original.score_breakdown;
  const ca = st && st.comparison && st.comparison.optimized && st.comparison.optimized.score_breakdown;
  DIM_ORDER.forEach((k) => {
    if (cb && cb[k] != null) add(k, DIM_LABEL[k], numOrNull(cb[k]), null);
    if (ca && ca[k] != null) add(k, DIM_LABEL[k], null, numOrNull(ca[k]));
  });
  return order.map((k) => map[k]).filter((d) => d.before != null || d.after != null);
}

function hardCountLine(label, side) {
  const kw = side && side.keywords;
  if (!kw) return '';
  const hard = kw.hard || null;
  const parts = [];
  if (hard) {
    const matched = hard.matchedCount != null ? hard.matchedCount
      : (Array.isArray(hard.matched) ? hard.matched.length : null);
    const total = hard.total != null ? hard.total : null;
    const missing = hard.missingCount != null ? hard.missingCount
      : (Array.isArray(hard.missing) ? hard.missing.length : null);
    if (matched != null && total != null) parts.push('硬技能命中 ' + matched + '/' + total);
    else if (matched != null) parts.push('硬技能命中 ' + matched + ' 个');
    if (missing != null) parts.push('缺口 ' + missing);
  }
  if (typeof kw.coverage === 'number') parts.push('覆盖率 ' + Math.round(kw.coverage * 100) + '%');
  if (!parts.length) return '';
  return '<div class="atsx-metric"><span>' + esc(label) + '</span><b>' + esc(parts.join(' · ')) + '</b></div>';
}

function impactLine(label, side) {
  const imp = side && side.impact;
  if (!imp) return '';
  const parts = [];
  if (numOrNull(imp.score) != null) parts.push('量化得分 ' + numOrNull(imp.score));
  if (imp.bulletCount != null) parts.push('要点 ' + imp.bulletCount + ' 条');
  if (imp.quantifiedCount != null) parts.push('已量化 ' + imp.quantifiedCount + ' 条');
  if (imp.strongOpenerCount != null) parts.push('强动词开头 ' + imp.strongOpenerCount + ' 条');
  if (!parts.length) return '';
  return '<div class="atsx-metric"><span>' + esc(label) + '</span><b>' + esc(parts.join(' · ')) + '</b></div>';
}

export function reportTabHTML(st) {
  const b = diagSide(st.diagnosis && st.diagnosis.before);
  const a = diagSide(st.diagnosis && st.diagnosis.after);
  const sc = scoreState(st);
  const dims = dimsOf(st);
  const diff = sc.before != null && sc.after != null ? sc.after - sc.before : null;
  const srcNote = sc.afterSource === 'comparison' ? '当前采纳版的同口径引擎重评分' : '全部采纳后的引擎实算得分';
  const sum = (sc.before != null || sc.after != null)
    ? '<div class="atsx-repsum"><span>优化前 <b>' + (sc.before != null ? sc.before : '—') + '</b></span>'
      + '<i aria-hidden="true">→</i><span>优化后 <b>' + (sc.after != null ? sc.after : '—') + '</b></span>'
      + (diff != null ? '<em>' + (diff > 0 ? '+' : '') + diff + ' 分</em>' : '')
      + '<small>' + esc(srcNote) + '</small></div>'
    : '';
  const dimRows = dims.map((d) => {
    const width = d.after != null ? Math.max(0, Math.min(100, d.after)) : 0;
    return '<div class="atsx-dimrow"><span class="k">' + esc(d.label) + '</span>'
      + '<span class="v">' + (d.before != null ? d.before : '—') + ' → <b>'
      + (d.after != null ? d.after : '—') + '</b></span>'
      + '<span class="tk"><i style="width:' + width + '%"></i></span></div>';
  }).join('');
  const dimBlock = dims.length
    ? '<div class="atsx-dims">' + dimRows + '</div>'
    : '<p class="atsx-emptyline">这次结果没有返回六维评分明细，只有总分。</p>';
  const fmtB = b && b.format ? numOrNull(b.format.score) : null;
  const fmtA = a && a.format ? numOrNull(a.format.score) : null;
  const checks = b && b.format && Array.isArray(b.format.checks) ? b.format.checks : [];
  const checkRows = checks.map((c) => {
    const status = c && c.status ? c.status : 'warn';
    const mark = status === 'pass' ? '✓' : status === 'fail' ? '✕' : '!';
    return '<li class="' + esc(status) + '"><i aria-hidden="true">' + mark + '</i>'
      + '<span>' + esc((c && (c.label || c.key)) || '格式检查') + '</span>'
      + '<em>' + esc((c && c.detail) || CHECK_LABEL[status] || '') + '</em></li>';
  }).join('');
  const fmtLine = (fmtB != null || fmtA != null)
    ? '<div class="atsx-metric"><span>格式得分</span><b>'
      + (fmtB != null ? fmtB : '—') + ' → ' + (fmtA != null ? fmtA : '—') + '</b></div>'
    : '';
  const fmtBlock = fmtLine || checkRows
    ? (fmtLine + (checkRows ? '<ul class="atsx-checks">' + checkRows + '</ul>' : ''))
    : '<p class="atsx-emptyline">这次结果没有返回格式检查明细。</p>';
  const metrics = [hardCountLine('优化前', b), hardCountLine('优化后（全量版本）', a),
    impactLine('优化前', b), impactLine('优化后（全量版本）', a)].filter(Boolean).join('');
  const metricsBlock = metrics || '<p class="atsx-emptyline">这次结果没有返回关键词与量化指标。</p>';
  const vf = flaggedList(st);
  const hasVerification = Boolean(st.verification || (st.diagnosis && st.diagnosis.verification));
  const flagRows = vf.map((f) => {
    const hit = (st.changes || []).find((c) => String(c.serverId) === String(f && f.changeId));
    return '<li><b>' + esc((hit && (hit.title || hit.label)) || ('改动 #' + (f && f.changeId))) + '</b>'
      + '<span>' + esc((f && f.detail) || '引擎没有提供详情') + '</span></li>';
  }).join('');
  const flagBlock = vf.length
    ? '<ul class="atsx-flags">' + flagRows + '</ul>'
    : (hasVerification
      ? '<p class="atsx-emptyline">引擎没有标记需要复核的改动。</p>'
      : '<p class="atsx-emptyline">这份版本没有附带引擎校验信息。</p>');
  const eng = st.engine || (st.diagnosis && st.diagnosis.engine) || null;
  const engLine = eng && eng.name
    ? '<p class="atsx-engine">诊断引擎：' + esc(eng.name) + (eng.version ? ' v' + esc(eng.version) : '') + '</p>'
    : '';
  if (!sum && !dims.length && !metrics && !fmtLine && !checkRows && !vf.length) {
    return '<div class="atsx-panel"><div class="atsx-empty">这次结果没有附带完整诊断快照；可以返回诊断台查看当前简历的完整诊断报告。</div></div>';
  }
  return '<div class="atsx-panel">' + sum
    + '<div class="atsx-repgrid">'
    + '<section class="atsx-repcard"><h3>六维评分变化</h3>' + dimBlock + '</section>'
    + '<section class="atsx-repcard"><h3>关键词与量化</h3>' + metricsBlock + '</section>'
    + '<section class="atsx-repcard"><h3>格式检查</h3>' + fmtBlock + '</section>'
    + '<section class="atsx-repcard"><h3>引擎校验</h3>' + flagBlock + '</section>'
    + '</div>' + engLine + '</div>';
}

function nameOf(x) {
  return x && typeof x === 'object' ? String(x.name || '') : String(x || '');
}

function kwSideHTML(label, side) {
  const kw = side && side.keywords;
  if (!kw) return '';
  const hard = kw.hard || {};
  const matched = Array.isArray(hard.matched) ? hard.matched : [];
  const missing = Array.isArray(hard.missing) ? hard.missing : [];
  const stat = [];
  const mc = hard.matchedCount != null ? hard.matchedCount : matched.length;
  const missc = hard.missingCount != null ? hard.missingCount : missing.length;
  if (hard.total != null) stat.push('命中 ' + mc + '/' + hard.total);
  else if (mc) stat.push('命中 ' + mc);
  if (missc) stat.push('缺口 ' + missc);
  if (typeof kw.coverage === 'number') stat.push('覆盖率 ' + Math.round(kw.coverage * 100) + '%');
  const groups = [];
  if (matched.length) {
    groups.push('<div class="atsx-kwgroup"><b>已命中</b><div class="atsx-kwchips">'
      + matched.map((x) => '<span class="atsx-kwchip ok">' + esc(nameOf(x)) + '</span>').join('')
      + '</div></div>');
  }
  if (missing.length) {
    groups.push('<div class="atsx-kwgroup"><b>待补齐</b><div class="atsx-kwchips">'
      + missing.map((x) => '<span class="atsx-kwchip miss">' + esc(nameOf(x)) + '</span>').join('')
      + '</div></div>');
  }
  const soft = kw.soft || {};
  const sm = Array.isArray(soft.matched) ? soft.matched : [];
  const smi = Array.isArray(soft.missing) ? soft.missing : [];
  if (sm.length || smi.length) {
    groups.push('<div class="atsx-kwgroup"><b>软技能</b><div class="atsx-kwchips">'
      + sm.map((x) => '<span class="atsx-kwchip ok">' + esc(nameOf(x)) + '</span>').join('')
      + smi.map((x) => '<span class="atsx-kwchip miss">' + esc(nameOf(x)) + '</span>').join('')
      + '</div></div>');
  }
  if (!stat.length && !groups.length) return '';
  return '<section class="atsx-repcard atsx-kwside"><h3>' + esc(label) + '</h3>'
    + (stat.length ? '<p class="atsx-kwstat">' + esc(stat.join(' · ')) + '</p>' : '')
    + groups.join('') + '</section>';
}

function changeKeywordUsage(st) {
  const map = new Map();
  (st.changes || []).forEach((c) => {
    (c.jdKeywords || []).forEach((raw) => {
      const k = String(raw || '').trim();
      if (!k) return;
      const rec = map.get(k) || { name: k, accepted: 0, skipped: 0, flagged: 0, total: 0 };
      rec.total++;
      if (st.acc[c.id]) rec.accepted++; else rec.skipped++;
      if (c.flagDetail) rec.flagged++;
      map.set(k, rec);
    });
  });
  return Array.from(map.values());
}

export function keywordsTabHTML(st) {
  const b = diagSide(st.diagnosis && st.diagnosis.before);
  const a = diagSide(st.diagnosis && st.diagnosis.after);
  const cards = [kwSideHTML('优化前', b), kwSideHTML('优化后（全量版本）', a)].filter(Boolean).join('');
  const usage = changeKeywordUsage(st);
  const usageHTML = usage.map((k) => {
    const cls = k.accepted === k.total ? 'ok' : k.accepted === 0 ? 'miss' : 'part';
    const text = '已采纳 ' + k.accepted + '/' + k.total + ' 处' + (k.flagged ? ' · 含需复核 ' + k.flagged : '');
    return '<span class="atsx-kwchip ' + cls + '">' + esc(k.name) + '<em>' + esc(text) + '</em></span>';
  }).join('');
  const sum = st.comparison && st.comparison.summary
    ? '<p class="atsx-kwsum">' + esc(st.comparison.summary) + '</p>'
    : '';
  if (!cards && !usageHTML && !sum) {
    return '<div class="atsx-panel"><div class="atsx-empty">这次结果没有返回关键词覆盖明细；可以返回诊断台查看当前简历的完整关键词诊断。</div></div>';
  }
  return '<div class="atsx-panel">' + sum
    + (cards ? '<div class="atsx-repgrid atsx-kwgrid">' + cards + '</div>' : '')
    + (usageHTML
      ? '<section class="atsx-repcard"><h3>本次改动对齐的关键词 <small>按改动条目的 jd_keywords 统计</small></h3>'
        + '<div class="atsx-kwchips">' + usageHTML + '</div></section>'
      : '')
    + '</div>';
}

export function historyTabHTML() {
  const hs = getAtsHistoryState();
  const items = Array.isArray(hs.items) ? hs.items : [];
  if (!items.length) {
    const msg = hs.error || (hs.loading || !hs.loaded
      ? '正在加载历史版本…'
      : '还没有保存过优化版本。保存一次优化后，历史版本会出现在这里。');
    return '<div class="atsx-panel"><div class="atsx-empty">' + esc(msg) + '</div></div>';
  }
  const rows = items.map((item) => {
    const scoreBadge = item.original_score != null && item.optimized_score != null
      ? '<span class="ah-score">' + item.original_score + ' → <b>' + item.optimized_score + '</b></span>'
      : '';
    const date = item.updated_at || item.created_at;
    const dt = date ? new Date(date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : '';
    const jobInfo = Number(item.job_id) > 0
      ? '<button type="button" class="ah-info jinfo-btn" data-job-info="' + esc(String(item.job_id)) + '">岗位信息</button>'
      : '';
    return '<div class="ah-row">'
      + '<button type="button" class="ah-item" data-ats-hist="' + esc(item.id) + '">'
      + '<div class="ah-main"><b>' + esc(item.target_position || '未命名岗位') + '</b>'
      + '<span>' + esc(item.target_company || '自定义 JD') + (dt ? ' · ' + esc(dt) : '') + '</span></div>'
      + scoreBadge + '<span class="ah-go">查看对照</span></button>'
      + jobInfo + '</div>';
  }).join('');
  const more = hs.hasMore
    ? '<div class="ah-more"><button type="button" class="btn-ghost" data-ats-hist-more'
      + (hs.loading ? ' disabled' : '') + '>'
      + (hs.loading ? '正在加载…' : '加载更多') + '</button></div>'
    : '';
  return '<div class="atsx-panel"><div class="atsx-histhead"><b>服务端优化历史</b>'
    + '<span>已显示 ' + items.length + ' 条' + (hs.hasMore ? ' · 还有更多' : '') + '</span></div>'
    + '<div class="ah-rows atsx-histrows">' + rows + '</div>' + more + '</div>';
}
