import fs from 'node:fs';
import path from 'node:path';

import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { setTheme } from '../helpers/clock';
import { pngSize } from '../helpers/png';
import { VIEWS } from '../helpers/views';

/**
 * A5-4 ATS 诊断工作台（#v-ats）E2E。
 *
 * 走 mock 链路（playwright.config.ts 的 webServer：5410 mock API + 5310 静态/反代），
 * 数据全部来自 tests/mock/fixtures.mjs 的 atsDiagnose / atsOptimize / atsHistory，
 * 与 docs/ats-diagnose-contract.md 同构。唯一被 page.route 覆盖的是 /api/resume：
 * mock fixture 的简历是 segmentation_confirmed=false 的未确认态，这里换成已确认简历，
 * 否则 ATS 只会渲染 gate 卡（那条路径由 mock-flow / resume-flow 覆盖）。
 *
 * 断言口径：
 *   - 评分环 68 / 缺口 chips 6 条 / 格式检查 5 条，全部来自 fixture，不是前端算的；
 *   - CTA 带 focusKeywords 发起生成；verification.flagged 命中的改动默认不勾选；
 *   - 取消一条采纳后计数变化；保存 → 同口径评分（引擎重评 · 零积分）；DOCX 导出真的发请求；
 *   - 历史回看能恢复左右对照与评分。
 */

const BASELINE_DIR = path.join(process.cwd(), 'tests', 'screenshots', 'baseline');
const SIZES = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;

const confirmedResume = {
  id: 711,
  file_name: 'ATS_Ready_Resume.pdf',
  processing_status: 'ready',
  segmentation_confirmed: true,
  is_primary: true,
  updated_at: '2026-12-10T10:00:00+00:00',
  user_info: { name: 'David Chen', email: 'david@university.edu', region: 'Singapore' },
  segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['sg'] },
  profile: { skills: ['Python', 'PyTorch'], intention: { roles: ['Machine Learning Engineer'] } },
};

function seedSession(page: any) {
  return page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'atsd-tok-1',
      refresh_token: 'atsd-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-atsd', email: 'david@university.edu' },
    }));
  });
}

async function openDashboard(page: any) {
  await page.route('**/api/resume', (route: any) =>
    route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.goto('/app#ats');
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('.atsd-ring-v b')).toHaveText('68');
}

test('ATS 诊断工作台：诊断 → 一键优化 → 逐条采纳 → 同口径评分 → DOCX 导出 → 历史回看', async ({ page, diagnostics }) => {
  let optimizeBody: any = null;
  let exportBody: any = null;
  let saveBody: any = null;

  await seedSession(page);
  page.on('request', (req) => {
    const method = req.method();
    if (method !== 'POST' && method !== 'PATCH') return;
    if (!req.url().includes('/api/ai/optimize')) return;
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    if (method === 'PATCH') { saveBody = body; return; }
    if (req.url().endsWith('/api/ai/optimize')) optimizeBody = body;
    if (req.url().endsWith('/api/ai/optimize/export')) exportBody = body;
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openDashboard(page);
  await settle(page);

  // 1) 页面头：真实剩余积分、两个动作
  await expect(page.locator('#atsBalTxt')).toHaveText('剩余积分 180');
  await expect(page.locator('#atsEngineBadge')).toHaveText('ATS 引擎：Liorvix ATS v1.0');
  await expect(page.locator('[data-atsd-hist]').first()).toBeVisible();
  await expect(page.locator('[data-atsd-reupload]')).toBeVisible();

  // 2) 上下文条：简历文件名 / 大小 / 页数，目标岗位来自诊断响应
  // 文件名来自诊断响应的 resume.fileName（mock 里是 fixtures 的示例简历文件名）
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('示例简历.pdf');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('2.0 KB');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('1 页');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('Meridian AI — Machine Learning Engineer, New Grad');

  // 3) 左栏：三个 Tab 与真实条数
  await expect(page.locator('.atsd-tab')).toHaveCount(3);
  await expect(page.locator('[data-atsd-tab="skills"] .n')).toHaveText('6');
  await expect(page.locator('[data-atsd-tab="impact"] .n')).toHaveText('3');
  await expect(page.locator('[data-atsd-tab="format"] .n')).toHaveText('有问题');

  // 4) 技能 Tab：缺失关键词 chips + AI 建议（不写「一键智能采纳」那类会自动改原文的话）
  await expect(page.locator('.atsd-kw')).toHaveCount(6);
  await expect(page.locator('.atsd-sug-list li')).toHaveCount(2);
  await expect(page.locator('.atsd-sug')).toContainText('LLM、Quantization、FlashAttention');
  await expect(page.locator('.atsd-sug')).toContainText('把「负责训练」改成可验证的量化结果');
  await expect(page.locator('.atsd-sug-btn')).toContainText('把选中的关键词带进优化');

  // 5) 量化 / 格式 Tab
  await page.locator('[data-atsd-tab="impact"]').click();
  await expect(page.locator('.atsd-issue')).toHaveCount(3);
  await expect(page.locator('.atsd-panel')).toContainText('等优化后给出可采纳改写');
  await page.locator('[data-atsd-tab="format"]').click();
  await expect(page.locator('.atsd-check')).toHaveCount(5);
  await expect(page.locator('.atsd-check.warn')).toHaveCount(1);
  await page.locator('[data-atsd-tab="skills"]').click();

  // 6) 右栏：评分环、四维横条、状态 callout、关键词覆盖、助理卡
  await expect(page.locator('.atsd-ring.g-risk')).toBeVisible();
  // 引擎恒返回六维；未参与的维度要明确标「未评估」，不能显示成 0 分
  await expect(page.locator('.atsd-bar')).toHaveCount(6);
  await expect(page.locator('.atsd-bar.muted')).toHaveCount(1);
  await expect(page.locator('.atsd-bar.muted .val')).toHaveText('未评估');
  await expect(page.locator('.atsd-verdict')).toContainText('被 ATS 初筛淘汰风险较高');
  // 第一组 = 技术架构（命中 8 个），第二组 = 核心空缺（6 个）
  await expect(page.locator('.atsd-kwg').nth(0).locator('.atsd-tag.ok')).toHaveCount(8);
  await expect(page.locator('.atsd-tag.miss')).toHaveCount(6);
  // 还没优化过 → 导出动作不可点，不做假数据兜底
  await expect(page.locator('#atsDashR [data-ats-export="docx"]')).toBeDisabled();

  // 7) 点选优先覆盖关键词 → CTA 发起优化（focusKeywords 真的进了请求体）
  await page.locator('[data-atsd-kw="LLM"]').click();
  await expect(page.locator('.atsd-kw.on')).toHaveCount(1);
  await expect(page.locator('.atsd-kw.on')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-atsd-go]').click();

  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect.poll(() => Boolean(optimizeBody)).toBe(true);
  expect(optimizeBody).toMatchObject({ resumeId: 711, jobId: 1003, focusKeywords: ['LLM'] });

  // 8) 左右对照：3 处改动，flagged 的默认不勾选（2/3 已采纳）
  await expect(page.locator('#atsRunner .cvline.mod')).toHaveCount(3);
  await expect(page.locator('.cmpstat')).toContainText('已采纳 2 处');
  await expect(page.locator('.cmpverify')).toContainText('1');
  await expect(page.locator('#atsRunner .cvline.mod.skip')).toHaveCount(1);
  await expect(page.locator('#atsRunner .cvline.mod.skip')).toContainText('无原文依据');
  await expect(page.locator('#atsRunner')).toContainText('对齐关键词：LLM');
  await expect(page.locator('#atsRunner')).toContainText('依据：reduced VRAM footprint by 34%');
  await expect(page.locator('.cmpafter')).toContainText('全部采纳后得分（引擎实算）84');
  // 未保存前不能评分：评分接口读的是服务端 reviewed_content，不是当前勾选版
  await expect(page.locator('#atsScoreCard')).toContainText('先保存当前采纳版');
  await expect(page.locator('#atsScoreCard [data-ats-score]')).toHaveCount(0);

  // 9) 取消一条采纳 → 计数变化；再点回来
  await page.locator('#atsRunner [data-cvh="0"]').click();
  await expect(page.locator('.cmpstat')).toContainText('已采纳 1 处');
  await page.locator('#atsRunner [data-cvh="0"]').click();
  await expect(page.locator('.cmpstat')).toContainText('已采纳 2 处');

  // 10) 保存 → 同口径评分对比（引擎重评、零积分）
  await page.locator('[data-cvsave]').click();
  await expect(page.locator('.savedbar')).toContainText('已保存这次优化');

  // 保存回写也必须是 snake_case（contract §2：change_items[].jd_keywords）
  await expect.poll(() => Boolean(saveBody)).toBe(true);
  const savedItems = saveBody.changeItems;
  expect(Array.isArray(savedItems)).toBe(true);
  expect(savedItems).toHaveLength(3);
  expect(savedItems[0]).toMatchObject({
    id: 'change-1',
    evidence: 'reduced VRAM footprint by 34%',
    jd_keywords: ['LLM', 'DeepSpeed'],
    status: 'accepted',
  });
  for (const item of savedItems) {
    expect(item).not.toHaveProperty('jdKeywords');
  }

  // 保存后自动走引擎快照重评，无需再点按钮
  await expect(page.locator('#atsScoreCard')).toContainText('引擎重评 · 零积分');
  await expect(page.locator('#atsScoreCard')).toContainText('+16 分');
  await expect(page.locator('#atsScoreCard')).toContainText('关键词覆盖从 8/14 提升到 11/14');

  // 11) DOCX 导出：真的打到 /api/ai/optimize/export，且带当前采纳版
  await expect(page.locator('#atsRunner [data-ats-export="docx"]')).toBeVisible();
  await page.locator('#atsRunner [data-ats-export="docx"]').click();
  await expect.poll(() => Boolean(exportBody)).toBe(true);
  expect(exportBody).toMatchObject({ format: 'docx', optimizationId: 1201 });
  expect(exportBody.resumeData).toBeTruthy();

  // 11b) PDF 走同源打印视图：能拿到新窗口并写入候选人的真实文本
  const popupPromise = page.waitForEvent('popup');
  await page.locator('#atsRunner [data-ats-export="pdf"]').click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await expect(popup.locator('h1')).toContainText('示例候选人');
  await popup.close();

  // 12) 历史回看：列表 → 恢复左右对照与评分
  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsWorkspace')).toBeVisible();
  await expect(page.locator('#atsHistoryList')).toContainText('68 → 84');
  await page.locator('[data-ats-hist="1201"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsScoreCard')).toContainText('关键词覆盖从 8/14 提升到 11/14');
  await expect(page.locator('#atsWorkspace')).toBeHidden();

  // 13) 无横向溢出
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await expectCleanConsole(diagnostics);
});

test('诊断接口 500：显示错误态并可从「重新诊断」恢复，不写死示例分数', async ({ page, diagnostics }) => {
  let calls = 0;
  await seedSession(page);
  await page.route('**/api/resume', (route) =>
    route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/ai/optimize/diagnose', async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({ status: 500, json: { error: '引擎异常（ats-diagnose）' } });
      return;
    }
    await route.continue();
  });

  await page.goto('/app#ats');
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  // 错误态：说清原因，且一个分数都不编
  await expect(page.locator('#atsDashL .atsd-state-err')).toContainText('引擎异常（ats-diagnose）');
  await expect(page.locator('.atsd-ring')).toHaveCount(0);
  await expect(page.locator('#atsDashR')).toBeEmpty();

  // 重试 → 走 mock 的正常诊断
  await page.locator('[data-atsd-retry]').click();
  await expect(page.locator('.atsd-ring-v b')).toHaveText('68');

  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('优化历史：整页显示 20 条并可「加载更多」，不再被截断在 8 条', async ({ page, diagnostics }) => {
  await seedSession(page);
  const historyUrls: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'GET' && req.url().includes('/api/ai/optimize?')) historyUrls.push(req.url());
  });
  await openDashboard(page);

  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsHistoryList .ah-item')).toHaveCount(20);
  await expect(page.locator('#atsHistoryList')).toContainText('已显示 20 条 · 还有更多');
  await expect(page.locator('#atsHistoryList .ah-item').first()).toContainText('68 → 84');

  await expect(page.locator('[data-ats-hist-more]')).toBeVisible();
  await page.locator('[data-ats-hist-more]').click();
  await expect(page.locator('#atsHistoryList .ah-item')).toHaveCount(21);
  await expect(page.locator('[data-ats-hist-more]')).toHaveCount(0);
  // 加载更多后焦点落在新出现的记录上，键盘用户不会被弹回页面顶部
  await expect(page.locator('#atsHistoryList .ah-item').nth(20)).toBeFocused();

  expect(historyUrls.some((u) => u.includes('limit=20') && u.includes('offset=0'))).toBe(true);
  expect(historyUrls.some((u) => u.includes('limit=20') && u.includes('offset=20'))).toBe(true);
  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('关键词 chip：键盘切换只做局部更新，焦点留在当前 chip 上', async ({ page, diagnostics }) => {
  await seedSession(page);
  await openDashboard(page);
  const chip = page.locator('[data-atsd-kw="LLM"]');
  await chip.focus();
  const handle = await chip.elementHandle();

  await page.keyboard.press('Enter');
  await expect(chip).toBeFocused();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(chip).toHaveClass(/\bon\b/);
  await expect(page.locator('.atsd-kw.on')).toHaveCount(1);
  await expect(page.locator('[data-atsd-bring]')).toContainText('把选中的 1 个关键词带进优化');
  // 原 DOM 节点仍在文档里：说明是局部更新，不是整块面板重绘
  expect(await handle?.evaluate((el) => el.isConnected)).toBe(true);

  await page.keyboard.press('Enter');
  await expect(chip).toBeFocused();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.atsd-kw.on')).toHaveCount(0);
  await expect(page.locator('[data-atsd-bring]')).toContainText('把选中的关键词带进优化');
  expect(await handle?.evaluate((el) => el.isConnected)).toBe(true);

  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('一键优化防重复提交：请求在飞时第二次点击不会再发一次扣费请求', async ({ page, diagnostics }) => {
  await seedSession(page);
  let optimizeCalls = 0;
  await page.route('**/api/ai/optimize**', async (route: any) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'POST' && pathname === '/api/ai/optimize') {
      optimizeCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 700));
      const response = await route.fetch();
      await route.fulfill({ response });
      return;
    }
    await route.continue();
  });

  await openDashboard(page);
  await page.locator('[data-atsd-go]').click();
  // 第二次点击在第一次请求返回之前发生，必须被 in-flight 闸门拦下
  await page.locator('[data-atsd-go]').evaluate((el: any) => el.click());
  await expect.poll(() => optimizeCalls, { timeout: 5000 }).toBe(1);
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();

  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('ATS 诊断工作台视觉基线：1440/390 × 亮/暗（atsd-*.png）', async ({ page, diagnostics }) => {
  fs.mkdirSync(BASELINE_DIR, { recursive: true });
  await seedSession(page);
  await page.route('**/api/resume', (route) =>
    route.fulfill({ json: { resumes: [confirmedResume] } }));

  const entries: Array<{ file: string; width: number; height: number }> = [];

  for (const size of SIZES) {
    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/app#ats');
      await setTheme(page, theme);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 20000 });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('.atsd-ring-v b')).toHaveText('68');
      await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);

      await page.addStyleTag({
        content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
      });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.waitForTimeout(150);

      const file = path.join(BASELINE_DIR, `atsd-${size.width}-${theme}.png`);
      await page.screenshot({ path: file, fullPage: false, animations: 'disabled', caret: 'hide' });
      const actual = pngSize(file);
      expect(actual, `${path.basename(file)} 尺寸`).toEqual({ width: size.width, height: size.height });
      expect(fs.statSync(file).size, `${path.basename(file)} 非空白图`).toBeGreaterThan(5000);
      entries.push({ file: `tests/screenshots/baseline/atsd-${size.width}-${theme}.png`, ...actual });
    }
  }

  const manifestPath = path.join(BASELINE_DIR, 'manifest.json');
  let base: any = {};
  try {
    base = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    base = {};
  }
  const kept = Array.isArray(base.entries)
    ? base.entries.filter((entry: any) => !String(entry.file).includes('/atsd-'))
    : [];
  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify({
      ...base,
      generatedAt: new Date().toISOString(),
      referenceTime: '2026-12-08T03:00:00Z',
      theme: ['light', 'dark'],
      sizes: SIZES.map((size) => `${size.width}x${size.height}`),
      views: base.views || VIEWS.map((view) => view.id),
      entries: [...kept, ...entries],
      atsDashboard: entries.map((entry) => entry.file).sort(),
    }, null, 2)}\n`,
    'utf8'
  );

  expect(entries).toHaveLength(SIZES.length * 2);
  /* 这里不做 expectCleanConsole：本用例为了亮/暗各截一张会主动 reload，
     页面导航会把还在飞的 /api/jobs 请求 abort 掉（net::ERR_ABORTED 不是产品问题）。
     干净控制台由上面的交互闭环用例负责。 */
  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});
