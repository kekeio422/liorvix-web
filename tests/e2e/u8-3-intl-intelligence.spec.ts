import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

const MOCK_DE_GOV_WAGE = {
  countryCode: 'DE',
  regionCode: 'BY',
  regionLabel: 'Bayern',
  scope: 'region',
  trackKey: 'sde',
  occupationCode: 'KldB 43414',
  occupationTitle: 'Softwareentwicklung (Software Engineering)',
  currency: 'EUR',
  annualP25: 66000,
  annualP50: 82800,
  annualP75: 96600,
  originalPeriod: 'month',
  sampleSize: 42100,
  dataYear: '2025',
  agencyCode: 'de_ba_entgeltatlas',
  sourceName: 'Bundesagentur für Arbeit Entgeltatlas',
  sourceUrl: 'https://web.arbeitsagentur.de/entgeltatlas/',
  publishedDeltaPctVsP50: 8,
};

const MOCK_DE_VISA_PATHWAY = {
  countryCode: 'DE',
  pathwayKey: 'de_blue_card',
  policyYear: 2026,
  standardThreshold: 50700,
  reducedThreshold: 45934,
  currency: 'EUR',
  period: 'year',
  shortageTrack: true,
  finservTrack: false,
  govMedianStatus: 'meets_standard',
  hkLangSignal: null,
  sourceUrl: 'https://www.make-it-in-germany.com/en/visa-residence/types/eu-blue-card',
};

const MOCK_JP_ENGLISH_SIGNAL = {
  status: 'english_ok_no_jp',
  jlptLevel: null,
  evidenceQuote: 'Our working language is English and no Japanese skills are required.',
};

const MOCK_HK_VISA_PATHWAY = {
  countryCode: 'HK',
  pathwayKey: 'hk_iang_ttps_gep',
  policyYear: 2026,
  standardThreshold: null,
  reducedThreshold: null,
  currency: 'HKD',
  period: null,
  shortageTrack: false,
  finservTrack: false,
  govMedianStatus: null,
  hkLangSignal: 'mandarin_ok',
  sourceUrl: 'https://www.immd.gov.hk/eng/services/visas/TTPS.html',
};

test.describe('U8-3 Non-US Gov Wages, JP English Signal & DE/FR/SG/HK Visa Pathways', () => {
  test('renders DE BA Entgeltatlas wage box, 2026 EU Blue Card pathway, JP English-Friendly banner, and HK talent pathway in EN & zh-CN', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route(/\/api\/jobs\/(1001|1002|1003)(?:\?|$)/, async (route) => {
      const url = route.request().url();
      const resp = await route.fetch();
      const json = await resp.json();
      if (json && json.job) {
        if (url.includes('/1001')) {
          json.job.country_code = 'DE';
          json.job.region = 'Munich, Bavaria, Germany';
          json.job.sponsorship = 'unknown';
          json.job.sponsorship_signal = null;
          json.job.intelligence = {
            ...(json.job.intelligence || {}),
            usVisaProfile: null,
            dolWage: null,
            intlGovWage: MOCK_DE_GOV_WAGE,
            intlVisaPathway: MOCK_DE_VISA_PATHWAY,
            jpEnglishSignal: null,
          };
        } else if (url.includes('/1002')) {
          json.job.country_code = 'JP';
          json.job.region = 'Tokyo, Japan';
          json.job.sponsorship = 'unknown';
          json.job.sponsorship_signal = null;
          json.job.intelligence = {
            ...(json.job.intelligence || {}),
            usVisaProfile: null,
            dolWage: null,
            intlGovWage: null,
            intlVisaPathway: null,
            jpEnglishSignal: MOCK_JP_ENGLISH_SIGNAL,
          };
        } else if (url.includes('/1003')) {
          json.job.country_code = 'HK';
          json.job.region = 'Hong Kong';
          json.job.sponsorship = 'unknown';
          json.job.sponsorship_signal = null;
          json.job.intelligence = {
            ...(json.job.intelligence || {}),
            usVisaProfile: null,
            dolWage: null,
            intlGovWage: null,
            intlVisaPathway: MOCK_HK_VISA_PATHWAY,
            jpEnglishSignal: null,
          };
        }
      }
      await route.fulfill({ response: resp, json });
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1001"]');

    // 1. Germany (1001): Official BA Entgeltatlas box + 2026 EU Blue Card pathway (EN)
    await page.locator('#rows .job[data-open="1001"]').click();
    const dlg = page.locator('#jobDlg');
    await expect(dlg).toHaveAttribute('aria-busy', 'false');

    const govBox = dlg.locator('.jd-comp-card .jd-gov-box');
    await expect(govBox).toBeVisible();
    await expect(govBox).toContainText('Official Gov Wage Benchmark');
    await expect(govBox).toContainText('KldB 43414 · Bayern');
    await expect(govBox).toContainText('€66K');
    await expect(govBox).toContainText('€82.8K');
    await expect(govBox).toContainText('€96.6K');
    await expect(govBox).toContainText('DE BA Entgeltatlas 2025');

    const intlVisa = dlg.locator('.jdvisa-card .jd-intl-visa');
    await expect(intlVisa).toBeVisible();
    await expect(intlVisa).toContainText('2026 EU Blue Card (Germany)');
    await expect(intlVisa).toContainText('€50,700');
    await expect(intlVisa).toContainText('€45,934');
    await expect(intlVisa).toContainText('Gov occ median meets floor');

    if (process.env.U83_SHOT_DIR) {
      await page.screenshot({ path: `${process.env.U83_SHOT_DIR}/u8-3-de-1440-light.png` });
    }

    // Switch to zh-CN and verify localized copy
    await page.evaluate(() => {
      if (window.LXR_I18N && typeof window.LXR_I18N.setLocale === 'function') {
        window.LXR_I18N.setLocale('zh-CN');
      }
    });
    await dlg.locator('[data-jdclose]').click();
    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    await expect(dlg.locator('.jd-gov-box')).toContainText('政府官方职业薪资基准');
    await expect(dlg.locator('.jd-intl-visa')).toContainText('2026 德国欧盟蓝卡');
    await expect(dlg.locator('.jd-intl-visa')).toContainText('政府职业中位薪达标');

    // 2. Japan (1002): English-Friendly banner with verbatim quote (zh-CN)
    await dlg.locator('[data-jdclose]').click();
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    const jpBanner = dlg.locator('.jd-jp-banner.is-ok');
    await expect(jpBanner).toBeVisible();
    await expect(jpBanner).toContainText('英文可投 · 无需日语');
    await expect(jpBanner).toContainText('no Japanese skills are required');
    if (process.env.U83_SHOT_DIR) {
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await page.screenshot({ path: `${process.env.U83_SHOT_DIR}/u8-3-jp-1440-dark.png` });
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    }

    // 3. Hong Kong (1003): IANG / TTPS / GEP + Mandarin/English friendly signal (zh-CN)
    await dlg.locator('[data-jdclose]').click();
    await page.locator('#rows .job[data-open="1003"]').click();
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    const hkVisa = dlg.locator('.jdvisa-card .jd-intl-visa');
    await expect(hkVisa).toBeVisible();
    await expect(hkVisa).toContainText('2026 香港 IANG / 高才通 / GEP');
    await expect(hkVisa).toContainText('普通话 / 英语友好');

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
        json.job.country_code = 'DE';
        json.job.sponsorship = 'unknown';
        json.job.sponsorship_signal = null;
        json.job.intelligence = {
          ...(json.job.intelligence || {}),
          usVisaProfile: null,
          dolWage: null,
          intlGovWage: MOCK_DE_GOV_WAGE,
          intlVisaPathway: MOCK_DE_VISA_PATHWAY,
          jpEnglishSignal: MOCK_JP_ENGLISH_SIGNAL,
        };
      }
      await route.fulfill({ response: resp, json });
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1001"]');
    await page.locator('#rows .job[data-open="1001"]').click();
    const dlg = page.locator('#jobDlg');
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    await expect(dlg.locator('.jd-gov-box')).toBeVisible();
    await expect(dlg.locator('.jd-intl-visa')).toBeVisible();
    await expect(dlg.locator('.jd-jp-banner')).toBeVisible();

    if (process.env.U83_SHOT_DIR) {
      await page.screenshot({ path: `${process.env.U83_SHOT_DIR}/u8-3-mobile-390-dark.png` });
    }

    const overflow390 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow390).toBeLessThanOrEqual(2);
    expectCleanConsole(diagnostics);
  });
});
