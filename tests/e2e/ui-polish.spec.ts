import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * UI & 交互体验回归验收：
 *   1. 搜索框聚焦时不出现内部方形边框（outlineStyle === 'none'），输入显示清空按钮 ×，点「搜索」按钮可触发检索
 *   2. 初次加载完成后，window focus 与多轮异步桥接事件不再把 #rows 整块销毁重建导致闪烁
 *   3. 左下角个人中心整卡（头像 / 用户名区域）都可直接点击跳转到「个人信息」视图并亮起激活态
 */

let apiPort: number;
let webPort: number;
let apiProc: ReturnType<typeof startMockApi>;
let webProc: ReturnType<typeof startWorkspace>;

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

test('搜索框无内部方框、带清空与搜索按钮，点击左下角用户卡片直达个人中心', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  const qInput = page.locator('#q');
  const qClear = page.locator('#qClear');
  const qGo = page.locator('#qGo');

  await expect(qClear).toBeHidden();
  await expect(qGo).toBeVisible();

  // 键盘聚焦时 input 本体不能有内部方框 outline（由外层 .search:focus-within 负责聚焦态）
  await qInput.focus();
  const inputOutline = await qInput.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(inputOutline, '搜索框内部 input 不应画方框 outline').toBe('none');

  // 输入关键词：显示清空按钮，点击「搜索」按钮立即触发搜索
  await qInput.fill('Vertex');
  await expect(qClear).toBeVisible();
  await qGo.click();
  await expect(page.locator('#rows .job').first()).toContainText('Vertex Robotics');

  // 点击清空按钮：复位搜索框并恢复列表
  await qClear.click();
  await expect(qInput).toHaveValue('');
  await expect(qClear).toBeHidden();
  await expect(page.locator('#rows .job').first()).toBeVisible();

  // 点击左下角用户卡用户名区域（而非仅右箭头）即可跳转个人中心
  await page.locator('.suser .nm').click();
  await expect(page.locator('#v-me')).toHaveClass(/\bon\b/);
  await expect(page.locator('.suser')).toHaveClass(/\bon\b/);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('刷新加载与窗口重新聚焦时 #rows 不重复销毁重建闪烁', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();
  await page.waitForTimeout(350);

  // 列表稳定后应该已经标记 rows-settled
  await expect(page.locator('#rows')).toHaveClass(/\brows-settled\b/);

  // 监测 window focus 与 visibilitychange 事件期间 #rows 是否被重建
  await page.evaluate(() => {
    const rows = document.getElementById('rows');
    (window as any).__rowsMutations = 0;
    if (rows) {
      new MutationObserver(() => {
        (window as any).__rowsMutations += 1;
      }).observe(rows, { childList: true });
    }
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await page.waitForTimeout(250);
  const mutations = await page.evaluate(() => (window as any).__rowsMutations);
  expect(mutations, 'focus/visibilitychange 不应重建 #rows').toBe(0);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('岗位加载与筛选进度条严格裁切在列表顶部轨道内，无穿模且零布局抖动', async ({ page, diagnostics }) => {
  let releaseInitial!: () => void;
  const initialGate = new Promise<void>((resolve) => { releaseInitial = resolve; });
  let releaseFilter!: () => void;
  const filterGate = new Promise<void>((resolve) => { releaseFilter = resolve; });
  let jobsReqCount = 0;

  await page.route('**/api/jobs?*', async (route) => {
    const u = new URL(route.request().url());
    jobsReqCount += 1;
    if (jobsReqCount === 1) {
      await initialGate;
    } else if (u.searchParams.has('kind') || u.searchParams.has('employment_kind') || u.searchParams.has('audience') || u.searchParams.has('posted') || u.searchParams.has('sponsorship')) {
      await filterGate;
    }
    await route.continue();
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  // 1) 首屏岗位未加载出来时：顶部进度轨道激活且严格裁切在 .card 内，#rows 不应画 ::before 穿模条
  const bar = page.locator('#jobsProgress');
  await expect(bar, '首屏加载期间顶部进度轨道激活').toHaveClass(/\bon\b/);
  await expect(page.locator('#jobsSkeleton'), '超时后展示骨架卡').toBeVisible({ timeout: 2500 });
  await expect(page.locator('#rows'), '骨架态不叠加 is-filtering 压暗').not.toHaveClass(/\bis-filtering\b/);

  const coldMetrics = await page.evaluate(() => {
    const card = document.querySelector('#v-jobs .jobsbody > .card') as HTMLElement;
    const fbar = document.getElementById('frow') as HTMLElement;
    const prog = document.getElementById('jobsProgress') as HTMLElement;
    const rows = document.getElementById('rows') as HTMLElement;
    const cr = card.getBoundingClientRect();
    const fr = fbar.getBoundingClientRect();
    const pr = prog.getBoundingClientRect();
    const ps = getComputedStyle(prog);
    const rowsBefore = getComputedStyle(rows, '::before').content;
    return {
      cardLeft: cr.left,
      cardRight: cr.right,
      fbarBottom: fr.bottom,
      progLeft: pr.left,
      progRight: pr.right,
      progTop: pr.top,
      progHeight: pr.height,
      overflowX: ps.overflowX,
      contain: ps.contain,
      rowsBefore,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      rowsOverflow: rows.scrollWidth - rows.clientWidth,
    };
  });

  expect(coldMetrics.progLeft, '进度轨道左边缘在卡片内').toBeGreaterThanOrEqual(coldMetrics.cardLeft - 1);
  expect(coldMetrics.progRight, '进度轨道右边缘在卡片内').toBeLessThanOrEqual(coldMetrics.cardRight + 1);
  expect(Math.abs(coldMetrics.progTop - coldMetrics.fbarBottom), '进度轨道紧贴筛选栏底边').toBeLessThanOrEqual(2.5);
  expect(coldMetrics.progHeight, '进度轨道高度为纤细 2px').toBeLessThanOrEqual(3);
  expect(['hidden', 'clip']).toContain(coldMetrics.overflowX);
  expect(coldMetrics.rowsBefore, '#rows 不再使用伪元素穿模进度条').toBe('none');
  expect(coldMetrics.docOverflow, '加载期间页面无横向溢出').toBeLessThanOrEqual(1);
  expect(coldMetrics.rowsOverflow, '加载期间 #rows 无横向溢出').toBeLessThanOrEqual(1);

  // 放行首屏岗位
  releaseInitial();
  await expect(page.locator('#rows .job').first()).toBeVisible();
  await expect(bar, '岗位加载完成后进度轨道收起').not.toHaveClass(/\bon\b/);

  // 2) 已有岗位时触发筛选：顶部轨道激活、卡片轻柔压暗、第一张卡片零垂直位移
  const firstCardBefore = await page.locator('#rows .job').first().boundingBox();
  expect(firstCardBefore).not.toBeNull();

  await page.locator('#visaFriendly').click();
  await expect(bar, '筛选请求期间顶部进度轨道激活').toHaveClass(/\bon\b/);
  await expect(page.locator('#rows'), '已有卡片时进入轻柔压暗态').toHaveClass(/\bis-filtering\b/);

  const filterMetrics = await page.evaluate(() => {
    const rows = document.getElementById('rows') as HTMLElement;
    const first = rows.querySelector('.job') as HTMLElement;
    return {
      firstTop: first ? first.getBoundingClientRect().top : -1,
      rowsBefore: getComputedStyle(rows, '::before').content,
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

  expect(filterMetrics.rowsBefore, '筛选态 #rows 无 ::before 穿模条').toBe('none');
  expect(Math.abs(filterMetrics.firstTop - firstCardBefore!.y), '筛选开始时卡片零垂直跳动').toBeLessThanOrEqual(1);
  expect(filterMetrics.docOverflow, '筛选期间页面无横向溢出').toBeLessThanOrEqual(1);

  releaseFilter();
  await expect(bar, '筛选完成后进度轨道收起').not.toHaveClass(/\bon\b/);
  await expect(page.locator('#rows')).not.toHaveClass(/\bis-filtering\b/);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('带筛选条件冷启动（#jobs?posted=7d）：在岗位到达前展示骨架与裁切轨道，不塌陷不穿模', async ({ page, diagnostics }) => {
  let releaseHash!: () => void;
  const hashGate = new Promise<void>((resolve) => { releaseHash = resolve; });

  await page.route('**/api/jobs?*', async (route) => {
    const u = new URL(route.request().url());
    if (u.searchParams.has('posted')) await hashGate;
    await route.continue();
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs?posted=7d`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  const bar = page.locator('#jobsProgress');
  await expect(bar, '带条件冷启动期间顶部进度轨道激活').toHaveClass(/\bon\b/);
  await expect(page.locator('#jobsSkeleton'), '带条件冷启动未返回前展示骨架卡而非空列表').toBeVisible({ timeout: 2500 });
  await expect(page.locator('#rows'), '冷启动骨架不叠加压暗态').not.toHaveClass(/\bis-filtering\b/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, '390 窄屏冷启动加载无横向溢出').toBeLessThanOrEqual(1);

  releaseHash();
  await expect(page.locator('#rows .job').first()).toBeVisible();
  await expect(bar, '结果返回后进度轨道收起').not.toHaveClass(/\bon\b/);

  await settle(page);
  expectCleanConsole(diagnostics);
});
