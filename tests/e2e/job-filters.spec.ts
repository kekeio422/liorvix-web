import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * 岗位「编辑筛选」弹窗验收：
 * 1) 地区按 美国/加拿大/英国/中国/中国香港/新加坡/澳大利亚… 排序且支持多选，仅保留国家层级且不展示地区计数、不展开州/省细分
 * 2) 岗位类型专业命名
 * 3) 经验要求与薪资范围双把手滑动区间
 * 4) Sponsor 命名：支持 SPONSOR / 模糊支持（含岗位明示及企业官方历史赞助记录）
 * 5) 顶栏签证友好开关、chip、计数徽标与清空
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

test('编辑筛选弹窗：多选地区排序、双滑块区间、专业职能名与 Sponsor 命名', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  await expect(page.locator('#fEdit')).toBeVisible();
  await expect(page.locator('#fchips')).toContainText('No filters applied');

  await page.locator('#fEdit').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody .fsec'), '六个筛选分区').toHaveCount(6);

  // 1) 地区顺序：美国、加拿大、英国、中国、中国香港、新加坡、澳大利亚 排在最前；且各地区不显示数字计数
  await expect(page.locator('#fBody [data-fdim="country"]').first()).toBeVisible();
  const countryCodes = await page.locator('#fBody [data-fdim="country"]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-fv')),
  );
  expect(countryCodes.slice(0, 7)).toEqual(['US', 'CA', 'GB', 'CN', 'HK', 'SG', 'AU']);
  await expect(page.locator('#fBody .fopt b'), '筛选界面所有选项按钮均不展示数字计数').toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="US"] .fflag svg'), '国家卡片带内联国旗 SVG').toBeVisible();
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="US"]')).toHaveText('United States');
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="CA"]')).toHaveText('Canada');

  // 地区多选：同时选中 US 与 CA
  await page.locator('#fBody [data-fdim="country"][data-fv="US"]').click();
  await page.locator('#fBody [data-fdim="country"][data-fv="CA"]').click();
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="US"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="CA"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fchips')).toContainText('United States');
  await expect(page.locator('#fchips')).toContainText('Canada');

  // 取消 US 后仅剩 CA，不再展开州/省细分区域，只保留国家层级
  await page.locator('#fBody [data-fdim="country"][data-fv="US"]').click();
  await expect(page.locator('#fBody .fsubbox'), '单选国家不展开细分区域').toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="state"]'), '不存在州/省细分按钮').toHaveCount(0);
  await expect(page.locator('#fchips')).toContainText('Canada');

  // 2) 岗位类型：专业命名校验，带图标、无默认绿底且不展示数字计数
  await expect(page.locator('#fBody [data-fdim="func"] b'), '岗位类型按钮不展示数字计数').toHaveCount(0);
  await expect(page.locator('#fBody .fopt.is-match'), '未选中岗位类型不默认染绿').toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="func"][data-fv="engineering"] .fopt-ico svg'), '岗位类型卡片带图标').toBeVisible();
  await expect(page.locator('#fBody [data-fdim="func"][data-fv="engineering"]')).toHaveText('Software & Engineering');
  await expect(page.locator('#fBody [data-fdim="func"][data-fv="trades"]')).toHaveText('Manufacturing & Trades');
  await expect(page.locator('#fBody [data-fdim="func"][data-fv="education"]')).toHaveText('Education & Academia');
  await page.locator('#fBody [data-fdim="func"][data-fv="engineering"]').click();
  await expect(page.locator('#fchips'), '岗位类型 chip').toContainText('Software & Engineering');

  // 3) 经验要求：真实鼠标拖拽双把手滑块（右端拖至 0–2 年）
  const expTrack = page.locator('#fBody [data-frtrack="exp"]');
  await expTrack.scrollIntoViewIfNeeded();
  const expBox = await expTrack.boundingBox();
  expect(expBox).not.toBeNull();
  await page.mouse.move(expBox!.x + expBox!.width - 8, expBox!.y + expBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(expBox!.x + expBox!.width * 0.4, expBox!.y + expBox!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#expOut')).toHaveText('0–2 yrs');
  await expect(page.locator('#fchips')).toContainText('0–2 yrs');

  // 4) 工作形式（不展示数字计数）
  await expect(page.locator('#fBody [data-fdim="mode"][data-fv="remote"]')).toHaveText('Remote');
  await page.locator('#fBody [data-fdim="mode"][data-fv="hybrid"]').click();

  // 5) 薪资范围：真实鼠标拖拽左右双把手（不能在拖动中途重建 DOM）
  const payTrack = page.locator('#fBody [data-frtrack="pay"]');
  await payTrack.scrollIntoViewIfNeeded();
  const payBox = await payTrack.boundingBox();
  expect(payBox).not.toBeNull();
  await page.mouse.move(payBox!.x + 8, payBox!.y + payBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(payBox!.x + payBox!.width * 0.25, payBox!.y + payBox!.height / 2, { steps: 10 });
  await page.mouse.up();
  await page.mouse.move(payBox!.x + payBox!.width - 8, payBox!.y + payBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(payBox!.x + payBox!.width * 0.65, payBox!.y + payBox!.height / 2, { steps: 10 });
  await page.mouse.up();
  const payLabel = (await page.locator('#payOut').textContent()) || '';
  expect(payLabel).toMatch(/^\$\d+K – \$\d+K$/);

  // 6) 签证支持：支持 SPONSOR / 模糊支持
  await expect(page.locator('#fBody [data-fdim="sponsor"][data-fv="explicit"]')).toContainText('Explicit Sponsor');
  await expect(page.locator('#fBody [data-fdim="sponsor"][data-fv="supported"]')).toContainText('Likely / Supported');
  await page.locator('#fBody [data-fdim="sponsor"][data-fv="supported"]').click();
  await expect(page.locator('#visaFriendly')).toHaveClass(/\bon\b/);

  // 关闭弹窗，校验编辑筛选计数徽标与展开 chip
  await page.locator('#fDone').click();
  await expect(page.locator('#fdrawer')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#fCnt')).toBeVisible();

  if (await page.locator('#fMore').count()) {
    await page.locator('#fMore').click();
    await expect(page.locator('#fchips'), '工作形式 chip').toContainText('Hybrid');
    await expect(page.locator('#fchips'), '薪资 chip').toContainText(payLabel);
    await expect(page.locator('#fchips'), '签证支持 chip').toContainText('Likely / Supported');
  }

  // 清空
  await page.locator('#resetAll').click();
  await expect(page.locator('#fchips')).toContainText('No filters applied');
  await expect(page.locator('#fCnt')).toBeHidden();
  await expect(page.locator('#visaFriendly')).not.toHaveClass(/\bon\b/);

  await settle(page);
  expectCleanConsole(diagnostics);
});
