/* ATS 右栏报告：评分环 + 四维横条 + 当前状态、关键词覆盖卡、助理动作卡。
   全部只读诊断响应（docs/ats-diagnose-contract.md §1），前端不算分、不四舍五入。 */
import { esc } from './ui.js';
import { t, getLocale } from './i18n-mod.js';
import { getAtsVersion } from './ats.js';

const RING_R = 52;
const RING_LEN = 2 * Math.PI * RING_R;

const GRADE_CLASS = { pass: 'g-pass', risk: 'g-risk', fail: 'g-fail' };

const GRADE_ICON = {
  pass: '<path d="m4.4 12.4 4.6 4.6L19.6 6.8"/>',
  risk: '<path d="M12 4.4 3.4 19.6h17.2L12 4.4Z"/><path d="M12 10v4.2M12 17.4h.01"/>',
  fail: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.6v5M12 15.8h.01"/>',
};

const DIM_ORDER = ['ats', 'keywords', 'experience', 'evidence', 'region', 'profile_fit'];

const ACT_ICON = {
  pdf: '<path d="M14 3.2H7.4A2.2 2.2 0 0 0 5.2 5.4v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14 3.2v5.4h4.6"/>',
  docx: '<path d="M20.4 4.6 17 19.4h-3.4L11.9 9.8l-1.7 9.6H6.8L3.6 4.6h3l1.9 10.2 1.7-10.2h3.3l1.7 10.2 1.9-10.2Z"/>',
  md: '<path d="M4 6.6v10.8M4 12l3-3.4L10 12M14 17.4V8.2l2.6 3.2 2.6-3.2v9.2M14 17.4h5.2"/>',
  hist: '<path d="M4.2 11.4A7.8 7.8 0 1 1 6.5 17"/><path d="M4.2 5.6v5.8h5.8"/><path d="M12 8v4.2l3 1.8"/>',
};

function gradeClassOf(grade) {
  return GRADE_CLASS[grade] || 'g-risk';
}

function levelClass(v) {
  const n = Number(v) || 0;
  if (n >= 80) return 'lv-pass';
  if (n >= 60) return 'lv-risk';
  return 'lv-fail';
}

function dimLabel(dim) {
  const key = dim && dim.key;
  switch (key) {
    case 'ats': return t('ats.dim.ats');
    case 'keywords': return t('ats.dim.keywords');
    case 'experience': return t('ats.dim.experience');
    case 'evidence': return t('ats.dim.evidence');
    case 'region': return t('ats.dim.region');
    case 'profile_fit': return t('ats.dim.profile_fit');
    default: return getLocale() === 'en'
      ? ((dim && (dim.labelEn || dim.label)) || '')
      : ((dim && (dim.label || dim.labelEn)) || '');
  }
}

function barRow(dim, optScore) {
  const applied = !dim || dim.applied !== false;
  const v = Math.max(0, Math.min(100, Number(dim && dim.score) || 0));
  const note = dim && dim.note ? ' title="' + esc(dim.note) + '"' : '';
  const lbl = dimLabel(dim);
  if (!applied) {
    return '<div class="atsd-bar muted"' + note + '>'
      + '<span class="lbl">' + esc(lbl) + '</span>'
      + '<span class="val">' + esc(t('ats.score.notEvaluated')) + '</span>'
      + '<span class="tk"><i class="lv-off" style="width:0%"></i></span>'
      + '</div>';
  }
  const hasOpt = optScore != null && Number.isFinite(Number(optScore));
  const ov = hasOpt ? Math.max(0, Math.min(100, Number(optScore))) : v;
  const changed = hasOpt && ov !== v;
  const valHTML = changed
    ? '<span class="val has-opt"><s>' + v + '%</s><b class="' + (ov > v ? 'up' : 'down') + '">' + ov + '%</b></span>'
    : '<span class="val">' + v + '%</span>';
  return '<div class="atsd-bar"' + note + '>'
    + '<span class="lbl">' + esc(lbl) + '</span>'
    + valHTML
    + '<span class="tk"><i class="' + levelClass(ov) + '" style="width:' + ov + '%"></i></span>'
    + '</div>';
}

function optScoreStripHTML(overall, savedOpt) {
  if (!savedOpt || savedOpt.afterScore == null) return '';
  const after = Number(savedOpt.afterScore);
  if (!Number.isFinite(after)) return '';
  const base = savedOpt.beforeScore != null && Number.isFinite(Number(savedOpt.beforeScore))
    ? Number(savedOpt.beforeScore)
    : overall;
  const diff = after - base;
  const diffTxt = diff > 0 ? t('ats.score.ptsDelta', { delta: '+' + diff })
    : diff < 0 ? t('ats.score.ptsDelta', { delta: String(diff) })
      : t('ats.score.flat');
  const diffCls = diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat';
  return '<div class="atsd-opt-score">'
    + '<div class="atsd-opt-score-l"><span>' + esc(t('ats.report.savedOptScore')) + '</span>'
    + '<small>' + esc(t('ats.report.sameScaleOrig', { score: base })) + '</small></div>'
    + '<div class="atsd-opt-score-r"><b>' + after + '</b><i>/ 100</i>'
    + '<em class="' + diffCls + '">' + esc(diffTxt) + '</em></div>'
    + '</div>';
}

function scoreCardHTML(score, dimensions, savedOpt) {
  const s = score || {};
  const overall = Math.max(0, Math.min(100, Number(s.overall) || 0));
  const cls = gradeClassOf(s.grade);
  const offset = RING_LEN * (1 - overall / 100);
  const byKey = {};
  (dimensions || []).forEach((d) => { if (d && d.key) byKey[d.key] = d; });
  const optBreakdown = savedOpt && savedOpt.comparison && savedOpt.comparison.optimized
    ? savedOpt.comparison.optimized.score_breakdown || null
    : null;
  const bars = DIM_ORDER.map((k) => {
    if (!byKey[k]) return '';
    const optVal = optBreakdown && optBreakdown[k] != null ? Number(optBreakdown[k]) : null;
    return barRow(byKey[k], optVal);
  }).join('');
  const icon = GRADE_ICON[s.grade] || GRADE_ICON.risk;
  const optStrip = optScoreStripHTML(overall, savedOpt);
  return '<section class="atsd-card atsd-scorecard">'
    + '<div class="atsd-card-h"><h2>' + esc(t('ats.report.scoreCardTitle')) + '</h2><span>' + esc(t('ats.report.scoreCardSub')) + '</span></div>'
    + optStrip
    + '<div class="atsd-score">'
    + '<div class="atsd-ring ' + cls + '">'
    + '<svg viewBox="0 0 128 128" aria-hidden="true" focusable="false">'
    + '<circle class="bg" cx="64" cy="64" r="' + RING_R + '"/>'
    + '<circle class="fg" cx="64" cy="64" r="' + RING_R + '" stroke-dasharray="' + RING_LEN.toFixed(1)
    + '" stroke-dashoffset="' + offset.toFixed(1) + '"/>'
    + '</svg>'
    + '<div class="atsd-ring-v"><b>' + overall + '</b><span>/ 100</span>'
    + '<em>' + esc(savedOpt && savedOpt.afterScore != null ? t('ats.report.origResume') : (s.label || '')) + '</em></div>'
    + '</div>'
    + '<div class="atsd-bars">' + bars
    + '<div class="atsd-passline">' + esc(t('ats.report.passLinePrefix'))
    + (savedOpt && savedOpt.afterScore != null
      ? esc(t('ats.report.origResume')) + ' <b>' + overall + '</b> → ' + esc(t('ats.report.optVersion')) + ' <b>' + savedOpt.afterScore + '</b>'
      : esc(t('ats.report.currentLabel')) + ' <b>' + overall + '</b>')
    + '</div>'
    + '</div>'
    + '</div>'
    + '<div class="atsd-verdict ' + cls + '">'
    + '<i class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + icon + '</svg></i>'
    + '<div><b>' + esc(t('ats.report.currentStatus')) + '</b><p>' + esc(s.verdict || t('ats.report.noVerdict')) + '</p></div>'
    + '</div>'
    + '</section>';
}

function tagHTML(name, kind) {
  const mark = kind === 'ok' ? '<i>✓</i>' : '';
  return '<span class="atsd-tag ' + kind + '">' + mark + esc(name) + '</span>';
}

function keywordsCardHTML(keywords) {
  const k = keywords || {};
  const hard = k.hard || {};
  const soft = k.soft || {};
  const matched = Array.isArray(hard.matched) ? hard.matched : [];
  const missing = Array.isArray(hard.missing) ? hard.missing : [];
  const softRows = [...(Array.isArray(soft.matched) ? soft.matched.map((x) => ({ x, ok: true })) : []),
    ...(Array.isArray(soft.missing) ? soft.missing.map((x) => ({ x, ok: false })) : [])];
  const softHTML = softRows.length
    ? softRows.map(({ x, ok }) => tagHTML(x && (x.name || x), ok ? 'ok' : 'soft')).join('')
    : '<span class="atsd-tagmuted">' + esc(t('ats.report.noSoftSkills')) + '</span>';
  const matchedCount = hard.matchedCount != null ? hard.matchedCount : matched.length;
  const totalCount = hard.total != null ? hard.total : matched.length + missing.length;
  const missingCount = hard.missingCount != null ? hard.missingCount : missing.length;
  return '<section class="atsd-card atsd-kwcard">'
    + '<div class="atsd-card-h"><h2>' + esc(t('ats.report.kwCardTitle')) + '</h2><span>' + esc(t('ats.report.kwCardSub')) + '</span></div>'
    + '<div class="atsd-kws">'
    + '<div class="atsd-kwg"><div class="h">' + esc(t('ats.report.hardMatchedHead', { matched: matchedCount, total: totalCount })) + '</div>'
    + '<div class="atsd-tags">' + (matched.length
      ? matched.map((x) => tagHTML(x && (x.name || x), 'ok')).join('')
      : '<span class="atsd-tagmuted">' + esc(t('ats.report.noHardMatched')) + '</span>') + '</div></div>'
    + '<div class="atsd-kwg"><div class="h">' + esc(t('ats.report.hardMissingHead', { count: missingCount })) + '</div>'
    + '<div class="atsd-tags">' + (missing.length
      ? missing.map((x) => tagHTML(x && (x.name || x), 'miss')).join('')
      : '<span class="atsd-tagmuted">' + esc(t('ats.report.noHardGaps')) + '</span>') + '</div></div>'
    + '<div class="atsd-kwg"><div class="h">' + esc(t('ats.kw.softGroup')) + '</div><div class="atsd-tags">' + softHTML + '</div></div>'
    + '</div>'
    + '</section>';
}

function actRow(kind, icon, label, enabled, hint) {
  const go = enabled ? (hint || t('ats.assist.ready')) : t('ats.assist.optFirst');
  return '<button type="button" class="atsd-act" data-ats-export="' + kind + '"'
    + (enabled ? '' : ' disabled aria-disabled="true"') + '>'
    + '<i class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + icon + '</svg></i>'
    + '<span>' + esc(label) + '</span>'
    + '<em class="go">' + esc(go) + '</em></button>';
}

function histRow() {
  return '<button type="button" class="atsd-act" data-atsd-hist>'
    + '<i class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + ACT_ICON.hist + '</svg></i>'
    + '<span>' + esc(t('ats.assist.history')) + '</span><em class="go">' + esc(t('ats.assist.openHistory')) + '</em></button>';
}

function assistantCardHTML() {
  const st = getAtsVersion();
  const ready = Boolean(st && st.resumeData);
  return '<section class="atsd-card atsd-assist">'
    + '<div class="atsd-card-h"><h2>' + esc(t('ats.assist.title')) + '</h2><span>' + esc(t('ats.assist.sub')) + '</span></div>'
    + '<div class="atsd-acts">'
    + actRow('pdf', ACT_ICON.pdf, t('ats.assist.exportPdf'), ready)
    + actRow('docx', ACT_ICON.docx, t('ats.assist.exportDocx'), ready)
    + actRow('md', ACT_ICON.md, t('ats.assist.exportMd'), ready)
    + histRow()
    + '</div>'
    + (ready ? '' : '<p class="atsd-assist-note">' + esc(t('ats.assist.note')) + '</p>')
    + '</section>';
}

/* 评分 + 关键词覆盖留在右栏；助理卡由 ats-dashboard 放到左栏 CTA 下方，
   避免右栏越拉越长、左栏 CTA 下面空出一大块。 */
export function renderAtsReport(data, savedOpt) {
  const d = data || {};
  return scoreCardHTML(d.score, (d.score && d.score.dimensions) || [], savedOpt)
    + keywordsCardHTML(d.keywords);
}

export function renderAtsAssistant() {
  return assistantCardHTML();
}
