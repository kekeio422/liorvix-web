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
  file_name: 'ATS_Ready_Resume.pdf',
  processing_status: 'ready',
  segmentation_confirmed: true,
  is_primary: true,
  updated_at: '2026-12-10T10:00:00+00:00',
  user_info: { name: 'David Chen', email: 'david@university.edu', region: 'Seattle, US' },
  segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
  profile: {
    skills: ['Go', 'TypeScript', 'PostgreSQL'],
    experience: [{ role: 'SWE Intern', company: 'CloudCo', startDate: '2026-06', endDate: '2026-09', highlights: ['Built API gateway'] }],
    intention: { roles: ['Backend Engineer'] },
  },
};

const optimizeResponse = {
  optimization_id: 901,
  original_data: {
    name: 'David Chen',
    contact: { email: 'david@university.edu', phone: '', location: 'Seattle, US', linkedin: '' },
    summary: 'Backend-focused CS master student.',
    skills: ['Go', 'TypeScript', 'PostgreSQL'],
    experience: [{ title: 'SWE Intern', company: 'CloudCo', location: '', period: '2026-06 - 2026-09', highlights: ['Built API gateway'] }],
    education: [{ degree: 'M.S.', school: 'UW', major: 'CS', period: '2025 - 2027', gpa: '3.9' }],
    projects: [],
    certifications: [],
  },
  resume_data: {
    name: 'David Chen',
    contact: { email: 'david@university.edu', phone: '', location: 'Seattle, US', linkedin: '' },
    summary: 'Backend-focused CS master student specializing in distributed Go services.',
    skills: ['Go', 'TypeScript', 'PostgreSQL', 'gRPC'],
    experience: [{ title: 'SWE Intern', company: 'CloudCo', location: '', period: '2026-06 - 2026-09', highlights: ['Built high-throughput Go API gateway with gRPC'] }],
    education: [{ degree: 'M.S.', school: 'UW', major: 'CS', period: '2025 - 2027', gpa: '3.9' }],
    projects: [],
    certifications: [],
  },
  change_items: [
    {
      id: 'chg-1',
      section: 'experience',
      title: '强化后端网关描述',
      before: 'Built API gateway',
      after: 'Built high-throughput Go API gateway with gRPC',
      rationale: '对齐目标岗位对 Go 与 gRPC 微服务能力的核心要求',
    },
  ],
};

function seedSession(page: any) {
  return page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'ats-tok-1',
      refresh_token: 'ats-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-ats', email: 'david@university.edu' },
    }));
  });
}

test('ATS 工作区闭环：粘贴 JD -> 左右 Diff 审核 -> 保存 -> 同口径评分对比 -> 1440/390 无溢出', async ({ page, diagnostics }) => {
  let optimizeBody: any = null;
  let patchBody: any = null;
  let scoreCalled = false;

  await seedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/optimize/job-options', (route) =>
    route.fulfill({
      json: {
        favorites: [{ id: 3001, title: 'Backend Engineer', company: 'Stripe', region: 'San Francisco, US', source: 'favorite' }],
        applications: [],
      },
    })
  );
  await page.route('**/api/ai/optimize**', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({ json: { optimizations: [] } });
      return;
    }
    if (method === 'POST') {
      optimizeBody = route.request().postDataJSON();
      await route.fulfill({ json: optimizeResponse });
      return;
    }
    if (method === 'PATCH') {
      patchBody = route.request().postDataJSON();
      await route.fulfill({ json: { optimization: { id: 901 } } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });
  await page.route('**/api/ai/optimize/score', async (route) => {
    scoreCalled = true;
    await route.fulfill({
      json: {
        optimization_id: 901,
        comparison: {
          original: { match_score: 71, score_breakdown: { ats: 70, keywords: 65, experience: 74, evidence: 70, region: 80, profile_fit: 72 } },
          optimized: { match_score: 88, score_breakdown: { ats: 90, keywords: 92, experience: 86, evidence: 88, region: 86, profile_fit: 88 } },
          summary: '补充 Go 与 gRPC 关键词后，技术栈覆盖度明显提高。',
          key_changes: ['高亮 API 网关与 gRPC 实战'],
        },
      },
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  // 1) 切换到「粘贴外部 JD」并提交自定义优化
  await page.locator('[data-ats-src="paste"]').click();
  await page.fill('#atsPastePos', 'Distributed Systems Engineer');
  await page.fill('#atsPasteCo', 'Cloudflare');
  await page.fill('#atsPasteReg', 'us');
  await page.fill('#atsPasteJd', 'Looking for strong Go, gRPC, and distributed API gateway engineering experience.');
  await page.locator('[data-ats-run-custom]').click();

  await expect.poll(() => Boolean(optimizeBody)).toBe(true);
  expect(optimizeBody).toMatchObject({
    resumeId: 711,
    targetPosition: 'Distributed Systems Engineer',
    targetCompany: 'Cloudflare',
    targetRegion: 'us',
  });

  // 2) 左右 Diff 展示改动理由 + 保存采纳
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsRunner')).toContainText('对齐目标岗位对 Go 与 gRPC 微服务能力的核心要求');
  await page.locator('[data-cvsave]').click();
  await expect.poll(() => Boolean(patchBody)).toBe(true);
  expect(patchBody.optimizationId).toBe(901);

  // 3) 同口径评分对比
  await page.locator('[data-ats-score]').click();
  await expect.poll(() => scoreCalled).toBe(true);
  await expect(page.locator('#atsScoreCard')).toContainText('+17 分');
  await expect(page.locator('#atsScoreCard')).toContainText('补充 Go 与 gRPC 关键词后');

  // 4) 导出按钮存在，且 1440 / 390 无横向溢出
  await expect(page.locator('[data-ats-export="md"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('ATS 服务端历史版本回看：刷新后从历史列表恢复完整 Diff 与评分对比', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats2', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/optimize/job-options', (route) => route.fulfill({ json: { favorites: [], applications: [] } }));
  await page.route('**/api/ai/optimize**', (route) =>
    route.fulfill({
      json: {
        optimizations: [
          {
            id: 955,
            resume_id: 711,
            job_id: 3001,
            target_company: 'Stripe',
            target_position: 'Backend Engineer',
            target_region: 'us',
            original_data: optimizeResponse.original_data,
            optimized_content: optimizeResponse.resume_data,
            reviewed_content: optimizeResponse.resume_data,
            change_items: [{ ...optimizeResponse.change_items[0], status: 'accepted' }],
            original_score: 74,
            optimized_score: 89,
            score_comparison: {
              original: { match_score: 74, score_breakdown: { ats: 72, keywords: 70, experience: 76, evidence: 74, region: 80, profile_fit: 75 } },
              optimized: { match_score: 89, score_breakdown: { ats: 90, keywords: 91, experience: 87, evidence: 89, region: 88, profile_fit: 89 } },
              summary: '历史评分快照已恢复。',
              key_changes: ['已采纳 Go 微服务要点改写'],
            },
            updated_at: '2026-12-11T04:00:00Z',
          },
        ],
      },
    })
  );

  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  await expect(page.locator('#atsHistoryList')).toContainText('Backend Engineer');
  await expect(page.locator('#atsHistoryList')).toContainText('74 → 89');

  await page.locator('[data-ats-hist="955"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsScoreCard')).toContainText('历史评分快照已恢复');

  await settle(page);
  expectCleanConsole(diagnostics);
});
