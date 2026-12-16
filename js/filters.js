// Job list filtering, filter drawer/chips/sliders, URL hash sync, and server query dispatch.
import {
  state, hooks, DIMS, DIM_BY_ST, ALLOWED, PAY_MAX, PAY_STEP,
  setJobs, loadVocab, vocabList, countryLabel, dimText, selectedOf,
  buildDims, resetList, normalizeSelection, relaxAutoFilters,
  visibleTotal, payRangeText,
} from './state.js';
import { $, key, esc, toast, syncSearchUI } from './ui.js';
import { inQueue, isSaved, isOpt } from './queue.js';

let popFor = null;

export function getPopFor() { return popFor; }
export function setPopFor(val) { popFor = val; }

export function baseList() {
  let list = state.jobs.slice();
  if (state.S.tab === 'saved') list = list.filter((j) => isSaved(key(j)));
  return list;
}

export function hasSkill(j, list) {
  const sk = j.skills || [];
  for (let i = 0; i < sk.length; i++) {
    if (list.indexOf(sk[i]) > -1) return true;
  }
  return false;
}

function payHit(j) {
  const S = state.S;
  if (!S.payMin && !S.payMax) return true;
  if (!j.pay) return false;
  if (S.payMin && j.pay < S.payMin) return false;
  if (S.payMax && j.pay > S.payMax) return false;
  return true;
}

function looseOk(j, dim) {
  if (!state.S.loose) return false;
  if (dim === 'pay') return !j.pay;
  return false;
}

// Structural dimensions are filtered on the server; client-side keeps only skills & salary range.
export function matchJob(j) {
  const S = state.S;
  if (S.skills.length && !hasSkill(j, S.skills)) return false;
  if ((S.payMin || S.payMax) && !payHit(j) && !looseOk(j, 'pay')) return false;
  return true;
}

export function matchQuery(j) {
  const q = state.S.q.trim().toLowerCase();
  if (!q) return true;
  if (window.LXR && window.LXR.query && String(window.LXR.query).trim().toLowerCase() === q) return true;
  const hay = j.title + ' ' + j.c + ' ' + j.city + ' ' + j.ind + ' ' + (j.skills || []).join(' ');
  return hay.toLowerCase().indexOf(q) > -1;
}

export function jobFiltered() {
  const S = state.S;
  let l = baseList().filter(matchQuery).filter(matchJob);
  l = l.filter((j) => {
    const k = key(j);
    return !state.offJobs.has(k) || isSaved(k) || isOpt(k) || inQueue('ats', k) || inQueue('mock', k);
  });
  if (S.sort === 'new') l.sort((a, b) => a.ago - b.ago);
  if (S.sort === 'fresh') l.sort((a, b) => (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || a.ago - b.ago);
  if (S.sort === 'pay') l.sort((a, b) => (b.pay || -1) - (a.pay || -1));
  l.sort((a, b) => (state.offJobs.has(key(a)) ? 1 : 0) - (state.offJobs.has(key(b)) ? 1 : 0));
  return l;
}

export function activeFilters() {
  const S = state.S;
  const out = [];
  DIMS.forEach((d) => {
    selectedOf(d).forEach((v) => {
      out.push({ f: d.st, v, g: d.chip, t: dimText(d, v) });
    });
  });
  if (S.payMin || S.payMax) out.push({ f: 'payRange', v: '1', g: '薪资', t: payRangeText() });
  return out;
}

export function renderAutoBar() {
  const bar = $('#autoBar');
  if (!bar) return;
  const S = state.S;
  const l = jobFiltered();
  bar.hidden = !S.auto;
  if (!S.auto) return;
  const n = visibleTotal(l.length);
  $('#autoTxt').textContent = '已按简历预填，可修改/清除 · 命中 ' + n + ' 个岗位';
  const parts = [];
  DIMS.forEach((d) => {
    selectedOf(d).forEach((v) => { parts.push(dimText(d, v)); });
  });
  if (S.payMin || S.payMax) parts.push(payRangeText());
  $('#autoSub').innerHTML = parts.map((p) => '<i>' + esc(p) + '</i>').join('');
}

export function renderFilterBar(total) {
  const box = $('#fchips');
  if (!box) return;
  const list = activeFilters(), MAX = state.S.chipsAll ? 99 : 4;
  const shown = list.slice(0, MAX), rest = list.length - shown.length;
  let html = shown.map((a) => (
    '<button type="button" class="fchip" data-frm="' + a.f + '" data-fv="' + esc(String(a.v)) + '">'
    + '<b>' + a.g + '</b>' + esc(a.t) + '<i class="x">×</i></button>'
  )).join('');
  if (rest > 0) html += '<button type="button" class="fmore" id="fMore">+' + rest + '</button>';
  else if (state.S.chipsAll && list.length > 4) html += '<button type="button" class="fmore" id="fMore">收起</button>';
  if (!list.length) {
    const n = (typeof total === 'number') ? total : state.jobs.length;
    html = '<span class="fempty">' + (n > 0 ? '还没加条件 · 先看全部 ' + n + ' 个岗位' : '还没加条件') + '</span>';
  }
  box.innerHTML = html;
  const r = $('#resetAll'); if (r) r.hidden = !list.length;
  // #fCnt 是「更多筛选」上的角标，由 filter-dock 按抽屉内的维度统计；
  // 这里改了会两个模块互相覆盖。
}

export function syncVisaUI() {
  const on = state.S.sponsor === 'supported' || state.S.sponsor === 'yes' || state.S.sponsor === 'explicit';
  const b = $('#visaFriendly');
  if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  const s = $('#swVisaOnly');
  if (s) { s.classList.toggle('on', on); s.setAttribute('aria-pressed', on ? 'true' : 'false'); }
}

export function setVisa(on) {
  const S = state.S;
  S.sponsor = on ? 'supported' : '';
  S.auto = false;
  if (hooks.markPrefillTouched) hooks.markPrefillTouched();
  S.page = 1;
  syncVisaUI();
  if (window.LXR && window.LXR.filterJobs) applyServerFilters();
  else hooks.renderJobs();
  if ($('#fdrawer') && $('#fdrawer').classList.contains('on')) renderFilterBody();
}

function fOptHTML(field, val, txt, count, on, extra) {
  const noCount = count === null;
  const disabled = !noCount && !count && !on;
  return '<button type="button" class="fopt' + (on ? ' on' : '') + '" data-fs="' + field + '" data-fv="' + esc(String(val)) + '"'
    + (disabled ? ' disabled' : '') + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(txt)
    + (noCount ? '' : '<b>' + count + (extra ? '<i>+' + extra + '</i>' : '') + '</b>') + '</button>';
}

function fSecHTML(title, en, inner, hint) {
  return '<div class="fsec"><div class="fsec-h"><h4>' + title + '</h4><span>' + en + '</span></div><div class="fgrid">' + inner + '</div>'
    + (hint ? '<div class="fhint">' + hint + '</div>' : '') + '</div>';
}

function rangeHTML(kind, max, step, lo, hi, loLabel, hiLabel) {
  const hv = hi ? hi : max;
  return '<div class="frtrack" data-frtrack="' + kind + '">'
    + '<div class="frfill" style="left:' + (lo / max * 100) + '%;right:' + (100 - hv / max * 100) + '%"></div>'
    + '<input class="frin" type="range" data-rng="' + kind + '" data-part="lo" min="0" max="' + max + '" step="' + step + '" value="' + lo + '" aria-label="' + loLabel + '">'
    + '<input class="frin" type="range" data-rng="' + kind + '" data-part="hi" min="0" max="' + max + '" step="' + step + '" value="' + hv + '" aria-label="' + hiLabel + '">'
    + '</div>';
}

export function syncRange(kind, wrap) {
  const box = wrap || $('[data-frtrack="' + kind + '"]');
  if (!box) return;
  const a = box.querySelector('[data-part="lo"]'), b = box.querySelector('[data-part="hi"]');
  if (!a || !b) return;
  const max = Number(a.max), step = Number(a.step) || 1;
  let lo = Math.round(Number(a.value) / step) * step, hi = Math.round(Number(b.value) / step) * step;
  if (hi > max) hi = max;
  if (hi < max && hi - lo < step) {
    if (document.activeElement === a) { hi = Math.min(max, lo + step); b.value = hi; }
    else { lo = Math.max(0, hi - step); a.value = lo; }
  }
  if (kind === 'pay') { state.S.payMin = lo; state.S.payMax = (hi >= max) ? 0 : hi; }
  const f = box.querySelector('.frfill');
  if (f) { f.style.left = (lo / max * 100) + '%'; f.style.right = (100 - hi / max * 100) + '%'; }
  const out = document.getElementById('payOut');
  if (out) out.textContent = payRangeText();
  const c = $('#fCount'); if (c) c.textContent = visibleTotal(jobFiltered().length);
  hooks.renderJobs();
}

function dimOptions(d) {
  if (d.st === 'sponsor') {
    const raw = vocabList('sponsor');
    const yesEntry = raw.find((o) => o.v === 'yes');
    const yesCount = yesEntry ? yesEntry.jobs : null;
    return [
      { v: 'supported', jobs: null },
      { v: 'explicit', jobs: yesCount },
      { v: 'exclude_no', jobs: null },
    ];
  }
  let list = vocabList(d.voc);
  if (list.length) {
    if (d.st === 'mode' || d.st === 'band') list = list.filter((o) => o.v !== 'unknown');
    if (list.length) return list;
  }
  if (d.st === 'posted') return ALLOWED.posted.map((v) => ({ v, jobs: null }));
  if (ALLOWED[d.st]) return ALLOWED[d.st].map((v) => ({ v, jobs: null }));
  return [];
}

function dimSectionHTML(d) {
  const opts = dimOptions(d);
  if (!opts.length) {
    const wait = state.vocabLoading ? '服务端词表加载中…' : '服务端词表暂时拿不到，稍后重试';
    return fSecHTML(d.title, d.en, '<div class="fhint">' + wait + '</div>', d.hint);
  }
  if (d.st === 'country') {
    const all = opts.slice().sort((a, b) => (b.jobs || 0) - (a.jobs || 0));
    const sel = state.S.country;
    const list = state.S.moreCountry ? all : all.filter((o, i) => i < 12 || sel.indexOf(o.v) > -1);
    let inner = list.map((o) => fOptHTML('country', o.v, countryLabel(o.v), o.jobs, sel.indexOf(o.v) > -1)).join('');
    if (all.length > list.length) {
      inner += '<button type="button" class="fmore" data-morecountry>显示全部 ' + all.length + ' 个国家</button>';
    } else if (state.S.moreCountry && all.length > 12) {
      inner += '<button type="button" class="fmore" data-morecountry>收起国家</button>';
    }
    return fSecHTML(d.title, d.en, inner, d.hint);
  }
  return fSecHTML(d.title, d.en, opts.map((o) => (
    fOptHTML(d.st, o.v, dimText(d, o.v), o.jobs, selectedOf(d).indexOf(o.v) > -1)
  )).join(''), d.hint);
}

export function renderFilterBody() {
  const body = $('#fBody');
  if (!body) return;
  const S = state.S, FL = state.fl;
  loadVocab();
  let html = '';
  html += '<div class="floose">'
    + '<div class="tx"><b>未公开薪资的岗位也展示</b><span>没写薪资的岗位先留着、排到列表底部；结构维度以服务端返回为准，前端不改写</span></div>'
    + '<button type="button" class="flsw' + (S.loose ? ' on' : '') + '" data-loose aria-pressed="' + (S.loose ? 'true' : 'false') + '" aria-label="缺字段的岗位也展示"><i></i></button>'
    + '</div>';
  ['continent', 'sponsor', 'mode'].forEach((k) => {
    const d = DIM_BY_ST[k];
    if (d && !d.hidden) html += dimSectionHTML(d);
  });
  if (Object.keys(FL.skills).length) {
    html += fSecHTML('技能', 'SKILLS', Object.keys(FL.skills).map((v) => {
      const n = baseList().filter((j) => hasSkill(j, [v])).length;
      return fOptHTML('skills', v, FL.skills[v], n, S.skills.indexOf(v) > -1);
    }).join(''), '只在已加载的岗位里过滤 · 可多选');
  }
  html += '<div class="fsec">'
    + '<div class="frhead"><h4>年薪区间</h4><span>SALARY</span><b id="payOut">' + payRangeText() + '</b></div>'
    + rangeHTML('pay', PAY_MAX, PAY_STEP, S.payMin, S.payMax, '年薪下限', '年薪上限')
    + '<div class="frscale"><span>$0</span><span>$200K</span><span>不限上限</span></div>'
    + '<div class="fhint">两端可拖 · 最右＝不限上限；只在已加载的岗位里过滤</div>'
    + '</div>';
  body.innerHTML = html;
  const c = $('#fCount');
  if (c) c.textContent = visibleTotal(jobFiltered().length);
}

export function toggleFilter(field, raw) {
  const S = state.S;
  S.auto = false;
  if (hooks.markPrefillTouched) hooks.markPrefillTouched();
  if (field === 'loose') {
    S.loose = !S.loose;
    hooks.renderJobs();
  } else if (field === 'payRange') {
    S.payMin = 0; S.payMax = 0;
    hooks.renderJobs();
  } else if (field === 'visa') {
    setVisa(false);
    return;
  } else if (DIM_BY_ST[field]) {
    const d = DIM_BY_ST[field];
    if (d.multi) {
      const arr = S[field];
      const i = arr.indexOf(raw);
      if (i > -1) arr.splice(i, 1); else arr.push(raw);
    } else {
      S[field] = (S[field] === raw) ? '' : raw;
    }
    if (field === 'continent' && S.continent.length) S.country = [];
    if (field === 'country' && S.country.length) {
      S.continent = [];
      S.state = S.state.filter((v) => String(v).indexOf(S.country[0] + ':') === 0);
    }
    if (field === 'state') S.countryLoose = false;
    if (field === 'sponsor') syncVisaUI();
    S.page = 1;
    if (d.server) applyServerFilters(); else hooks.renderJobs();
  } else {
    hooks.renderJobs();
  }
  hooks.renderFilterDock();
  if ($('#fdrawer') && $('#fdrawer').classList.contains('on')) renderFilterBody();
}

export function syncFilterMode() {
  const d = $('#fdrawer');
  if (!d) return;
  const p = d.querySelector('.fpanel');
  d.setAttribute('aria-hidden', d.classList.contains('on') ? 'false' : 'true');
  if (p) { p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); }
}

export function openFilters() {
  renderFilterBody();
  const d = $('#fdrawer');
  if (!d) return;
  const b = $('#fBody'); if (b) b.scrollTop = 0;
  d.classList.add('on');
  d.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

export function closeFilters() {
  const d = $('#fdrawer');
  if (!d) return;
  d.classList.remove('on');
  d.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

export function clearFilters(keepQuery) {
  const S = state.S;
  DIMS.forEach((d) => { S[d.st] = d.multi ? [] : ''; });
  S.payMin = 0; S.payMax = 0; S.auto = false; S.countryLoose = false;
  if (hooks.markPrefillTouched) hooks.markPrefillTouched();
  S.shown = 20; S.foldOpen = {};
  syncVisaUI();
  if (!keepQuery) { S.q = ''; const qi = $('#q'); if (qi) qi.value = ''; }
  syncSearchUI();
  S.page = 1;
  applyServerFilters();
  hooks.renderFilterDock();
  if ($('#fdrawer').classList.contains('on')) renderFilterBody();
}

export function openPop(chip) {
  const f = chip.dataset.f, pop = $('#pop'), r = chip.getBoundingClientRect();
  const FL = state.fl, JOBS = state.jobs, S = state.S;
  popFor = f;
  const keys = Object.keys(FL[f]);
  const counts = {};
  JOBS.forEach((j) => { counts[j[f]] = (counts[j[f]] || 0) + 1; });
  const opts = keys.map((v) => (
    '<button data-opt="' + v + '" class="' + (S[f] === v ? 'on' : '') + '">' + FL[f][v] + '<span class="c">' + (counts[v] || 0) + '</span></button>'
  )).join('');
  pop.innerHTML = '<button data-opt="" class="' + (!S[f] ? 'on' : '') + '">全部<span class="c">' + JOBS.length + '</span></button><div class="sep"></div><div class="poplist">' + opts + '</div>';
  pop.classList.add('on');

  const w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.max(12, Math.min(Math.round(r.left), window.innerWidth - w - 12));
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 10) top = Math.max(10, r.top - h - 6);
  pop.style.left = left + 'px';
  pop.style.top = Math.max(10, Math.min(top, window.innerHeight - h - 10)) + 'px';

  const lst = pop.querySelector('.poplist');
  const sel = lst && lst.querySelector('button.on');
  if (lst && sel) lst.scrollTop = Math.max(0, sel.offsetTop - 68);
}

export function serverParams() {
  const S = state.S;
  const out = { search: S.q.trim(), sponsorship: '', posted: '' };
  DIMS.forEach((d) => {
    if (!d.server || !d.param) return;
    if (d.st === 'continent' && S.country.length) return;
    if (d.multi) out[d.param] = selectedOf(d).slice();
    else out[d.param] = S[d.st] || '';
  });
  out.sponsorship = S.sponsor || '';
  out.posted = S.posted || '';
  return out;
}

export function jobsHash() {
  const S = state.S;
  const parts = [];
  const q = S.q.trim();
  if (q) parts.push('q=' + encodeURIComponent(q));
  DIMS.forEach((d) => {
    selectedOf(d).forEach((v) => { parts.push(d.hash + '=' + encodeURIComponent(v)); });
  });
  if (S.payMin) parts.push('payMin=' + S.payMin);
  if (S.payMax) parts.push('payMax=' + S.payMax);
  return '#jobs' + (parts.length ? '?' + parts.join('&') : '');
}

export function writeJobsHash() {
  if (!state.booted || state.view !== 'jobs') return;
  const h = jobsHash();
  if (location.hash === h) return;
  try { history.replaceState(null, '', h); } catch (e) {}
}

export function parseJobsHash() {
  const raw = location.hash.replace(/^#/, '');
  if (raw.indexOf('jobs?') !== 0) return null;
  const input = {};
  raw.slice(5).split('&').forEach((kv) => {
    if (!kv) return;
    const at = kv.indexOf('=');
    const k = decodeURIComponent(at < 0 ? kv : kv.slice(0, at));
    const v = at < 0 ? '' : decodeURIComponent(kv.slice(at + 1));
    if (!k) return;
    (input[k] = input[k] || []).push(v);
  });
  return input;
}

export function applyHashFilters(input) {
  const S = state.S;
  DIMS.forEach((d) => { S[d.st] = d.multi ? [] : ''; });
  DIMS.forEach((d) => {
    const vals = input[d.hash];
    if (!vals || !vals.length) return;
    if (d.multi) S[d.st] = vals.slice();
    else S[d.st] = vals[0];
  });
  S.q = (input.q && input.q[0]) || '';
  S.payMin = Math.max(0, Number(input.payMin && input.payMin[0]) || 0);
  S.payMax = Math.max(0, Number(input.payMax && input.payMax[0]) || 0);
  normalizeSelection();
  S.auto = false;
  const qi = $('#q'); if (qi) qi.value = S.q;
  syncSearchUI();
  syncVisaUI();
}

export function applyServerFilters() {
  if (!window.LXR || !window.LXR.filterJobs) { hooks.renderJobs(); return; }
  const seq = ++state.searchSeq;
  const rows = $('#rows');
  if (rows) rows.style.opacity = '0.45';
  state.serverFilterPending += 1;
  window.LXR.filterJobs(serverParams()).then((result) => {
    state.serverFilterPending = Math.max(0, state.serverFilterPending - 1);
    if (seq !== state.searchSeq) return;
    if (state.S.auto && result.jobs && !result.jobs.length && relaxAutoFilters()) {
      applyServerFilters();
      return;
    }
    setJobs(result.jobs);
    buildDims();
    resetList();
    if (rows) rows.style.opacity = '';
    hooks.renderJobs();
    if ($('#fdrawer').classList.contains('on')) renderFilterBody();
  }).catch((err) => {
    state.serverFilterPending = Math.max(0, state.serverFilterPending - 1);
    if (seq !== state.searchSeq) return;
    if (rows) rows.style.opacity = '';
    if (err && err.name === 'AbortError') return;
    toast('筛选失败，请稍后重试');
  });
}
