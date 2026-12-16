// Six job filters rendered as anchored popovers: location (country →
// subdivision), function, experience band, work model, salary, and sponsorship.
import {
  state, hooks, DIM_BY_ST, PER, LABEL,
  loadVocab, vocabList, countryLabel, subdivisionsOf, subdivisionLabel, dimText, payRangeText,
} from './state.js';
import { $, esc } from './ui.js';
import { applyServerFilters, clearFilters, syncVisaUI, renderFilterBar } from './filters.js';
import { fnFromRoles } from './me.js';

const FUNC_ORDER = ['engineering', 'data', 'product_design', 'marketing', 'sales', 'operations', 'finance', 'healthcare', 'education', 'legal', 'hr', 'trades', 'admin'];
const BAND_ORDER = ['0-1', '2', '3-4', '5-7', '8+'];
const MODE_ORDER = ['hybrid', 'remote', 'onsite'];
const PAY_OPTIONS = [
  { v: '0', label: '不限薪资', note: '不限制薪资范围' },
  { v: '50', label: '$50K+', note: '年薪折算 ≥ $50K' },
  { v: '80', label: '$80K+', note: '年薪折算 ≥ $80K' },
  { v: '100', label: '$100K+', note: '年薪折算 ≥ $100K' },
  { v: '150', label: '$150K+', note: '年薪折算 ≥ $150K' },
  { v: '200', label: '$200K+', note: '年薪折算 ≥ $200K' },
];
const SPONSOR_OPTIONS = [
  { v: '', label: '不限', note: '不按签证赞助筛选' },
  { v: 'supported', label: '支持 Sponsor', note: '岗位明示支持，或企业有官方签证赞助历史' },
  { v: 'explicit', label: '仅岗位明示支持', note: '只保留 JD 里明确写出支持赞助的岗位' },
];
const BAND_NOTE = {
  '0-1': '应届 / 初级 · 0–1 年',
  '2': '2 年经验',
  '3-4': '3–4 年经验',
  '5-7': '5–7 年经验',
  '8+': '8 年以上',
};
const MODE_NOTE = {
  remote: '完全远程办公',
  hybrid: '每周部分时间到岗',
  onsite: '每周到岗办公',
};

const ICON = {
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21.2c4.2-4.5 7-8.2 7-11.6a7 7 0 1 0-14 0c0 3.4 2.8 7.1 7 11.6Z"/><circle cx="12" cy="9.6" r="2.6"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.4" y="3.4" width="7" height="7" rx="2"/><rect x="13.6" y="3.4" width="7" height="7" rx="2"/><rect x="3.4" y="13.6" width="7" height="7" rx="2"/><rect x="13.6" y="13.6" width="7" height="7" rx="2"/></svg>',
  cap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 8.6 12 4.2l9.4 4.4L12 13 2.6 8.6Z"/><path d="M6.6 10.8V15c0 1.6 2.4 2.8 5.4 2.8s5.4-1.2 5.4-2.8v-4.2"/><path d="M21.4 8.6v4.4"/></svg>',
  brief: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.8" y="7.2" width="18.4" height="13" rx="2.6"/><path d="M9 7.2V5.6A1.6 1.6 0 0 1 10.6 4h2.8A1.6 1.6 0 0 1 15 5.6v1.6"/><path d="M2.8 12.4h18.4"/></svg>',
  pay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6.4" width="19" height="11.2" rx="2.6"/><circle cx="12" cy="12" r="2.5"/><path d="M6.2 9.4v5.2M17.8 9.4v5.2"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.6 6v5.6c0 4.3 3 7.3 7.4 9.4 4.4-2.1 7.4-5.1 7.4-9.4V6L12 3Z"/><path d="m8.9 12 2.2 2.2 4-4.4"/></svg>',
};

let openKey = '';
let query = { country: '', state: '' };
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
  if (key === 'mode') return S.mode.length;
  if (key === 'pay') return (S.payMin || S.payMax) ? 1 : 0;
  if (key === 'sponsor') return S.sponsor ? 1 : 0;
  return 0;
}

function summaryOf(key) {
  const S = state.S;
  if (key === 'location') {
    if (!S.country.length) return '全部地区';
    const base = countryLabel(S.country[0]);
    if (!S.state.length) return base + ' · 全部地区';
    const first = subdivisionLabel(S.state[0]);
    return base + ' · ' + (S.state.length > 1 ? first + ' 等 ' + S.state.length + ' 个' : first);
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
  if (key === 'mode') {
    if (!S.mode.length) return '全部形式';
    const first = dimText(DIM_BY_ST.mode, S.mode[0]);
    return S.mode.length > 1 ? first + ' 等 ' + S.mode.length + ' 项' : first;
  }
  if (key === 'pay') {
    return (S.payMin || S.payMax) ? payRangeText() : '不限薪资';
  }
  if (key === 'sponsor') {
    return S.sponsor ? (LABEL.sponsor[S.sponsor] || S.sponsor) : '不限';
  }
  return '';
}

const TRIGGERS = [
  { key: 'location', label: '地区', icon: 'pin' },
  { key: 'function', label: '岗位类型', icon: 'grid' },
  { key: 'experience', label: '经验要求', icon: 'cap' },
  { key: 'mode', label: '工作形式', icon: 'brief' },
  { key: 'pay', label: '薪资范围', icon: 'pay' },
  { key: 'sponsor', label: '签证支持', icon: 'shield' },
];

function triggerHTML(t) {
  const n = activeCount(t.key);
  return '<button type="button" class="fdbtn' + (n ? ' on' : '') + '" data-fd="' + t.key + '" '
    + 'aria-expanded="' + (openKey === t.key ? 'true' : 'false') + '" aria-haspopup="dialog">'
    + '<span class="fdic" aria-hidden="true">' + (ICON[t.icon] || '') + '</span>'
    + '<span class="fdtx"><span class="fdbtn-label">' + t.label + '</span>'
    + '<b>' + esc(summaryOf(t.key)) + '</b></span>'
    + (n ? '<i class="fdn">' + n + '</i>' : '')
    + '<svg class="fdcaret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
    + '</button>';
}

export function renderFDock() {
  const row = $('#fdockRow');
  if (!row) return;
  row.innerHTML = TRIGGERS.map(triggerHTML).join('');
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
  query = { country: '', state: '' };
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
  return sectionHead('地区', '先选国家，再按州/省细分 · 数字是全库在招数')
    + '<div class="fdsearch-w"><input class="fdsearch" data-fdq="country" value="' + esc(query.country) + '" placeholder="搜索国家 / 地区" aria-label="搜索国家"></div>'
    + '<div class="fdlist">' + rows.map((row) => optionHTML(row.v, countryLabel(row.v), row.name, row.jobs, S.country.indexOf(row.v) > -1)).join('') + '</div>'
    + (S.country.length ? '<div class="fdhint">已选 ' + esc(countryLabel(S.country[0])) + '；点国家可替换，再选州/省。</div>' : '')
    + '<div class="fdpop-f"><button type="button" class="fdclear" data-fdclear>清空地区</button><button type="button" class="fdok" data-fddone>完成</button></div>';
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

function modePanel() {
  const S = state.S, list = vocabList('mode');
  return sectionHead('工作形式', '远程 / 混合办公 / 线下办公 · 可多选')
    + '<div class="fdlist">' + MODE_ORDER.map((key) => (
      optionHTML(key, LABEL.mode[key] || key, MODE_NOTE[key], facetJobs(list, key), S.mode.indexOf(key) > -1)
    )).join('') + '</div>'
    + '<div class="fdhint">服务端把「未标注」当作没有该字段，不列为可选值。</div>'
    + sectionFoot('清空工作形式');
}

function payPanel() {
  const S = state.S;
  const cur = String(S.payMin || 0);
  return sectionHead('薪资范围', '按已加载岗位的薪资折算下限筛选 · 单选')
    + '<div class="fdlist">' + PAY_OPTIONS.map((o) => (
      optionHTML(o.v, o.label, o.note, null, cur === o.v)
    )).join('') + '</div>'
    + '<div class="fdhint">薪资来自岗位公开信息，不同币种按原数折算；没有薪资的岗位在设置了范围后会被排除。</div>'
    + sectionFoot('清空薪资');
}

function sponsorPanel() {
  const S = state.S;
  return sectionHead('签证支持', '按岗位明示或企业官方赞助记录筛选 · 单选')
    + '<div class="fdlist">' + SPONSOR_OPTIONS.map((o) => (
      optionHTML(o.v, o.label, o.note, null, (S.sponsor || '') === o.v)
    )).join('') + '</div>'
    + '<div class="fdhint">「支持 Sponsor」含企业官方历史记录（如 USCIS H-1B、UK 持牌雇主），投递前仍建议向企业确认。</div>'
    + sectionFoot('清空签证支持');
}

function renderPanel() {
  const pop = popEl();
  if (!pop || !openKey) return;
  let html = '';
  if (openKey === 'location') html = countryPanel();
  else if (openKey === 'function') html = functionPanel();
  else if (openKey === 'experience') html = bandPanel();
  else if (openKey === 'mode') html = modePanel();
  else if (openKey === 'pay') html = payPanel();
  else if (openKey === 'sponsor') html = sponsorPanel();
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

function applyLocal() {
  hooks.renderJobs();
  renderFilterBar();
}

function applyDimension(st, value) {
  const S = state.S, d = DIM_BY_ST[st];
  if (!d) return;
  if (d.multi) {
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
  if (st === 'sponsor') syncVisaUI();
  if (d.server) applyNow(); else applyLocal();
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
  else if (key === 'mode') S.mode = [];
  else if (key === 'pay') { S.payMin = 0; S.payMax = 0; }
  else if (key === 'sponsor') { S.sponsor = ''; syncVisaUI(); }
  S.auto = false;
  S.page = 1;
  S.shown = PER;
  S.foldOpen = {};
  if (key === 'pay') applyLocal(); else applyNow();
  rerenderKeepOpen();
}

function onClick(e) {
  const reset = e.target.closest('#fdReset');
  if (reset) {
    closePanel();
    clearFilters(false);
    return;
  }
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
        state.S.page = 1;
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
    if (openKey === 'mode') { applyDimension('mode', value); return; }
    if (openKey === 'pay') {
      const S = state.S;
      const next = Math.max(0, parseInt(value, 10) || 0);
      S.payMin = (S.payMin === next && next !== 0) ? 0 : next;
      S.payMax = 0;
      S.auto = false;
      S.page = 1;
      S.shown = PER;
      S.foldOpen = {};
      applyLocal();
      rerenderKeepOpen();
      return;
    }
    if (openKey === 'sponsor') {
      const S = state.S;
      const next = value || '';
      S.sponsor = next && S.sponsor === next ? '' : next;
      S.auto = false;
      S.page = 1;
      S.shown = PER;
      S.foldOpen = {};
      syncVisaUI();
      applyNow();
      rerenderKeepOpen();
      return;
    }
    const dim = openKey === 'function' ? 'func' : openKey === 'experience' ? 'band' : '';
    if (dim) applyDimension(dim, value);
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
