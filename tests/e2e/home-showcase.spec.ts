import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';

test.describe('首页展示页回归（参考稿布局 + 实时岗位 + 展示态筛选 + 跳转工作台）', () => {
  test('首页渲染实时岗位、24h 曲线与统计，且控制台无报错', async ({ page, baseURL, diagnostics }) => {
    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first(), '真实岗位列表首行可见').toBeVisible();

    const rowCount = await page.locator('#rows .row').count();
    expect(rowCount, '展示接口返回的真实岗位').toBeGreaterThan(0);

    await expect(page.locator('#nTotal'), '在招总数已接入接口').not.toHaveText('—');
    await expect(page.locator('#nToday'), '今日新增已接入接口').not.toHaveText('—');
    await expect(page.locator('#nGeo'), '覆盖国家/地区已接入接口').not.toHaveText('—');
    await expect(page.locator('#cTotal'), '看板底部总数已接入接口').not.toHaveText('—');

    // 每日新增波浪曲线与面积已绘制
    await expect(page.locator('#gLine'), '每日新增波浪曲线有路径').toHaveAttribute('d', /^M/);
    await expect(page.locator('#gArea'), '每日新增波浪面积有路径').toHaveAttribute('d', /^M/);
    await expect(page.locator('#gAxisStart'), '日期横轴已填入起始日期').not.toHaveText('—');

    // 岗位行包含 ATS 优化、AI Mock、收藏按钮
    const firstRow = page.locator('#rows .row').first();
    await expect(firstRow.locator('.fbtn-ats')).toHaveAttribute('href', '/app#ats');
    await expect(firstRow.locator('.fbtn-mock')).toHaveAttribute('href', '/app#mock');
    await expect(firstRow.locator('a.ico')).toHaveAttribute('href', '/app#jobs');
    await expect(firstRow.locator('a.rtitle')).toHaveAttribute('href', '/app#jobs');

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('搜索、分段标签、排序与筛选按钮仅为展示态且不可点击', async ({ page, baseURL, diagnostics }) => {
    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first()).toBeVisible();

    const showcaseControls = [
      '#q',
      '.seg button[data-tab="all"]',
      '.seg button[data-tab="saved"]',
      '.seg button[data-tab="opt"]',
      '#sortBtn',
      '.filters .chip[data-f="region"]',
      '.filters .chip[data-f="fn"]',
      '.filters .chip[data-f="level"]',
      '.filters .chip[data-f="mode"]',
      '.filters .chip[data-t="visa"]',
      '.filters .chip[data-t="newtoday"]',
      '#resetAll',
    ];

    for (const selector of showcaseControls) {
      const loc = page.locator(selector);
      await expect(loc, `${selector} 展示可见`).toBeVisible();
      const pointerEvents = await loc.evaluate((el) => getComputedStyle(el).pointerEvents);
      expect(pointerEvents, `${selector} 应禁止点击（pointer-events: none）`).toBe('none');
      await expect(loc, `${selector} 不可键盘聚焦`).toHaveAttribute('tabindex', '-1');
      await expect(loc, `${selector} 标记 aria-disabled`).toHaveAttribute('aria-disabled', 'true');
    }

    await expect(page.locator('#q')).toHaveAttribute('readonly', '');

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('点击 ATS 优化与 AI Mock 直接跳转到工作台对应模块', async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first()).toBeVisible();

    await page.locator('#rows .row').first().locator('.fbtn-ats').click();
    await page.waitForURL((url) => url.pathname === '/app' && url.hash === '#ats');
    expect(new URL(page.url()).pathname).toBe('/app');
    expect(new URL(page.url()).hash).toBe('#ats');

    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first()).toBeVisible();

    await page.locator('#rows .row').first().locator('.fbtn-mock').click();
    await page.waitForURL((url) => url.pathname === '/app' && url.hash === '#mock');
    expect(new URL(page.url()).pathname).toBe('/app');
    expect(new URL(page.url()).hash).toBe('#mock');
  });

  test('首页不含关于我们区块，与 /about 成为两个独立页面', async ({ page, baseURL, diagnostics }) => {
    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first()).toBeVisible();

    await expect(page.locator('#about'), '首页不含关于我们区块').toHaveCount(0);
    await expect(page.locator('.seam'), '首页不含深色章节转场').toHaveCount(0);
    await expect(page.locator('.about-sheet'), '首页不含 about-sheet').toHaveCount(0);
    await expect(page.locator('nav .nav-about')).toHaveAttribute('href', '/about');
    await expect(page.locator('nav .mark svg')).toHaveAttribute('viewBox', '0 0 40 20');
    await expect(page.locator('footer .f-mark svg')).toHaveAttribute('viewBox', '0 0 40 20');

    // 点击「关于我们」直接进入独立 /about 页面（200，不重定向回首页）
    const [aboutResp] = await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === '/about' && r.request().resourceType() === 'document'),
      page.locator('nav .nav-about').click(),
    ]);
    expect(aboutResp.status(), 'GET /about 状态码').toBe(200);
    expect(new URL(page.url()).pathname).toBe('/about');
    await expect(page.locator('#about .about-head h1')).toContainText('都在这一页');
    await expect(page.locator('#about .hero'), '已移除旧首屏大字与四项指标').toHaveCount(0);
    await expect(page.locator('#about #why'), '已移除创始人故事与原则卡片').toHaveCount(0);
    await expect(page.locator('.seam'), '独立关于页不含转场幕布').toHaveCount(0);
    await expect(page.locator('#about #chain')).toBeVisible();
    await expect(page.locator('#about #chain .cstep').first()).toBeVisible();
    await expect(page.locator('#about .about-toc a')).toHaveCount(5);
    await expect(page.locator('nav .mark svg')).toHaveAttribute('viewBox', '0 0 40 20');
    await expect(page.locator('footer .f-mark svg')).toHaveAttribute('viewBox', '0 0 40 20');
    await expect(page.locator('#aboutLiveTotal')).not.toHaveText('—');
    await expect(page.locator('#aboutLiveGeo')).not.toHaveText('—');
    await expect(page.locator('#ctaTotal')).not.toHaveText('实时同步的');

    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
