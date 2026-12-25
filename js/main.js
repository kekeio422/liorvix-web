// Native ES Module entrypoint: wires cross-module hooks, binds UI events, syncs bridge & storage, and boots workspace.
import {
  state, hooks, K_ATS, K_MOCK, K_MOCK_DISMISSED, K_SAVED, K_OPT, K_REAL_ATS, K_OFF, K_OFF_IDS, K_RES, K_RES_CUR,
  lsGet, lsSet, setJobs, replaceSet, loadVocab, buildDims, applyBridgeFavorites,
  applyCredits, applyBridgeResumes, resetList, loadFilters, hasServerFilterSelection, serverSortOf,
  isGuestSession, guestShuffle, resetUserRuntimeState,
} from './state.js';
import { $, go, toast, renderPoints, initTheme, initSidebar, applyMini, initSet, syncThemeControls, LAST_VIEW_KEY } from './ui.js';
import { initMobileNav, isMobileDesktopOnlyView } from './mobile-nav.js';
import { t, onLocaleChange, mountSwitchers, applyDom } from './i18n-mod.js';
import { paintBadges, renderQueue, toggleSaved, isDone, enqueueAtsOptimizedToMock, healNumericQueueKeys } from './queue.js';
import { openAsk, startMockJob } from './queue-modals.js';
import {
  initAuthModal, openAuthModal, savePendingAction, resumePendingAction,
  PROTECTED_VIEWS, VIEW_AUTH_REASONS,
} from './auth-modal.js';
import { initOnboarding, maybeShowOnboarding } from './onboarding.js';
import {
  syncVisaUI, jobsHash,
  parseJobsHash, applyHashFilters, applyServerFilters, activeFilters,
} from './filters.js';
import { renderJobs, scheduleSkeleton, clearSkeleton, cancelPageFetch, syncJobsLoadingUI } from './jobs.js';
import { openCompanyPage, parseCompanyHash, renderCompanyPage } from './company-page.js';
import { initFilterDock, rebuildFilterDrawer } from './filter-dock.js';
import { startOpt, openRunner } from './ats.js';
import { startCustomOpt, openHistoryOpt, refreshAtsCompareView, getAtsVersion } from './ats.js';
import { bindAtsWorkspaceInputs, getAtsHistoryState, refreshAtsHistory, syncAtsFavoriteOption } from './ats-workspace.js';
import { renderAtsView, bindDiagSelectEvents, openAtsForJobTarget } from './ats-dashboard.js';
import { bindAtsEmpty } from './ats-empty.js';
import {
  renderMockRunner,
  startConfiguredMock,
  openHistoryInterview,
  closeRealInterview,
  getResumableInterview,
  resumeSavedInterview,
  finishSavedInterview,
  discardSavedInterview,
} from './mock.js';
import { ensureMockSetupLoaded, bindMockSetupInputs, stopPreflightMedia, selectMockJob, getMockHistoryItems, onAtsHistoryUpdatedForMock, refreshMockHistory } from './mock-setup.js';
import { refreshJobDialogActions, getJobCtx, reloadJobDetail } from './detail.js';
import { renderRes } from './resume.js';
import {
  meData, applyBridgeProfile, paintMe, syncMeCard, saveParsedProfile, applyResumeFilters, initMe,
} from './me.js';
import {
  maybeAutoPrefillFromResume, openRecommendations, closeRecommendations, markPrefillTouched,
  resetPrefillRuntime, syncRecVisibility, renderRecommendationsPanel, isRecommendationsOpen,
} from './jobs-recommend.js';
import { initEvents } from './events.js';
import { initSelects } from './select.js';

if (window.LXR) window.LXR._moduleEntry = true;

hooks.toast = toast;
hooks.go = go;
hooks.guardView = (v) => {
  if (isMobileDesktopOnlyView(v)) return true;
  if (!PROTECTED_VIEWS.has(v)) return true;
  const authMe = window.LXR && window.LXR.authMe;
  if (authMe && authMe.authenticated === false) {
    savePendingAction({ type: 'view', view: v });
    openAuthModal(VIEW_AUTH_REASONS[v]);
    return false;
  }
  return true;
};
hooks.setJobsTab = (targetTab) => {
  const nextTab = targetTab === 'saved' ? 'saved' : 'all';
  if (nextTab === 'saved' && isGuestSession()) {
    savePendingAction({ type: 'saved_tab' });
    openAuthModal(t('auth.reason.savedTab'));
    return;
  }
  const S = state.S;
  const alreadyJobs = state.view === 'jobs';
  const wasSameTab = alreadyJobs && S.tab === nextTab;
  closeRecommendations(true);
  if (!alreadyJobs) go('jobs');
  const prevTab = S.tab;
  if (prevTab !== nextTab) { S.tab = nextTab; S.page = 1; }
  if (nextTab === 'saved' && window.LXR && typeof window.LXR.favorites === 'function') {
    const idsN = window.LXR.favoriteIds ? window.LXR.favoriteIds.size : 0;
    const jobsN = Array.isArray(window.LXR.favoriteJobs) ? window.LXR.favoriteJobs.length : 0;
    if (!window.LXR.favoritesReady || (idsN > 0 && jobsN === 0)) window.LXR.favorites();
  }
  const curServerSort = String((window.LXR && window.LXR.filters && window.LXR.filters.sort) || '');
  const needSync = S.q.trim() !== String((window.LXR && window.LXR.query) || '').trim()
    || serverSortOf(S.sort) !== curServerSort;
  if (nextTab === 'all' && prevTab === 'saved' && window.LXR && window.LXR.filterJobs && needSync) {
    applyServerFilters();
  } else {
    renderJobs();
  }
  if (wasSameTab) window.scrollTo({ top: 0, behavior: 'smooth' });
};
hooks.renderPoints = renderPoints;
hooks.renderQueue = renderQueue;
hooks.renderRes = renderRes;
hooks.jobsHash = jobsHash;
hooks.renderJobs = renderJobs;
hooks.syncJobsLoadingUI = syncJobsLoadingUI;
hooks.scheduleSkeleton = scheduleSkeleton;
hooks.clearSkeleton = clearSkeleton;
hooks.cancelPageFetch = cancelPageFetch;
hooks.markPrefillTouched = markPrefillTouched;
hooks.syncRecVisibility = syncRecVisibility;
hooks.isRecOpen = isRecommendationsOpen;
hooks.renderRecPanel = renderRecommendationsPanel;
hooks.startOpt = startOpt;
hooks.openRunner = openRunner;
hooks.renderAtsWorkspace = renderAtsView;
hooks.renderAtsDiag = renderAtsView;
hooks.atsHistoryItems = () => getAtsHistoryState().items;
hooks.mockHistoryItems = () => getMockHistoryItems();
hooks.refreshJobDialog = refreshJobDialogActions;
hooks.ensureAtsHistory = () => {
  if (isGuestSession()) return;
  const hist = getAtsHistoryState();
  if (!hist.loaded && !hist.loading) {
    refreshAtsHistory().then(() => { if (state.view === 'me') paintMe(); }).catch(() => {});
  }
};
let mockHistoryRequested = false;
hooks.ensureMockHistory = () => {
  if (isGuestSession() || mockHistoryRequested) return;
  mockHistoryRequested = true;
  refreshMockHistory().then(() => { if (state.view === 'me') paintMe(); }).catch(() => { mockHistoryRequested = false; });
};
hooks.startCustomOpt = startCustomOpt;
hooks.openHistoryOpt = openHistoryOpt;
hooks.getCurrentAtsVersion = getAtsVersion;
hooks.openAtsForMockTarget = openAtsForJobTarget;
hooks.onAtsHistoryUpdated = onAtsHistoryUpdatedForMock;
hooks.renderAtsRunner = refreshAtsCompareView;
hooks.renderMockEntry = renderMockRunner;
hooks.renderMockSetup = ensureMockSetupLoaded;
hooks.selectMockJob = selectMockJob;
hooks.startConfiguredMock = startConfiguredMock;
hooks.openHistoryInterview = openHistoryInterview;
hooks.getResumableInterview = getResumableInterview;
hooks.resumeSavedInterview = resumeSavedInterview;
hooks.finishSavedInterview = finishSavedInterview;
hooks.discardSavedInterview = discardSavedInterview;
hooks.cleanupMock = () => { stopPreflightMedia(); closeRealInterview(); };
hooks.meData = meData;
hooks.paintMe = paintMe;
hooks.syncMeCard = syncMeCard;
hooks.saveParsedProfile = saveParsedProfile;
hooks.applyResumeFilters = applyResumeFilters;

initTheme();
initSidebar();
initMobileNav();
initEvents();
initSelects();
initFilterDock();
bindAtsWorkspaceInputs();
bindDiagSelectEvents();
bindAtsEmpty();
bindMockSetupInputs();
window.addEventListener('beforeunload', () => { stopPreflightMedia(); closeRealInterview(); });

function resumeHandlers() {
  return {
    toggleSaved: (k, id) => toggleSaved(k, null, id),
    openAts: (k) => {
      if (isDone('ats', k)) { go('ats'); openRunner('ats', k); }
      else openAsk('ats', k);
    },
    openMock: (k) => {
      if (isDone('mock', k)) { startMockJob(k); }
      else openAsk('mock', k);
    },
    openRecommendations: () => openRecommendations(),
    openSavedTab: () => { if (typeof hooks.setJobsTab === 'function') hooks.setJobsTab('saved'); },
    unlockJobs: () => {
      if (window.LXR && window.LXR.refreshJobs) {
        window.LXR.refreshJobs().then(() => renderJobs()).catch(() => {});
      }
    },
  };
}

let postAuthChecksDone = false;
function runPostAuthHooks() {
  if (isGuestSession()) return;
  const lxr = window.LXR;
  if (!lxr) return;
  if (lxr.jobsReady && !postAuthChecksDone && (lxr.resumesReady || lxr.authMe?.authenticated)) {
    postAuthChecksDone = true;
    resumePendingAction(resumeHandlers());
    maybeShowOnboarding();
  }
}

initAuthModal(() => {
  postAuthChecksDone = false;
  refreshBridgeState('data');
  runPostAuthHooks();
});
if (window.LXR) {
  window.LXR.onAuthRequired = () => openAuthModal(t('auth.reason.expired'));
}
initOnboarding();

let resumeAutoApplied = false;

function shouldAutoResume() {
  if (resumeAutoApplied) return false;
  if (!window.LXR || !window.LXR.profile) return false;
  try {
    if (!localStorage.getItem('liorvix.auth.session.v1')) return false;
  } catch (e) {
    return false;
  }
  if (!state.meState || !state.meState.parsed) return false;
  const items = window.LXR.resumeItems || [];
  if (!items.some((item) => item && item.confirmed)) return false;
  if (location.hash.indexOf('#jobs?') === 0) return false;
  if (state.S.q.trim() || state.S.country.length || state.S.state.length || state.S.func.length
    || state.S.kind.length || state.S.band.length || state.S.posted) return false;
  return true;
}

function stampOf() {
  return [K_ATS, K_MOCK, K_MOCK_DISMISSED, K_SAVED, K_OPT, K_REAL_ATS, K_OFF, K_OFF_IDS, K_RES, K_RES_CUR]
    .map((k) => localStorage.getItem(k) || '')
    .join('\u00a6');
}

let syncStamp = '';
let bridgeRefreshTimer = 0;
let bridgeRefreshMode = 'data';
let lastJobsRef = null;
let lastFavSize = -1;
let lastFavJobsRef = null;
let lastCreditsRef = null;

function refreshBridgeState(mode) {
  const lxr = window.LXR;
  if (!lxr) {
    if (mode === 'init') scheduleSkeleton();
    return;
  }
  const jobsChanged = lxr.jobs !== lastJobsRef;
  lastJobsRef = lxr.jobs;
  setJobs(Array.isArray(lxr.jobs) ? lxr.jobs : (Array.isArray(window.LRX_JOBS) ? window.LRX_JOBS.slice() : []));
  if (isGuestSession() && !hasServerFilterSelection() && !serverSortOf(state.S.sort) && state.S.tab === 'all' && !activeFilters().length) {
    setJobs(guestShuffle(state.jobs));
  }
  buildDims();
  let favSyncedNow = false;
  if (lxr.favoritesReady && (!state.bridgeApplied.favorites || mode === 'favorites' || lxr.favoriteJobs !== lastFavJobsRef)) {
    state.bridgeApplied.favorites = true;
    applyBridgeFavorites();
    lastFavJobsRef = lxr.favoriteJobs;
    favSyncedNow = true;
  }
  const favChanged = favSyncedNow || state.saved.size !== lastFavSize;
  lastFavSize = state.saved.size;
  if (lxr.creditsReady && lxr.credits && (!state.bridgeApplied.credits || mode === 'credits' || lxr.credits !== lastCreditsRef)) {
    state.bridgeApplied.credits = true;
    lastCreditsRef = lxr.credits;
    applyCredits(lxr.credits);
  }
  if (lxr.resumesReady && !state.bridgeApplied.resumes) {
    state.bridgeApplied.resumes = true;
    applyBridgeResumes();
  }
  if (lxr.meProfile && !state.bridgeApplied.profile) {
    state.bridgeApplied.profile = applyBridgeProfile() || state.bridgeApplied.profile;
  }
  let resumeAutoTriggered = false;
  if (lxr.resumesReady && !isGuestSession() && state.view === 'jobs') {
    maybeAutoPrefillFromResume();
  } else if (shouldAutoResume()) {
    resumeAutoApplied = true;
    resumeAutoTriggered = true;
    applyResumeFilters(meData(), true);
  }
  const jobsArrived = lxr.jobsReady === true || !!lxr.jobsError;
  const jobsMode = mode === 'jobs' || (mode === 'init' && jobsArrived);
  if (jobsArrived && state.serverFilterPending === 0) clearSkeleton();
  const shouldPaintJobs =
    mode === 'init'
    || mode === 'jobs'
    || mode === 'stats'
    || jobsChanged
    || favChanged
    || resumeAutoTriggered
    || !jobsArrived;
  const wantServerSort = serverSortOf(state.S.sort);
  const curServerSort = String((lxr.filters && lxr.filters.sort) || '');
  const needsServerQuery = hasServerFilterSelection() || wantServerSort !== curServerSort;
  if (!jobsArrived) {
    scheduleSkeleton();
    renderJobs();
  } else if (jobsMode && lxr.jobsReady && needsServerQuery && lxr.filterJobs) {
    applyServerFilters();
  } else if (state.serverFilterPending === 0 && shouldPaintJobs) {
    renderJobs();
  }
  if (jobsArrived && !isGuestSession() && (state.que.ats || []).length) {
    let syncedFromAts = false;
    (state.que.ats || []).forEach((it) => {
      if (it && it.s === 'done' && it.k) {
        if (enqueueAtsOptimizedToMock(it.k, it.meta || (it.jobId ? { id: it.jobId } : null), { respectDismissed: true })) {
          syncedFromAts = true;
        }
      }
    });
    if (syncedFromAts && state.view === 'mock') renderQueue('mock');
  }
  if (jobsArrived) healNumericQueueKeys();
  paintBadges();
  syncMeCard();
  paintMe();
  if (state.view === 'pts') renderPoints();
  else if (state.view === 'diag') { hooks.ensureAtsHistory(); renderAtsView(); }
  else if (state.view === 'ats') { renderQueue('ats'); renderAtsView(); }
  else if (state.view === 'mock') { hooks.ensureAtsHistory(); renderQueue('mock'); ensureMockSetupLoaded(); }
  else if (state.view === 'resume') { hooks.ensureAtsHistory(); renderRes(); }
  if (lxr.authMe && lxr.authMe.authenticated === false && PROTECTED_VIEWS.has(state.view)) {
    const blockedView = state.view;
    go('jobs');
    savePendingAction({ type: 'view', view: blockedView });
    openAuthModal(VIEW_AUTH_REASONS[blockedView]);
  }
  runPostAuthHooks();
  syncStamp = stampOf();
}

function scheduleBridgeRefresh(mode) {
  if (mode === 'jobs') bridgeRefreshMode = 'jobs';
  else if (mode === 'favorites' && bridgeRefreshMode !== 'jobs') bridgeRefreshMode = 'favorites';
  else if (bridgeRefreshMode !== 'jobs' && bridgeRefreshMode !== 'favorites') bridgeRefreshMode = mode;
  if (bridgeRefreshTimer) return;
  bridgeRefreshTimer = setTimeout(() => {
    bridgeRefreshTimer = 0;
    const next = bridgeRefreshMode;
    bridgeRefreshMode = 'data';
    refreshBridgeState(next);
  }, 32);
}

['lxr:jobs', 'lxr:jobstats', 'lxr:favorites', 'lxr:profile', 'lxr:credits', 'lxr:resumes', 'lxr:bootstrap', 'lxr:auth', 'lxr:isolation'].forEach((name) => {
  window.addEventListener(name, (ev) => {
    if (name === 'lxr:isolation' || (name === 'lxr:auth' && ev && ev.detail && ev.detail.signedIn === false)) {
      postAuthChecksDone = false;
      resumeAutoApplied = false;
      mockHistoryRequested = false;
      lastFavJobsRef = null;
      resetPrefillRuntime();
      resetUserRuntimeState();
    }
    if (name === 'lxr:favorites' && ev && ev.detail && ev.detail.toggledId != null) {
      syncAtsFavoriteOption(ev.detail.toggledId, Boolean(ev.detail.on));
    }
    scheduleBridgeRefresh(
      name === 'lxr:jobs' ? 'jobs'
        : name === 'lxr:favorites' ? 'favorites'
          : name === 'lxr:jobstats' ? 'stats'
            : 'data'
    );
  });
});

// Clean legacy synthetic scores from queue items on startup.
['ats', 'mock'].forEach((ty) => {
  state.que[ty] = (state.que[ty] || []).filter((it) => it && it.k && typeof it.k === 'string');
  state.que[ty].forEach((it) => {
    delete it.h;
    if (it.s === 'run') it.s = 'wait';
    if (it.s === 'done' && !it.summary) it.summary = (ty === 'ats' ? t('queue.summaryAts') : t('queue.summaryMock'));
  });
  lsSet(ty === 'ats' ? K_ATS : K_MOCK, state.que[ty]);
});

// 将本地已做过 ATS 优化的站内岗位自动同步到 AI Mock 待模拟列表（尊重用户手动移除记录）。
(state.que.ats || []).forEach((it) => {
  if (it && it.s === 'done' && it.k) {
    enqueueAtsOptimizedToMock(it.k, it.meta || (it.jobId ? { id: it.jobId } : null), { respectDismissed: true });
  }
});
healNumericQueueKeys();

const hashLink = parseJobsHash();
loadFilters();
if (hashLink) applyHashFilters(hashLink);
syncVisaUI();
if (state.S.sort === 'match') state.S.sort = 'new';

renderPoints();
paintBadges();
initMe();
initSet();

const hv = location.hash.replace('#', '');
const initCompany = parseCompanyHash(location.hash);
if (initCompany) {
  openCompanyPage(initCompany);
} else if (hashLink) go('jobs');
else if (hv === 'match') go('jobs');
else if (hv === 'set') go('me');
else if (hv && $('#v-' + hv)) go(hv);
else {
  let savedView = '';
  try { savedView = localStorage.getItem(LAST_VIEW_KEY) || ''; } catch (e) {}
  if (savedView === 'set') savedView = 'me';
  if (savedView && savedView !== 'jobs' && $('#v-' + savedView)) go(savedView);
}

state.booted = true;
refreshBridgeState('init');
// 词表接口（filters / facets / configs）仅筛选抽屉与已选筛选需要；无筛选时延后至空闲加载，
// 避免页面刷新瞬间与首屏岗位/鉴权请求争抢连接造成卡顿。
if (hasServerFilterSelection()) {
  loadVocab();
} else if (typeof window.requestIdleCallback === 'function') {
  window.requestIdleCallback(() => { loadVocab(); }, { timeout: 1200 });
} else {
  setTimeout(() => { loadVocab(); }, 900);
}

function syncStore() {
  state.que.ats = lsGet(K_ATS, []);
  state.que.mock = lsGet(K_MOCK, []);
  replaceSet(state.mockDismissed, lsGet(K_MOCK_DISMISSED, []));
  replaceSet(state.saved, lsGet(K_SAVED, []));
  replaceSet(state.opt, lsGet(K_OPT, []));
  state.realAts = lsGet(K_REAL_ATS, null) || {};
  replaceSet(state.offJobs, lsGet(K_OFF, []));
  replaceSet(state.offJobIds, (lsGet(K_OFF_IDS, []) || []).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0));
  state.resData = lsGet(K_RES, state.resData);
  state.resCur = lsGet(K_RES_CUR, state.resCur);
}

function syncAndPaint(force) {
  const s = stampOf();
  if (!force && s === syncStamp) return;
  syncStamp = s;
  syncStore();
  paintBadges();
  if (state.view === 'jobs') renderJobs();
  else if (state.view === 'diag') renderAtsView();
  else if (state.view === 'ats') renderQueue('ats');
  else if (state.view === 'mock') renderQueue('mock');
  else if (state.view === 'resume') { hooks.ensureAtsHistory(); renderRes(); }
  else if (state.view === 'pts') renderPoints();
}

setInterval(() => {
  syncAndPaint(false);
}, 1500);
syncStamp = stampOf();

window.addEventListener('storage', (ev) => {
  if (!ev.key) return;
  if (ev.key === 'liorvix.auth.session.v1') {
    location.reload();
    return;
  }
  if (ev.key !== K_ATS && ev.key !== K_MOCK && ev.key !== K_MOCK_DISMISSED && ev.key !== K_SAVED && ev.key !== K_OPT
    && ev.key !== K_REAL_ATS && ev.key !== K_OFF && ev.key !== K_OFF_IDS && ev.key !== K_RES && ev.key !== K_RES_CUR) return;
  syncAndPaint(true);
});
window.addEventListener('focus', () => syncAndPaint(false));
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncAndPaint(false); });

let dockTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(dockTimer);
  dockTimer = setTimeout(() => { renderJobs(); }, 160);
});

window.addEventListener('hashchange', () => {
  const h = location.hash.replace('#', '');
  syncStore();
  const coHash = parseCompanyHash(location.hash);
  if (coHash) {
    openCompanyPage(coHash);
    return;
  }
  if (/^#jobs\?/.test(location.hash)) {
    const jobLink = parseJobsHash();
    if (jobLink) {
      applyHashFilters(jobLink);
      if (state.view !== 'jobs') go('jobs');
      resetList();
      applyServerFilters();
      return;
    }
  }
  if (h === 'set') { go('me'); }
  else if (h && $('#v-' + h) && h !== state.view) go(h);
  paintBadges();
  renderJobs();
  renderQueue('ats');
  renderQueue('mock');
});

if (window.LXR && window.LXR.markAppReady) window.LXR.markAppReady();

mountSwitchers(document);
applyDom(document);

onLocaleChange(() => {
  applyDom(document);
  applyMini(document.documentElement.classList.contains('side-mini'));
  syncThemeControls();
  syncMeCard();
  paintMe();
  renderPoints();
  renderJobs();
  if (state.view === 'company') renderCompanyPage();
  rebuildFilterDrawer();
  renderQueue('ats');
  renderQueue('mock');
  if (state.view === 'diag' || state.view === 'ats') {
    renderAtsView();
    refreshAtsCompareView();
  } else if (state.view === 'mock') {
    ensureMockSetupLoaded();
  } else if (state.view === 'resume') {
    renderRes();
  }
  if (getJobCtx()) reloadJobDetail();
});
