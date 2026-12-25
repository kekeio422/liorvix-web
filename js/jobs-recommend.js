// R-3b: "为你推荐" Top-30 panel inside #v-jobs (all states, skeleton, score & disclaimer).
import { state, hooks, jobIdOf, jobKey } from './state.js';
import { $, esc, go, companyMonogram, companyTone, sameOriginLogoUrl } from './ui.js';
import { inQueue, isSaved, isOpt } from './queue.js';
import { loadResume } from './lazy-modules.js';
import { requireAuth } from './auth-modal.js';
import {
  activeRealResumeId, applyResumeContextPrefill, maybeAutoPrefillFromResume,
  markPrefillTouched, resetPrefillFlag,
} from './jobs-prefill.js';
import { t, onLocaleChange } from './i18n-mod.js';

export { maybeAutoPrefillFromResume, markPrefillTouched };

let recOpen = false;
let recLoading = false;
let recError = null;
let recData = null;
let recAbort = null;

export function isRecommendationsOpen() {
  return recOpen;
}

export function resetPrefillRuntime() {
  resetPrefillFlag();
  recOpen = false;
  recLoading = false;
  recError = null;
  recData = null;
  if (recAbort) {
    try { recAbort.abort(); } catch (e) {}
    recAbort = null;
  }
  syncRecVisibility();
}

export function syncRecVisibility() {
  const panel = $('#recPanel');
  const rows = $('#rows');
  const empty = $('#jempty');
  const err = $('#jerror');
  const more = $('#lxrMore');
  const foot = document.querySelector('#v-jobs .bfoot');
  const btn = $('#btnForYou');
  const tabAll = $('#tabAll');
  const fav = $('#btnFavorites');

  if (panel) panel.hidden = !recOpen;
  if (rows) rows.hidden = recOpen;
  if (recOpen) {
    if (empty) empty.hidden = true;
    if (err) err.hidden = true;
    if (more) more.hidden = true;
  }
  if (foot) foot.hidden = recOpen;
  if (btn) {
    btn.classList.toggle('on', recOpen);
    btn.setAttribute('aria-pressed', recOpen ? 'true' : 'false');
    btn.setAttribute('aria-selected', recOpen ? 'true' : 'false');
  }
  if (tabAll) {
    const on = !recOpen && state.S.tab === 'all';
    tabAll.classList.toggle('on', on);
    tabAll.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (fav) {
    const on = !recOpen && state.S.tab === 'saved';
    fav.classList.toggle('on', on);
    fav.setAttribute('aria-pressed', on ? 'true' : 'false');
    fav.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (hooks.syncJobsLoadingUI) hooks.syncJobsLoadingUI();
}

export function closeRecommendations(skipRender) {
  if (!recOpen) {
    syncRecVisibility();
    return;
  }
  recOpen = false;
  syncRecVisibility();
  if (!skipRender && hooks.renderJobs) hooks.renderJobs();
}

function recLogoHTML(j) {
  const rawSrc = String(j.logo || '');
  const src = sameOriginLogoUrl(rawSrc);
  const fb = String(j.logoFallback || '') || (src !== rawSrc ? rawSrc : '');
  const mono = companyMonogram(j.c || j.i || '?');
  const tone = companyTone(j.c || j.i || '');
  return '<div class="tile' + (src ? ' has-img ok' : '') + '" aria-hidden="true">'
    + '<span class="tmono t' + tone + '">' + esc(mono) + '</span>'
    + (src ? '<img class="timg ok" src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer"'
      + (fb && fb !== src ? ' data-fb="' + esc(fb) + '"' : '') + '>' : '')
    + '</div>';
}

function recSkeletonHTML() {
  const cards = [0, 1, 2, 3].map(() => (
    '<div class="rec-skel" aria-hidden="true">'
    + '<div class="rec-skel-bar w1"></div>'
    + '<div class="rec-skel-bar w2"></div>'
    + '<div class="rec-skel-bar w3"></div>'
    + '</div>'
  )).join('');
  return '<div class="rec-head">'
    + '<div><h3>' + esc(t('rec.loadingTitle')) + '</h3>'
    + '<p class="rec-sub">' + esc(t('rec.scopeNote')) + '</p></div>'
    + '<button class="btn-ghost" type="button" data-rec-back>' + esc(t('rec.backToJobs')) + '</button>'
    + '</div><div class="rec-list">' + cards + '</div>';
}

function recEmptyStateHTML(title, body, ctaHtml) {
  return '<div class="rec-head">'
    + '<div><h3>' + esc(t('jobs.forYou')) + '</h3><p class="rec-sub">' + esc(t('rec.scopeNote')) + '</p></div>'
    + '<button class="btn-ghost" type="button" data-rec-back>' + esc(t('rec.backToJobs')) + '</button>'
    + '</div>'
    + '<div class="rec-empty">'
    + '<h4>' + esc(title) + '</h4>'
    + '<p>' + esc(body) + '</p>'
    + '<div class="rec-empty-acts">' + (ctaHtml || '')
    + '<button class="btn-ghost" type="button" data-rec-back>' + esc(t('rec.backToJobs')) + '</button>'
    + '</div></div>';
}

function recKeyOf(j) {
  if (!j) return '';
  if (j.k && String(j.k).indexOf('|') > -1) return String(j.k);
  if (j.c && j.title) return jobKey(j);
  return String(j.k || j.id || '');
}

function recCardHTML(j, showScore) {
  const r = j.rec || {};
  const rank = r.rank || '';
  const score = (showScore && typeof r.display_score === 'number') ? Math.round(r.display_score) : null;
  const reasons = Array.isArray(r.reasons) ? r.reasons.slice(0, 2) : [];
  const gap = typeof r.gap === 'string' && r.gap.trim() ? r.gap.trim() : '';
  const k = recKeyOf(j);
  const jid = jobIdOf(j);
  if (k && j) {
    state.matchCards[k] = j;
    if (jid && window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(k, jid);
  }
  const sv = isSaved(k);
  const od = isOpt(k);
  const atsQueued = inQueue('ats', k);
  const mockQueued = inQueue('mock', k);

  const metaBits = [];
  if (j.city && j.city !== '—') metaBits.push(j.city);
  if (j.kind) metaBits.push(j.kind === '实习' ? t('label.kind.intern') : j.kind === '校招' ? t('label.kind.newgrad') : j.kind === '社招' ? t('label.kind.exp') : j.kind === '兼职' ? t('label.kind.parttime') : j.kind === '合同' ? t('label.kind.contract') : j.kind);
  if (j.level) metaBits.push(j.level);
  if (j.pay > 0 && j.payText && j.payText !== '面议' && j.payText !== '面議' && j.payText !== 'Negotiable') metaBits.push(j.payText);

  return '<article class="rec-card" data-open="' + esc(jid) + '" tabindex="0">'
    + '<div class="rec-top">'
    + recLogoHTML(j)
    + '<div class="rec-main">'
    + '<div class="rec-titleline">'
    + (rank ? '<span class="rec-rank">#' + esc(String(rank)) + '</span>' : '')
    + '<h4 class="rec-title">' + esc(j.title) + '</h4>'
    + '</div>'
    + '<div class="rec-co">' + esc(j.c)
    + (metaBits.length ? ' <span>· ' + esc(metaBits.join(' · ')) + '</span>' : '') + '</div>'
    + '</div>'
    + (score !== null
      ? '<div class="rec-score" title="' + esc(t('rec.disclaimer')) + '"><b>' + score + '</b><span>' + esc(t('detail.match.scoreLbl')) + '</span></div>'
      : '')
    + '</div>'
    + (reasons.length
      ? '<ul class="rec-reasons">' + reasons.map((txt) => '<li>' + esc(txt) + '</li>').join('') + '</ul>'
      : '')
    + (gap ? '<div class="rec-gap"><span>' + esc(t('rec.gapPrefix')) + '</span>' + esc(gap) + '</div>' : '')
    + '<div class="rec-acts">'
    + '<button type="button" class="btn-ghost" data-view="' + esc(jid) + '">' + esc(t('detail.sim.viewDetails')) + '</button>'
    + '<button type="button" class="btn-ghost' + (sv ? ' on' : '') + '" data-save="' + esc(k) + '"' + (jid ? ' data-save-id="' + esc(jid) + '"' : '') + '>' + esc(sv ? t('jobs.card.saved') : t('jobs.card.save')) + '</button>'
    + '<button type="button" class="btn-ghost' + (od ? ' done' : '') + '" data-ats="' + esc(k) + '">' + esc(od ? t('jobs.card.atsDone') : atsQueued ? t('jobs.card.atsWait') : t('jobs.card.ats')) + '</button>'
    + '<button type="button" class="btn-ghost" data-mock="' + esc(k) + '">' + esc(mockQueued ? t('jobs.card.mockWait') : t('jobs.card.mock')) + '</button>'
    + '</div>'
    + '</article>';
}

export function renderRecommendationsPanel() {
  const panel = $('#recPanel');
  if (!panel) return;
  syncRecVisibility();
  if (!recOpen) return;

  if (recLoading) { panel.innerHTML = recSkeletonHTML(); return; }
  if (recError) {
    panel.innerHTML = recEmptyStateHTML(t('rec.errTitle'), recError, '<button class="btn-lime" type="button" data-rec-retry>' + esc(t('ui.retry')) + '</button>');
    return;
  }
  const data = recData;
  if (!data) { panel.innerHTML = recSkeletonHTML(); return; }
  const meta = data.meta || {};
  const status = data.status || 'ready';

  if (status === 'no_resume') {
    panel.innerHTML = recEmptyStateHTML(
      t('rec.noResumeTitle'),
      t('rec.noResumeDesc'),
      '<button class="btn-lime" type="button" data-go="resume">' + esc(t('rec.goUpload')) + '</button>',
    );
    return;
  }
  if (status === 'parsing') {
    panel.innerHTML = recEmptyStateHTML(
      t('rec.parsingTitle'),
      t('rec.parsingDesc'),
      '<button class="btn-lime" type="button" data-rec-retry>' + esc(t('rec.recheck')) + '</button>',
    );
    return;
  }
  if (status === 'needs_confirmation') {
    const rid = meta.resumeId || activeRealResumeId();
    panel.innerHTML = recEmptyStateHTML(
      t('rec.confirmTitle'),
      t('rec.confirmDesc'),
      '<button class="btn-lime" type="button" data-rec-confirm="' + esc(String(rid || '')) + '">' + esc(t('rec.goConfirm')) + '</button>',
    );
    return;
  }
  if (status === 'disabled' || status === 'market_unavailable') {
    panel.innerHTML = recEmptyStateHTML(
      status === 'disabled' ? t('rec.disabledTitle') : t('rec.marketTitle'),
      meta.reason || t('rec.marketFallback'),
      '',
    );
    return;
  }
  const items = Array.isArray(data.items) ? data.items : [];
  if (status === 'no_candidates' || !items.length) {
    panel.innerHTML = recEmptyStateHTML(
      t('rec.noCandTitle'),
      t('rec.noCandDesc'),
      '<button class="btn-lime" type="button" data-rec-refresh>' + esc(t('rec.recompute')) + '</button>',
    );
    return;
  }

  const showScore = meta.showScore !== false;
  const disclaimer = meta.disclaimer || t('rec.disclaimer');
  const scopeNote = meta.scopeNote || t('rec.scopeNote');
  const cacheTag = meta.cached ? '<span class="rec-badge">' + esc(t('rec.cachedBadge')) + '</span>' : '';

  panel.innerHTML = '<div class="rec-head">'
    + '<div>'
    + '<div class="rec-headline"><h3>' + esc(t('rec.topTitle', { n: items.length })) + '</h3>' + cacheTag + '</div>'
    + '<p class="rec-sub">' + esc(scopeNote) + ' · ' + esc(disclaimer) + '</p>'
    + '</div>'
    + '<div class="rec-hacts">'
    + '<button class="btn-ghost" type="button" data-rec-refresh>' + esc(t('rec.refresh')) + '</button>'
    + '<button class="btn-ghost" type="button" data-rec-back>' + esc(t('rec.backToJobs')) + '</button>'
    + '</div>'
    + '</div>'
    + '<div class="rec-list">' + items.map((item) => recCardHTML(item, showScore)).join('') + '</div>';
}

export function openRecommendations(options) {
  const refresh = Boolean(options && options.refresh);
  requireAuth({ type: 'recommendations' }, t('rec.authReason'), () => {
    if (state.view !== 'jobs') go('jobs');
    recOpen = true;
    recLoading = true;
    recError = null;
    if (recAbort) { try { recAbort.abort(); } catch (e) {} }
    recAbort = typeof AbortController === 'function' ? new AbortController() : null;
    renderRecommendationsPanel();

    if (!window.LXR || typeof window.LXR.jobRecommendations !== 'function') {
      recLoading = false;
      recError = t('rec.serviceUnavailable');
      renderRecommendationsPanel();
      return;
    }

    const rid = activeRealResumeId(options && options.resumeId);
    window.LXR.jobRecommendations(rid, { refresh, signal: recAbort ? recAbort.signal : undefined })
      .then((res) => {
        recLoading = false;
        recData = res;
        if (res && Array.isArray(res.items) && res.items.length) {
          res.items.forEach((j) => {
            const rk = recKeyOf(j);
            if (!rk) return;
            state.matchCards[rk] = j;
            if (j.id && window.LXR && window.LXR.idByKey) window.LXR.idByKey.set(rk, j.id);
          });
        }
        renderRecommendationsPanel();
      })
      .catch((err) => {
        if (err && err.name === 'AbortError') return;
        recLoading = false;
        recError = (err && err.message) || t('rec.networkErr');
        renderRecommendationsPanel();
      });
  });
}

onLocaleChange(() => {
  if (recOpen) openRecommendations({ refresh: false });
});

export function handleRecClick(e) {
  if (e.target.closest('[data-rec-open]')) {
    if (recOpen) closeRecommendations();
    else openRecommendations();
    return true;
  }
  if (e.target.closest('[data-rec-back]')) { closeRecommendations(); return true; }
  if (e.target.closest('[data-rec-retry]')) { openRecommendations({ refresh: false }); return true; }
  if (e.target.closest('[data-rec-refresh]')) { openRecommendations({ refresh: true }); return true; }
  const confirmBtn = e.target.closest('[data-rec-confirm]');
  if (confirmBtn) {
    const rid = confirmBtn.dataset.recConfirm;
    closeRecommendations(true);
    go('resume');
    if (rid) loadResume().then(({ resumeSeg }) => resumeSeg.openSegPanel(rid));
    return true;
  }
  const rjobs = e.target.closest('[data-rjobs]');
  if (rjobs) {
    const rid = rjobs.dataset.rjobs;
    go('jobs');
    applyResumeContextPrefill(rid, { force: true, silent: false, onApplied: () => closeRecommendations(true) });
    return true;
  }
  return false;
}
