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
    lifetimeGranted: 300,
    lifetimeSpent: 120,
    updatedAt: '2026-12-08T02:00:00+00:00',
    prices: [
      { metric: 'resume_parse', display_name: '简历解析与画像', unit_name: '份', creditCost: 20, maxUnitsPerRequest: 1, notes: '' },
      { metric: 'ai_match', display_name: 'AI 选岗', unit_name: '次', creditCost: 20, maxUnitsPerRequest: 1, notes: '' },
      { metric: 'resume_optimize', display_name: '简历优化', unit_name: '次', creditCost: 15, maxUnitsPerRequest: 1, notes: '' },
      { metric: 'interview_turn', display_name: 'AI 模拟面试回合', unit_name: '回合', creditCost: 5, maxUnitsPerRequest: 1, notes: '' },
    ],
    ledger: [
      {
        delta: 300,
        metric: 'grant',
        entry_type: 'grant',
        balance_after: 300,
        reason: '注册赠送',
        created_at: '2026-11-01T00:00:00+00:00',
      },
      {
        delta: -20,
        metric: 'ai_match',
        entry_type: 'spend',
        balance_after: 280,
        reason: 'AI 选岗 · Northwind Labs',
        created_at: '2026-12-02T00:00:00+00:00',
      },
      {
        delta: -40,
        metric: 'interview_turn',
        entry_type: 'spend',
        balance_after: 240,
        reason: 'AI 模拟面试 · 8 回合',
        created_at: '2026-12-05T00:00:00+00:00',
      },
      {
        delta: -60,
        metric: 'resume_optimize',
        entry_type: 'spend',
        balance_after: 180,
        reason: '简历优化 · Meridian AI',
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
    : null;
  return {
    job: {
      id: job.id,
      title: job.title,
      company: job.company,
      region: job.region,
      country_code: null,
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
      requirements_structured: null,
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
      company_profile: { profile_status: 'missing' },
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
  const ranked = jobs
    .filter((item) => item.id !== current.id)
    .map((item) => {
      const sameCompany = item.company === current.company;
      const sameDirection = item.direction === current.direction;
      const sameRegion = regionCodeOf(item) === currentRegion;
      const reason = sameCompany ? 'same_company' : sameDirection ? 'like_direction' : sameRegion ? 'like_region' : 'like_direction';
      const score = sameCompany ? 3 : sameDirection ? 2 : sameRegion ? 1 : 0;
      return { item, reason, score };
    })
    .sort((a, b) => b.score - a.score);

  return ranked.slice(0, Math.max(0, Math.min(Number(limit) || 3, ranked.length))).map(({ item, reason }) => ({
    ...item.card_v2,
    reason,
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
