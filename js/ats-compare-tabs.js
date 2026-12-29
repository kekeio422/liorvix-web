/* ATS 左右对比页的辅助标签视图（完整诊断报告 / 关键词覆盖雷达 / 历史版本）与评分状态读取。
   全部只读服务端返回的真实字段，不前端算分、不编造通过率。 */
import { esc } from './ui.js';
import { t, getLocale, fmtDate } from './i18n-mod.js';
import { getAtsHistoryState } from './ats-workspace.js';

export const COMPARE_TABS = [
  { k: 'compare', get label() { return t('ats.tab.compare'); } },
  { k: 'report', get label() { return t('ats.tab.report'); } },
  { k: 'keywords', get label() { return t('ats.tab.keywords'); } },
  { k: 'history', get label() { return t('ats.tab.history'); } },
];

const TAB_ICONS = {
  compare: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
  report: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 14v4M12 10v8M17 6v12"/></svg>',
  keywords: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v4M21 12h-4"/></svg>',
  history: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>',
};

const DIM_ORDER = ['ats', 'keywords', 'experience', 'evidence', 'region', 'profile_fit'];

function dimLabel(key, rawDim) {
  switch (key) {
    case 'ats': return t('ats.dim.ats');
    case 'keywords': return t('ats.dim.keywords');
    case 'experience': return t('ats.dim.experience');
    case 'evidence': return t('ats.dim.evidence');
    case 'region': return t('ats.dim.region');
    case 'profile_fit': return t('ats.dim.profile_fit');
    default:
      if (rawDim) {
        return getLocale() === 'en'
          ? (rawDim.labelEn || rawDim.label || key)
          : (rawDim.label || rawDim.labelEn || key);
      }
      return key || '';
  }
}

function checkLabel(status) {
  switch (status) {
    case 'pass': return t('ats.check.pass');
    case 'fail': return t('ats.check.fail');
    case 'warn': return t('ats.check.warn');
    default: return '';
  }
}

export function numOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function scoreState(st) {
  const d = (st && st.diagnosis) || {};
  const db = diagSide(d.before) || {};
  const da = diagSide(d.default_after) || diagSide(d.after) || {};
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
  const list = COMPARE_TABS.map((tab) => tab.k);
  return list.indexOf(st && st.tab) > -1 ? st.tab : 'compare';
}

export function tabsHTML(st) {
  const active = tabOf(st);
  return '<div class="atsx-tabs" role="tablist" aria-label="' + esc(t('ats.tabs.ariaLabel')) + '">'
    + COMPARE_TABS.map((tab) => (
      '<button class="atsx-tab' + (active === tab.k ? ' on' : '') + '" type="button" role="tab"'
      + ' data-atsx-tab="' + tab.k + '" aria-selected="' + (active === tab.k ? 'true' : 'false') + '">'
      + (TAB_ICONS[tab.k] || '') + '<span>' + esc(tab.label) + '</span></button>'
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
      map[key] = { key, label: label || dimLabel(key), before: null, after: null };
      order.push(key);
    }
    if (before != null && map[key].before == null) map[key].before = before;
    if (after != null && map[key].after == null) map[key].after = after;
  }
  (b ? b.dimensions : []).forEach((d) => { if (d) add(d.key, dimLabel(d.key, d), numOrNull(d.score), null); });
  (a ? a.dimensions : []).forEach((d) => { if (d) add(d.key, dimLabel(d.key, d), null, numOrNull(d.score)); });
  const cb = st && st.comparison && st.comparison.original && st.comparison.original.score_breakdown;
  const ca = st && st.comparison && st.comparison.optimized && st.comparison.optimized.score_breakdown;
  DIM_ORDER.forEach((k) => {
    if (cb && cb[k] != null) add(k, dimLabel(k), numOrNull(cb[k]), null);
    if (ca && ca[k] != null) add(k, dimLabel(k), null, numOrNull(ca[k]));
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
    if (matched != null && total != null) parts.push(t('ats.report.hardHitOf', { matched, total }));
    else if (matched != null) parts.push(t('ats.report.hardHit', { matched }));
    if (missing != null) parts.push(t('ats.report.gap', { count: missing }));
  }
    if (typeof kw.coverage === 'number') {
      const pct = kw.coverage <= 1 ? Math.round(kw.coverage * 100) : Math.round(kw.coverage);
      parts.push(t('ats.report.coverage', { pct }));
    }
  if (!parts.length) return '';
  return '<div class="atsx-metric"><span>' + esc(label) + '</span><b>' + esc(parts.join(' · ')) + '</b></div>';
}

function impactLine(label, side) {
  const imp = side && side.impact;
  if (!imp) return '';
  const parts = [];
  if (numOrNull(imp.score) != null) parts.push(t('ats.report.impactScore', { score: numOrNull(imp.score) }));
  if (imp.bulletCount != null) parts.push(t('ats.report.bulletCount', { count: imp.bulletCount }));
  if (imp.quantifiedCount != null) parts.push(t('ats.report.quantifiedCount', { count: imp.quantifiedCount }));
  if (imp.strongOpenerCount != null) parts.push(t('ats.report.strongOpenerCount', { count: imp.strongOpenerCount }));
  if (!parts.length) return '';
  return '<div class="atsx-metric"><span>' + esc(label) + '</span><b>' + esc(parts.join(' · ')) + '</b></div>';
}

export function reportTabHTML(st) {
  const b = diagSide(st.diagnosis && st.diagnosis.before);
  const a = diagSide(st.diagnosis && st.diagnosis.after);
  const sc = scoreState(st);
  const dims = dimsOf(st);
  const diff = sc.before != null && sc.after != null ? sc.after - sc.before : null;
  const srcNote = sc.afterSource === 'comparison' ? t('ats.score.srcComparison') : t('ats.score.srcDiagnosis');
  const sum = (sc.before != null || sc.after != null)
    ? '<div class="atsx-repsum"><span>' + esc(t('ats.score.beforeLabel')) + ' <b>' + (sc.before != null ? sc.before : '—') + '</b></span>'
      + '<i aria-hidden="true">→</i><span>' + esc(t('ats.score.afterLabel')) + ' <b>' + (sc.after != null ? sc.after : '—') + '</b></span>'
      + (diff != null ? '<em>' + esc(t('ats.score.ptsDelta', { delta: (diff > 0 ? '+' : '') + diff })) + '</em>' : '')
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
    : '<p class="atsx-emptyline">' + esc(t('ats.report.noDims')) + '</p>';
  const fmtB = b && b.format ? numOrNull(b.format.score) : null;
  const fmtA = a && a.format ? numOrNull(a.format.score) : null;
  const checks = b && b.format && Array.isArray(b.format.checks) ? b.format.checks : [];
  const checkRows = checks.map((c) => {
    const status = c && c.status ? c.status : 'warn';
    const mark = status === 'pass' ? '✓' : status === 'fail' ? '✕' : '!';
    return '<li class="' + esc(status) + '"><i aria-hidden="true">' + mark + '</i>'
      + '<span>' + esc((c && (c.label || c.key)) || t('ats.report.formatCheckFallback')) + '</span>'
      + '<em>' + esc((c && c.detail) || checkLabel(status)) + '</em></li>';
  }).join('');
  const fmtLine = (fmtB != null || fmtA != null)
    ? '<div class="atsx-metric"><span>' + esc(t('ats.report.formatScore')) + '</span><b>'
      + (fmtB != null ? fmtB : '—') + ' → ' + (fmtA != null ? fmtA : '—') + '</b></div>'
    : '';
  const fmtBlock = fmtLine || checkRows
    ? (fmtLine + (checkRows ? '<ul class="atsx-checks">' + checkRows + '</ul>' : ''))
    : '<p class="atsx-emptyline">' + esc(t('ats.report.noFormat')) + '</p>';
  const metrics = [
    hardCountLine(t('ats.score.beforeLabel'), b),
    hardCountLine(t('ats.report.afterFullLabel'), a),
    impactLine(t('ats.score.beforeLabel'), b),
    impactLine(t('ats.report.afterFullLabel'), a),
  ].filter(Boolean).join('');
  const metricsBlock = metrics || '<p class="atsx-emptyline">' + esc(t('ats.report.noMetrics')) + '</p>';
  const vf = flaggedList(st);
  const hasVerification = Boolean(st.verification || (st.diagnosis && st.diagnosis.verification));
  const flagRows = vf.map((f) => {
    const hit = (st.changes || []).find((c) => String(c.serverId) === String(f && f.changeId));
    return '<li><b>' + esc((hit && (hit.title || hit.label)) || t('ats.report.changeNum', { id: f && f.changeId })) + '</b>'
      + '<span>' + esc((f && f.detail) || t('ats.report.noFlagDetail')) + '</span></li>';
  }).join('');
  const flagBlock = vf.length
    ? '<ul class="atsx-flags">' + flagRows + '</ul>'
    : (hasVerification
      ? '<p class="atsx-emptyline">' + esc(t('ats.report.noFlags')) + '</p>'
      : '<p class="atsx-emptyline">' + esc(t('ats.report.noVerification')) + '</p>');
  const eng = st.engine || (st.diagnosis && st.diagnosis.engine) || null;
  const engLine = eng && eng.name
    ? '<p class="atsx-engine">' + esc(t('ats.report.engineLine', { name: eng.name + (eng.version ? ' v' + eng.version : '') })) + '</p>'
    : '';
  if (!sum && !dims.length && !metrics && !fmtLine && !checkRows && !vf.length) {
    return '<div class="atsx-panel"><div class="atsx-empty">' + esc(t('ats.report.emptySnapshot')) + '</div></div>';
  }
  return '<div class="atsx-panel">' + sum
    + '<div class="atsx-repgrid">'
    + '<section class="atsx-repcard"><h3>' + esc(t('ats.report.cardDims')) + '</h3>' + dimBlock + '</section>'
    + '<section class="atsx-repcard"><h3>' + esc(t('ats.report.cardMetrics')) + '</h3>' + metricsBlock + '</section>'
    + '<section class="atsx-repcard"><h3>' + esc(t('ats.report.cardFormat')) + '</h3>' + fmtBlock + '</section>'
    + '<section class="atsx-repcard"><h3>' + esc(t('ats.report.cardVerify')) + '</h3>' + flagBlock + '</section>'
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
  if (hard.total != null) stat.push(t('ats.kw.hitOf', { matched: mc, total: hard.total }));
  else if (mc) stat.push(t('ats.kw.hit', { matched: mc }));
  if (missc) stat.push(t('ats.report.gap', { count: missc }));
  if (typeof kw.coverage === 'number') {
    const pct = kw.coverage <= 1 ? Math.round(kw.coverage * 100) : Math.round(kw.coverage);
    stat.push(t('ats.report.coverage', { pct }));
  }
  const groups = [];
  if (matched.length) {
    groups.push('<div class="atsx-kwgroup"><b>' + esc(t('ats.kw.matchedGroup')) + '</b><div class="atsx-kwchips">'
      + matched.map((x) => '<span class="atsx-kwchip ok">' + esc(nameOf(x)) + '</span>').join('')
      + '</div></div>');
  }
  if (missing.length) {
    groups.push('<div class="atsx-kwgroup"><b>' + esc(t('ats.kw.missingGroup')) + '</b><div class="atsx-kwchips">'
      + missing.map((x) => '<span class="atsx-kwchip miss">' + esc(nameOf(x)) + '</span>').join('')
      + '</div></div>');
  }
  const soft = kw.soft || {};
  const sm = Array.isArray(soft.matched) ? soft.matched : [];
  const smi = Array.isArray(soft.missing) ? soft.missing : [];
  if (sm.length || smi.length) {
    groups.push('<div class="atsx-kwgroup"><b>' + esc(t('ats.kw.softGroup')) + '</b><div class="atsx-kwchips">'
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
  const cards = [kwSideHTML(t('ats.score.beforeLabel'), b), kwSideHTML(t('ats.report.afterFullLabel'), a)].filter(Boolean).join('');
  const usage = changeKeywordUsage(st);
  const usageHTML = usage.map((k) => {
    const cls = k.accepted === k.total ? 'ok' : k.accepted === 0 ? 'miss' : 'part';
    const text = t('ats.kw.acceptedCount', { accepted: k.accepted, total: k.total })
      + (k.flagged ? t('ats.kw.flaggedSuffix', { count: k.flagged }) : '');
    return '<span class="atsx-kwchip ' + cls + '">' + esc(k.name) + '<em>' + esc(text) + '</em></span>';
  }).join('');
  const sum = st.comparison && st.comparison.summary
    ? '<p class="atsx-kwsum">' + esc(st.comparison.summary) + '</p>'
    : '';
  if (!cards && !usageHTML && !sum) {
    return '<div class="atsx-panel"><div class="atsx-empty">' + esc(t('ats.kw.emptyTab')) + '</div></div>';
  }
  return '<div class="atsx-panel">' + sum
    + (cards ? '<div class="atsx-repgrid atsx-kwgrid">' + cards + '</div>' : '')
    + (usageHTML
      ? '<section class="atsx-repcard"><h3>' + esc(t('ats.kw.alignedTitle')) + ' <small>' + esc(t('ats.kw.alignedSub')) + '</small></h3>'
        + '<div class="atsx-kwchips">' + usageHTML + '</div></section>'
      : '')
    + '</div>';
}

export function historyTabHTML() {
  const hs = getAtsHistoryState();
  const items = Array.isArray(hs.items) ? hs.items : [];
  if (!items.length) {
    const msg = hs.error || (hs.loading || !hs.loaded
      ? t('ats.hist.loadingVersions')
      : t('ats.hist.emptyVersions'));
    return '<div class="atsx-panel"><div class="atsx-empty">' + esc(msg) + '</div></div>';
  }
  const rows = items.map((item) => {
    const scoreBadge = item.original_score != null && item.optimized_score != null
      ? '<span class="ah-score">' + item.original_score + ' → <b>' + item.optimized_score + '</b></span>'
      : '';
    const date = item.updated_at || item.created_at;
    const dt = date ? fmtDate(date) : '';
    const jobInfo = Number(item.job_id) > 0
      ? '<button type="button" class="ah-info jinfo-btn" data-job-info="' + esc(String(item.job_id)) + '">' + esc(t('ats.common.jobInfo')) + '</button>'
      : '';
    return '<div class="ah-row">'
      + '<button type="button" class="ah-item" data-ats-hist="' + esc(item.id) + '">'
      + '<div class="ah-main"><b>' + esc(item.target_position || t('ats.common.untitledRole')) + '</b>'
      + '<span>' + esc(item.target_company || t('ats.common.customJd')) + (dt ? ' · ' + esc(dt) : '') + '</span></div>'
      + scoreBadge + '<span class="ah-go">' + esc(t('ats.hist.viewDiff')) + '</span></button>'
      + jobInfo + '</div>';
  }).join('');
  const more = hs.hasMore
    ? '<div class="ah-more"><button type="button" class="btn-ghost" data-ats-hist-more'
      + (hs.loading ? ' disabled' : '') + '>'
      + esc(hs.loading ? t('ats.hist.loading') : t('ats.hist.loadMore')) + '</button></div>'
    : '';
  return '<div class="atsx-panel"><div class="atsx-histhead"><b>' + esc(t('ats.hist.serverTitle')) + '</b>'
    + '<span>' + esc(t('ats.hist.shownCount', { count: items.length }) + (hs.hasMore ? t('ats.hist.hasMoreSuffix') : '')) + '</span></div>'
    + '<div class="ah-rows atsx-histrows">' + rows + '</div>' + more + '</div>';
}
