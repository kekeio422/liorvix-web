import { K_MINI, K_SET, PPL, hooks, lookupCompanyLogo, lsGet, lsSet, state } from './state.js';

export const LAST_VIEW_KEY = 'lrx_last_view_v1';
const viewScroll = {};

export function $(s) {
  return document.querySelector(s);
}

export function $$(s) {
  return Array.prototype.slice.call(document.querySelectorAll(s));
}

export function key(j) {
  return j.c + '|' + j.title;
}

export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* 队列 / 详情里那行「公司 · 城市 · 级别」：缺的字段直接不写，不留空分隔符 */
export function jobMetaLine(j) {
  return [j.c, j.city, j.level].filter((x) => x && x !== '—').map((x) => esc(x)).join(' · ');
}

export const SV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
export const IC = {
  pin: SV + '<path d="M12 21.2c4.2-4.5 7-8.2 7-11.6a7 7 0 1 0-14 0c0 3.4 2.8 7.1 7 11.6Z"/><circle cx="12" cy="9.6" r="2.6"/></svg>',
  brief: SV + '<rect x="2.8" y="7.2" width="18.4" height="13" rx="2.6"/><path d="M9 7.2V5.6A1.6 1.6 0 0 1 10.6 4h2.8A1.6 1.6 0 0 1 15 5.6v1.6"/><path d="M2.8 12.4h18.4"/></svg>',
  pay: SV + '<rect x="2.5" y="6.4" width="19" height="11.2" rx="2.6"/><circle cx="12" cy="12" r="2.5"/><path d="M6.2 9.4v5.2M17.8 9.4v5.2"/></svg>',
  cap: SV + '<path d="M2.6 8.6 12 4.2l9.4 4.4L12 13 2.6 8.6Z"/><path d="M6.6 10.8V15c0 1.6 2.4 2.8 5.4 2.8s5.4-1.2 5.4-2.8v-4.2"/><path d="M21.4 8.6v4.4"/></svg>',
  doc: SV + '<path d="M14.2 3.2H7.4a2.2 2.2 0 0 0-2.2 2.2v13.2a2.2 2.2 0 0 0 2.2 2.2h9.2a2.2 2.2 0 0 0 2.2-2.2V8.6Z"/><path d="M14.2 3.2v5.4h4.6"/><path d="m9.4 14.6 1.9 1.9 3.4-3.8"/></svg>',
  scan: SV + '<path d="M4 8.4V6.4A2.4 2.4 0 0 1 6.4 4h2M15.6 4h2A2.4 2.4 0 0 1 20 6.4v2M20 15.6v2a2.4 2.4 0 0 1-2.4 2.4h-2M8.4 20h-2A2.4 2.4 0 0 1 4 17.6v-2"/><path d="m9.2 11.8 2 2 3.6-4"/></svg>',
  spark: SV + '<path d="M10.6 3.2 12.4 8l4.8 1.8-4.8 1.8-1.8 4.8-1.8-4.8L4 9.8 8.8 8Z"/><path d="m17.8 14.4.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9Z"/></svg>',
  chat: SV + '<path d="M20.6 11.7c0 4-3.85 7.2-8.6 7.2-1.1 0-2.2-.18-3.2-.5L4 20.4l1.45-3.6A6.9 6.9 0 0 1 3.4 11.7c0-4 3.85-7.2 8.6-7.2s8.6 3.2 8.6 7.2Z"/></svg>',
  mic: SV + '<rect x="9" y="2.6" width="6" height="10.4" rx="3"/><path d="M6 11a6 6 0 0 0 12 0"/><path d="M12 17v4M9 21h6"/></svg>',
  heart: SV + '<path d="M12 20.3 4.9 13.2a4.7 4.7 0 0 1 6.6-6.6l.5.5.5-.5a4.7 4.7 0 0 1 6.6 6.6Z"/></svg>',
  trash: SV + '<path d="M4 7h16M9.5 7V4.8h5V7M6.6 7l.9 12.2h9l.9-12.2"/></svg>',
  play: SV + '<path d="m8 5 11 7-11 7Z"/></svg>',
  clock: SV + '<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 1.9"/></svg>',
  grid: SV + '<rect x="3.4" y="3.4" width="7" height="7" rx="2"/><rect x="13.6" y="3.4" width="7" height="7" rx="2"/><rect x="3.4" y="13.6" width="7" height="7" rx="2"/><rect x="13.6" y="13.6" width="7" height="7" rx="2"/></svg>',
  chk: SV + '<path d="m4.8 12.6 4.6 4.6L19.4 6.6"/></svg>',
};

export function ago(m) {
  if (m < 60) return m + ' 分钟前';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' 小时前';
  const d = Math.round(h / 24);
  if (d === 1) return '昨天';
  if (d < 7) return d + ' 天前';
  return Math.round(d / 7) + ' 周前';
}

const NUM_FMT = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

export function fmtN(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return String(n ?? '');
  const rounded = Math.abs(num - Math.round(num)) < 1e-6 ? Math.round(num) : Math.round(num * 100) / 100;
  return NUM_FMT.format(rounded);
}

export function fmtTs(ts) {
  const d = new Date(ts);
  const z = (n) => (n < 10 ? '0' + n : '' + n);
  return (d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
}

let toastT = null;
export function toast(msg) {
  const msgEl = $('#toastMsg');
  const boxEl = $('#toast');
  if (!msgEl || !boxEl) return;
  msgEl.textContent = msg;
  boxEl.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => { boxEl.classList.remove('on'); }, 2300);
}

export function renderPlgPager(total, page) {
  const pg = $('#ptsPager');
  if (!pg) return;
  if (total <= 1) { pg.innerHTML = ''; return; }
  const chevL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg>';
  const chevR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m10 6 6 6-6 6"/></svg>';
  let html = '<button class="pg" data-ppg="prev"' + (page === 1 ? ' disabled' : '') + ' aria-label="上一页">' + chevL + '</button>';
  const shown = [];
  for (let n = 1; n <= total; n++) {
    if (total <= 7 || n === 1 || n === total || Math.abs(n - page) <= 1) shown.push(n);
    else if (shown[shown.length - 1] !== 0) shown.push(0);
  }
  shown.forEach((n) => {
    html += n === 0
      ? '<span class="pgd">…</span>'
      : '<button class="pg ' + (n === page ? 'on' : '') + '" data-ppg="' + n + '">' + n + '</button>';
  });
  html += '<button class="pg" data-ppg="next"' + (page === total ? ' disabled' : '') + ' aria-label="下一页">' + chevR + '</button>';
  pg.innerHTML = html;
}

const RULE_ORDER = [
  'interview_minute',
  'resume_optimize',
  'resume_parse',
  'resume_score',
  'resume_translate',
  'application_profile',
  'application_prefill',
  'networking_recommendation',
];

const RULE_DEFAULT_NOTES = {
  interview_minute: '按有效活跃面试时长计费（含语音识别与合成），整场结束汇总扣 1 笔；未有效作答不扣费',
  resume_optimize: '针对目标岗位生成定制优化版简历与逐条改动对比',
  resume_parse: '解析上传简历并生成结构化经历画像与分层评估',
  resume_score: '重新计算同口径 ATS 匹配分（命中本地快照时免费）',
  resume_translate: '将简历内容整体翻译为地道中/英文求职表达',
  application_profile: '根据主简历生成结构化网申档案，便于后续自动填写',
  application_prefill: '针对网申页面未识别字段进行 AI 智能预填',
  networking_recommendation: '生成针对目标岗位与地区的五阶段 Networking 行动建议',
};

const FALLBACK_PRICE_RULES = [
  { metric: 'interview_minute', display_name: 'AI 模拟面试', unit_name: '分钟', creditCost: 10, notes: RULE_DEFAULT_NOTES.interview_minute },
  { metric: 'resume_optimize', display_name: 'ATS 简历优化', unit_name: '次', creditCost: 15, notes: RULE_DEFAULT_NOTES.resume_optimize },
  { metric: 'resume_parse', display_name: '简历解析与画像', unit_name: '份', creditCost: 20, notes: RULE_DEFAULT_NOTES.resume_parse },
  { metric: 'resume_score', display_name: 'ATS 简历评分', unit_name: '次', creditCost: 5, notes: RULE_DEFAULT_NOTES.resume_score },
  { metric: 'resume_translate', display_name: '简历中英翻译', unit_name: '次', creditCost: 5, notes: RULE_DEFAULT_NOTES.resume_translate },
  { metric: 'application_profile', display_name: '求职档案生成', unit_name: '次', creditCost: 20, notes: RULE_DEFAULT_NOTES.application_profile },
  { metric: 'application_prefill', display_name: '网申智能预填', unit_name: '次', creditCost: 8, notes: RULE_DEFAULT_NOTES.application_prefill },
  { metric: 'networking_recommendation', display_name: 'Networking 人脉建议', unit_name: '次', creditCost: 3, notes: RULE_DEFAULT_NOTES.networking_recommendation },
];

export function renderPointsRules() {
  const body = $('#ptsRulesBody');
  if (!body) return;
  const raw = Array.isArray(state.ptsPrices) && state.ptsPrices.length
    ? state.ptsPrices
    : FALLBACK_PRICE_RULES;
  const orderOf = (m) => {
    const idx = RULE_ORDER.indexOf(String(m || ''));
    return idx === -1 ? 999 : idx;
  };
  const rows = raw
    .filter((item) => item && Number(item.creditCost ?? item.credit_cost) > 0)
    .slice()
    .sort((a, b) => orderOf(a.metric) - orderOf(b.metric));
  body.innerHTML = rows.map((rule) => {
    const cost = Number(rule.creditCost ?? rule.credit_cost) || 0;
    const unit = String(rule.unit_name || '次').trim() || '次';
    const note = String(rule.notes || RULE_DEFAULT_NOTES[rule.metric] || '按实际成功调用计费').trim();
    return '<tr>'
      + '<td class="prules-name"><b>' + esc(rule.display_name || rule.metric) + '</b></td>'
      + '<td class="prules-cost"><b>' + fmtN(cost) + '</b><span>积分 / ' + esc(unit) + '</span></td>'
      + '<td class="prules-desc">' + esc(note) + '</td>'
      + '</tr>';
  }).join('');
}

export function renderPoints() {
  const balEl = $('#ptsBal');
  if (!balEl) return;
  renderPointsRules();
  const PTS = state.pts;
  const PLOG = state.plog;
  balEl.textContent = PTS === null ? '—' : fmtN(PTS);
  const list = $('#ptsLog'), empty = $('#ptsEmpty'), foot = $('#ptsFoot');
  if (!PLOG.length) {
    if (list) list.innerHTML = '';
    if (empty) empty.hidden = false;
    if (foot) foot.hidden = true;
    const hintEmpty = $('#ptsHint');
    if (hintEmpty) {
      hintEmpty.innerHTML = PTS === null
        ? '积分账户还没读出来，稍后刷新重试'
        : '还没有扣分记录：用一次 ATS 优化或 AI 面试后，这里会生成流水';
    }
    return;
  }
  if (empty) empty.hidden = true;
  if (foot) foot.hidden = false;
  const summary = state.ptsSummary;
  let spendN = 0, spendSum = 0;
  if (summary && Number.isFinite(summary.totalSpendCount)) {
    spendN = summary.totalSpendCount;
    spendSum = summary.totalSpentCredits;
  } else {
    PLOG.forEach((x) => { if (x.cost > 0) { spendN++; spendSum += x.cost; } });
  }
  const frozenBal = summary && summary.frozenBalance > 0 ? summary.frozenBalance : 0;
  const hintEl = $('#ptsHint');
  if (hintEl) {
    const baseText = spendN
      ? '累计使用 <b>' + spendN + '</b> 次 · 共扣 <b>' + fmtN(spendSum) + '</b> 分'
      : '还没有扣分记录';
    hintEl.innerHTML = frozenBal > 0
      ? baseText + ' · 进行中冻结 <b>' + fmtN(frozenBal) + '</b> 分'
      : baseText;
  }
  const totalP = Math.max(1, Math.ceil(PLOG.length / PPL));
  if (state.pLogPage > totalP) state.pLogPage = totalP;
  if (state.pLogPage < 1) state.pLogPage = 1;
  const from0 = (state.pLogPage - 1) * PPL;
  const pageRows = PLOG.slice(from0, from0 + PPL);
  const cntEl = $('#ptsCount');
  if (cntEl) cntEl.innerHTML = '第 ' + (from0 + 1) + '–' + (from0 + pageRows.length) + ' 条 · 共 <b>' + PLOG.length + '</b> 条';
  if (list) {
    list.innerHTML = pageRows.map((x) => {
      const allowedKinds = new Set(['ats', 'mock', 'signup', 'promo', 'refund', 'purchase', 'grant', 'adjust', 'other']);
      const cls = allowedKinds.has(x.kind) ? x.kind : (x.kind === 'gift' ? 'signup' : 'other');
      const lbl = x.label || (x.kind === 'ats' ? 'ATS 优化' : x.kind === 'mock' ? 'AI Mock' : '积分变动');
      const ico = cls === 'ats'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6"/></svg>'
        : cls === 'mock'
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>'
          : '';
      const cost = x.cost < 0 ? '+' + fmtN(Math.abs(x.cost)) : '−' + fmtN(x.cost);
      const who = x.job || lbl;
      return '<div class="pitem">'
        + '<span class="pk ' + cls + '">' + ico + esc(lbl) + '</span>'
        + '<div class="pwho"><b>' + esc(who) + '</b>' + (x.c ? '<span>' + esc(x.c) + '</span>' : '') + '</div>'
        + '<span class="pcost ' + (x.cost < 0 ? 'plus' : '') + '">' + cost + '</span>'
        + '<div class="pmt">' + fmtTs(x.ts) + '<b>余额 ' + fmtN(x.bal) + '</b></div>'
        + '</div>';
    }).join('');
  }
  renderPlgPager(totalP, state.pLogPage);
}

export function syncSearchUI() {
  const qi = $('#q');
  const box = qi ? qi.closest('.search-main') : null;
  const clr = $('#qClear');
  const val = qi ? String(qi.value || '') : '';
  if (clr) clr.hidden = !val;
  if (box) box.classList.toggle('has-val', Boolean(val));
}

export function go(v) {
  if (!$('#v-' + v)) v = 'jobs';
  if (typeof hooks.guardView === 'function' && hooks.guardView(v) === false) {
    try {
      const safeView = $('#v-' + state.view) ? state.view : 'jobs';
      history.replaceState(null, '', safeView === 'jobs' ? hooks.jobsHash() : '#' + safeView);
    } catch (e) {}
    return false;
  }
  const prevView = state.view;
  if (prevView && prevView !== v) {
    viewScroll[prevView] = window.scrollY || document.documentElement.scrollTop || 0;
  }
  if (prevView === 'mock' && v !== 'mock' && typeof hooks.cleanupMock === 'function') hooks.cleanupMock();
  state.view = v;
  $$('.view').forEach((s) => { s.classList.toggle('on', s.id === 'v-' + v); });
  $$('#snav .nv').forEach((a) => { a.classList.toggle('on', a.dataset.go === v); });
  const su = $('.suser');
  if (su) su.classList.toggle('on', v === 'me');
  if (v === 'diag') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    hooks.renderAtsWorkspace();
  }
  if (v === 'ats' || v === 'mock') hooks.renderQueue(v);
  if (v === 'ats') hooks.renderAtsWorkspace();
  if (v === 'mock') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    if (typeof hooks.renderMockSetup === 'function') hooks.renderMockSetup();
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
  }
  if (v === 'pts') {
    renderPoints();
    if (window.LXR && typeof window.LXR.refreshCredits === 'function') window.LXR.refreshCredits().catch(() => {});
  }
  if (v === 'me' && typeof hooks.paintMe === 'function') hooks.paintMe();
  if (v === 'resume') {
    if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
    hooks.renderRes();
  }
  try { localStorage.setItem(LAST_VIEW_KEY, v); } catch (e) {}
  try { history.replaceState(null, '', v === 'jobs' ? hooks.jobsHash() : '#' + v); } catch (e) {}
  if (prevView !== v) window.scrollTo(0, viewScroll[v] || 0);
  return true;
}

export function applyMini(on) {
  const collapsed = Boolean(on);
  document.documentElement.classList.toggle('side-mini', collapsed);
  document.body.classList.toggle('side-mini', collapsed);
  document.body.classList.remove('mini');
  const b = $('#sideToggle');
  if (!b) return;
  b.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  const label = collapsed ? '展开侧边栏' : '收起侧边栏';
  b.setAttribute('aria-label', label);
  b.setAttribute('title', label);
}

export function initSidebar() {
  const toggle = $('#sideToggle');
  if (toggle) {
    toggle.addEventListener('click', () => {
      const on = !document.documentElement.classList.contains('side-mini');
      applyMini(on);
      lsSet(K_MINI, on);
    });
  }
  applyMini(lsGet(K_MINI, false));
  requestAnimationFrame(() => {
    document.documentElement.classList.remove('no-side-anim');
  });
}

export function initSet() {
  /* 只有真实生效的开关才保留状态；未接上的能力在 HTML 里标 data-soon 并禁用。 */
  const cfg = lsGet(K_SET, null) || {};
  $$('[data-set]').forEach((sw) => {
    const soon = sw.hasAttribute('data-soon');
    const on = !soon && cfg[sw.dataset.set] === true;
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

export function companyMonogram(name) {
  const raw = String(name || '').trim();
  if (!raw) return '?';
  const cleaned = raw
    .replace(/\s*\([^)]{1,48}\)\s*$/g, '')
    .replace(/\s*(?:\||–|—|-)\s+.+$/g, '')
    .trim() || raw;
  const stop = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'in', 'on', 'at', 'inc', 'llc', 'ltd', 'corp', 'co', 'company', 'group', 'holdings']);
  const tokens = cleaned.split(/[\s/&,+·]+/).filter(Boolean);
  const meaningful = tokens.filter((w) => !stop.has(w.toLowerCase()));
  const words = meaningful.length ? meaningful : tokens;
  if (words.length >= 2) {
    const a = words[0].replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '').charAt(0);
    const b = words[1].replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '').charAt(0);
    if (a && b) return (a + b).toUpperCase();
  }
  const single = (words[0] || cleaned).replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '');
  if (!single) return cleaned.charAt(0).toUpperCase() || '?';
  if (/^[\u4e00-\u9fff]/.test(single)) return single.slice(0, 1);
  return single.slice(0, 2).toUpperCase();
}

export function companyTone(name) {
  const s = String(name || '').trim().toLowerCase();
  if (!s) return 0;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 8;
}

export function tileLogoHTML(j) {
  const co = String((j && (j.c || j.company)) || '').trim();
  let src = String((j && (j.logo || j.logo_url)) || '').trim();
  let fb = String((j && (j.logoFallback || j.logo_fallback_url)) || '').trim();
  if (!src && !fb && co) {
    const cached = lookupCompanyLogo(co);
    src = cached.src;
    fb = cached.fb;
  }
  if (!src && fb) {
    src = fb;
    fb = '';
  }
  const mono = companyMonogram(co || (j && j.i) || '?');
  const tone = companyTone(co || (j && j.i) || '');
  return '<div class="tile' + (src ? ' has-img' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg" src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"'
      + (fb && fb !== src ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</div>';
}

export function wireTileLogos(root) {
  if (!root || !root.querySelectorAll) return;
  Array.prototype.forEach.call(root.querySelectorAll('.tile img.timg'), (img) => {
    if (img.dataset.logoWired === '1') return;
    img.dataset.logoWired = '1';
    const tile = img.parentNode;
    const show = () => { img.classList.add('ok'); if (tile) tile.classList.add('ok'); };
    const fail = () => {
      const fb = img.getAttribute('data-fb');
      if (fb && img.src !== fb) { img.setAttribute('data-fb', ''); img.src = fb; return; }
      img.remove();
      if (tile) tile.classList.remove('has-img', 'ok');
    };
    if (img.complete) {
      if (img.naturalWidth) show(); else fail();
      return;
    }
    img.addEventListener('load', show);
    img.addEventListener('error', fail);
  });
}

export function initTheme() {
  const KEY = 'lrx_theme';
  const root = document.documentElement;
  const btn = document.getElementById('themeBtn');
  if (!btn) return;
  function label(t) {
    const txt = t === 'dark' ? '切换到浅色模式' : '切换到深色模式';
    btn.setAttribute('aria-label', txt);
    btn.title = txt;
  }
  function apply(t) {
    t = (t === 'dark') ? 'dark' : 'light';
    root.setAttribute('data-theme', t);
    label(t);
    try { localStorage.setItem(KEY, t); } catch (e) {}
  }
  label(root.getAttribute('data-theme') || 'light');
  btn.addEventListener('click', () => {
    apply(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
}
