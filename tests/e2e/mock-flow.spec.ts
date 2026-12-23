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
    (window as any).__mockAllowCam = false;
    const fakeGetUserMedia = async (constraints: any) => {
      if (constraints && constraints.video && !(window as any).__mockAllowCam) {
        const err = new Error('Requested device not found');
        (err as any).name = 'NotFoundError';
        throw err;
      }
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
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });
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
  await expect(page.locator('#mockBox')).toBeVisible();
  // 通过「从公司库选岗」弹窗挑选公司与岗位，进入二级页后只锁定该岗位、不再重复选岗
  await page.click('#mockCustomOpen');
  await expect(page.locator('#mockPickMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.click('#mockPickConfirm');
  await settle(page);

  await expect(page.locator('#mockSetup .ms-target-card')).toBeVisible();
  await expect(page.locator('#mockSetup .ms-src-tag')).toContainText('From Company Library');
  await expect(page.locator('#msJobSel')).toHaveCount(0);
  await expect(page.locator('#mockSetup .ms-tabs')).toHaveCount(0);
  await expect(page.locator('#mockSetup .ms-hint')).toContainText('重视高并发工程落地');
  await expect(page.locator('[data-mock-start-configured]')).toBeDisabled();

  // Camera unavailable shows non-blocking notice and does not block voice interview
  await page.click('[data-mock-cam-toggle]');
  await expect(page.locator('[data-mock-cam-notice]')).toContainText('does not block your interview');
  await expect(page.locator('[data-mock-start-configured]')).toBeDisabled();

  // Mic denied blocks start with explicit warning
  await page.click('[data-mock-mic-test]');
  await expect(page.locator('[data-mock-mic-error]')).toContainText('Microphone permission denied');
  await expect(page.locator('[data-mock-start-configured]')).toBeDisabled();

  // Allow mic & pass preflight (camera still unavailable -> start enabled in voice mode)
  await page.evaluate(() => { (window as any).__mockAllowMic = true; });
  await page.click('[data-mock-mic-test]');
  await expect(page.locator('#mockDevicePill')).toContainText('Device check: Ready');
  await expect(page.locator('[data-mock-start-configured]')).toBeEnabled();
  await expect(page.locator('[data-mock-start-configured]')).toContainText('Start Live Voice Interview');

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
  await expect(page.locator('.ri-fb-done')).toContainText('human quality review');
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
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);

  await expect(page.locator('.ms-rep-row')).toContainText('Northwind Cloud');
  await page.click('[data-mock-history-id="901"]');
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riRep .ri-radar-svg')).toBeVisible();
  await expect(page.locator('#riRep')).toContainText('结构清晰、指标意识强');
  await expect(page.locator('.ri-tr-details')).toContainText('Expand full transcript (2 messages)');

  await expectCleanConsole(diagnostics);
});

test('面试间二级界面：顶栏进程/考察维度/暂停与跳过/对话抽屉，1440+390 无横向溢出', async ({ page, diagnostics }) => {
  let skipCalls = 0;
  let skipInputSource = '';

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
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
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
    if (body.skipQuestion) {
      skipCalls += 1;
      skipInputSource = String(body.inputSource || '');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseResponse([
          { type: 'turn.started', round: 1, interviewer: { name: 'Tech Lead' }, revision: 2 },
          { type: 'interviewer.delta', content: '如果 QPS 再翻三倍，你的缓存方案先从哪里崩？' },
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
        { type: 'interviewer.delta', content: '聊聊你在长文本微调里怎么优化注意力机制与显存限制。' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });
  await page.route('**/api/interview/summary', async (route) => {
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([{ done: true, skipped: true }]),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);
  await expect(page.locator('#mockBox')).toBeVisible();
  await page.click('#mockCustomOpen');
  await expect(page.locator('#mockPickMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#mockPickConfirm')).toBeEnabled();
  await page.click('#mockPickConfirm');
  await settle(page);
  await page.evaluate(() => { (window as any).__mockAllowMic = true; });
  await page.click('[data-mock-mic-test]');
  await expect(page.locator('#mockDevicePill')).toContainText('Device check: Ready');
  await page.click('[data-mock-start-configured]');
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#riQ')).toContainText('注意力机制');

  // 经典视频面试间骨架：顶栏（岗位/简历/轮次/计时/字幕开关/结束）+ 双 16:9 视频卡片（声波画布 + 摄像头）+ 底部语音控制
  await expect(page.locator('#riTitle')).toContainText('Software Engineer, New Grad');
  await expect(page.locator('#rirResumeName')).toContainText('Mock_Ready_Resume.pdf');
  await expect(page.locator('#rirTimer')).toHaveText(/^\d{2}:\d{2}$/);
  await expect(page.locator('#riVoicePill')).toContainText('Live');
  await expect(page.locator('#rirRoundBars .rir-rbar')).toHaveCount(1);
  await expect(page.locator('#riWaveCanvas')).toBeVisible();
  await expect(page.locator('#riCamPlaceholder')).toBeVisible();
  await expect(page.locator('#rirAgent')).toContainText(/Waiting for your answer|Listening to your answer/);
  await expect(page.locator('#riNextRound')).toBeHidden();
  await expect(page.locator('#riInterrupt')).toBeHidden();

  // 字幕开关：默认开启，点击可隐藏与重新开启
  await expect(page.locator('#riSubtitleBox')).toBeVisible();
  await page.click('[data-ri-subtoggle]');
  await expect(page.locator('#riSubtitleBox')).toBeHidden();
  await page.click('[data-ri-subtoggle]');
  await expect(page.locator('#riSubtitleBox')).toBeVisible();

  // 暂停：计时冻结、作答入口禁用、状态与文案同步；继续后恢复
  await page.click('[data-ri-pause]');
  await expect(page.locator('#rirPauseLabel')).toHaveText('Resume');
  await expect(page.locator('#rirAgent')).toContainText('Interview paused');
  await expect(page.locator('#riVoicePill')).toContainText('Paused');
  await expect(page.locator('#riSend')).toBeDisabled();
  const frozenA = await page.locator('#rirTimer').textContent();
  await page.waitForTimeout(1500);
  await expect(page.locator('#rirTimer')).toHaveText(frozenA || '');
  await page.click('[data-ri-pause]');
  await expect(page.locator('#rirPauseLabel')).toHaveText('Pause');
  await expect(page.locator('#riSend')).toBeEnabled();

  // 跳过此问：走 /api/interview/chat 的 skipQuestion 推进（inputSource 为 typed 防止 DB COMMIT_FAILED）
  await page.click('[data-ri-skip]');
  await expect(page.locator('#riQ')).toContainText('QPS');
  expect(skipCalls).toBe(1);
  expect(skipInputSource).toBe('typed');
  await expect(page.locator('#rirChatN')).toHaveText(/^[1-9]\d*$/);

  // 对话记录抽屉开合
  await page.click('[data-ri-chat]');
  await expect(page.locator('#rirChatDrawer')).toBeVisible();
  await page.click('[data-ri-chat]');
  await expect(page.locator('#rirChatDrawer')).toBeHidden();

  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(deskOverflow).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  const mobOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(mobOverflow).toBeLessThanOrEqual(1);
  await expect(page.locator('#riWaveCanvas')).toBeVisible();

  // 无有效作答直接结束面试：进入全屏暖纸结束摘要页（不再是黑底孤岛小卡片），390/1440 均无横向溢出
  await page.click('[data-riend]');
  await expect(page.locator('#riMask')).toHaveClass(/\bis-report\b/);
  await expect(page.locator('#riRep .rirep-empty-hero')).toBeVisible();
  await expect(page.locator('#riRep .rirep-guide-card')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await expectCleanConsole(diagnostics);
});

test('Mock 统一入口：队列「开始模拟」落到面试台并预选该岗位，不再弹老的 runner 卡片', async ({ page, diagnostics }) => {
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
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await settle(page);

  // 收藏一个岗位 → 同时进入 ATS & Mock 队列并亮起侧栏数字气泡
  const card = page.locator('#rows .job').first();
  const jobTitle = (await card.locator('.jt').first().textContent()) || '';
  await card.locator('[data-save]').click();
  await expect(page.locator('#rows .job [data-save].on').first()).toBeVisible();
  await expect(page.locator('#nbAts')).toHaveText('1');
  await expect(page.locator('#nbMock')).toHaveText('1');

  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);
  const runBtn = page.locator('#mockList [data-run="mock"]').first();
  await expect(runBtn).toBeVisible();
  await runBtn.click();

  // 未做 ATS 优化的岗位先弹 #gdMask 提醒，选「直接开始」再进入 L2 面试准备台
  await expect(page.locator('#gdMask')).toHaveClass(/\bon\b/);
  await page.locator('#gdMask [data-gdraw]').click();
  await settle(page);

  // 落到新面试台：老 runner 卡片保持隐藏，只锁定当前收藏岗位，不再出现选岗下拉
  await expect(page.locator('#mockRunner')).toBeHidden();
  await expect(page.locator('#mockSetup')).toBeVisible();
  await expect(page.locator('#mockSetup .ms-target-card')).toContainText(jobTitle.trim().slice(0, 12));
  await expect(page.locator('#mockSetup .ms-src-tag')).toContainText('From Saved / Queue');
  await expect(page.locator('#msJobSel')).toHaveCount(0);
  await expect(page.locator('#mockSetup .ms-tabs')).toHaveCount(0);
  await expect(page.locator('[data-mock-start-configured]')).toBeVisible();

  await page.locator('[data-mock-back-list]').click();
  await expect(page.locator('#mockBox')).toBeVisible();
  await expect(page.locator('#mockSetup')).toBeHidden();

  await expectCleanConsole(diagnostics);
});

test('ATS 优化后自动加入 AI Mock 待模拟列表，且 AI Mock 列表准确显示每个岗位的用户 ATS 状态', async ({ page, diagnostics }) => {
  await seedSession(page);
  await seedMediaMock(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-mock-ats', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await settle(page);

  // 1) 在岗位列表对第 2 个岗位（Helio Systems，id=1002）点「ATS 优化 -> 立即优化」，不收藏它
  const secondCard = page.locator('#rows .job').nth(1);
  const targetTitle = ((await secondCard.locator('.jt').first().textContent()) || '').trim();
  await secondCard.locator('[data-ats]').click();
  await expect(page.locator('#askMask')).toHaveClass(/\bon\b/);
  await page.click('#askNow');
  await settle(page);

  // 同时先对第 1 个岗位仅收藏（不跑 ATS），用于对比「ATS 待优化」状态
  // 先完成第 2 个岗位的 ATS 一键优化（未保存前应自动进入 AI Mock，状态为「ATS 待确认保存」）
  await expect(page.locator('[data-atsd-go]')).toBeVisible();
  await page.locator('[data-atsd-go]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();

  // 侧栏 AI Mock 气泡已自动变为 1
  await expect(page.locator('#nbMock')).toHaveText('1');

  // 保存优化并完成同口径重评（mock server 返回 68 -> 84）
  await page.locator('[data-cvsave]').click();
  await expect(page.locator('#atsScoreCard')).toBeVisible();

  // 切到岗位页：收藏第 1 个岗位（只进待办不跑 ATS → 「ATS 待优化」），再把第 4 个岗位单独放进 AI Mock（「ATS 未优化」）
  await page.click('#snav [data-go="jobs"]');
  await settle(page);
  const firstCard = page.locator('#rows .job').nth(0);
  await firstCard.locator('[data-save]').click();
  await expect(firstCard.locator('[data-save].on')).toBeVisible();

  const fourthCard = page.locator('#rows .job').nth(3);
  await fourthCard.locator('[data-mock]').click();
  await expect(page.locator('#askMask')).toHaveClass(/\bon\b/);
  await page.click('#askLater');
  await settle(page);

  // 2) 进入 AI Mock 列表，验证 3 个待模拟岗位及其 ATS 状态标签
  await page.click('#snav [data-go="mock"]');
  await settle(page);
  await expect(page.locator('#mockBox')).toBeVisible();
  await expect(page.locator('#mockList .qit')).toHaveCount(3);

  const optRow = page.locator('#mockList .qit', { hasText: targetTitle });
  await expect(optRow).toBeVisible();
  await expect(optRow.locator('.mock-ats-st.is-done')).toContainText('ATS Optimized · 68→84');
  await expect(optRow.locator('.pil.wait')).toContainText('Queued');

  // 校验状态标签与「待模拟」高度一致且紧邻其左侧
  const geo = await optRow.evaluate((el) => {
    const ats = el.querySelector('.mock-ats-st')!.getBoundingClientRect();
    const pil = el.querySelector('.pil')!.getBoundingClientRect();
    return {
      atsH: Math.round(ats.height),
      pilH: Math.round(pil.height),
      atsRight: Math.round(ats.right),
      pilLeft: Math.round(pil.left),
    };
  });
  expect(geo.atsH).toBe(geo.pilH);
  expect(geo.atsRight).toBeLessThanOrEqual(geo.pilLeft);

  // 其余两种 ATS 状态同时展示
  await expect(page.locator('#mockList .mock-ats-st.is-wait')).toContainText('ATS Queued');
  await expect(page.locator('#mockList .mock-ats-st.is-none')).toContainText('Not Optimized');

  // 3) 点击已 ATS 优化岗位的「开始模拟」直接进 L2 面试台，不再弹 #gdMask
  await optRow.locator('[data-run="mock"]').click();
  await settle(page);
  await expect(page.locator('#gdMask')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#mockSetup')).toBeVisible();
  await expect(page.locator('#mockSetup .ms-target-card')).toContainText(targetTitle.slice(0, 12));

  // 返回列表，点 ATS 已优化状态标签直接跳回 ATS 对照页
  await page.click('[data-mock-back-list]');
  await expect(page.locator('#mockBox')).toBeVisible();
  await optRow.locator('.mock-ats-st.is-done').click();
  await settle(page);
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();

  // 切回 AI Mock 检查 1440px & 390px 零横向溢出
  await page.click('#snav [data-go="mock"]');
  await settle(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await expectCleanConsole(diagnostics);
});

test('跨页面「岗位信息」按钮弹出同款岗位详情，且抽屉内按钮状态随用户使用实时变化', async ({ page, diagnostics }) => {
  await seedSession(page);
  await seedMediaMock(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-jobinfo', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);

  // 1) ATS 一级页服务端「历史优化记录」行带「岗位信息」按钮 → 点开同款 #jobDlg，ATS 按钮应显示「ATS 已优化 · 68→84」
  const atsL1Box = await page.locator('#atsBox').boundingBox();
  const atsL1Head = await page.locator('#v-ats .ats-l1-head').boundingBox();
  expect(atsL1Box).not.toBeNull();
  expect(atsL1Head).not.toBeNull();

  const histInfoBtn = page.locator('#atsServerHist .ms-rep-row [data-job-info]').first();
  await expect(histInfoBtn).toBeVisible();
  await histInfoBtn.click();
  await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#jobDlg [data-jdats]')).toContainText('ATS Optimized · 68→84');
  await expect(page.locator('#jobDlg [data-jdsave]')).toContainText('Bookmark');
  await expect(page.locator('#jobDlg [data-jdmock]')).toContainText('AI Mock');

  // 在详情抽屉里直接点「收藏」→ 按钮实时变为「已收藏」，且 AI Mock 按钮同步更新为「AI Mock 待模拟」
  await page.locator('#jobDlg [data-jdsave]').click();
  await expect(page.locator('#jobDlg [data-jdsave]')).toContainText('Bookmarked');
  await expect(page.locator('#jobDlg [data-jdmock]')).toContainText('AI Mock Queued');
  await page.locator('#jobDlg [data-jdclose]').click();
  await expect(page.locator('#jobMask')).not.toHaveClass(/\bon\b/);

  // 2) ATS 一级待优化列表、独立诊断工作台、展开历史面板、ATS 左右对比页均带「岗位信息」按钮
  await expect(page.locator('#atsList .qit [data-job-info]').first()).toBeVisible();
  await page.locator('#snav [data-go="diag"]').click();
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsDashL .atsd-ctx [data-job-info]')).toBeVisible();
  const atsDashBox = await page.locator('#atsDash').boundingBox();
  expect(atsDashBox).not.toBeNull();
  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsHistoryList [data-job-info]').first()).toBeVisible();
  await page.locator('#atsHistoryList [data-ats-hist]').first().click();
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsRunner [data-job-info]').first()).toBeVisible();

  // 3) AI Mock 一级列表与二级面试准备台均带「岗位信息」按钮且可弹出详情，同时与 ATS 页面内容尺寸严格一致
  await page.locator('#snav [data-go="mock"]').click();
  await settle(page);
  const mockL1Box = await page.locator('#mockBox').boundingBox();
  const mockL1Head = await page.locator('#v-mock .mock-l1-head').boundingBox();
  expect(mockL1Box).not.toBeNull();
  expect(mockL1Head).not.toBeNull();
  expect(Math.round(mockL1Box!.width)).toBe(Math.round(atsL1Box!.width));
  expect(Math.round(mockL1Box!.x)).toBe(Math.round(atsL1Box!.x));
  expect(Math.round(mockL1Head!.width)).toBe(Math.round(atsL1Head!.width));
  expect(Math.round(mockL1Head!.x)).toBe(Math.round(atsL1Head!.x));

  const mockInfoBtn = page.locator('#mockList .qit [data-job-info]').first();
  await expect(mockInfoBtn).toBeVisible();
  await mockInfoBtn.click();
  await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#jobDlg [data-jdsave]')).toContainText('Bookmarked');
  await expect(page.locator('#jobDlg [data-jdmock]')).toContainText('AI Mock Queued');
  await page.locator('#jobDlg [data-jdclose]').click();

  // 进入 AI Mock 二级面试准备台：目标岗位卡也有「岗位信息」按钮，且宽度与诊断工作台一致
  await page.locator('#mockList [data-run="mock"]').first().click();
  await settle(page);
  await expect(page.locator('#mockSetup .ms-target-card [data-job-info]')).toBeVisible();
  const mockL2Head = await page.locator('#mockL2Head').boundingBox();
  const mockSetupBox = await page.locator('#mockSetup').boundingBox();
  expect(mockL2Head).not.toBeNull();
  expect(mockSetupBox).not.toBeNull();
  expect(Math.round(mockL2Head!.width)).toBe(Math.round(atsL1Head!.width));
  expect(Math.round(mockL2Head!.x)).toBe(Math.round(atsL1Head!.x));
  expect(Math.round(mockSetupBox!.width)).toBe(Math.round(atsDashBox!.width));
  expect(Math.round(mockSetupBox!.x)).toBe(Math.round(atsDashBox!.x));

  await expectCleanConsole(diagnostics);
});

test('修复遗留纯数字岗位编号（如 763172）与「为你推荐」入口，AI Mock 绝不卡死在旧 runner 卡片', async ({ page, diagnostics }) => {
  await seedSession(page);
  await seedMediaMock(page);
  await page.addInitScript(() => {
    // 复现线上遗留脏数据：纯数字 key（无 meta、无 jobId）同时存在 ATS 与 Mock 队列及收藏里
    localStorage.setItem('lrx_app_ats', JSON.stringify([{ k: '763172', s: 'wait', t: Date.now() - 60_000, src: 'fav' }]));
    localStorage.setItem('lrx_app_mock', JSON.stringify([{ k: '763172', s: 'wait', t: Date.now() - 60_000, src: 'fav' }]));
    localStorage.setItem('lrx_app_saved', JSON.stringify(['763172']));
  });
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-heal-763172', email: '1326136510@qq.com', displayName: '已登录用户', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/favorites', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { favorites: [] } });
    return route.fulfill({ json: { ok: true, favorites: [] } });
  });
  await page.route('**/api/jobs/763172', (route) =>
    route.fulfill({
      json: {
        job: {
          id: 763172,
          company: 'Stripe',
          title: 'Backend Engineer, Payments',
          region: 'San Francisco, CA',
          country_code: 'US',
          salary_range: '$165K - $210K / yr',
          description: 'Build distributed payments infrastructure.',
          requirements: 'Distributed systems, Go or Java.',
          is_active: true,
        },
      },
    }));
  await page.route('**/api/jobs/recommendations**', (route) =>
    route.fulfill({
      json: {
        status: 'ready',
        meta: { showScore: true },
        items: [
          {
            id: 763172,
            company: 'Stripe',
            title: 'Backend Engineer, Payments',
            region: 'San Francisco, CA',
            country_code: 'US',
            card_v2: {
              id: 763172,
              title: 'Backend Engineer, Payments',
              company: { name: 'Stripe', industry: 'Fintech' },
              location: { display: 'San Francisco, CA', countryCode: 'US', workModel: 'hybrid' },
              role: { function: 'engineering', seniority: 'new_grad', employmentType: 'full_time' },
              salary: { display: '$165K - $210K / yr', min: 165000, max: 210000, currency: 'USD', period: 'year' },
              postedAt: new Date().toISOString(),
            },
            recommendation: { rank: 1, display_score: 91, reasons: ['后端技术栈高度匹配'] },
          },
        ],
      },
    }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);

  // 1) 启动后自动把脏 key "763172" 升级为真实岗位 "Stripe|Backend Engineer, Payments"
  await expect(page.locator('#mockList .qit .jt').first()).toContainText('Backend Engineer, Payments');
  await expect(page.locator('#mockList .qit .jc').first()).toContainText('Stripe');
  await expect(page.locator('#mockRunner')).toBeHidden();

  // 2) 点击「开始模拟」→ 直接进入新版 L2 准备台（绝不落入带「返回诊断台」的旧 #mockRunner）
  await page.locator('#mockList [data-run="mock"]').first().click();
  await expect(page.locator('#gdMask')).toHaveClass(/\bon\b/);
  await page.locator('#gdMask [data-gdraw]').click();
  await settle(page);

  await expect(page.locator('#mockRunner')).toBeHidden();
  await expect(page.locator('#mockSetup')).toBeVisible();
  await expect(page.locator('#mockSetup .ms-target-card')).toContainText('Backend Engineer, Payments');
  await expect(page.locator('#mockSetup .ms-target-card')).toContainText('Stripe');
  await expect(page.locator('#mockSetup .ms-target-card [data-job-info="763172"]')).toBeVisible();

  // 返回列表正常回到 L1 队列页
  await page.locator('[data-mock-back-list]').click();
  await expect(page.locator('#mockBox')).toBeVisible();
  await expect(page.locator('#mockSetup')).toBeHidden();
  await expect(page.locator('#mockRunner')).toBeHidden();

  // 3) 切到「岗位搜索 → 为你推荐」，点「AI Mock」也能正常走规范 key 进入 L2 准备台
  await page.locator('#snav [data-go="jobs"]').click();
  await settle(page);
  await page.locator('#btnForYou').click();
  await expect(page.locator('#recPanel .rec-card').first()).toBeVisible();
  await expect(page.locator('#recPanel .rec-card [data-save]').first()).toHaveAttribute('data-save', 'Stripe|Backend Engineer, Payments');
  await expect(page.locator('#recPanel .rec-card [data-mock]').first()).toHaveAttribute('data-mock', 'Stripe|Backend Engineer, Payments');

  await page.locator('#recPanel .rec-card [data-mock]').first().click();
  await expect(page.locator('#askMask')).toHaveClass(/\bon\b/);
  await page.locator('#askNow').click();
  await expect(page.locator('#gdMask')).toHaveClass(/\bon\b/);
  await page.locator('#gdMask [data-gdraw]').click();
  await settle(page);

  await expect(page.locator('#mockRunner')).toBeHidden();
  await expect(page.locator('#mockSetup')).toBeVisible();
  await expect(page.locator('#mockSetup .ms-target-card')).toContainText('Backend Engineer, Payments');

  await expectCleanConsole(diagnostics);
});

test('AI Mock 简历版本识别：默认使用本岗位 ATS 优化版、切换原始简历提示回切、无优化岗位引导去 ATS 且入场透传 optimizationId', async ({ page, diagnostics }) => {
  const chatOpenPayloads: any[] = [];
  const diagnosePayloads: any[] = [];
  const secondResume = {
    id: 712,
    file_name: 'Alex_Backup_Resume.pdf',
    processing_status: 'ready',
    segmentation_confirmed: true,
    is_primary: false,
    updated_at: '2026-12-09T10:00:00+00:00',
    user_info: { name: 'David Chen', email: 'david@university.edu', region: 'Seattle, US' },
    segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
    profile: { skills: ['Python', 'SQL'], intention: { roles: ['Data Engineer'] } },
  };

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
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume, secondResume] } }));
  await page.route('**/api/favorites', (route) => route.fulfill({ json: { favorites: [] } }));
  await page.route('**/api/interview/jobs**', (route) => {
    const url = new URL(route.request().url());
    const co = url.searchParams.get('company');
    if (co === 'Northrop Grumman') {
      return route.fulfill({
        json: {
          jobs: [
            { id: 8801, title: 'Principal Engineer Industrial', company: 'Northrop Grumman', region: 'United States-Ohio-Beavercreek' },
            { id: 8802, title: 'Staff Systems Architect', company: 'Northrop Grumman', region: 'United States-California' },
          ],
        },
      });
    }
    return route.fulfill({
      json: {
        companies: ['Northrop Grumman'],
        companyLogos: {},
      },
    });
  });
  await page.route('**/api/ai/optimize?**', (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    return route.fulfill({
      json: {
        optimizations: [
          {
            id: 9001,
            resume_id: 711,
            job_id: 8801,
            target_company: 'Northrop Grumman',
            target_position: 'Principal Engineer Industrial',
            target_region: 'United States',
            original_score: 68,
            optimized_score: 89,
            updated_at: '2026-12-21T09:00:00Z',
            created_at: '2026-12-21T09:00:00Z',
            reviewed_content: { name: 'David Chen', skills: ['Lean', 'Six Sigma'] },
            original_data: { name: 'David Chen', skills: ['Go'] },
            change_items: [],
          },
          {
            id: 9002,
            resume_id: 712,
            job_id: 7777,
            target_company: 'Stripe',
            target_position: 'Backend Engineer',
            target_region: 'United States',
            original_score: 71,
            optimized_score: 92,
            updated_at: '2026-12-19T09:00:00Z',
            created_at: '2026-12-19T09:00:00Z',
            reviewed_content: { name: 'David Chen', skills: ['Go', 'Distributed Systems'] },
            original_data: { name: 'David Chen', skills: ['Python'] },
            change_items: [],
          },
        ],
        hasMore: false,
      },
    });
  });
  await page.route('**/api/ai/optimize/diagnose', async (route) => {
    const body = route.request().postDataJSON() || {};
    diagnosePayloads.push(body);
    await route.fulfill({
      status: 200,
      json: {
        engine: { name: 'Liorvix ATS', version: '1.0', mode: 'engine' },
        resume: { id: 711, fileName: 'Mock_Ready_Resume.pdf' },
        target: {
          jobId: Number(body.jobId) || 8802,
          company: String(body.targetCompany || 'Northrop Grumman'),
          position: String(body.targetPosition || 'Staff Systems Architect'),
          region: String(body.targetRegion || 'United States'),
        },
        score: { overall: 64, grade: 'risk', label: '待优化', breakdown: { ats: 72, keywords: 54, experience: 68, evidence: 60, region: 70, profile_fit: 62 } },
        keywords: { hard: { matched: ['Systems'], missing: ['MBSE', 'SysML'], matchedCount: 1, missingCount: 2, total: 3 }, soft: { matched: [], missing: [] } },
        format: { score: 85, checks: [] },
        bullets: { total: 4, issues: [] },
        suggestions: [],
      },
    });
  });
  await page.route('**/api/interview/chat', async (route) => {
    const body = route.request().postDataJSON() || {};
    if (!body.sessionId) chatOpenPayloads.push(body);
    await route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      body: sseResponse([
        { type: 'session.ready', sessionId: 601, revision: 1 },
        { type: 'turn.started', round: 1, interviewer: { name: 'Hiring Manager' }, revision: 1 },
        { type: 'interviewer.delta', content: '请先介绍你简历中主导产线优化的核心项目。' },
        { type: 'turn.completed', revision: 1 },
      ]),
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#mock`);
  await settle(page);

  // 1) 选择已有 ATS 优化版的岗位 8801 → 自动默认使用本岗位 ATS 优化版
  await page.click('#mockCustomOpen');
  await expect(page.locator('#mockPickMask')).toHaveClass(/\bon\b/);
  await page.click('#mockPickConfirm');
  await settle(page);

  await expect(page.locator('#mockSetup .ms-ver-ind.is-ats')).toContainText('ATS-Optimized (This Role)');
  await expect(page.locator('#mockSetup .ms-resume-btn.is-ats')).toContainText('Mock_Ready_Resume.pdf');
  await expect(page.locator('#mockSetup .ms-resume-btn.is-ats')).toContainText('ATS-Optimized · This Role');
  await expect(page.locator('#mockSetup .ms-resume-btn.is-ats')).toContainText('68 → 89 (+21)');
  await expect(page.locator('[data-mock-resume-banner="ats-job"]')).toBeVisible();

  // 2) 展开下拉框确认分组清晰，并手动切回原始简历 → 立即提示已有优化版可一键切回
  await page.click('#mockSetup .ms-resume-btn');
  await expect(page.locator('#mockSetup .ms-menu')).toBeVisible();
  await expect(page.locator('#mockSetup .ms-menu-grp')).toHaveCount(3);
  await page.click('#mockSetup [data-ms-pick="resume-orig"][data-ms-value="711"]');

  await expect(page.locator('#mockSetup .ms-ver-ind.is-orig')).toContainText('Original Resume');
  await expect(page.locator('#mockSetup .ms-resume-btn.is-orig')).toContainText('Original Resume');
  await expect(page.locator('[data-mock-resume-banner="has-job-ats"]')).toBeVisible();

  // 一键切回 ATS 优化版
  await page.click('[data-mock-use-job-ats="9001"]');
  await expect(page.locator('#mockSetup .ms-resume-btn.is-ats')).toBeVisible();

  // 3) 免麦纯文字入场：请求体透传 optimizationId=9001，且面试间顶栏清晰标出「ATS 优化版」
  await page.click('[data-mock-start-text]');
  await expect(page.locator('#riMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#rirResumeName')).toContainText('Mock_Ready_Resume.pdf');
  await expect(page.locator('#rirResumeName .rir-res-tag.is-ats')).toContainText('ATS-Optimized');
  expect(chatOpenPayloads.length).toBe(1);
  expect(chatOpenPayloads[0].resumeId).toBe(711);
  expect(chatOpenPayloads[0].optimizationId).toBe(9001);

  // 退出面试间并忽略未结束会话
  await page.click('[data-riclose]');
  await page.click('#mockSetup [data-mock-discard-session]');

  // 4) 换到未做过 ATS 的岗位 8802 → 不乱套用别家岗位的 ATS 版，默认用原始简历 + 显示去 ATS 引导
  await page.click('[data-mock-change-job]');
  await expect(page.locator('#mockPickMask')).toHaveClass(/\bon\b/);
  await page.click('[data-mpick-job="8802"]');
  await page.click('#mockPickConfirm');
  await settle(page);

  await expect(page.locator('#mockSetup .ms-ver-ind.is-orig')).toContainText('Original Resume');
  await expect(page.locator('#mockSetup .ms-resume-btn.is-orig')).toContainText('Original Resume');
  await expect(page.locator('[data-mock-resume-banner="suggest-ats"]')).toContainText('optimize for ATS first');

  // 点击「去 ATS 优化 →」直接跳进诊断工作台并带入岗位 8802 与当前简历 711
  await page.click('[data-mock-go-ats]');
  await settle(page);
  await expect(page.locator('#v-diag')).toBeVisible();
  await expect(page.locator('#v-diag')).toContainText('Staff Systems Architect');
  expect(diagnosePayloads.some((p) => Number(p.jobId) === 8802 && Number(p.resumeId) === 711)).toBe(true);

  await expectCleanConsole(diagnostics);
});
