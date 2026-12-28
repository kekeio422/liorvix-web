/* ATS 目标来源面板（收藏 / 已投递、站内 JD 搜索）与历史面板编排（≤400 行）。 */
import { hooks } from './state.js';
import { $, esc, toast } from './ui.js';
import { t } from './i18n-mod.js';
import { selectHTML } from './select.js';
import { getTarget, setTarget, setTargetResume } from './ats-diagnose-state.js';
import { targetFromHistoryRecord } from './ats-history-target.js';
import {
  setWorkspaceRepaint, refreshAtsHistory, loadMoreAtsHistory, removeAtsHistoryItem,
  getAtsHistoryState, isAtsHistoryLoaded, findAtsHistoryById, historyPanelHTML,
  upsertAtsHistoryItem, patchAtsHistoryScore, isOptRecordSaved,
} from './ats-history-store.js';

export {
  refreshAtsHistory, loadMoreAtsHistory, removeAtsHistoryItem, getAtsHistoryState,
  upsertAtsHistoryItem, patchAtsHistoryScore, isOptRecordSaved,
};

const WS = {
  mode: 'target', // 'target' | 'history'
  open: false,
  tab: 'saved', // 'saved' | 'search'
  resumeId: '',
  optionsLoaded: false,
  optionsSettled: false,
  favorites: [],
  applications: [],
  searchResults: [],
  searching: false,
  searchQuery: '',
};

export function confirmedResumes() {
  return ((window.LXR && window.LXR.resumeItems) || []).filter((it) => it && it.realId && it.confirmed);
}

function selectedResumeId() {
  const list = confirmedResumes();
  if (!list.length) {
    WS.resumeId = '';
    return '';
  }
  const cur = getTarget();
  if (cur && cur.resumeId && list.some((it) => String(it.realId) === String(cur.resumeId))) {
    WS.resumeId = String(cur.resumeId);
    return WS.resumeId;
  }
  if (WS.resumeId && list.some((it) => String(it.realId) === String(WS.resumeId))) return String(WS.resumeId);
  WS.resumeId = String(list[0].realId);
  return WS.resumeId;
}

export function getSelectedAtsResumeId() { return selectedResumeId(); }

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
  if (!on) WS.favorites = (WS.favorites || []).filter((j) => Number(j && j.id) !== id);
}

export function optionsLoaded() { return WS.optionsLoaded; }
export function optionsSettled() { return WS.optionsSettled; }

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

export function openAtsPanel(mode) {
  WS.mode = mode === 'history' ? 'history' : 'target';
  WS.open = true;
  renderAtsWorkspace();
  if (WS.mode === 'history' && !isAtsHistoryLoaded()) refreshAtsHistory();
  const box = $('#atsWorkspace');
  if (box && box.scrollIntoView) {
    try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {}
  }
}

export function closeAtsPanel() {
  WS.open = false;
  renderAtsWorkspace();
}

export function isAtsPanelOpen() { return WS.open; }
export function isAtsHistoryOpen() { return WS.open && WS.mode === 'history'; }

function sourcePanelHTML() {
  if (WS.tab === 'saved') {
    const all = [
      ...WS.favorites.map((j) => ({ ...j, tag: t('ats.ws.tagFav') })),
      ...WS.applications.map((j) => ({ ...j, tag: t('ats.ws.tagApp') })),
    ];
    if (!all.length) return '<div class="ats-empty">' + esc(t('ats.ws.emptySaved')) + '</div>';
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
  const dash = $('#atsDash');
  const histBtn = $('#diagHistBtn');
  if (dash) dash.classList.toggle('has-ws', WS.open);
  if (histBtn) {
    const on = WS.open && WS.mode === 'history';
    histBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
    histBtn.classList.toggle('is-open', on);
  }
  if (!box) return;
  if (!WS.open) {
    box.hidden = true;
    box.innerHTML = '';
    box.removeAttribute('data-mode');
    return;
  }
  const active = document.activeElement;
  if (active && box.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)
    && box.getAttribute('data-mode') === WS.mode && box.getAttribute('data-tab') === WS.tab) {
    return;
  }
  const list = confirmedResumes();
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

setWorkspaceRepaint(renderAtsWorkspace);

function applyPick(target) {
  setTarget(Object.assign({ resumeId: selectedResumeId() }, target));
  if (!confirmedResumes().length) toast(t('ats.ws.preselectedToast'));
  closeAtsPanel();
}

function runJdSearch() {
  const qEl = $('#atsJdQuery');
  WS.searchQuery = qEl ? qEl.value.trim() : WS.searchQuery.trim();
  if (!WS.searchQuery) { toast(t('ats.ws.searchEmptyToast')); return; }
  if (!window.LXR || typeof window.LXR.searchJobJd !== 'function') return;
  WS.searching = true;
  renderAtsWorkspace();
  window.LXR.searchJobJd({ query: WS.searchQuery, position: WS.searchQuery }).then((data) => {
    WS.searching = false;
    const list = [];
    const seen = new Set();
    const pushHit = (raw) => {
      if (!raw || !raw.title) return;
      const id = Number(raw.id != null ? raw.id : raw.jobId) || 0;
      const key = id > 0 ? String(id) : (String(raw.company || '') + '|' + String(raw.title || ''));
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ id, title: raw.title, company: raw.company || '', region: raw.region || '' });
    };
    if (data && data.source) pushHit(data.source);
    (Array.isArray(data && data.matches) ? data.matches : []).forEach(pushHit);
    WS.searchResults = list;
    if (!WS.searchResults.length) toast(t('ats.ws.searchNoMatch'));
    renderAtsWorkspace();
  }).catch(() => {
    WS.searching = false;
    toast(t('ats.ws.searchFailed'));
    renderAtsWorkspace();
  });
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
    runJdSearch();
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
    const rec = findAtsHistoryById(histBtn.dataset.atsHist);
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
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.id === 'atsJdQuery') {
      e.preventDefault();
      runJdSearch();
    }
  });
}
