// Cross-location same-title folding helpers & inline location-switcher UI (Stage U5-6).
import { state, countryLabel, jobIdOf } from './state.js';
import { $, esc, IC } from './ui.js';
import { t } from './i18n-mod.js';

const openLocFolds = new Set();
const locGroupIndex = new Map();

export function resetLocFoldState() {
  openLocFolds.clear();
}

export function isLocFoldOpen(jobId) {
  return openLocFolds.has(String(jobId || ''));
}

export function getLocGroupForJobId(jobId) {
  return locGroupIndex.get(String(jobId || '')) || null;
}

function normTitle(raw) {
  return String(raw || '')
    .replace(/[\u200b\ufeff\u00a0]/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function foldKeyOf(j) {
  const co = String((j && j.c) || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const ti = normTitle(j && j.title);
  return co && ti ? co + '::' + ti : '';
}

function locLabelOf(j) {
  const city = String((j && j.city) || '').trim();
  const cc = String((j && j.cc) || '').trim().toUpperCase();
  if (city && city !== '—' && city.toLowerCase() !== 'unknown') {
    return city;
  }
  return countryLabel(cc) || cc || t('jobs.locFold.multiFallback');
}

function locKeyOf(opt) {
  const city = String((opt && opt.city) || '').trim().toLowerCase();
  const cc = String((opt && opt.cc) || '').trim().toUpperCase();
  if (city) return city + '|' + cc;
  return String((opt && opt.label) || '').trim().toLowerCase() + '|' + cc;
}

function optFromCard(j) {
  const id = String(jobIdOf(j) || (j && j.id) || '').trim();
  if (!id) return null;
  return {
    id,
    label: locLabelOf(j),
    cc: String((j && j.cc) || '').trim().toUpperCase(),
    city: String((j && j.city) || '').trim(),
    mode: String((j && j.mode) || '').trim(),
    payText: (j && j.pay > 0 && j.payText && !/negotiable/i.test(String(j.payText)))
      ? String(j.payText)
      : '',
    postedAt: (j && j.postedAt) || '',
  };
}

function normalizeServerGroup(raw) {
  if (!raw || !Array.isArray(raw.locations) || raw.locations.length < 2) return null;
  const locs = [];
  const seen = new Set();
  for (let i = 0; i < raw.locations.length; i++) {
    const x = raw.locations[i];
    if (!x || !x.id) continue;
    const id = String(x.id);
    if (seen.has(id)) continue;
    seen.add(id);
    locs.push({
      id,
      label: String(x.label || x.city || countryLabel(x.cc || x.country_code) || '').trim() || t('jobs.locFold.multiFallback'),
      cc: String(x.cc || x.country_code || '').trim().toUpperCase(),
      city: String(x.city || '').trim(),
      mode: String(x.mode || x.workplace_type || '').trim(),
      payText: String(x.payText || x.salary_range || '').trim(),
      postedAt: String(x.postedAt || x.posted_at || '').trim(),
    });
  }
  if (locs.length < 2) return null;
  return {
    count: Math.max(Number(raw.count) || locs.length, locs.length),
    distinctLocations: Math.max(Number(raw.distinctLocations || raw.distinct_locations) || locs.length, locs.length),
    locations: locs,
  };
}

/**
 * Deduplicate exact (company, title, city) rows AND fold sibling rows with the
 * exact same (company, normalizedTitle) across distinct locations into a single
 * primary card carrying `locGroup`. Also indexes every sibling ID so the detail
 * drawer can render a 1-click location switcher.
 */
export function foldSameTitleCrossLocation(list) {
  const out = [];
  const byFoldKey = new Map();

  for (let i = 0; i < list.length; i++) {
    const j = list[i];
    if (!j) continue;
    const fk = foldKeyOf(j);
    if (!fk) {
      out.push(j);
      continue;
    }
    const existing = byFoldKey.get(fk);
    const serverGrp = normalizeServerGroup(j.locGroup);
    if (!existing) {
      const clone = Object.assign({}, j);
      const baseOpt = optFromCard(clone);
      const bucket = {
        card: clone,
        seenIds: new Set(),
        locKeys: new Set(),
        locations: [],
        totalCount: 0,
      };
      const addOpt = (opt) => {
        if (!opt || !opt.id || bucket.seenIds.has(opt.id)) return;
        bucket.seenIds.add(opt.id);
        bucket.totalCount += 1;
        const lk = locKeyOf(opt);
        if (!bucket.locKeys.has(lk)) {
          bucket.locKeys.add(lk);
          if (bucket.locations.length < 12) bucket.locations.push(opt);
        }
      };
      if (serverGrp) {
        serverGrp.locations.forEach(addOpt);
        bucket.totalCount = Math.max(bucket.totalCount, serverGrp.count);
      }
      if (baseOpt) addOpt(baseOpt);
      byFoldKey.set(fk, bucket);
      out.push(clone);
      continue;
    }
    // Merge sibling card into existing bucket
    const opt = optFromCard(j);
    if (serverGrp) {
      serverGrp.locations.forEach((o) => {
        if (!o || !o.id || existing.seenIds.has(o.id)) return;
        existing.seenIds.add(o.id);
        existing.totalCount += 1;
        const lk = locKeyOf(o);
        if (!existing.locKeys.has(lk)) {
          existing.locKeys.add(lk);
          if (existing.locations.length < 12) existing.locations.push(o);
        }
      });
    }
    if (opt && !existing.seenIds.has(opt.id)) {
      existing.seenIds.add(opt.id);
      existing.totalCount += 1;
      const lk = locKeyOf(opt);
      if (!existing.locKeys.has(lk)) {
        existing.locKeys.add(lk);
        if (existing.locations.length < 12) existing.locations.push(opt);
      }
    }
  }

  byFoldKey.forEach((bucket) => {
    if (bucket.locKeys.size >= 2) {
      const grp = {
        count: Math.max(bucket.totalCount, bucket.locations.length),
        distinctLocations: bucket.locKeys.size,
        locations: bucket.locations,
      };
      bucket.card.locGroup = grp;
      grp.locations.forEach((o) => {
        if (o.id) locGroupIndex.set(o.id, grp);
      });
      const pid = String(jobIdOf(bucket.card) || bucket.card.id || '');
      if (pid) locGroupIndex.set(pid, grp);
    } else {
      bucket.card.locGroup = null;
    }
  });

  return out;
}

function modeShort(mode) {
  if (!mode) return '';
  const m = String(mode).toLowerCase();
  if (m === 'remote' || m === 'hybrid' || m === 'onsite') {
    return t('label.modeShort.' + m, null, '');
  }
  return '';
}

export function locGroupToggleHTML(j) {
  const grp = j && j.locGroup;
  if (!grp || grp.distinctLocations < 2 || !Array.isArray(grp.locations) || grp.locations.length < 2) return '';
  const pid = String(jobIdOf(j) || j.id || '');
  if (!pid) return '';
  const more = Math.max(1, grp.distinctLocations - 1);
  const open = isLocFoldOpen(pid);
  const chevron = '<svg class="jloc-chev" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  return '<button type="button" class="jloc-pill' + (open ? ' is-open' : '') + '" data-locfold="' + esc(pid) + '"'
    + ' aria-expanded="' + (open ? 'true' : 'false') + '"'
    + ' title="' + esc(t('jobs.locFold.pillTitle', { n: grp.distinctLocations })) + '">'
    + '<span>' + esc(t('jobs.locFold.plusMore', { n: more })) + '</span>'
    + chevron + '</button>';
}

export function locGroupPanelHTML(j) {
  const grp = j && j.locGroup;
  if (!grp || grp.distinctLocations < 2 || !Array.isArray(grp.locations) || grp.locations.length < 2) return '';
  const pid = String(jobIdOf(j) || j.id || '');
  if (!pid) return '';
  const open = isLocFoldOpen(pid);
  const rows = grp.locations.map((loc) => {
    const modeTxt = modeShort(loc.mode);
    return '<button type="button" class="jloc-row' + (loc.id === pid ? ' is-primary' : '') + '" data-open-loc="' + esc(loc.id) + '">'
      + '<span class="jloc-row-main">'
      + IC.pin
      + '<b class="jloc-row-lbl">' + esc(loc.label) + '</b>'
      + (modeTxt ? '<span class="jloc-row-tag">' + esc(modeTxt) + '</span>' : '')
      + (loc.payText ? '<span class="jloc-row-pay">' + esc(loc.payText) + '</span>' : '')
      + '</span>'
      + '<span class="jloc-row-go">' + esc(t('jobs.locFold.viewRole')) + ' ›</span>'
      + '</button>';
  }).join('');
  const extraCount = grp.count > grp.locations.length ? grp.count - grp.locations.length : 0;
  return '<div class="jloc-panel" data-locfold-panel="' + esc(pid) + '"' + (open ? '' : ' hidden') + '>'
    + '<div class="jloc-panel-head">'
    + '<span>' + esc(t('jobs.locFold.panelTitle', { n: grp.distinctLocations })) + '</span>'
    + (extraCount > 0 ? '<span class="jloc-panel-more">' + esc(t('jobs.locFold.andMore', { n: extraCount })) + '</span>' : '')
    + '</div>'
    + '<div class="jloc-panel-list">' + rows + '</div>'
    + '</div>';
}

export function toggleLocFold(jobId, triggerEl) {
  const pid = String(jobId || '').trim();
  if (!pid) return;
  const next = !openLocFolds.has(pid);
  if (next) openLocFolds.add(pid);
  else openLocFolds.delete(pid);

  const card = triggerEl && typeof triggerEl.closest === 'function' ? triggerEl.closest('.job') : null;
  if (card) {
    const btn = card.querySelector('[data-locfold="' + pid + '"]');
    if (btn) {
      btn.classList.toggle('is-open', next);
      btn.setAttribute('aria-expanded', next ? 'true' : 'false');
    }
    const panel = card.querySelector('[data-locfold-panel="' + pid + '"]');
    if (panel) panel.hidden = !next;
  }
}

export function detailLocationSwitcherHTML(detail, card) {
  const currentId = String((detail && detail.id) || (card && jobIdOf(card)) || '').trim();
  if (!currentId) return '';
  const grp = (card && card.locGroup) || getLocGroupForJobId(currentId);
  if (!grp || grp.distinctLocations < 2 || !Array.isArray(grp.locations) || grp.locations.length < 2) return '';
  const pills = grp.locations.map((loc) => {
    const active = loc.id === currentId;
    return '<button type="button" class="jd-locpill' + (active ? ' on' : '') + '" data-jdsim="' + esc(loc.id) + '"'
      + (active ? ' aria-current="true"' : '') + '>'
      + esc(loc.label)
      + '</button>';
  }).join('');
  return '<div class="jd-locswitch" role="region" aria-label="' + esc(t('jobs.locFold.switcherAria')) + '">'
    + '<div class="jd-locswitch-lbl">' + IC.pin + '<span>' + esc(t('jobs.locFold.switcherTitle', { n: grp.distinctLocations })) + '</span></div>'
    + '<div class="jd-locswitch-list">' + pills + '</div>'
    + '</div>';
}
