/* 独立诊断工作台（`#v-diag` 左栏）纯视图拼装（≤400 行）：
   空态选岗提示、加载/错误态、上下文条（含搜全站/粘贴外部 JD 入口）、已保存横幅与三页签诊断卡。 */
import { esc } from './ui.js';
import { t } from './i18n-mod.js';
import { selectHTML } from './select.js';
import { similarJobBtnHTML } from './queue.js';
import { getTarget, getFocusKeywords, hasFocus } from './ats-diagnose-state.js';
import { confirmedResumes, getSelectedAtsResumeId } from './ats-workspace.js';
import { ICON, buildDiagJobCandidates, diagJobSelectHTML } from './ats-diag-candidates.js';
import { exportMenuHTML } from './ats-export.js';

function issueKindLabel(kind) {
  switch (kind) {
    case 'weak_opener': return t('ats.dash.kind.weak_opener');
    case 'no_metric': return t('ats.dash.kind.no_metric');
    case 'vague': return t('ats.dash.kind.vague');
    case 'too_long': return t('ats.dash.kind.too_long');
    case 'repeated_verb': return t('ats.dash.kind.repeated_verb');
    default: return kind || '';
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

function fmtSize(n) {
  const v = Number(n);
  if (!v || v < 0) return '';
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(v < 10240 ? 1 : 0) + ' KB';
  return (v / 1024 / 1024).toFixed(1) + ' MB';
}

export function pickPromptHTML() {
  const candidates = buildDiagJobCandidates();
  if (candidates.length) {
    return '<div class="atsd-card atsd-state">'
      + '<h2>' + esc(t('ats.dash.pickTitle')) + '</h2>'
      + '<p>' + esc(t('ats.dash.pickDesc')) + '</p>'
      + '<div class="atsd-state-pick">' + diagJobSelectHTML(null) + '</div>'
      + '</div>';
  }
  return '<div class="atsd-card atsd-state">'
    + '<h2>' + esc(t('ats.dash.emptyJobsTitle')) + '</h2>'
    + '<p>' + esc(t('ats.dash.emptyJobsDesc')) + '</p>'
    + '<div class="atsd-state-acts"><button type="button" class="btn-lime" data-go="jobs">' + esc(t('ats.dash.goJobsPick')) + '</button></div>'
    + '</div>';
}

export function loadingHTML(target) {
  const name = [target && target.targetCompany, target && target.targetPosition].filter(Boolean).join(' — ') || t('ats.common.targetRole');
  return '<div class="atsd-card atsd-state"><h2>' + esc(t('ats.dash.loadingTitle')) + '</h2>'
    + '<p>' + esc(t('ats.dash.loadingDesc', { name })) + '</p>'
    + '<div class="atsd-skel"><i></i><i></i><i></i></div></div>';
}

export function errorHTML(err) {
  const msg = (err && (err.i18nKey ? t(err.i18nKey) : (err.serverMessage || err.message))) || t('ats.diag.failed');
  const target = getTarget();
  const isOff = Boolean((err && (err.status === 404 || err.status === 410)) || /不存在|已下架|已下线/.test(String(msg)));
  const candidates = buildDiagJobCandidates();
  const pickerHTML = candidates.length
    ? '<div class="atsd-state-pick"><label class="atsd-state-lbl">' + esc(t('ats.dash.switchOtherJob')) + '</label>' + diagJobSelectHTML(target) + '</div>'
    : '';
  if (isOff) {
    const sim = similarJobBtnHTML({
      jobId: target && target.jobId,
      title: target && target.targetPosition,
      company: target && target.targetCompany,
      cls: 'btn-lime',
    });
    return '<div class="atsd-card atsd-state atsd-state-err"><h2>' + esc(t('ats.dash.offlineTitle')) + '</h2>'
      + '<p>' + esc(t('ats.dash.offlineDesc')) + '</p>'
      + pickerHTML
      + '<div class="atsd-state-acts">' + sim + '<button type="button" class="btn-ghost" data-go="jobs">' + esc(t('ats.dash.goJobs')) + '</button></div></div>';
  }
  const retry = '<button type="button" class="btn-ghost" data-atsd-retry>' + esc(t('ats.dash.retryDiag')) + '</button>';
  return '<div class="atsd-card atsd-state atsd-state-err"><h2>' + esc(t('ats.dash.errTitle')) + '</h2>'
    + '<p>' + esc(t('ats.dash.errDesc', { msg })) + '</p>'
    + pickerHTML
    + '<div class="atsd-state-acts">' + retry + '</div></div>';
}

export function ctxHTML(data) {
  const r = (data && data.resume) || {};
  const tg = (data && data.target) || {};
  const target = getTarget() || {};
  const meta = [fmtSize(r.sizeBytes), r.pages ? t('ats.dash.pages', { count: r.pages }) : ''].filter(Boolean).join(' · ');
  const jdLine = tg.jdChars ? t('ats.dash.jdMeta', { chars: tg.jdChars, keywords: tg.jdKeywordCount || 0 }) : '';
  const resumes = confirmedResumes();
  const curRid = getSelectedAtsResumeId();
  const resumeControl = resumes.length > 1
    ? selectHTML({
      id: 'diagResumeSelect',
      label: t('ats.dash.switchResumeLabel'),
      size: 'sm',
      className: 'atsd-res-sel',
      icon: ICON.doc,
      value: curRid,
      options: resumes.map((it) => ({ value: String(it.realId), text: it.name })),
    })
    : '<b class="atsd-res-name" title="' + esc(r.fileName || r.name || '') + '">' + esc(r.fileName || r.name || t('ats.dash.untitledResume')) + '</b>';

  const activeTarget = {
    jobId: Number(tg.jobId || target.jobId || 0),
    targetCompany: tg.company || target.targetCompany || '',
    targetPosition: tg.position || target.targetPosition || '',
  };

  return '<div class="atsd-ctx">'
    + '<div class="atsd-ctx-row atsd-ctx-res"><span class="k">' + esc(t('ats.dash.currentResume')) + '</span>'
    + '<div class="atsd-ctx-main">' + resumeControl + '</div>'
    + (meta ? '<span class="m atsd-meta-pill">' + esc(meta) + '</span>' : '')
    + '</div>'
    + '<div class="atsd-ctx-row atsd-ctx-job"><span class="k">' + esc(t('ats.common.targetRole')) + '</span>'
    + '<div class="atsd-ctx-main">' + diagJobSelectHTML(activeTarget) + '</div>'
    + '<span class="atsd-ctx-acts">'
    + (jdLine ? '<span class="m atsd-meta-pill">' + esc(jdLine) + '</span>' : '')
    + (activeTarget.jobId > 0 ? '<button type="button" class="atsd-swap jinfo-btn" data-job-info="' + esc(String(activeTarget.jobId)) + '">' + esc(t('ats.common.jobInfo')) + '</button>' : '')
    + '</span></div>'
    + '</div>';
}

function tabsHTML(data, activeTab) {
  const missing = (((data.keywords || {}).hard || {}).missing) || [];
  const issues = (data.impact && data.impact.issues) || [];
  const checks = (data.format && data.format.checks) || [];
  const fmtOk = checks.length > 0 && checks.every((c) => c && c.status === 'pass');
  const rows = [
    { k: 'skills', label: t('ats.dash.tabSkills'), badge: String(missing.length), icon: ICON.warn },
    { k: 'impact', label: t('ats.dash.tabImpact'), badge: String(issues.length), icon: ICON.bolt },
    { k: 'format', label: t('ats.dash.tabFormat'), badge: fmtOk ? t('ats.dash.fmtAllPass') : t('ats.dash.fmtHasIssues'), icon: ICON.doc },
  ];
  return '<div class="atsd-tabs" role="tablist">' + rows.map((r) => (
    '<button type="button" role="tab" class="atsd-tab' + (activeTab === r.k ? ' on' : '') + '"'
    + ' aria-selected="' + (activeTab === r.k ? 'true' : 'false') + '" data-atsd-tab="' + r.k + '">'
    + '<i class="ic">' + r.icon + '</i><span>' + esc(r.label) + '</span>'
    + '<em class="n">' + esc(r.badge) + '</em></button>'
  )).join('') + '</div>';
}

function skillsPanel(data) {
  const hard = (data.keywords || {}).hard || {};
  const missing = Array.isArray(hard.missing) ? hard.missing : [];
  const sug = Array.isArray(data.suggestions) ? data.suggestions.filter(Boolean) : [];
  const picked = getFocusKeywords().length;
  const chips = missing.length
    ? missing.map((x) => {
      const name = String((x && x.name) || '');
      const on = hasFocus(name);
      const imp = x && x.importance === 'must_have' ? ' must' : '';
      return '<button type="button" class="atsd-kw' + (on ? ' on' : '') + imp + '" data-atsd-kw="' + esc(name) + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(name) + '</button>';
    }).join('')
    : '<div class="atsd-note">' + esc(t('ats.dash.noSkillGaps')) + '</div>';
  return '<div class="atsd-panel">'
    + '<div class="atsd-hint">' + esc(t('ats.dash.missingKwTitle'))
    + '<span>' + esc(t('ats.dash.missingKwHint')) + '</span></div>'
    + '<div class="atsd-chips">' + chips + '</div>'
    + (sug.length
      ? '<div class="atsd-sug"><i class="ic">' + ICON.bulb + '</i>'
      + '<div class="atsd-sug-txt"><b>' + esc(t('ats.dash.aiAdvice')) + '</b>'
      + '<ul class="atsd-sug-list">' + sug.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>'
      + '</div>'
      + '<button type="button" class="atsd-sug-btn" data-atsd-bring>'
      + esc(picked ? t('ats.dash.bringPicked', { count: picked }) : t('ats.dash.bringEmpty')) + '</button></div>'
      : '')
    + '</div>';
}

function impactPanel(data) {
  const impact = data.impact || {};
  const issues = Array.isArray(impact.issues) ? impact.issues : [];
  if (!issues.length) {
    const bullets = Number(impact.bulletCount) || 0;
    return '<div class="atsd-panel"><div class="atsd-note">'
      + esc(bullets ? t('ats.dash.noImpactIssues', { count: bullets }) : t('ats.dash.noImpactBullets'))
      + '</div></div>';
  }
  return '<div class="atsd-panel">' + issues.map((it, i) => (
    '<div class="atsd-issue">'
    + '<div class="atsd-issue-h"><span class="n">' + (i + 1) + '</span>'
    + '<b>' + esc(it.entry || it.section || t('ats.dash.bulletFallback')) + '</b>'
    + '<em>' + esc(issueKindLabel(it.kind)) + '</em></div>'
    + '<div class="atsd-orig"><span class="k">' + esc(t('ats.dash.origLabel')) + '</span><p>' + esc(it.text || '') + '</p></div>'
    + '<div class="atsd-why"><span class="k">' + esc(t('ats.dash.engineFinding')) + '</span>' + esc(it.note || t('ats.dash.needsRewrite')) + '</div>'
    + '<div class="atsd-pend">' + esc(t('ats.dash.pendingRewrite')) + '</div>'
    + '</div>'
  )).join('') + '</div>';
}

function formatPanel(data) {
  const format = data.format || {};
  const checks = Array.isArray(format.checks) ? format.checks : [];
  const file = format.file || {};
  const rows = checks.length
    ? checks.map((c) => (
      '<div class="atsd-check ' + esc(c.status || 'warn') + '">'
      + '<span class="st" aria-hidden="true">' + (c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : '!') + '</span>'
      + '<b>' + esc(c.label || c.key || '') + '</b>'
      + '<span class="d">' + esc(c.detail || checkLabel(c.status)) + '</span>'
      + '</div>'
    )).join('')
    : '<div class="atsd-note">' + esc(t('ats.dash.noFormatChecks')) + '</div>';
  const fileLine = [file.name, fmtSize(file.sizeBytes), file.pages ? t('ats.dash.pages', { count: file.pages }) : '', file.type ? String(file.type).toUpperCase() : '']
    .filter(Boolean).join(' · ');
  return '<div class="atsd-panel">' + rows
    + (fileLine ? '<div class="atsd-fileline">' + esc(t('ats.dash.parsedFile', { info: fileLine })) + '</div>' : '')
    + '</div>';
}

export function savedOptBannerHTML(savedOpt, data) {
  if (!savedOpt) return '';
  const hasScores = savedOpt.beforeScore != null && savedOpt.afterScore != null;
  const diff = hasScores ? savedOpt.afterScore - savedOpt.beforeScore : null;
  const diffTxt = diff != null
    ? (diff > 0 ? t('ats.score.ptsDelta', { delta: '+' + diff })
      : diff < 0 ? t('ats.score.ptsDelta', { delta: String(diff) }) : t('ats.score.flat'))
    : '';
  const diffCls = diff != null ? (diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat') : '';
  const scoreMeta = hasScores
    ? '<span class="atsd-opt-sc">' + esc(t('ats.report.origResume')) + ' <b>' + savedOpt.beforeScore + '</b> → '
      + esc(t('ats.report.optVersion')) + ' <b>' + savedOpt.afterScore + '</b>'
      + '<em class="' + diffCls + '">' + esc(diffTxt) + '</em></span>'
    : (savedOpt.afterScore != null ? '<span class="atsd-opt-sc">' + esc(t('ats.dash.optScoreLabel')) + ' <b>' + savedOpt.afterScore + '</b> / 100</span>' : '');
  const tg = (data && data.target) || {};
  const curTarget = getTarget() || {};
  const targetLabel = [tg.company || curTarget.targetCompany, tg.position || curTarget.targetPosition].filter(Boolean).join(' — ');
  const exportBtn = exportMenuHTML({
    unlocked: true,
    placement: 'down',
    align: 'left',
    primary: false,
    scope: 'saved',
    menuTitle: targetLabel ? t('ats.export.menuTitleFor', { target: targetLabel }) : t('ats.export.menuTitle'),
  });
  const mockBtn = savedOpt.k
    ? '<button type="button" class="btn-ghost" data-ats-to-mock="' + esc(savedOpt.k) + '">' + esc(t('ats.dash.goMock')) + '</button>'
    : '';
  return '<div class="atsd-opt-banner" id="atsDashOptBanner">'
    + '<div class="atsd-opt-main">'
    + '<span class="atsd-opt-tag">' + esc(t('ats.dash.savedBannerTag')) + '</span>'
    + scoreMeta
    + '</div>'
    + '<div class="atsd-opt-acts">'
    + '<button type="button" class="btn-lime" data-atsd-open-saved>' + esc(t('ats.dash.openSavedDiff')) + '</button>'
    + exportBtn
    + mockBtn
    + '</div></div>';
}

function ctaHTML(data, savedOpt) {
  const missing = (((data.keywords || {}).hard || {}).missing) || [];
  const issues = (data.impact && data.impact.issues) || [];
  const parts = [];
  if (missing.length) parts.push(t('ats.dash.ctaPartMissing', { count: missing.length }));
  if (issues.length) parts.push(t('ats.dash.ctaPartIssues', { count: issues.length }));
  const note = savedOpt
    ? t('ats.dash.ctaNoteSaved')
    : (parts.length
      ? t('ats.dash.ctaNoteParts', { parts: parts.join(t('ats.common.listSep')) })
      : t('ats.dash.ctaNoteAligned'));
  const label = savedOpt ? t('ats.dash.ctaRegen') : t('ats.dash.ctaStart');
  return '<button type="button" class="atsd-cta" data-atsd-go><i class="ic">' + ICON.spark + '</i>' + esc(label) + '</button>'
    + '<p class="atsd-cta-note">' + esc(note) + '</p>';
}

function warningsHTML(data) {
  const list = Array.isArray(data.warnings) ? data.warnings.filter(Boolean) : [];
  if (!list.length) return '';
  return '<div class="atsd-warn">' + list.map((w) => '<span>' + esc(w) + '</span>').join('') + '</div>';
}

export function cardHTML(data, savedOpt, activeTab) {
  const panel = activeTab === 'impact' ? impactPanel(data)
    : activeTab === 'format' ? formatPanel(data) : skillsPanel(data);
  return '<div class="atsd-card atsd-diag">'
    + '<div class="atsd-card-h"><h2>' + esc(t('ats.dash.diagCardTitle')) + '</h2><span>' + esc(t('ats.dash.diagCardSub')) + '</span></div>'
    + tabsHTML(data, activeTab)
    + panel
    + warningsHTML(data)
    + ctaHTML(data, savedOpt)
    + '</div>';
}
