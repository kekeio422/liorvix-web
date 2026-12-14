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
  id: 711,
  file_name: 'Mock_Ready_Resume.pdf',
  processing_status: 'ready',
  segmentation_confirmed: true,
  is_primary: true,
  updated_at: '2026-12-10T10:00:00+00:00',
  user_info: { name: 'David Chen', email: 'david@university.edu', region: 'Seattle, US' },
  segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
  profile: { skills: ['Go', 'TypeScript'], intention: { roles: ['Backend Engineer'] } },
};

function seedSession(page: any) {
  return page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'mock-tok-1',
      refresh_token: 'mock-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-mock', email: 'david@university.edu' },
    }));
  });
}

function seedMediaMock(page: any) {
  return page.addInitScript(() => {
    (window as any).__mockAllowMic = false;
    const fakeGetUserMedia = async (constraints: any) => {
      if (constraints && constraints.audio && !(window as any).__mockAllowMic) {
        const err = new Error('Permission denied');
        (err as any).name = 'NotAllowedError';
        throw err;
      }
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctor();
      const dest = ctx.createMediaStreamDestination();
      return dest.stream;
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: fakeGetUserMedia },
    });
  });
}

function sseResponse(frames: unknown[]) {
  return frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('');
}

test('AI Mock 备场与全真语音面试闭环：企业基因预览 -> 拒权拦截 -> 放行入场 -> turn-plan+对话 -> SVG雷达+反馈 -> 1440/390无溢出', async ({ page, diagnostics }) => {
  let turnPlanCalled = false;
  let feedbackPayload: any = null;

  await seedSession(page);
  await seedMediaMock(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-mock', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/interview/turn-plan', async (route) => {
    turnPlanCalled = true;
    await route.continue();
  });
  await page.route('**/api/interview/feedback', async (route) => {
    feedbackPayload = route.request().postDataJSON();
    await route.fulfill({ json: { success: true, status: 'pending_review' } });
  });
  await page.route('**/api/interview/chat', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.endInterview) {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'session.completed', sessionId: 501, revision: 3 },
        ]),
      });
      return;
    }
    if (body.answer) {
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 1, interviewer: { name: 'Tech Lead' }, revision: 2 },
          { type: 'interviewer.delta', content: '你刚才提到的缓存降级细节很好，可以再补充容量估算吗？' },
          { type: 'turn.completed', revision: 2 },
        ]),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 501, revision: 1 },
        { type: 'turn.started', round: 1, interviewer: { name: 'Tech Lead' }, revision: 1 },
        { type: 'interviewer.delta', content: '请讲一次你在高并发场景下优化延迟的经历。' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });
  await page.route('**/api/interview/summary', async (route) => {
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { phase: 'writing', content: '生成中...' },
        {
          done: true,
          report: {
            verdict: { pass: true, grade: 'A', overallScore: 89, hireLevel: 'Hire', vote: 'PASS', headline: '回答紧扣量化指标与系统取舍' },
            radar: [
              { dimension: '技术深度', score: 90, diagnosis: '原理清晰' },
              { dimension: '系统设计', score: 88, diagnosis: '取舍明确' },
              { dimension: '编码实践', score: 87, diagnosis: '边界完整' },
              { dimension: '沟通表达', score: 91, diagnosis: '条理清晰' },
              { dimension: '项目实证', score: 92, diagnosis: '指标充分' },
              { dimension: '文化匹配', score: 85, diagnosis: '协作意识强' },
            ],
            highlights: { best: { title: '缓存分层量化对比', reason: '完整说明 p99 从 180ms 降至 104ms' }, mistakes: ['可补充失败降级演练细节'] },
            actionPlan: { immediate: ['整理峰值容量推导模板'], practice: ['加练并发锁粒度题'] },
          },
        },
      ]),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);

  await expect(page.locator('#mockSetup .ms-dna')).toContainText('重视高并发工程落地');
  await expect(page.locator('[data-mock-start-configured]')).toBeDisabled();

  // Mic denied blocks start with explicit warning
  await page.click('[data-mock-mic-test]');
  await expect(page.locator('[data-mock-mic-error]')).toContainText('麦克风权限被拒绝');
  await expect(page.locator('[data-mock-start-configured]')).toBeDisabled();

  // Allow mic & pass preflight
  await page.evaluate(() => { (window as any).__mockAllowMic = true; });
  await page.click('[data-mock-mic-test]');
  await expect(page.locator('.ms-pill')).toContainText('设备就绪');
  await expect(page.locator('[data-mock-start-configured]')).toBeEnabled();

  // Enter room & receive opening question
  await page.click('[data-mock-start-configured]');
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riQ')).toContainText('高并发场景下优化延迟');
  await expect(page.locator('#riSend')).toBeEnabled();

  // Submit answer (triggers turn-plan + chat follow-up)
  await page.fill('#riText', '我通过多级缓存和异步预热把 p99 降到了 104ms。');
  await page.click('#riSend');
  await expect(page.locator('#riQ')).toContainText('容量估算');
  expect(turnPlanCalled).toBe(true);

  // End interview -> SVG radar report + feedback (<6 -> pending_review)
  await page.click('[data-riend]');
  await expect(page.locator('#riRep .ri-radar-svg')).toBeVisible();
  await expect(page.locator('#riRep')).toContainText('回答紧扣量化指标');

  await page.click('[data-fb-score="4"]');
  await page.fill('#riFbText', '希望增加更多系统设计白板追问');
  await page.click('[data-fb-submit]');
  await expect(page.locator('.ri-fb-done')).toContainText('教研人工审查队列');
  expect(feedbackPayload).toMatchObject({ sessionId: 501, realismScore: 4 });

  // 1440 & 390 zero horizontal overflow check on setup page
  await page.click('#riRep [data-riclose]');
  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(deskOverflow).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  const mobOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(mobOverflow).toBeLessThanOrEqual(1);

  await expectCleanConsole(diagnostics);
});

test('历史全真面试报告回看：从服务端列表加载完整 SVG 雷达图与可折叠对话记录', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-mock', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);

  await expect(page.locator('.ms-hist-row')).toContainText('Northwind Cloud');
  await page.click('[data-mock-history-id="901"]');
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riRep .ri-radar-svg')).toBeVisible();
  await expect(page.locator('#riRep')).toContainText('结构清晰、指标意识强');
  await expect(page.locator('.ri-tr-details')).toContainText('展开完整对话记录（2 条）');

  await expectCleanConsole(diagnostics);
});
