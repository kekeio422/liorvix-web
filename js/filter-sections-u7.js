// Stage U7-2 modular filter drawer sections (Track, Cohort, Full-DB Skills, Perks, Working Language).
// Pure rendering helpers — never statically imports ats/mock/resume modules.
import { LABEL } from './state.js';
import { esc } from './ui.js';
import { t } from './i18n-mod.js';

export const TRACK_ORDER = [
  'SDE', 'ML/AI', 'Data', 'PM', 'Quant', 'Finance',
  'IBD/S&T', 'Consulting', 'Risk', 'MKT', 'Legal',
];

export const COHORT_ORDER = [
  'summer_2027', 'summer_2026', 'fall_2026', 'spring_2027',
  '2027', '2026', 'coop', 'off_cycle',
];

export const TOP_SKILLS = [
  'Python', 'SQL', 'AWS', 'Machine Learning', 'C++', 'Java',
  'TypeScript', 'React', 'Go', 'Kubernetes', 'Docker', 'LLM',
  'PyTorch', 'GCP', 'Azure', 'Terraform', 'JavaScript', 'Linux',
  'CI/CD', 'Excel', 'Tableau', 'Power BI', 'Snowflake', 'Salesforce',
];

export const PERK_ORDER = [
  'equity', 'sign_on_bonus', 'performance_bonus', 'relocation',
  'retirement', 'pto', 'learning_stipend', 'free_meals',
];

export const LANG_ORDER = [
  'english_only', 'en', 'zh', 'ja', 'ko', 'de', 'fr', 'nl', 'es',
];

const SKILL_DISPLAY_MAP = {
  python: 'Python',
  sql: 'SQL',
  aws: 'AWS',
  'machine learning': 'Machine Learning',
  ml: 'Machine Learning',
  'c++': 'C++',
  cpp: 'C++',
  'c#': 'C#',
  csharp: 'C#',
  java: 'Java',
  typescript: 'TypeScript',
  ts: 'TypeScript',
  javascript: 'JavaScript',
  js: 'JavaScript',
  react: 'React',
  reactjs: 'React',
  'node.js': 'Node.js',
  nodejs: 'Node.js',
  go: 'Go',
  golang: 'Go',
  kubernetes: 'Kubernetes',
  k8s: 'Kubernetes',
  docker: 'Docker',
  llm: 'LLM',
  pytorch: 'PyTorch',
  gcp: 'GCP',
  azure: 'Azure',
  terraform: 'Terraform',
  linux: 'Linux',
  'ci/cd': 'CI/CD',
  excel: 'Excel',
  tableau: 'Tableau',
  'power bi': 'Power BI',
  powerbi: 'Power BI',
  snowflake: 'Snowflake',
  salesforce: 'Salesforce',
  postgresql: 'PostgreSQL',
  postgres: 'PostgreSQL',
  'apache spark': 'Apache Spark',
  spark: 'Apache Spark',
};

const TRACK_ICONS = {
  SDE: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  'ML/AI': '<path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/><circle cx="12" cy="12" r="3"/>',
  Data: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  PM: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  Quant: '<path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/>',
  Finance: '<line x1="12" y1="2" x2="12" y2="22"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  'IBD/S&T': '<path d="M3 21h18"/><path d="M5 21V9l7-5 7 5v12"/><path d="M9 13h6M9 17h6"/>',
  Consulting: '<circle cx="12" cy="12" r="9"/><path d="m14.8 9.2-5.6 5.6M9.2 9.2h5.6v5.6"/>',
  Risk: '<path d="M12 3 4.5 6.5v5.2c0 4.6 3.2 8.7 7.5 9.8 4.3-1.1 7.5-5.2 7.5-9.8V6.5L12 3Z"/><path d="M12 8v4M12 16h.01"/>',
  MKT: '<path d="m3 11 18-5v12L3 13v-2Z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  Legal: '<path d="M12 3v18"/><path d="M5 7h14"/><path d="m3 13 2-6 2 6a2 2 0 0 1-4 0Z"/><path d="m17 13 2-6 2 6a2 2 0 0 1-4 0Z"/>',
};

export function normalizeSkillToken(raw) {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 48) return '';
  if (!/^[a-z0-9][a-z0-9+#./&\s-]{0,47}$/i.test(clean)) return '';
  const low = clean.toLowerCase();
  return SKILL_DISPLAY_MAP[low] || clean;
}

export function skillListHas(list, value) {
  const target = String(value || '').trim().toLowerCase();
  if (!target || !Array.isArray(list)) return false;
  for (let i = 0; i < list.length; i++) {
    if (String(list[i] || '').trim().toLowerCase() === target) return true;
  }
  return false;
}

export function toggleSkillInList(list, value) {
  const clean = normalizeSkillToken(value);
  if (!clean) return false;
  const target = clean.toLowerCase();
  for (let i = 0; i < list.length; i++) {
    if (String(list[i] || '').trim().toLowerCase() === target) {
      list.splice(i, 1);
      return true;
    }
  }
  if (list.length >= 10) return false;
  list.push(clean);
  return true;
}

export function trackSectionHTML(S, optBtn, secHTML, iconSVG) {
  const headAction = S.dir.length
    ? '<button type="button" class="fsec-clr" data-fdclr="dir">' + esc(t('ui.clear')) + '</button>'
    : '';
  const grid = '<div class="fgrid fgrid-track">' + TRACK_ORDER.map((val) => {
    const lbl = (LABEL.dir && LABEL.dir[val]) || val;
    const ico = iconSVG(TRACK_ICONS[val] || TRACK_ICONS.SDE, 'fopt-ico');
    return optBtn('dir', val, lbl, S.dir.indexOf(val) > -1, 'fopt-func fopt-track', lbl, ico, true);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.dir')), 'TRACK', grid, esc(t('filter.sec.dirHint')), true, headAction);
}

export function cohortSectionHTML(S, optBtn, secHTML) {
  const headAction = S.cohort.length
    ? '<button type="button" class="fsec-clr" data-fdclr="cohort">' + esc(t('ui.clear')) + '</button>'
    : '';
  const grid = '<div class="fgrid fgrid-pills">' + COHORT_ORDER.map((val) => {
    const lbl = (LABEL.cohort && LABEL.cohort[val]) || val;
    return optBtn('cohort', val, lbl, S.cohort.indexOf(val) > -1, 'fopt-pill', lbl, '', true);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.cohort')), 'COHORT', grid, esc(t('filter.sec.cohortHint')), true, headAction);
}

export function skillsSectionHTML(S, skillQuery, optBtn, secHTML, searchSvg) {
  const q = String(skillQuery || '').trim();
  const qLow = q.toLowerCase();
  const headAction = S.skills.length
    ? '<button type="button" class="fsec-clr" data-fdclr="skills">' + esc(t('ui.clear')) + '</button>'
    : '';

  const shown = [];
  const seen = new Set();
  const addItem = (raw) => {
    const disp = normalizeSkillToken(raw);
    const key = disp.toLowerCase();
    if (!disp || seen.has(key)) return;
    seen.add(key);
    shown.push(disp);
  };

  // Always show active custom/selected skills first so users see and can remove them.
  (S.skills || []).forEach(addItem);
  TOP_SKILLS.forEach((sk) => {
    if (!qLow || sk.toLowerCase().indexOf(qLow) > -1) addItem(sk);
  });

  const normalizedCustom = q ? normalizeSkillToken(q) : '';
  const canAddCustom = Boolean(normalizedCustom && !skillListHas(S.skills, normalizedCustom) && !seen.has(normalizedCustom.toLowerCase()));

  const tools = '<div class="fsec-tools">'
    + '<div class="fsec-searchwrap">'
    + searchSvg
    + '<input class="fsec-search" data-fdq="skill" value="' + esc(skillQuery || '') + '" placeholder="' + esc(t('filter.sec.skillsPh')) + '" aria-label="' + esc(t('filter.sec.skillsAria')) + '">'
    + (q ? '<button type="button" class="fsec-search-clr" data-fdqclr="skill" aria-label="' + esc(t('ui.clear')) + '">×</button>' : '')
    + '</div>'
    + (canAddCustom
      ? '<button type="button" class="fskill-add" data-add-skill="' + esc(normalizedCustom) + '">+ ' + esc(normalizedCustom) + '</button>'
      : '')
    + '</div>';

  const grid = '<div class="fgrid fgrid-pills">' + shown.map((sk) => (
    optBtn('skills', sk, sk, skillListHas(S.skills, sk), 'fopt-pill', sk, '', true)
  )).join('') + '</div>';

  return secHTML(esc(t('filter.sec.skills')), 'SKILLS', tools + grid, esc(t('filter.sec.skillsHint')), true, headAction);
}

export function perksSectionHTML(S, optBtn, secHTML) {
  const headAction = S.perks.length
    ? '<button type="button" class="fsec-clr" data-fdclr="perks">' + esc(t('ui.clear')) + '</button>'
    : '';
  const grid = '<div class="fgrid fgrid-pills">' + PERK_ORDER.map((val) => {
    const lbl = (LABEL.perks && LABEL.perks[val]) || val;
    return optBtn('perks', val, lbl, S.perks.indexOf(val) > -1, 'fopt-pill', lbl, '', true);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.perks')), 'PERKS', grid, esc(t('filter.sec.perksHint')), true, headAction);
}

export function languagesSectionHTML(S, optBtn, secHTML) {
  const headAction = S.langs.length
    ? '<button type="button" class="fsec-clr" data-fdclr="langs">' + esc(t('ui.clear')) + '</button>'
    : '';
  const grid = '<div class="fgrid fgrid-pills">' + LANG_ORDER.map((val) => {
    const lbl = (LABEL.langs && LABEL.langs[val]) || val;
    const extra = val === 'english_only' ? 'fopt-pill fopt-lang-hi' : 'fopt-pill';
    return optBtn('langs', val, lbl, S.langs.indexOf(val) > -1, extra, lbl, '', true);
  }).join('') + '</div>';
  return secHTML(esc(t('filter.sec.langs')), 'LANGUAGE', grid, esc(t('filter.sec.langsHint')), true, headAction);
}
