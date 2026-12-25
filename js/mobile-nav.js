// Mobile minimal shell controller: 3-tab bottom bar (Jobs / Saved / Me),
// desktop-only feature gate actions (copy desktop link / back to jobs),
// and safe drawer compatibility helpers.
import { state, hooks } from './state.js';
import { t } from './i18n-mod.js';

const MOBILE_MQ = '(max-width: 900px)';
const DESKTOP_ONLY_VIEWS = new Set(['diag', 'ats', 'mock', 'resume']);

let initialized = false;
let lastTrigger = null;

function $(sel, root) {
  return (root || document).querySelector(sel);
}

function $$(sel, root) {
  return Array.from((root || document).querySelectorAll(sel));
}

export function isMobileViewport() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia(MOBILE_MQ).matches;
}

export function isMobileDesktopOnlyView(viewId) {
  return isMobileViewport() && DESKTOP_ONLY_VIEWS.has(String(viewId || ''));
}

function isNavOpen() {
  return document.body.classList.contains('nav-open');
}

export function openMobileNav(trigger) {
  if (!isMobileViewport()) return;
  const snav = $('#snav');
  const btn = $('#navBtn');
  const mask = $('#navMask');
  if (!snav) return;
  lastTrigger = trigger || document.activeElement || btn;
  document.body.classList.add('nav-open');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  if (mask) mask.setAttribute('aria-hidden', 'false');
  snav.setAttribute('aria-hidden', 'false');
}

export function closeMobileNav(restoreFocus = false) {
  const wasOpen = isNavOpen();
  const snav = $('#snav');
  const btn = $('#navBtn');
  const mask = $('#navMask');
  document.body.classList.remove('nav-open');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  if (mask) mask.setAttribute('aria-hidden', 'true');
  if (snav) {
    if (isMobileViewport()) snav.setAttribute('aria-hidden', 'true');
    else snav.removeAttribute('aria-hidden');
  }
  if (wasOpen && restoreFocus && lastTrigger && document.contains(lastTrigger) && typeof lastTrigger.focus === 'function') {
    try { lastTrigger.focus({ preventScroll: true }); } catch (e) { lastTrigger.focus(); }
  }
  lastTrigger = null;
}

export function toggleMobileNav(trigger) {
  if (isNavOpen()) closeMobileNav(true);
  else openMobileNav(trigger);
}

function activeMobileTabFor(viewId, jobsTab) {
  const v = String(viewId || state.view || 'jobs');
  const jt = String(jobsTab || (state.S && state.S.tab) || 'all');
  if (v === 'jobs') return jt === 'saved' ? 'saved' : 'jobs';
  if (v === 'company') return 'jobs';
  if (v === 'me' || v === 'pts') return 'me';
  return '';
}

export function syncMobileNav(viewId, jobsTab) {
  const active = activeMobileTabFor(viewId, jobsTab);
  if (active) document.body.dataset.mobTab = active;
  else delete document.body.dataset.mobTab;

  $$('#mnav .mnv').forEach((item) => {
    const on = Boolean(active && item.dataset.mobTab === active);
    item.classList.toggle('on', on);
    if (on) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });

  const savedHd = $('#mobSavedHd');
  if (savedHd) {
    const showSaved = String(viewId || state.view) === 'jobs' && String(jobsTab || (state.S && state.S.tab)) === 'saved';
    savedHd.hidden = !showSaved;
  }
}

export function syncMobileSavedTab(jobsTab, savedCount) {
  if (typeof savedCount === 'number') {
    syncMobileNavBadges(0, 0, savedCount);
  }
  syncMobileNav(state.view, jobsTab);
}

export function syncMobileNavBadges(_atsCount, _mockCount, savedCount) {
  const el = $('#mnbSaved');
  if (!el) return;
  const n = typeof savedCount === 'number'
    ? savedCount
    : (state.saved ? state.saved.size : 0);
  el.textContent = n > 99 ? '99+' : String(n);
  el.classList.toggle('on', n > 0);
}

function copyDesktopUrl() {
  const url = (typeof location !== 'undefined' && location.href) ? location.href : 'https://liorvix.com/app';
  const showOk = () => {
    if (typeof hooks.toast === 'function') hooks.toast(t('mob.desk.copiedToast'));
  };
  const showFallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) { showOk(); return; }
    } catch (e) {}
    if (typeof hooks.toast === 'function') hooks.toast(t('mob.desk.copyFailToast'));
  };

  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(url).then(showOk, showFallback);
  } else {
    showFallback();
  }
}

function handleMobileTabClick(tab) {
  if (tab === 'jobs') {
    if (typeof hooks.setJobsTab === 'function') {
      hooks.setJobsTab('all');
    } else if (typeof hooks.go === 'function') {
      hooks.go('jobs');
    }
    return;
  }
  if (tab === 'saved') {
    if (typeof hooks.setJobsTab === 'function') {
      hooks.setJobsTab('saved');
    } else {
      const fav = $('#btnFavorites');
      if (fav) fav.click();
    }
    return;
  }
  if (tab === 'me') {
    if (typeof hooks.go === 'function') hooks.go('me');
  }
}

export function initMobileNav() {
  if (initialized) return;
  initialized = true;

  const btn = $('#navBtn');
  const closeBtn = $('#navClose');
  const mask = $('#navMask');
  const mnav = $('#mnav');

  if (btn) btn.addEventListener('click', (e) => { e.preventDefault(); toggleMobileNav(btn); });
  if (closeBtn) closeBtn.addEventListener('click', (e) => { e.preventDefault(); closeMobileNav(true); });
  if (mask) mask.addEventListener('click', () => closeMobileNav(false));

  if (mnav) {
    mnav.addEventListener('click', (e) => {
      const tabBtn = e.target.closest('[data-mob-tab]');
      if (!tabBtn) return;
      e.preventDefault();
      handleMobileTabClick(tabBtn.dataset.mobTab);
    });
  }

  document.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-mob-copy-desktop]');
    if (copyBtn) {
      e.preventDefault();
      copyDesktopUrl();
      return;
    }
    const backJobs = e.target.closest('[data-mob-go-jobs]');
    if (backJobs) {
      e.preventDefault();
      handleMobileTabClick('jobs');
    }
  });

  if (window.matchMedia) {
    const mq = window.matchMedia(MOBILE_MQ);
    const onBp = () => {
      const snav = $('#snav');
      if (!mq.matches) closeMobileNav(false);
      else if (!isNavOpen() && snav) snav.setAttribute('aria-hidden', 'true');
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onBp);
    else if (typeof mq.addListener === 'function') mq.addListener(onBp);
    onBp();
  }

  const activeView = $('.view.on');
  const vid = (activeView && activeView.id && activeView.id.startsWith('v-')) ? activeView.id.slice(2) : 'jobs';
  syncMobileNav(vid, state.S && state.S.tab);
  syncMobileNavBadges(0, 0, state.saved ? state.saved.size : 0);
}
