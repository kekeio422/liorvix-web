import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

test.describe('U6-1 detail richness: perks, languages, EUR benchmark & native-v2 sections', () => {
  test('renders multi-currency benchmark, perks, language pills, and native-v2 sections in EN and zh-CN', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1002"]');

    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');

    const body = page.locator('#jobDlgBody');
    // Multi-currency EUR benchmark (no published salary on #1002)
    await expect(body.locator('.jdfacts-detail')).toContainText('€54,000 – €68,000');
    await expect(body.locator('.jdfacts-detail')).toContainText('185');
    // Education fact rendered
    await expect(body.locator('.jdfacts-detail')).toContainText("Bachelor's+");
    // Language requirements strip
    await expect(body.locator('.jdlangs')).toBeVisible();
    await expect(body.locator('.jdlangs .jdlang.is-eng')).toContainText('English Working Language');
    await expect(body.locator('.jdlangs .jdlang.is-pref')).toContainText('German · Plus');
    // Compensation & Perks strip
    await expect(body.locator('.jdperks')).toBeVisible();
    await expect(body.locator('.jdperks .jdperk.is-hi')).toHaveCount(2);
    await expect(body.locator('.jdperks')).toContainText('Equity / RSUs');
    await expect(body.locator('.jdperks')).toContainText('Relocation Support');
    // Native-v2 structured sections + collapsed original posting
    await expect(body.locator('.jdlist')).toHaveCount(3);
    await expect(body.locator('details.jdorig')).toBeVisible();

    // Switch locale to zh-CN and verify localized chips
    await page.evaluate(() => {
      if (window.LXR_I18N && typeof window.LXR_I18N.setLocale === 'function') {
        window.LXR_I18N.setLocale('zh-CN');
      }
    });
    await page.locator('#jobDlg [data-jdclose]').click();
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(body.locator('.jdperks h3')).toContainText('薪酬福利亮点');
    await expect(body.locator('.jdperks')).toContainText('股权 / RSU');
    await expect(body.locator('.jdperks')).toContainText('搬迁补贴');
    await expect(body.locator('.jdlangs .jdlang.is-eng')).toContainText('英语工作环境');
    await expect(body.locator('.jdlangs .jdlang.is-pref')).toContainText('德语 · 加分');

    expectCleanConsole(diagnostics);
  });

  test('renders cleanly with zero horizontal overflow on 390px mobile in dark mode', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('lrx_theme', 'dark');
    });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1002"]');
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#jobDlgBody .jdperks')).toBeVisible();
    await expect(page.locator('#jobDlgBody .jdlangs')).toBeVisible();

    const overflow = await page.evaluate(() => {
      const scroll = document.querySelector('#jobDlg .jdscroll');
      return scroll ? scroll.scrollWidth - scroll.clientWidth : 0;
    });
    expect(overflow, 'mobile detail scroll overflow').toBeLessThanOrEqual(1);
    expectCleanConsole(diagnostics);
  });

  test('U8-10 renders minimum degree floor + preferred degree note and preferred-only non-strict floor', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    let mode: 'floor_with_pref' | 'pref_only' = 'floor_with_pref';
    await page.route('**/api/jobs/1002*', async (route) => {
      const upstream = await route.fetch();
      const json = await upstream.json();
      const job = json.job || json;
      job.requirements_structured = job.requirements_structured || { sections: {}, facets: {} };
      job.requirements_structured.facets = {
        ...(job.requirements_structured.facets || {}),
        ...(mode === 'floor_with_pref'
          ? { education_level: 'bachelor', education_preferred: 'master', education_field: 'Computer Science' }
          : { education_level: undefined, education_preferred: 'master', education_field: '' }),
      };
      if (mode === 'pref_only') delete job.requirements_structured.facets.education_level;
      await route.fulfill({ response: upstream, json });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('lrx_lang', 'zh-CN');
    });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1002"]');

    // Case 1: Bachelor's required + Master's preferred -> main "本科及以上", note "硕士及以上优先 · Computer Science"
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#jobDlgBody .jdfacts-detail')).toContainText('本科及以上');
    await expect(page.locator('#jobDlgBody .jdfacts-detail')).toContainText('硕士及以上优先 · Computer Science');

    // Case 2: Only Master's preferred (no required degree floor) -> main "硕士及以上优先", note "加分项 · 非硬性门槛"
    mode = 'pref_only';
    await page.locator('#jobDlg [data-jdclose]').click();
    await page.evaluate(() => {
      try { sessionStorage.clear(); } catch {}
      Object.keys(localStorage).forEach((k) => {
        if (k !== 'lrx_lang') localStorage.removeItem(k);
      });
    });
    await page.reload();
    await page.waitForSelector('#rows .job[data-open="1002"]');
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#jobDlgBody .jdfacts-detail')).toContainText('硕士及以上优先');
    await expect(page.locator('#jobDlgBody .jdfacts-detail')).toContainText('加分项 · 非硬性门槛');

    expectCleanConsole(diagnostics);
  });
});
