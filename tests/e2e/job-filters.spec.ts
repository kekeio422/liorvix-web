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

test('编辑筛选弹窗：多选地区排序、职位类型、发布时间、双滑块服务端薪资与快捷胶囊', async ({ page, diagnostics }) => {
  const apiRequests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/jobs?')) apiRequests.push(req.url());
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  await expect(page.locator('#fEdit')).toBeVisible();
  await expect(page.locator('#fchips')).toContainText('No filters applied');

  // 0) 顶栏快捷筛选胶囊：计算机专精 / 金融专精 + 实习 / 校招 / 近 7 天一键联动
  await expect(page.locator('#qfilters [data-qf-domain="tech"]')).toBeVisible();
  await expect(page.locator('#qfilters [data-qf-domain="finance"]')).toBeVisible();
  await expect(page.locator('#qfilters [data-qf-kind="实习"]')).toBeVisible();
  await expect(page.locator('#qfilters [data-qf-kind="校招"]')).toBeVisible();
  await expect(page.locator('#qfilters [data-qf-posted="7d"]')).toBeVisible();
  await page.locator('#qfilters [data-qf-kind="实习"]').click();
  await expect(page.locator('#qfilters [data-qf-kind="实习"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fchips')).toContainText('Internship');
  await page.locator('#qfilters [data-qf-posted="7d"]').click();
  await expect(page.locator('#qfilters [data-qf-posted="7d"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fchips')).toContainText('Past 7 days');

  await page.locator('#fEdit').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody .fsec'), '八个筛选分区（不含州省二级筛选）').toHaveCount(8);

  // 1) 地区顺序：US/GB/CA/DE/SG/AU/JP/HK/NL/TW/FR/KR（无 CN 置顶、无州省二级筛选）
  await expect(page.locator('#fBody [data-fdim="country"]').first()).toBeVisible();
  const countryCodes = await page.locator('#fBody [data-fdim="country"]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-fv')),
  );
  expect(countryCodes.slice(0, 8)).toEqual(['US', 'GB', 'CA', 'DE', 'SG', 'AU', 'JP', 'HK']);
  expect(countryCodes).not.toContain('CN');
  await expect(page.locator('#fBody .fopt b'), '筛选界面所有选项按钮均不展示数字计数').toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="US"] .fflag svg'), '国家卡片带内联国旗 SVG').toBeVisible();
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="US"]')).toHaveText('United States');
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="CA"]')).toHaveText('Canada');

  // 地区多选：同时选中 US 与 CA，取消 US 后也不展开州/省二级筛选
  await page.locator('#fBody [data-fdim="country"][data-fv="US"]').click();
  await page.locator('#fBody [data-fdim="country"][data-fv="CA"]').click();
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="US"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody [data-fdim="country"][data-fv="CA"]')).toHaveClass(/\bon\b/);
  await page.locator('#fBody [data-fdim="country"][data-fv="US"]').click();
  await expect(page.locator('#fBody .fsubbox'), '单选国家不展开州/省细分区域').toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="state"]'), '不存在州/省细分按钮').toHaveCount(0);

  // 2) 职位类型（Job Type）：实习已从快捷胶囊同步选中，再加选校招
  await expect(page.locator('#fBody [data-fdim="kind"][data-fv="实习"]')).toHaveClass(/\bon\b/);
  await page.locator('#fBody [data-fdim="kind"][data-fv="校招"]').click();
  await expect(page.locator('#fBody [data-fdim="kind"][data-fv="校招"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#qfilters [data-qf-kind="校招"]')).toHaveClass(/\bon\b/);

  // 3) 岗位专精方向（一级两大核心板块 Tech & CS / Finance + 折叠其他 6 项 -> 点击钻取二级专精面板 + 技能联动）
  await expect(page.locator('#fBody [data-fspec-open="tech"]')).toBeVisible();
  await expect(page.locator('#fBody [data-fspec-open="finance"]')).toBeVisible();
  await expect(page.locator('#fBody [data-fdim="track"][data-fv="other_consulting"]'), '其他 6 项默认折叠').toHaveCount(0);
  await page.locator('#fBody [data-fspec-toggle-other]').click();
  await expect(page.locator('#fBody [data-fdim="track"][data-fv="other_consulting"]')).toBeVisible();
  // 钻取计算机二级专精视图：选择 Backend + AI/ML + 热门技能 Python，再切金融 Tab 选 IBD
  await page.locator('#fBody [data-fspec-open="tech"]').click();
  await expect(page.locator('#fBody .fspec-subview')).toBeVisible();
  await page.locator('#fBody [data-fdim="track"][data-fv="cs_backend"]').click();
  await page.locator('#fBody [data-fdim="track"][data-fv="cs_ai_ml"]').click();
  await expect(page.locator('#fBody [data-fdim="skills"][data-fv="python"]')).toBeVisible();
  await page.locator('#fBody [data-fdim="skills"][data-fv="python"]').click();
  await page.locator('#fBody [data-fspec-tab="finance"]').click();
  await page.locator('#fBody [data-fdim="track"][data-fv="fin_ibd_cm"]').click();
  await page.locator('#fBody [data-fspec-back]').click();
  await expect(page.locator('#fBody [data-fspec-open="tech"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody [data-fspec-open="finance"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#qfilters [data-qf-domain="tech"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#qfilters [data-qf-domain="finance"]')).toHaveClass(/\bon\b/);

  // 4) 发布时间（Date Posted）：与快捷胶囊双向同步
  await expect(page.locator('#fBody [data-fdim="posted"][data-fv="7d"]')).toHaveClass(/\bon\b/);
  await page.locator('#fBody [data-fdim="posted"][data-fv="24h"]').click();
  await expect(page.locator('#fBody [data-fdim="posted"][data-fv="24h"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('#qfilters [data-qf-posted="7d"]')).not.toHaveClass(/\bon\b/);

  // 5) 经验要求：真实鼠标拖拽双把手滑块（右端拖至 0–2 年）
  const expTrack = page.locator('#fBody [data-frtrack="exp"]');
  await expTrack.scrollIntoViewIfNeeded();
  const expBox = await expTrack.boundingBox();
  expect(expBox).not.toBeNull();
  await page.mouse.move(expBox!.x + expBox!.width - 8, expBox!.y + expBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(expBox!.x + expBox!.width * 0.4, expBox!.y + expBox!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('#expOut')).toHaveText('0–2 yrs');

  // 6) 工作形式
  await expect(page.locator('#fBody [data-fdim="mode"][data-fv="remote"]')).toHaveText('Remote');
  await page.locator('#fBody [data-fdim="mode"][data-fv="hybrid"]').click();

  // 7) 薪资范围：双把手拖拽触发服务端全库 salary_min / salary_max 请求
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

  // 8) 签证支持
  await expect(page.locator('#fBody [data-fdim="sponsor"][data-fv="explicit"]')).toContainText('Explicit Sponsor');
  await expect(page.locator('#fBody [data-fdim="sponsor"][data-fv="supported"]')).toContainText('Likely / Supported');
  await page.locator('#fBody [data-fdim="sponsor"][data-fv="supported"]').click();
  await expect(page.locator('#visaFriendly')).toHaveClass(/\bon\b/);

  // 关闭弹窗，验证确实发出了带 salary_min & salary_max & kind & posted 的服务端请求
  await page.locator('#fDone').click();
  await expect(page.locator('#fdrawer')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#fCnt')).toBeVisible();
  await page.waitForTimeout(250);
  expect(apiRequests.some((u) => u.includes('salary_min=') && u.includes('salary_max='))).toBe(true);
  expect(apiRequests.some((u) => u.includes('posted=24h'))).toBe(true);
  expect(apiRequests.some((u) => u.includes('track=cs_backend') && u.includes('track=fin_ibd_cm'))).toBe(true);
  expect(apiRequests.some((u) => u.includes('skill=python'))).toBe(true);

  if (await page.locator('#fMore').count()) {
    await page.locator('#fMore').click();
    await expect(page.locator('#fchips'), '工作形式 chip').toContainText('Hybrid');
    await expect(page.locator('#fchips'), '薪资 chip').toContainText(payLabel);
    await expect(page.locator('#fchips'), '签证支持 chip').toContainText('Likely / Supported');
    await expect(page.locator('#fchips'), '发布时间 chip').toContainText('Past 24 hours');
  }

  // 清空
  await page.locator('#resetAll').click();
  await expect(page.locator('#fchips')).toContainText('No filters applied');
  await expect(page.locator('#fCnt')).toBeHidden();
  await expect(page.locator('#visaFriendly')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#qfilters [data-qf-kind="实习"]')).not.toHaveClass(/\bon\b/);

  // 顶栏「金融专精」胶囊一键直达金融二级面板
  await page.locator('#qfilters [data-qf-domain="finance"]').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody .fspec-subview')).toBeVisible();
  await expect(page.locator('#fBody [data-fdim="track"][data-fv="fin_quant"]')).toBeVisible();
  await page.locator('#fBody [data-fspec-all="finance"]').click();
  await expect(page.locator('#fBody [data-fspec-all="finance"]')).toHaveClass(/\bon\b/);
  await page.locator('#fDone').click();
  await expect(page.locator('#fchips')).toContainText('Finance');
  await page.locator('#resetAll').click();
  await expect(page.locator('#fchips')).toContainText('No filters applied');

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('编辑筛选弹窗：服务端返回大小写不一致大洲导致重复国家码时，地区卡片严格去重且排序正确', async ({ page, diagnostics }) => {
  await page.route('**/api/jobs/filters*', async (route) => {
    const upstream = await route.fetch();
    const json = await upstream.json();
    // 复现脏 continent（'North America' / 'Asia'）拆出重复 US / CA / SG 行的线上故障场景
    json.continents = [
      ...(json.continents || []),
      { value: 'North America', label: 'North America', jobs: 29, countries: 2 },
      { value: 'Asia', label: 'Asia', jobs: 2, countries: 1 },
    ];
    json.countries = [
      ...(json.countries || []),
      { code: 'US', name: 'United States', continent: 'North America', jobs: 28 },
      { code: 'SG', name: 'Singapore', continent: 'Asia', jobs: 2 },
      { code: 'CA', name: 'Canada', continent: 'North America', jobs: 1 },
    ];
    await route.fulfill({ json });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));

  await page.locator('#fEdit').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody [data-fdim="country"]').first()).toBeVisible();

  const codes = await page.locator('#fBody [data-fdim="country"]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-fv')),
  );
  expect(new Set(codes).size, '地区卡片国家码必须严格唯一，不能出现重复美国/加拿大/新加坡').toBe(codes.length);
  expect(codes.filter((c) => c === 'US')).toHaveLength(1);
  expect(codes.filter((c) => c === 'CA')).toHaveLength(1);
  expect(codes.filter((c) => c === 'SG')).toHaveLength(1);

  await settle(page);
  expectCleanConsole(diagnostics);
});
