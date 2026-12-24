/* ATS 服务端优化历史存储与列表拼装（≤400 行）：
   供右侧面板（ats-workspace.js）、对比台「历史版本」页签与诊断页底部历史卡共用同一份分页状态。 */
import { K_OFF, K_OFF_IDS, hooks, lsSet, state } from './state.js';
import { $, esc, toast } from './ui.js';
import { t, fmtDate } from './i18n-mod.js';

const HISTORY_PAGE = 20;

const HIST = {
  items: [],
  loaded: false,
  loading: false,
  hasMore: false,
  error: false,
};

let repaintWorkspace = null;

export function setWorkspaceRepaint(fn) {
  repaintWorkspace = fn;
}

function paintWorkspace() {
  if (typeof repaintWorkspace === 'function') repaintWorkspace();
}

function historyPage(data) {
  return {
    items: Array.isArray(data) ? data : (Array.isArray(data && data.optimizations) ? data.optimizations : []),
    hasMore: Boolean(data && data.hasMore),
  };
}

export function isAtsHistoryLoaded() {
  return HIST.loaded;
}

export function findAtsHistoryById(id) {
  const s = String(id || '');
  return HIST.items.find((item) => item && String(item.id) === s) || null;
}

export function refreshAtsHistory() {
  if (HIST.loading || !window.LXR || typeof window.LXR.optimizeHistory !== 'function') return null;
  HIST.loading = true;
  HIST.error = false;
  return window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: 0 }).then((data) => {
    const page = historyPage(data);
    HIST.loading = false;
    HIST.loaded = true;
    HIST.items = page.items;
    HIST.hasMore = page.hasMore;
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
      paintWorkspace();
      hooks.renderAtsRunner();
      if (typeof hooks.renderAtsWorkspace === 'function') hooks.renderAtsWorkspace();
      if (state.view === 'ats' && typeof hooks.renderQueue === 'function') hooks.renderQueue('ats');
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
    if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
    if (typeof hooks.onAtsHistoryUpdated === 'function') hooks.onAtsHistoryUpdated();
    if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
  }).catch(() => {
    HIST.loading = false;
    HIST.loaded = true;
    HIST.error = true;
    if (state.view === 'ats' || state.view === 'diag') {
      paintWorkspace();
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
  if (HIST.loading || !HIST.hasMore) return;
  if (!window.LXR || typeof window.LXR.optimizeHistory !== 'function') return;
  const prevCount = HIST.items.length;
  HIST.loading = true;
  if (state.view === 'ats' || state.view === 'diag') paintWorkspace();
  if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: prevCount }).then((data) => {
    const page = historyPage(data);
    const seen = new Set(HIST.items.map((item) => String(item && item.id)));
    HIST.items = HIST.items.concat(page.items.filter((item) => item && !seen.has(String(item.id))));
    HIST.hasMore = page.hasMore;
    HIST.loading = false;
    HIST.loaded = true;
    if (state.view === 'ats' || state.view === 'diag') {
      paintWorkspace();
      hooks.renderAtsRunner();
      restoreHistoryFocus(prevCount);
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  }).catch(() => {
    HIST.loading = false;
    if (state.view === 'ats' || state.view === 'diag') {
      paintWorkspace();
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
  HIST.items = HIST.items.filter((item) => String(item && item.id) !== idStr);
  if (state.view === 'ats' || state.view === 'diag') {
    paintWorkspace();
    hooks.renderAtsRunner();
    if (typeof hooks.renderAtsWorkspace === 'function') hooks.renderAtsWorkspace();
  }
  if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
  if (typeof hooks.renderQueue === 'function') hooks.renderQueue('mock');
  if (typeof hooks.refreshJobDialog === 'function') hooks.refreshJobDialog();
}

export function getAtsHistoryState() {
  return {
    items: HIST.items,
    loaded: HIST.loaded,
    loading: HIST.loading,
    hasMore: HIST.hasMore,
    error: HIST.error ? t('ats.ws.histLoadFailed') : '',
  };
}

export function historyPanelHTML() {
  if (!HIST.items.length) {
    const emptyMsg = HIST.error
      ? t('ats.ws.histLoadFailed')
      : (HIST.loaded ? t('ats.ws.histEmpty') : t('ats.hist.loading'));
    return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>' + esc(t('ats.hist.serverTitle')) + '</strong>'
      + '<span>' + esc(emptyMsg) + '</span></div></div>';
  }
  const rows = HIST.items.map((item) => {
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
  const more = HIST.hasMore
    ? '<div class="ah-more"><button type="button" class="btn-ghost" data-ats-hist-more'
      + (HIST.loading ? ' disabled' : '') + '>'
      + esc(HIST.loading ? t('ats.hist.loading') : t('ats.hist.loadMore')) + '</button></div>'
    : '';
  return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>' + esc(t('ats.hist.serverTitle')) + '</strong>'
    + '<span>' + esc(t('ats.hist.shownCount', { count: HIST.items.length }) + (HIST.hasMore ? t('ats.hist.hasMoreSuffix') : ''))
    + '</span></div><div class="ah-rows">' + rows + '</div>' + more + '</div>';
}
