// Five primary job filters rendered as anchored popovers: location (country →
// subdivision), function, experience band, employment kind, and posted window.
// The heavy drawer still owns continent / sponsor / work model / skills / salary.
import {
  state, hooks, DIM_BY_ST, PER, LABEL,
  loadVocab, vocabList, countryLabel, subdivisionsOf, dimText,
} from './state.js';
import { $, esc } from './ui.js';
import { applyServerFilters, jobFiltered, renderFilterBar } from './filters.js';
import { fnFromRoles } from './me.js';

const FUNC_ORDER = ['engineering', 'data', 'product_design', 'marketing', 'sales', 'operations', 'finance', 'healthcare', 'education', 'legal', 'hr', 'trades', 'admin'];
const BAND_ORDER = ['0-1', '2', '3-4', '5-7', '8+'];
const KIND_ORDER = ['校招', '社招', '实习', '合同', '兼职'];
const POSTED_ORDER = ['24h', '3d', '7d', '30d'];
const BAND_NOTE = {
  '0-1': '应届 / 初级 · 0–1 年',
  '2': '2 年经验',
  '3-4': '3–4 年经验',
  '5-7': '5–7 年经验',
  '8+': '8 年以上',
};
const KIND_NOTE = {
  '校招': 'New Grad / 应届全职',
  '社招': 'Full-time / 有经验',
  '实习': 'Internship',
  '合同': 'Contract',
  '兼职': 'Part-time',
};

let openKey = '';
let query = { country: '', state: '', func: '' };
let bound = false;

function facetJobs(list, value) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].v === value) return list[i].jobs;
  }
  return null;
}

function countText(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '';
  return '<b>' + n.toLocaleString() + '</b>';
}

function resumeFunctions() {
  const roles = (state.meState && state.meState.roles) || [];
  if (!roles.length) return [];
  try { return fnFromRoles(roles); } catch (e) { return []; }
}

function activeCount(key) {
  const S = state.S;
  if (key === 'location') return S.country.length + S.state.length;
  if (key === 'function') return S.func.length;
  if (key === 'experience') return S.band.length;
  if (key === 'kind') return S.kind.length;
  if (key === 'posted') return S.posted ? 1 : 0;
  return 0;
}

function summaryOf(key) {
  const S = state.S;
  if (key === 'location') {
    if (!S.country.length) return '全部地区';
    const base = countryLabel(S.country[0]);
    return S.state.length ? base + ' · ' + S.state.length + ' 个州/省' : base + ' · 全部地区';
  }
  if (key === 'function') {
    if (!S.func.length) return '全部岗位类型';
    const first = dimText(DIM_BY_ST.func, S.func[0]);
    return S.func.length > 1 ? first + ' 等 ' + S.func.length + ' 项' : first;
  }
  if (key === 'experience') {
    if (!S.band.length) return '经验不限';
    const first = dimText(DIM_BY_ST.band, S.band[0]);
    return S.band.length > 1 ? first + ' 等 ' + S.band.length + ' 档' : first;
  }
  if (key === 'kind') {
    if (!S.kind.length) return '全部工作类型';
    const first = LABEL.kind[S.kind[0]] || S.kind[0];
    return S.kind.length > 1 ? first + ' 等 ' + S.kind.length + ' 项' : first;
  }
  return S.posted ? (LABEL.posted[S.posted] || S.posted) : '不限时间';
}

const TRIGGERS = [
  { key: 'location', label: '地区', icon: 'pin' },
  { key: 'function', label: '岗位类型', icon: 'grid' },
  { key: 'experience', label: '经验要求', icon: 'cap' },
  { key: 'kind', label: '工作类型', icon: 'brief' },
  { key: 'posted', label: '更新时间', icon: 'clock' },
];

function triggerHTML(t) {
  const n = activeCount(t.key);
  return '<button type="button" class="fdbtn' + (n ? ' on' : '') + '" data-fd="' + t.key + '" '
    + 'aria-expanded="' + (openKey === t.key ? 'true' : 'false') + '" aria-haspopup="dialog">'
    + '<span class="fdbtn-label">' + t.label + '</span>'
    + '<b>' + esc(summaryOf(t.key)) + '</b>'
    + (n ? '<i class="fdn">' + n + '</i>' : '')
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
    + '</button>';
}

export function renderFDock() {
  const row = $('#fdockRow');
  if (!row) return;
  row.innerHTML = TRIGGERS.map(triggerHTML).join('');
  const fc = $('#fCnt');
  if (fc) {
    const S = state.S;
    const n = S.continent.length + (S.sponsor ? 1 : 0) + S.mode.length + S.skills.length
      + ((S.payMin || S.payMax) ? 1 : 0);
    fc.hidden = !n;
    fc.textContent = n;
  }
  if (openKey) renderPanel();
}

function popEl() { return $('#fdPop'); }

function positionPanel() {
  const pop = popEl(), host = $('#fdock'), btn = $('[data-fd="' + openKey + '"]');
  if (!pop || !host || !btn) return;
  const h = host.getBoundingClientRect(), b = btn.getBoundingClientRect();
  const w = pop.offsetWidth || 380;
  const left = Math.max(10, Math.min(b.left - h.left, h.width - w - 10));
  pop.style.left = left + 'px';
}

function openPanel(key) {
  openKey = openKey === key ? '' : key;
  const pop = popEl();
  if (!pop) return;
  if (!openKey) { pop.hidden = true; pop.innerHTML = ''; renderFDock(); return; }
  loadVocab();
  query = { country: '', state: '', func: '' };
  renderFDock();
  renderPanel();
  pop.hidden = false;
  positionPanel();
  const input = pop.querySelector('.fdsearch');
  if (input) input.focus({ preventScroll: true });
}

function closePanel() {
  openKey = '';
  const pop = popEl();
  if (pop) { pop.hidden = true; pop.innerHTML = ''; }
  renderFDock();
}

function sectionHead(title, sub) {
  return '<div class="fdpop-h"><div><h4>' + title + '</h4><span>' + sub + '</span></div>'
    + '<button type="button" class="fdx" data-fdclose aria-label="关闭筛选">×</button></div>';
}

function sectionFoot(clearLabel) {
  return '<div class="fdpop-f"><button type="button" class="fdclear" data-fdclear>' + clearLabel + '</button>'
    + '<button type="button" class="fdok" data-fddone>完成</button></div>';
}

function optionHTML(value, label, note, count, on) {
  return '<button type="button" class="fdopt' + (on ? ' on' : '') + '" data-fdo="' + esc(String(value)) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
    + '<span class="fdcb" aria-hidden="true">' + (on ? '✓' : '') + '</span>'
    + '<span class="fdtx"><b>' + esc(label) + '</b>' + (note ? '<i>' + esc(note) + '</i>' : '') + '</span>'
    + (count != null ? '<span class="fdc">' + countText(count) + '</span>' : '')
    + '</button>';
}

function countryPanel() {
  const S = state.S, list = vocabList('country');
  if (!list.length) {
    return '<div class="fdempty">' + (state.vocabLoading ? '国家词表加载中…' : '暂时拿不到国家词表，稍后重试') + '</div>';
  }
  if (S.country.length === 1) return subdivisionPanel(S.country[0]);
  const q = query.country.trim().toLowerCase();
  const rows = list.slice().sort((a, b) => (b.jobs || 0) - (a.jobs || 0)).filter((row) => {
    if (!q) return true;
    return String(row.name || '').toLowerCase().indexOf(q) > -1
      || String(row.v).toLowerCase().indexOf(q) > -1
      || countryLabel(row.v).toLowerCase().indexOf(q) > -1;
  }).slice(0, q ? 60 : 18);
  const html = sectionHead('地区', '先选国家，再按州/省细分 · 数字是全库在招数')
    + '<div class="fdsearch-w"><input class="fdsearch" data-fdq="country" value="' + esc(query.country) + '" placeholder="搜索国家 / 地区" aria-label="搜索国家"></div>'
    + '<div class="fdlist">' + rows.map((row) => optionHTML(row.v, countryLabel(row.v), row.name, row.jobs, S.country.indexOf(row.v) > -1)).join('') + '</div>'
    + (S.country.length ? '<div class="fdhint">已选 ' + esc(countryLabel(S.country[0])) + '；点国家可替换，再选州/省。</div>' : '')
    + '<div class="fdpop-f"><button type="button" class="fdclear" data-fdclear>清空地区</button><button type="button" class="fdok" data-fddone>完成</button></div>';
  return html;
}

function subdivisionPanel(country) {
  const S = state.S;
  const all = subdivisionsOf(country);
  const q = query.state.trim().toLowerCase();
  const rows = all.filter((row) => {
    if (!q) return true;
    return String(row.name || '').toLowerCase().indexOf(q) > -1 || String(row.token || '').indexOf(q) > -1;
  });
  const selected = S.state.filter((v) => String(v).indexOf(country + ':') === 0);
  const body = all.length
    ? (rows.length
      ? rows.map((row) => optionHTML(row.v, row.name, '', null, S.state.indexOf(row.v) > -1)).join('')
      : '<div class="fdempty">没有匹配的州/省</div>')
    : '<div class="fdempty">这个国家暂时没有州/省词表；可以先用国家筛选，或换一个国家。</div>';
  return sectionHead(esc(countryLabel(country)), all.length + ' 个州/省 · 可多选')
    + '<button type="button" class="fdback" data-fdback>← 所有国家</button>'
    + '<div class="fdsearch-w"><input class="fdsearch" data-fdq="state" value="' + esc(query.state) + '" placeholder="搜索州 / 省" aria-label="搜索州或省"></div>'
    + '<div class="fdlist">' + optionHTML('__all__', '整个 ' + countryLabel(country), '不细分州/省', null, selected.length === 0) + body + '</div>'
    + '<div class="fdhint">按岗位地点文本匹配，没有写州/省的岗位不会出现在这里。</div>'
    + sectionFoot('清空地区');
}

function functionPanel() {
  const S = state.S, list = vocabList('func'), matched = resumeFunctions();
  const order = FUNC_ORDER.slice().sort((a, b) => {
    const am = matched.indexOf(a) > -1 ? 0 : 1, bm = matched.indexOf(b) > -1 ? 0 : 1;
    return am - bm || FUNC_ORDER.indexOf(a) - FUNC_ORDER.indexOf(b);
  });
  const rows = order.map((key) => {
    const count = facetJobs(list, key);
    const note = matched.indexOf(key) > -1 ? '与简历方向匹配' : '';
    return optionHTML(key, LABEL.func[key] || key, note, count, S.func.indexOf(key) > -1);
  }).join('');
  return sectionHead('岗位类型', '按岗位名称自动归类 · 与简历方向匹配的排在前面')
    + (matched.length ? '<div class="fdhint">已按你的简历方向标记 ' + matched.length + ' 类岗位。</div>' : '')
    + '<div class="fdlist">' + rows + '</div>'
    + '<div class="fdhint">这是服务端的 13 个职能大类，不是岗位标题原文；计数为预计算值，可能有少量滞后。</div>'
    + sectionFoot('清空岗位类型');
}

function bandPanel() {
  const S = state.S, list = vocabList('band');
  return sectionHead('经验要求', '服务端按岗位经验年限归档 · 可多选')
    + '<div class="fdlist">' + BAND_ORDER.map((key) => (
      optionHTML(key, LABEL.band[key] || key, BAND_NOTE[key], facetJobs(list, key), S.band.indexOf(key) > -1)
    )).join('') + '</div>'
    + '<div class="fdhint">没写经验年限的岗位不会被归入任何档位；计数为预计算值，可能有少量滞后。</div>'
    + sectionFoot('清空经验要求');
}

function kindPanel() {
  const S = state.S, list = vocabList('kind');
  return sectionHead('工作类型', '全职 / 实习 / 合同 / 兼职 · 可多选')
    + '<div class="fdlist">' + KIND_ORDER.map((key) => (
      optionHTML(key, LABEL.kind[key] || key, KIND_NOTE[key], facetJobs(list, key), S.kind.indexOf(key) > -1)
    )).join('') + '</div>'
    + sectionFoot('清空工作类型');
}

function postedPanel() {
  const S = state.S;
  return sectionHead('更新时间', '只看最近发布的岗位')
    + '<div class="fdlist">' + POSTED_ORDER.map((key) => (
      optionHTML(key, LABEL.posted[key] || key, '', null, S.posted === key)
    )).join('') + '</div>'
    + '<div class="fdpop-f"><button type="button" class="fdclear" data-fdclear>重置</button><button type="button" class="fdok" data-fddone>确定</button></div>';
}

function renderPanel() {
  const pop = popEl();
  if (!pop || !openKey) return;
  let html = '';
  if (openKey === 'location') html = countryPanel();
  else if (openKey === 'function') html = functionPanel();
  else if (openKey === 'experience') html = bandPanel();
  else if (openKey === 'kind') html = kindPanel();
  else if (openKey === 'posted') html = postedPanel();
  const scroll = pop.querySelector('.fdlist');
  const top = scroll ? scroll.scrollTop : 0;
  pop.innerHTML = html;
  const next = pop.querySelector('.fdlist');
  if (next) next.scrollTop = top;
}

function rerenderKeepOpen() {
  renderFDock();
  renderPanel();
  const pop = popEl();
  if (pop) pop.hidden = false;
  positionPanel();
}

function applyNow() {
  applyServerFilters();
  // 服务端筛选要 2–4s：先把条件 chip 与「清空」更新出来，列表等响应回来再换。
  renderFilterBar();
}

function applyDimension(st, value) {
  const S = state.S, d = DIM_BY_ST[st];
  if (!d) return;
  if (st === 'posted') {
    S.posted = value;
  } else if (d.multi) {
    const arr = S[st];
    const i = arr.indexOf(value);
    if (i > -1) arr.splice(i, 1); else arr.push(value);
  } else {
    S[st] = value;
  }
  S.auto = false;
  S.page = 1;
  S.shown = PER;
  S.foldOpen = {};
  applyNow();
  rerenderKeepOpen();
}

function setCountry(code) {
  const S = state.S;
  const prev = S.country[0] || '';
  S.country = code ? [code] : [];
  S.continent = [];
  if (prev !== code) S.state = [];
  S.auto = false;
  S.page = 1;
  S.shown = PER;
  S.foldOpen = {};
  applyNow();
  rerenderKeepOpen();
}

function clearKey(key) {
  const S = state.S;
  if (key === 'location') { S.country = []; S.state = []; }
  else if (key === 'function') S.func = [];
  else if (key === 'experience') S.band = [];
  else if (key === 'kind') S.kind = [];
  else if (key === 'posted') S.posted = '';
  S.auto = false;
  S.page = 1;
  S.shown = PER;
  S.foldOpen = {};
  applyNow();
  rerenderKeepOpen();
}

function onClick(e) {
  const trigger = e.target.closest('[data-fd]');
  if (trigger) { e.preventDefault(); openPanel(trigger.dataset.fd); return; }
  if (e.target.closest('[data-fdclose]')) { closePanel(); return; }
  if (e.target.closest('[data-fddone]')) { closePanel(); return; }
  if (e.target.closest('[data-fdclear]')) {
    if (openKey) clearKey(openKey);
    return;
  }
  if (e.target.closest('[data-fdback]')) {
    state.S.country = [];
    state.S.state = [];
    applyNow();
    query.country = '';
    rerenderKeepOpen();
    return;
  }
  const opt = e.target.closest('[data-fdo]');
  if (opt) {
    const value = opt.dataset.fdo;
    if (openKey === 'location') {
      if (value === '__all__') {
        state.S.state = [];
        state.S.auto = false;
        state.S.shown = PER;
        state.S.foldOpen = {};
        applyNow();
        rerenderKeepOpen();
      } else if (String(value).indexOf(':') > -1) {
        applyDimension('state', value);
      } else {
        setCountry(value);
      }
      return;
    }
    const dim = openKey === 'function' ? 'func' : openKey === 'experience' ? 'band' : openKey === 'kind' ? 'kind' : 'posted';
    applyDimension(dim, value);
    return;
  }
}

function onInput(e) {
  const input = e.target.closest('[data-fdq]');
  if (!input) return;
  query[input.dataset.fdq] = input.value;
  renderPanel();
  const next = popEl() && popEl().querySelector('[data-fdq="' + input.dataset.fdq + '"]');
  if (next) {
    next.focus({ preventScroll: true });
    try { next.setSelectionRange(next.value.length, next.value.length); } catch (err) {}
  }
}

function onDocClick(e) {
  if (!openKey) return;
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  if (path.some((node) => node && (node.id === 'fdock' || node.id === 'fdPop'))) return;
  if (e.target.closest && e.target.closest('#fdock')) return;
  closePanel();
}

function onKey(e) {
  if (e.key === 'Escape' && openKey) { e.preventDefault(); closePanel(); }
}

export function initFilterDock() {
  if (bound) return;
  bound = true;
  renderFDock();
  const dock = $('#fdock');
  if (dock) {
    dock.addEventListener('click', onClick);
    dock.addEventListener('input', onInput);
  }
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { if (openKey) positionPanel(); });
}

hooks.renderFilterDock = renderFDock;
