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

function seedAuthedSession(page: Parameters<typeof test>[0] extends never ? never : any) {
  return page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'res-tok-1',
      refresh_token: 'res-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-res', email: 'res@university.edu' },
    }));
  });
}

test('简历分层确认闭环：待确认自动展开面板 -> 修正字段 -> PATCH 确认后解锁', async ({ page, diagnostics }) => {
  let confirmed = false;
  let lastPatchPayload: any = null;

  const baseResume = () => ({
    id: 501,
    file_name: 'Alice_Resume_2027.pdf',
    processing_status: confirmed ? 'ready' : 'needs_confirmation',
    segmentation_confirmed: confirmed,
    is_primary: true,
    updated_at: '2026-12-10T10:00:00+00:00',
    user_info: { name: 'Alice Lin', email: 'alice@university.edu', region: 'San Francisco, US' },
    segmentation: {
      careerStage: 'senior',
      schoolTier: 2,
      majorMatch: 'aligned',
      regions: ['us'],
      summary: '2027届 CS 硕士 · 主攻美国后端与全栈方向',
    },
    profile: {
      education: [{ school: 'UC Berkeley', degree: 'M.S.', major: 'Computer Science', startYear: 2025, endYear: 2027, gpa: '3.9' }],
      internships: [{ company: 'Stripe', role: 'Software Engineer Intern', startDate: '2026-06', endDate: '2026-09', highlights: ['Built low-latency webhook dispatcher in Go'] }],
      projects: [{ name: 'VectorIndex', role: 'Author', techStack: ['Rust', 'SIMD'], outcomes: ['2.4x faster ANN recall'] }],
      skills: ['TypeScript', 'Go', 'PostgreSQL', 'React'],
      intention: { roles: ['Software Engineer'], locations: ['US'], visaStatus: 'F-1 OPT' },
    },
  });

  await seedAuthedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-res', email: 'res@university.edu', displayName: 'Alice', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [baseResume()] } }));
  await page.route('**/api/resume/501', async (route) => {
    if (route.request().method() === 'PATCH') {
      lastPatchPayload = route.request().postDataJSON();
      confirmed = true;
      await route.fulfill({ json: { resume: baseResume() } });
      return;
    }
    await route.fulfill({ json: { resume: baseResume() } });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#resume`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  await expect(page.locator('#resList .rtag.warn')).toHaveText('Confirm profile');
  await expect(page.locator('#resSegPanel')).toBeVisible();
  await expect(page.locator('#resSegPanel')).toContainText('Alice_Resume_2027.pdf');

  // 修正求职阶段、地区与意向岗位
  await page.locator('[data-seg-field="careerStage"][data-seg-val="returning_intern"]').click();
  await page.locator('[data-seg-field="regions"][data-seg-val="uk"]').click();
  await page.fill('#segRolesInput', 'Backend Engineer, Full Stack Engineer');
  await page.click('#segConfirmBtn');

  await expect(page.locator('#resSegPanel')).toBeHidden();
  await expect(page.locator('#resList .rtag.ok')).toHaveText('Confirmed');
  expect(lastPatchPayload).toMatchObject({
    confirm: true,
    overrides: {
      careerStage: 'returning_intern',
      regions: ['us', 'uk'],
    },
    profile: {
      intention: {
        roles: ['Backend Engineer', 'Full Stack Engineer'],
      },
    },
  });

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('主简历切换、重解析与完整结构化预览（1440 & 390 无溢出）', async ({ page, diagnostics }) => {
  let activeId = 601;
  let reparseCalled = false;

  const list = () => [
    {
      id: 601,
      file_name: 'Main_SDE.pdf',
      processing_status: 'ready',
      segmentation_confirmed: true,
      is_primary: activeId === 601,
      updated_at: '2026-12-10T10:00:00+00:00',
      user_info: { name: 'Bob Zhang', email: 'bob@edu.org', region: 'New York, US' },
      segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
      profile: {
        education: [{ school: 'CMU', degree: 'M.S.', major: 'ECE', startYear: 2025, endYear: 2026 }],
        workExperience: [{ company: 'Datadog', role: 'SWE Intern', startDate: '2026-05', endDate: '2026-08', highlights: ['Reduced query p99 by 38%'] }],
        projects: [{ name: 'DistributedKV', role: 'Lead', techStack: ['Go', 'Raft'], outcomes: ['Passed Jepsen fault tests'] }],
        skills: ['Go', 'Kubernetes', 'TypeScript'],
        intention: { roles: ['Systems Engineer'], visaStatus: 'F-1 OPT' },
      },
    },
    {
      id: 602,
      file_name: 'Alt_ML.pdf',
      processing_status: 'ready',
      segmentation_confirmed: true,
      is_primary: activeId === 602,
      updated_at: '2026-12-09T10:00:00+00:00',
      user_info: { name: 'Bob Zhang', email: 'bob@edu.org' },
      segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
      profile: {
        skills: ['Python', 'PyTorch'],
        intention: { roles: ['ML Engineer'] },
      },
    },
  ];

  await seedAuthedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-res2', email: 'bob@edu.org', displayName: 'Bob', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: list() } }));
  await page.route('**/api/resume/active', async (route) => {
    const body = route.request().postDataJSON();
    activeId = Number(body.resumeId);
    await route.fulfill({ json: { resumeId: activeId } });
  });
  await page.route('**/api/resume/reparse', async (route) => {
    reparseCalled = true;
    await route.fulfill({ json: { resume: list()[0] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#resume`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));

  // 1) 完整结构化预览（包含教育、经历要点、项目、技能、求职意向）
  await page.locator('#resList [data-pv="r601"]').first().click();
  await expect(page.locator('#pvMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#pvBody')).toContainText('CMU · M.S. · ECE');
  await expect(page.locator('#pvBody')).toContainText('Reduced query p99 by 38%');
  await expect(page.locator('#pvBody')).toContainText('DistributedKV');
  await expect(page.locator('#pvBody')).toContainText('Kubernetes');
  await page.locator('#pvMask [data-pvclose]').first().click();
  await expect(page.locator('#pvMask')).not.toHaveClass(/\bon\b/);

  // 2) 切换主简历调用 PATCH /api/resume/active
  await page.locator('[data-ruse="r602"]').click();
  await expect.poll(() => activeId).toBe(602);

  // 3) 重解析调用 POST /api/resume/reparse
  await page.locator('[data-rreparse="601"]').click();
  await expect.poll(() => reparseCalled).toBe(true);

  // 4) 1440 & 390 均无横向溢出
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('简历管理文件夹分工：原始简历 + 固定不可删 ATS 优化文件夹 + 仅原始简历允许上传', async ({ page, diagnostics }) => {
  let deletedOptId: number | null = null;
  let optsList = [
    {
      id: 7001,
      resume_id: 601,
      job_id: 1003,
      target_company: 'Meridian AI',
      target_position: 'Machine Learning Engineer, New Grad',
      target_region: 'sg',
      original_score: 68,
      optimized_score: 86,
      reviewed_content: {
        name: 'Bob Zhang',
        summary: 'ML engineer focused on LLM quantization and distributed training.',
        skills: ['Python', 'PyTorch', 'DeepSpeed', 'FlashAttention'],
        education: [{ school: 'CMU', degree: 'M.S.', major: 'ECE', period: '2025-2026' }],
        experience: [{
          title: 'ML Intern',
          company: 'Meridian AI',
          period: '2026-06 - 2026-09',
          highlights: ['Cut 7B LLM VRAM footprint by 34% with LoRA + DeepSpeed.'],
        }],
        projects: [],
        certifications: [],
      },
      change_items: [
        { id: 'c1', section: 'experience', title: '量化训练优化', before: 'a', after: 'b', status: 'accepted' },
      ],
      created_at: '2026-12-16T08:00:00Z',
      updated_at: '2026-12-17T08:00:00Z',
    },
  ];

  await seedAuthedSession(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-res3', email: 'bob@edu.org', displayName: 'Bob', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    }),
  );
  await page.route('**/api/resume', (route) =>
    route.fulfill({
      json: {
        resumes: [
          {
            id: 601,
            file_name: 'Original_SDE.pdf',
            processing_status: 'ready',
            segmentation_confirmed: true,
            is_primary: true,
            updated_at: '2026-12-10T10:00:00+00:00',
            user_info: { name: 'Bob Zhang', email: 'bob@edu.org' },
            segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
            profile: { skills: ['Go', 'Python'], intention: { roles: ['Backend Engineer'] } },
          },
        ],
      },
    }),
  );
  await page.route('**/api/ai/optimize**', async (route) => {
    const req = route.request();
    if (req.method() === 'DELETE') {
      const body = req.postDataJSON();
      deletedOptId = Number(body.optimizationId);
      optsList = optsList.filter((x) => x.id !== deletedOptId);
      await route.fulfill({ json: { success: true, optimization_id: deletedOptId } });
      return;
    }
    if (req.method() === 'GET') {
      await route.fulfill({ json: { optimizations: optsList, hasMore: false } });
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#resume`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);

  // 1) 「全部」已改为「原始简历」，且「ATS 优化」为固定文件夹并显示优化版本数量
  const origChip = page.locator('#foldBar [data-rf=""]');
  const atsChip = page.locator('#foldBar [data-rf=":ats"]');
  await expect(origChip).toContainText('Original Resumes');
  await expect(origChip).toContainText('1');
  await expect(atsChip).toContainText('ATS Optimized');
  await expect(atsChip).toContainText('1');
  await expect(page.locator('#foldBar')).not.toContainText('All');

  // 2) 在「原始简历」下：只展示原始简历，支持上传（底部拖拽区可见 + 顶部上传按钮可用）
  await expect(page.locator('#resList')).toContainText('Original_SDE.pdf');
  await expect(page.locator('#resList')).not.toContainText('Meridian AI');
  await expect(page.locator('#dropZone')).toBeVisible();
  await expect(page.locator('#resHeadActs [data-res-upload]')).toBeVisible();

  // 3) 切换到「ATS 优化」文件夹：无重命名/删除文件夹按钮，隐藏拖拽上传区，顶部上传按钮被拦截提示
  await atsChip.click();
  await expect(page.locator('#foldBar [data-fdel]')).toHaveCount(0);
  await expect(page.locator('#foldBar [data-fren]')).toHaveCount(0);
  await expect(page.locator('#dropZone')).toBeHidden();
  await expect(page.locator('#resHeadActs [data-res-upload-blocked]')).toBeVisible();
  await page.locator('#resHeadActs [data-res-upload-blocked]').click();
  await expect(page.locator('#toastMsg')).toContainText('Uploads are only supported in "Original Resumes"');

  // 4) 「ATS 优化」文件夹内展示所有 ATS 优化版本，支持预览优化版内容与删除优化版
  await expect(page.locator('#resList .rit.is-ats-opt')).toHaveCount(1);
  await expect(page.locator('#resList')).toContainText('Meridian AI · Machine Learning Engineer, New Grad');
  await expect(page.locator('#resList')).toContainText('68 → 86 pts');
  await expect(page.locator('#resList [data-job-info="1003"]')).toBeVisible();

  // 预览 ATS 优化版简历
  await page.locator('#resList [data-pv="opt:7001"]').first().click();
  await expect(page.locator('#pvMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#pvBody')).toContainText('Cut 7B LLM VRAM footprint by 34%');
  await expect(page.locator('#pvUse')).toBeHidden();
  await page.locator('#pvMask [data-pvclose]').first().click();
  await expect(page.locator('#pvMask')).not.toHaveClass(/\bon\b/);

  // 切换到自定义「默认」文件夹：同样不允许上传
  await page.locator('#foldBar [data-rf="f0"]').click();
  await expect(page.locator('#dropZone')).toBeHidden();
  await expect(page.locator('#resHeadActs [data-res-upload-blocked]')).toBeVisible();

  // 回到「ATS 优化」删除该优化版本后，文件夹仍固定存在（计数归 0）
  await atsChip.click();
  await page.locator('#resList [data-rdel="opt:7001"]').click();
  await expect(page.locator('#fmMask')).toHaveClass(/\bon\b/);
  await page.locator('#fmOk').click();
  await expect.poll(() => deletedOptId).toBe(7001);
  await expect(atsChip).toBeVisible();
  await expect(atsChip).toContainText('0');
  await expect(page.locator('#foldBar [data-fdel]')).toHaveCount(0);

  await settle(page);
  expectCleanConsole(diagnostics);
});
