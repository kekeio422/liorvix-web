// ATS optimization orchestration: server rewrite → side-by-side review → save → score → export (≤400 lines).
import {
  state, hooks, countryLabel, realResumeId, confirmedResumeId, findJob, jobKey, applyCredits,
} from './state.js';
import { $, esc, toast, wireTileLogos } from './ui.js';
import { t } from './i18n-mod.js';
import { isDone, qItemOf, persist, renderQueue, addQueue } from './queue.js';
import {
  applyAcceptedResume, coerceResumeData, exportAtsResume, downloadBlob, mapRealOptimization,
  verificationFlags, atsGuideHTML,
} from './ats-export.js';
import {
  optStageHTML, resetOptProgress, applyOptEvent, finishOptProgress, stopOptProgress,
} from './ats-progress.js';
import { cmpHTML, buildRunnerHead } from './ats-runner-view.js';
import {
  getSelectedAtsResumeId, refreshAtsHistory, closeAtsPanel,
  upsertAtsHistoryItem, patchAtsHistoryScore,
} from './ats-workspace.js';
import { getAtsDetailJobKey, openAtsDetailForJob } from './ats-dashboard.js';
import { getTarget } from './ats-diagnose-state.js';
import {
  resumeNameOf, jobKeyForId, makeTargetJob, syncSavedQueueAndCache,
  formatScoreSummary, lookupSavedOpt, resolveSavedExportState, resolveOptimizePayload,
  applyModuleAcceptance, applyAllAcceptance, switchCompareTab, markAcceptanceDirty,
  buildPatchChangeItems, buildSavedHistoryRecord, buildHistoryOptState, saveToastOpts,
} from './ats-session.js';

export { jobKeyForId };

let atsOpt = null;
let lastVersion = null;

export function getAtsOpt() { return atsOpt; }
export function getAtsVersion() { return (atsOpt && atsOpt.resumeData) ? atsOpt : lastVersion; }
function rememberVersion() { if (atsOpt && atsOpt.saved && !atsOpt.dirty && atsOpt.resumeData && atsOpt.changes && atsOpt.changes.length) lastVersion = atsOpt; }
export function getSavedOptForTarget(target) { return lookupSavedOpt(target, lastVersion); }

export function openSavedOptForTarget(target) {
  const hit = getSavedOptForTarget(target);
  if (!hit) return false;
  if (hit.fromMemory && hit.st) {
    atsOpt = hit.st;
    if (state.view !== 'ats' && typeof hooks.go === 'function') hooks.go('ats');
    showRunner(cmpHTML(atsOpt));
    closeAtsPanel();
    return true;
  }
  if (hit.record) {
    openHistoryOpt(hit.record);
    return true;
  }
  return false;
}

export function startAtsOptimize() {
  if (atsOpt && atsOpt.abort) { toast(t('ats.toast.optInProgress')); return false; }
  const fallbackRid = getSelectedAtsResumeId() || confirmedResumeId() || realResumeId();
  const payload = resolveOptimizePayload(atsOpt, fallbackRid);
  if (!payload || !payload.resumeId) { toast(t('ats.toast.needResumeAndTarget')); return false; }
  return startCustomOpt(payload);
}

function setRunnerFocus(active) {
  const view = $('#v-ats');
  if (view) view.classList.toggle('is-runner', Boolean(active));
}

function showRunner(html, scroll) {
  const box = $('#atsRunner');
  if (!box) return;
  setRunnerFocus(true);
  box.innerHTML = html;
  box.hidden = false;
  box.classList.toggle('atsx-shell', html.indexOf('class="atsx"') > -1);
  wireTileLogos(box);
  if (scroll !== false) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {} }
}

function repaintRunner() {
  if (atsOpt) showRunner(cmpHTML(atsOpt), false);
}

function animateOptReal(payload) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  atsOpt.abort = ctrl;
  const opts = ctrl ? { signal: ctrl.signal } : {};
  opts.onEvent = (event) => { if (atsOpt) applyOptEvent(event); };
  window.LXR.optimizeResume(payload, opts).then((data) => {
    if (!atsOpt) { stopOptProgress(); return; }
    finishOptProgress();
    const mapped = mapRealOptimization(data);
    const flags = verificationFlags(data);
    const baseData = coerceResumeData(data.resume_data, data.optimized_content);
    atsOpt.abort = null;
    atsOpt.realData = data;
    atsOpt.baseResumeData = baseData;
    atsOpt.originalData = coerceResumeData(data.original_data, null);
    atsOpt.resumeData = baseData;
    atsOpt.optimizationId = data.optimization_id;
    atsOpt.sections = mapped.sections;
    atsOpt.changes = mapped.changes;
    atsOpt.verification = data.verification || null;
    atsOpt.engine = data.engine || null;
    atsOpt.diagnosis = data.diagnosis || null;
    if (data.original_score != null) atsOpt.originalScore = data.original_score;
    if (data.optimized_score != null) atsOpt.optimizedScore = data.optimized_score;
    atsOpt.acc = {};
    mapped.changes.forEach((c) => {
      const hit = flags[String(c.serverId)];
      c.flagDetail = hit || '';
      atsOpt.acc[c.id] = hit ? 0 : 1;
    });
    const addedToMock = syncSavedQueueAndCache(atsOpt, t('ats.status.pendingSave'), true);
    if (atsOpt.k) hooks.renderJobs();
    showRunner(cmpHTML(atsOpt));
    const pil = $('#atsRunner .pil');
    if (pil) { pil.className = 'pil run'; pil.innerHTML = '<i></i>' + esc(t('ats.runner.statusPending')); }
    refreshAtsHistory();
    if (window.LXR.refreshCredits) window.LXR.refreshCredits().then((c) => { applyCredits(c); }).catch(() => {});
    toast(addedToMock ? t('ats.toast.generatedWithMock') : t('ats.toast.generated'));
  }).catch((error) => {
    stopOptProgress();
    if (!atsOpt) return;
    atsOpt.abort = null;
    const failedK = atsOpt.k;
    if (failedK) {
      const failedQueue = qItemOf('ats', failedK);
      if (failedQueue && failedQueue.s === 'run') { failedQueue.s = 'wait'; persist('ats'); }
    }
    if (error && error.name === 'AbortError') { toast(t('ats.toast.cancelled')); closeRunner('ats'); return; }
    atsOpt = { j: atsOpt.j, k: failedK, head: atsOpt.head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
    showRunner(atsOpt.head + atsGuideHTML(true, failedK ? isDone('ats', failedK) : false, failedK));
    toast((error && (error.serverMessage || error.message)) || t('ats.toast.optFailed'));
  });
}

export function cancelRealOpt() {
  if (atsOpt && atsOpt.abort) { try { atsOpt.abort.abort(); } catch (e) {} }
}

export function runAtsScore(fromSave) {
  if (!atsOpt || !atsOpt.optimizationId || atsOpt.scoring || !window.LXR || typeof window.LXR.scoreOptimization !== 'function') return;
  atsOpt.scoring = true;
  repaintRunner();
  window.LXR.scoreOptimization(atsOpt.optimizationId).then((res) => {
    if (!atsOpt) return;
    atsOpt.scoring = false;
    if (atsOpt.dirty) { repaintRunner(); return; }
    atsOpt.comparison = res && res.comparison ? res.comparison : null;
    if (res && res.engine) atsOpt.engine = res.engine;
    const orig = atsOpt.comparison && atsOpt.comparison.original ? atsOpt.comparison.original.match_score : null;
    const opt = atsOpt.comparison && atsOpt.comparison.optimized ? atsOpt.comparison.optimized.match_score : null;
    if (orig != null) atsOpt.originalScore = orig;
    if (opt != null) atsOpt.optimizedScore = opt;
    rememberVersion();
    patchAtsHistoryScore(atsOpt.optimizationId, atsOpt.comparison, orig, opt);
    syncSavedQueueAndCache(atsOpt, formatScoreSummary(orig, opt), false);
    repaintRunner();
    refreshAtsHistory(); hooks.renderAtsWorkspace();
    const openOpts = fromSave ? saveToastOpts(atsOpt.optimizationId) : { tone: 'ok' };
    if (orig != null && opt != null) {
      const diff = opt - orig;
      const dTxt = diff > 0 ? t('ats.score.ptsDelta', { delta: '+' + diff })
        : diff < 0 ? t('ats.score.ptsDelta', { delta: String(diff) }) : t('ats.score.flat');
      toast(fromSave
        ? t('ats.toast.savedAndScoredDetail', { orig, opt, delta: dTxt })
        : t('ats.toast.scoreUpdatedDetail', { orig, opt, delta: dTxt }), openOpts);
    } else {
      toast(fromSave ? t('ats.toast.savedAndScored') : t('ats.toast.scoreUpdated'), openOpts);
    }
  }).catch((error) => {
    if (!atsOpt) return;
    atsOpt.scoring = false; repaintRunner();
    toast((error && (error.serverMessage || error.message)) || t('ats.toast.scoreFailed'));
  });
}

export function exportCurrentAts(kind, scope) {
  const st = scope === 'saved'
    ? resolveSavedExportState(getTarget(), lastVersion)
    : (atsOpt && atsOpt.resumeData ? atsOpt : null);
  if (!st || !st.resumeData) { toast(t('ats.toast.noExportVersion')); return; }
  if (!st.saved || st.dirty) {
    toast(t(st.saved && st.dirty ? 'ats.export.lockedDirtyTip' : 'ats.export.lockedTip'));
    return;
  }
  const finalData = applyAcceptedResume(st.baseResumeData || st.resumeData, st.changes, st.acc, st.originalData);
  const title = [st.j && st.j.c, st.j && st.j.title].filter(Boolean).join('-') || t('ats.export.defaultTitle');
  if (kind === 'docx') {
    if (!window.LXR || typeof window.LXR.exportOptimization !== 'function') { toast(t('ats.toast.exportUnavailable')); return; }
    window.LXR.exportOptimization({ optimizationId: st.optimizationId || undefined, format: 'docx', resumeData: finalData, fileName: title })
      .then((res) => {
        if (!res || !res.blob) { toast(t('ats.toast.exportNoFile')); return; }
        downloadBlob(res.blob, res.fileName || (title + '.docx'));
        toast(t('ats.toast.exportDocxDone'));
      })
      .catch((error) => { toast((error && (error.serverMessage || error.message)) || t('ats.toast.exportFailed')); });
    return;
  }
  exportAtsResume(kind, finalData, title);
}

export function startCustomOpt(payload) {
  if (!payload || !payload.resumeId) { toast(t('ats.toast.needResume')); return false; }
  if (atsOpt && atsOpt.abort) { toast(t('ats.toast.optInProgress')); return false; }
  const j = makeTargetJob(payload.jobId, payload.targetCompany, payload.targetPosition, payload.targetRegion, t('ats.common.atsTrack'));
  const head = buildRunnerHead(j, t('ats.status.optimizing'), false);
  const fallbackKey = (Number(payload.jobId) > 0 && payload.targetCompany && payload.targetPosition)
    ? jobKey({ c: payload.targetCompany, title: payload.targetPosition }) : '';
  const activeKey = getAtsDetailJobKey() || jobKeyForId(payload.jobId) || fallbackKey;
  if (activeKey) {
    const q = qItemOf('ats', activeKey);
    if (!q) addQueue('ats', activeKey, 'run', 'manual', j);
    else if (q.s !== 'done') { q.s = 'run'; persist('ats'); }
    else persist('ats');
  }
  atsOpt = {
    j, k: activeKey, head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false, saving: false,
    resumeId: payload.resumeId, resumeName: resumeNameOf(payload.resumeId),
  };
  if (state.view !== 'ats' && typeof hooks.go === 'function') hooks.go('ats');
  showRunner(head + optStageHTML(j.title));
  closeAtsPanel();
  resetOptProgress();
  animateOptReal(payload);
  return true;
}

export function openHistoryOpt(record) {
  if (!record || !record.id) return;
  atsOpt = buildHistoryOptState(record);
  rememberVersion();
  if (state.view !== 'ats' && typeof hooks.go === 'function') hooks.go('ats');
  showRunner(cmpHTML(atsOpt));
  closeAtsPanel();
}

function renderAts(j, k, head) {
  const stored = state.realAts[k];
  if (stored && stored.data) {
    const baseData = coerceResumeData(stored.data.resume_data, stored.data.optimized_content);
    atsOpt = {
      j, k, head, real: true,
      realData: stored.data, baseResumeData: baseData, originalData: coerceResumeData(stored.data.original_data, null),
      resumeData: baseData, optimizationId: stored.data.optimization_id,
      sections: stored.sections || [], changes: stored.changes || [], acc: stored.acc || {}, saved: stored.saved || null,
      comparison: stored.comparison || null, scoring: false, diagnosis: stored.data.diagnosis || null,
      resumeId: getSelectedAtsResumeId(), resumeName: resumeNameOf(getSelectedAtsResumeId()),
      verification: stored.data.verification || null, engine: stored.data.engine || null,
    };
    showRunner(cmpHTML(atsOpt));
    return;
  }
  const resumeId = getSelectedAtsResumeId() || confirmedResumeId() || realResumeId();
  if (!resumeId) { closeRunner('ats'); openAtsDetailForJob(k); return; }
  if (window.LXR && window.LXR.optimizeResume && !isDone('ats', k)) {
    atsOpt = { j, k, head, changes: [], acc: {}, saved: null, real: true, comparison: null, scoring: false };
    showRunner(head + optStageHTML(j.title));
    resetOptProgress();
    animateOptReal({
      resumeId: Number(resumeId), jobId: Number(j.id),
      targetCompany: j.c, targetPosition: j.title,
      targetRegion: countryLabel(j.cc) || ((j.city && j.city !== '—') ? j.city : ''),
    });
    return;
  }
  atsOpt = { j, k, head, real: true, changes: [], sections: [], acc: {}, saved: null, guide: true };
  showRunner(head + atsGuideHTML(true, isDone('ats', k), k));
}

export function startOpt(k) {
  if (state.offJobs.has(k)) { toast(t('ats.toast.jobOffline')); return false; }
  if (atsOpt && atsOpt.abort && atsOpt.k !== k) { toast(t('ats.toast.optInProgress')); hooks.go('ats'); return false; }
  if (atsOpt && !atsOpt.abort && atsOpt.k !== k) closeRunner('ats');
  let q = qItemOf('ats', k);
  if (!q) { q = { k, s: 'wait', t: Date.now() }; state.que.ats.unshift(q); }
  persist('ats'); hooks.renderJobs();
  openAtsDetailForJob(k);
  return true;
}

export function saveRealOpt() {
  if (!atsOpt || !atsOpt.real || !atsOpt.optimizationId) { toast(t('ats.toast.nothingToSave'), { tone: 'err' }); return; }
  if (atsOpt.saving) return;
  let items;
  let reviewData;
  try {
    items = buildPatchChangeItems(atsOpt.changes, atsOpt.acc);
    reviewData = applyAcceptedResume(atsOpt.baseResumeData || atsOpt.resumeData, atsOpt.changes, atsOpt.acc, atsOpt.originalData);
  } catch (err) {
    const msg = (err && err.message) || t('ats.toast.saveFailed');
    atsOpt.saveError = msg;
    repaintRunner();
    toast(msg, { tone: 'err' });
    return;
  }
  const targetId = atsOpt.optimizationId;
  atsOpt.saving = true;
  atsOpt.saveError = '';
  repaintRunner();
  window.LXR.saveOptimization(targetId, reviewData, items).then((res) => {
    if (!atsOpt) return;
    atsOpt.saving = false;
    atsOpt.saveError = '';
    atsOpt.resumeData = reviewData;
    atsOpt.saved = { auto: true, real: true, name: t('ats.hist.optVersionNum', { id: targetId }), folder: '', id: targetId };
    atsOpt.dirty = false;
    atsOpt.justSaved = true;
    rememberVersion();
    const localRec = buildSavedHistoryRecord(atsOpt, reviewData, items, res && res.optimization);
    if (localRec) upsertAtsHistoryItem(localRec);
    const orig = atsOpt.comparison && atsOpt.comparison.original ? atsOpt.comparison.original.match_score : atsOpt.originalScore;
    const opt = atsOpt.comparison && atsOpt.comparison.optimized ? atsOpt.comparison.optimized.match_score : atsOpt.optimizedScore;
    const addedToMock = syncSavedQueueAndCache(atsOpt, formatScoreSummary(orig, opt), true);
    showRunner(cmpHTML(atsOpt), true);
    refreshAtsHistory(); hooks.renderAtsWorkspace();
    const toastOpts = saveToastOpts(targetId);
    if (!atsOpt.comparison) {
      toast(addedToMock ? t('ats.toast.savedRescoringWithMock') : t('ats.toast.savedRescoring'), toastOpts);
      runAtsScore(true);
    } else {
      toast(addedToMock ? t('ats.toast.savedWithMock') : t('ats.toast.saved'), toastOpts);
    }
  }).catch((error) => {
    const msg = (error && (error.serverMessage || error.message)) || t('ats.toast.saveFailed');
    if (atsOpt) { atsOpt.saving = false; atsOpt.saveError = msg; repaintRunner(); }
    toast(msg, { tone: 'err' });
  });
}

function acceptanceChanged() { markAcceptanceDirty(atsOpt, repaintRunner); }

export function toggleChange(id) { if (atsOpt) { atsOpt.acc[id] = atsOpt.acc[id] ? 0 : 1; acceptanceChanged(); } }
export function setChangeAcceptance(id, accept) {
  if (!atsOpt || Number(Boolean(atsOpt.acc[id])) === (accept ? 1 : 0)) return;
  atsOpt.acc[id] = accept ? 1 : 0;
  acceptanceChanged();
}
export function setCompareScope(scope) {
  if (!atsOpt) return;
  atsOpt.scope = scope === 'full' ? 'full' : 'changes';
  if (atsOpt.scope === 'full') atsOpt.secFilter = 'all';
  repaintRunner();
}
export function setCompareSection(secKey) {
  if (!atsOpt) return;
  atsOpt.secFilter = secKey || 'all';
  if (atsOpt.secFilter !== 'all') atsOpt.scope = 'changes';
  repaintRunner();
}
export function setModuleAcceptance(sec, mode) { applyModuleAcceptance(atsOpt, sec, mode, acceptanceChanged); }
export function setAllAcceptance(mode) { applyAllAcceptance(atsOpt, mode, acceptanceChanged); }
export function setCompareTab(tab) { switchCompareTab(atsOpt, tab, repaintRunner); }
export function refreshAtsCompareView() { if (atsOpt && atsOpt.resumeData) repaintRunner(); }

export function openRunner(type, k) {
  state.runCtx[type] = k;
  const j = findJob(k);
  if (!j) return;
  const head = buildRunnerHead(
    j,
    isDone(type, k) ? (type === 'ats' ? t('ats.status.optimized') : t('ats.status.completed')) : t('ats.status.pendingStart'),
    isDone(type, k),
    type,
  );
  if (type === 'ats') {
    closeAtsPanel();
    renderAts(j, k, head);
  } else {
    if (typeof hooks.selectMockJob === 'function' && hooks.selectMockJob(k)) return;
    const ms = $('#mockSetup'); if (ms) ms.hidden = true;
    hooks.renderMockEntry(j, head, k);
    const box = $('#mockRunner'); if (box) box.hidden = false;
    const listBox = $('#mockBox'); if (listBox) listBox.hidden = true;
  }
}

export function closeRunner(type) {
  state.runCtx[type] = null;
  if (type === 'ats') {
    if (atsOpt && atsOpt.abort) { try { atsOpt.abort.abort(); } catch (e) {} }
    atsOpt = null;
    stopOptProgress();
    const runner = $('#atsRunner'); if (runner) runner.hidden = true;
    setRunnerFocus(false);
    hooks.renderAtsWorkspace();
  } else {
    const ms = $('#mockSetup'); if (ms) ms.hidden = false;
    const runner = $('#mockRunner'); if (runner) runner.hidden = true;
    const box = $('#mockBox'); if (box) box.hidden = false;
  }
  renderQueue(type);
}
