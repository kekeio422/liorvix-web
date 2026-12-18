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
      new RegExp(`已展示 ${FIRST_SCREEN} / 共 ${BULK_SERVER_TOTAL} 条`)
    );

    const companies = await companiesInDom(page);
    expect(new Set(companies).size, '首屏唯一公司数').toBeGreaterThanOrEqual(12);
    expect(maxPerCompany(companies), '首屏同公司最多条数').toBeLessThanOrEqual(2);
    expect(longestRun(companies), '首屏最长连续同公司段').toBeLessThanOrEqual(3);

    // 默认排序是「综合推荐」，旧 #sortMatch 已移除
    await expect(page.locator('#sortLabel'), '默认排序').toHaveText('综合推荐');
    await expect(page.locator('#sortPop [data-sort="rec"]'), '综合推荐菜单项').toHaveText('综合推荐');
    await expect(page.locator('#sortMatch'), '旧匹配度排序已移除').toHaveCount(0);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('分页：第 2 页替换为本页岗位、不重复、计数同步', async ({ page, diagnostics }) => {
    await openJobs(page);
    await expect(page.locator('#rows .job')).toHaveCount(FIRST_SCREEN);
    const firstKeys = await cardKeys(page);

    await expect(page.locator('#pager'), '底部分页').toContainText('共 66 个岗位');
    await page.locator('#pager [data-pg="2"]').click();
    await expect(page.locator('#pager .pg.on'), '当前页码').toHaveText('2');

    const cards = page.locator('#rows .job');
    await expect(cards.first(), '第 2 页有岗位卡').toBeVisible();
    await expect(page.locator('#cShown')).toHaveText(
      new RegExp(`已展示 ${FIRST_SCREEN * 2} / 共 ${BULK_SERVER_TOTAL} 条`)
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
    await expect(fold, '折叠行文案').toContainText('更多来自 Vertex Robotics（4 个岗位）');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');

    await fold.click();
    await expect(page.locator('#rows .job'), '展开后该公司的岗位数').toHaveCount(6);
    await expect(page.locator('#rows .jfold-b')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#rows .jfold-b')).toContainText('Vertex Robotics 的其他 4 个岗位');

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
    await expect(full, '截止日期').toContainText(/截止 (?:2027-)?01-15/);
    await expect(full.locator('.jspn'), 'Sponsor 明确').toContainText('Sponsor 明确');

    // 标题/公司/地点顺序：标题 → 公司 →（可选简介）→ 地点与决策信息 → 技能与操作
    const order = await full.evaluate((el) => {
      const kids = Array.from(el.querySelectorAll('.jt, .jsub, .jline, .jmeta, .jsk'));
      return kids.map((node) => node.className.split(' ')[0]);
    });
    expect(order, '旧的 .jline 行已移除').not.toContain('jline');
    expect(order.slice(0, 2), '标题与公司在最前').toEqual(['jt', 'jsub']);
    expect(order.indexOf('jmeta'), '地点信息在技能之前').toBeGreaterThan(1);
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
});
