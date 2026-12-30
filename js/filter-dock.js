// Filter modal drawer (#fdrawer) preserving the full online 6-dimension server-side filter logic:
// location (multi-select countries), function, experience slider,
// work model, salary slider, and sponsorship.
import {
  state, hooks, DIM_BY_ST, PER, LABEL, PAY_MAX, PAY_STEP, EXP_BAND_ORDER,
  loadVocab, vocabList, countryLabel, visibleTotal,
  payRangeText, expRangeFromBands, bandsFromExpRange, expRangeText, isContiguousBands,
} from './state.js';
import { $, esc } from './ui.js';
import {
  applyServerFilters, clearFilters, syncVisaUI, renderFilterBar, activeFilters, jobFiltered,
} from './filters.js';
import {
  specialtyLevel1HTML, specialtyLevel2HTML, toggleOtherExpanded,
  toggleDomainAll, toggleSpecialtyTrack, clearDomainSelection, clearAllSpecialty,
} from './filter-specialty.js';
import { t, fmtNum } from './i18n-mod.js';
import { countryFlagHTML } from './flags.js';

const PRIORITY_COUNTRIES = ['US', 'GB', 'CA', 'DE', 'SG', 'AU', 'JP', 'HK', 'NL', 'TW', 'FR', 'KR'];
const DEFAULT_COUNTRY_LIMIT = 12;
const KIND_ORDER = ['实习', '校招', '社招', '合同', '兼职'];
const POSTED_ORDER = ['', '24h', '3d', '7d', '30d'];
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
let activeSpecialtyDomain = null;
let query = { country: '' };
let bound = false;
let drawerFetchTimer = 0;
let drawerFetchPending = false;
let activeDrag = null;
let countryComposing = false;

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
  if (kind === 'exp') {
    const disjoint = state.S.band.length > 0 && !isContiguousBands(state.S.band);
    track.classList.toggle('is-disjoint', disjoint);
    const scale = body.querySelector('[data-frscale="exp"]');
    if (scale) {
      const selected = new Set(state.S.band);
      const hasFilter = selected.size > 0;
      scale.querySelectorAll('[data-exp-seg]').forEach((el) => {
        el.classList.toggle('on', hasFilter && selected.has(el.dataset.expSeg));
      });
    }
  }
}

function syncDrawerSelectionInPlace() {
  const body = $('#fBody');
  if (!body || !drawerOpen || activeSpecialtyDomain) return false;
  const S = state.S;
  if (vocabList('country').length && !body.querySelector('[data-fdim="country"]')) return false;
  if (Boolean(body.querySelector('[data-fdclr="location"]')) !== Boolean(S.country.length)) return false;
  if (Boolean(body.querySelector('[data-fdclr="kind"]')) !== Boolean(S.kind.length)) return false;
  if (Boolean(body.querySelector('[data-fspec-clr-all]')) !== Boolean(S.domain.length || S.track.length || S.skills.length || S.func.length)) return false;
  const techBtn = body.querySelector('[data-fspec-open="tech"]');
  const finBtn = body.querySelector('[data-fspec-open="finance"]');
  if (techBtn && techBtn.classList.contains('on') !== Boolean(S.domain.indexOf('tech') > -1 || S.track.some((tr) => tr.indexOf('cs_') === 0))) return false;
  if (finBtn && finBtn.classList.contains('on') !== Boolean(S.domain.indexOf('finance') > -1 || S.track.some((tr) => tr.indexOf('fin_') === 0))) return false;

  body.querySelectorAll('[data-fdim]').forEach((btn) => {
    const dim = btn.dataset.fdim;
    const val = btn.dataset.fv || '';
    let on = false;
    if (dim === 'sponsor') on = (S.sponsor || '') === val;
    else if (dim === 'posted') on = (S.posted || '') === val;
    else if (Array.isArray(S[dim])) on = S[dim].indexOf(val) > -1;
    else on = S[dim] === val;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });

  const estBtn = body.querySelector('[data-fpay-est]');
  if (estBtn) {
    estBtn.classList.toggle('on', Boolean(S.payEst));
    estBtn.setAttribute('aria-checked', S.payEst ? 'true' : 'false');
  }
  const expRange = expRangeFromBands(S.band);
  syncRangeVisual('exp', EXP_BAND_ORDER.length, 1, expRange.lo, expRange.hi);
  syncRangeVisual('pay', PAY_MAX, PAY_STEP, S.payMin, S.payMax);
  return true;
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

function countryGridItemsHTML() {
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
  if (!list.length) return '';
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
  return top.map((row) => {
    const lbl = countryLabel(row.v);
    return optBtn('country', row.v, lbl, S.country.indexOf(row.v) > -1, 'fopt-country', lbl, countryFlagHTML(row.v), true);
  }).join('');
}

function syncCountryGridInPlace() {
  const body = $('#fBody');
  if (!body) return false;
  const grid = body.querySelector('[data-fgrid="country"]');
  if (!grid) return false;
  grid.innerHTML = countryGridItemsHTML();
  const wrap = body.querySelector('.fsec-searchwrap');
  if (wrap) {
    const existingClr = wrap.querySelector('[data-fdqclr="country"]');
    if (query.country && !existingClr) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fsec-search-clr';
      btn.dataset.fdqclr = 'country';
      btn.setAttribute('aria-label', t('ui.clear'));
      btn.textContent = '×';
      wrap.appendChild(btn);
    } else if (!query.country && existingClr) {
      existingClr.remove();
    }
  }
  return true;
}

function locationSectionHTML() {
  const S = state.S;
  const gridItems = countryGridItemsHTML();
  if (!gridItems && !query.country.trim()) {
    return secHTML(esc(t('filter.sec.location')), 'LOCATION',
      '<div class="fsec-empty">' + esc(state.vocabLoading ? t('filter.sec.locationLoading') : t('filter.sec.locationEmpty')) + '</div>',
      '', true);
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
    + '<div class="fgrid fgrid-country" data-fgrid="country">'
    + gridItems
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
  return specialtyLevel1HTML();
}

function bandSectionHTML() {
  const { lo, hi } = expRangeFromBands(state.S.band);
  const selected = new Set(state.S.band);
  const hasFilter = selected.size > 0;
  const disjoint = hasFilter && !isContiguousBands(state.S.band);
  const segKeys = ['filter.sec.expSeg0', 'filter.sec.expSeg1', 'filter.sec.expSeg2', 'filter.sec.expSeg3', 'filter.sec.expSeg4'];
  const segScale = '<div class="frscale frscale-segs" data-frscale="exp">'
    + EXP_BAND_ORDER.map((code, idx) => (
      '<span data-exp-seg="' + code + '"' + (hasFilter && selected.has(code) ? ' class="on"' : '') + '>' + esc(t(segKeys[idx])) + '</span>'
    )).join('')
    + '</div>';
  const track = rangeHTML('exp', EXP_BAND_ORDER.length, 1, lo, hi, esc(t('filter.sec.expMinAria')), esc(t('filter.sec.expMaxAria')));
  return '<section class="fsec">'
    + '<div class="frhead"><h4>' + esc(t('filter.sec.exp')) + '</h4><span>EXPERIENCE</span><b id="expOut">' + esc(expRangeText()) + '</b></div>'
    + (disjoint ? track.replace('class="frtrack"', 'class="frtrack is-disjoint"') : track)
    + segScale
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
  const estOn = Boolean(S.payEst);
  const estToggle = '<button type="button" role="switch" class="fpay-est-btn' + (estOn ? ' on' : '') + '"'
    + ' data-fpay-est="1" aria-checked="' + (estOn ? 'true' : 'false') + '"'
    + ' title="' + esc(t('filter.sec.payEstDesc')) + '">'
    + '<span class="fpay-est-meta"><span class="fpay-est-lbl">' + esc(t('filter.sec.payEstLabel')) + '</span>'
    + '<span class="fpay-est-sub">' + esc(t('filter.sec.payEstDesc')) + '</span></span>'
    + '<span class="sw" aria-hidden="true"></span>'
    + '</button>';
  return '<section class="fsec">'
    + '<div class="frhead"><h4>' + esc(t('filter.sec.pay')) + '</h4><span>SALARY</span><b id="payOut">' + esc(payRangeText()) + '</b></div>'
    + rangeHTML('pay', PAY_MAX, PAY_STEP, S.payMin, S.payMax, esc(t('filter.sec.payMinAria')), esc(t('filter.sec.payMaxAria')))
    + '<div class="frscale"><span>$0</span><span>$200K</span><span>' + esc(t('filter.sec.payScaleMax')) + '</span></div>'
    + estToggle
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
  body.classList.toggle('is-subview', Boolean(activeSpecialtyDomain));
  if (activeSpecialtyDomain) {
    body.innerHTML = specialtyLevel2HTML(activeSpecialtyDomain);
  } else {
    body.innerHTML = locationSectionHTML()
      + kindSectionHTML()
      + functionSectionHTML()
      + postedSectionHTML()
      + bandSectionHTML()
      + paySectionHTML()
      + modeSectionHTML()
      + sponsorSectionHTML();
  }
  body.scrollTop = scrollTop;
}

export function renderFDock() {
  syncCounts();
  if (!drawerOpen || activeDrag) return;
  const body = $('#fBody');
  const active = document.activeElement;
  if (body && active && body.contains(active) && active.matches && active.matches('[data-fdq]')) {
    syncDrawerSelectionInPlace();
    return;
  }
  if (!syncDrawerSelectionInPlace()) renderDrawerBody();
}

export function openFilters(opts) {
  const el = $('#fdrawer');
  if (!el) return;
  activeSpecialtyDomain = (opts && (opts.specialtyDomain === 'tech' || opts.specialtyDomain === 'finance'))
    ? opts.specialtyDomain
    : null;
  drawerOpen = true;
  loadVocab();
  el.classList.add('on');
  el.setAttribute('aria-hidden', 'false');
  const btn = $('#fEdit');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  renderDrawerBody();
  const body = $('#fBody');
  if (body) body.scrollTop = 0;
  syncCounts();
}

export function closeFilters() {
  const el = $('#fdrawer');
  if (!el) return;
  drawerOpen = false;
  activeSpecialtyDomain = null;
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
    e.stopPropagation();
    if (drawerFetchTimer) { clearTimeout(drawerFetchTimer); drawerFetchTimer = 0; }
    drawerFetchPending = false;
    clearFilters(true);
    query = { country: '' };
    renderFDock();
    return;
  }
  const payEstBtn = e.target.closest('[data-fpay-est]');
  if (payEstBtn) {
    const S = state.S;
    S.payEst = !S.payEst;
    payEstBtn.classList.toggle('on', S.payEst);
    payEstBtn.setAttribute('aria-checked', S.payEst ? 'true' : 'false');
    const payOut = document.getElementById('payOut');
    if (payOut) payOut.textContent = payRangeText();
    resetPageState();
    renderFilterBar();
    syncCounts();
    if (S.tab === 'saved') hooks.renderJobs();
    else if (S.payMin > 0 || S.payMax > 0 || S.sort === 'pay') scheduleDrawerServerFilter();
    return;
  }
  const qclr = e.target.closest('[data-fdqclr]');
  if (qclr) {
    const k = qclr.dataset.fdqclr;
    query[k] = '';
    if (k === 'country' && syncCountryGridInPlace()) {
      const inp = $('#fBody') && $('#fBody').querySelector('[data-fdq="country"]');
      if (inp) { inp.value = ''; inp.focus({ preventScroll: true }); }
      return;
    }
    renderDrawerBody();
    const next = $('#fBody') && $('#fBody').querySelector('[data-fdq="' + k + '"]');
    if (next) next.focus({ preventScroll: true });
    return;
  }
  const clr = e.target.closest('[data-fdclr]');
  if (clr && clr.dataset.fdclr === 'location') {
    state.S.country = [];
    state.S.state = [];
    query = { country: '' };
    resetPageState();
    applyNow(false, true);
    return;
  }
  if (clr && clr.dataset.fdclr === 'kind') {
    state.S.kind = [];
    resetPageState();
    applyNow(false, true);
    return;
  }
  if (clr && clr.dataset.fdclr === 'func') {
    state.S.func = [];
    resetPageState();
    applyNow(false, true);
    return;
  }
  const specOpen = e.target.closest('[data-fspec-open]');
  if (specOpen) {
    activeSpecialtyDomain = specOpen.dataset.fspecOpen === 'finance' ? 'finance' : 'tech';
    renderDrawerBody();
    const body = $('#fBody');
    if (body) body.scrollTop = 0;
    return;
  }
  if (e.target.closest('[data-fspec-back]')) {
    activeSpecialtyDomain = null;
    renderDrawerBody();
    const body = $('#fBody');
    if (body) body.scrollTop = 0;
    return;
  }
  const specTab = e.target.closest('[data-fspec-tab]');
  if (specTab) {
    activeSpecialtyDomain = specTab.dataset.fspecTab === 'finance' ? 'finance' : 'tech';
    renderDrawerBody();
    return;
  }
  if (e.target.closest('[data-fspec-toggle-other]')) {
    toggleOtherExpanded();
    renderDrawerBody();
    return;
  }
  const specAll = e.target.closest('[data-fspec-all]');
  if (specAll) {
    toggleDomainAll(specAll.dataset.fspecAll);
    resetPageState();
    applyNow(false, true);
    return;
  }
  const specClrDom = e.target.closest('[data-fspec-clr-domain]');
  if (specClrDom) {
    clearDomainSelection(specClrDom.dataset.fspecClrDomain);
    resetPageState();
    applyNow(false, true);
    return;
  }
  if (e.target.closest('[data-fspec-clr-skills]')) {
    state.S.skills = [];
    resetPageState();
    applyNow(false, true);
    return;
  }
  if (e.target.closest('[data-fspec-clr-all]')) {
    clearAllSpecialty();
    resetPageState();
    applyNow(false, true);
    return;
  }
  const opt = e.target.closest('[data-fdim]');
  if (!opt) return;
  const dim = opt.dataset.fdim, val = opt.dataset.fv;
  const S = state.S;

  if (dim === 'track') {
    toggleSpecialtyTrack(val);
    resetPageState();
    applyNow(false, true);
    return;
  }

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

function onDrawerInput(e) {
  const rng = e.target.closest('[data-rng]');
  if (rng) {
    handleRangeInput(rng);
    return;
  }
  const input = e.target.closest('[data-fdq]');
  if (!input) return;
  if (e.isComposing || countryComposing) return;
  const k = input.dataset.fdq;
  query[k] = input.value;
  if (k === 'country' && syncCountryGridInPlace()) return;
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
    drawer.addEventListener('compositionstart', (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-fdq]')) countryComposing = true;
    });
    drawer.addEventListener('compositionend', (e) => {
      const input = e.target && e.target.closest && e.target.closest('[data-fdq]');
      if (!input) return;
      countryComposing = false;
      const k = input.dataset.fdq;
      query[k] = input.value;
      if (k === 'country') syncCountryGridInPlace();
    });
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
