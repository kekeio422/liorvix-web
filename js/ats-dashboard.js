/* 独立诊断工作台（`#v-diag` 视图编排）与 ATS 历史列表渲染（≤400 行）。 */
import { state, hooks, findJob, countryLabel, isGuestSession } from './state.js';
import { $, esc, toast } from './ui.js';
import { t, fmtDate } from './i18n-mod.js';
import { isJobOffline, similarJobBtnHTML } from './queue.js';
import { openSimilarJobs } from './detail.js';
import {
  getDiagnose, getDiagnoseError, getTarget, getFocusKeywords, hasFocus,
  toggleFocus, refreshDiagnose, setTarget, isDiagnosing, isDiagnoseLocaleStale,
  invalidateDeletedResume, syncTargetWithResumes,
} from './ats-diagnose-state.js';
import {
  confirmedResumes, getSelectedAtsResumeId, renderAtsWorkspace, openAtsPanel, closeAtsPanel,
  isAtsHistoryOpen, firstPickableJob, ensureAtsOptions, optionsSettled,
  getAtsHistoryState, refreshAtsHistory,
} from './ats-workspace.js';
import { renderAtsReport } from './ats-report.js';
import { startAtsOptimize, openHistoryOpt, getSavedOptForTarget, openSavedOptForTarget } from './ats.js';
import { restoreTargetFromHistory, targetFromHistoryRecord } from './ats-history-target.js';
import { paintAtsEmpty, setAtsEmptyMode, handleAtsEmptyClick } from './ats-empty.js';
import { buildDiagJobCandidates, bindDiagSelectEventsWithKey } from './ats-diag-candidates.js';
import {
  pickPromptHTML, loadingHTML, errorHTML, ctxHTML, savedOptBannerHTML, cardHTML,
} from './ats-diag-panels.js';

export { buildDiagJobCandidates };

const DASH = { tab: 'skills', jobKey: '' };
let busy = false;

export function bindDiagSelectEvents() {
  bindDiagSelectEventsWithKey((k) => { DASH.jobKey = k; });
}

export function isAtsDetailOpen() { return state.view === 'diag'; }
export function getAtsDetailJobKey() { return DASH.jobKey; }

export function handleResumeDeleted(deletedId) {
  const allRemaining = ((window.LXR && window.LXR.resumeItems) || []).filter((it) => it && it.realId);
  if (!allRemaining.length) DASH.jobKey = '';
  invalidateDeletedResume(deletedId, allRemaining.length);
  renderAtsView();
}

export function closeAtsDetail() {
  DASH.jobKey = '';
  closeAtsPanel();
  if (typeof hooks.renderQueue === 'function') hooks.renderQueue('ats');
}

export function openAtsDetail(opts) {
  if (opts && opts.jobKey != null) DASH.jobKey = String(opts.jobKey || '');
  if (state.view !== 'diag' && typeof hooks.go === 'function') hooks.go('diag');
  else renderAtsView();
  if (opts && opts.openPanel && confirmedResumes().length) openAtsPanel(opts.openPanel);
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
}

export function openAtsDetailForJob(k) {
  const j = findJob(k);
  if (!j) {
    openAtsDetail({ jobKey: '' });
    return false;
  }
  const rid = getSelectedAtsResumeId();
  const numK = /^\d+$/.test(String(k || '').trim()) ? Number(k) : 0;
  setTarget({
    resumeId: rid || '',
    jobId: Number(j.id) || numK || 0,
    targetPosition: j.pendingHydrate ? '' : (j.title || ''),
    targetCompany: j.pendingHydrate ? '' : (j.c || ''),
    targetRegion: countryLabel(j.cc) || ((j.city && j.city !== '—') ? j.city : ''),
    jdContent: '',
  });
  openAtsDetail({ jobKey: k });
  return true;
}

export function openAtsForJobTarget(opts) {
  const o = opts || {};
  const j = o.job || null;
  const rid = String(o.resumeId || getSelectedAtsResumeId() || '').trim();
  const jobId = Number(j && j.id) || 0;
  const targetCompany = String((j && (j.company || j.c)) || '').trim();
  const targetPosition = String((j && j.title) || '').trim();
  const targetRegion = String((j && (j.city || j.region)) || '').trim();
  const k = String(o.jobKey || (targetCompany && targetPosition ? (targetCompany + '|' + targetPosition) : '')).trim();
  if (k && j && jobId > 0 && !state.matchCards[k]) {
    state.matchCards[k] = {
      id: String(jobId),
      c: targetCompany,
      i: (targetCompany || targetPosition || 'A').charAt(0).toUpperCase(),
      title: targetPosition,
      city: targetRegion,
      level: '',
      ind: '',
      payText: '',
      logo: j.logo || j.logo_url || '',
      logoFallback: j.logoFallback || j.logo_fallback_url || '',
    };
    if (window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(k, String(jobId));
  }
  setTarget({
    resumeId: rid,
    jobId,
    targetPosition,
    targetCompany,
    targetRegion: targetRegion === '—' ? '' : targetRegion,
    jdContent: '',
  });
  openAtsDetail({ jobKey: k });
  return true;
}

export function openAtsDetailFromRunner(opt) {
  if (opt && opt.k) DASH.jobKey = String(opt.k);
  const cur = getTarget();
  const rid = getSelectedAtsResumeId() || (opt && opt.resumeId ? String(opt.resumeId) : '');
  const j = opt && opt.j;
  if (!cur && j && (j.title || j.c)) {
    setTarget({
      resumeId: rid || '',
      jobId: Number(j.id) || 0,
      targetPosition: j.title || '',
      targetCompany: j.c || '',
      targetRegion: (j.city && j.city !== '—') ? j.city : '',
      jdContent: '',
    });
  }
  if (state.view !== 'diag' && typeof hooks.go === 'function') hooks.go('diag');
  else renderAtsView();
}

export function renderAtsServerHistory() {
  const box = $('#atsServerHist');
  if (!box) return;
  if (isGuestSession()) { box.hidden = true; box.innerHTML = ''; return; }
  const hist = getAtsHistoryState();
  if (!hist.loaded && !hist.loading) refreshAtsHistory();
  const items = Array.isArray(hist.items) ? hist.items : [];
  if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
  const rows = items.slice(0, 10).map((item) => {
    const dt = item.created_at ? fmtDate(item.created_at, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    const title = [item.target_company, item.target_position].filter(Boolean).join(' · ') || t('ats.dash.histRecordFallback');
    const sc = item.original_score != null && item.optimized_score != null
      ? t('ats.dash.histScoreRange', { before: item.original_score, after: item.optimized_score })
      : (item.match_score != null ? t('ats.dash.histMatchPct', { score: item.match_score }) : t('ats.dash.histSaved'));
    const histKey = (item.target_company && item.target_position) ? (item.target_company + '|' + item.target_position) : '';
    const isOff = isJobOffline(histKey, item.job_id, item);
    const diagOrSimBtn = isOff
      ? similarJobBtnHTML({
        jobId: item.job_id,
        title: item.target_position,
        company: item.target_company,
        cls: 'ms-rep-btn is-sim',
      })
      : '<button type="button" class="ms-rep-btn" data-ats-hist-diag="' + esc(String(item.id)) + '">' + esc(t('ats.dash.enterDiag')) + '</button>';
    return '<div class="ms-rep-row' + (isOff ? ' is-off' : '') + '"><div class="ms-rep-main">'
      + '<b>' + esc(title) + (isOff ? '<em class="ms-rep-off">' + esc(t('ats.dash.offlineBadge')) + '</em>' : '') + '</b>'
      + '<span>' + esc(sc) + (dt ? ' · ' + esc(dt) : '') + '</span></div>'
      + '<div class="ms-rep-acts">'
      + (Number(item.job_id) > 0 ? '<button type="button" class="ms-rep-btn jinfo-btn" data-job-info="' + esc(String(item.job_id)) + '">' + esc(t('ats.common.jobInfo')) + '</button>' : '')
      + diagOrSimBtn
      + '<button type="button" class="ms-rep-btn primary" data-ats-hist-open="' + esc(String(item.id)) + '">' + esc(t('ats.dash.viewCompare')) + '</button>'
      + '</div></div>';
  }).join('');
  box.innerHTML = '<div class="ms-rep-head">' + esc(t('ats.dash.histHead')) + '</div>' + rows;
  box.hidden = false;
}

function paintAssistant(html) {
  const A = $('#atsDashA');
  if (!A) return;
  A.innerHTML = html || '';
  A.hidden = !html;
}

function syncDiagHistBtn(show) {
  const btn = $('#diagHistBtn');
  if (btn) btn.hidden = !show;
}

function paintBringLabel() {
  const btn = document.querySelector('#atsDashL [data-atsd-bring]');
  if (!btn) return;
  const picked = getFocusKeywords().length;
  btn.textContent = picked ? t('ats.dash.bringPicked', { count: picked }) : t('ats.dash.bringEmpty');
}

function ensureDefaultTarget() {
  const rid = getSelectedAtsResumeId();
  if (!rid) return;
  ensureAtsOptions();
  const target = getTarget();
  const resumes = confirmedResumes();
  if (target && target.resumeId && resumes.some((it) => String(it.realId) === String(target.resumeId))) return;
  if (target) {
    setTarget({ resumeId: rid });
    return;
  }
  const candidates = buildDiagJobCandidates();
  const waitFirst = candidates.find((c) => c.sourceKeys.indexOf('ats_queue') > -1);
  if (waitFirst) {
    DASH.jobKey = waitFirst.k || '';
    setTarget({
      resumeId: rid,
      jobId: waitFirst.jobId,
      targetPosition: waitFirst.title,
      targetCompany: waitFirst.company,
      targetRegion: waitFirst.region,
      jdContent: '',
    });
    return;
  }
  const auto = firstPickableJob();
  if (auto) {
    setTarget(Object.assign({ resumeId: rid }, auto));
    return;
  }
  if (!optionsSettled()) return;
  if (candidates.length) {
    const first = candidates[0];
    DASH.jobKey = first.k || '';
    setTarget({
      resumeId: rid,
      jobId: first.jobId,
      targetPosition: first.title,
      targetCompany: first.company,
      targetRegion: first.region,
      jdContent: '',
    });
    return;
  }
  restoreTargetFromHistory({ resumes, selectedResumeId: rid });
}

export function renderAtsView() {
  if (busy) return;
  busy = true;
  try {
    if (state.view === 'ats') {
      renderAtsServerHistory();
      return;
    }
    if (state.view !== 'diag') return;
    const L = $('#atsDashL'), R = $('#atsDashR');
    if (!L || !R) return;
    const dash = $('#atsDash');
    const confirmed = confirmedResumes();
    const cachedItems = (state.resData && Array.isArray(state.resData.items)) ? state.resData.items : [];
    const hasCachedConfirmed = cachedItems.some((it) => it && it.realId && it.confirmed);
    const resumesLoading = !isGuestSession() && window.LXR && window.LXR.resumesReady === false && !confirmed.length;
    if (resumesLoading && hasCachedConfirmed) {
      setAtsEmptyMode(false);
      syncDiagHistBtn(false);
      if (dash) dash.classList.add('is-single');
      L.innerHTML = '<div class="atsd-card atsd-state">'
        + '<h2>' + esc(t('ats.dash.syncingTitle')) + '</h2>'
        + '<p>' + esc(t('ats.dash.syncingDesc')) + '</p>'
        + '<div class="atsd-skel" aria-hidden="true"><i></i><i></i><i></i></div>'
        + '</div>';
      R.innerHTML = '';
      paintAssistant('');
      renderAtsWorkspace();
      return;
    }
    const empty = !confirmed.length;
    syncTargetWithResumes(confirmed);
    setAtsEmptyMode(empty);
    syncDiagHistBtn(!empty);
    if (empty) {
      if (dash) dash.classList.remove('is-single');
      paintAtsEmpty(L);
      R.innerHTML = '';
      renderAtsWorkspace();
      return;
    }
    ensureDefaultTarget();
    const target = getTarget();
    if (target && (!getDiagnose() || isDiagnoseLocaleStale()) && !getDiagnoseError() && !isDiagnosing()) refreshDiagnose();
    const data = getDiagnose();
    const err = getDiagnoseError();
    const waitingOpts = !target && !optionsSettled();
    const singleCol = !target || Boolean(err) || !data;
    if (dash) dash.classList.toggle('is-single', singleCol);
    if (waitingOpts) {
      L.innerHTML = loadingHTML(null);
      R.innerHTML = '';
      paintAssistant('');
    } else if (!target) {
      L.innerHTML = pickPromptHTML();
      R.innerHTML = '';
      paintAssistant('');
    } else if (err) {
      L.innerHTML = errorHTML(err);
      R.innerHTML = '';
      paintAssistant('');
    } else if (!data) {
      L.innerHTML = loadingHTML(target);
      R.innerHTML = '';
      paintAssistant('');
    } else {
      const savedOpt = getSavedOptForTarget(target);
      L.innerHTML = ctxHTML(data) + savedOptBannerHTML(savedOpt, data) + cardHTML(data, savedOpt, DASH.tab);
      R.innerHTML = renderAtsReport(data, savedOpt);
      paintAssistant('');
    }
    renderAtsWorkspace();
  } finally {
    busy = false;
  }
}

export function handleAtsDashClick(e) {
  if (e.target.closest('[data-ats-back-list]')) {
    closeAtsDetail();
    if (typeof hooks.go === 'function') hooks.go('ats');
    return true;
  }
  const histDiagBtn = e.target.closest('[data-ats-hist-diag]');
  if (histDiagBtn) {
    const id = String(histDiagBtn.dataset.atsHistDiag || '');
    const rec = (getAtsHistoryState().items || []).find((it) => String(it && it.id) === id);
    if (rec) {
      const histKey = (rec.target_company && rec.target_position) ? (rec.target_company + '|' + rec.target_position) : '';
      if (isJobOffline(histKey, rec.job_id, rec)) {
        openSimilarJobs({ jobId: rec.job_id, title: rec.target_position, company: rec.target_company });
        return true;
      }
      const target = targetFromHistoryRecord(rec, confirmedResumes(), getSelectedAtsResumeId());
      if (target) setTarget(target);
      openAtsDetail({ jobKey: histKey });
    }
    return true;
  }
  const histBtn = e.target.closest('[data-ats-hist-open]');
  if (histBtn) {
    const id = String(histBtn.dataset.atsHistOpen || '');
    const rec = (getAtsHistoryState().items || []).find((it) => String(it && it.id) === id);
    if (rec) {
      const target = targetFromHistoryRecord(rec, confirmedResumes(), getSelectedAtsResumeId());
      if (target) setTarget(target);
      openHistoryOpt(rec);
    }
    return true;
  }
  if (handleAtsEmptyClick(e)) return true;
  const tab = e.target.closest('[data-atsd-tab]');
  if (tab) {
    DASH.tab = tab.dataset.atsdTab || 'skills';
    renderAtsView();
    return true;
  }
  const kw = e.target.closest('[data-atsd-kw]');
  if (kw) {
    const name = kw.dataset.atsdKw || '';
    toggleFocus(name, { silent: true });
    const on = hasFocus(name);
    kw.classList.toggle('on', on);
    kw.setAttribute('aria-pressed', on ? 'true' : 'false');
    paintBringLabel();
    return true;
  }
  if (e.target.closest('[data-atsd-hist]')) {
    if (isAtsHistoryOpen()) closeAtsPanel();
    else openAtsPanel('history');
    return true;
  }
  if (e.target.closest('[data-atsd-open-saved]')) {
    const target = getTarget();
    if (!openSavedOptForTarget(target)) toast(t('ats.dash.savedNotFound'));
    return true;
  }
  if (e.target.closest('[data-atsd-retry]')) {
    refreshDiagnose();
    return true;
  }
  if (e.target.closest('[data-atsd-bring]')) {
    if (!getFocusKeywords().length) {
      toast(t('ats.dash.pickKwFirst'));
      return true;
    }
    startAtsOptimize();
    return true;
  }
  const run = e.target.closest('[data-atsd-go]');
  if (run) {
    if (!run.disabled) startAtsOptimize();
    return true;
  }
  return false;
}
