// Job list filtering, chips, URL hash sync, and server query dispatch.
import {
  state, hooks, DIMS, DIM_BY_ST, SORTS,
  setJobs, dimText, selectedOf, serverSortOf,
  buildDims, resetList, normalizeSelection, relaxAutoFilters,
  visibleTotal, payRangeText, expRangeText, isContiguousBands,
} from './state.js';
import { $, key, esc, toast, syncSearchUI } from './ui.js';
import { inQueue, isSaved, isOpt } from './queue.js';
import { t, fmtNum } from './i18n-mod.js';
import { domainSelectionInfo, skillDisplayLabel } from './filter-specialty.js';

export function baseList() {
  if (state.S.tab !== 'saved') return state.jobs.slice();
  const seenIds = new Set();
  const seenKeys = new Set();
  const out = [];
  const pushIfSaved = (j) => {
    if (!j || !j.title) return;
    const k = key(j);
    if (!isSaved(k)) return;
    const jid = j.id ? String(j.id) : '';
    if (jid && seenIds.has(jid)) return;
    if (seenKeys.has(k)) return;
    if (jid) seenIds.add(jid);
    seenKeys.add(k);
    out.push(j);
  };
  (state.favoriteJobs || []).forEach(pushIfSaved);
  (state.jobs || []).forEach(pushIfSaved);
  Object.values(state.matchCards || {}).forEach(pushIfSaved);
  return out;
}

export function hasSkill(j, list) {
  const sk = j.skills || [];
  if (!sk.length || !list.length) return false;
  const want = new Set(list.map((v) => String(v || '').trim().toLowerCase()));
  for (let i = 0; i < sk.length; i++) {
    if (want.has(String(sk[i] || '').trim().toLowerCase())) return true;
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

// All structural dimensions, track, salary, skills, perks, languages & cohort are filtered on the server;
// client-side matching only narrows the local Bookmarks tab.
export function matchJob(j) {
  const S = state.S;
  if (S.tab === 'saved') {
    if (S.skills.length && !hasSkill(j, S.skills)) return false;
    if ((S.payMin || S.payMax) && !payHit(j) && !looseOk(j, 'pay')) return false;
  }
  return true;
}

export function matchQuery(j) {
  const q = state.S.q.trim().toLowerCase();
  if (!q) return true;
  if (state.S.tab !== 'saved' && window.LXR && window.LXR.query && String(window.LXR.query).trim().toLowerCase() === q) return true;
  const hay = j.title + ' ' + j.c + ' ' + j.city + ' ' + j.ind + ' ' + (j.skills || []).join(' ');
  return hay.toLowerCase().indexOf(q) > -1;
}

function postedRank(j) {
  if (!j) return { has: 0, ts: -Infinity, ago: Infinity };
  if (typeof j.postedTs === 'number' && Number.isFinite(j.postedTs)) {
    return { has: 2, ts: j.postedTs, ago: j.ago > 0 ? j.ago : Infinity };
  }
  if (j.postedAt) {
    const ts = Date.parse(j.postedAt);
    if (Number.isFinite(ts)) return { has: 2, ts, ago: j.ago > 0 ? j.ago : Infinity };
  }
  if (typeof j.ago === 'number' && Number.isFinite(j.ago) && j.ago > 0) {
    return { has: 1, ts: -Infinity, ago: j.ago };
  }
  return { has: 0, ts: -Infinity, ago: Infinity };
}

export function compareByNewest(a, b) {
  const ra = postedRank(a);
  const rb = postedRank(b);
  if (ra.has === 2 && rb.has === 2) return rb.ts - ra.ts;
  if (ra.has === 0 && rb.has === 0) return 0;
  if (ra.has === 0) return 1;
  if (rb.has === 0) return -1;
  return ra.ago - rb.ago;
}

export function sortJobsList(list, sort) {
  if (sort === 'new') {
    list.sort(compareByNewest);
  } else if (sort === 'fresh') {
    list.sort((a, b) => ((b.fresh ? 1 : 0) - (a.fresh ? 1 : 0)) || compareByNewest(a, b));
  } else if (sort === 'pay') {
    list.sort((a, b) => ((b.pay || -1) - (a.pay || -1)) || compareByNewest(a, b));
  }
  list.sort((a, b) => (state.offJobs.has(key(a)) ? 1 : 0) - (state.offJobs.has(key(b)) ? 1 : 0));
  return list;
}

export function jobFiltered() {
  const S = state.S;
  let l = baseList().filter(matchQuery).filter(matchJob);
  l = l.filter((j) => {
    const k = key(j);
    return !state.offJobs.has(k) || isSaved(k) || isOpt(k) || inQueue('ats', k) || inQueue('mock', k);
  });
  return sortJobsList(l, S.sort);
}

export function activeFilters() {
  const S = state.S;
  const out = [];
  DIMS.forEach((d) => {
    if (d.st === 'band') {
      if (S.band.length && isContiguousBands(S.band)) {
        out.push({ f: 'bandRange', v: '1', g: d.chip, t: expRangeText() });
        return;
      }
    }
    selectedOf(d).forEach((v) => {
      const label = d.st === 'skills' ? skillDisplayLabel(v) : dimText(d, v);
      out.push({ f: d.st, v, g: d.chip, t: label });
    });
  });
  if (S.payMin || S.payMax) out.push({ f: 'payRange', v: '1', g: t('dim.salary.chip'), t: payRangeText() });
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
  $('#autoTxt').textContent = t('jobs.autoPrefillHit', { n: fmtNum(n) });
  const parts = [];
  DIMS.forEach((d) => {
    if (d.st === 'band' && S.band.length && isContiguousBands(S.band)) {
      parts.push(expRangeText());
      return;
    }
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
  const tot = typeof total === 'number' ? visibleTotal(total) : visibleTotal(jobFiltered().length);
  let html = shown.map((a) => (
    '<button type="button" class="fchip" data-frm="' + a.f + '" data-fv="' + esc(String(a.v)) + '">'
    + '<span>' + esc(a.t) + '</span><i class="x" aria-hidden="true">×</i></button>'
  )).join('');
  if (rest > 0) html += '<button type="button" class="fmore" id="fMore">+' + rest + '</button>';
  else if (state.S.chipsAll && list.length > 4) html += '<button type="button" class="fmore" id="fMore">' + esc(t('ui.collapse')) + '</button>';
  if (!list.length) {
    html = '<span class="fempty">' + esc(tot > 0 ? t('filter.noneWithTot', { n: fmtNum(tot) }) : t('filter.none')) + '</span>';
  }
  box.innerHTML = html;
  const r = $('#resetAll');
  if (r) { r.hidden = !list.length; r.textContent = t('ui.clear'); }
  const cnt = $('#fCnt');
  if (cnt) { cnt.textContent = String(list.length); cnt.hidden = !list.length; }
  const fCount = $('#fCount');
  if (fCount) fCount.textContent = fmtNum(Number(tot || 0));
  syncQuickFiltersUI();
}

export function syncQuickFiltersUI() {
  const S = state.S;
  const box = $('#qfilters');
  if (!box) return;
  const kindBtns = box.querySelectorAll('[data-qf-kind]');
  for (let i = 0; i < kindBtns.length; i++) {
    const b = kindBtns[i];
    const on = S.kind.indexOf(b.dataset.qfKind) > -1;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const postedBtns = box.querySelectorAll('[data-qf-posted]');
  for (let i = 0; i < postedBtns.length; i++) {
    const b = postedBtns[i];
    const on = S.posted === b.dataset.qfPosted;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const domBtns = box.querySelectorAll('[data-qf-domain]');
  for (let i = 0; i < domBtns.length; i++) {
    const b = domBtns[i];
    const dom = b.dataset.qfDomain;
    const info = domainSelectionInfo(dom);
    b.classList.toggle('on', info.active);
    b.setAttribute('aria-pressed', info.active ? 'true' : 'false');
    const badge = b.querySelector('.qpill-cnt');
    if (badge) {
      badge.textContent = info.full ? t('filter.spec.allShort') : String(info.picked.length || '');
      badge.hidden = !info.active;
    }
  }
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
  renderFilterBar();
  hooks.renderFilterDock();
  if (window.LXR && window.LXR.filterJobs) applyServerFilters();
  else hooks.renderJobs();
}

export function toggleFilter(field, raw) {
  const S = state.S;
  S.auto = false;
  if (hooks.markPrefillTouched) hooks.markPrefillTouched();
  if (field === 'loose') {
    S.loose = !S.loose;
    hooks.renderJobs();
  } else if (field === 'bandRange') {
    S.band = [];
    S.page = 1;
    renderFilterBar();
    applyServerFilters();
  } else if (field === 'payRange') {
    S.payMin = 0; S.payMax = 0;
    S.page = 1;
    renderFilterBar();
    applyServerFilters();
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
    if (field === 'country') {
      if (S.country.length) S.continent = [];
      S.state = [];
    }
    if (field === 'state') S.countryLoose = false;
    if (field === 'sponsor') syncVisaUI();
    S.page = 1;
    renderFilterBar();
    if (d.server) applyServerFilters(); else hooks.renderJobs();
  } else {
    hooks.renderJobs();
  }
  hooks.renderFilterDock();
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
  renderFilterBar();
  applyServerFilters();
  hooks.renderFilterDock();
}

export function serverParams() {
  const S = state.S;
  const out = {
    search: S.q.trim(),
    sponsorship: '',
    posted: '',
    salaryMin: S.payMin || 0,
    salaryMax: S.payMax || 0,
    sort: serverSortOf(S.sort),
  };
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
  if (S.sort && S.sort !== 'rec') parts.push('sort=' + encodeURIComponent(S.sort));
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
  const hashSort = input.sort && input.sort[0];
  if (hashSort && SORTS.some((item) => item.k === hashSort)) S.sort = hashSort;
  normalizeSelection();
  S.auto = false;
  const qi = $('#q'); if (qi) qi.value = S.q;
  syncSearchUI();
  syncVisaUI();
}

export function applyServerFilters() {
  if (!window.LXR || !window.LXR.filterJobs) { hooks.renderJobs(); return; }
  if (hooks.cancelPageFetch) hooks.cancelPageFetch();
  const seq = ++state.searchSeq;
  state.serverFilterPending += 1;
  hooks.syncJobsLoadingUI();
  const rows = $('#rows');
  if (rows && !rows.querySelector('.job')) {
    hooks.scheduleSkeleton(160);
  }
  window.LXR.filterJobs(serverParams()).then((result) => {
    state.serverFilterPending = Math.max(0, state.serverFilterPending - 1);
    if (seq !== state.searchSeq) {
      hooks.syncJobsLoadingUI();
      return;
    }
    if (state.S.auto && result.jobs && !result.jobs.length && relaxAutoFilters()) {
      applyServerFilters();
      return;
    }
    setJobs(result.jobs);
    buildDims();
    resetList();
    hooks.clearSkeleton();
    hooks.renderJobs();
    hooks.syncJobsLoadingUI();
  }).catch((err) => {
    state.serverFilterPending = Math.max(0, state.serverFilterPending - 1);
    if (seq !== state.searchSeq) {
      hooks.syncJobsLoadingUI();
      return;
    }
    hooks.clearSkeleton();
    hooks.syncJobsLoadingUI();
    if (rows && rows.querySelector('#jobsSkeleton')) hooks.renderJobs();
    if (err && err.name === 'AbortError') return;
    toast(t('jobs.filterFailedToast'));
  });
}
