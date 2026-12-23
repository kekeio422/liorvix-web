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

  test('单日批量导入尖峰时自动软压缩纵轴，常规日波动清晰且悬停读数保持真实', async ({ page, baseURL, diagnostics }) => {
    const spikeSeries = [
      { date: '2026-12-10', label: '12/10', count: 5200, isToday: false },
      { date: '2026-12-11', label: '12/11', count: 3800, isToday: false },
      { date: '2026-12-12', label: '12/12', count: 2100, isToday: false },
      { date: '2026-12-13', label: '12/13', count: 3100, isToday: false },
      { date: '2026-12-14', label: '12/14', count: 2900, isToday: false },
      { date: '2026-12-15', label: '12/15', count: 4800, isToday: false },
      { date: '2026-12-16', label: '12/16', count: 6400, isToday: false },
      { date: '2026-12-17', label: '12/17', count: 4900, isToday: false },
      { date: '2026-12-18', label: '12/18', count: 3600, isToday: false },
      { date: '2026-12-19', label: '12/19', count: 2400, isToday: false },
      { date: '2026-12-20', label: '12/20', count: 2000, isToday: false },
      { date: '2026-12-21', label: '12/21', count: 3200, isToday: false },
      { date: '2026-12-22', label: '12/22', count: 165000, isToday: false },
      { date: '2026-12-23', label: '12/23', count: 6945, isToday: true },
    ];
    const totalAdded = spikeSeries.reduce((sum, p) => sum + p.count, 0);

    await page.route('**/api/jobs/trend*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          days: spikeSeries.length,
          date: '2026-12-23',
          timeZone: 'Asia/Shanghai',
          today: 6945,
          totalAdded,
          avgDaily: Math.round(totalAdded / spikeSeries.length),
          peak: { date: '2026-12-22', label: '12/22', count: 165000 },
          series: spikeSeries,
          generated_at: '2026-12-23T01:40:00.000Z',
        }),
      }),
    );

    await page.goto(`${baseURL}/`);
    await expect(page.locator('#gLine')).toHaveAttribute('d', /^M/);
    await expect(page.locator('#gNodes circle')).toHaveCount(13);

    const ys = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('#gNodes circle')).map((el) =>
        Number(el.getAttribute('cy')),
      );
      const last = Number(document.querySelector('#gDot')?.getAttribute('cy'));
      return [...nodes, last];
    });

    expect(ys).toHaveLength(14);
    const peakY = ys[12]; // 12/22 (165,000)
    const todayY = ys[13]; // 12/23 (6,945)
    const normalHighY = ys[6]; // 12/16 (6,400)
    const normalLowY = ys[10]; // 12/20 (2,000)

    // 尖峰仍是视觉最高点（保持单调真实），但不再把常规日压成底线
    expect(peakY, '12/22 尖峰仍高于今日').toBeLessThan(todayY);
    expect(todayY, '今日 (6,945) 高于 12/16 (6,400)').toBeLessThan(normalHighY);
    expect(normalHighY, '常规日高点未被压扁到底线').toBeLessThan(40);
    expect(normalLowY - normalHighY, '常规日保留明显波动层次').toBeGreaterThan(15);
    expect(todayY - peakY, '尖峰仅柔和高于常规高点，不形成突兀山峰').toBeLessThan(12);

    // 悬停到 12/22 仍显示真实当日新增
    const svgBox = await page.locator('#gSvg').boundingBox();
    expect(svgBox).toBeTruthy();
    const peakX = svgBox!.x + (svgBox!.width * (6 + 12 * ((320 - 16) / 13))) / 320;
    await page.mouse.move(peakX, svgBox!.y + svgBox!.height / 2);
    await expect(page.locator('#gTitle')).toHaveText('New on 12/22');
    await expect(page.locator('#gDelta')).toHaveText('+165,000');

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
    await expect(page.locator('#about .about-head h1')).toContainText('all on one page');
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
    await expect(page.locator('#ctaTotal')).not.toHaveText('Live-synced');

    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
