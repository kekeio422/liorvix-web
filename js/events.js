// Global click, input, keyboard, scroll, and modal event bindings for the workspace.
import {
  state, hooks, K_SET, K_REAL_ATS, K_RES_CUR, PER, PPL, SORTS, lsGet, lsSet, resById, isGuestSession,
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
  getJobCtx, jdFocusables, openJob, closeJob, reloadJobDetail,
  openSimilarJobs, closeSimilarJobs, getCachedSimilarJob,
} from './detail.js';
import { loadAts, loadMock, loadResume, peekAts, peekMock, peekResume, peekResumeSeg } from './lazy-modules.js';
import { upRun } from './me.js';
import { handleRecClick, closeRecommendations } from './jobs-recommend.js';
import { t } from './i18n-mod.js';

const runAts = (fn) => { const m = peekAts(); return m ? fn(m) : loadAts().then(fn); };
const runMock = (fn) => { const m = peekMock(); return m ? fn(m) : loadMock().then(fn); };
const runResume = (fn) => { const m = peekResume(); return m ? fn(m) : loadResume().then(fn); };

function closeAtsExportMenus(exceptWrap) {
  document.querySelectorAll('.atsx-expwrap.is-open').forEach((wrap) => {
    if (exceptWrap && wrap === exceptWrap) return;
    wrap.classList.remove('is-open');
    const btn = wrap.querySelector('[data-ats-export-menu]');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    const menu = wrap.querySelector('.atsx-expmenu');
    if (menu) menu.hidden = true;
  });
}

function closeFloating() {
  const sp = $('#sortPop');
  if (sp && sp.classList.contains('on')) sp.classList.remove('on');
  const sb = $('#sortBtn');
  if (sb) sb.setAttribute('aria-expanded', 'false');
  closeAtsExportMenus();
}

function handleMainClick(e) {
  if (!e.target.closest('.atsx-expwrap')) closeAtsExportMenus();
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
      runAts(({ ats }) => ats.startOpt(card.k));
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
    const box = document.getElementById(qt === 'ats' ? 'atsBox' : 'mockBox');
    if (box && box.getBoundingClientRect().top < 24) {
      window.scrollTo({ top: Math.max(0, box.offsetTop - 24), behavior: 'smooth' });
    }
    return;
  }
  if (e.target.closest('#fMore')) { S.chipsAll = !S.chipsAll; renderJobs(); return; }
  if (e.target.closest('#fEdit')) { openFilters(); return; }
  const qfDomain = e.target.closest('[data-qf-domain]');
  if (qfDomain) { openFilters({ specialtyDomain: qfDomain.dataset.qfDomain }); return; }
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
  if (qpg && !qpg.disabled) {
    const pt = qpg.dataset.qpage;
    const sg2 = qTab[pt] || 'wait';
    const exact = parseInt(qpg.dataset.p, 10);
    if (Number.isFinite(exact) && exact >= 1) {
      if (qPage[pt][sg2] === exact) return;
      qPage[pt][sg2] = exact;
    } else {
      const pd = parseInt(qpg.dataset.pd, 10) || 0;
      qPage[pt][sg2] = (qPage[pt][sg2] || 1) + pd;
    }
    renderQueue(pt);
    const box2 = document.getElementById(pt === 'ats' ? 'atsBox' : 'mockBox');
    if (box2 && box2.getBoundingClientRect().top < 24) {
      window.scrollTo({ top: Math.max(0, box2.offsetTop - 24), behavior: 'smooth' });
    }
    return;
  }
  const amNow = peekAts();
  if (amNow && amNow.atsWorkspace.handleAtsWorkspaceClick(e)) return;
  if (amNow && amNow.atsDashboard.handleAtsDashClick(e)) return;
  const mmNow = peekMock();
  if (mmNow && mmNow.mockSetup.handleMockSetupClick(e)) return;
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
      if (mmNow) mmNow.mockSetup.closeMockPickModal();
      openCompanyPage(coName);
    }
    return;
  }
  if (e.target.closest('[data-ats-cancel]')) { if (amNow) amNow.ats.cancelRealOpt(); return; }
  if (e.target.closest('[data-ats-score]')) { if (amNow) amNow.ats.runAtsScore(); return; }
  const atsToMock = e.target.closest('[data-ats-to-mock]');
  if (atsToMock) {
    const mk = String(atsToMock.dataset.atsToMock || '').trim();
    const curOpt = amNow ? amNow.ats.getAtsOpt() : null;
    if (mk && curOpt && curOpt.j && Number(curOpt.j.id) > 0) {
      if (!state.matchCards[mk]) state.matchCards[mk] = Object.assign({}, curOpt.j, { id: String(curOpt.j.id) });
      if (window.LXR && window.LXR.idByKey && !window.LXR.idByKey.get(mk)) {
        window.LXR.idByKey.set(mk, String(curOpt.j.id));
      }
    }
    if (curOpt && amNow) amNow.ats.closeRunner('ats');
    if (mk) startMockJob(mk, { skipGuard: true });
    else go('mock');
    return;
  }
  const atsExpMenu = e.target.closest('[data-ats-export-menu]');
  if (atsExpMenu) {
    if (atsExpMenu.disabled) return;
    const wrap = atsExpMenu.closest('.atsx-expwrap');
    const menu = wrap && wrap.querySelector('.atsx-expmenu');
    if (wrap && menu) {
      const nextOpen = !wrap.classList.contains('is-open');
      closeAtsExportMenus(wrap);
      wrap.classList.toggle('is-open', nextOpen);
      atsExpMenu.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      menu.hidden = !nextOpen;
    }
    return;
  }
  const atsExp = e.target.closest('[data-ats-export]');
  if (atsExp) {
    const scopeWrap = atsExp.closest('[data-ats-export-scope]');
    const scope = scopeWrap ? (scopeWrap.dataset.atsExportScope || '') : '';
    closeAtsExportMenus();
    if (amNow) amNow.ats.exportCurrentAts(atsExp.dataset.atsExport, scope);
    return;
  }
  const cvtTab = e.target.closest('[data-atsx-tab]');
  if (cvtTab) { if (amNow) amNow.ats.setCompareTab(cvtTab.dataset.atsxTab); return; }
  const cvtScope = e.target.closest('[data-atsx-scope]');
  if (cvtScope) { if (amNow) amNow.ats.setCompareScope(cvtScope.dataset.atsxScope); return; }
  const cvtSec = e.target.closest('[data-atsx-sec]');
  if (cvtSec) { if (amNow) amNow.ats.setCompareSection(cvtSec.dataset.atsxSec); return; }
  const cvtBulk = e.target.closest('[data-atsx-bulk]');
  if (cvtBulk) {
    if (amNow) amNow.ats.setAllAcceptance(cvtBulk.dataset.atsxBulk);
    return;
  }
  const cvmod = e.target.closest('[data-cvmod]');
  if (cvmod) {
    if (cvmod.disabled) return;
    if (amNow) amNow.ats.setModuleAcceptance(parseInt(cvmod.dataset.cvmod, 10), cvmod.dataset.cvmodmode);
    return;
  }
  const cvSet = e.target.closest('[data-cvh-set]');
  if (cvSet) {
    const rawId = cvSet.dataset.cvhId != null ? cvSet.dataset.cvhId : cvSet.dataset.cvh;
    if (amNow) amNow.ats.setChangeAcceptance(parseInt(rawId, 10), cvSet.dataset.cvhSet === 'accept');
    return;
  }
  const cvt = e.target.closest('[data-cvh]');
  if (cvt) { if (amNow) amNow.ats.toggleChange(parseInt(cvt.dataset.cvh, 10)); return; }
  if (e.target.closest('[data-dvclose]')) { if (amNow) amNow.atsExit.closeDirty(); return; }
  if (e.target.closest('[data-dvkeep]')) { if (amNow) amNow.atsExit.keepOrigOpt(); return; }
  if (e.target.closest('[data-dvsave]')) { if (amNow) { amNow.atsExit.closeDirty(); if (amNow.ats.getAtsOpt() && amNow.ats.getAtsOpt().real) amNow.ats.saveRealOpt(); } return; }
  if (e.target.closest('[data-cvdiscard]')) { if (amNow) amNow.atsExit.discardOpt(); return; }
  if (e.target.closest('[data-cvsave]')) { if (amNow && amNow.ats.getAtsOpt() && amNow.ats.getAtsOpt().real) amNow.ats.saveRealOpt(); return; }
  const atsOpenRes = e.target.closest('[data-ats-open-resume-opt]');
  if (atsOpenRes) {
    if (typeof hooks.openResumeAtsOpt === 'function') hooks.openResumeAtsOpt(atsOpenRes.dataset.atsOpenResumeOpt);
    else go('resume');
    return;
  }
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
      if (ats.classList.contains('done')) { go('ats'); runAts(({ ats: a }) => a.openRunner('ats', ak)); }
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
      toggleSaved(ctxS.k, null, ctxS.id);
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
    if (mmNow) mmNow.mockSetup.closeMockPickModal();
    requireAuth({ type: 'ats', k: jdAtsK }, t('auth.reason.atsJob'), () => {
      if (act === 'view' || isDone('ats', jdAtsK)) {
        if (state.realAts[jdAtsK] && state.realAts[jdAtsK].data) { go('ats'); runAts(({ ats: a }) => a.openRunner('ats', jdAtsK)); return; }
        if (histId) {
          runAts(({ ats: a, atsWorkspace }) => {
            const hit = (atsWorkspace.getAtsHistoryState().items || []).find((x) => String(x && x.id) === String(histId));
            if (hit) { go('ats'); a.openHistoryOpt(hit); }
            else a.startOpt(jdAtsK);
          });
          return;
        }
        runAts(({ ats: a }) => a.startOpt(jdAtsK));
        return;
      }
      if (tone === 'wait' || tone === 'run') { runAts(({ ats: a }) => a.startOpt(jdAtsK)); return; }
      openAsk('ats', jdAtsK);
    });
    return;
  }
  const jdMockBtn = e.target.closest('[data-jdmock], [data-jdmock-intel]');
  if (jdMockBtn) {
    const ctxM = getJobCtx();
    if (!ctxM || !ctxM.k) return;
    const jdMockK = ctxM.k;
    const mTone = jdMockBtn.dataset.jdmockTone || 'none';
    closeJob();
    if (mmNow) mmNow.mockSetup.closeMockPickModal();
    requireAuth({ type: 'mock', k: jdMockK }, t('auth.reason.mockJob'), () => {
      if (mTone === 'done' || mTone === 'wait' || mTone === 'run' || isDone('mock', jdMockK)) { startMockJob(jdMockK); }
      else openAsk('mock', jdMockK);
    });
    return;
  }
  if (e.target.closest('[data-jdresume]')) { closeJob(); if (mmNow) mmNow.mockSetup.closeMockPickModal(); go('resume'); return; }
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
    if (mmNow) mmNow.mockSetup.closeMockPickModal();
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
        runAts(({ ats: a }) => a.openRunner('ats', mk));
        return;
      }
      if (histId) {
        runAts(({ ats: a, atsWorkspace }) => {
          const hit = (atsWorkspace.getAtsHistoryState().items || []).find((x) => String(x && x.id) === String(histId));
          if (hit) { go('ats'); a.openHistoryOpt(hit); }
          else a.startOpt(mk);
        });
        return;
      }
    }
    runAts(({ ats: a }) => a.startOpt(mk));
    return;
  }

  const run = e.target.closest('[data-run]');
  if (run) {
    const rt = run.dataset.run, rk = run.dataset.k;
    if (offJobs.has(rk) && !isDone(rt, rk)) { toast(t('jobs.card.offlineNoRun')); return; }
    if (rt === 'ats') {
      if (isDone('ats', rk) && state.realAts[rk] && state.realAts[rk].data) { go('ats'); runAts(({ ats: a }) => a.openRunner('ats', rk)); }
      else runAts(({ ats: a }) => a.startOpt(rk));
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
      runAts(({ ats: a }) => a.startOpt(rrK));
    }
    return;
  }

  const diagBtn = e.target.closest('[data-ats-diag-k]');
  if (diagBtn) {
    const dk = diagBtn.dataset.atsDiagK || '';
    if (dk) runAts(({ atsDashboard }) => atsDashboard.openAtsDetailForJob(dk));
    return;
  }

  if (e.target.closest('[data-ats-back-queue]')) {
    if (!amNow) return;
    const optNow = amNow.ats.getAtsOpt();
    if (optNow && optNow.dirty) {
      amNow.atsExit.requestExit('ats');
      return;
    }
    amNow.atsExit.requestExit('ats');
    amNow.atsDashboard.closeAtsDetail();
    return;
  }

  const back = e.target.closest('[data-back]');
  if (back) {
    const btype = back.dataset.back;
    if (btype === 'ats' && amNow) {
      const optNow = amNow.ats.getAtsOpt();
      if (optNow && !(optNow.saved && optNow.dirty)) {
        amNow.atsDashboard.openAtsDetailFromRunner(optNow);
      }
    }
    runAts(({ atsExit }) => atsExit.requestExit(btype));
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
  if (riStart) { runMock(({ mock }) => mock.openRealInterview(riStart.dataset.ristart || riStart.dataset.k || state.runCtx.mock)); return; }
  if (e.target.closest('[data-riclose]') || e.target.closest('[data-ri-back]')) { if (mmNow) mmNow.mock.closeRealInterview(); return; }
  if (e.target.closest('[data-riagain]')) {
    if (!mmNow) return;
    const curRi = mmNow.mock.getRealInterview();
    const riCfg = curRi && curRi.launchCfg ? curRi.launchCfg : null;
    const riK = curRi && curRi.k ? curRi.k : null;
    mmNow.mock.closeRealInterview();
    if (riCfg) mmNow.mock.startConfiguredMock(riCfg);
    else if (riK) mmNow.mock.openRealInterview(riK);
    return;
  }
  if (e.target.closest('#riSend')) { if (mmNow) mmNow.mock.sendRealAnswer(); return; }
  if (e.target.closest('[data-ri-commit]')) { if (mmNow) mmNow.mock.clickAskButton(); return; }
  if (e.target.closest('[data-ri-interrupt]')) { if (mmNow) mmNow.mock.interruptInterviewer(); return; }
  if (e.target.closest('[data-ri-mute]')) { if (mmNow) mmNow.mock.toggleMockMute(); return; }
  if (e.target.closest('[data-ri-mic-menu]')) { if (mmNow) mmNow.mock.toggleRoomMicMenu(); return; }
  const micPick = e.target.closest('[data-ri-mic-pick]');
  if (micPick) { if (mmNow) mmNow.mock.pickRoomMicDevice(micPick.dataset.riMicPick || ''); return; }
  if (!e.target.closest('.rir-micwrap') && mmNow) mmNow.mock.closeRoomMicMenu();
  if (e.target.closest('[data-ri-cam]')) { if (mmNow) mmNow.mock.toggleInterviewCam(); return; }
  if (e.target.closest('[data-ri-pause]')) { if (mmNow) mmNow.mock.toggleInterviewPause(); return; }
  if (e.target.closest('[data-ri-skip]')) { if (mmNow) mmNow.mock.skipCurrentQuestion(); return; }
  if (e.target.closest('[data-ri-subtoggle]')) { if (mmNow) mmNow.mock.toggleSubtitle(); return; }
  if (e.target.closest('[data-ri-chat]') || e.target.closest('[data-ri-chat-close]')) { if (mmNow) mmNow.mock.toggleInterviewChat(); return; }
  if (e.target.closest('[data-ri-nextround]')) { if (mmNow) mmNow.mock.nextGauntletRound(); return; }
  if (e.target.closest('[data-riend]')) { if (mmNow) mmNow.mock.endRealInterview(); return; }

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
  runResume(({ resume }) => resume.renderRes());
  toast(t('view.resume.activeToast', { name: it.name }));
  if (it.realId && window.LXR && typeof window.LXR.setActiveResume === 'function') {
    window.LXR.setActiveResume(it.realId).then(() => {
      runResume(({ resume }) => resume.renderRes());
    }).catch((error) => {
      toast((error && (error.serverMessage || error.message)) || t('view.resume.activeFail'));
    });
  }
}

function handleResumeClick(e) {
  const segNow = peekResumeSeg();
  if (segNow && segNow.handleSegPanelClick(e)) return;
  const rmNow = peekResume();
  if (e.target.closest('[data-res-upload-blocked]')) {
    toast(t('view.resume.uploadBlocked'));
    return;
  }
  if (e.target.closest('[data-res-upload]')) {
    runResume(({ resume }) => {
      if (!resume.canUploadInCurrentFolder()) {
        toast(t('view.resume.uploadBlocked'));
        return;
      }
      const inp = $('#upFile');
      if (inp) inp.click();
    });
    return;
  }
  const openOpt = e.target.closest('[data-res-open-opt]');
  if (openOpt) { runResume(({ resume }) => resume.openAtsOptCompare(openOpt.dataset.resOpenOpt)); return; }
  const expOpt = e.target.closest('[data-res-export-opt]');
  if (expOpt) { runResume(({ resume }) => resume.exportAtsOptItem(expOpt.dataset.resExportOpt, expOpt)); return; }
  const atsSub = e.target.closest('[data-res-ats-sub]');
  if (atsSub) { runResume(({ resume }) => resume.setResAtsSub(atsSub.dataset.resAtsSub)); return; }
  if (e.target.closest('[data-res-go-ats]')) { go('ats'); return; }
  if (e.target.closest('[data-res-opt-more]')) { runAts(({ atsWorkspace }) => atsWorkspace.loadMoreAtsHistory()); return; }
  const rconfirm = e.target.closest('[data-rconfirm]');
  if (rconfirm) { runResume(({ resumeSeg }) => resumeSeg.openSegPanel(rconfirm.dataset.rconfirm)); return; }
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
      runResume(({ resume }) => resume.renderRes());
      toast(t('view.resume.reparseStarted'));
      if (window.LXR.waitForResume) {
        return window.LXR.waitForResume(rid).then((res) => {
          return window.LXR.resumes().then(() => {
            runResume(({ resume, resumeSeg }) => {
              resume.renderRes();
              if (res && (res.processing_status === 'needs_confirmation' || res.segmentation_confirmed !== true)) {
                resumeSeg.openSegPanel(rid);
              }
            });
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
  if (rf) { runResume(({ resume }) => { resume.setResFilter(rf.dataset.rf); resume.renderRes(); }); return; }
  if (e.target.closest('[data-fnew]')) { runResume(({ resume }) => resume.askFolderNew()); return; }
  if (e.target.closest('[data-fren]')) { runResume(({ resume }) => resume.askFolderRename()); return; }
  if (e.target.closest('[data-fdel]')) { runResume(({ resume }) => resume.askFolderDel()); return; }
  const pv = e.target.closest('[data-pv]');
  if (pv) { runResume(({ resume }) => resume.openPv(pv.dataset.pv)); return; }
  if (e.target.closest('[data-pvclose]')) { if (rmNow) rmNow.resume.closePv(); return; }
  if (e.target.closest('[data-pv-opt-compare]') && rmNow && rmNow.resume.getPvCtx()) {
    const optId = rmNow.resume.getPvCtx().optId;
    rmNow.resume.closePv();
    if (optId) rmNow.resume.openAtsOptCompare(optId);
    return;
  }
  const pvOptDocx = e.target.closest('[data-pv-opt-docx]');
  if (pvOptDocx && rmNow) { rmNow.resume.exportPvOpt('docx', pvOptDocx); return; }
  if (e.target.closest('[data-pv-opt-pdf]') && rmNow) { rmNow.resume.exportPvOpt('pdf'); return; }
  if (e.target.closest('[data-pv-opt-copy]') && rmNow) { rmNow.resume.exportPvOpt('copy'); return; }
  if (e.target.closest('[data-pvseg]') && rmNow && rmNow.resume.getPvCtx()) {
    const it0 = resById(rmNow.resume.getPvCtx().id);
    rmNow.resume.closePv();
    if (it0 && it0.realId) rmNow.resumeSeg.openSegPanel(it0.realId);
    return;
  }
  if (e.target.closest('[data-pvuse]') && rmNow && rmNow.resume.getPvCtx()) {
    const it0 = resById(rmNow.resume.getPvCtx().id); if (!it0) return;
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
  if (rmv) { runResume(({ resume }) => resume.askResMove(rmv.dataset.rmove)); return; }
  const rrn = e.target.closest('[data-rren]');
  if (rrn) { runResume(({ resume }) => resume.askResRename(rrn.dataset.rren)); return; }
  const rdl = e.target.closest('[data-rdel]');
  if (rdl) { runResume(({ resume }) => resume.askResDel(rdl.dataset.rdel)); return; }
  const fpk = e.target.closest('[data-fpick]');
  if (fpk) { if (rmNow) rmNow.resume.pickFmFolder(fpk.dataset.fpick); return; }
  if (e.target.closest('[data-fmclose]')) { if (rmNow) rmNow.resume.closeFm(); return; }
  if (e.target.closest('#fmOk')) { if (rmNow) rmNow.resume.confirmFmOk(); }
}

export function initEvents() {
  document.addEventListener('click', handleMainClick);
  document.addEventListener('click', handleResumeClick);

  $('#askClose').addEventListener('click', closeAsk);
  $('#askLater').addEventListener('click', onAskLater);
  $('#askNow').addEventListener('click', onAskNow);
  $('#askMask').addEventListener('click', (e) => { if (e.target === $('#askMask')) closeAsk(); });
  $('#delMask').addEventListener('click', (e) => { if (e.target === $('#delMask')) closeDel(); });
  $('#jobMask').addEventListener('click', (e) => { if (e.target === $('#jobMask')) closeJob(); });
  $('#fmMask').addEventListener('click', (e) => { const rm = peekResume(); if (e.target === $('#fmMask') && rm) rm.resume.closeFm(); });
  $('#dvMask').addEventListener('click', (e) => { const am = peekAts(); if (e.target === $('#dvMask') && am) am.atsExit.closeDirty(); });
  // 全真面试间是整页二级界面（#riMask 是页面底色而非弹窗遮罩），禁止点击空白背景误关面试。

  const riBox = $('#riText');
  if (riBox) {
    riBox.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        const mm = peekMock();
        if (mm) mm.mock.sendRealAnswer();
      }
    });
  }

  // 「我要回答」支持按住说话：按下开录，松手（≥450ms）自动提交；短按则进入持续收音，再点一次提交。
  const askBtn = $('#riVoiceCommit');
  if (askBtn) {
    askBtn.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.pointerType !== 'mouse') {
        try { askBtn.setPointerCapture(e.pointerId); } catch (err) {}
        const mm = peekMock();
        if (mm) mm.mock.pressAskButton();
      }
    });
    askBtn.addEventListener('pointerup', (e) => {
      try { if (askBtn.hasPointerCapture(e.pointerId)) askBtn.releasePointerCapture(e.pointerId); } catch (err) {}
      const mm = peekMock();
      if (mm) mm.mock.releaseAskButton();
    });
    askBtn.addEventListener('pointercancel', () => {
      const mm = peekMock();
      if (mm) mm.mock.releaseAskButton();
    });
  }

  // #sortPop 采用 position:absolute 锚定在 .sortwrap 内随页面自然跟随，不在页面滚动时误关，
  // 避免分页平滑滚动或触控板惯性滚动把刚点开的排序菜单瞬间收起。
  window.addEventListener('resize', closeFloating);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('#authMask')?.classList.contains('on')) { closeAuthModal(false); return; }
      if ($('#avMask')?.classList.contains('on')) { closeAvatarModal(); return; }
      if (getJobCtx()) { closeJob(); return; }
      const mm = peekMock();
      const micMenu = $('#riMicMenu');
      if (micMenu && !micMenu.hidden && mm) { mm.mock.closeRoomMicMenu(); return; }
      const chatDrawer = $('#rirChatDrawer');
      if (chatDrawer && !chatDrawer.hidden && mm) { mm.mock.toggleInterviewChat(); return; }
      // 进行中的实时面试不允许 Esc 误关；仅在已生成/历史报告视图允许 Esc 关闭报告。
      if (mm && mm.mock.getRealInterview() && $('#riDlg')?.classList.contains('reported')) { mm.mock.closeRealInterview(); return; }
      closeAsk();
      closeGuard();
      closeSimilarJobs();
      if (mm) mm.mockSetup.closeMockPickModal();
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
    mockPickMask.addEventListener('click', function (e) {
      const mm = peekMock();
      if (e.target === this && mm) mm.mockSetup.closeMockPickModal();
    });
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
      runResume(({ resume }) => {
        if (!resume.canUploadInCurrentFolder()) {
          toast(t('view.resume.uploadBlocked'));
          return;
        }
        $('#upFile').click();
      });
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
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      runResume(({ resume }) => {
        if (!resume.canUploadInCurrentFolder()) {
          toast(t('view.resume.uploadBlocked'));
          return;
        }
        if (f) upRun(f.name, f);
      });
    });
  }
  $('#pvMask').addEventListener('click', function (e) {
    const rm = peekResume();
    if (e.target === this && rm) rm.resume.closePv();
  });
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
    const rm = peekResume();
    if (e.key === 'Escape' && rm && rm.resume.getPvCtx()) { rm.resume.closePv(); return; }
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's' && state.view === 'ats') {
      const am = peekAts();
      const opt = am ? am.ats.getAtsOpt() : null;
      if (opt && opt.real && opt.optimizationId && !opt.saving && (!opt.saved || opt.dirty)) {
        e.preventDefault();
        am.ats.saveRealOpt();
      }
    }
  });
}
