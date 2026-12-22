/* ==================================================== 共享状态、词表与持久化 */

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
  { st: 'continent', hash: 'continent', param: 'continents', voc: 'continent', chip: '地区', title: '地区 · 洲', en: 'REGION', multi: true, server: true },
  { st: 'country', hash: 'country', param: 'countries', voc: 'country', chip: '地区', title: '地区 · 国家', en: 'LOCATION', multi: true, server: true, dock: true,
    hint: '先选国家，再选州/省' },
  { st: 'state', hash: 'state', param: 'states', voc: 'subdivision', chip: '地区', title: '地区 · 州/省', en: 'SUBDIVISION', multi: true, server: true, hidden: true, dock: true,
    hint: '按岗位地点文本匹配州/省；没有细分地点的岗位不会出现在这里' },
  { st: 'kind', hash: 'kind', param: 'kinds', voc: 'kind', chip: '工作类型', title: '工作类型', en: 'JOB TYPE', multi: true, server: true, dock: true },
  { st: 'func', hash: 'function', param: 'functions', voc: 'func', chip: '岗位类型', title: '岗位类型', en: 'JOB FUNCTION', multi: true, server: true, dock: true },
  { st: 'dir', hash: 'direction', param: 'directions', voc: 'dir', chip: '方向', title: '方向', en: 'TRACK', multi: true, server: true, hidden: true,
    hint: '方向由服务端按 JD 关键词归类，约一半岗位落入兜底值，分类尚在校准' },
  { st: 'sponsor', hash: 'sponsor', param: 'sponsorship', voc: 'sponsor', chip: 'Sponsor', title: 'Sponsor', en: 'SPONSORSHIP', multi: false, server: true,
    hint: '「支持 SPONSOR」为岗位明示支持；「模糊支持」含岗位明示及企业官方历史赞助记录（USCIS H-1B / UK 持牌雇主）' },
  { st: 'mode', hash: 'mode', param: 'modes', voc: 'mode', chip: '方式', title: '工作方式', en: 'WORK MODEL', multi: true, server: true,
    hint: '服务端把「未标注」当作没有该字段，不列为筛选项' },
  { st: 'band', hash: 'band', param: 'bands', voc: 'band', chip: '经验', title: '经验要求', en: 'EXPERIENCE', multi: true, server: true, dock: true,
    hint: '服务端把「未标注」当作没有该字段，不列为筛选项' },
  { st: 'posted', hash: 'posted', param: 'posted', voc: 'posted', chip: '时间', title: '更新时间', en: 'POSTED', multi: false, server: true, dock: true,
    hint: '单选：只看最近发布的岗位' },
  { st: 'skills', hash: 'skill', param: '', voc: '', chip: '技能', title: '技能', en: 'SKILLS', multi: true, server: false,
    hint: '服务端暂不支持按技能筛选：只在已加载的岗位里过滤' },
];

export const DIM_BY_ST = {};
DIMS.forEach((d) => { DIM_BY_ST[d.st] = d; });

export const ALLOWED = {
  kind: ['实习', '校招', '社招', '兼职', '合同', 'unknown'],
  mode: ['remote', 'hybrid', 'onsite'],
  band: ['0-1', '2', '3-4', '5-7', '8+'],
  func: ['engineering', 'data', 'product_design', 'marketing', 'sales', 'operations', 'finance', 'healthcare', 'education', 'legal', 'hr', 'trades', 'admin'],
  sponsor: ['supported', 'explicit', 'exclude_no', 'yes', 'no', 'unknown'],
  posted: ['24h', '3d', '7d', '30d'],
};

export const LABEL = {
  kind: { '实习': '实习', '校招': '校招', '社招': '社招', '兼职': '兼职', '合同': '合同', unknown: '未注明' },
  mode: { remote: '远程 (Remote)', hybrid: '混合办公 (Hybrid)', onsite: '线下办公 (On-site)', unknown: '未标注' },
  band: { '0-1': '0–1 年', '2': '2 年', '3-4': '3–4 年', '5-7': '5–7 年', '8+': '8 年以上', unknown: '未标注' },
  func: {
    engineering: '软件与工程研发',
    data: '数据科学与 AI',
    product_design: '产品管理与设计',
    finance: '金融与财务会计',
    marketing: '市场营销与品牌',
    sales: '商务拓展与销售',
    operations: '业务运营与供应链',
    legal: '法务与合规管理',
    hr: '人力资源与招聘',
    healthcare: '医疗与临床健康',
    education: '教育与学术教研',
    admin: '行政与客户支持',
    trades: '制造技师与运维',
  },
  sponsor: {
    explicit: '支持 SPONSOR',
    supported: '模糊支持',
    exclude_no: '隐藏不支持',
    yes: '支持 SPONSOR',
    no: '不支持',
    unknown: 'Sponsor 未知',
  },
  posted: { '24h': '过去 24 小时', '3d': '过去 3 天', '7d': '过去 7 天', '30d': '过去 30 天' },
  continent: { north_america: '北美', europe: '欧洲', asia: '亚洲', oceania: '大洋洲', south_america: '南美', africa: '非洲' },
  dir: {
    'SDE': '软件开发', 'ML/AI': '机器学习 / AI', 'Data': '数据', 'PM': '产品', 'Quant': '量化', 'Finance': '金融',
    'IBD/S&T': '投行 / 交易', 'Consulting': '咨询', 'Risk': '风控', 'MKT': '市场', 'Legal': '法务',
  },
};

export const COUNTRY_ZH = {
  US: '美国', CA: '加拿大', GB: '英国', AU: '澳大利亚', NZ: '新西兰', SG: '新加坡', JP: '日本', KR: '韩国',
  CN: '中国', HK: '中国香港', MO: '中国澳门', TW: '中国台湾', IN: '印度', DE: '德国', FR: '法国', NL: '荷兰', IE: '爱尔兰',
  CH: '瑞士', SE: '瑞典', NO: '挪威', DK: '丹麦', FI: '芬兰', ES: '西班牙', PT: '葡萄牙', IT: '意大利', PL: '波兰',
  CZ: '捷克', AT: '奥地利', BE: '比利时', LU: '卢森堡', AE: '阿联酋', SA: '沙特阿拉伯', QA: '卡塔尔', IL: '以色列',
  TR: '土耳其', BR: '巴西', MX: '墨西哥', AR: '阿根廷', CL: '智利', CO: '哥伦比亚', ZA: '南非', EG: '埃及', TH: '泰国',
  VN: '越南', MY: '马来西亚', ID: '印尼', PH: '菲律宾', UA: '乌克兰', RO: '罗马尼亚', GR: '希腊', HU: '匈牙利',
};

export const SORTS = [
  { k: 'rec', t: '综合推荐' },
  { k: 'match', t: '匹配度优先' },
  { k: 'new', t: '最新发布' },
  { k: 'fresh', t: '今日新增优先' },
  { k: 'pay', t: '薪资从高到低' },
];

/* 将前端排序键映射到 /api/jobs 的服务端 sort 参数；默认综合推荐保持空串不传。 */
export function serverSortOf(sort) {
  if (sort === 'new' || sort === 'fresh') return 'posted';
  if (sort === 'pay') return 'salary';
  return '';
}

export const JD_RECOMMEND_LABELS = {
  apply_now: '现在就能投',
  improve_then_apply: '先补一项再投',
  low_priority: '暂不建议投',
};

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
    ? { folders: [{ id: 'f0', name: '默认' }], items: [] }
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
    q: '', tab: 'all', sort: 'rec', continent: [], country: [], state: [], kind: [], func: [], dir: [], sponsor: '',
    mode: [], band: [], posted: '', skills: [], payMin: 0, payMax: 0, auto: false, loose: true,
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
  if (COUNTRY_ZH[code]) return COUNTRY_ZH[code];
  const list = vocabList('country');
  for (let i = 0; i < list.length; i++) {
    if (list[i].v === code && list[i].name) return list[i].name;
  }
  return code;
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
  const METRIC_LABEL = {
    resume_parse: '简历解析与画像',
    resume_optimize: 'ATS 简历优化',
    resume_score: 'ATS 简历评分',
    resume_translate: '简历中英翻译',
    ai_match: 'AI 选岗',
    interview_minute: 'AI 模拟面试',
    interview_turn: 'AI 模拟面试',
    asr_minutes: '语音识别',
    tts_minutes: '语音合成',
    application_profile: '求职档案生成',
    application_prefill: '网申智能预填',
    career_plan_refine: '求职规划',
    networking_recommendation: 'Networking 建议',
  };
  const CATEGORY_LABEL = {
    signup_welcome: '注册赠送',
    campaign: '活动赠送',
    beta_reward: '内测福利',
    referral: '邀请奖励',
    vip_bonus: '合作专属',
    compensation: '服务补偿',
    consume_refund: '异常退回',
    purchase: '充值购买',
    purchase_refund: '退款扣回',
    manual_grant: '官方发放',
    system_rounding: '精度补足',
    admin_adjust: '账务调整',
  };
  const classifyEntry = (entry) => {
    const entryType = String(entry.entry_type || '').trim();
    const metric = String(entry.metric || '').trim();
    const reason = String(entry.reason || '').trim();
    const meta = (entry.metadata && typeof entry.metadata === 'object') ? entry.metadata : {};
    const source = typeof meta.source === 'string' ? meta.source.trim() : '';
    const metaCat = typeof meta.grant_category === 'string' ? meta.grant_category.trim() : '';

    if (entry.category && entry.category_label) {
      return { category: String(entry.category), label: String(entry.category_label) };
    }
    if (entryType === 'consume' || entryType === 'reserve') {
      return { category: 'consume', label: METRIC_LABEL[metric] || '功能消耗' };
    }
    if (entryType === 'signup_grant' || source === 'signup_welcome') {
      return { category: 'signup_welcome', label: CATEGORY_LABEL.signup_welcome };
    }
    if (entryType === 'purchase') {
      return { category: 'purchase', label: CATEGORY_LABEL.purchase };
    }
    if (entryType === 'purchase_refund') {
      return { category: 'purchase_refund', label: CATEGORY_LABEL.purchase_refund };
    }
    if (entryType === 'consume_refund' || entryType === 'refund') {
      return { category: 'consume_refund', label: CATEGORY_LABEL.consume_refund };
    }
    if (entryType === 'admin_adjust' || entryType === 'adjustment') {
      if (source === 'migration_0199_ceil' || /向上取整/.test(reason)) {
        return { category: 'system_rounding', label: CATEGORY_LABEL.system_rounding };
      }
      return { category: 'admin_adjust', label: CATEGORY_LABEL.admin_adjust };
    }
    if (entryType === 'admin_grant' || entryType === 'grant') {
      if (metaCat && CATEGORY_LABEL[metaCat]) {
        return { category: metaCat, label: CATEGORY_LABEL[metaCat] };
      }
      if (/新用户注册|开通账户|注册礼遇|注册赠送/.test(reason)) return { category: 'signup_welcome', label: CATEGORY_LABEL.signup_welcome };
      if (/内测|体验官|反馈奖励|灰度/.test(reason)) return { category: 'beta_reward', label: CATEGORY_LABEL.beta_reward };
      if (/邀请|推荐好友|拉新/.test(reason)) return { category: 'referral', label: CATEGORY_LABEL.referral };
      if (/校园|合作|机构|大使|专属/.test(reason)) return { category: 'vip_bonus', label: CATEGORY_LABEL.vip_bonus };
      if (/补偿|赔偿|故障|异常退回/.test(reason)) return { category: 'compensation', label: CATEGORY_LABEL.compensation };
      if (/活动|福利|节日|礼包|抽奖/.test(reason)) return { category: 'campaign', label: CATEGORY_LABEL.campaign };
      return { category: 'manual_grant', label: CATEGORY_LABEL.manual_grant };
    }
    return { category: 'admin_adjust', label: METRIC_LABEL[metric] || '积分变动' };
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
    const { category, label } = classifyEntry(entry);
    const kind = badgeKindOf(category, metric);
    const defaultReason = category === 'signup_welcome'
      ? '新用户注册赠送积分'
      : category === 'purchase'
        ? '套餐充值购买积分'
        : label;
    return {
      ts: entry.created_at ? new Date(entry.created_at).getTime() : Date.now(),
      kind,
      category,
      cost: -delta,
      bal: Number(entry.balance_after) || 0,
      job: entry.reason || defaultReason,
      c: '',
      label,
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
}

export function filterSig() {
  const S = state.S;
  const parts = [S.q, S.tab, S.sort, S.payMin, S.payMax, S.loose ? 1 : 0];
  DIMS.forEach((d) => { parts.push(d.multi ? S[d.st].join(',') : S[d.st]); });
  return parts.join('|');
}

export function saveFilters() {
  const S = state.S;
  const out = { q: S.q, tab: S.tab, sort: S.sort, payMin: S.payMin, payMax: S.payMax, auto: S.auto, loose: S.loose };
  DIMS.forEach((d) => { out[d.st] = S[d.st]; });
  lsSet(K_FILTER, out);
}
export function loadFilters() {
  const f = lsGet(K_FILTER, null);
  if (!f) return;
  const S = state.S;
  ['q', 'tab', 'sort', 'payMin', 'payMax', 'auto', 'loose'].forEach((k) => {
    if (f[k] !== undefined && f[k] !== null) S[k] = f[k];
  });
  DIMS.forEach((d) => {
    if (d.hidden) { S[d.st] = d.multi ? [] : ''; return; }
    if (f[d.st] !== undefined && f[d.st] !== null) S[d.st] = f[d.st];
  });
  normalizeSelection();
  if (S.tab !== 'saved') S.tab = 'all';
  ['payMin', 'payMax'].forEach((k) => { S[k] = Math.max(0, Number(S[k]) || 0); });
  const qi = document.getElementById('q');
  if (qi && S.q) qi.value = S.q;
}

const AUTO_RELAX = [
  () => { if (!state.S.mode.length) return false; state.S.mode = []; return true; },
  () => { if (!state.S.kind.length) return false; state.S.kind = []; return true; },
  () => { if (!state.S.dir.length) return false; state.S.dir = []; return true; },
  () => { if (!state.S.func.length) return false; state.S.func = []; return true; },
  () => { if (!state.S.band.length) return false; state.S.band = []; return true; },
  () => { if (!state.S.posted) return false; state.S.posted = ''; return true; },
  () => {
    if (!state.S.country.length) return false;
    state.S.country = [];
    state.S.countryLoose = true;
    hooks.toast('这份简历的意向地区暂时没有对口岗位，已放宽地区');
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
  let hit = false;
  DIMS.forEach((d) => { if (d.server && selectedOf(d).length) hit = true; });
  return hit;
}

export function visibleTotal(fallback) {
  const lxr = window.LXR;
  const S = state.S;
  if (lxr && lxr.total && S.tab === 'all' && !S.skills.length && !S.payMin && !S.payMax) return lxr.total;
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
  state.resData = { folders: [{ id: 'f0', name: '默认' }], items: [] };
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
  if (!idxs.length || idxs.length >= EXP_BAND_ORDER.length) return '不限';
  idxs.sort((a, b) => a - b);
  if (idxs[idxs.length - 1] - idxs[0] + 1 !== idxs.length) {
    return idxs.map((i) => LABEL.band[EXP_BAND_ORDER[i]] || EXP_BAND_ORDER[i]).join(' / ');
  }
  const lo = idxs[0];
  const hi = idxs[idxs.length - 1] + 1;
  if (hi >= EXP_BAND_ORDER.length) return EXP_START[lo] + ' 年以上';
  const s = EXP_START[lo];
  const e = EXP_END[hi - 1];
  return s === e ? (s + ' 年') : (s + '–' + e + ' 年');
}

export function payRangeText() {
  const lo = state.S.payMin, hi = state.S.payMax;
  if (!lo && !hi) return '不限';
  if (lo && hi) return '$' + lo + 'K – $' + hi + 'K';
  if (lo) return '≥ $' + lo + 'K';
  return '≤ $' + hi + 'K';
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
          c: '岗位 #' + nid,
          i: '#',
          title: '正在加载岗位 #' + nid + '…',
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
      const c = (sep > -1 ? rawK.slice(0, sep) : rawK).trim() || '未知公司';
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
  const folders = state.resData.folders.length ? state.resData.folders : [{ id: 'f0', name: '默认' }];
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
  if (id === ':ats') return 'ATS 优化';
  if (!id) return '原始简历';
  for (let i = 0; i < state.resData.folders.length; i++) {
    if (state.resData.folders[i].id === id) return state.resData.folders[i].name;
  }
  return '原始简历';
}

export function realResumeId() {
  let hit = null;
  state.resData.items.forEach((it) => {
    if (!it.realId) return;
    if (!hit || it.ver === '主简历') hit = it;
  });
  return hit ? hit.realId : null;
}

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
