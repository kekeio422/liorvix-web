/* 独立诊断工作台（`#v-diag` 左栏 + 视图编排）与 ATS 历史列表渲染：
   上下文条（当前简历 + 下拉切换已收藏/ATS 待优化目标岗位 + 岗位信息）、
   左侧诊断卡（三个 Tab、优先覆盖关键词、量化与格式诊断、一键优化 CTA），右栏交给 ats-report.js。
   没有已确认简历时整屏交给 ats-empty.js（上传 / 导入卡 + 能力卡）。
   这里只渲染诊断结果，请求与缓存都在 ats-diagnose-state.js。 */
import { state, hooks, findJob, jobKey, countryLabel, isGuestSession } from './state.js';
import { $, esc, toast } from './ui.js';
import { selectHTML } from './select.js';
import { isJobOffline, similarJobBtnHTML } from './queue.js';
import { openSimilarJobs } from './detail.js';
import {
  getDiagnose, getDiagnoseError, getTarget, getFocusKeywords, hasFocus,
  toggleFocus, refreshDiagnose, setTarget, setTargetResume, isDiagnosing,
} from './ats-diagnose-state.js';
import {
  confirmedResumes, getSelectedAtsResumeId, renderAtsWorkspace, openAtsPanel, closeAtsPanel,
  firstPickableJob, getAtsFavoriteOptions, ensureAtsOptions, optionsSettled,
  getAtsHistoryState, refreshAtsHistory,
} from './ats-workspace.js';
import { renderAtsReport, renderAtsAssistant } from './ats-report.js';
import { startAtsOptimize, openHistoryOpt, getSavedOptForTarget, openSavedOptForTarget } from './ats.js';
import { restoreTargetFromHistory, targetFromHistoryRecord } from './ats-history-target.js';
import { paintAtsEmpty, setAtsEmptyMode, handleAtsEmptyClick } from './ats-empty.js';

const DASH = { tab: 'skills', jobKey: '' };
let busy = false;
let lastDiagCandidates = [];
let diagSelectBound = false;

export function isAtsDetailOpen() { return state.view === 'diag'; }
export function getAtsDetailJobKey() { return DASH.jobKey; }

export function closeAtsDetail() {
  DASH.jobKey = '';
  closeAtsPanel();
  if (typeof hooks.renderQueue === 'function') hooks.renderQueue('ats');
}

export function openAtsDetail(opts) {
  if (opts && opts.jobKey != null) DASH.jobKey = String(opts.jobKey || '');
  if (state.view !== 'diag' && typeof hooks.go === 'function') hooks.go('diag');
  else renderAtsView();
  if (opts && opts.openPanel && confirmedResumes().length) openAtsPanel(opts.openPanel);
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
}

export function openAtsDetailForJob(k) {
  const j = findJob(k);
  if (!j) {
    openAtsDetail({ jobKey: '' });
    return false;
  }
  const rid = getSelectedAtsResumeId();
  const numK = /^\d+$/.test(String(k || '').trim()) ? Number(k) : 0;
  setTarget({
    resumeId: rid || '',
    jobId: Number(j.id) || numK || 0,
    targetPosition: j.pendingHydrate ? '' : (j.title || ''),
    targetCompany: j.pendingHydrate ? '' : (j.c || ''),
    targetRegion: countryLabel(j.cc) || ((j.city && j.city !== '—') ? j.city : ''),
    jdContent: '',
  });
  openAtsDetail({ jobKey: k });
  return true;
}

export function openAtsForJobTarget(opts) {
  const o = opts || {};
  const j = o.job || null;
  const rid = String(o.resumeId || getSelectedAtsResumeId() || '').trim();
  const jobId = Number(j && j.id) || 0;
  const targetCompany = String((j && (j.company || j.c)) || '').trim();
  const targetPosition = String((j && j.title) || '').trim();
  const targetRegion = String((j && (j.city || j.region)) || '').trim();
  const k = String(o.jobKey || (targetCompany && targetPosition ? (targetCompany + '|' + targetPosition) : '')).trim();
  if (k && j && jobId > 0 && !state.matchCards[k]) {
    state.matchCards[k] = {
      id: String(jobId),
      c: targetCompany,
      i: (targetCompany || targetPosition || 'A').charAt(0).toUpperCase(),
      title: targetPosition,
      city: targetRegion,
      level: '',
      ind: '',
      payText: '',
      logo: j.logo || j.logo_url || '',
      logoFallback: j.logoFallback || j.logo_fallback_url || '',
    };
    if (window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(k, String(jobId));
  }
  setTarget({
    resumeId: rid,
    jobId,
    targetPosition,
    targetCompany,
    targetRegion: targetRegion === '—' ? '' : targetRegion,
    jdContent: '',
  });
  openAtsDetail({ jobKey: k });
  return true;
}

export function openAtsDetailFromRunner(opt) {
  if (opt && opt.k) DASH.jobKey = String(opt.k);
  const cur = getTarget();
  const rid = getSelectedAtsResumeId() || (opt && opt.resumeId ? String(opt.resumeId) : '');
  const j = opt && opt.j;
  if (!cur && j && (j.title || j.c)) {
    setTarget({
      resumeId: rid || '',
      jobId: Number(j.id) || 0,
      targetPosition: j.title || '',
      targetCompany: j.c || '',
      targetRegion: (j.city && j.city !== '—') ? j.city : '',
      jdContent: '',
    });
  }
  if (state.view !== 'diag' && typeof hooks.go === 'function') hooks.go('diag');
  else renderAtsView();
}

export function renderAtsServerHistory() {
  const box = $('#atsServerHist');
  if (!box) return;
  if (isGuestSession()) { box.hidden = true; box.innerHTML = ''; return; }
  const hist = getAtsHistoryState();
  if (!hist.loaded && !hist.loading) refreshAtsHistory();
  const items = Array.isArray(hist.items) ? hist.items : [];
  if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
  const rows = items.slice(0, 10).map((item) => {
    const dt = item.created_at ? String(item.created_at).slice(0, 10) : '';
    const title = [item.target_company, item.target_position].filter(Boolean).join(' · ') || '历史优化记录';
    const sc = item.original_score != null && item.optimized_score != null
      ? item.original_score + ' → ' + item.optimized_score + ' 分'
      : (item.match_score != null ? '匹配 ' + item.match_score + '%' : '已保存');
    const histKey = (item.target_company && item.target_position) ? (item.target_company + '|' + item.target_position) : '';
    const isOff = isJobOffline(histKey, item.job_id, item);
    const diagOrSimBtn = isOff
      ? similarJobBtnHTML({
        jobId: item.job_id,
        title: item.target_position,
        company: item.target_company,
        cls: 'ms-rep-btn is-sim',
      })
      : '<button type="button" class="ms-rep-btn" data-ats-hist-diag="' + esc(String(item.id)) + '">进入诊断</button>';
    return '<div class="ms-rep-row' + (isOff ? ' is-off' : '') + '"><div class="ms-rep-main">'
      + '<b>' + esc(title) + (isOff ? '<em class="ms-rep-off">已下线</em>' : '') + '</b>'
      + '<span>' + esc(sc) + (dt ? ' · ' + dt : '') + '</span></div>'
      + '<div class="ms-rep-acts">'
      + (Number(item.job_id) > 0 ? '<button type="button" class="ms-rep-btn jinfo-btn" data-job-info="' + esc(String(item.job_id)) + '">岗位信息</button>' : '')
      + diagOrSimBtn
      + '<button type="button" class="ms-rep-btn primary" data-ats-hist-open="' + esc(String(item.id)) + '">查看对比</button>'
      + '</div></div>';
  }).join('');
  box.innerHTML = '<div class="ms-rep-head">历史优化记录</div>' + rows;
  box.hidden = false;
}

const KIND_LABEL = {
  weak_opener: '动词开头偏弱',
  no_metric: '缺量化结果',
  vague: '表述含糊',
  too_long: '句长过长',
  repeated_verb: '动词重复',
};

const CHECK_LABEL = { pass: '通过', warn: '需留意', fail: '不通过' };

const ICON = {
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.4 3.4 19.6h17.2L12 4.4Z"/><path d="M12 10.2v4.2M12 17.4h.01"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M13.4 2.8 5.6 13.4h5.2l-.8 7.8 8-10.8h-5.4Z"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3.2H7.4A2.2 2.2 0 0 0 5.2 5.4v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14 3.2v5.4h4.6"/><path d="M8.6 13.4h6.8M8.6 16.8h4.4"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 3.2 12.4 8l4.8 1.8-4.8 1.8-1.8 4.8-1.8-4.8L4 9.8 8.8 8Z"/><path d="m17.8 14.4.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9Z"/></svg>',
  bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.4 17.4h5.2M10.2 20.4h3.6"/><path d="M12 3.4a5.8 5.8 0 0 0-3.4 10.5v3h6.8v-3A5.8 5.8 0 0 0 12 3.4Z"/></svg>',
  brief: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7" width="17" height="12.5" rx="2.2"/><path d="M9 7V5.4A1.4 1.4 0 0 1 10.4 4h3.2A1.4 1.4 0 0 1 15 5.4V7"/></svg>',
};

function paintAssistant(html) {
  const A = $('#atsDashA');
  if (!A) return;
  A.innerHTML = html || '';
  A.hidden = !html;
}

/* 关键词选择只影响 chip 的选中态与「带进优化」按钮的文案，不需要整块诊断卡重绘；
   局部更新可以保住键盘焦点（Enter / Space 切换后焦点仍留在原 chip 上）。 */
function paintBringLabel() {
  const btn = document.querySelector('#atsDashL [data-atsd-bring]');
  if (!btn) return;
  const picked = getFocusKeywords().length;
  btn.textContent = picked ? '把选中的 ' + picked + ' 个关键词带进优化' : '把选中的关键词带进优化';
}

function fmtSize(n) {
  const v = Number(n);
  if (!v || v < 0) return '';
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(v < 10240 ? 1 : 0) + ' KB';
  return (v / 1024 / 1024).toFixed(1) + ' MB';
}

/* ---------- 诊断工作台下拉岗位候选（已收藏 + ATS 待优化列表，自动去重、过滤已下线） ---------- */

export function buildDiagJobCandidates() {
  const byId = new Map();
  const order = [];
  const savedSet = state.saved || new Set();
  const favSynced = Boolean(state.bridgeApplied && state.bridgeApplied.favorites);

  function upsert(item, srcTag) {
    const jid = Number(item && (item.jobId || item.id) || 0);
    if (!Number.isFinite(jid) || jid <= 0) return;
    const company = String(item.targetCompany || item.company || item.c || '').trim();
    const title = String(item.targetPosition || item.title || '').trim();
    if (!title) return;
    const k = item.k || (company && title ? jobKey({ c: company, title }) : '');
    if (isJobOffline(k, jid)) return;
    const region = String(item.targetRegion || item.region || countryLabel(item.cc) || ((item.city && item.city !== '—') ? item.city : '') || '').trim();
    const existing = byId.get(jid);
    if (existing) {
      if (existing.sources.indexOf(srcTag) < 0) existing.sources.push(srcTag);
      if (!existing.company && company) existing.company = company;
      if (!existing.region && region) existing.region = region;
      if (!existing.k && k) existing.k = k;
      return;
    }
    const entry = {
      jobId: jid,
      company,
      title,
      region,
      k,
      sources: [srcTag],
    };
    byId.set(jid, entry);
    order.push(entry);
  }

  // 1) ATS 待优化列表（未完成、未下线）
  (state.que.ats || []).forEach((q) => {
    if (!q || !q.k || q.s === 'done') return;
    const j = findJob(q.k) || (state.matchCards && state.matchCards[q.k]) || q.meta || null;
    if (!j) return;
    upsert({
      jobId: j.id || q.jobId,
      company: j.c || j.company,
      title: j.title,
      cc: j.cc,
      city: j.city,
      region: j.region,
      k: q.k,
    }, 'ATS 待优化');
  });

  // 2) 已收藏岗位：先按服务端最新收藏顺序（/api/optimize/job-options），再补充前端实时 state.saved（零延迟）
  (getAtsFavoriteOptions() || []).forEach((fav) => {
    if (!fav || !fav.id) return;
    const fk = (fav.company && fav.title) ? jobKey({ c: fav.company, title: fav.title }) : '';
    if (favSynced && fk && findJob(fk) && !savedSet.has(fk)) return;
    upsert({
      jobId: fav.id,
      company: fav.company,
      title: fav.title,
      region: fav.region,
      k: fk,
    }, '已收藏');
  });

  savedSet.forEach((sk) => {
    const j = findJob(sk) || (state.matchCards && state.matchCards[sk]) || null;
    if (!j) return;
    upsert({
      jobId: j.id,
      company: j.c || j.company,
      title: j.title,
      cc: j.cc,
      city: j.city,
      region: j.region,
      k: sk,
    }, '已收藏');
  });

  lastDiagCandidates = order;
  return order;
}

function diagJobSelectHTML(currentTarget, opts) {
  const candidates = buildDiagJobCandidates();
  const options = candidates.map((c) => ({
    value: String(c.jobId),
    text: [c.company, c.title].filter(Boolean).join(' — '),
    desc: [c.sources.join(' · '), c.region].filter(Boolean).join(' · '),
  }));

  const curId = Number(currentTarget && (currentTarget.jobId || currentTarget.id) || 0);
  const curLabel = [
    currentTarget && (currentTarget.targetCompany || currentTarget.company),
    currentTarget && (currentTarget.targetPosition || currentTarget.position),
  ].filter(Boolean).join(' — ');
  let curValue = curId > 0 ? String(curId) : '';

  if (curValue && !options.some((o) => o.value === curValue) && curLabel) {
    options.unshift({
      value: curValue,
      text: curLabel,
      desc: '当前诊断岗位',
    });
  } else if (!curValue && curLabel) {
    curValue = '__current__';
    options.unshift({
      value: curValue,
      text: curLabel,
      desc: '当前诊断岗位',
    });
  }

  return selectHTML({
    id: (opts && opts.id) || 'diagJobSelect',
    label: '切换目标岗位',
    size: 'sm',
    className: 'atsd-job-sel' + (opts && opts.className ? ' ' + opts.className : ''),
    icon: ICON.brief,
    value: curValue || (options[0] ? options[0].value : ''),
    options,
    placeholder: '暂无已收藏或待优化岗位',
  });
}

export function bindDiagSelectEvents() {
  if (diagSelectBound || typeof document === 'undefined') return;
  diagSelectBound = true;
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el) return;
    if (el.id === 'diagJobSelect') {
      const val = String(el.value || '').trim();
      if (!val || val === '__current__') return;
      const numId = Number(val);
      const list = lastDiagCandidates.length ? lastDiagCandidates : buildDiagJobCandidates();
      const hit = list.find((c) => Number(c.jobId) === numId);
      if (!hit) return;
      DASH.jobKey = hit.k || '';
      setTarget({
        resumeId: getSelectedAtsResumeId(),
        jobId: hit.jobId,
        targetPosition: hit.title,
        targetCompany: hit.company,
        targetRegion: hit.region,
        jdContent: '',
      });
      return;
    }
    if (el.id === 'diagResumeSelect') {
      const rid = String(el.value || '').trim();
      if (rid) setTargetResume(rid);
    }
  });
}

/* ---------- 各种状态 ---------- */

function pickPromptHTML() {
  const candidates = buildDiagJobCandidates();
  if (candidates.length) {
    return '<div class="atsd-card atsd-state">'
      + '<h2>选择一个目标岗位开始诊断</h2>'
      + '<p>从你的「已收藏」或「ATS 待优化」列表里选择目标岗位。诊断不调用模型、不扣积分，同一份简历 + 同一个 JD 永远得到同一口径评分。</p>'
      + '<div class="atsd-state-pick">' + diagJobSelectHTML(null) + '</div>'
      + '</div>';
  }
  return '<div class="atsd-card atsd-state">'
    + '<h2>先收藏或加入待优化岗位</h2>'
    + '<p>诊断工作台自动同步你的「已收藏」与「ATS 待优化」列表。去岗位搜索挑一个感兴趣的岗位，就能零积分实时预览匹配度与缺口。</p>'
    + '<div class="atsd-state-acts"><button type="button" class="btn-lime" data-go="jobs">去岗位搜索挑岗位</button></div>'
    + '</div>';
}

function loadingHTML(t) {
  const name = [t && t.targetCompany, t && t.targetPosition].filter(Boolean).join(' — ') || '目标岗位';
  return '<div class="atsd-card atsd-state"><h2>正在诊断</h2>'
    + '<p>正在对照「' + esc(name) + '」的 JD 解析简历：格式兼容性、关键词覆盖、经历相关度、成果量化。</p>'
    + '<div class="atsd-skel"><i></i><i></i><i></i></div></div>';
}

function errorHTML(err) {
  const msg = (err && (err.serverMessage || err.message)) || '诊断失败';
  const t = getTarget();
  const isOff = Boolean((err && (err.status === 404 || err.status === 410)) || /不存在|已下架|已下线/.test(String(msg)));
  const candidates = buildDiagJobCandidates();
  const pickerHTML = candidates.length
    ? '<div class="atsd-state-pick"><label class="atsd-state-lbl">切换其他已收藏 / 待优化岗位</label>' + diagJobSelectHTML(t) + '</div>'
    : '';
  if (isOff) {
    const sim = similarJobBtnHTML({
      jobId: t && t.jobId,
      title: t && t.targetPosition,
      company: t && t.targetCompany,
      cls: 'btn-lime',
    });
    return '<div class="atsd-card atsd-state atsd-state-err"><h2>该岗位已下线，无法继续诊断</h2>'
      + '<p>目标岗位已从在招列表下架，可查看当前在招的相似岗位，或直接从下拉列表中切换到其他在招目标岗位。</p>'
      + pickerHTML
      + '<div class="atsd-state-acts">' + sim + '<button type="button" class="btn-ghost" data-go="jobs">去岗位搜索</button></div></div>';
  }
  const retry = '<button type="button" class="btn-ghost" data-atsd-retry>重新诊断</button>';
  return '<div class="atsd-card atsd-state atsd-state-err"><h2>这次没拿到诊断结果</h2>'
    + '<p>' + esc(msg) + '。诊断接口挂了就显示错误态，不会用示例分数顶替。</p>'
    + pickerHTML
    + '<div class="atsd-state-acts">' + retry + '</div></div>';
}

/* ---------- 上下文条（当前简历 + 下拉换岗位 + 岗位信息） ---------- */

function ctxHTML(data) {
  const r = (data && data.resume) || {};
  const tg = (data && data.target) || {};
  const t = getTarget() || {};
  const meta = [fmtSize(r.sizeBytes), r.pages ? r.pages + ' 页' : ''].filter(Boolean).join(' · ');
  const jdLine = tg.jdChars ? 'JD ' + tg.jdChars + ' 字 · ' + (tg.jdKeywordCount || 0) + ' 个关键词' : '';
  const resumes = confirmedResumes();
  const curRid = getSelectedAtsResumeId();
  const resumeControl = resumes.length > 1
    ? selectHTML({
      id: 'diagResumeSelect',
      label: '切换当前简历',
      size: 'sm',
      className: 'atsd-res-sel',
      icon: ICON.doc,
      value: curRid,
      options: resumes.map((it) => ({ value: String(it.realId), text: it.name })),
    })
    : '<b class="atsd-res-name" title="' + esc(r.fileName || r.name || '') + '">' + esc(r.fileName || r.name || '未命名简历') + '</b>';

  const activeTarget = {
    jobId: Number(tg.jobId || t.jobId || 0),
    targetCompany: tg.company || t.targetCompany || '',
    targetPosition: tg.position || t.targetPosition || '',
  };

  return '<div class="atsd-ctx">'
    + '<div class="atsd-ctx-row atsd-ctx-res"><span class="k">当前简历</span>'
    + '<div class="atsd-ctx-main">' + resumeControl + '</div>'
    + (meta ? '<span class="m atsd-meta-pill">' + esc(meta) + '</span>' : '')
    + '</div>'
    + '<div class="atsd-ctx-row atsd-ctx-job"><span class="k">目标岗位</span>'
    + '<div class="atsd-ctx-main">' + diagJobSelectHTML(activeTarget) + '</div>'
    + '<span class="atsd-ctx-acts">'
    + (jdLine ? '<span class="m atsd-meta-pill">' + esc(jdLine) + '</span>' : '')
    + (activeTarget.jobId > 0 ? '<button type="button" class="atsd-swap jinfo-btn" data-job-info="' + esc(String(activeTarget.jobId)) + '">岗位信息</button>' : '')
    + '</span></div>'
    + '</div>';
}

/* ---------- 左栏诊断卡 ---------- */

function tabsHTML(data) {
  const missing = (((data.keywords || {}).hard || {}).missing) || [];
  const issues = (data.impact && data.impact.issues) || [];
  const checks = (data.format && data.format.checks) || [];
  const fmtOk = checks.length > 0 && checks.every((c) => c && c.status === 'pass');
  const rows = [
    { k: 'skills', label: '核心技能缺失', badge: String(missing.length), icon: ICON.warn },
    { k: 'impact', label: '经历量化与润色', badge: String(issues.length), icon: ICON.bolt },
    { k: 'format', label: '格式兼容性', badge: fmtOk ? '全绿' : '有问题', icon: ICON.doc },
  ];
  return '<div class="atsd-tabs" role="tablist">' + rows.map((r) => (
    '<button type="button" role="tab" class="atsd-tab' + (DASH.tab === r.k ? ' on' : '') + '"'
    + ' aria-selected="' + (DASH.tab === r.k ? 'true' : 'false') + '" data-atsd-tab="' + r.k + '">'
    + '<i class="ic">' + r.icon + '</i><span>' + r.label + '</span>'
    + '<em class="n">' + esc(r.badge) + '</em></button>'
  )).join('') + '</div>';
}

function skillsPanel(data) {
  const hard = (data.keywords || {}).hard || {};
  const missing = Array.isArray(hard.missing) ? hard.missing : [];
  const sug = Array.isArray(data.suggestions) ? data.suggestions.filter(Boolean) : [];
  const picked = getFocusKeywords().length;
  const chips = missing.length
    ? missing.map((x) => {
      const name = String((x && x.name) || '');
      const on = hasFocus(name);
      const imp = x && x.importance === 'must_have' ? ' must' : '';
      return '<button type="button" class="atsd-kw' + (on ? ' on' : '') + imp + '" data-atsd-kw="' + esc(name) + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(name) + '</button>';
    }).join('')
    : '<div class="atsd-note">这份 JD 的硬技能已经全部命中，没有缺口。</div>';
  return '<div class="atsd-panel">'
    + '<div class="atsd-hint">缺失核心技术关键词'
    + '<span>点一下即「优先覆盖」，优化时会作为硬约束写进提示词</span></div>'
    + '<div class="atsd-chips">' + chips + '</div>'
    + (sug.length
      ? '<div class="atsd-sug"><i class="ic">' + ICON.bulb + '</i>'
      + '<div class="atsd-sug-txt"><b>AI 建议</b>'
      + '<ul class="atsd-sug-list">' + sug.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>'
      + '</div>'
      + '<button type="button" class="atsd-sug-btn" data-atsd-bring>'
      + (picked ? '把选中的 ' + picked + ' 个关键词带进优化' : '把选中的关键词带进优化') + '</button></div>'
      : '')
    + '</div>';
}

function impactPanel(data) {
  const impact = data.impact || {};
  const issues = Array.isArray(impact.issues) ? impact.issues : [];
  if (!issues.length) {
    const bullets = Number(impact.bulletCount) || 0;
    return '<div class="atsd-panel"><div class="atsd-note">'
      + (bullets ? '共 ' + bullets + ' 条要点，没有命中量化 / 动词问题。' : '引擎没有从这份简历里读到可诊断的经历要点。')
      + '</div></div>';
  }
  return '<div class="atsd-panel">' + issues.map((it, i) => (
    '<div class="atsd-issue">'
    + '<div class="atsd-issue-h"><span class="n">' + (i + 1) + '</span>'
    + '<b>' + esc(it.entry || it.section || '经历要点') + '</b>'
    + '<em>' + esc(KIND_LABEL[it.kind] || it.kind || '') + '</em></div>'
    + '<div class="atsd-orig"><span class="k">原文</span><p>' + esc(it.text || '') + '</p></div>'
    + '<div class="atsd-why"><span class="k">引擎判定</span>' + esc(it.note || '这条要点需要改写') + '</div>'
    + '<div class="atsd-pend">等优化后给出可采纳改写</div>'
    + '</div>'
  )).join('') + '</div>';
}

function formatPanel(data) {
  const format = data.format || {};
  const checks = Array.isArray(format.checks) ? format.checks : [];
  const file = format.file || {};
  const rows = checks.length
    ? checks.map((c) => (
      '<div class="atsd-check ' + esc(c.status || 'warn') + '">'
      + '<span class="st" aria-hidden="true">' + (c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : '!') + '</span>'
      + '<b>' + esc(c.label || c.key || '') + '</b>'
      + '<span class="d">' + esc(c.detail || CHECK_LABEL[c.status] || '') + '</span>'
      + '</div>'
    )).join('')
    : '<div class="atsd-note">引擎这次没有返回格式检查项。</div>';
  const fileLine = [file.name, fmtSize(file.sizeBytes), file.pages ? file.pages + ' 页' : '', file.type ? String(file.type).toUpperCase() : '']
    .filter(Boolean).join(' · ');
  return '<div class="atsd-panel">' + rows
    + (fileLine ? '<div class="atsd-fileline">解析文件：' + esc(fileLine) + '</div>' : '')
    + '</div>';
}

function savedOptBannerHTML(savedOpt) {
  if (!savedOpt) return '';
  const hasScores = savedOpt.beforeScore != null && savedOpt.afterScore != null;
  const diff = hasScores ? savedOpt.afterScore - savedOpt.beforeScore : null;
  const diffTxt = diff != null ? (diff > 0 ? '+' + diff + ' 分' : diff < 0 ? diff + ' 分' : '持平') : '';
  const diffCls = diff != null ? (diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat') : '';
  const scoreMeta = hasScores
    ? '<span class="atsd-opt-sc">原简历 <b>' + savedOpt.beforeScore + '</b> → 优化版 <b>' + savedOpt.afterScore + '</b>'
      + '<em class="' + diffCls + '">' + esc(diffTxt) + '</em></span>'
    : (savedOpt.afterScore != null ? '<span class="atsd-opt-sc">优化版得分 <b>' + savedOpt.afterScore + '</b> / 100</span>' : '');
  const mockBtn = savedOpt.k
    ? '<button type="button" class="btn-ghost" data-ats-to-mock="' + esc(savedOpt.k) + '">去 AI Mock 模拟 →</button>'
    : '';
  return '<div class="atsd-opt-banner" id="atsDashOptBanner">'
    + '<div class="atsd-opt-main">'
    + '<span class="atsd-opt-tag">✓ 已保存优化版</span>'
    + scoreMeta
    + '</div>'
    + '<div class="atsd-opt-acts">'
    + '<button type="button" class="btn-lime" data-atsd-open-saved>查看 / 修改对比版</button>'
    + '<button type="button" class="btn-ghost" data-ats-export="docx">导出 .docx</button>'
    + mockBtn
    + '</div></div>';
}

function ctaHTML(data, savedOpt) {
  const missing = (((data.keywords || {}).hard || {}).missing) || [];
  const issues = (data.impact && data.impact.issues) || [];
  const parts = [];
  if (missing.length) parts.push('补齐 ' + missing.length + ' 个关键词缺口');
  if (issues.length) parts.push('改写 ' + issues.length + ' 条经历要点');
  const note = savedOpt
    ? '当前岗位已有已保存优化版（可在上方直接查看或导出）；重新生成将按最新关键词消耗积分'
    : (parts.length
      ? '将' + parts.join('、') + '；逐条采纳后才算定稿，优化会消耗积分'
      : '这份简历与该 JD 已基本对齐，仍可生成一次对照版本');
  const label = savedOpt ? '重新生成一版优化简历' : 'AI 一键优化简历';
  return '<button type="button" class="atsd-cta" data-atsd-go><i class="ic">' + ICON.spark + '</i>' + label + '</button>'
    + '<p class="atsd-cta-note">' + esc(note) + '</p>';
}

function warningsHTML(data) {
  const list = Array.isArray(data.warnings) ? data.warnings.filter(Boolean) : [];
  if (!list.length) return '';
  return '<div class="atsd-warn">' + list.map((w) => '<span>' + esc(w) + '</span>').join('') + '</div>';
}

function cardHTML(data, savedOpt) {
  const panel = DASH.tab === 'impact' ? impactPanel(data)
    : DASH.tab === 'format' ? formatPanel(data) : skillsPanel(data);
  return '<div class="atsd-card atsd-diag">'
    + '<div class="atsd-card-h"><h2>简历深度诊断与优化建议</h2><span>Diagnostics &amp; Live Enhancements</span></div>'
    + tabsHTML(data)
    + panel
    + warningsHTML(data)
    + ctaHTML(data, savedOpt)
    + '</div>';
}

/* ---------- 视图编排 ---------- */

function ensureDefaultTarget() {
  const rid = getSelectedAtsResumeId();
  if (!rid) return;
  ensureAtsOptions();
  const t = getTarget();
  const resumes = confirmedResumes();
  if (t && t.resumeId && resumes.some((it) => String(it.realId) === String(t.resumeId))) return;
  if (t) {
    setTarget({ resumeId: rid });
    return;
  }
  const candidates = buildDiagJobCandidates();
  const waitFirst = candidates.find((c) => c.sources.indexOf('ATS 待优化') > -1);
  if (waitFirst) {
    DASH.jobKey = waitFirst.k || '';
    setTarget({
      resumeId: rid,
      jobId: waitFirst.jobId,
      targetPosition: waitFirst.title,
      targetCompany: waitFirst.company,
      targetRegion: waitFirst.region,
      jdContent: '',
    });
    return;
  }
  const auto = firstPickableJob();
  if (auto) {
    setTarget(Object.assign({ resumeId: rid }, auto));
    return;
  }
  if (!optionsSettled()) return;
  if (candidates.length) {
    const first = candidates[0];
    DASH.jobKey = first.k || '';
    setTarget({
      resumeId: rid,
      jobId: first.jobId,
      targetPosition: first.title,
      targetCompany: first.company,
      targetRegion: first.region,
      jdContent: '',
    });
    return;
  }
  restoreTargetFromHistory({ resumes, selectedResumeId: rid });
}

export function renderAtsView() {
  if (busy) return;
  busy = true;
  try {
    if (state.view === 'ats') {
      renderAtsServerHistory();
      return;
    }
    if (state.view !== 'diag') return;
    const L = $('#atsDashL'), R = $('#atsDashR');
    if (!L || !R) return;
    const dash = $('#atsDash');
    const confirmed = confirmedResumes();
    const cachedItems = (state.resData && Array.isArray(state.resData.items)) ? state.resData.items : [];
    const hasCachedConfirmed = cachedItems.some((it) => it && it.realId && it.confirmed);
    const resumesLoading = !isGuestSession() && window.LXR && window.LXR.resumesReady === false && !confirmed.length;
    if (resumesLoading && hasCachedConfirmed) {
      setAtsEmptyMode(false);
      if (dash) dash.classList.add('is-single');
      L.innerHTML = '<div class="atsd-card atsd-state">'
        + '<h2>正在同步诊断工作台…</h2>'
        + '<p>正在载入你已确认的简历与目标岗位诊断结果，请稍候。</p>'
        + '<div class="atsd-skel" aria-hidden="true"><i></i><i></i><i></i></div>'
        + '</div>';
      R.innerHTML = '';
      paintAssistant('');
      renderAtsWorkspace();
      return;
    }
    const empty = !confirmed.length;
    setAtsEmptyMode(empty);
    if (empty) {
      if (dash) dash.classList.remove('is-single');
      paintAtsEmpty(L);
      R.innerHTML = '';
      renderAtsWorkspace();
      return;
    }
    ensureDefaultTarget();
    const t = getTarget();
    if (t && !getDiagnose() && !getDiagnoseError() && !isDiagnosing()) refreshDiagnose();
    const data = getDiagnose();
    const err = getDiagnoseError();
    const waitingOpts = !t && !optionsSettled();
    const singleCol = !t || Boolean(err) || !data;
    if (dash) dash.classList.toggle('is-single', singleCol);
    if (waitingOpts) {
      L.innerHTML = loadingHTML(null);
      R.innerHTML = '';
      paintAssistant('');
    } else if (!t) {
      L.innerHTML = pickPromptHTML();
      R.innerHTML = '';
      paintAssistant('');
    } else if (err) {
      L.innerHTML = errorHTML(err);
      R.innerHTML = '';
      paintAssistant('');
    } else if (!data) {
      L.innerHTML = loadingHTML(t);
      R.innerHTML = '';
      paintAssistant('');
    } else {
      const savedOpt = getSavedOptForTarget(t);
      L.innerHTML = ctxHTML(data) + savedOptBannerHTML(savedOpt) + cardHTML(data, savedOpt);
      R.innerHTML = renderAtsReport(data, savedOpt);
      paintAssistant(renderAtsAssistant());
    }
    renderAtsWorkspace();
  } finally {
    busy = false;
  }
}

export function handleAtsDashClick(e) {
  if (e.target.closest('[data-ats-back-list]')) {
    closeAtsDetail();
    if (typeof hooks.go === 'function') hooks.go('ats');
    return true;
  }
  const histDiagBtn = e.target.closest('[data-ats-hist-diag]');
  if (histDiagBtn) {
    const id = String(histDiagBtn.dataset.atsHistDiag || '');
    const items = getAtsHistoryState().items || [];
    const rec = items.find((it) => String(it && it.id) === id);
    if (rec) {
      const histKey = (rec.target_company && rec.target_position) ? (rec.target_company + '|' + rec.target_position) : '';
      if (isJobOffline(histKey, rec.job_id, rec)) {
        openSimilarJobs({ jobId: rec.job_id, title: rec.target_position, company: rec.target_company });
        return true;
      }
      const target = targetFromHistoryRecord(rec, confirmedResumes(), getSelectedAtsResumeId());
      if (target) setTarget(target);
      openAtsDetail({ jobKey: histKey });
    }
    return true;
  }
  const histBtn = e.target.closest('[data-ats-hist-open]');
  if (histBtn) {
    const id = String(histBtn.dataset.atsHistOpen || '');
    const items = getAtsHistoryState().items || [];
    const rec = items.find((it) => String(it && it.id) === id);
    if (rec) {
      const target = targetFromHistoryRecord(rec, confirmedResumes(), getSelectedAtsResumeId());
      if (target) setTarget(target);
      openHistoryOpt(rec);
    }
    return true;
  }
  if (handleAtsEmptyClick(e)) return true;
  const tab = e.target.closest('[data-atsd-tab]');
  if (tab) {
    DASH.tab = tab.dataset.atsdTab || 'skills';
    renderAtsView();
    return true;
  }
  const kw = e.target.closest('[data-atsd-kw]');
  if (kw) {
    const name = kw.dataset.atsdKw || '';
    toggleFocus(name, { silent: true });
    const on = hasFocus(name);
    kw.classList.toggle('on', on);
    kw.setAttribute('aria-pressed', on ? 'true' : 'false');
    paintBringLabel();
    return true;
  }
  if (e.target.closest('[data-atsd-hist]')) {
    openAtsPanel('history');
    return true;
  }
  if (e.target.closest('[data-atsd-open-saved]')) {
    const t = getTarget();
    if (!openSavedOptForTarget(t)) toast('未找到该岗位的已保存优化版本');
    return true;
  }
  if (e.target.closest('[data-atsd-retry]')) {
    refreshDiagnose();
    return true;
  }
  if (e.target.closest('[data-atsd-bring]')) {
    if (!getFocusKeywords().length) {
      toast('先点选要优先覆盖的关键词');
      return true;
    }
    startAtsOptimize();
    return true;
  }
  const run = e.target.closest('[data-atsd-go]');
  if (run) {
    if (!run.disabled) startAtsOptimize();
    return true;
  }
  return false;
}
