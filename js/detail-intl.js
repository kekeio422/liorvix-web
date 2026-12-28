// International Career Intelligence components (Stage U8-3):
//   1. Official Non-US Gov Wage Benchmarks (UK ONS ASHE / AU JSA-ABS / SG MOM / DE BA / CA Job Bank)
//   2. Zero-AI Japan English-Friendly Signal (No Japanese Required / English JD / Business JP Required)
//   3. 2026 DE / FR / SG / HK Statutory Work-Visa Pathway Brief
// Pure HTML builders; zero static imports of ATS/Mock/Resume.

const GOV_CURRENCY_PREFIX = {
  GBP: '£',
  EUR: '€',
  AUD: 'A$',
  SGD: 'S$',
  CAD: 'CA$',
  HKD: 'HK$',
  JPY: '¥',
};

const VALID_AGENCIES = new Set([
  'uk_ons_ashe',
  'au_jsa_abs',
  'sg_mom_ows',
  'de_ba_entgeltatlas',
  'ca_esdc_jobbank',
]);

const VALID_JP_STATUS = new Set([
  'english_ok_no_jp',
  'english_jd_no_jp_req',
  'jp_required',
]);

const VALID_PATHWAYS = new Set([
  'de_blue_card',
  'fr_passeport_talent',
  'sg_ep_compass',
  'hk_iang_ttps_gep',
]);

function safeHttp(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function fmtGovAmt(amount, currency, fmtN) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cc = String(currency || '').toUpperCase();
  const prefix = GOV_CURRENCY_PREFIX[cc] || (cc ? cc + ' ' : '');
  if (n >= 10000) {
    const k = n / 1000;
    const kStr = Math.abs(k - Math.round(k)) < 0.05 ? fmtN(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '');
    return prefix + kStr + 'K';
  }
  return prefix + fmtN(Math.round(n));
}

function fmtExact(amount, currency, fmtN) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cc = String(currency || '').toUpperCase();
  const prefix = GOV_CURRENCY_PREFIX[cc] || (cc ? cc + ' ' : '');
  return prefix + fmtN(Math.round(n));
}

/* ------------------------------------------------ 1. Official Non-US Gov Wage Box */

export function dossierIntlGovWageBoxHTML(gov, esc, t, fmtN) {
  if (!gov || typeof gov !== 'object' || !gov.annualP50) return '';
  const agency = VALID_AGENCIES.has(gov.agencyCode) ? gov.agencyCode : 'uk_ons_ashe';
  const cur = String(gov.currency || '').toUpperCase();
  const scopeTag = [gov.occupationCode, gov.regionLabel].filter(Boolean).join(' · ');

  let deltaBadge = '';
  if (typeof gov.publishedDeltaPctVsP50 === 'number' && Number.isFinite(gov.publishedDeltaPctVsP50)) {
    const pct = gov.publishedDeltaPctVsP50;
    const cls = pct >= 0 ? 'is-ok' : 'is-warn';
    const txt = pct > 0
      ? t('detail.govWage.aboveP50', { pct: '+' + pct })
      : (pct < 0 ? t('detail.govWage.belowP50', { pct: String(pct) }) : t('detail.govWage.atP50'));
    deltaBadge = '<span class="jd-dol-badge ' + cls + '">' + esc(txt) + '</span>';
  }

  const cells = [];
  if (gov.annualP25) {
    cells.push({ k: t('detail.dossier.p25Lbl'), v: fmtGovAmt(gov.annualP25, cur, fmtN), mid: false });
  }
  cells.push({
    k: gov.annualP25 || gov.annualP75 ? 'P50 ' + t('detail.dossier.median') : t('detail.govWage.nationalMedian'),
    v: fmtGovAmt(gov.annualP50, cur, fmtN),
    mid: true,
  });
  if (gov.annualP75) {
    cells.push({ k: t('detail.dossier.p75Lbl'), v: fmtGovAmt(gov.annualP75, cur, fmtN), mid: false });
  }

  const gridHTML = '<div class="jd-gov-grid" data-cols="' + cells.length + '">'
    + cells.map((c) => (
      '<div class="jd-dol-lvl' + (c.mid ? ' is-active' : '') + '">'
      + '<span>' + esc(c.k) + '</span>'
      + '<b>' + esc(c.v) + '</b>'
      + '</div>'
    )).join('')
    + '</div>';

  const metaBits = [gov.occupationTitle];
  if (gov.sampleSize && gov.sampleSize > 0) {
    metaBits.push(t('detail.govWage.sampleWorkers', { n: fmtN(gov.sampleSize) }));
  }
  const srcUrl = safeHttp(gov.sourceUrl);
  const agencyShort = t('detail.govWage.agency.' + agency);
  const footLink = srcUrl
    ? '<a href="' + esc(srcUrl) + '" target="_blank" rel="noopener noreferrer">'
      + esc(agencyShort) + (gov.dataYear ? ' ' + esc(gov.dataYear) : '') + ' ↗</a>'
    : '<span>' + esc(agencyShort) + (gov.dataYear ? ' ' + esc(gov.dataYear) : '') + '</span>';

  return '<div class="jd-dol-box jd-gov-box" aria-label="' + esc(t('detail.govWage.aria')) + '">'
    + '<div class="jd-dol-top">'
    + '<div class="jd-dol-title"><b>' + esc(t('detail.govWage.title')) + '</b>'
    + (scopeTag ? '<span class="jd-dol-soc">' + esc(scopeTag) + '</span>' : '')
    + '</div>'
    + deltaBadge
    + '</div>'
    + gridHTML
    + '<div class="jd-dol-foot">'
    + '<span>' + esc(metaBits.filter(Boolean).join(' · ')) + '</span>'
    + footLink
    + '</div>'
    + '</div>';
}

/* ------------------------------------------------ 2. Japan English-Friendly Signal */

export function dossierJpEnglishHTML(detail, esc, t) {
  const sig = detail && detail.intelligence && detail.intelligence.jpEnglishSignal;
  if (!sig || typeof sig !== 'object' || !VALID_JP_STATUS.has(sig.status)) return '';

  const tone = sig.status === 'english_ok_no_jp'
    ? 'is-ok'
    : (sig.status === 'english_jd_no_jp_req' ? 'is-info' : 'is-warn');
  const jlptPill = sig.jlptLevel
    ? '<span class="jd-jp-jlpt">JLPT ' + esc(sig.jlptLevel) + '</span>'
    : '';
  const quote = typeof sig.evidenceQuote === 'string' && sig.evidenceQuote.trim()
    ? '<p class="jd-jp-quote">"' + esc(sig.evidenceQuote.trim()) + '"</p>'
    : '';

  return '<section class="jdsec jd-jp-sec" aria-label="' + esc(t('detail.jpLang.aria')) + '">'
    + '<h3>' + esc(t('detail.jpLang.title')) + '</h3>'
    + '<div class="jd-jp-banner ' + tone + '">'
    + '<div class="jd-jp-head">'
    + '<span class="jd-jp-dot" aria-hidden="true"></span>'
    + '<b>' + esc(t('detail.jpLang.status.' + sig.status)) + '</b>'
    + jlptPill
    + '</div>'
    + '<p class="jd-jp-sub">' + esc(t('detail.jpLang.sub.' + sig.status)) + '</p>'
    + quote
    + '</div>'
    + '</section>';
}

/* ------------------------------------------------ 3. DE / FR / SG / HK 2026 Visa Pathway */

export function dossierIntlVisaPathwayHTML(detail, esc, t, fmtN) {
  const pw = detail && detail.intelligence && detail.intelligence.intlVisaPathway;
  if (!pw || typeof pw !== 'object' || !VALID_PATHWAYS.has(pw.pathwayKey)) return '';

  const tiles = [];
  if (pw.standardThreshold && pw.currency) {
    const unit = pw.period === 'month' ? t('detail.dossier.perMo') : t('detail.dossier.perYr');
    const lblKey = pw.finservTrack ? 'detail.intlVisa.sgFinFloor' : 'detail.intlVisa.stdFloor';
    tiles.push({
      k: t(lblKey, { year: pw.policyYear || 2026 }),
      v: fmtExact(pw.standardThreshold, pw.currency, fmtN) + unit,
    });
  }
  if (pw.reducedThreshold && pw.currency) {
    const unit = pw.period === 'month' ? t('detail.dossier.perMo') : t('detail.dossier.perYr');
    const lblKey = pw.countryCode === 'DE'
      ? (pw.shortageTrack ? 'detail.intlVisa.deShortageMatch' : 'detail.intlVisa.deReducedFloor')
      : 'detail.intlVisa.frQualFloor';
    tiles.push({
      k: t(lblKey),
      v: fmtExact(pw.reducedThreshold, pw.currency, fmtN) + unit,
      hi: Boolean(pw.shortageTrack),
    });
  }
  if (pw.countryCode === 'HK') {
    tiles.push({ k: t('detail.intlVisa.hkGrad'), v: t('detail.intlVisa.hkIangVal') });
    tiles.push({ k: t('detail.intlVisa.hkSkilled'), v: t('detail.intlVisa.hkTtpsGepVal') });
  }

  let statusPill = '';
  if (pw.govMedianStatus === 'meets_standard' || pw.govMedianStatus === 'meets_reduced') {
    statusPill = '<span class="jd-intl-pill is-ok">' + esc(t('detail.intlVisa.govMed.' + pw.govMedianStatus)) + '</span>';
  } else if (pw.hkLangSignal) {
    const lCls = pw.hkLangSignal === 'cantonese_req' ? 'is-warn' : 'is-ok';
    statusPill = '<span class="jd-intl-pill ' + lCls + '">' + esc(t('detail.intlVisa.hkLang.' + pw.hkLangSignal)) + '</span>';
  }

  const srcUrl = safeHttp(pw.sourceUrl);
  return '<div class="jd-intl-visa" aria-label="' + esc(t('detail.intlVisa.aria')) + '">'
    + '<div class="jd-intl-top">'
    + '<div class="jd-intl-head">'
    + '<b>' + esc(t('detail.intlVisa.prog.' + pw.pathwayKey)) + '</b>'
    + statusPill
    + '</div>'
    + (srcUrl
      ? '<a class="jd-us4-src" href="' + esc(srcUrl) + '" target="_blank" rel="noopener noreferrer">'
        + esc(t('detail.dossier.vsalOfficial')) + '</a>'
      : '')
    + '</div>'
    + (tiles.length
      ? '<div class="jd-us4-grid" data-cols="' + Math.min(2, tiles.length) + '">'
        + tiles.map((item) => (
          '<div class="jd-us4-tile' + (item.hi ? ' is-hi' : '') + '">'
          + '<span class="jd-us4-k">' + esc(item.k) + '</span>'
          + '<b class="jd-us4-v">' + esc(item.v) + '</b>'
          + '</div>'
        )).join('')
        + '</div>'
      : '')
    + '</div>';
}
