// Executive Job Detail Dossier components (Stage U7-1).
// Pure HTML builders backed by zero-AI backend intelligence signals; zero static imports of ATS/Mock/Resume.

import { formatBenchmarkAmount } from './job-richness.js';

const CURRENCY_PREFIX = {
  USD: '$', GBP: '£', EUR: '€', JPY: '¥', KRW: '₩',
  CAD: 'CA$', AUD: 'A$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$', TWD: 'NT$',
};

function fmtCurrencyVal(amount, currency, fmtN) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cc = String(currency || '').toUpperCase();
  const prefix = CURRENCY_PREFIX[cc] || (cc ? cc + ' ' : '$');
  if (cc === 'JPY' || cc === 'KRW' || cc === 'TWD') return prefix + fmtN(Math.round(n));
  return n >= 10000 ? prefix + fmtN(Math.round(n / 1000)) + 'K' : prefix + fmtN(Math.round(n));
}

function fmtExactCurrency(amount, currency, fmtN) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  const cc = String(currency || '').toUpperCase();
  return (CURRENCY_PREFIX[cc] || (cc ? cc + ' ' : '$')) + fmtN(Math.round(n));
}

function safeHttpUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

export function dossierEyebrowHTML(detail, card, esc, t) {
  const company = String((detail && detail.company) || (card && card.c) || '').trim();
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const profile = detail && detail.company_profile && typeof detail.company_profile === 'object' ? detail.company_profile : null;
  const tier = (intel && intel.hiringIntel && intel.hiringIntel.companyTier) || null;
  const roleSig = intel && intel.roleSignals ? intel.roleSignals : null;
  const chips = [];
  if (company) chips.push('<button type="button" class="jd-eye-co" data-open-company="' + esc(company) + '">' + esc(company) + '</button>');
  if (tier === 'S') chips.push('<span class="jd-eye-pill is-tier-s">' + esc(t('detail.dossier.tierS')) + '</span>');
  if (profile && String(profile.listed_status || '').toLowerCase() === 'public') {
    const tk = [profile.exchange, profile.ticker].filter(Boolean).join(': ');
    chips.push('<span class="jd-eye-pill is-pub">' + esc(tk || t('detail.co.publicGeneric')) + '</span>');
  }
  if (roleSig && roleSig.cohort && roleSig.cohort.label) {
    chips.push('<span class="jd-eye-pill is-cohort">' + esc(roleSig.cohort.label) + '</span>');
  }
  if (roleSig && roleSig.explicitLevel && roleSig.explicitLevel.code) {
    const lv = roleSig.explicitLevel;
    const tip = lv.noteKey === 'ib_associate' ? t('detail.dossier.ibAssociateTip') : '';
    chips.push('<span class="jd-eye-pill is-level"' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + esc(lv.code) + '</span>');
  }
  return chips.length ? '<div class="jd-eyebrow">' + chips.join('') + '</div>' : '';
}

/* ------------------------------------------------ 2. Live Telemetry Strip */

export function dossierTelemetryHTML(detail, esc, t) {
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const posting = intel && intel.posting ? intel.posting : null;
  const ats = intel && intel.ats ? intel.ats : null;

  const pills = [];

  // Verified Direct Employer + ATS channel
  if (ats && ats.label) {
    const isFast = ats.friction === 'fast';
    const isAcct = ats.friction === 'account';
    const cls = isFast ? 'is-fast' : (isAcct ? 'is-acct' : 'is-std');
    const speedKey = isFast
      ? 'detail.dossier.atsFast'
      : (isAcct ? 'detail.dossier.atsAccount' : 'detail.dossier.atsDirect');
    pills.push(
      '<span class="jd-tele-pill ' + cls + '" title="' + esc(t('detail.dossier.directTip')) + '">'
      + '<i class="jd-tele-dot" aria-hidden="true"></i>'
      + '<b>' + esc(ats.label) + '</b>'
      + '<span>' + esc(t(speedKey)) + '</span>'
      + '</span>',
    );
  } else {
    pills.push(
      '<span class="jd-tele-pill is-std">'
      + '<i class="jd-tele-dot" aria-hidden="true"></i>'
      + '<b>' + esc(t('detail.dossier.directBadge')) + '</b>'
      + '</span>',
    );
  }

  // Freshness / Evergreen transparency signal
  if (posting && posting.freshness && posting.freshness !== 'unknown') {
    const days = typeof posting.ageDays === 'number' ? posting.ageDays : null;
    let fCls = 'is-active';
    let fText = '';
    if (posting.freshness === 'fresh_req') {
      fCls = 'is-fresh';
      fText = days === 0
        ? t('detail.dossier.freshToday')
        : t('detail.dossier.freshDays', { n: days });
    } else if (posting.freshness === 'active') {
      fCls = 'is-active';
      fText = t('detail.dossier.activeDays', { n: days });
    } else if (posting.freshness === 'aging') {
      fCls = 'is-aging';
      fText = t('detail.dossier.agingDays', { n: days });
    } else if (posting.freshness === 'evergreen') {
      fCls = 'is-evergreen';
      fText = t('detail.dossier.evergreenDays', { n: days });
    }
    if (fText) {
      pills.push(
        '<span class="jd-tele-pill ' + fCls + '">'
        + '<i class="jd-tele-dot" aria-hidden="true"></i>'
        + '<span>' + esc(fText) + '</span>'
        + '</span>',
      );
    }
  }

  if (posting && posting.verifiedLink) {
    pills.push(
      '<span class="jd-tele-pill is-verified">'
      + '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.6 4.4 4.4L19 6.8"/></svg>'
      + '<span>' + esc(t('detail.dossier.linkVerified')) + '</span>'
      + '</span>',
    );
  }

  return pills.length ? '<div class="jd-tele" role="group" aria-label="' + esc(t('detail.dossier.teleAria')) + '">' + pills.join('') + '</div>' : '';
}

/* ------------------------------------------------ 3. Visual Compensation Card */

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
  const hasBench = Boolean(bench && typeof bench.p50 === 'number' && bench.p50 > 0);
  if (!hasBench && !vsal) return '';

  const cur = (bench && bench.currency) || (pub && pub.currency) || 'USD';
  const sampleBadge = hasBench && bench.sampleSize
    ? '<span class="jd-comp-sample">'
      + esc(t('detail.dossier.compSamples', { n: fmtN(bench.sampleSize) }))
      + '</span>'
    : '';

  let headlineVal = '';
  let headlineSub = '';
  if (pub && detail.salary_range) {
    headlineVal = detail.salary_range;
    headlineSub = t('detail.dossier.compPublishedSub');
  } else if (hasBench) {
    headlineVal = formatBenchmarkAmount(bench, fmtN);
    headlineSub = bench.scope === 'company-direction'
      ? t('detail.bench.companyNote', { co: bench.companyName || t('detail.bench.thisCo'), n: fmtN(bench.sampleSize) })
      : (bench.sampleSize ? t('detail.bench.funcNote', { n: fmtN(bench.sampleSize) }) : t('detail.bench.industryNote'));
  }

  let deltaPill = '';
  if (cmp && typeof cmp.deltaPctVsP50 === 'number') {
    const pct = cmp.deltaPctVsP50;
    const cls = pct >= 8 ? 'is-high' : (pct <= -8 ? 'is-low' : 'is-mid');
    const txt = pct > 0
      ? t('detail.dossier.compAboveMedian', { pct: '+' + pct })
      : (pct < 0
        ? t('detail.dossier.compBelowMedian', { pct: String(pct) })
        : t('detail.dossier.compAtMedian'));
    deltaPill = '<span class="jd-comp-delta ' + cls + '">' + esc(txt) + '</span>';
  } else if (hasBench && !pub) {
    deltaPill = '<span class="jd-comp-delta is-ref">' + esc(t('detail.dossier.compPeerRef')) + '</span>';
  }

  let scaleHTML = '';
  if (hasBench) {
    const p25 = Number(bench.p25) > 0 ? Number(bench.p25) : Math.round(bench.p50 * 0.85);
    const p50 = Number(bench.p50);
    const p75 = Number(bench.p75) >= p50 ? Number(bench.p75) : Math.round(p50 * 1.15);
    const sameCurrencyPub = Boolean(pub && pub.currency === String(cur).toUpperCase() && pub.annualMin > 0);
    const axisMin = Math.min(p25 * 0.78, sameCurrencyPub ? pub.annualMin * 0.92 : p25 * 0.78);
    const axisMax = Math.max(p75 * 1.22, sameCurrencyPub ? pub.annualMax * 1.08 : p75 * 1.22);
    const span = Math.max(1, axisMax - axisMin);
    const pctOf = (v) => Math.max(2, Math.min(98, ((v - axisMin) / span) * 100));

    const p25Pct = pctOf(p25);
    const p50Pct = pctOf(p50);
    const p75Pct = pctOf(p75);
    let pubBarHTML = '';
    if (sameCurrencyPub) {
      const loPct = pctOf(pub.annualMin);
      const hiPct = Math.max(loPct + 2.5, pctOf(pub.annualMax));
      pubBarHTML = '<div class="jd-scale-pub" style="left:' + loPct.toFixed(1) + '%;width:' + Math.min(98 - loPct, hiPct - loPct).toFixed(1) + '%"'
        + ' title="' + esc(t('detail.dossier.compThisRoleBar')) + '"></div>';
    }

    scaleHTML = '<div class="jd-scale" aria-label="' + esc(t('detail.dossier.compScaleAria')) + '">'
      + '<div class="jd-scale-track">'
      + '<div class="jd-scale-iqr" style="left:' + p25Pct.toFixed(1) + '%;width:' + Math.max(4, p75Pct - p25Pct).toFixed(1) + '%"></div>'
      + pubBarHTML
      + '<i class="jd-scale-p50" style="left:' + p50Pct.toFixed(1) + '%"></i>'
      + '</div>'
      + '<div class="jd-scale-legend">'
      + '<div><span>P25</span><b>' + esc(fmtCurrencyVal(p25, cur, fmtN)) + '</b></div>'
      + '<div class="is-mid"><span>P50 · ' + esc(t('detail.dossier.median')) + '</span><b>' + esc(fmtCurrencyVal(p50, cur, fmtN)) + '</b></div>'
      + '<div class="is-end"><span>P75</span><b>' + esc(fmtCurrencyVal(p75, cur, fmtN)) + '</b></div>'
      + '</div>'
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
      ? '<div class="jd-comp-hero"><strong>' + esc(headlineVal) + '</strong>'
        + (headlineSub ? '<span>' + esc(headlineSub) + '</span>' : '')
        + '</div>'
      : '')
    + scaleHTML
    + visaSalaryCheckHTML(vsal, esc, t, fmtN)
    + '</section>';
}

/* ------------------------------------------------ 4. Certifications & Visa Meter */

export function dossierCertificationsHTML(detail, esc, t) {
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const certs = intel && intel.roleSignals && Array.isArray(intel.roleSignals.certifications)
    ? intel.roleSignals.certifications.filter(Boolean).slice(0, 6)
    : [];
  if (!certs.length) return '';
  return '<section class="jdsec jdcerts" aria-label="' + esc(t('detail.dossier.certsTitle')) + '">'
    + '<h3>' + esc(t('detail.dossier.certsTitle')) + '</h3>'
    + '<div class="jdchips jdcerts-list">'
    + certs.map((c) => '<span class="jdcert">' + esc(c) + '</span>').join('')
    + '</div></section>';
}

export function dossierVisaMeterHTML(sig, esc, t) {
  if (!sig || typeof sig.approvalRate !== 'number' || !Number.isFinite(sig.approvalRate)) return '';
  const pct = Math.max(0, Math.min(100, sig.approvalRate * 100));
  return '<div class="jdvisa-meter" aria-label="' + esc(t('detail.visa.kpiRate')) + '">'
    + '<div class="jdvisa-meter-h"><span>' + esc(t('detail.dossier.visaApprovalMeter')) + '</span><b>' + pct.toFixed(1) + '%</b></div>'
    + '<div class="jdvisa-meter-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>'
    + '</div>';
}

/* ------------------------------------------------ 5. Employer Momentum Strip */

export function dossierCompanyMomentumHTML(detail, esc, t, fmtN) {
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const mom = intel && intel.companyMomentum ? intel.companyMomentum : null;
  if (!mom || !mom.activeJobs) return '';

  const paceKey = ['surging', 'active', 'steady', 'quiet'].includes(mom.pace) ? mom.pace : 'active';
  const kpis = [
    { k: t('detail.dossier.momActive'), v: fmtN(mom.activeJobs) },
    { k: t('detail.dossier.momNew30d'), v: '+' + fmtN(mom.new30d || 0), hi: (mom.new30d || 0) > 0 },
  ];
  if (mom.internNewgradJobs > 0) {
    kpis.push({ k: t('detail.dossier.momEarly'), v: fmtN(mom.internNewgradJobs) });
  }
  if (mom.countriesCount > 0) {
    kpis.push({ k: t('detail.dossier.momCountries'), v: fmtN(mom.countriesCount) });
  }

  return '<div class="jdco-mom">'
    + '<div class="jdco-mom-top">'
    + '<span class="jdco-mom-lbl">' + esc(t('detail.dossier.momTitle')) + '</span>'
    + '<span class="jdco-pace is-' + esc(paceKey) + '"><i></i>' + esc(t('detail.dossier.pace.' + paceKey)) + '</span>'
    + '</div>'
    + '<div class="jdco-mom-grid" data-cols="' + kpis.length + '">'
    + kpis.map((item) => (
      '<div class="jdco-mom-k' + (item.hi ? ' is-hi' : '') + '">'
      + '<span>' + esc(item.k) + '</span>'
      + '<b>' + esc(item.v) + '</b>'
      + '</div>'
    )).join('')
    + '</div>'
    + '</div>';
}

/* ------------------------------------------------ 6. Interview DNA & Region Brief */

export function dossierHiringIntelHTML(detail, esc, t) {
  const intel = detail && detail.intelligence && typeof detail.intelligence === 'object' ? detail.intelligence : null;
  const hi = intel && intel.hiringIntel ? intel.hiringIntel : null;
  if (!hi || (!hi.dnaKey && !hi.regionCode)) return '';

  let dnaBlock = '';
  if (hi.dnaKey) {
    const tag = t('detail.dna.' + hi.dnaKey + '.tag', null, '');
    const tagsRaw = t('detail.dna.' + hi.dnaKey + '.focus', null, '');
    const focusItems = tagsRaw ? tagsRaw.split('|').map((s) => s.trim()).filter(Boolean) : [];
    if (tag || focusItems.length) {
      dnaBlock = '<div class="jd-intel-sec">'
        + '<div class="jd-intel-sub">' + esc(t('detail.dossier.intelDnaLbl')) + '</div>'
        + (tag ? '<p class="jd-intel-tag">' + esc(tag) + '</p>' : '')
        + (focusItems.length
          ? '<div class="jd-intel-chips">' + focusItems.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>'
          : '')
        + '</div>';
    }
  }

  let regBlock = '';
  if (hi.regionCode) {
    const regTitle = t('detail.reg.' + hi.regionCode + '.title', null, '');
    const regTipsRaw = t('detail.reg.' + hi.regionCode + '.tips', null, '');
    const regTips = regTipsRaw ? regTipsRaw.split('|').map((s) => s.trim()).filter(Boolean) : [];
    if (regTips.length) {
      regBlock = '<div class="jd-intel-sec">'
        + '<div class="jd-intel-sub">' + esc(regTitle || t('detail.dossier.intelRegionLbl')) + '</div>'
        + '<ul class="jd-intel-list">' + regTips.map((tip) => '<li>' + esc(tip) + '</li>').join('') + '</ul>'
        + '</div>';
    }
  }

  if (!dnaBlock && !regBlock) return '';

  return '<section class="jd-intel-card" aria-label="' + esc(t('detail.dossier.intelTitle')) + '">'
    + '<header class="jd-intel-head">'
    + '<span class="jd-intel-badge">' + esc(t('detail.dossier.intelKicker')) + '</span>'
    + '<h3>' + esc(t('detail.dossier.intelTitle')) + '</h3>'
    + '</header>'
    + dnaBlock
    + regBlock
    + '<button type="button" class="jd-intel-cta" data-jdmock-intel>'
    + '<span>' + esc(t('detail.dossier.intelMockCta')) + '</span>'
    + '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
    + '</button>'
    + '</section>';
}

/* ------------------------------------------------ 7. Match Score Ring */

export function dossierMatchRingHTML(score) {
  const s = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const r = 20;
  const c = 2 * Math.PI * r;
  const dash = (c * s) / 100;
  const cls = s >= 78 ? 'is-high' : (s >= 55 ? 'is-mid' : 'is-low');
  return '<div class="jdm-ring ' + cls + '" aria-hidden="true">'
    + '<svg viewBox="0 0 48 48" width="48" height="48">'
    + '<circle class="jdm-ring-bg" cx="24" cy="24" r="' + r + '" fill="none" stroke-width="4.5"/>'
    + '<circle class="jdm-ring-fg" cx="24" cy="24" r="' + r + '" fill="none" stroke-width="4.5"'
    + ' stroke-dasharray="' + dash.toFixed(1) + ' ' + c.toFixed(1) + '" stroke-linecap="round"/>'
    + '</svg>'
    + '<b>' + s + '</b>'
    + '</div>';
}
