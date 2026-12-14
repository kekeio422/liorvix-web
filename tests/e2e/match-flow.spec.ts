import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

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

const confirmedResume = {
  id: 701,
  file_name: 'Match_Pro_Resume.pdf',
  processing_status: 'ready',
  segmentation_confirmed: true,
  is_primary: true,
  updated_at: '2026-12-10T10:00:00+00:00',
  user_info: { name: 'Claire Wu', email: 'claire@university.edu' },
  segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
  profile: { intention: { roles: ['Software Engineer'], visaStatus: 'us_opt' } },
};

const sampleMatches = [
  {
    job_id: 8001,
    job_title: 'Software Engineer, New Grad',
    company: 'Stripe',
    region: 'San Francisco, US',
    match_score: 91,
    confidence: 88,
    recommendation_type: 'apply_now',
    match_reason: '核心后端与 Go/TypeScript 经验高度匹配',
    evidence: ['简历中 Stripe 实习经历与分布式任务系统高度贴合'],
    key_gaps: ['建议补充高并发监控指标'],
    score_breakdown: { ats: 92, keywords: 90, experience: 88, evidence: 93, region: 95, profile_fit: 90 },
    explain_status: 'ready',
  },
  {
    job_id: 8002,
    job_title: 'Backend Engineer',
    company: 'Datadog',
    region: 'New York, US',
    match_score: 84,
    confidence: 80,
    recommendation_type: 'improve_then_apply',
    match_reason: '系统性能调优背景契合，可补充可观测性工具词条',
    evidence: ['具备 Go 与 PostgreSQL 实战'],
    key_gaps: ['缺少 OpenTelemetry 关键词'],
    score_breakdown: { ats: 84, keywords: 80, experience: 86, evidence: 85, region: 92, profile_fit: 84 },
    explain_status: 'ready',
  },
  {
    job_id: 8003,
    job_title: 'Platform Engineer',
    company: 'Linear',
    region: 'Remote, US',
    match_score: 79,
    confidence: 76,
    recommendation_type: 'improve_then_apply',
    match_reason: '全栈工程基础扎实，偏平台方向可再对齐 CI/CD 案例',
    evidence: ['具备 TypeScript 全栈交付经验'],
    key_gaps: ['需补基础设施自动化经验'],
    score_breakdown: { ats: 78, keywords: 76, experience: 80, evidence: 80, region: 90, profile_fit: 79 },
    explain_status: 'ready',
  },
];

function seedSession(page: any) {
  return page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'match-tok-1',
      refresh_token: 'match-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-match', email: 'claire@university.edu' },
    }));
  });
}

test('AI 选岗闭环：历史恢复（不重扣费）-> 反馈纠偏 -> 勾选批量重评（1440/390 无溢出）', async ({ page, diagnostics }) => {
  let postMatchCalls = 0;
  let lastPostBody: any = null;
  let feedbackBody: any = null;

  await seedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-match', email: 'claire@university.edu', displayName: 'Claire', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/ai/match**', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          match: null,
          matches: sampleMatches,
          restored: true,
          resume_profile_version: 1,
          match_summary: { created_at: '2026-12-11T05:00:00Z' },
        },
      });
      return;
    }
    postMatchCalls += 1;
    lastPostBody = route.request().postDataJSON();
    const sse = [
      `data: ${JSON.stringify({ type: 'stage', stage: 'ranking' })}\n\n`,
      `data: ${JSON.stringify({ type: 'done', payload: { matches: sampleMatches.slice(0, 2), match_summary: { created_at: '2026-12-11T06:00:00Z' } } })}\n\n`,
    ].join('');
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
      body: sse,
    });
  });
  await page.route('**/api/ai/match/feedback', async (route) => {
    feedbackBody = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#match`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  // 1) 自动恢复最近一次结果且不发 POST /api/ai/match
  await expect(page.locator('#matchRestoredBar')).toBeVisible();
  await expect(page.locator('.mcard2')).toHaveCount(3);
  expect(postMatchCalls).toBe(0);

  // 2) 提交反馈纠偏
  const inaccurateBtn = page.locator('[data-mfb="inaccurate"][data-mfb-id="8001"]');
  await inaccurateBtn.click();
  await expect(inaccurateBtn).toHaveClass(/\bon\b/);
  expect(feedbackBody).toEqual({ resumeId: 701, jobId: 8001, feedback: 'inaccurate' });

  // 3) 勾选 2 条结果卡发起批量重评
  await page.locator('[data-msel="8001"]').click();
  await page.locator('[data-msel="8002"]').click();
  await expect(page.locator('#matchBatchBar')).toBeVisible();
  await page.locator('[data-mbatch-run]').click();

  await expect.poll(() => postMatchCalls).toBe(1);
  expect(lastPostBody.jobIds).toEqual([8001, 8002]);
  await expect(page.locator('.mcard2')).toHaveCount(2);

  // 4) 1440 & 390 无横向溢出
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await settle(page);
  expectCleanConsole(diagnostics);
});
