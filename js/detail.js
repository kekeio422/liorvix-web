// Job detail drawer: metadata, structured sections, match score, similar jobs, and async verify.
import { state, hooks, findJob, jobByKeyOrId, confirmedResumeId, JD_RECOMMEND_LABELS } from './state.js';
import { $, key, esc, IC, ago, fmtN, toast, companyMonogram, companyTone } from './ui.js';
import { isSaved, atsStatusOfJob, mockStatusOfJob, markJobOffline } from './queue.js';
import { formatJdBlocksHTML } from './jd-format.js';

const JOB_SKELETON_DELAY = 600;
const JD_SIMILAR_LIMIT = 6;
const JD_VERIFY_DELAY = 1500;

const JD_SECTION_LABELS = {
  responsibilities: '工作职责',
  requirements: '任职要求',
  preferred: '加分项',
  qualifications: '任职资格',
  benefits: '福利待遇',
  physical: '工作环境与出差',
  skills: '技能要求',
  about: '团队介绍',
  description: '岗位描述',
};
const JD_SECTION_ORDER = [
  'responsibilities',
  'requirements',
  'preferred',
  'qualifications',
  'benefits',
  'physical',
  'about',
];
const JD_SIMILAR_REASON = { like_direction: '同方向', like_region: '同地区', same_company: '同公司', keyword_match: '相似岗位' };
const simJobCache = new Map();
let simSeq = 0;
let simAbort = null;

let jobCtx = null;
let jobSeq = 0;
const jdVerifiedIds = {};

/**
 * 详情预取：鼠标在卡片内容区停留 360ms 再预拉详情，且同时最多 1 个后台预取，
 * 避免鼠标划过列表时并发打出十几个 15–20KB 详情请求把筛选/签证开关堵住。
 */
const JD_PREFETCH_DELAY = 360;
const JD_MAX_PREFETCH = 1;
let jdPrefetchInflight = 0;
const jdInflight = new Map();

function detailRequest(id, opts) {
  const hit = jdInflight.get(id);
  if (hit) return hit;
  const p = window.LXR.jobDetail(id, opts || {});
  jdInflight.set(id, p);
  const done = () => { if (jdInflight.get(id) === p) jdInflight.delete(id); };
  p.then(done, done);
  return p;
}

export function prefetchJob(id) {
  const key = String(id || '');
  if (!/^\d+$/.test(key)) return;
  if (!window.LXR || typeof window.LXR.jobDetail !== 'function') return;
  if (jobCtx && jobCtx.id === key) return;
  if (state.serverFilterPending > 0) return;
  if (jdPrefetchInflight >= JD_MAX_PREFETCH) return;
  if (jdInflight.has(key)) return;
  jdPrefetchInflight += 1;
  detailRequest(key)
    .catch(() => {})
    .finally(() => { jdPrefetchInflight = Math.max(0, jdPrefetchInflight - 1); });
}

let jdHoverTimer = 0;
let jdHoverId = '';
function prefetchTargetOf(target) {
  if (!target || typeof target.closest !== 'function') return null;
  // 悬停在收藏/ATS/Mock 等操作按钮上时不预取 JD
  if (target.closest('.acts, button[data-save], button[data-ats], button[data-mock]')) return null;
  const card = target.closest('#rows .job[data-open]');
  if (card) return card.dataset.open;
  const sim = target.closest('#jobDlg [data-jdsim]');
  return sim ? sim.dataset.jdsim : null;
}

document.addEventListener('pointerover', (e) => {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  const id = prefetchTargetOf(e.target);
  if (!id) {
    if (jdHoverTimer) { clearTimeout(jdHoverTimer); jdHoverTimer = 0; jdHoverId = ''; }
    return;
  }
  if (id === jdHoverId && jdHoverTimer) return;
  clearTimeout(jdHoverTimer);
  jdHoverId = id;
  jdHoverTimer = setTimeout(() => {
    jdHoverTimer = 0;
    prefetchJob(id);
  }, JD_PREFETCH_DELAY);
});
document.addEventListener('pointerout', (e) => {
  if (prefetchTargetOf(e.target)) {
    const nextId = prefetchTargetOf(e.relatedTarget);
    if (nextId !== jdHoverId) {
      clearTimeout(jdHoverTimer);
      jdHoverTimer = 0;
      jdHoverId = '';
    }
  }
});

export function getJobCtx() { return jobCtx; }

function jdExternalUrl(url) {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function jdInitial(name) {
  return companyMonogram(name);
}

function jdWords(value) {
  const s = String(value || '').trim();
  return s ? s.replace(/(^|\s)\S/g, (t) => t.toUpperCase()) : '';
}

function jdSalaryText(salary) {
  if (!salary || typeof salary.min !== 'number' || !Number.isFinite(salary.min)) return '';
  const currency = String(salary.currency || '').toUpperCase();
  const interval = salary.interval === 'hour' ? 'hour' : salary.interval === 'month' ? 'month' : 'year';
  const part = (v) => (interval === 'year' ? Math.round(v / 1000) + 'K' : fmtN(Math.round(v)));
  const max = typeof salary.max === 'number' && Number.isFinite(salary.max) ? part(salary.max) : '';
  const unit = interval === 'year' ? ' / yr' : interval === 'month' ? ' / mo' : ' / hr';
  return (currency ? currency + ' ' : '') + part(salary.min) + (max ? '–' + max : '') + unit;
}

function jdSimilarCardHTML(job) {
  const id = job && job.id != null ? String(job.id) : '';
  const title = job && job.title ? String(job.title).trim() : '';
  if (!/^\d+$/.test(id) || !title) return '';
  const company = job.company && job.company.name ? String(job.company.name).trim() : '';
  const location = job.location && job.location.label ? String(job.location.label).trim() : '';
  const salary = jdSalaryText(job.salary);
  const reason = JD_SIMILAR_REASON[job.reason] || '';
  const skills = Array.isArray(job.skills) ? job.skills.filter((s) => s && s.name).slice(0, 2) : [];
  const hasSub = Boolean(company || location);
  return '<button class="jdsim" type="button" data-jdsim="' + esc(id) + '" aria-label="切换到这个相似岗位：' + esc(title) + '">'
    + '<span class="jdsimMain">'
    + '<span class="jdsimTitle">' + esc(title) + '</span>'
    + (hasSub ? '<span class="jdsimSub">' + (company ? esc(company) : '') + (company && location ? '<i>·</i>' : '') + (location ? esc(location) : '') + '</span>' : '')
    + '</span>'
    + '<span class="jdsimChips">'
    + (reason ? '<span class="jdsimWhy">' + esc(reason) + '</span>' : '')
    + (salary ? '<span class="jdsimPay">' + esc(salary) + '</span>' : '')
    + skills.map((s) => '<span class="jdsimSk">' + esc(s.name) + '</span>').join('')
    + '</span>'
    + '</button>';
}

function jobSimilarHTML() {
  return '<section class="jdsec jdsimilar" id="jdSimilar" hidden>'
    + '<h3>相似岗位</h3><div class="jdsimlist" id="jdSimilarList"></div></section>';
}

function loadJobSimilar(id, seq) {
  const box = $('#jdSimilar');
  if (!box || !window.LXR || typeof window.LXR.api !== 'function') return;
  const signal = (jobCtx && jobCtx.seq === seq && jobCtx.abort) ? jobCtx.abort.signal : undefined;
  window.LXR.api('/api/jobs/' + encodeURIComponent(id) + '/similar?limit=' + JD_SIMILAR_LIMIT,
    signal ? { signal } : {}).then((response) => response.json()).then((data) => {
    if (!jobCtx || jobCtx.seq !== seq) return;
    const boxNow = $('#jdSimilar');
    if (!boxNow) return;
    const list = $('#jdSimilarList');
    const jobs = data && Array.isArray(data.jobs) ? data.jobs : [];
    const html = jobs.map(jdSimilarCardHTML).filter(Boolean).join('');
    if (!list || !html) { boxNow.hidden = true; if (list) list.innerHTML = ''; return; }
    list.innerHTML = html;
    boxNow.hidden = false;
  }).catch((error) => {
    if (error && error.name === 'AbortError') return;
    const boxNow = $('#jdSimilar');
    if (boxNow) {
      boxNow.hidden = true;
      const list = $('#jdSimilarList'); if (list) list.innerHTML = '';
    }
  });
}

function showJobLinkWarning() {
  const body = $('#jobDlgBody');
  if (!body || $('#jdLinkWarn')) return;
  const warn = document.createElement('div');
  warn.className = 'jdwarn';
  warn.id = 'jdLinkWarn';
  warn.setAttribute('role', 'status');
  warn.innerHTML = '<b>链接可能失效</b><span>官网链接这次没打开；投递入口保留，去官网确认岗位是否还在。</span>';
  body.insertBefore(warn, body.firstChild);
}

function scheduleJobVerify(id, ctx) {
  if (jdVerifiedIds[id] || !window.LXR || typeof window.LXR.api !== 'function') return;
  clearTimeout(ctx.verifyTimer);
  ctx.verifyTimer = setTimeout(() => {
    if (jdVerifiedIds[id] || !jobCtx || jobCtx !== ctx || jobCtx.id !== id) return;
    jdVerifiedIds[id] = true;
    // Queue-only check on browse: suspected 404/410 signals go to background review without immediately closing the job.
    window.LXR.api('/api/jobs/' + encodeURIComponent(id) + '/verify?queue=1', {
      method: 'POST',
      signal: ctx.abort ? ctx.abort.signal : undefined,
    }).then((response) => response.json()).then((data) => {
      if (!jobCtx || jobCtx !== ctx || jobCtx.id !== id) return;
      const verify = (data && data.verify) || {};
      if (verify.closed || verify.wouldClose || verify.jobClosed || verify.availability === 'closed') {
        showJobLinkWarning();
      }
    }).catch((error) => {
      if (!error || error.name === 'AbortError') return;
      if (!jobCtx || jobCtx !== ctx || jobCtx.id !== id) return;
      if (error.status === 410 || error.status === 502) showJobLinkWarning();
    });
  }, JD_VERIFY_DELAY);
}

function jdBenchmarkData(b) {
  if (!b || typeof b.p50 !== 'number') return null;
  const currency = String(b.currency || '').toUpperCase();
  const prefix = currency === 'USD' ? '$' : currency ? currency + ' ' : '$';
  const hasRange = typeof b.p25 === 'number' && typeof b.p75 === 'number' && b.p25 > 0 && b.p75 >= b.p25;
  const lo = hasRange ? Math.round(b.p25) : Math.round(b.p50);
  const hi = hasRange ? Math.round(b.p75) : Math.round(b.p50);
  const amount = lo === hi
    ? prefix + fmtN(lo)
    : prefix + fmtN(lo) + ' – ' + prefix + fmtN(hi);
  if (b.scope === 'company-direction') {
    return {
      label: '本公司参考薪资',
      amount,
      note: '基于 ' + (b.companyName || '该公司') + ' ' + fmtN(b.sampleSize) + ' 个同类在招岗 · 仅供参考',
    };
  }
  return {
    label: '同职能参考薪资',
    amount,
    note: (b.sampleSize ? '同职能样本 ' + fmtN(b.sampleSize) : '行业样本') + ' · 仅供参考',
  };
}

function jdDeadline(detail) {
  const raw = detail.valid_through;
  if (!raw) return null;
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return null;
  const date = new Date(ts);
  const label = (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日截止';
  const days = Math.ceil((ts - Date.now()) / 86400000);
  if (days < 0) return { text: '已过截止日期', note: '', cls: 'bad' };
  if (days <= 7) return { text: label, note: '仅剩 ' + Math.max(days, 0) + ' 天', cls: 'bad' };
  return { text: label, note: '', cls: '' };
}

function jdExperience(detail, card) {
  if (detail.experience_text) return detail.experience_text;
  const lo = detail.experience_min_years, hi = detail.experience_max_years;
  if (lo != null && hi != null) return lo + '–' + hi + ' 年';
  if (lo != null) return lo + '+ 年';
  if (hi != null) return '≤' + hi + ' 年';
  if (card && card.exp && card.exp !== '未标注') return card.exp;
  return null;
}

function jdWorkplaceText(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'remote') return '远程';
  if (s === 'hybrid') return '混合办公';
  if (s === 'on-site' || s === 'onsite' || s === 'in-office') return '线下办公';
  return String(raw).trim();
}

const SPONSOR_NO_REASON_NOTES = {
  export_control_itar: '涉及 ITAR / 出口管制限制，不提供外籍签证赞助',
  security_clearance: '要求政府/国防安全审查权限，不提供签证赞助',
  citizenship_required: '岗位要求本国公民或永久居民身份',
  explicit_no: '岗位明确写了不支持签证赞助',
};

function jdVisaCardHTML(detail) {
  const sig = detail && detail.sponsorship_signal && typeof detail.sponsorship_signal === 'object'
    ? detail.sponsorship_signal
    : null;
  const raw = (sig && sig.kind) || String(detail.sponsorship || '').toLowerCase();
  if (!raw || raw === 'unknown' || (sig && sig.notApplicable)) return '';

  const isNo = raw === 'no';
  const kpis = [];
  let title = '签证支持';
  let sub = '';

  let tone = isNo ? 'is-bad' : 'is-good';
  if (isNo) {
    title = '不支持 Sponsor';
    sub = (sig && SPONSOR_NO_REASON_NOTES[sig.reason]) || '岗位明确说明不支持签证赞助';
  } else if (raw === 'explicit' || raw === 'yes') {
    const fields = detail.field_evidence && detail.field_evidence.fields;
    const entry = fields && fields.sponsorship;
    const inferred = (sig && sig.basis === 'company_history') || (!!entry && (entry.status === 'pending_recheck' || entry.source === 'official_description_inferred'));
    title = inferred ? '历史线索：可能支持' : 'Sponsor 明确';
    sub = inferred ? '岗位存在推断线索，投递前请向企业确认' : '岗位描述中明确写明提供签证赞助';
  } else if (raw === 'likely') {
    if (sig && sig.program === 'us_h1b') {
      const isLimited = sig.sponsorshipTier === 'limited';
      title = isLimited ? '少量 H-1B 记录' : 'H-1B 历史支持';
      sub = isLimited
        ? '企业近 3 年在美存在少量 H-1B 获批记录，投递前建议向 HR 确认'
        : '企业近 3 年在美存在官方 H-1B 获批记录';
      if (isLimited) tone = 'is-limited';
      if (sig.filings3yr) kpis.push({ label: '近3年获批', val: fmtN(sig.filings3yr) + ' 份' });
      if (sig.initialApprovals3yr) kpis.push({ label: '含新签', val: fmtN(sig.initialApprovals3yr) + ' 份' });
      if (typeof sig.approvalRate === 'number') kpis.push({ label: '获批率', val: (sig.approvalRate * 100).toFixed(1) + '%' });
    } else if (sig && sig.program === 'uk_skilled_worker') {
      title = 'UK 持牌雇主';
      sub = '列入英国官方 Skilled Worker 持牌雇主名录';
      if (sig.licenseRating) kpis.push({ label: '牌照评级', val: String(sig.licenseRating) });
    } else if (sig && sig.program === 'nl_ind_sponsor') {
      title = 'NL 持牌雇主';
      sub = '列入荷兰移民局 IND Recognised Sponsors 公开名录';
      kpis.push({ label: '认证状态', val: 'IND 认证雇主' });
    } else if (sig && sig.program === 'ca_lmia') {
      title = 'CA LMIA 支持';
      sub = '企业存在加拿大官方正向 LMIA 获批记录';
      if (sig.filings3yr) kpis.push({ label: '获批岗位', val: fmtN(sig.filings3yr) + ' 个' });
    } else {
      title = '历史线索：可能支持';
      sub = '企业存在历史签证赞助记录，投递前请核对要求';
    }
  } else {
    return '';
  }

  const quote = sig && typeof sig.quote === 'string' && sig.quote.trim() ? sig.quote.trim() : '';
  const sourceName = sig && typeof sig.sourceName === 'string' && sig.sourceName.trim() ? sig.sourceName.trim() : '';
  const sourceUrl = sig ? jdExternalUrl(sig.sourceUrl) : '';
  const years = sig && Array.isArray(sig.fiscalYears) && sig.fiscalYears.length
    ? '（FY' + sig.fiscalYears.join('–') + '）'
    : '';

  const kpisHTML = kpis.length
    ? '<div class="jdvisa-kpis">' + kpis.map((item) => (
      '<div class="jdvisa-kpi"><span>' + esc(item.label) + '</span><b>' + esc(item.val) + '</b></div>'
    )).join('') + '</div>'
    : '';

  const quoteHTML = quote
    ? '<blockquote class="jdvisa-quote">“' + esc(quote) + '”</blockquote>'
    : '';

  const footHTML = sourceName
    ? '<div class="jdvisa-foot">数据来源：'
      + (sourceUrl
        ? '<a href="' + esc(sourceUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(sourceName) + '</a>'
        : '<span>' + esc(sourceName) + '</span>')
      + esc(years)
      + '<span class="jdvisa-disclaimer"> · 历史记录仅供参考，以岗位 JD 为准</span></div>'
    : '';

  return '<section class="jdvisa-card ' + tone + '" aria-label="签证赞助评估">'
    + '<div class="jdvisa-top">'
    + '<div class="jdvisa-main"><div class="jdvisa-badge"><i></i><b>' + esc(title) + '</b></div><p class="jdvisa-sub">' + esc(sub) + '</p></div>'
    + kpisHTML
    + '</div>'
    + quoteHTML
    + footHTML
    + '</section>';
}

function jdPosted(detail) {
  if (!detail.posted_at) return null;
  const ts = Date.parse(detail.posted_at);
  if (!Number.isFinite(ts)) return null;
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins >= 525600) return Math.max(1, Math.floor(mins / 525600)) + ' 年前';
  return ago(mins);
}

function jdFactHTML(label, value, note, cls) {
  return '<div class="jdfact' + (cls ? ' ' + cls : '') + '">'
    + '<span class="k">' + esc(label) + '</span>'
    + '<b>' + esc(value) + '</b>'
    + (note ? '<span class="n">' + esc(note) + '</span>' : '')
    + '</div>';
}

function jdTileHTML(src, fallback, initial, extraCls, tone) {
  const s = jdExternalUrl(src), f = jdExternalUrl(fallback);
  const first = s || f;
  const cls = 'jdtile' + (extraCls ? ' ' + extraCls : '') + (first ? ' has-img' : '');
  const tCls = typeof tone === 'number' ? 'tmono t' + tone : '';
  return '<div class="' + cls + '" aria-hidden="true">'
    + '<span' + (tCls ? ' class="' + tCls + '"' : '') + '>' + esc(initial) + '</span>'
    + (first
      ? '<img src="' + esc(first) + '" alt="" referrerpolicy="no-referrer"'
        + (f && f !== first ? ' data-fb="' + esc(f) + '"' : '') + '>'
      : '')
    + '</div>';
}

function jobHeadHTML(detail, card) {
  const title = (detail && detail.title) || (card && card.title) || '岗位详情';
  const company = (detail && detail.company) || (card && card.c) || '';
  const region = (detail && detail.region) || (card && card.city) || '';
  const bits = [];
  if (company) bits.push(esc(company));
  if (region) bits.push(esc(region));
  if (detail) {
    const workplace = jdWorkplaceText(detail.workplace_type);
    if (workplace) bits.push(esc(workplace));
    if (detail.employment_type) bits.push(esc(detail.employment_type));
    const posted = jdPosted(detail);
    if (posted) bits.push('发布于 ' + esc(posted));
  } else if (card) {
    if (card.level && card.level !== '未标注') bits.push(esc(card.level));
    if (card.mode && card.mode !== '未标注') bits.push(esc(card.mode));
  }
  // 详情没回来之前先用列表卡片上的 logo，避免先闪一个首字母「默认 logo」。
  const logo = detail
    ? (detail.logo_url || detail.logo_fallback_url)
    : (card && (card.logo || card.logoFallback)) || '';
  const logoFb = detail ? detail.logo_fallback_url : (card && card.logoFallback) || '';
  const monoName = company || title;
  return '<header class="jdhead">'
    + jdTileHTML(logo, logoFb, jdInitial(monoName), '', companyTone(monoName))
    + '<div class="jdheadmain">'
    + '<h2 class="jdtitle" id="jobDlgTitle">' + esc(title) + '</h2>'
    + '<div class="jdsub">' + bits.join('<i>·</i>') + '</div>'
    + '</div>'
    + '<button class="x jdclose" type="button" data-jdclose aria-label="关闭岗位详情">'
    + '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
    + '</button>'
    + '</header>';
}

function jobSkeletonHTML(card) {
  const line = (w) => '<i class="jdsk-line" style="width:' + w + '%"></i>';
  // 只出正文骨架：头部（标题/公司/logo）在打开瞬间就用卡片数据渲染好了，
  // 再整块换掉会让 logo 重新淡入一次，看起来像「闪了一下默认 logo」。
  return '<div class="jdscroll jdsk" aria-hidden="true">'
    + '<div class="jdsk-facts"><i></i><i></i><i></i><i></i></div>'
    + '<div class="jdsk-acts"><i></i><i></i><i></i></div>'
    + '<div class="jdsk-body">' + line(92) + line(84) + line(96) + line(72) + line(88) + line(46) + '</div>'
    + '<div class="jdsk-body">' + line(86) + line(94) + line(64) + '</div>'
    + '</div>';
}

const JD_EDUCATION_LABELS = {
  phd: '博士',
  master: '硕士及以上',
  bachelor: '本科及以上',
  associate: '大专及以上',
  high_school: '高中及以上',
};

function jdEducationText(detail) {
  const facets = detail && detail.requirements_structured && detail.requirements_structured.facets;
  if (!facets || typeof facets !== 'object') return null;
  const label = facets.education_level ? JD_EDUCATION_LABELS[String(facets.education_level).toLowerCase()] : '';
  if (!label) return null;
  const field = typeof facets.education_field === 'string' ? facets.education_field.trim() : '';
  return { text: label, note: field && field.length <= 36 ? field : '' };
}

function jobFactsHTML(detail, card) {
  const facts = [];
  const salary = detail.salary_range;
  const benchmark = salary ? null : jdBenchmarkData(detail.salary_benchmark);
  if (salary) {
    facts.push(jdFactHTML('薪资', salary, '', 'pay'));
  } else if (benchmark) {
    facts.push(jdFactHTML(benchmark.label, benchmark.amount, benchmark.note, ''));
  }
  const exp = jdExperience(detail, card);
  if (exp) {
    facts.push(jdFactHTML('经验要求', exp, '', ''));
  }
  const deadline = jdDeadline(detail);
  if (deadline) {
    facts.push(jdFactHTML('申请截止', deadline.text, deadline.note, deadline.cls));
  }
  const mode = jdWorkplaceText(detail.workplace_type) || jdWords(detail.employment_type);
  if (mode) {
    facts.push(jdFactHTML('工作方式', mode, '', ''));
  }
  if (facts.length < 4) {
    const edu = jdEducationText(detail);
    if (edu) facts.push(jdFactHTML('学历要求', edu.text, edu.note, ''));
  }
  return facts.length ? '<div class="jdfacts jdfacts-detail">' + facts.join('') + '</div>' : '';
}

function jobActionButtonsHTML(detail, k) {
  const detailCard = detail ? { id: String(detail.id || ''), c: detail.company || '', title: detail.title || '' } : null;
  const favById = detail && detail.id && window.LXR && window.LXR.favoriteIds && typeof window.LXR.favoriteIds.has === 'function'
    ? window.LXR.favoriteIds.has(Number(detail.id))
    : false;
  const sv = (k ? isSaved(k) : false) || favById;
  const atsSt = k ? atsStatusOfJob(k, detailCard) : { tone: 'none', label: 'ATS 优化', title: '', action: 'start', historyId: '' };
  const atsLabel = atsSt.tone === 'none' ? 'ATS 优化' : atsSt.label;
  const atsIcon = atsSt.tone === 'done' ? IC.chk : IC.spark;
  const atsCls = atsSt.tone !== 'none' ? ' is-' + atsSt.tone : '';
  const mockSt = k ? mockStatusOfJob(k, detailCard) : { tone: 'none', label: 'AI Mock', title: '' };
  const mockIcon = mockSt.tone === 'done' ? IC.chk : IC.chat;
  const mockCls = mockSt.tone !== 'none' ? ' is-' + mockSt.tone : '';
  return '<button class="jdbtn primary" type="button" data-jdapply>投递官网'
    + '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>'
    + '</button>'
    + '<button class="jdbtn' + (sv ? ' on' : '') + '" type="button" data-jdsave aria-pressed="' + (sv ? 'true' : 'false') + '">'
    + '<span>' + (sv ? '已收藏' : '收藏') + '</span>'
    + '</button>'
    + '<button class="jdbtn' + atsCls + '" type="button" data-jdats data-jdats-tone="' + atsSt.tone + '" data-jdats-act="' + atsSt.action + '"'
    + (atsSt.historyId ? ' data-jdats-hist="' + esc(atsSt.historyId) + '"' : '')
    + (atsSt.title ? ' title="' + esc(atsSt.title) + '"' : '') + '>'
    + atsIcon + '<span>' + esc(atsLabel) + '</span></button>'
    + '<button class="jdbtn' + mockCls + '" type="button" data-jdmock data-jdmock-tone="' + mockSt.tone + '"'
    + (mockSt.title ? ' title="' + esc(mockSt.title) + '"' : '') + '>'
    + mockIcon + '<span>' + esc(mockSt.label) + '</span></button>';
}

function jobActionsHTML(detail, k) {
  return '<div class="jdactbar" id="jdActBar">'
    + jobActionButtonsHTML(detail, k)
    + '</div>'
    + '<div class="jdmatch" id="jdMatch" aria-live="polite"></div>';
}

export function refreshJobDialogActions() {
  if (!jobCtx || jobCtx.loading || !jobCtx.detail) return;
  const bar = $('#jdActBar');
  if (!bar) return;
  bar.innerHTML = jobActionButtonsHTML(jobCtx.detail, jobCtx.k);
}

function jdSection(title, html) {
  return html ? '<section class="jdsec"><h3>' + esc(title) + '</h3>' + html + '</section>' : '';
}

function hasTrustedStructuredSections(structured, llm) {
  if (!structured || !structured.sections || typeof structured.sections !== 'object') return false;
  const gate = structured.quality && typeof structured.quality === 'object' ? String(structured.quality.gate || '') : '';
  const trustedEngine = Boolean(llm)
    || structured.engine === 'native-v2'
    || gate === 'v2'
    || gate === 'v1.1';
  if (!trustedEngine) return false;
  let itemCount = 0;
  Object.values(structured.sections).forEach((items) => {
    if (Array.isArray(items)) {
      itemCount += items.filter((item) => typeof item === 'string' && item.trim()).length;
    }
  });
  return Boolean(llm) ? itemCount >= 1 : itemCount >= 2;
}

function jobSectionsHTML(detail) {
  const out = [];
  const structured = detail.requirements_structured;
  const llm = structured && structured.llm && typeof structured.llm === 'object' ? structured.llm : null;
  if (llm && typeof llm.summary === 'string' && llm.summary.trim()) {
    out.push('<section class="jdsec jdsummary"><h3>岗位速览</h3><p>' + esc(llm.summary.trim()) + '</p></section>');
  }

  const rawSkills = (structured && structured.facets && Array.isArray(structured.facets.skills) && structured.facets.skills.length)
    ? structured.facets.skills
    : (llm && Array.isArray(llm.skills) ? llm.skills : []);
  const skills = rawSkills.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 8);
  if (skills.length) {
    out.push('<section class="jdsec jdskills"><h3>核心技能</h3><div class="jdchips">'
      + skills.map((s) => '<span>' + esc(s) + '</span>').join('') + '</div></section>');
  }

  let hasStructured = false;
  const renderedSections = new Set();
  if (hasTrustedStructuredSections(structured, llm)) {
    const keys = Object.keys(structured.sections);
    const orderedKeys = JD_SECTION_ORDER.filter((k) => keys.includes(k))
      .concat(keys.filter((k) => !JD_SECTION_ORDER.includes(k)));
    orderedKeys.forEach((name) => {
      const items = structured.sections[name];
      if (!Array.isArray(items) || !items.length) return;
      const cleanItems = items.filter((item) => typeof item === 'string' && item.trim());
      if (!cleanItems.length) return;
      hasStructured = true;
      renderedSections.add(name);
      const label = JD_SECTION_LABELS[name] || name;
      out.push(jdSection(label, '<ul class="jdlist">' + cleanItems.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>'));
    });
  }
  if (!hasStructured) {
    if (detail.description) out.push(jdSection('岗位详情', formatJdBlocksHTML(detail.description, esc)));
    else {
      if (detail.requirements) out.push(jdSection('任职要求', formatJdBlocksHTML(detail.requirements, esc)));
      if (detail.responsibilities) out.push(jdSection('工作职责', formatJdBlocksHTML(detail.responsibilities, esc)));
      if (detail.nice_to_have) out.push(jdSection('加分项', formatJdBlocksHTML(detail.nice_to_have, esc)));
    }
  } else {
    if (detail.nice_to_have && !renderedSections.has('preferred')) {
      out.push(jdSection('加分项', formatJdBlocksHTML(detail.nice_to_have, esc)));
    }
    if (detail.description) {
      out.push('<details class="jdsec jdorig"><summary>查看官网完整原文</summary>'
        + '<div class="jdorig-body">' + formatJdBlocksHTML(detail.description, esc) + '</div></details>');
    }
  }
  if (out.length) return out.join('');
  return '<div class="jdempty"><p>官网未提供正文，点官网查看完整 JD。</p>'
    + '<button class="jdlink" type="button" data-jdapply>打开官网</button></div>';
}

/* 官网链接只认 http(s)：javascript:、data:、相对地址一律不渲染。 */
function jdSafeUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch (error) {
    return '';
  }
}

function jdHostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch (error) {
    return '';
  }
}

/* 员工数：一万以上才用「万」读法（148 就是 148，不写「0 万」），精确值保留千分位。 */
function jdWanText(employees) {
  const n = Number(employees);
  if (!Number.isFinite(n) || n < 10000) return '';
  return String(Math.round((n / 10000) * 10) / 10) + ' 万';
}

function jdCountText(employees) {
  const n = Number(employees);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function jdCompanySizeFact(profile) {
  const band = String(profile.size_band || '').trim();
  const count = jdCountText(profile.employees);
  const wan = jdWanText(profile.employees);
  const title = count ? (wan ? '约 ' + wan + '员工 · ' + count + ' 人' : count + ' 人') : '';
  if (band) return { text: band + ' 人', title };
  if (count) return { text: (wan ? '约 ' + wan + '员工' : count + ' 人'), title };
  return null;
}

/* 上市状态：只有 public / private 两个确定值可写；unknown 直接不显示（不写「未上市」）。 */
function jdListedText(profile) {
  const status = String(profile.listed_status || '').trim().toLowerCase();
  if (status === 'public') {
    const exchange = String(profile.exchange || '').trim();
    const ticker = String(profile.ticker || '').trim();
    if (exchange && ticker) return '上市 · ' + exchange + ': ' + ticker;
    if (ticker) return '上市 · ' + ticker;
    if (exchange) return '上市 · ' + exchange;
    return '上市公司';
  }
  if (status === 'private') return '未上市';
  return '';
}

function jdListedBadge(profile) {
  const status = String(profile.listed_status || '').trim().toLowerCase();
  if (status === 'public') {
    const exchange = String(profile.exchange || '').trim();
    const ticker = String(profile.ticker || '').trim();
    if (exchange && ticker) return { text: 'PUBLIC · ' + exchange + ': ' + ticker, cls: 'is-public' };
    if (ticker) return { text: 'PUBLIC · ' + ticker, cls: 'is-public' };
    if (exchange) return { text: 'PUBLIC · ' + exchange, cls: 'is-public' };
    return { text: 'PUBLIC · 上市公司', cls: 'is-public' };
  }
  if (status === 'private') return { text: 'PRIVATE · 未上市', cls: 'is-private' };
  return null;
}

function jdIndustryParts(raw) {
  if (!raw) return [];
  const seen = new Set();
  return String(raw)
    .split(/[,;/、]+/)
    .map((item) => item.trim())
    .filter((item) => {
      if (!item) return false;
      const lower = item.toLowerCase();
      if (seen.has(lower)) return false;
      seen.add(lower);
      return true;
    });
}

function splitCompanyOverview(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { lead: '', rest: '' };
  const match = clean.match(/^(.{18,}?[.!?。！？])(?:\s+|$)(.+)$/);
  if (match && match[1] && match[2] && match[2].trim().length >= 16) {
    return { lead: match[1].trim(), rest: match[2].trim() };
  }
  return { lead: clean, rest: '' };
}

function jdCompanySources(profile) {
  const labelMap = {
    sec_edgar: 'SEC EDGAR',
    wikidata: 'Wikidata',
    wikipedia: 'Wikipedia',
    official_site: '企业官网',
    curated: '人工核验',
  };
  if (Array.isArray(profile.sources) && profile.sources.length) {
    return profile.sources
      .filter((s) => s && (s.label || s.kind))
      .map((s) => ({
        label: String(s.label || labelMap[s.kind] || s.kind),
        url: jdSafeUrl(s.url),
      }));
  }
  const url = jdSafeUrl(profile.profile_source_url);
  const kind = String(profile.enrichment_source || '').trim().toLowerCase();
  if (kind && labelMap[kind]) return [{ label: labelMap[kind], url }];
  if (url) {
    const host = jdHostOf(url).toLowerCase();
    const label = host.includes('sec.gov')
      ? 'SEC EDGAR'
      : host.includes('wikidata.org')
        ? 'Wikidata'
        : host.includes('wikipedia.org')
          ? 'Wikipedia'
          : '企业官网';
    return [{ label, url }];
  }
  return [];
}

function jdFormatMonth(iso) {
  const raw = String(iso || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(\d{4})-(\d{2})/);
  return m ? m[1] + '-' + m[2] : '';
}

function jobCompanyHTML(detail, card) {
  const profile = detail.company_profile;
  if (!profile || typeof profile !== 'object') return '';

  const companyName = String(detail.company || profile.name || (card && card.c) || '').trim();
  const site = jdSafeUrl(profile.website);
  const activeJobs = Number(profile.active_jobs);
  const hasActiveJobs = Number.isFinite(activeJobs) && activeJobs > 0;
  const industryParts = jdIndustryParts(profile.industry);
  const sizeFact = jdCompanySizeFact(profile);
  const listedBadge = jdListedBadge(profile);
  const overview = splitCompanyOverview(profile.description);

  const facts = [];
  if (industryParts.length) {
    facts.push({
      label: '所属行业',
      text: industryParts[0],
      title: industryParts.length > 1 ? String(profile.industry) : '',
    });
  }
  if (sizeFact) {
    facts.push({ label: '公司规模', text: sizeFact.text, title: sizeFact.title });
  }
  if (profile.hq_country) {
    facts.push({ label: '总部地点', text: String(profile.hq_country), title: '' });
  }
  if (hasActiveJobs) {
    facts.push({ label: '当前在招', text: fmtN(Math.trunc(activeJobs)) + ' 个岗位', title: '' });
  }

  if (!overview.lead && !facts.length && !site && !listedBadge) return '';

  const logo = detail.logo_url || detail.logo_fallback_url || profile.logo_url || (card && (card.logo || card.logoFallback)) || '';
  const logoFb = detail.logo_fallback_url || (card && card.logoFallback) || '';

  const actionsHTML = (site || (hasActiveJobs && Math.trunc(activeJobs) > 1 && companyName))
    ? '<div class="jdco-actions">'
      + (site
        ? '<a class="jdco-btn" href="' + esc(site) + '" target="_blank" rel="noopener noreferrer"'
          + ' aria-label="访问公司官网 ' + esc(jdHostOf(site) || site) + '">访问官网 ↗</a>'
        : '')
      + (hasActiveJobs && Math.trunc(activeJobs) > 1 && companyName
        ? '<button class="jdco-btn is-primary" type="button" data-jdcompany-jobs="' + esc(companyName) + '">'
          + '全部 ' + esc(fmtN(Math.trunc(activeJobs))) + ' 个在招岗 →</button>'
        : '')
      + '</div>'
    : '';

  const coMonoName = companyName || detail.title;
  const headHTML = '<header class="jdco-head">'
    + '<div class="jdco-brand">'
    + jdTileHTML(logo, logoFb, jdInitial(coMonoName), 'jdco-logo', companyTone(coMonoName))
    + '<div class="jdco-ident">'
    + (companyName ? '<strong class="jdco-name">' + esc(companyName) + '</strong>' : '')
    + (listedBadge
      ? '<span class="jdco-status ' + esc(listedBadge.cls) + '">' + esc(listedBadge.text) + '</span>'
      : '')
    + '</div>'
    + '</div>'
    + actionsHTML
    + '</header>';

  const factsHTML = facts.length
    ? '<div class="jdco-facts" data-cols="' + facts.length + '">'
      + facts.map((f) => '<div class="jdco-fact"' + (f.title ? ' title="' + esc(f.title) + '"' : '') + '>'
        + '<span class="jdco-fk">' + esc(f.label) + '</span>'
        + '<b class="jdco-fv">' + esc(f.text) + '</b>'
        + '</div>').join('')
      + '</div>'
    : '';

  const clampOverview = Boolean(overview.rest && String(profile.description || '').length > 260);
  const proseHTML = overview.lead
    ? '<div class="jdco-prose' + (clampOverview ? ' is-clamped' : '') + '">'
      + '<p class="jdco-lead">' + esc(overview.lead) + '</p>'
      + (overview.rest ? '<p class="jdco-desc">' + esc(overview.rest) + '</p>' : '')
      + (clampOverview
        ? '<button class="jdco-more" type="button" data-jdco-toggle aria-expanded="false">展开完整介绍</button>'
        : '')
      + '</div>'
    : '';

  const tagsHTML = industryParts.length >= 2
    ? '<div class="jdco-tags">' + industryParts.slice(0, 5).map((tag) => '<span>' + esc(tag) + '</span>').join('') + '</div>'
    : '';

  const bodyHTML = (proseHTML || tagsHTML)
    ? '<div class="jdco-body">' + proseHTML + tagsHTML + '</div>'
    : '';

  const sources = jdCompanySources(profile);
  const monthText = jdFormatMonth(profile.enriched_at);
  const sourcesHTML = sources.map((s) => (
    s.url
      ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + '</a>'
      : '<span>' + esc(s.label) + '</span>'
  )).join('<i aria-hidden="true">·</i>');
  const footHTML = (sources.length || monthText)
    ? '<footer class="jdco-foot">'
      + (sources.length
        ? '<span class="jdco-verify">✓ 信息核验自 ' + sourcesHTML + '</span>'
        : '<span class="jdco-verify">✓ 档案信息已核验</span>')
      + (monthText ? '<span class="jdco-date">核验于 ' + esc(monthText) + '</span>' : '')
      + '</footer>'
    : '';

  return '<section class="jdsec jdcompany jdco" aria-label="公司介绍">'
    + '<h3>公司介绍</h3>'
    + '<div class="jdco-card">' + headHTML + factsHTML + bodyHTML + footHTML + '</div>'
    + '</section>';
}

function jobDetailHTML(detail, card) {
  const k = jobCtx ? jobCtx.k : '';
  return jobHeadHTML(detail, card)
    + '<div class="jdscroll">'
    + jobFactsHTML(detail, card)
    + jdVisaCardHTML(detail)
    + jobActionsHTML(detail, k)
    + jobSectionsHTML(detail)
    + jobCompanyHTML(detail, card)
    + jobSimilarHTML()
    + '</div>';
}

function normalizeSimilarSearchJob(row) {
  if (!row || !row.id) return null;
  const c2 = row.card_v2 || null;
  const companyName = (c2 && c2.company && c2.company.name) || row.company || '';
  const locationLabel = (c2 && c2.location && c2.location.label) || row.region || '';
  const skills = (c2 && Array.isArray(c2.skills) ? c2.skills : []).map((s) => (typeof s === 'string' ? { name: s } : s)).filter((s) => s && s.name);
  return {
    id: String(row.id),
    title: String((c2 && c2.title) || row.title || '目标岗位').trim(),
    company: { name: String(companyName || '').trim(), logoUrl: (c2 && c2.company && c2.company.logoUrl) || row.logo_url || '' },
    location: { label: String(locationLabel || '').trim() },
    salary: c2 && c2.salary ? c2.salary : null,
    salaryText: row.salary_range ? String(row.salary_range) : '',
    reason: 'keyword_match',
    skills,
  };
}

function cacheSimilarJobCard(job) {
  if (!job || !job.id) return '';
  const co = (job.company && job.company.name) ? String(job.company.name).trim() : '';
  const title = String(job.title || '').trim();
  const k = (co || '未知公司') + '|' + title;
  simJobCache.set(String(job.id), {
    id: String(job.id),
    k,
    c: co || '未知公司',
    i: (co || title || 'J').charAt(0).toUpperCase(),
    title,
    city: (job.location && job.location.label) ? String(job.location.label).trim() : '',
    level: '',
    ind: '',
    payText: jdSalaryText(job.salary) || job.salaryText || '',
    logo: (job.company && job.company.logoUrl) || '',
    logoFallback: (job.company && job.company.logoFallbackUrl) || '',
  });
  return k;
}

export function getCachedSimilarJob(id) {
  return simJobCache.get(String(id || '')) || null;
}

function similarQueryKeywords(title) {
  const cleaned = String(title || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^A-Za-z0-9\u4e00-\u9fff+#\s-]/g, ' ')
    .replace(/\b(senior|sr|junior|jr|staff|principal|lead|manager|intern|new|grad|ii|iii|iv|us|uk|remote|route|53|public|sector)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = cleaned.split(' ').filter((w) => w.length >= 2);
  return words.slice(0, 3).join(' ') || String(title || '').trim().slice(0, 40);
}

async function fetchSimilarJobsList({ jobId, title, company, signal }) {
  if (!window.LXR || typeof window.LXR.api !== 'function') return [];
  const excludeId = Number(jobId || 0);
  if (excludeId > 0) {
    try {
      const resp = await window.LXR.api(
        '/api/jobs/' + encodeURIComponent(String(excludeId)) + '/similar?limit=' + JD_SIMILAR_LIMIT + '&allowInactive=1',
        signal ? { signal } : {},
      );
      if (resp && resp.ok) {
        const data = await resp.json();
        const list = data && Array.isArray(data.jobs) ? data.jobs : [];
        if (list.length) {
          list.forEach(cacheSimilarJobCard);
          return list;
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
    }
  }
  const queries = [];
  const kw = similarQueryKeywords(title);
  if (kw) queries.push(kw);
  if (company && String(company).trim()) queries.push(String(company).trim());
  for (let qi = 0; qi < queries.length; qi++) {
    try {
      const resp = await window.LXR.api(
        '/api/jobs?limit=' + JD_SIMILAR_LIMIT + '&summary=1&lite=1&q=' + encodeURIComponent(queries[qi]),
        signal ? { signal } : {},
      );
      if (resp && resp.ok) {
        const data = await resp.json();
        const rows = (data && Array.isArray(data.jobs) ? data.jobs : [])
          .filter((r) => r && Number(r.id) !== excludeId)
          .slice(0, JD_SIMILAR_LIMIT)
          .map(normalizeSimilarSearchJob)
          .filter(Boolean);
        if (rows.length) {
          rows.forEach(cacheSimilarJobCard);
          return rows;
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
    }
  }
  return [];
}

function similarModalRowHTML(job) {
  const id = job && job.id != null ? String(job.id) : '';
  const title = job && job.title ? String(job.title).trim() : '';
  if (!/^\d+$/.test(id) || !title) return '';
  const company = job.company && job.company.name ? String(job.company.name).trim() : '';
  const location = job.location && job.location.label ? String(job.location.label).trim() : '';
  const salary = jdSalaryText(job.salary) || job.salaryText || '';
  const reason = JD_SIMILAR_REASON[job.reason] || '相似岗位';
  const skills = Array.isArray(job.skills) ? job.skills.filter((s) => s && s.name).slice(0, 3) : [];
  return '<div class="sim-card">'
    + '<div class="sim-main">'
    + '<div class="sim-title-row"><b>' + esc(title) + '</b><span class="jdsimWhy">' + esc(reason) + '</span></div>'
    + '<div class="sim-sub">' + esc([company, location].filter(Boolean).join(' · ') || '在招岗位') + '</div>'
    + ((salary || skills.length)
      ? '<div class="sim-tags">'
        + (salary ? '<span class="jdsimPay">' + esc(salary) + '</span>' : '')
        + skills.map((s) => '<span class="jdsimSk">' + esc(s.name) + '</span>').join('')
        + '</div>'
      : '')
    + '</div>'
    + '<div class="sim-acts">'
    + '<button type="button" class="mini jinfo-btn" data-job-info="' + esc(id) + '">查看详情</button>'
    + '<button type="button" class="act ats" data-similar-ats="' + esc(id) + '">ATS 诊断</button>'
    + '</div></div>';
}

export function closeSimilarJobs() {
  if (simAbort) { try { simAbort.abort(); } catch (e) {} simAbort = null; }
  const mask = $('#similarMask');
  if (!mask) return;
  mask.classList.remove('on');
  mask.setAttribute('aria-hidden', 'true');
}

export function openSimilarJobs(opts) {
  const mask = $('#similarMask');
  const body = $('#similarBody');
  const sub = $('#similarSub');
  if (!mask || !body) return;
  if (simAbort) { try { simAbort.abort(); } catch (e) {} }
  simAbort = typeof AbortController === 'function' ? new AbortController() : null;
  const seq = ++simSeq;
  const o = opts || {};
  const label = [o.company, o.title].filter(Boolean).join(' · ') || '该已下线岗位';
  if (sub) sub.textContent = '「' + label + '」已下线，以下为你推荐当前在招的相似岗位';
  body.innerHTML = '<div class="sim-loading"><i class="jdspinner"></i>正在匹配在招相似岗位…</div>';
  mask.classList.add('on');
  mask.setAttribute('aria-hidden', 'false');
  fetchSimilarJobsList({
    jobId: o.jobId,
    title: o.title,
    company: o.company,
    signal: simAbort ? simAbort.signal : undefined,
  }).then((jobs) => {
    if (seq !== simSeq) return;
    if (!jobs.length) {
      body.innerHTML = '<div class="sim-empty"><p>暂未找到高度匹配的在招相似岗位，可以前往岗位搜索查看更多机会。</p>'
        + '<button type="button" class="btn-lime" data-sim-go-jobs>去岗位搜索</button></div>';
      return;
    }
    body.innerHTML = '<div class="sim-list">' + jobs.map(similarModalRowHTML).filter(Boolean).join('') + '</div>';
  }).catch((err) => {
    if (err && err.name === 'AbortError') return;
    if (seq !== simSeq) return;
    body.innerHTML = '<div class="sim-empty"><p>相似岗位加载失败，请稍后重试或前往岗位搜索。</p>'
      + '<button type="button" class="btn-lime" data-sim-go-jobs>去岗位搜索</button></div>';
  });
}

function loadOfflineSimilarIntoDialog(id, card, seq) {
  const box = $('#jdOfflineSimilar');
  const list = $('#jdOfflineSimilarList');
  if (!box || !list) return;
  const signal = (jobCtx && jobCtx.seq === seq && jobCtx.abort) ? jobCtx.abort.signal : undefined;
  fetchSimilarJobsList({
    jobId: id,
    title: card && card.title,
    company: card && card.c,
    signal,
  }).then((jobs) => {
    if (!jobCtx || jobCtx.seq !== seq) return;
    const listNow = $('#jdOfflineSimilarList');
    const boxNow = $('#jdOfflineSimilar');
    if (!listNow || !boxNow) return;
    if (!jobs.length) {
      listNow.innerHTML = '<div class="jdmatch-line dim">暂未找到在招相似岗位，可去岗位搜索换一个机会。</div>';
      return;
    }
    listNow.innerHTML = jobs.map(jdSimilarCardHTML).filter(Boolean).join('');
    boxNow.hidden = false;
  }).catch((err) => {
    if (err && err.name === 'AbortError') return;
    const listNow = $('#jdOfflineSimilarList');
    if (listNow) listNow.innerHTML = '<div class="jdmatch-line dim">相似岗位暂时加载不到</div>';
  });
}

function jobErrorHTML(error, card) {
  const status = error && error.status;
  const closed = status === 410;
  const missing = status === 404;
  const offline = closed || missing;
  const title = closed ? '该岗位已下架' : missing ? '岗位不存在或已下线' : '岗位暂时打不开';
  const note = closed
    ? '官网链接已经失效，这个岗位不能再投递或诊断。下方为你推荐在招相似岗位。'
    : missing
      ? '这条岗位可能已经从源站撤下，已停用诊断；下方为你推荐当前在招的相似岗位。'
      : '网络或服务端出了点问题，列表和筛选都还在，可以重试。';
  const cardTitle = (card && card.title) || '';
  return jobHeadHTML(cardTitle ? { title: cardTitle, company: card && card.c, region: card && card.city } : null, card)
    + '<div class="jdscroll">'
    + '<div class="jderr" role="alert">'
    + '<div class="jderric">' + (closed ? '!' : '?') + '</div>'
    + '<h3>' + esc(title) + '</h3>'
    + '<p>' + esc(note) + '</p>'
    + (!offline
      ? '<div class="jderrbtns"><button class="jdbtn primary" type="button" data-jdretry>重试</button>'
        + '<button class="jdbtn" type="button" data-jdapply>去官网</button></div>'
      : '')
    + '</div>'
    + (offline
      ? '<section class="jdsec jdsimilar jd-off-sim" id="jdOfflineSimilar">'
        + '<h3>相似岗位推荐</h3>'
        + '<div class="jdsimlist" id="jdOfflineSimilarList"><div class="jdmatch-line dim"><i class="jdspinner"></i>正在匹配在招相似岗位…</div></div>'
        + '</section>'
      : '')
    + '</div>';
}

function jdMatchGuideHTML() {
  return '<div class="jdmatch-line"><b>还没有匹配分</b>'
    + '<span>上传并确认求职画像后，这里会显示服务端给出的匹配度。</span>'
    + '<button class="jdlink" type="button" data-jdresume>去简历页</button></div>';
}

function jdMatchEmptyHTML() {
  return '<div class="jdmatch-line"><b>暂无匹配分</b>'
    + '<span>服务端还没有这个小岗位的评分记录；不会用本地公式代替。</span></div>';
}

function jdMatchScoreHTML(match, profileVersion) {
  const version = match && (match.resume_profile_version || profileVersion);
  if (match && match.eligibility === 'blocked') {
    return '<div class="jdmatch-line"><b>硬条件不匹配</b>'
      + '<span>' + esc(match.match_reason || '该岗位与当前简历的地区、职级或经验硬条件不符。') + '</span></div>'
      + '<span class="jdmsrc">基于简历 v' + esc(String(version || '?')) + ' · 按简历硬条件估算，非录用概率</span>';
  }
  const score = Number(match && match.match_score);
  if (!Number.isFinite(score)) return jdMatchEmptyHTML();
  const label = JD_RECOMMEND_LABELS[match.recommendation_type] || '';
  const disclaimer = (match && match.disclaimer) || '按简历硬条件估算，非录用概率';
  return '<div class="jdmscore"><b>' + Math.round(score) + '</b><span>推荐分</span>'
    + (label ? '<i>' + esc(label) + '</i>' : '') + '</div>'
    + (match.match_reason ? '<p class="jdmreason">' + esc(match.match_reason) + '</p>' : '')
    + '<span class="jdmsrc">基于简历 v' + esc(String(version || '?')) + ' · ' + esc(disclaimer) + '</span>';
}

function loadJobMatch(detail, seq) {
  const box = $('#jdMatch');
  if (!box) return;
  const resumeId = confirmedResumeId();
  if (!resumeId) { box.innerHTML = jdMatchGuideHTML(); return; }
  if (!window.LXR || typeof window.LXR.api !== 'function') { box.innerHTML = jdMatchEmptyHTML(); return; }
  box.innerHTML = '<div class="jdmatch-line dim"><i class="jdspinner"></i>正在读取匹配分…</div>';
  const url = '/api/ai/match?jobId=' + encodeURIComponent(detail.id) + '&resumeId=' + encodeURIComponent(resumeId);
  const signal = jobCtx && jobCtx.abort ? jobCtx.abort.signal : undefined;
  window.LXR.api(url, signal ? { signal } : {}).then((response) => response.json()).then((data) => {
    if (!jobCtx || jobCtx.seq !== seq) return;
    const boxNow = $('#jdMatch'); if (!boxNow) return;
    boxNow.innerHTML = data && data.match ? jdMatchScoreHTML(data.match, data.resume_profile_version) : jdMatchEmptyHTML();
  }).catch((error) => {
    if (!jobCtx || jobCtx.seq !== seq || (error && error.name === 'AbortError')) return;
    const boxNow = $('#jdMatch');
    if (boxNow) boxNow.innerHTML = '<div class="jdmatch-line dim">匹配分暂时读不到</div>';
  });
}

function focusJobDialog() {
  const close = $('#jobDlg [data-jdclose]');
  if (close) { try { close.focus({ preventScroll: true }); return; } catch (e) {} }
  const dlg = $('#jobDlg'); if (dlg) dlg.focus();
}

export function jdFocusables() {
  const dlg = $('#jobDlg');
  if (!dlg) return [];
  return Array.prototype.slice.call(dlg.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])'))
    .filter((el) => el.offsetParent !== null);
}

function wireLogoTile(tile) {
  if (!tile) return;
  const img = tile.querySelector('img');
  if (!img) return;
  const show = () => { img.classList.add('ok'); tile.classList.add('ok'); };
  const drop = () => {
    const fb = img.getAttribute('data-fb');
    if (fb && img.src !== fb) { img.setAttribute('data-fb', ''); img.src = fb; return; }
    if (img.parentNode) img.parentNode.removeChild(img);
    tile.classList.remove('has-img', 'ok');
  };
  if (img.complete) {
    if (img.naturalWidth) show(); else drop();
    return;
  }
  img.addEventListener('load', show);
  img.addEventListener('error', drop);
}

function wireJobLogo() {
  const dlg = $('#jobDlg');
  if (!dlg) return;
  dlg.querySelectorAll('.jdtile, .jdco-logo').forEach(wireLogoTile);
}

export function closeJob(silent) {
  const ctx = jobCtx;
  if (!ctx) return;
  jobCtx = null;
  clearTimeout(ctx.skeletonTimer);
  clearTimeout(ctx.verifyTimer);
  if (ctx.abort) { try { ctx.abort.abort(); } catch (e) {} }
  const mask = $('#jobMask'), dlg = $('#jobDlg');
  if (mask) { mask.classList.remove('on'); mask.setAttribute('aria-hidden', 'true'); }
  if (dlg) dlg.setAttribute('aria-busy', 'false');
  if (!$('#riMask')?.classList.contains('on')) document.body.style.overflow = '';
  if (!silent && ctx.trigger && document.documentElement.contains(ctx.trigger)) {
    try { ctx.trigger.focus({ preventScroll: true }); } catch (e) { try { ctx.trigger.focus(); } catch (e2) {} }
  }
}

export function openJob(id, trigger) {
  id = String(id || '');
  if (!id) { toast('这条岗位缺少详情 ID，暂时打不开'); return; }
  if (jobCtx && jobCtx.id === id) return;
  if (jobCtx) closeJob(true);
  const card = jobByKeyOrId(id);
  const mask = $('#jobMask'), dlg = $('#jobDlg'), body = $('#jobDlgBody');
  if (!mask || !dlg || !body) return;
  const ctx = {
    id,
    k: card ? key(card) : '',
    trigger: trigger || document.activeElement,
    seq: ++jobSeq,
    abort: (typeof AbortController === 'function') ? new AbortController() : null,
    loading: true,
    skeletonTimer: 0,
    verifyTimer: 0,
  };
  jobCtx = ctx;
  mask.classList.add('on');
  mask.setAttribute('aria-hidden', 'false');
  dlg.setAttribute('aria-busy', 'true');
  document.body.style.overflow = 'hidden';
  body.innerHTML = jobHeadHTML(null, card);
  wireJobLogo();
  focusJobDialog();
  ctx.skeletonTimer = setTimeout(() => {
    if (!jobCtx || jobCtx.seq !== ctx.seq || !ctx.loading) return;
    if (!body.querySelector('.jdsk')) body.insertAdjacentHTML('beforeend', jobSkeletonHTML());
    dlg.setAttribute('aria-busy', 'true');
  }, JOB_SKELETON_DELAY);
  if (!window.LXR || typeof window.LXR.jobDetail !== 'function') {
    clearTimeout(ctx.skeletonTimer);
    ctx.loading = false;
    body.innerHTML = jobErrorHTML({ status: 500 }, card);
    return;
  }
  if (typeof hooks.ensureAtsHistory === 'function') hooks.ensureAtsHistory();
  window.LXR.jobDetail(id, ctx.abort ? { signal: ctx.abort.signal } : {}).then((detail) => {
    if (!jobCtx || jobCtx.seq !== ctx.seq) return;
    clearTimeout(ctx.skeletonTimer);
    ctx.loading = false;
    ctx.detail = detail;
    const detailSig = detail && detail.sponsorship_signal && typeof detail.sponsorship_signal === 'object'
      ? detail.sponsorship_signal
      : null;
    if (card && detailSig && detailSig.kind && detailSig.kind !== card.sponsor) {
      card.sponsor = detailSig.kind;
      card.sponsorSignal = detailSig;
      card.visa = detailSig.kind === 'explicit' || detailSig.kind === 'likely';
      if (window.LXR && Array.isArray(window.LXR.jobs)) {
        const matchInBridge = window.LXR.jobs.find((item) => item && String(item.id) === String(detail.id || id));
        if (matchInBridge && matchInBridge !== card) {
          matchInBridge.sponsor = detailSig.kind;
          matchInBridge.sponsorSignal = detailSig;
          matchInBridge.visa = card.visa;
        }
      }
      if (typeof hooks.renderJobs === 'function' && state.view === 'jobs') {
        hooks.renderJobs();
      }
    }
    if (!ctx.k) ctx.k = (detail.company || '') + '|' + (detail.title || '');
    if (ctx.k && !findJob(ctx.k)) {
      const co = String(detail.company || '').trim();
      state.matchCards[ctx.k] = {
        id: String(detail.id || id),
        c: co || '未知公司',
        i: co ? co.charAt(0).toUpperCase() : '?',
        title: String(detail.title || '目标岗位').trim(),
        city: String(detail.region || '').trim(),
        level: '',
        ind: '',
        payText: String(detail.salary_range || '').trim(),
        logo: String(detail.logo_url || ''),
        logoFallback: String(detail.logo_fallback_url || ''),
      };
    }
    body.innerHTML = jobDetailHTML(detail, card);
    dlg.setAttribute('aria-busy', 'false');
    wireJobLogo();
    loadJobMatch(detail, ctx.seq);
    loadJobSimilar(detail.id, ctx.seq);
    scheduleJobVerify(detail.id, ctx);
  }).catch((error) => {
    if (!jobCtx || jobCtx.seq !== ctx.seq || (error && error.name === 'AbortError')) return;
    clearTimeout(ctx.skeletonTimer);
    ctx.loading = false;
    const isOffErr = Boolean(error && (error.status === 404 || error.status === 410));
    const fallbackCard = card || (() => {
      const items = (typeof hooks.atsHistoryItems === 'function' ? hooks.atsHistoryItems() : []) || [];
      const rec = items.find((r) => r && Number(r.job_id) === Number(id));
      return rec ? { id: String(id), c: rec.target_company || '', title: rec.target_position || '', city: rec.target_region || '' } : null;
    })();
    if (isOffErr) {
      const offKey = ctx.k || (fallbackCard && fallbackCard.c && fallbackCard.title ? (fallbackCard.c + '|' + fallbackCard.title) : '');
      markJobOffline(offKey, Number(id));
    }
    body.innerHTML = jobErrorHTML(error, fallbackCard);
    dlg.setAttribute('aria-busy', 'false');
    if (isOffErr) loadOfflineSimilarIntoDialog(id, fallbackCard, ctx.seq);
    focusJobDialog();
  });
}

export function reloadJobDetail() {
  if (!jobCtx) return;
  const id = jobCtx.id, trigger = jobCtx.trigger;
  closeJob(true);
  openJob(id, trigger);
}
