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
