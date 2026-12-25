// Filter modal drawer (#fdrawer) preserving the full online 6-dimension server-side filter logic:
// location (multi-select countries), function, experience slider,
// work model, salary slider, and sponsorship.
import {
  state, hooks, DIM_BY_ST, PER, LABEL, PAY_MAX, PAY_STEP, EXP_BAND_ORDER,
  loadVocab, vocabList, countryLabel, visibleTotal,
  payRangeText, expRangeFromBands, bandsFromExpRange, expRangeText,
} from './state.js';
import { $, esc } from './ui.js';
import {
  applyServerFilters, clearFilters, syncVisaUI, renderFilterBar, activeFilters, jobFiltered,
} from './filters.js';
import { fnFromRoles } from './me.js';
import { t, fmtNum } from './i18n-mod.js';
import { countryFlagHTML } from './flags.js';
import {
  trackSectionHTML,
  cohortSectionHTML,
  skillsSectionHTML,
  perksSectionHTML,
  languagesSectionHTML,
  normalizeSkillToken,
  skillListHas,
  toggleSkillInList,
} from './filter-sections-u7.js';

const PRIORITY_COUNTRIES = ['US', 'GB', 'CA', 'DE', 'SG', 'AU', 'JP', 'HK', 'NL', 'TW', 'FR', 'KR'];
const DEFAULT_COUNTRY_LIMIT = 12;
const KIND_ORDER = ['实习', '校招', '社招', '合同', '兼职'];
const POSTED_ORDER = ['', '24h', '3d', '7d', '30d'];
const FUNC_ORDER = [
  'engineering', 'data', 'product_design', 'finance', 'marketing', 'sales',
  'operations', 'legal', 'hr', 'healthcare', 'education', 'admin',
];
const MODE_ORDER = ['hybrid', 'remote', 'onsite'];

const KIND_ICONS = {
  '实习': '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  '校招': '<path d="M12 2 15 8.5 22 9.3 17 14l1.3 7L12 17.6 5.7 21 7 14 2 9.3 9 8.5 12 2z"/>',
  '社招': '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  '合同': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/>',
  '兼职': '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
};

const CHECK_SVG = '<svg class="fopt-chk" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg>';
const SEARCH_SVG = '<svg class="fsec-search-ic" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="5.8"/><path d="m16.5 16.5-3.4-3.4"/></svg>';

const FUNC_ICONS = {
  engineering: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  data: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  product_design: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  finance: '<line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  marketing: '<path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  sales: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
  operations: '<path d="m16.5 9.4-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  legal: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="m3 13 2-6 2 6a2 2 0 0 1-4 0Z"/><path d="m17 13 2-6 2 6a2 2 0 0 1-4 0Z"/>',
  hr: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  healthcare: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  education: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  admin: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6M9 16h4"/>',
  trades: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
};

const MODE_ICONS = {
  hybrid: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4"/><path d="M9 9.5h6"/>',
  remote: '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/><path d="M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18"/>',
  onsite: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 11h1M14 11h1M9 15h1M14 15h1"/>',
};

const SPONSOR_ICONS = {
  '': '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/>',
  explicit: '<path d="M12 3 4.5 6.5v5.2c0 4.6 3.2 8.7 7.5 9.8 4.3-1.1 7.5-5.2 7.5-9.8V6.5L12 3Z"/><path d="m9 12.2 2 2 4.2-4.4"/>',
  supported: '<path d="M12 3 4.5 6.5v5.2c0 4.6 3.2 8.7 7.5 9.8 4.3-1.1 7.5-5.2 7.5-9.8V6.5L12 3Z"/><circle cx="12" cy="12" r="2.2"/>',
};

function iconSVG(paths, cls) {
  return '<span class="' + cls + '" aria-hidden="true">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">'
    + paths
    + '</svg></span>';
}
function sponsorOptions() {
  return [
    { v: '', label: t('filter.sec.sponsorAny'), title: '' },
    { v: 'explicit', label: t('filter.sec.sponsorExplicit'), title: t('filter.sec.sponsorExplicitTitle') },
    { v: 'supported', label: t('filter.sec.sponsorSupported'), title: t('filter.sec.sponsorSupportedTitle') },
  ];
}

let drawerOpen = false;
let query = { country: '', skill: '' };
let bound = false;
let drawerFetchTimer = 0;
let drawerFetchPending = false;
let activeDrag = null;

function scheduleDrawerServerFilter() {
  drawerFetchPending = true;
  if (drawerFetchTimer) clearTimeout(drawerFetchTimer);
  drawerFetchTimer = setTimeout(() => {
    drawerFetchTimer = 0;
    drawerFetchPending = false;
    applyServerFilters();
  }, 140);
}

function flushDrawerServerFilter() {
  if (drawerFetchTimer) {
    clearTimeout(drawerFetchTimer);
    drawerFetchTimer = 0;
  }
  if (drawerFetchPending) {
    drawerFetchPending = false;
    applyServerFilters();
  }
}

function syncRangeVisual(kind, max, step, lo, hi) {
  const body = $('#fBody');
  if (!body) return;
  const track = body.querySelector('[data-frtrack="' + kind + '"]');
  if (!track) return;
  const loEl = track.querySelector('[data-part="lo"]');
  const hiEl = track.querySelector('[data-part="hi"]');
  const fill = track.querySelector('.frfill');
  const hv = hi ? hi : max;
  if (loEl) {
    loEl.value = String(lo);
    loEl.style.zIndex = lo >= max - step ? '2' : '';
  }
  if (hiEl) hiEl.value = String(hv);
  if (fill) {
    fill.style.left = (lo / max * 100) + '%';
    fill.style.right = (100 - hv / max * 100) + '%';
  }
  const out = document.getElementById(kind === 'pay' ? 'payOut' : 'expOut');
  if (out) out.textContent = kind === 'pay' ? payRangeText() : expRangeText();
}

function syncDrawerSelectionInPlace() {
  const body = $('#fBody');
  if (!body || !drawerOpen) return false;
  const S = state.S;
  if (vocabList('country').length && !body.querySelector('[data-fdim="country"]')) return false;
  if (Boolean(body.querySelector('[data-fdclr="location"]')) !== Boolean(S.country.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="kind"]')) !== Boolean(S.kind.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="dir"]')) !== Boolean(S.dir.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="func"]')) !== Boolean(S.func.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="cohort"]')) !== Boolean(S.cohort.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="skills"]')) !== Boolean(S.skills.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="perks"]')) !== Boolean(S.perks.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="langs"]')) !== Boolean(S.langs.length)) return false;
  const btns = body.querySelectorAll('[data-fdim]');
  if (!btns.length) return false;
  for (let i = 0; i < btns.length; i++) {
    const btn = btns[i];
    const dim = btn.dataset.fdim;
    const val = btn.dataset.fv;
    let on = false;
    if (dim === 'country') on = S.country.indexOf(val) > -1;
    else if (dim === 'skills') on = skillListHas(S.skills, val);
    else if (dim === 'sponsor') on = (S.sponsor || '') === val;
    else if (dim === 'posted') on = (S.posted || '') === val;
    else if (DIM_BY_ST[dim]) {
      on = DIM_BY_ST[dim].multi ? S[dim].indexOf(val) > -1 : S[dim] === val;
    }
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const exp = expRangeFromBands(S.band);
  syncRangeVisual('exp', EXP_BAND_ORDER.length, 1, exp.lo, exp.hi);
  syncRangeVisual('pay', PAY_MAX, PAY_STEP, S.payMin, S.payMax);
  return true;
}

function resumeFunctions() {
  const roles = (state.meState && state.meState.roles) || [];
  if (!roles.length) return [];
  try { return fnFromRoles(roles); } catch (e) { return []; }
}

function optBtn(dim, value, label, on, extraClass, title, leadHTML, withCheck) {
  return '<button type="button" class="fopt' + (on ? ' on' : '') + (extraClass ? ' ' + extraClass : '') + '"'
    + ' data-fdim="' + dim + '" data-fv="' + esc(String(value)) + '" aria-pressed="' + (on ? 'true' : 'false') + '"'
    + (title ? ' title="' + esc(title) + '"' : '') + '>'
    + (leadHTML || '')
    + '<span class="fopt-lbl">' + esc(label) + '</span>'
    + (withCheck ? CHECK_SVG : '')
    + '</button>';
}

function secHTML(title, en, inner, hint, wide, headAction) {
  return '<section class="fsec' + (wide ? ' fsec-wide' : '') + '">'
    + '<div class="fsec-h"><div class="fsec-ht"><h4>' + title + '</h4><span>' + en + '</span></div>'
    + (headAction || '')
    + '</div>'
    + inner
    + (hint ? '<p class="fsec-hint">' + hint + '</p>' : '')
    + '</section>';
}

function rangeHTML(kind, max, step, lo, hi, loLabel, hiLabel) {
  const hv = hi ? hi : max;
  const loZ = lo >= max - step ? ' style="z-index:2"' : '';
  return '<div class="frtrack" data-frtrack="' + kind + '">'
    + '<div class="frfill" style="left:' + (lo / max * 100) + '%;right:' + (100 - hv / max * 100) + '%"></div>'
    + '<input class="frin" type="range" data-rng="' + kind + '" data-part="lo" min="0" max="' + max + '" step="' + step + '" value="' + lo + '" aria-label="' + loLabel + '"' + loZ + '>'
    + '<input class="frin" type="range" data-rng="' + kind + '" data-part="hi" min="0" max="' + max + '" step="' + step + '" value="' + hv + '" aria-label="' + hiLabel + '">'
    + '</div>';
}

function locationSectionHTML() {
  const S = state.S, rawList = vocabList('country');
  const seenCode = Object.create(null);
  const list = [];
  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i];
    const code = row && row.v ? String(row.v).trim().toUpperCase() : '';
    if (!code) continue;
    if (seenCode[code]) {
      seenCode[code].jobs = (seenCode[code].jobs || 0) + (row.jobs || 0);
    } else {
      const copy = Object.assign({}, row, { v: code, jobs: row.jobs || 0 });
      seenCode[code] = copy;
      list.push(copy);
    }
  }
  if (!list.length) {
    return secHTML(esc(t('filter.sec.location')), 'LOCATION',
      '<div class="fsec-empty">' + esc(state.vocabLoading ? t('filter.sec.locationLoading') : t('filter.sec.locationEmpty')) + '</div>',
      '', true);
  }
  const q = query.country.trim().toLowerCase();
  const sorted = list.slice().sort((a, b) => {
    const ai = PRIORITY_COUNTRIES.indexOf(a.v);
    const bi = PRIORITY_COUNTRIES.indexOf(b.v);
    if (ai > -1 || bi > -1) {
      if (ai > -1 && bi > -1) return ai - bi;
      return ai > -1 ? -1 : 1;
    }
    return (b.jobs || 0) - (a.jobs || 0);
  });
  const filtered = sorted.filter((row) => {
    if (!q) return true;
    return String(row.name || '').toLowerCase().indexOf(q) > -1
      || String(row.v).toLowerCase().indexOf(q) > -1
      || countryLabel(row.v).toLowerCase().indexOf(q) > -1;
  });
  let top = filtered.slice(0, q ? 40 : DEFAULT_COUNTRY_LIMIT);
  if (S.country.length) {
    const pinned = [];
    for (let i = 0; i < S.country.length; i++) {
      const code = S.country[i];
      if (!top.some((r) => r.v === code)) {
        const picked = sorted.find((r) => r.v === code);
        if (picked) pinned.push(picked);
      }
    }
    if (pinned.length) {
      top = pinned.concat(top);
      if (!q && top.length > DEFAULT_COUNTRY_LIMIT && S.country.length <= DEFAULT_COUNTRY_LIMIT) {
        top = top.slice(0, DEFAULT_COUNTRY_LIMIT);
      }
    }
  }
  const headAction = S.country.length
    ? '<button type="button" class="fsec-clr" data-fdclr="location">' + esc(t('filter.sec.clearLocation')) + '</button>'
    : '';
  const inner = '<div class="fsec-tools">'
    + '<div class="fsec-searchwrap">'
    + SEARCH_SVG
    + '<input class="fsec-search" data-fdq="country" value="' + esc(query.country) + '" placeholder="' + esc(t('filter.sec.countryPh')) + '" aria-label="' + esc(t('filter.sec.countryAria')) + '">'
    + (query.country ? '<button type="button" class="fsec-search-clr" data-fdqclr="country" aria-label="' + esc(t('ui.clear')) + '">×</button>' : '')
    + '</div>'
    + '</div>'
    + '<div class="fgrid fgrid-country">'
    + top.map((row) => {
      const lbl = countryLabel(row.v);
      return optBtn('country', row.v, lbl, S.country.indexOf(row.v) > -1, 'fopt-country', lbl, countryFlagHTML(row.v), true);
    }).join('')
    + '</div>';
  return secHTML(esc(t('filter.sec.location')), 'LOCATION', inner, esc(t('filter.sec.locationHint')), true, headAction);
}

function kindSectionHTML() {
  const S = state.S;
  const headAction = S.kind.length
    ? '<button type="button" class="fsec-clr" data-fdclr="kind">' + esc(t('ui.clear')) + '</button>'
    : '';
  const grid = '<div class="fgrid fgrid-kind">' + KIND_ORDER.map((val) => {
    const lbl = LABEL.kind[val] || val;
    const ico = iconSVG(KIND_ICONS[val] || KIND_ICONS['社招'], 'fopt-ico');
    return optBtn('kind', val, lbl, S.kind.indexOf(val) > -1, 'fopt-func', lbl, ico, true);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.kind')), 'JOB TYPE', grid, esc(t('filter.sec.kindHint')), true, headAction);
}

function postedSectionHTML() {
  const cur = state.S.posted || '';
  const grid = '<div class="fgrid fgrid-posted">' + POSTED_ORDER.map((val) => {
    const lbl = val ? (LABEL.posted[val] || val) : t('filter.sec.postedAny');
    return optBtn('posted', val, lbl, cur === val, 'fopt-posted', lbl, '', false);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.posted')), 'DATE POSTED', grid, esc(t('filter.sec.postedHint')), true);
}

function functionSectionHTML() {
  const S = state.S, matched = resumeFunctions();
  const order = FUNC_ORDER.slice().sort((a, b) => {
    const am = matched.indexOf(a) > -1 ? 0 : 1, bm = matched.indexOf(b) > -1 ? 0 : 1;
    return am - bm || FUNC_ORDER.indexOf(a) - FUNC_ORDER.indexOf(b);
  });
  const headAction = S.func.length
    ? '<button type="button" class="fsec-clr" data-fdclr="func">' + esc(t('ui.clear')) + '</button>'
    : '';
  const grid = '<div class="fgrid fgrid-func">' + order.map((key) => {
    const lbl = LABEL.func[key] || key;
    const ico = iconSVG(FUNC_ICONS[key] || FUNC_ICONS.engineering, 'fopt-ico');
    return optBtn('func', key, lbl, S.func.indexOf(key) > -1, 'fopt-func', lbl, ico, true);
  }).join('') + '</div>';
  const hint = matched.length ? t('filter.sec.funcHintMatched') : t('filter.sec.funcHint');
  return secHTML(esc(t('filter.sec.func')), 'FUNCTION', grid, esc(hint), true, headAction);
}

function bandSectionHTML() {
  const { lo, hi } = expRangeFromBands(state.S.band);
  return '<section class="fsec">'
    + '<div class="frhead"><h4>' + esc(t('filter.sec.exp')) + '</h4><span>EXPERIENCE</span><b id="expOut">' + esc(expRangeText()) + '</b></div>'
    + rangeHTML('exp', EXP_BAND_ORDER.length, 1, lo, hi, esc(t('filter.sec.expMinAria')), esc(t('filter.sec.expMaxAria')))
    + '<div class="frscale"><span>' + esc(t('filter.sec.expScale0')) + '</span><span>' + esc(t('filter.sec.expScale1')) + '</span><span>' + esc(t('filter.sec.expScale2')) + '</span><span>' + esc(t('filter.sec.expScale4')) + '</span><span>' + esc(t('filter.sec.expScale7')) + '</span><span>' + esc(t('filter.sec.expScaleAny')) + '</span></div>'
    + '<p class="fsec-hint">' + esc(t('filter.sec.expHint')) + '</p>'
    + '</section>';
}

function modeSectionHTML() {
  const S = state.S;
  const grid = '<div class="fgrid fgrid-seg">' + MODE_ORDER.map((key) => {
    const lbl = LABEL.mode[key] || key;
    const ico = iconSVG(MODE_ICONS[key] || MODE_ICONS.remote, 'fopt-seg-ico');
    return optBtn('mode', key, lbl, S.mode.indexOf(key) > -1, 'fopt-seg', lbl, ico, false);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.mode')), 'WORK MODEL', grid, esc(t('filter.sec.modeHint')), false);
}

function paySectionHTML() {
  const S = state.S;
  return '<section class="fsec">'
    + '<div class="frhead"><h4>' + esc(t('filter.sec.pay')) + '</h4><span>SALARY</span><b id="payOut">' + esc(payRangeText()) + '</b></div>'
    + rangeHTML('pay', PAY_MAX, PAY_STEP, S.payMin, S.payMax, esc(t('filter.sec.payMinAria')), esc(t('filter.sec.payMaxAria')))
    + '<div class="frscale"><span>$0</span><span>$200K</span><span>' + esc(t('filter.sec.payScaleMax')) + '</span></div>'
    + '<p class="fsec-hint">' + esc(t('filter.sec.payHint')) + '</p>'
    + '</section>';
}

function sponsorSectionHTML() {
  const S = state.S, cur = S.sponsor || '';
  const grid = '<div class="fgrid fgrid-seg">' + sponsorOptions().map((o) => {
    const ico = iconSVG(SPONSOR_ICONS[o.v] || SPONSOR_ICONS[''], 'fopt-seg-ico');
    return optBtn('sponsor', o.v, o.label, cur === o.v, 'fopt-seg', o.title || o.label, ico, false);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.sponsor')), 'SPONSORSHIP', grid, esc(t('filter.sec.sponsorHint')), false);
}

function syncCounts() {
  const list = activeFilters();
  const cnt = $('#fCnt');
  if (cnt) {
    cnt.textContent = String(list.length);
    cnt.hidden = !list.length;
  }
  const fCount = $('#fCount');
  if (fCount) {
    const n = visibleTotal(jobFiltered().length);
    fCount.textContent = fmtNum(Number(n || 0));
  }
}

export function rebuildFilterDrawer() {
  if (drawerOpen) renderDrawerBody();
  syncCounts();
}

function renderDrawerBody() {
  const body = $('#fBody');
  if (!body || !drawerOpen) return;
  const scrollTop = body.scrollTop;
  const S = state.S;
  body.innerHTML = locationSectionHTML()
    + kindSectionHTML()
    + trackSectionHTML(S, optBtn, secHTML, iconSVG)
    + functionSectionHTML()
    + postedSectionHTML()
    + cohortSectionHTML(S, optBtn, secHTML)
    + bandSectionHTML()
    + paySectionHTML()
    + modeSectionHTML()
    + sponsorSectionHTML()
    + skillsSectionHTML(S, query.skill, optBtn, secHTML, SEARCH_SVG)
    + perksSectionHTML(S, optBtn, secHTML)
    + languagesSectionHTML(S, optBtn, secHTML);
  body.scrollTop = scrollTop;
}

export function renderFDock() {
  syncCounts();
  if (!drawerOpen || activeDrag) return;
  if (!syncDrawerSelectionInPlace()) renderDrawerBody();
}

export function openFilters() {
  const el = $('#fdrawer');
  if (!el) return;
  drawerOpen = true;
  loadVocab();
  el.classList.add('on');
  el.setAttribute('aria-hidden', 'false');
  const btn = $('#fEdit');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  renderDrawerBody();
  syncCounts();
}

export function closeFilters() {
  const el = $('#fdrawer');
  if (!el) return;
  drawerOpen = false;
  el.classList.remove('on');
  el.setAttribute('aria-hidden', 'true');
  const btn = $('#fEdit');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  flushDrawerServerFilter();
}

function resetPageState() {
  const S = state.S;
  S.auto = false;
  if (hooks.markPrefillTouched) hooks.markPrefillTouched();
  S.page = 1;
  S.shown = PER;
  S.foldOpen = {};
}

function applyNow(localOnly, rebuildBody) {
  if (localOnly) hooks.renderJobs();
  else scheduleDrawerServerFilter();
  renderFilterBar();
  syncCounts();
  if (drawerOpen) {
    if (rebuildBody || !syncDrawerSelectionInPlace()) renderDrawerBody();
  }
}

function applyRangeValues(track, kind, part, rawLo, rawHi) {
  const loEl = track.querySelector('[data-part="lo"]');
  const hiEl = track.querySelector('[data-part="hi"]');
  if (!loEl || !hiEl) return;

  const max = Number(loEl.max);
  const step = Number(loEl.step) || 1;
  let lo = Math.round(Number(rawLo) / step) * step;
  let hi = Math.round(Number(rawHi) / step) * step;
  if (lo < 0) lo = 0;
  if (hi > max) hi = max;

  if (hi - lo < step) {
    if (part === 'lo') {
      if (lo > max - step) {
        lo = max - step;
        hi = max;
      } else {
        hi = Math.min(max, lo + step);
      }
    } else {
      if (hi < step) {
        hi = step;
        lo = 0;
      } else {
        lo = Math.max(0, hi - step);
      }
    }
  }

  loEl.value = String(lo);
  hiEl.value = String(hi);

  const S = state.S;
  if (kind === 'pay') {
    S.payMin = lo;
    S.payMax = hi >= max ? 0 : hi;
    syncRangeVisual('pay', max, step, S.payMin, S.payMax);
    resetPageState();
    renderFilterBar();
    syncCounts();
    scheduleDrawerServerFilter();
  } else if (kind === 'exp') {
    S.band = bandsFromExpRange(lo, hi);
    syncRangeVisual('exp', max, step, lo, hi);
    resetPageState();
    renderFilterBar();
    syncCounts();
    scheduleDrawerServerFilter();
  }
}

function handleRangeInput(input) {
  const kind = input.dataset.rng;
  const part = input.dataset.part;
  const track = input.closest('[data-frtrack]');
  if (!track) return;
  const loEl = track.querySelector('[data-part="lo"]');
  const hiEl = track.querySelector('[data-part="hi"]');
  if (!loEl || !hiEl) return;
  applyRangeValues(track, kind, part, loEl.value, hiEl.value);
}

function valueFromPointerX(track, clientX, max, step) {
  const rect = track.getBoundingClientRect();
  const thumbPad = 8;
  const usable = Math.max(1, rect.width - thumbPad * 2);
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left - thumbPad) / usable));
  return Math.round((ratio * max) / step) * step;
}

function onDrawerPointerDown(e) {
  if (e.button && e.button !== 0) return;
  const track = e.target.closest('[data-frtrack]');
  if (!track) return;
  const kind = track.dataset.frtrack;
  const loEl = track.querySelector('[data-part="lo"]');
  const hiEl = track.querySelector('[data-part="hi"]');
  if (!loEl || !hiEl) return;

  e.preventDefault();
  const max = Number(loEl.max);
  const step = Number(loEl.step) || 1;
  const curLo = Number(loEl.value);
  const curHi = Number(hiEl.value);
  const val = valueFromPointerX(track, e.clientX, max, step);

  let part;
  const distLo = Math.abs(val - curLo);
  const distHi = Math.abs(val - curHi);
  if (distLo < distHi) part = 'lo';
  else if (distHi < distLo) part = 'hi';
  else part = val <= curLo ? 'lo' : 'hi';

  activeDrag = { track, kind, part, max, step, pointerId: e.pointerId };
  track.classList.add('is-drag');
  try { track.setPointerCapture(e.pointerId); } catch (err) {}

  if (part === 'lo') applyRangeValues(track, kind, 'lo', val, curHi);
  else applyRangeValues(track, kind, 'hi', curLo, val);
}

function onDrawerPointerMove(e) {
  if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
  const { track, kind, part, max, step } = activeDrag;
  const loEl = track.querySelector('[data-part="lo"]');
  const hiEl = track.querySelector('[data-part="hi"]');
  if (!loEl || !hiEl) return;
  const val = valueFromPointerX(track, e.clientX, max, step);
  if (part === 'lo') applyRangeValues(track, kind, 'lo', val, Number(hiEl.value));
  else applyRangeValues(track, kind, 'hi', Number(loEl.value), val);
}

function endRangeDrag(e) {
  if (!activeDrag) return;
  if (e && e.pointerId !== undefined && e.pointerId !== activeDrag.pointerId) return;
  const { track, pointerId } = activeDrag;
  activeDrag = null;
  track.classList.remove('is-drag');
  try {
    if (track.hasPointerCapture && track.hasPointerCapture(pointerId)) {
      track.releasePointerCapture(pointerId);
    }
  } catch (err) {}
}

function onDrawerClick(e) {
  if (e.target.closest('[data-fclose]') || e.target.closest('#fDone')) {
    closeFilters();
    return;
  }
  if (e.target.closest('#fClear')) {
    if (drawerFetchTimer) { clearTimeout(drawerFetchTimer); drawerFetchTimer = 0; }
    drawerFetchPending = false;
    clearFilters(true);
    query = { country: '', skill: '' };
    renderFDock();
    return;
  }
  const addSk = e.target.closest('[data-add-skill]');
  if (addSk) {
    const token = normalizeSkillToken(addSk.dataset.addSkill);
    if (token && !skillListHas(state.S.skills, token)) {
      toggleSkillInList(state.S.skills, token);
      query.skill = '';
      resetPageState();
      applyNow(false, true);
    }
    return;
  }
  const qclr = e.target.closest('[data-fdqclr]');
  if (qclr) {
    const k = qclr.dataset.fdqclr;
    query[k] = '';
    renderDrawerBody();
    const next = $('#fBody') && $('#fBody').querySelector('[data-fdq="' + k + '"]');
    if (next) next.focus({ preventScroll: true });
    return;
  }
  const clr = e.target.closest('[data-fdclr]');
  if (clr) {
    const key = clr.dataset.fdclr;
    if (key === 'location') {
      state.S.country = [];
      state.S.state = [];
      query.country = '';
      resetPageState();
      applyNow(false, true);
      return;
    }
    if (key === 'kind' || key === 'dir' || key === 'func' || key === 'cohort' || key === 'skills' || key === 'perks' || key === 'langs') {
      state.S[key] = [];
      if (key === 'skills') query.skill = '';
      resetPageState();
      applyNow(false, true);
      return;
    }
  }
  const opt = e.target.closest('[data-fdim]');
  if (!opt) return;
  const dim = opt.dataset.fdim, val = opt.dataset.fv;
  const S = state.S;

  if (dim === 'country') {
    const i = S.country.indexOf(val);
    if (i > -1) S.country.splice(i, 1);
    else S.country.push(val);
    S.continent = [];
    S.state = [];
    resetPageState();
    applyNow(false, true);
    return;
  }
  if (dim === 'sponsor') {
    S.sponsor = (val && S.sponsor === val) ? '' : (val || '');
    syncVisaUI();
    resetPageState();
    applyNow(false);
    return;
  }
  if (dim === 'posted') {
    S.posted = (val && S.posted === val) ? '' : (val || '');
    resetPageState();
    applyNow(false);
    return;
  }
  if (dim === 'skills') {
    toggleSkillInList(S.skills, val);
    resetPageState();
    applyNow(false, true);
    return;
  }
  const meta = DIM_BY_ST[dim];
  if (!meta) return;
  if (meta.multi) {
    const arr = S[dim];
    const i = arr.indexOf(val);
    if (i > -1) arr.splice(i, 1); else arr.push(val);
  } else {
    S[dim] = S[dim] === val ? '' : val;
  }
  resetPageState();
  applyNow(!meta.server);
}

function onDrawerKeydown(e) {
  if (e.key !== 'Enter') return;
  const input = e.target.closest('[data-fdq="skill"]');
  if (!input) return;
  e.preventDefault();
  const token = normalizeSkillToken(input.value);
  if (!token) return;
  if (!skillListHas(state.S.skills, token)) {
    toggleSkillInList(state.S.skills, token);
  }
  query.skill = '';
  resetPageState();
  applyNow(false, true);
  const next = $('#fBody') && $('#fBody').querySelector('[data-fdq="skill"]');
  if (next) next.focus({ preventScroll: true });
}

function onDrawerInput(e) {
  const rng = e.target.closest('[data-rng]');
  if (rng) {
    handleRangeInput(rng);
    return;
  }
  const input = e.target.closest('[data-fdq]');
  if (!input) return;
  const k = input.dataset.fdq;
  query[k] = input.value;
  renderDrawerBody();
  const next = $('#fBody') && $('#fBody').querySelector('[data-fdq="' + k + '"]');
  if (next) {
    next.focus({ preventScroll: true });
    try { next.setSelectionRange(next.value.length, next.value.length); } catch (err) {}
  }
}

export function initFilterDock() {
  if (bound) return;
  bound = true;
  renderFDock();
  const drawer = $('#fdrawer');
  if (drawer) {
    drawer.addEventListener('click', onDrawerClick);
    drawer.addEventListener('input', onDrawerInput);
    drawer.addEventListener('keydown', onDrawerKeydown);
    drawer.addEventListener('pointerdown', onDrawerPointerDown);
    drawer.addEventListener('pointermove', onDrawerPointerMove);
    drawer.addEventListener('pointerup', endRangeDrag);
    drawer.addEventListener('pointercancel', endRangeDrag);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen) { e.preventDefault(); closeFilters(); }
  });
}

hooks.renderFilterDock = renderFDock;
