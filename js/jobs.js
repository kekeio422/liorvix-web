// Job card markup, diversity/dedup window, load-more, deferred skeleton, and list rendering.
import {
  state, hooks, PER, SORTS,
  countryLabel, dimText, DIM_BY_ST, filterSig, saveFilters, jobIdOf, setJobs, isGuestSession,
} from './state.js';
import { $, $$, key, esc, IC, ago, toast, syncSearchUI, companyMonogram, companyTone, sameOriginLogoUrl } from './ui.js';
import { inQueue, isSaved, isOpt, paintBadges, sameFavJob } from './queue.js';
import { syncMobileSavedTab } from './mobile-nav.js';
import {
  jobFiltered, sortJobsList, activeFilters, renderAutoBar, renderFilterBar, writeJobsHash,
} from './filters.js';
import { t, fmtNum, onLocaleChange } from './i18n-mod.js';
import {
  foldSameTitleCrossLocation, locGroupToggleHTML, locGroupPanelHTML,
} from './job-fold.js';
import { formatBenchmarkCompact } from './job-richness.js';

let skeletonTimer = 0;
let skeletonDue = false;
let lastRowsHTML = '';
let lastRenderedPageList = [];
let rowsSettled = false;
let settleTimer = 0;

export function clearSkeleton() {
  skeletonDue = false;
  if (skeletonTimer) {
    clearTimeout(skeletonTimer);
    skeletonTimer = 0;
  }
}

function modeLabel(mode) {
  if (!mode) return '';
  return t('label.mode.' + mode, null, t('label.modeShort.' + mode, null, ''));
}

const SP_CHECK = '<svg class="jspn-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.6 4.4 4.4L19 6.8"/></svg>';
const SP_WARN = '<svg class="jspn-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.6 2.7 20h18.6L12 3.6Z"/><path d="M12 9.5v4.4M12 17.2h.01"/></svg>';

function dayText(iso) {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toISOString().slice(0, 10);
}

function logoHTML(j) {
  const rawSrc = String(j.logo || '');
  const src = sameOriginLogoUrl(rawSrc);
  const fb = String(j.logoFallback || '') || (src !== rawSrc ? rawSrc : '');
  const mono = companyMonogram(j.c || j.i || '?');
  const tone = companyTone(j.c || j.i || '');
  return '<span class="tile' + (src ? ' has-img' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg" src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"'
      + (fb && fb !== src ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</span>';
}

function sponsorText(j) {
  const sig = j && j.sponsorSignal && typeof j.sponsorSignal === 'object' ? j.sponsorSignal : null;
  const raw = (sig && sig.kind) || (j && j.sponsor) || 'unknown';
  if (raw === 'no') {
    return { t: t('sponsor.no'), cls: 'is-no', title: t('sponsor.noTitle') };
  }
  if (raw === 'explicit' || raw === 'yes') {
    return { t: t('sponsor.explicit'), cls: 'is-yes', title: t('sponsor.explicitTitle') };
  }
  if (raw === 'likely') {
    if (sig && sig.program === 'us_h1b') {
      const filings = sig.filings3yr ? t('sponsor.h1bFilings', { n: fmtNum(sig.filings3yr) }) : t('sponsor.h1bMultiple');
      if (sig.sponsorshipTier === 'limited') {
        return {
          t: t('sponsor.h1bLimited'),
          cls: 'is-limited',
          title: t('sponsor.h1bLimitedTitle', { filings }),
        };
      }
      const initial = sig.initialApprovals3yr ? t('sponsor.h1bInitial', { n: fmtNum(sig.initialApprovals3yr) }) : '';
      return {
        t: t('sponsor.h1bLikely'),
        cls: 'is-likely',
        title: t('sponsor.h1bLikelyTitle', { filings, initial }),
      };
    }
    if (sig && sig.program === 'uk_skilled_worker') {
      const rating = sig.licenseRating ? ' (' + sig.licenseRating + ')' : '';
      return {
        t: t('sponsor.ukLicensed'),
        cls: 'is-likely',
        title: t('sponsor.ukLicensedTitle', { rating }),
      };
    }
    if (sig && sig.program === 'nl_ind_sponsor') {
      return {
        t: t('sponsor.nlLicensed'),
        cls: 'is-likely',
        title: t('sponsor.nlLicensedTitle'),
      };
    }
    if (sig && sig.program === 'ca_lmia') {
      return {
        t: t('sponsor.caLmia'),
        cls: 'is-likely',
        title: t('sponsor.caLmiaTitle'),
      };
    }
    if (sig && sig.program === 'ie_dete_permit') {
      const permits = sig.filings3yr ? t('sponsor.iePermits', { n: fmtNum(sig.filings3yr) }) : '';
      return {
        t: t('sponsor.ieDete'),
        cls: 'is-likely',
        title: t('sponsor.ieDeteTitle', { permits }),
      };
    }
    if (sig && sig.program === 'au_accredited_sponsor') {
      return {
        t: t('sponsor.auAccredited'),
        cls: 'is-likely',
        title: t('sponsor.auAccreditedTitle'),
      };
    }
    if (sig && sig.program === 'nz_aewv_accredited') {
      return {
        t: t('sponsor.nzAewv'),
        cls: 'is-likely',
        title: t('sponsor.nzAewvTitle'),
      };
    }
    return { t: t('sponsor.likelyGeneric'), cls: 'is-likely', title: t('sponsor.likelyGenericTitle') };
  }
  return null;
}

function kindLevelText(j) {
  const kKey = j.kind === '实习' ? 'intern' : j.kind === '校招' ? 'newgrad' : j.kind === '社招' ? 'exp' : j.kind === '合同' ? 'contract' : j.kind === '兼职' ? 'parttime' : '';
  const lvMap = { Intern: 'Intern', Entry: 'Entry-Level', Mid: 'Mid-Level', Senior: 'Senior', Lead: 'Lead' };
  const k = kKey ? t('jobs.kindLevel.' + kKey) : '';
  const lv = lvMap[j.level] || '';
  if (k && lv && !(j.level === 'Intern' && j.kind === '实习')) return k + ' · ' + lv;
  return k || lv || '';
}

function factsHTML(j) {
  const facts = [];
  const loc = (j.city && j.city !== '—') ? j.city : countryLabel(j.cc);
  const locToggle = locGroupToggleHTML(j);
  if (loc) facts.push({ ic: IC.pin, t: loc, cls: 'jloc', extraHTML: locToggle });
  const kl = kindLevelText(j);
  if (kl) facts.push({ ic: IC.cap, t: kl });
  const modeTxt = modeLabel(j.mode);
  if (modeTxt) facts.push({ ic: IC.brief, t: modeTxt });
  const rawDir = String(j.dir || '').trim();
  const dirTxt = rawDir && rawDir.toLowerCase() !== 'unknown' ? dimText(DIM_BY_ST.dir, rawDir) : '';
  if (dirTxt && dirTxt.length <= 24) facts.push({ ic: IC.grid, t: dirTxt, cls: 'jdir' });
  const sp = sponsorText(j);
  if (sp) {
    facts.push({
      ic: (sp.cls === 'is-no' || sp.cls === 'is-limited') ? SP_WARN : SP_CHECK,
      t: sp.t,
      cls: 'jspn ' + sp.cls,
      title: sp.title || '',
    });
  }
  const hasOfficialPay = j.pay > 0 && j.payText && j.payText !== '面议' && j.payText !== '面議' && j.payText !== 'Negotiable';
  if (hasOfficialPay) {
    facts.push({ ic: IC.pay, t: j.payText, cls: 'pay jpay' });
  } else if (j.payBench) {
    const estRange = formatBenchmarkCompact(j.payBench, fmtNum, t);
    if (estRange) {
      const b = j.payBench;
      const estTitle = b.scope === 'company-direction' && b.sampleSize
        ? t('jobs.card.payEstTitleCo', { co: b.companyName || j.c || t('detail.bench.thisCo'), n: fmtNum(b.sampleSize) })
        : b.sampleSize
          ? t('jobs.card.payEstTitleMkt', { n: fmtNum(b.sampleSize) })
          : t('jobs.card.payEstTitleGen');
      facts.push({
        ic: IC.pay,
        t: estRange,
        prefixHTML: '<em class="jpay-tag">' + esc(t('jobs.card.payEstTag')) + '</em>',
        cls: 'pay-est jpay-est',
        title: estTitle,
      });
    }
  }
  if (!facts.length) return '';
  return '<div class="jmeta jfacts">' + facts.map((c) => (
    '<div class="jf' + (c.cls ? ' ' + c.cls : '') + '"' + (c.title ? ' title="' + esc(c.title) + '"' : '') + '>'
    + c.ic + '<b>' + (c.prefixHTML || '') + esc(c.t) + '</b>' + (c.extraHTML || '') + '</div>'
  )).join('') + '</div>';
}

function cardActionMeta(k, jid) {
  const sv = isSaved(k, jid), od = isOpt(k), off = state.offJobs.has(k);
  const QUE = state.que;
  let qa = null;
  for (let qi = 0; qi < QUE.ats.length; qi++) { if (sameFavJob(QUE.ats[qi].k, k)) { qa = QUE.ats[qi]; break; } }
  const st = od ? 'done' : (qa ? (qa.s === 'wait' ? 'wait' : (qa.s === 'run' ? 'run' : '')) : '');
  const atsLbl = st === 'done' ? t('jobs.card.atsDone') : st === 'wait' ? t('jobs.card.atsWait') : st === 'run' ? t('jobs.card.atsRun') : t('jobs.card.ats');
  let qm = null;
  for (let qj = 0; qj < QUE.mock.length; qj++) { if (sameFavJob(QUE.mock[qj].k, k)) { qm = QUE.mock[qj]; break; } }
  const mst = qm ? (qm.s === 'wait' ? 'wait' : 'done') : '';
  const mockLbl = mst === 'done' ? t('jobs.card.mockDone') : mst === 'wait' ? t('jobs.card.mockWait') : t('jobs.card.mock');
  return { sv, off, st, atsLbl, mst, mockLbl };
}

function pulseHeart(btn) {
  if (!btn) return;
  if (btn._popTimer) { clearTimeout(btn._popTimer); btn._popTimer = 0; }
  btn.classList.remove('is-pop');
  void btn.offsetWidth;
  btn.classList.add('is-pop');
  const clear = () => {
    if (btn._popTimer) { clearTimeout(btn._popTimer); btn._popTimer = 0; }
    btn.classList.remove('is-pop');
  };
  btn.addEventListener('animationend', clear, { once: true });
  btn._popTimer = setTimeout(clear, 360);
}

/* 原地更新单张（或同岗位）卡片的收藏与队列按钮状态，避免重建整页 #rows 引起其他卡片爱心弹跳、Logo 闪动或焦点丢失。 */
export function syncJobCardState(k, opts) {
  const targetId = opts && opts.id != null ? String(opts.id) : '';
  const animatePop = Boolean(opts && opts.animatePop);
  let patchedRows = false;
  [$('#rows'), $('#coRows')].filter(Boolean).forEach((root) => {
    root.querySelectorAll('.job').forEach((card) => {
      const saveBtn = card.querySelector('button[data-save]');
      if (!saveBtn) return;
      const cardKey = saveBtn.dataset.save || '';
      const cardId = saveBtn.dataset.saveId || card.getAttribute('data-open') || '';
      const hit = (k && sameFavJob(cardKey, k)) || (targetId && cardId && cardId === targetId);
      if (!hit) return;
      const meta = cardActionMeta(cardKey || k, cardId || targetId);
      card.classList.toggle('is-saved', meta.sv);
      saveBtn.classList.toggle('on', meta.sv);
      saveBtn.setAttribute('aria-pressed', meta.sv ? 'true' : 'false');
      const saveLbl = t(meta.sv ? 'jobs.card.saved' : 'jobs.card.save');
      saveBtn.setAttribute('aria-label', saveLbl);
      saveBtn.setAttribute('title', saveLbl);
      if (animatePop && meta.sv) pulseHeart(saveBtn);
      else if (!meta.sv) saveBtn.classList.remove('is-pop');

      const atsBtn = card.querySelector('button[data-ats]');
      if (atsBtn) {
        atsBtn.className = 'act ats' + (meta.st ? ' ' + meta.st : '');
        atsBtn.disabled = Boolean(meta.off && meta.st !== 'done');
        atsBtn.innerHTML = '<i class="ichip">' + IC.spark + '</i>' + esc(meta.atsLbl);
      }
      const mockBtn = card.querySelector('button[data-mock]');
      if (mockBtn) {
        mockBtn.className = 'act mock' + (meta.mst ? ' ' + meta.mst : '');
        mockBtn.disabled = Boolean(meta.off && meta.mst !== 'done');
        mockBtn.innerHTML = '<i class="ichip">' + IC.chat + '</i>' + esc(meta.mockLbl);
      }
      if (root.id === 'rows') patchedRows = true;
    });
  });
  if (patchedRows) {
    lastRowsHTML = lastRenderedPageList.length
      ? batchRows(lastRenderedPageList, lastRenderedPageList.length)
      : '';
  }
  syncMobileSavedTab(state.S.tab, state.saved ? state.saved.size : 0);
}

export function jobHTML(j) {
  const k = key(j), jid = jobIdOf(j);
  const { sv, off, st, atsLbl, mst, mockLbl } = cardActionMeta(k, jid);
  const saveLbl = t(sv ? 'jobs.card.saved' : 'jobs.card.save');

  const brandHTML = '<div class="jbrand">'
    + '<button type="button" class="jbrand-go" data-open-company="' + esc(j.c) + '"'
    + ' aria-label="' + esc(t('jobs.card.openCompanyAria', { company: j.c })) + '"'
    + ' title="' + esc(j.c) + '">'
    + logoHTML(j)
    + '<span class="jco jco-link">' + esc(j.c) + '</span>'
    + '</button>'
    + '</div>';

  const skAll = (j.skills || []).filter(Boolean);
  const skShow = skAll.slice(0, 4), skRest = skAll.length - skShow.length;
  const skillsHTML = skAll.length
    ? '<div class="jsk">' + skShow.map((x) => '<span>' + esc(x) + '</span>').join('')
      + (skRest > 0 ? '<span class="more">+' + skRest + '</span>' : '') + '</div>'
    : '';

  const openAttr = jid ? ' data-open="' + esc(jid) + '" tabindex="0" role="group" aria-label="' + esc(t('jobs.card.viewAria', { title: j.title })) + '"' : '';
  const deadline = dayText(j.deadline);

  return '<div class="job' + (off ? ' off' : '') + (sv ? ' is-saved' : '') + '" data-co="' + esc(j.c) + '"' + openAttr + '>'
    + brandHTML
    + '<div class="jmain">'
    + '<div class="jt"><span class="jtitle">' + esc(j.title) + '</span>'
    + (off ? '<span class="jofftag">' + esc(t('jobs.card.offline')) + '</span>' : '')
    + '</div>'
    + factsHTML(j)
    + locGroupPanelHTML(j)
    + skillsHTML
    + '<div class="jfoot">'
    + '<div class="jtagline">'
    + (j.fresh ? '<span class="jnew">' + esc(t('jobs.card.newToday')) + '</span>' : '')
    + (j.ago > 0 ? '<span class="ago">' + esc(ago(j.ago)) + '</span>' : '')
    + (deadline ? '<span class="jdl">' + esc(t('jobs.card.deadline', { date: deadline })) + '</span>' : '')
    + '</div>'
    + '<div class="acts">'
    + '<button class="ico' + (sv ? ' on' : '') + '" type="button" data-save="' + esc(k) + '"' + (jid ? ' data-save-id="' + esc(jid) + '"' : '') + ' aria-pressed="' + (sv ? 'true' : 'false') + '" aria-label="' + esc(saveLbl) + '" title="' + esc(saveLbl) + '">' + IC.heart + '</button>'
    + '<button class="act ats' + (st ? ' ' + st : '') + '" data-ats="' + esc(k) + '"' + ((off && st !== 'done') ? ' disabled' : '') + '><i class="ichip">' + IC.spark + '</i>' + esc(atsLbl) + '</button>'
    + '<button class="act mock' + (mst ? ' ' + mst : '') + '" data-mock="' + esc(k) + '"' + ((off && mst !== 'done') ? ' disabled' : '') + '><i class="ichip">' + IC.chat + '</i>' + esc(mockLbl) + '</button>'
    + '</div>'
    + '</div>'
    + '</div>'
    + (off ? '<div class="offcut"><i></i><b>' + esc(t('jobs.card.offlineBanner')) + '</b><i></i></div>' : '')
    + '</div>';
}

function dedupe(list) {
  return foldSameTitleCrossLocation(list);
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
  const S = state.S;
  const out = sortJobsList(list.slice(), S.sort);
  if (S.tab === 'saved' || S.q.trim()) return out;
  return S.sort === 'rec' ? diversify(out) : out;
}

function totalInfo(deduped) {
  const lxr = window.LXR, S = state.S;
  const localOnly = S.tab === 'saved';
  const hasMore = !!(lxr && lxr.pagination && lxr.pagination.has_more);
  const windowOffset = !localOnly && S.tab === 'all' && lxr && Number.isFinite(lxr.jobsOffset)
    ? Math.max(0, lxr.jobsOffset)
    : 0;
  const guestPreviewCapped = isGuestSession() && !localOnly && S.tab === 'all'
    && lxr && ((Number(lxr.total) || 0) > state.jobs.length || lxr.totalUnknown);
  if (guestPreviewCapped) {
    return { n: Math.max(deduped.length, Number(lxr.total) || 0), unknown: Boolean(lxr.totalUnknown) };
  }
  if (lxr && lxr.totalUnknown && hasMore && !localOnly && S.tab === 'all') {
    return { n: Math.max(windowOffset + deduped.length, Number(lxr.total) || 0), unknown: true };
  }
  if (windowOffset > 0 && !localOnly && S.tab === 'all') {
    return { n: Math.max(windowOffset + deduped.length, Number(lxr && lxr.total) || 0), unknown: false };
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
    + t('jobs.fold.collapseFoot', { co: esc(co), n: extras.length })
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
      ? t('jobs.fold.other', { co: esc(co), n: extras.length })
      : t('jobs.fold.more', { co: esc(co), n: extras.length }))
    + '</span><span class="jfold-x">' + esc(expanded ? t('ui.collapse') : t('ui.expand')) + '</span></button>'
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

function hasRenderedJobCards() {
  const rows = $('#rows');
  return Boolean(rows && rows.querySelector('.job'));
}

function isJobsPending() {
  if (state.S.tab === 'saved' && !isGuestSession() && window.LXR && !window.LXR.favoritesReady && !state.favoriteJobs.length && !state.saved.size) {
    return true;
  }
  return !!window.LXR && !window.LXR.jobsReady && !window.LXR.jobsError;
}

function isColdLoading() {
  if (isJobsPending()) return true;
  if (state.serverFilterPending > 0 && !hasRenderedJobCards()) {
    const jempty = $('#jempty');
    const jerr = $('#jerror');
    const emptyVisible = Boolean(jempty && !jempty.hidden);
    const errVisible = Boolean(jerr && !jerr.hidden);
    if (!emptyVisible && !errVisible) return true;
  }
  return false;
}

export function syncJobsLoadingUI() {
  const recOpen = Boolean(hooks.isRecOpen && hooks.isRecOpen());
  const busy = !recOpen && (isJobsPending() || state.serverFilterPending > 0 || pageFetchingTarget > 0);
  const bar = $('#jobsProgress');
  if (bar) {
    bar.classList.toggle('on', busy);
    bar.setAttribute('aria-hidden', busy ? 'false' : 'true');
  }
  const rows = $('#rows');
  if (rows) {
    const hasCards = Boolean(rows.querySelector('.job'));
    const filteringCards = !recOpen && state.serverFilterPending > 0 && hasCards;
    rows.classList.toggle('is-filtering', filteringCards);
  }
}

export function scheduleSkeleton(delayMs) {
  syncJobsLoadingUI();
  if (skeletonTimer || skeletonDue) return;
  if (!isColdLoading()) return;
  const wait = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 300;
  skeletonTimer = setTimeout(() => {
    skeletonTimer = 0;
    if (!isColdLoading()) return;
    skeletonDue = true;
    renderJobsSkeleton();
  }, wait);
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
    + '<p class="jskel-text">' + esc(t('jobs.loadingSkeleton')) + '</p>'
    + cards
    + '</div>';
}

function renderJobsSkeleton(keepPager) {
  const rows = $('#rows');
  if (!rows) return;
  lastRowsHTML = '';
  lastRenderedPageList = [];
  rows.classList.remove('is-filtering');
  if (!$('#jobsSkeleton')) rows.innerHTML = jobsSkeletonHTML();
  rows.setAttribute('aria-busy', 'true');
  const jerr = $('#jerror'); if (jerr) jerr.hidden = true;
  const jempty = $('#jempty'); if (jempty) jempty.hidden = true;
  if (!keepPager) {
    const pager = $('#pager'); if (pager) pager.hidden = true;
  }
  syncJobsLoadingUI();
}

let pageFetchSeq = 0;
let pageFetchingTarget = 0;
let lastRenderedPage = 1;

export function cancelPageFetch() {
  pageFetchSeq += 1;
  pageFetchingTarget = 0;
  syncJobsLoadingUI();
}

function fetchPageFor(page, prevPage, opts) {
  const seq = ++pageFetchSeq;
  const retriedClamp = Boolean(opts && opts.retriedClamp);
  pageFetchingTarget = page;
  renderJobsSkeleton(true);

  if (window.LXR && typeof window.LXR.fetchPage === 'function') {
    window.LXR.fetchPage(page, PER).then((res) => {
      if (seq !== pageFetchSeq) return;
      pageFetchingTarget = 0;
      const incoming = Array.isArray(window.LXR.jobs) ? window.LXR.jobs.slice() : [];
      if (!incoming.length && page > 1 && res && res.total > 0) {
        const lastValidPage = Math.max(1, Math.ceil(res.total / PER));
        if (!retriedClamp && lastValidPage < page) {
          state.S.page = lastValidPage;
          toast(t('jobs.clampedPageToast', { n: fmtNum(lastValidPage) }));
          fetchPageFor(lastValidPage, prevPage, { retriedClamp: true });
          return;
        }
      }
      setJobs(incoming);
      renderJobs();
    }).catch((err) => {
      if (seq !== pageFetchSeq) return;
      pageFetchingTarget = 0;
      syncJobsLoadingUI();
      if (err && err.name === 'AbortError') return;
      if (Number.isFinite(prevPage) && prevPage >= 1 && prevPage !== state.S.page) {
        state.S.page = prevPage;
      }
      const serverMsg = err && typeof err.serverMessage === 'string' ? err.serverMessage.trim() : '';
      if (err && (err.code === 'INVALID_PAGE' || err.status === 429) && serverMsg) {
        toast(serverMsg);
      } else {
        toast(t('jobs.pageLoadFail'));
      }
      renderJobs();
    });
    return page;
  }

  window.LXR.loadMore().then((res) => {
    if (seq !== pageFetchSeq) return;
    pageFetchingTarget = 0;
    setJobs(Array.isArray(window.LXR.jobs) ? window.LXR.jobs.slice() : state.jobs);
    if (!res || !res.added) {
      const S = state.S;
      const maxPage = Math.max(1, Math.ceil(dedupe(jobFiltered()).length / PER));
      if (S.page > maxPage) S.page = maxPage;
    }
    renderJobs();
  }).catch(() => {
    if (seq !== pageFetchSeq) return;
    pageFetchingTarget = 0;
    syncJobsLoadingUI();
    if (Number.isFinite(prevPage) && prevPage >= 1 && prevPage !== state.S.page) {
      state.S.page = prevPage;
    }
    toast(t('jobs.loadFail'));
    renderJobs();
  });
  return page;
}

function renderTodayCount() {
  const el = $('#todayN');
  if (!el) return;
  const lxr = window.LXR || {};
  const stats = lxr.jobStats;
  const now = new Date();
  const productToday = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const valid = stats
    && stats.date === productToday
    && Number.isSafeInteger(stats.today)
    && stats.today >= 0;
  if (!valid) {
    el.textContent = '—';
    el.title = lxr.jobStatsError
      ? t('jobs.todayError', { err: lxr.jobStatsError })
      : t('jobs.todayLoading');
    return;
  }
  el.textContent = fmtNum(stats.today);
  el.title = t('jobs.todayTitleTz', { tz: stats.timeZone || 'Asia/Shanghai' });
}

export function renderJobs() {
  if (isJobsPending()) {
    syncJobsLoadingUI();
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
    S.page = 1;
    S.foldOpen = {};
  }
  const ordered = orderedJobs(deduped);
  const totalMeta = totalInfo(deduped);
  const total = totalMeta.n;
  const totalLabel = totalMeta.unknown ? fmtNum(total) + '+' : fmtNum(total);
  const hasMore = Boolean(window.LXR && window.LXR.pagination && window.LXR.pagination.has_more);
  const totalPages = Math.max(1, Math.ceil(total / PER), (totalMeta.unknown && hasMore) ? S.page + 1 : 1);
  const browsablePages = browsablePageLimit(totalPages);
  if (S.page > browsablePages) S.page = browsablePages;
  if (S.page < 1) S.page = 1;
  const localOnly = S.tab === 'saved';
  if (isGuestSession() && S.tab === 'all' && !localOnly) {
    const guestPages = Math.max(1, Math.ceil(GUEST_PREVIEW_CAP / PER));
    if (S.page > guestPages) S.page = guestPages;
  }
  const serverPaged = !localOnly && S.tab === 'all' && !isGuestSession()
    && window.LXR && typeof window.LXR.fetchPage === 'function';
  const windowOffset = serverPaged && Number.isFinite(window.LXR.jobsOffset)
    ? Math.max(0, window.LXR.jobsOffset)
    : 0;
  const canFetch = !localOnly && S.tab === 'all' && !isGuestSession()
    && window.LXR && (typeof window.LXR.fetchPage === 'function' || typeof window.LXR.loadMore === 'function');
  let pageStart = (S.page - 1) * PER;
  let pageEnd = Math.min(S.page * PER, total);
  const relStart = pageStart - windowOffset;
  const relEnd = pageEnd - windowOffset;
  const needFetch = total > 0 && canFetch && (serverPaged
    ? (relStart < 0 || (relStart > 0 && (relStart >= ordered.length || (ordered.length < relEnd && hasMore))))
    : (ordered.length < pageEnd && hasMore));
  if (needFetch) {
    if (pageFetchingTarget !== S.page) fetchPageFor(S.page, lastRenderedPage);
    syncJobsLoadingUI();
    renderPager(total, totalPages, browsablePages, totalMeta.unknown, windowOffset + ordered.length, pageEnd);
    return;
  }
  if (!serverPaged && ordered.length < pageEnd && !hasMore) {
    const maxPage = Math.max(1, Math.ceil(ordered.length / PER));
    if (S.page > maxPage) S.page = maxPage;
    pageStart = (S.page - 1) * PER;
    pageEnd = Math.min(S.page * PER, total);
  }
  const sliceStart = serverPaged ? Math.max(0, relStart) : pageStart;
  const sliceEnd = serverPaged
    ? Math.min(ordered.length, Math.max(sliceStart, relEnd))
    : Math.max(0, Math.min(pageEnd, ordered.length));
  const shown = serverPaged ? Math.min(pageStart + Math.max(0, sliceEnd - sliceStart), total) : sliceEnd;
  S.shown = S.page * PER;
  lastRenderedPage = S.page;
  syncSearchUI();
  const pageList = ordered.slice(sliceStart, sliceEnd);
  const nextHTML = pageList.length ? batchRows(pageList, pageList.length) : '';
  const hasSkeleton = Boolean(rowsEl && rowsEl.querySelector('#jobsSkeleton'));
  if (rowsEl && (hasSkeleton || nextHTML !== lastRowsHTML)) {
    rowsEl.innerHTML = nextHTML;
    lastRowsHTML = nextHTML;
    lastRenderedPageList = pageList.slice();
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
  const noSource = !ordered.length && !JOBS.length && !S.q.trim() && !activeFilters().length && !(window.LXR && window.LXR.serverActive);
  if (S.tab === 'all' && !noSource && !(window.LXR && window.LXR.jobsLoading) && typeof window.lrxTrackSearch === 'function') {
    const fList = activeFilters();
    if (S.q.trim() || fList.length) {
      window.lrxTrackSearch(S.q, total, {
        filters: fList.map((x) => `${x.f}:${x.v}`).join(',').slice(0, 120),
        filterCount: fList.length,
      });
    }
  }
  const jerr = $('#jerror');
  if (jerr) jerr.hidden = !noSource;
  const jempty = $('#jempty');
  if (jempty) jempty.hidden = ordered.length > 0 || noSource;
  if (ordered.length === 0 && !noSource) {
    const eh = $('#jempty h3'), ep = $('#jempty p');
    if (S.tab === 'saved') {
      if (state.saved.size) { eh.textContent = t('jobs.emptySavedFilteredTitle'); ep.textContent = t('jobs.emptySavedFilteredDesc'); }
      else { eh.textContent = t('jobs.emptySavedTitle'); ep.textContent = t('jobs.emptySavedDesc'); }
    } else {
      eh.textContent = t('jobs.emptyTitle');
      ep.textContent = t('jobs.emptyDesc');
    }
    const eb = $('#emptyReset');
    if (S.q.trim()) { eb.hidden = false; eb.textContent = t('jobs.clearSearch'); eb.dataset.act = 'q'; }
    else if (activeFilters().length) { eb.hidden = false; eb.textContent = t('jobs.emptyReset'); eb.dataset.act = 'f'; }
    else { eb.hidden = true; }
  }
  $('#cTot').textContent = totalLabel;
  const shownCount = serverPaged
    ? Math.min(pageStart + pageList.length, total)
    : Math.min(S.page * PER, ordered.length);
  const cShown = $('#cShown');
  if (cShown) cShown.textContent = t('jobs.shownCount', { shown: fmtNum(shownCount), total: totalLabel });
  const unknownHint = totalMeta.unknown
    ? t('jobs.unknownTotalHint', { n: fmtNum(total) })
    : '';
  const cTotEl = $('#cTot');
  if (cTotEl) { cTotEl.title = unknownHint; cTotEl.setAttribute('aria-label', unknownHint || t('jobs.totalRoles', { n: totalLabel })); }
  if (cShown) cShown.title = unknownHint;
  const favoritesBtn = $('#btnFavorites');
  if (favoritesBtn) {
    favoritesBtn.classList.toggle('on', S.tab === 'saved');
    favoritesBtn.setAttribute('aria-pressed', S.tab === 'saved' ? 'true' : 'false');
    favoritesBtn.setAttribute('aria-selected', S.tab === 'saved' ? 'true' : 'false');
  }
  const tabAll = $('#tabAll');
  if (tabAll) tabAll.classList.toggle('on', S.tab === 'all');
  syncMobileSavedTab(S.tab, state.saved ? state.saved.size : 0);
  renderFilterBar(total);
  renderAutoBar();
  saveFilters();
  renderPager(total, totalPages, browsablePages, totalMeta.unknown, windowOffset + ordered.length, shown);
  $('#sortLabel').textContent = (SORTS.filter((s) => s.k === S.sort)[0] || { t: t('sort.rec') }).t;
  renderTodayCount();
  $$('#sortPop button').forEach((b) => { b.classList.toggle('on', b.dataset.sort === S.sort); });
  paintBadges();
  writeJobsHash();
  hooks.renderFilterDock();
  const guestBar = $('#guestBar');
  if (guestBar) guestBar.hidden = !isGuestSession();
  if (hooks.syncRecVisibility) hooks.syncRecVisibility();
  syncJobsLoadingUI();
}

export function wireRowLogos(root) {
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

function browsablePageLimit(totalPages) {
  const S = state.S;
  if (S.tab === 'saved' || isGuestSession()) return totalPages;
  const p = window.LXR && window.LXR.pagination;
  const rawMax = p && Number.isFinite(Number(p.max_browsable)) && Number(p.max_browsable) > 0
    ? Number(p.max_browsable)
    : (p && Number.isFinite(Number(p.max_offset)) && Number(p.max_offset) > 0
        ? Number(p.max_offset)
        : 0);
  if (!rawMax || rawMax <= 0) return totalPages;
  const capPages = Math.max(1, Math.floor(rawMax / PER));
  return Math.min(totalPages, capPages);
}

function pageItems(totalPages, cur) {
  if (totalPages <= 7) {
    const all = [];
    for (let i = 1; i <= totalPages; i++) all.push(i);
    return all;
  }
  const pages = new Set([1, totalPages, cur - 1, cur, cur + 1]);
  if (cur <= 3) { pages.add(2); pages.add(3); pages.add(4); }
  if (cur >= totalPages - 2) { pages.add(totalPages - 1); pages.add(totalPages - 2); pages.add(totalPages - 3); }
  const sorted = Array.from(pages).filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i && n - sorted[i - 1] > 1) out.push('…');
    out.push(n);
  });
  return out;
}

function renderPager(total, totalPages, browsablePages, totalUnknown, loaded, shown) {
  const pg = $('#pager');
  if (!pg) return;
  const S = state.S;
  const displayPages = Math.max(1, browsablePages || totalPages || 1);
  const isCapped = displayPages < totalPages && !isGuestSession() && S.tab === 'all';
  state.pagerPages = displayPages;
  state.pagerTotalPages = Math.max(displayPages, totalPages || 1);
  const totalLabel = fmtNum(total) + (totalUnknown ? '+' : '');
  let html = '';
  if (displayPages > 1) {
    html += '<button class="pg pg-nav" type="button" data-pg="prev" aria-label="' + esc(t('ui.prevPage')) + '"' + (S.page <= 1 ? ' disabled' : '') + '>'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg></button>';
    pageItems(displayPages, S.page).forEach((it) => {
      if (it === '…') { html += '<span class="pgd" aria-hidden="true">…</span>'; return; }
      html += '<button class="pg' + (it === S.page ? ' on' : '') + '" type="button" data-pg="' + it + '"'
        + (it === S.page ? ' aria-current="page"' : '') + '>' + it + '</button>';
    });
    html += '<button class="pg pg-nav" type="button" data-pg="next" aria-label="' + esc(t('ui.nextPage')) + '"' + (S.page >= displayPages ? ' disabled' : '') + '>'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg></button>';
  }
  html += '<span class="pgtxt">' + esc(t('jobs.totalRoles', { n: totalLabel })) + '</span>';
  if (displayPages > 1) {
    const unit = t('jobs.jumpUnit');
    html += '<span class="pgjump">' + esc(t('jobs.jumpTo')) + ' <input id="pgJump" class="pgjump-in" type="number" inputmode="numeric" min="1" max="' + displayPages + '" value="' + S.page + '" aria-label="' + esc(t('jobs.jumpAria')) + '">' + (unit ? ' ' + esc(unit) : '')
      + ' <button class="pgjump-go" id="pgGo" type="button">' + esc(t('jobs.jumpBtn')) + '</button></span>';
  }
  if (isCapped) {
    html += '<span class="pgcap">' + esc(t('jobs.pageCapHint', { max: fmtNum(displayPages) })) + '</span>';
  }
  pg.hidden = !(total > 0);
  pg.classList.toggle('has-pages', displayPages > 1);
  pg.innerHTML = html;

  let box = $('#lxrMore');
  if (!box) {
    box = document.createElement('div');
    box.id = 'lxrMore';
    box.className = 'lxrmore';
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
        + '<strong>' + esc(t('jobs.guestCapTitle', { cap: GUEST_PREVIEW_CAP })) + '</strong>'
        + '<span>' + esc(t('jobs.guestCapDesc', { total: fmtNum(rawTotal) + (totalUnknown ? '+' : '') })) + '</span>'
        + '</div>'
        + '<button class="btn-lime gu-btn" type="button" data-guest-unlock>' + esc(t('jobs.guestCapBtn')) + '</button>'
        + '</div>';
      return;
    }
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = true;
  box.innerHTML = '';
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
        ? t('jobs.fold.other', { co: esc(co), n: extras.length })
        : t('jobs.fold.more', { co: esc(co), n: extras.length });
    }
    const actionEl = btn.querySelector('.jfold-x');
    if (actionEl) actionEl.textContent = expanded ? t('ui.collapse') : t('ui.expand');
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
