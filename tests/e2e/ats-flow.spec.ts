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

test('ATS 工作区闭环：诊断 → 换岗位（粘贴 JD）→ 一键优化 → 左右 Diff 审核 → 保存 → 同口径评分 → 1440/390 无溢出', async ({ page, diagnostics }) => {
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
  await page.route('**/api/optimize/job-options', (route) =>
    route.fulfill({
      json: {
        favorites: [{ id: 3001, title: 'Backend Engineer', company: 'Stripe', region: 'San Francisco, US', source: 'favorite' }],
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
  // 先验证一级页「粘贴外部 JD」直接弹出外部 JD 表单，而不是跳进不相关页面
  await page.locator('#atsCustomOpen').click();
  await expect(page.locator('#atsPasteMask')).toHaveClass(/\bon\b/);
  await page.locator('#atsPasteMask [data-atspaste-close]').first().click();
  await expect(page.locator('#atsPasteMask')).not.toHaveClass(/\bon\b/);
  await page.locator('#atsOpenDash').click();

  // 1) 自动选中收藏岗位 → 自动诊断
  await expect.poll(() => Boolean(diagnoseBody)).toBe(true);
  expect(diagnoseBody).toMatchObject({ resumeId: 711, jobId: 3001 });
  await expect(page.locator('.atsd-ring-v b')).toHaveText('71');

  // 2) 换岗位 → 粘贴外部 JD → 用这份 JD 诊断
  await page.locator('[data-atsd-target]').first().click();
  await page.locator('[data-ats-src="paste"]').click();
  await page.fill('#atsPastePos', 'Distributed Systems Engineer');
  await page.fill('#atsPasteCo', 'Cloudflare');
  await page.fill('#atsPasteReg', 'us');
  await page.fill('#atsPasteJd', 'Looking for strong Go, gRPC, and distributed API gateway engineering experience.');
  diagnoseBody = null;
  await page.locator('[data-ats-run-custom]').click();
  await expect.poll(() => Boolean(diagnoseBody)).toBe(true);
  expect(diagnoseBody).toMatchObject({
    resumeId: 711,
    targetPosition: 'Distributed Systems Engineer',
    targetCompany: 'Cloudflare',
    targetRegion: 'us',
  });
  await expect(page.locator('#atsWorkspace')).toBeHidden();

  // 3) 主 CTA 发起优化
  await page.locator('[data-atsd-go]').click();
  await expect.poll(() => Boolean(optimizeBody)).toBe(true);
  expect(optimizeBody).toMatchObject({
    resumeId: 711,
    targetPosition: 'Distributed Systems Engineer',
    targetCompany: 'Cloudflare',
    targetRegion: 'us',
  });

  // 4) 左右 Diff 展示改动理由 + 依据；flagged 的默认不勾选
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsRunner')).toContainText('对齐目标岗位对 Go 与 gRPC 微服务能力的核心要求');
  await expect(page.locator('#atsRunner')).toContainText('依据：Built API gateway');
  await expect(page.locator('#atsRunner')).toContainText('无原文依据');
  await expect(page.locator('.cmpstat')).toContainText('已采纳 1 处');
  await page.locator('[data-cvsave]').click();
  await expect.poll(() => Boolean(patchBody)).toBe(true);
  expect(patchBody.optimizationId).toBe(901);

  // 5) 同口径评分对比（引擎重评）
  // 保存后自动走引擎快照重评（零积分）
  await expect.poll(() => scoreCalled).toBe(true);
  await expect(page.locator('#atsScoreCard')).toContainText('+17 分');
  await expect(page.locator('#atsScoreCard')).toContainText('补充 Go 与 gRPC 关键词后');
  await expect(page.locator('#atsScoreCard')).toContainText('引擎重评 · 零积分');

  // 6) 导出按钮存在，且 1440 / 390 无横向溢出
  await expect(page.locator('#atsRunner [data-ats-export="md"]')).toBeVisible();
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
  await page.route('**/api/optimize/job-options', (route) => route.fulfill({ json: { favorites: [], applications: [] } }));
  await page.route('**/api/ai/optimize**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/diagnose')) return route.fulfill({ json: diagnoseResponse });
    return route.fulfill({ json: { optimizations: [historyRecord] } });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#atsBox')).toBeVisible();
  await page.locator('#atsOpenDash').click();

  // 没有收藏 / 投递，但服务端有优化历史：用最近一条历史的目标恢复诊断工作台
  await expect(page.locator('.atsd-ring-v b')).toHaveText('71');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('Stripe — Backend Engineer');
  await page.locator('[data-atsd-hist]').first().click();
  await expect(page.locator('#atsHistoryList')).toContainText('Backend Engineer');
  await expect(page.locator('#atsHistoryList')).toContainText('74 → 89');

  await page.locator('[data-ats-hist="955"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();
  await expect(page.locator('#atsScoreCard')).toContainText('历史评分快照已恢复');

  await settle(page);
  expectCleanConsole(diagnostics);
});
