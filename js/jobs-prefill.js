// R-3a: Resume-driven one-time filter prefill ("相关岗位").
import { state, hooks, DIMS, lsGet, lsSet, isGuestSession } from './state.js';
import { $, toast } from './ui.js';
import { t } from './i18n-mod.js';
import { applyServerFilters, syncVisaUI, renderAutoBar } from './filters.js';
import { specialtyFromFunctions } from './filter-specialty.js';

const K_REC_PREFILL = 'lrx_app_rec_prefill_v1';
let prefillInFlight = false;

function readPrefillRecord() {
  const raw = lsGet(K_REC_PREFILL, null);
  return raw && typeof raw === 'object' ? raw : null;
}

function writePrefillRecord(rec) {
  lsSet(K_REC_PREFILL, rec);
}

/** Called when user manually edits/clears filters so reload will not override them. */
export function markPrefillTouched() {
  const cur = readPrefillRecord();
  if (!cur) {
    writePrefillRecord({ resumeId: null, profileVersion: null, touched: true, at: Date.now() });
    return;
  }
  if (!cur.touched) {
    writePrefillRecord({ ...cur, touched: true, at: Date.now() });
  }
}

export function resetPrefillFlag() {
  prefillInFlight = false;
}

export function activeResumeRecord() {
  const items = (window.LXR && Array.isArray(window.LXR.resumeItems)) ? window.LXR.resumeItems : [];
  if (!items.length) return null;
  const curId = state.resCur;
  const picked = curId ? items.find((it) => it && (it.id === curId || String(it.realId) === String(curId))) : null;
  return picked || items.find((it) => it && it.confirmed) || items[0] || null;
}

export function activeRealResumeId(explicitId) {
  if (explicitId) return Number(explicitId) || explicitId;
  const rec = activeResumeRecord();
  return rec && rec.realId ? rec.realId : null;
}

function hasAnyActiveFilter() {
  const S = state.S;
  return Boolean(
    S.q.trim() || S.country.length || S.state.length || S.domain.length || S.track.length
    || S.func.length || S.skills.length || S.kind.length || S.band.length || S.mode.length
    || S.posted || S.sponsor
  );
}

function applyContextFiltersToState(filters, specialtyTracks) {
  const S = state.S;
  DIMS.forEach((d) => { S[d.st] = d.multi ? [] : ''; });
  S.payMin = 0;
  S.payMax = 0;
  S.payEst = false;
  S.q = '';
  const qi = $('#q');
  if (qi) qi.value = '';

  if (Array.isArray(filters.country) && filters.country.length) S.country = filters.country.slice();
  if (Array.isArray(filters.kind) && filters.kind.length) S.kind = filters.kind.slice();
  if (Array.isArray(filters.band) && filters.band.length) S.band = filters.band.slice();
  if (Array.isArray(specialtyTracks) && specialtyTracks.length) {
    S.track = specialtyTracks.slice();
  } else if (Array.isArray(filters.function) && filters.function.length) {
    const mapped = specialtyFromFunctions(filters.function);
    if (mapped.domains.length) S.domain = mapped.domains;
    if (mapped.tracks.length) S.track = mapped.tracks;
    if (!mapped.domains.length && !mapped.tracks.length) S.func = filters.function.slice();
  }
  S.auto = true;
  S.page = 1;
  S.shown = 20;
  S.foldOpen = {};
  syncVisaUI();
}

/**
 * Apply R-2a prefill once per (resumeId, profileVersion).
 * - Never overwrites user edits while profileVersion stays the same.
 * - Re-applies when profileVersion changes or user explicitly clicks "查看相关岗位".
 */
export function applyResumeContextPrefill(resumeId, options) {
  const force = Boolean(options && options.force);
  const silent = Boolean(options && options.silent);
  if (isGuestSession()) return Promise.resolve(false);
  if (!window.LXR || typeof window.LXR.recommendationContext !== 'function') return Promise.resolve(false);
  if (prefillInFlight && !force) return Promise.resolve(false);

  const rid = activeRealResumeId(resumeId);
  if (!rid) return Promise.resolve(false);

  prefillInFlight = true;
  return window.LXR.recommendationContext(rid)
    .then((ctx) => {
      prefillInFlight = false;
      if (!ctx || ctx.status !== 'ready' || !ctx.filters) {
        if (!silent && ctx && ctx.status === 'parsing') toast(t('prefill.parsingToast'));
        else if (!silent && ctx && ctx.status === 'empty_mapping') toast(t('prefill.emptyToast'));
        return false;
      }

      const prev = readPrefillRecord();
      const sameResume = prev && String(prev.resumeId) === String(ctx.resumeId);
      const sameVersion = sameResume && prev.profileVersion === ctx.profileVersion;

      if (!force) {
        if (sameVersion) return false;
        if (prev && prev.touched && (sameResume || prev.resumeId == null)) return false;
        if (!prev && hasAnyActiveFilter()) return false;
      }

      applyContextFiltersToState(ctx.filters, ctx.specialtyTracks);
      writePrefillRecord({
        resumeId: ctx.resumeId,
        profileVersion: ctx.profileVersion,
        touched: false,
        at: Date.now(),
      });
      if (options && typeof options.onApplied === 'function') options.onApplied();
      applyServerFilters();
      renderAutoBar();
      if (hooks.renderFilterDock) hooks.renderFilterDock();
      if (!silent) toast(t('prefill.appliedToast'));
      return true;
    })
    .catch(() => {
      prefillInFlight = false;
      return false;
    });
}

export function maybeAutoPrefillFromResume() {
  if (isGuestSession()) return;
  try {
    if (!localStorage.getItem('liorvix.auth.session.v1')) return;
  } catch (e) {
    return;
  }
  if (location.hash.indexOf('#jobs?') === 0) return;
  const rec = activeResumeRecord();
  if (!rec || !rec.realId) return;
  if (rec.processingStatus && rec.processingStatus !== 'ready' && !rec.confirmed) return;
  applyResumeContextPrefill(rec.realId, { force: false, silent: true });
}
