import type { ChildProcess } from 'node:child_process';
import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

let apiPort: number;
let webPort: number;
let apiProc: ChildProcess;
let webProc: ChildProcess;

const VISA_JOBS = [
  {
    id: 9101,
    title: 'Software Engineer, Cloud',
    company: 'Amazon',
    region: 'Seattle, WA, United States',
    country_code: 'US',
    direction: 'SDE',
    employment_kind: '社招',
    workplace_type: 'On-site',
    salary_range: '$150,000 - $210,000',
    posted_at: '2026-12-10T06:00:00Z',
    sponsorship: 'unknown',
    card_v2: {
      id: '9101',
      title: 'Software Engineer, Cloud',
      company: { id: 'amazon', name: 'Amazon', listedStatus: 'public', ticker: 'AMZN', exchange: 'NASDAQ' },
      location: { label: 'Seattle, WA, United States', extra: 0, count: null, workModel: 'onsite' },
      level: 'mid',
      employment: 'full_time',
      salary: { min: 150000, max: 210000, currency: 'USD', interval: 'year' },
      postedAt: '2026-12-10T06:00:00Z',
      sponsorship: {
        kind: 'likely',
        basis: 'company_history',
        program: 'us_h1b',
        filings3yr: 27168,
        initialApprovals3yr: 6119,
        approvalRate: 0.982,
        fiscalYears: ['2022', '2023'],
        sourceName: 'USCIS H-1B Employer Data Hub',
        sourceUrl: 'https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub',
        countryScope: 'US',
      },
      skills: [{ name: 'Java', must: true }],
      applyUrl: 'https://example.com/jobs/9101',
      detailHref: '/jobs/9101',
      isActive: true,
    },
  },
  {
    id: 9102,
    title: 'Backend Engineer',
    company: 'Monzo Bank',
    region: 'London, United Kingdom',
    country_code: 'GB',
    direction: 'SDE',
    employment_kind: '社招',
    workplace_type: 'Hybrid',
    salary_range: '£85,000 - £105,000',
    posted_at: '2026-12-10T05:00:00Z',
    sponsorship: 'unknown',
    card_v2: {
      id: '9102',
      title: 'Backend Engineer',
      company: { id: 'monzo', name: 'Monzo Bank', listedStatus: 'private' },
      location: { label: 'London, United Kingdom', extra: 0, count: null, workModel: 'hybrid' },
      level: 'mid',
      employment: 'full_time',
      salary: { min: 85000, max: 105000, currency: 'GBP', interval: 'year' },
      postedAt: '2026-12-10T05:00:00Z',
      sponsorship: {
        kind: 'likely',
        basis: 'company_history',
        program: 'uk_skilled_worker',
        licenseRating: 'A rating',
        sourceName: 'UK Home Office Register of Licensed Sponsors',
        sourceUrl: 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers',
        countryScope: 'GB',
      },
      skills: [{ name: 'Go', must: true }],
      applyUrl: 'https://example.com/jobs/9102',
      detailHref: '/jobs/9102',
      isActive: true,
    },
  },
  {
    id: 9103,
    title: 'Propulsion Flight Engineer',
    company: 'Blue Rocket',
    region: 'Kent, WA, United States',
    country_code: 'US',
    direction: 'SDE',
    employment_kind: '社招',
    workplace_type: 'On-site',
    salary_range: '$140,000 - $175,000',
    posted_at: '2026-12-10T04:00:00Z',
    sponsorship: 'no',
    card_v2: {
      id: '9103',
      title: 'Propulsion Flight Engineer',
      company: { id: 'bluerocket', name: 'Blue Rocket', listedStatus: 'private' },
      location: { label: 'Kent, WA, United States', extra: 0, count: null, workModel: 'onsite' },
      level: 'mid',
      employment: 'full_time',
      salary: { min: 140000, max: 175000, currency: 'USD', interval: 'year' },
      postedAt: '2026-12-10T04:00:00Z',
      sponsorship: {
        kind: 'no',
        basis: 'jd',
        reason: 'export_control_itar',
        quote: 'Applicants must be U.S. Persons as defined under ITAR.',
      },
      skills: [{ name: 'C++', must: true }],
      applyUrl: 'https://example.com/jobs/9103',
      detailHref: '/jobs/9103',
      isActive: true,
    },
  },
  {
    id: 9104,
    title: '产品经理（国内校招）',
    company: 'China Tech',
    region: 'Shanghai, China',
    country_code: 'CN',
    direction: 'PM',
    employment_kind: '校招',
    workplace_type: 'On-site',
    salary_range: null,
    posted_at: '2026-12-10T03:00:00Z',
    sponsorship: 'unknown',
    card_v2: {
      id: '9104',
      title: '产品经理（国内校招）',
      company: { id: 'chinatech', name: 'China Tech', listedStatus: 'private' },
      location: { label: 'Shanghai, China', extra: 0, count: null, workModel: 'onsite' },
      level: 'entry',
      employment: 'full_time',
      salary: null,
      postedAt: '2026-12-10T03:00:00Z',
      sponsorship: {
        kind: 'unknown',
        basis: null,
        notApplicable: true,
        countryScope: 'CN',
      },
      skills: [],
      applyUrl: 'https://example.com/jobs/9104',
      detailHref: '/jobs/9104',
      isActive: true,
    },
  },
];

test.beforeAll(async () => {
  apiPort = await getFreePort();
  webPort = await getFreePort();
  apiProc = startMockApi(apiPort);
  await waitForHttp(`http://127.0.0.1:${apiPort}/__mock/health`, 20000);
  webProc = startWorkspace(webPort, `http://127.0.0.1:${apiPort}`);
  await waitForHttp(`http://127.0.0.1:${webPort}/`, 20000);
});

test.afterAll(async () => {
  await stopProcess(webProc);
  await stopProcess(apiProc);
});

test('签证四态徽标、supported 筛选、详情溯源卡与国内岗降噪', async ({ page, diagnostics }) => {
  const seenUrls: string[] = [];

  await page.route('**/api/jobs?*', async (route) => {
    const reqUrl = route.request().url();
    seenUrls.push(reqUrl);
    const parsed = new URL(reqUrl);
    const sp = parsed.searchParams.get('sponsorship') || '';
    const filtered = sp === 'supported'
      ? VISA_JOBS.filter((j) => j.card_v2.sponsorship.kind === 'likely' || j.card_v2.sponsorship.kind === 'explicit')
      : VISA_JOBS;
    await route.fulfill({
      json: { jobs: filtered, total: filtered.length, page: 1, limit: 40 },
    });
  });

  await page.route(/\/api\/jobs\/910\d+/, async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.includes('/similar') || reqUrl.includes('/verify')) {
      return route.fulfill({ json: { jobs: [] } });
    }
    const idNum = Number(reqUrl.match(/\/api\/jobs\/(\d+)/)?.[1] || 0);
    const hit = VISA_JOBS.find((j) => j.id === idNum);
    if (!hit) return route.fulfill({ status: 404, json: { error: 'not_found' } });
    return route.fulfill({
      json: {
        job: {
          ...hit,
          description: '<p>Full job description for verification.</p>',
          sponsorship_signal: hit.card_v2.sponsorship,
        },
        linkCheck: { status: 200, availability: 'valid' },
      },
    });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#rows .job')).toHaveCount(4);

  // 1) 四态徽标与 CN 降噪验证
  const usCard = page.locator('#rows .job[data-open="9101"]');
  const ukCard = page.locator('#rows .job[data-open="9102"]');
  const noCard = page.locator('#rows .job[data-open="9103"]');
  const cnCard = page.locator('#rows .job[data-open="9104"]');

  await expect(usCard.locator('.jspn')).toContainText('H-1B 历史支持');
  await expect(ukCard.locator('.jspn')).toContainText('UK 持牌雇主');
  await expect(noCard.locator('.jspn')).toContainText('不支持 Sponsor');
  await expect(cnCard.locator('.jspn')).toHaveCount(0);

  // 2) 点开 US 历史支持详情 -> 一体化签证卡展示官方 USCIS 统计与来源链接
  await usCard.click();
  await expect(page.locator('#jobDlg')).toBeVisible();
  await expect(page.locator('#jobDlg .jdvisa-card.is-good')).toContainText('USCIS H-1B Employer Data Hub');
  await expect(page.locator('#jobDlg .jdvisa-card.is-good')).toContainText('27,168');
  await page.locator('#jobDlg [data-jdclose]').click();

  // 3) 点开 ITAR 拒签详情 -> 展示限制原因与 JD 原文引述
  await noCard.click();
  await expect(page.locator('#jobDlg .jdvisa-card.is-bad')).toContainText('ITAR');
  await expect(page.locator('#jobDlg .jdvisa-card.is-bad')).toContainText('不支持 Sponsor');
  await page.locator('#jobDlg [data-jdclose]').click();

  // 4) 点开国内岗详情 -> 无海外签证信息且无冗余"未标注"卡片
  await cnCard.click();
  await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#jobDlg .jdvisa-card')).toHaveCount(0);
  await page.locator('#jobDlg [data-jdclose]').click();

  // 5) 开启「签证友好」-> 发 sponsorship=supported 并只保留 US/GB 支持岗
  await page.click('#visaFriendly');
  await expect(page.locator('#rows .job')).toHaveCount(2);
  expect(seenUrls.some((u) => u.includes('sponsorship=supported'))).toBe(true);

  // 5) 390px 窄屏无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);

  await settle(page);
  expectCleanConsole(diagnostics);
});
