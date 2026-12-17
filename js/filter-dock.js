// Filter modal drawer (#fdrawer) preserving the full online 6-dimension server-side filter logic:
// location (country → subdivision), function, experience band, work model, salary, and sponsorship.
import {
  state, hooks, DIM_BY_ST, PER, LABEL,
  loadVocab, vocabList, countryLabel, subdivisionsOf, visibleTotal,
} from './state.js';
import { $, esc } from './ui.js';
import {
  applyServerFilters, clearFilters, syncVisaUI, renderFilterBar, activeFilters, jobFiltered,
} from './filters.js';
import { fnFromRoles } from './me.js';

const FUNC_ORDER = ['engineering', 'data', 'product_design', 'marketing', 'sales', 'operations', 'finance', 'healthcare', 'education', 'legal', 'hr', 'trades', 'admin'];
const BAND_ORDER = ['0-1', '2', '3-4', '5-7', '8+'];
const MODE_ORDER = ['hybrid', 'remote', 'onsite'];
const PAY_OPTIONS = [
  { v: '0', label: '不限薪资' },
  { v: '50', label: '$50K+' },
  { v: '80', label: '$80K+' },
  { v: '100', label: '$100K+' },
  { v: '150', label: '$150K+' },
  { v: '200', label: '$200K+' },
];
const SPONSOR_OPTIONS = [
  { v: '', label: '不限' },
  { v: 'supported', label: '支持 Sponsor' },
  { v: 'explicit', label: '仅岗位明示支持' },
];

let drawerOpen = false;
let query = { country: '', state: '' };
let bound = false;
let drawerFetchTimer = 0;
let drawerFetchPending = false;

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

function syncDrawerSelectionInPlace() {
  const body = $('#fBody');
  if (!body || !drawerOpen) return false;
  const S = state.S;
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
    } else if (dim === 'pay') on = String(S.payMin || 0) === val;
    else if (dim === 'sponsor') on = (S.sponsor || '') === val;
    else if (DIM_BY_ST[dim]) {
      on = DIM_BY_ST[dim].multi ? S[dim].indexOf(val) > -1 : S[dim] === val;
    }
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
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

function optBtn(dim, value, label, count, on, extraClass) {
  return '<button type="button" class="fopt' + (on ? ' on' : '') + (extraClass ? ' ' + extraClass : '') + '"'
    + ' data-fdim="' + dim + '" data-fv="' + esc(String(value)) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
    + '<span>' + esc(label) + '</span>' + countBadge(count) + '</button>';
}

function secHTML(title, en, inner, hint, wide) {
  return '<section class="fsec' + (wide ? ' fsec-wide' : '') + '">'
    + '<div class="fsec-h"><h4>' + title + '</h4><span>' + en + '</span></div>'
    + inner
    + (hint ? '<p class="fsec-hint">' + hint + '</p>' : '')
    + '</section>';
}

function locationSectionHTML() {
  const S = state.S, list = vocabList('country');
  if (!list.length) {
    return secHTML('地区', 'LOCATION',
      '<div class="fsec-empty">' + (state.vocabLoading ? '国家词表加载中…' : '暂时拿不到国家词表，稍后重试') + '</div>',
      '', true);
  }
  const q = query.country.trim().toLowerCase();
  const sorted = list.slice().sort((a, b) => (b.jobs || 0) - (a.jobs || 0));
  const filtered = sorted.filter((row) => {
    if (!q) return true;
    return String(row.name || '').toLowerCase().indexOf(q) > -1
      || String(row.v).toLowerCase().indexOf(q) > -1
      || countryLabel(row.v).toLowerCase().indexOf(q) > -1;
  });
  const top = filtered.slice(0, q ? 40 : 14);
  if (S.country.length === 1 && !top.some((r) => r.v === S.country[0])) {
    const picked = sorted.find((r) => r.v === S.country[0]);
    if (picked) top.unshift(picked);
  }
  let inner = '<div class="fsec-tools">'
    + '<input class="fsec-search" data-fdq="country" value="' + esc(query.country) + '" placeholder="搜索国家 / 地区（如 US、英国、新加坡）" aria-label="搜索国家">'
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
      inner += '<div class="fsubbox">'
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
  return secHTML('地区', 'LOCATION', inner, '数字为全库在招数；选中支持细分的国家后可继续按州/省多选。', true);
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
  const hint = matched.length ? '已按你的简历方向将匹配职能排在前面。' : '服务端 13 个职能大类，可多选。';
  return secHTML('岗位类型', 'FUNCTION', grid, hint, false);
}

function bandSectionHTML() {
  const S = state.S, list = vocabList('band');
  const grid = '<div class="fgrid">' + BAND_ORDER.map((key) => (
    optBtn('band', key, LABEL.band[key] || key, facetJobs(list, key), S.band.indexOf(key) > -1)
  )).join('') + '</div>';
  return secHTML('经验要求', 'EXPERIENCE', grid, '服务端按岗位经验年限归档，可多选。', false);
}

function modeSectionHTML() {
  const S = state.S, list = vocabList('mode');
  const grid = '<div class="fgrid">' + MODE_ORDER.map((key) => (
    optBtn('mode', key, LABEL.mode[key] || key, facetJobs(list, key), S.mode.indexOf(key) > -1)
  )).join('') + '</div>';
  return secHTML('工作形式', 'WORK MODEL', grid, '远程 / 混合办公 / 线下办公，可多选。', false);
}

function paySectionHTML() {
  const S = state.S, cur = String(S.payMin || 0);
  const grid = '<div class="fgrid">' + PAY_OPTIONS.map((o) => (
    optBtn('pay', o.v, o.label, null, cur === o.v)
  )).join('') + '</div>';
  return secHTML('薪资范围', 'SALARY', grid, '按公开年薪折算下限筛选，单选。', false);
}

function sponsorSectionHTML() {
  const S = state.S, cur = S.sponsor || '';
  const grid = '<div class="fgrid">' + SPONSOR_OPTIONS.map((o) => (
    optBtn('sponsor', o.v, o.label, null, cur === o.v)
  )).join('') + '</div>';
  return secHTML('签证支持', 'SPONSORSHIP', grid, '「支持 Sponsor」含岗位明示及企业官方历史赞助记录。', false);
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
    + modeSectionHTML()
    + paySectionHTML()
    + sponsorSectionHTML();
  body.scrollTop = scrollTop;
}

export function renderFDock() {
  syncCounts();
  if (drawerOpen) renderDrawerBody();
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
    const same = S.country.length === 1 && S.country[0] === val;
    S.country = same ? [] : [val];
    S.continent = [];
    S.state = [];
    query.state = '';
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
  if (dim === 'pay') {
    const next = Math.max(0, parseInt(val, 10) || 0);
    S.payMin = (S.payMin === next && next !== 0) ? 0 : next;
    S.payMax = 0;
    resetPageState();
    applyNow(true);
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
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen) { e.preventDefault(); closeFilters(); }
  });
}

hooks.renderFilterDock = renderFDock;
