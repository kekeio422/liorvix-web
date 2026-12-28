import path from 'node:path';
import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

let apiPort: number;
let webPort: number;
let apiProc: ReturnType<typeof startMockApi>;
let webProc: ReturnType<typeof startWorkspace>;

const LOGO_COLORS = ['#0B3D2E', '#1D4ED8', '#B91C1C', '#0F172A', '#7C3AED', '#0E7490'];

function makeLogoDataUrl(idx: number) {
  const fill = LOGO_COLORS[idx % LOGO_COLORS.length];
  const label = `C${idx}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="${fill}"/><text x="20" y="25" text-anchor="middle" font-family="Arial" font-size="13" font-weight="700" fill="#fff">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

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
        logo: makeLogoDataUrl(i),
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

async function inspectQueuePagerAndLogos(page: any, boxId: string, pagerId: string) {
  return page.evaluate(({ bId, pId }: { bId: string; pId: string }) => {
    const box = document.getElementById(bId)!;
    const pager = document.getElementById(pId)!;
    const lastRow = Array.from(box.querySelectorAll('.qit')).pop() as HTMLElement | undefined;
    const firstTile = box.querySelector('.qit .tile') as HTMLElement | null;
    const firstImg = box.querySelector('.qit .tile .timg') as HTMLElement | null;
    const boxR = box.getBoundingClientRect();
    const pagerR = pager.getBoundingClientRect();
    const lastRowR = lastRow ? lastRow.getBoundingClientRect() : null;
    const cs = getComputedStyle(pager);
    const tileCs = firstTile ? getComputedStyle(firstTile) : null;
    const imgCs = firstImg ? getComputedStyle(firstImg) : null;
    const children = Array.from(pager.querySelectorAll('.qpg-meta, .qbtns, button'));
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
      lastRowAbovePager: lastRowR ? lastRowR.bottom <= pagerR.top + 1 : true,
      tileBorderWidth: tileCs ? parseFloat(tileCs.borderTopWidth) : -1,
      tileBoxShadow: tileCs ? tileCs.boxShadow : '',
      imgBorderWidth: imgCs ? parseFloat(imgCs.borderTopWidth) : -1,
      horizOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  }, { bId: boxId, pId: pagerId });
}

test('A2-3: ATS 队列无边框 Logo、无遮挡可下滑、最新置顶且统一分页栏不越界', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { items, offKeys } = buildLegacyQueueItems(24, { prefix: 'ATS', doneCount: 2, offCount: 2 });
  await seedAuthedPage(page, { ats: items, mock: [], offKeys, theme: 'light' });

  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await settle(page, 600);

  // 默认「待优化」（20 条，2 页）：校验最后一行不被分页栏遮挡 + Logo 零边框 + 统一分页栏
  await expect(page.locator('#atsPager .qpg-range')).toHaveText('1–10');
  await expect(page.locator('#atsPager .qpg-num.on')).toHaveText('1');
  const atsMetrics = await inspectQueuePagerAndLogos(page, 'atsBox', 'atsPager');
  expect(atsMetrics.lastRowAbovePager).toBe(true);
  expect(atsMetrics.tileBorderWidth).toBe(0);
  expect(atsMetrics.tileBoxShadow).toBe('none');
  expect(atsMetrics.imgBorderWidth).toBe(0);
  expect(atsMetrics.padLeft).toBeGreaterThanOrEqual(16);
  expect(atsMetrics.padRight).toBeGreaterThanOrEqual(16);
  expect(atsMetrics.padBottom).toBeGreaterThanOrEqual(14);
  expect(atsMetrics.minLeftInset).toBeGreaterThanOrEqual(16);
  expect(atsMetrics.minRightInset).toBeGreaterThanOrEqual(16);
  expect(atsMetrics.minBottomInset).toBeGreaterThanOrEqual(12);
  expect(atsMetrics.pagerWithinBox).toBe(true);
  expect(atsMetrics.horizOverflow).toBe(false);

  if (process.env.QUEUE_UX_SHOT_DIR) {
    await page.locator('#atsPager').scrollIntoViewIfNeeded();
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.QUEUE_UX_SHOT_DIR, 'ats-wait-1440-light.png') });
  }

  // 直接点击页码 2 切换分页
  await page.locator('#atsPager .qpg-num[data-p="2"]').click();
  await settle(page, 200);
  await expect(page.locator('#atsPager .qpg-range')).toHaveText('11–20');
  await expect(page.locator('#atsPager .qpg-num.on')).toHaveText('2');

  // 切换到「全部」视图：验证无 inline maxHeight、底部已完成/已下线区块未被裁切、最新加入置顶
  await page.locator('#atsSeg button[data-sg="all"]').click();
  await settle(page, 250);

  const allMetrics = await page.evaluate(() => {
    const box = document.getElementById('atsBox')!;
    const sc = document.getElementById('atsScroll')!;
    const osec = document.getElementById('atsOffSec')!;
    return {
      inlineMaxHeight: sc.style.maxHeight,
      docScrollable: document.documentElement.scrollHeight > window.innerHeight,
      osecBottom: osec.getBoundingClientRect().bottom,
      boxBottom: box.getBoundingClientRect().bottom,
      firstTitle: document.querySelector('#atsList .qit .jt')?.textContent?.trim() || '',
    };
  });
  expect(allMetrics.inlineMaxHeight).toBe('');
  expect(allMetrics.docScrollable).toBe(true);
  expect(allMetrics.osecBottom).toBeLessThanOrEqual(allMetrics.boxBottom + 1);
  expect(allMetrics.firstTitle).toBe('ATS Role #24');

  // 点击「还有 10 条...」按钮直达待优化分页视图
  await page.locator('#atsList button.dmore[data-sg="wait"]').click();
  await settle(page, 200);
  await expect(page.locator('#atsSeg button[data-sg="wait"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsPager')).toBeVisible();

  expectCleanConsole(diagnostics);
});

test('A2-3: AI Mock 无边框 Logo、最新加入置顶、新增居首与统一分页栏边界校验', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { items } = buildLegacyQueueItems(23, { prefix: 'Mock' });
  await seedAuthedPage(page, { ats: [], mock: items, theme: 'light' });

  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page, 600);

  // Page 1 按最新加入倒序（#23 在最前，#14 在第 10 位）
  const p1Titles = await page.locator('#mockList .qit .jt').allTextContents();
  expect(p1Titles).toHaveLength(10);
  expect(p1Titles[0].trim()).toBe('Mock Role #23');
  expect(p1Titles[9].trim()).toBe('Mock Role #14');
  await expect(page.locator('#mockPager .qpg-range')).toHaveText('1–10');
  await expect(page.locator('#mockPager .qpg-num.on')).toHaveText('1');

  // 点击页码 2 并校验无边框 Logo + 统一分页栏严格落在卡片边界内
  await page.locator('#mockPager .qpg-num[data-p="2"]').click();
  await settle(page, 250);
  await expect(page.locator('#mockPager .qpg-range')).toHaveText('11–20');
  await expect(page.locator('#mockPager .qpg-num.on')).toHaveText('2');
  expect((await page.locator('#mockList .qit .jt').first().textContent())?.trim()).toBe('Mock Role #13');

  const mockMetrics = await inspectQueuePagerAndLogos(page, 'mockBox', 'mockPager');
  expect(mockMetrics.lastRowAbovePager).toBe(true);
  expect(mockMetrics.tileBorderWidth).toBe(0);
  expect(mockMetrics.tileBoxShadow).toBe('none');
  expect(mockMetrics.imgBorderWidth).toBe(0);
  expect(mockMetrics.padLeft).toBeGreaterThanOrEqual(16);
  expect(mockMetrics.padRight).toBeGreaterThanOrEqual(16);
  expect(mockMetrics.padBottom).toBeGreaterThanOrEqual(14);
  expect(mockMetrics.minLeftInset).toBeGreaterThanOrEqual(16);
  expect(mockMetrics.minRightInset).toBeGreaterThanOrEqual(16);
  expect(mockMetrics.minBottomInset).toBeGreaterThanOrEqual(12);
  expect(mockMetrics.pagerWithinBox).toBe(true);
  expect(mockMetrics.horizOverflow).toBe(false);

  if (process.env.QUEUE_UX_SHOT_DIR) {
    await page.locator('#mockPager').scrollIntoViewIfNeeded();
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.QUEUE_UX_SHOT_DIR, 'mock-pager-v2-1440-light.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.QUEUE_UX_SHOT_DIR, 'mock-pager-v2-1440-dark.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }

  // 点击「下一页」进入第 3 页，确认最旧的 #01 排在最后
  await page.locator('#mockPager button[data-pd="1"]').click();
  await settle(page, 200);
  await expect(page.locator('#mockPager .qpg-range')).toHaveText('21–23');
  await expect(page.locator('#mockPager .qpg-num.on')).toHaveText('3');
  const p3Titles = await page.locator('#mockList .qit .jt').allTextContents();
  expect(p3Titles).toHaveLength(3);
  expect(p3Titles[2].trim()).toBe('Mock Role #01');

  // 回到岗位搜索收藏一个新岗位：AI Mock 与 ATS 优化均自动回第 1 页且新岗位居首
  await page.locator('#snav a[data-go="jobs"]').click();
  await settle(page, 500);
  const firstJobCard = page.locator('#rows .job').first();
  const savedTitle = (await firstJobCard.locator('.jt').textContent())?.trim() || '';
  expect(savedTitle.length).toBeGreaterThan(0);
  await firstJobCard.locator('button[data-save]').click();
  await settle(page, 300);

  await page.locator('#snav a[data-go="mock"]').click();
  await settle(page, 300);
  await expect(page.locator('#mockPager .qpg-num.on')).toHaveText('1');
  expect((await page.locator('#mockList .qit .jt').first().textContent())?.trim()).toBe(savedTitle);

  await page.locator('#snav a[data-go="ats"]').click();
  await settle(page, 300);
  expect((await page.locator('#atsList .qit .jt').first().textContent())?.trim()).toBe(savedTitle);

  expectCleanConsole(diagnostics);
});
