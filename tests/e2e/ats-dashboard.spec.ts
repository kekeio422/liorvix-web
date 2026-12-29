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
  await page.goto('/app#diag');
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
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

  // 1) 独立诊断工作台：侧边栏位于 ATS 优化上方，去掉旧顶栏（返回列表/引擎/积分/重传按钮）
  const navOrder = await page.locator('#snav .nv').evaluateAll((els) => els.map((e) => e.getAttribute('data-go')));
  expect(navOrder.indexOf('diag')).toBeGreaterThan(-1);
  expect(navOrder.indexOf('diag')).toBe(navOrder.indexOf('ats') - 1);
  await expect(page.locator('#atsL2Head')).toHaveCount(0);
  await expect(page.locator('#atsBalTxt')).toHaveCount(0);
  await expect(page.locator('#atsEngineBadge')).toHaveCount(0);
  await expect(page.locator('[data-atsd-hist]').first()).toBeVisible();

  // 2) 上下文条：简历文件名 / 大小 / 页数，目标岗位来自诊断响应
  // 文件名来自诊断响应的 resume.fileName（mock 里是 fixtures 的示例简历文件名）
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('示例简历.pdf');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('2.0 KB');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('1 pg');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('Meridian AI — Machine Learning Engineer, New Grad');

  // 3) 左栏：三个 Tab 与真实条数
  await expect(page.locator('.atsd-tab')).toHaveCount(3);
  await expect(page.locator('[data-atsd-tab="skills"] .n')).toHaveText('6');
  await expect(page.locator('[data-atsd-tab="impact"] .n')).toHaveText('3');
  await expect(page.locator('[data-atsd-tab="format"] .n')).toHaveText('Issues');

  // 4) 技能 Tab：缺失关键词 chips + AI 建议（不写「一键智能采纳」那类会自动改原文的话）
  await expect(page.locator('.atsd-kw')).toHaveCount(6);
  await expect(page.locator('.atsd-sug-list li')).toHaveCount(2);
  await expect(page.locator('.atsd-sug')).toContainText('LLM、Quantization、FlashAttention');
  await expect(page.locator('.atsd-sug')).toContainText('把「负责训练」改成可验证的量化结果');
  await expect(page.locator('.atsd-sug-btn')).toContainText('Optimize with selected keywords');

  // 5) 量化 / 格式 Tab
  await page.locator('[data-atsd-tab="impact"]').click();
  await expect(page.locator('.atsd-issue')).toHaveCount(3);
  await expect(page.locator('.atsd-panel')).toContainText('Run optimization to generate an acceptable rewrite');
  await page.locator('[data-atsd-tab="format"]').click();
  await expect(page.locator('.atsd-check')).toHaveCount(5);
  await expect(page.locator('.atsd-check.warn')).toHaveCount(1);
  await page.locator('[data-atsd-tab="skills"]').click();

  // 6) 右栏：评分环、四维横条、状态 callout、关键词覆盖、助理卡
  await expect(page.locator('.atsd-ring.g-risk')).toBeVisible();
  // 引擎恒返回六维；未参与的维度要明确标「未评估」，不能显示成 0 分
  await expect(page.locator('.atsd-bar')).toHaveCount(6);
  await expect(page.locator('.atsd-bar.muted')).toHaveCount(1);
  await expect(page.locator('.atsd-bar.muted .val')).toHaveText('N/A');
  await expect(page.locator('.atsd-verdict')).toContainText('被 ATS 初筛淘汰风险较高');
  // 第一组 = 技术架构（命中 8 个），第二组 = 核心空缺（6 个）
  await expect(page.locator('.atsd-kwg').nth(0).locator('.atsd-tag.ok')).toHaveCount(8);
  await expect(page.locator('.atsd-tag.miss')).toHaveCount(6);
  // 还没优化过 → 不再展示底部冗余的「AI 简历润色助理」下载卡，避免未知版本误导；历史入口收口到顶栏右上角
  await expect(page.locator('#atsDashA')).toBeHidden();
  await expect(page.locator('#v-diag [data-ats-export]')).toHaveCount(0);
  await expect(page.locator('#v-diag [data-ats-export-menu]')).toHaveCount(0);
  await expect(page.locator('#diagHistBtn')).toBeVisible();

  // 7) 点选优先覆盖关键词 → CTA 发起优化（focusKeywords 真的进了请求体）
  await page.locator('[data-atsd-kw="LLM"]').click();
  await expect(page.locator('.atsd-kw.on')).toHaveCount(1);
  await expect(page.locator('.atsd-kw.on')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-atsd-go]').click();

  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  // 专注对比模式：进入左右对照后隐藏诊断台，避免两套界面堆在同一页上下无限滚动
  await expect(page.locator('#v-ats')).toHaveClass(/\bis-runner\b/);
  await expect(page.locator('#atsDash')).toBeHidden();
  await expect.poll(() => Boolean(optimizeBody)).toBe(true);
  expect(optimizeBody).toMatchObject({ resumeId: 711, jobId: 1003, focusKeywords: ['LLM'], stream: true });

  // 8) 左右对照：3 处改动，flagged 的默认跳过（2/3 已采纳）
  await expect(page.locator('#atsRunner .cvline.mod')).toHaveCount(3);
  await expect(page.locator('.cmpstat')).toContainText('2 accepted');
  await expect(page.locator('.cmpverify')).toContainText('1');
  await expect(page.locator('#atsRunner .cvline.mod.skip')).toHaveCount(1);
  await expect(page.locator('#atsRunner .cvline.mod.skip')).toContainText('No source evidence');
  await expect(page.locator('#atsRunner .cvline.mod.skip .cvstate')).toContainText('Keeping original');
  await expect(page.locator('#atsRunner .cvline.mod.is-accepted .cvstate').first()).toContainText('Accepted · Included in version');
  await expect(page.locator('#atsRunner')).toContainText('Aligned keywords: LLM');
  await expect(page.locator('#atsRunner')).toContainText('Source: reduced VRAM footprint by 34%');
  await expect(page.locator('.cmpafter')).toContainText('68');
  await expect(page.locator('.cmpafter')).toContainText('84');
  await expect(page.locator('.cmpafter')).toHaveAttribute('title', 'Engine score with all changes accepted');
  // 对比范围工具栏：默认仅看改动，可按板块聚焦或展开完整简历
  await expect(page.locator('#atsRunner [data-atsx-scope="changes"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#atsRunner [data-atsx-sec="experience"]').click();
  await expect(page.locator('#atsRunner .atsx-mod')).toHaveCount(1);
  await page.locator('#atsRunner [data-atsx-sec="all"]').click();
  await page.locator('#atsRunner .atsx-scopeseg [data-atsx-scope="full"]').click();
  await expect(page.locator('#atsRunner .atsx-scopeseg [data-atsx-scope="full"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#atsRunner .atsx-scopeseg [data-atsx-scope="changes"]').click();
  // 改动类型是展示层按 before / after / evidence / jd_keywords 推导的标签
  await expect(page.locator('#atsRunner .cvtype.add')).toHaveCount(1);
  await expect(page.locator('#atsRunner .cvtype.add')).toContainText('Added');
  await expect(page.locator('#atsRunner .cvtype.up')).toHaveCount(2);
  await expect(page.locator('#atsRunner .cvtype.up').first()).toContainText('Enhanced');
  await expect(page.locator('#atsRunner .cvtag.flag')).toHaveCount(1);
  // 模块级确认：经历模块默认只采纳了 1/2；一键「✓ 全部采纳」直接全量采纳（含待复核条目，不阻断用户）
  const expMod = page.locator('#atsRunner .atsx-mod').filter({ hasText: 'Work Experience' });
  await expect(expMod.locator('.atsx-modstate')).toContainText('Partial (1/2)');
  await expMod.locator('[data-cvmodmode="skip"]').click();
  await expect(page.locator('.cmpstat')).toContainText('1 accepted');
  await expect(expMod.locator('.atsx-modstate')).toContainText('All skipped');
  await expect(expMod).toHaveClass(/\bmod-skipped\b/);
  await expMod.locator('[data-cvmodmode="accept"]').click();
  await expect(page.locator('.cmpstat')).toContainText('3 accepted');
  await expect(expMod.locator('.atsx-modstate')).toContainText('All accepted (2/2)');
  await expect(page.locator('#atsRunner [data-cvh="1"]')).toHaveAttribute('aria-pressed', 'true');

  // 全局一键「↺ Revert All / ✓ Replace All」：全简历 3 处改动一键全退、一键全换
  await page.locator('#atsRunner [data-atsx-bulk="skip"]').click();
  await expect(page.locator('.cmpstat')).toContainText('0 accepted');
  await expect(page.locator('#atsRunner [data-atsx-bulk="skip"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#atsRunner [data-atsx-bulk="accept"]').click();
  await expect(page.locator('.cmpstat')).toContainText('3 accepted');
  await expect(page.locator('#atsRunner [data-atsx-bulk="accept"]')).toHaveAttribute('aria-pressed', 'true');
  // 手动跳过第 2 处待复核条目回到 2/3，继续验证后续标签页与单条切换契约
  await page.locator('#atsRunner [data-cvh-id="1"][data-cvh-set="skip"]').click();
  await expect(page.locator('.cmpstat')).toContainText('2 accepted');
  await expect(page.locator('#atsRunner [data-cvh="1"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#atsRunner [data-cvh-id="1"][data-cvh-set="skip"]')).toHaveAttribute('aria-pressed', 'true');

  // 8b) 标签页：完整诊断报告 / 关键词覆盖雷达 / 历史版本，全部只读服务端数据
  await expect(page.locator('#atsRunner [data-atsx-tab]')).toHaveCount(4);
  await page.locator('#atsRunner [data-atsx-tab="report"]').click();
  await expect(page.locator('#atsRunner .atsx-repsum')).toContainText('68');
  await expect(page.locator('#atsRunner .atsx-repsum')).toContainText('84');
  await expect(page.locator('#atsRunner .atsx-repgrid')).toContainText('6-Dimension Breakdown');
  const metricCard = page.locator('#atsRunner .atsx-repcard').filter({ hasText: /Keywords & Quantification|Keywords & Impact/i });
  await expect(metricCard).toContainText('Hard skills 8/14');
  await expect(metricCard).toContainText('Hard skills 11/14');
  await expect(page.locator('#atsRunner .atsx-flags')).toContainText('42%');
  await page.locator('#atsRunner [data-atsx-tab="keywords"]').click();
  await expect(page.locator('#atsRunner .atsx-kwside')).toHaveCount(2);
  await expect(page.locator('#atsRunner .atsx-kwside').first()).toContainText('Matched 8/14');
  await expect(page.locator('#atsRunner .atsx-kwside').nth(1)).toContainText('Matched 11/14');
  await expect(page.locator('#atsRunner .atsx-kwchip').filter({ hasText: 'LLM' })).toContainText('Accepted 1/1');
  await page.locator('#atsRunner [data-atsx-tab="history"]').click();
  await expect(page.locator('#atsRunner .atsx-histrows .ah-item').first()).toBeVisible();
  await expect(page.locator('#atsRunner .atsx-histrows .ah-item')).toHaveCount(20);
  await expect(page.locator('#atsRunner')).toContainText('Optimization History');
  await page.locator('#atsRunner [data-atsx-tab="compare"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('.cmpstat')).toContainText('2 accepted');

  // 未保存前不能评分且禁止提前导出：顶部无下载按钮，底部导出菜单呈锁定态，无零散 MD/复制按钮
  await expect(page.locator('#atsScoreCard')).toContainText('Save your accepted changes first');
  await expect(page.locator('#atsScoreCard [data-ats-score]')).toHaveCount(0);
  await expect(page.locator('#atsRunner .atsx-head [data-ats-export]')).toHaveCount(0);
  await expect(page.locator('#atsRunner .atsx-head [data-ats-export-menu]')).toHaveCount(0);
  await expect(page.locator('#atsRunner .atsx-dock [data-ats-export-menu]')).toBeDisabled();
  await expect(page.locator('#atsRunner .atsx-dock > .atsx-dock-r > [data-ats-export]')).toHaveCount(0);

  if (process.env.ATS_EXP_SHOT_DIR) {
    await page.locator('.atsx-dock').scrollIntoViewIfNeeded();
    await settle(page, 150);
    await page.screenshot({ path: `${process.env.ATS_EXP_SHOT_DIR}/ats-exp-locked-1440-light.png` });
  }

  // 9) 明确的双态开关：点「✕ 跳过」还原原文，点「✓ 采纳」恢复优化版
  await page.locator('#atsRunner [data-cvh-id="0"][data-cvh-set="skip"]').click();
  await expect(page.locator('.cmpstat')).toContainText('1 accepted');
  await expect(page.locator('#atsRunner [data-cvcard="0"] .cvstate')).toContainText('Skipped · Keeping original');
  await expect(page.locator('#atsRunner [data-cvh="0"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#atsRunner [data-cvh="0"][data-cvh-set="accept"]').click();
  await expect(page.locator('.cmpstat')).toContainText('2 accepted');
  await expect(page.locator('#atsRunner [data-cvcard="0"] .cvstate')).toContainText('Accepted · Included in version');
  await expect(page.locator('#atsRunner [data-cvh="0"]')).toHaveAttribute('aria-pressed', 'true');

  // 10) 保存 → 同口径评分对比（引擎重评、零积分）
  await page.locator('[data-cvsave]').click();
  await expect(page.locator('.savedbar')).toContainText('Optimization Saved');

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

  // 保存后自动走引擎快照重评，无需再点按钮；且评分闭环卡提到对比区上方、保存按钮切为「已保存定稿」
  await expect(page.locator('#atsScoreCard')).toContainText('Engine rescore · 0 credits');
  await expect(page.locator('#atsScoreCard')).toContainText('+16 pts');
  await expect(page.locator('#atsScoreCard')).toContainText('关键词覆盖从 8/14 提升到 11/14');
  await expect(page.locator('[data-cvsave]')).toBeDisabled();
  await expect(page.locator('[data-cvsave]')).toContainText('Saved');
  const scoreTop = await page.locator('#atsScoreCard').boundingBox();
  const cmpTop = await page.locator('#atsRunner .cmp').boundingBox();
  expect(scoreTop && cmpTop && scoreTop.y < cmpTop.y).toBe(true);

  // 11) 采纳保存后解锁统一多格式导出菜单：选择 Word (.docx) 真的打到 /api/ai/optimize/export，且带当前采纳版
  const dockExportBtn = page.locator('#atsRunner .atsx-dock [data-ats-export-menu]');
  await expect(dockExportBtn).toBeEnabled();
  await dockExportBtn.click();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu')).toBeVisible();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="docx"]')).toBeVisible();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="pdf"]')).toBeVisible();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="md"]')).toBeVisible();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="copy"]')).toBeVisible();

  if (process.env.ATS_EXP_SHOT_DIR) {
    await page.locator('.atsx-dock').scrollIntoViewIfNeeded();
    await settle(page, 150);
    await page.screenshot({ path: `${process.env.ATS_EXP_SHOT_DIR}/ats-exp-open-1440-light.png` });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await settle(page, 150);
    await page.screenshot({ path: `${process.env.ATS_EXP_SHOT_DIR}/ats-exp-open-1440-dark.png` });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }

  await page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="docx"]').click();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu')).toBeHidden();
  await expect.poll(() => Boolean(exportBody)).toBe(true);
  expect(exportBody).toMatchObject({ format: 'docx', optimizationId: 1201 });
  expect(exportBody.resumeData).toBeTruthy();

  // 11b) 顶部已保存闭环卡也提供同一套多格式导出：PDF 直连服务端 /api/ai/optimize/export 产出纯文本层 .pdf 下载
  exportBody = null;
  const cardExportBtn = page.locator('#atsScoreCard [data-ats-export-menu]');
  await expect(cardExportBtn).toBeEnabled();
  await cardExportBtn.click();
  await expect(page.locator('#atsScoreCard .atsx-expmenu')).toBeVisible();
  const pdfDlPromise = page.waitForEvent('download');
  await page.locator('#atsScoreCard .atsx-expmenu [data-ats-export="pdf"]').click();
  const pdfDl = await pdfDlPromise;
  expect(pdfDl.suggestedFilename()).toContain('.pdf');
  await expect.poll(() => Boolean(exportBody)).toBe(true);
  expect(exportBody).toMatchObject({ format: 'pdf', optimizationId: 1201 });

  // 11c) 定稿后若再次修改采纳项，导出菜单立即重新锁定，需再次保存更新后才解锁
  await page.locator('#atsRunner [data-cvh-id="0"][data-cvh-set="skip"]').click();
  await expect(page.locator('#atsRunner .atsx-dock [data-ats-export-menu]')).toBeDisabled();
  await page.locator('#atsRunner [data-cvh="0"][data-cvh-set="accept"]').click();
  await page.locator('[data-cvsave]').click();
  await expect(page.locator('#atsRunner .atsx-dock [data-ats-export-menu]')).toBeEnabled();

  // 12) 返回诊断台：原诊断台同步展示已保存优化版闭环条（含本岗位定向导出菜单）与更新后的评分（68 → 84），底部无冗余助理卡
  await page.locator('#atsRunner [data-back="ats"]').first().click();
  await expect(page.locator('#atsDash')).toBeVisible();
  await expect(page.locator('#atsRunner')).toBeHidden();
  await expect(page.locator('#atsDashA')).toBeHidden();
  await expect(page.locator('#atsDashOptBanner')).toContainText('Saved Optimization');
  await expect(page.locator('#atsDashOptBanner')).toContainText('+16 pts');
  await expect(page.locator('#atsDashOptBanner [data-ats-export-scope="saved"] [data-ats-export-menu]')).toBeEnabled();
  await expect(page.locator('.atsd-opt-score')).toContainText('84');
  await expect(page.locator('.atsd-opt-score')).toContainText('+16 pts');
  await expect(page.locator('.atsd-bar .val.has-opt').first()).toBeVisible();
  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsWorkspace')).toBeVisible();
  await expect(page.locator('#atsHistoryList')).toContainText('68 → 84');
  await page.locator('[data-ats-hist="1201"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsDash')).toBeHidden();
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

  await page.goto('/app#diag');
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
  await expect(page.locator('#atsHistoryList')).toContainText('Showing 20 · More available');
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
  await expect(page.locator('[data-atsd-bring]')).toContainText('Optimize with 1 selected keyword(s)');
  // 原 DOM 节点仍在文档里：说明是局部更新，不是整块面板重绘
  expect(await handle?.evaluate((el) => el.isConnected)).toBe(true);

  await page.keyboard.press('Enter');
  await expect(chip).toBeFocused();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.atsd-kw.on')).toHaveCount(0);
  await expect(page.locator('[data-atsd-bring]')).toContainText('Optimize with selected keywords');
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

test('流式进度：stage / progress 事件驱动进度条与阶段高亮，result 到达后才出现对照', async ({ page, diagnostics }) => {
  await seedSession(page);
  const optimizeBodies: any[] = [];
  await page.route('**/api/ai/optimize', async (route: any) => {
    const req = route.request();
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/ai/optimize') {
      try { optimizeBodies.push(req.postDataJSON()); } catch { /* ignore */ }
      await route.continue({ headers: { ...req.headers(), 'x-mock-ats-delay': '400' } });
      return;
    }
    await route.continue();
  });

  await openDashboard(page);
  await page.locator('[data-atsd-go]').click();

  // 服务端进到 generate 阶段：前两阶段已完成，当前阶段高亮（aria-current + .on）
  await expect(page.locator('#atsRunner .ostep.on')).toContainText('Rewriting resume bullets with AI');
  await expect(page.locator('#atsRunner .ostep[aria-current="step"]')).toContainText('Rewriting resume bullets with AI');
  await expect(page.locator('#atsRunner .ostep.done')).toHaveCount(2);

  // 真实 progress 事件：副文案带已生成字数（>0），进度条停在 generate 区间（30%~92%），绝不是 100%
  const sub = page.locator('#atsRunner #optSub');
  await expect(sub).toContainText(/AI generating… [1-9]\d* chars written/);
  const width = await page.locator('#optFill').evaluate((el: HTMLElement) => parseFloat(el.style.width));
  expect(width).toBeGreaterThan(30);
  expect(width).toBeLessThan(92);
  expect(width).toBeLessThan(100);
  const ariaNow = Number(await page.locator('#optBar').getAttribute('aria-valuenow'));
  expect(ariaNow).toBeGreaterThan(30);
  expect(ariaNow).toBeLessThan(92);

  // result 尚未到达：左右对照不能提前出现
  await expect(page.locator('#atsRunner .cmp')).toHaveCount(0);

  // 后续 progress 事件的 chars 递增
  const firstChars = Number((await sub.innerText()).match(/([1-9]\d*) chars written/)?.[1] || 0);
  expect(firstChars).toBeGreaterThan(0);
  await expect.poll(async () => {
    const match = (await sub.innerText()).match(/([1-9]\d*) chars written/);
    return match ? Number(match[1]) : 0;
  }, { timeout: 5000 }).toBeGreaterThan(firstChars);

  // result 到达后才渲染左右对照，进度骨架被替换
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsRunner .optsteps')).toHaveCount(0);
  expect(optimizeBodies[0]).toMatchObject({ resumeId: 711, jobId: 1003, stream: true });

  await expectCleanConsole(diagnostics);
});

test('流式 error 事件：显示服务端人话错误并可重试，不卡在进度条', async ({ page, diagnostics }) => {
  await seedSession(page);
  let optimizeCalls = 0;
  await page.route('**/api/ai/optimize', async (route: any) => {
    const req = route.request();
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/ai/optimize') {
      optimizeCalls += 1;
      const headers: Record<string, string> = { ...req.headers(), 'x-mock-ats-delay': '80' };
      if (optimizeCalls === 1) headers['x-mock-ats-error'] = '1';
      await route.continue({ headers });
      return;
    }
    await route.continue();
  });

  await openDashboard(page);
  await page.locator('[data-atsd-go]').click();

  // 流内 error 事件走现有失败处理：toast 显示服务端消息，页面回到引导态而不是卡在进度条
  await expect(page.locator('#toastMsg')).toContainText('AI 优化暂时失败，请稍后重试（mock）');
  await expect(page.locator('#atsRunner .optsteps')).toHaveCount(0);
  await expect(page.locator('#atsRunner .rsec')).toContainText('Unable to start ATS optimization right now');
  await expect(page.locator('#atsRunner .cmp')).toHaveCount(0);

  // 重试：第二次请求走完整 SSE 流，正常出现左右对照
  await page.locator('#atsRunner [data-atsd-go]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  expect(optimizeCalls).toBe(2);

  await expectCleanConsole(diagnostics);
});

test('旧记录中的 JSON 数组改写：自动渲染成可读项目卡片，不把原始 JSON 暴露给用户', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.route('**/api/ai/optimize**', async (route: any) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'POST' && pathname === '/api/ai/optimize') {
      await route.fulfill({
        json: {
          optimization_id: 1299,
          original_data: {
            name: 'David Chen',
            contact: { email: 'david@university.edu', phone: '', location: 'SG', linkedin: '' },
            summary: '',
            skills: ['TypeScript', 'Node.js'],
            experience: [{ title: 'SWE Intern', company: 'Northstar', location: '', period: '2025', highlights: ['Built APIs'] }],
            education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2025', gpa: '' }],
            projects: [{ name: 'Distributed Job Scheduler', role: 'Developer', period: '2025', description: 'Java', highlights: ['1,000 tasks/min'] }],
            certifications: [],
          },
          resume_data: {
            name: 'David Chen',
            contact: { email: 'david@university.edu', phone: '', location: 'SG', linkedin: '' },
            summary: '',
            skills: ['TypeScript', 'Node.js', 'PostgreSQL'],
            experience: [{ title: 'SWE Intern', company: 'Northstar', location: '', period: '2025', highlights: ['Built APIs'] }],
            education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2025', gpa: '' }],
            projects: [{ name: 'Campus Marketplace', role: 'Full Stack Developer', period: 'Sep 2024 – Dec 2024', description: 'TypeScript, Node.js', highlights: ['Kept search under 250 ms'] }],
            certifications: [],
          },
          change_items: [{
            id: 'chg-json',
            section: 'projects',
            title: 'Reorder projects to highlight relevant tech stack',
            before: '',
            after: JSON.stringify([{
              name: 'Campus Marketplace',
              role: 'Full Stack Developer',
              period: 'Sep 2024 – Dec 2024',
              description: 'Built a full-stack marketplace using TypeScript, Node.js, React, and PostgreSQL.',
              highlights: ['Kept search responses below 250 ms across 50K listings.'],
            }]),
            rationale: 'Highlight TypeScript stack first',
            evidence: 'Campus Marketplace',
            jd_keywords: ['TypeScript', 'Node.js', 'PostgreSQL'],
          }],
        },
      });
      return;
    }
    await route.continue();
  });

  await openDashboard(page);
  await page.locator('[data-atsd-go]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsRunner .cvstruct-h')).toContainText('Campus Marketplace · Full Stack Developer');
  await expect(page.locator('#atsRunner .cvstruct-ul li')).toContainText('Kept search responses below 250 ms');
  await expect(page.locator('#atsRunner .cvnew')).not.toContainText('[{"name":');
  // 未改动板块（教育/工作/技能）自动折叠成单行提示条
  await expect(page.locator('#atsRunner .atsx-folded')).toContainText('3 unchanged section(s) collapsed');
  await expectCleanConsole(diagnostics);
});

test('历史记录二次编辑与区块隔离：重开已跳过改动的历史版 → 一键全部替换双向写回，且跳过技能词不误伤经历正文', async ({ page, diagnostics }) => {
  await seedSession(page);
  const patchPayloads: any[] = [];
  const legacySkippedRecord = {
    id: 1350,
    resume_id: 711,
    job_id: 1003,
    target_company: 'Meridian AI',
    target_position: 'Machine Learning Engineer, New Grad',
    target_region: 'sg',
    original_data: {
      name: 'David Chen',
      contact: { email: 'david@university.edu', phone: '', location: 'Singapore', linkedin: '' },
      summary: '',
      skills: ['Python'],
      experience: [{ title: 'SWE Intern', company: 'Google', location: 'SG', period: '2025', highlights: ['Built internal search service at Google'] }],
      education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2025', gpa: '' }],
      projects: [],
      certifications: [],
    },
    // 模拟此前两处改动均被跳过保存的历史记录（甚至未返回 optimized_content 仅返回 reviewed_content）
    reviewed_content: {
      name: 'David Chen',
      contact: { email: 'david@university.edu', phone: '', location: 'Singapore', linkedin: '' },
      summary: '',
      skills: ['Python'],
      experience: [{ title: 'SWE Intern', company: 'Google', location: 'SG', period: '2025', highlights: ['Built internal search service at Google'] }],
      education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2025', gpa: '' }],
      projects: [],
      certifications: [],
    },
    change_items: [
      {
        id: 'chg-skill-go',
        section: 'skills',
        title: 'Add Go',
        before: '',
        after: 'Go',
        rationale: 'Cover Go keyword',
        evidence: 'Go search service',
        jd_keywords: ['Go'],
        status: 'skipped',
      },
      {
        id: 'chg-exp-go',
        section: 'experience',
        title: 'Strengthen Google search bullet',
        before: 'Built internal search service at Google',
        after: 'Engineered distributed Go search service at Google, cutting p99 latency by 35%',
        rationale: 'Quantify search latency',
        evidence: 'Built internal search service at Google',
        jd_keywords: ['Go'],
        status: 'skipped',
      },
    ],
    original_score: 68,
    optimized_score: 68,
    updated_at: '2026-12-20T10:00:00Z',
  };

  await page.route('**/api/ai/optimize**', async (route: any) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'GET' && pathname === '/api/ai/optimize') {
      await route.fulfill({ json: { optimizations: [legacySkippedRecord], hasMore: false } });
      return;
    }
    if (req.method() === 'PATCH' && pathname === '/api/ai/optimize') {
      patchPayloads.push(req.postDataJSON());
      await route.fulfill({ json: { optimization: { id: 1350 } } });
      return;
    }
    await route.continue();
  });

  await openDashboard(page);
  await page.locator('[data-atsd-hist]').first().click();
  await page.locator('[data-ats-hist="1350"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('.cmpstat')).toContainText('0 accepted');

  // 1) 一键「✓ Replace All (2)」：此前已跳过的两处改动全部正向写回 resumeData
  await page.locator('#atsRunner [data-atsx-bulk="accept"]').click();
  await expect(page.locator('.cmpstat')).toContainText('2 accepted');
  await page.locator('[data-cvsave]').click();
  await expect.poll(() => patchPayloads.length).toBe(1);
  expect(patchPayloads[0].resumeData.skills).toEqual(['Python', 'Go']);
  expect(patchPayloads[0].resumeData.experience[0].highlights[0]).toBe(
    'Engineered distributed Go search service at Google, cutting p99 latency by 35%'
  );

  // 2) 仅跳过 skills 栏的 "Go" 再次保存：experience 里的 "Google" 与 "Go search service" 绝不能被串区误伤成 "ogle"
  await page.locator('#atsRunner [data-cvh-id="0"][data-cvh-set="skip"]').click();
  await expect(page.locator('.cmpstat')).toContainText('1 accepted');
  await page.locator('[data-cvsave]').click();
  await expect.poll(() => patchPayloads.length).toBe(2);
  expect(patchPayloads[1].resumeData.skills).toEqual(['Python']);
  expect(patchPayloads[1].resumeData.experience[0].company).toBe('Google');
  expect(patchPayloads[1].resumeData.experience[0].highlights[0]).toBe(
    'Engineered distributed Go search service at Google, cutting p99 latency by 35%'
  );

  await expectCleanConsole(diagnostics);
});

test('诊断工作台实时切换语言：格式检查项与当前状态结论随语种自动刷新（零积分、无整页刷新）', async ({ page, diagnostics }) => {
  await seedSession(page);
  const seenLocales: string[] = [];
  await page.route('**/api/ai/optimize/diagnose', async (route: any) => {
    const req = route.request();
    let body: any = {};
    try { body = req.postDataJSON() || {}; } catch { body = {}; }
    const loc = String(body.locale || req.headers()['x-liorvix-locale'] || 'en');
    seenLocales.push(loc);
    const upstream = await route.fetch();
    const json = await upstream.json();
    if (loc === 'en') {
      json.score.verdict = 'High risk of ATS rejection due to missing core skills: LLM, Quantization, FlashAttention.';
      json.format.checks = [
        { key: 'text_extractable', label: 'Text extractability', status: 'pass', detail: '100% (1 page / 1,280 chars)' },
        { key: 'layout_columns', label: 'Columns & tables', status: 'pass', detail: 'Single column, no tables — reading order is stable' },
      ];
    } else {
      json.score.verdict = '被 ATS 初筛淘汰风险较高，主要原因是核心技能缺口：LLM、Quantization、FlashAttention。';
      json.format.checks = [
        { key: 'text_extractable', label: '文字可提取率', status: 'pass', detail: '100%（1 页 / 1,280 字符）' },
        { key: 'layout_columns', label: '多栏 / 表格', status: 'pass', detail: '单栏、无表格，读取顺序稳定' },
      ];
    }
    await route.fulfill({ json });
  });

  await openDashboard(page);
  // 1) 初始英文态：格式检查与当前状态均为英文
  await page.locator('[data-atsd-tab="format"]').click();
  await expect(page.locator('#atsDashL .atsd-panel')).toContainText('Text extractability');
  await expect(page.locator('#atsDashR .atsd-verdict')).toContainText('High risk of ATS rejection');

  // 2) 在诊断页直接切到简体中文：零整页刷新，原地重拉诊断并切换成中文
  await page.locator('.side-prefs [data-lang-switch="side"] .lrx-lang-btn').click();
  await page.locator('.side-prefs [data-lang-switch="side"] [data-lang-choice="zh-CN"]').click();
  await expect(page.locator('#atsDashL .atsd-panel')).toContainText('文字可提取率');
  await expect(page.locator('#atsDashL .atsd-panel')).toContainText('单栏、无表格，读取顺序稳定');
  await expect(page.locator('#atsDashR .atsd-verdict')).toContainText('被 ATS 初筛淘汰风险较高');

  // 3) 切回英文：立刻再次刷新回英文，不再滞留中文缓存
  await page.locator('.side-prefs [data-lang-switch="side"] .lrx-lang-btn').click();
  await page.locator('.side-prefs [data-lang-switch="side"] [data-lang-choice="en"]').click();
  await expect(page.locator('#atsDashL .atsd-panel')).toContainText('Text extractability');
  await expect(page.locator('#atsDashR .atsd-verdict')).toContainText('High risk of ATS rejection');
  expect(seenLocales).toContain('zh-CN');
  expect(seenLocales[seenLocales.length - 1]).toBe('en');

  await expectCleanConsole(diagnostics);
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
      await page.goto('/app#diag');
      await setTheme(page, theme);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 20000 });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('.atsd-ring-v b')).toHaveText('68');
      await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);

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

test('A2-5: 项目多要点改写智能归位且右侧直出修改卡、不重复堆叠原文，多句要点自动拆行', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('lrx_lang', 'zh-CN');
    localStorage.setItem('lrx_theme', 'light');
  });
  await seedSession(page);

  const origResume = {
    name: 'Hongyu Hu',
    contact: { email: 'hongyu@berkeley.edu', phone: '', location: 'Berkeley, CA', linkedin: '' },
    summary: 'CS student focusing on distributed systems and data engineering.',
    skills: ['Python', 'GitHub Actions', 'TypeScript'],
    education: [{ degree: 'Bachelor', school: 'University of California, Berkeley', major: 'Computer Science', period: '2022 - 2026', gpa: '' }],
    projects: [{
      name: 'job-radar',
      role: 'Developer',
      period: '',
      description: '',
      highlights: [
        'Python, GitHub Actions, AI coding agent',
        'Normalizing → 75,000 records per pass from 5 heterogeneous APIs',
        'Diagnosed runs starting up to 7h53m late due to scheduling queues',
      ],
    }],
    experience: [{
      title: 'Software Intern',
      company: 'Acme Cloud',
      location: 'Remote',
      period: '2025-06 - 2025-09',
      highlights: [
        'Maintained internal build dashboards for 12 engineers',
        'Worked on Prometheus latency histogram and failure counter',
      ],
    }],
    certifications: [],
  };

  const historyRec = {
    id: 5502,
    resume_id: 701,
    job_id: 1001,
    target_company: 'University of Chicago',
    target_position: 'Post Award Administrator',
    target_region: 'United States',
    original_score: 34,
    optimized_score: 36,
    original_data: origResume,
    optimized_content: {
      ...origResume,
      projects: [{
        name: 'job-radar',
        role: 'Developer',
        period: '',
        description: '',
        highlights: [
          'Engineered an unattended pipeline normalizing 75,000 records per pass from 5 heterogeneous APIs into a unified schema, ensuring stable-key deduplication and failure isolation.',
          'Diagnosed and resolved scheduling delays of up to 7 hours by analyzing GitHub Actions execution patterns, optimizing run times through strategic scheduling adjustments.',
          'Built a verification layer with offline self-tests and dry-run modes to ensure reliability of agent-generated code, minimizing risk in automated workflows.',
        ],
      }],
    },
    reviewed_content: null,
    change_items: [
      {
        id: 'chg-proj-1',
        section: 'projects',
        title: '优化项目描述，突出从零构建和解决复杂问题的能力',
        before: '',
        after: 'Engineered an unattended pipeline normalizing 75,000 records per pass from 5 heterogeneous APIs into a unified schema, ensuring stable-key deduplication and failure isolation., Diagnosed and resolved scheduling delays of up to 7 hours by analyzing GitHub Actions execution patterns, optimizing run times through strategic scheduling adjustments., Built a verification layer with offline self-tests and dry-run modes to ensure reliability of agent-generated code, minimizing risk in automated workflows.',
        rationale: '将零散要点合并润色为结构化工程成果',
        evidence: 'Normalizing → 75,000 records per pass from 5 heterogeneous APIs',
        jd_keywords: ['build from the ground up', 'ambiguity'],
        status: 'pending',
      },
      {
        id: 'chg-exp-1',
        section: 'experience',
        title: '补充可观测性量化指标',
        before: 'Worked on Prometheus latency histogram and failure counter',
        after: 'Instrumented render stage with Prometheus latency histogram and failure counter, cutting incident triage time by 40%',
        rationale: '强化监控排查的业务影响',
        evidence: 'Prometheus latency histogram and failure counter',
        jd_keywords: ['observability'],
        status: 'pending',
      },
    ],
    created_at: '2026-12-28T07:00:00Z',
    updated_at: '2026-12-28T07:00:00Z',
  };

  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/ai/optimize**', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      await route.fulfill({ json: { optimizations: [historyRec], hasMore: false } });
      return;
    }
    await route.continue();
  });

  await page.goto('/app#diag');
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 20000 });
  await page.locator('[data-atsd-hist]').first().click();
  await page.locator('[data-ats-hist="5502"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();

  const projMod = page.locator('#atsRunner .atsx-mod').filter({ hasText: '项目经历' });
  // 1) 「仅看改动」默认态：job-radar 必须归位为改写（不是「新增」），且右侧只有改动卡片，绝不再重复渲染原始旧要点
  await expect(projMod.locator('.atsx-pane.before .cvctx')).toContainText('job-radar · Developer');
  await expect(projMod.locator('.atsx-pane.before .cvline.old')).toContainText('Normalizing → 75,000 records');
  await expect(projMod.locator('.atsx-pane.after .cvline.cvsub')).toHaveCount(0);
  await expect(projMod.locator('.atsx-pane.after .cvline.cvbul')).toHaveCount(0);
  await expect(projMod.locator('.atsx-pane.after .cvtype')).not.toContainText('新增');
  await expect(projMod.locator('.atsx-pane.after .cvnew .cvstruct-line')).toHaveCount(3);
  await expect(projMod.locator('.atsx-pane.after .cvnew')).not.toContainText('isolation., Diagnosed');

  // 2) 工作经历只有 1/2 条改动：仅看改动模式下不重复输出未改动要点，而给出单行「本板块另有 1 条原文保持不变」提示
  const expMod = page.locator('#atsRunner .atsx-mod').filter({ hasText: '工作经历' });
  await expect(expMod.locator('.atsx-pane.after .cvline.cvbul')).toHaveCount(0);
  await expect(expMod.locator('.atsx-modmore')).toContainText('1');

  if (process.env.ATS_DIFF_SHOT_DIR) {
    await settle(page, 200);
    await page.screenshot({ path: path.join(process.env.ATS_DIFF_SHOT_DIR, 'ats-diff-clean-1440-light.png'), fullPage: true });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.ATS_DIFF_SHOT_DIR, 'ats-diff-clean-1440-dark.png'), fullPage: true });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }

  // 3) 切至「完整简历」模式：被改写的 3 条项目旧要点在右侧就地替换为单张改动卡，仍不重复展示旧要点
  await page.locator('#atsRunner .atsx-scopeseg [data-atsx-scope="full"]').click();
  await expect(projMod.locator('.atsx-pane.after .cvline.cvbul')).toHaveCount(0);
  await expect(projMod.locator('.atsx-pane.after .cvline.mod')).toHaveCount(1);
  await expect(expMod.locator('.atsx-pane.after .cvline.cvbul.is-same')).toHaveCount(1);

  await expectCleanConsole(diagnostics);
});

test('A2-7: 诊断工作台移除冗余跨岗下载卡，顶栏展开历史，仅当前岗位已定稿时提供目标绑定多格式导出', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem('lrx_lang', 'zh-CN');
    localStorage.setItem('lrx_theme', 'light');
  });
  await seedSession(page);

  const exportBodies: any[] = [];
  const savedRecJobA = {
    id: 7201,
    resume_id: 711,
    job_id: 1003,
    target_company: 'Meridian AI',
    target_position: 'Machine Learning Engineer, New Grad',
    target_region: 'Singapore',
    original_score: 68,
    optimized_score: 84,
    original_data: {
      name: 'David Chen',
      contact: { email: 'david@university.edu', phone: '', location: 'Singapore', linkedin: '' },
      summary: 'ML engineer focusing on LLM inference.',
      skills: ['Python', 'PyTorch'],
      experience: [{ title: 'ML Intern', company: 'LabX', location: 'SG', period: '2025', highlights: ['Trained models'] }],
      education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2022 - 2026', gpa: '' }],
      projects: [],
      certifications: [],
    },
    optimized_content: {
      name: 'David Chen',
      contact: { email: 'david@university.edu', phone: '', location: 'Singapore', linkedin: '' },
      summary: 'ML engineer specializing in LLM inference and PyTorch.',
      skills: ['Python', 'PyTorch', 'LLM'],
      experience: [{ title: 'ML Intern', company: 'LabX', location: 'SG', period: '2025', highlights: ['Trained 7B LLM with PyTorch'] }],
      education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2022 - 2026', gpa: '' }],
      projects: [],
      certifications: [],
    },
    reviewed_content: {
      name: 'David Chen',
      contact: { email: 'david@university.edu', phone: '', location: 'Singapore', linkedin: '' },
      summary: 'ML engineer specializing in LLM inference and PyTorch.',
      skills: ['Python', 'PyTorch', 'LLM'],
      experience: [{ title: 'ML Intern', company: 'LabX', location: 'SG', period: '2025', highlights: ['Trained 7B LLM with PyTorch'] }],
      education: [{ degree: 'B.S.', school: 'NUS', major: 'CS', period: '2022 - 2026', gpa: '' }],
      projects: [],
      certifications: [],
    },
    change_items: [
      { id: 'c1', section: 'skills', title: 'Add LLM', before: '', after: 'LLM', rationale: 'Match JD', evidence: 'LLM', jd_keywords: ['LLM'], status: 'accepted' },
    ],
    created_at: '2026-12-28T06:00:00Z',
    updated_at: '2026-12-28T06:00:00Z',
  };

  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/optimize/job-options', (route) =>
    route.fulfill({
      json: {
        favorites: [
          { id: 1003, title: 'Machine Learning Engineer, New Grad', company: 'Meridian AI', region: 'Singapore' },
          { id: 1001, title: 'Inside Sales Representative', company: 'Teledyne FLIR', region: 'Hawthorne, CA, US' },
        ],
        applications: [],
      },
    })
  );
  await page.route('**/api/ai/optimize**', async (route) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'POST' && pathname === '/api/ai/optimize/diagnose') {
      const body = req.postDataJSON() || {};
      const upstream = await route.fetch();
      const json = await upstream.json();
      if (Number(body.jobId) === 1001) {
        json.target = { jobId: 1001, position: 'Inside Sales Representative', company: 'Teledyne FLIR', region: 'Hawthorne, CA, US', jdChars: 1450, jdKeywordCount: 15 };
        json.score.overall = 34;
      } else {
        json.target = { jobId: 1003, position: 'Machine Learning Engineer, New Grad', company: 'Meridian AI', region: 'Singapore', jdChars: 1820, jdKeywordCount: 14 };
        json.score.overall = 68;
      }
      await route.fulfill({ json });
      return;
    }
    if (req.method() === 'POST' && pathname === '/api/ai/optimize/export') {
      exportBodies.push(req.postDataJSON());
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition': 'attachment; filename="Meridian_AI.docx"',
        },
        body: Buffer.from('PK\x03\x04mock-docx'),
      });
      return;
    }
    if (req.method() === 'GET' && pathname === '/api/ai/optimize') {
      await route.fulfill({ json: { optimizations: [savedRecJobA], hasMore: false } });
      return;
    }
    await route.continue();
  });

  await page.goto('/app#diag');
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 20000 });
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('.atsd-ring-v b')).toHaveText('68');

  // 1) 当前目标为已优化岗位 A（Meridian AI）：顶部展示本岗位已保存闭环条 + 目标绑定多格式导出，底部无冗余助理卡
  await expect(page.locator('#atsDashA')).toBeHidden();
  await expect(page.locator('#atsDashOptBanner')).toBeVisible();
  const savedExpBtn = page.locator('#atsDashOptBanner [data-ats-export-scope="saved"] [data-ats-export-menu]');
  await expect(savedExpBtn).toBeEnabled();
  await savedExpBtn.click();
  await expect(page.locator('#atsDashOptBanner .atsx-expmenu-h')).toContainText('Meridian AI');
  if (process.env.ATS_DIAG_SHOT_DIR) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.ATS_DIAG_SHOT_DIR, 'diag-saved-1440-light.png') });
  }
  await page.locator('#atsDashOptBanner .atsx-expmenu [data-ats-export="docx"]').click();
  await expect.poll(() => exportBodies.length).toBe(1);
  expect(exportBodies[0]).toMatchObject({ optimizationId: 7201, format: 'docx' });

  // 2) 切换到未优化岗位 B（Teledyne FLIR）：绝不出现「AI 简历润色助理」下载卡，也绝不串岗显示岗位 A 的闭环条或导出入口
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.atsd-job-sel .lxsel-btn').click();
  await expect(page.locator('#diagJobSelect-pop')).toBeVisible();
  await page.locator('#diagJobSelect-pop [data-v="1001"]').click();
  await expect(page.locator('.atsd-ring-v b')).toHaveText('34');
  await expect(page.locator('#atsDashA')).toBeHidden();
  await expect(page.locator('#atsDashOptBanner')).toHaveCount(0);
  await expect(page.locator('#v-diag [data-ats-export]')).toHaveCount(0);
  await expect(page.locator('#v-diag [data-ats-export-menu]')).toHaveCount(0);

  if (process.env.ATS_DIAG_SHOT_DIR) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.ATS_DIAG_SHOT_DIR, 'diag-unopt-1440-light.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await settle(page, 150);
    await page.screenshot({ path: path.join(process.env.ATS_DIAG_SHOT_DIR, 'diag-unopt-1440-dark.png') });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }

  // 3) 顶栏右上角「优化历史」支持原地展开与再次点击收起，0 横向溢出
  const histBtn = page.locator('#diagHistBtn');
  await expect(histBtn).toBeVisible();
  await expect(histBtn).toHaveAttribute('aria-expanded', 'false');
  await histBtn.click();
  await expect(page.locator('#atsWorkspace')).toBeVisible();
  await expect(histBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#atsHistoryList')).toContainText('Meridian AI');
  await histBtn.click();
  await expect(page.locator('#atsWorkspace')).toBeHidden();
  await expect(histBtn).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await expectCleanConsole(diagnostics);
});
