/*
 * 岗位列表 v2 的「宽样本」fixture（P1-01/02/04 验收用）。
 *
 * 与 fixtures.mjs 的区别：
 *   · 15 家公司、62 条岗位，足够验证「首屏 20 条唯一公司 ≥12 / 单公司 ≤2」；
 *   · 同一家公司有多条岗位（Vertex Robotics 6 条），用来验证 cap=2 折叠；
 *   · 末尾 4 条是「公司 + 标题 + 地点」完全相同的重复行，用来验证去重；
 *   · 覆盖缺薪资 / 缺截止 / Sponsor 未知三种「必须明说」的字段缺失。
 *
 * 只用 MOCK_DATASET=bulk 启动 mock 时才加载；默认仍是 fixtures.mjs 的 10 条，
 * 这样既有的冒烟/视觉基线用例不受影响：
 *   MOCK_DATASET=bulk PORT=5420 node tests/mock/server.mjs
 *
 * 数据全部虚构，时间戳固定，不依赖真实日期。
 */
import { credits, profile, regionCodeOf, resume } from './fixtures.mjs';

export { credits, profile, regionCodeOf, resume };

const SALARY = (min, max, currency, interval = 'year') => ({ min, max, currency, interval });

/* 15 家公司，覆盖 CA / US / UK / DE / SG / JP / AU / NL / Remote */
const COMPANIES = [
  { slug: 'vertex', name: 'Vertex Robotics', industry: 'Robotics', hq: 'Toronto, ON', label: 'Toronto, ON, Canada', region: 'Toronto, ON Canada', funding: 'Series C', jobs: 6 },
  { slug: 'northwind', name: 'Northwind Labs', industry: 'Developer Tools', hq: 'Vancouver, BC', label: 'Vancouver, BC, Canada', region: 'Vancouver, BC Canada', funding: 'Series B' },
  { slug: 'helio', name: 'Helio Systems', industry: 'Energy', hq: 'Berlin, Germany', label: 'Berlin, Germany', region: 'Berlin, Germany', funding: null },
  { slug: 'meridian', name: 'Meridian AI', industry: 'AI', hq: 'Singapore', label: 'Singapore', region: 'Singapore', funding: 'Series A' },
  { slug: 'atlas', name: 'Atlas Grid', industry: 'Cloud Infrastructure', hq: 'Remote', label: 'Remote (US)', region: 'Remote (US)', funding: 'Series C' },
  { slug: 'juniper', name: 'Juniper Health', industry: 'Healthcare', hq: 'Boston, MA', label: 'Boston, MA, United States', region: 'Boston, MA United States', funding: null },
  { slug: 'kite', name: 'Kite & Co', industry: 'Retail', hq: 'London, UK', label: 'London, United Kingdom', region: 'London, United Kingdom', funding: 'Series B' },
  { slug: 'pixelforge', name: 'Pixel Forge', industry: 'Creative Tools', hq: 'Sydney, NSW', label: 'Sydney, NSW, Australia', region: 'Sydney, NSW Australia', funding: 'Seed' },
  { slug: 'lumen', name: 'Lumen Works', industry: 'AI Research', hq: 'Tokyo, Japan', label: 'Tokyo, Japan', region: 'Tokyo, Japan', funding: 'Series A' },
  { slug: 'harbor', name: 'Harbor Studio', industry: 'Design', hq: 'Amsterdam, NL', label: 'Amsterdam, Netherlands', region: 'Amsterdam, Netherlands', funding: null },
  { slug: 'cobalt', name: 'Cobalt Freight', industry: 'Logistics', hq: 'Chicago, IL', label: 'Chicago, IL, United States', region: 'Chicago, IL United States', funding: 'Series D' },
  { slug: 'orchid', name: 'Orchid Bio', industry: 'Biotech', hq: 'Cambridge, UK', label: 'Cambridge, United Kingdom', region: 'Cambridge, United Kingdom', funding: 'Series A' },
  { slug: 'quartz', name: 'Quartz Financial', industry: 'Fintech', hq: 'New York, NY', label: 'New York, NY, United States', region: 'New York, NY United States', funding: 'Series B' },
  { slug: 'sable', name: 'Sable Analytics', industry: 'Data', hq: 'Munich, Germany', label: 'Munich, Germany', region: 'Munich, Germany', funding: null },
  { slug: 'tundra', name: 'Tundra Mobility', industry: 'Transport', hq: 'Montreal, QC', label: 'Montreal, QC, Canada', region: 'Montreal, QC Canada', funding: 'Series A' },
];

const ROLES = [
  'Software Engineer, New Grad',
  'Data Analyst',
  'Product Manager, New Grad',
  'Machine Learning Engineer',
  'Frontend Engineer',
  'Backend Engineer (Java)',
  'Platform Engineer',
  'Data Engineer',
  'Research Scientist',
  'QA Engineer',
];

const SKILLS = [
  ['TypeScript', 'React', 'Node.js'],
  ['Python', 'SQL', 'Airflow'],
  ['Product Discovery', 'SQL', 'Figma'],
  ['PyTorch', 'Python', 'NLP'],
  ['Java', 'Spring Boot', 'PostgreSQL'],
  ['AWS', 'Terraform', 'Kubernetes', 'Go'],
  ['dbt', 'Looker', 'SQL'],
  ['C++', 'ROS', 'Python'],
];

const LEVELS = ['entry', 'entry', 'mid', 'entry'];

const SPONSOR_CYCLE = ['explicit', 'likely', 'unknown', 'unknown'];

function isoDay(dayOffset) {
  const base = Date.parse('2026-12-07T09:00:00+00:00');
  return new Date(base - dayOffset * 86400000).toISOString();
}

function makeJob(id, company, title, seq, overrides = {}) {
  const salary = overrides.salary === undefined ? SALARY(90000 + seq * 5000, 110000 + seq * 5000, 'USD') : overrides.salary;
  const validThrough = overrides.validThrough === undefined ? `2027-0${(seq % 3) + 1}-15` : overrides.validThrough;
  const sponsor = overrides.sponsor || SPONSOR_CYCLE[seq % SPONSOR_CYCLE.length];
  const postedAt = overrides.postedAt || isoDay(seq % 6);
  const skills = overrides.skills || SKILLS[seq % SKILLS.length];
  const workModel = overrides.workModel || (seq % 3 === 0 ? 'hybrid' : seq % 3 === 1 ? 'onsite' : 'remote');

  return {
    id,
    title,
    company: company.name,
    region: company.region,
    direction: seq % 4 === 0 ? 'SDE' : seq % 4 === 1 ? 'Data' : seq % 4 === 2 ? 'PM' : 'ML/AI',
    audience: '留学生',
    job_type: '校招',
    employment_category: '校招',
    experience_min_years: 0,
    experience_max_years: seq % 2 === 0 ? 2 : 3,
    salary_range: salary ? `${salary.currency} ${Math.round(salary.min / 1000)}K – ${Math.round(salary.max / 1000)}K / yr` : null,
    employment_type: 'Full-time',
    workplace_type: workModel === 'remote' ? 'Remote' : workModel === 'hybrid' ? 'Hybrid' : 'Onsite',
    job_url: `https://jobs.example.com/${id}`,
    apply_url: `https://jobs.example.com/${id}/apply`,
    source_url: `https://jobs.example.com/${id}`,
    first_seen_at: postedAt,
    posted_at: postedAt,
    sponsorship: sponsor,
    valid_through: validThrough,
    created_at: postedAt,
    updated_at: postedAt,
    description: `${company.name} 的 ${title}（mock fixture，仅用于端到端测试）。`,
    is_active: true,
    is_closed: false,
    card_v2: {
      id: String(id),
      title,
      company: {
        id: company.slug,
        name: company.name,
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: null,
        industry: [company.industry],
        headquarters: company.hq,
        employeeRange: '51-200',
        fundingStage: company.funding,
      },
      location: { label: company.label, extra: 0, count: null, workModel },
      level: overrides.level || LEVELS[seq % LEVELS.length],
      employment: 'Full-time',
      salary,
      postedAt,
      validThrough,
      sponsorship: { kind: sponsor, basis: 'fixture' },
      skills: skills.map((name) => ({ name })),
      applyUrl: `https://jobs.example.com/${id}/apply`,
      detailHref: `/jobs/${id}`,
      isActive: true,
    },
  };
}

const jobs = [];
let nextId = 2001;

for (let ci = 0; ci < COMPANIES.length; ci += 1) {
  const company = COMPANIES[ci];
  const count = company.jobs || 4;
  for (let s = 0; s < count; s += 1) {
    const title = ROLES[(ci + s) % ROLES.length];
    jobs.push(makeJob(nextId, company, title, ci + s, {}));
    nextId += 1;
  }
}

/* 三条「必须明说」的边界岗位：缺薪资 + 缺截止 + Sponsor 未知 */
jobs[1] = makeJob(jobs[1].id, COMPANIES[0], jobs[1].title, 1, {
  salary: null,
  validThrough: null,
  sponsor: 'unknown',
});
/* 有薪资、没截止：只该缺一项 */
jobs[2] = makeJob(jobs[2].id, COMPANIES[0], jobs[2].title, 2, {
  validThrough: null,
  sponsor: 'likely',
});
/* 只有 Sponsor 明确 */
jobs[3] = makeJob(jobs[3].id, COMPANIES[0], jobs[3].title, 3, {
  sponsor: 'explicit',
});

/* 按公司轮转交错排列，避免单家公司独占前 40 条（无需依赖 100 条预取窗口）。
   同时保留 jobs[1] (#2002) 在前 20 条内以便验证缺失字段边界卡片。 */
const interleaved = [];
const byCompany = new Map();
for (const job of jobs) {
  if (!byCompany.has(job.company)) byCompany.set(job.company, []);
  byCompany.get(job.company).push(job);
}
let remaining = true;
while (remaining) {
  remaining = false;
  for (const list of byCompany.values()) {
    if (list.length > 0) {
      interleaved.push(list.shift());
      if (list.length > 0) remaining = true;
    }
  }
}
jobs.splice(0, jobs.length, ...interleaved);

/* 4 条完全重复（公司 + 标题 + 地点都相同，id 不同）：去重后不该出现在列表里 */
const DUPLICATE_IDS = [2901, 2902, 2903, 2904];
for (let d = 0; d < DUPLICATE_IDS.length; d += 1) {
  const src = jobs[d * 7];
  const clone = JSON.parse(JSON.stringify(src));
  clone.id = DUPLICATE_IDS[d];
  clone.card_v2.id = String(DUPLICATE_IDS[d]);
  clone.card_v2.detailHref = `/jobs/${DUPLICATE_IDS[d]}`;
  clone.job_url = `https://jobs.example.com/${DUPLICATE_IDS[d]}`;
  jobs.push(clone);
}

export { jobs };

export const favorites = [{ job_id: jobs[0].id, created_at: '2026-12-08T02:00:00+00:00' }];

export function findJob(id) {
  return jobs.find((item) => String(item.id) === String(id)) || null;
}

function detailFor(job) {
  const salary = job.card_v2.salary;
  const benchmark = salary
    ? {
        sampleSize: 96,
        currency: salary.currency,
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
      experience_text: `${job.experience_min_years}–${job.experience_max_years} 年`,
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
