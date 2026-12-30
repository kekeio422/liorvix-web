// Stage S9-2: Two-level job specialty filter (Tech & CS + Finance drill-down + collapsed Other)
// with linked server-side popular skill chips.
import { state, vocabList } from './state.js';
import { esc } from './ui.js';
import { t, fmtNum } from './i18n-mod.js';

export const SPECIALTY_GROUPS = {
  tech: [
    { id: 'swe', tracks: ['cs_swe', 'cs_backend', 'cs_frontend', 'cs_fullstack', 'cs_mobile', 'cs_qa_sdet'] },
    { id: 'ai_data', tracks: ['cs_ai_ml', 'cs_data_science', 'cs_data_eng', 'cs_data_analyst'] },
    { id: 'infra_hw', tracks: ['cs_infra_cloud', 'cs_security', 'cs_embedded_chip'] },
    { id: 'product', tracks: ['cs_pm_design'] },
  ],
  finance: [
    { id: 'ib_pe', tracks: ['fin_ibd_cm', 'fin_pe_vc'] },
    { id: 'markets', tracks: ['fin_quant', 'fin_st_trading', 'fin_am_research'] },
    { id: 'corp_risk', tracks: ['fin_corp_fpa', 'fin_risk_actuary', 'fin_corp_banking'] },
    { id: 'accounting', tracks: ['fin_acct_audit_tax'] },
  ],
};

export const OTHER_TRACKS = [
  'other_consulting',
  'other_marketing',
  'other_sales',
  'other_operations',
  'other_legal',
  'other_hr',
];

export const TECH_TRACKS = SPECIALTY_GROUPS.tech.flatMap((g) => g.tracks);
export const FINANCE_TRACKS = SPECIALTY_GROUPS.finance.flatMap((g) => g.tracks);

export const ALL_SPECIALTY_TRACKS = [
  ...TECH_TRACKS,
  ...FINANCE_TRACKS,
  ...OTHER_TRACKS,
];

export const DOMAIN_TRACKS = {
  tech: TECH_TRACKS,
  finance: FINANCE_TRACKS,
  other: OTHER_TRACKS,
};

const SKILL_DISPLAY = {
  python: 'Python', java: 'Java', 'c++': 'C++', go: 'Go', rust: 'Rust', typescript: 'TypeScript',
  javascript: 'JavaScript', react: 'React', 'next.js': 'Next.js', 'vue.js': 'Vue.js', angular: 'Angular',
  'node.js': 'Node.js', 'tailwind css': 'Tailwind CSS', graphql: 'GraphQL', swift: 'Swift', kotlin: 'Kotlin',
  'react native': 'React Native', sql: 'SQL', postgresql: 'PostgreSQL', redis: 'Redis', 'apache kafka': 'Kafka',
  microservices: 'Microservices', aws: 'AWS', gcp: 'GCP', azure: 'Azure', docker: 'Docker',
  kubernetes: 'Kubernetes', terraform: 'Terraform', linux: 'Linux', 'ci/cd': 'CI/CD',
  'github actions': 'GitHub Actions', pytorch: 'PyTorch', tensorflow: 'TensorFlow', llm: 'LLM',
  'machine learning': 'Machine Learning', 'deep learning': 'Deep Learning', cuda: 'CUDA', langchain: 'LangChain',
  pandas: 'Pandas', 'a/b testing': 'A/B Testing', 'apache spark': 'Spark', snowflake: 'Snowflake',
  databricks: 'Databricks', airflow: 'Airflow', dbt: 'dbt', tableau: 'Tableau', 'power bi': 'Power BI',
  looker: 'Looker', siem: 'SIEM', 'zero trust': 'Zero Trust', owasp: 'OWASP', 'soc 2': 'SOC 2',
  'embedded c': 'Embedded C', verilog: 'Verilog', systemverilog: 'SystemVerilog', fpga: 'FPGA', rtos: 'RTOS',
  figma: 'Figma', jira: 'Jira', amplitude: 'Amplitude', mixpanel: 'Mixpanel',
  'financial modeling': 'Financial Modeling', 'm&a': 'M&A', dcf: 'DCF', excel: 'Excel', vba: 'VBA',
  bloomberg: 'Bloomberg', 'capital iq': 'Capital IQ', pitchbook: 'PitchBook', factset: 'FactSet',
  powerpoint: 'PowerPoint', derivatives: 'Derivatives', 'fixed income': 'Fixed Income', matlab: 'MATLAB',
  'market risk': 'Market Risk', 'credit risk': 'Credit Risk', 'fp&a': 'FP&A', anaplan: 'Anaplan',
  sap: 'SAP', gaap: 'GAAP', ifrs: 'IFRS', sox: 'SOX', 'sec reporting': 'SEC Reporting',
  'asc 606': 'ASC 606', netsuite: 'NetSuite', sas: 'SAS', kyc: 'KYC', aml: 'AML',
};

const TRACK_SKILLS = {
  cs_swe: ['python', 'java', 'c++', 'go', 'typescript', 'sql', 'aws', 'docker'],
  cs_backend: ['java', 'go', 'python', 'c++', 'rust', 'postgresql', 'redis', 'apache kafka', 'microservices'],
  cs_frontend: ['typescript', 'javascript', 'react', 'next.js', 'vue.js', 'angular', 'tailwind css', 'graphql'],
  cs_fullstack: ['typescript', 'react', 'node.js', 'python', 'java', 'postgresql', 'aws', 'docker'],
  cs_mobile: ['swift', 'kotlin', 'react native', 'typescript', 'java', 'c++', 'graphql', 'ci/cd'],
  cs_qa_sdet: ['python', 'java', 'typescript', 'ci/cd', 'docker', 'kubernetes', 'sql', 'github actions'],
  cs_ai_ml: ['python', 'pytorch', 'tensorflow', 'llm', 'machine learning', 'deep learning', 'cuda', 'langchain'],
  cs_data_science: ['python', 'sql', 'machine learning', 'pytorch', 'pandas', 'a/b testing', 'apache spark', 'tableau'],
  cs_data_eng: ['sql', 'python', 'apache spark', 'snowflake', 'databricks', 'airflow', 'dbt', 'apache kafka'],
  cs_data_analyst: ['sql', 'python', 'tableau', 'power bi', 'looker', 'excel', 'snowflake', 'dbt'],
  cs_infra_cloud: ['aws', 'kubernetes', 'docker', 'terraform', 'linux', 'gcp', 'azure', 'ci/cd'],
  cs_security: ['aws', 'linux', 'python', 'siem', 'zero trust', 'owasp', 'soc 2', 'kubernetes'],
  cs_embedded_chip: ['c++', 'embedded c', 'python', 'verilog', 'systemverilog', 'fpga', 'rtos', 'linux'],
  cs_pm_design: ['figma', 'sql', 'jira', 'a/b testing', 'amplitude', 'mixpanel', 'tableau', 'python'],
  fin_ibd_cm: ['financial modeling', 'm&a', 'dcf', 'excel', 'bloomberg', 'capital iq', 'pitchbook', 'powerpoint'],
  fin_pe_vc: ['financial modeling', 'm&a', 'dcf', 'excel', 'pitchbook', 'capital iq', 'factset', 'powerpoint'],
  fin_quant: ['python', 'c++', 'sql', 'machine learning', 'derivatives', 'fixed income', 'matlab', 'linux'],
  fin_st_trading: ['bloomberg', 'python', 'excel', 'vba', 'fixed income', 'derivatives', 'sql', 'market risk'],
  fin_am_research: ['bloomberg', 'financial modeling', 'excel', 'factset', 'python', 'fixed income', 'sql', 'dcf'],
  fin_corp_fpa: ['fp&a', 'excel', 'financial modeling', 'sql', 'anaplan', 'tableau', 'sap', 'gaap'],
  fin_risk_actuary: ['credit risk', 'market risk', 'sql', 'python', 'sas', 'kyc', 'aml', 'excel'],
  fin_corp_banking: ['credit risk', 'financial modeling', 'excel', 'bloomberg', 'kyc', 'aml', 'dcf', 'sql'],
  fin_acct_audit_tax: ['gaap', 'ifrs', 'sox', 'excel', 'sap', 'sec reporting', 'asc 606', 'netsuite'],
};

const DOMAIN_DEFAULT_SKILLS = {
  tech: ['python', 'java', 'typescript', 'c++', 'go', 'react', 'sql', 'aws', 'pytorch', 'kubernetes'],
  finance: ['financial modeling', 'excel', 'bloomberg', 'python', 'sql', 'm&a', 'dcf', 'fixed income', 'fp&a', 'gaap'],
};

const DOMAIN_ICONS = {
  tech: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  finance: '<line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
};

const CHECK_SVG = '<svg class="fopt-chk" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg>';
const CHEV_R_SVG = '<svg class="fspec-chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg>';
const BACK_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>';

let otherExpanded = false;

export function skillDisplayLabel(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return SKILL_DISPLAY[key] || String(raw || '');
}

export function domainOfTrack(track) {
  if (TECH_TRACKS.indexOf(track) > -1) return 'tech';
  if (FINANCE_TRACKS.indexOf(track) > -1) return 'finance';
  return 'other';
}

export function domainSelectionInfo(domain) {
  const S = state.S;
  const tracks = DOMAIN_TRACKS[domain] || [];
  const full = S.domain.indexOf(domain) > -1;
  const picked = S.track.filter((tr) => tracks.indexOf(tr) > -1);
  return { full, picked, count: full ? tracks.length : picked.length, active: full || picked.length > 0 };
}

function trackCountMap() {
  const map = Object.create(null);
  vocabList('specialtyTrack').forEach((row) => {
    if (row && row.v && typeof row.jobs === 'number') map[row.v] = row.jobs;
  });
  return map;
}

function hasOtherNarrowingFilters() {
  const S = state.S;
  return Boolean(
    (S.q && S.q.trim())
    || S.country.length
    || S.continent.length
    || S.state.length
    || S.kind.length
    || S.band.length
    || S.mode.length
    || S.posted
    || S.sponsor
    || S.payMin > 0
    || S.payMax > 0
    || S.skills.length
  );
}

function fmtExactCount(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
  return fmtNum(n);
}

function iconBox(paths) {
  return '<span class="fspec-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg></span>';
}

function domainCardHTML(domain) {
  const info = domainSelectionInfo(domain);
  const title = t('label.domain.' + domain);
  const sub = t('filter.spec.' + domain + 'Sub');
  let badge = '';
  if (info.full) {
    badge = '<span class="fspec-badge on">' + esc(t('filter.spec.allSelected')) + '</span>';
  } else if (info.picked.length) {
    badge = '<span class="fspec-badge on">' + esc(t('filter.spec.pickedCount', { n: info.picked.length })) + '</span>';
  } else {
    badge = '<span class="fspec-badge">' + esc(t('filter.spec.drillCta')) + '</span>';
  }
  const pickedPreview = info.picked.length
    ? '<div class="fspec-tags">' + info.picked.slice(0, 3).map((tr) => '<span>' + esc(t('label.track.' + tr)) + '</span>').join('')
      + (info.picked.length > 3 ? '<span>+' + (info.picked.length - 3) + '</span>' : '') + '</div>'
    : '';
  return '<button type="button" class="fspec-card' + (info.active ? ' on' : '') + '" data-fspec-open="' + domain + '">'
    + '<div class="fspec-card-top">'
    + iconBox(DOMAIN_ICONS[domain])
    + '<div class="fspec-card-meta"><strong>' + esc(title) + '</strong><span>' + esc(sub) + '</span></div>'
    + CHEV_R_SVG
    + '</div>'
    + '<div class="fspec-card-foot">' + badge + pickedPreview + '</div>'
    + '</button>';
}

/** Level 1 section rendered inside `#fBody` in place of the old 12-card flat grid. */
export function specialtyLevel1HTML() {
  const S = state.S;
  const otherInfo = domainSelectionInfo('other');
  const openOther = otherExpanded || otherInfo.active;
  const hasAny = S.domain.length > 0 || S.track.length > 0 || S.skills.length > 0 || S.func.length > 0;
  const headAction = hasAny
    ? '<button type="button" class="fsec-clr" data-fspec-clr-all="1">' + esc(t('ui.clear')) + '</button>'
    : '';

  const otherGrid = openOther
    ? '<div class="fgrid fgrid-other">' + OTHER_TRACKS.map((tr) => {
      const on = S.track.indexOf(tr) > -1;
      const lbl = t('label.track.' + tr);
      return '<button type="button" class="fopt fopt-other' + (on ? ' on' : '') + '" data-fdim="track" data-fv="' + tr + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(lbl) + '">'
        + '<span class="fopt-lbl">' + esc(lbl) + '</span>' + CHECK_SVG + '</button>';
    }).join('') + '</div>'
    : '';

  const otherToggle = '<div class="fspec-other">'
    + '<button type="button" class="fspec-other-btn' + (openOther ? ' open' : '') + '" data-fspec-toggle-other="1" aria-expanded="' + (openOther ? 'true' : 'false') + '">'
    + '<span>' + esc(t('filter.spec.otherToggle')) + '</span>'
    + (otherInfo.picked.length ? '<em class="fspec-other-cnt">' + otherInfo.picked.length + '</em>' : '')
    + CHEV_R_SVG
    + '</button>'
    + otherGrid
    + '</div>';

  return '<section class="fsec fsec-wide fsec-spec">'
    + '<div class="fsec-h"><div class="fsec-ht"><h4>' + esc(t('filter.spec.title')) + '</h4><span>SPECIALTY · 2-LEVEL</span></div>'
    + headAction
    + '</div>'
    + '<div class="fspec-cards">'
    + domainCardHTML('tech')
    + domainCardHTML('finance')
    + '</div>'
    + otherToggle
    + '<p class="fsec-hint">' + esc(t('filter.spec.hint')) + '</p>'
    + '</section>';
}

function skillsForDomain(domain) {
  const info = domainSelectionInfo(domain);
  const pool = [];
  const seen = Object.create(null);
  const push = (sk) => {
    if (!sk || seen[sk]) return;
    seen[sk] = true;
    pool.push(sk);
  };
  // Keep currently active skills first so they are never sliced off past the default 12-item cap.
  state.S.skills.forEach(push);
  if (info.picked.length) {
    info.picked.forEach((tr) => { (TRACK_SKILLS[tr] || []).forEach(push); });
  }
  (DOMAIN_DEFAULT_SKILLS[domain] || []).forEach(push);
  return pool.slice(0, Math.max(12, state.S.skills.length));
}

/** Level 2 full-drawer drill-down view for Tech & CS or Finance. */
export function specialtyLevel2HTML(domain) {
  const activeDomain = domain === 'finance' ? 'finance' : 'tech';
  const S = state.S;
  const info = domainSelectionInfo(activeDomain);
  const groups = SPECIALTY_GROUPS[activeDomain] || [];
  const counts = hasOtherNarrowingFilters() ? Object.create(null) : trackCountMap();
  const skills = skillsForDomain(activeDomain);

  const navBar = '<div class="fspec-subhead">'
    + '<button type="button" class="fspec-back" data-fspec-back="1">' + BACK_SVG + '<span>' + esc(t('filter.spec.backAll')) + '</span></button>'
    + '<div class="fspec-tabs" role="tablist">'
    + ['tech', 'finance'].map((d) => {
      const dInfo = domainSelectionInfo(d);
      const isCur = d === activeDomain;
      return '<button type="button" role="tab" class="fspec-tab' + (isCur ? ' on' : '') + '" data-fspec-tab="' + d + '" aria-selected="' + (isCur ? 'true' : 'false') + '">'
        + '<span>' + esc(t('label.domain.' + d)) + '</span>'
        + (dInfo.active ? '<i class="fspec-dot">' + (dInfo.full ? esc(t('filter.spec.allShort')) : dInfo.picked.length) + '</i>' : '')
        + '</button>';
    }).join('')
    + '</div>'
    + '</div>';

  const allBtn = '<div class="fspec-subbar">'
    + '<button type="button" class="fspec-allbtn' + (info.full ? ' on' : '') + '" data-fspec-all="' + activeDomain + '" aria-pressed="' + (info.full ? 'true' : 'false') + '">'
    + '<span>' + esc(t('filter.spec.selectAll_' + activeDomain)) + '</span>'
    + CHECK_SVG
    + '</button>'
    + (info.active ? '<button type="button" class="fsec-clr" data-fspec-clr-domain="' + activeDomain + '">' + esc(t('filter.spec.clearDomain')) + '</button>' : '')
    + '</div>';

  const groupBlocks = groups.map((grp) => {
    const items = grp.tracks.map((tr) => {
      const on = info.full || S.track.indexOf(tr) > -1;
      const lbl = t('label.track.' + tr);
      const cnt = fmtExactCount(counts[tr]);
      return '<button type="button" class="fopt fopt-track' + (on ? ' on' : '') + (info.full ? ' via-all' : '') + '" data-fdim="track" data-fv="' + tr + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(lbl) + '">'
        + '<span class="fopt-lbl">' + esc(lbl) + '</span>'
        + (cnt ? '<span class="fspec-cnt">' + esc(cnt) + '</span>' : '')
        + CHECK_SVG
        + '</button>';
    }).join('');
    return '<div class="fspec-grp">'
      + '<div class="fspec-grph">' + esc(t('filter.spec.grp.' + grp.id)) + '</div>'
      + '<div class="fgrid fgrid-track">' + items + '</div>'
      + '</div>';
  }).join('');

  const skillBlock = '<div class="fspec-skills">'
    + '<div class="fspec-skillh"><span>' + esc(t('filter.spec.skillsTitle')) + '</span>'
    + (S.skills.length ? '<button type="button" class="fsec-clr" data-fspec-clr-skills="1">' + esc(t('ui.clear')) + '</button>' : '')
    + '</div>'
    + '<div class="fspec-skillgrid">' + skills.map((sk) => {
      const on = S.skills.indexOf(sk) > -1;
      return '<button type="button" class="fopt fopt-skill' + (on ? ' on' : '') + '" data-fdim="skills" data-fv="' + esc(sk) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + '<span class="fopt-lbl">' + esc(skillDisplayLabel(sk)) + '</span>'
        + '</button>';
    }).join('') + '</div>'
    + '<p class="fsec-hint">' + esc(t('filter.spec.skillsHint')) + '</p>'
    + '</div>';

  return '<div class="fspec-subview">' + navBar + allBtn + groupBlocks + skillBlock + '</div>';
}

export function toggleOtherExpanded() {
  otherExpanded = !otherExpanded;
}

export function toggleDomainAll(domain) {
  const S = state.S;
  const domTracks = DOMAIN_TRACKS[domain] || [];
  S.func = [];
  const idx = S.domain.indexOf(domain);
  if (idx > -1) {
    S.domain.splice(idx, 1);
  } else {
    S.domain.push(domain);
    S.track = S.track.filter((tr) => domTracks.indexOf(tr) < 0);
  }
}

export function toggleSpecialtyTrack(track) {
  const S = state.S;
  const dom = domainOfTrack(track);
  const domTracks = DOMAIN_TRACKS[dom] || [];
  S.func = [];
  const domIdx = S.domain.indexOf(dom);
  if (domIdx > -1) {
    // Domain is currently "All selected": clicking a checked sub-track unchecks just that track
    // by expanding to the remaining N-1 tracks in this domain.
    S.domain.splice(domIdx, 1);
    S.track = S.track.filter((tr) => domTracks.indexOf(tr) < 0);
    domTracks.forEach((tr) => {
      if (tr !== track) S.track.push(tr);
    });
    return;
  }
  const idx = S.track.indexOf(track);
  if (idx > -1) {
    S.track.splice(idx, 1);
  } else {
    S.track.push(track);
    // If all tracks of tech/finance are now checked individually, collapse back to domain-all.
    if ((dom === 'tech' || dom === 'finance') && domTracks.length && domTracks.every((tr) => S.track.indexOf(tr) > -1)) {
      if (S.domain.indexOf(dom) < 0) S.domain.push(dom);
      S.track = S.track.filter((tr) => domTracks.indexOf(tr) < 0);
    }
  }
}

function skillPoolOfDomain(domain) {
  const set = new Set(DOMAIN_DEFAULT_SKILLS[domain] || []);
  (DOMAIN_TRACKS[domain] || []).forEach((tr) => {
    (TRACK_SKILLS[tr] || []).forEach((sk) => set.add(sk));
  });
  return set;
}

export function clearDomainSelection(domain) {
  const S = state.S;
  const domTracks = DOMAIN_TRACKS[domain] || [];
  S.domain = S.domain.filter((d) => d !== domain);
  S.track = S.track.filter((tr) => domTracks.indexOf(tr) < 0);
  // Remove skills belonging to this domain unless still referenced by another active domain/track.
  if (S.skills.length) {
    const clearedPool = skillPoolOfDomain(domain);
    const keepPool = new Set();
    S.domain.forEach((d) => {
      skillPoolOfDomain(d).forEach((sk) => keepPool.add(sk));
    });
    S.track.forEach((tr) => {
      (TRACK_SKILLS[tr] || []).forEach((sk) => keepPool.add(sk));
    });
    S.skills = S.skills.filter((sk) => !clearedPool.has(sk) || keepPool.has(sk));
  }
}

export function clearAllSpecialty() {
  const S = state.S;
  S.domain = [];
  S.track = [];
  S.skills = [];
  S.func = [];
}

const FUNC_TO_SPECIALTY = {
  engineering: { tracks: ['cs_swe', 'cs_backend', 'cs_frontend', 'cs_fullstack', 'cs_mobile', 'cs_infra_cloud'] },
  data: { tracks: ['cs_ai_ml', 'cs_data_science', 'cs_data_eng', 'cs_data_analyst'] },
  product_design: { tracks: ['cs_pm_design'] },
  finance: { domains: ['finance'] },
  marketing: { tracks: ['other_marketing'] },
  sales: { tracks: ['other_sales'] },
  operations: { tracks: ['other_operations'] },
  legal: { tracks: ['other_legal'] },
  hr: { tracks: ['other_hr'] },
  consulting: { tracks: ['other_consulting'] },
};

export function specialtyFromFunctions(funcs) {
  const domains = [];
  const tracks = [];
  (funcs || []).forEach((fn) => {
    const m = FUNC_TO_SPECIALTY[String(fn || '').trim().toLowerCase()];
    if (!m) return;
    (m.domains || []).forEach((d) => { if (domains.indexOf(d) < 0) domains.push(d); });
    (m.tracks || []).forEach((tr) => { if (tracks.indexOf(tr) < 0) tracks.push(tr); });
  });
  return { domains, tracks };
}
