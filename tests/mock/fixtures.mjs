/*
 * 零依赖 mock 后端的固定数据。
 *
 * 目的：让前端在没有 5200（旧站 API）时也能跑出「接近真实」的九视图，
 * 同时覆盖 P0 需要盯的边界：缺薪资、缺截止日期、同公司重复岗位。
 *
 * 数据全部为虚构公司/岗位，不含任何真实用户信息；时间戳固定，配合
 * tests/helpers/clock.ts 冻结的 Date，视觉基线不会随运行日漂移。
 */

const SALARY = (min, max, currency, interval = 'year') => ({ min, max, currency, interval });

function card(overrides) {
  return {
    company: {
      id: 'fixture',
      name: 'Fixture Co',
      logoUrl: null,
      logoFallbackUrl: null,
      oneLiner: null,
      industry: [],
      headquarters: null,
      employeeRange: null,
      fundingStage: null,
    },
    location: { label: '—', extra: 0, count: null, workModel: 'onsite' },
    level: 'entry',
    employment: 'Full-time',
    salary: null,
    postedAt: '2026-12-01T00:00:00+00:00',
    sponsorship: { kind: 'unknown', basis: null },
    skills: [],
    applyUrl: 'https://jobs.example.com/apply',
    detailHref: '/jobs/0',
    isActive: true,
    ...overrides,
  };
}

function job(overrides) {
  return {
    id: 0,
    title: '未命名岗位',
    company: 'Fixture Co',
    region: 'Remote',
    direction: 'SDE',
    audience: '留学生',
    job_type: '校招',
    employment_category: '校招',
    experience_min_years: 0,
    experience_max_years: 2,
    salary_range: null,
    employment_type: 'Full-time',
    workplace_type: 'Onsite',
    job_url: 'https://jobs.example.com/apply',
    apply_url: 'https://jobs.example.com/apply',
    source_url: 'https://jobs.example.com/apply',
    first_seen_at: '2026-12-01T00:00:00+00:00',
    sponsorship: 'unknown',
    valid_through: null,
    posted_at: '2026-12-01T00:00:00+00:00',
    created_at: '2026-12-01T00:00:00+00:00',
    updated_at: '2026-12-01T00:00:00+00:00',
    description: '',
    is_active: true,
    is_closed: false,
    card_v2: null,
    ...overrides,
  };
}

export const jobs = [
  job({
    id: 1001,
    title: 'Software Engineer, New Grad',
    company: 'Northwind Labs',
    region: 'Vancouver, BC Canada',
    direction: 'SDE',
    experience_min_years: 0,
    experience_max_years: 2,
    salary_range: 'CAD 95,000 – 115,000 / yr',
    workplace_type: 'Hybrid',
    first_seen_at: '2026-12-07T09:00:00+00:00',
    posted_at: '2026-12-07T09:00:00+00:00',
    valid_through: '2027-01-31',
    sponsorship: 'likely',
    description: 'Build the hiring platform that connects early-career candidates with teams.',
    card_v2: card({
      id: '1001',
      title: 'Software Engineer, New Grad',
      company: {
        id: 'northwind',
        name: 'Northwind Labs',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: 'Hiring tools for early-career teams',
        industry: ['Developer Tools'],
        headquarters: 'Vancouver, BC',
        employeeRange: '51-200',
        fundingStage: 'Series B',
      },
      location: { label: 'Vancouver, BC, Canada', extra: 0, count: null, workModel: 'hybrid' },
      level: 'entry',
      salary: SALARY(95000, 115000, 'CAD'),
      postedAt: '2026-12-07T09:00:00+00:00',
      sponsorship: { kind: 'likely', basis: 'fixture' },
      skills: [{ name: 'TypeScript' }, { name: 'React' }, { name: 'Node.js' }, { name: 'PostgreSQL' }],
      detailHref: '/jobs/1001',
    }),
  }),
  job({
    id: 1002,
    title: 'Data Analyst (New Grad)',
    company: 'Helio Systems',
    region: 'Berlin, Germany',
    direction: 'Data',
    experience_min_years: 0,
    experience_max_years: 1,
    // 缺薪资：列表应显示「面议」，不能编造数字。
    salary_range: null,
    workplace_type: 'Onsite',
    first_seen_at: '2026-12-06T10:00:00+00:00',
    posted_at: '2026-12-06T10:00:00+00:00',
    // 缺截止日期：详情应显示「未标注截止」。
    valid_through: null,
    sponsorship: 'unknown',
    description: 'Turn product telemetry into decisions for a small analytics team.',
    card_v2: card({
      id: '1002',
      title: 'Data Analyst (New Grad)',
      company: {
        id: 'helio',
        name: 'Helio Systems',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['Energy'],
        headquarters: 'Berlin, Germany',
        employeeRange: '201-500',
        fundingStage: null,
      },
      location: { label: 'Berlin, Germany', extra: 0, count: null, workModel: 'onsite' },
      level: 'entry',
      salary: null,
      postedAt: '2026-12-06T10:00:00+00:00',
      sponsorship: { kind: 'unknown', basis: null },
      skills: [{ name: 'Python' }, { name: 'SQL' }, { name: 'Airflow' }],
      detailHref: '/jobs/1002',
    }),
  }),
  job({
    id: 1003,
    title: 'Machine Learning Engineer, New Grad',
    company: 'Meridian AI',
    region: 'Singapore',
    direction: 'ML/AI',
    experience_min_years: 0,
    experience_max_years: 2,
    salary_range: 'SGD 6,000 – 8,000 / mo',
    workplace_type: 'Hybrid',
    first_seen_at: '2026-12-08T01:00:00+00:00',
    posted_at: '2026-12-08T01:00:00+00:00',
    valid_through: '2027-02-15',
    sponsorship: 'explicit',
    description: 'Train and evaluate retrieval models for a multilingual search product.',
    card_v2: card({
      id: '1003',
      title: 'Machine Learning Engineer, New Grad',
      company: {
        id: 'meridian',
        name: 'Meridian AI',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: 'Multilingual retrieval',
        industry: ['AI'],
        headquarters: 'Singapore',
        employeeRange: '11-50',
        fundingStage: 'Series A',
      },
      location: { label: 'Singapore', extra: 0, count: null, workModel: 'hybrid' },
      level: 'entry',
      salary: SALARY(6000, 8000, 'SGD', 'month'),
      postedAt: '2026-12-08T01:00:00+00:00',
      sponsorship: { kind: 'explicit', basis: 'fixture' },
      skills: [{ name: 'PyTorch' }, { name: 'Python' }, { name: 'NLP' }],
      detailHref: '/jobs/1003',
    }),
  }),
  job({
    id: 1004,
    title: 'Product Manager, New Grad',
    // 与 1001 同公司：列表/筛选不能把两条并成一条。
    company: 'Northwind Labs',
    region: 'Toronto, ON Canada',
    direction: 'PM',
    experience_min_years: 0,
    experience_max_years: 2,
    salary_range: 'CAD 85,000 – 100,000 / yr',
    workplace_type: 'Hybrid',
    first_seen_at: '2026-12-05T08:00:00+00:00',
    posted_at: '2026-12-05T08:00:00+00:00',
    valid_through: '2027-01-20',
    sponsorship: 'likely',
    description: 'Own a small surface area end to end with design and engineering.',
    card_v2: card({
      id: '1004',
      title: 'Product Manager, New Grad',
      company: {
        id: 'northwind',
        name: 'Northwind Labs',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: 'Hiring tools for early-career teams',
        industry: ['Developer Tools'],
        headquarters: 'Vancouver, BC',
        employeeRange: '51-200',
        fundingStage: 'Series B',
      },
      location: { label: 'Toronto, ON, Canada', extra: 0, count: null, workModel: 'hybrid' },
      level: 'entry',
      salary: SALARY(85000, 100000, 'CAD'),
      postedAt: '2026-12-05T08:00:00+00:00',
      sponsorship: { kind: 'likely', basis: 'fixture' },
      skills: [{ name: 'Product Discovery' }, { name: 'SQL' }, { name: 'Figma' }],
      detailHref: '/jobs/1004',
    }),
  }),
  job({
    id: 1005,
    title: 'Infrastructure Engineer',
    company: 'Atlas Grid',
    region: 'Remote (US)',
    direction: 'Infra',
    experience_min_years: 1,
    experience_max_years: 3,
    salary_range: 'USD 120,000 – 150,000 / yr',
    workplace_type: 'Remote',
    first_seen_at: '2026-12-04T12:00:00+00:00',
    posted_at: '2026-12-04T12:00:00+00:00',
    valid_through: '2027-03-01',
    sponsorship: 'explicit',
    description: 'Keep a multi-region data platform boring and observable.',
    card_v2: card({
      id: '1005',
      title: 'Infrastructure Engineer',
      company: {
        id: 'atlas',
        name: 'Atlas Grid',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['Cloud Infrastructure'],
        headquarters: 'Remote',
        employeeRange: '51-200',
        fundingStage: 'Series C',
      },
      location: { label: 'Remote (US)', extra: 0, count: null, workModel: 'remote' },
      level: 'mid',
      salary: SALARY(120000, 150000, 'USD'),
      postedAt: '2026-12-04T12:00:00+00:00',
      sponsorship: { kind: 'explicit', basis: 'fixture' },
      skills: [{ name: 'AWS' }, { name: 'Terraform' }, { name: 'Kubernetes' }, { name: 'Go' }, { name: 'Prometheus' }],
      detailHref: '/jobs/1005',
    }),
  }),
  job({
    id: 1006,
    title: 'Backend Engineer (Java)',
    company: 'Juniper Health',
    region: 'Boston, MA United States',
    direction: 'SDE',
    experience_min_years: 2,
    experience_max_years: 4,
    salary_range: 'USD 45 – 55 / hr',
    workplace_type: 'Onsite',
    first_seen_at: '2026-12-03T15:00:00+00:00',
    posted_at: '2026-12-03T15:00:00+00:00',
    valid_through: '2027-02-01',
    sponsorship: 'unknown',
    description: 'Build scheduling services for outpatient clinics.',
    card_v2: card({
      id: '1006',
      title: 'Backend Engineer (Java)',
      company: {
        id: 'juniper',
        name: 'Juniper Health',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['Healthcare'],
        headquarters: 'Boston, MA',
        employeeRange: '501-1000',
        fundingStage: null,
      },
      location: { label: 'Boston, MA, United States', extra: 0, count: null, workModel: 'onsite' },
      level: 'mid',
      salary: SALARY(45, 55, 'USD', 'hour'),
      postedAt: '2026-12-03T15:00:00+00:00',
      sponsorship: { kind: 'unknown', basis: null },
      skills: [{ name: 'Java' }, { name: 'Spring Boot' }, { name: 'PostgreSQL' }],
      detailHref: '/jobs/1006',
    }),
  }),
  job({
    id: 1007,
    title: 'Analytics Engineer',
    company: 'Kite & Co',
    region: 'London, United Kingdom',
    direction: 'Data',
    experience_min_years: 1,
    experience_max_years: 3,
    salary_range: 'GBP 45,000 – 55,000 / yr',
    workplace_type: 'Hybrid',
    first_seen_at: '2026-12-03T09:30:00+00:00',
    posted_at: '2026-12-03T09:30:00+00:00',
    // 临近截止（相对冻结时间 2026-12-08 只剩 4 天）。
    valid_through: '2026-12-12',
    sponsorship: 'likely',
    description: 'Model revenue data and keep dashboards trustworthy.',
    card_v2: card({
      id: '1007',
      title: 'Analytics Engineer',
      company: {
        id: 'kite',
        name: 'Kite & Co',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['Retail'],
        headquarters: 'London, UK',
        employeeRange: '201-500',
        fundingStage: 'Series B',
      },
      location: { label: 'London, United Kingdom', extra: 0, count: null, workModel: 'hybrid' },
      level: 'mid',
      salary: SALARY(45000, 55000, 'GBP'),
      postedAt: '2026-12-03T09:30:00+00:00',
      sponsorship: { kind: 'likely', basis: 'fixture' },
      skills: [{ name: 'dbt' }, { name: 'SQL' }, { name: 'Looker' }],
      detailHref: '/jobs/1007',
    }),
  }),
  job({
    id: 1008,
    title: 'Frontend Engineer (WebGL)',
    company: 'Pixel Forge',
    region: 'Sydney, NSW Australia',
    direction: 'SDE',
    experience_min_years: 1,
    experience_max_years: 3,
    salary_range: 'AUD 90,000 – 110,000 / yr',
    workplace_type: 'Onsite',
    first_seen_at: '2026-12-02T06:00:00+00:00',
    posted_at: '2026-12-02T06:00:00+00:00',
    valid_through: '2027-01-15',
    sponsorship: 'likely',
    description: 'Ship browser-based 3D tooling for creative teams.',
    card_v2: card({
      id: '1008',
      title: 'Frontend Engineer (WebGL)',
      company: {
        id: 'pixelforge',
        name: 'Pixel Forge',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['Creative Tools'],
        headquarters: 'Sydney, NSW',
        employeeRange: '11-50',
        fundingStage: 'Seed',
      },
      location: { label: 'Sydney, NSW, Australia', extra: 0, count: null, workModel: 'onsite' },
      level: 'mid',
      salary: SALARY(90000, 110000, 'AUD'),
      postedAt: '2026-12-02T06:00:00+00:00',
      sponsorship: { kind: 'likely', basis: 'fixture' },
      skills: [{ name: 'TypeScript' }, { name: 'Three.js' }, { name: 'WebGL' }],
      detailHref: '/jobs/1008',
    }),
  }),
  job({
    id: 1009,
    title: 'Research Engineer, NLP',
    company: 'Lumen Works',
    region: 'Tokyo, Japan',
    direction: 'ML/AI',
    experience_min_years: 0,
    experience_max_years: 3,
    salary_range: 'JPY 6,000,000 – 8,000,000 / yr',
    workplace_type: 'Hybrid',
    first_seen_at: '2026-12-01T03:00:00+00:00',
    posted_at: '2026-12-01T03:00:00+00:00',
    valid_through: '2027-02-28',
    sponsorship: 'unknown',
    description: 'Prototype evaluation harnesses for Japanese-language models.',
    card_v2: card({
      id: '1009',
      title: 'Research Engineer, NLP',
      company: {
        id: 'lumen',
        name: 'Lumen Works',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['AI Research'],
        headquarters: 'Tokyo, Japan',
        employeeRange: '51-200',
        fundingStage: 'Series A',
      },
      location: { label: 'Tokyo, Japan', extra: 0, count: null, workModel: 'hybrid' },
      level: 'entry',
      salary: SALARY(6000000, 8000000, 'JPY'),
      postedAt: '2026-12-01T03:00:00+00:00',
      sponsorship: { kind: 'unknown', basis: null },
      skills: [{ name: 'Python' }, { name: 'TensorFlow' }, { name: 'Japanese' }],
      detailHref: '/jobs/1009',
    }),
  }),
  job({
    id: 1010,
    title: 'Product Designer',
    company: 'Harbor Studio',
    region: 'Amsterdam, Netherlands',
    direction: 'PM',
    experience_min_years: 2,
    experience_max_years: 5,
    salary_range: 'EUR 52,000 – 64,000 / yr',
    workplace_type: 'Remote',
    first_seen_at: '2026-11-30T11:00:00+00:00',
    posted_at: '2026-11-30T11:00:00+00:00',
    valid_through: '2027-01-10',
    sponsorship: 'unknown',
    description: 'Design end-to-end flows for a small B2B product studio.',
    card_v2: card({
      id: '1010',
      title: 'Product Designer',
      company: {
        id: 'harbor',
        name: 'Harbor Studio',
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: ['Design'],
        headquarters: 'Amsterdam, NL',
        employeeRange: '11-50',
        fundingStage: null,
      },
      location: { label: 'Amsterdam, Netherlands', extra: 0, count: null, workModel: 'remote' },
      level: 'mid',
      salary: SALARY(52000, 64000, 'EUR'),
      postedAt: '2026-11-30T11:00:00+00:00',
      sponsorship: { kind: 'unknown', basis: null },
      skills: [{ name: 'Figma' }, { name: 'User Research' }, { name: 'Prototyping' }],
      detailHref: '/jobs/1010',
    }),
  }),
];

export const favorites = [{ job_id: 1003, created_at: '2026-12-08T02:00:00+00:00' }];

export const credits = {
  data: {
    balance: 180,
    frozenBalance: 0,
    lifetimeGranted: 300,
    lifetimeSpent: 120,
    lifetimeRefunded: 0,
    totalSpendCount: 3,
    totalSpentCredits: 120,
    updatedAt: '2026-12-08T02:00:00+00:00',
    prices: [
      { metric: 'interview_minute', display_name: 'AI 模拟面试', unit_name: '分钟', creditCost: 10, maxUnitsPerRequest: 120, notes: '按有效活跃面试时长计费（含语音识别与合成），整场结束汇总扣 1 笔；未提交有效回答不扣费' },
      { metric: 'resume_optimize', display_name: 'ATS 简历优化', unit_name: '次', creditCost: 15, maxUnitsPerRequest: 1, notes: '针对目标岗位生成定制优化版简历与逐条改动对比' },
      { metric: 'resume_parse', display_name: '简历解析与画像', unit_name: '份', creditCost: 20, maxUnitsPerRequest: 1, notes: '上传一份简历并生成结构化画像与分层评估' },
    ],
    ledger: [
      {
        id: 1,
        ledger_version: 2,
        delta: 200,
        metric: null,
        entry_type: 'signup_grant',
        category: 'signup_welcome',
        category_label: '注册赠送',
        balance_after: 200,
        reason: '新用户注册赠送 200 积分',
        created_at: '2026-11-01T00:00:00+00:00',
      },
      {
        id: 5,
        ledger_version: 2,
        delta: 100,
        metric: null,
        entry_type: 'admin_grant',
        category: 'beta_reward',
        category_label: '内测福利',
        balance_after: 300,
        reason: '内测体验官专属积分',
        metadata: { source: 'admin_console', grant_category: 'beta_reward' },
        created_at: '2026-11-15T00:00:00+00:00',
      },
      {
        id: 2,
        ledger_version: 2,
        delta: -20,
        metric: 'resume_parse',
        entry_type: 'consume',
        category: 'consume',
        category_label: '简历解析与画像',
        balance_after: 280,
        reason: '简历解析与画像 · resume.pdf',
        created_at: '2026-12-02T00:00:00+00:00',
      },
      {
        id: 3,
        ledger_version: 2,
        delta: -40,
        metric: 'interview_minute',
        entry_type: 'consume',
        category: 'consume',
        category_label: 'AI 模拟面试',
        balance_after: 240,
        reason: 'AI 模拟面试 · Northwind Labs（4 分钟）',
        created_at: '2026-12-05T00:00:00+00:00',
      },
      {
        id: 4,
        ledger_version: 2,
        delta: -60,
        metric: 'resume_optimize',
        entry_type: 'consume',
        category: 'consume',
        category_label: 'ATS 简历优化',
        balance_after: 180,
        reason: 'ATS 简历优化 · Meridian AI',
        created_at: '2026-12-07T00:00:00+00:00',
      },
    ],
  },
};

export const resume = {
  id: 9001,
  file_key: 'fixture/resume-demo.pdf',
  file_name: '示例简历.pdf',
  processing_status: 'ready',
  segmentation_confirmed: false,
  is_primary: true,
  created_at: '2026-11-20T08:00:00+00:00',
  updated_at: '2026-12-01T08:00:00+00:00',
  user_info: {
    name: '示例候选人',
    email: 'demo@example.com',
    school: '示例大学',
    major: '计算机科学',
    degree: '硕士',
    region: '加拿大',
    skills: ['TypeScript, React, Node.js', 'Python, SQL, PyTorch'],
  },
  segmentation: {
    regions: ['CA', 'US'],
    careerStage: 'new_grad',
    roles: ['Software Engineer', 'ML Engineer'],
  },
  profile: {
    intention: {
      visaStatus: 'ca_pgwp',
      roles: ['Software Engineer'],
      locations: ['ca', 'us'],
    },
    education: [{ school: '示例大学', degree: '硕士', major: '计算机科学', endYear: 2027 }],
  },
};

export const profile = {
  data: {
    id: '00000000-0000-0000-0000-000000000001',
    email: 'demo@example.com',
    displayName: '示例候选人',
    avatarUrl: null,
    preferredRegion: 'ca',
    updatedAt: '2026-12-01T00:00:00+00:00',
  },
  error: null,
};

/* ==================================================== ATS 诊断契约 fixture（A5-4）
   与 docs/ats-diagnose-contract.md §1 同构：6 维恒序、14 个硬技能（8 命中 + 6 缺失）、
   5 条格式检查、3 条量化 issue。分数只由「引擎」给，前端不重算。 */

const ATS_DIMENSIONS = [
  { key: 'ats', label: '格式解析', labelEn: 'ATS Formatting', score: 96, weight: 0.2, applied: true, note: '文字可完整提取，单栏结构，无表格' },
  { key: 'keywords', label: '关键词匹配', labelEn: 'Keyword Match', score: 52, weight: 0.3, applied: true, note: '14 个硬技能命中 8 个' },
  { key: 'experience', label: '经历相关度', labelEn: 'Experience Relevance', score: 71, weight: 0.2, applied: true, note: '3 段经历与目标岗位方向一致' },
  { key: 'evidence', label: '成果量化', labelEn: 'Impact Quantification', score: 58, weight: 0.2, applied: true, note: '9 条要点中 4 条带数字结果' },
  { key: 'region', label: '地区适配', labelEn: 'Region Fit', score: 82, weight: 0.1, applied: true, note: '符合目标地区校招简历惯例' },
  { key: 'profile_fit', label: '画像契合', labelEn: 'Profile Fit', score: 0, weight: 0, applied: false, note: '缺少岗位职级信息，本维度未参与评分' },
];

function atsKeyword(name, category, importance, matched, matchKind, matchedText, sections) {
  return { name, category, importance, matched, matchKind, matchedText, sections };
}

const ATS_HARD_MATCHED = [
  atsKeyword('Python', 'tool', 'must_have', true, 'exact', 'Python', ['skills', 'experience']),
  atsKeyword('PyTorch', 'framework', 'must_have', true, 'exact', 'PyTorch', ['skills', 'projects']),
  atsKeyword('NLP', 'technical', 'must_have', true, 'alias', 'Natural Language Processing', ['experience']),
  atsKeyword('Git', 'tool', 'must_have', true, 'exact', 'Git', ['skills']),
  atsKeyword('Docker', 'tool', 'must_have', true, 'exact', 'Docker', ['skills']),
  atsKeyword('SQL', 'technical', 'must_have', true, 'exact', 'SQL', ['experience']),
  atsKeyword('Linux', 'tool', 'must_have', true, 'exact', 'Linux', ['skills']),
  atsKeyword('REST API', 'technical', 'must_have', true, 'alias', 'RESTful API', ['experience']),
];

const ATS_HARD_MISSING = [
  atsKeyword('LLM', 'technical', 'must_have', false, 'none', null, []),
  atsKeyword('Transformer', 'technical', 'must_have', false, 'none', null, []),
  atsKeyword('Quantization', 'technical', 'must_have', false, 'none', null, []),
  atsKeyword('FlashAttention', 'technical', 'must_have', false, 'none', null, []),
  atsKeyword('DeepSpeed', 'framework', 'must_have', false, 'none', null, []),
  atsKeyword('RLHF', 'technical', 'must_have', false, 'none', null, []),
];

export const atsDiagnose = {
  engine: { name: 'Liorvix ATS', version: '1.0' },
  target: {
    jobId: 1003,
    position: 'Machine Learning Engineer, New Grad',
    company: 'Meridian AI',
    region: 'sg',
    jdChars: 3210,
    jdKeywordCount: 24,
  },
  resume: {
    id: 9001,
    name: '示例简历',
    fileName: 'ATS_Sample_Resume.pdf',
    fileType: 'pdf',
    sizeBytes: 2048,
    pages: 1,
    language: 'en',
  },
  score: {
    overall: 68,
    grade: 'risk',
    label: '待优化',
    verdict: '被 ATS 初筛淘汰风险较高，主要原因是核心技能缺口。',
    primaryReason: 'keywords',
    dimensions: ATS_DIMENSIONS,
  },
  keywords: {
    coverage: 0.57,
    hard: {
      total: 14,
      matchedCount: 8,
      missingCount: 6,
      matched: ATS_HARD_MATCHED,
      missing: ATS_HARD_MISSING,
    },
    soft: {
      total: 4,
      matchedCount: 3,
      missingCount: 1,
      matched: [
        atsKeyword('Communication', 'soft', 'should_have', true, 'exact', 'Communication', ['experience']),
        atsKeyword('Ownership', 'soft', 'should_have', true, 'exact', 'ownership', ['experience']),
        atsKeyword('Collaboration', 'soft', 'should_have', true, 'alias', 'cross-functional', ['experience']),
      ],
      missing: [atsKeyword('Mentoring', 'soft', 'nice_to_have', false, 'none', null, [])],
    },
  },
  format: {
    score: 96,
    checks: [
      { key: 'text_extractable', label: '文字可提取率', status: 'pass', detail: '100%' },
      { key: 'layout_columns', label: '多栏 / 表格', status: 'pass', detail: '单栏，无表格' },
      { key: 'heading_hierarchy', label: '段落层级', status: 'pass', detail: 'H1 / H2 规整' },
      { key: 'contact_block', label: '联系方式', status: 'pass', detail: '邮箱与电话在正文区' },
      { key: 'file_pages', label: '篇幅', status: 'warn', detail: '1 页，校招建议 ≤ 1 页' },
    ],
    file: { name: 'ATS_Sample_Resume.pdf', type: 'pdf', sizeBytes: 2048, pages: 1 },
  },
  impact: {
    score: 58,
    bulletCount: 9,
    quantifiedCount: 4,
    strongOpenerCount: 5,
    issues: [
      {
        id: 'impact-1',
        section: 'experience',
        entry: 'Meridian AI — Research Intern',
        text: 'Responsible for training NLP models on research datasets.',
        kind: 'no_metric',
        note: '这条要点没有量化结果，ATS 与 HR 都无法判断影响大小',
      },
      {
        id: 'impact-2',
        section: 'experience',
        entry: 'Meridian AI — Research Intern',
        text: 'Worked on retrieval evaluation pipeline with the team.',
        kind: 'weak_opener',
        note: '以 Worked on 开头，动词太弱，看不出你具体做了什么',
      },
      {
        id: 'impact-3',
        section: 'projects',
        entry: 'Multilingual Retrieval (Course Project)',
        text: 'Improved model performance and made the service much better.',
        kind: 'vague',
        note: '「much better」没有指标口径，无法与 JD 里的评测要求对齐',
      },
    ],
  },
  jdKeywords: [
    { name: 'LLM', category: 'technical', importance: 'must_have' },
    { name: 'PyTorch', category: 'framework', importance: 'must_have' },
    { name: 'Quantization', category: 'technical', importance: 'must_have' },
    { name: 'FlashAttention', category: 'technical', importance: 'must_have' },
    { name: 'DeepSpeed', category: 'framework', importance: 'must_have' },
    { name: 'RLHF', category: 'technical', importance: 'must_have' },
  ],
  suggestions: [
    '优先补齐 JD 硬技能缺口：LLM、Quantization、FlashAttention',
    '把「负责训练」改成可验证的量化结果，并保留原始指标出处',
  ],
  warnings: [],
};

const ATS_ORIGINAL_DATA = {
  name: '示例候选人',
  contact: { email: 'demo@example.com', phone: '', location: 'Singapore', linkedin: '' },
  summary: 'CS master student focused on NLP research and retrieval systems.',
  skills: ['Python', 'PyTorch', 'Git', 'Docker', 'SQL', 'Linux'],
  experience: [
    {
      title: 'Research Intern',
      company: 'Meridian AI',
      location: 'Singapore',
      period: '2026-06 - 2026-09',
      highlights: [
        'Responsible for training NLP models on research datasets.',
        'Worked on retrieval evaluation pipeline with the team.',
      ],
    },
  ],
  education: [{ degree: 'M.S.', school: '示例大学', major: 'Computer Science', period: '2025 - 2027', gpa: '3.8' }],
  projects: [
    {
      name: 'Multilingual Retrieval',
      role: 'Lead',
      period: '2026-02 - 2026-05',
      description: 'Built a retrieval baseline with PyTorch and FAISS.',
      highlights: ['Improved model performance and made the service much better.'],
    },
  ],
  certifications: [],
};

const ATS_RESUME_DATA = {
  ...ATS_ORIGINAL_DATA,
  summary: 'CS master student focused on LLM training, quantization and retrieval evaluation.',
  skills: ['Python', 'PyTorch', 'LLM', 'Quantization', 'FlashAttention', 'DeepSpeed', 'Git', 'Docker', 'SQL', 'Linux'],
  experience: [
    {
      title: 'Research Intern',
      company: 'Meridian AI',
      location: 'Singapore',
      period: '2026-06 - 2026-09',
      highlights: [
        'Trained a 7B LLM with LoRA and DeepSpeed on the university cluster, cutting VRAM footprint by 34%.',
        'Rebuilt the retrieval evaluation pipeline in PyTorch, cutting end-to-end eval time from 42min to 16min.',
      ],
    },
  ],
  projects: [
    {
      name: 'Multilingual Retrieval',
      role: 'Lead',
      period: '2026-02 - 2026-05',
      description: 'Built a retrieval baseline with PyTorch and FAISS, then added FlashAttention kernels.',
      highlights: ['Raised Recall@10 from 0.62 to 0.74 across 5 languages with a 2-stage reranker.'],
    },
  ],
};

/* 第 2 条改动故意不带 evidence，且被 verification 标记（new_number）：前端默认不勾选。 */
export const atsOptimize = {
  optimization_id: 1201,
  original_data: ATS_ORIGINAL_DATA,
  resume_data: {
    ...ATS_RESUME_DATA,
    experience: [
      {
        ...ATS_RESUME_DATA.experience[0],
        highlights: [
          ATS_RESUME_DATA.experience[0].highlights[0],
          ATS_RESUME_DATA.experience[0].highlights[1],
          'Improved team delivery efficiency by 42% by automating the evaluation loop.',
        ],
      },
    ],
  },
  change_items: [
    {
      id: 'change-1',
      section: 'experience',
      title: '把培训职责改写成可验证的工程结果',
      before: 'Responsible for training NLP models on research datasets.',
      after: 'Trained a 7B LLM with LoRA and DeepSpeed on the university cluster, cutting VRAM footprint by 34%.',
      rationale: '对齐 JD 的 LLM / DeepSpeed 要求，并用原简历已有的 34% 显存数据',
      evidence: 'reduced VRAM footprint by 34%',
      jd_keywords: ['LLM', 'DeepSpeed'],
      status: 'pending',
    },
    {
      id: 'change-2',
      section: 'experience',
      title: '补充交付效率提升',
      before: 'Worked on retrieval evaluation pipeline with the team.',
      after: 'Improved team delivery efficiency by 42% by automating the evaluation loop.',
      rationale: '用交付效率量化这条协作经历',
      evidence: '',
      jd_keywords: ['NLP'],
      status: 'pending',
    },
    {
      id: 'change-3',
      section: 'skills',
      title: '补进 JD 要求的推理优化技能',
      before: '',
      after: 'FlashAttention, Quantization',
      rationale: 'JD 把推理优化列为 must_have，原简历只有 PyTorch 基础',
      evidence: 'PyTorch',
      jd_keywords: ['FlashAttention', 'Quantization'],
      status: 'pending',
    },
  ],
  diagnosis: {
    before: {
      score: { overall: 68, grade: 'risk', label: '待优化', dimensions: ATS_DIMENSIONS },
      keywords: { coverage: 0.57, hard: { total: 14, matchedCount: 8, missingCount: 6 } },
      format: { score: 96 },
      impact: { score: 58, bulletCount: 9, quantifiedCount: 4 },
    },
    after: {
      score: { overall: 84, grade: 'pass', label: '可用', dimensions: ATS_DIMENSIONS.map((d) => ({ ...d })) },
      keywords: { coverage: 0.79, hard: { total: 14, matchedCount: 11, missingCount: 3 } },
      format: { score: 96 },
      impact: { score: 76, bulletCount: 10, quantifiedCount: 7 },
    },
  },
  verification: {
    flaggedCount: 1,
    flagged: [
      {
        changeId: 'change-2',
        kind: 'new_number',
        detail: '「42%」在原简历里找不到出处，默认不勾选',
      },
    ],
    engineVersion: '1.0',
  },
};

export const atsExportFileName = 'Meridian-AI-Machine-Learning-Engineer';

export const atsComparison = {
  original: {
    match_score: 68,
    score_breakdown: { ats: 96, keywords: 52, experience: 71, evidence: 58, region: 82, profile_fit: 0 },
  },
  optimized: {
    match_score: 84,
    score_breakdown: { ats: 96, keywords: 79, experience: 76, evidence: 74, region: 82, profile_fit: 0 },
  },
  summary: '关键词覆盖从 8/14 提升到 11/14，量化要点从 4 条增加到 7 条。',
  key_changes: ['补齐 LLM / FlashAttention / Quantization 三个 JD 硬技能', '把培训职责改写成带指标的交付结果'],
};

/* 历史回看用：已保存的优化记录（GET /api/ai/optimize）。
   除最新一条外再多 20 条，用来覆盖默认分页 20 条与「加载更多」的 hasMore 分支。 */
const ATS_HISTORY_LATEST = {
  id: 1201,
  resume_id: 9001,
  job_id: 1003,
  target_company: 'Meridian AI',
  target_position: 'Machine Learning Engineer, New Grad',
  target_region: 'sg',
  original_data: ATS_ORIGINAL_DATA,
  optimized_content: ATS_RESUME_DATA,
  reviewed_content: ATS_RESUME_DATA,
  change_items: atsOptimize.change_items.map((item) => ({ ...item, status: 'accepted' })),
  original_score: 68,
  optimized_score: 84,
  score_comparison: atsComparison,
  created_at: '2026-12-11T02:00:00Z',
  updated_at: '2026-12-11T04:00:00Z',
};

export const atsHistory = [
  ATS_HISTORY_LATEST,
  ...Array.from({ length: 20 }, (_, i) => ({
    ...ATS_HISTORY_LATEST,
    id: 1300 + i,
    target_company: '历史公司 ' + (i + 1),
    target_position: '历史岗位 ' + (i + 1),
    original_score: 60 + (i % 10),
    optimized_score: 74 + (i % 10),
    created_at: '2026-12-10T02:' + String(i).padStart(2, '0') + ':00Z',
    updated_at: '2026-12-10T04:' + String(i).padStart(2, '0') + ':00Z',
  })),
];

const BENCHMARK_CURRENCY = {
  CAD: 'CAD',
  USD: 'USD',
  SGD: 'SGD',
  GBP: 'GBP',
  AUD: 'AUD',
  JPY: 'JPY',
  EUR: 'EUR',
};

function detailFor(job) {
  const salary = job.card_v2.salary;
  const benchmark = salary
    ? {
        sampleSize: 128,
        currency: BENCHMARK_CURRENCY[salary.currency] || salary.currency,
        p25: Math.round(salary.min * 0.9),
        p50: Math.round((salary.min + (salary.max ?? salary.min)) / 2),
        p75: Math.round((salary.max ?? salary.min) * 1.05),
        scope: 'any-country',
        band: 'any',
      }
    : (job.id === 1002
      ? {
          sampleSize: 185,
          currency: 'EUR',
          p25: 54000,
          p50: 61000,
          p75: 68000,
          scope: 'country',
          band: 'entry',
          countryCode: 'DE',
        }
      : null);
  const structured = job.id === 1002
    ? {
        engine: 'native-v2',
        quality: { gate: 'v2', dropped: [], reason: '' },
        item_count: 6,
        section_count: 3,
        sections: {
          responsibilities: [
            'Build automated energy telemetry pipelines in Python and SQL',
            'Partner with grid operations teams to track KPI anomalies',
          ],
          requirements: [
            'Bachelor degree in Data Science, Statistics, or Computer Science',
            'Hands-on SQL and Python experience with Airflow workflows',
          ],
          benefits: [
            'Equity grant, relocation support, and annual learning budget',
            '30 days paid annual leave and flexible hybrid schedule',
          ],
        },
        facets: {
          education_level: 'bachelor',
          education_field: 'Data Science or Computer Science',
          skills: ['Python', 'SQL', 'Airflow'],
          perks: ['equity', 'relocation', 'learning_stipend', 'pto'],
          languages: [
            { code: 'en', level: 'english_only' },
            { code: 'de', level: 'preferred' },
          ],
        },
      }
    : null;
  return {
    job: {
      id: job.id,
      title: job.title,
      company: job.company,
      region: job.region,
      country_code: job.id === 1002 ? 'DE' : null,
      direction: job.direction,
      audience: job.audience,
      job_type: job.job_type,
      employment_category: job.employment_category,
      employment_type: job.employment_type,
      workplace_type: job.workplace_type,
      experience_min_years: job.experience_min_years,
      experience_max_years: job.experience_max_years,
      experience_text:
        job.experience_min_years != null && job.experience_max_years != null
          ? `${job.experience_min_years}–${job.experience_max_years} 年`
          : null,
      description: job.description,
      overview: `${job.company} 正在招聘 ${job.title}。岗位信息来自 mock fixture，仅用于端到端测试。`,
      responsibilities: '与团队一起交付产品功能\n参与代码评审与设计讨论\n维护文档与自动化测试',
      requirements: '计算机相关专业\n熟悉至少一门主流编程语言\n能阅读英文技术文档',
      nice_to_have: '有实习经历或开源贡献',
      requirements_structured: structured,
      salary_range: job.salary_range,
      salary_source: salary ? 'fixture' : null,
      sponsorship: job.sponsorship,
      valid_through: job.valid_through,
      deadline_time_zone: null,
      deadline_source: null,
      location_source: 'fixture',
      field_evidence: { fields: {}, version: 1, source_type: 'fixture' },
      display_status: 'open',
      source_system: 'fixture',
      job_url: job.job_url,
      apply_url: job.apply_url,
      source_url: job.source_url,
      is_active: true,
      is_closed: false,
      posted_at: job.posted_at,
      first_seen_at: job.first_seen_at,
      created_at: job.created_at,
      updated_at: job.updated_at,
      company_info: null,
      field_quality: null,
      logo_url: null,
      logo_fallback_url: null,
      salary_benchmark: benchmark,
      sponsorship_signal: job.id === 1001
        ? {
            kind: 'likely',
            basis: 'company_history',
            program: 'us_h1b',
            filings3yr: 184,
            initialApprovals3yr: 62,
            approvalRate: 0.984,
            fiscalYears: ['2024', '2025', '2026'],
            sourceName: 'USCIS H-1B Employer Data Hub',
            sourceUrl: 'https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub',
          }
        : undefined,
      company_profile: job.id === 1001
        ? {
            name: 'Northwind Labs',
            industry: 'Developer Tools, Enterprise Software',
            size_band: '501-1,000',
            hq_country: 'Canada',
            active_jobs: 428,
            listed_status: 'public',
            exchange: 'NASDAQ',
            ticker: 'NWLD',
            website: 'https://northwind.example.com',
            description: 'Northwind Labs builds high-reliability hiring and engineering intelligence systems used by global teams. Founded in Vancouver with hubs across North America and Europe.',
            enrichment_source: 'wikipedia',
            profile_source_url: 'https://en.wikipedia.org/wiki/Northwind_Labs',
            enriched_at: '2026-12-10T00:00:00Z',
          }
        : { profile_status: 'missing' },
      intelligence: job.id === 1001
        ? {
            posting: {
              freshness: 'fresh_req',
              ageDays: 1,
              ageBasis: 'posted_at',
              isDirectEmployer: true,
              verifiedLink: true,
              lastCheckedAt: '2026-12-08T02:30:00+00:00',
            },
            ats: { vendor: 'greenhouse', label: 'Greenhouse', friction: 'fast' },
            roleSignals: {
              cohort: { year: 2027, season: 'summer', label: 'Summer 2027' },
              certifications: ['AWS Certified'],
              explicitLevel: { code: 'L3', band: 'entry', noteKey: 'tech_level' },
            },
            compensation: {
              published: {
                min: 95000,
                max: 115000,
                mid: 105000,
                currency: 'CAD',
                interval: 'year',
                annualMin: 95000,
                annualMax: 115000,
                annualMid: 105000,
              },
              benchmark,
              comparison: { deltaPctVsP50: 12, bandPosition: 'p50_p75' },
              visaSalaryCheck: null,
            },
            companyMomentum: {
              activeJobs: 428,
              new14d: 64,
              new30d: 118,
              internNewgradJobs: 42,
              countriesCount: 6,
              pace: 'surging',
            },
            hiringIntel: {
              companyTier: 'S',
              dnaKey: 'stripe',
              regionCode: 'CA',
            },
          }
        : (job.id === 1002
          ? {
              posting: {
                freshness: 'active',
                ageDays: 2,
                ageBasis: 'posted_at',
                isDirectEmployer: true,
                verifiedLink: true,
                lastCheckedAt: '2026-12-08T02:30:00+00:00',
              },
              ats: { vendor: 'lever', label: 'Lever', friction: 'fast' },
              roleSignals: { cohort: null, certifications: [], explicitLevel: null },
              compensation: {
                published: null,
                benchmark,
                comparison: null,
                visaSalaryCheck: null,
              },
              companyMomentum: null,
              hiringIntel: { companyTier: 'A', dnaKey: null, regionCode: 'DE' },
            }
          : null),
    },
    linkCheck: {
      status: 200,
      checkedAt: '2026-12-08T02:30:00+00:00',
      stale: false,
      availability: 'valid',
      health: 'healthy',
      failures: 0,
    },
  };
}

export function findJob(id) {
  return jobs.find((item) => String(item.id) === String(id)) || null;
}

export function jobDetail(id) {
  const job = findJob(id);
  return job ? detailFor(job) : null;
}

export function similarJobs(id, limit = 3) {
  const current = findJob(id);
  if (!current) return [];
  const currentRegion = regionCodeOf(current);
  const currentSkills = new Set(
    (current.card_v2?.skills || []).map((s) => String(s?.name || '').trim().toLowerCase()).filter(Boolean),
  );
  const ranked = jobs
    .filter((item) => item.id !== current.id)
    .map((item) => {
      const sameCompany = item.company === current.company;
      const sameDirection = item.direction === current.direction;
      const sameRegion = regionCodeOf(item) === currentRegion;
      const sharedSkills = (item.card_v2?.skills || [])
        .map((s) => String(s?.name || '').trim())
        .filter((name) => name && currentSkills.has(name.toLowerCase()))
        .slice(0, 3);
      const reason = sharedSkills.length >= 1
        ? 'skill_match'
        : sameCompany
          ? 'same_company'
          : sameDirection
            ? 'level_match'
            : sameRegion
              ? 'like_region'
              : 'like_direction';
      const score = sharedSkills.length * 4 + (sameDirection ? 3 : 0) + (sameRegion ? 2 : 0) + (sameCompany ? 1 : 0);
      return { item, reason, score, sharedSkills, levelMatch: sameDirection };
    })
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, Math.max(0, Math.min(Number(limit) || 3, ranked.length))).map(({ item, reason, sharedSkills, levelMatch }) => ({
    ...item.card_v2,
    reason,
    shared_skills: sharedSkills,
    level_match: levelMatch,
  }));
}

export function regionCodeOf(job) {
  const label = String(job.region || '');
  if (/\b(canada|toronto|vancouver)\b/i.test(label)) return 'CA';
  if (/\b(united states|boston|new york|seattle|san francisco|austin)\b/i.test(label)) return 'US';
  if (/\b(united kingdom|london|england)\b/i.test(label)) return 'UK';
  if (/\bremote\b/i.test(label)) return 'Remote';
  if (/\b(singapore)\b/i.test(label)) return 'SG';
  if (/\b(germany|berlin)\b/i.test(label)) return 'DE';
  if (/\b(japan|tokyo)\b/i.test(label)) return 'JP';
  if (/\b(australia|sydney)\b/i.test(label)) return 'AU';
  if (/\b(netherlands|amsterdam)\b/i.test(label)) return 'NL';
  return 'Other';
}
