// Native ES Module entrypoint: wires cross-module hooks, binds UI events, syncs bridge & storage, and boots workspace.
import {
  state, hooks, K_ATS, K_MOCK, K_SAVED, K_OPT, K_OFF, K_RES, K_RES_CUR,
  lsGet, lsSet, setJobs, replaceSet, loadVocab, buildDims, applyBridgeFavorites,
  applyCredits, applyBridgeResumes, resetList, loadFilters, hasServerFilterSelection,
  isGuestSession, guestShuffle, resetUserRuntimeState,
} from './state.js';
import { $, go, toast, renderPoints, initTheme, initSidebar, initSet, LAST_VIEW_KEY } from './ui.js';
import { paintBadges, renderQueue, toggleSaved, isDone } from './queue.js';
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
import { renderJobs, scheduleSkeleton, clearSkeleton } from './jobs.js';
import { initFilterDock } from './filter-dock.js';
import { startOpt, openRunner } from './ats.js';
import { startCustomOpt, openHistoryOpt, refreshAtsCompareView } from './ats.js';
import { bindAtsWorkspaceInputs } from './ats-workspace.js';
import { renderAtsView } from './ats-dashboard.js';
import { bindAtsEmpty } from './ats-empty.js';
import { renderMockRunner, startConfiguredMock, openHistoryInterview, closeRealInterview } from './mock.js';
import { ensureMockSetupLoaded, bindMockSetupInputs, stopPreflightMedia, selectMockJob } from './mock-setup.js';
import { renderRes } from './resume.js';
import {
  meData, applyBridgeProfile, paintMe, syncMeCard, saveParsedProfile, applyResumeFilters, initMe,
} from './me.js';
import {
  maybeAutoPrefillFromResume, openRecommendations, markPrefillTouched,
  resetPrefillRuntime, syncRecVisibility,
} from './jobs-recommend.js';
import { initEvents } from './events.js';
import { initSelects } from './select.js';

if (window.LXR) window.LXR._moduleEntry = true;

hooks.toast = toast;
hooks.go = go;
hooks.guardView = (v) => {
  if (!PROTECTED_VIEWS.has(v)) return true;
  const authMe = window.LXR && window.LXR.authMe;
  if (authMe && authMe.authenticated === false) {
    savePendingAction({ type: 'view', view: v });
    openAuthModal(VIEW_AUTH_REASONS[v]);
    return false;
  }
  return true;
};
hooks.renderPoints = renderPoints;
hooks.renderQueue = renderQueue;
hooks.renderRes = renderRes;
hooks.jobsHash = jobsHash;
hooks.renderJobs = renderJobs;
hooks.markPrefillTouched = markPrefillTouched;
hooks.syncRecVisibility = syncRecVisibility;
hooks.startOpt = startOpt;
hooks.openRunner = openRunner;
hooks.renderAtsWorkspace = renderAtsView;
hooks.renderAtsDiag = renderAtsView;
hooks.startCustomOpt = startCustomOpt;
hooks.openHistoryOpt = openHistoryOpt;
hooks.renderAtsRunner = refreshAtsCompareView;
hooks.renderMockEntry = renderMockRunner;
hooks.renderMockSetup = ensureMockSetupLoaded;
hooks.selectMockJob = selectMockJob;
hooks.startConfiguredMock = startConfiguredMock;
hooks.openHistoryInterview = openHistoryInterview;
hooks.cleanupMock = () => { stopPreflightMedia(); closeRealInterview(); };
hooks.meData = meData;
hooks.paintMe = paintMe;
hooks.syncMeCard = syncMeCard;
hooks.saveParsedProfile = saveParsedProfile;
hooks.applyResumeFilters = applyResumeFilters;

initTheme();
initSidebar();
initEvents();
initSelects();
initFilterDock();
bindAtsWorkspaceInputs();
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
  window.LXR.onAuthRequired = () => openAuthModal('登录状态已过期，请重新登录以继续');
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
  return [K_ATS, K_MOCK, K_SAVED, K_OPT, K_OFF, K_RES, K_RES_CUR]
    .map((k) => localStorage.getItem(k) || '')
    .join('\u00a6');
}

let syncStamp = '';
let bridgeRefreshTimer = 0;
let bridgeRefreshMode = 'data';
let lastJobsRef = null;
let lastFavSize = -1;

function refreshBridgeState(mode) {
  const lxr = window.LXR;
  if (!lxr) {
    if (mode === 'init') scheduleSkeleton();
    return;
  }
  const jobsChanged = lxr.jobs !== lastJobsRef;
  lastJobsRef = lxr.jobs;
  setJobs(Array.isArray(lxr.jobs) ? lxr.jobs : (Array.isArray(window.LRX_JOBS) ? window.LRX_JOBS.slice() : []));
  if (isGuestSession() && !hasServerFilterSelection() && state.S.tab === 'all' && !activeFilters().length) {
    setJobs(guestShuffle(state.jobs));
  }
  buildDims();
  if (lxr.favoritesReady && !state.bridgeApplied.favorites) {
    state.bridgeApplied.favorites = true;
    applyBridgeFavorites();
  }
  const favChanged = state.saved.size !== lastFavSize;
  lastFavSize = state.saved.size;
  if (lxr.creditsReady && lxr.credits && !state.bridgeApplied.credits) {
    state.bridgeApplied.credits = true;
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
  if (jobsArrived) clearSkeleton();
  const shouldPaintJobs =
    mode === 'init'
    || mode === 'jobs'
    || mode === 'stats'
    || jobsChanged
    || favChanged
    || resumeAutoTriggered
    || !jobsArrived;
  if (!jobsArrived) {
    scheduleSkeleton();
    renderJobs();
  } else if (jobsMode && lxr.jobsReady && hasServerFilterSelection() && lxr.filterJobs) {
    applyServerFilters();
  } else if (state.serverFilterPending === 0 && shouldPaintJobs) {
    renderJobs();
  }
  paintBadges();
  syncMeCard();
  if (state.view === 'pts') renderPoints();
  else if (state.view === 'me') paintMe();
  else if (state.view === 'ats') { renderQueue('ats'); renderAtsView(); }
  else if (state.view === 'mock') { renderQueue('mock'); ensureMockSetupLoaded(); }
  else if (state.view === 'resume') renderRes();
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
  else if (bridgeRefreshMode !== 'jobs') bridgeRefreshMode = mode;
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
      resetPrefillRuntime();
      resetUserRuntimeState();
    }
    scheduleBridgeRefresh(name === 'lxr:jobs' ? 'jobs' : name === 'lxr:jobstats' ? 'stats' : 'data');
  });
});

// Clean legacy synthetic scores from queue items on startup.
['ats', 'mock'].forEach((ty) => {
  state.que[ty] = (state.que[ty] || []).filter((it) => it && it.k && typeof it.k === 'string');
  state.que[ty].forEach((it) => {
    delete it.h;
    if (it.s === 'run') it.s = 'wait';
    if (it.s === 'done' && !it.summary) it.summary = (ty === 'ats' ? '优化结果已保存' : '面试报告已生成');
  });
  lsSet(ty === 'ats' ? K_ATS : K_MOCK, state.que[ty]);
});

const hashLink = parseJobsHash();
if (hashLink) applyHashFilters(hashLink);
else loadFilters();
syncVisaUI();
if (state.S.sort === 'match') state.S.sort = 'new';

renderPoints();
paintBadges();
initMe();
initSet();

const hv = location.hash.replace('#', '');
if (hashLink) go('jobs');
else if (hv === 'match') go('jobs');
else if (hv && $('#v-' + hv)) go(hv);
else {
  let savedView = '';
  try { savedView = localStorage.getItem(LAST_VIEW_KEY) || ''; } catch (e) {}
  if (savedView && savedView !== 'jobs' && $('#v-' + savedView)) go(savedView);
}

state.booted = true;
refreshBridgeState('init');
loadVocab();

function syncStore() {
  state.que.ats = lsGet(K_ATS, []);
  state.que.mock = lsGet(K_MOCK, []);
  replaceSet(state.saved, lsGet(K_SAVED, []));
  replaceSet(state.opt, lsGet(K_OPT, []));
  replaceSet(state.offJobs, lsGet(K_OFF, []));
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
  else if (state.view === 'ats') renderQueue('ats');
  else if (state.view === 'mock') renderQueue('mock');
  else if (state.view === 'resume') renderRes();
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
  if (ev.key !== K_ATS && ev.key !== K_MOCK && ev.key !== K_SAVED && ev.key !== K_OPT
    && ev.key !== K_OFF && ev.key !== K_RES && ev.key !== K_RES_CUR) return;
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
  if (h && $('#v-' + h) && h !== state.view) go(h);
  paintBadges();
  renderJobs();
  renderQueue('ats');
  renderQueue('mock');
});

if (window.LXR && window.LXR.markAppReady) window.LXR.markAppReady();
