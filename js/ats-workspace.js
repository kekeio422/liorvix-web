/* ATS 目标来源面板（收藏 / 已投递、站内 JD 搜索、粘贴外部 JD）与优化历史列表。
   面板只在用户点「换岗位」「优化历史」时展开；选中的目标写进 ats-diagnose-state，
   由诊断状态模块统一发起 /api/ai/optimize/diagnose。 */
import { hooks } from './state.js';
import { $, esc, toast } from './ui.js';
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
  historyError: '',
  optionsSettled: false,
  paste: { targetPosition: '', targetCompany: '', targetRegion: '', jdContent: '' },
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
  WS.historyError = '';
  return window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: 0 }).then((data) => {
    const page = historyPage(data);
    WS.historyLoading = false;
    WS.historyLoaded = true;
    WS.history = page.items;
    WS.historyHasMore = page.hasMore;
    renderAtsWorkspace();
    hooks.renderAtsRunner();
    if (typeof hooks.renderAtsWorkspace === 'function') hooks.renderAtsWorkspace();
    if (typeof hooks.renderQueue === 'function') hooks.renderQueue('ats');
  }).catch(() => {
    WS.historyLoading = false;
    WS.historyLoaded = true;
    WS.historyError = '历史记录加载失败，请稍后重试';
    renderAtsWorkspace();
    hooks.renderAtsRunner();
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

function loadMoreAtsHistory() {
  if (WS.historyLoading || !WS.historyHasMore) return;
  if (!window.LXR || typeof window.LXR.optimizeHistory !== 'function') return;
  const prevCount = WS.history.length;
  WS.historyLoading = true;
  renderAtsWorkspace();
  window.LXR.optimizeHistory(null, null, { limit: HISTORY_PAGE, offset: prevCount }).then((data) => {
    const page = historyPage(data);
    const seen = new Set(WS.history.map((item) => String(item && item.id)));
    WS.history = WS.history.concat(page.items.filter((item) => item && !seen.has(String(item.id))));
    WS.historyHasMore = page.hasMore;
    WS.historyLoading = false;
    WS.historyLoaded = true;
    renderAtsWorkspace();
    hooks.renderAtsRunner();
    restoreHistoryFocus(prevCount);
  }).catch(() => {
    WS.historyLoading = false;
    renderAtsWorkspace();
    hooks.renderAtsRunner();
    toast('加载更多历史失败，请重试');
    restoreHistoryFocus(prevCount);
  });
}

/* 对照页「历史版本」标签页直接读这份状态，和右侧面板的历史列表共用同一份分页数据。 */
export function getAtsHistoryState() {
  return {
    items: WS.history,
    loaded: WS.historyLoaded,
    loading: WS.historyLoading,
    hasMore: WS.historyHasMore,
    error: WS.historyError,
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
      ...WS.favorites.map((j) => ({ ...j, tag: '收藏' })),
      ...WS.applications.map((j) => ({ ...j, tag: '投递' })),
    ];
    if (!all.length) {
      return '<div class="ats-empty">还没有收藏或投递记录；可切换到「搜索站内 JD」或「粘贴外部 JD」直接优化。</div>';
    }
    return '<div class="ats-picks">' + all.slice(0, 12).map((j) => (
      '<button type="button" class="ats-pick" data-ats-pick-job="' + esc(j.id) + '" data-ats-title="' + esc(j.title) + '"'
      + ' data-ats-company="' + esc(j.company) + '" data-ats-region="' + esc(j.region || '') + '">'
      + '<span class="ap-tag">' + esc(j.tag) + '</span>'
      + '<b>' + esc(j.title) + '</b><em>' + esc(j.company) + (j.region ? ' · ' + esc(j.region) : '') + '</em></button>'
    )).join('') + '</div>';
  }
  if (WS.tab === 'search') {
    const listHTML = WS.searching
      ? '<div class="ats-empty">正在检索站内岗位 JD…</div>'
      : WS.searchResults.length
        ? '<div class="ats-picks">' + WS.searchResults.map((j) => (
          '<button type="button" class="ats-pick" data-ats-pick-job="' + esc(j.id) + '" data-ats-title="' + esc(j.title) + '"'
          + ' data-ats-company="' + esc(j.company) + '" data-ats-region="' + esc(j.region || '') + '">'
          + '<span class="ap-tag">站内 JD</span>'
          + '<b>' + esc(j.title) + '</b><em>' + esc(j.company) + (j.region ? ' · ' + esc(j.region) : '') + '</em></button>'
        )).join('') + '</div>'
        : '<div class="ats-empty">输入公司或岗位关键词（如 Stripe / Backend Engineer），检索站内真实 JD 后自动诊断。</div>';
    return '<div class="ats-sbar">'
      + '<input id="atsJdQuery" class="seg-input" type="search" value="' + esc(WS.searchQuery) + '" placeholder="输入岗位名称或公司名…">'
      + '<button type="button" class="btn-lime" data-ats-search>搜索 JD</button></div>' + listHTML;
  }
  return '<div class="ats-paste">'
    + '<div class="ats-paste-row">'
    + '<input id="atsPastePos" class="seg-input" type="text" value="' + esc(WS.paste.targetPosition) + '" placeholder="目标岗位（必填，如 Software Engineer）">'
    + '<input id="atsPasteCo" class="seg-input" type="text" value="' + esc(WS.paste.targetCompany) + '" placeholder="目标公司（可选）">'
    + '<input id="atsPasteReg" class="seg-input" type="text" value="' + esc(WS.paste.targetRegion) + '" placeholder="目标地区（如 us / uk / cn）">'
    + '</div>'
    + '<textarea id="atsPasteJd" class="ats-jd-area" rows="4" placeholder="粘贴完整 JD（职责与任职要求），引擎会严格对照原文诊断关键词缺口…">' + esc(WS.paste.jdContent) + '</textarea>'
    + '<div class="ats-paste-foot"><span>诊断零积分 · 只对照原文与 JD，不生成内容</span>'
    + '<button type="button" class="btn-lime" data-ats-run-custom>用这份 JD 诊断</button></div></div>';
}

function historyPanelHTML() {
  if (!WS.history.length) {
    return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>服务端优化历史</strong>'
      + '<span>' + esc(WS.historyError || (WS.historyLoaded ? '暂无历史记录' : '正在加载…')) + '</span></div></div>';
  }
  const rows = WS.history.map((item) => {
    const scoreBadge = item.original_score != null && item.optimized_score != null
      ? '<span class="ah-score">' + item.original_score + ' → <b>' + item.optimized_score + '</b></span>'
      : '';
    const date = item.updated_at || item.created_at;
    const dt = date ? new Date(date).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : '';
    return '<button type="button" class="ah-item" data-ats-hist="' + esc(item.id) + '">'
      + '<div class="ah-main"><b>' + esc(item.target_position || '未命名岗位') + '</b>'
      + '<span>' + esc(item.target_company || '自定义 JD') + (dt ? ' · ' + esc(dt) : '') + '</span></div>'
      + scoreBadge + '<span class="ah-go">查看对照</span></button>';
  }).join('');
  const more = WS.historyHasMore
    ? '<div class="ah-more"><button type="button" class="btn-ghost" data-ats-hist-more'
      + (WS.historyLoading ? ' disabled' : '') + '>'
      + (WS.historyLoading ? '正在加载…' : '加载更多') + '</button></div>'
    : '';
  return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>服务端优化历史</strong>'
    + '<span>已显示 ' + WS.history.length + ' 条' + (WS.historyHasMore ? ' · 还有更多' : '')
    + '</span></div><div class="ah-rows">' + rows + '</div>' + more + '</div>';
}

/* pre：还没有已确认简历的「预选」模式——不出简历选择器，选中的岗位先暂存。 */
function targetPanelHTML(list, pre) {
  const rid = pre ? '' : selectedResumeId();
  const pick = pre ? '' : '<div class="ats-res-pick"><label for="atsResPick">诊断使用简历</label>'
    + selectHTML({
      id: 'atsResPick', label: '诊断使用简历', value: rid, options: list.map((it) => ({ value: String(it.realId), text: it.name })),
      placeholder: '暂无已确认简历',
    }) + '</div>';
  return '<div class="card ats-ws-card">'
    + '<div class="ats-ws-top">' + pick
    + '<div class="ats-tabs">'
    + '<button type="button" class="seg-chip' + (WS.tab === 'saved' ? ' on' : '') + '" data-ats-src="saved">收藏 / 已投递</button>'
    + '<button type="button" class="seg-chip' + (WS.tab === 'search' ? ' on' : '') + '" data-ats-src="search">搜索站内 JD</button>'
    + '<button type="button" class="seg-chip' + (WS.tab === 'paste' ? ' on' : '') + '" data-ats-src="paste">粘贴外部 JD</button>'
    + '</div></div>'
    + sourcePanelHTML()
    + '<div class="ats-ws-foot"><span>'
    + (pre ? '先预选岗位，简历确认后自动按它诊断，不消耗积分' : '换岗位后会自动重跑诊断，不消耗积分')
    + '</span><button type="button" class="btn-ghost" data-atsd-panel-close>收起面板</button></div>'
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
    + '<div class="ats-ws-foot"><span>历史记录来自服务端，可随时恢复左右对照</span>'
    + '<button type="button" class="btn-ghost" data-atsd-panel-close>收起面板</button></div></div>'
    : targetPanelHTML(list, pre);
}

/* 选定目标：有已确认简历就直接换目标重诊；还没有就只存岗位（不带简历），简历确认后由
   诊断台的 ensureDefaultTarget 把简历接上。没有已确认简历时 resumeId 必须显式清空。 */
function applyPick(target) {
  setTarget(Object.assign({ resumeId: selectedResumeId() }, target));
  if (!confirmedResumes().length) toast('已预选目标岗位，确认简历后自动诊断');
  closeAtsPanel();
}

export function handleAtsWorkspaceClick(e) {
  if (e.target.closest('[data-atsd-panel-close]')) {
    closeAtsPanel();
    return true;
  }
  const srcBtn = e.target.closest('[data-ats-src]');
  if (srcBtn) {
    WS.tab = srcBtn.dataset.atsSrc;
    renderAtsWorkspace();
    return true;
  }
  if (e.target.closest('[data-ats-search]')) {
    const qEl = $('#atsJdQuery');
    WS.searchQuery = qEl ? qEl.value.trim() : '';
    if (!WS.searchQuery) { toast('请输入岗位或公司关键词'); return true; }
    if (!window.LXR || typeof window.LXR.searchJobJd !== 'function') return true;
    WS.searching = true;
    renderAtsWorkspace();
    window.LXR.searchJobJd({ position: WS.searchQuery, company: WS.searchQuery }).then((data) => {
      WS.searching = false;
      WS.searchResults = Array.isArray(data && data.matches) ? data.matches
        : (data && data.source ? [{ id: data.source.jobId, title: data.source.title, company: data.source.company, region: data.source.region }] : []);
      if (!WS.searchResults.length) toast('站内未找到匹配 JD，可直接切换「粘贴外部 JD」');
      renderAtsWorkspace();
    }).catch(() => {
      WS.searching = false;
      toast('搜索站内 JD 失败，请重试');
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
  if (e.target.closest('[data-ats-run-custom]')) {
    const pos = ($('#atsPastePos') && $('#atsPastePos').value.trim()) || '';
    const co = ($('#atsPasteCo') && $('#atsPasteCo').value.trim()) || '';
    const reg = ($('#atsPasteReg') && $('#atsPasteReg').value.trim()) || '';
    const jd = ($('#atsPasteJd') && $('#atsPasteJd').value.trim()) || '';
    WS.paste = { targetPosition: pos, targetCompany: co, targetRegion: reg, jdContent: jd };
    if (!pos) { toast('请填写目标岗位名称'); return true; }
    if (jd.length < 20) { toast('请粘贴至少 20 字的完整 JD 内容'); return true; }
    applyPick({ jobId: 0, targetPosition: pos, targetCompany: co, targetRegion: reg, jdContent: jd });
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
