// 2-step lightweight onboarding modal for newly registered users without a resume yet.
import { state, isGuestSession, saveFilters, resetList } from './state.js';
import { $, $$, toast } from './ui.js';
import { t } from './i18n-mod.js';
import { applyServerFilters } from './filters.js';
import { specialtyFromFunctions } from './filter-specialty.js';
import { upRun } from './me-upload.js';

let obBound = false;

function currentUserKey() {
  const lxr = window.LXR;
  const id = (lxr && lxr.authMe && lxr.authMe.user && lxr.authMe.user.id)
    || (lxr && lxr.profile && lxr.profile.id)
    || (lxr && typeof lxr.readSession === 'function' && lxr.readSession()?.user?.id)
    || '';
  return String(id || '').trim();
}

function onboardDoneKey() {
  const uid = currentUserKey();
  return uid ? 'liorvix.onboard.done.' + uid : '';
}

export function isOnboardingDone() {
  const key = onboardDoneKey();
  if (!key) return true;
  try {
    return localStorage.getItem(key) === '1';
  } catch (e) {
    return false;
  }
}

export function markOnboardingDone() {
  const key = onboardDoneKey();
  if (!key) return;
  try { localStorage.setItem(key, '1'); } catch (e) {}
}

function shouldShowOnboarding() {
  if (isGuestSession()) return false;
  if (isOnboardingDone()) return false;
  const lxr = window.LXR;
  if (!lxr) return false;
  if (lxr.authMe && typeof lxr.authMe.hasResume === 'boolean') {
    return !lxr.authMe.hasResume && !lxr.authMe.onboardingCompleted;
  }
  if (lxr.resumesReady) {
    return Array.isArray(lxr.resumeItems) && lxr.resumeItems.length === 0;
  }
  return false;
}

function setObStep(step) {
  const s1 = $('#obStep1');
  const s2 = $('#obStep2');
  const d1 = $('#obDot1');
  const d2 = $('#obDot2');
  if (s1) s1.hidden = step !== 1;
  if (s2) s2.hidden = step !== 2;
  if (d1) d1.classList.toggle('on', step === 1);
  if (d2) d2.classList.toggle('on', step === 2);
}

export function openOnboarding() {
  const mask = $('#onboardMask');
  if (!mask) return;
  setObStep(1);
  mask.classList.add('on');
  mask.setAttribute('aria-hidden', 'false');
}

export function closeOnboarding(done) {
  const mask = $('#onboardMask');
  if (!mask) return;
  if (done) markOnboardingDone();
  mask.classList.remove('on');
  mask.setAttribute('aria-hidden', 'true');
}

export function maybeShowOnboarding() {
  if (shouldShowOnboarding()) openOnboarding();
}

function selectedValues(attr) {
  return $$('#onboardMask [' + attr + '].on')
    .map((el) => el.getAttribute(attr))
    .filter(Boolean);
}

export function initOnboarding() {
  if (obBound) return;
  const mask = $('#onboardMask');
  if (!mask) return;
  obBound = true;

  mask.addEventListener('click', (e) => {
    const chip = e.target.closest('.ob-chip');
    if (chip) {
      const next = !chip.classList.contains('on');
      chip.classList.toggle('on', next);
      chip.setAttribute('aria-pressed', next ? 'true' : 'false');
      return;
    }
    if (e.target === mask || e.target.closest('[data-obskip]')) {
      closeOnboarding(true);
      toast(t('onb.toastSkip'));
    }
  });

  const nextBtn = $('#obNext');
  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      const countries = selectedValues('data-ob-cc');
      const kinds = selectedValues('data-ob-kind');
      const funcs = selectedValues('data-ob-func');
      if (countries.length) state.S.country = countries;
      if (kinds.length) state.S.kind = kinds;
      if (funcs.length) {
        const mapped = specialtyFromFunctions(funcs);
        if (mapped.domains.length) state.S.domain = mapped.domains;
        if (mapped.tracks.length) state.S.track = mapped.tracks;
        state.S.func = [];
      }
      if (countries.length || kinds.length || funcs.length) {
        state.S.page = 1;
        saveFilters();
        resetList();
        applyServerFilters();
      }
      setObStep(2);
    });
  }

  const finishBtn = $('#obFinish');
  if (finishBtn) {
    finishBtn.addEventListener('click', () => {
      closeOnboarding(true);
      toast(t('onb.toastDone'));
    });
  }

  const fileInput = $('#obFile');
  const fileBtn = $('#obFileBtn');
  if (fileBtn && fileInput) {
    fileBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      closeOnboarding(true);
      upRun(f.name, f);
      toast(t('onb.toastParsing'));
    });
  }
}
