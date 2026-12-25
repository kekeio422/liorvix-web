import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

function makeJob(
  id: number,
  title: string,
  company: string,
  region: string,
  cc: string,
  kind: string,
  sponsorSignal: Record<string, unknown>,
) {
  return {
    id,
    title,
    company,
    company_tier: 'S',
    region,
    country_code: cc,
    employment_kind: kind,
    job_type: kind,
    workplace_type: 'Hybrid',
    sponsorship: 'likely',
    sponsorship_signal: sponsorSignal,
    posted_at: '2026-12-20T00:00:00Z',
    skills: ['Go', 'PostgreSQL'],
    description: `Official role at ${company} in ${region}.`,
    job_url: `https://careers.example.com/jobs/${id}`,
    card_v2: {
      id: String(id),
      title,
      company: {
        id: company.toLowerCase(),
        name: company,
        logoUrl: null,
        logoFallbackUrl: null,
        oneLiner: `${company} direct employer`,
        industry: ['Software'],
        headquarters: region,
        employeeRange: '1001-5000',
        fundingStage: null,
        listedStatus: 'public',
        ticker: null,
        exchange: null,
        website: 'https://example.com',
        employees: 3000,
      },
      location: { label: region, extra: 0, count: null, workModel: 'hybrid' },
      level: kind === '校招' ? 'entry' : 'senior',
      employment: kind,
      salary: null,
      skills: [{ name: 'Go', must: true }],
      sponsorship: sponsorSignal,
      postedAt: '2026-12-20T00:00:00Z',
    },
  };
}

test.describe('U6-3 official visa registries: IE DETE, AU Accredited 482, NZ AEWV', () => {
  test('renders IE, AU, NZ badges on list cards, detail visa panel, and company hub in EN and zh-CN', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    const ieJob = makeJob(9901, 'Senior Backend Engineer', 'Stripe', 'Dublin, Ireland', 'IE', '社招', {
      kind: 'likely',
      basis: 'company_history',
      sponsorshipTier: 'strong',
      program: 'ie_dete_permit',
      filings3yr: 64,
      fiscalYears: ['2025', '2026'],
      sourceName: 'Ireland DETE Employment Permits Register',
      sourceUrl: 'https://enterprise.gov.ie/en/publications/employment-permit-statistics-2026.html',
    });
    const auJob = makeJob(9902, 'Staff Platform Engineer', 'Atlassian', 'Sydney, Australia', 'AU', '社招', {
      kind: 'likely',
      basis: 'company_history',
      sponsorshipTier: 'strong',
      program: 'au_accredited_sponsor',
      filings3yr: 1,
      licenseRating: 'Accredited Sponsor',
      fiscalYears: ['2025'],
      sourceName: 'Australia Home Affairs Accredited Sponsors (FA 25/01/01229)',
      sourceUrl: 'https://www.homeaffairs.gov.au/foi/files/2025/fa-250101229-document-released.PDF',
    });
    const nzJob = makeJob(9903, 'Graduate Software Engineer', 'Xero', 'Auckland, New Zealand', 'NZ', '校招', {
      kind: 'likely',
      basis: 'company_history',
      sponsorshipTier: 'strong',
      program: 'nz_aewv_accredited',
      filings3yr: 1,
      licenseRating: 'High Volume employer accreditation',
      fiscalYears: ['2024'],
      sourceName: 'Immigration New Zealand AEWV Accredited Employers',
      sourceUrl: 'https://www.immigration.govt.nz/new-zealand-visas/preparing-a-visa-application/working-in-nz/check-if-an-employer-is-accredited',
    });

    const byId: Record<string, ReturnType<typeof makeJob>> = { '9901': ieJob, '9902': auJob, '9903': nzJob };

    await page.route('**/api/jobs?*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jobs: [ieJob, auJob, nzJob],
          pagination: {
            offset: 0,
            limit: 40,
            returned: 3,
            total: 3,
            has_more: false,
            total_is_estimate: false,
            total_is_unknown: false,
          },
        }),
      });
    });

    await page.route('**/api/jobs/990*/similar*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ jobs: [], similar: [] }),
      });
    });

    await page.route('**/api/jobs/990*', async (route) => {
      const m = route.request().url().match(/\/api\/jobs\/(\d+)/);
      const item = m ? byId[m[1]] : ieJob;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          job: item,
        }),
      });
    });

    await page.route('**/api/jobs/company?*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          profile: {
            name: 'Global Corp',
            quality_tier: 'S',
            hq_country: 'United States',
            industry: 'Enterprise Software & SaaS',
            employees: 12000,
            size_band: '10000+',
            description: 'Global direct employer hiring across Ireland, Australia, and New Zealand.',
          },
          stats: { active_jobs: 3, intern_jobs: 0, newgrad_jobs: 1, remote_jobs: 0, countries: ['IE', 'AU', 'NZ'] },
          sponsorship: [
            {
              country_code: 'IE',
              program: 'ie_dete_permit',
              status: 'verified',
              qualifies_likely: true,
              sponsorship_tier: 'strong',
              filings_3yr: 64,
              fiscal_years: ['2025', '2026'],
              source_name: 'Ireland DETE Employment Permits Register',
            },
            {
              country_code: 'AU',
              program: 'au_accredited_sponsor',
              status: 'verified',
              qualifies_likely: true,
              sponsorship_tier: 'strong',
              filings_3yr: 0,
              license_rating: 'Accredited Sponsor',
              fiscal_years: ['2025'],
              source_name: 'Australia Home Affairs Accredited Sponsors',
            },
            {
              country_code: 'NZ',
              program: 'nz_aewv_accredited',
              status: 'verified',
              qualifies_likely: true,
              sponsorship_tier: 'strong',
              filings_3yr: 0,
              license_rating: 'High Volume employer accreditation',
              fiscal_years: ['2024'],
              source_name: 'Immigration New Zealand AEWV Accredited Employers',
            },
          ],
          jobs: [ieJob, auJob, nzJob],
          pagination: { offset: 0, limit: 40, returned: 3, total: 3, has_more: false },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="9901"]');

    // 1. List cards in EN
    await expect(page.locator('#rows .job[data-open="9901"]')).toContainText('IE DETE Sponsor');
    await expect(page.locator('#rows .job[data-open="9902"]')).toContainText('AU Accredited Sponsor');
    await expect(page.locator('#rows .job[data-open="9903"]')).toContainText('NZ AEWV Sponsor');

    // 2. Detail visa card for IE DETE
    await page.locator('#rows .job[data-open="9901"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#jobDlgBody .jdvisa-card')).toContainText('IE DETE Sponsor');
    await expect(page.locator('#jobDlgBody .jdvisa-card')).toContainText('64 permits');
    await page.locator('#jobDlg [data-jdclose]').click();

    // 3. Switch to zh-CN and verify AU + NZ detail cards
    await page.evaluate(() => {
      if (window.LXR_I18N && typeof window.LXR_I18N.setLocale === 'function') {
        window.LXR_I18N.setLocale('zh-CN');
      }
    });
    await page.locator('#rows .job[data-open="9902"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#jobDlgBody .jdvisa-card')).toContainText('AU 认证持牌雇主');
    await expect(page.locator('#jobDlgBody .jdvisa-card')).toContainText('内政部认证雇主');
    await page.locator('#jobDlg [data-jdclose]').click();

    await page.locator('#rows .job[data-open="9903"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#jobDlgBody .jdvisa-card')).toContainText('NZ 认证雇主');
    await expect(page.locator('#jobDlgBody .jdvisa-card')).toContainText('High Volume employer accreditation');
    await page.locator('#jobDlg [data-jdclose]').click();

    // 4. Company hub renders all 3 new country cards
    await page.goto(`${baseURL}/app#company=Global%20Corp`);
    await expect(page.locator('.co-vcard')).toHaveCount(3);
    await expect(page.locator('.co-vcard').nth(0)).toContainText('爱尔兰 · DETE 工签');
    await expect(page.locator('.co-vcard').nth(1)).toContainText('澳洲 · 482 认证担保');
    await expect(page.locator('.co-vcard').nth(2)).toContainText('新西兰 · AEWV');

    expectCleanConsole(diagnostics);
  });
});
