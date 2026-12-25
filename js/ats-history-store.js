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
  pendingRefresh: false,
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

function notifyHistoryViews() {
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
}

export function isOptRecordSaved(rec) {
  if (!rec || typeof rec !== 'object') return false;
  const items = Array.isArray(rec.change_items) ? rec.change_items : [];
  if (items.length > 0) {
    return items.some((c) => c && c.status && c.status !== 'pending');
  }
  return Boolean(rec.reviewed_content);
}

export function upsertAtsHistoryItem(record) {
  const idStr = String((record && record.id) || '');
  if (!idStr) return null;
  const idx = HIST.items.findIndex((item) => item && String(item.id) === idStr);
  const prev = idx >= 0 ? HIST.items[idx] : null;
  const merged = prev ? Object.assign({}, prev, record) : Object.assign({}, record);
  if (idx >= 0) HIST.items.splice(idx, 1);
  HIST.items.unshift(merged);
  HIST.loaded = true;
  HIST.error = false;
  notifyHistoryViews();
  return merged;
}

export function patchAtsHistoryScore(optimizationId, comparison, originalScore, optimizedScore) {
  const idStr = String(optimizationId || '');
  if (!idStr) return;
  const hit = HIST.items.find((item) => item && String(item.id) === idStr);
  if (!hit) return;
  if (comparison) hit.score_comparison = comparison;
  if (originalScore != null) hit.original_score = originalScore;
  if (optimizedScore != null) hit.optimized_score = optimizedScore;
  hit.updated_at = new Date().toISOString();
  notifyHistoryViews();
}

export function refreshAtsHistory() {
  if (!window.LXR || typeof window.LXR.optimizeHistory !== 'function') return null;
  if (HIST.loading) {
    HIST.pendingRefresh = true;
    return null;
  }
  HIST.loading = true;
  HIST.pendingRefresh = false;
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
    notifyHistoryViews();
    if (HIST.pendingRefresh) {
      HIST.pendingRefresh = false;
      refreshAtsHistory();
    }
  }).catch(() => {
    HIST.loading = false;
    HIST.loaded = true;
    HIST.error = true;
    if (state.view === 'ats' || state.view === 'diag') {
      paintWorkspace();
      hooks.renderAtsRunner();
    }
    if (state.view === 'resume' && typeof hooks.renderRes === 'function') hooks.renderRes();
    if (HIST.pendingRefresh) {
      HIST.pendingRefresh = false;
      refreshAtsHistory();
    }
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
