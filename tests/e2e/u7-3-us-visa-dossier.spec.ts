import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

const MOCK_US_VISA_PROFILE = {
  h1b: {
    filings3yr: 18500,
    initialApprovals3yr: 4200,
    approvalRate: 0.992,
    fiscalYears: ['2022', '2023', '2024', '2025'],
    tier: 'strong',
    sourceName: 'USCIS H-1B Employer Data Hub',
    sourceUrl: 'https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub',
  },
  perm: {
    certified3yr: 5240,
    approvalRate: 0.981,
    fiscalYears: ['2024', '2025', '2026'],
    sourceName: 'US DOL OFLC PERM Disclosure Data',
    sourceUrl: 'https://www.dol.gov/agencies/eta/foreign-labor/performance',
  },
  capExempt: null,
  eVerify: {
    attestingJobs: 142,
    quote: 'Northwind Labs participates in E-Verify to confirm work authorization.',
    sourceName: 'Direct Employer Official ATS E-Verify Notice',
    sourceUrl: 'https://www.e-verify.gov/',
  },
};

const MOCK_DOL_WAGE = {
  scope: 'employer_track_state',
  trackKey: 'sde',
  socCode: '15-1252',
  socTitle: 'Software Developers',
  stateCode: 'CA',
  currency: 'USD',
  wageYear: '2026-2027',
  pwLevel1: 122000,
  pwLevel2: 155000,
  pwLevel3: 188000,
  pwLevel4: 221000,
  lcaActualP25: 176000,
  lcaActualP50: 204000,
  lcaActualP75: 238000,
  lcaSampleSize: 620,
  dominantWageLevel: 'Level III',
  lcaFiscalYears: ['2025', '2026'],
  publishedVsDolLevel: 'meets_l3',
  sourceName: 'US DOL OFLC 2026-2027 & LCA FY25-26',
  sourceUrl: 'https://www.dol.gov/agencies/eta/foreign-labor/performance',
};

test.describe('U7-3 US Visa 4-Piece & Official DOL Wage Levels', () => {
  test('renders PERM, E-Verify, and DOL Level I-IV + Employer LCA median in desktop EN/zh-CN and Cap-Exempt on Company Hub', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route(/\/api\/jobs\/1001(?:\?|$)/, async (route) => {
      const resp = await route.fetch();
      const json = await resp.json();
      if (json && json.job) {
        json.job.country_code = 'US';
        json.job.intelligence = {
          ...(json.job.intelligence || {}),
          usVisaProfile: MOCK_US_VISA_PROFILE,
          dolWage: MOCK_DOL_WAGE,
        };
      }
      await route.fulfill({ response: resp, json });
    });

    await page.route('**/api/jobs/company**', async (route) => {
      const resp = await route.fetch();
      const json = await resp.json();
      json.us_visa_profile = {
        ...MOCK_US_VISA_PROFILE,
        capExempt: {
          basis: 'research_org',
          acwiaFilings: 48,
          fiscalYears: ['2025', '2026'],
          sourceName: 'US DOL OFLC ACWIA Prevailing Wage Disclosure',
          sourceUrl: 'https://www.dol.gov/agencies/eta/foreign-labor/performance',
        },
      };
      await route.fulfill({ response: resp, json });
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1001"]');
    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');

    const dlg = page.locator('#jobDlg');

    // 1. US Visa 4-piece tiles inside right-rail visa card
    const us4 = dlg.locator('.jd-col-rail .jd-us4');
    await expect(us4).toBeVisible();
    await expect(us4).toContainText('PERM Green Card');
    await expect(us4).toContainText('5,240 certified');
    await expect(us4).toContainText('98.1%');
    await expect(us4).toContainText('E-Verify · STEM OPT 24m');
    await expect(us4).toContainText('Verified Participant');

    // 2. DOL Prevailing Wage Level I-IV & Employer LCA median inside compensation card
    const dol = dlg.locator('.jd-comp-card .jd-dol-box');
    await expect(dol).toBeVisible();
    await expect(dol).toContainText('15-1252 · CA');
    await expect(dol).toContainText('Meets DOL Level III');
    await expect(dol.locator('.jd-dol-lvl')).toHaveCount(4);
    await expect(dol.locator('.jd-dol-lvl.is-active')).toContainText('$188K');
    await expect(dol.locator('.jd-dol-lca')).toContainText('Employer Certified LCA Median');
    await expect(dol.locator('.jd-dol-lca')).toContainText('$204K');
    await expect(dol.locator('.jd-dol-lca')).toContainText('620 LCAs');

    // 3. Switch to zh-CN and confirm clean localized copy
    await page.evaluate(() => {
      if (window.LXR_I18N && typeof window.LXR_I18N.setLocale === 'function') {
        window.LXR_I18N.setLocale('zh-CN');
      }
    });
    await dlg.locator('[data-jdclose]').click();
    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    await expect(dlg.locator('.jd-us4')).toContainText('PERM 绿卡赞助');
    await expect(dlg.locator('.jd-dol-box')).toContainText('达标 DOL Level III');
    await expect(dlg.locator('.jd-dol-lca')).toContainText('该司 H-1B 实发申报中位数');

    // 4. Open Company Hub and verify Cap-Exempt + PERM + E-Verify cards render
    await dlg.locator('[data-open-company]').first().click();
    await expect(page.locator('#v-company .co-vgrid')).toContainText('H-1B 免抽签');
    await expect(page.locator('#v-company .co-vgrid')).toContainText('PERM 绿卡');
    await expect(page.locator('#v-company .co-vgrid')).toContainText('E-Verify');

    // Zero horizontal overflow at 1440px
    const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow1440).toBeLessThanOrEqual(2);
    expectCleanConsole(diagnostics);
  });

  test('renders cleanly on 390px mobile dark mode with zero horizontal overflow', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('lrx_theme', 'dark');
    });

    await page.route(/\/api\/jobs\/1001(?:\?|$)/, async (route) => {
      const resp = await route.fetch();
      const json = await resp.json();
      if (json && json.job) {
        json.job.country_code = 'US';
        json.job.intelligence = {
          ...(json.job.intelligence || {}),
          usVisaProfile: {
            ...MOCK_US_VISA_PROFILE,
            capExempt: {
              basis: 'higher_education',
              acwiaFilings: 120,
              fiscalYears: ['2025', '2026'],
              sourceName: 'US DOL OFLC ACWIA & NCES IPEDS',
              sourceUrl: 'https://www.dol.gov/agencies/eta/foreign-labor/performance',
            },
          },
          dolWage: MOCK_DOL_WAGE,
        };
      }
      await route.fulfill({ response: resp, json });
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1001"]');
    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');

    await expect(page.locator('#jobDlg .jd-us4-cap')).toContainText('Cap-Exempt');
    await expect(page.locator('#jobDlg .jd-dol-box')).toBeVisible();

    const overflow = await page.evaluate(() => {
      const dlg = document.querySelector('#jobDlg');
      const dlgOver = dlg ? dlg.scrollWidth - dlg.clientWidth : 0;
      return Math.max(document.documentElement.scrollWidth - window.innerWidth, dlgOver);
    });
    expect(overflow).toBeLessThanOrEqual(2);
    expectCleanConsole(diagnostics);
  });
});
