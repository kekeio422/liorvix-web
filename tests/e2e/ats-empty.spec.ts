import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

/**
 * ATS 空状态（#v-ats 在没有「已确认画像」简历时的整屏，js/ats-empty.js）E2E。
 *
 * 走 mock 链路（playwright.config.ts 的 webServer：5410 mock API + 5310 静态/反代）。
 * mock fixture 自带的简历是 segmentation_confirmed=false 的「待确认」态，正好覆盖
 * 「已有简历但还没确认」；「一份简历都没有」和上传 / 确认链路用 page.route 接管 /api/resume。
 *
 * 断言口径：
 *   - 空状态 = 上传 / 导入卡 + 目标岗位预选 + 三张能力卡 + 三步流程，旧的引导卡不再出现；
 *   - 能力卡上的 68 → 94 是功能示意（.atse-ring），页面上不能同时出现真实评分环（.atsd-ring）；
 *   - 目标岗位在没有简历时只预选、不发诊断；刷新后仍在；
 *   - 上传进度只跟随服务端 processing_status（用例逐个放行轮询来控制阶段）；
 *   - 画像确认面板就地画在上传卡里，确认后直接进入诊断台并带上预选的岗位。
 */

const pdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

function seedSession(page: any) {
  return page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'atse-tok-1',
      refresh_token: 'atse-ref-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-atse', email: 'david@university.edu' },
    }));
  });
}

async function openAts(page: any) {
  await page.goto('/app#diag');
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
}

function noOverflow(page: any) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

const newResume = {
  id: 9200,
  file_name: 'New_Resume.pdf',
  processing_status: 'uploaded',
  segmentation_confirmed: false,
  is_primary: true,
  updated_at: '2026-12-15T10:00:00+00:00',
  user_info: { name: 'David Chen', email: 'david@university.edu', region: 'Seattle, US' },
  segmentation: { careerStage: 'senior', schoolTier: 1, majorMatch: 'aligned', regions: ['us'] },
  profile: { skills: ['Go', 'TypeScript'], intention: { roles: ['Backend Engineer'] } },
};

test('ATS 空状态（没有任何简历）：上传 / 导入卡 + 目标岗位 + 三张能力卡 + 三步流程，不再是一张引导卡', async ({ page, diagnostics }) => {
  await seedSession(page);
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [] } }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await openAts(page);

  // 上传卡占满整行（不可被双栏网格挤压到左侧 60%）；旧的引导卡不再出现
  await expect(page.locator('#atsDash')).toHaveClass(/\bis-empty\b/);
  const dashBox = await page.locator('#atsDash').boundingBox();
  const upBox = await page.locator('.atse-up').boundingBox();
  const featsBox = await page.locator('.atse-feats').boundingBox();
  expect(dashBox && upBox && featsBox).toBeTruthy();
  expect(upBox!.width / dashBox!.width).toBeGreaterThan(0.95);
  expect(featsBox!.width / dashBox!.width).toBeGreaterThan(0.95);
  await expect(page.locator('.atse-up .atse-up-h')).toHaveText('Upload or Import Resume · Start ATS Diagnostics');
  await expect(page.locator('[data-atse-drop]')).toBeVisible();
  await expect(page.locator('.atse-zone-t')).toContainText('Drag & drop your resume here');
  await expect(page.locator('.atse-up-sub')).toContainText('up to 10MB');
  await expect(page.locator('#atsDashL .atsd-state')).toHaveCount(0);

  // 三张能力卡 + 三步流程；68 → 94 是功能示意，页面上没有真实评分环
  await expect(page.locator('.atse-feat')).toHaveCount(3);
  await expect(page.locator('.atse-feat-t')).toHaveText(['ATS Score Diagnostics', 'Core Keyword Alignment', 'Impact & Action Verb Rewrite']);
  await expect(page.locator('.atse-ring b')).toHaveText(['68', '94']);
  await expect(page.locator('.atsd-ring')).toHaveCount(0);
  await expect(page.locator('.atse-flow li')).toHaveCount(3);
  await expect(page.locator('.atse-flow')).toContainText('3 simple steps to beat ATS screening');

  // 独立诊断工作台页头简洁，无旧顶栏噪音
  await expect(page.locator('#atsL2Head')).toHaveCount(0);
  await expect(page.locator('[data-atsd-reupload]')).toHaveCount(0);

  // 简历管理里一份简历都没有：不假装能「导入」，按钮直接去简历管理
  await expect(page.locator('[data-atse-import]')).toHaveCount(0);
  await expect(page.locator('[data-go="resume"]', { hasText: 'Import from Resume Hub' })).toBeVisible();

  // 1440 / 390 都没有横向溢出
  expect(await noOverflow(page)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  expect(await noOverflow(page)).toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('[data-go="resume"]', { hasText: 'Import from Resume Hub' }).click();
  await expect(page.locator('#v-resume')).toHaveClass(/\bon\b/);

  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('目标岗位预选 → 上传（服务端阶段驱动进度）→ 就地确认画像 → 直接进入诊断台', async ({ page, diagnostics }) => {
  let resumes: any[] = [];
  let uploadBody = '';
  let patchBody: any = null;
  const diagnoseBodies: any[] = [];
  // 轮询逐个放行：每一拍都能确定地断言进度条停在哪个真实阶段
  const stages = ['parsing', 'extracting_profile', 'needs_confirmation'];
  let pollsSeen = 0;
  const gates: Array<() => void> = [];

  page.on('request', (req) => {
    if (req.method() !== 'POST' || !req.url().endsWith('/api/ai/optimize/diagnose')) return;
    try { diagnoseBodies.push(req.postDataJSON()); } catch { /* ignore */ }
  });

  await seedSession(page);
  await page.route(/\/api\/resume(?:\/\d+)?$/, async (route: any) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'POST' && pathname === '/api/resume') {
      uploadBody = req.postData() || '';
      resumes = [{ ...newResume }];
      return route.fulfill({ json: { resume: resumes[0], processing_status: resumes[0].processing_status } });
    }
    if (req.method() === 'PATCH') {
      patchBody = req.postDataJSON();
      resumes[0] = {
        ...resumes[0],
        segmentation_confirmed: patchBody.confirm === true,
        processing_status: patchBody.confirm === true ? 'ready' : resumes[0].processing_status,
      };
      return route.fulfill({ json: { resume: resumes[0] } });
    }
    if (resumes.length && pollsSeen < stages.length) {
      const mine = pollsSeen;
      pollsSeen += 1;
      await new Promise<void>((resolve) => { gates[mine] = resolve; });
      resumes[0] = { ...resumes[0], processing_status: stages[mine] };
    }
    return route.fulfill({ json: { resumes } });
  });

  await openAts(page);

  // 1) 目标岗位（可选）：没有简历时只预选，不发诊断
  await page.locator('[data-atse-target]').click();
  await expect(page.locator('#atsWorkspace')).toBeVisible();
  // 预选模式不出「诊断使用简历」选择器
  await expect(page.locator('#atsResPick')).toHaveCount(0);
  await page.locator('.ats-pick').first().click();
  await expect(page.locator('#atsWorkspace')).toBeHidden();
  await expect(page.locator('[data-atse-target]')).toContainText('Selected: Meridian AI');
  await expect(page.locator('#toastMsg')).toContainText('Target role pre-selected');
  expect(diagnoseBodies).toHaveLength(0);

  // 预选写进本地目标：刷新后还在，也能清除
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-atse-target]')).toContainText('Selected: Meridian AI');
  await page.locator('[data-atse-target-clear]').click();
  await expect(page.locator('[data-atse-target]')).not.toContainText('Selected:');
  await page.locator('[data-atse-target]').click();
  await page.locator('.ats-pick').first().click();
  await expect(page.locator('[data-atse-target]')).toContainText('Selected: Meridian AI');

  // 2) 上传：真的把文件 POST 到 /api/resume
  await page.locator('#atsUpFile').setInputFiles({ name: 'New_Resume.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await expect.poll(() => uploadBody).toContain('filename="New_Resume.pdf"');
  await expect(page.locator('.atse-upf b')).toHaveText('New_Resume.pdf');
  // 上传在飞时同一份文件不在下方「已有简历」里重复列一行
  await expect(page.locator('.atse-rows .atse-row')).toHaveCount(0);

  // 3) 进度只跟随服务端阶段：每放行一拍轮询，进度条才前进一格
  await expect(page.locator('.atse-step.on')).toContainText('Upload file');
  await expect(page.locator('.atse-step.done')).toHaveCount(0);
  await expect(page.locator('#atseUpStatus')).toContainText('Uploading resume file');
  await expect.poll(() => pollsSeen).toBe(1);
  gates[0]();
  await expect(page.locator('.atse-step.on')).toContainText('Parse text');
  await expect(page.locator('.atse-step.done')).toHaveCount(1);
  await expect(page.locator('#atseUpStatus')).toContainText('Extracting resume text');
  await expect.poll(() => pollsSeen).toBe(2);
  gates[1]();
  await expect(page.locator('.atse-step.on')).toContainText('Extract profile');
  await expect(page.locator('.atse-step.done')).toHaveCount(2);
  await expect(page.locator('#atseUpStatus')).toContainText('Extracting education, experience, and skills');
  await expect.poll(() => pollsSeen).toBe(3);
  gates[2]();

  // 4) 解析完成 → 画像确认面板就地画在上传卡里，人还在 ATS 页，且上方不再重复出现「确认画像」按钮
  await expect(page.locator('.atse-up #atsSegPanel')).toBeVisible();
  await expect(page.locator('#atsSegPanel')).toContainText('New_Resume.pdf');
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-atse-confirm="9200"]')).toHaveCount(0);
  await expect(page.locator('.atse-steps')).toHaveCount(0);

  // 5) 确认画像 → PATCH confirm → 诊断台带着预选的岗位直接出现
  await page.locator('#atsSegPanel [data-seg-submit]').click();
  await expect.poll(() => patchBody).toMatchObject({ confirm: true });
  await expect(page.locator('.atsd-ring-v b')).toHaveText('68');
  await expect(page.locator('#atsDashL .atsd-ctx')).toContainText('Meridian AI');
  await expect(page.locator('#atsDash')).not.toHaveClass(/\bis-empty\b/);
  await expect(page.locator('.atsd-job-sel .lxsel-btn')).toBeVisible();
  await expect(page.locator('.atse-feat')).toHaveCount(0);
  expect(diagnoseBodies[0]).toMatchObject({ resumeId: 9200, jobId: 1003 });

  await expectCleanConsole(diagnostics);
});

test('ATS 空状态（已有简历但未确认）：默认展开画像核对面板且无重复按钮，收起后可重新展开；优化历史显示真实历史', async ({ page, diagnostics }) => {
  await seedSession(page);
  await openAts(page);

  // 首屏：已有待确认简历时默认直接展开画像核对面板，不再展示误导性的单独「确认画像」按钮
  await expect(page.locator('.atse-up #atsSegPanel')).toBeVisible();
  await expect(page.locator('#atsSegPanel')).toContainText('示例简历.pdf');
  await expect(page.locator('[data-atse-confirm]')).toHaveCount(0);
  await expect(page.locator('[data-atse-import]')).toBeVisible();

  // 手动收起后，下方恢复待确认列表与「Review Profile」温和入口，点击可重新展开
  await page.locator('#atsSegPanel [data-seg-close]').click();
  await expect(page.locator('#atsSegPanel')).toBeHidden();
  await expect(page.locator('.atse-have')).toContainText('1 resume(s) awaiting profile confirmation');
  await expect(page.locator('.atse-have .atse-row')).toContainText('示例简历.pdf');
  await expect(page.locator('.atse-have .rtag.warn')).toHaveText('Needs confirmation');
  await expect(page.locator('[data-atse-confirm]')).toHaveText('Review Profile');
  await page.locator('[data-atse-confirm]').click();
  await expect(page.locator('.atse-up #atsSegPanel')).toBeVisible();
  await expect(page.locator('[data-atse-confirm]')).toHaveCount(0);

  // 在 ATS 里用过的确认面板回到简历页照常工作（同一个草稿跟着人走）
  await page.locator('.nv[data-go="resume"]').click();
  await expect(page.locator('#v-resume')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-resume #resSegPanel')).toBeVisible();
  await expect(page.locator('#v-resume #resSegPanel')).toContainText('示例简历.pdf');

  // 切回侧边栏「诊断工作台」保持原页面，切到「ATS 优化」仍能看到服务端历史记录
  await page.locator('.nv[data-go="diag"]').click();
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await page.locator('.nv[data-go="ats"]').click();
  await expect(page.locator('#v-ats')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsServerHist')).toContainText('68 → 84');

  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('上传校验与服务端拒绝：不支持的格式 / 超过 10MB 本地拦截不发请求；服务端报错显示原话并可重试', async ({ page, diagnostics }) => {
  let posts = 0;
  await seedSession(page);
  await page.route('**/api/resume', async (route: any) => {
    if (route.request().method() === 'POST') {
      posts += 1;
      await route.fulfill({ status: 413, json: { error: '简历文件不能超过 10MB' } });
      return;
    }
    await route.fulfill({ json: { resumes: [] } });
  });
  await openAts(page);

  const file = page.locator('#atsUpFile');
  // 不支持的格式：本地拦截
  await file.setInputFiles({ name: 'resume.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await expect(page.locator('#toastMsg')).toContainText('Only PDF, DOCX, and TXT resumes are supported');
  expect(posts).toBe(0);
  // 超过 10MB：本地拦截（与后端 MAX_RESUME_FILE_SIZE_BYTES 一致）
  await file.setInputFiles({ name: 'Too_Big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
  await expect(page.locator('#toastMsg')).toContainText('Resume file cannot exceed 10MB');
  expect(posts).toBe(0);
  await expect(page.locator('.atse-zone.is-err')).toHaveCount(0);

  // 服务端拒绝：把服务端原话显示出来，不打示例数据
  await file.setInputFiles({ name: 'Server_Big.pdf', mimeType: 'application/pdf', buffer: pdfBuffer });
  await expect(page.locator('.atse-zone.is-err')).toContainText('Server_Big.pdf');
  await expect(page.locator('.atse-zone.is-err')).toContainText('简历文件不能超过 10MB');
  expect(posts).toBe(1);

  // 取消回到初始上传框
  await page.locator('[data-atse-cancel]').click();
  await expect(page.locator('.atse-zone.is-err')).toHaveCount(0);
  await expect(page.locator('.atse-zone-t')).toContainText('Drag & drop your resume here');

  // 这里不做 expectCleanConsole：413 响应本身会被浏览器记成一条资源加载失败的 console error。
  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('解析中刷新或切回诊断工作台：全程保持统一上传/解析界面，不闪现旧版卡片', async ({ page, diagnostics }) => {
  let polls = 0;
  let releaseFinal: (() => void) | null = null;
  await seedSession(page);
  await page.route('**/api/resume', async (route: any) => {
    polls += 1;
    if (polls === 1) {
      return route.fulfill({ json: { resumes: [{ ...newResume, processing_status: 'parsing' }] } });
    }
    if (polls === 2) {
      return route.fulfill({ json: { resumes: [{ ...newResume, processing_status: 'extracting_profile' }] } });
    }
    if (polls === 3) {
      await new Promise<void>((resolve) => { releaseFinal = resolve; });
      return route.fulfill({ json: { resumes: [{ ...newResume, processing_status: 'needs_confirmation' }] } });
    }
    return route.fulfill({ json: { resumes: [{ ...newResume, processing_status: 'needs_confirmation' }] } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openAts(page);

  // 直接展示在解析中的四步进度与三张能力卡，不出现旧版 .atsd-state 卡片
  await expect(page.locator('#atsDash')).toHaveClass(/\bis-empty\b/);
  await expect(page.locator('#atsDashL .atsd-state')).toHaveCount(0);
  await expect(page.locator('.atse-upf b')).toHaveText('New_Resume.pdf');
  await expect(page.locator('.atse-steps .atse-step')).toHaveCount(4);
  await expect(page.locator('.atse-feat')).toHaveCount(3);
  await expect(page.locator('.atse-rows .atse-row')).toHaveCount(0);

  // 放行最终轮询 → 解析完成后自动展开画像核对面板，不再出现上方重复按钮
  await expect.poll(() => Boolean(releaseFinal)).toBe(true);
  releaseFinal!();
  await expect(page.locator('.atse-up #atsSegPanel')).toBeVisible();
  await expect(page.locator('#atsSegPanel')).toContainText('New_Resume.pdf');
  await expect(page.locator('[data-atse-confirm="9200"]')).toHaveCount(0);
  await expect(page.locator('.atse-steps')).toHaveCount(0);

  expect(diagnostics.pageErrors, '页面抛出未捕获异常').toEqual([]);
});

test('删除最后一份简历后切进诊断工作台：立即清空旧诊断结果、目标缓存与待确认条，不残留旧信息', async ({ page, diagnostics }) => {
  let resumes = [{
    ...newResume,
    id: 9301,
    file_name: 'Only_Confirmed_Resume.pdf',
    processing_status: 'ready',
    segmentation_confirmed: true,
  }];
  let deleteCalled = false;

  await seedSession(page);
  await page.route(/\/api\/resume(?:\/\d+)?$/, async (route: any) => {
    const req = route.request();
    if (req.method() === 'DELETE') {
      deleteCalled = true;
      resumes = [];
      return route.fulfill({ json: { success: true } });
    }
    return route.fulfill({ json: { resumes } });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await openAts(page);

  // 1) 删除前诊断工作台正常显示该简历的诊断结果（评分环 68）
  await expect(page.locator('.atsd-ring-v b')).toHaveText('68');
  await expect(page.locator('#atsDash')).not.toHaveClass(/\bis-empty\b/);

  // 2) 去简历管理删掉这份唯一简历
  await page.locator('.nv[data-go="resume"]').click();
  await expect(page.locator('#v-resume')).toHaveClass(/\bon\b/);
  await expect(page.locator('#resList')).toContainText('Only_Confirmed_Resume.pdf');
  await page.locator('#resList [data-rdel]').first().click();
  await expect(page.locator('#fmMask')).toHaveClass(/\bon\b/);
  await page.locator('#fmOk').click();
  await expect.poll(() => deleteCalled).toBe(true);
  await expect(page.locator('#resList')).not.toContainText('Only_Confirmed_Resume.pdf');

  // 3) 立刻点回诊断工作台：不能再残留旧评分/旧简历名/待确认行或旧预选目标
  await page.locator('.nv[data-go="diag"]').click();
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('#atsDash')).toHaveClass(/\bis-empty\b/);
  await expect(page.locator('.atsd-ring')).toHaveCount(0);
  await expect(page.locator('.atse-have')).toHaveCount(0);
  await expect(page.locator('.atse-up .atse-up-h')).toHaveText('Upload or Import Resume · Start ATS Diagnostics');
  await expect(page.locator('[data-atse-target]')).not.toContainText('Selected:');

  await expectCleanConsole(diagnostics);
});
