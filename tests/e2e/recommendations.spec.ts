import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';

async function signInMock(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'liorvix.auth.session.v1',
      JSON.stringify({
        access_token: 'rec-tok-1',
        refresh_token: 'rec-ref-1',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'u-rec', email: 'demo@example.com' },
      }),
    );
  });
}

test.describe('R-3a / R-3b / R-3c 相关岗位预填与为你推荐', () => {
  test('R-3a：简历页「查看相关岗位」预填一次，改筛选刷新不被覆盖，版本变化后重新套用', async ({ page, baseURL, diagnostics }) => {
    await signInMock(page);

    let profileVersion = 3;
    let countryValue = 'US';
    await page.route('**/api/jobs/recommendation-context**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ready',
          resumeId: 401,
          profileVersion,
          segmentationConfirmed: true,
          processingStatus: 'ready',
          markets: [countryValue === 'GB' ? 'uk' : 'us'],
          filters: {
            country: [countryValue],
            kind: ['校招'],
            band: ['0-1'],
            function: ['engineering'],
            direction: [],
          },
          retrievalDirections: ['SDE'],
          unmapped: [],
        }),
      });
    });

    await page.goto(`${baseURL}/app#resume`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await page.waitForSelector('[data-rjobs]');

    // 点击「查看相关岗位」跳到岗位页并预填
    await page.locator('[data-rjobs]').first().click();
    await expect(page.locator('#v-jobs.on')).toBeVisible();
    await expect(page.locator('#autoBar')).toBeVisible();
    await expect(page.locator('#autoTxt')).toContainText('Pre-filled from your resume');

    // 手动清空筛选后刷新页面，不应被同版本预填打回
    await page.locator('#autoClear').click();
    await expect(page.locator('#autoBar')).toBeHidden();

    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await settle(page);
    await expect(page.locator('#autoBar')).toBeHidden();

    // 简历 profileVersion 变更后刷新，重新套用新版本预填
    profileVersion = 4;
    countryValue = 'GB';
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#autoBar')).toBeVisible();
    await expect(page.locator('#autoTxt')).toContainText('Pre-filled from your resume');

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('R-3b：「为你推荐」覆盖已确认/缓存、未确认、无简历、失败重试与返回相关岗位', async ({ page, baseURL, diagnostics }) => {
    await signInMock(page);

    let mode: 'ready' | 'needs_confirmation' | 'no_resume' | 'error' = 'ready';
    await page.route('**/api/jobs/recommendations**', async (route) => {
      if (mode === 'error') {
        await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: '服务繁忙' }) });
        return;
      }
      if (mode === 'needs_confirmation') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'needs_confirmation', items: [], meta: { resumeId: 401 } }),
        });
        return;
      }
      if (mode === 'no_resume') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'no_resume', items: [], meta: {} }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

    // 岗位 tabs 与「全部岗位 / 为你推荐 / 我的收藏」对齐，旧 #sortMatch 与 #v-match 已移除
    await expect(page.locator('#tabAll')).toHaveText('All Jobs');
    await expect(page.locator('#btnForYou')).toContainText('For You');
    await expect(page.locator('#btnFavorites')).toContainText('Bookmarks');
    await expect(page.locator('#sortMatch')).toHaveCount(0);
    await expect(page.locator('#v-match')).toHaveCount(0);

    // 1) 已确认 + 缓存命中
    await page.locator('#btnForYou').click();
    await expect(page.locator('#recPanel')).toBeVisible();
    await expect(page.locator('#recPanel .rec-card')).toHaveCount(5);
    await expect(page.locator('#recPanel')).toContainText('Estimated Top 30 across all markets from your resume, independent of current list filters');
    await expect(page.locator('#recPanel')).toContainText('Estimated from resume requirements, not an offer probability');
    await expect(page.locator('#recPanel .rec-badge')).toContainText('6h Cache');
    await expect(page.locator('#recPanel .rec-score b').first()).toHaveText('94');

    // 返回相关岗位
    await page.locator('#recPanel [data-rec-back]').first().click();
    await expect(page.locator('#recPanel')).toBeHidden();
    await expect(page.locator('#rows')).toBeVisible();

    // 2) 未确认分层
    mode = 'needs_confirmation';
    await page.locator('#btnForYou').click();
    await expect(page.locator('#recPanel [data-rec-confirm]')).toBeVisible();

    // 3) 无简历
    mode = 'no_resume';
    await page.locator('#recPanel [data-rec-back]').first().click();
    await page.locator('#btnForYou').click();
    await expect(page.locator('#recPanel')).toContainText('Upload a resume first');

    // 4) 失败态 + 重试恢复
    mode = 'error';
    await page.locator('#recPanel [data-rec-back]').first().click();
    await page.locator('#btnForYou').click();
    await expect(page.locator('#recPanel [data-rec-retry]')).toBeVisible();
    mode = 'ready';
    await page.locator('#recPanel [data-rec-retry]').click();
    await expect(page.locator('#recPanel .rec-card')).toHaveCount(5);

    await settle(page);
    // 排除本用例为测失败重试而故意注入的 HTTP 500 控制台记录
    diagnostics.consoleErrors = diagnostics.consoleErrors.filter((m) => !m.includes('status of 500'));
    expectCleanConsole(diagnostics);
  });

  test('R-3b 响应式：1440 与 390 亮/暗双主题「为你推荐」无横向溢出', async ({ page, baseURL, diagnostics }) => {
    await signInMock(page);
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await page.locator('#btnForYou').click();
    await expect(page.locator('#recPanel .rec-card').first()).toBeVisible();

    for (const vp of [
      { width: 1440, height: 900, theme: 'light' },
      { width: 1440, height: 900, theme: 'dark' },
      { width: 390, height: 844, theme: 'light' },
      { width: 390, height: 844, theme: 'dark' },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.evaluate((theme) => {
        document.documentElement.setAttribute('data-theme', theme);
      }, vp.theme);
      await expect(page.locator('#recPanel .rec-card').first()).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${vp.width} ${vp.theme} 横向溢出`).toBeLessThanOrEqual(2);
    }
    expectCleanConsole(diagnostics);
  });
});
