import { test, expect } from '../helpers/diagnostics';

/**
 * ATS 真实登录会话 E2E（只在测试栈跑，由根仓 scripts/test-env/run-ats-browser-e2e.mjs 编排）。
 *
 * 与 ats-dashboard.spec.ts 的区别：这里没有 page.route mock，数据来自：
 *   - 真实 /login 邮箱密码登录（测试栈 Supabase 里的一次性用户）
 *   - 真实 GET /api/resume（编排脚本写入的已确认简历）
 *   - 真实 POST /api/ai/optimize/diagnose（确定性引擎，零积分）
 *
 * 断言口径：登录拿到真实 Supabase session；页面分数/画像由接口响应驱动；历史为空说明没有
 * fixture 兜底；页面不抛异常。
 */

const EMAIL = process.env.ATS_E2E_EMAIL || '';
const PASSWORD = process.env.ATS_E2E_PASSWORD || '';
const RESUME_NAME = process.env.ATS_E2E_RESUME_NAME || 'ATS_E2E_Resume.pdf';

const JD_TEXT = `Research Intern, NLP - Meridian
We are hiring a Research Intern to work on applied NLP.

Responsibilities
- Train and fine-tune LLM and transformer models
- Run distributed training experiments

Requirements
- Proficiency with Python and PyTorch
- Experience with LLM, LoRA and quantization
- Familiarity with PyTorch Distributed and FlashAttention
- Hands-on experience with BERT or RoBERTa
- Strong communication and collaboration skills

Nice to have
- Experience with CUDA and Triton kernels`;

test('真实登录会话：/login → #ats → 粘贴外部 JD → 真实引擎诊断', async ({ page, diagnostics }) => {
  test.skip(!EMAIL || !PASSWORD, '设置 ATS_E2E_EMAIL / ATS_E2E_PASSWORD 后运行（用根仓 run-ats-browser-e2e.mjs）');
  test.setTimeout(120000);
  const badResponses: string[] = [];
  page.on('response', (res) => {
    if (res.status() < 400) return;
    const pathname = new URL(res.url()).pathname;
    badResponses.push(`${res.status()} ${res.request().method()} ${pathname}`);
  });

  // ---- 1) 真实登录页：邮箱 + 密码，成功后跳回工作台 -------------------------------------------------
  await page.goto('/login?next=%2Fapp%23ats');
  await expect(page.locator('#email')).toBeVisible();
  await page.fill('#email', EMAIL);
  await page.fill('#pwd', PASSWORD);
  await page.click('#submitBtn');
  await page.waitForURL((url) => url.pathname === '/app' && url.hash === '#ats', { timeout: 30000 });
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 45000 });

  const session = await page.evaluate(() => {
    const raw = localStorage.getItem('liorvix.auth.session.v1');
    return raw ? JSON.parse(raw) : null;
  });
  expect(session?.user?.email, '会话来自真实登录接口').toBe(EMAIL);
  expect(typeof session?.access_token === 'string' && session.access_token.length > 20, '拿到真实 access_token').toBe(true);

  // ---- 2) 真实简历：只展示服务端返回的已确认简历 --------------------------------------------------
  await expect(page.locator('#atsDashL')).toContainText('选一个目标岗位开始诊断', { timeout: 30000 });

  // ---- 3) 粘贴外部 JD → 真实 diagnose（零积分） ---------------------------------------------------
  await page.locator('#atsDashL [data-atsd-target]').click();
  await expect(page.locator('#atsWorkspace')).toBeVisible();
  await page.locator('[data-ats-src="paste"]').click();
  await page.fill('#atsPastePos', 'Research Intern, NLP');
  await page.fill('#atsPasteJd', JD_TEXT);

  const diagnoseResponse = page.waitForResponse(
    (res) => res.url().includes('/api/ai/optimize/diagnose') && res.request().method() === 'POST'
  );
  await page.locator('[data-ats-run-custom]').click();
  const response = await diagnoseResponse;
  expect(response.status()).toBe(200);
  const diagnosis = await response.json();

  expect(diagnosis.engine?.name, '响应来自真实 ATS 引擎').toBe('Liorvix ATS');
  expect(Array.isArray(diagnosis.score?.dimensions), '六维分数存在').toBe(true);
  expect(diagnosis.score.dimensions.length).toBe(6);

  // UI 必须与响应同口径，而不是写死的示例分数
  await expect(page.locator('.atsd-ring-v b')).toHaveText(String(diagnosis.score.overall));
  await expect(page.locator('#atsEngineBadge')).toContainText(diagnosis.engine.name);
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText(RESUME_NAME);
  await expect(page.locator('.atsd-verdict')).toContainText(diagnosis.score.verdict);
  await expect(page.locator('.atsd-bar')).toHaveCount(6);
  await expect(page.locator('.atsd-kw')).toHaveCount(diagnosis.keywords.hard.missing.length);

  // ---- 4) 服务端历史为空：确认没有 fixture 兜底 ---------------------------------------------------
  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsHistoryList')).toContainText('暂无历史记录', { timeout: 15000 });

  // ---- 5) 浏览器侧无未捕获异常；资源加载类 console error 不算产品错误 --------------------------------
  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
  const appErrors = diagnostics.consoleErrors.filter((text) => !/Failed to load resource/i.test(text));
  expect(appErrors, '前台 console.error').toEqual([]);
  // 只看 ATS / 登录链路依赖的接口；前端启动时的 /api/jobs 等其它模块不在本用例范围（由各自用例覆盖）。
  const scopedPaths = [
    '/api/auth/login', '/api/auth/config', '/api/auth/me', '/api/resume',
    '/api/credits', '/api/optimize/job-options', '/api/ai/optimize',
  ];
  const scopedFailures = badResponses.filter((line) => scopedPaths.some((p) => line.includes(p)));
  expect(scopedFailures, 'ATS 链路接口不应有 4xx/5xx').toEqual([]);
});
