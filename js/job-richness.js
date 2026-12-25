// Job detail richness helpers (U6-1): multi-currency benchmark formatting,
// employer-stated compensation perks, and spoken-language requirement chips.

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
