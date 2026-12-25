// On-demand feature bundle & locale pack loader (Stage P2-2).
// Keeps /app#jobs cold loads lean (especially on mobile where ATS/Diag/Mock/Resume are desktop-gated),
// while desktop users get instant hover/focus prefetch on sidebar links and cached zero-latency re-entry.
import { applyDom } from './i18n-mod.js';

const LOCALE_URLS = {
  ats: '/js/locales/ats.js?v=20261225-seg-auto1',
  mock: '/js/locales/mock.js?v=20261223-i18n1',
};

const localePromises = Object.create(null);
const loaded = { ats: null, mock: null, resume: null, resumeSeg: null };
const pending = { ats: null, mock: null, resume: null };

function loadLocalePack(name) {
  const url = LOCALE_URLS[name];
  if (!url) return Promise.resolve();
  if (localePromises[name]) return localePromises[name];
  const existing = document.querySelector('script[data-lazy-locale="' + name + '"]');
  if (existing && existing.dataset.loaded === '1') {
    localePromises[name] = Promise.resolve();
    return localePromises[name];
  }
  localePromises[name] = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    s.setAttribute('data-lazy-locale', name);
    s.onload = () => {
      s.dataset.loaded = '1';
      try { applyDom(document); } catch (e) {}
      resolve();
    };
    s.onerror = () => {
      delete localePromises[name];
      resolve();
    };
    document.head.appendChild(s);
  });
  return localePromises[name];
}

export function peekAts() { return loaded.ats; }
export function peekMock() { return loaded.mock; }
export function peekResume() { return loaded.resume; }
export function peekResumeSeg() { return loaded.resumeSeg || (loaded.resume && loaded.resume.resumeSeg) || null; }

export function loadAts() {
  if (loaded.ats) return Promise.resolve(loaded.ats);
  if (pending.ats) return pending.ats;
  pending.ats = Promise.all([
    loadLocalePack('ats'),
    import('./ats.js'),
    import('./ats-exit.js'),
    import('./ats-workspace.js'),
    import('./ats-dashboard.js'),
    import('./ats-empty.js'),
    import('./resume-seg.js'),
  ]).then(([, ats, atsExit, atsWorkspace, atsDashboard, atsEmpty, resumeSeg]) => {
    const bundle = { ats, atsExit, atsWorkspace, atsDashboard, atsEmpty };
    loaded.ats = bundle;
    loaded.resumeSeg = resumeSeg;
    try { atsWorkspace.bindAtsWorkspaceInputs(); } catch (e) {}
    try { atsDashboard.bindDiagSelectEvents(); } catch (e) {}
    try { atsEmpty.bindAtsEmpty(); } catch (e) {}
    try { applyDom(document); } catch (e) {}
    return bundle;
  }).catch((err) => {
    pending.ats = null;
    throw err;
  });
  return pending.ats;
}

export function loadMock() {
  if (loaded.mock) return Promise.resolve(loaded.mock);
  if (pending.mock) return pending.mock;
  pending.mock = Promise.all([
    loadLocalePack('mock'),
    import('./mock.js'),
    import('./mock-setup.js'),
  ]).then(([, mock, mockSetup]) => {
    const bundle = { mock, mockSetup };
    loaded.mock = bundle;
    try { mockSetup.bindMockSetupInputs(); } catch (e) {}
    try { applyDom(document); } catch (e) {}
    return bundle;
  }).catch((err) => {
    pending.mock = null;
    throw err;
  });
  return pending.mock;
}

export function loadResume() {
  if (loaded.resume) return Promise.resolve(loaded.resume);
  if (pending.resume) return pending.resume;
  pending.resume = Promise.all([
    import('./resume.js'),
    import('./resume-seg.js'),
    import('./resume-parser.js'),
  ]).then(([resume, resumeSeg, resumeParser]) => {
    const bundle = { resume, resumeSeg, resumeParser };
    loaded.resume = bundle;
    loaded.resumeSeg = resumeSeg;
    try { resume.initFolderDrag(); } catch (e) {}
    return bundle;
  }).catch((err) => {
    pending.resume = null;
    throw err;
  });
  return pending.resume;
}

function isDesktopViewport() {
  try { return typeof window !== 'undefined' && window.innerWidth > 900; } catch (e) { return true; }
}

// Desktop hover/focus intent prefetch on sidebar links:
// 0 wasted bytes for job-only & mobile visitors, near-instant click response for desktop ATS/Mock/Resume users.
export function bindNavPrefetch() {
  const nav = document.getElementById('snav');
  if (!nav || nav.dataset.lazyPrefetchBound === '1') return;
  nav.dataset.lazyPrefetchBound = '1';
  const warm = (el) => {
    if (!isDesktopViewport() || !el) return;
    const goTarget = el.getAttribute('data-go');
    if (goTarget === 'ats' || goTarget === 'diag') loadAts().catch(() => {});
    else if (goTarget === 'mock') loadMock().catch(() => {});
    else if (goTarget === 'resume') loadResume().catch(() => {});
  };
  nav.addEventListener('pointerenter', (e) => {
    const link = e.target && e.target.closest ? e.target.closest('.nv[data-go]') : null;
    if (link) warm(link);
  }, true);
  nav.addEventListener('focusin', (e) => {
    const link = e.target && e.target.closest ? e.target.closest('.nv[data-go]') : null;
    if (link) warm(link);
  });
}
