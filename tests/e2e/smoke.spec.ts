import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { VIEWS } from '../helpers/views';
import { freezeClock } from '../helpers/clock';
import { getFreePort, injectWorkspaceConfig, startMockApi, stopProcess, waitForHttp } from '../helpers/stack';

test.describe('工作台冒烟（mock 后端）', () => {
  test('首页 200、标题与 7 个导航入口（无假消息/假设置开关/旧选岗页）', async ({ page, baseURL, diagnostics }) => {
    const home = await page.goto(`${baseURL}/`);
    expect(home?.status(), 'GET /（首页）状态码').toBe(200);

    const response = await page.goto(`${baseURL}/app`);
    expect(response?.status(), 'GET /app（工作台）状态码').toBe(200);
    await expect(page).toHaveTitle('Liorvix · 工作台');
    await expect(page.locator('#snav .nv'), '导航项总数').toHaveCount(7);
    await expect(page.locator('#v-match'), '已删除独立选岗视图').toHaveCount(0);
    await expect(page.locator('#nbMsg'), '移除硬编码消息徽标').toHaveCount(0);
    await expect(page.locator('#v-set [data-soon]'), '移除设置页即将开放假开关').toHaveCount(0);

    for (const view of VIEWS) {
      await expect(
        page.locator(`#snav .nv[data-go="${view.id}"]`),
        `${view.label} 导航可见`
      ).toBeVisible();
    }

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('岗位列表：10 条 fixture、缺薪资与同公司重复都保留', async ({ page, baseURL, diagnostics }) => {
    // 「今日新增 2 个」依赖相对时间，冻结 Date 才能跨天稳定。
    await freezeClock(page);
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

    const cards = page.locator('#rows .job');
    await expect(cards, '岗位卡数量').toHaveCount(10);
    await expect(page.locator('#cTot'), '总岗位数').toHaveText('10');
    await expect(page.locator('#todayN'), '今日新增数').toHaveText('2');

    // 同公司两条岗位（1001 / 1004）都必须保留，不能按公司去重。
    await expect(
      page.locator('#rows .job', { hasText: 'Northwind Labs' }),
      '同公司重复岗位'
    ).toHaveCount(2);

    // 缺薪资的岗位不能编造金额：列表不渲染薪资片段，但岗位本身仍在。
    const noSalary = page.locator('#rows .job[data-open="1002"]');
    await expect(noSalary, '缺薪资岗位仍在列表').toContainText('Berlin, Germany');
    await expect(noSalary.locator('.jpay'), '缺薪资岗位不显示金额').toHaveCount(0);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('打开详情抽屉：岗位信息、缺字段隐藏、相似岗位', async ({ page, baseURL, diagnostics }) => {
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1002"]');

    await page.locator('#rows .job[data-open="1002"]').click();
    const mask = page.locator('#jobMask');
    await expect(mask, '详情抽屉打开').toHaveClass(/\bon\b/);
    await expect(page.locator('#jobDlg'), '详情加载完成').toHaveAttribute('aria-busy', 'false');

    const body = page.locator('#jobDlgBody');
    await expect(body, '岗位标题').toContainText('Data Analyst (New Grad)');
    await expect(body, '公司名').toContainText('Helio Systems');
    await expect(body, '缺截止不显示未标注').not.toContainText('未标注截止');
    await expect(body, '缺薪资不显示未公开').not.toContainText('官网未公开薪资');

    await expect(page.locator('#jdSimilar'), '相似岗位区块').toBeVisible();
    await expect(page.locator('#jdSimilar .jdsim'), '相似岗位数量').toHaveCount(6);

    await page.locator('#jobDlg [data-jdclose]').click();
    await expect(mask, '详情抽屉关闭').not.toHaveClass(/\bon\b/);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('mock API 契约：分页、详情、缺字段、收藏、积分、简历、SSE', async ({ request, baseURL }) => {
    const listResponse = await request.get(`${baseURL}/api/jobs?page=2&limit=4`);
    expect(listResponse.status(), 'GET /api/jobs 状态码').toBe(200);
    const list = await listResponse.json();
    expect(list.jobs, '第 2 页条数').toHaveLength(4);
    expect(list.pagination, '分页元数据').toMatchObject({
      offset: 4,
      limit: 4,
      returned: 4,
      total: 10,
      has_more: true,
    });
    expect(list.jobs[0].id, '第 2 页首条 id').toBe(1005);

    const search = await (await request.get(`${baseURL}/api/jobs?search=northwind`)).json();
    expect(search.jobs, '搜索命中数').toHaveLength(2);

    const detailResponse = await request.get(`${baseURL}/api/jobs/1002`);
    expect(detailResponse.status(), 'GET /api/jobs/1002 状态码').toBe(200);
    const detail = await detailResponse.json();
    expect(detail.job.valid_through, '缺截止日期').toBeNull();
    expect(detail.job.salary_range, '缺薪资').toBeNull();

    const similar = await (await request.get(`${baseURL}/api/jobs/1001/similar?limit=3`)).json();
    expect(similar.jobs, '相似岗位数量').toHaveLength(3);

    const favorites = await (await request.get(`${baseURL}/api/favorites`)).json();
    expect(
      favorites.favorites.map((item: { job_id: number }) => item.job_id),
      '预置收藏'
    ).toContain(1003);

    const credits = await (await request.get(`${baseURL}/api/credits`)).json();
    expect(credits.data.balance, '积分余额').toBe(180);

    const resumes = await (await request.get(`${baseURL}/api/resume`)).json();
    expect(resumes.resumes[0].processing_status, '简历解析状态').toBe('ready');

    const profile = await (await request.get(`${baseURL}/api/account/profile`)).json();
    expect(profile.data.email, '账户邮箱').toBe('demo@example.com');

    const recCtx = await request.get(`${baseURL}/api/jobs/recommendation-context`);
    expect(recCtx.status(), 'GET /api/jobs/recommendation-context 状态码').toBe(200);
    const recCtxJson = await recCtx.json();
    expect(recCtxJson.status, '预填上下文状态').toBe('ready');

    const recs = await request.get(`${baseURL}/api/jobs/recommendations`);
    expect(recs.status(), 'GET /api/jobs/recommendations 状态码').toBe(200);
    const recsJson = await recs.json();
    expect(recsJson.status, '为你推荐状态').toBe('ready');
    expect(recsJson.items.length, '为你推荐返回条数').toBeGreaterThan(0);

    const chat = await request.post(`${baseURL}/api/interview/chat`, { data: { answer: 'hi' } });
    expect(chat.status(), 'POST /api/interview/chat 状态码').toBe(200);
    const chatText = await chat.text();
    expect(chatText, '面试 delta 事件').toContain('"type":"delta"');
    expect(chatText, '面试 done 事件').toContain('"type":"done"');
  });

  test('WORKSPACE_CONFIG 注入：跨源直连 mock', async ({ page, baseURL, diagnostics }, testInfo) => {
    const apiOrigin = String(testInfo.config.metadata?.mockApiOrigin || 'http://127.0.0.1:5410');
    // 不改 config.js：只替换这一个响应，把 apiBase 指到 mock 后端（跨源）。
    await injectWorkspaceConfig(page, { apiBase: apiOrigin, loginBase: '' });
    const response = await page.goto(`${baseURL}/app#jobs`);
    expect(response?.status(), 'GET /app 状态码').toBe(200);

    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#rows .job'), '跨源 mock 岗位卡').toHaveCount(10);

    const configured = await page.evaluate(() => (window as any).WORKSPACE_CONFIG);
    expect(configured.apiBase, '注入的 apiBase').toBe(apiOrigin);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('助手自检：可以在任意端口启动 / 停止 mock 后端', async ({ request }) => {
    const port = await getFreePort();
    const child = startMockApi(port);
    try {
      await waitForHttp(`http://127.0.0.1:${port}/__mock/health`);
      const health = await request.get(`http://127.0.0.1:${port}/__mock/health`);
      expect(health.status(), '健康检查状态码').toBe(200);
      expect((await health.json()).jobs, '健康检查岗位数').toBe(10);
    } finally {
      await stopProcess(child);
    }

    await expect(
      waitForHttp(`http://127.0.0.1:${port}/__mock/health`, 800),
      '停止后端口不再响应'
    ).rejects.toThrow();
  });
});
