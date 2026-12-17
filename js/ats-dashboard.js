/* ATS 诊断工作台（`#v-ats` 左栏 + 视图编排）：
   页面头积分、上下文条（简历 / 目标岗位 / 换岗位）、左侧诊断卡（三个 Tab、优先覆盖关键词、
   量化与格式诊断、一键优化 CTA），右栏交给 ats-report.js。
   没有已确认简历时整屏交给 ats-empty.js（上传 / 导入卡 + 能力卡）。
   这里只渲染诊断结果，请求与缓存都在 ats-diagnose-state.js。 */
import { hooks, findJob, countryLabel, isGuestSession } from './state.js';
import { $, esc, toast } from './ui.js';
import {
  getDiagnose, getDiagnoseError, getTarget, getFocusKeywords, hasFocus,
  toggleFocus, refreshDiagnose, setTarget, isDiagnosing,
} from './ats-diagnose-state.js';
import {
  confirmedResumes, getSelectedAtsResumeId, renderAtsWorkspace, openAtsPanel, closeAtsPanel, firstPickableJob,
  ensureAtsOptions, optionsSettled, getAtsHistoryState, refreshAtsHistory,
} from './ats-workspace.js';
import { renderAtsReport, renderAtsAssistant } from './ats-report.js';
import { startAtsOptimize, openHistoryOpt, getSavedOptForTarget, openSavedOptForTarget } from './ats.js';
import { restoreTargetFromHistory, targetFromHistoryRecord } from './ats-history-target.js';
import { paintAtsEmpty, setAtsEmptyMode, handleAtsEmptyClick } from './ats-empty.js';

const DASH = { tab: 'skills', detailOpen: false, jobKey: '' };
let busy = false;

export function isAtsDetailOpen() { return DASH.detailOpen; }
export function getAtsDetailJobKey() { return DASH.jobKey; }

function syncDetailClass() {
  const v = $('#v-ats');
  if (v) v.classList.toggle('is-detail', DASH.detailOpen);
}

export function closeAtsDetail() {
  DASH.detailOpen = false;
  DASH.jobKey = '';
  closeAtsPanel();
  syncDetailClass();
  if (typeof hooks.renderQueue === 'function') hooks.renderQueue('ats');
}

export function closeAtsPasteModal() {
  const m = $('#atsPasteMask');
  if (!m) return;
  m.classList.remove('on');
  m.setAttribute('aria-hidden', 'true');
}

export function openAtsPasteModal() {
  const m = $('#atsPasteMask');
  if (!m) { openAtsDetail({ jobKey: '', openPanel: 'target' }); return; }
  const resumes = confirmedResumes();
  const note = $('#atsModalResNote');
  if (note) {
    if (resumes.length) {
      const rid = getSelectedAtsResumeId();
      const cur = resumes.find((r) => String(r.realId) === String(rid)) || resumes[0];
      note.textContent = '使用简历：' + (cur && cur.name ? cur.name : '当前已确认简历');
      note.classList.remove('warn');
    } else {
      note.textContent = '尚未确认简历：提交后保留此 JD，上传确认即可自动诊断';
      note.classList.add('warn');
    }
  }
  m.classList.add('on');
  m.setAttribute('aria-hidden', 'false');
  const pos = $('#atsModalPos');
  const jd = $('#atsModalJd');
  setTimeout(() => {
    const focusEl = (pos && !pos.value.trim()) ? pos : jd;
    if (focusEl) try { focusEl.focus(); } catch (e) {}
  }, 40);
}

export function submitAtsPasteModal() {
  const posEl = $('#atsModalPos');
  const coEl = $('#atsModalCo');
  const regEl = $('#atsModalReg');
  const jdEl = $('#atsModalJd');
  const targetPosition = posEl ? posEl.value.trim() : '';
  const targetCompany = coEl ? coEl.value.trim() : '';
  const targetRegion = regEl ? regEl.value.trim() : '';
  const jdContent = jdEl ? jdEl.value.trim() : '';
  if (!targetPosition) {
    toast('请先填写目标岗位名称');
    if (posEl) posEl.focus();
    return false;
  }
  if (jdContent.length < 15) {
    toast('请粘贴完整 JD 原文（至少 15 字），再开始诊断');
    if (jdEl) jdEl.focus();
    return false;
  }
  const rid = getSelectedAtsResumeId();
  setTarget({
    resumeId: rid || '',
    jobId: 0,
    targetPosition,
    targetCompany,
    targetRegion,
    jdContent,
  });
  closeAtsPasteModal();
  openAtsDetail({ jobKey: '' });
  if (!confirmedResumes().length) {
    toast('已暂存外部 JD，上传并确认简历后自动开始诊断');
  }
  return true;
}

export function openAtsDetail(opts) {
  DASH.detailOpen = true;
  if (opts && opts.jobKey != null) DASH.jobKey = String(opts.jobKey || '');
  syncDetailClass();
  renderAtsView();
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
  setTarget({
    resumeId: rid || '',
    jobId: Number(j.id) || 0,
    targetPosition: j.title || '',
    targetCompany: j.c || '',
    targetRegion: countryLabel(j.cc) || ((j.city && j.city !== '—') ? j.city : ''),
    jdContent: '',
  });
  openAtsDetail({ jobKey: k });
  return true;
}

export function openAtsDetailFromRunner(opt) {
  DASH.detailOpen = true;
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
  syncDetailClass();
  renderAtsView();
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
    return '<div class="ms-rep-row"><div class="ms-rep-main"><b>' + esc(title) + '</b>'
      + '<span>' + esc(sc) + (dt ? ' · ' + dt : '') + '</span></div>'
      + '<div class="ms-rep-acts">'
      + '<button type="button" class="ms-rep-btn" data-ats-hist-diag="' + esc(String(item.id)) + '">进入诊断</button>'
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

function paintHead() {
  const el = $('#atsBalTxt');
  if (!el) return;
  const credits = window.LXR && window.LXR.credits;
  const bal = credits ? Number(credits.balance) : NaN;
  el.textContent = Number.isFinite(bal) ? '剩余积分 ' + bal : '剩余积分 —';
}

/* 引擎名必须来自诊断响应的 engine.name / version，不写死设计稿里的 Mainstream v2.4。 */
function paintEngine(data) {
  const el = $('#atsEngineBadge');
  if (!el) return;
  const e = (data && data.engine) || null;
  if (!e || !e.name) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.textContent = 'ATS 引擎：' + e.name + (e.version ? ' v' + e.version : '');
  el.hidden = false;
}

/* ---------- 各种状态 ---------- */

function pickPromptHTML() {
  return '<div class="atsd-card atsd-state">'
    + '<h2>选一个目标岗位开始诊断</h2>'
    + '<p>从收藏 / 已投递里挑一个岗位，或直接粘贴外部 JD。诊断不调用模型、不扣积分，'
    + '同一份简历 + 同一个 JD 永远得到同一个分数。</p>'
    + '<div class="atsd-state-acts"><button type="button" class="btn-lime" data-atsd-target>选择目标岗位</button></div>'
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
  const retry = '<button type="button" class="btn-ghost" data-atsd-retry>重新诊断</button>';
  const swap = '<button type="button" class="btn-ghost" data-atsd-target>换岗位</button>';
  return '<div class="atsd-card atsd-state atsd-state-err"><h2>这次没拿到诊断结果</h2>'
    + '<p>' + esc(msg) + '。诊断接口挂了就显示错误态，不会用示例分数顶替。</p>'
    + '<div class="atsd-state-acts">' + retry + swap + '</div></div>';
}

/* ---------- 上下文条 ---------- */

function ctxHTML(data) {
  const r = (data && data.resume) || {};
  const tg = (data && data.target) || {};
  const meta = [fmtSize(r.sizeBytes), r.pages ? r.pages + ' 页' : ''].filter(Boolean).join(' · ');
  const jobLine = [tg.company, tg.position].filter(Boolean).join(' — ');
  const jdLine = tg.jdChars ? 'JD ' + tg.jdChars + ' 字 · ' + (tg.jdKeywordCount || 0) + ' 个关键词' : '';
  return '<div class="atsd-ctx">'
    + '<div class="atsd-ctx-row"><span class="k">当前简历</span>'
    + '<b title="' + esc(r.fileName || r.name || '') + '">' + esc(r.fileName || r.name || '未命名简历') + '</b>'
    + (meta ? '<span class="m">' + esc(meta) + '</span>' : '') + '</div>'
    + '<div class="atsd-ctx-row"><span class="k">目标岗位</span>'
    + '<b title="' + esc(jobLine) + '">' + esc(jobLine || '未指定岗位') + '</b>'
    + (jdLine ? '<span class="m">' + esc(jdLine) + '</span>' : '')
    + '<button type="button" class="atsd-swap" data-atsd-target>换岗位</button></div>'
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
  const t = getTarget();
  const resumes = confirmedResumes();
  if (t && t.resumeId && resumes.some((it) => String(it.realId) === String(t.resumeId))) return;
  // 走到这里的目标可能是空状态里预选的岗位（没有简历），或简历已不可用的旧目标：接上当前简历。
  if (t) {
    setTarget({ resumeId: rid });
    return;
  }
  ensureAtsOptions(); // 收藏 / 投递列表还没到，回来之后 hooks.renderAtsWorkspace 会再渲染一次
  const auto = firstPickableJob();
  if (auto) {
    setTarget(Object.assign({ resumeId: rid }, auto));
  } else if (optionsSettled()) {
    // 收藏 / 投递为空：用最近一条优化历史的目标恢复诊断工作台，避免停在选岗空态。
    restoreTargetFromHistory({ resumes, selectedResumeId: rid });
  }
}

export function renderAtsView() {
  if (busy) return;
  busy = true;
  try {
    syncDetailClass();
    renderAtsServerHistory();
    if (!DASH.detailOpen) return;
    paintHead();
    paintEngine(getDiagnose());
    const L = $('#atsDashL'), R = $('#atsDashR');
    if (!L || !R) return;
    const empty = !confirmedResumes().length;
    setAtsEmptyMode(empty);
    if (empty) {
      paintAtsEmpty(L);
      R.innerHTML = '';
      paintEngine(null);
      renderAtsWorkspace();
      return;
    }
    ensureDefaultTarget();
    const t = getTarget();
    // 目标是持久化的（刷新 / 换视图回来）：有目标但还没有诊断结果时补一次请求。
    if (t && !getDiagnose() && !getDiagnoseError() && !isDiagnosing()) refreshDiagnose();
    const data = getDiagnose();
    const err = getDiagnoseError();
    if (!t) {
      L.innerHTML = pickPromptHTML();
      R.innerHTML = '';
      paintAssistant('');
      paintEngine(null);
    } else if (err) {
      L.innerHTML = errorHTML(err);
      R.innerHTML = '';
      paintAssistant('');
      paintEngine(null);
    } else if (!data) {
      L.innerHTML = loadingHTML(t);
      R.innerHTML = '';
      paintAssistant('');
      paintEngine(null);
    } else {
      const savedOpt = getSavedOptForTarget(t);
      L.innerHTML = ctxHTML(data) + savedOptBannerHTML(savedOpt) + cardHTML(data, savedOpt);
      R.innerHTML = renderAtsReport(data, savedOpt);
      paintAssistant(renderAtsAssistant());
      paintEngine(data);
    }
    renderAtsWorkspace();
  } finally {
    busy = false;
  }
}

export function handleAtsDashClick(e) {
  if (e.target.closest('[data-ats-back-list]')) {
    closeAtsDetail();
    return true;
  }
  if (e.target.closest('[data-atspaste-close]')) {
    closeAtsPasteModal();
    return true;
  }
  if (e.target.closest('#atsCustomOpen') || e.target.closest('[data-ats-custom]')) {
    openAtsPasteModal();
    return true;
  }
  if (e.target.closest('#atsOpenDash')) {
    openAtsDetail({ jobKey: '' });
    return true;
  }
  const histDiagBtn = e.target.closest('[data-ats-hist-diag]');
  if (histDiagBtn) {
    const id = String(histDiagBtn.dataset.atsHistDiag || '');
    const items = getAtsHistoryState().items || [];
    const rec = items.find((it) => String(it && it.id) === id);
    if (rec) {
      const target = targetFromHistoryRecord(rec, confirmedResumes(), getSelectedAtsResumeId());
      if (target) setTarget(target);
      openAtsDetail({ jobKey: '' });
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
  if (e.target.closest('[data-atsd-target]')) {
    openAtsPanel('target');
    return true;
  }
  if (e.target.closest('[data-atsd-hist]')) {
    openAtsPanel('history');
    return true;
  }
  if (e.target.closest('[data-atsd-reupload]')) {
    toast('去简历页重新上传并确认求职画像');
    hooks.go('resume');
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
