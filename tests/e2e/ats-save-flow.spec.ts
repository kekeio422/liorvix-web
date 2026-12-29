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

function seedSession(page: any, locale = 'zh-CN') {
  return page.addInitScript((loc: string) => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'ats-save-tok-1',
      refresh_token: 'ats-save-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-ats-save', email: 'save@university.edu' },
    }));
    localStorage.setItem('lrx_lang', loc);
  }, locale);
}

const CONFIRMED_RESUME = {
  id: 801,
  file_name: 'Candidate_Finance_2026.pdf',
  processing_status: 'ready',
  segmentation_confirmed: true,
  is_primary: true,
  updated_at: '2026-12-24T10:00:00Z',
  user_info: { name: '林晨', email: 'lin@example.com', region: 'Shanghai' },
  segmentation: { careerStage: 'senior', schoolTier: 2, majorMatch: 'aligned', regions: ['us'] },
  profile: {
    education: [{ school: 'Fudan University', degree: 'B.S.', major: 'Finance', startYear: 2022, endYear: 2026 }],
    internships: [{ company: 'PwC', role: 'Consulting Intern', startDate: '2025-06', endDate: '2025-09', highlights: ['协助编制企业 ESG 报告，支持客户交付'] }],
    skills: ['Python', 'Excel', 'SQL'],
    intention: { roles: ['Financial Analyst'], locations: ['US'] },
  },
};

const ORIG_DATA = {
  name: '林晨',
  contact: { email: 'lin@example.com', phone: '', location: 'Shanghai', linkedin: '' },
  summary: '金融本科应届生，具备数据分析与客户服务实习经历。',
  skills: ['Python', 'Excel', 'SQL'],
  experience: [
    {
      title: '咨询实习生',
      company: '普华永道',
      location: 'Shanghai',
      period: '2025.06 - 2025.09',
      highlights: ['协助编制企业 ESG 报告，支持客户交付'],
    },
  ],
  education: [{ degree: 'B.S.', school: 'Fudan University', major: 'Finance', period: '2022 - 2026', gpa: '3.8' }],
  projects: [],
  certifications: [],
};

const OPT_DATA = {
  ...ORIG_DATA,
  skills: ['MS Office (Word, Excel, Outlook)', 'Python', 'SQL', '合规审核'],
  experience: [
    {
      ...ORIG_DATA.experience[0],
      highlights: [
        '协助编制企业 ESG 报告，支持客户交付',
        '独立完成客户资料初审，确保符合 Code of Conduct 与监管合规要求，提升客户咨询响应效率。',
      ],
    },
  ],
};

test('生产级回归：optimized_content 为原始 JSON 字符串时点击保存不崩溃 -> 给出完整反馈 -> 同步至简历管理 ATS 优化并触发真实 DOCX 下载', async ({ page, diagnostics }) => {
  let patchPayload: any = null;
  let scoreCalled = false;
  let historyItems: any[] = [
    {
      id: 9400,
      resume_id: 801,
      job_id: 1002,
      target_company: 'Citigroup',
      target_position: 'Risk Analyst',
      target_region: 'us',
      original_data: ORIG_DATA,
      optimized_content: OPT_DATA,
      reviewed_content: OPT_DATA,
      change_items: [
        { id: 'old-1', section: 'skills', title: '待确认草稿', before: '', after: 'Risk Modeling', rationale: '对齐岗位', status: 'pending' },
      ],
      original_score: 62,
      optimized_score: 71,
      created_at: '2026-12-23T08:00:00Z',
      updated_at: '2026-12-23T08:00:00Z',
    },
  ];

  await seedSession(page, 'zh-CN');
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats-save', email: 'save@university.edu', displayName: '林晨', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }),
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [CONFIRMED_RESUME] } }));
  await page.route('**/api/ai/optimize/diagnose', (route) =>
    route.fulfill({
      json: {
        engine: { name: 'Liorvix ATS Engine', version: '2.0' },
        resume: { id: 801, fileName: 'Candidate_Finance_2026.pdf' },
        score: {
          overall: 68,
          grade: 'risk',
          label: '待优化',
          verdict: '缺少高频技能关键词',
          dimensions: [
            { key: 'ats', label: 'ATS 规范', score: 90, applied: true },
            { key: 'keywords', label: '关键词覆盖', score: 54, applied: true },
          ],
        },
        keywords: {
          coverage: 0.52,
          hard: { total: 10, matchedCount: 5, missingCount: 5, matched: [], missing: [{ name: 'MS Office' }] },
          soft: { matched: [], missing: [] },
        },
        format: { score: 67, checks: [] },
        impact: { score: 64, bulletCount: 4, quantifiedCount: 2, strongOpenerCount: 2, issues: [] },
      },
    }),
  );
  await page.route('**/api/ai/optimize/score', (route) => {
    scoreCalled = true;
    const comparison = {
      original: { match_score: 68, score_breakdown: { ats: 90, keywords: 54, experience: 68, evidence: 64, region: 80, profile_fit: 0 } },
      optimized: { match_score: 84, score_breakdown: { ats: 90, keywords: 82, experience: 78, evidence: 76, region: 80, profile_fit: 0 } },
      summary: '补齐 MS Office 与合规审核关键词后，匹配度提升 16 分。',
      key_changes: ['技能清单补齐 Word/Excel/Outlook', '经历补充合规审核描述'],
    };
    const rec = historyItems.find((x) => x.id === 9501);
    if (rec) {
      rec.score_comparison = comparison;
      rec.original_score = 68;
      rec.optimized_score = 84;
    }
    return route.fulfill({
      json: {
        optimization_id: 9501,
        comparison,
        engine: { name: 'Liorvix ATS Engine', version: '2.0', mode: 'engine' },
      },
    });
  });
  await page.route('**/api/ai/optimize/export', (route) =>
    route.fulfill({
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': 'attachment; filename="Wells_Fargo-Personal_Banker.docx"',
      },
      body: Buffer.from('PK\x03\x04mock-docx-bytes'),
    }),
  );
  await page.route('**/api/ai/optimize**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname !== '/api/ai/optimize') {
      await route.fallback();
      return;
    }
    if (req.method() === 'GET') {
      await route.fulfill({ json: { optimizations: historyItems, hasMore: false } });
      return;
    }
    if (req.method() === 'POST') {
      // 关键回归复现：故意让 optimized_content 为原始 JSON 字符串（历史线上真实故障形态）
      const resultPayload = {
        optimization_id: 9501,
        optimized_content: JSON.stringify(OPT_DATA),
        resume_data: OPT_DATA,
        original_data: ORIG_DATA,
        change_items: [
          {
            id: 'chg-1',
            section: 'experience',
            title: '补充合规审核与客户服务描述',
            before: '',
            after: '独立完成客户资料初审，确保符合 Code of Conduct 与监管合规要求，提升客户咨询响应效率。',
            rationale: '对齐岗位合规要求',
            evidence: '协助编制企业 ESG 报告',
            jd_keywords: ['Code of Conduct', 'regulations'],
            status: 'pending',
          },
          {
            id: 'chg-2',
            section: 'skills',
            title: '技能列表对齐 JD 关键词',
            before: '',
            after: 'MS Office (Word, Excel, Outlook), 合规审核',
            rationale: '补齐高频办公工具关键词',
            evidence: 'Excel',
            jd_keywords: ['MS Office', 'Excel', 'Word', 'Outlook'],
            status: 'pending',
          },
        ],
        engine: { name: 'Liorvix ATS Engine', version: '2.0' },
        original_score: 68,
        optimized_score: 84,
      };
      const newRec = {
        id: 9501,
        resume_id: 801,
        job_id: 1001,
        target_company: 'Wells Fargo',
        target_position: 'Personal Banker',
        target_region: 'us',
        original_data: ORIG_DATA,
        optimized_content: OPT_DATA,
        reviewed_content: OPT_DATA,
        change_items: resultPayload.change_items,
        original_score: 68,
        optimized_score: 84,
        created_at: '2026-12-25T06:00:00Z',
        updated_at: '2026-12-25T06:00:00Z',
      };
      historyItems = [newRec, ...historyItems.filter((x) => x.id !== 9501)];
      await route.fulfill({ json: resultPayload });
      return;
    }
    if (req.method() === 'PATCH') {
      patchPayload = req.postDataJSON();
      const updated = {
        id: 9501,
        resume_id: 801,
        job_id: 1001,
        target_company: 'Wells Fargo',
        target_position: 'Personal Banker',
        target_region: 'us',
        original_data: ORIG_DATA,
        optimized_content: OPT_DATA,
        reviewed_content: patchPayload.resumeData,
        change_items: patchPayload.changeItems,
        original_score: 68,
        optimized_score: 84,
        created_at: '2026-12-25T06:00:00Z',
        updated_at: '2026-12-25T06:05:00Z',
      };
      historyItems = [updated, ...historyItems.filter((x) => x.id !== 9501)];
      await route.fulfill({ json: { optimization: updated } });
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);

  // 通过收藏/岗位详情进入一个待优化任务并启动优化
  await page.locator('#snav [data-go="jobs"]').click();
  await expect(page.locator('#rows .job').first()).toBeVisible();
  await page.locator('#rows .job [data-ats]').first().click();
  const askNow = page.locator('#askNow');
  if (await askNow.isVisible()) await askNow.click();

  await expect(page.locator('#atsDash [data-atsd-go]')).toBeVisible({ timeout: 15000 });
  await page.locator('#atsDash [data-atsd-go]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible({ timeout: 15000 });

  // 点击底部黄色主按钮「✓ 采纳此版本 · 保存优化」
  const saveBtn = page.locator('[data-cvsave]');
  await expect(saveBtn).toBeEnabled();
  await saveBtn.click();

  // 1) PATCH 发出合法结构化 resumeData 对象与 snake_case changeItems（且带括号技能不会被逗号撕裂）
  await expect.poll(() => Boolean(patchPayload)).toBe(true);
  expect(typeof patchPayload.resumeData).toBe('object');
  expect(Array.isArray(patchPayload.resumeData.skills)).toBe(true);
  expect(patchPayload.resumeData.skills).toContain('MS Office (Word, Excel, Outlook)');
  expect(patchPayload.changeItems).toHaveLength(2);
  expect(patchPayload.changeItems.every((x: any) => x.status === 'accepted')).toBe(true);

  // 2) 自动重评并展示顶部保存成功闭环卡 + 明确告知存入「简历管理 → ATS 优化」 + 可点跳转按钮
  await expect.poll(() => scoreCalled).toBe(true);
  await expect(page.locator('#atsScoreCard')).toContainText('简历管理 → ATS 优化');
  await expect(page.locator('#atsScoreCard')).toContainText('+16 分');
  await expect(saveBtn).toBeDisabled();
  await expect(saveBtn).toContainText('已保存定稿');
  await expect(page.locator('#toast')).toHaveClass(/\bon\b/);
  await expect(page.locator('#toastAct')).toBeVisible();

  // 3) 点击「前往简历管理查看 →」直达简历管理 -> ATS 优化文件夹并高亮刚刚保存的版本
  await page.locator('#atsScoreCard [data-ats-open-resume-opt="9501"]').click();
  await expect(page.locator('#v-resume')).toHaveClass(/\bon\b/);
  await expect(page.locator('#foldBar [data-rf=":ats"]')).toHaveClass(/\bon\b/);
  const savedRow = page.locator('#resList .rit[data-opt-id="9501"]');
  await expect(savedRow).toBeVisible();
  await expect(savedRow).toHaveClass(/\bis-just-saved\b/);
  await expect(savedRow).toContainText('刚刚保存');
  await expect(savedRow).toContainText('已定稿');
  await expect(savedRow).toContainText('68 → 84 分 (+16)');

  // 同时存在草稿（待确认保存）与已定稿，子筛选条正常工作
  await expect(page.locator('#resList .res-ats-bar')).toContainText('共 2 份 ATS 优化版本 · 1 份已定稿');
  await page.locator('[data-res-ats-sub="draft"]').click();
  await expect(page.locator('#resList .rit.is-ats-opt')).toHaveCount(1);
  await expect(page.locator('#resList .rit[data-opt-id="9400"]')).toContainText('待确认保存');
  await page.locator('[data-res-ats-sub="all"]').click();
  await expect(page.locator('#resList .rit.is-ats-opt')).toHaveCount(2);

  // 4) 预览弹窗对 ATS 优化版提供快捷导出与继续对比按钮
  await savedRow.locator('[data-pv="opt:9501"]').first().click();
  await expect(page.locator('#pvMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#pvOptDocx')).toBeVisible();
  await expect(page.locator('#pvOptPdf')).toBeVisible();
  await expect(page.locator('#pvOptCopy')).toBeVisible();
  await expect(page.locator('#pvOptCompare')).toBeVisible();

  // 5) 点击导出 .docx 必须真正触发浏览器文件下载
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#pvOptDocx').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('.docx');

  await page.locator('#pvMask [data-pvclose]').first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('保存失败时给出清晰错误反馈且允许直接重试成功', async ({ page, diagnostics }) => {
  let patchCount = 0;

  await seedSession(page, 'zh-CN');
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats-err', email: 'err@university.edu', displayName: '林晨', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }),
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [CONFIRMED_RESUME] } }));
  await page.route('**/api/ai/optimize/score', (route) =>
    route.fulfill({
      json: {
        optimization_id: 9601,
        comparison: {
          original: { match_score: 65, score_breakdown: { ats: 85, keywords: 50, experience: 65, evidence: 60, region: 80, profile_fit: 0 } },
          optimized: { match_score: 80, score_breakdown: { ats: 85, keywords: 78, experience: 75, evidence: 72, region: 80, profile_fit: 0 } },
          summary: '重评完成',
          key_changes: ['补齐关键词'],
        },
        engine: { name: 'Liorvix ATS Engine', version: '2.0', mode: 'engine' },
      },
    }),
  );
  await page.route('**/api/ai/optimize**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname !== '/api/ai/optimize') { await route.fallback(); return; }
    if (req.method() === 'GET') {
      await route.fulfill({
        json: {
          optimizations: [{
            id: 9601,
            resume_id: 801,
            job_id: 1001,
            target_company: 'Acme Corp',
            target_position: 'Data Analyst',
            target_region: 'us',
            original_data: ORIG_DATA,
            optimized_content: OPT_DATA,
            reviewed_content: OPT_DATA,
            change_items: [{
              id: 'e1',
              section: 'skills',
              title: '补齐 Excel',
              before: '',
              after: 'MS Office',
              rationale: '对齐 JD',
              evidence: 'Excel',
              jd_keywords: ['MS Office'],
              status: 'pending',
            }],
            original_score: 65,
            optimized_score: 80,
            created_at: '2026-12-25T06:00:00Z',
            updated_at: '2026-12-25T06:00:00Z',
          }],
          hasMore: false,
        },
      });
      return;
    }
    if (req.method() === 'PATCH') {
      patchCount++;
      if (patchCount === 1) {
        await route.fulfill({ status: 500, json: { error: '网络波动，请重试' } });
        return;
      }
      const body = req.postDataJSON();
      await route.fulfill({ json: { optimization: { id: 9601, reviewed_content: body.resumeData, change_items: body.changeItems } } });
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#resume`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.locator('#foldBar [data-rf=":ats"]').click();
  await expect(page.locator('#resList .rit[data-opt-id="9601"]')).toContainText('待确认保存');
  await page.locator('#resList [data-res-open-opt="9601"]').click();
  await expect(page.locator('#atsRunner .cmp')).toBeVisible();

  // 第一次点击返回 500：展示错误提示，按钮恢复可点
  await page.locator('[data-cvsave]').click();
  await expect(page.locator('.atsx-dock-note.is-err')).toContainText('网络波动，请重试');
  await expect(page.locator('#toast')).toHaveClass(/\bis-err\b/);
  await expect(page.locator('[data-cvsave]')).toBeEnabled();

  // 第二次点击重试成功
  await page.locator('[data-cvsave]').click();
  await expect(page.locator('[data-cvsave]')).toBeDisabled();
  await expect(page.locator('[data-cvsave]')).toContainText('已保存定稿');
  await expect(page.locator('#atsScoreCard')).toContainText('+15 分');

  await settle(page);
  // 排除本用例主动 mock 的 HTTP 500
  const unexpectedErrors = diagnostics.pageErrors.concat(
    diagnostics.consoleErrors.filter((m) => !m.includes('500')),
  );
  expect(unexpectedErrors).toEqual([]);
});

test('A6 回归：中文界面下导出英文简历保持纯英文标题与原版块顺序，并走服务端 PDF 导出', async ({ page, diagnostics }) => {
  let exportPdfBody: any = null;
  const EN_OPT_DATA = {
    name: 'Maya Patel',
    contact: {
      email: 'maya@nyu.edu',
      phone: '+1 917-555-0192',
      location: 'New York, NY',
      linkedin: 'linkedin.com/in/mayapatel',
      github: 'github.com/mayapatel',
    },
    summary: '',
    language: 'en',
    has_original_summary: false,
    section_order: ['education', 'experience', 'skills', 'custom:0'],
    section_titles: {
      education: 'EDUCATION',
      experience: 'PROFESSIONAL EXPERIENCE',
      skills: 'TECHNICAL SKILLS',
    },
    education: [{
      school: 'New York University',
      degree: 'B.S.',
      major: 'Computer Science',
      period: '2022 - 2026',
      gpa: '3.92',
      details: ['Relevant Coursework: Distributed Systems, Machine Learning'],
    }],
    experience: [{
      title: 'Software Engineering Intern',
      company: 'Meridian AI',
      location: 'New York, NY',
      period: 'Jun 2025 - Aug 2025',
      highlights: ['Engineered FastAPI microservices in Python handling 18k requests/min.'],
    }],
    projects: [],
    skills: ['Python', 'TypeScript', 'SQL', 'FastAPI'],
    skill_groups: [
      { category: 'Languages', items: ['Python', 'TypeScript', 'SQL'] },
      { category: 'Frameworks', items: ['FastAPI'] },
    ],
    certifications: [],
    custom_sections: [{
      id: 'custom:0',
      title: 'LEADERSHIP & ACTIVITIES',
      items: [],
      entries: [{
        heading: 'VP of Engineering, NYU Tech Club',
        subheading: '',
        location: '',
        period: '2024 - 2025',
        bullets: ['Organized 6 technical workshops for 200+ students.'],
      }],
    }],
  };

  await seedSession(page, 'zh-CN');
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-ats-en', email: 'maya@nyu.edu', displayName: 'Maya', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }),
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [CONFIRMED_RESUME] } }));
  await page.route('**/api/ai/optimize/export', async (route) => {
    exportPdfBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="Meridian-SWE.pdf"',
      },
      body: Buffer.from('%PDF-1.4\n%mock-pdf\n'),
    });
  });
  await page.route('**/api/ai/optimize**', async (route) => {
    const req = route.request();
    if (new URL(req.url()).pathname !== '/api/ai/optimize') { await route.fallback(); return; }
    await route.fulfill({
      json: {
        optimizations: [{
          id: 9701,
          resume_id: 801,
          job_id: 1001,
          target_company: 'Meridian AI',
          target_position: 'Software Engineer',
          target_region: 'us',
          original_data: EN_OPT_DATA,
          optimized_content: EN_OPT_DATA,
          reviewed_content: EN_OPT_DATA,
          change_items: [{
            id: 'en-1',
            section: 'experience',
            title: '强化微服务要点',
            before: 'Built APIs in Python.',
            after: 'Engineered FastAPI microservices in Python handling 18k requests/min.',
            rationale: '对齐后端要求',
            evidence: 'Built APIs in Python.',
            jd_keywords: ['Python', 'FastAPI'],
            status: 'accepted',
          }],
          original_score: 74,
          optimized_score: 86,
          created_at: '2026-12-28T10:00:00Z',
          updated_at: '2026-12-28T10:05:00Z',
        }],
        hasMore: false,
      },
    });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#resume`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.locator('#foldBar [data-rf=":ats"]').click();
  await page.locator('#resList .rit[data-opt-id="9701"] [data-pv="opt:9701"]').first().click();
  await expect(page.locator('#pvMask')).toHaveClass(/\bon\b/);

  // 1) 预览弹窗严格按原简历语言与顺序渲染（Education 在 Experience 前，含技能分组与自定义板块，无中文标题）
  const headings = await page.locator('#pvBody .pvh').allTextContents();
  expect(headings).toEqual(['EDUCATION', 'PROFESSIONAL EXPERIENCE', 'TECHNICAL SKILLS', 'LEADERSHIP & ACTIVITIES']);
  await expect(page.locator('#pvBody')).toContainText('Languages:');
  await expect(page.locator('#pvBody')).toContainText('github.com/mayapatel');
  await expect(page.locator('#pvBody')).toContainText('Relevant Coursework: Distributed Systems, Machine Learning');

  // 2) 点击导出 PDF 必须走服务端 /api/ai/optimize/export (format: 'pdf') 并触发真实 .pdf 下载
  const dlPromise = page.waitForEvent('download');
  await page.locator('#pvOptPdf').click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toContain('.pdf');
  expect(exportPdfBody?.format).toBe('pdf');
  expect(exportPdfBody?.optimizationId).toBe(9701);

  // 3) 校验 ats-resume-text.js 导出的 Markdown 在中文 UI 下完全不含中文且保持原顺序
  const mdOut = await page.evaluate(async (data) => {
    const mod = await import('/js/ats-resume-text.js');
    return mod.formatResumeMarkdown(data);
  }, EN_OPT_DATA);
  expect(mdOut).not.toMatch(/[\u4e00-\u9fff]/);
  expect(mdOut.indexOf('## EDUCATION')).toBeLessThan(mdOut.indexOf('## PROFESSIONAL EXPERIENCE'));
  expect(mdOut).toContain('**Languages**: Python, TypeScript, SQL');
  expect(mdOut).toContain('## LEADERSHIP & ACTIVITIES');

  await settle(page);
  expectCleanConsole(diagnostics);
});
