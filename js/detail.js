// Job detail drawer: metadata, structured sections, match score, similar jobs, and async verify.
import { state, hooks, findJob, jobByKeyOrId, confirmedResumeId, JD_RECOMMEND_LABELS } from './state.js';
import { $, key, esc, IC, ago, fmtN, toast, companyMonogram, companyTone, sameOriginLogoUrl } from './ui.js';
import { isSaved, atsStatusOfJob, mockStatusOfJob, markJobOffline } from './queue.js';
import { formatJdBlocksHTML } from './jd-format.js';
import { detailLocationSwitcherHTML } from './job-fold.js';
import {
  formatBenchmarkAmount,
  formatPublishedSalaryCompact,
  dossierCompensationCardHTML,
  jobPerksHTML,
  jobLanguagesHTML,
} from './job-richness.js';
import {
  dossierEyebrowHTML,
  dossierTelemetryHTML,
  dossierCertificationsHTML,
  dossierVisaMeterHTML,
  dossierCompanyMomentumHTML,
  dossierHiringIntelHTML,
  dossierMatchRingHTML,
  dossierUsVisaFourPieceHTML,
} from './detail-dossier.js';
import {
  dossierJpEnglishHTML,
  dossierIntlVisaPathwayHTML,
} from './detail-intl.js';
import { t, fmtDate, isEn } from './i18n-mod.js';

const JOB_SKELETON_DELAY = 600;
const JD_SIMILAR_LIMIT = 6;
const JD_VERIFY_DELAY = 1500;

const JD_SECTION_KEYS = new Set([
  'responsibilities', 'requirements', 'preferred', 'qualifications',
  'benefits', 'physical', 'skills', 'about', 'description',
]);
function jdSectionLabel(name) {
  return JD_SECTION_KEYS.has(name) ? t('detail.sec.' + name) : name;
}
const JD_SECTION_ORDER = [
  'responsibilities',
  'requirements',
  'preferred',
  'qualifications',
  'benefits',
  'physical',
  'about',
];
function jdSimilarReason(code) {
  if (!code) return '';
  if (
    code === 'skill_match'
    || code === 'level_match'
    || code === 'like_direction'
    || code === 'like_region'
    || code === 'same_company'
    || code === 'keyword_match'
  ) {
    return t('detail.sim.' + code);
  }
  return '';
}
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
  if (target.closest('.acts, button[data-save], button[data-ats], button[data-mock], [data-locfold], [data-open-loc], [data-open-company]')) return null;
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
  const shared = Array.isArray(job.shared_skills)
    ? job.shared_skills.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 2)
    : [];
  const reason = shared.length
    ? shared.join(' · ')
    : jdSimilarReason(job.reason);
  const reasonTitle = shared.length
    ? t('detail.sim.sharedSkillsTitle', { skills: shared.join(', ') })
    : '';
  const hasSub = Boolean(company || location);
  const hasChips = Boolean(reason || salary);
  return '<button class="jdsim" type="button" data-jdsim="' + esc(id) + '" aria-label="' + esc(t('detail.sim.switchAria', { title })) + '">'
    + '<span class="jdsimMain">'
    + '<span class="jdsimTitle">' + esc(title) + '</span>'
    + (hasSub ? '<span class="jdsimSub">' + (company ? esc(company) : '') + (company && location ? '<i>·</i>' : '') + (location ? esc(location) : '') + '</span>' : '')
    + '</span>'
    + (hasChips
      ? '<span class="jdsimChips">'
        + (salary ? '<span class="jdsimPay">' + esc(salary) + '</span>' : '')
        + (reason ? '<span class="jdsimWhy' + (shared.length ? ' is-skill' : '') + '"' + (reasonTitle ? ' title="' + esc(reasonTitle) + '"' : '') + '>' + esc(reason) + '</span>' : '')
        + '</span>'
      : '')
    + '</button>';
}

function jobSimilarHTML() {
  return '<section class="jdsec jdsimilar" id="jdSimilar" hidden>'
    + '<h3>' + esc(t('detail.sim.title')) + '</h3><div class="jdsimlist" id="jdSimilarList"></div></section>';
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
  warn.innerHTML = '<b>' + esc(t('detail.linkWarnTitle')) + '</b><span>' + esc(t('detail.linkWarnDesc')) + '</span>';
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
  const amount = formatBenchmarkAmount(b, fmtN);
  if (!amount) return null;
  if (b.scope === 'company-direction') {
    return {
      label: t('detail.bench.companyLabel'),
      amount,
      note: t('detail.bench.companyNote', { co: b.companyName || t('detail.bench.thisCo'), n: fmtN(b.sampleSize) }),
    };
  }
  return {
    label: t('detail.bench.funcLabel'),
    amount,
    note: b.sampleSize ? t('detail.bench.funcNote', { n: fmtN(b.sampleSize) }) : t('detail.bench.industryNote'),
  };
}

function jdDeadline(detail) {
  const raw = detail.valid_through;
  if (!raw) return null;
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return null;
  const dateStr = fmtDate(ts, { month: 'short', day: 'numeric' });
  const label = t('detail.deadline.label', { date: dateStr });
  const days = Math.ceil((ts - Date.now()) / 86400000);
  if (days < 0) return { text: t('detail.deadline.passed'), note: '', cls: 'bad' };
  if (days <= 7) return { text: label, note: t('detail.deadline.daysLeft', { n: Math.max(days, 0) }), cls: 'bad' };
  return { text: label, note: '', cls: '' };
}

function jdExperience(detail, card) {
  if (detail.experience_text) return detail.experience_text;
  const lo = detail.experience_min_years, hi = detail.experience_max_years;
  if (lo != null && hi != null) return t('state.expRange', { s: lo, e: hi });
  if (lo != null) return t('bridge.expMin', { n: lo });
  if (hi != null) return t('bridge.expMax', { n: hi });
  if (card && card.exp && card.exp !== '未标注' && card.exp !== '未標註' && card.exp !== 'Unspecified') return card.exp;
  return null;
}

function jdWorkplaceText(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'remote') return t('label.modeShort.remote');
  if (s === 'hybrid') return t('label.modeShort.hybrid');
  if (s === 'on-site' || s === 'onsite' || s === 'in-office') return t('label.modeShort.onsite');
  return String(raw).trim();
}

const SPONSOR_NO_REASONS = new Set(['export_control_itar', 'security_clearance', 'citizenship_required', 'explicit_no']);

function jdVisaCardHTML(detail) {
  const sig = detail && detail.sponsorship_signal && typeof detail.sponsorship_signal === 'object'
    ? detail.sponsorship_signal
    : null;
  const usVp = detail && detail.intelligence && detail.intelligence.usVisaProfile
    ? detail.intelligence.usVisaProfile
    : null;
  const intlPw = detail && detail.intelligence && detail.intelligence.intlVisaPathway
    ? detail.intelligence.intlVisaPathway
    : null;
  const hasUsExtra = Boolean(usVp && (usVp.capExempt || usVp.perm || usVp.eVerify));
  const hasIntlPw = Boolean(intlPw && intlPw.pathwayKey);
  const raw = (sig && sig.kind) || String(detail.sponsorship || '').toLowerCase();
  if ((!raw || raw === 'unknown' || (sig && sig.notApplicable)) && !hasUsExtra && !hasIntlPw) return '';

  const isNo = raw === 'no';
  const kpis = [];
  let title = t('filter.sec.sponsor');
  let sub = '';

  let tone = isNo ? 'is-bad' : 'is-good';
  if (isNo) {
    title = t('sponsor.no');
    sub = (sig && SPONSOR_NO_REASONS.has(sig.reason))
      ? t('detail.visa.no.' + sig.reason)
      : t('detail.visa.no.default');
  } else if (raw === 'explicit' || raw === 'yes') {
    const fields = detail.field_evidence && detail.field_evidence.fields;
    const entry = fields && fields.sponsorship;
    const inferred = (sig && sig.basis === 'company_history') || (!!entry && (entry.status === 'pending_recheck' || entry.source === 'official_description_inferred'));
    title = inferred ? t('detail.visa.inferredTitle') : t('sponsor.explicit');
    sub = inferred ? t('detail.visa.inferredSub') : t('detail.visa.explicitSub');
  } else if (raw === 'likely') {
    if (sig && sig.program === 'us_h1b') {
      const isLimited = sig.sponsorshipTier === 'limited';
      title = isLimited ? t('sponsor.h1bLimited') : t('sponsor.h1bLikely');
      sub = isLimited ? t('detail.visa.h1bLimitedSub') : t('detail.visa.h1bSub');
      if (isLimited) tone = 'is-limited';
      if (sig.filings3yr) kpis.push({ label: t('detail.visa.kpiFilings'), val: t('sponsor.h1bFilings', { n: fmtN(sig.filings3yr) }) });
      if (sig.initialApprovals3yr) kpis.push({ label: t('detail.visa.kpiInitial'), val: t('sponsor.h1bFilings', { n: fmtN(sig.initialApprovals3yr) }) });
      if (typeof sig.approvalRate === 'number') kpis.push({ label: t('detail.visa.kpiRate'), val: (sig.approvalRate * 100).toFixed(1) + '%' });
    } else if (sig && sig.program === 'uk_skilled_worker') {
      title = t('sponsor.ukLicensed');
      sub = t('detail.visa.ukSub');
      if (sig.licenseRating) kpis.push({ label: t('detail.visa.kpiRating'), val: String(sig.licenseRating) });
    } else if (sig && sig.program === 'nl_ind_sponsor') {
      title = t('sponsor.nlLicensed');
      sub = t('detail.visa.nlSub');
      kpis.push({ label: t('detail.visa.kpiIndStatus'), val: t('detail.visa.kpiIndVal') });
    } else if (sig && sig.program === 'ca_lmia') {
      title = t('sponsor.caLmia');
      sub = t('detail.visa.caSub');
      if (sig.filings3yr) kpis.push({ label: t('detail.visa.kpiCaRoles'), val: t('detail.co.openJobsVal', { n: fmtN(sig.filings3yr) }) });
    } else if (sig && sig.program === 'ie_dete_permit') {
      title = t('sponsor.ieDete');
      sub = t('detail.visa.ieSub');
      if (sig.filings3yr) kpis.push({ label: t('detail.visa.kpiIePermits'), val: t('sponsor.iePermits', { n: fmtN(sig.filings3yr) }) });
    } else if (sig && sig.program === 'au_accredited_sponsor') {
      title = t('sponsor.auAccredited');
      sub = t('detail.visa.auSub');
      kpis.push({ label: t('detail.visa.kpiAuStatus'), val: t('detail.visa.kpiAuVal') });
    } else if (sig && sig.program === 'nz_aewv_accredited') {
      title = t('sponsor.nzAewv');
      sub = t('detail.visa.nzSub');
      kpis.push({ label: t('detail.visa.kpiNzStatus'), val: sig.licenseRating ? String(sig.licenseRating) : t('detail.visa.kpiNzVal') });
    } else {
      title = t('detail.visa.inferredTitle');
      sub = t('detail.visa.genericSub');
    }
  } else if (hasUsExtra) {
    if (usVp.capExempt) {
      title = t('detail.us4.capExemptTitle');
      sub = t('detail.us4.capExemptSub');
    } else if (usVp.perm) {
      title = t('detail.us4.permOnlyTitle');
      sub = t('detail.us4.permOnlySub');
    } else {
      title = t('detail.us4.evOnlyTitle');
      sub = t('detail.us4.evOnlySub');
    }
  } else if (hasIntlPw) {
    tone = 'is-limited';
    title = t('detail.intlVisa.cardTitle.' + intlPw.countryCode);
    sub = t('detail.intlVisa.cardSub.' + intlPw.countryCode);
  } else {
    return '';
  }

  const quote = sig && typeof sig.quote === 'string' && sig.quote.trim() ? sig.quote.trim() : '';
  const sourceName = sig && typeof sig.sourceName === 'string' && sig.sourceName.trim() ? sig.sourceName.trim() : '';
  const sourceUrl = sig ? jdExternalUrl(sig.sourceUrl) : '';
  const years = sig && Array.isArray(sig.fiscalYears) && sig.fiscalYears.length
    ? ' (FY' + sig.fiscalYears.join('–') + ')'
    : '';

  const kpisHTML = kpis.length
    ? '<div class="jdvisa-kpis">' + kpis.map((item) => (
      '<div class="jdvisa-kpi"><span>' + esc(item.label) + '</span><b>' + esc(item.val) + '</b></div>'
    )).join('') + '</div>'
    : '';

  const quoteHTML = quote
    ? '<blockquote class="jdvisa-quote">"' + esc(quote) + '"</blockquote>'
    : '';

  const footHTML = sourceName
    ? '<div class="jdvisa-foot">' + esc(t('detail.visa.sourcePrefix'))
      + (sourceUrl
        ? '<a href="' + esc(sourceUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(sourceName) + '</a>'
        : '<span>' + esc(sourceName) + '</span>')
      + esc(years)
      + '</div>'
    : '';

  const showSub = Boolean(sub) && (isNo || !kpis.length);
  const meterHTML = dossierVisaMeterHTML(sig, esc, t);
  const us4HTML = !isNo ? dossierUsVisaFourPieceHTML(detail, esc, t, fmtN) : '';
  const intlPwHTML = !isNo ? dossierIntlVisaPathwayHTML(detail, esc, t, fmtN) : '';

  return '<section class="jdvisa-card ' + tone + '" aria-label="' + esc(t('detail.visa.aria')) + '">'
    + '<div class="jdvisa-top">'
    + '<div class="jdvisa-main"><div class="jdvisa-badge"><i></i><b>' + esc(title) + '</b></div>'
    + (showSub ? '<p class="jdvisa-sub">' + esc(sub) + '</p>' : '')
    + '</div>'
    + kpisHTML
    + '</div>'
    + meterHTML
    + us4HTML
    + intlPwHTML
    + quoteHTML
    + footHTML
    + '</section>';
}

function jdPosted(detail) {
  if (!detail.posted_at) return null;
  const ts = Date.parse(detail.posted_at);
  if (!Number.isFinite(ts)) return null;
  const mins = Math.max(1, Math.round((Date.now() - ts) / 60000));
  if (mins >= 525600) return t('ui.agoYear', { n: Math.max(1, Math.floor(mins / 525600)) });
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
  const rawS = jdExternalUrl(src), rawF = jdExternalUrl(fallback);
  const s = sameOriginLogoUrl(rawS);
  const f = rawF || (s !== rawS ? rawS : '');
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
  const title = (detail && detail.title) || (card && card.title) || t('detail.titleFallback');
  const company = (detail && detail.company) || (card && card.c) || '';
  const region = (detail && detail.region) || (card && card.city) || '';
  const eyebrow = dossierEyebrowHTML(detail, card, esc, t);
  const bits = [];
  if (!eyebrow && company) bits.push(esc(company));
  if (region) bits.push(esc(region));
  if (detail) {
    const workplace = jdWorkplaceText(detail.workplace_type);
    if (workplace) bits.push(esc(workplace));
    if (detail.employment_type) bits.push(esc(detail.employment_type));
    const posted = jdPosted(detail);
    if (posted) bits.push(esc(t('detail.postedPrefix', { ago: posted })));
  } else if (card) {
    if (card.level && card.level !== '未标注' && card.level !== '未標註' && card.level !== 'Unspecified') bits.push(esc(card.level));
    if (card.mode && card.mode !== '未标注' && card.mode !== '未標註' && card.mode !== 'Unspecified') bits.push(esc(jdWorkplaceText(card.mode) || card.mode));
  }
  const logo = detail
    ? (detail.logo_url || detail.logo_fallback_url)
    : (card && (card.logo || card.logoFallback)) || '';
  const logoFb = detail ? detail.logo_fallback_url : (card && card.logoFallback) || '';
  const monoName = company || title;
  return '<header class="jdhead">'
    + jdTileHTML(logo, logoFb, jdInitial(monoName), '', companyTone(monoName))
    + '<div class="jdheadmain">'
    + eyebrow
    + '<h2 class="jdtitle" id="jobDlgTitle">' + esc(title) + '</h2>'
    + (bits.length ? '<div class="jdsub">' + bits.join('<i>·</i>') + '</div>' : '')
    + '</div>'
    + '<button class="x jdclose" type="button" data-jdclose aria-label="' + esc(t('detail.closeAria')) + '">'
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

const JD_EDU_KEYS = new Set(['phd', 'master', 'bachelor', 'associate', 'high_school']);

function jdEducationText(detail) {
  const facets = detail && detail.requirements_structured && detail.requirements_structured.facets;
  if (!facets || typeof facets !== 'object') return null;
  const code = facets.education_level ? String(facets.education_level).toLowerCase() : '';
  const label = JD_EDU_KEYS.has(code) ? t('detail.edu.' + code) : '';
  if (!label) return null;
  const field = typeof facets.education_field === 'string' ? facets.education_field.trim() : '';
  return { text: label, note: field && field.length <= 36 ? field : '' };
}

function jobFactsHTML(detail, card) {
  const facts = [];
  const salary = detail.salary_range;
  const benchmark = salary ? null : jdBenchmarkData(detail.salary_benchmark);
  if (salary) {
    const cleanPay = formatPublishedSalaryCompact(detail, fmtN, t);
    facts.push(jdFactHTML(t('detail.fact.salary'), cleanPay ? cleanPay.text : salary, cleanPay ? cleanPay.note : '', 'pay'));
  } else if (benchmark) {
    facts.push(jdFactHTML(benchmark.label, benchmark.amount, benchmark.note, 'bench'));
  }
  const exp = jdExperience(detail, card);
  if (exp) {
    facts.push(jdFactHTML(t('detail.fact.exp'), exp, '', ''));
  }
  const deadline = jdDeadline(detail);
  if (deadline) {
    facts.push(jdFactHTML(t('detail.fact.deadline'), deadline.text, deadline.note, deadline.cls));
  }
  const mode = jdWorkplaceText(detail.workplace_type) || jdWords(detail.employment_type);
  if (mode) {
    facts.push(jdFactHTML(t('detail.fact.mode'), mode, '', ''));
  }
  const edu = jdEducationText(detail);
  if (edu) facts.push(jdFactHTML(t('detail.fact.edu'), edu.text, edu.note, ''));
  return facts.length ? '<div class="jdfacts jdfacts-detail" data-cols="' + facts.length + '">' + facts.join('') + '</div>' : '';
}

function jobActionButtonsHTML(detail, k) {
  const detailCard = detail ? { id: String(detail.id || ''), c: detail.company || '', title: detail.title || '' } : null;
  const favById = detail && detail.id != null && window.LXR && window.LXR.favoriteIds && typeof window.LXR.favoriteIds.has === 'function'
    ? (window.LXR.favoriteIds.has(String(detail.id)) || window.LXR.favoriteIds.has(Number(detail.id)))
    : false;
  const sv = (k ? isSaved(k, detail && detail.id) : false) || favById;
  const atsSt = k ? atsStatusOfJob(k, detailCard) : { tone: 'none', label: t('jobs.card.ats'), title: '', action: 'start', historyId: '' };
  const atsLabel = atsSt.tone === 'none' ? t('jobs.card.ats') : atsSt.label;
  const atsIcon = atsSt.tone === 'done' ? IC.chk : IC.spark;
  const atsCls = atsSt.tone !== 'none' ? ' is-' + atsSt.tone : '';
  const mockSt = k ? mockStatusOfJob(k, detailCard) : { tone: 'none', label: t('jobs.card.mock'), title: '' };
  const mockIcon = mockSt.tone === 'done' ? IC.chk : IC.chat;
  const mockCls = mockSt.tone !== 'none' ? ' is-' + mockSt.tone : '';
  return '<button class="jdbtn primary" type="button" data-jdapply>' + esc(t('detail.act.apply'))
    + '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>'
    + '</button>'
    + '<button class="jdbtn' + (sv ? ' on' : '') + '" type="button" data-jdsave aria-pressed="' + (sv ? 'true' : 'false') + '">'
    + '<span>' + esc(sv ? t('jobs.card.saved') : t('jobs.card.save')) + '</span>'
    + '</button>'
    + '<button class="jdbtn' + atsCls + '" type="button" data-jdats data-jdats-tone="' + atsSt.tone + '" data-jdats-act="' + atsSt.action + '"'
    + (atsSt.historyId ? ' data-jdats-hist="' + esc(atsSt.historyId) + '"' : '')
    + (atsSt.title ? ' title="' + esc(atsSt.title) + '"' : '') + '>'
    + atsIcon + '<span>' + esc(atsLabel) + '</span></button>'
    + '<button class="jdbtn' + mockCls + '" type="button" data-jdmock data-jdmock-tone="' + mockSt.tone + '"'
    + (mockSt.title ? ' title="' + esc(mockSt.title) + '"' : '') + '>'
    + mockIcon + '<span>' + esc(mockSt.label) + '</span></button>';
}

function jobCommandBarHTML(detail, k) {
  const tele = dossierTelemetryHTML(detail, esc, t);
  return '<div class="jd-command">'
    + tele
    + '<div class="jdactbar" id="jdActBar">' + jobActionButtonsHTML(detail, k) + '</div>'
    + '</div>';
}

function jobMatchBoxHTML() {
  return '<div class="jdmatch" id="jdMatch" aria-live="polite"></div>';
}

export function refreshJobDialogActions() {
  if (!jobCtx || jobCtx.loading || !jobCtx.detail) return;
  const bar = $('#jdActBar');
  if (!bar) return;
  const active = document.activeElement;
  let focusAttr = '';
  if (active && bar.contains(active)) {
    ['data-jdsave', 'data-jdapply', 'data-jdats', 'data-jdmock'].some((attr) => {
      if (active.hasAttribute(attr)) { focusAttr = attr; return true; }
      return false;
    });
  }
  bar.innerHTML = jobActionButtonsHTML(jobCtx.detail, jobCtx.k);
  if (focusAttr) {
    const nextBtn = bar.querySelector('[' + focusAttr + ']');
    if (nextBtn) { try { nextBtn.focus({ preventScroll: true }); } catch (e) {} }
  }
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
    out.push('<section class="jdsec jdsummary"><h3>' + esc(t('detail.sec.summary')) + '</h3><p>' + esc(llm.summary.trim()) + '</p></section>');
  }

  const capParts = [];
  const rawSkills = (structured && structured.facets && Array.isArray(structured.facets.skills) && structured.facets.skills.length)
    ? structured.facets.skills
    : (llm && Array.isArray(llm.skills) ? llm.skills : []);
  const skills = rawSkills.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 10);
  if (skills.length) {
    capParts.push('<section class="jdsec jdskills"><h3>' + esc(t('detail.sec.coreSkills')) + '</h3><div class="jdchips">'
      + skills.map((s) => '<span>' + esc(s) + '</span>').join('') + '</div></section>');
  }

  const certsHTML = dossierCertificationsHTML(detail, esc, t);
  if (certsHTML) capParts.push(certsHTML);

  const jpLangHTML = dossierJpEnglishHTML(detail, esc, t);
  if (jpLangHTML) capParts.push(jpLangHTML);

  const langsHTML = jobLanguagesHTML(detail, esc, t);
  if (langsHTML) capParts.push(langsHTML);

  const perksHTML = jobPerksHTML(detail, esc, t);
  if (perksHTML) capParts.push(perksHTML);

  if (capParts.length) {
    out.push('<div class="jd-cap-card" aria-label="' + esc(t('detail.dossier.capCardTitle')) + '">'
      + capParts.join('')
      + '</div>');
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
      const label = jdSectionLabel(name);
      out.push(jdSection(label, '<ul class="jdlist">' + cleanItems.map((item) => '<li>' + esc(item) + '</li>').join('') + '</ul>'));
    });
  }
  if (!hasStructured) {
    if (detail.description) out.push(jdSection(t('detail.sec.details'), formatJdBlocksHTML(detail.description, esc)));
    else {
      if (detail.requirements) out.push(jdSection(t('detail.sec.requirements'), formatJdBlocksHTML(detail.requirements, esc)));
      if (detail.responsibilities) out.push(jdSection(t('detail.sec.responsibilities'), formatJdBlocksHTML(detail.responsibilities, esc)));
      if (detail.nice_to_have) out.push(jdSection(t('detail.sec.preferred'), formatJdBlocksHTML(detail.nice_to_have, esc)));
    }
  } else {
    if (detail.nice_to_have && !renderedSections.has('preferred')) {
      out.push(jdSection(t('detail.sec.preferred'), formatJdBlocksHTML(detail.nice_to_have, esc)));
    }
    if (detail.description) {
      out.push('<details class="jdsec jdorig"><summary>' + esc(t('detail.sec.viewOriginal')) + '</summary>'
        + '<div class="jdorig-body">' + formatJdBlocksHTML(detail.description, esc) + '</div></details>');
    }
  }
  if (out.length) return out.join('');
  return '<div class="jdempty"><p>' + esc(t('detail.sec.emptyText')) + '</p>'
    + '<button class="jdlink" type="button" data-jdapply>' + esc(t('detail.sec.openOfficial')) + '</button></div>';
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

function jdCountText(employees) {
  const n = Number(employees);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function jdApproxEmpText(employees) {
  const n = Number(employees);
  if (!Number.isFinite(n) || n < 10000) return '';
  const num = isEn() ? String(Math.round(n / 100) / 10) : String(Math.round((n / 10000) * 10) / 10);
  return t('detail.co.approxEmp', { val: t('detail.co.wanUnit', { n: num }) });
}

function jdCompanySizeFact(profile) {
  const band = String(profile.size_band || '').trim();
  const count = jdCountText(profile.employees);
  const approx = jdApproxEmpText(profile.employees);
  const title = count ? (approx ? approx + ' · ' + t('jobs.card.employees', { size: count }) : t('jobs.card.employees', { size: count })) : '';
  if (band) return { text: t('jobs.card.employees', { size: band }), title };
  if (count) return { text: approx || t('jobs.card.employees', { size: count }), title };
  return null;
}

function jdListedBadge(profile) {
  const status = String(profile.listed_status || '').trim().toLowerCase();
  if (status === 'public') {
    const exchange = String(profile.exchange || '').trim();
    const ticker = String(profile.ticker || '').trim();
    if (exchange && ticker) return { text: 'PUBLIC · ' + exchange + ': ' + ticker, cls: 'is-public' };
    if (ticker) return { text: 'PUBLIC · ' + ticker, cls: 'is-public' };
    if (exchange) return { text: 'PUBLIC · ' + exchange, cls: 'is-public' };
    return { text: t('detail.co.publicGeneric'), cls: 'is-public' };
  }
  if (status === 'private') return { text: t('detail.co.privateBadge'), cls: 'is-private' };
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
    official_site: t('detail.co.srcOfficial'),
    curated: t('detail.co.srcCurated'),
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
          : t('detail.co.srcOfficial');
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
  if (!profile || typeof profile !== 'object' || profile.profile_status === 'missing') return '';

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
      label: t('detail.co.industry'),
      text: industryParts[0],
      title: industryParts.length > 1 ? String(profile.industry) : '',
    });
  }
  if (sizeFact) {
    facts.push({ label: t('detail.co.size'), text: sizeFact.text, title: sizeFact.title });
  }
  if (profile.hq_country) {
    facts.push({ label: t('detail.co.hq'), text: String(profile.hq_country), title: '' });
  }
  if (hasActiveJobs) {
    facts.push({ label: t('detail.co.openJobs'), text: t('detail.co.openJobsVal', { n: fmtN(Math.trunc(activeJobs)) }), title: '' });
  }

  const momentumHTML = dossierCompanyMomentumHTML(detail, esc, t, fmtN);
  if (!overview.lead && !facts.length && !site && !listedBadge && !momentumHTML) return '';

  const logo = detail.logo_url || detail.logo_fallback_url || profile.logo_url || (card && (card.logo || card.logoFallback)) || '';
  const logoFb = detail.logo_fallback_url || (card && card.logoFallback) || '';

  const actionsHTML = (site || (hasActiveJobs && Math.trunc(activeJobs) > 1 && companyName))
    ? '<div class="jdco-actions">'
      + (site
        ? '<a class="jdco-btn" href="' + esc(site) + '" target="_blank" rel="noopener noreferrer"'
          + ' aria-label="' + esc(t('detail.co.visitSiteAria', { host: jdHostOf(site) || site })) + '">' + esc(t('detail.co.visitSite')) + '</a>'
        : '')
      + (hasActiveJobs && Math.trunc(activeJobs) > 1 && companyName
        ? '<button class="jdco-btn is-primary" type="button" data-jdcompany-jobs="' + esc(companyName) + '">'
          + esc(t('detail.co.allOpenBtn', { n: fmtN(Math.trunc(activeJobs)) })) + '</button>'
        : '')
      + '</div>'
    : '';

  const coMonoName = companyName || detail.title;
  const headHTML = '<header class="jdco-head">'
    + '<div class="jdco-brand">'
    + jdTileHTML(logo, logoFb, jdInitial(coMonoName), 'jdco-logo', companyTone(coMonoName))
    + '<div class="jdco-ident">'
    + (companyName ? '<button type="button" class="jdco-name jdco-name-link" data-open-company="' + esc(companyName) + '">' + esc(companyName) + '</button>' : '')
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
        ? '<button class="jdco-more" type="button" data-jdco-toggle aria-expanded="false">' + esc(t('detail.co.expandOverview')) + '</button>'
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
        ? '<span class="jdco-verify">' + esc(t('detail.co.verifiedBy')) + sourcesHTML + '</span>'
        : '<span class="jdco-verify">' + esc(t('detail.co.verified')) + '</span>')
      + (monthText ? '<span class="jdco-date">' + esc(t('detail.co.verifiedDate', { month: monthText })) + '</span>' : '')
      + '</footer>'
    : '';

  return '<section class="jdsec jdcompany jdco" aria-label="' + esc(t('detail.co.title')) + '">'
    + '<h3>' + esc(t('detail.co.title')) + '</h3>'
    + '<div class="jdco-card">' + headHTML + momentumHTML + factsHTML + bodyHTML + footHTML + '</div>'
    + '</section>';
}

function jobMobileDesktopTipHTML() {
  return '<div class="jd-mob-desk" aria-label="' + esc(t('mob.desk.eyebrow')) + '">'
    + '<span class="jmd-ic" aria-hidden="true">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>'
    + '</span>'
    + '<p>' + esc(t('mob.desk.detailTip')) + '</p>'
    + '<button type="button" class="jmd-btn" data-mob-copy-desktop>' + esc(t('mob.desk.copyShort')) + '</button>'
    + '</div>';
}

function jobDetailHTML(detail, card) {
  const k = jobCtx ? jobCtx.k : '';
  const compCard = dossierCompensationCardHTML(detail, esc, t, fmtN);
  const visaCard = jdVisaCardHTML(detail);
  const companyCard = jobCompanyHTML(detail, card);
  const hiringIntelCard = dossierHiringIntelHTML(detail, esc, t);
  return jobHeadHTML(detail, card)
    + jobCommandBarHTML(detail, k)
    + '<div class="jdscroll">'
    + detailLocationSwitcherHTML(detail, card)
    + '<div class="jd-dossier-grid">'
    + '<div class="jd-col-main">'
    + jobFactsHTML(detail, card)
    + compCard
    + jobSectionsHTML(detail)
    + jobMobileDesktopTipHTML()
    + '</div>'
    + '<aside class="jd-col-rail">'
    + visaCard
    + jobMatchBoxHTML()
    + companyCard
    + hiringIntelCard
    + jobSimilarHTML()
    + '</aside>'
    + '</div>'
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
    title: String((c2 && c2.title) || row.title || t('detail.targetRoleFallback')).trim(),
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
  const k = (co || t('bridge.unknownCompany')) + '|' + title;
  simJobCache.set(String(job.id), {
    id: String(job.id),
    k,
    c: co || t('bridge.unknownCompany'),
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
  const reason = jdSimilarReason(job.reason) || t('detail.sim.keyword_match');
  const skills = Array.isArray(job.skills) ? job.skills.filter((s) => s && s.name).slice(0, 3) : [];
  return '<div class="sim-card">'
    + '<div class="sim-main">'
    + '<div class="sim-title-row"><b>' + esc(title) + '</b><span class="jdsimWhy">' + esc(reason) + '</span></div>'
    + '<div class="sim-sub">' + esc([company, location].filter(Boolean).join(' · ') || t('detail.sim.openRoleFallback')) + '</div>'
    + ((salary || skills.length)
      ? '<div class="sim-tags">'
        + (salary ? '<span class="jdsimPay">' + esc(salary) + '</span>' : '')
        + skills.map((s) => '<span class="jdsimSk">' + esc(s.name) + '</span>').join('')
        + '</div>'
      : '')
    + '</div>'
    + '<div class="sim-acts">'
    + '<button type="button" class="mini jinfo-btn" data-job-info="' + esc(id) + '">' + esc(t('detail.sim.viewDetails')) + '</button>'
    + '<button type="button" class="act ats" data-similar-ats="' + esc(id) + '">' + esc(t('detail.sim.atsDiag')) + '</button>'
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
  const label = [o.company, o.title].filter(Boolean).join(' · ') || t('detail.sim.thisClosedRole');
  if (sub) sub.textContent = t('detail.sim.modalSub', { label });
  body.innerHTML = '<div class="sim-loading"><i class="jdspinner"></i>' + esc(t('detail.sim.loading')) + '</div>';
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
      body.innerHTML = '<div class="sim-empty"><p>' + esc(t('detail.sim.empty')) + '</p>'
        + '<button type="button" class="btn-lime" data-sim-go-jobs>' + esc(t('detail.sim.goJobs')) + '</button></div>';
      return;
    }
    body.innerHTML = '<div class="sim-list">' + jobs.map(similarModalRowHTML).filter(Boolean).join('') + '</div>';
  }).catch((err) => {
    if (err && err.name === 'AbortError') return;
    if (seq !== simSeq) return;
    body.innerHTML = '<div class="sim-empty"><p>' + esc(t('detail.sim.error')) + '</p>'
      + '<button type="button" class="btn-lime" data-sim-go-jobs>' + esc(t('detail.sim.goJobs')) + '</button></div>';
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
      listNow.innerHTML = '<div class="jdmatch-line dim">' + esc(t('detail.sim.offlineEmpty')) + '</div>';
      return;
    }
    listNow.innerHTML = jobs.map(jdSimilarCardHTML).filter(Boolean).join('');
    boxNow.hidden = false;
  }).catch((err) => {
    if (err && err.name === 'AbortError') return;
    const listNow = $('#jdOfflineSimilarList');
    if (listNow) listNow.innerHTML = '<div class="jdmatch-line dim">' + esc(t('detail.sim.offlineErr')) + '</div>';
  });
}

function jobErrorHTML(error, card) {
  const status = error && error.status;
  const closed = status === 410;
  const missing = status === 404;
  const offline = closed || missing;
  const title = closed ? t('detail.err.closedTitle') : missing ? t('detail.err.missingTitle') : t('detail.err.loadTitle');
  const note = closed
    ? t('detail.err.closedNote')
    : missing
      ? t('detail.err.missingNote')
      : t('detail.err.loadNote');
  const cardTitle = (card && card.title) || '';
  return jobHeadHTML(cardTitle ? { title: cardTitle, company: card && card.c, region: card && card.city } : null, card)
    + '<div class="jdscroll">'
    + '<div class="jderr" role="alert">'
    + '<div class="jderric">' + (closed ? '!' : '?') + '</div>'
    + '<h3>' + esc(title) + '</h3>'
    + '<p>' + esc(note) + '</p>'
    + (!offline
      ? '<div class="jderrbtns"><button class="jdbtn primary" type="button" data-jdretry>' + esc(t('ui.retry')) + '</button>'
        + '<button class="jdbtn" type="button" data-jdapply>' + esc(t('detail.err.goOfficial')) + '</button></div>'
      : '')
    + '</div>'
    + (offline
      ? '<section class="jdsec jdsimilar jd-off-sim" id="jdOfflineSimilar">'
        + '<h3>' + esc(t('modal.simTitle')) + '</h3>'
        + '<div class="jdsimlist" id="jdOfflineSimilarList"><div class="jdmatch-line dim"><i class="jdspinner"></i>' + esc(t('detail.sim.loading')) + '</div></div>'
        + '</section>'
      : '')
    + '</div>';
}

function jdMatchGuideHTML() {
  return '<div class="jdmatch-line"><b>' + esc(t('detail.match.guideTitle')) + '</b>'
    + '<button class="jdlink" type="button" data-jdresume>' + esc(t('detail.match.goResume')) + ' →</button></div>';
}

function jdMatchEmptyHTML() {
  return '<div class="jdmatch-line"><b>' + esc(t('detail.match.emptyTitle')) + '</b>'
    + '<span>' + esc(t('detail.match.emptyDesc')) + '</span></div>';
}

function jdMatchScoreHTML(match, profileVersion) {
  const version = match && (match.resume_profile_version || profileVersion);
  if (match && match.eligibility === 'blocked') {
    return '<div class="jdmatch-line"><b>' + esc(t('detail.match.blockedTitle')) + '</b>'
      + '<span>' + esc(match.match_reason || t('detail.match.blockedDesc')) + '</span></div>'
      + '<span class="jdmsrc">' + esc(t('detail.match.source', { ver: String(version || '?'), disclaimer: t('rec.disclaimer') })) + '</span>';
  }
  const score = Number(match && match.match_score);
  if (!Number.isFinite(score)) return jdMatchEmptyHTML();
  const label = JD_RECOMMEND_LABELS[match.recommendation_type] || '';
  const disclaimer = (match && match.disclaimer) || t('rec.disclaimer');
  return '<div class="jdmscore-row">'
    + dossierMatchRingHTML(score)
    + '<div class="jdmscore-meta">'
    + '<div class="jdmscore"><b>' + Math.round(score) + '</b><span>' + esc(t('detail.match.scoreLbl')) + '</span>'
    + (label ? '<i>' + esc(label) + '</i>' : '') + '</div>'
    + (match.match_reason ? '<p class="jdmreason">' + esc(match.match_reason) + '</p>' : '')
    + '</div></div>'
    + '<span class="jdmsrc">' + esc(t('detail.match.source', { ver: String(version || '?'), disclaimer })) + '</span>';
}

function loadJobMatch(detail, seq) {
  const box = $('#jdMatch');
  if (!box) return;
  const resumeId = confirmedResumeId();
  if (!resumeId) { box.innerHTML = jdMatchGuideHTML(); return; }
  if (!window.LXR || typeof window.LXR.api !== 'function') { box.innerHTML = jdMatchEmptyHTML(); return; }
  box.innerHTML = '<div class="jdmatch-line dim"><i class="jdspinner"></i>' + esc(t('detail.match.loading')) + '</div>';
  const url = '/api/ai/match?jobId=' + encodeURIComponent(detail.id) + '&resumeId=' + encodeURIComponent(resumeId);
  const signal = jobCtx && jobCtx.abort ? jobCtx.abort.signal : undefined;
  window.LXR.api(url, signal ? { signal } : {}).then((response) => response.json()).then((data) => {
    if (!jobCtx || jobCtx.seq !== seq) return;
    const boxNow = $('#jdMatch'); if (!boxNow) return;
    boxNow.innerHTML = data && data.match ? jdMatchScoreHTML(data.match, data.resume_profile_version) : jdMatchEmptyHTML();
  }).catch((error) => {
    if (!jobCtx || jobCtx.seq !== seq || (error && error.name === 'AbortError')) return;
    const boxNow = $('#jdMatch');
    if (boxNow) boxNow.innerHTML = '<div class="jdmatch-line dim">' + esc(t('detail.match.loadFail')) + '</div>';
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
  if (!id) { toast(t('detail.err.noIdToast')); return; }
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
        c: co || t('bridge.unknownCompany'),
        i: co ? co.charAt(0).toUpperCase() : '?',
        title: String(detail.title || t('detail.targetRoleFallback')).trim(),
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
    window.__LRX_ACTIVE_JOB__ = {
      id: Number(detail.id || id) || null,
      company: String(detail.company || (card && card.c) || '').trim(),
      country: String(detail.country_code || (card && card.countryCode) || '').trim(),
      kind: String(detail.employment_kind || (card && card.kind) || '').trim(),
      title: String(detail.title || (card && card.title) || '').trim(),
    };
    if (typeof window.lrxTrack === 'function') {
      window.lrxTrack('job_view', {
        jobId: window.__LRX_ACTIVE_JOB__.id || undefined,
        companyName: window.__LRX_ACTIVE_JOB__.company || undefined,
        jobCountry: window.__LRX_ACTIVE_JOB__.country || undefined,
        employmentKind: window.__LRX_ACTIVE_JOB__.kind || undefined,
      });
    }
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
