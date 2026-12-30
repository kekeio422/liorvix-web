/* ==================================================== 共享状态、词表与持久化 */
import { t, fmtCountry, onLocaleChange } from './i18n-mod.js';

export const K_ATS = 'lrx_app_ats';
export const K_MOCK = 'lrx_app_mock';
export const K_MOCK_DISMISSED = 'lrx_app_mock_dismissed';
export const K_SAVED = 'lrx_app_saved';
export const K_OPT = 'lrx_app_opt';
export const K_SET = 'lrx_app_set';
export const K_MATCH_CARDS = 'lrx_app_matchcards';
export const K_REAL_ATS = 'lrx_app_atsreal';
export const K_OFF = 'lrx_app_off';
export const K_OFF_IDS = 'lrx_app_off_ids';
export const K_FILTER = 'lrx_app_filters';
export const K_ME = 'lrx_app_me';
export const K_RES = 'lrx_app_res';
export const K_RES_CUR = 'lrx_app_rescur';
export const K_MINI = 'lrx_side_mini';

export const PER = 20;
export const QPER = 10;
export const PPL = 10;
export const PAY_MAX = 400;
export const PAY_STEP = 5;
export const ME_VER = 2;

export function lsGet(k, d) {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : d;
  } catch (e) {
    return d;
  }
}

export function lsSet(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch (e) {}
}

/* 维度只有这一个来源：DIMS。它同时驱动状态键（st）、URL hash（hash）、接口参数（param）、
   抽屉分段（chip / title）、标签文案与「是否多选 / 是否走服务端」。
   值一律是服务端词表里的原值；中文只出现在 LABEL / COUNTRY_ZH / 词表返回的 name 里。 */
export const DIMS = [
  { st: 'continent', hash: 'continent', param: 'continents', voc: 'continent', get chip() { return t('dim.continent.chip'); }, get title() { return t('dim.continent.title'); }, en: 'REGION', multi: true, server: true },
  { st: 'country', hash: 'country', param: 'countries', voc: 'country', get chip() { return t('dim.country.chip'); }, get title() { return t('dim.country.title'); }, en: 'LOCATION', multi: true, server: true, dock: true,
    get hint() { return t('dim.country.hint'); } },
  { st: 'state', hash: 'state', param: 'states', voc: 'subdivision', get chip() { return t('dim.state.chip'); }, get title() { return t('dim.state.title'); }, en: 'SUBDIVISION', multi: true, server: true, hidden: true, dock: true,
    get hint() { return t('dim.state.hint'); } },
  { st: 'kind', hash: 'kind', param: 'kinds', voc: 'kind', get chip() { return t('dim.kind.chip'); }, get title() { return t('dim.kind.title'); }, en: 'JOB TYPE', multi: true, server: true, dock: true },
  { st: 'domain', hash: 'domain', param: 'domains', voc: 'specialtyDomain', get chip() { return t('dim.domain.chip'); }, get title() { return t('dim.domain.title'); }, en: 'SECTOR', multi: true, server: true, dock: true },
  { st: 'track', hash: 'track', param: 'tracks', voc: 'specialtyTrack', get chip() { return t('dim.track.chip'); }, get title() { return t('dim.track.title'); }, en: 'SPECIALTY', multi: true, server: true, dock: true },
  { st: 'func', hash: 'function', param: 'functions', voc: 'func', get chip() { return t('dim.func.chip'); }, get title() { return t('dim.func.title'); }, en: 'JOB FUNCTION', multi: true, server: true, hidden: true },
  { st: 'dir', hash: 'direction', param: 'directions', voc: 'dir', get chip() { return t('dim.dir.chip'); }, get title() { return t('dim.dir.title'); }, en: 'TRACK', multi: true, server: true, hidden: true,
    get hint() { return t('dim.dir.hint'); } },
  { st: 'sponsor', hash: 'sponsor', param: 'sponsorship', voc: 'sponsor', get chip() { return t('dim.sponsor.chip'); }, get title() { return t('dim.sponsor.title'); }, en: 'SPONSORSHIP', multi: false, server: true,
    get hint() { return t('dim.sponsor.hint'); } },
  { st: 'mode', hash: 'mode', param: 'modes', voc: 'mode', get chip() { return t('dim.mode.chip'); }, get title() { return t('dim.mode.title'); }, en: 'WORK MODEL', multi: true, server: true,
    get hint() { return t('dim.mode.hint'); } },
  { st: 'band', hash: 'band', param: 'bands', voc: 'band', get chip() { return t('dim.band.chip'); }, get title() { return t('dim.band.title'); }, en: 'EXPERIENCE', multi: true, server: true, dock: true,
    get hint() { return t('dim.band.hint'); } },
  { st: 'posted', hash: 'posted', param: 'posted', voc: 'posted', get chip() { return t('dim.posted.chip'); }, get title() { return t('dim.posted.title'); }, en: 'POSTED', multi: false, server: true, dock: true,
    get hint() { return t('dim.posted.hint'); } },
  { st: 'skills', hash: 'skill', param: 'skills', voc: '', get chip() { return t('dim.skills.chip'); }, get title() { return t('dim.skills.title'); }, en: 'SKILLS', multi: true, server: true,
    get hint() { return t('dim.skills.hint'); } },
];

export const DIM_BY_ST = {};
DIMS.forEach((d) => { DIM_BY_ST[d.st] = d; });

export const ALLOWED = {
  kind: ['实习', '校招', '社招', '兼职', '合同', 'unknown'],
  mode: ['remote', 'hybrid', 'onsite'],
  band: ['0-1', '2', '3-4', '5-7', '8+'],
  domain: ['tech', 'finance', 'other'],
  track: [
    'cs_swe', 'cs_backend', 'cs_frontend', 'cs_fullstack', 'cs_mobile', 'cs_qa_sdet',
    'cs_ai_ml', 'cs_data_science', 'cs_data_eng', 'cs_data_analyst',
    'cs_infra_cloud', 'cs_security', 'cs_embedded_chip', 'cs_pm_design',
    'fin_ibd_cm', 'fin_pe_vc', 'fin_quant', 'fin_st_trading', 'fin_am_research',
    'fin_corp_fpa', 'fin_risk_actuary', 'fin_corp_banking', 'fin_acct_audit_tax',
    'other_consulting', 'other_marketing', 'other_sales', 'other_operations', 'other_legal', 'other_hr',
  ],
  func: ['engineering', 'data', 'product_design', 'marketing', 'sales', 'operations', 'finance', 'healthcare', 'education', 'legal', 'hr', 'trades', 'admin'],
  sponsor: ['supported', 'explicit', 'exclude_no', 'yes', 'no', 'unknown'],
  posted: ['24h', '3d', '7d', '30d'],
};

const KIND_KEY_MAP = { '实习': 'intern', '校招': 'newgrad', '社招': 'exp', '兼职': 'parttime', '合同': 'contract', unknown: 'unknown' };

function dynMap(prefix, keyTransform) {
  return new Proxy({}, {
    get(_, prop) {
      if (typeof prop !== 'string') return undefined;
      const mapped = keyTransform ? keyTransform(prop) : prop;
      if (!mapped) return undefined;
      const fullKey = prefix + '.' + mapped;
      const val = t(fullKey, null, '');
      return val && val !== fullKey ? val : undefined;
    },
  });
}

export const LABEL = {
  kind: dynMap('label.kind', (p) => KIND_KEY_MAP[p] || ''),
  mode: dynMap('label.mode'),
  band: dynMap('label.band'),
  domain: dynMap('label.domain'),
  track: dynMap('label.track'),
  func: dynMap('label.func'),
  sponsor: dynMap('label.sponsor'),
  posted: dynMap('label.posted'),
  continent: dynMap('label.continent'),
  dir: dynMap('label.dir'),
};

export const COUNTRY_ZH = new Proxy({}, {
  get(_, prop) {
    if (typeof prop !== 'string') return undefined;
    const resolved = fmtCountry(prop, '');
    return resolved || undefined;
  },
});

export const SORTS = [
  { k: 'rec', get t() { return t('sort.rec'); } },
  { k: 'match', get t() { return t('sort.match'); } },
  { k: 'new', get t() { return t('sort.new'); } },
  { k: 'fresh', get t() { return t('sort.fresh'); } },
  { k: 'pay', get t() { return t('sort.pay'); } },
];

export function serverSortOf(sort) {
  if (sort === 'new' || sort === 'fresh') return 'posted';
  if (sort === 'pay') return 'salary';
  return '';
}

export const JD_RECOMMEND_LABELS = dynMap('rec.verdict');

export function dirFromRoles(roles) {
  const out = [];
  (roles || []).forEach((r) => {
    const t = String(r).toLowerCase();
    let d;
    if (/machine learning|\bml\b|\bai\b|research|nlp|vision/.test(t)) d = 'ML/AI';
    else if (/data|analytic|\bbi\b|warehouse/.test(t)) d = 'Data';
    else if (/product manager|\bpm\b|product/.test(t)) d = 'PM';
    else if (/quant/.test(t)) d = 'Quant';
    else if (/finance|account|audit|tax/.test(t)) d = 'Finance';
    else if (/\bibd\b|trading|s&t/.test(t)) d = 'IBD/S&T';
    else if (/consult/.test(t)) d = 'Consulting';
    else if (/risk/.test(t)) d = 'Risk';
    else if (/market|growth|brand|seo/.test(t)) d = 'MKT';
    else if (/legal|law|compliance/.test(t)) d = 'Legal';
    else d = 'SDE';
    if (out.indexOf(d) < 0) out.push(d);
  });
  return out;
}

// Cross-module callbacks registered during app startup to keep imports cycle-free.
export const hooks = {
  toast: () => {},
  go: () => {},
  guardView: () => true,
  renderJobs: () => {},
  syncJobCardState: () => {},
  syncJobsLoadingUI: () => {},
  scheduleSkeleton: () => {},
  clearSkeleton: () => {},
  isRecOpen: () => false,
  renderFilterDock: () => {},
  renderPoints: () => {},
  renderQueue: () => {},
  renderRes: () => {},
  paintMe: () => {},
  paintBadges: () => {},
  markPrefillTouched: () => {},
  syncRecVisibility: () => {},
  syncVisaUI: () => {},
  applyServerFilters: () => {},
  jobsHash: () => '#jobs',
  writeJobsHash: () => {},
  startOpt: () => false,
  openRunner: () => {},
  renderAtsWorkspace: () => {},
  renderAtsDiag: () => {},
  renderAtsRunner: () => {},
  atsHistoryItems: () => [],
  mockHistoryItems: () => [],
  ensureAtsHistory: () => {},
  refreshJobDialog: () => {},
  startCustomOpt: () => false,
  openHistoryOpt: () => {},
  renderMockEntry: () => {},
  openJob: () => {},
  upShowDone: () => {},
  syncMeCard: () => {},
  meData: () => ({}),
  onJobsChanged: () => {},
};

try {
  localStorage.removeItem('lrx_app_pts');
  localStorage.removeItem('lrx_app_plog');
} catch (e) {}

const initialResData = (() => {
  const raw = lsGet(K_RES, null);
  const data = (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.folders))
    ? { folders: [{ id: 'f0', name: t('ui.defaultFolder') }], items: [] }
    : raw;
  const cleaned = data.items.filter((it) => !!(it && it.realId));
  if (cleaned.length !== data.items.length) {
    data.items = cleaned;
    lsSet(K_RES, data);
  }
  return data;
})();

export const state = {
  jobs: Array.isArray(window.LRX_JOBS) ? window.LRX_JOBS.slice() : [],
  favoriteJobs: [],
  companyLogos: {},
  vocab: null,
  vocabLoading: false,
  fl: { skills: {} },
  que: { ats: lsGet(K_ATS, []), mock: lsGet(K_MOCK, []) },
  mockDismissed: new Set((lsGet(K_MOCK_DISMISSED, []) || []).filter((k) => typeof k === 'string' && k)),
  saved: new Set(lsGet(K_SAVED, [])),
  opt: new Set(lsGet(K_OPT, [])),
  realAts: lsGet(K_REAL_ATS, null) || {},
  offJobs: new Set((lsGet(K_OFF, []) || []).filter((k) => typeof k === 'string' && k)),
  offJobIds: new Set((lsGet(K_OFF_IDS, []) || []).map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0)),
  matchCards: lsGet(K_MATCH_CARDS, {}) || {},
  bridgeApplied: { favorites: false, credits: false, resumes: false, profile: false },
  pts: null,
  ptsSummary: null,
  ptsPrices: [],
  plog: [],
  pLogPage: 1,
  S: {
    q: '', tab: 'all', sort: 'rec', continent: [], country: [], state: [], kind: [], domain: [], track: [], func: [], dir: [], sponsor: '',
    mode: [], band: [], posted: '', skills: [], payMin: 0, payMax: 0, payEst: false, auto: false, loose: true,
    moreCountry: false, countryLoose: false, page: 1, shown: PER, foldOpen: {}, chipsAll: false,
  },
  searchSeq: 0,
  serverFilterPending: 0,
  lastSig: '',
  view: 'jobs',
  booted: false,
  askCtx: null,
  runCtx: { ats: null, mock: null },
  resData: initialResData,
  resCur: lsGet(K_RES_CUR, ''),
  meState: null,
  syncStamp: '',
};

export function rememberCompanyLogo(company, src, fb) {
  const key = String(company || '').trim().toLowerCase();
  const s = String(src || '').trim();
  const f = String(fb || '').trim();
  if (!key || (!s && !f)) return;
  const prev = state.companyLogos[key];
  state.companyLogos[key] = {
    src: s || (prev && prev.src) || '',
    fb: f || (prev && prev.fb) || '',
  };
}

export function lookupCompanyLogo(company) {
  const key = String(company || '').trim().toLowerCase();
  if (!key) return { src: '', fb: '' };
  if (state.companyLogos[key]) return state.companyLogos[key];
  const pools = [state.jobs, state.favoriteJobs];
  for (let pi = 0; pi < pools.length; pi++) {
    const pool = pools[pi];
    for (let i = 0; i < pool.length; i++) {
      const j = pool[i];
      if (j && String(j.c || '').trim().toLowerCase() === key && (j.logo || j.logoFallback)) {
        const hit = { src: String(j.logo || ''), fb: String(j.logoFallback || '') };
        state.companyLogos[key] = hit;
        return hit;
      }
    }
  }
  return { src: '', fb: '' };
}

export function setJobs(list) {
  const next = Array.isArray(list) ? list : [];
  state.jobs.length = 0;
  for (let i = 0; i < next.length; i++) {
    const j = next[i];
    state.jobs.push(j);
    if (j && j.c && (j.logo || j.logoFallback)) {
      rememberCompanyLogo(j.c, j.logo, j.logoFallback);
    }
  }
}

export function setFavoriteJobs(list) {
  const next = Array.isArray(list) ? list : [];
  state.favoriteJobs.length = 0;
  for (let i = 0; i < next.length; i++) {
    const j = next[i];
    if (!j) continue;
    state.favoriteJobs.push(j);
    if (j.c && (j.logo || j.logoFallback)) {
      rememberCompanyLogo(j.c, j.logo, j.logoFallback);
    }
  }
}

export function replaceSet(targetSet, iterable) {
  targetSet.clear();
  if (!iterable) return;
  iterable.forEach((v) => targetSet.add(v));
}

export function loadVocab() {
  if (state.vocab || state.vocabLoading || !window.LXR || !window.LXR.vocab) return;
  state.vocabLoading = true;
  window.LXR.vocab().then((v) => {
    state.vocab = v || null;
    state.vocabLoading = false;
    hooks.renderFilterDock();
  }).catch(() => {
    state.vocabLoading = false;
  });
}

export function vocabList(st) {
  if (!state.vocab) return [];
  const list = state.vocab[st];
  return Array.isArray(list) ? list : [];
}

export function countryLabel(code) {
  if (!code) return '';
  const list = vocabList('country');
  let fallback = '';
  for (let i = 0; i < list.length; i++) {
    if (list[i].v === code && list[i].name) { fallback = list[i].name; break; }
  }
  return fmtCountry(code, fallback || code);
}

export function subdivisionLabel(value) {
  if (!value) return '';
  const list = vocabList('subdivision');
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (row.v === value) return row.name || row.v;
  }
  const raw = String(value);
  const at = raw.indexOf(':');
  return at > 0 ? raw.slice(at + 1) : raw;
}

export function subdivisionsOf(country) {
  return vocabList('subdivision').filter((row) => !country || row.country === country);
}

export function dimText(d, v) {
  if (!v) return '';
  if (d.st === 'country') return countryLabel(v);
  if (d.st === 'state') return subdivisionLabel(v);
  if (d.st === 'continent') return (LABEL.continent && LABEL.continent[v]) || v;
  if (LABEL[d.st] && LABEL[d.st][v]) return LABEL[d.st][v];
  return v;
}

export function selectedOf(d) {
  return d.multi ? (Array.isArray(state.S[d.st]) ? state.S[d.st] : []) : (state.S[d.st] ? [state.S[d.st]] : []);
}

/* 技能是唯一「由已加载数据长出来」的维度（服务端没有技能筛选），数据可能晚到，
   所以做成可重复调用的 buildDims()。 */
export function buildDims() {
  const sc = {};
  state.fl.skills = {};
  state.jobs.forEach((j) => {
    (j.skills || []).forEach((s) => { if (s) sc[s] = (sc[s] || 0) + 1; });
  });
  Object.keys(sc).sort((a, b) => sc[b] - sc[a]).slice(0, 12).forEach((k) => {
    state.fl.skills[k] = k;
  });
}
buildDims();

export function applyBridgeFavorites() {
  if (!(window.LXR && window.LXR.favoritesReady)) return false;
  if (Array.isArray(window.LXR.favoriteJobs)) {
    setFavoriteJobs(window.LXR.favoriteJobs);
    let offChanged = false;
    state.favoriteJobs.forEach((j) => {
      if (!j || !j.isOffline) return;
      const k = jobKey(j);
      if (k && !state.offJobs.has(k)) {
        state.offJobs.add(k);
        offChanged = true;
      }
      const jid = Number(j.id || 0);
      if (Number.isFinite(jid) && jid > 0 && !state.offJobIds.has(jid)) {
        state.offJobIds.add(jid);
        offChanged = true;
      }
    });
    if (offChanged) {
      lsSet(K_OFF, Array.from(state.offJobs));
      lsSet(K_OFF_IDS, Array.from(state.offJobIds));
    }
  }
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    (window.LXR.savedKeys || new Set()).forEach((k) => state.saved.add(k));
  } else {
    replaceSet(state.saved, window.LXR.savedKeys || []);
  }
  lsSet(K_SAVED, Array.from(state.saved));
  return true;
}
if (applyBridgeFavorites()) state.bridgeApplied.favorites = true;

export function applyCredits(credits) {
  if (!credits) return;
  const KNOWN_METRICS = new Set([
    'resume_parse', 'resume_optimize', 'resume_score', 'resume_translate', 'ai_match',
    'interview_minute', 'interview_turn', 'asr_minutes', 'tts_minutes',
    'application_profile', 'application_prefill', 'career_plan_refine', 'networking_recommendation',
  ]);
  const KNOWN_CATS = new Set([
    'signup_welcome', 'campaign', 'beta_reward', 'referral', 'vip_bonus', 'compensation',
    'consume_refund', 'purchase', 'purchase_refund', 'manual_grant', 'system_rounding', 'admin_adjust',
  ]);
  const classifyEntry = (entry) => {
    const entryType = String(entry.entry_type || '').trim();
    const metric = String(entry.metric || '').trim();
    const reason = String(entry.reason || '').trim();
    const meta = (entry.metadata && typeof entry.metadata === 'object') ? entry.metadata : {};
    const source = typeof meta.source === 'string' ? meta.source.trim() : '';
    const metaCat = typeof meta.grant_category === 'string' ? meta.grant_category.trim() : '';

    if (entry.category && KNOWN_CATS.has(String(entry.category))) {
      const cat = String(entry.category);
      return { category: cat, labelKey: 'pts.cat.' + cat, label: t('pts.cat.' + cat) };
    }
    if (entry.category === 'consume' || entryType === 'consume' || entryType === 'reserve') {
      const lk = KNOWN_METRICS.has(metric) ? ('pts.metric.' + metric) : 'pts.metric.consume';
      return { category: 'consume', labelKey: lk, label: t(lk) };
    }
    if (entry.category && entry.category_label) {
      return { category: String(entry.category), labelKey: '', label: String(entry.category_label) };
    }
    if (entryType === 'signup_grant' || source === 'signup_welcome') {
      return { category: 'signup_welcome', labelKey: 'pts.cat.signup_welcome', label: t('pts.cat.signup_welcome') };
    }
    if (entryType === 'purchase') {
      return { category: 'purchase', labelKey: 'pts.cat.purchase', label: t('pts.cat.purchase') };
    }
    if (entryType === 'purchase_refund') {
      return { category: 'purchase_refund', labelKey: 'pts.cat.purchase_refund', label: t('pts.cat.purchase_refund') };
    }
    if (entryType === 'consume_refund' || entryType === 'refund') {
      return { category: 'consume_refund', labelKey: 'pts.cat.consume_refund', label: t('pts.cat.consume_refund') };
    }
    if (entryType === 'admin_adjust' || entryType === 'adjustment') {
      if (source === 'migration_0199_ceil' || /向上取整/.test(reason)) {
        return { category: 'system_rounding', labelKey: 'pts.cat.system_rounding', label: t('pts.cat.system_rounding') };
      }
      return { category: 'admin_adjust', labelKey: 'pts.cat.admin_adjust', label: t('pts.cat.admin_adjust') };
    }
    if (entryType === 'admin_grant' || entryType === 'grant') {
      if (metaCat && KNOWN_CATS.has(metaCat)) {
        return { category: metaCat, labelKey: 'pts.cat.' + metaCat, label: t('pts.cat.' + metaCat) };
      }
      if (/新用户注册|开通账户|注册礼遇|注册赠送/.test(reason)) return { category: 'signup_welcome', labelKey: 'pts.cat.signup_welcome', label: t('pts.cat.signup_welcome') };
      if (/内测|体验官|反馈奖励|灰度/.test(reason)) return { category: 'beta_reward', labelKey: 'pts.cat.beta_reward', label: t('pts.cat.beta_reward') };
      if (/邀请|推荐好友|拉新/.test(reason)) return { category: 'referral', labelKey: 'pts.cat.referral', label: t('pts.cat.referral') };
      if (/校园|合作|机构|大使|专属/.test(reason)) return { category: 'vip_bonus', labelKey: 'pts.cat.vip_bonus', label: t('pts.cat.vip_bonus') };
      if (/补偿|赔偿|故障|异常退回/.test(reason)) return { category: 'compensation', labelKey: 'pts.cat.compensation', label: t('pts.cat.compensation') };
      if (/活动|福利|节日|礼包|抽奖/.test(reason)) return { category: 'campaign', labelKey: 'pts.cat.campaign', label: t('pts.cat.campaign') };
      return { category: 'manual_grant', labelKey: 'pts.cat.manual_grant', label: t('pts.cat.manual_grant') };
    }
    const lk = KNOWN_METRICS.has(metric) ? ('pts.metric.' + metric) : 'pts.metric.change';
    return { category: 'admin_adjust', labelKey: lk, label: t(lk) };
  };
  const badgeKindOf = (category, metric) => {
    if (category === 'consume') {
      if (/interview|asr|tts/.test(metric)) return 'mock';
      if (/optimi|score|resume/.test(metric)) return 'ats';
      return 'other';
    }
    if (category === 'signup_welcome') return 'signup';
    if (category === 'campaign' || category === 'beta_reward' || category === 'referral' || category === 'vip_bonus') return 'promo';
    if (category === 'compensation' || category === 'consume_refund') return 'refund';
    if (category === 'purchase') return 'purchase';
    if (category === 'manual_grant') return 'grant';
    if (category === 'system_rounding' || category === 'admin_adjust' || category === 'purchase_refund') return 'adjust';
    return 'other';
  };
  state.pts = Number(credits.balance) || 0;
  state.ptsSummary = {
    frozenBalance: Number(credits.frozenBalance) || 0,
    totalSpendCount: Number(credits.totalSpendCount) || 0,
    totalSpentCredits: Number(credits.totalSpentCredits ?? credits.lifetimeSpent) || 0,
    lifetimeGranted: Number(credits.lifetimeGranted) || 0,
  };
  if (Array.isArray(credits.prices)) {
    state.ptsPrices = credits.prices.slice();
  }
  state.plog = (credits.ledger || []).map((entry) => {
    const delta = Number(entry.delta) || 0;
    const metric = String(entry.metric || '');
    const { category, labelKey, label } = classifyEntry(entry);
    const kind = badgeKindOf(category, metric);
    const defaultReasonKey = category === 'signup_welcome'
      ? 'pts.reason.signup_welcome'
      : category === 'purchase'
        ? 'pts.reason.purchase'
        : labelKey;
    return {
      ts: entry.created_at ? new Date(entry.created_at).getTime() : Date.now(),
      kind,
      category,
      cost: -delta,
      bal: Number(entry.balance_after) || 0,
      job: entry.reason || (defaultReasonKey ? t(defaultReasonKey) : label),
      rawReason: entry.reason ? String(entry.reason) : '',
      jobKey: entry.reason ? '' : defaultReasonKey,
      c: '',
      label,
      labelKey,
    };
  });
  if (document.getElementById('ptsBal')) hooks.renderPoints();
}
if (window.LXR && window.LXR.creditsReady && window.LXR.credits) {
  applyCredits(window.LXR.credits);
  state.bridgeApplied.credits = true;
}

export function resetList() {
  state.S.page = 1;
  state.S.shown = PER;
  state.S.foldOpen = {};
}

export function normalizeSelection() {
  DIMS.forEach((d) => {
    const allowed = ALLOWED[d.st];
    if (!d.multi) {
      if (state.S[d.st] == null) state.S[d.st] = '';
      if (allowed && state.S[d.st] && allowed.indexOf(state.S[d.st]) < 0) state.S[d.st] = '';
      return;
    }
    if (!Array.isArray(state.S[d.st])) state.S[d.st] = [];
    const seen = {};
    state.S[d.st] = state.S[d.st].filter((v) => {
      if (typeof v !== 'string' || !v || seen[v]) return false;
      seen[v] = true;
      return !allowed || allowed.indexOf(v) > -1;
    });
  });
  if (state.S.country.length) state.S.continent = [];
  state.S.state = [];
}

export function filterSig() {
  const S = state.S;
  const parts = [S.q, S.tab, S.sort, S.payMin, S.payMax, S.payEst ? 1 : 0, S.loose ? 1 : 0];
  DIMS.forEach((d) => { parts.push(d.multi ? S[d.st].join(',') : S[d.st]); });
  return parts.join('|');
}

export function saveFilters() {
  const S = state.S;
  const out = { q: S.q, tab: S.tab, sort: S.sort, payMin: S.payMin, payMax: S.payMax, payEst: Boolean(S.payEst), auto: S.auto, loose: S.loose };
  DIMS.forEach((d) => { out[d.st] = S[d.st]; });
  lsSet(K_FILTER, out);
}
export function loadFilters() {
  const f = lsGet(K_FILTER, null);
  if (!f) return;
  const S = state.S;
  ['q', 'tab', 'sort', 'payMin', 'payMax', 'payEst', 'auto', 'loose'].forEach((k) => {
    if (f[k] !== undefined && f[k] !== null) S[k] = f[k];
  });
  DIMS.forEach((d) => {
    if (d.hidden) { S[d.st] = d.multi ? [] : ''; return; }
    if (f[d.st] !== undefined && f[d.st] !== null) S[d.st] = f[d.st];
  });
  normalizeSelection();
  if (S.tab !== 'saved') S.tab = 'all';
  ['payMin', 'payMax'].forEach((k) => { S[k] = Math.max(0, Number(S[k]) || 0); });
  S.payEst = Boolean(S.payEst);
  const qi = document.getElementById('q');
  if (qi && S.q) qi.value = S.q;
}

const AUTO_RELAX = [
  () => { if (!state.S.skills.length) return false; state.S.skills = []; return true; },
  () => { if (!state.S.mode.length) return false; state.S.mode = []; return true; },
  () => { if (!state.S.kind.length) return false; state.S.kind = []; return true; },
  () => { if (!state.S.track.length) return false; state.S.track = []; return true; },
  () => { if (!state.S.domain.length) return false; state.S.domain = []; return true; },
  () => { if (!state.S.dir.length) return false; state.S.dir = []; return true; },
  () => { if (!state.S.func.length) return false; state.S.func = []; return true; },
  () => { if (!state.S.band.length) return false; state.S.band = []; return true; },
  () => { if (!state.S.posted) return false; state.S.posted = ''; return true; },
  () => {
    if (!state.S.country.length) return false;
    state.S.country = [];
    state.S.countryLoose = true;
    hooks.toast(t('state.relaxRegion'));
    return true;
  },
];

export function relaxAutoFilters() {
  for (let i = 0; i < AUTO_RELAX.length; i++) {
    if (AUTO_RELAX[i]()) return true;
  }
  return false;
}

export function hasServerFilterSelection() {
  if (state.S.q.trim()) return true;
  if (state.S.payMin > 0 || state.S.payMax > 0) return true;
  let hit = false;
  DIMS.forEach((d) => { if (d.server && selectedOf(d).length) hit = true; });
  return hit;
}

export function visibleTotal(fallback) {
  const lxr = window.LXR;
  const S = state.S;
  if (lxr && lxr.total && S.tab === 'all') return lxr.total;
  return fallback;
}

export function isGuestSession() {
  if (window.LXR && typeof window.LXR.isSignedIn === 'function') return !window.LXR.isSignedIn();
  if (window.LXR && window.LXR.authMe && typeof window.LXR.authMe.authenticated === 'boolean') {
    return window.LXR.authMe.authenticated !== true;
  }
  try {
    return !localStorage.getItem('liorvix.auth.session.v1');
  } catch (e) {
    return true;
  }
}

export function resetUserRuntimeState() {
  state.que = { ats: [], mock: [] };
  state.mockDismissed.clear();
  state.saved.clear();
  state.favoriteJobs.length = 0;
  state.opt.clear();
  state.realAts = {};
  state.offJobIds.clear();
  state.matchCards = {};
  state.bridgeApplied = { favorites: false, credits: false, resumes: false, profile: false };
  state.pts = null;
  state.ptsSummary = null;
  state.plog = [];
  state.pLogPage = 1;
  state.resData = { folders: [{ id: 'f0', name: t('ui.defaultFolder') }], items: [] };
  state.resCur = '';
  state.meState = { parsed: false, ver: ME_VER };
  state.syncStamp = '';
}

/* 访客只拿到最新一批岗位；用会话级种子做确定性打乱，刷新与翻页顺序保持稳定。 */
export function guestShuffle(list) {
  const arr = Array.isArray(list) ? list.slice() : [];
  let seed = '';
  try {
    seed = sessionStorage.getItem('lrx_guest_seed') || '';
    if (!seed) {
      seed = String(Date.now()) + Math.random().toString(36).slice(2);
      sessionStorage.setItem('lrx_guest_seed', seed);
    }
  } catch (e) {
    seed = 'guest';
  }
  const hash = (value) => {
    let h = 2166136261;
    const text = String(value) + '|' + seed;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  arr.sort((a, b) => hash(a.id || a.c + a.title) - hash(b.id || b.c + b.title));
  return arr;
}

export const EXP_BAND_ORDER = ['0-1', '2', '3-4', '5-7', '8+'];
const EXP_START = [0, 2, 3, 5, 8];
const EXP_END = [1, 2, 4, 7, null];

export function isContiguousBands(bands) {
  const arr = Array.isArray(bands) ? bands : state.S.band;
  const idxs = [];
  for (let i = 0; i < arr.length; i++) {
    const idx = EXP_BAND_ORDER.indexOf(arr[i]);
    if (idx > -1 && idxs.indexOf(idx) < 0) idxs.push(idx);
  }
  if (idxs.length <= 1) return true;
  idxs.sort((a, b) => a - b);
  return idxs[idxs.length - 1] - idxs[0] + 1 === idxs.length;
}

export function expRangeFromBands(bands) {
  const arr = Array.isArray(bands) ? bands : state.S.band;
  const idxs = [];
  for (let i = 0; i < arr.length; i++) {
    const idx = EXP_BAND_ORDER.indexOf(arr[i]);
    if (idx > -1 && idxs.indexOf(idx) < 0) idxs.push(idx);
  }
  if (!idxs.length || idxs.length >= EXP_BAND_ORDER.length) return { lo: 0, hi: EXP_BAND_ORDER.length };
  idxs.sort((a, b) => a - b);
  return { lo: idxs[0], hi: idxs[idxs.length - 1] + 1 };
}

export function bandsFromExpRange(lo, hi) {
  const max = EXP_BAND_ORDER.length;
  const a = Math.max(0, Math.min(max - 1, Math.round(Number(lo) || 0)));
  const b = Math.max(a + 1, Math.min(max, Math.round(Number(hi) || max)));
  if (a <= 0 && b >= max) return [];
  return EXP_BAND_ORDER.slice(a, b);
}

export function expRangeText(bands) {
  const arr = Array.isArray(bands) ? bands : state.S.band;
  const idxs = [];
  for (let i = 0; i < arr.length; i++) {
    const idx = EXP_BAND_ORDER.indexOf(arr[i]);
    if (idx > -1 && idxs.indexOf(idx) < 0) idxs.push(idx);
  }
  if (!idxs.length || idxs.length >= EXP_BAND_ORDER.length) return t('state.any');
  idxs.sort((a, b) => a - b);
  if (idxs[idxs.length - 1] - idxs[0] + 1 !== idxs.length) {
    return idxs.map((i) => LABEL.band[EXP_BAND_ORDER[i]] || EXP_BAND_ORDER[i]).join(' / ');
  }
  const lo = idxs[0];
  const hi = idxs[idxs.length - 1] + 1;
  if (hi >= EXP_BAND_ORDER.length) return t('state.expPlus', { n: EXP_START[lo] });
  const s = EXP_START[lo];
  const e = EXP_END[hi - 1];
  return s === e
    ? t(s === 1 ? 'state.expSingleOne' : 'state.expSingle', { n: s })
    : t('state.expRange', { s, e });
}

export function payRangeText() {
  const lo = state.S.payMin, hi = state.S.payMax;
  if (!lo && !hi) return t('state.any');
  const base = lo && hi
    ? '$' + lo + 'K – $' + hi + 'K'
    : (lo ? '≥ $' + lo + 'K' : '≤ $' + hi + 'K');
  return state.S.payEst ? base + ' · ' + t('filter.sec.payEstChip') : base;
}

export function jobKey(j) {
  return j.c + '|' + j.title;
}

function fallbackQueueJob(k) {
  const lists = [state.que && state.que.ats, state.que && state.que.mock];
  for (let li = 0; li < lists.length; li++) {
    const arr = lists[li];
    if (!Array.isArray(arr)) continue;
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      if (!it || it.k !== k) continue;
      if (it.meta && typeof it.meta === 'object' && it.meta.title) {
        if (!it.meta.logo && !it.meta.logoFallback && it.meta.c) {
          const hit = lookupCompanyLogo(it.meta.c);
          if (hit.src || hit.fb) {
            return Object.assign({}, it.meta, { logo: hit.src, logoFallback: hit.fb });
          }
        }
        return it.meta;
      }
      const rawK = String(k || '').trim();
      if (/^\d+$/.test(rawK)) {
        const nid = it.jobId ? String(it.jobId) : rawK;
        return {
          id: nid,
          c: t('state.jobNum', { id: nid }),
          i: '#',
          title: t('state.jobLoading', { id: nid }),
          city: '',
          level: '',
          ind: '',
          payText: '',
          logo: '',
          logoFallback: '',
          pendingHydrate: true,
        };
      }
      const sep = rawK.indexOf('|');
      const c = (sep > -1 ? rawK.slice(0, sep) : rawK).trim() || t('bridge.unknownCompany');
      const title = (sep > -1 ? rawK.slice(sep + 1) : '').trim() || c;
      const hit = lookupCompanyLogo(c);
      return {
        id: it.jobId ? String(it.jobId) : '',
        c,
        i: c.charAt(0).toUpperCase() || '?',
        title,
        city: '',
        level: '',
        ind: '',
        payText: '',
        logo: hit.src,
        logoFallback: hit.fb,
      };
    }
  }
  return null;
}

export function findJob(k) {
  const keyStr = String(k == null ? '' : k).trim();
  if (!keyStr) return null;
  for (let i = 0; i < state.jobs.length; i++) {
    if (jobKey(state.jobs[i]) === keyStr) return state.jobs[i];
  }
  for (let i = 0; i < state.favoriteJobs.length; i++) {
    if (jobKey(state.favoriteJobs[i]) === keyStr) return state.favoriteJobs[i];
  }
  if (state.matchCards[keyStr]) return state.matchCards[keyStr];
  if (/^\d+$/.test(keyStr)) {
    const byId = jobByKeyOrId(keyStr);
    if (byId) return byId;
    const cards = Object.values(state.matchCards || {});
    for (let i = 0; i < cards.length; i++) {
      if (cards[i] && String(cards[i].id) === keyStr) return cards[i];
    }
  }
  return fallbackQueueJob(keyStr);
}

export function jobIdOf(j) {
  if (j && j.id) return String(j.id);
  if (window.LXR && window.LXR.idByKey) return String(window.LXR.idByKey.get(jobKey(j)) || '');
  return '';
}

export function jobByKeyOrId(id) {
  for (let i = 0; i < state.jobs.length; i++) {
    if (String(state.jobs[i].id) === String(id)) return state.jobs[i];
  }
  for (let i = 0; i < state.favoriteJobs.length; i++) {
    if (String(state.favoriteJobs[i].id) === String(id)) return state.favoriteJobs[i];
  }
  return null;
}

export function confirmedResumeId() {
  const items = (window.LXR && window.LXR.resumeItems) || [];
  for (let i = 0; i < items.length; i++) {
    if (items[i] && items[i].realId && items[i].confirmed) return items[i].realId;
  }
  return null;
}

export function normalizeResCur() {
  let curHit = false;
  state.resData.items.forEach((it) => { if (it.id === state.resCur) curHit = true; });
  if (!curHit) {
    state.resCur = state.resData.items.length ? state.resData.items[0].id : '';
    lsSet(K_RES_CUR, state.resCur);
  }
}

export function applyBridgeResumes() {
  if (!(window.LXR && window.LXR.resumesReady)) return false;
  const folders = state.resData.folders.length ? state.resData.folders : [{ id: 'f0', name: t('ui.defaultFolder') }];
  const validFolderIds = new Set(folders.map((f) => f.id));
  const prevFolderById = new Map();
  (state.resData.items || []).forEach((it) => {
    if (it && it.id && it.folder && validFolderIds.has(it.folder)) {
      prevFolderById.set(it.id, it.folder);
    }
  });
  state.resData = {
    folders,
    items: (window.LXR.resumeItems || []).map((it) => {
      const savedFolder = prevFolderById.get(it.id);
      return savedFolder ? { ...it, folder: savedFolder } : { ...it };
    }),
  };
  lsSet(K_RES, state.resData);
  normalizeResCur();
  return true;
}

if (applyBridgeResumes()) {
  state.bridgeApplied.resumes = true;
} else {
  normalizeResCur();
}

export function saveRes() {
  lsSet(K_RES, state.resData);
}

export function resFolderName(id) {
  if (id === ':ats') return t('ui.atsResumeFolder');
  if (!id) return t('ui.originalResumeFolder');
  for (let i = 0; i < state.resData.folders.length; i++) {
    if (state.resData.folders[i].id === id) {
      const f = state.resData.folders[i];
      if (f.id === 'f0' && (f.name === '默认' || f.name === '預設' || f.name === 'Default')) {
        return t('ui.defaultFolder');
      }
      return f.name;
    }
  }
  return t('ui.originalResumeFolder');
}

export function realResumeId() {
  let hit = null;
  state.resData.items.forEach((it) => {
    if (!it.realId) return;
    if (!hit || it.isPrimary || it.ver === '主简历' || it.ver === '主履歷' || it.ver === 'Primary') hit = it;
  });
  return hit ? hit.realId : null;
}

onLocaleChange(() => {
  if (state.resData && Array.isArray(state.resData.folders)) {
    state.resData.folders.forEach((f) => {
      if (f && f.id === 'f0' && (f.name === '默认' || f.name === '預設' || f.name === 'Default')) {
        f.name = t('ui.defaultFolder');
      }
    });
  }
});

export function resById(id) {
  for (let i = 0; i < state.resData.items.length; i++) {
    if (state.resData.items[i].id === id) return state.resData.items[i];
  }
  return null;
}

export function folderById(id) {
  for (let i = 0; i < state.resData.folders.length; i++) {
    if (state.resData.folders[i].id === id) return state.resData.folders[i];
  }
  return null;
}
