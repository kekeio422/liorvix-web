import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * 岗位筛选坞（地区 → 州/省、岗位类型、经验、工作形式、薪资、签证支持）交互验收。
 * 词表与列表都来自 mock 后端；这里验证弹层、选择、chip 与清空，不验证真实计数。
 */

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

test('筛选坞：六个入口、地区两级、chip 与清空', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  await expect(page.locator('#fdockRow .fdbtn'), '六个主筛选项').toHaveCount(6);

  // 地区：国家 → 州/省
  await page.locator('[data-fd="location"]').click();
  await expect(page.locator('#fdPop')).toBeVisible();
  await page.locator('#fdPop [data-fdo="CA"]').click();
  await expect(page.locator('#fdPop [data-fdo="CA:alberta"]'), '选国家后出现州/省').toBeVisible();
  await page.locator('#fdPop [data-fdo="CA:alberta"]').click();
  await expect(page.locator('#fchips'), '地区 chip').toContainText('加拿大');
  await expect(page.locator('#fchips'), '州/省 chip').toContainText('Alberta');
  await page.locator('#fdPop [data-fddone]').click();

  // 岗位类型
  await page.locator('[data-fd="function"]').click();
  await page.locator('#fdPop [data-fdo="engineering"]').click();
  await expect(page.locator('#fchips'), '岗位类型 chip').toContainText('软件工程');
  await page.locator('#fdPop [data-fddone]').click();

  // 经验要求
  await page.locator('[data-fd="experience"]').click();
  await page.locator('#fdPop [data-fdo="0-1"]').click();
  await expect(page.locator('#fchips'), '经验 chip').toContainText('0–1 年');
  await page.locator('#fdPop [data-fddone]').click();

  // 工作形式
  await page.locator('[data-fd="mode"]').click();
  await page.locator('#fdPop [data-fdo="hybrid"]').click();
  await expect(page.locator('#fchips'), '工作形式 chip').toContainText('混合办公');
  await page.locator('#fdPop [data-fddone]').click();

  // 薪资范围（本地筛选）
  await page.locator('[data-fd="pay"]').click();
  await page.locator('#fdPop [data-fdo="100"]').click();
  await expect(page.locator('[data-fd="pay"] b'), '薪资入口摘要').toContainText('≥ $100K');
  await page.locator('#fdPop [data-fddone]').click();

  // 签证支持（服务端筛选）
  await page.locator('[data-fd="sponsor"]').click();
  await page.locator('#fdPop [data-fdo="supported"]').click();
  await expect(page.locator('[data-fd="sponsor"] b'), '签证入口摘要').toContainText('支持 Sponsor');
  await page.locator('#fdPop [data-fddone]').click();
  // 超过 4 个 chip 时展开，确保后面的条件 chip 可见
  if (await page.locator('#fMore').count()) {
    await page.locator('#fMore').click();
    await expect(page.locator('#fchips'), '薪资 chip').toContainText('≥ $100K');
    await expect(page.locator('#fchips'), '签证支持 chip').toContainText('支持 Sponsor');
  }

  // 清空
  await page.locator('#resetAll').click();
  await expect(page.locator('#fchips')).toContainText('还没加条件');

  await settle(page);
  expectCleanConsole(diagnostics);
});
