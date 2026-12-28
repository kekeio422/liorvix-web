import { test, expect } from '@playwright/test';

const NON_LOCAL_LIST_JOB = {
  id: 88001,
  title: 'Commercial Operations Director',
  company: 'AbbVie',
  region: 'London, England, United Kingdom',
  city: 'London',
  country_code: 'GB',
  direction: 'Operations',
  employment_kind: '社招',
  workplace_type: 'Hybrid',
  // List API hides non-local foreign currency on list cards
  salary_range: null,
  sponsorship: 'unknown',
  posted_at: '2026-12-27T08:00:00.000Z',
  job_url: 'https://careers.abbvie.com/en/job/88001',
  card_v2: {
    id: '88001',
    title: 'Commercial Operations Director',
    company: {
      id: 'abbvie',
      name: 'AbbVie',
      logoUrl: null,
      logoFallbackUrl: null,
      oneLiner: 'Global biopharmaceutical company',
      industry: ['Healthcare'],
      headquarters: 'North Chicago, IL',
      employeeRange: '10000+',
      listedStatus: 'public',
      ticker: 'ABBV',
      exchange: 'NYSE',
      website: 'https://www.abbvie.com',
      employees: 50000,
    },
    location: { label: 'London, England, United Kingdom', extra: 0, count: null, workModel: 'hybrid' },
    level: 'lead',
    employment: '社招',
    salary: null,
    postedAt: '2026-12-27T08:00:00.000Z',
    sponsorship: { kind: 'unknown', basis: null },
    skills: [],
    applyUrl: 'https://careers.abbvie.com/en/job/88001',
    detailHref: '/jobs/88001',
    isActive: true,
  },
};

const NON_LOCAL_DETAIL_PAYLOAD = {
  job: {
    ...NON_LOCAL_LIST_JOB,
    // Detail endpoint retains published cross-regional salary with explicit flag
    salary_range: 'USD 124,500 - USD 236,500 - yearly',
    description: 'Global biopharma leadership role based in London.\n\nUS Pay Transparency: USD 124,500 - USD 236,500 yearly.',
    salary_benchmark: {
      sampleSize: 45,
      currency: 'GBP',
      p25: 85000,
      p50: 105000,
      p75: 130000,
      scope: 'country',
      band: 'lead',
      countryCode: 'GB',
    },
    intelligence: {
      posting: { freshness: 'fresh_req', ageDays: 1, verified: true },
      ats: { channel: 'workday', labelKey: 'workday', fastApply: false, estMinutes: '5-8' },
      roleSignals: { cohort: null, certifications: [], explicitLevel: null },
      compensation: {
        published: {
          min: 124500,
          max: 236500,
          mid: 180500,
          currency: 'USD',
          interval: 'year',
          annualMin: 124500,
          annualMax: 236500,
          annualMid: 180500,
          isNonLocalCurrency: true,
          expectedLocalCurrency: 'GBP',
        },
        benchmark: {
          sampleSize: 45,
          currency: 'GBP',
          p25: 85000,
          p50: 105000,
          p75: 130000,
          scope: 'country',
          band: 'lead',
          countryCode: 'GB',
        },
        comparison: null,
        visaSalaryCheck: null,
      },
      companyMomentum: null,
      hiringIntel: null,
    },
  },
  linkCheck: { status: 200, availability: 'open', health: 'healthy', stale: false },
};

test('U8-5: hides non-local foreign currency on list card and labels it cleanly in detail dossier', async ({ page }) => {
  await page.route('**/api/auth/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabaseUrl: '', supabaseAnonKey: '' }) }));
  await page.route('**/api/auth/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ authenticated: false, user: null }) }));
  await page.route('**/api/jobs/facets*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total: 1, countries: [{ code: 'GB', count: 1 }] }) }));
  await page.route('**/api/jobs/88001/similar*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs: [] }) }));
  await page.route('**/api/jobs/88001', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(NON_LOCAL_DETAIL_PAYLOAD) }));
  await page.route('**/api/jobs?*', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ jobs: [NON_LOCAL_LIST_JOB], pagination: { total: 1, page: 1, limit: 30, hasMore: false } }),
  }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/app?lang=zh-CN#jobs');

  const card = page.locator('#rows .job[data-open="88001"]');
  await expect(card).toBeVisible();
  // List card MUST NOT display USD on a UK London role
  await expect(card).not.toContainText('USD');
  await expect(card).not.toContainText('124');

  // Open detail modal: published salary is shown WITH explicit non-local currency reference badge
  await card.click();
  const dlg = page.locator('#jobDlg');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.jd-comp-delta.is-nonlocal')).toContainText('跨地区 JD 中的非本地币种参考');
  await expect(dlg.locator('.jd-comp-hero strong')).toContainText('$124,500');
  await expect(dlg.locator('.jd-comp-sub')).toContainText('GBP');
  await expect(dlg.locator('.jdfacts-detail')).toContainText('跨地区非本地币种参考');
  // Local market P25-P75 benchmark renders in GBP without mixing USD onto the bar
  await expect(dlg.locator('.jd-bench-grid')).toContainText('£105K');
  await expect(dlg.locator('.jd-bullet-row.is-role')).toHaveCount(0);

  // Zero horizontal overflow at 1440 and 390
  const over1440 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(over1440).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const over390 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(over390).toBe(false);
});
