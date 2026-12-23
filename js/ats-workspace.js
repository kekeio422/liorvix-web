/* ATS 目标来源面板（收藏 / 已投递、站内 JD 搜索、粘贴外部 JD）与优化历史列表。
   面板只在用户点「换岗位」「优化历史」时展开；选中的目标写进 ats-diagnose-state，
   由诊断状态模块统一发起 /api/ai/optimize/diagnose。 */
import { K_OFF, K_OFF_IDS, hooks, lsSet, state } from './state.js';
import { $, esc, toast } from './ui.js';
import { t, fmtDate } from './i18n-mod.js';
import { selectHTML } from './select.js';
import { getTarget, setTarget, setTargetResume } from './ats-diagnose-state.js';
import { targetFromHistoryRecord } from './ats-history-target.js';

const HISTORY_PAGE = 20;

const WS = {
  mode: 'target', // 'target' | 'history'
  open: false,
  tab: 'saved',
  resumeId: '',
  optionsLoaded: false,
  favorites: [],
  applications: [],
  searchResults: [],
  searching: false,
  searchQuery: '',
  history: [],
  historyLoaded: false,
  historyLoading: false,
  historyHasMore: false,
  historyError: false,
  optionsSettled: false,
};

export function confirmedResumes() {
  return ((window.LXR && window.LXR.resumeItems) || []).filter((it) => it && it.realId && it.confirmed);
}

function selectedResumeId() {
  const list = confirmedResumes();
  if (!list.length) return '';
  const cur = getTarget();
  if (cur && cur.resumeId && list.some((it) => String(it.realId) === String(cur.resumeId))) {
    WS.resumeId = String(cur.resumeId);
    return WS.resumeId;
  }
  if (WS.resumeId && list.some((it) => String(it.realId) === String(WS.resumeId))) return String(WS.resumeId);
  const first = list[0];
  WS.resumeId = String(first.realId);
  return WS.resumeId;
}

export function getSelectedAtsResumeId() {
  return selectedResumeId();
}

/* 自动默认目标：最近收藏的第一个岗位。仅在用户还没选过目标时用，避免空着不诊断。 */
export function firstPickableJob() {
  const j = WS.favorites[0] || WS.applications[0] || null;
  if (!j || !j.id) return null;
  return {
    jobId: Number(j.id) || 0,
    targetPosition: String(j.title || ''),
    targetCompany: String(j.company || ''),
    targetRegion: String(j.region || ''),
  };
}

export function getAtsFavoriteOptions() {
  return Array.isArray(WS.favorites) ? WS.favorites : [];
}

export function syncAtsFavoriteOption(jobId, on) {
  const id = Number(jobId || 0);
  if (!Number.isFinite(id) || id <= 0) return;
  if (!on) {
    WS.favorites = (WS.favorites || []).filter((j) => Number(j && j.id) !== id);
  }
}

export function optionsLoaded() {
  return WS.optionsLoaded;
}

export function optionsSettled() {
  return WS.optionsSettled;
}

export function ensureAtsOptions() {
  if (WS.optionsLoaded || !window.LXR || typeof window.LXR.optimizeJobOptions !== 'function') return;
  WS.optionsLoaded = true;
  window.LXR.optimizeJobOptions().then((data) => {
    WS.favorites = Array.isArray(data && data.favorites) ? data.favorites : [];
    WS.applications = Array.isArray(data && data.applications) ? data.applications : [];
    WS.optionsSettled = true;
    hooks.renderAtsWorkspace();
  }).catch(() => {
    WS.optionsSettled = true;
    hooks.renderAtsWorkspace();
  });
}

function historyPage(data) {
  return {
    items: Array.isArray(data) ? data : (Array.isArray(data && data.optimizations) ? data.optimizations : []),
    hasMore: Boolean(data && data.hasMore),
  };
}

export function refreshAtsHistory() {
  if (WS.historyLoading || !window.LXR || typeof window.LXR.optimizeHistory !== 'function') return null;
  WS.historyLoading = true;
  WS.historyError = false;
  return window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: 0 }).then((data) => {
    const page = historyPage(data);
    WS.historyLoading = false;
    WS.historyLoaded = true;
    WS.history = page.items;
    WS.historyHasMore = page.hasMore;
    let offChanged = false;
    page.items.forEach((it) => {
      if (it && it.job_is_offline === true) {
        const jid = Number(it.job_id || 0);
        if (jid > 0 && !state.offJobIds.has(jid)) {
          state.offJobIds.add(jid);
          offChanged = true;
        }
        const hk = (it.target_company && it.target_position) ? (it.target_company + '|' + it.target_position) : '';
        if (hk && !state.offJobs.has(hk)) {
          state.offJobs.add(hk);
          offChanged = true;
        }
      }
    });
    if (offChanged) {
      lsSet(K_OFF, Array.from(state.offJobs));
      lsSet(K_OFF_IDS, Array.from(state.offJobIds));
    }
    if (state.view === 'ats' || state.view === 'diag') {
      renderAtsWorkspace();
      hooks.renderAtsRunner();
      if (typeof hooks.renderAtsWorkspace === 'function') hooks.renderAtsWorkspace();
      if (state.view === 'ats' && typeof hooks.renderQueue === 'function') hooks.renderQueue('ats');
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
    if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
    if (typeof hooks.onAtsHistoryUpdated === 'function') hooks.onAtsHistoryUpdated();
    if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
  }).catch(() => {
    WS.historyLoading = false;
    WS.historyLoaded = true;
    WS.historyError = true;
    if (state.view === 'ats' || state.view === 'diag') {
      renderAtsWorkspace();
      hooks.renderAtsRunner();
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  });
}

function restoreHistoryFocus(prevCount) {
  const box = $('#atsWorkspace');
  if (!box) return;
  const more = box.querySelector('[data-ats-hist-more]');
  const rows = box.querySelectorAll('[data-ats-hist]');
  const target = more || rows[Math.min(prevCount, rows.length - 1)];
  if (target && typeof target.focus === 'function') {
    try { target.focus({ preventScroll: true }); } catch (e) {}
  }
}

export function loadMoreAtsHistory() {
  if (WS.historyLoading || !WS.historyHasMore) return;
  if (!window.LXR || typeof window.LXR.optimizeHistory !== 'function') return;
  const prevCount = WS.history.length;
  WS.historyLoading = true;
  if (state.view === 'ats' || state.view === 'diag') renderAtsWorkspace();
  if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: prevCount }).then((data) => {
    const page = historyPage(data);
    const seen = new Set(WS.history.map((item) => String(item && item.id)));
    WS.history = WS.history.concat(page.items.filter((item) => item && !seen.has(String(item.id))));
    WS.historyHasMore = page.hasMore;
    WS.historyLoading = false;
    WS.historyLoaded = true;
    if (state.view === 'ats' || state.view === 'diag') {
      renderAtsWorkspace();
      hooks.renderAtsRunner();
      restoreHistoryFocus(prevCount);
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  }).catch(() => {
    WS.historyLoading = false;
    if (state.view === 'ats' || state.view === 'diag') {
      renderAtsWorkspace();
      hooks.renderAtsRunner();
      restoreHistoryFocus(prevCount);
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
    toast(t('ats.ws.histLoadMoreFailed'));
  });
}

export function removeAtsHistoryItem(optimizationId) {
  const idStr = String(optimizationId || '');
  if (!idStr) return;
  WS.history = WS.history.filter((item) => String(item && item.id) !== idStr);
  if (state.view === 'ats' || state.view === 'diag') {
    renderAtsWorkspace();
    hooks.renderAtsRunner();
    if (typeof hooks.renderAtsWorkspace === 'function') hooks.renderAtsWorkspace();
  }
  if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
  if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
}

/* 对照页「历史版本」标签页直接读这份状态，和右侧面板的历史列表共用同一份分页数据。 */
export function getAtsHistoryState() {
  return {
    items: WS.history,
    loaded: WS.historyLoaded,
    loading: WS.historyLoading,
    hasMore: WS.historyHasMore,
    error: WS.historyError ? t('ats.ws.histLoadFailed') : '',
  };
}

export function openAtsPanel(mode) {
  WS.mode = mode === 'history' ? 'history' : 'target';
  WS.open = true;
  renderAtsWorkspace();
  if (WS.mode === 'history' && !WS.historyLoaded) refreshAtsHistory();
  const box = $('#atsWorkspace');
  if (box && box.scrollIntoView) {
    try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
  }
}

export function closeAtsPanel() {
  WS.open = false;
  renderAtsWorkspace();
}

export function isAtsPanelOpen() {
  return WS.open;
}

function sourcePanelHTML() {
  if (WS.tab === 'saved') {
    const all = [
      ...WS.favorites.map((j) => ({ ...j, tag: t('ats.ws.tagFav') })),
      ...WS.applications.map((j) => ({ ...j, tag: t('ats.ws.tagApp') })),
    ];
    if (!all.length) {
      return '<div class="ats-empty">' + esc(t('ats.ws.emptySaved')) + '</div>';
    }
    return '<div class="ats-picks">' + all.slice(0, 12).map((j) => (
      '<button type="button" class="ats-pick" data-ats-pick-job="' + esc(j.id) + '" data-ats-title="' + esc(j.title) + '"'
      + ' data-ats-company="' + esc(j.company) + '" data-ats-region="' + esc(j.region || '') + '">'
      + '<span class="ap-tag">' + esc(j.tag) + '</span>'
      + '<b>' + esc(j.title) + '</b><em>' + esc(j.company) + (j.region ? ' · ' + esc(j.region) : '') + '</em></button>'
    )).join('') + '</div>';
  }
  const listHTML = WS.searching
    ? '<div class="ats-empty">' + esc(t('ats.ws.searchingJd')) + '</div>'
    : WS.searchResults.length
      ? '<div class="ats-picks">' + WS.searchResults.map((j) => (
        '<button type="button" class="ats-pick" data-ats-pick-job="' + esc(j.id) + '" data-ats-title="' + esc(j.title) + '"'
        + ' data-ats-company="' + esc(j.company) + '" data-ats-region="' + esc(j.region || '') + '">'
        + '<span class="ap-tag">' + esc(t('ats.ws.tagSiteJd')) + '</span>'
        + '<b>' + esc(j.title) + '</b><em>' + esc(j.company) + (j.region ? ' · ' + esc(j.region) : '') + '</em></button>'
      )).join('') + '</div>'
      : '<div class="ats-empty">' + esc(t('ats.ws.searchHint')) + '</div>';
  return '<div class="ats-sbar">'
    + '<input id="atsJdQuery" class="seg-input" type="search" value="' + esc(WS.searchQuery) + '" placeholder="' + esc(t('ats.ws.searchPlaceholder')) + '">'
    + '<button type="button" class="btn-lime" data-ats-search>' + esc(t('ats.ws.searchBtn')) + '</button></div>' + listHTML;
}

function historyPanelHTML() {
  if (!WS.history.length) {
    const emptyMsg = WS.historyError
      ? t('ats.ws.histLoadFailed')
      : (WS.historyLoaded ? t('ats.ws.histEmpty') : t('ats.hist.loading'));
    return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>' + esc(t('ats.hist.serverTitle')) + '</strong>'
      + '<span>' + esc(emptyMsg) + '</span></div></div>';
  }
  const rows = WS.history.map((item) => {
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
  const more = WS.historyHasMore
    ? '<div class="ah-more"><button type="button" class="btn-ghost" data-ats-hist-more'
      + (WS.historyLoading ? ' disabled' : '') + '>'
      + esc(WS.historyLoading ? t('ats.hist.loading') : t('ats.hist.loadMore')) + '</button></div>'
    : '';
  return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>' + esc(t('ats.hist.serverTitle')) + '</strong>'
    + '<span>' + esc(t('ats.hist.shownCount', { count: WS.history.length }) + (WS.historyHasMore ? t('ats.hist.hasMoreSuffix') : ''))
    + '</span></div><div class="ah-rows">' + rows + '</div>' + more + '</div>';
}

/* pre：还没有已确认简历的「预选」模式——不出简历选择器，选中的岗位先暂存。 */
function targetPanelHTML(list, pre) {
  const rid = pre ? '' : selectedResumeId();
  const pick = pre ? '' : '<div class="ats-res-pick"><label for="atsResPick">' + esc(t('ats.ws.resumeLabel')) + '</label>'
    + selectHTML({
      id: 'atsResPick', label: t('ats.ws.resumeLabel'), value: rid, options: list.map((it) => ({ value: String(it.realId), text: it.name })),
      placeholder: t('ats.ws.noConfirmedResume'),
    }) + '</div>';
  return '<div class="card ats-ws-card">'
    + '<div class="ats-ws-top">' + pick
    + '<div class="ats-tabs">'
    + '<button type="button" class="seg-chip' + (WS.tab === 'saved' ? ' on' : '') + '" data-ats-src="saved">' + esc(t('ats.ws.tabSaved')) + '</button>'
    + '<button type="button" class="seg-chip' + (WS.tab === 'search' ? ' on' : '') + '" data-ats-src="search">' + esc(t('ats.ws.tabSearch')) + '</button>'
    + '</div></div>'
    + sourcePanelHTML()
    + '<div class="ats-ws-foot"><span>'
    + esc(pre ? t('ats.ws.footPre') : t('ats.ws.footReady'))
    + '</span><button type="button" class="btn-ghost" data-atsd-panel-close>' + esc(t('ats.ws.closePanel')) + '</button></div>'
    + '</div>';
}

export function renderAtsWorkspace() {
  const box = $('#atsWorkspace');
  if (!box) return;
  if (!WS.open) {
    box.hidden = true;
    box.innerHTML = '';
    box.removeAttribute('data-mode');
    return;
  }
  // 用户正在面板里打字时，credits / resumes 事件触发的重绘不要抢走输入内容。
  const active = document.activeElement;
  if (active && box.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)
    && box.getAttribute('data-mode') === WS.mode && box.getAttribute('data-tab') === WS.tab) {
    return;
  }
  const list = confirmedResumes();
  // 没有已确认简历：优化历史照常可看；目标来源面板进「预选」模式，不再退回引导卡。
  const pre = !list.length;
  if (!pre || WS.mode !== 'history') ensureAtsOptions();
  box.hidden = false;
  box.setAttribute('data-mode', WS.mode);
  box.setAttribute('data-tab', WS.tab);
  box.innerHTML = WS.mode === 'history' ? '<div class="card ats-ws-card">' + historyPanelHTML()
    + '<div class="ats-ws-foot"><span>' + esc(t('ats.ws.histFoot')) + '</span>'
    + '<button type="button" class="btn-ghost" data-atsd-panel-close>' + esc(t('ats.ws.closePanel')) + '</button></div></div>'
    : targetPanelHTML(list, pre);
}

/* 选定目标：有已确认简历就直接换目标重诊；还没有就只存岗位（不带简历），简历确认后由
   诊断台的 ensureDefaultTarget 把简历接上。没有已确认简历时 resumeId 必须显式清空。 */
function applyPick(target) {
  setTarget(Object.assign({ resumeId: selectedResumeId() }, target));
  if (!confirmedResumes().length) toast(t('ats.ws.preselectedToast'));
  closeAtsPanel();
}

export function handleAtsWorkspaceClick(e) {
  if (e.target.closest('[data-atsd-panel-close]')) {
    closeAtsPanel();
    return true;
  }
  const srcBtn = e.target.closest('[data-ats-src]');
  if (srcBtn) {
    WS.tab = srcBtn.dataset.atsSrc === 'search' ? 'search' : 'saved';
    renderAtsWorkspace();
    return true;
  }
  if (e.target.closest('[data-ats-search]')) {
    const qEl = $('#atsJdQuery');
    WS.searchQuery = qEl ? qEl.value.trim() : '';
    if (!WS.searchQuery) { toast(t('ats.ws.searchEmptyToast')); return true; }
    if (!window.LXR || typeof window.LXR.searchJobJd !== 'function') return true;
    WS.searching = true;
    renderAtsWorkspace();
    window.LXR.searchJobJd({ position: WS.searchQuery, company: WS.searchQuery }).then((data) => {
      WS.searching = false;
      WS.searchResults = Array.isArray(data && data.matches) ? data.matches
        : (data && data.source ? [{ id: data.source.jobId, title: data.source.title, company: data.source.company, region: data.source.region }] : []);
      if (!WS.searchResults.length) toast(t('ats.ws.searchNoMatch'));
      renderAtsWorkspace();
    }).catch(() => {
      WS.searching = false;
      toast(t('ats.ws.searchFailed'));
      renderAtsWorkspace();
    });
    return true;
  }
  const pickBtn = e.target.closest('[data-ats-pick-job]');
  if (pickBtn) {
    applyPick({
      jobId: Number(pickBtn.dataset.atsPickJob) || 0,
      targetPosition: pickBtn.dataset.atsTitle || '',
      targetCompany: pickBtn.dataset.atsCompany || '',
      targetRegion: pickBtn.dataset.atsRegion || '',
      jdContent: '',
    });
    return true;
  }
  if (e.target.closest('[data-ats-hist-more]')) {
    loadMoreAtsHistory();
    return true;
  }
  const histBtn = e.target.closest('[data-ats-hist]');
  if (histBtn) {
    const id = String(histBtn.dataset.atsHist);
    const rec = WS.history.find((item) => String(item.id) === id);
    if (rec && hooks.openHistoryOpt) {
      const restored = targetFromHistoryRecord(rec, confirmedResumes(), getSelectedAtsResumeId());
      if (restored) setTarget(restored);
      closeAtsPanel();
      hooks.openHistoryOpt(rec);
    }
    return true;
  }
  return false;
}

export function bindAtsWorkspaceInputs() {
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'atsResPick') {
      WS.resumeId = String(e.target.value || '');
      setTargetResume(WS.resumeId);
    }
  });
}
