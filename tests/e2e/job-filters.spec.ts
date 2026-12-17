import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * 岗位「编辑筛选」弹窗（保留线上 6 维服务端筛选逻辑：地区 → 州/省、岗位类型、经验、工作形式、薪资、签证支持）
 * 以及顶栏「签证友好」开关、条件 chip 与清空验收。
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

test('编辑筛选弹窗：六维逻辑、地区两级、chip、计数徽标与清空', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  // L1 朴素单行筛选摘要 + 编辑筛选按钮
  await expect(page.locator('#fEdit')).toBeVisible();
  await expect(page.locator('#fchips')).toContainText('还没加条件');

  // 打开编辑筛选弹窗，确认 6 个真实筛选分区
  await page.locator('#fEdit').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody .fsec'), '六个筛选分区').toHaveCount(6);

  // 1) 地区：国家 → 州/省
  await page.locator('#fBody [data-fdim="country"][data-fv="CA"]').click();
  await expect(page.locator('#fBody [data-fdim="state"][data-fv="CA:alberta"]'), '选国家后出现州/省').toBeVisible();
  await page.locator('#fBody [data-fdim="state"][data-fv="CA:alberta"]').click();
  await expect(page.locator('#fchips'), '地区 chip').toContainText('加拿大');
  await expect(page.locator('#fchips'), '州/省 chip').toContainText('Alberta');

  // 2) 岗位类型
  await page.locator('#fBody [data-fdim="func"][data-fv="engineering"]').click();
  await expect(page.locator('#fchips'), '岗位类型 chip').toContainText('软件工程');

  // 3) 经验要求
  await page.locator('#fBody [data-fdim="band"][data-fv="0-1"]').click();
  await expect(page.locator('#fchips'), '经验 chip').toContainText('0–1 年');

  // 4) 工作形式
  await page.locator('#fBody [data-fdim="mode"][data-fv="hybrid"]').click();

  // 5) 薪资范围（本地筛选）
  await page.locator('#fBody [data-fdim="pay"][data-fv="100"]').click();

  // 6) 签证支持（服务端筛选，同步顶栏签证友好开关）
  await page.locator('#fBody [data-fdim="sponsor"][data-fv="supported"]').click();
  await expect(page.locator('#visaFriendly')).toHaveClass(/\bon\b/);

  // 关闭弹窗，校验编辑筛选计数徽标与展开 chip
  await page.locator('#fDone').click();
  await expect(page.locator('#fdrawer')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#fCnt')).toBeVisible();

  if (await page.locator('#fMore').count()) {
    await page.locator('#fMore').click();
    await expect(page.locator('#fchips'), '工作形式 chip').toContainText('混合办公');
    await expect(page.locator('#fchips'), '薪资 chip').toContainText('≥ $100K');
    await expect(page.locator('#fchips'), '签证支持 chip').toContainText('支持 Sponsor');
  }

  // 清空
  await page.locator('#resetAll').click();
  await expect(page.locator('#fchips')).toContainText('还没加条件');
  await expect(page.locator('#fCnt')).toBeHidden();
  await expect(page.locator('#visaFriendly')).not.toHaveClass(/\bon\b/);

  await settle(page);
  expectCleanConsole(diagnostics);
});
