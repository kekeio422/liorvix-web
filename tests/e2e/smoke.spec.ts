import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { VIEWS } from '../helpers/views';
import { freezeClock } from '../helpers/clock';
import { getFreePort, injectWorkspaceConfig, startMockApi, stopProcess, waitForHttp } from '../helpers/stack';

test.describe('工作台冒烟（mock 后端）', () => {
  test('首页 200、标题与 7 个导航入口（含独立诊断工作台，已合并冗余设置页，无假消息/旧选岗页）', async ({ page, baseURL, diagnostics }) => {
    const home = await page.goto(`${baseURL}/`);
    expect(home?.status(), 'GET /（首页）状态码').toBe(200);

    const response = await page.goto(`${baseURL}/app`);
    expect(response?.status(), 'GET /app（工作台）状态码').toBe(200);
    await expect(page).toHaveTitle('Liorvix · Workspace');
    await expect(page.locator('#snav .nv'), '导航项总数').toHaveCount(7);
    await expect(page.locator('#snav .nv[data-go="diag"]'), '诊断工作台导航可见').toBeVisible();
    await expect(page.locator('#v-match'), '已删除独立选岗视图').toHaveCount(0);
    await expect(page.locator('#v-set'), '已移除冗余独立设置页').toHaveCount(0);
    await expect(page.locator('#snav .nv[data-go="set"]'), '已移除冗余设置导航').toHaveCount(0);
    await expect(page.locator('#nbMsg'), '移除硬编码消息徽标').toHaveCount(0);
    await expect(page.locator('#v-me [data-soon]'), '无即将开放假开关').toHaveCount(0);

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
    // 今日新增来自 mock 的全库 stats；冻结 Date 才能固定响应里的业务日。
    await freezeClock(page);
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

    const cards = page.locator('#rows .job');
    await expect(cards, '岗位卡数量').toHaveCount(10);
    await expect(page.locator('#cTot'), '总岗位数').toHaveText('10');
    await expect(page.locator('#todayN'), '今日新增数来自全库 stats').toHaveText('27');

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

  test('今日新增数不随搜索、筛选与清空变化', async ({ page, baseURL, diagnostics }) => {
    await freezeClock(page);
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

    const today = page.locator('#todayN');
    await expect(today, '初始为全库今日新增').toHaveText('27');
    await expect(page.locator('#cTot'), '初始列表总数').toHaveText('10');

    // 搜索把列表缩到 2 条（其中有 fresh 标记的只有 1 条）。
    await page.locator('#q').fill('Northwind');
    await page.locator('#q').press('Enter');
    await expect(page.locator('#cTot'), '搜索后的列表总数').toHaveText('2');
    await expect(today, '搜索不改变今日新增').toHaveText('27');

    await page.locator('#qClear').click();
    await expect(page.locator('#cTot'), '清空搜索后的列表总数').toHaveText('10');
    await expect(today, '清空搜索不改变今日新增').toHaveText('27');

    // 再加一个地区条件并清空全部条件，数量仍然只认 stats。
    await page.locator('#fEdit').click();
    await page.locator('#fBody [data-fdim="country"][data-fv="CA"]').click();
    await page.locator('#fDone').click();
    await expect(page.locator('#fchips'), '地区条件已生效').toContainText('Canada');
    await expect(today, '地区筛选不改变今日新增').toHaveText('27');

    await page.locator('#resetAll').click();
    await expect(page.locator('#fchips'), '已清空全部条件').toContainText('No filters applied');
    await expect(page.locator('#cTot'), '清空筛选后的列表总数').toHaveText('10');
    await expect(today, '清空筛选不改变今日新增').toHaveText('27');

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('今日新增统计 401 时不跳登录、不拿列表数冒充', async ({ page, baseURL, diagnostics }) => {
    await freezeClock(page);
    await page.route('**/api/jobs/stats', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Sign in required', code: 'AUTH_REQUIRED' }),
      })
    );
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

    await expect(page.locator('#rows .job'), '岗位列表照常加载').toHaveCount(10);
    await expect(page.locator('#cTot'), '列表现有计数不受统计失败影响').toHaveText('10');
    await expect(page.locator('#todayN'), '拿不到全库统计时不显示伪造数字').toHaveText('—');
    await expect(page.locator('#todayN')).toHaveAttribute('title', /Today's (?:count|job count is) temporarily unavailable/);
    expect(new URL(page.url()).pathname, '统计接口的 401 不清走工作台').toBe('/app');
    await expect(page.locator('#authMask'), '统计请求不强制打开登录框').not.toHaveClass(/\bon\b/);

    await settle(page);
    // 这次 401 是测试故意注入的；浏览器会为网络响应记一条 console error。
    // 页面自身不得抛出未捕获异常，也不得有其它控制台错误。
    expect(diagnostics.pageErrors, '统计请求失败不产生未捕获异常').toEqual([]);
    expect(
      diagnostics.consoleErrors.filter((message) => !message.includes('401')),
      '除预期 401 外没有其它控制台错误'
    ).toEqual([]);
    expect(diagnostics.failedRequests, '401 有响应，不是请求层失败').toEqual([]);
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

  test('统计预估薪资：无官方薪资且有 salary_benchmark 时展示独立预估徽章（S10-2）', async ({ page, baseURL, diagnostics }) => {
    await freezeClock(page);
    await page.route('**/api/jobs?*', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      if (Array.isArray(json.jobs)) {
        json.jobs = json.jobs.map((row: any) =>
          String(row.id) === '1002'
            ? {
                ...row,
                salary_benchmark: {
                  sampleSize: 420,
                  currency: 'USD',
                  p25: 118000,
                  p50: 135000,
                  p75: 155000,
                  scope: 'country',
                  band: 'entry',
                  countryCode: 'US',
                },
              }
            : row
        );
      }
      await route.fulfill({ response, json });
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

    const card = page.locator('#rows .job[data-open="1002"]');
    await expect(card.locator('.jpay'), '不冒充官方薪资').toHaveCount(0);
    const est = card.locator('.jpay-est');
    await expect(est, '展示独立预估薪资胶囊').toHaveCount(1);
    await expect(est.locator('.jpay-tag'), '带明确预估角标').toContainText(/Est\.|预估|預估/);
    await expect(est, '展示紧凑 P25–P75 区间').toContainText('$118K–$155K');
    const tip = await est.getAttribute('title');
    expect(tip || '', '悬停提示包含样本量说明').toContain('420');

    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
