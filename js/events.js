// Global click, input, keyboard, scroll, and modal event bindings for the workspace.
import {
  state, K_SET, K_REAL_ATS, K_RES_CUR, PER, PPL, SORTS, lsGet, lsSet, resById, isGuestSession,
  saveFilters, serverSortOf,
} from './state.js';
import { $, $$, go, toast, renderPoints, syncSearchUI, setTheme } from './ui.js';
import { closeAvatarModal } from './me-avatar.js';
import { requireAuth, openAuthModal, closeAuthModal } from './auth-modal.js';
import {
  dOpen, dAll, oOpen, qTab, qPage, isDone, qItemOf, persist, toggleSaved, renderQueue,
} from './queue.js';
import {
  openAsk, closeAsk, openDel, closeDel, confirmDel, doRemove,
  onAskNow, onAskLater, openClear, closeClear, confirmClear, startMockJob,
  closeGuard, guardStartRaw, guardGoAts,
} from './queue-modals.js';
import {
  jobFiltered, setVisa, toggleFilter,
  clearFilters, applyServerFilters,
} from './filters.js';
import { openFilters } from './filter-dock.js';
import { renderJobs, loadMoreJobs, toggleFold } from './jobs.js';
import { toggleLocFold } from './job-fold.js';
import { openCompanyPage, handleCompanyPageClick, handleCompanyPageInput } from './company-page.js';
import { initSearchSuggest, closeSearchSuggest } from './search-suggest.js';
import {
  getJobCtx, jdFocusables, openJob, closeJob, reloadJobDetail, refreshJobDialogActions,
  openSimilarJobs, closeSimilarJobs, getCachedSimilarJob,
} from './detail.js';
import {
  getAtsOpt, startOpt, saveRealOpt, toggleChange, setChangeAcceptance, setModuleAcceptance, setAllAcceptance,
  setCompareTab, setCompareScope, setCompareSection, openRunner, closeRunner, openHistoryOpt, cancelRealOpt, runAtsScore, exportCurrentAts,
} from './ats.js';
import { closeDirty, keepOrigOpt, requestExit, discardOpt } from './ats-exit.js';
import { handleAtsWorkspaceClick, getAtsHistoryState, loadMoreAtsHistory } from './ats-workspace.js';
import { handleAtsDashClick, closeAtsDetail, openAtsDetailForJob, openAtsDetailFromRunner } from './ats-dashboard.js';
import {
  getRealInterview, openRealInterview, startConfiguredMock, closeRealInterview, sendRealAnswer, endRealInterview,
  clickAskButton, pressAskButton, releaseAskButton,
  interruptInterviewer, toggleMockMute, toggleRoomMicMenu, pickRoomMicDevice, closeRoomMicMenu, nextGauntletRound,
  toggleInterviewCam, toggleInterviewPause, skipCurrentQuestion, toggleInterviewChat, toggleSubtitle,
} from './mock.js';
import { handleMockSetupClick, closeMockPickModal } from './mock-setup.js';
import {
  setResFilter, renderRes, canUploadInCurrentFolder, openPv, closePv, getPvCtx, closeFm, pickFmFolder, confirmFmOk,
  askFolderNew, askFolderRename, askFolderDel, askResMove, askResRename, askResDel, initFolderDrag,
  openAtsOptCompare, exportAtsOptItem,
} from './resume.js';
import { openSegPanel, handleSegPanelClick } from './resume-seg.js';
import { upRun } from './me.js';
import { handleRecClick, closeRecommendations } from './jobs-recommend.js';
import { t } from './i18n-mod.js';

function closeFloating() {
  const sp = $('#sortPop');
  if (sp && sp.classList.contains('on')) sp.classList.remove('on');
  const sb = $('#sortBtn');
  if (sb) sb.setAttribute('aria-expanded', 'false');
}

function handleMainClick(e) {
  const S = state.S, offJobs = state.offJobs;
  const jobInfoBtn = e.target.closest('[data-job-info]');
  if (jobInfoBtn) {
    const jid = String(jobInfoBtn.dataset.jobInfo || '').trim();
    if (jid) openJob(jid, jobInfoBtn);
    return;
  }
  const simTrigger = e.target.closest('[data-similar-job]');
  if (simTrigger) {
    openSimilarJobs({
      jobId: Number(simTrigger.dataset.similarId || 0),
      title: simTrigger.dataset.similarTitle || '',
      company: simTrigger.dataset.similarCompany || '',
    });
    return;
  }
  if (e.target.closest('[data-simclose]')) {
    closeSimilarJobs();
    return;
  }
  if (e.target.closest('[data-sim-go-jobs]')) {
    closeSimilarJobs();
    go('jobs');
    return;
  }
  const simAtsBtn = e.target.closest('[data-similar-ats]');
  if (simAtsBtn) {
    const sid = String(simAtsBtn.dataset.similarAts || '').trim();
    const card = getCachedSimilarJob(sid);
    if (card && card.k) {
      state.matchCards[card.k] = card;
      closeSimilarJobs();
      closeJob(true);
      startOpt(card.k);
    } else if (sid) {
      closeSimilarJobs();
      openJob(sid, simAtsBtn);
    }
    return;
  }
  const qseg = e.target.closest('[data-qseg]');
  if (qseg) {
    const qt = qseg.dataset.qseg, sg = qseg.dataset.sg;
    if (qTab[qt] !== sg) { qTab[qt] = sg; renderQueue(qt); }
    const sc = document.getElementById(qt === 'ats' ? 'atsScroll' : 'mockScroll');
    if (sc) sc.scrollTop = 0;
    return;
  }
  if (e.target.closest('#fMore')) { S.chipsAll = !S.chipsAll; renderJobs(); return; }
  if (e.target.closest('#fEdit')) { openFilters(); return; }
  const qfKind = e.target.closest('[data-qf-kind]');
  if (qfKind) { toggleFilter('kind', qfKind.dataset.qfKind); return; }
  const qfPosted = e.target.closest('[data-qf-posted]');
  if (qfPosted) { toggleFilter('posted', qfPosted.dataset.qfPosted); return; }
  if (e.target.closest('#visaFriendly')) {
    const on = S.sponsor === 'supported' || S.sponsor === 'yes' || S.sponsor === 'explicit';
    setVisa(!on);
    toast(!on ? t('jobs.visaOnToast') : t('jobs.visaOffToast'));
    return;
  }
  if (e.target.closest('#autoEdit')) { openFilters(); return; }
  if (e.target.closest('#autoClear')) { clearFilters(); toast(t('jobs.clearedFiltersToast')); return; }
  const frmChip = e.target.closest('[data-frm]');
  if (frmChip) { toggleFilter(frmChip.dataset.frm, frmChip.dataset.fv); return; }
  if (e.target.closest('[data-loose]')) { toggleFilter('loose'); return; }
  if (e.target.closest('#fClear')) { clearFilters(true); return; }
  const qpg = e.target.closest('[data-qpage]');
  if (qpg) {
    const pt = qpg.dataset.qpage, pd = parseInt(qpg.dataset.pd, 10) || 0;
    const sg2 = qTab[pt] || 'wait';
    qPage[pt][sg2] = (qPage[pt][sg2] || 1) + pd;
    renderQueue(pt);
    const sc2 = document.getElementById(pt === 'ats' ? 'atsScroll' : 'mockScroll');
    if (sc2) sc2.scrollTop = 0;
    return;
  }
  if (handleAtsWorkspaceClick(e)) return;
  if (handleAtsDashClick(e)) return;
  if (handleMockSetupClick(e)) return;
  if (handleRecClick(e)) return;
  if (handleCompanyPageClick(e)) return;
  const locFoldBtn = e.target.closest('[data-locfold]');
  if (locFoldBtn) {
    e.stopPropagation();
    toggleLocFold(locFoldBtn.getAttribute('data-locfold'), locFoldBtn);
    return;
  }
  const openLocBtn = e.target.closest('[data-open-loc]');
  if (openLocBtn) {
    e.stopPropagation();
    const lid = String(openLocBtn.getAttribute('data-open-loc') || '').trim();
    if (lid) openJob(lid, openLocBtn);
    return;
  }
  const openCoBtn = e.target.closest('[data-open-company]');
  if (openCoBtn) {
    e.stopPropagation();
    const coName = String(openCoBtn.getAttribute('data-open-company') || '').trim();
    if (coName) {
      closeJob(true);
      closeMockPickModal();
      openCompanyPage(coName);
    }
    return;
  }
  if (e.target.closest('[data-ats-cancel]')) { cancelRealOpt(); return; }
  if (e.target.closest('[data-ats-score]')) { runAtsScore(); return; }
  const atsToMock = e.target.closest('[data-ats-to-mock]');
  if (atsToMock) {
    const mk = String(atsToMock.dataset.atsToMock || '').trim();
    const curOpt = getAtsOpt();
    if (mk && curOpt && curOpt.j && Number(curOpt.j.id) > 0) {
      if (!state.matchCards[mk]) state.matchCards[mk] = Object.assign({}, curOpt.j, { id: String(curOpt.j.id) });
      if (window.LXR && window.LXR.idByKey && !window.LXR.idByKey.get(mk)) {
        window.LXR.idByKey.set(mk, String(curOpt.j.id));
      }
    }
    if (curOpt) closeRunner('ats');
    if (mk) startMockJob(mk, { skipGuard: true });
    else go('mock');
    return;
  }
  const atsExp = e.target.closest('[data-ats-export]');
  if (atsExp) { exportCurrentAts(atsExp.dataset.atsExport); return; }
  const cvtTab = e.target.closest('[data-atsx-tab]');
  if (cvtTab) { setCompareTab(cvtTab.dataset.atsxTab); return; }
  const cvtScope = e.target.closest('[data-atsx-scope]');
  if (cvtScope) { setCompareScope(cvtScope.dataset.atsxScope); return; }
  const cvtSec = e.target.closest('[data-atsx-sec]');
  if (cvtSec) { setCompareSection(cvtSec.dataset.atsxSec); return; }
  const cvtBulk = e.target.closest('[data-atsx-bulk]');
  if (cvtBulk) {
    setAllAcceptance(cvtBulk.dataset.atsxBulk);
    return;
  }
  const cvmod = e.target.closest('[data-cvmod]');
  if (cvmod) {
    if (cvmod.disabled) return;
    setModuleAcceptance(parseInt(cvmod.dataset.cvmod, 10), cvmod.dataset.cvmodmode);
    return;
  }
  const cvSet = e.target.closest('[data-cvh-set]');
  if (cvSet) {
    const rawId = cvSet.dataset.cvhId != null ? cvSet.dataset.cvhId : cvSet.dataset.cvh;
    setChangeAcceptance(parseInt(rawId, 10), cvSet.dataset.cvhSet === 'accept');
    return;
  }
  const cvt = e.target.closest('[data-cvh]');
  if (cvt) { toggleChange(parseInt(cvt.dataset.cvh, 10)); return; }
  if (e.target.closest('[data-dvclose]')) { closeDirty(); return; }
  if (e.target.closest('[data-dvkeep]')) { keepOrigOpt(); return; }
  if (e.target.closest('[data-dvsave]')) { closeDirty(); if (getAtsOpt() && getAtsOpt().real) saveRealOpt(); return; }
  if (e.target.closest('[data-cvdiscard]')) { discardOpt(); return; }
  if (e.target.closest('[data-cvsave]')) { if (getAtsOpt() && getAtsOpt().real) saveRealOpt(); return; }
  const goEl = e.target.closest('[data-go]');
  if (goEl) {
    e.preventDefault();
    const targetView = goEl.dataset.go;
    go(targetView);
    return;
  }

  const guestUnlock = e.target.closest('[data-guest-unlock]');
  if (guestUnlock) {
    requireAuth({ type: 'jobs_more' }, t('auth.reason.jobsMore'));
    return;
  }

  const more = e.target.closest('[data-more]');
  if (more) {
    if (more.disabled) return;
    more.disabled = true;
    more.textContent = t('ui.loading');
    loadMoreJobs().then((res) => {
      if (res && res.guestCapped) {
        requireAuth({ type: 'jobs_more' }, t('auth.reason.guestCap'));
        renderJobs();
        return;
      }
      if (!res || !res.added) toast(t('jobs.noMore'));
      renderJobs();
    }).catch(() => {
      toast(t('jobs.loadFail'));
      renderJobs();
    });
    return;
  }

  const fold = e.target.closest('[data-fold-co]');
  if (fold) { toggleFold(fold.dataset.foldCo, fold, false); return; }
  const foldClose = e.target.closest('[data-fold-close]');
  if (foldClose) { toggleFold(foldClose.dataset.foldClose, foldClose, true); return; }

  const guestLogin = e.target.closest('#guestLogin');
  if (guestLogin) {
    requireAuth({ type: 'resume' }, t('auth.reason.uploadResume'), () => {
      go('resume');
    });
    return;
  }

  const save = e.target.closest('[data-save]');
  if (save) {
    const sk = save.dataset.save;
    const saveId = save.dataset.saveId || undefined;
    requireAuth({ type: 'save', k: sk, id: saveId }, t('auth.reason.save'), () => {
      toggleSaved(sk, null, saveId);
    });
    return;
  }

  const ats = e.target.closest('[data-ats]');
  if (ats) {
    const ak = ats.dataset.ats;
    if (offJobs.has(ak) && !ats.classList.contains('done')) { toast(t('jobs.card.offlineNoAts')); return; }
    requireAuth({ type: 'ats', k: ak }, t('auth.reason.atsJob'), () => {
      if (ats.classList.contains('done')) { go('ats'); openRunner('ats', ak); }
      else openAsk('ats', ak);
    });
    return;
  }

  const mck = e.target.closest('[data-mock]');
  if (mck) {
    const mk = mck.dataset.mock;
    if (offJobs.has(mk) && !isDone('mock', mk)) { toast(t('jobs.card.offlineNoMock')); return; }
    requireAuth({ type: 'mock', k: mk }, t('auth.reason.mockJob'), () => {
      if (isDone('mock', mk)) { startMockJob(mk); }
      else openAsk('mock', mk);
    });
    return;
  }

  if (e.target.closest('[data-jdclose]')) { closeJob(); return; }
  if (e.target.closest('[data-jdretry]')) { reloadJobDetail(); return; }
  if (e.target.closest('[data-jdsave]')) {
    const ctxS = getJobCtx();
    if (!ctxS || !ctxS.k) return;
    requireAuth({ type: 'save', k: ctxS.k, id: ctxS.id }, t('auth.reason.save'), () => {
      toggleSaved(ctxS.k, () => {
        refreshJobDialogActions();
      }, ctxS.id);
    });
    return;
  }
  if (e.target.closest('[data-jdapply]')) {
    const ctxA = getJobCtx();
    if (!ctxA) return;
    const popup = window.open('/api/jobs/' + encodeURIComponent(ctxA.id) + '/open', '_blank');
    if (popup) { try { popup.opener = null; } catch (err) {} }
    else toast(t('jobs.card.popupBlocked'));
    return;
  }
  const jdAtsBtn = e.target.closest('[data-jdats]');
  if (jdAtsBtn) {
    const ctxT = getJobCtx();
    if (!ctxT || !ctxT.k) return;
    const jdAtsK = ctxT.k;
    const tone = jdAtsBtn.dataset.jdatsTone || 'none';
    const act = jdAtsBtn.dataset.jdatsAct || 'start';
    const histId = jdAtsBtn.dataset.jdatsHist || '';
    closeJob();
    closeMockPickModal();
    requireAuth({ type: 'ats', k: jdAtsK }, t('auth.reason.atsJob'), () => {
      if (act === 'view' || isDone('ats', jdAtsK)) {
        if (state.realAts[jdAtsK] && state.realAts[jdAtsK].data) { go('ats'); openRunner('ats', jdAtsK); return; }
        if (histId) {
          const hit = (getAtsHistoryState().items || []).find((x) => String(x && x.id) === String(histId));
          if (hit) { go('ats'); openHistoryOpt(hit); return; }
        }
        startOpt(jdAtsK);
        return;
      }
      if (tone === 'wait' || tone === 'run') { startOpt(jdAtsK); return; }
      openAsk('ats', jdAtsK);
    });
    return;
  }
  const jdMockBtn = e.target.closest('[data-jdmock]');
  if (jdMockBtn) {
    const ctxM = getJobCtx();
    if (!ctxM || !ctxM.k) return;
    const jdMockK = ctxM.k;
    const mTone = jdMockBtn.dataset.jdmockTone || 'none';
    closeJob();
    closeMockPickModal();
    requireAuth({ type: 'mock', k: jdMockK }, t('auth.reason.mockJob'), () => {
      if (mTone === 'done' || mTone === 'wait' || mTone === 'run' || isDone('mock', jdMockK)) { startMockJob(jdMockK); }
      else openAsk('mock', jdMockK);
    });
    return;
  }
  if (e.target.closest('[data-jdresume]')) { closeJob(); closeMockPickModal(); go('resume'); return; }
  const jdCoToggle = e.target.closest('[data-jdco-toggle]');
  if (jdCoToggle) {
    const prose = jdCoToggle.closest('.jdco-prose');
    if (prose) {
      const next = !prose.classList.contains('is-expanded');
      prose.classList.toggle('is-expanded', next);
      jdCoToggle.setAttribute('aria-expanded', next ? 'true' : 'false');
      jdCoToggle.textContent = next ? t('detail.co.collapseOverview') : t('detail.co.expandOverview');
    }
    return;
  }
  const jdCompanyJobs = e.target.closest('[data-jdcompany-jobs]');
  if (jdCompanyJobs) {
    const company = String(jdCompanyJobs.getAttribute('data-jdcompany-jobs') || '').trim();
    if (!company) return;
    closeJob(true);
    closeMockPickModal();
    openCompanyPage(company);
    return;
  }
  const jdSim = e.target.closest('[data-jdsim]');
  if (jdSim) {
    const ctxSim = getJobCtx();
    openJob(jdSim.dataset.jdsim, (ctxSim ? ctxSim.trigger : null) || jdSim);
    return;
  }
  const openCard = e.target.closest('.job[data-open], .rec-card[data-open]');
  if (openCard && openCard.dataset.open && !e.target.closest('button,a')) {
    openJob(openCard.dataset.open, openCard);
    return;
  }
  const viewBtn = e.target.closest('[data-view]');
  if (viewBtn) {
    openJob(viewBtn.dataset.view, viewBtn);
    return;
  }

  const pgBtn = e.target.closest('#pager [data-pg]');
  if (pgBtn && !pgBtn.disabled) {
    const pv = pgBtn.dataset.pg;
    const totalP = Math.max(1, state.pagerPages || 1);
    let target = pv === 'prev' ? S.page - 1 : pv === 'next' ? S.page + 1 : (parseInt(pv, 10) || 1);
    target = Math.max(1, Math.min(totalP, target));
    if (target === S.page) return;
    if (isGuestSession() && S.tab === 'all' && target > 1) {
      requireAuth({ type: 'jobs_more' }, t('auth.reason.jobsMore'));
      return;
    }
    S.page = target;
    S.foldOpen = {};
    renderJobs();
    const vj = $('#v-jobs');
    if (vj) window.scrollTo({ top: vj.offsetTop - 24, behavior: 'smooth' });
    return;
  }
  const pgGo = e.target.closest('#pgGo');
  if (pgGo) {
    const inp = $('#pgJump');
    const totalP = Math.max(1, state.pagerPages || 1);
    const raw = inp ? parseInt(inp.value, 10) : NaN;
    if (!Number.isFinite(raw)) { toast(t('jobs.enterPageToast')); return; }
    const target = Math.max(1, Math.min(totalP, raw));
    if (isGuestSession() && S.tab === 'all' && target > 1) {
      requireAuth({ type: 'jobs_more' }, t('auth.reason.jobsMore'));
      return;
    }
    if (inp) inp.value = String(target);
    if (target === S.page) return;
    S.page = target;
    S.foldOpen = {};
    renderJobs();
    const vj2 = $('#v-jobs');
    if (vj2) window.scrollTo({ top: vj2.offsetTop - 24, behavior: 'smooth' });
    return;
  }

  const tabAll = e.target.closest('#tabAll');
  if (tabAll) {
    closeRecommendations(true);
    const wasSaved = S.tab === 'saved';
    if (S.tab !== 'all') { S.tab = 'all'; S.page = 1; }
    const curServerSort = String((window.LXR && window.LXR.filters && window.LXR.filters.sort) || '');
    const needSync = S.q.trim() !== String((window.LXR && window.LXR.query) || '').trim()
      || serverSortOf(S.sort) !== curServerSort;
    if (wasSaved && window.LXR && window.LXR.filterJobs && needSync) {
      applyServerFilters();
    } else {
      renderJobs();
    }
    return;
  }

  const favorites = e.target.closest('#btnFavorites');
  if (favorites) {
    const nextTab = S.tab === 'saved' ? 'all' : 'saved';
    if (nextTab === 'saved' && isGuestSession()) {
      requireAuth({ type: 'view', view: 'jobs' }, t('auth.reason.savedTab'));
      return;
    }
    closeRecommendations(true);
    S.tab = nextTab;
    S.page = 1;
    if (nextTab === 'saved' && window.LXR && typeof window.LXR.favorites === 'function') {
      const idsN = window.LXR.favoriteIds ? window.LXR.favoriteIds.size : 0;
      const jobsN = Array.isArray(window.LXR.favoriteJobs) ? window.LXR.favoriteJobs.length : 0;
      if (!window.LXR.favoritesReady || (idsN > 0 && jobsN === 0)) {
        window.LXR.favorites();
      }
    }
    const curServerSort = String((window.LXR && window.LXR.filters && window.LXR.filters.sort) || '');
    const needSync = S.q.trim() !== String((window.LXR && window.LXR.query) || '').trim()
      || serverSortOf(S.sort) !== curServerSort;
    if (nextTab === 'all' && window.LXR && window.LXR.filterJobs && needSync) {
      applyServerFilters();
    } else {
      renderJobs();
    }
    return;
  }

  const mockAtsBtn = e.target.closest('[data-mock-ats-k]');
  if (mockAtsBtn) {
    const mk = mockAtsBtn.dataset.mockAtsK || '';
    const act = mockAtsBtn.dataset.mockAtsAct || 'start';
    const histId = mockAtsBtn.dataset.mockAtsHist || '';
    if (!mk) return;
    if (offJobs.has(mk) && act !== 'view') { toast(t('jobs.card.offlineNoAts')); return; }
    if (act === 'view') {
      if (state.realAts[mk] && state.realAts[mk].data) {
        go('ats');
        openRunner('ats', mk);
        return;
      }
      if (histId) {
        const hit = (getAtsHistoryState().items || []).find((x) => String(x && x.id) === String(histId));
        if (hit) {
          go('ats');
          openHistoryOpt(hit);
          return;
        }
      }
    }
    startOpt(mk);
    return;
  }

  const run = e.target.closest('[data-run]');
  if (run) {
    const rt = run.dataset.run, rk = run.dataset.k;
    if (offJobs.has(rk) && !isDone(rt, rk)) { toast(t('jobs.card.offlineNoRun')); return; }
    if (rt === 'ats') {
      if (isDone('ats', rk) && state.realAts[rk] && state.realAts[rk].data) { go('ats'); openRunner('ats', rk); }
      else startOpt(rk);
    } else {
      startMockJob(rk);
    }
    renderJobs();
    return;
  }

  const del = e.target.closest('[data-del]');
  if (del) {
    const dtype = del.dataset.del, dk = del.dataset.k;
    if (isDone(dtype, dk)) { openDel(dtype, dk); return; }
    doRemove(dtype, dk, false);
    return;
  }

  const dtg = e.target.closest('[data-dtoggle]');
  if (dtg) { const dty = dtg.dataset.dtoggle; dOpen[dty] = !dOpen[dty]; renderQueue(dty); return; }
  const otg = e.target.closest('[data-otoggle]');
  if (otg) { const oty = otg.dataset.otoggle; oOpen[oty] = !oOpen[oty]; renderQueue(oty); return; }
  const dmo = e.target.closest('[data-dmore]');
  if (dmo) { dAll[dmo.dataset.dmore] = true; renderQueue(dmo.dataset.dmore); return; }

  const rr = e.target.closest('[data-rerun]');
  if (rr) {
    const rrT = rr.dataset.rerun, rrK = rr.dataset.k;
    if (offJobs.has(rrK)) { toast(t('jobs.card.offlineNoRerun')); return; }
    if (rrT === 'mock') { startMockJob(rrK); return; }
    if (rrT === 'ats') {
      if (state.realAts[rrK]) { delete state.realAts[rrK]; lsSet(K_REAL_ATS, state.realAts); }
      const qa = qItemOf('ats', rrK); if (qa) qa.s = 'wait';
      persist('ats');
      startOpt(rrK);
    }
    return;
  }

  const diagBtn = e.target.closest('[data-ats-diag-k]');
  if (diagBtn) {
    const dk = diagBtn.dataset.atsDiagK || '';
    if (dk) openAtsDetailForJob(dk);
    return;
  }

  if (e.target.closest('[data-ats-back-queue]')) {
    const optNow = getAtsOpt();
    if (optNow && optNow.dirty) {
      requestExit('ats');
      return;
    }
    requestExit('ats');
    closeAtsDetail();
    return;
  }

  const back = e.target.closest('[data-back]');
  if (back) {
    const btype = back.dataset.back;
    if (btype === 'ats') {
      const optNow = getAtsOpt();
      if (optNow && !(optNow.saved && optNow.dirty)) {
        openAtsDetailFromRunner(optNow);
      }
    }
    requestExit(btype);
    return;
  }

  if (e.target.closest('[data-pts-rules-jump]')) {
    const card = $('#ptsRulesCard');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  const ppg = e.target.closest('#ptsPager [data-ppg]');
  if (ppg && !ppg.disabled) {
    const tp = Math.max(1, Math.ceil(state.plog.length / PPL));
    const pv = ppg.dataset.ppg;
    if (pv === 'prev') state.pLogPage = Math.max(1, state.pLogPage - 1);
    else if (pv === 'next') state.pLogPage = Math.min(tp, state.pLogPage + 1);
    else state.pLogPage = Math.max(1, Math.min(tp, parseInt(pv, 10) || 1));
    renderPoints();
    return;
  }

  if (e.target.closest('[data-delclose]')) { closeDel(); return; }
  if (e.target.closest('[data-delok]')) { confirmDel(); return; }
  if (e.target.closest('[data-gdclose]')) { closeGuard(); return; }
  if (e.target.closest('[data-gdraw]')) { guardStartRaw(); return; }
  if (e.target.closest('[data-gdats]')) { guardGoAts(); return; }

  const riStart = e.target.closest('[data-ristart]');
  if (riStart) { openRealInterview(riStart.dataset.ristart || riStart.dataset.k || state.runCtx.mock); return; }
  if (e.target.closest('[data-riclose]') || e.target.closest('[data-ri-back]')) { closeRealInterview(); return; }
  if (e.target.closest('[data-riagain]')) {
    const curRi = getRealInterview();
    const riCfg = curRi && curRi.launchCfg ? curRi.launchCfg : null;
    const riK = curRi && curRi.k ? curRi.k : null;
    closeRealInterview();
    if (riCfg) startConfiguredMock(riCfg);
    else if (riK) openRealInterview(riK);
    return;
  }
  if (e.target.closest('#riSend')) { sendRealAnswer(); return; }
  if (e.target.closest('[data-ri-commit]')) { clickAskButton(); return; }
  if (e.target.closest('[data-ri-interrupt]')) { interruptInterviewer(); return; }
  if (e.target.closest('[data-ri-mute]')) { toggleMockMute(); return; }
  if (e.target.closest('[data-ri-mic-menu]')) { toggleRoomMicMenu(); return; }
  const micPick = e.target.closest('[data-ri-mic-pick]');
  if (micPick) { pickRoomMicDevice(micPick.dataset.riMicPick || ''); return; }
  if (!e.target.closest('.rir-micwrap')) closeRoomMicMenu();
  if (e.target.closest('[data-ri-cam]')) { toggleInterviewCam(); return; }
  if (e.target.closest('[data-ri-pause]')) { toggleInterviewPause(); return; }
  if (e.target.closest('[data-ri-skip]')) { skipCurrentQuestion(); return; }
  if (e.target.closest('[data-ri-subtoggle]')) { toggleSubtitle(); return; }
  if (e.target.closest('[data-ri-chat]') || e.target.closest('[data-ri-chat-close]')) { toggleInterviewChat(); return; }
  if (e.target.closest('[data-ri-nextround]')) { nextGauntletRound(); return; }
  if (e.target.closest('[data-riend]')) { endRealInterview(); return; }

  const themeToggle = e.target.closest('[data-theme-toggle]');
  if (themeToggle) {
    setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    return;
  }

  const themeChoice = e.target.closest('[data-theme-choice]');
  if (themeChoice) {
    setTheme(themeChoice.getAttribute('data-theme-choice') || 'light');
    return;
  }

  const swl = e.target.closest('[data-sw]');
  if (swl) {
    if (swl.id === 'swVisaOnly') {
      const on = S.sponsor === 'supported' || S.sponsor === 'yes' || S.sponsor === 'explicit';
      setVisa(!on);
      return;
    }
    if (swl.disabled || swl.hasAttribute('data-soon')) return;
    swl.classList.toggle('on');
    if (swl.hasAttribute('aria-pressed')) swl.setAttribute('aria-pressed', swl.classList.contains('on') ? 'true' : 'false');
    if (swl.dataset.set) {
      const cfg = lsGet(K_SET, null) || {};
      cfg[swl.dataset.set] = swl.classList.contains('on');
      lsSet(K_SET, cfg);
    }
    return;
  }

  const sortB = e.target.closest('#sortPop button[data-sort]');
  if (sortB) {
    S.sort = sortB.dataset.sort || 'rec';
    S.page = 1;
    S.foldOpen = {};
    closeFloating();
    const sortLabel = $('#sortLabel');
    if (sortLabel) sortLabel.textContent = (SORTS.filter((s) => s.k === S.sort)[0] || { t: t('sort.rec') }).t;
    $$('#sortPop button').forEach((b) => { b.classList.toggle('on', b.dataset.sort === S.sort); });
    saveFilters();
    const curServerSort = String((window.LXR && window.LXR.filters && window.LXR.filters.sort) || '');
    const wantServerSort = serverSortOf(S.sort);
    const needServerFetch = S.tab === 'all' && window.LXR && window.LXR.filterJobs && (
      wantServerSort !== curServerSort
      || state.serverFilterPending > 0
      || (Number(window.LXR.jobsOffset) || 0) > 0
    );
    if (needServerFetch) applyServerFilters();
    else renderJobs();
    return;
  }

  if (!e.target.closest('#sortPop') && !e.target.closest('#sortBtn')) closeFloating();
}

function activateResumeItem(it) {
  if (!it) return;
  state.resCur = it.id;
  lsSet(K_RES_CUR, state.resCur);
  renderRes();
  toast(t('view.resume.activeToast', { name: it.name }));
  if (it.realId && window.LXR && typeof window.LXR.setActiveResume === 'function') {
    window.LXR.setActiveResume(it.realId).then(() => {
      renderRes();
    }).catch((error) => {
      toast((error && (error.serverMessage || error.message)) || t('view.resume.activeFail'));
    });
  }
}

function handleResumeClick(e) {
  if (handleSegPanelClick(e)) return;
  if (e.target.closest('[data-res-upload-blocked]')) {
    toast(t('view.resume.uploadBlocked'));
    return;
  }
  if (e.target.closest('[data-res-upload]')) {
    if (!canUploadInCurrentFolder()) {
      toast(t('view.resume.uploadBlocked'));
      return;
    }
    const inp = $('#upFile');
    if (inp) inp.click();
    return;
  }
  const openOpt = e.target.closest('[data-res-open-opt]');
  if (openOpt) { openAtsOptCompare(openOpt.dataset.resOpenOpt); return; }
  const expOpt = e.target.closest('[data-res-export-opt]');
  if (expOpt) { exportAtsOptItem(expOpt.dataset.resExportOpt, expOpt); return; }
  if (e.target.closest('[data-res-opt-more]')) { loadMoreAtsHistory(); return; }
  const rconfirm = e.target.closest('[data-rconfirm]');
  if (rconfirm) { openSegPanel(rconfirm.dataset.rconfirm); return; }
  const rreparse = e.target.closest('[data-rreparse]');
  if (rreparse) {
    const rid = rreparse.dataset.rreparse;
    if (!window.LXR || typeof window.LXR.reparseResume !== 'function') return;
    const isIco = rreparse.classList.contains('ico');
    const prevTxt = rreparse.textContent;
    rreparse.disabled = true;
    if (isIco) rreparse.classList.add('is-spin');
    else rreparse.textContent = t('view.resume.reparsing');
    window.LXR.reparseResume(rid).then(() => {
      renderRes();
      toast(t('view.resume.reparseStarted'));
      if (window.LXR.waitForResume) {
        return window.LXR.waitForResume(rid).then((res) => {
          return window.LXR.resumes().then(() => {
            renderRes();
            if (res && (res.processing_status === 'needs_confirmation' || res.segmentation_confirmed !== true)) {
              openSegPanel(rid);
            }
          });
        });
      }
      return null;
    }).catch((error) => {
      rreparse.disabled = false;
      if (isIco) rreparse.classList.remove('is-spin');
      else rreparse.textContent = prevTxt || t('view.resume.reparse');
      toast((error && (error.serverMessage || error.message)) || t('view.resume.reparseFail'));
    });
    return;
  }
  const rf = e.target.closest('#foldBar [data-rf]');
  if (rf) { setResFilter(rf.dataset.rf); renderRes(); return; }
  if (e.target.closest('[data-fnew]')) { askFolderNew(); return; }
  if (e.target.closest('[data-fren]')) { askFolderRename(); return; }
  if (e.target.closest('[data-fdel]')) { askFolderDel(); return; }
  const pv = e.target.closest('[data-pv]');
  if (pv) { openPv(pv.dataset.pv); return; }
  if (e.target.closest('[data-pvclose]')) { closePv(); return; }
  if (e.target.closest('[data-pvseg]') && getPvCtx()) {
    const it0 = resById(getPvCtx().id);
    closePv();
    if (it0 && it0.realId) openSegPanel(it0.realId);
    return;
  }
  if (e.target.closest('[data-pvuse]') && getPvCtx()) {
    const it0 = resById(getPvCtx().id); if (!it0) return;
    activateResumeItem(it0);
    const pvUse = $('#pvUse');
    if (pvUse) pvUse.hidden = true;
    const ps = $('#pvSub');
    if (ps && !ps.querySelector('.pvcur')) ps.insertAdjacentHTML('beforeend', '<span class="pvcur">' + t('view.resume.atsActiveBadge') + '</span>');
    return;
  }
  const ruse = e.target.closest('[data-ruse]');
  if (ruse) {
    activateResumeItem(resById(ruse.dataset.ruse));
    return;
  }
  const rmv = e.target.closest('[data-rmove]');
  if (rmv) { askResMove(rmv.dataset.rmove); return; }
  const rrn = e.target.closest('[data-rren]');
  if (rrn) { askResRename(rrn.dataset.rren); return; }
  const rdl = e.target.closest('[data-rdel]');
  if (rdl) { askResDel(rdl.dataset.rdel); return; }
  const fpk = e.target.closest('[data-fpick]');
  if (fpk) { pickFmFolder(fpk.dataset.fpick); return; }
  if (e.target.closest('[data-fmclose]')) { closeFm(); return; }
  if (e.target.closest('#fmOk')) { confirmFmOk(); }
}

export function initEvents() {
  initFolderDrag();

  document.addEventListener('click', handleMainClick);
  document.addEventListener('click', handleResumeClick);

  $('#askClose').addEventListener('click', closeAsk);
  $('#askLater').addEventListener('click', onAskLater);
  $('#askNow').addEventListener('click', onAskNow);
  $('#askMask').addEventListener('click', (e) => { if (e.target === $('#askMask')) closeAsk(); });
  $('#delMask').addEventListener('click', (e) => { if (e.target === $('#delMask')) closeDel(); });
  $('#jobMask').addEventListener('click', (e) => { if (e.target === $('#jobMask')) closeJob(); });
  $('#fmMask').addEventListener('click', (e) => { if (e.target === $('#fmMask')) closeFm(); });
  $('#dvMask').addEventListener('click', (e) => { if (e.target === $('#dvMask')) closeDirty(); });
  // 全真面试间是整页二级界面（#riMask 是页面底色而非弹窗遮罩），禁止点击空白背景误关面试。

  const riBox = $('#riText');
  if (riBox) {
    riBox.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendRealAnswer();
      }
    });
  }

  // 「我要回答」支持按住说话：按下开录，松手（≥450ms）自动提交；短按则进入持续收音，再点一次提交。
  const askBtn = $('#riVoiceCommit');
  if (askBtn) {
    askBtn.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.pointerType !== 'mouse') {
        try { askBtn.setPointerCapture(e.pointerId); } catch (err) {}
        pressAskButton();
      }
    });
    askBtn.addEventListener('pointerup', (e) => {
      try { if (askBtn.hasPointerCapture(e.pointerId)) askBtn.releasePointerCapture(e.pointerId); } catch (err) {}
      releaseAskButton();
    });
    askBtn.addEventListener('pointercancel', () => releaseAskButton());
  }

  // #sortPop 采用 position:absolute 锚定在 .sortwrap 内随页面自然跟随，不在页面滚动时误关，
  // 避免分页平滑滚动或触控板惯性滚动把刚点开的排序菜单瞬间收起。
  window.addEventListener('resize', closeFloating);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('#authMask')?.classList.contains('on')) { closeAuthModal(false); return; }
      if ($('#avMask')?.classList.contains('on')) { closeAvatarModal(); return; }
      if (getJobCtx()) { closeJob(); return; }
      const micMenu = $('#riMicMenu');
      if (micMenu && !micMenu.hidden) { closeRoomMicMenu(); return; }
      const chatDrawer = $('#rirChatDrawer');
      if (chatDrawer && !chatDrawer.hidden) { toggleInterviewChat(); return; }
      // 进行中的实时面试不允许 Esc 误关；仅在已生成/历史报告视图允许 Esc 关闭报告。
      if (getRealInterview() && $('#riDlg')?.classList.contains('reported')) { closeRealInterview(); return; }
      closeAsk();
      closeGuard();
      closeSimilarJobs();
      closeMockPickModal();
      closeFloating();
      if ($('#clrMask').classList.contains('on')) closeClear();
    }
    if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) {
      const el = state.view === 'ats' ? '#atsQ' : state.view === 'mock' ? '#mockQ' : '#q';
      const target = $(el);
      if (target && !target.closest('[hidden]')) {
        e.preventDefault();
        setTimeout(() => { target.focus(); }, 30);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target && e.target.id === 'pgJump') {
      e.preventDefault();
      const goBtn = $('#pgGo');
      if (goBtn) goBtn.click();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const card = e.target && e.target.closest ? e.target.closest('.job[data-open], .rec-card[data-open]') : null;
    if (!card || e.target !== card) return;
    e.preventDefault();
    openJob(card.dataset.open, card);
  });

  document.addEventListener('keydown', (e) => {
    if (!getJobCtx() || e.key !== 'Tab') return;
    const list = jdFocusables();
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || !$('#jobDlg').contains(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  });

  let qTimer = 0;
  const runQuerySearch = (val) => {
    clearTimeout(qTimer);
    closeSearchSuggest();
    state.S.q = val;
    state.S.page = 1;
    syncSearchUI();
    if (state.S.tab === 'saved' || !window.LXR || !window.LXR.filterJobs) { renderJobs(); return; }
    applyServerFilters();
  };
  initSearchSuggest({
    input: $('#q'),
    host: document.querySelector('#v-jobs .search.search-main'),
    onPick: (val) => runQuerySearch(val),
  });
  $('#q').addEventListener('input', (e) => {
    state.S.q = e.target.value;
    syncSearchUI();
    clearTimeout(qTimer);
    if (state.S.tab === 'saved' || !window.LXR || !window.LXR.filterJobs) { renderJobs(); return; }
    qTimer = setTimeout(applyServerFilters, e.target.value.trim() ? 350 : 120);
  });
  $('#q').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    runQuerySearch(e.target.value);
  });
  const qGo = $('#qGo');
  if (qGo) {
    qGo.addEventListener('click', () => {
      const qi = $('#q');
      runQuerySearch(qi ? qi.value : state.S.q);
    });
  }
  const qClear = $('#qClear');
  if (qClear) {
    qClear.addEventListener('click', () => {
      const qi = $('#q');
      if (qi) {
        qi.value = '';
        try { qi.focus({ preventScroll: true }); } catch (err) {}
      }
      runQuerySearch('');
    });
  }
  const qBox = document.querySelector('.search-main');
  if (qBox) {
    qBox.addEventListener('click', (e) => {
      if (e.target.closest('button, input')) return;
      const qi = $('#q');
      if (qi) qi.focus();
    });
  }
  syncSearchUI();
  // ATS 队列卡已经退出 #v-ats（改成诊断工作台），这两个入口按存在与否绑定。
  const atsQ = $('#atsQ');
  if (atsQ) atsQ.addEventListener('input', () => { qPage.ats = { wait: 1, done: 1, off: 1, all: 1 }; renderQueue('ats'); });
  $('#mockQ').addEventListener('input', () => { qPage.mock = { wait: 1, done: 1, off: 1, all: 1 }; renderQueue('mock'); });

  $('#resetAll').addEventListener('click', () => { clearFilters(false); });
  $('#emptyReset').addEventListener('click', function () {
    if (this.dataset.act === 'q') {
      state.S.q = ''; const qi = $('#q'); if (qi) qi.value = '';
      syncSearchUI();
      state.S.page = 1;
      applyServerFilters();
      return;
    }
    state.S.tab = 'all'; clearFilters(false);
  });

  $('#sortBtn').addEventListener('click', function (e) {
    e.stopPropagation();
    $('#sortPop').classList.toggle('on');
    this.setAttribute('aria-expanded', $('#sortPop').classList.contains('on') ? 'true' : 'false');
  });

  const atsClear = $('#atsClear');
  if (atsClear) atsClear.addEventListener('click', () => { openClear('ats'); });
  $('#mockClear').addEventListener('click', () => { openClear('mock'); });
  $('#clrOk').addEventListener('click', confirmClear);
  $('#clrMask').addEventListener('click', function (e) { if (e.target === this) closeClear(); });
  $$('#clrMask [data-clrclose]').forEach((b) => { b.addEventListener('click', closeClear); });
  const gdMask = $('#gdMask');
  if (gdMask) {
    gdMask.addEventListener('click', function (e) { if (e.target === this) closeGuard(); });
  }
  const similarMask = $('#similarMask');
  if (similarMask) {
    similarMask.addEventListener('click', function (e) { if (e.target === this) closeSimilarJobs(); });
  }
  const mockPickMask = $('#mockPickMask');
  if (mockPickMask) {
    mockPickMask.addEventListener('click', function (e) { if (e.target === this) closeMockPickModal(); });
  }

  $('#btnRefresh').addEventListener('click', function () {
    const svg = this.querySelector('svg');
    svg.style.transition = 'transform .55s'; svg.style.transform = 'rotate(360deg)';
    toast(t('ui.refreshingPage'));
    setTimeout(() => { location.reload(); }, 480);
  });
  const jobsRetry = $('#jobsRetry');
  if (jobsRetry) jobsRetry.addEventListener('click', () => { location.reload(); });

  const dz = $('#dropZone');
  if (dz) {
    const triggerDropUpload = () => {
      if (!canUploadInCurrentFolder()) {
        toast(t('view.resume.uploadBlocked'));
        return;
      }
      $('#upFile').click();
    };
    dz.addEventListener('click', triggerDropUpload);
    dz.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); triggerDropUpload(); }
    });
    ['dragenter', 'dragover'].forEach((ev) => {
      dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drop'); });
    });
    ['dragleave', 'dragend'].forEach((ev) => {
      dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drop'); });
    });
    dz.addEventListener('drop', (e) => {
      e.preventDefault(); dz.classList.remove('drop');
      if (!canUploadInCurrentFolder()) {
        toast(t('view.resume.uploadBlocked'));
        return;
      }
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) upRun(f.name, f);
    });
  }
  $('#pvMask').addEventListener('click', function (e) { if (e.target === this) closePv(); });
  $('#btnLogout').addEventListener('click', () => {
    if (isGuestSession()) {
      openAuthModal(t('auth.reason.syncAccount'));
      return;
    }
    if (window.LXR && typeof window.LXR.signOut === 'function') {
      window.LXR.signOut('/login');
      return;
    }
    try { localStorage.removeItem('liorvix.auth.session.v1'); } catch (e) {}
    location.href = '/login';
  });

  document.addEventListener('input', (e) => { handleCompanyPageInput(e); });
  document.addEventListener('change', (e) => { handleCompanyPageInput(e); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && getPvCtx()) { closePv(); return; }
  });
}
