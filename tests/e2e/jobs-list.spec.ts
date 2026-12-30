import type { ChildProcess } from 'node:child_process';

import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * 岗位列表 v2（P1-01/02/04）验收：20 条/页、去重、同公司 cap=2 + 折叠、交替多样性、
 * 缺字段诚实标注、390 无横向溢出。
 *
 * 数据：`tests/mock/jobs-bulk.mjs`（62 条 / 15 家公司 / 4 条完全重复），
 * 用 `MOCK_DATASET=bulk` 单独起一套「mock + 静态反代」，和默认 10 条 fixture 的
 * 冒烟/视觉基线互不影响。前端仍然走同源 /api/*（和线上同一条静态服务器 + 反代路径）。
 */

let apiPort: number;
let webPort: number;
let apiProc: ChildProcess;
let webProc: ChildProcess;

const BULK_SERVER_TOTAL = 66; // 首包 40 条分页下，未拉全前总数显示服务端 total（66）
const FIRST_SCREEN = 20;

test.beforeAll(async () => {
  apiPort = await getFreePort();
  webPort = await getFreePort();
  apiProc = startMockApi(apiPort, { MOCK_DATASET: 'bulk' });
  await waitForHttp(`http://127.0.0.1:${apiPort}/__mock/health`, 20000);
  webProc = startWorkspace(webPort, `http://127.0.0.1:${apiPort}`);
  await waitForHttp(`http://127.0.0.1:${webPort}/`, 20000);
});

test.afterAll(async () => {
  await stopProcess(webProc);
  await stopProcess(apiProc);
});

async function openJobs(page: import('@playwright/test').Page) {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();
}

/** 当前渲染出的公司序列（按 DOM 顺序）。 */
async function companiesInDom(page: import('@playwright/test').Page): Promise<string[]> {
  return page.locator('#rows .job').evaluateAll((els) =>
    els.map((el) => String(el.getAttribute('data-co') || ''))
  );
}

/** 卡片身份（公司 + 标题 + 地点）：用来判断有没有重复行。 */
async function cardKeys(page: import('@playwright/test').Page): Promise<string[]> {
  return page.locator('#rows .job').evaluateAll((els) =>
    els.map((el) => {
      const title = el.querySelector('.jt')?.textContent?.trim() || '';
      const line = el.querySelector('.jmeta')?.textContent?.trim() || '';
      return `${el.getAttribute('data-co')}|${title}|${line}`;
    })
  );
}

function longestRun(values: string[]): number {
  let best = 0;
  let run = 0;
  let prev = '';
  for (const value of values) {
    run = value === prev ? run + 1 : 1;
    prev = value;
    if (run > best) best = run;
  }
  return best;
}

function maxPerCompany(values: string[]): number {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return Math.max(0, ...counts.values());
}

test.describe('岗位列表 v2（20 条/批 · 去重 · cap=2 · 折叠）', () => {
  test('首屏 20 条：唯一公司 ≥12、单公司 ≤2、连续同公司 ≤3', async ({ page, diagnostics }) => {
    await openJobs(page);

    const cards = page.locator('#rows .job');
    await expect(cards, '首屏岗位卡数量').toHaveCount(FIRST_SCREEN);
    await expect(page.locator('#cTot'), '总数（服务端分页口径）').toHaveText(String(BULK_SERVER_TOTAL));
    await expect(page.locator('#cShown'), '已展示 / 总数标注').toHaveText(
      new RegExp(`Showing ${FIRST_SCREEN} of ${BULK_SERVER_TOTAL}`)
    );

    const companies = await companiesInDom(page);
    expect(new Set(companies).size, '首屏唯一公司数').toBeGreaterThanOrEqual(12);
    expect(maxPerCompany(companies), '首屏同公司最多条数').toBeLessThanOrEqual(2);
    expect(longestRun(companies), '首屏最长连续同公司段').toBeLessThanOrEqual(3);

    // 默认排序是「综合推荐」，旧 #sortMatch 已移除
    await expect(page.locator('#sortLabel'), '默认排序').toHaveText('Recommended');
    await expect(page.locator('#sortPop [data-sort="rec"]'), '综合推荐菜单项').toHaveText('Recommended');
    await expect(page.locator('#sortMatch'), '旧匹配度排序已移除').toHaveCount(0);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('分页：第 2 页替换为本页岗位、不重复、计数同步', async ({ page, diagnostics }) => {
    await openJobs(page);
    await expect(page.locator('#rows .job')).toHaveCount(FIRST_SCREEN);
    const firstKeys = await cardKeys(page);

    await expect(page.locator('#pager'), '底部分页').toContainText('66 roles');
    await page.locator('#pager [data-pg="2"]').click();
    await expect(page.locator('#pager .pg.on'), '当前页码').toHaveText('2');

    const cards = page.locator('#rows .job');
    await expect(cards.first(), '第 2 页有岗位卡').toBeVisible();
    await expect(page.locator('#cShown')).toHaveText(
      new RegExp(`Showing ${FIRST_SCREEN * 2} of ${BULK_SERVER_TOTAL}`)
    );

    const keys = await cardKeys(page);
    expect(keys.length, '第 2 页卡片数').toBeGreaterThan(0);
    expect(new Set(keys).size, '重复行（公司+标题+地点）').toBe(keys.length);
    expect(keys.filter((k) => firstKeys.includes(k)), '第 2 页与第 1 页不重复').toEqual([]);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('同公司 cap=2 折叠「更多来自 X」：展开后其余岗位就地出现，可收起', async ({ page, diagnostics }) => {
    await openJobs(page);

    // 收窄到一家有 6 条岗位的公司：Vertex Robotics
    await page.locator('#q').fill('Vertex');
    await expect(page.locator('#rows .job'), '折叠状态下该公司的可见条数').toHaveCount(2);

    const fold = page.locator('#rows .jfold-b');
    await expect(fold, '折叠行数量').toHaveCount(1);
    await expect(fold, '折叠行文案').toContainText('More from Vertex Robotics (4 roles)');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');

    await fold.click();
    await expect(page.locator('#rows .job'), '展开后该公司的岗位数').toHaveCount(6);
    await expect(page.locator('#rows .jfold-b')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#rows .jfold-b')).toContainText('4 other roles at Vertex Robotics');

    // 键盘可用：按钮可聚焦，Enter 收起
    await page.locator('#rows .jfold-b').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#rows .job'), '收起后回到 2 条').toHaveCount(2);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('卡片信息层级：缺字段不展示占位文案，完整字段层级清晰', async ({ page, diagnostics }) => {
    await openJobs(page);

    // job 2002：fixture 里缺薪资、valid_through、sponsorship unknown -> 不渲染空占位文案
    const missing = page.locator('#rows .job[data-open="2002"]');
    await expect(missing, '缺字段岗位仍在列表').toBeVisible();
    await expect(missing.locator('.jpay'), '缺薪资不渲染金额').toHaveCount(0);
    await expect(missing.locator('.jdl'), '缺截止不渲染截止').toHaveCount(0);
    await expect(missing.locator('.jspn'), '缺 Sponsor 不渲染徽标').toHaveCount(0);
    await expect(missing).not.toContainText('薪资未公开');
    await expect(missing).not.toContainText('截止日期未标注');
    await expect(missing).not.toContainText('Sponsor 未知');

    // 同一家公司里字段齐全的 2004：先展开折叠，薪资 / 截止 / Sponsor 都要有真值
    await page.locator('#q').fill('Vertex');
    await expect(page.locator('#rows .jfold-b')).toHaveCount(1);
    await page.locator('#rows .jfold-b').click();
    const full = page.locator('#rows .job[data-open="2004"]');
    await expect(full, '字段齐全的岗位').toBeVisible();
    await expect(full.locator('.jpay'), '薪资片段').toHaveCount(1);
    await expect(full, '截止日期').toContainText(/Closes (?:2027-)?01-15/);
    await expect(full.locator('.jspn'), 'Sponsor 明确').toContainText('Sponsors Visa');

    // 列表卡精简结构（U8-12）：左侧品牌列「放大 Logo + 下方公司名」，右侧「标题 → 决策事实 → 技能」，不再展示冗余公司简介与上市/行业/规模行
    await expect(full.locator('.jone'), '首页列表不展示公司一行简介').toHaveCount(0);
    await expect(full.locator('.jsub'), '首页列表不展示公司行业/规模元数据行').toHaveCount(0);
    await expect(full.locator('.jlst'), '首页列表不展示上市标签').toHaveCount(0);
    const brandGeo = await full.evaluate((el) => {
      const tile = el.querySelector('.jbrand .tile')?.getBoundingClientRect();
      const co = el.querySelector('.jbrand .jco')?.getBoundingClientRect();
      const main = el.querySelector('.jmain')?.getBoundingClientRect();
      return { tile, co, main };
    });
    expect(brandGeo.tile?.width ?? 0, '桌面端 Logo 放大至 >= 56px').toBeGreaterThanOrEqual(56);
    expect(brandGeo.co?.y ?? 0, '公司名位于 Logo 正下方').toBeGreaterThanOrEqual((brandGeo.tile?.y ?? 0) + (brandGeo.tile?.height ?? 0) - 1);
    expect((brandGeo.co?.x ?? 0) + (brandGeo.co?.width ?? 0), '公司名位于左侧品牌列内').toBeLessThanOrEqual((brandGeo.main?.x ?? 9999) + 1);

    const order = await full.evaluate((el) => {
      const kids = Array.from(el.querySelectorAll('.jmain .jt, .jmain .jsub, .jmain .jline, .jmain .jmeta, .jmain .jsk'));
      return kids.map((node) => node.className.split(' ')[0]);
    });
    expect(order, '旧的 .jline 行已移除').not.toContain('jline');
    expect(order[0], '右侧主列标题在最前').toBe('jt');
    expect(order.indexOf('jmeta'), '决策信息紧接标题并在技能之前').toBe(1);
    expect(order.indexOf('jsk'), '技能在 meta 之后').toBeGreaterThan(order.indexOf('jmeta'));

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('390 宽：无横向溢出，卡片可读', async ({ page, diagnostics }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openJobs(page);
    await expect(page.locator('#rows .job').first()).toBeVisible();

    const overflow = await page.evaluate(() => {
      const root = document.documentElement;
      const rows = document.getElementById('rows');
      const cards = Array.from(document.querySelectorAll('#rows .job'));
      return {
        document: root.scrollWidth - window.innerWidth,
        rows: rows ? rows.scrollWidth - rows.clientWidth : 0,
        cards: cards.map((card) => card.scrollWidth - card.clientWidth),
      };
    });
    expect(overflow.document, '页面横向溢出像素').toBeLessThanOrEqual(1);
    expect(overflow.rows, '#rows 横向溢出像素').toBeLessThanOrEqual(1);
    expect(Math.max(0, ...overflow.cards), '单卡横向溢出像素').toBeLessThanOrEqual(1);

    // 折叠行在窄屏也要在视口内
    await page.locator('#q').fill('Orchid');
    await expect(page.locator('#rows .jfold-b')).toHaveCount(1);
    const foldBox = await page.locator('#rows .jfold-b').boundingBox();
    expect(foldBox?.x ?? 0).toBeGreaterThanOrEqual(0);
    expect((foldBox?.x ?? 0) + (foldBox?.width ?? 0)).toBeLessThanOrEqual(391);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('我的收藏：不在首页 /api/jobs 分页里的已收藏岗位仍完整展示，支持搜索与取消收藏', async ({ page, diagnostics }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'liorvix.auth.session.v1',
        JSON.stringify({
          access_token: 'fav-tok-1',
          refresh_token: 'fav-ref-1',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-fav', email: 'fav@example.com' },
        }),
      );
    });
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          user: { id: 'u-fav', email: 'fav@example.com', displayName: 'Fav User', avatarUrl: null },
          hasResume: false,
          onboardingCompleted: true,
        },
      }),
    );

    const favJobs = [
      {
        id: 9901,
        title: 'SOX and Internal Audit, Corporate Accounting',
        company: 'Anthropic',
        region: 'San Francisco, CA, United States',
        country_code: 'US',
        employment_kind: '社招',
        is_active: true,
        is_closed: false,
        card_v2: {
          id: 9901,
          title: 'SOX and Internal Audit, Corporate Accounting',
          company: { name: 'Anthropic', industry: 'AI', listedStatus: 'private' },
          location: { label: 'San Francisco, CA, United States', workModel: 'hybrid' },
          employment: '社招',
          level: 'mid',
          sponsorship: { kind: 'likely', program: 'us_h1b', filings3yr: 45 },
          skills: [{ name: 'SOX' }, { name: 'Audit' }],
          postedAt: '2026-12-16T08:00:00Z',
          isActive: true,
        },
      },
      {
        id: 9902,
        title: 'Software Engineer, Agentic Developer',
        company: 'Visa',
        region: 'US - Denver, CO',
        country_code: 'US',
        employment_kind: '校招',
        is_active: true,
        is_closed: false,
        card_v2: {
          id: 9902,
          title: 'Software Engineer, Agentic Developer',
          company: { name: 'Visa', industry: 'FinTech', listedStatus: 'public' },
          location: { label: 'US - Denver, CO', workModel: 'onsite' },
          employment: '校招',
          level: 'entry',
          sponsorship: { kind: 'explicit' },
          skills: [{ name: 'TypeScript' }, { name: 'Python' }],
          postedAt: '2026-12-15T08:00:00Z',
          isActive: true,
        },
      },
    ];
    let currentFavIds = [9901, 9902];
    const deletedIds: number[] = [];

    await page.route('**/api/favorites', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        await route.fulfill({
          json: {
            favorites: currentFavIds.map((job_id) => ({ job_id, created_at: '2026-12-17T08:00:00Z' })),
            jobs: favJobs.filter((j) => currentFavIds.includes(j.id)),
          },
        });
        return;
      }
      if (method === 'DELETE') {
        const body = route.request().postDataJSON() as { job_id?: number };
        const id = Number(body?.job_id || 0);
        deletedIds.push(id);
        currentFavIds = currentFavIds.filter((x) => x !== id);
        await route.fulfill({ json: { success: true, job_id: id } });
        return;
      }
      await route.fulfill({ json: { ok: true } });
    });

    await openJobs(page);
    await page.waitForFunction(() => Boolean((window as any).LXR?.favoritesReady));

    // 切到「我的收藏」：即使 9901 / 9902 不在 /api/jobs 首页中，也应全部显示
    await page.locator('#btnFavorites').click();
    await expect(page.locator('#jempty')).toBeHidden();
    await expect(page.locator('#rows .job')).toHaveCount(2);
    await expect(page.locator('#rows .job[data-open="9901"]')).toContainText('Anthropic');
    await expect(page.locator('#rows .job[data-open="9902"]')).toContainText('Visa');

    // 在「我的收藏」里搜索关键词应实时过滤
    await page.locator('#q').fill('Visa');
    await expect(page.locator('#rows .job')).toHaveCount(1);
    await expect(page.locator('#rows .job[data-open="9902"]')).toBeVisible();
    await page.locator('#q').fill('');
    await expect(page.locator('#rows .job')).toHaveCount(2);

    // 点击爱心取消收藏 Visa（9902），应调用 DELETE /api/favorites 并立即移除
    await page.locator('#rows .job[data-open="9902"] [data-save]').click();
    await expect(page.locator('#rows .job')).toHaveCount(1);
    await expect(page.locator('#rows .job[data-open="9901"]')).toBeVisible();
    expect(deletedIds).toEqual([9902]);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('大页码跳转：直接按目标 offset 单次请求，不卡死、不循环拉取，可瞬间切回第 1 页', async ({ page, diagnostics }) => {
    const HUGE_TOTAL = 200_000;
    const LAST_PAGE = 100; // 统一最多展示前 100 页
    const seenOffsets: number[] = [];

    const makeFakePageJobs = (offset: number, count: number) =>
      Array.from({ length: count }, (_, idx) => {
        const n = offset + idx + 1;
        return {
          id: 500_000 + n,
          title: `Deep Page Role #${n}`,
          company: `DeepCo ${((n - 1) % 15) + 1}`,
          region: 'San Francisco, CA, United States',
          country_code: 'US',
          continent: 'north_america',
          direction: 'SDE',
          job_type: '校招',
          employment_kind: '校招',
          posted_at: '2026-12-18T08:00:00Z',
          card_v2: {
            id: String(500_000 + n),
            title: `Deep Page Role #${n}`,
            company: { name: `DeepCo ${((n - 1) % 15) + 1}`, industry: ['Software'] },
            location: { label: 'US - San Francisco, CA', workModel: 'hybrid' },
            employment: '校招',
            level: 'entry',
            sponsorship: { kind: 'explicit' },
            skills: [{ name: 'TypeScript' }],
            postedAt: '2026-12-18T08:00:00Z',
            isActive: true,
          },
        };
      });

    await page.addInitScript(() => {
      localStorage.setItem(
        'liorvix.auth.session.v1',
        JSON.stringify({
          access_token: 'deep-page-tok',
          refresh_token: 'deep-page-ref',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-deep', email: 'deep@example.com' },
        }),
      );
    });
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          user: { id: 'u-deep', email: 'deep@example.com', displayName: 'Deep User', avatarUrl: null },
          hasResume: false,
          onboardingCompleted: true,
        },
      }),
    );
    await page.route('**/api/jobs?*', async (route) => {
      const u = new URL(route.request().url());
      const offset = Number(u.searchParams.get('offset') || 0);
      const limit = Number(u.searchParams.get('limit') || 40);
      seenOffsets.push(offset);
      const remaining = Math.max(0, HUGE_TOTAL - offset);
      const count = Math.min(limit, remaining);
      await route.fulfill({
        json: {
          jobs: makeFakePageJobs(offset, count),
          pagination: {
            offset,
            limit,
            returned: count,
            total: HUGE_TOTAL,
            total_is_estimate: false,
            total_is_unknown: false,
            has_more: offset + count < HUGE_TOTAL,
          },
        },
      });
    });

    await openJobs(page);
    await expect(page.locator('#pager [data-pg="100"]')).toBeVisible();
    await expect(page.locator('#pager [data-pg="10000"]')).toHaveCount(0);
    seenOffsets.length = 0;

    // 1. 直接点击末页按钮 100：只能发 1 次 offset=1980 请求，立刻渲染末页卡片
    await page.locator('#pager [data-pg="100"]').click();
    await expect(page.locator('#pager .pg.on')).toHaveText(String(LAST_PAGE));
    await expect(page.locator('#rows .job').first()).toContainText('Deep Page Role #1981');
    await expect(page.locator('#cShown')).toContainText('Showing 2,000 of 200,000');
    expect(seenOffsets, '点击第 100 页应只发 1 次定向请求').toEqual([1_980]);

    // 2. 通过输入框回车跳到第 50 页：同样单次 offset=980 请求
    seenOffsets.length = 0;
    await page.locator('#pgJump').fill('50');
    await page.locator('#pgJump').press('Enter');
    await expect(page.locator('#pager .pg.on')).toHaveText('50');
    await expect(page.locator('#rows .job').first()).toContainText('Deep Page Role #981');
    expect(seenOffsets, '输入 50 回车应只发 1 次定向请求').toEqual([980]);

    // 3. 点回第 1 页：命中前端缓存，0 次额外请求，立即回到第 1 页
    seenOffsets.length = 0;
    await page.locator('#pager [data-pg="1"]').click();
    await expect(page.locator('#pager .pg.on')).toHaveText('1');
    await expect(page.locator('#rows .job').first()).toContainText('Deep Page Role #1');
    expect(seenOffsets, '回到第 1 页应命中缓存，不发新请求').toEqual([]);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('筛选后切换「最新发布」：请求服务端 sort=posted、严格按发布时间倒序（缺时间沉底）并保持跨页与刷新一致', async ({ page, diagnostics }) => {
    const requests: Array<{ sort: string; sponsorship: string; search: string; offset: number }> = [];

    const makeTimedJob = (id: number, company: string, title: string, postedAt: string | null) => ({
      id,
      title,
      company,
      region: 'San Francisco, CA, United States',
      country_code: 'US',
      employment_kind: '校招',
      sponsorship: 'yes',
      is_active: true,
      is_closed: false,
      posted_at: postedAt,
      first_seen_at: postedAt,
      card_v2: {
        id: String(id),
        title,
        company: { name: company, industry: 'Tech', listedStatus: 'private' },
        location: { label: 'San Francisco, CA, United States', workModel: 'remote' },
        employment: '校招',
        level: 'entry',
        sponsorship: { kind: 'explicit' },
        skills: [{ name: 'TypeScript' }],
        postedAt,
        isActive: true,
      },
    });

    // 模拟真实线上场景：默认按入库顺序（relevance）返回一批较旧岗位 + 一条缺发布时间岗位；
    // 只有带 sort=posted 时，服务端才返回按 posted_at DESC NULLS LAST 排好序的最新岗位。
    const baseMs = Date.parse('2026-12-22T08:00:00Z');
    const defaultSlice = [
      makeTimedJob(5001, 'OldBatch Alpha', 'Stale Role 4 Months Ago', '2026-08-20T10:00:00Z'),
      makeTimedJob(5002, 'OldBatch Beta', 'Missing Date Role', null),
      makeTimedJob(5003, 'OldBatch Gamma', 'Stale Role 2 Weeks Ago', '2026-12-08T10:00:00Z'),
    ];
    const newestAll = [
      ...Array.from({ length: 45 }, (_, idx) =>
        makeTimedJob(
          6000 + idx,
          `FreshCo ${idx + 1}`,
          `Fresh Role #${idx + 1}`,
          new Date(baseMs - (idx + 1) * 15 * 60_000).toISOString(),
        ),
      ),
      makeTimedJob(6999, 'UnknownTime Co', 'Missing Date Should Be Last', null),
    ];

    await page.addInitScript(() => {
      localStorage.setItem(
        'liorvix.auth.session.v1',
        JSON.stringify({
          access_token: 'sort-tok-1',
          refresh_token: 'sort-ref-1',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-sort', email: 'sort@example.com' },
        }),
      );
    });
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          user: { id: 'u-sort', email: 'sort@example.com', displayName: 'Sort User', avatarUrl: null },
          hasResume: false,
          onboardingCompleted: true,
        },
      }),
    );
    await page.route('**/api/jobs?*', async (route) => {
      const u = new URL(route.request().url());
      const sort = u.searchParams.get('sort') || '';
      const sponsorship = u.searchParams.get('sponsorship') || '';
      const search = u.searchParams.get('search') || '';
      const offset = Number(u.searchParams.get('offset') || 0);
      const limit = Number(u.searchParams.get('limit') || 40);
      requests.push({ sort, sponsorship, search, offset });

      const pool = sort === 'posted' ? newestAll : defaultSlice;
      const slice = pool.slice(offset, offset + limit);
      await route.fulfill({
        json: {
          jobs: slice,
          pagination: {
            offset,
            limit,
            returned: slice.length,
            total: pool.length,
            total_is_estimate: false,
            total_is_unknown: false,
            has_more: offset + slice.length < pool.length,
          },
        },
      });
    });

    await openJobs(page);

    // 1. 先加筛选条件（签证友好 -> sponsorship=supported）
    requests.length = 0;
    await page.locator('#visaFriendly').click();
    await expect(page.locator('#rows .job').first()).toContainText('Stale Role');
    expect(requests.some((r) => r.sponsorship === 'supported' && r.sort === '')).toBe(true);

    // 2. 筛选后点击排序 -> 「最新发布」：必须带 sponsorship=supported & sort=posted 请求服务端
    requests.length = 0;
    await page.locator('#sortBtn').click();
    await page.locator('#sortPop [data-sort="new"]').click();
    await expect(page.locator('#sortLabel')).toHaveText('Most Recent');
    await expect(page.locator('#rows .job').first()).toContainText('Fresh Role #1');
    expect(requests.some((r) => r.sponsorship === 'supported' && r.sort === 'posted' && r.offset === 0)).toBe(true);

    // 验证第 1 页严格按发布时间倒序（#1 -> #2 -> #3 ...）
    const page1Ids = await page.locator('#rows .job').evaluateAll((els) =>
      els.map((el) => Number(el.getAttribute('data-open') || 0)),
    );
    expect(page1Ids.slice(0, 5)).toEqual([6000, 6001, 6002, 6003, 6004]);

    // 3. 跳到第 3 页（触发服务端 fetchPage）：必须携带 sort=posted，且缺时间岗位排在最后而非第一
    requests.length = 0;
    await page.locator('#pager [data-pg="3"]').click();
    await expect(page.locator('#pager .pg.on')).toHaveText('3');
    await expect(page.locator('#rows .job').first()).toContainText('Fresh Role #41');
    await expect(page.locator('#rows .job').last()).toContainText('Missing Date Should Be Last');
    expect(requests.some((r) => r.sponsorship === 'supported' && r.sort === 'posted' && r.offset === 40)).toBe(true);

    // 4. 在「最新发布」状态下再叠加搜索筛选：请求继续保留 sort=posted
    requests.length = 0;
    await page.locator('#q').fill('Fresh');
    await page.locator('#q').press('Enter');
    await expect(page.locator('#rows .job').first()).toContainText('Fresh Role #1');
    expect(requests.some((r) => r.search === 'Fresh' && r.sponsorship === 'supported' && r.sort === 'posted')).toBe(true);

    // 5. 切回「综合推荐」：必须重新请求服务端并去掉 sort=posted
    requests.length = 0;
    await page.locator('#sortBtn').click();
    await page.locator('#sortPop [data-sort="rec"]').click();
    await expect(page.locator('#sortLabel')).toHaveText('Recommended');
    await expect(page.locator('#rows .job').first()).toContainText('OldBatch');
    expect(requests.some((r) => r.sort === '')).toBe(true);

    // 6. 再次切回「最新发布」并刷新页面：重载后自动按 sort=posted 拉取最新岗位
    await page.locator('#sortBtn').click();
    await page.locator('#sortPop [data-sort="new"]').click();
    await expect(page.locator('#rows .job').first()).toContainText('Fresh Role #1');

    requests.length = 0;
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#sortLabel')).toHaveText('Most Recent');
    await expect(page.locator('#rows .job').first()).toContainText('Fresh Role #1');
    expect(requests.some((r) => r.sort === 'posted')).toBe(true);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('搜索联想下拉：输入公司名弹出精准直达建议，点击与键盘选择均触发搜索且可 Esc 关闭', async ({ page, diagnostics }) => {
    const searchReqs: string[] = [];
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.pathname === '/api/jobs' && u.searchParams.get('search')) {
        searchReqs.push(u.searchParams.get('search') || '');
      }
    });

    await openJobs(page);
    const input = page.locator('#q');
    await input.click();
    await input.fill('Vertex');

    const pop = page.locator('#qSuggest');
    await expect(pop).toBeVisible();
    await expect(pop.locator('.ss-hd').first()).toContainText('Companies');
    const firstOpt = pop.locator('.ss-item').first();
    await expect(firstOpt).toContainText('Vertex Robotics');

    // Esc closes the dropdown
    await input.press('Escape');
    await expect(pop).toBeHidden();

    // Typing again opens dropdown; ArrowDown + Enter selects suggestion and runs search
    await input.fill('Northwind');
    await expect(pop).toBeVisible();
    await input.press('ArrowDown');
    await expect(pop.locator('.ss-item.is-active').first()).toContainText('Northwind Labs');
    await input.press('Enter');
    await expect(pop).toBeHidden();
    await expect(input).toHaveValue('Northwind Labs');
    await expect.poll(() => searchReqs.includes('Northwind Labs')).toBe(true);

    // Clicking a suggestion picks it cleanly
    await input.fill('London');
    await expect(pop).toBeVisible();
    await pop.locator('.ss-item', { hasText: 'London' }).first().click();
    await expect(pop).toBeHidden();
    await expect(input).toHaveValue('London');
    await expect.poll(() => searchReqs.includes('London')).toBe(true);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('岗位详情收藏：弱网慢响应下 0ms 即时切换已收藏、连点合并去重且服务端失败自动回滚', async ({ page, diagnostics }) => {
    const calls: Array<{ method: string; jobId: number }> = [];
    let getFavCount = 0;
    let releaseFirstPost: (() => void) | null = null;
    let failNextPost = false;

    await page.route('**/api/favorites', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        getFavCount += 1;
        await route.fulfill({ json: { favorites: [], jobs: [] } });
        return;
      }
      const body = route.request().postDataJSON() as { job_id?: number };
      const jobId = Number(body?.job_id || 0);
      calls.push({ method, jobId });

      if (method === 'POST' && failNextPost) {
        failNextPost = false;
        await new Promise((r) => setTimeout(r, 120));
        await route.fulfill({ status: 502, json: { error: 'Temporary upstream failure' } });
        return;
      }

      if (method === 'POST' && calls.length === 1) {
        await new Promise<void>((resolve) => { releaseFirstPost = resolve; });
        await route.fulfill({ status: 201, json: { favorite: { id: 1, job_id: jobId, created_at: '2026-12-25T08:00:00Z' } } });
        return;
      }

      if (method === 'DELETE') {
        await route.fulfill({ json: { success: true, job_id: jobId } });
        return;
      }

      await route.fulfill({ status: 201, json: { favorite: { id: 2, job_id: jobId, created_at: '2026-12-25T08:00:01Z' } } });
    });

    await openJobs(page);
    await page.waitForFunction(() => Boolean((window as any).LXR?.favoritesReady));
    const initialGetFavs = getFavCount;

    // 打开第一个岗位详情抽屉
    const firstCard = page.locator('#rows .job').first();
    const firstId = await firstCard.getAttribute('data-open');
    expect(firstId).toBeTruthy();
    await firstCard.click();
    await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');

    const saveBtn = page.locator('#jobDlg [data-jdsave]');
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'false');

    // 1) POST /api/favorites 故意挂起未返回时，点击收藏必须 0ms 立即变为「已收藏」
    await saveBtn.click();
    await expect(saveBtn).toHaveClass(/\bon\b/, { timeout: 300 });
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`#rows .job[data-open="${firstId}"] [data-save]`)).toHaveClass(/\bon\b/);
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).toEqual({ method: 'POST', jobId: Number(firstId) });

    // 2) 在首个 POST 仍在途时快速连点「取消 → 再收藏」：UI 每次即时响应，但不会并发打出重复请求
    await saveBtn.click();
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'false', { timeout: 300 });
    await saveBtn.click();
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'true', { timeout: 300 });
    expect(calls).toEqual([{ method: 'POST', jobId: Number(firstId) }]);

    // 放行首个 POST：最终意图已与服务端一致，无需额外请求，也不触发多余 GET /api/favorites
    expect(releaseFirstPost).not.toBeNull();
    releaseFirstPost!();
    await page.waitForTimeout(120);
    expect(calls).toEqual([{ method: 'POST', jobId: Number(firstId) }]);
    expect(getFavCount).toBe(initialGetFavs);
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'true');

    // 3) 正常取消收藏，确认发送 DELETE 且即时切换
    await saveBtn.click();
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'false', { timeout: 300 });
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1]).toEqual({ method: 'DELETE', jobId: Number(firstId) });

    // 4) 服务端返回 502（真实同步失败）时：先 0ms 响应，接口报错后自动无损回滚到未收藏
    failNextPost = true;
    await saveBtn.click();
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'true', { timeout: 300 });
    await expect(saveBtn).toHaveAttribute('aria-pressed', 'false', { timeout: 1500 });
    await expect(page.locator(`#rows .job[data-open="${firstId}"] [data-save]`)).not.toHaveClass(/\bon\b/);

    await settle(page);
    expect(diagnostics.pageErrors).toEqual([]);
    expect(diagnostics.failedRequests).toEqual([]);
    expect(diagnostics.consoleErrors.filter((m) => !/\b502\b/.test(m))).toEqual([]);
  });

  test('收藏按钮隔离与对齐（S11-2）：点一个岗位的收藏不引起其他卡片重绘/爱心跳动，且中英文下爱心横坐标 0 偏移', async ({ page, diagnostics }) => {
    for (const lang of ['zh-CN', 'en'] as const) {
      await page.addInitScript((l) => {
        try { localStorage.setItem('lrx_lang', l); } catch {}
      }, lang);
      await openJobs(page);
      await page.waitForFunction(() => Boolean((window as any).LXR?.favoritesReady));

      const cards = page.locator('#rows .job');
      const card0 = cards.nth(0);
      const card1 = cards.nth(1);
      const heart0 = card0.locator('button[data-save]');
      const heart1 = card1.locator('button[data-save]');
      await expect(heart0).toBeVisible();
      await expect(heart1).toBeVisible();

      // Ensure both start unsaved
      if (await heart0.evaluate((el) => el.classList.contains('on'))) await heart0.click();
      if (await heart1.evaluate((el) => el.classList.contains('on'))) await heart1.click();
      await expect(heart0).not.toHaveClass(/\bon\b/);
      await expect(heart1).not.toHaveClass(/\bon\b/);

      // Record initial horizontal alignment of both hearts
      const x0Before = (await heart0.boundingBox())!.x;
      const x1Before = (await heart1.boundingBox())!.x;
      expect(Math.abs(x0Before - x1Before)).toBeLessThanOrEqual(0.5);

      // Save card 0 -> card 0 heart turns on and stays in the exact same horizontal column
      await heart0.click();
      await expect(heart0).toHaveClass(/\bon\b/);
      await expect(card0).toHaveClass(/\bis-saved\b/);
      // Wait for card 0's own pop animation to finish & clean up
      await page.waitForTimeout(380);
      await expect(heart0).not.toHaveClass(/\bis-pop\b/);

      const x0After = (await heart0.boundingBox())!.x;
      const x1BesideSaved = (await heart1.boundingBox())!.x;
      expect(Math.abs(x0After - x0Before)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(x0After - x1BesideSaved)).toBeLessThanOrEqual(0.5);

      // Capture exact DOM references on card 0 and listen for heartPop animations on #rows
      const key0 = await heart0.getAttribute('data-save');
      const key1 = await heart1.getAttribute('data-save');
      await page.evaluate(() => {
        const c0 = document.querySelectorAll('#rows .job')[0];
        const h0 = c0?.querySelector('button[data-save]') || null;
        (window as any).__s11Card0 = c0;
        (window as any).__s11Heart0 = h0;
        (window as any).__s11PoppedKeys = [];
        document.getElementById('rows')?.addEventListener('animationstart', (ev) => {
          if (ev.animationName === 'heartPop') {
            const btn = (ev.target as HTMLElement | null)?.closest('button[data-save]') as HTMLElement | null;
            (window as any).__s11PoppedKeys.push(btn?.dataset.save || 'unknown');
          }
        }, true);
      });

      // Save card 1: card 0 must NOT be remounted and must NOT play heartPop
      await heart1.click();
      await expect(heart1).toHaveClass(/\bon\b/);
      // Even mid-pop animation, card 1's centerX stays anchored in the exact same column
      const box1Mid = (await heart1.boundingBox())!;
      expect(Math.abs((box1Mid.x + box1Mid.width / 2) - (x1Before + 13.5))).toBeLessThanOrEqual(1);

      const afterSave1 = await page.evaluate(() => {
        const c0 = document.querySelectorAll('#rows .job')[0];
        const h0 = c0?.querySelector('button[data-save]') || null;
        return {
          sameCard0: c0 === (window as any).__s11Card0,
          sameHeart0: h0 === (window as any).__s11Heart0,
          heart0HasPop: Boolean(h0?.classList.contains('is-pop')),
          poppedKeys: ((window as any).__s11PoppedKeys || []).slice(),
        };
      });
      expect(afterSave1.sameCard0).toBe(true);
      expect(afterSave1.sameHeart0).toBe(true);
      expect(afterSave1.heart0HasPop).toBe(false);
      expect(afterSave1.poppedKeys).not.toContain(key0);
      expect(afterSave1.poppedKeys).toContain(key1);

      // Once card 1's pop settles, its exact left edge aligns 0px with before and with card 0
      await expect(heart1).not.toHaveClass(/\bis-pop\b/, { timeout: 1000 });
      const x1After = (await heart1.boundingBox())!.x;
      expect(Math.abs(x1After - x1Before)).toBeLessThanOrEqual(0.5);

      // Unsave card 1: card 0 must STILL stay mounted & not pop, and card 1 heart stays aligned
      await page.evaluate(() => { (window as any).__s11PoppedKeys = []; });
      await heart1.click();
      await expect(heart1).not.toHaveClass(/\bon\b/);
      const x1Unsaved = (await heart1.boundingBox())!.x;
      expect(Math.abs(x1Unsaved - x1Before)).toBeLessThanOrEqual(0.5);

      const afterUnsave1 = await page.evaluate(() => {
        const c0 = document.querySelectorAll('#rows .job')[0];
        const h0 = c0?.querySelector('button[data-save]') || null;
        return {
          sameCard0: c0 === (window as any).__s11Card0,
          sameHeart0: h0 === (window as any).__s11Heart0,
          poppedKeys: ((window as any).__s11PoppedKeys || []).slice(),
        };
      });
      expect(afterUnsave1.sameCard0).toBe(true);
      expect(afterUnsave1.sameHeart0).toBe(true);
      expect(afterUnsave1.poppedKeys).toEqual([]);

      // Clean up card 0
      await heart0.click();
      await expect(heart0).not.toHaveClass(/\bon\b/);
    }

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('Stage U8-16 · 分页末页对齐服务端可浏览上限（100页），点末页直接成功且超限跳页不报错', async ({ page, diagnostics }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lrx_lang', 'zh-CN');
      localStorage.setItem(
        'liorvix.auth.session.v1',
        JSON.stringify({
          access_token: 'u816-tok-1',
          refresh_token: 'u816-ref-1',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-u816', email: 'u816@example.com' },
        }),
      );
    });
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          user: { id: 'u-u816', email: 'u816@example.com', display_name: 'Tester' },
        },
      }),
    );

    const requestedOffsets: number[] = [];
    await page.route('**/api/jobs?*', (route) => {
      const url = new URL(route.request().url());
      const offset = Number(url.searchParams.get('offset') || '0');
      requestedOffsets.push(offset);
      if (offset > 2000) {
        return route.fulfill({
          status: 400,
          json: {
            error: '单次筛选最多浏览前 2,000 条岗位，请使用国家、专精或关键词条件缩小范围',
            code: 'INVALID_PAGE',
            max_offset: 2000,
            max_browsable: 2000,
          },
        });
      }
      const mkJob = (idx: number) => ({
        id: 90000 + offset + idx,
        title: `Software Engineer #${offset + idx + 1}`,
        company: `Employer ${(idx % 12) + 1}`,
        region: 'New York, NY, US',
        country_code: 'US',
        direction: 'SDE',
        employment_kind: '社招',
        posted_at: '2026-12-30T06:00:00Z',
        first_seen_at: '2026-12-30T06:00:00Z',
        card_v2: {
          id: 90000 + offset + idx,
          title: `Software Engineer #${offset + idx + 1}`,
          company: `Employer ${(idx % 12) + 1}`,
          location: 'New York, NY',
          employment: '社招',
          work_model: 'Hybrid',
          skills: ['TypeScript'],
          company_meta: { name: `Employer ${(idx % 12) + 1}` },
        },
      });
      return route.fulfill({
        json: {
          jobs: Array.from({ length: 20 }, (_, i) => mkJob(i)),
          pagination: {
            offset,
            limit: 40,
            returned: 20,
            total: 540000,
            total_is_estimate: false,
            has_more: offset < 1980,
            max_offset: 2000,
            max_browsable: 2000,
          },
        },
      });
    });

    await openJobs(page);
    await expect(page.locator('#rows .job')).toHaveCount(20);
    // 顶部总数仍诚实展示全库 540,000，分页器只显示最多 100 页，不渲染多余页数提示
    await expect(page.locator('#cTot')).toContainText('540,000');
    const lastPageBtn = page.locator('#pager button[data-pg]').filter({ hasText: /^\d+$/ }).last();
    await expect(lastPageBtn).toHaveText('100');
    await expect(page.locator('#pager .pgcap')).toHaveCount(0);

    // 直接点击最右边的 [100] 页码按钮：应直接请求 offset=1980 并成功渲染，不提示失败
    await lastPageBtn.click();
    await expect(page.locator('#rows .job').first()).toContainText('Software Engineer #1981');
    await expect(page.locator('#pager button[data-pg="100"]')).toHaveClass(/\bon\b/);
    expect(requestedOffsets).toContain(1980);
    expect(requestedOffsets.every((o) => o <= 2000)).toBe(true);

    // 在跳页框手动输入超限页码 500：不发 offset>2000 请求，给出友好提示
    await page.locator('#pgJump').fill('500');
    await page.locator('#pgGo').click();
    await expect(page.locator('#toast')).toContainText('100');
    expect(requestedOffsets.every((o) => o <= 2000)).toBe(true);

    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
