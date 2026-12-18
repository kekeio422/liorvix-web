// Filter modal drawer (#fdrawer) preserving the full online 6-dimension server-side filter logic:
// location (multi-select countries + single-country subdivision), function, experience slider,
// work model, salary slider, and sponsorship.
import {
  state, hooks, DIM_BY_ST, PER, LABEL, PAY_MAX, PAY_STEP, EXP_BAND_ORDER,
  loadVocab, vocabList, countryLabel, subdivisionsOf, visibleTotal,
  payRangeText, expRangeFromBands, bandsFromExpRange, expRangeText,
} from './state.js';
import { $, esc } from './ui.js';
import {
  applyServerFilters, clearFilters, syncVisaUI, renderFilterBar, activeFilters, jobFiltered,
} from './filters.js';
import { fnFromRoles } from './me.js';

const PRIORITY_COUNTRIES = ['US', 'CA', 'GB', 'CN', 'HK', 'SG', 'AU'];
const FUNC_ORDER = [
  'engineering', 'data', 'product_design', 'finance', 'marketing', 'sales',
  'operations', 'legal', 'hr', 'healthcare', 'education', 'admin', 'trades',
];
const MODE_ORDER = ['hybrid', 'remote', 'onsite'];
const SPONSOR_OPTIONS = [
  { v: '', label: '不限', title: '' },
  { v: 'explicit', label: '支持 SPONSOR', title: '仅筛选岗位明示支持签证赞助的岗位' },
  { v: 'supported', label: '模糊支持', title: '含岗位明示及企业官方历史赞助记录' },
];

let drawerOpen = false;
let query = { country: '', state: '' };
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
  const subBox = body.querySelector('.fsubbox');
  const expectedSubCc = (S.country.length === 1 && subdivisionsOf(S.country[0]).length) ? S.country[0] : '';
  const renderedSubCc = subBox ? (subBox.dataset.subcc || '') : '';
  if (expectedSubCc !== renderedSubCc) return false;
  const btns = body.querySelectorAll('[data-fdim]');
  if (!btns.length) return false;
  for (let i = 0; i < btns.length; i++) {
    const btn = btns[i];
    const dim = btn.dataset.fdim;
    const val = btn.dataset.fv;
    let on = false;
    if (dim === 'country') on = S.country.indexOf(val) > -1;
    else if (dim === 'state') {
      if (val === '__all__') {
        const cc = S.country[0] || '';
        on = !S.state.some((v) => String(v).indexOf(cc + ':') === 0);
      } else {
        on = S.state.indexOf(val) > -1;
      }
    } else if (dim === 'sponsor') on = (S.sponsor || '') === val;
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

function facetJobs(list, value) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].v === value) return list[i].jobs;
  }
  return null;
}

function countBadge(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  return '<b>' + n.toLocaleString() + '</b>';
}

function resumeFunctions() {
  const roles = (state.meState && state.meState.roles) || [];
  if (!roles.length) return [];
  try { return fnFromRoles(roles); } catch (e) { return []; }
}

function optBtn(dim, value, label, count, on, extraClass, title) {
  return '<button type="button" class="fopt' + (on ? ' on' : '') + (extraClass ? ' ' + extraClass : '') + '"'
    + ' data-fdim="' + dim + '" data-fv="' + esc(String(value)) + '" aria-pressed="' + (on ? 'true' : 'false') + '"'
    + (title ? ' title="' + esc(title) + '"' : '') + '>'
    + '<span>' + esc(label) + '</span>' + countBadge(count) + '</button>';
}

function secHTML(title, en, inner, hint, wide) {
  return '<section class="fsec' + (wide ? ' fsec-wide' : '') + '">'
    + '<div class="fsec-h"><h4>' + title + '</h4><span>' + en + '</span></div>'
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
  const S = state.S, list = vocabList('country');
  if (!list.length) {
    return secHTML('地区', 'LOCATION',
      '<div class="fsec-empty">' + (state.vocabLoading ? '国家词表加载中…' : '暂时拿不到国家词表，稍后重试') + '</div>',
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
  const top = filtered.slice(0, q ? 40 : 14);
  if (S.country.length) {
    for (let i = S.country.length - 1; i >= 0; i--) {
      const code = S.country[i];
      if (!top.some((r) => r.v === code)) {
        const picked = sorted.find((r) => r.v === code);
        if (picked) top.unshift(picked);
      }
    }
  }
  let inner = '<div class="fsec-tools">'
    + '<input class="fsec-search" data-fdq="country" value="' + esc(query.country) + '" placeholder="搜索国家 / 地区（如 美国、加拿大、香港、新加坡）" aria-label="搜索国家">'
    + (S.country.length ? '<button type="button" class="fsec-clr" data-fdclr="location">清空地区</button>' : '')
    + '</div>'
    + '<div class="fgrid">'
    + top.map((row) => optBtn('country', row.v, countryLabel(row.v), row.jobs, S.country.indexOf(row.v) > -1)).join('')
    + '</div>';

  if (S.country.length === 1) {
    const cc = S.country[0];
    const allSubs = subdivisionsOf(cc);
    if (allSubs.length) {
      const sq = query.state.trim().toLowerCase();
      const subs = allSubs.filter((row) => {
        if (!sq) return true;
        return String(row.name || '').toLowerCase().indexOf(sq) > -1 || String(row.token || '').indexOf(sq) > -1;
      });
      const selected = S.state.filter((v) => String(v).indexOf(cc + ':') === 0);
      inner += '<div class="fsubbox" data-subcc="' + esc(cc) + '">'
        + '<div class="fsubbox-h"><span>' + esc(countryLabel(cc)) + ' · 按州 / 省细分（可多选）</span>'
        + '<input class="fsec-search sm" data-fdq="state" value="' + esc(query.state) + '" placeholder="搜索州 / 省" aria-label="搜索州或省">'
        + '</div>'
        + '<div class="fgrid">'
        + optBtn('state', '__all__', '整个 ' + countryLabel(cc), null, selected.length === 0)
        + (subs.length
          ? subs.slice(0, sq ? 40 : 20).map((row) => optBtn('state', row.v, row.name, null, S.state.indexOf(row.v) > -1)).join('')
          : '<span class="fsec-empty">没有匹配的州 / 省</span>')
        + '</div></div>';
    }
  }
  return secHTML('地区', 'LOCATION', inner, '支持多选国家 / 地区；单选支持细分的国家后可继续按州 / 省多选。', true);
}

function functionSectionHTML() {
  const S = state.S, list = vocabList('func'), matched = resumeFunctions();
  const order = FUNC_ORDER.slice().sort((a, b) => {
    const am = matched.indexOf(a) > -1 ? 0 : 1, bm = matched.indexOf(b) > -1 ? 0 : 1;
    return am - bm || FUNC_ORDER.indexOf(a) - FUNC_ORDER.indexOf(b);
  });
  const grid = '<div class="fgrid">' + order.map((key) => {
    const isMatched = matched.indexOf(key) > -1;
    return optBtn('func', key, LABEL.func[key] || key, facetJobs(list, key), S.func.indexOf(key) > -1, isMatched ? 'is-match' : '');
  }).join('') + '</div>';
  const hint = matched.length ? '已按你的简历方向将匹配职能排在前面，可多选。' : '覆盖 13 个核心职能大类，支持多选。';
  return secHTML('岗位类型', 'FUNCTION', grid, hint, true);
}

function bandSectionHTML() {
  const { lo, hi } = expRangeFromBands(state.S.band);
  return '<section class="fsec">'
    + '<div class="frhead"><h4>经验要求</h4><span>EXPERIENCE</span><b id="expOut">' + esc(expRangeText()) + '</b></div>'
    + rangeHTML('exp', EXP_BAND_ORDER.length, 1, lo, hi, '最低经验要求', '最高经验要求')
    + '<div class="frscale"><span>0 年</span><span>1 年</span><span>2 年</span><span>4 年</span><span>7 年</span><span>不限</span></div>'
    + '<p class="fsec-hint">两端可拖 · 最右为不限上限；按岗位经验年限区间实时筛选。</p>'
    + '</section>';
}

function modeSectionHTML() {
  const S = state.S, list = vocabList('mode');
  const grid = '<div class="fgrid">' + MODE_ORDER.map((key) => (
    optBtn('mode', key, LABEL.mode[key] || key, facetJobs(list, key), S.mode.indexOf(key) > -1)
  )).join('') + '</div>';
  return secHTML('工作形式', 'WORK MODEL', grid, '远程 / 混合办公 / 线下办公，可多选。', false);
}

function paySectionHTML() {
  const S = state.S;
  return '<section class="fsec">'
    + '<div class="frhead"><h4>薪资范围</h4><span>SALARY</span><b id="payOut">' + esc(payRangeText()) + '</b></div>'
    + rangeHTML('pay', PAY_MAX, PAY_STEP, S.payMin, S.payMax, '年薪下限', '年薪上限')
    + '<div class="frscale"><span>$0</span><span>$200K</span><span>不限上限</span></div>'
    + '<p class="fsec-hint">两端可拖 · 最右为不限上限；按公开年薪折算筛选。</p>'
    + '</section>';
}

function sponsorSectionHTML() {
  const S = state.S, cur = S.sponsor || '';
  const grid = '<div class="fgrid">' + SPONSOR_OPTIONS.map((o) => (
    optBtn('sponsor', o.v, o.label, null, cur === o.v, '', o.title)
  )).join('') + '</div>';
  return secHTML('签证支持', 'SPONSORSHIP', grid, '「支持 SPONSOR」为岗位明示支持；「模糊支持」含岗位明示及企业官方历史赞助记录。', false);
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
    fCount.textContent = Number(n || 0).toLocaleString();
  }
}

function renderDrawerBody() {
  const body = $('#fBody');
  if (!body || !drawerOpen) return;
  const scrollTop = body.scrollTop;
  body.innerHTML = locationSectionHTML()
    + functionSectionHTML()
    + bandSectionHTML()
    + paySectionHTML()
    + modeSectionHTML()
    + sponsorSectionHTML();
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
    hooks.renderJobs();
    renderFilterBar();
    syncCounts();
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
    query = { country: '', state: '' };
    renderFDock();
    return;
  }
  const clr = e.target.closest('[data-fdclr]');
  if (clr && clr.dataset.fdclr === 'location') {
    state.S.country = [];
    state.S.state = [];
    query = { country: '', state: '' };
    resetPageState();
    applyNow(false, true);
    return;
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
    if (S.country.length === 1) {
      const cc = S.country[0];
      S.state = S.state.filter((v) => String(v).indexOf(cc + ':') === 0);
    } else {
      S.state = [];
      query.state = '';
    }
    resetPageState();
    applyNow(false, true);
    return;
  }
  if (dim === 'state') {
    if (val === '__all__') {
      S.state = [];
    } else {
      const i = S.state.indexOf(val);
      if (i > -1) S.state.splice(i, 1); else S.state.push(val);
    }
    resetPageState();
    applyNow(false);
    return;
  }
  if (dim === 'sponsor') {
    S.sponsor = (val && S.sponsor === val) ? '' : (val || '');
    syncVisaUI();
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
