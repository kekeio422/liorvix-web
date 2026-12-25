// Executive Job Detail Dossier components (Stage U7-1).
// Pure HTML builders backed by zero-AI backend intelligence signals; zero static imports of ATS/Mock/Resume.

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

/* ------------------------------------------------ 3. Certifications & Visa Meter */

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

/* ------------------------------------------------ 8. US Visa 4-Piece & DOL Wage Levels (Stage U7-3) */

function safeHttp(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function fmtUsdK(n, fmtN) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  if (v >= 10000) {
    const k = Math.round(v / 1000);
    return '$' + fmtN(k) + 'K';
  }
  return '$' + fmtN(Math.round(v));
}

const CAP_BASIS_KEYS = new Set(['higher_education', 'affiliated_nonprofit', 'research_org', 'ffrdc', 'acwia_exempt']);

export function dossierUsVisaFourPieceHTML(detail, esc, t, fmtN) {
  const vp = detail && detail.intelligence && detail.intelligence.usVisaProfile;
  if (!vp || typeof vp !== 'object') return '';
  if (!vp.capExempt && !vp.perm && !vp.eVerify) return '';

  let capHTML = '';
  if (vp.capExempt) {
    const basisKey = CAP_BASIS_KEYS.has(vp.capExempt.basis) ? vp.capExempt.basis : 'acwia_exempt';
    const url = safeHttp(vp.capExempt.sourceUrl);
    capHTML = '<div class="jd-us4-cap">'
      + '<div class="jd-us4-cap-top">'
      + '<span class="jd-us4-cap-badge">' + esc(t('detail.us4.capExemptBadge')) + '</span>'
      + '<span class="jd-us4-cap-basis">' + esc(t('detail.us4.basis.' + basisKey)) + '</span>'
      + '</div>'
      + (url
        ? '<a class="jd-us4-src" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">'
          + esc(t('detail.us4.capSource')) + ' ↗</a>'
        : '')
      + '</div>';
  }

  const tiles = [];
  if (vp.perm && vp.perm.certified3yr > 0) {
    const rate = typeof vp.perm.approvalRate === 'number'
      ? ' · ' + (vp.perm.approvalRate * 100).toFixed(1) + '%'
      : '';
    const yrs = Array.isArray(vp.perm.fiscalYears) && vp.perm.fiscalYears.length
      ? 'FY' + vp.perm.fiscalYears[0].slice(-2) + (vp.perm.fiscalYears.length > 1 ? '–' + vp.perm.fiscalYears[vp.perm.fiscalYears.length - 1].slice(-2) : '')
      : '';
    const url = safeHttp(vp.perm.sourceUrl);
    tiles.push(
      '<div class="jd-us4-tile is-perm">'
      + '<span class="jd-us4-k">' + esc(t('detail.us4.permLabel')) + '</span>'
      + '<b class="jd-us4-v">' + esc(t('detail.us4.permCount', { n: fmtN(vp.perm.certified3yr) })) + esc(rate) + '</b>'
      + '<span class="jd-us4-m">'
      + (url
        ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">DOL PERM' + (yrs ? ' ' + esc(yrs) : '') + ' ↗</a>'
        : 'DOL PERM' + (yrs ? ' ' + esc(yrs) : ''))
      + '</span>'
      + '</div>',
    );
  }
  if (vp.eVerify) {
    const tip = vp.eVerify.quote ? ' title="' + esc(vp.eVerify.quote) + '"' : '';
    const url = safeHttp(vp.eVerify.sourceUrl);
    tiles.push(
      '<div class="jd-us4-tile is-everify"' + tip + '>'
      + '<span class="jd-us4-k">' + esc(t('detail.us4.evLabel')) + '</span>'
      + '<b class="jd-us4-v">' + esc(t('detail.us4.evVerified')) + '</b>'
      + '<span class="jd-us4-m">'
      + (url
        ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(t('detail.us4.evSource')) + ' ↗</a>'
        : esc(t('detail.us4.evSource')))
      + '</span>'
      + '</div>',
    );
  }

  return '<div class="jd-us4" aria-label="' + esc(t('detail.us4.aria')) + '">'
    + capHTML
    + (tiles.length ? '<div class="jd-us4-grid" data-cols="' + tiles.length + '">' + tiles.join('') + '</div>' : '')
    + '</div>';
}

const DOL_LVL_MAP = {
  meets_l1: 1,
  meets_l2: 2,
  meets_l3: 3,
  meets_l4: 4,
};
const DOL_DOM_MAP = {
  'Level I': 1,
  'Level II': 2,
  'Level III': 3,
  'Level IV': 4,
};

export function dossierDolWageBoxHTML(dol, esc, t, fmtN) {
  if (!dol || typeof dol !== 'object') return '';
  const hasLevels = Boolean(dol.pwLevel1 && dol.pwLevel2 && dol.pwLevel3 && dol.pwLevel4);
  const hasLca = Boolean(dol.lcaSampleSize >= 3 && dol.lcaActualP50);
  if (!hasLevels && !hasLca) return '';

  const activeLvl = DOL_LVL_MAP[dol.publishedVsDolLevel] || DOL_DOM_MAP[dol.dominantWageLevel] || 0;
  const geo = dol.stateCode && dol.stateCode !== 'US' ? dol.stateCode : 'US';
  const socTag = [dol.socCode, geo].filter(Boolean).join(' · ');

  let matchBadge = '';
  if (dol.publishedVsDolLevel) {
    const cls = dol.publishedVsDolLevel === 'below_l1' ? 'is-warn' : 'is-ok';
    matchBadge = '<span class="jd-dol-badge ' + cls + '">'
      + esc(t('detail.dol.vs.' + dol.publishedVsDolLevel))
      + '</span>';
  }

  const levelsHTML = hasLevels
    ? '<div class="jd-dol-levels" role="group" aria-label="' + esc(t('detail.dol.levelsAria')) + '">'
      + [
        [1, 'L1', dol.pwLevel1],
        [2, 'L2', dol.pwLevel2],
        [3, 'L3', dol.pwLevel3],
        [4, 'L4', dol.pwLevel4],
      ].map(([idx, lbl, amt]) => (
        '<div class="jd-dol-lvl' + (activeLvl === idx ? ' is-active' : '') + '">'
        + '<span>' + esc(lbl) + ' · ' + esc(t('detail.dol.lvlName.' + idx)) + '</span>'
        + '<b>' + esc(fmtUsdK(amt, fmtN)) + '</b>'
        + '</div>'
      )).join('')
      + '</div>'
    : '';

  let lcaHTML = '';
  if (hasLca) {
    const isEmp = dol.scope === 'employer_track_state' || dol.scope === 'employer_track_us';
    const lblKey = isEmp ? 'detail.dol.lcaEmployer' : 'detail.dol.lcaMarket';
    const rangeTxt = (dol.lcaActualP25 && dol.lcaActualP75)
      ? fmtUsdK(dol.lcaActualP25, fmtN) + '–' + fmtUsdK(dol.lcaActualP75, fmtN)
      : '';
    lcaHTML = '<div class="jd-dol-lca">'
      + '<span class="jd-dol-lca-k">' + esc(t(lblKey)) + '</span>'
      + '<strong class="jd-dol-lca-v">' + esc(fmtUsdK(dol.lcaActualP50, fmtN)) + '</strong>'
      + (rangeTxt ? '<span class="jd-dol-lca-meta">' + esc(rangeTxt) + ' · ' + esc(t('detail.dol.lcaSamples', { n: fmtN(dol.lcaSampleSize) })) + '</span>' : '')
      + '</div>';
  }

  const srcUrl = safeHttp(dol.sourceUrl);
  const footHTML = '<div class="jd-dol-foot">'
    + '<span>' + esc(dol.socTitle || '') + '</span>'
    + (srcUrl
      ? '<a href="' + esc(srcUrl) + '" target="_blank" rel="noopener noreferrer">DOL OFLC ' + esc(dol.wageYear || '2026-27') + ' ↗</a>'
      : '<span>DOL OFLC ' + esc(dol.wageYear || '2026-27') + '</span>')
    + '</div>';

  return '<div class="jd-dol-box" aria-label="' + esc(t('detail.dol.aria')) + '">'
    + '<div class="jd-dol-top">'
    + '<div class="jd-dol-title"><b>' + esc(t('detail.dol.title')) + '</b>'
    + (socTag ? '<span class="jd-dol-soc">' + esc(socTag) + '</span>' : '')
    + '</div>'
    + matchBadge
    + '</div>'
    + levelsHTML
    + lcaHTML
    + footHTML
    + '</div>';
}
