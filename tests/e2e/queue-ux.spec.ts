import path from 'node:path';
import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

let apiPort: number;
let webPort: number;
let apiProc: ReturnType<typeof startMockApi>;
let webProc: ReturnType<typeof startWorkspace>;

test.beforeAll(async () => {
  apiPort = await getFreePort();
  webPort = await getFreePort();
  apiProc = startMockApi(apiPort);
  await waitForHttp(`http://127.0.0.1:${apiPort}/__mock/health`, 20000);
  webProc = startWorkspace(webPort, `http://127.0.0.1:${apiPort}`);
  await waitForHttp(`http://127.0.0.1:${webPort}/`, 20000);
});

test.afterAll(async () => {
  await stopProcess(webProc);
  await stopProcess(apiProc);
});

function buildLegacyQueueItems(count: number, opts: { prefix: string; doneCount?: number; offCount?: number }) {
  const now = Date.now();
  const baseTs = now - 6 * 86_400_000 - 3_600_000;
  const doneCount = opts.doneCount || 0;
  const offCount = opts.offCount || 0;
  const items = [];
  const offKeys: string[] = [];

  for (let i = 1; i <= count; i++) {
    const dayOffset = i <= 3 ? 0 : i <= 6 ? 3 : 6;
    const t = Math.min(now - (count - i + 1) * 1000, baseTs + dayOffset * 86_400_000 + i * 60_000);
    const company = `Company ${String(i).padStart(2, '0')}`;
    const title = `${opts.prefix} Role #${String(i).padStart(2, '0')}`;
    const k = `${company}::${title}`;
    const isOff = i <= offCount;
    const isDone = !isOff && i <= offCount + doneCount;
    if (isOff) offKeys.push(k);
    items.push({
      k,
      s: isDone ? 'done' : 'wait',
      t,
      src: 'fav',
      jobId: String(90_000 + i),
      meta: {
        id: String(90_000 + i),
        c: company,
        i: 'C',
        title,
        city: 'San Francisco, CA, United States',
        level: 'Mid',
        ind: 'Tech',
        payText: 'USD 120K - 160K / yr',
        logo: '',
        logoFallback: '',
      },
    });
  }
  return { items, offKeys };
}

async function seedAuthedPage(page: any, payload: { ats: any[]; mock: any[]; offKeys?: string[]; theme?: 'light' | 'dark' }) {
  await page.addInitScript((p: any) => {
    localStorage.setItem('lrx_lang', 'zh-CN');
    localStorage.setItem('lrx_theme', p.theme || 'light');
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-tok-queue',
      refresh_token: 'mock-ref-queue',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-queue', email: 'queue@university.edu' },
    }));
    localStorage.setItem('lrx_app_ats', JSON.stringify(p.ats));
    localStorage.setItem('lrx_app_mock', JSON.stringify(p.mock));
    if (p.offKeys && p.offKeys.length) {
      localStorage.setItem('lrx_app_off', JSON.stringify(p.offKeys));
    }
  }, payload);

  await page.route('**/api/auth/me', (route: any) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-queue', email: 'queue@university.edu', displayName: 'Stewie', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/favorites', (route: any) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });
}

test('A2-3: ATS 队列无高度裁切可正常下滑、最新加入置顶且可一键跳转分页', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { items, offKeys } = buildLegacyQueueItems(16, { prefix: 'ATS', doneCount: 2, offCount: 2 });
  await seedAuthedPage(page, { ats: items, mock: [], offKeys, theme: 'light' });

  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await settle(page, 600);

  // 切换到「全部」视图：验证无 inline maxHeight、底部已完成/已下线区块未被 #atsBox 裁切、页面可正常下滑
  await page.locator('#atsSeg button[data-sg="all"]').click();
  await settle(page, 250);

  const metrics = await page.evaluate(() => {
    const box = document.getElementById('atsBox')!;
    const sc = document.getElementById('atsScroll')!;
    const dsec = document.getElementById('atsDsec')!;
    const osec = document.getElementById('atsOffSec')!;
    const firstTitle = document.querySelector('#atsList .qit .jt')?.textContent?.trim() || '';
    const lastPendingTitle = Array.from(document.querySelectorAll('#atsList .qit .jt')).pop()?.textContent?.trim() || '';
    const boxRect = box.getBoundingClientRect();
    const osecRect = osec.getBoundingClientRect();
    return {
      inlineMaxHeight: sc.style.maxHeight,
      overflowY: getComputedStyle(sc).overflowY,
      docScrollable: document.documentElement.scrollHeight > window.innerHeight,
      boxBottom: boxRect.bottom,
      osecBottom: osecRect.bottom,
      dsecVisible: !dsec.hidden,
      osecVisible: !osec.hidden,
      firstTitle,
      lastPendingTitle,
      moreBtnCount: document.querySelectorAll('#atsList button.dmore[data-sg="wait"]').length,
    };
  });

  expect(metrics.inlineMaxHeight).toBe('');
  expect(metrics.docScrollable).toBe(true);
  expect(metrics.dsecVisible).toBe(true);
  expect(metrics.osecVisible).toBe(true);
  expect(metrics.osecBottom).toBeLessThanOrEqual(metrics.boxBottom + 1);
  // 16 条中 #05..#16 为 12 条待优化，最新加入的 #16 必须在首位
  expect(metrics.firstTitle).toBe('ATS Role #16');
  expect(metrics.lastPendingTitle).toBe('ATS Role #07');
  expect(metrics.moreBtnCount).toBe(1);

  if (process.env.QUEUE_UX_SHOT_DIR) {
    await page.screenshot({ path: path.join(process.env.QUEUE_UX_SHOT_DIR, 'ats-all-1440-light.png'), fullPage: true });
  }

  // 点击「还有 2 条，切到待优化翻页查看」按钮应直达待优化标签并显示分页条
  await page.locator('#atsList button.dmore[data-sg="wait"]').click();
  await settle(page, 200);
  await expect(page.locator('#atsSeg button[data-sg="wait"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsPager')).toBeVisible();
  await expect(page.locator('#atsPager .cur')).toHaveText('1 / 2');

  expectCleanConsole(diagnostics);
});

test('A2-3: AI Mock 最新加入置顶、新增即时居首且分页栏严守卡片边界', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { items } = buildLegacyQueueItems(23, { prefix: 'Mock' });
  await seedAuthedPage(page, { ats: [], mock: items, theme: 'light' });

  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page, 600);

  // Page 1 必须按最新加入倒序（#23 在最前，#14 在第 10 位）
  const p1Titles = await page.locator('#mockList .qit .jt').allTextContents();
  expect(p1Titles).toHaveLength(10);
  expect(p1Titles[0].trim()).toBe('Mock Role #23');
  expect(p1Titles[9].trim()).toBe('Mock Role #14');

  // 翻到第 2 页并校验分页栏严格落在 #mockBox 内边距边界内、无水平/底部溢出
  await page.locator('#mockPager button[data-pd="1"]').click();
  await settle(page, 250);
  await expect(page.locator('#mockPager .cur')).toHaveText('2 / 3');

  const p2First = (await page.locator('#mockList .qit .jt').first().textContent())?.trim();
  expect(p2First).toBe('Mock Role #13');

  const pagerBounds = await page.evaluate(() => {
    const box = document.getElementById('mockBox')!;
    const pager = document.getElementById('mockPager')!;
    const view = document.getElementById('v-mock')!;
    const boxR = box.getBoundingClientRect();
    const pagerR = pager.getBoundingClientRect();
    const cs = getComputedStyle(pager);
    const children = Array.from(pager.querySelectorAll('span, button'));
    let minLeftInset = Infinity;
    let minRightInset = Infinity;
    let minBottomInset = Infinity;
    for (const el of children) {
      const r = el.getBoundingClientRect();
      minLeftInset = Math.min(minLeftInset, r.left - boxR.left);
      minRightInset = Math.min(minRightInset, boxR.right - r.right);
      minBottomInset = Math.min(minBottomInset, boxR.bottom - r.bottom);
    }
    return {
      padLeft: parseFloat(cs.paddingLeft),
      padRight: parseFloat(cs.paddingRight),
      padBottom: parseFloat(cs.paddingBottom),
      minLeftInset,
      minRightInset,
      minBottomInset,
      pagerWithinBox: pagerR.left >= boxR.left - 0.5 && pagerR.right <= boxR.right + 0.5 && pagerR.bottom <= boxR.bottom + 0.5,
      horizOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      viewMarginBottom: parseFloat(getComputedStyle(view).marginBottom),
    };
  });

  expect(pagerBounds.padLeft).toBeGreaterThanOrEqual(16);
  expect(pagerBounds.padRight).toBeGreaterThanOrEqual(16);
  expect(pagerBounds.padBottom).toBeGreaterThanOrEqual(12);
  expect(pagerBounds.minLeftInset).toBeGreaterThanOrEqual(16);
  expect(pagerBounds.minRightInset).toBeGreaterThanOrEqual(16);
  expect(pagerBounds.minBottomInset).toBeGreaterThanOrEqual(10);
  expect(pagerBounds.pagerWithinBox).toBe(true);
  expect(pagerBounds.horizOverflow).toBe(false);
  expect(pagerBounds.viewMarginBottom).toBeGreaterThanOrEqual(0);

  if (process.env.QUEUE_UX_SHOT_DIR) {
    await page.locator('#mockPager').scrollIntoViewIfNeeded();
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.QUEUE_UX_SHOT_DIR, 'mock-pager-1440-light.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.QUEUE_UX_SHOT_DIR, 'mock-pager-1440-dark.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }

  // 翻到第 3 页确认最旧的 #01 排在最后
  await page.locator('#mockPager button[data-pd="1"]').click();
  await settle(page, 200);
  await expect(page.locator('#mockPager .cur')).toHaveText('3 / 3');
  const p3Titles = await page.locator('#mockList .qit .jt').allTextContents();
  expect(p3Titles).toHaveLength(3);
  expect(p3Titles[2].trim()).toBe('Mock Role #01');

  // 回到岗位搜索收藏一个新岗位：再次打开 AI Mock 与 ATS 优化时，新收藏岗位必须排在第 1 页第 1 条
  await page.locator('#snav a[data-go="jobs"]').click();
  await settle(page, 500);
  const firstJobCard = page.locator('#rows .job').first();
  const savedTitle = (await firstJobCard.locator('.jt').textContent())?.trim() || '';
  expect(savedTitle.length).toBeGreaterThan(0);
  await firstJobCard.locator('button[data-save]').click();
  await settle(page, 300);

  await page.locator('#snav a[data-go="mock"]').click();
  await settle(page, 300);
  await expect(page.locator('#mockPager .cur')).toHaveText('1 / 3');
  expect((await page.locator('#mockList .qit .jt').first().textContent())?.trim()).toBe(savedTitle);

  await page.locator('#snav a[data-go="ats"]').click();
  await settle(page, 300);
  expect((await page.locator('#atsList .qit .jt').first().textContent())?.trim()).toBe(savedTitle);

  expectCleanConsole(diagnostics);
});
