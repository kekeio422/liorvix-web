// AI Match shared state, setup cards, progress UI, notice banner, and server-scored result card rendering.
import {
  state, K_MATCH_CARDS, JD_RECOMMEND_LABELS, lsSet, dirFromRoles,
} from './state.js';
import { $, $$, esc, IC } from './ui.js';
import { inQueue, isSaved } from './queue.js';

const MATCH_REGIONS = [
  { v: '美国', t: '美国' }, { v: '加拿大', t: '加拿大' }, { v: '英国', t: '英国' },
  { v: '新加坡', t: '新加坡' }, { v: '香港', t: '香港' }, { v: '澳大利亚', t: '澳大利亚' },
];
const MATCH_DIRECTIONS = [
  { v: 'SDE', t: '软件工程' }, { v: 'ML/AI', t: 'AI / ML' }, { v: 'Data', t: '数据' },
  { v: 'PM', t: '产品' }, { v: 'Infra', t: '基础设施' },
];
const MATCH_JOBTYPES = [{ v: '实习', t: '实习' }, { v: '校招', t: '校招' }, { v: '社招', t: '社招' }];
const MATCH_SPONSORSHIP = [
  { v: '', t: '跟随画像' }, { v: 'any', t: '不限' }, { v: 'exclude_no', t: '排除不支持' }, { v: 'require_yes', t: '只要明确支持' },
];
const MATCH_BREAKDOWN_LABELS = {
  ats: 'ATS 命中度', keywords: '关键词匹配', experience: '经验匹配',
  evidence: '证据充分度', region: '地区匹配', profile_fit: '岗位方向契合',
};
const MATCH_STAGES = [
  { k: 'retrieval', t: '检索候选' }, { k: 'ranking', t: '服务端排序' }, { k: 'explaining', t: '逐条解释' },
];
const MATCH_STAGE_TEXT = {
  retrieval: '正在检索候选岗位…', ranking: '正在按简历排序…', explaining: '正在逐条写解释…', complete: '匹配完成',
};

export const MATCH_LIMITS = [8, 16, 24];

export const MATCH = {
  filters: null, running: false, abort: null, matches: [], meta: null, error: null,
  stage: '', stageCurrent: 0, stageTotal: 0, cancelled: false, stale: true, done: false,
  open: {}, cooldownUntil: 0, cooldownTimer: 0, forResume: '',
  explainInflight: false, explainAbort: null, explainError: '',
};

export function matchConfirmedItem() {
  const items = (window.LXR && window.LXR.resumeItems) || [];
  for (let i = 0; i < items.length; i++) {
    if (items[i] && items[i].realId && items[i].confirmed) return items[i];
  }
  return null;
}

function matchHasRealResume() {
  const items = (window.LXR && window.LXR.resumeItems) || [];
  for (let i = 0; i < items.length; i++) {
    if (items[i] && items[i].realId) return true;
  }
  return false;
}

function matchRegionLabel(code) {
  const map = { us: '美国', ca: '加拿大', uk: '英国', sg: '新加坡', hk: '香港', au: '澳大利亚' };
  return map[code] || '';
}

export function matchDefaultFilters() {
  const f = { regions: [], directions: [], jobTypes: [], sponsorship: '', reportLimit: 8 };
  const item = matchConfirmedItem();
  const m = (item && item.match) || null;
  if (!m) return f;
  (m.regions || []).forEach((code) => {
    const label = matchRegionLabel(code);
    if (label && f.regions.indexOf(label) < 0) f.regions.push(label);
  });
  const stageTypes = { junior: ['实习'], returning_intern: ['实习', '校招'], senior: ['校招'], experienced: ['社招'] };
  (stageTypes[m.careerStage] || []).forEach((t) => {
    if (f.jobTypes.indexOf(t) < 0) f.jobTypes.push(t);
  });
  dirFromRoles(m.roles || []).forEach((d) => { if (f.directions.indexOf(d) < 0) f.directions.push(d); });
  if (/^us_(h1b|opt|stem_opt|cpt)$/.test(String(m.visaStatus || '').toLowerCase())
    && f.regions.indexOf('美国') > -1) f.sponsorship = 'exclude_no';
  return f;
}

function matchChipsHTML(kind, options, selected, multi) {
  return options.map((o) => {
    const on = multi ? selected.indexOf(o.v) > -1 : selected === o.v;
    return '<button type="button" class="mchip' + (on ? ' on' : '') + '" data-mf="' + kind + '"'
      + ' data-mv="' + esc(o.v) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(o.t) + '</button>';
  }).join('');
}

export function renderMatchFilters() {
  const box = $('#matchFilters'); if (!box) return;
  const f = MATCH.filters || matchDefaultFilters();
  MATCH.filters = f;
  const rows = [
    { kind: 'region', label: '地区', opts: MATCH_REGIONS, sel: f.regions, multi: true },
    { kind: 'direction', label: '方向', opts: MATCH_DIRECTIONS, sel: f.directions, multi: true },
    { kind: 'jobType', label: '岗位类型', opts: MATCH_JOBTYPES, sel: f.jobTypes, multi: true },
    { kind: 'sponsorship', label: '赞助', opts: MATCH_SPONSORSHIP, sel: f.sponsorship, multi: false },
  ];
  box.innerHTML = rows.map((row) => (
    '<div class="mfg"><span class="mfl">' + row.label + '</span><div class="mfc">'
    + matchChipsHTML(row.kind, row.opts, row.sel, row.multi)
    + '</div></div>'
  )).join('') + '<div class="mfhint">不选 = 不限；默认值来自已确认的简历画像。</div>';
}

export function matchGateHTML() {
  if (!matchHasRealResume()) {
    return '<div class="card"><div class="empty">'
      + '<div class="ic">' + IC.doc + '</div>'
      + '<h3>先上传一份简历</h3>'
      + '<p>AI 选岗按你已确认的简历画像打分。<br>没有简历时不会用演示数据凑结果。</p>'
      + '<button class="btn-lime" type="button" data-go="me">去上传简历</button>'
      + '</div></div>';
  }
  return '<div class="card"><div class="empty">'
    + '<div class="ic">' + IC.spark + '</div>'
    + '<h3>求职画像还没确认</h3>'
    + '<p>服务端只给「已确认画像」的简历打分（未确认时接口返回 409）。<br>去简历页确认分层画像后再回来。</p>'
    + '<button class="btn-lime" type="button" data-go="resume">去简历页</button>'
    + '</div></div>';
}

export function matchSetupHTML(item) {
  const f = MATCH.filters || matchDefaultFilters();
  const name = (item && item.name) || '已确认简历';
  const opts = MATCH_LIMITS.map((n) => (
    '<option value="' + n + '"' + (f.reportLimit === n ? ' selected' : '') + '>' + n + ' 条</option>'
  )).join('');
  return '<div class="card msetup">'
    + '<div class="mresline">'
    + '<span class="mric">' + IC.doc + '</span>'
    + '<div class="mrtxt"><b>' + esc(name) + '</b><span>画像已确认 · 分数由服务端确定性评分给出，前端不重算</span></div>'
    + '<button class="lnkbtn" type="button" data-go="resume">换一份简历</button>'
    + '</div>'
    + '<div class="mfilters" id="matchFilters"></div>'
    + '<div class="mrunrow">'
    + '<label class="mlimit">结果条数 <select id="matchLimit">' + opts + '</select></label>'
    + '<span class="mprice">一次匹配按服务端规则扣积分</span>'
    + '<span class="mspacer"></span>'
    + '<button class="btn-ghost" type="button" data-mcancel id="matchCancel" hidden>取消</button>'
    + '<button class="btn-lime" type="button" data-mstart id="matchStart">开始匹配</button>'
    + '</div>'
    + '</div>';
}

export function matchProgressHTML() {
  const steps = MATCH_STAGES.map((s) => (
    '<span class="mpstep" data-mps="' + s.k + '"><i></i><span>' + s.t + '</span></span>'
  )).join('<span class="mparr" aria-hidden="true">→</span>');
  return '<div class="mprog" id="matchProg" hidden>'
    + '<div class="mpsteps" id="matchSteps">' + steps + '</div>'
    + '<div class="mpbar"><i id="matchFill"></i></div>'
    + '<div class="mptext" id="matchProgTxt" role="status" aria-live="polite"></div>'
    + '</div>';
}

export function renderMatchBalance() {
  const el = $('#matchBal'); if (!el) return;
  const bal = window.LXR && window.LXR.credits ? Number(window.LXR.credits.balance) : NaN;
  el.textContent = Number.isFinite(bal) ? '可用积分 ' + bal : '积分未知';
}

export function syncMatchControls() {
  const start = $('#matchStart'), cancel = $('#matchCancel'), limit = $('#matchLimit');
  const cooling = Date.now() < MATCH.cooldownUntil;
  if (start) {
    start.disabled = MATCH.running || cooling;
    start.textContent = MATCH.running ? '正在匹配…'
      : cooling ? '请等 ' + Math.ceil((MATCH.cooldownUntil - Date.now()) / 1000) + ' 秒' : '开始匹配';
  }
  if (cancel) cancel.hidden = !MATCH.running;
  if (limit) limit.disabled = MATCH.running;
}

export function paintMatchProgress() {
  const box = $('#matchProg'); if (!box) return;
  const show = MATCH.running || (!MATCH.error && (MATCH.done || MATCH.matches.length > 0));
  box.hidden = !show;
  if (!show) return;
  const order = { retrieval: 0, ranking: 1, explaining: 2, complete: 3 };
  let at = order[MATCH.stage];
  if (at === undefined) at = MATCH.running ? 0 : 3;
  $$('#matchSteps .mpstep').forEach((el) => {
    const i = order[el.dataset.mps];
    el.classList.toggle('done', at > i || (!MATCH.running && MATCH.done));
    el.classList.toggle('on', MATCH.running && at === i);
  });
  let fill = 0;
  if (MATCH.stage === 'retrieval') fill = 12;
  else if (MATCH.stage === 'ranking') fill = 45;
  else if (MATCH.stage === 'explaining') fill = 50 + (MATCH.stageTotal ? 45 * Math.min(1, MATCH.stageCurrent / MATCH.stageTotal) : 10);
  else if (MATCH.stage === 'complete' || (!MATCH.running && MATCH.done)) fill = 100;
  else if (MATCH.running) fill = 8;
  const bar = $('#matchFill'); if (bar) bar.style.width = fill + '%';
  const txt = $('#matchProgTxt'); if (!txt) return;
  if (MATCH.running) {
    const base = MATCH_STAGE_TEXT[MATCH.stage] || '正在匹配…';
    txt.textContent = (MATCH.stage === 'explaining' && MATCH.stageTotal)
      ? base + ' ' + MATCH.stageCurrent + '/' + MATCH.stageTotal : base;
  } else if (MATCH.done) {
    txt.textContent = '匹配完成 · 共 ' + MATCH.matches.length + ' 条';
  } else if (MATCH.cancelled) {
    txt.textContent = '已取消，已出的结果保留在下面';
  } else {
    txt.textContent = '这次没有跑完，已保留已经出来的结果';
  }
}

function matchSponsorText(v) {
  return v === 'yes' ? '明确支持' : v === 'no' ? '不支持' : '未注明';
}

function matchDeadlineText(raw) {
  const ts = Date.parse(raw || '');
  if (!Number.isFinite(ts)) return { text: '未标注', cls: '' };
  const d = new Date(ts);
  const days = Math.ceil((ts - Date.now()) / 86400000);
  if (days < 0) return { text: '已过期', cls: 'bad' };
  const label = (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  if (days <= 7) return { text: label + ' · 剩 ' + days + ' 天', cls: 'warn' };
  return { text: label, cls: '' };
}

export function matchResultById(id) {
  const want = String(id);
  for (let i = 0; i < MATCH.matches.length; i++) {
    if (String(MATCH.matches[i].job_id) === want) return MATCH.matches[i];
  }
  return null;
}

function matchCardKey(r) {
  return String((r && r.company) || '') + '|' + String((r && r.job_title) || '');
}

export function registerMatchCard(r) {
  if (!r || !r.job_id || !r.job_title || !r.company) return null;
  const k = matchCardKey(r);
  state.matchCards[k] = {
    id: String(r.job_id), c: r.company,
    i: String(r.company).trim().charAt(0).toUpperCase() || '?',
    title: r.job_title, ind: '', city: r.region || '',
    region: '',
    level: r.role_fit === 'direct' ? '方向对口' : '方向相关',
    exp: '未标注', fn: '', mode: '未标注', pay: 0,
    payText: r.salary_range || '薪资未公开', skills: [], ago: 0, fresh: false,
  };
  const keys = Object.keys(state.matchCards);
  if (keys.length > 60) delete state.matchCards[keys[0]];
  lsSet(K_MATCH_CARDS, state.matchCards);
  return state.matchCards[k];
}

export function registerMatchCards() {
  MATCH.matches.forEach((r) => { registerMatchCard(r); });
}

function matchCardHTML(r) {
  const id = String(r.job_id);
  let score = Number(r.match_score);
  score = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0;
  const elig = r.eligibility || {};
  const blocked = elig.status === 'blocked';
  const label = blocked ? '硬性条件不符' : (JD_RECOMMEND_LABELS[r.recommendation_type] || '待评估');
  const labelCls = blocked ? ' stop' : (r.recommendation_type === 'apply_now' ? ' go' : '');
  const conf = Number(r.confidence);
  const confText = Number.isFinite(conf) ? (conf >= 75 ? '高' : conf >= 50 ? '中' : '低') : '—';
  const k = matchCardKey(r);
  const sv = isSaved(k), inAts = inQueue('ats', k), inMock = inQueue('mock', k);
  const pending = r.explain_status === 'pending', failed = r.explain_status === 'failed';
  let reason = String(r.match_reason || '').trim();
  if (!reason) {
    reason = pending ? '解释还在生成中，先看分数与六维拆解。'
      : failed ? '这次解释没有生成成功，可以重试匹配。' : '这条结果暂时没有解释。';
  }
  const ev = Array.isArray(r.evidence) ? r.evidence.slice(0, 3) : [];
  const gaps = Array.isArray(r.key_gaps) ? r.key_gaps.slice(0, 3) : [];
  const bk = r.score_breakdown || {}, labels = r.breakdown_labels || MATCH_BREAKDOWN_LABELS;
  const open = !!MATCH.open[id];

  const meta = [];
  if (r.region) meta.push('<span class="mm"><b>地区</b>' + esc(r.region) + '</span>');
  meta.push('<span class="mm"><b>赞助</b>' + esc(matchSponsorText(r.sponsorship)) + '</span>');
  const dl = matchDeadlineText(r.valid_through);
  meta.push('<span class="mm' + (dl.cls ? ' ' + dl.cls : '') + '"><b>截止</b>' + esc(dl.text) + '</span>');

  const fq = r.field_quality || {}, miss = [];
  if (fq.salary === 'missing') miss.push('薪资未公开');
  if (fq.deadline === 'missing') miss.push('截止未标注');
  if (fq.sponsorship === 'missing') miss.push('赞助未核实');
  if (fq.salary === 'pending_recheck') miss.push('薪资待复核');
  const fqHTML = '<span class="mfq">' + miss.map((t) => '<i>' + esc(t) + '</i>').join('')
    + '<b>置信度 ' + confText + '</b></span>';

  let why = '';
  if (elig.status === 'blocked' && (elig.reasons || []).length) {
    why = '<div class="mwhy"><b>为什么不符合</b><ul>'
      + elig.reasons.slice(0, 3).map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
  } else if (elig.status === 'uncertain' && (elig.reasons || []).length) {
    why = '<div class="mwhy warn"><b>需要你确认</b><ul>'
      + elig.reasons.slice(0, 3).map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
  }

  const bars = Object.keys(MATCH_BREAKDOWN_LABELS).map((bKey) => {
    let v = Number(bk[bKey]);
    if (!Number.isFinite(v)) v = 0;
    v = Math.max(0, Math.min(100, Math.round(v)));
    const text = labels[bKey] || MATCH_BREAKDOWN_LABELS[bKey];
    return '<div class="mbrkrow"><span class="mbl">' + esc(text) + '</span>'
      + '<span class="mbtrack"><i style="width:' + v + '%"></i></span>'
      + '<b class="mbv">' + v + '</b></div>';
  }).join('');

  const html = [];
  html.push('<article class="mcard2' + (blocked ? ' blocked' : '') + '" data-mcard="' + id + '">');
  html.push('<div class="mchead">');
  html.push('  <div class="mcscore"><b>' + score + '</b><span>分</span></div>');
  html.push('  <div class="mcname"><div class="mctitle">' + esc(r.job_title || '未知岗位') + '</div>'
    + '<div class="mcsub">' + esc(r.company || '未知公司') + '</div></div>');
  html.push('  <span class="mclabel' + labelCls + '">' + esc(label) + '</span>');
  html.push('</div>');
  html.push('<p class="mcreason">' + esc(reason) + '</p>');
  if (pending || failed) {
    const explainBusy = pending && MATCH.explainInflight;
    const explainBad = failed || (pending && !!MATCH.explainError);
    const explainText = failed ? '解释生成失败'
      : explainBusy ? '正在生成解释（最多 8 条一批）'
      : MATCH.explainError ? '解释生成失败，可以重试'
      : '解释生成中（已返回分数与证据）';
    const explainBtn = pending
      ? '<button type="button" class="lnkbtn" data-mexplain'
        + (MATCH.explainInflight ? ' disabled aria-busy="true"' : ' aria-busy="false"') + '>'
        + (MATCH.explainInflight ? '生成中…' : (MATCH.explainError ? '重试' : '生成解释')) + '</button>'
      : '<button type="button" class="lnkbtn" data-mretry>重试匹配</button>';
    html.push('<div class="mcexp' + (explainBad ? ' bad' : '') + '">'
      + ((pending && !MATCH.explainError) || explainBusy ? '<i class="mspin" aria-hidden="true"></i>' : '')
      + '<span>' + explainText + '</span>' + explainBtn + '</div>');
  }
  if (ev.length) html.push('<div class="mcev"><b>匹配依据</b><ul>' + ev.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>');
  if (gaps.length) html.push('<div class="mcgap"><b>还差什么</b><ul>' + gaps.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul></div>');
  html.push('<div class="mcmeta">' + meta.join('') + '</div>');
  html.push('<div class="mcfoot">' + fqHTML + '</div>');
  html.push(why);
  html.push('<div class="mcbrk">'
    + '<button type="button" class="mbrkbtn" data-mbrk="' + id + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
    + '<span>六维拆解</span><b>' + (open ? '收起' : '展开') + '</b></button>'
    + '<div class="mbrkbody"' + (open ? '' : ' hidden') + '>' + bars
    + '<span class="mbrknote">口径：服务端确定性评分（' + esc(String(r.score_version || 'weights-1.0.0')) + '）· 同简历版本内可比</span>'
    + '</div></div>');
  html.push('<div class="mcacts">'
    + '<button class="jdbtn' + (sv ? ' on' : '') + '" type="button" data-mfav="' + id + '" data-mkey="' + esc(k) + '" aria-pressed="' + (sv ? 'true' : 'false') + '">' + (sv ? '已收藏' : '收藏') + '</button>'
    + '<button class="jdbtn' + (inAts ? ' on' : '') + '" type="button" data-mats="' + id + '" data-mkey="' + esc(k) + '">' + (inAts ? '已在 ATS 队列' : '加入 ATS') + '</button>'
    + '<button class="jdbtn' + (inMock ? ' on' : '') + '" type="button" data-mmock="' + id + '" data-mkey="' + esc(k) + '">' + (inMock ? '已在 Mock 队列' : '加入 Mock') + '</button>'
    + '<button class="jdbtn primary" type="button" data-mopen="' + id + '">看详情</button>'
    + '</div>');
  html.push('</article>');
  return html.join('');
}

export function renderMatchResults() {
  const box = $('#matchResults'); if (!box) return;
  if (!MATCH.matches.length) {
    if (MATCH.done && !MATCH.error) {
      const meta = MATCH.meta && MATCH.meta.match_summary;
      const why = meta && meta.empty_reason === 'no_suitable' ? '放宽地区或赞助条件后再试一次。' : '换个方向或地区再试一次。';
      box.innerHTML = '<div class="card"><div class="empty">'
        + '<div class="ic">' + IC.scan + '</div><h3>这次没有匹配到合适的岗位</h3>'
        + '<p>' + why + '<br>不会用本地公式补一条假结果。</p></div></div>';
    } else {
      box.innerHTML = '<div class="memptyhint">选好条件后点「开始匹配」，结果会在这里逐条出现。</div>';
    }
    return;
  }
  const head = '<div class="mreshead"><b>' + MATCH.matches.length + ' 条结果</b>'
    + '<span>按服务端分数排序' + (MATCH.running ? ' · 正在更新' : '') + '</span></div>';
  box.innerHTML = head + '<div class="mlist' + (MATCH.running && MATCH.stale ? ' stale' : '') + '">'
    + MATCH.matches.map(matchCardHTML).join('') + '</div>';
}

export function matchErrorInfo(error) {
  const status = error && error.status, code = error && error.code, message = (error && error.message) || '';
  if (code === 'CREDIT_INSUFFICIENT' || status === 402) {
    return { kind: 'credits', title: '积分不足', message: '这次 AI 选岗需要扣积分，当前账户余额不够。' };
  }
  if (status === 401) return { kind: 'auth', title: '登录已过期', message: '正在跳转登录，重新登录后再试。' };
  if (status === 409) return { kind: 'profile', title: '简历画像还没确认', message: '服务端只给已确认画像的简历打分，先去简历页确认。' };
  if (status === 429) {
    return { kind: 'throttle', title: '匹配请求太频繁', message: '短时间内请求过多，稍等一下再试。', retryAfter: Number(error && error.retryAfter) || 30 };
  }
  if (status === 504) return { kind: 'timeout', title: '这次匹配超时了', message: '已经出来的结果会保留，可以缩小范围或直接重试。' };
  if (status === 400) return { kind: 'bad', title: '请求参数不对', message: message || '检查一下筛选条件再试。' };
  if (status === 502 || status === 503) return { kind: 'upstream', title: '匹配服务暂时不可用', message: '上游还没准备好，稍后重试。' };
  return { kind: 'network', title: '匹配没跑起来', message: message || '网络或服务端出了点问题，可以重试。' };
}

function matchErrorHTML(err) {
  const actions = [];
  if (err.kind === 'credits') actions.push('<button class="btn-ghost" type="button" data-go="pts">去积分</button>');
  if (err.kind === 'profile') actions.push('<button class="btn-ghost" type="button" data-go="resume">去简历页</button>');
  if (err.kind !== 'profile' && err.kind !== 'auth') actions.push('<button class="btn-ghost" type="button" data-mretry>重试</button>');
  let extra = '';
  if (err.kind === 'credits') {
    const bal = window.LXR && window.LXR.credits ? Number(window.LXR.credits.balance) : NaN;
    if (Number.isFinite(bal)) extra = ' 当前余额 ' + bal + ' 积分。';
  }
  return '<div class="mnotice bad" role="alert"><b>' + esc(err.title) + '</b>'
    + '<span>' + esc(err.message) + esc(extra) + '</span>'
    + (actions.length ? '<div class="mact">' + actions.join('') + '</div>' : '')
    + '</div>';
}

export function paintMatchNotice() {
  const box = $('#matchNotice'); if (!box) return;
  const parts = [];
  if (MATCH.error) parts.push(matchErrorHTML(MATCH.error));
  if (MATCH.cancelled && !MATCH.running && MATCH.matches.length) {
    parts.push('<div class="mnotice info"><b>已取消</b><span>已经出来的 ' + MATCH.matches.length + ' 条结果保留在下面，可以重新开始。</span></div>');
  }
  const meta = MATCH.meta;
  if (meta) {
    if (meta.restored) parts.push('<div class="mnotice info"><b>恢复上次报告</b><span>24 小时内同样的筛选会直接恢复，没有重复扣积分。</span></div>');
    if (meta.partial) parts.push('<div class="mnotice warn"><b>部分解释没生成</b><span>有批次失败；分数和证据已经返回，解释可以重试。</span></div>');
    if (meta.retrieval_degraded) parts.push('<div class="mnotice warn"><b>候选范围被缩小</b><span>检索降级运行，结果可能比平时少。</span></div>');
    if (meta.persistence_warning) parts.push('<div class="mnotice info"><b>结果没存进历史</b><span>' + esc(meta.persistence_warning) + '</span></div>');
  }
  box.innerHTML = parts.join('');
  box.hidden = !parts.length;
}
