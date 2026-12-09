// Job card markup, pagination, load-more button, deferred skeleton, and job list rendering.
import {
  state, DIM_BY_ST, SORTS, PER,
  countryLabel, dimText, filterSig, saveFilters, visibleTotal, jobIdOf,
} from './state.js';
import { $, $$, key, esc, IC, ago } from './ui.js';
import { inQueue, isSaved, isOpt, paintBadges } from './queue.js';
import {
  jobFiltered, activeFilters, renderAutoBar, renderFilterBar, renderFilterBody, writeJobsHash,
} from './filters.js';

let skeletonTimer = 0;
let skeletonDue = false;

export function clearSkeleton() {
  skeletonDue = false;
  if (skeletonTimer) {
    clearTimeout(skeletonTimer);
    skeletonTimer = 0;
  }
}

export function jobHTML(j) {
  const k = key(j), sv = isSaved(k), od = isOpt(k), off = state.offJobs.has(k);
  const QUE = state.que;
  let qa = null;
  for (let qi = 0; qi < QUE.ats.length; qi++) { if (QUE.ats[qi].k === k) { qa = QUE.ats[qi]; break; } }
  const st = od ? 'done' : (qa ? (qa.s === 'wait' ? 'wait' : (qa.s === 'run' ? 'run' : '')) : '');
  const atsLbl = st === 'done' ? '已优化' : st === 'wait' ? '待优化' : st === 'run' ? '优化中' : 'ATS 优化';
  let qm = null;
  for (let qj = 0; qj < QUE.mock.length; qj++) { if (QUE.mock[qj].k === k) { qm = QUE.mock[qj]; break; } }
  const mst = qm ? (qm.s === 'wait' ? 'wait' : 'done') : '';
  const mockLbl = mst === 'done' ? '已模拟' : mst === 'wait' ? '待模拟' : 'AI Mock';

  const plat = String(j.ind || '').replace(/\s*·\s*官网直采\s*$/, '');

  const facts = [];
  const cityTxt = (j.city && j.city !== '—') ? j.city : '';
  if (cityTxt) facts.push({ ic: IC.pin, t: cityTxt });
  if (j.kind) facts.push({ ic: IC.brief, t: dimText(DIM_BY_ST.kind, j.kind) });
  const levelTxt = [j.level, j.exp].filter(Boolean).join(' · ');
  if (levelTxt) facts.push({ ic: IC.cap, t: levelTxt });
  if (j.dir) facts.push({ ic: IC.grid, t: dimText(DIM_BY_ST.dir, j.dir) });
  if (j.mode) facts.push({ ic: IC.clock, t: dimText(DIM_BY_ST.mode, j.mode) });
  if (j.pay) facts.push({ ic: IC.pay, t: j.payText, cls: 'pay' });
  const factsHTML = facts.length
    ? '<div class="jfacts">' + facts.map((c) => (
      '<div class="jf ' + (c.cls || '') + '">' + c.ic + '<b>' + esc(c.t) + '</b></div>'
    )).join('') + '</div>'
    : '';

  const skAll = (j.skills || []).filter(Boolean);
  const skShow = skAll.slice(0, 4), skRest = skAll.length - skShow.length;
  const skillsHTML = skAll.length
    ? '<div class="jsk">' + skShow.map((x) => '<span>' + esc(x) + '</span>').join('')
      + (skRest > 0 ? '<span class="more">+' + skRest + '</span>' : '') + '</div>'
    : '';

  const regTxt = countryLabel(j.cc);
  const compLine = esc(j.c) + (plat ? '<span class="jsl">/</span>' + esc(plat) : '') + (regTxt ? '<span class="jdot">·</span>' + esc(regTxt) : '');

  const jid = jobIdOf(j);
  const openAttr = jid ? ' data-open="' + esc(jid) + '" tabindex="0" role="group" aria-label="查看岗位详情：' + esc(j.title) + '"' : '';

  return '<div class="job' + (off ? ' off' : '') + '"' + openAttr + '>'
    + '<div class="tile">' + esc(j.i) + '</div>'
    + '<div class="jmain">'
    + '<div class="jt">' + esc(j.title) + (off ? '<span class="jofftag">已下线</span>' : '') + '</div>'
    + '<div class="jc">' + compLine + '</div>'
    + factsHTML
    + skillsHTML
    + '<div class="jfoot">'
    + '<div class="jtagline">'
    + (j.fresh ? '<span class="jnew">今日新上线</span>' : '')
    + '<span class="ago">' + ago(j.ago) + '</span>'
    + '</div>'
    + '<div class="acts">'
    + '<button class="ico ' + (sv ? 'on' : '') + '" data-save="' + esc(k) + '" aria-label="收藏">' + IC.heart + '</button>'
    + '<button class="act ats ' + st + '" data-ats="' + esc(k) + '"' + ((off && st !== 'done') ? ' disabled' : '') + '><i class="ichip">' + IC.spark + '</i>' + atsLbl + '</button>'
    + '<button class="act mock ' + mst + '" data-mock="' + esc(k) + '"' + ((off && mst !== 'done') ? ' disabled' : '') + '><i class="ichip">' + IC.chat + '</i>' + mockLbl + '</button>'
    + '</div>'
    + '</div>'
    + '</div>'
    + (off ? '<div class="offcut"><i></i><b>该岗位已下线 · 不能再投递</b><i></i></div>' : '')
    + '</div>';
}

export function renderPager(total, page) {
  const pg = $('#pager');
  if (!pg) return;
  if (total <= 1) { pg.hidden = true; pg.innerHTML = ''; return; }
  pg.hidden = false;
  const chevL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg>';
  const chevR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m10 6 6 6-6 6"/></svg>';
  let html = '<button class="pg" data-pg="prev"' + (page === 1 ? ' disabled' : '') + ' aria-label="上一页">' + chevL + '</button>';
  const shown = [];
  for (let n = 1; n <= total; n++) {
    if (total <= 7 || n === 1 || n === total || Math.abs(n - page) <= 1) shown.push(n);
    else if (shown[shown.length - 1] !== 0) shown.push(0);
  }
  shown.forEach((n) => {
    html += n === 0 ? '<span class="pgd">…</span>'
      : '<button class="pg ' + (n === page ? 'on' : '') + '" data-pg="' + n + '">' + n + '</button>';
  });
  html += '<button class="pg" data-pg="next"' + (page === total ? ' disabled' : '') + ' aria-label="下一页">' + chevR + '</button>';
  pg.innerHTML = html;
}

export function renderMore() {
  const pg = $('#pager');
  if (!pg) return;
  let box = $('#lxrMore');
  if (!box) {
    box = document.createElement('div');
    box.id = 'lxrMore';
    box.style.cssText = 'display:flex;justify-content:center;padding:14px 0 4px';
    pg.parentNode.insertBefore(box, pg.nextSibling);
  }
  const JOBS = state.jobs;
  const total = (window.LXR && window.LXR.total) || 0;
  if (total > JOBS.length && window.LXR && window.LXR.loadMore) {
    box.hidden = false;
    box.innerHTML = '<button class="pg" data-more type="button">加载更多（已显示 ' + JOBS.length.toLocaleString() + ' / 共 ' + total.toLocaleString() + '）</button>';
  } else {
    box.hidden = true;
    box.innerHTML = '';
  }
}

function isJobsPending() {
  return !!window.LXR && !window.LXR.jobsReady && !window.LXR.jobsError;
}

export function scheduleSkeleton() {
  if (skeletonTimer || skeletonDue) return;
  if (!isJobsPending()) return;
  skeletonTimer = setTimeout(() => {
    skeletonTimer = 0;
    if (!isJobsPending()) return;
    skeletonDue = true;
    renderJobs();
  }, 300);
}

function jobsSkeletonHTML() {
  const card = '<div class="jskel-card" aria-hidden="true">'
    + '<div class="jskel-top">'
    + '<span class="jskel-av jskel-pulse"></span>'
    + '<div class="jskel-meta">'
    + '<span class="jskel-line jskel-pulse" style="width:52%"></span>'
    + '<span class="jskel-line jskel-pulse" style="width:31%"></span>'
    + '</div>'
    + '</div>'
    + '<span class="jskel-line jskel-pulse" style="width:78%"></span>'
    + '<span class="jskel-line jskel-pulse" style="width:64%"></span>'
    + '<div class="jskel-tags">'
    + '<span class="jskel-pill jskel-pulse"></span>'
    + '<span class="jskel-pill jskel-pulse"></span>'
    + '<span class="jskel-pill jskel-pulse"></span>'
    + '</div>'
    + '</div>';
  let cards = '';
  for (let i = 0; i < 5; i++) cards += card;
  return '<div id="jobsSkeleton" class="jskel" role="status" aria-live="polite">'
    + '<p class="jskel-text">正在加载岗位…</p>'
    + cards
    + '</div>';
}

function renderJobsSkeleton() {
  const rows = $('#rows');
  if (!rows) return;
  if (!$('#jobsSkeleton')) rows.innerHTML = jobsSkeletonHTML();
  rows.setAttribute('aria-busy', 'true');
  const jerr = $('#jerror'); if (jerr) jerr.hidden = true;
  const jempty = $('#jempty'); if (jempty) jempty.hidden = true;
  const pager = $('#pager'); if (pager) pager.hidden = true;
}

export function renderJobs() {
  if (isJobsPending()) {
    if (skeletonDue) renderJobsSkeleton();
    return;
  }
  const rowsEl = $('#rows');
  if (rowsEl) rowsEl.removeAttribute('aria-busy');
  const S = state.S, JOBS = state.jobs;
  const l = jobFiltered();
  const sig = filterSig();
  if (sig !== state.lastSig) { state.lastSig = sig; S.page = 1; }
  const total = Math.max(1, Math.ceil(l.length / PER));
  if (S.page > total) S.page = total;
  if (S.page < 1) S.page = 1;
  const from = (S.page - 1) * PER;
  $('#rows').innerHTML = l.slice(from, from + PER).map(jobHTML).join('');
  renderPager(total, S.page);
  const noSource = !JOBS.length && !S.q.trim() && !activeFilters().length && !(window.LXR && window.LXR.serverActive);
  const jerr = $('#jerror');
  if (jerr) jerr.hidden = !noSource;
  $('#jempty').hidden = l.length > 0 || noSource;
  if (l.length === 0 && !noSource) {
    const eh = $('#jempty h3'), ep = $('#jempty p');
    if (S.tab === 'saved') {
      if (state.saved.size) { eh.textContent = '当前条件下没有收藏的岗位'; ep.textContent = '把筛选放宽一点，或者切回推荐看看。'; }
      else { eh.textContent = '还没有收藏的岗位'; ep.textContent = '点岗位右侧的小爱心就能收藏，方便之后再投。'; }
    } else {
      eh.textContent = '没有符合条件的岗位';
      ep.textContent = '换个关键词，或者把筛选条件放宽一点。';
    }
    const eb = $('#emptyReset');
    if (S.q.trim()) { eb.hidden = false; eb.textContent = '清空搜索'; eb.dataset.act = 'q'; }
    else if (activeFilters().length) { eb.hidden = false; eb.textContent = '清空筛选'; eb.dataset.act = 'f'; }
    else { eb.hidden = true; }
  }
  const localOnly = S.skills.length || S.payMin || S.payMax;
  const shownTotal = visibleTotal(l.length);
  $('#cTot').textContent = shownTotal;
  $('#cTot').title = (!localOnly && S.tab === 'all' && shownTotal > l.length)
    ? '服务端匹配总数；当前展示前 ' + JOBS.length + ' 条' : '';
  $$('#seg button').forEach((b) => {
    const t = b.dataset.tab;
    let n;
    if (t === S.tab) n = (t === 'all') ? shownTotal : l.length;
    else if (t === 'all' && window.LXR && window.LXR.total && !S.skills.length && !S.payMin && !S.payMax) n = window.LXR.total;
    else {
      const keep = S.tab; S.tab = t; n = jobFiltered().length; S.tab = keep;
    }
    b.classList.toggle('on', t === S.tab);
    b.innerHTML = (t === 'all' ? '推荐' : t === 'saved' ? '收藏' : '已优化') + ' <b>' + n + '</b>';
  });
  renderFilterBar(shownTotal);
  renderAutoBar();
  saveFilters();
  renderMore();
  if (noSource && jerr) jerr.hidden = false;
  if ($('#fdrawer') && $('#fdrawer').classList.contains('on') && $('#fBody')) renderFilterBody();
  const fc = $('#fCount'); if (fc) fc.textContent = visibleTotal(l.length);
  if (S.sort === 'match') S.sort = 'new';
  const smBtn = $('#sortMatch');
  if (smBtn) {
    smBtn.disabled = true;
    smBtn.setAttribute('aria-disabled', 'true');
    smBtn.title = '列表不再本地计算匹配分，请到「AI 选岗」查看服务端结果';
  }
  $('#sortLabel').textContent = (SORTS.filter((s) => s.k === S.sort)[0] || { t: '最新发布' }).t;
  const fr = JOBS.filter((j) => j.fresh).length;
  $('#todayN').textContent = fr;
  if ($('#freshCount')) $('#freshCount').textContent = fr;
  $$('#sortPop button').forEach((b) => { b.classList.toggle('on', b.dataset.sort === S.sort); });
  paintBadges();
  writeJobsHash();
}
