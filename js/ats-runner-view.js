/* ATS 专注对比工作台视图（纯拼装，不碰状态，≤400 行）：
   单屏专注模式（隐藏诊断台）、顶部合并导航与上下文、板块快速筛选与全局「✓ 全部替换 / ↺ 全部还原」、
   统一「✓ 采纳 / ✕ 跳过」双态模块头与单条控制、底部吸底保存与导出操作坞。 */
import { esc, jobMetaLine, tileLogoHTML } from './ui.js';
import { t } from './i18n-mod.js';
import { scoreComparisonHTML } from './ats-export.js';
import {
  scoreState, flaggedList, diagSide, numOrNull,
  tabOf, tabsHTML, reportTabHTML, keywordsTabHTML, historyTabHTML,
} from './ats-compare-tabs.js';
import {
  moduleStats, buildModules, moduleRowHTML, foldedStripHTML,
} from './ats-runner-modules.js';

const TREND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 16 5-5 4 3 7-8"/><path d="M16 6h5v5"/></svg>';
const DOWNLOAD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 11 12 15.5 16.5 11M5 20h14"/></svg>';
const BACK_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m13 5-7 7 7 7"/></svg>';
const REGEN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v6h6"/><path d="M20 20v-6h-6"/><path d="M5.6 15.4A7.5 7.5 0 0 0 19.4 17"/><path d="M18.4 8.6A7.5 7.5 0 0 0 4.6 7"/></svg>';

export function optAccepted(st) {
  let n = 0;
  ((st && st.changes) || []).forEach((c) => { if (st.acc[c.id]) n++; });
  return n;
}
function gradeClass(grade) { return grade === 'pass' ? 'ok' : grade === 'fail' ? 'bad' : grade === 'risk' ? 'warn' : 'neutral'; }
function scorePill(score, grade, label) {
  return score == null ? '' : '<span class="atsx-pill ' + gradeClass(grade) + '"><i aria-hidden="true"></i>'
    + esc(t('ats.runner.scorePts', { score })) + (label ? esc(t('ats.runner.scoreParen', { label })) : '') + '</span>';
}
function statusOf(st) {
  if (st && st.saving) return { text: t('ats.runner.statusSaving'), done: false };
  if (st && st.scoring) return { text: t('ats.runner.statusScoring'), done: false };
  if (st && st.saved && st.dirty) return { text: t('ats.runner.statusDirty'), done: false };
  if (st && st.isHistory) return { text: t('ats.runner.statusHistory'), done: true };
  return (st && st.saved) ? { text: t('ats.runner.statusSaved'), done: true } : { text: t('ats.runner.statusPending'), done: false };
}
function resumeNameOf(st) {
  const fromDiag = st && st.diagnosis && st.diagnosis.before && st.diagnosis.before.resume;
  if (fromDiag && (fromDiag.fileName || fromDiag.name)) return String(fromDiag.fileName || fromDiag.name);
  if (st && st.resumeName) return String(st.resumeName);
  const items = (typeof window !== 'undefined' && window.LXR && window.LXR.resumeItems) || [];
  const hit = st && st.resumeId ? items.find((it) => String(it.realId) === String(st.resumeId)) : null;
  return hit ? String(hit.name || hit.fileName || '') : '';
}
function targetLabel(st) {
  const j = (st && st.j) || {};
  const company = String(j.c || '').trim();
  const title = String(j.title || '').trim();
  return (!company && !title) ? '' : (company ? company + ' — ' : '') + (title || t('ats.common.untitledRole'));
}

function scoreChipHTML(sc) {
  if (sc.before == null && sc.after == null) return '';
  if (sc.before != null && sc.after != null) {
    const diff = sc.after - sc.before;
    const diffText = diff === 0 ? t('ats.score.flat') : t('ats.score.ptsDelta', { delta: (diff > 0 ? '+' : '') + diff });
    const source = sc.afterSource === 'comparison' ? t('ats.score.srcComparison') : t('ats.score.srcDiagnosis');
    return '<span class="cmpafter atsx-scorechip ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + '" title="' + esc(source) + '">'
      + TREND_ICON + esc(diff > 0 ? t('ats.runner.scoreUpPrefix') : t('ats.runner.scoreChangePrefix'))
      + '<b>' + sc.before + '</b> → <b>' + sc.after + '</b>'
      + '<em>(' + esc(diffText) + ')</em></span>';
  }
  return '<span class="cmpafter atsx-scorechip">' + TREND_ICON + esc(t('ats.runner.scorePrefix')) + '<b>'
    + (sc.after != null ? sc.after : sc.before) + '</b></span>';
}

function compareHeadHTML(st, scopeHTML) {
  const sc = scoreState(st);
  const resume = resumeNameOf(st);
  const target = targetLabel(st);
  const status = statusOf(st);
  const tab = tabOf(st);
  const isSavedCompare = Boolean(st.saved && !st.dirty && tab === 'compare' && (st.changes || []).length);
  const canExport = Boolean(st.resumeData);
  const ctxParts = [target, resume].filter(Boolean);
  const subHTML = ctxParts.length
    ? '<p class="atsx-sub" title="' + esc(ctxParts.join(' · ')) + '">' + esc(ctxParts.join(' · ')) + '</p>'
    : '';
  return '<header class="atsx-head">'
    + '<div class="atsx-headmain">'
    + '<div class="atsx-crumbrow">'
    + '<button class="atsx-back" type="button" data-back="ats">' + BACK_ICON + esc(t('ats.nav.backDiag')) + '</button>'
    + '<button class="atsx-back atsx-back-list" type="button" data-ats-back-queue>' + esc(t('ats.nav.backList')) + '</button>'
    + '<span class="pil ' + (status.done ? 'done' : 'run') + '"><i></i>' + esc(status.text) + '</span>'
    + '</div>'
    + '<h2>' + esc(t('ats.runner.compareHeading')) + '</h2>'
    + subHTML
    + '</div>'
    + '<div class="atsx-actions">'
    + scoreChipHTML(sc)
    + (st && st.j && Number(st.j.id) > 0
      ? '<button class="btn-ghost atsx-jobinfo jinfo-btn" type="button" data-job-info="' + esc(String(st.j.id)) + '">' + esc(t('ats.common.jobInfo')) + '</button>'
      : '')
    + '<button class="btn-ghost atsx-regen" type="button" data-atsd-go title="' + esc(t('ats.runner.regenTip')) + '">'
    + REGEN_ICON + esc(t('ats.runner.regenBtn')) + '</button>'
    + (canExport && !isSavedCompare
      ? '<button class="btn-ghost atsx-exp" type="button" data-ats-export="pdf">' + DOWNLOAD_ICON + 'PDF</button>'
        + '<button class="btn-lime atsx-exp" type="button" data-ats-export="docx">' + DOWNLOAD_ICON + esc(t('ats.export.docxShort')) + '</button>'
      : '')
    + '</div></header>'
    + '<div class="atsx-navrow">' + tabsHTML(st) + (scopeHTML || '') + '</div>';
}

function paperHeadHTML(st, side) {
  const sc = scoreState(st);
  const isLeft = side === 'before';
  const score = isLeft ? sc.before : sc.after;
  const grade = isLeft ? sc.beforeGrade : sc.afterGrade;
  const label = isLeft ? sc.beforeLabel : sc.afterLabel;
  const diff = sc.before != null && sc.after != null ? sc.after - sc.before : null;
  const note = !isLeft && score != null && sc.afterSource === 'diagnosis' ? t('ats.runner.fullRef') : label;
  return '<div class="ph atsx-ph ' + side + '">'
    + '<span class="atsx-phaside"><i aria-hidden="true"></i>'
    + esc(isLeft ? t('ats.runner.paneBefore') : t('ats.runner.paneAfter')) + '</span>'
    + '<span class="atsx-phmeta">' + scorePill(score, grade, note)
    + (!isLeft && diff != null && diff > 0 ? '<span class="atsx-delta">' + esc(t('ats.runner.deltaUp', { diff })) + '</span>' : '')
    + '</span></div>';
}

function scopeSegHTML(st, modules) {
  const changed = modules.filter((m) => m.changes.length);
  const scope = st.scope === 'full' ? 'full' : 'changes';
  return '<div class="atsx-scopeseg" role="group" aria-label="' + esc(t('ats.runner.scopeAria')) + '">'
    + '<button type="button" class="atsx-scopebtn' + (scope === 'changes' ? ' on' : '') + '" data-atsx-scope="changes" aria-pressed="'
    + (scope === 'changes' ? 'true' : 'false') + '">' + esc(t('ats.runner.scopeChanges', { count: changed.length })) + '</button>'
    + '<button type="button" class="atsx-scopebtn' + (scope === 'full' ? ' on' : '') + '" data-atsx-scope="full" aria-pressed="'
    + (scope === 'full' ? 'true' : 'false') + '">' + esc(t('ats.runner.scopeFull', { count: modules.length })) + '</button>'
    + '</div>';
}

function sectionPillsHTML(st, modules, n, acc) {
  const changed = modules.filter((m) => m.changes.length);
  const scope = st.scope === 'full' ? 'full' : 'changes';
  const secFilter = st.secFilter || 'all';
  const pills = ['<button type="button" class="atsx-secpill' + (secFilter === 'all' && scope === 'changes' ? ' on' : '')
    + '" data-atsx-sec="all">' + esc(t('ats.runner.allChangesPill')) + ' <b>' + n + '</b></button>'];
  changed.forEach((m) => {
    const ms = moduleStats(m.changes, st.acc);
    const dot = ms.allAccepted ? 'ok' : ms.allSkipped ? 'skip' : 'part';
    pills.push('<button type="button" class="atsx-secpill' + (secFilter === m.key ? ' on' : '')
      + '" data-atsx-sec="' + esc(m.key) + '"><i class="' + dot + '" aria-hidden="true"></i>'
      + esc(m.short) + ' <b>' + ms.accepted + '/' + ms.total + '</b></button>');
  });
  const allAccepted = n > 0 && acc === n;
  const allSkipped = acc === 0;
  const bulk = '<div class="atsx-modseg atsx-bulkseg" role="group" aria-label="' + esc(t('ats.runner.bulkAria')) + '">'
    + '<button type="button" class="atsx-modseg-btn accept' + (allAccepted ? ' on' : '') + '" data-atsx-bulk="accept"'
    + ' title="' + esc(t('ats.runner.replaceAllGlobalTip', { count: n })) + '" aria-pressed="' + (allAccepted ? 'true' : 'false') + '">'
    + esc(t('ats.runner.replaceAllGlobal', { count: n })) + '</button>'
    + '<button type="button" class="atsx-modseg-btn skip' + (allSkipped ? ' on' : '') + '" data-atsx-bulk="skip"'
    + ' title="' + esc(t('ats.runner.revertAllGlobalTip')) + '" aria-pressed="' + (allSkipped ? 'true' : 'false') + '">'
    + esc(t('ats.runner.revertAllGlobal')) + '</button></div>';
  return '<div class="atsx-secbar"><div class="atsx-secpills" role="group" aria-label="' + esc(t('ats.runner.secFilterAria')) + '">' + pills.join('') + '</div>' + bulk + '</div>';
}

function actionDockHTML(st, acc, n) {
  const keywords = new Set();
  let quantCount = 0;
  (st.changes || []).forEach((c) => {
    if (!st.acc[c.id]) return;
    (c.jdKeywords || []).forEach((k) => keywords.add(String(k)));
    if (/\d/.test(String(c.after || '')) && !/\d/.test(String(c.before || ''))) quantCount++;
  });
  const beforeDiag = diagSide(st.diagnosis && st.diagnosis.before);
  const fmtScore = beforeDiag && beforeDiag.format ? numOrNull(beforeDiag.format.score) : null;
  const sc = scoreState(st);
  const statLine = '<div class="cmpstat">'
    + t('ats.dock.summary', { total: '<b>' + n + '</b>', accepted: '<b>' + acc + '</b>' })
    + (keywords.size ? t('ats.dock.kwPlus', { count: '<b>+' + keywords.size + '</b>' }) : '')
    + (quantCount ? t('ats.dock.quantPlus', { count: '<b>+' + quantCount + '</b>' }) : '')
    + (fmtScore != null ? t('ats.dock.fmtPct', { score: '<b>' + fmtScore + '%</b>' }) : '')
    + '</div>';
  const savedClean = Boolean(st.saved && !st.dirty);
  let statusHint = '<span class="atsx-dock-note">' + esc(acc === 0 ? t('ats.dock.hintZeroAccepted') : t('ats.dock.hintDefault')) + '</span>';
  if (st.saving) {
    statusHint = '<span class="atsx-dock-note is-busy"><span class="atsx-spin" aria-hidden="true"></span>' + esc(t('ats.dock.hintSaving')) + '</span>';
  } else if (st.saveError) {
    statusHint = '<span class="atsx-dock-note is-err">' + esc(t('ats.dock.hintError', { msg: st.saveError })) + '</span>';
  } else if (st.scoring) {
    statusHint = '<span class="atsx-dock-note is-busy"><span class="atsx-spin" aria-hidden="true"></span>' + esc(t('ats.dock.hintScoring')) + '</span>';
  } else if (st.saved && st.dirty) {
    statusHint = '<span class="atsx-dock-note is-dirty">' + esc(t('ats.dock.hintDirty')) + '</span>';
  } else if (savedClean) {
    const scoreTxt = sc.before != null && sc.after != null
      ? t('ats.dock.latestScoreRange', { before: sc.before, after: sc.after })
      : (sc.after != null ? t('ats.dock.currentScore', { score: sc.after }) : t('ats.dock.archived'));
    statusHint = '<span class="atsx-dock-note is-ok">' + esc(t('ats.dock.hintSaved', { detail: scoreTxt })) + '</span>';
  }
  const openResumeBtn = st.optimizationId
    ? '<button class="btn-ghost atsx-dock-resume" type="button" data-ats-open-resume-opt="' + esc(String(st.optimizationId)) + '">'
      + esc(t('ats.dock.goResumeBtn')) + '</button>'
    : '';
  let primaryBtns = '';
  if (st.saving) {
    primaryBtns = '<button class="btn-lime is-busy" type="button" data-cvsave disabled>'
      + '<span class="atsx-spin" aria-hidden="true"></span>' + esc(t('ats.runner.statusSaving')) + '</button>';
  } else if (savedClean) {
    primaryBtns = openResumeBtn
      + '<button class="btn-ghost atsx-saved-btn" type="button" data-cvsave disabled>' + esc(t('ats.dock.savedBtn')) + '</button>';
  } else if (st.saved && st.dirty) {
    primaryBtns = '<button class="btn-ghost" type="button" data-back="ats">' + esc(t('ats.nav.backDiag')) + '</button>'
      + '<button class="btn-lime" type="button" data-cvsave>' + esc(t('ats.dock.saveUpdateBtn')) + '</button>';
  } else {
    primaryBtns = '<button class="btn-ghost" type="button" data-cvdiscard>' + esc(t('ats.dock.discardBtn')) + '</button>'
      + '<button class="btn-lime" type="button" data-cvsave>' + esc(t('ats.dock.saveAcceptBtn')) + '</button>';
  }
  return '<div class="atsx-dock' + (savedClean ? ' is-saved' : '') + (st.saving ? ' is-saving' : '') + '"><div class="atsx-dock-l">' + statLine + statusHint + '</div>'
    + '<div class="atsx-dock-r">'
    + '<button class="btn-ghost atsx-dock-exp" type="button" data-ats-export="md">MD</button>'
    + '<button class="btn-ghost atsx-dock-exp" type="button" data-ats-export="copy">' + esc(t('ats.export.copyShort')) + '</button>'
    + primaryBtns + '</div></div>';
}

function verifyBanner(st) {
  const vf = flaggedList(st);
  if (!vf.length) return '';
  const ids = {};
  vf.forEach((f) => { if (f && f.changeId != null) ids[String(f.changeId)] = 1; });
  const n = Object.keys(ids).length || vf.length;
  const v = st.verification || (st.diagnosis && st.diagnosis.verification) || {};
  return '<div class="cmpverify">'
    + t('ats.runner.verifyBanner', { count: '<b>' + n + '</b>', version: esc(v.engineVersion || '—') })
    + '</div>';
}

export function cmpHTML(st) {
  const changes = st.changes || [];
  const tab = tabOf(st);
  if (!changes.length) {
    const emptyBody = tab === 'report' ? reportTabHTML(st)
      : tab === 'keywords' ? keywordsTabHTML(st)
        : tab === 'history' ? historyTabHTML()
          : '<div class="cmpacts"><div class="cmpnote">' + esc(t('ats.runner.noChanges')) + '</div>'
            + '<div class="cmpbtns"><button class="btn-ghost" data-back="ats">' + esc(t('ats.nav.backDiag')) + '</button></div></div>';
    return '<div class="atsx">' + compareHeadHTML(st, '') + emptyBody + '</div>';
  }
  const n = changes.length;
  const acc = optAccepted(st);
  const modules = buildModules(st);
  const scope = st.scope === 'full' ? 'full' : 'changes';
  const secFilter = st.secFilter || 'all';
  const unchanged = modules.filter((m) => !m.changes.length);
  const visible = scope === 'full'
    ? modules
    : modules.filter((m) => m.changes.length && (secFilter === 'all' || m.key === secFilter));
  const savedClean = Boolean(st.saved && !st.dirty);
  const scoreCard = scoreComparisonHTML(
    st.comparison, st.scoring, st.optimizationId, st.engine, savedClean,
    { mockJobKey: st.k || '', justSaved: Boolean(st.justSaved), acceptedCount: acc, totalChanges: n });
  const compareBody = (savedClean ? scoreCard : '')
    + verifyBanner(st)
    + '<div class="cmp atsx-cmp">'
    + sectionPillsHTML(st, modules, n, acc)
    + '<div class="atsx-phrow">' + paperHeadHTML(st, 'before') + paperHeadHTML(st, 'after') + '</div>'
    + visible.map((mod) => moduleRowHTML(mod, st)).join('')
    + (scope === 'changes' && secFilter === 'all' ? foldedStripHTML(unchanged) : '')
    + '</div>'
    + (!savedClean ? scoreCard : '')
    + actionDockHTML(st, acc, n);
  const body = tab === 'report' ? reportTabHTML(st)
    : tab === 'keywords' ? keywordsTabHTML(st)
      : tab === 'history' ? historyTabHTML()
        : compareBody;
  const scopeHTML = tab === 'compare' ? scopeSegHTML(st, modules) : '';
  return '<div class="atsx">' + compareHeadHTML(st, scopeHTML) + body + '</div>';
}

export function buildRunnerHead(j, statusLabel, isDoneState, type) {
  const isMock = type === 'mock';
  const backTarget = isMock ? 'mock' : 'ats';
  const backLabel = isMock ? t('ats.nav.backList') : t('ats.nav.backDiag');
  return '<div class="rhead">'
    + '<button class="back" data-back="' + backTarget + '">' + BACK_ICON + esc(backLabel) + '</button>'
    + '<span class="pil ' + (isDoneState ? 'done' : 'run') + '"><i></i>' + esc(statusLabel) + '</span></div>'
    + '<div class="rtop">' + tileLogoHTML(j) + '<div>'
    + '<h2>' + esc(j.title || t('ats.common.targetRole')) + '</h2>'
    + '<p>' + jobMetaLine(j) + (j.payText ? ' · ' + esc(j.payText) : '') + '</p></div></div>';
}
