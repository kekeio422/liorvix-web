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

const DIMENSIONS = [
  { key: 'ats', label: '格式解析', labelEn: 'ATS Formatting', score: 92, weight: 0.2, applied: true, note: '单栏' },
  { key: 'keywords', label: '关键词匹配', labelEn: 'Keyword Match', score: 54, weight: 0.3, applied: true, note: '14 个硬技能命中 8 个' },
  { key: 'experience', label: '经历相关度', labelEn: 'Experience Relevance', score: 74, weight: 0.2, applied: true, note: '方向一致' },
  { key: 'evidence', label: '成果量化', labelEn: 'Impact Quantification', score: 61, weight: 0.2, applied: true, note: '部分要点带数字' },
  { key: 'region', label: '地区适配', labelEn: 'Region Fit', score: 80, weight: 0.1, applied: true, note: '符合美国校招惯例' },
  { key: 'profile_fit', label: '画像契合', labelEn: 'Profile Fit', score: 0, weight: 0, applied: false, note: '缺职级信息' },
];

const diagnoseResponse = {
  engine: { name: 'Liorvix ATS', version: '1.0' },
  target: { jobId: 3001, position: 'Backend Engineer', company: 'Stripe', region: 'us', jdChars: 1900, jdKeywordCount: 18 },
  resume: {
    id: 711, name: 'David Chen', fileName: 'ATS_Ready_Resume.pdf',
    fileType: 'pdf', sizeBytes: 4096, pages: 1, language: 'en',
  },
  score: {
    overall: 71, grade: 'risk', label: '待优化',
    verdict: '被 ATS 初筛淘汰风险较高，主要原因是核心技能缺口。',
    primaryReason: 'keywords', dimensions: DIMENSIONS,
  },
  keywords: {
    coverage: 0.57,
    hard: {
      total: 14, matchedCount: 8, missingCount: 1,
      matched: [{ name: 'Go', category: 'language', importance: 'must_have', matched: true, matchKind: 'exact', matchedText: 'Go', sections: ['skills'] }],
      missing: [{ name: 'gRPC', category: 'technical', importance: 'must_have', matched: false, matchKind: 'none', matchedText: null, sections: [] }],
    },
    soft: { total: 2, matchedCount: 1, missingCount: 1, matched: [{ name: 'Ownership', category: 'soft', importance: 'should_have', matched: true, matchKind: 'exact', matchedText: 'Ownership', sections: [] }], missing: [] },
  },
  format: {
    score: 92,
    checks: [
      { key: 'text_extractable', label: '文字可提取率', status: 'pass', detail: '100%' },
      { key: 'layout_columns', label: '多栏 / 表格', status: 'pass', detail: '单栏' },
      { key: 'heading_hierarchy', label: '段落层级', status: 'pass', detail: 'H1 / H2 规整' },
      { key: 'contact_block', label: '联系方式', status: 'pass', detail: '正文区' },
      { key: 'file_pages', label: '篇幅', status: 'warn', detail: '1 页' },
    ],
    file: { name: 'ATS_Ready_Resume.pdf', type: 'pdf', sizeBytes: 4096, pages: 1 },
  },
  impact: {
    score: 61, bulletCount: 6, quantifiedCount: 3, strongOpenerCount: 4,
    issues: [{
      id: 'impact-1', section: 'experience', entry: 'CloudCo — SWE Intern',
      text: 'Built API gateway', kind: 'no_metric', note: '没有量化结果',
    }],
  },
  jdKeywords: [{ name: 'Go', category: 'language', importance: 'must_have' }],
  suggestions: ['优先补齐 JD 硬技能缺口：gRPC'],
  warnings: [],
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
      evidence: 'Built API gateway',
      jd_keywords: ['gRPC'],
    },
    {
      id: 'chg-2',
      section: 'experience',
      title: '补一条量化结果',
      before: '',
      after: 'Cut gateway p99 latency by 38%',
      rationale: '用延迟数字说明网关改造收益',
      evidence: '',
      jd_keywords: ['Go'],
    },
  ],
  verification: {
    flaggedCount: 1,
    flagged: [{ changeId: 'chg-2', kind: 'new_number', detail: '「38%」找不到原文出处，默认不勾选' }],
    engineVersion: '1.0',
  },
};

const historyRecord = {
  id: 955,
  resume_id: 711,
  job_id: 3001,
  target_company: 'Stripe',
  target_position: 'Backend Engineer',
  target_region: 'us',
  original_data: optimizeResponse.original_data,
  optimized_content: optimizeResponse.resume_data,
  reviewed_content: optimizeResponse.resume_data,
  change_items: optimizeResponse.change_items.map((item) => ({ ...item, status: 'accepted' })),
  original_score: 74,
  optimized_score: 89,
  score_comparison: {
    original: { match_score: 74, score_breakdown: { ats: 72, keywords: 70, experience: 76, evidence: 74, region: 80, profile_fit: 75 } },
    optimized: { match_score: 89, score_breakdown: { ats: 90, keywords: 91, experience: 87, evidence: 89, region: 88, profile_fit: 89 } },
    summary: '历史评分快照已恢复。',
    key_changes: ['已采纳 Go 微服务要点改写'],
  },
  updated_at: '2026-12-11T04:00:00Z',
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

test('ATS 工作区闭环：诊断 → 换岗位（搜索站内 JD）→ 一键优化 → 左右 Diff 审核 → 保存 → 同口径评分 → 1440/390 无溢出', async ({ page, diagnostics }) => {
  let diagnoseBody: any = null;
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
  await page.route('**/api/jobs/search-jd', (route) =>
    route.fulfill({
      json: {
        success: true,
        matches: [{ id: 3002, title: 'Distributed Systems Engineer', company: 'Cloudflare', region: 'Austin, US' }],
      },
    })
  );
  await page.route('**/api/optimize/job-options', (route) =>
    route.fulfill({
      json: {
        favorites: [
          { id: 3001, title: 'Backend Engineer', company: 'Stripe', region: 'San Francisco, US', source: 'favorite' },
          { id: 3002, title: 'Distributed Systems Engineer', company: 'Cloudflare', region: 'Austin, US', source: 'favorite' },
        ],
        applications: [],
      },
    })
  );
  await page.route('**/api/ai/optimize**', async (route) => {
    const request = route.request();
    const method = request.method();
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith('/diagnose')) {
      diagnoseBody = request.postDataJSON();
      await route.fulfill({ json: diagnoseResponse });
      return;
    }
    if (pathname.endsWith('/score')) {
      scoreCalled = true;
      await route.fulfill({
        json: {
          optimization_id: 901,
          engine: { name: 'Liorvix ATS', version: '1.0', mode: 'engine' },
          comparison: {
            original: { match_score: 71, score_breakdown: { ats: 70, keywords: 65, experience: 74, evidence: 70, region: 80, profile_fit: 72 } },
            optimized: { match_score: 88, score_breakdown: { ats: 90, keywords: 92, experience: 86, evidence: 88, region: 86, profile_fit: 88 } },
            summary: '补充 Go 与 gRPC 关键词后，技术栈覆盖度明显提高。',
            key_changes: ['高亮 API 网关与 gRPC 实战'],
          },
        },
      });
      return;
    }
    if (pathname.endsWith('/export')) {
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition': "attachment; filename*=UTF-8''ATS.docx",
        },
        body: Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]),
      });
      return;
    }
    if (method === 'GET') {
      await route.fulfill({ json: { optimizations: [historyRecord] } });
      return;
    }
    if (method === 'POST') {
      optimizeBody = request.postDataJSON();
      await route.fulfill({ json: optimizeResponse });
      return;
    }
    if (method === 'PATCH') {
      patchBody = request.postDataJSON();
      await route.fulfill({ json: { optimization: { id: 901 } } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#atsBox')).toBeVisible();
  // 粘贴外部 JD 入口已移除，且诊断工作台已独立到侧边栏 ATS 优化上方
  await expect(page.locator('#atsCustomOpen')).toHaveCount(0);
  await expect(page.locator('#atsPasteMask')).toHaveCount(0);
  await expect(page.locator('[data-ats-custom]')).toHaveCount(0);
  await expect(page.locator('#atsOpenDash')).toHaveCount(0);
  await page.locator('#snav [data-go="diag"]').click();
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);

  // 1) 自动选中收藏岗位 → 自动诊断
  await expect.poll(() => Boolean(diagnoseBody)).toBe(true);
  expect(diagnoseBody).toMatchObject({ resumeId: 711, jobId: 3001 });
  await expect(page.locator('.atsd-ring-v b')).toHaveText('71');

  // 2) 下拉换岗位：展开已收藏 / ATS 待优化岗位下拉框 → 选择 Cloudflare 触发重新诊断
  diagnoseBody = null;
  await page.locator('.atsd-job-sel .lxsel-btn').click();
  await expect(page.locator('#diagJobSelect-pop')).toBeVisible();
  await page.locator('#diagJobSelect-pop [data-v="3002"]').click();
  await expect.poll(() => Boolean(diagnoseBody)).toBe(true);
  expect(diagnoseBody).toMatchObject({
    resumeId: 711,
    jobId: 3002,
    targetPosition: 'Distributed Systems Engineer',
    targetCompany: 'Cloudflare',
    targetRegion: 'Austin, US',
  });

  // 3) 主 CTA 发起优化 → 自动进入 ATS 优化左右对比页
  await page.locator('[data-atsd-go]').click();
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect.poll(() => Boolean(optimizeBody)).toBe(true);
  expect(optimizeBody).toMatchObject({
    resumeId: 711,
    jobId: 3002,
    targetPosition: 'Distributed Systems Engineer',
    targetCompany: 'Cloudflare',
    targetRegion: 'Austin, US',
  });

  // 4) 左右 Diff 展示改动理由 + 依据；flagged 的默认不勾选
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsRunner')).toContainText('对齐目标岗位对 Go 与 gRPC 微服务能力的核心要求');
  await expect(page.locator('#atsRunner')).toContainText('Source: Built API gateway');
  await expect(page.locator('#atsRunner')).toContainText('No source evidence');
  await expect(page.locator('.cmpstat')).toContainText('1 accepted');
  await page.locator('[data-cvsave]').click();
  await expect.poll(() => Boolean(patchBody)).toBe(true);
  expect(patchBody.optimizationId).toBe(901);

  // 5) 同口径评分对比（引擎重评）
  // 保存后自动走引擎快照重评（零积分）
  await expect.poll(() => scoreCalled).toBe(true);
  await expect(page.locator('#atsScoreCard')).toContainText('+17 pts');
  await expect(page.locator('#atsScoreCard')).toContainText('补充 Go 与 gRPC 关键词后');
  await expect(page.locator('#atsScoreCard')).toContainText('Engine rescore · 0 credits');

  // 6) 保存后统一多格式导出菜单解锁（含 docx/pdf/md/copy），且 1440 / 390 无横向溢出
  const flowExportBtn = page.locator('#atsRunner .atsx-dock [data-ats-export-menu]');
  await expect(flowExportBtn).toBeEnabled();
  await flowExportBtn.click();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="md"]')).toBeVisible();
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu [data-ats-export="copy"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#atsRunner .atsx-dock .atsx-expmenu')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('ATS 服务端历史版本回看：从「优化历史」恢复完整 Diff 与评分对比', async ({ page, diagnostics }) => {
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
  await page.route('**/api/jobs/search-jd', (route) =>
    route.fulfill({
      json: {
        success: true,
        matches: [{ id: 3002, title: 'Distributed Systems Engineer', company: 'Cloudflare', region: 'Austin, US' }],
      },
    })
  );
  await page.route('**/api/optimize/job-options', (route) => route.fulfill({ json: { favorites: [], applications: [] } }));
  await page.route('**/api/ai/optimize**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/diagnose')) return route.fulfill({ json: diagnoseResponse });
    return route.fulfill({ json: { optimizations: [historyRecord] } });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#diag`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);

  // 没有收藏 / 投递，但服务端有优化历史：用最近一条历史的目标恢复诊断工作台
  await expect(page.locator('.atsd-ring-v b')).toHaveText('71');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('Stripe — Backend Engineer');
  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsHistoryList')).toContainText('Backend Engineer');
  await expect(page.locator('#atsHistoryList')).toContainText('74 → 89');

  await page.locator('[data-ats-hist="955"]').click();
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsScoreCard')).toContainText('历史评分快照已恢复');

  // 点击历史对比页的「去 AI Mock 模拟该岗位 →」：必须正常切到 AI Mock 准备页且无 ReferenceError
  const toMockBtn = page.locator('#atsScoreCard [data-ats-to-mock]');
  await expect(toMockBtn).toBeVisible();
  await toMockBtn.click();
  await expect(page.locator('#v-mock')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-mock')).toHaveClass(/\bis-detail\b/);
  await expect(page.locator('#mockSetup')).toContainText('Backend Engineer');

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('侧边栏切走再切回 ATS 优化：保留当前停留的子页面（诊断台 Tab 与左右对比 / 报告页）', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats-keep', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/jobs/search-jd', (route) =>
    route.fulfill({
      json: {
        success: true,
        matches: [{ id: 3002, title: 'Distributed Systems Engineer', company: 'Cloudflare', region: 'Austin, US' }],
      },
    })
  );
  await page.route('**/api/optimize/job-options', (route) =>
    route.fulfill({
      json: {
        favorites: [
          { id: 3001, title: 'Backend Engineer', company: 'Stripe', region: 'San Francisco, US', source: 'favorite' },
          { id: 3002, title: 'Distributed Systems Engineer', company: 'Cloudflare', region: 'Austin, US', source: 'favorite' },
        ],
        applications: [],
      },
    })
  );
  await page.route('**/api/ai/optimize**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/diagnose')) return route.fulfill({ json: diagnoseResponse });
    return route.fulfill({ json: { optimizations: [historyRecord] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#diag`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('.atsd-ring-v b')).toHaveText('71');

  // 1) 在独立诊断工作台切到「经历量化与润色」Tab，切去岗位搜索再切回诊断工作台 → 仍停留在同一 Tab
  await page.locator('[data-atsd-tab="impact"]').click();
  await expect(page.locator('[data-atsd-tab="impact"]')).toHaveClass(/\bon\b/);
  await page.locator('#snav [data-go="jobs"]').click();
  await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);
  await page.locator('#snav [data-go="diag"]').click();
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-atsd-tab="impact"]')).toHaveClass(/\bon\b/);

  // 2) 点击「查看 / 修改对比版」进入 ATS 优化左右对比页并切到「完整诊断报告」Tab，切去积分流水再切回 ATS 优化 → 仍停留在完整诊断报告
  await page.locator('[data-atsd-open-saved]').click();
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-ats')).toHaveClass(/\bis-runner\b/);
  await page.locator('[data-atsx-tab="report"]').click();
  await expect(page.locator('[data-atsx-tab="report"]')).toHaveClass(/\bon\b/);

  await page.locator('#snav [data-go="pts"]').click();
  await expect(page.locator('#v-pts')).toHaveClass(/\bon\b/);
  await page.locator('#snav [data-go="ats"]').click();
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-ats')).toHaveClass(/\bis-runner\b/);
  await expect(page.locator('#atsRunner')).toBeVisible();
  await expect(page.locator('[data-atsx-tab="report"]')).toHaveClass(/\bon\b/);

  // 3) 点「返回列表」仍能显式退回 ATS 一级优化列表；点「进入诊断」平滑切到独立诊断工作台
  await page.locator('[data-ats-back-queue]').click();
  await expect(page.locator('#v-ats')).not.toHaveClass(/\bis-runner\b/);
  await expect(page.locator('#atsBox')).toBeVisible();

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('已下线岗位停用「进入诊断」并替换为「相似岗位推荐」，点开下线详情也直接推荐在招相似岗位', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats-off', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/optimize/job-options', (route) => route.fulfill({ json: { favorites: [], applications: [] } }));
  await page.route('**/api/ai/optimize**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/diagnose')) return route.fulfill({ json: diagnoseResponse });
    return route.fulfill({
      json: {
        optimizations: [
          { ...historyRecord, id: 956, job_id: 3001, job_is_active: true, job_is_offline: false },
          {
            ...historyRecord,
            id: 957,
            job_id: 4049,
            target_company: 'Amazon',
            target_position: 'Senior Systems Development Engineer, Route 53',
            job_is_active: false,
            job_is_offline: true,
          },
        ],
      },
    });
  });
  await page.route('**/api/jobs/4049', (route) => route.fulfill({ status: 404, json: { error: '岗位不存在' } }));
  await page.route('**/api/jobs/4049/similar**', (route) =>
    route.fulfill({
      json: {
        jobId: 4049,
        count: 1,
        jobs: [
          {
            id: 1001,
            title: 'Software Engineer, New Grad',
            company: { name: 'Northwind Labs' },
            location: { label: 'Vancouver, BC, Canada' },
            salary: { min: 95000, max: 115000, currency: 'CAD', interval: 'year' },
            reason: 'like_direction',
            skills: [{ name: 'Go' }],
          },
        ],
      },
    })
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);

  // 1) 在招历史行保留「进入诊断」；已下线历史行显示「已下线」并把「进入诊断」换成「相似岗位推荐」
  const offRow = page.locator('#atsServerHist .ms-rep-row', { hasText: 'Amazon' });
  await expect(offRow).toBeVisible();
  await expect(offRow.locator('.ms-rep-off')).toHaveText('Offline');
  await expect(offRow.locator('[data-ats-hist-diag]')).toHaveCount(0);
  await expect(offRow.locator('[data-similar-job]')).toContainText('Similar Open Roles');
  await expect(offRow.locator('[data-ats-hist-open]')).toBeVisible();

  const liveRow = page.locator('#atsServerHist .ms-rep-row', { hasText: 'Stripe' });
  await expect(liveRow.locator('[data-ats-hist-diag]')).toBeVisible();
  await expect(liveRow.locator('[data-similar-job]')).toHaveCount(0);

  // 2) 点「相似岗位推荐」弹出在招相似岗位，可直接点「ATS 诊断」进入诊断台
  await offRow.locator('[data-similar-job]').click();
  await expect(page.locator('#similarMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#similarBody .sim-card')).toContainText('Software Engineer, New Grad');
  await page.locator('#similarMask [data-simclose]').first().click();
  await expect(page.locator('#similarMask')).not.toHaveClass(/\bon\b/);

  // 3) 点已下线岗位的「岗位信息」弹出 404 错误态，同时自动在抽屉内推荐在招相似岗位（不再显示「去官网」）
  await offRow.locator('[data-job-info="4049"]').click();
  await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#jobDlg')).toContainText('Role not found or closed');
  await expect(page.locator('#jobDlg [data-jdapply]')).toHaveCount(0);
  await expect(page.locator('#jdOfflineSimilarList .jdsim')).toContainText('Software Engineer, New Grad');
  await page.locator('#jobDlg [data-jdclose]').click();

  await settle(page);
  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('ATS 队列分区头「待优化」与行内空白点击不会误把 data-open="1" 当成岗位 ID 打开详情弹窗', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.addInitScript(() => {
    localStorage.setItem('lrx_app_ats', JSON.stringify([
      {
        k: 'Jobgether|Esports Trading Analyst',
        s: 'wait',
        t: Date.now(),
        jobId: 1001,
        meta: {
          id: 1001,
          c: 'Jobgether',
          i: 'J',
          title: 'Esports Trading Analyst',
          city: 'UK, United Kingdom',
        },
      },
    ]));
  });
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats', email: 'david@university.edu', displayName: 'David', avatarUrl: null, preferredRegion: 'uk' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [confirmedResume] } }));
  await page.route('**/api/optimize/job-options', (route) => route.fulfill({ json: { favorites: [], applications: [] } }));
  await page.route('**/api/ai/optimize**', (route) => route.fulfill({ json: { optimizations: [] } }));

  const jobDetailHits: string[] = [];
  await page.route('**/api/jobs/*', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (/^\/api\/jobs\/\d+$/.test(pathname)) jobDetailHits.push(pathname);
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);

  // 切到「全部」tab，使 .dsec[data-open="1"] 包裹「待优化 1 份」标题头与队列行
  await page.locator('#atsSeg [data-sg="all"]').click();
  const phead = page.locator('#atsList .dhead.phead');
  await expect(phead).toBeVisible();
  await expect(phead).toContainText('To Optimize 1');

  // 点击「待优化 1 份」分区头和岗位标题本身，不应打开详情弹窗，更不应请求 /api/jobs/1
  await phead.click();
  await page.locator('#atsList .qit .jt').first().click();
  await settle(page);
  await expect(page.locator('#jobMask')).not.toHaveClass(/\bon\b/);
  expect(jobDetailHits, '点击分区头/行内空白不应请求 /api/jobs/1').toEqual([]);

  // 点击明确的「岗位信息」按钮应正常打开真实岗位 ID=1001 的详情抽屉
  await page.locator('#atsList .qit [data-job-info="1001"]').click();
  await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
  expect(jobDetailHits).toEqual(['/api/jobs/1001']);
  await page.locator('#jobDlg [data-jdclose]').click();

  await settle(page);
  expectCleanConsole(diagnostics);
});
