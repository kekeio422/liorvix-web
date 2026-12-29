// Authoritative bilingual/trilingual work-model and employment-type formatters (U8-11).
// Guarantees the UI only ever renders canonical controlled terminology — never raw
// ATS variants, HTML fragments, or colloquial slang.

const HTML_OR_MULTILINE_RE = /<\/?[a-z][^>]*>|<\/|\/>|[\r\n]/i;
const BRACKET_SINGLE_RE = /^\[\s*['"]([^'"[\],]+)['"]\s*\]$/;
const NEGATED_REMOTE_RE = /\b(?:not|non|no)\s+(?:a\s+)?(?:fully\s+|100%\s+)?remote\b/i;
const WORKPLACE_CONFLICT_RE =
  /\b(?:mix\s+of|hybrid\s+of|remote\s+(?:or|and)\s+hybrid|hybrid\s+(?:or|and)\s+(?:remote|on[\s-]?site)|remote\s+(?:or|and)\s+on[\s-]?site)\b/i;

const REMOTE_EXACT_RE =
  /^(?:(?:100%\s+|fully\s+|full\s+|all\s+)?remote(?:[-_\s]+(?:first|only|local|us|uk|eu|apac|global|work))?|work\s*from\s*home|wfh|telecommute|远程(?:办公)?|遠端(?:辦公)?|居家(?:办公|辦公)?)$/i;
const HYBRID_EXACT_RE =
  /^(?:hybrid(?:\s+(?:work|model|role|schedule|only))?|partially\s+remote(?:\s*\/\s*hybrid)?|flex(?:ible)?\s+(?:office|work|hybrid)|混合(?:办公|辦公)?|弹性办公|彈性辦公)$/i;
const ONSITE_EXACT_RE =
  /^(?:(?:100%\s+|fully\s+)?(?:on[\s-]?site|in[\s-]?office|office[\s-]?based|in[\s-]?person|on[\s-]?location)(?:\s+only)?|field(?:\s+based)?|customer\s+location|client\s+site|现场(?:办公)?|現場(?:辦公)?|线下(?:办公)?|線下(?:辦公)?|坐班)$/i;

const EMP_INTERNSHIP_RE =
  /\b(?:intern(?:ship)?|co-?op|working\s+student|werkstudent(?:in)?|praktikum|stagiaire|alternance|apprentice(?:ship)?)\b|实习|實習/i;
const EMP_TEMPORARY_RE = /\b(?:temporary|temp|seasonal|relief)\b|临时|臨時|短期/i;
const EMP_CONTRACT_RE = /\b(?:contract(?:or|ed|ing)?|freelance|contingent|fixed[- ]?term|1099)\b|合同|合約|外包/i;
const EMP_PART_TIME_RE = /\b(?:part[- _]?time|prn|per\s+diem(?:\s+w2)?|casual|teilzeit)\b|兼职|兼職/i;
const EMP_FULL_TIME_RE =
  /\b(?:full[- _]?time(?:[- _:]*(?:exempt|non[- ]?exempt|experienced|new\s*grad|salaried|regular|permanent))?|permanent|regular(?:\s+employee)?|indefinite|fte|salaried|vollzeit)\b|全职|全職/i;

const WORK_MODEL_EN = {
  onsite: 'On-site',
  hybrid: 'Hybrid',
  remote: 'Remote',
};

const EMP_TYPE_EN = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  internship: 'Internship',
  new_grad: 'New Grad',
  contract: 'Contract',
  temporary: 'Temporary',
};

function sanitizeToken(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen || HTML_OR_MULTILINE_RE.test(trimmed)) return '';
  const bracketed = trimmed.match(BRACKET_SINGLE_RE);
  const unwrapped = bracketed ? bracketed[1].trim() : trimmed;
  return unwrapped.replace(/\s+/g, ' ').trim();
}

export function normalizeWorkModelCode(raw) {
  const value = sanitizeToken(raw, 110);
  if (!value || NEGATED_REMOTE_RE.test(value) || WORKPLACE_CONFLICT_RE.test(value)) return '';
  if (REMOTE_EXACT_RE.test(value)) return 'remote';
  if (HYBRID_EXACT_RE.test(value)) return 'hybrid';
  if (ONSITE_EXACT_RE.test(value)) return 'onsite';
  return '';
}

export function normalizeEmploymentCode(raw) {
  const value = sanitizeToken(raw, 64);
  if (!value) return '';
  if (REMOTE_EXACT_RE.test(value) || HYBRID_EXACT_RE.test(value) || ONSITE_EXACT_RE.test(value)) return '';
  if (EMP_INTERNSHIP_RE.test(value)) return 'internship';
  if (EMP_TEMPORARY_RE.test(value)) return 'temporary';
  const hasFull = EMP_FULL_TIME_RE.test(value);
  const hasPart = EMP_PART_TIME_RE.test(value);
  const hasContract = EMP_CONTRACT_RE.test(value);
  if (hasFull && hasPart) return '';
  if (hasContract) return 'contract';
  if (hasPart) return 'part_time';
  if (hasFull) return 'full_time';
  return '';
}

function resolveWorkModelForDetail(detail, card) {
  const fromWorkplace = normalizeWorkModelCode(detail && detail.workplace_type);
  if (fromWorkplace) return fromWorkplace;
  const fromCard = normalizeWorkModelCode(card && card.mode);
  if (fromCard) return fromCard;
  // Recover workplace mode accidentally placed inside employment_type.
  const fromMisplaced = normalizeWorkModelCode(detail && detail.employment_type);
  return fromMisplaced || '';
}

function resolveEmploymentSpec(detail, card) {
  const rawKind = String((detail && detail.employment_kind) || (card && card.kind) || '').trim();
  const schedule = normalizeEmploymentCode(detail && detail.employment_type);

  if (rawKind === '实习') {
    return { primary: 'internship', schedule };
  }
  if (rawKind === '校招') {
    return { primary: 'new_grad', schedule };
  }
  if (rawKind === '兼职') {
    return { primary: 'part_time', schedule };
  }
  if (rawKind === '合同') {
    return { primary: schedule === 'temporary' ? 'temporary' : 'contract', schedule };
  }
  if (rawKind === '社招') {
    if (schedule === 'part_time' || schedule === 'contract' || schedule === 'temporary') {
      return { primary: schedule, schedule };
    }
    return { primary: 'full_time', schedule: 'full_time' };
  }
  if (schedule) {
    return { primary: schedule, schedule };
  }
  return null;
}

export function formatWorkModelText(raw, t) {
  const code = normalizeWorkModelCode(raw);
  return code ? t('label.modeShort.' + code) : '';
}

export function formatWorkModelFact(detail, card, t, isEn) {
  const code = resolveWorkModelForDetail(detail, card);
  if (!code) return null;
  const en = typeof isEn === 'function' ? Boolean(isEn()) : Boolean(isEn);
  return {
    code,
    label: t('detail.fact.mode'),
    value: t('label.modeShort.' + code),
    note: en ? '' : (WORK_MODEL_EN[code] || ''),
  };
}

export function formatEmploymentText(detail, card, t) {
  const spec = resolveEmploymentSpec(detail, card);
  if (!spec) return '';
  return t('detail.emp.' + spec.primary);
}

export function formatEmploymentFact(detail, card, t, isEn) {
  const spec = resolveEmploymentSpec(detail, card);
  if (!spec) return null;
  const en = typeof isEn === 'function' ? Boolean(isEn()) : Boolean(isEn);
  let note = en ? '' : (EMP_TYPE_EN[spec.primary] || '');
  if (spec.primary === 'internship' && spec.schedule === 'full_time') {
    note = t('detail.empNote.internFull');
  } else if (spec.primary === 'internship' && spec.schedule === 'part_time') {
    note = t('detail.empNote.internPart');
  } else if (spec.primary === 'new_grad' && spec.schedule === 'full_time') {
    note = t('detail.empNote.newGradFull');
  }
  return {
    code: spec.primary,
    label: t('detail.fact.empType'),
    value: t('detail.emp.' + spec.primary),
    note,
  };
}
