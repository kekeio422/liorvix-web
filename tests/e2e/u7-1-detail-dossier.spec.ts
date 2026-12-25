import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

test.describe('U7-1 executive job detail dossier: telemetry, compensation scale, momentum & intel', () => {
  test('renders 2-column executive dossier with compensation scale, visa meter, hiring momentum & interview brief in EN and zh-CN', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1001"]');

    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');

    const dlg = page.locator('#jobDlg');
    // Executive wide drawer & 2-column layout on 1440px desktop
    const layoutMetrics = await page.evaluate(() => {
      const box = document.querySelector('#jobDlg')?.getBoundingClientRect();
      const main = document.querySelector('#jobDlg .jd-col-main')?.getBoundingClientRect();
      const rail = document.querySelector('#jobDlg .jd-col-rail')?.getBoundingClientRect();
      return {
        dlgWidth: box ? Math.round(box.width) : 0,
        sideBySide: Boolean(main && rail && Math.abs(main.top - rail.top) < 20 && rail.left > main.right - 2),
      };
    });
    expect(layoutMetrics.dlgWidth).toBeGreaterThanOrEqual(960);
    expect(layoutMetrics.sideBySide).toBe(true);

    // Sticky command strip with live telemetry & actions
    await expect(dlg.locator('.jd-command .jd-tele')).toContainText('Greenhouse');
    await expect(dlg.locator('.jd-command .jd-tele')).toContainText('Fresh Opening');
    await expect(dlg.locator('.jd-command .jd-tele')).toContainText('Official Link Verified');
    await expect(dlg.locator('.jd-command #jdActBar [data-jdapply]')).toBeVisible();

    // Header eyebrow signals: Tier S + Cohort + Level
    await expect(dlg.locator('.jd-eyebrow')).toContainText('Northwind Labs');
    await expect(dlg.locator('.jd-eyebrow .is-tier-s')).toContainText('Tier S');
    await expect(dlg.locator('.jd-eyebrow .is-cohort')).toContainText('Summer 2027');

    // Visual Compensation Intelligence Card with percentile scale
    const comp = dlg.locator('.jd-comp-card');
    await expect(comp).toBeVisible();
    await expect(comp.locator('.jd-scale-iqr')).toBeVisible();
    await expect(comp.locator('.jd-scale-pub')).toBeVisible();
    await expect(comp.locator('.jd-scale-p50')).toBeVisible();
    await expect(comp).toContainText('P50');

    // Grouped Capabilities & Credentials
    await expect(dlg.locator('.jd-cap-card .jdcerts')).toContainText('AWS Certified');

    // Right rail: Visa approval meter + Company Live Momentum + Hiring Intelligence Brief + Similar Roles
    await expect(dlg.locator('.jd-col-rail .jdvisa-meter')).toContainText('98.4%');
    await expect(dlg.locator('.jd-col-rail .jdco-mom')).toContainText('Surging');
    await expect(dlg.locator('.jd-col-rail .jdco-mom')).toContainText('428');
    await expect(dlg.locator('.jd-col-rail .jd-intel-card')).toBeVisible();
    await expect(dlg.locator('.jd-col-rail .jd-intel-card')).toContainText('Canada');
    await expect(dlg.locator('.jd-col-rail #jdSimilar')).toBeVisible();
    await expect(dlg.locator('.jd-col-main #jdSimilar')).toHaveCount(0);

    // Also open #1002 to verify Germany 2026 EU Blue Card statutory salary check / EUR benchmark
    await dlg.locator('[data-jdclose]').click();
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    await expect(dlg.locator('.jd-comp-card')).toContainText('€54,000 – €68,000');
    await expect(dlg.locator('.jd-intel-card')).toContainText('Germany');

    // Switch to zh-CN and verify localized intelligence labels
    await page.evaluate(() => {
      if (window.LXR_I18N && typeof window.LXR_I18N.setLocale === 'function') {
        window.LXR_I18N.setLocale('zh-CN');
      }
    });
    await dlg.locator('[data-jdclose]').click();
    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(dlg).toHaveAttribute('aria-busy', 'false');
    await expect(dlg.locator('.jd-comp-card')).toContainText('薪酬与市场分位分析');
    await expect(dlg.locator('.jdco-mom')).toContainText('加速扩招中');
    await expect(dlg.locator('.jd-intel-card')).toContainText('求职策略与面试基因');

    expectCleanConsole(diagnostics);
  });

  test('preserves Stage M2 clean mobile layout with zero overflow and hidden Mock CTA at 390px dark mode', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('lrx_theme', 'dark');
    });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1001"]');
    await page.locator('#rows .job[data-open="1001"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');

    await expect(page.locator('#jobDlg .jd-comp-card')).toBeVisible();
    await expect(page.locator('#jobDlg .jd-intel-cta')).toBeHidden();
    await expect(page.locator('#jobDlg #jdActBar [data-jdmock]')).toBeHidden();
    await expect(page.locator('#jobDlg #jdActBar [data-jdapply]')).toBeVisible();
    await expect(page.locator('#jobDlg #jdActBar [data-jdsave]')).toBeVisible();

    const overflow = await page.evaluate(() => {
      const scroll = document.querySelector('#jobDlg .jdscroll');
      const dlg = document.querySelector('#jobDlg');
      return {
        scrollOv: scroll ? scroll.scrollWidth - scroll.clientWidth : 0,
        dlgOv: dlg ? dlg.scrollWidth - dlg.clientWidth : 0,
      };
    });
    expect(overflow.scrollOv).toBeLessThanOrEqual(1);
    expect(overflow.dlgOv).toBeLessThanOrEqual(1);
    expectCleanConsole(diagnostics);
  });
});
