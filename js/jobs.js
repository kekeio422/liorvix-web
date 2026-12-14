// Job card markup, diversity/dedup window, load-more, deferred skeleton, and list rendering.
import {
  state, hooks, PER, SORTS,
  countryLabel, filterSig, saveFilters, jobIdOf, setJobs, isGuestSession,
} from './state.js';
import { $, $$, key, esc, IC, ago, syncSearchUI, companyMonogram, companyTone } from './ui.js';
import { inQueue, isSaved, isOpt, paintBadges } from './queue.js';
import {
  jobFiltered, activeFilters, renderAutoBar, renderFilterBar, writeJobsHash,
} from './filters.js';

let skeletonTimer = 0;
let skeletonDue = false;
let lastRowsHTML = '';
let rowsSettled = false;
let settleTimer = 0;

export function clearSkeleton() {
  skeletonDue = false;
  if (skeletonTimer) {
    clearTimeout(skeletonTimer);
    skeletonTimer = 0;
  }
}

const MODE_TEXT = { remote: '远程', hybrid: '混合办公', onsite: '坐班' };
const KIND_TEXT = { '实习': '实习', '校招': '校招', '社招': '社招', '兼职': '兼职', '合同': '合同' };

function dayText(iso) {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toISOString().slice(0, 10);
}

function logoHTML(j) {
  const src = String(j.logo || '');
  const fb = String(j.logoFallback || '');
  const mono = companyMonogram(j.c || j.i || '?');
  const tone = companyTone(j.c || j.i || '');
  return '<div class="tile' + (src ? ' has-img' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg" src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer"'
      + (fb && fb !== src ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</div>';
}

function sponsorText(j) {
  const sig = j && j.sponsorSignal && typeof j.sponsorSignal === 'object' ? j.sponsorSignal : null;
  const raw = (sig && sig.kind) || (j && j.sponsor) || 'unknown';
  if (raw === 'no') {
    return { t: '不支持 Sponsor', cls: 'is-no', title: '岗位明示不支持赞助或有签证/身份限制' };
  }
  if (raw === 'explicit' || raw === 'yes') {
    return { t: 'Sponsor 明确', cls: 'is-yes', title: '岗位描述明示支持签证赞助' };
  }
  if (raw === 'likely') {
    if (sig && sig.program === 'us_h1b') {
      const filings = sig.filings3yr ? sig.filings3yr + ' 份' : '多份';
      if (sig.sponsorshipTier === 'limited') {
        return {
          t: '少量 H-1B 记录',
          cls: 'is-limited',
          title: '近 3 年 USCIS 获批 ' + filings + '（少量历史记录，投递前请向企业确认）',
        };
      }
      const initial = sig.initialApprovals3yr ? ' · 新签 ' + sig.initialApprovals3yr + ' 份' : '';
      return {
        t: 'H-1B 历史支持',
        cls: 'is-likely',
        title: '近 3 年 USCIS 获批 ' + filings + initial,
      };
    }
    if (sig && sig.program === 'uk_skilled_worker') {
      const rating = sig.licenseRating ? '（' + sig.licenseRating + '）' : '';
      return {
        t: 'UK 持牌雇主',
        cls: 'is-likely',
        title: 'UK Home Office Skilled Worker 持牌雇主' + rating,
      };
    }
    if (sig && sig.program === 'nl_ind_sponsor') {
      return {
        t: 'NL 持牌雇主',
        cls: 'is-likely',
        title: '列入荷兰移民局 IND 认证雇主名录',
      };
    }
    if (sig && sig.program === 'ca_lmia') {
      return {
        t: 'CA LMIA 支持',
        cls: 'is-likely',
        title: '加拿大 ESDC 正向 LMIA 历史记录',
      };
    }
    return { t: 'Sponsor 可能', cls: 'is-likely', title: '企业有官方签证赞助历史' };
  }
  return null;
}

function metaHTML(j) {
  const bits = [];
  const deadline = dayText(j.deadline);
  if (deadline) {
    bits.push('<span class="jdl">截止 ' + esc(deadline) + '</span>');
  }
  const sp = sponsorText(j);
  if (sp) {
    bits.push('<span class="jspn ' + sp.cls + '"' + (sp.title ? ' title="' + esc(sp.title) + '"' : '') + '>' + esc(sp.t) + '</span>');
  }
  return bits.length ? '<div class="jmeta">' + bits.join('') + '</div>' : '';
}

/* 上市徽标：只在 listedStatus === 'public' 时出现。
   unknown / private 一律不渲染（没有官方证据就不能写「未上市」）。
   title 里只放已知信息：交易所 + 代码 → 交易所或代码其中之一 → 「上市公司」。 */
function listedBadgeHTML(j) {
  if (j.lst !== 'public') return '';
  const ticker = String(j.tick || '').trim();
  const exchange = String(j.exch || '').trim();
  const known = ticker && exchange ? exchange + ': ' + ticker : (ticker || exchange);
  const title = known || '上市公司';
  const label = known ? '上市 · ' + known : '上市公司';
  return '<span class="jlst" title="' + esc(title) + '" aria-label="' + esc(label) + '">上市</span>';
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
  const regTxt = countryLabel(j.cc);
  // 规模跟在行业后面（「software industry 10000+ 人」）；没有行业但有规模时也照样显示。
  const sizeTxt = String(j.sz || '').trim();
  const sizeHTML = sizeTxt ? '<span class="jco-size">' + esc(sizeTxt) + ' 人</span>' : '';
  const restParts = [];
  if (plat) restParts.push(esc(plat));
  if (sizeHTML) restParts.push(sizeHTML);
  if (regTxt) restParts.push(esc(regTxt));
  const companyLine = '<b class="jco">' + esc(j.c) + '</b>'
    + listedBadgeHTML(j)
    + (restParts.length
      ? '<span class="jsub-rest"><span class="jdot">·</span>' + restParts.join('<span class="jdot">·</span>') + '</span>'
      : '');
  // 一句话简介：后端给多少就显示多少（已由后端截断），单行 CSS 省略，没有就整行不渲染。
  const oneLiner = String(j.onel || '').trim();
  const oneLineHTML = oneLiner
    ? '<div class="jone" title="' + esc(oneLiner) + '">' + esc(oneLiner) + '</div>'
    : '';

  const lineBits = [];
  if (j.city && j.city !== '—') lineBits.push('<span class="jloc">' + esc(j.city) + '</span>');
  if (j.mode) lineBits.push('<span class="jmode">' + esc(MODE_TEXT[j.mode] || j.mode) + '</span>');
  if (j.kind) lineBits.push('<span class="jkind">' + esc(KIND_TEXT[j.kind] || j.kind) + '</span>');
  if (j.level) lineBits.push('<span class="jlevel">' + esc(j.level) + '</span>');
  const jline = lineBits.length
    ? '<div class="jline">' + lineBits.join('<span class="jsep">·</span>') + '</div>'
    : '';

  const skAll = (j.skills || []).filter(Boolean);
  const skShow = skAll.slice(0, 4), skRest = skAll.length - skShow.length;
  // 没返回技能就不占位：技能是加分信息，缺了写「未标注」只会把每张卡都拉长一行。
  const skillsHTML = skAll.length
    ? '<div class="jsk">' + skShow.map((x) => '<span>' + esc(x) + '</span>').join('')
      + (skRest > 0 ? '<span class="more">+' + skRest + '</span>' : '') + '</div>'
    : '';

  const jid = jobIdOf(j);
  const openAttr = jid ? ' data-open="' + esc(jid) + '" tabindex="0" role="group" aria-label="查看岗位详情：' + esc(j.title) + '"' : '';
  const payHTML = (j.pay > 0 && j.payText && j.payText !== '面议')
    ? '<span class="jpay">' + esc(j.payText) + '</span>'
    : '';

  return '<div class="job' + (off ? ' off' : '') + '" data-co="' + esc(j.c) + '"' + openAttr + '>'
    + logoHTML(j)
    + '<div class="jmain">'
    + '<div class="jt"><div class="jt-left"><span>' + esc(j.title) + '</span>'
    + (j.fresh ? '<span class="jnew">今日新上线</span>' : '')
    + (off ? '<span class="jofftag">已下线</span>' : '')
    + '</div>' + payHTML + '</div>'
    + '<div class="jsub">' + companyLine + '</div>'
    + oneLineHTML
    + jline
    + metaHTML(j)
    + skillsHTML
    + '<div class="jfoot">'
    + '<div class="jtagline"><span class="ago">' + ago(j.ago) + '</span></div>'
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

function dedupe(list) {
  const seen = new Set(), out = [];
  for (let i = 0; i < list.length; i++) {
    const j = list[i];
    const sig = (j.c + '|' + j.title + '|' + j.city).toLowerCase();
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(j);
  }
  return out;
}

/* 推荐排序：按公司轮转，避免整页被同一家公司占满；仍保留原始时间顺序。 */
function diversify(list) {
  const groups = new Map(), order = [];
  list.forEach((j) => {
    const k = j.c || '?';
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    groups.get(k).push(j);
  });
  const out = [];
  let more = true;
  while (more) {
    more = false;
    for (let i = 0; i < order.length; i++) {
      const bucket = groups.get(order[i]);
      if (bucket.length) {
        out.push(bucket.shift());
        if (bucket.length) more = true;
      }
    }
  }
  return out;
}

function orderedJobs(list) {
  const S = state.S, out = list.slice();
  if (S.sort === 'new') out.sort((a, b) => a.ago - b.ago);
  else if (S.sort === 'fresh') out.sort((a, b) => (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || a.ago - b.ago);
  else if (S.sort === 'pay') out.sort((a, b) => (b.pay || -1) - (a.pay || -1));
  out.sort((a, b) => (state.offJobs.has(key(a)) ? 1 : 0) - (state.offJobs.has(key(b)) ? 1 : 0));
  return S.sort === 'rec' ? diversify(out) : out;
}

function totalInfo(deduped) {
  const lxr = window.LXR, S = state.S;
  const localOnly = S.skills.length || S.payMin || S.payMax;
  const hasMore = !!(lxr && lxr.pagination && lxr.pagination.has_more);
  const guestPreviewCapped = isGuestSession() && !localOnly && S.tab === 'all'
    && lxr && ((Number(lxr.total) || 0) > state.jobs.length || lxr.totalUnknown);
  if (guestPreviewCapped) {
    return { n: Math.max(deduped.length, Number(lxr.total) || 0), unknown: Boolean(lxr.totalUnknown) };
  }
  if (lxr && lxr.totalUnknown && hasMore && !localOnly && S.tab === 'all') {
    return { n: Math.max(deduped.length, Number(lxr.total) || 0), unknown: true };
  }
  const loadedAll = !lxr || !lxr.total || (state.jobs.length >= lxr.total) || !hasMore;
  if (loadedAll || localOnly || S.tab !== 'all') return { n: deduped.length, unknown: false };
  return { n: Math.max(deduped.length, lxr.total), unknown: false };
}

const foldBuckets = new Map();

function foldListInnerHTML(co, extras) {
  return extras.map((extra) => jobHTML(extra)).join('')
    + '<div class="jfold-foot">'
    + '<button type="button" class="jfold-foot-b" data-fold-close="' + esc(co) + '">'
    + '收起 <b>' + esc(co) + '</b> 的 ' + extras.length + ' 个岗位 ▴'
    + '</button></div>';
}

function foldHTML(co, extras, expanded, batchKey) {
  const chevron = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  const listHTML = expanded
    ? '<div class="jfold-list">' + foldListInnerHTML(co, extras) + '</div>'
    : '';
  return '<div class="jfold' + (expanded ? ' is-open' : '') + '" data-fold-key="' + esc(batchKey) + '">'
    + '<button type="button" class="jfold-b" data-fold-co="' + esc(co) + '" aria-expanded="' + (expanded ? 'true' : 'false') + '">'
    + '<span class="jfold-i" aria-hidden="true">' + chevron + '</span>'
    + '<span class="jfold-t">' + (expanded
      ? '<b>' + esc(co) + '</b> 的其他 ' + extras.length + ' 个岗位'
      : '更多来自 <b>' + esc(co) + '</b>（' + extras.length + ' 个岗位）')
    + '</span><span class="jfold-x">' + (expanded ? '收起' : '展开') + '</span></button>'
    + listHTML + '</div>';
}

function batchRows(ordered, shown) {
  const S = state.S;
  foldBuckets.clear();
  let html = '';
  for (let start = 0; start < shown; start += PER) {
    const batch = ordered.slice(start, Math.min(shown, start + PER));
    const groups = new Map();
    batch.forEach((j) => {
      const co = j.c || '?';
      if (!groups.has(co)) groups.set(co, []);
      groups.get(co).push(j);
    });
    const used = new Map();
    batch.forEach((j) => {
      const co = j.c || '?';
      const bucket = groups.get(co) || [];
      const n = used.get(co) || 0;
      if (n >= 2) return;
      used.set(co, n + 1);
      html += jobHTML(j);
      const extras = bucket.slice(2);
      if (n === 1 && extras.length) {
        const expanded = !!S.foldOpen[co];
        const batchKey = start + '|' + co;
        foldBuckets.set(batchKey, extras);
        html += foldHTML(co, extras, expanded, batchKey);
      }
    });
  }
  return html;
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
  lastRowsHTML = '';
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
  const deduped = dedupe(l);
  const sig = filterSig();
  if (sig !== state.lastSig) {
    state.lastSig = sig;
    S.shown = PER;
    S.foldOpen = {};
  }
  const ordered = orderedJobs(deduped);
  const totalMeta = totalInfo(deduped);
  const total = totalMeta.n;
  const totalLabel = totalMeta.unknown ? total.toLocaleString() + '+' : total.toLocaleString();
  const shown = Math.max(PER, Math.min(S.shown || PER, ordered.length || PER));
  S.shown = shown;
  syncSearchUI();
  const nextHTML = ordered.length ? batchRows(ordered, shown) : '';
  const hasSkeleton = Boolean(rowsEl && rowsEl.querySelector('#jobsSkeleton'));
  if (rowsEl && (hasSkeleton || nextHTML !== lastRowsHTML)) {
    rowsEl.innerHTML = nextHTML;
    lastRowsHTML = nextHTML;
    wireRowLogos();
    if (ordered.length && !rowsSettled) {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        rowsSettled = true;
        const rNow = $('#rows');
        if (rNow) rNow.classList.add('rows-settled');
      }, 260);
    }
  }
  const noSource = !JOBS.length && !S.q.trim() && !activeFilters().length && !(window.LXR && window.LXR.serverActive);
  const jerr = $('#jerror');
  if (jerr) jerr.hidden = !noSource;
  const jempty = $('#jempty');
  if (jempty) jempty.hidden = ordered.length > 0 || noSource;
  if (ordered.length === 0 && !noSource) {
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
  $('#cTot').textContent = totalLabel;
  const shownCount = Math.min(shown, ordered.length);
  const cShown = $('#cShown');
  if (cShown) cShown.textContent = '已展示 ' + shownCount.toLocaleString() + ' / 共 ' + totalLabel + ' 条';
  // 州/省级筛选（region 文本匹配）服务端给不出精确总数：标明这是「已加载去重条数」，
  // 不让「91+」变成一个凭空出现的数字。
  const unknownHint = totalMeta.unknown
    ? '服务端未给出精确总数：' + total.toLocaleString() + ' 是已加载岗位去重后的条数，还有更多'
    : '';
  const cTotEl = $('#cTot');
  if (cTotEl) { cTotEl.title = unknownHint; cTotEl.setAttribute('aria-label', unknownHint || ('共 ' + totalLabel + ' 个岗位')); }
  if (cShown) cShown.title = unknownHint;
  $$('#seg button').forEach((b) => {
    const t = b.dataset.tab;
    let n;
    if (t === S.tab) n = (t === 'all') ? totalLabel : deduped.length;
    else if (t === 'all' && window.LXR && window.LXR.total) n = totalLabel;
    else {
      const keep = S.tab; S.tab = t; n = dedupe(jobFiltered()).length; S.tab = keep;
    }
    b.classList.toggle('on', t === S.tab);
    b.innerHTML = (t === 'all' ? '推荐' : t === 'saved' ? '收藏' : '已优化') + ' <b>' + n + '</b>';
  });
  renderFilterBar(total);
  renderAutoBar();
  saveFilters();
  renderMore(total, ordered.length, shown, totalMeta.unknown);
  const fc = $('#fCount'); if (fc) fc.textContent = total;
  const smBtn = $('#sortMatch');
  if (smBtn) {
    smBtn.disabled = true;
    smBtn.setAttribute('aria-disabled', 'true');
    smBtn.title = '列表不再本地计算匹配分，请到「AI 选岗」查看服务端结果';
  }
  $('#sortLabel').textContent = (SORTS.filter((s) => s.k === S.sort)[0] || { t: '推荐' }).t;
  const fr = deduped.filter((j) => j.fresh).length;
  $('#todayN').textContent = fr;
  if ($('#freshCount')) $('#freshCount').textContent = fr;
  $$('#sortPop button').forEach((b) => { b.classList.toggle('on', b.dataset.sort === S.sort); });
  paintBadges();
  writeJobsHash();
  hooks.renderFilterDock();
  const guestBar = $('#guestBar');
  if (guestBar) guestBar.hidden = !isGuestSession();
}

function wireRowLogos(root) {
  const scope = root || $('#rows') || document;
  Array.prototype.forEach.call(scope.querySelectorAll('.tile img'), (img) => {
    const tile = img.parentNode;
    const show = () => { img.classList.add('ok'); if (tile) tile.classList.add('ok'); };
    const fail = () => {
      const fb = img.getAttribute('data-fb');
      if (fb && img.src !== fb) { img.setAttribute('data-fb', ''); img.src = fb; return; }
      img.remove();
      // 图挂了就把首字母块放回来，别留一个空方块。
      if (tile) tile.classList.remove('has-img', 'ok');
    };
    if (img.complete) {
      if (img.naturalWidth) show(); else fail();
      return;
    }
    img.addEventListener('load', show);
    img.addEventListener('error', fail);
  });
}

const GUEST_PREVIEW_CAP = PER;

export function renderMore(total, loaded, shown, totalUnknown) {
  const pg = $('#pager');
  if (!pg) return;
  let box = $('#lxrMore');
  if (!box) {
    box = document.createElement('div');
    box.id = 'lxrMore';
    box.style.cssText = 'display:flex;justify-content:center;padding:14px 0 4px';
    pg.parentNode.insertBefore(box, pg.nextSibling);
  }
  const visibleShown = Math.min(shown, loaded);
  const rawTotal = (window.LXR && Number(window.LXR.total)) || total;
  const guestHasMore = rawTotal > GUEST_PREVIEW_CAP || totalUnknown || (loaded > GUEST_PREVIEW_CAP);
  if (isGuestSession() && visibleShown >= GUEST_PREVIEW_CAP) {
    if (guestHasMore) {
      box.hidden = false;
      box.innerHTML = '<div class="guest-unlock" id="guestUnlockCard">'
        + '<div class="gu-copy">'
        + '<strong>已免费预览前 ' + GUEST_PREVIEW_CAP + ' 条真实岗位</strong>'
        + '<span>全库还有 ' + rawTotal.toLocaleString() + (totalUnknown ? '+' : '') + ' 个在招岗位，登录或免费注册即可解锁不限量翻页与筛选</span>'
        + '</div>'
        + '<button class="btn-lime gu-btn" type="button" data-guest-unlock>登录 / 免费注册解锁全部岗位</button>'
        + '</div>';
      return;
    }
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const hasMorePages = window.LXR && window.LXR.pagination && window.LXR.pagination.has_more;
  const more = shown < loaded || (totalUnknown && hasMorePages)
    || (window.LXR && window.LXR.total && state.jobs.length < window.LXR.total);
  if (more) {
    box.hidden = false;
    box.innerHTML = '<button class="pg pgmore" data-more type="button">加载更多（已显示 '
      + visibleShown.toLocaleString() + ' / 共 ' + total.toLocaleString()
      + (totalUnknown ? '+' : '') + '）</button>';
  } else {
    box.hidden = true;
    box.innerHTML = '';
  }
}

export function loadMoreJobs() {
  const S = state.S;
  const l = dedupe(jobFiltered());
  if (isGuestSession() && Math.min(S.shown, l.length) >= GUEST_PREVIEW_CAP) {
    return Promise.resolve({ added: 0, guestCapped: true });
  }
  if (S.shown < l.length) {
    S.shown += PER;
    renderJobs();
    return Promise.resolve({ added: PER });
  }
  if (!window.LXR || !window.LXR.loadMore) return Promise.resolve({ added: 0 });
  return window.LXR.loadMore().then((res) => {
    setJobs(Array.isArray(window.LXR.jobs) ? window.LXR.jobs.slice() : state.jobs);
    S.shown += PER;
    renderJobs();
    return res;
  });
}

export function toggleFold(co, triggerEl, scrollBack) {
  const S = state.S;
  const expanded = !S.foldOpen[co];
  S.foldOpen[co] = expanded;
  const wrap = triggerEl && typeof triggerEl.closest === 'function' ? triggerEl.closest('.jfold') : null;
  const batchKey = wrap ? wrap.getAttribute('data-fold-key') : '';
  const extras = batchKey ? foldBuckets.get(batchKey) : null;
  if (!wrap || !extras) {
    renderJobs();
    return;
  }

  wrap.classList.toggle('is-open', expanded);
  lastRowsHTML = '';
  const btn = wrap.querySelector('.jfold-b');
  if (btn) {
    btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    const titleEl = btn.querySelector('.jfold-t');
    if (titleEl) {
      titleEl.innerHTML = expanded
        ? '<b>' + esc(co) + '</b> 的其他 ' + extras.length + ' 个岗位'
        : '更多来自 <b>' + esc(co) + '</b>（' + extras.length + ' 个岗位）';
    }
    const actionEl = btn.querySelector('.jfold-x');
    if (actionEl) actionEl.textContent = expanded ? '收起' : '展开';
  }

  const prevList = wrap.querySelector('.jfold-list');
  if (prevList) prevList.remove();

  if (expanded) {
    const list = document.createElement('div');
    list.className = 'jfold-list';
    list.innerHTML = foldListInnerHTML(co, extras);
    wrap.appendChild(list);
    wireRowLogos(list);
  } else if (scrollBack) {
    const rect = wrap.getBoundingClientRect();
    if (rect.top < 72 || rect.top > window.innerHeight - 60) {
      wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }
}
