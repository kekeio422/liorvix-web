// ATS multi-source context selector (saved/search/paste JD) and server optimization history list.
import { state, hooks } from './state.js';
import { $, esc, toast } from './ui.js';

const WS = {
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
  paste: { targetPosition: '', targetCompany: '', targetRegion: '', jdContent: '' },
};

function confirmedResumes() {
  return (state.resData.items || []).filter((it) => it && it.realId && it.confirmed);
}

function selectedResumeId() {
  const list = confirmedResumes();
  if (!list.length) return '';
  if (WS.resumeId && list.some((it) => String(it.realId) === String(WS.resumeId))) return String(WS.resumeId);
  const cur = list.find((it) => it.id === state.resCur) || list[0];
  WS.resumeId = String(cur.realId);
  return WS.resumeId;
}

export function getSelectedAtsResumeId() {
  return selectedResumeId();
}

function ensureOptionsLoaded() {
  if (WS.optionsLoaded || !window.LXR || typeof window.LXR.optimizeJobOptions !== 'function') return;
  WS.optionsLoaded = true;
  window.LXR.optimizeJobOptions().then((data) => {
    WS.favorites = Array.isArray(data && data.favorites) ? data.favorites : [];
    WS.applications = Array.isArray(data && data.applications) ? data.applications : [];
    renderAtsWorkspace();
  }).catch(() => {});
}

export function refreshAtsHistory() {
  if (WS.historyLoading || !window.LXR || typeof window.LXR.optimizeHistory !== 'function') return;
  WS.historyLoading = true;
  window.LXR.optimizeHistory().then((data) => {
    WS.historyLoading = false;
    WS.historyLoaded = true;
    WS.history = Array.isArray(data) ? data : (Array.isArray(data && data.optimizations) ? data.optimizations : []);
    renderAtsWorkspace();
  }).catch(() => {
    WS.historyLoading = false;
  });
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
        : '<div class="ats-empty">输入公司或岗位关键词（如 Stripe / Backend Engineer），检索站内真实 JD 一键发起优化。</div>';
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
    + '<textarea id="atsPasteJd" class="ats-jd-area" rows="4" placeholder="粘贴完整 JD（职责与任职要求），AI 将严格对照原文润色对齐关键词…">' + esc(WS.paste.jdContent) + '</textarea>'
    + '<div class="ats-paste-foot"><span>严格只润色现有经历，绝不编造虚构内容</span>'
    + '<button type="button" class="btn-lime" data-ats-run-custom>开始 ATS 优化</button></div></div>';
}

function historyPanelHTML() {
  if (!WS.historyLoaded && !WS.history.length) return '';
  if (!WS.history.length) {
    return '<div class="ats-hist"><div class="ah-head"><strong>服务端优化历史</strong><span>暂无历史记录</span></div></div>';
  }
  const rows = WS.history.slice(0, 8).map((item) => {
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
  return '<div class="ats-hist" id="atsHistoryList"><div class="ah-head"><strong>服务端优化历史</strong>'
    + '<span>点击任意版本可直接恢复左右对照与评分</span></div><div class="ah-rows">' + rows + '</div></div>';
}

export function renderAtsWorkspace() {
  const box = $('#atsWorkspace');
  if (!box) return;
  const list = confirmedResumes();
  if (!list.length) {
    box.innerHTML = '<div class="card ats-ws-card"><div class="ats-gate">'
      + '<div><strong>先上传并确认一份求职画像简历</strong>'
      + '<p>ATS 优化需要基于已确认的简历画像与地区规则进行改写，先去简历管理确认后再回来。</p></div>'
      + '<button type="button" class="btn-lime" data-go="resume">去简历页确认</button></div></div>';
    return;
  }
  ensureOptionsLoaded();
  if (!WS.historyLoaded && !WS.historyLoading) refreshAtsHistory();

  const rid = selectedResumeId();
  const resOpts = list.map((it) => (
    '<option value="' + esc(it.realId) + '"' + (String(it.realId) === rid ? ' selected' : '') + '>' + esc(it.name) + '</option>'
  )).join('');

  box.innerHTML = '<div class="card ats-ws-card">'
    + '<div class="ats-ws-top"><div class="ats-res-pick"><label for="atsResPick">优化使用简历</label>'
    + '<select id="atsResPick" class="seg-input">' + resOpts + '</select></div>'
    + '<div class="ats-tabs">'
    + '<button type="button" class="seg-chip' + (WS.tab === 'saved' ? ' on' : '') + '" data-ats-src="saved">收藏 / 已投递</button>'
    + '<button type="button" class="seg-chip' + (WS.tab === 'search' ? ' on' : '') + '" data-ats-src="search">搜索站内 JD</button>'
    + '<button type="button" class="seg-chip' + (WS.tab === 'paste' ? ' on' : '') + '" data-ats-src="paste">粘贴外部 JD</button>'
    + '</div></div>'
    + sourcePanelHTML()
    + historyPanelHTML()
    + '</div>';
}

export function handleAtsWorkspaceClick(e) {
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
    const rid = selectedResumeId();
    if (!rid) { toast('请先确认一份简历'); return true; }
    hooks.startCustomOpt({
      resumeId: Number(rid),
      jobId: Number(pickBtn.dataset.atsPickJob),
      targetPosition: pickBtn.dataset.atsTitle || '',
      targetCompany: pickBtn.dataset.atsCompany || '',
      targetRegion: pickBtn.dataset.atsRegion || '',
    });
    return true;
  }
  if (e.target.closest('[data-ats-run-custom]')) {
    const rid = selectedResumeId();
    if (!rid) { toast('请先确认一份简历'); return true; }
    const pos = ($('#atsPastePos') && $('#atsPastePos').value.trim()) || '';
    const co = ($('#atsPasteCo') && $('#atsPasteCo').value.trim()) || '';
    const reg = ($('#atsPasteReg') && $('#atsPasteReg').value.trim()) || '';
    const jd = ($('#atsPasteJd') && $('#atsPasteJd').value.trim()) || '';
    WS.paste = { targetPosition: pos, targetCompany: co, targetRegion: reg, jdContent: jd };
    if (!pos) { toast('请填写目标岗位名称'); return true; }
    if (jd.length < 20) { toast('请粘贴至少 20 字的完整 JD 内容'); return true; }
    hooks.startCustomOpt({ resumeId: Number(rid), targetPosition: pos, targetCompany: co, targetRegion: reg, jdContent: jd });
    return true;
  }
  const histBtn = e.target.closest('[data-ats-hist]');
  if (histBtn) {
    const id = String(histBtn.dataset.atsHist);
    const rec = WS.history.find((item) => String(item.id) === id);
    if (rec && hooks.openHistoryOpt) hooks.openHistoryOpt(rec);
    return true;
  }
  return false;
}

export function bindAtsWorkspaceInputs() {
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'atsResPick') {
      WS.resumeId = String(e.target.value || '');
    }
  });
}
