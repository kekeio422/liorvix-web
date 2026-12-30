// Job detail richness helpers (U6-1 + U7-3 DOL Wages + U8-3 Non-US Gov Wages):
// multi-currency benchmark formatting, perks, spoken-language chips, and official gov wage boxes.
import { dossierDolWageBoxHTML } from './detail-dossier.js';
import { dossierIntlGovWageBoxHTML } from './detail-intl.js';

const CURRENCY_PREFIX = {
  USD: '$',
  GBP: '£',
  EUR: '€',
  JPY: '¥',
  KRW: '₩',
  CAD: 'CA$',
  AUD: 'A$',
  NZD: 'NZ$',
  SGD: 'S$',
  HKD: 'HK$',
  TWD: 'NT$',
};

export function formatBenchmarkAmount(b, fmtN) {
  if (!b || typeof b.p50 !== 'number') return '';
  const currency = String(b.currency || '').toUpperCase();
  const prefix = CURRENCY_PREFIX[currency] || (currency ? currency + ' ' : '$');
  const hasRange = typeof b.p25 === 'number' && typeof b.p75 === 'number' && b.p25 > 0 && b.p75 >= b.p25;
  const lo = hasRange ? Math.round(b.p25) : Math.round(b.p50);
  const hi = hasRange ? Math.round(b.p75) : Math.round(b.p50);
  return lo === hi
    ? prefix + fmtN(lo)
    : prefix + fmtN(lo) + ' – ' + prefix + fmtN(hi);
}

const COMPACT_K_CURRENCIES = new Set(['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'NZD', 'SGD', 'CHF']);

/** Compact P25–P75 range for list cards (e.g. "$118K–$155K/yr" or "$118K–$155K/年"). */
export function formatBenchmarkCompact(b, fmtN, t) {
  if (!b || typeof b.p50 !== 'number') return '';
  const currency = String(b.currency || '').toUpperCase();
  const prefix = CURRENCY_PREFIX[currency] || (currency ? currency + ' ' : '$');
  const hasRange = typeof b.p25 === 'number' && typeof b.p75 === 'number' && b.p25 > 0 && b.p75 >= b.p25;
  const lo = hasRange ? Math.round(b.p25) : Math.round(b.p50);
  const hi = hasRange ? Math.round(b.p75) : Math.round(b.p50);
  const yr = typeof t === 'function' ? t('jobs.card.payEstYr') : '/yr';
  if (COMPACT_K_CURRENCIES.has(currency) && lo >= 10_000) {
    const loK = fmtN(Math.round(lo / 1000)) + 'K';
    const hiK = fmtN(Math.round(hi / 1000)) + 'K';
    return (loK === hiK ? prefix + loK : prefix + loK + '–' + prefix + hiK) + yr;
  }
  const base = formatBenchmarkAmount(b, fmtN);
  return base ? base + yr : '';
}

function fmtCurrencyBare(amount, currency, fmtN) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cc = String(currency || '').toUpperCase();
  if (cc === 'JPY' || cc === 'KRW' || cc === 'TWD') return fmtN(Math.round(n));
  if (n >= 10000) {
    const k = n / 1000;
    const kStr = Math.abs(k - Math.round(k)) < 0.05 ? fmtN(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '');
    return kStr + 'K';
  }
  return fmtN(Math.round(n));
}

function fmtCurrencyVal(amount, currency, fmtN) {
  const bare = fmtCurrencyBare(amount, currency, fmtN);
  if (!bare) return '';
  const cc = String(currency || '').toUpperCase();
  const prefix = CURRENCY_PREFIX[cc] || (cc ? cc + ' ' : '$');
  return prefix + bare;
}

function fmtCompactRange(loAmt, hiAmt, currency, fmtN, useK) {
  const lo = useK ? fmtCurrencyVal(loAmt, currency, fmtN) : fmtExactCurrency(loAmt, currency, fmtN);
  if (!lo) return '';
  if (!(hiAmt > loAmt)) return lo;
  const hi = useK ? fmtCurrencyBare(hiAmt, currency, fmtN) : fmtN(Math.round(Number(hiAmt)));
  return lo + ' – ' + hi;
}

function fmtExactCurrency(amount, currency, fmtN) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cc = String(currency || '').toUpperCase();
  return (CURRENCY_PREFIX[cc] || (cc ? cc + ' ' : '$')) + fmtN(Math.round(n));
}

function unitSuffixOf(interval, t) {
  if (interval === 'hour') return t('detail.dossier.perHr');
  if (interval === 'month') return t('detail.dossier.perMo');
  return t('detail.dossier.perYr');
}

function safeHttpUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

export function formatPublishedSalaryCompact(detail, fmtN, t) {
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const pub = intel && intel.compensation && intel.compensation.published ? intel.compensation.published : null;
  if (pub && pub.min > 0 && pub.currency) {
    const useK = pub.interval === 'year' && pub.min >= 10000;
    const note = pub.isNonLocalCurrency
      ? t('detail.dossier.nonLocalCurNote', { cur: pub.currency })
      : pub.currency + ' ' + unitSuffixOf(pub.interval, t);
    return {
      text: fmtCompactRange(pub.min, pub.max, pub.currency, fmtN, useK),
      note,
    };
  }
  const raw = String((detail && detail.salary_range) || '').replace(/\s+/g, ' ').trim();
  return raw ? { text: raw, note: '' } : null;
}

function formatPublishedSalaryFull(pub, rawFallback, fmtN, t) {
  if (pub && pub.min > 0 && pub.currency) {
    const lo = fmtExactCurrency(pub.min, pub.currency, fmtN);
    const hi = pub.max && pub.max > pub.min ? fmtExactCurrency(pub.max, pub.currency, fmtN) : '';
    return {
      amount: hi ? (lo + ' – ' + hi) : lo,
      unit: unitSuffixOf(pub.interval, t) + ' · ' + pub.currency,
    };
  }
  return { amount: String(rawFallback || '').trim(), unit: '' };
}

function visaSalaryCheckHTML(check, esc, t, fmtN) {
  if (!check || !check.programKey) return '';
  const isOk = check.status === 'meets_standard' || check.status === 'meets_graduate';
  const cls = check.status === 'meets_standard' ? 'is-ok' : (check.status === 'meets_graduate' ? 'is-grad' : 'is-warn');
  const thresholdAmt = check.status === 'meets_graduate' && check.graduateThreshold
    ? check.graduateThreshold
    : check.standardThreshold;
  const thresholdText = fmtExactCurrency(thresholdAmt, check.currency, fmtN)
    + (check.period === 'month' ? t('detail.dossier.perMo') : t('detail.dossier.perYr'));
  const progLabel = t('detail.dossier.vsalProg.' + check.programKey);
  const statusText = t('detail.dossier.vsalStatus.' + check.status, {
    year: check.policyYear || 2026,
    prog: progLabel,
    amount: thresholdText,
  });
  const url = safeHttpUrl(check.sourceUrl);
  return '<div class="jd-vsal ' + cls + '">'
    + '<span class="jd-vsal-ic" aria-hidden="true">' + (isOk ? '✓' : '!') + '</span>'
    + '<span class="jd-vsal-txt">' + esc(statusText) + '</span>'
    + (url
      ? '<a class="jd-vsal-src" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">'
        + esc(t('detail.dossier.vsalOfficial')) + '</a>'
      : '')
    + '</div>';
}

export function dossierCompensationCardHTML(detail, esc, t, fmtN) {
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const comp = intel && intel.compensation ? intel.compensation : null;
  const bench = (comp && comp.benchmark) || detail.salary_benchmark || null;
  const pub = comp && comp.published ? comp.published : null;
  const cmp = comp && comp.comparison ? comp.comparison : null;
  const vsal = comp && comp.visaSalaryCheck ? comp.visaSalaryCheck : null;
  const dolWage = intel && intel.dolWage ? intel.dolWage : null;
  const intlGovWage = intel && intel.intlGovWage ? intel.intlGovWage : null;
  const hasBench = Boolean(bench && typeof bench.p50 === 'number' && bench.p50 > 0);
  const isNonLocal = Boolean(pub && pub.isNonLocalCurrency);
  const dolHTML = dossierDolWageBoxHTML(dolWage, esc, t, fmtN);
  const intlGovHTML = dossierIntlGovWageBoxHTML(intlGovWage, esc, t, fmtN);
  if (!hasBench && !vsal && !dolHTML && !intlGovHTML && !isNonLocal) return '';

  const cur = (bench && bench.currency) || (pub && pub.currency) || 'USD';
  const sampleBadge = hasBench && bench.sampleSize
    ? '<span class="jd-comp-sample">'
      + esc(t('detail.dossier.compSamples', { n: fmtN(bench.sampleSize) }))
      + '</span>'
    : '';

  let headlineVal = '';
  let headlineUnit = '';
  let headlineSub = '';
  if (pub && detail.salary_range) {
    const formatted = formatPublishedSalaryFull(pub, detail.salary_range, fmtN, t);
    headlineVal = formatted.amount;
    headlineUnit = formatted.unit;
    if (isNonLocal) {
      headlineSub = pub.expectedLocalCurrency
        ? t('detail.dossier.nonLocalCurSub', { cur: pub.currency, local: pub.expectedLocalCurrency })
        : t('detail.dossier.nonLocalCurSubBare', { cur: pub.currency });
    }
  } else if (hasBench) {
    headlineVal = formatBenchmarkAmount(bench, fmtN);
    headlineUnit = t('detail.dossier.perYr') + ' · ' + String(cur).toUpperCase();
    headlineSub = bench.scope === 'company-direction'
      ? t('detail.bench.companyNote', { co: bench.companyName || t('detail.bench.thisCo'), n: fmtN(bench.sampleSize) })
      : (bench.sampleSize ? t('detail.bench.funcNote', { n: fmtN(bench.sampleSize) }) : t('detail.bench.industryNote'));
  }

  let deltaPill = '';
  if (isNonLocal) {
    deltaPill = '<span class="jd-comp-delta is-nonlocal">' + esc(t('detail.dossier.nonLocalCurBadge')) + '</span>';
  } else if (cmp && typeof cmp.deltaPctVsP50 === 'number') {
    const pct = cmp.deltaPctVsP50;
    const cls = pct >= 8 ? 'is-high' : (pct <= -8 ? 'is-low' : 'is-mid');
    const txt = pct > 0
      ? t('detail.dossier.compAboveMedian', { pct: '+' + pct })
      : (pct < 0 ? t('detail.dossier.compBelowMedian', { pct: String(pct) }) : t('detail.dossier.compAtMedian'));
    deltaPill = '<span class="jd-comp-delta ' + cls + '">' + esc(txt) + '</span>';
  } else if (hasBench && !pub) {
    deltaPill = '<span class="jd-comp-delta is-ref">' + esc(t('detail.dossier.compPeerRef')) + '</span>';
  }

  let scaleHTML = '';
  if (hasBench) {
    const p25 = Number(bench.p25) > 0 ? Number(bench.p25) : Math.round(bench.p50 * 0.85);
    const p50 = Number(bench.p50);
    const p75 = Number(bench.p75) >= p50 ? Number(bench.p75) : Math.round(p50 * 1.15);
    const sameCurrencyPub = Boolean(pub && !isNonLocal && pub.currency === String(cur).toUpperCase() && pub.annualMin > 0);
    const dataMin = sameCurrencyPub ? Math.min(p25, pub.annualMin) : p25;
    const dataMax = sameCurrencyPub ? Math.max(p75, pub.annualMax) : p75;
    const pad = Math.max((dataMax - dataMin) * 0.14, p50 * 0.08);
    const axisMin = Math.max(0, dataMin - pad);
    const axisMax = dataMax + pad;
    const span = Math.max(1, axisMax - axisMin);
    const pctOf = (v) => Math.max(2, Math.min(98, ((v - axisMin) / span) * 100));

    const p25Pct = pctOf(p25);
    const p50Pct = pctOf(p50);
    const p75Pct = pctOf(p75);
    const p25Str = fmtCurrencyVal(p25, cur, fmtN);
    const p50Str = fmtCurrencyVal(p50, cur, fmtN);
    const p75Str = fmtCurrencyVal(p75, cur, fmtN);

    let pubTrackRow = '';
    if (sameCurrencyPub) {
      const loPct = pctOf(pub.annualMin);
      const hiPct = Math.max(loPct + 3, pctOf(pub.annualMax));
      const pubRangeStr = fmtCompactRange(pub.annualMin, pub.annualMax, cur, fmtN, true);
      pubTrackRow = '<div class="jd-bullet-row is-role">'
        + '<span class="jd-bullet-lbl">' + esc(t('detail.dossier.trackThisRole')) + '</span>'
        + '<div class="jd-bullet-rail">'
        + '<i class="jd-bullet-guide" style="left:' + p50Pct.toFixed(1) + '%"></i>'
        + '<div class="jd-scale-pub" style="left:' + loPct.toFixed(1) + '%;width:' + Math.min(98 - loPct, hiPct - loPct).toFixed(1) + '%"'
        + ' title="' + esc(t('detail.dossier.compThisRoleBar')) + '"></div>'
        + '</div>'
        + '<b class="jd-bullet-val is-role">' + esc(pubRangeStr) + '</b>'
        + '</div>';
    }

    const marketRangeStr = fmtCompactRange(p25, p75, cur, fmtN, true);
    const marketTrackRow = '<div class="jd-bullet-row is-market">'
      + '<span class="jd-bullet-lbl">' + esc(t('detail.dossier.trackMarket')) + '</span>'
      + '<div class="jd-bullet-rail">'
      + '<i class="jd-bullet-guide" style="left:' + p50Pct.toFixed(1) + '%"></i>'
      + '<div class="jd-scale-iqr" style="left:' + p25Pct.toFixed(1) + '%;width:' + Math.max(5, p75Pct - p25Pct).toFixed(1) + '%"></div>'
      + '<i class="jd-scale-p50" style="left:' + p50Pct.toFixed(1) + '%"></i>'
      + '</div>'
      + '<b class="jd-bullet-val">' + esc(marketRangeStr) + '</b>'
      + '</div>';

    scaleHTML = '<div class="jd-bullet" aria-label="' + esc(t('detail.dossier.compScaleAria')) + '">'
      + pubTrackRow
      + marketTrackRow
      + '</div>'
      + '<div class="jd-bench-grid">'
      + '<div class="jd-bench-cell"><span>' + esc(t('detail.dossier.p25Lbl')) + '</span><b>' + esc(p25Str) + '</b></div>'
      + '<div class="jd-bench-cell is-mid"><span>P50 ' + esc(t('detail.dossier.median')) + '</span><b>' + esc(p50Str) + '</b></div>'
      + '<div class="jd-bench-cell"><span>' + esc(t('detail.dossier.p75Lbl')) + '</span><b>' + esc(p75Str) + '</b></div>'
      + '</div>';
  }

  return '<section class="jd-comp-card" aria-label="' + esc(t('detail.dossier.compTitle')) + '">'
    + '<div class="jd-comp-top">'
    + '<div class="jd-comp-kicker">'
    + '<span class="jd-comp-lbl">' + esc(t('detail.dossier.compTitle')) + '</span>'
    + sampleBadge
    + '</div>'
    + deltaPill
    + '</div>'
    + (headlineVal
      ? '<div class="jd-comp-hero">'
        + '<div class="jd-comp-main"><strong>' + esc(headlineVal) + '</strong>'
        + (headlineUnit ? '<em>' + esc(headlineUnit) + '</em>' : '')
        + '</div>'
        + (headlineSub ? '<span class="jd-comp-sub">' + esc(headlineSub) + '</span>' : '')
        + '</div>'
      : '')
    + scaleHTML
    + visaSalaryCheckHTML(vsal, esc, t, fmtN)
    + dolHTML
    + intlGovHTML
    + '</section>';
}

const VALID_PERKS = new Set([
  'equity',
  'sign_on_bonus',
  'performance_bonus',
  'relocation',
  'retirement',
  'health_insurance',
  'parental_leave',
  'learning_stipend',
  'pto',
  'wellness',
  'free_meals',
]);

const HIGHLIGHT_PERKS = new Set(['equity', 'sign_on_bonus', 'relocation']);

export function jobPerksHTML(detail, esc, t) {
  const facets = detail && detail.requirements_structured && detail.requirements_structured.facets;
  const raw = facets && Array.isArray(facets.perks) ? facets.perks : [];
  const perks = raw
    .map((s) => String(s || '').trim().toLowerCase())
    .filter((slug, idx, arr) => VALID_PERKS.has(slug) && arr.indexOf(slug) === idx)
    .slice(0, 8);
  if (!perks.length) return '';

  return '<section class="jdsec jdperks" aria-label="' + esc(t('detail.sec.perks')) + '">'
    + '<h3>' + esc(t('detail.sec.perks')) + '</h3>'
    + '<div class="jdchips jdperks-list">'
    + perks.map((slug) => {
      const cls = HIGHLIGHT_PERKS.has(slug) ? 'jdperk is-hi' : 'jdperk';
      return '<span class="' + cls + '">' + esc(t('detail.perk.' + slug)) + '</span>';
    }).join('')
    + '</div></section>';
}

const VALID_LANGS = new Set([
  'en', 'de', 'fr', 'ja', 'ko', 'zh', 'nl', 'es', 'it', 'sv', 'pl', 'pt', 'da', 'no',
]);

export function jobLanguagesHTML(detail, esc, t) {
  const facets = detail && detail.requirements_structured && detail.requirements_structured.facets;
  const raw = facets && Array.isArray(facets.languages) ? facets.languages : [];
  const items = raw
    .filter((entry) => entry && typeof entry === 'object' && VALID_LANGS.has(String(entry.code || '').toLowerCase()))
    .slice(0, 4);
  if (!items.length) return '';

  const chips = items.map((entry) => {
    const code = String(entry.code).toLowerCase();
    const level = String(entry.level || 'required').toLowerCase();
    if (level === 'english_only') {
      return '<span class="jdlang is-eng">' + esc(t('detail.lang.englishOnly')) + '</span>';
    }
    const langName = t('detail.lang.' + code);
    if (level === 'preferred') {
      return '<span class="jdlang is-pref">' + esc(t('detail.lang.prefFmt', { lang: langName })) + '</span>';
    }
    return '<span class="jdlang is-req">' + esc(t('detail.lang.reqFmt', { lang: langName })) + '</span>';
  });

  return '<section class="jdsec jdlangs" aria-label="' + esc(t('detail.sec.languages')) + '">'
    + '<h3>' + esc(t('detail.sec.languages')) + '</h3>'
    + '<div class="jdchips jdlangs-list">' + chips.join('') + '</div></section>';
}

const EDU_RANKS = { high_school: 1, associate: 2, bachelor: 3, master: 4, phd: 5 };

export function formatJobEducationFact(facets, t) {
  if (!facets || typeof facets !== 'object') return null;
  const reqCode = facets.education_level ? String(facets.education_level).toLowerCase() : '';
  const prefCode = facets.education_preferred ? String(facets.education_preferred).toLowerCase() : '';
  const reqRank = EDU_RANKS[reqCode] || 0;
  const prefRank = EDU_RANKS[prefCode] || 0;
  const rawField = typeof facets.education_field === 'string' ? facets.education_field.trim() : '';
  const cleanField = rawField && rawField.length <= 40 ? rawField : '';

  if (reqRank > 0) {
    const text = t('detail.edu.' + reqCode);
    if (!text) return null;
    if (prefRank > reqRank) {
      const prefNote = t('detail.eduPref.' + prefCode);
      const combined = cleanField && cleanField.length <= 22 ? (prefNote + ' · ' + cleanField) : prefNote;
      return { text, note: combined };
    }
    return { text, note: cleanField };
  }

  if (prefRank > 0) {
    const prefText = t('detail.eduPref.' + prefCode);
    if (!prefText) return null;
    return { text: prefText, note: cleanField || t('detail.eduPref.notStrict') };
  }

  return null;
}

