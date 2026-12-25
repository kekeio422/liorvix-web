// Company Careers Hub view (#v-company / #company=<Name>, Stage U5-6).
import { state, PER, countryLabel } from './state.js';
import { $, esc, fmtN, go, companyMonogram, companyTone, sameOriginLogoUrl } from './ui.js';
import { jobHTML, wireRowLogos } from './jobs.js';
import { foldSameTitleCrossLocation } from './job-fold.js';
import { closeJob } from './detail.js';
import { t, fmtNum } from './i18n-mod.js';

const CO = {
  name: '',
  profile: null,
  sponsorship: [],
  usVisaProfile: null,
  stats: null,
  jobs: [],
  total: 0,
  hasMore: false,
  page: 1,
  q: '',
  country: '',
  kind: '',
  mode: '',
  sort: 'rec',
  loadingProfile: false,
  loadingJobs: false,
  error: '',
  jobsError: '',
  descExpanded: false,
  seq: 0,
  jobsSeq: 0,
  abortProfile: null,
  abortJobs: null,
  returnView: 'jobs',
};

let searchTimer = 0;

export function parseCompanyHash(rawHash) {
  const h = String(rawHash != null ? rawHash : location.hash || '').trim();
  const m = h.match(/^#company=(.+)$/i);
  if (!m || !m[1]) return '';
  try {
    return decodeURIComponent(m[1]).trim();
  } catch (e) {
    return m[1].trim();
  }
}

export function companyHashFor(name) {
  return '#company=' + encodeURIComponent(String(name || '').trim());
}

export function getActiveCompanyName() {
  return CO.name;
}

function safeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch (e) {
    return '';
  }
}

function sponsorCardHTML(rec) {
  if (!rec) return '';
  const cc = String(rec.country_code || '').toUpperCase();
  const prog = String(rec.program || '');
  let title = cc;
  let detail = '';
  let badge = t('company.visa.verified');
  if (prog === 'us_h1b') {
    title = t('company.visa.usTitle');
    const filings = fmtNum(rec.filings_3yr || 0);
    const init = rec.initial_approvals_3yr ? t('company.visa.usInitial', { n: fmtNum(rec.initial_approvals_3yr) }) : '';
    detail = t('company.visa.usFilings', { n: filings }) + init;
    if (rec.sponsorship_tier === 'limited') badge = t('company.visa.limited');
  } else if (prog === 'uk_skilled_worker') {
    title = t('company.visa.ukTitle');
    detail = rec.license_rating ? t('company.visa.ukRating', { rating: rec.license_rating }) : t('company.visa.ukLicensed');
  } else if (prog === 'nl_ind_sponsor') {
    title = t('company.visa.nlTitle');
    detail = t('company.visa.nlLicensed');
  } else if (prog === 'ca_lmia') {
    title = t('company.visa.caTitle');
    detail = t('company.visa.caFilings', { n: fmtNum(rec.filings_3yr || 0) });
  } else if (prog === 'ie_dete_permit') {
    title = t('company.visa.ieTitle');
    detail = t('company.visa.ieFilings', { n: fmtNum(rec.filings_3yr || 0) });
  } else if (prog === 'au_accredited_sponsor') {
    title = t('company.visa.auTitle');
    detail = t('company.visa.auLicensed');
  } else if (prog === 'nz_aewv_accredited') {
    title = t('company.visa.nzTitle');
    detail = rec.license_rating ? t('company.visa.nzRating', { rating: rec.license_rating }) : t('company.visa.nzLicensed');
  }
  const srcName = String(rec.source_name || '').trim();
  const yrs = Array.isArray(rec.fiscal_years) && rec.fiscal_years.length ? rec.fiscal_years.join(', ') : '';
  const meta = [srcName, yrs].filter(Boolean).join(' · ');
  return '<div class="co-vcard' + (rec.sponsorship_tier === 'limited' ? ' is-limited' : '') + '">'
    + '<div class="co-vcard-top"><span class="co-vcc">' + esc(cc) + '</span><b>' + esc(title) + '</b><span class="co-vtag">' + esc(badge) + '</span></div>'
    + '<div class="co-vcard-val">' + esc(detail) + '</div>'
    + (meta ? '<div class="co-vcard-src">' + esc(meta) + '</div>' : '')
    + '</div>';
}

function usVisaExtraCardsHTML(vp) {
  if (!vp || typeof vp !== 'object') return [];
  const out = [];
  if (vp.capExempt) {
    const basis = vp.capExempt.basis || 'acwia_exempt';
    const src = safeUrl(vp.capExempt.sourceUrl);
    out.push(
      '<div class="co-vcard is-cap">'
      + '<div class="co-vcard-top"><span class="co-vcc">US</span><b>' + esc(t('company.visa.capTitle')) + '</b><span class="co-vtag">' + esc(t('detail.us4.capExemptBadge')) + '</span></div>'
      + '<div class="co-vcard-val">' + esc(t('detail.us4.basis.' + (['higher_education', 'affiliated_nonprofit', 'research_org', 'ffrdc', 'acwia_exempt'].includes(basis) ? basis : 'acwia_exempt'))) + '</div>'
      + '<div class="co-vcard-src">' + (src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">' + esc(vp.capExempt.sourceName || 'US DOL ACWIA / IPEDS') + ' ↗</a>' : esc(vp.capExempt.sourceName || 'US DOL ACWIA / IPEDS')) + '</div>'
      + '</div>',
    );
  }
  if (vp.perm && vp.perm.certified3yr > 0) {
    const rate = typeof vp.perm.approvalRate === 'number' ? ' · ' + (vp.perm.approvalRate * 100).toFixed(1) + '%' : '';
    const yrs = Array.isArray(vp.perm.fiscalYears) && vp.perm.fiscalYears.length ? 'FY' + vp.perm.fiscalYears.join('–') : '';
    const src = safeUrl(vp.perm.sourceUrl);
    out.push(
      '<div class="co-vcard">'
      + '<div class="co-vcard-top"><span class="co-vcc">US</span><b>' + esc(t('company.visa.permTitle')) + '</b><span class="co-vtag">' + esc(t('company.visa.verified')) + '</span></div>'
      + '<div class="co-vcard-val">' + esc(t('detail.us4.permCount', { n: fmtNum(vp.perm.certified3yr) })) + esc(rate) + '</div>'
      + '<div class="co-vcard-src">' + (src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">US DOL PERM' + (yrs ? ' · ' + esc(yrs) : '') + ' ↗</a>' : 'US DOL PERM') + '</div>'
      + '</div>',
    );
  }
  if (vp.eVerify) {
    const src = safeUrl(vp.eVerify.sourceUrl);
    out.push(
      '<div class="co-vcard">'
      + '<div class="co-vcard-top"><span class="co-vcc">US</span><b>' + esc(t('company.visa.evTitle')) + '</b><span class="co-vtag">' + esc(t('detail.us4.evVerified')) + '</span></div>'
      + '<div class="co-vcard-val">' + esc(t('company.visa.evDetail')) + '</div>'
      + '<div class="co-vcard-src">' + (src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">' + esc(t('detail.us4.evSource')) + ' ↗</a>' : esc(t('detail.us4.evSource'))) + '</div>'
      + '</div>',
    );
  }
  return out;
}

function heroHTML() {
  if (CO.loadingProfile && !CO.profile) {
    return '<div class="co-hero co-skel">'
      + '<div class="co-hero-top"><span class="jskel-av jskel-pulse" style="width:64px;height:64px;border-radius:16px"></span>'
      + '<div style="flex:1;display:grid;gap:10px"><span class="jskel-line jskel-pulse" style="width:36%;height:22px"></span>'
      + '<span class="jskel-line jskel-pulse" style="width:62%;height:14px"></span></div></div></div>';
  }
  if (CO.error && !CO.profile) {
    return '<div class="co-hero co-err"><p>' + esc(CO.error) + '</p>'
      + '<button type="button" class="btn-ghost" data-co-retry>' + esc(t('company.retry')) + '</button></div>';
  }
  const p = CO.profile || { name: CO.name };
  const name = String(p.name || CO.name || '').trim();
  const stats = CO.stats || { active_jobs: CO.total || 0, intern_jobs: 0, newgrad_jobs: 0, remote_jobs: 0, countries: [] };
  const rawLogo = String(p.logo_url || '');
  const logo = sameOriginLogoUrl(rawLogo);
  const fb = String(p.logo_fallback_url || '') || (logo !== rawLogo ? rawLogo : '');
  const mono = companyMonogram(name);
  const tone = companyTone(name);
  const site = safeUrl(p.website);
  const tierBadge = p.quality_tier === 'S'
    ? '<span class="co-tier-s">' + esc(t('company.tierS')) + '</span>'
    : '';
  let listedBadge = '';
  if (p.listed_status === 'public') {
    const tk = [p.exchange, p.ticker].filter(Boolean).join(': ');
    listedBadge = '<span class="co-badge is-pub">' + esc(tk ? 'PUBLIC · ' + tk : t('detail.co.publicGeneric')) + '</span>';
  } else if (p.listed_status === 'private') {
    listedBadge = '<span class="co-badge">' + esc(t('detail.co.privateBadge')) + '</span>';
  }

  const facts = [];
  if (p.industry) facts.push({ k: t('detail.co.industry'), v: p.industry });
  if (p.size_band) facts.push({ k: t('detail.co.size'), v: t('jobs.card.employees', { size: p.size_band }) });
  else if (p.employees > 0) facts.push({ k: t('detail.co.size'), v: t('jobs.card.employees', { size: fmtN(p.employees) }) });
  if (p.hq_country) facts.push({ k: t('detail.co.hq'), v: p.hq_country });
  facts.push({ k: t('detail.co.openJobs'), v: fmtNum(stats.active_jobs || CO.total || 0) });

  const desc = String(p.description || '').trim();
  const longDesc = desc.length > 260;
  const shownDesc = (longDesc && !CO.descExpanded) ? desc.slice(0, 255).trim() + '…' : desc;

  const sources = Array.isArray(p.sources) ? p.sources.filter((s) => s && s.label) : [];
  const srcHTML = sources.length
    ? '<div class="co-src">' + esc(t('detail.co.verifiedBy')) + ' '
      + sources.map((s) => (safeUrl(s.url)
        ? '<a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + '</a>'
        : '<span>' + esc(s.label) + '</span>')).join(' · ')
      + '</div>'
    : '';

  const extraVisaCards = usVisaExtraCardsHTML(CO.usVisaProfile);
  const visaHTML = (CO.sponsorship.length || extraVisaCards.length)
    ? '<div class="co-visa">'
      + '<div class="co-visa-h"><span>' + esc(t('company.visa.title')) + '</span>'
      + '<span class="co-visa-sub">' + esc(t('company.visa.sub')) + '</span></div>'
      + '<div class="co-vgrid">' + CO.sponsorship.map(sponsorCardHTML).join('') + extraVisaCards.join('') + '</div>'
      + '</div>'
    : '';

  return '<section class="co-hero">'
    + '<div class="co-hero-top">'
    + '<div class="tile co-logo' + (logo ? ' has-img' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (logo ? '<img class="timg" src="' + esc(logo) + '" alt="" decoding="async" referrerpolicy="no-referrer"'
      + (fb && fb !== logo ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</div>'
    + '<div class="co-ident">'
    + '<div class="co-name-row"><h1>' + esc(name) + '</h1>' + tierBadge + listedBadge + '</div>'
    + '<div class="co-pills-stat">'
    + '<span>' + esc(t('company.statOpen', { n: fmtNum(stats.active_jobs || CO.total || 0) })) + '</span>'
    + (stats.intern_jobs > 0 ? '<span>' + esc(t('company.statIntern', { n: fmtNum(stats.intern_jobs) })) + '</span>' : '')
    + (stats.newgrad_jobs > 0 ? '<span>' + esc(t('company.statNewgrad', { n: fmtNum(stats.newgrad_jobs) })) + '</span>' : '')
    + (stats.remote_jobs > 0 ? '<span>' + esc(t('company.statRemote', { n: fmtNum(stats.remote_jobs) })) + '</span>' : '')
    + '</div>'
    + '</div>'
    + (site ? '<a class="co-site-btn" href="' + esc(site) + '" target="_blank" rel="noopener noreferrer">'
      + esc(t('detail.co.visitSite')) + '</a>' : '')
    + '</div>'
    + '<div class="co-facts">'
    + facts.map((f) => '<div class="co-fact"><span>' + esc(f.k) + '</span><b>' + esc(f.v) + '</b></div>').join('')
    + '</div>'
    + (desc ? '<div class="co-desc"><p>' + esc(shownDesc) + '</p>'
      + (longDesc ? '<button type="button" class="jdco-more" data-co-desc-toggle>'
        + esc(CO.descExpanded ? t('detail.co.collapseOverview') : t('detail.co.expandOverview')) + '</button>' : '')
      + '</div>' : '')
    + srcHTML
    + visaHTML
    + '</section>';
}

function filterBarHTML() {
  const countries = (CO.stats && Array.isArray(CO.stats.countries)) ? CO.stats.countries.slice(0, 8) : [];
  const countryPills = countries.length > 1
    ? '<div class="co-countries" role="group" aria-label="' + esc(t('dim.country.title')) + '">'
      + '<button type="button" class="co-cpill' + (!CO.country ? ' on' : '') + '" data-co-country="">'
      + esc(t('company.allLocations')) + '</button>'
      + countries.map((c) => '<button type="button" class="co-cpill' + (CO.country === c.code ? ' on' : '') + '" data-co-country="' + esc(c.code) + '">'
        + esc(countryLabel(c.code) || c.code) + ' <i>' + fmtNum(c.count) + '</i></button>').join('')
      + '</div>'
    : '';

  const activeFilters = Boolean(CO.q || CO.country || CO.kind || CO.mode);
  return '<div class="co-bar">'
    + '<div class="co-bar-row">'
    + '<div class="co-search-box">'
    + '<input type="search" id="coSearch" class="co-search" value="' + esc(CO.q) + '" placeholder="' + esc(t('company.searchPlaceholder', { company: CO.name })) + '" aria-label="' + esc(t('company.searchPlaceholder', { company: CO.name })) + '">'
    + '</div>'
    + '<div class="co-quick">'
    + '<button type="button" class="qf-pill' + (CO.kind === '实习' ? ' on' : '') + '" data-co-kind="实习">' + esc(t('label.kind.intern')) + '</button>'
    + '<button type="button" class="qf-pill' + (CO.kind === '校招' ? ' on' : '') + '" data-co-kind="校招">' + esc(t('label.kind.newgrad')) + '</button>'
    + '<button type="button" class="qf-pill' + (CO.mode === 'remote' ? ' on' : '') + '" data-co-mode="remote">' + esc(t('label.modeShort.remote')) + '</button>'
    + '<select id="coSort" class="co-sort" aria-label="' + esc(t('company.sortAria')) + '">'
    + '<option value="rec"' + (CO.sort === 'rec' ? ' selected' : '') + '>' + esc(t('sort.rec')) + '</option>'
    + '<option value="new"' + (CO.sort === 'new' ? ' selected' : '') + '>' + esc(t('sort.new')) + '</option>'
    + '<option value="pay"' + (CO.sort === 'pay' ? ' selected' : '') + '>' + esc(t('sort.pay')) + '</option>'
    + '</select>'
    + (activeFilters ? '<button type="button" class="co-clear" data-co-clear>' + esc(t('filter.clearBtn')) + '</button>' : '')
    + '</div>'
    + '</div>'
    + countryPills
    + '</div>';
}

function jobsListHTML() {
  if (CO.loadingJobs) {
    return '<div class="co-rows-state">' + esc(t('jobs.loadingSkeleton')) + '</div>';
  }
  if (CO.jobsError) {
    return '<div class="co-rows-state is-err"><p>' + esc(CO.jobsError) + '</p>'
      + '<button type="button" class="btn-ghost" data-co-retry-jobs>' + esc(t('company.retry')) + '</button></div>';
  }
  const folded = foldSameTitleCrossLocation(CO.jobs);
  if (!folded.length) {
    return '<div class="co-rows-state">' + esc(t('company.emptyJobs')) + '</div>';
  }
  const totalPages = Math.max(1, Math.ceil((CO.total || folded.length) / PER));
  const pagerHTML = (totalPages > 1 || CO.hasMore)
    ? '<div class="co-pager">'
      + '<button type="button" class="pg" data-co-page="' + (CO.page - 1) + '"' + (CO.page <= 1 ? ' disabled' : '') + '>' + esc(t('queue.pagerPrev')) + '</button>'
      + '<span class="co-pginfo">' + esc(t('company.pageInfo', { page: CO.page, total: fmtNum(CO.total || folded.length) })) + '</span>'
      + '<button type="button" class="pg" data-co-page="' + (CO.page + 1) + '"' + (!CO.hasMore && CO.page >= totalPages ? ' disabled' : '') + '>' + esc(t('queue.pagerNext')) + '</button>'
      + '</div>'
    : '';
  return '<div class="co-list-head">'
    + '<h2>' + esc(t('company.openRolesTitle')) + '</h2>'
    + '<span class="co-list-cnt">' + esc(t('company.showingRoles', { shown: fmtNum(folded.length), total: fmtNum(CO.total || folded.length) })) + '</span>'
    + '</div>'
    + '<div class="rows co-rows" id="coRows">' + folded.map((j) => jobHTML(j)).join('') + '</div>'
    + pagerHTML;
}

export function renderCompanyPage() {
  const root = $('#v-company');
  if (!root || !CO.name) return;
  const active = document.activeElement;
  const keepFocus = active && active.id === 'coSearch';
  const selStart = keepFocus ? active.selectionStart : null;
  const selEnd = keepFocus ? active.selectionEnd : null;
  root.innerHTML = '<div class="co-wrap">'
    + '<div class="co-top">'
    + '<button type="button" class="co-back" data-co-back>‹ ' + esc(t('company.backToJobs')) + '</button>'
    + '<span class="co-crumb">' + esc(CO.name) + '</span>'
    + '</div>'
    + '<div id="coHeroHost">' + heroHTML() + '</div>'
    + '<div id="coBarHost">' + filterBarHTML() + '</div>'
    + '<div id="coJobsHost">' + jobsListHTML() + '</div>'
    + '</div>';
  wireRowLogos(root);
  if (keepFocus) {
    const inp = $('#coSearch', root);
    if (inp) {
      inp.focus();
      try { if (selStart != null) inp.setSelectionRange(selStart, selEnd != null ? selEnd : selStart); } catch (e) {}
    }
  }
}

function renderJobsSection() {
  const host = $('#coJobsHost');
  if (!host) { renderCompanyPage(); return; }
  host.innerHTML = jobsListHTML();
  wireRowLogos(host);
}

function loadCompanyJobs(jobsOnly) {
  if (!CO.name || !window.LXR || typeof window.LXR.companyJobs !== 'function') return;
  if (CO.abortJobs) { try { CO.abortJobs.abort(); } catch (e) {} }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  CO.abortJobs = ctrl;
  const seq = ++CO.jobsSeq;
  CO.loadingJobs = true;
  CO.jobsError = '';
  if (jobsOnly) renderJobsSection(); else renderCompanyPage();

  window.LXR.companyJobs(CO.name, {
    page: CO.page,
    limit: PER,
    search: CO.q,
    country: CO.country,
    kind: CO.kind,
    mode: CO.mode,
    sort: CO.sort === 'new' ? 'posted' : (CO.sort === 'pay' ? 'salary' : ''),
    signal: ctrl ? ctrl.signal : undefined,
  }).then((res) => {
    if (seq !== CO.jobsSeq) return;
    CO.loadingJobs = false;
    CO.jobs = Array.isArray(res && res.jobs) ? res.jobs : [];
    CO.total = Number(res && res.total) || CO.jobs.length;
    CO.hasMore = Boolean(res && res.hasMore);
    CO.jobs.forEach((j) => {
      if (j && j.c && j.title) state.matchCards[j.c + '|' + j.title] = j;
    });
    if (jobsOnly) renderJobsSection(); else renderCompanyPage();
  }).catch((err) => {
    if (err && err.name === 'AbortError') return;
    if (seq !== CO.jobsSeq) return;
    CO.loadingJobs = false;
    CO.jobsError = (err && err.message) || t('company.loadError');
    if (jobsOnly) renderJobsSection(); else renderCompanyPage();
  });
}

function loadCompanyProfile() {
  if (!CO.name || !window.LXR || typeof window.LXR.companyHub !== 'function') return;
  if (CO.abortProfile) { try { CO.abortProfile.abort(); } catch (e) {} }
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  CO.abortProfile = ctrl;
  const seq = ++CO.seq;
  CO.loadingProfile = true;
  CO.error = '';
  renderCompanyPage();

  window.LXR.companyHub(CO.name, { signal: ctrl ? ctrl.signal : undefined }).then((data) => {
    if (seq !== CO.seq) return;
    CO.loadingProfile = false;
    CO.profile = (data && data.company) || { name: CO.name };
    CO.sponsorship = Array.isArray(data && data.sponsorship) ? data.sponsorship : [];
    CO.usVisaProfile = (data && data.us_visa_profile) || null;
    CO.stats = (data && data.stats) || null;
    if (CO.profile && CO.profile.name && CO.profile.name !== CO.name) {
      CO.name = CO.profile.name;
    }
    renderCompanyPage();
  }).catch((err) => {
    if (err && err.name === 'AbortError') return;
    if (seq !== CO.seq) return;
    CO.loadingProfile = false;
    CO.error = (err && err.message) || t('company.loadError');
    renderCompanyPage();
  });
}

export function openCompanyPage(companyName, opts) {
  const clean = String(companyName || '').trim();
  if (!clean) return;
  const same = CO.name.toLowerCase() === clean.toLowerCase();
  if (!same) {
    CO.name = clean;
    CO.profile = null;
    CO.sponsorship = [];
    CO.usVisaProfile = null;
    CO.stats = null;
    CO.jobs = [];
    CO.total = 0;
    CO.hasMore = false;
    CO.page = 1;
    CO.q = '';
    CO.country = '';
    CO.kind = '';
    CO.mode = '';
    CO.sort = 'rec';
    CO.descExpanded = false;
    CO.error = '';
    CO.jobsError = '';
  }
  if (state.view && state.view !== 'company') CO.returnView = state.view;
  closeJob(true);
  if (!(opts && opts.skipGo)) go('company');
  try { history.replaceState(null, '', companyHashFor(CO.name)); } catch (e) {}
  window.scrollTo(0, 0);
  loadCompanyProfile();
  loadCompanyJobs();
}

export function handleCompanyPageClick(e) {
  if (state.view !== 'company') return false;
  if (e.target.closest('[data-co-back]')) {
    go(CO.returnView && CO.returnView !== 'company' ? CO.returnView : 'jobs');
    return true;
  }
  if (e.target.closest('[data-co-retry]')) { loadCompanyProfile(); return true; }
  if (e.target.closest('[data-co-retry-jobs]')) { loadCompanyJobs(); return true; }
  if (e.target.closest('[data-co-desc-toggle]')) {
    CO.descExpanded = !CO.descExpanded;
    renderCompanyPage();
    return true;
  }
  const cBtn = e.target.closest('[data-co-country]');
  if (cBtn) {
    CO.country = cBtn.getAttribute('data-co-country') || '';
    CO.page = 1;
    loadCompanyJobs();
    return true;
  }
  const kBtn = e.target.closest('[data-co-kind]');
  if (kBtn) {
    const val = kBtn.getAttribute('data-co-kind') || '';
    CO.kind = CO.kind === val ? '' : val;
    CO.page = 1;
    loadCompanyJobs();
    return true;
  }
  const mBtn = e.target.closest('[data-co-mode]');
  if (mBtn) {
    const val = mBtn.getAttribute('data-co-mode') || '';
    CO.mode = CO.mode === val ? '' : val;
    CO.page = 1;
    loadCompanyJobs();
    return true;
  }
  if (e.target.closest('[data-co-clear]')) {
    CO.q = ''; CO.country = ''; CO.kind = ''; CO.mode = ''; CO.page = 1;
    loadCompanyJobs();
    return true;
  }
  const pBtn = e.target.closest('[data-co-page]');
  if (pBtn && !pBtn.disabled) {
    const p = Math.max(1, parseInt(pBtn.getAttribute('data-co-page'), 10) || 1);
    CO.page = p;
    loadCompanyJobs();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  }
  return false;
}

export function handleCompanyPageInput(e) {
  if (state.view !== 'company') return false;
  if (e.target && e.target.id === 'coSearch') {
    CO.q = String(e.target.value || '').trim();
    CO.page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { loadCompanyJobs(true); }, 280);
    return true;
  }
  if (e.target && e.target.id === 'coSort') {
    CO.sort = String(e.target.value || 'rec');
    CO.page = 1;
    loadCompanyJobs(true);
    return true;
  }
  return false;
}
