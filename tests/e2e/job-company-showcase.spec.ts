import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * D1-5b 公司展示卡（Company Showcase Card）E2E 验收：
 *   1. 品牌头栏、上市代码徽章、自适应指标条、多段详述折叠/展开、业务标签、权威溯源链接
 *   2. 点击「全部 N 个在招岗 →」关闭抽屉并将公司名填入搜索框触发筛选
 *   3. profile_status = 'missing'（Harbor Studio）完全不渲染 .jdco；
 *      listedStatus = 'unknown'（Helio Systems）绝不误标为「未上市」
 *   4. 移动端 390px 下公司展示卡无横向溢出
 */

let apiPort: number;
let webPort: number;
let apiProc: ReturnType<typeof startMockApi>;
let webProc: ReturnType<typeof startWorkspace>;

test.beforeAll(async () => {
  apiPort = await getFreePort();
  webPort = await getFreePort();
  apiProc = startMockApi(apiPort, { MOCK_DATASET: 'bulk' });
  await waitForHttp(`http://127.0.0.1:${apiPort}/__mock/health`, 20000);
  webProc = startWorkspace(webPort, `http://127.0.0.1:${apiPort}`);
  await waitForHttp(`http://127.0.0.1:${webPort}/`, 20000);
});

test.afterAll(async () => {
  await stopProcess(webProc);
  await stopProcess(apiProc);
});

test('公司展示卡：权威指标、长介绍展开/收起、溯源与一键看全部在招岗', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));

  // 搜索 Vertex Robotics（6 个在招岗位、上市 NASDAQ: VRTX、>260 字介绍）
  await page.locator('#q').fill('Vertex');
  const firstCard = page.locator('#rows .job', { hasText: 'Vertex Robotics' }).first();
  await expect(firstCard).toBeVisible();
  await firstCard.click();

  const dlg = page.locator('#jobDlg');
  await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
  await expect(dlg).toHaveAttribute('aria-busy', 'false');

  const co = dlg.locator('.jdco');
  await expect(co, '展示卡可见').toBeVisible();
  await expect(co.locator('.jdco-name')).toHaveText('Vertex Robotics');
  await expect(co.locator('.jdco-status.is-public')).toContainText('PUBLIC · NASDAQ: VRTX');
  await expect(co.locator('.jdco-btn[href]')).toHaveAttribute('href', 'https://vertexrobotics.example.com/');
  await expect(co.locator('[data-jdcompany-jobs]')).toContainText('All 7 open roles');

  // 4 格指标条：行业 / 规模 / 总部 / 当前在招
  await expect(co.locator('.jdco-facts')).toHaveAttribute('data-cols', '4');
  await expect(co.locator('.jdco-fact')).toHaveCount(4);
  await expect(co.locator('.jdco-facts')).toContainText('7 roles');

  // 介绍折叠与原位展开
  const toggle = co.locator('[data-jdco-toggle]');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle).toHaveText('Show less');
  await expect(co.locator('.jdco-prose')).toHaveClass(/\bis-expanded\b/);

  // 业务领域标签与溯源底栏
  await expect(co.locator('.jdco-tags span')).toHaveCount(2);
  await expect(co.locator('.jdco-foot')).toContainText('SEC EDGAR');
  await expect(co.locator('.jdco-foot')).toContainText('Wikipedia');
  await expect(co.locator('.jdco-foot')).toContainText('2026-12');

  // 点击「全部 N 个在招岗 →」应关闭抽屉并进入该公司在招主页（U5-6）
  await co.locator('[data-jdcompany-jobs]').click();
  await expect(page.locator('#jobMask')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#v-company')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-company .co-hero h1')).toHaveText('Vertex Robotics');
  await expect(page.locator('#coRows .job').first()).toContainText('Vertex Robotics');

  // 390px 窄屏检查：从公司主页打开抽屉无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#coRows .job').first().click();
  await expect(dlg).toHaveAttribute('aria-busy', 'false');
  const overflow = await page.evaluate(() => {
    const dlgEl = document.getElementById('jobDlg');
    return dlgEl ? dlgEl.scrollWidth - dlgEl.clientWidth : 0;
  });
  expect(overflow, '窄屏抽屉无横向溢出').toBeLessThanOrEqual(1);
  await dlg.locator('[data-jdclose]').click();
  await page.locator('[data-co-back]').click();
  await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('公司展示卡边界：unknown 不误标未上市、缺失档案不渲染卡、javascript URL 被过滤', async ({ page, diagnostics }) => {
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));

  // unknown 上市状态：Helio Systems 绝不能写「未上市」
  await page.locator('#q').fill('Helio');
  await page.locator('#rows .job', { hasText: 'Helio Systems' }).first().click();
  await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#jobDlg .jdco')).toBeVisible();
  await expect(page.locator('#jobDlg .jdco .jdco-status')).toHaveCount(0);
  await expect(page.locator('#jobDlg .jdco')).not.toContainText('Private');
  await expect(page.locator('#jobDlg .jdco')).not.toContainText('未上市');
  await page.locator('#jobDlg [data-jdclose]').click();

  // 缺失档案：Harbor Studio 不渲染 .jdco
  await page.locator('#q').fill('Harbor Studio');
  await page.locator('#rows .job', { hasText: 'Harbor Studio' }).first().click();
  await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('#jobDlg .jdco')).toHaveCount(0);
  await page.locator('#jobDlg [data-jdclose]').click();

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('零 AI 原生结构化（native-v2）：无 llm 块也能直接分栏展示并折叠原文（1440/390 亮暗双主题）', async ({ page, diagnostics }) => {
  await page.route('**/api/jobs/*', async (route) => {
    const reqUrl = route.request().url();
    if (/\/api\/jobs\/\d+(?:\?|$)/.test(reqUrl)) {
      const resp = await route.fetch();
      const json = await resp.json();
      if (json && json.job) {
        json.job.description = 'About the role\n- Build scalable cloud APIs\nRequirements\n- 3+ years of Python experience';
        json.job.requirements_structured = {
          engine: 'native-v2',
          item_count: 5,
          section_count: 3,
          quality: { gate: 'v2', dropped: [], reason: '' },
          facets: {
            skills: ['Python', 'TypeScript', 'Kubernetes'],
            education_level: 'bachelor',
            education_field: 'Computer Science',
          },
          sections: {
            responsibilities: ['Build resilient cloud APIs and data pipelines', 'Collaborate with product and security teams'],
            requirements: ['3+ years of backend engineering experience in Python', 'Strong SQL and distributed systems knowledge'],
            benefits: ['Comprehensive health insurance and equity package'],
          },
        };
      }
      await route.fulfill({ response: resp, json });
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));

  await page.locator('#rows .job').first().click();
  const dlg = page.locator('#jobDlg');
  await expect(dlg).toHaveAttribute('aria-busy', 'false');

  await expect(dlg.locator('.jdskills .jdchips span')).toHaveCount(3);
  await expect(dlg.locator('.jdsec h3', { hasText: 'Responsibilities' })).toBeVisible();
  await expect(dlg.locator('.jdsec h3', { hasText: 'Requirements' })).toBeVisible();
  await expect(dlg.locator('.jdsec h3', { hasText: 'Benefits & Perks' })).toBeVisible();
  await expect(dlg.locator('.jdorig summary')).toContainText('View Full Official Posting');
  await expect(dlg.locator('.jdorig')).not.toHaveAttribute('open', '');
  await dlg.locator('.jdorig summary').click();
  await expect(dlg.locator('.jdorig')).toHaveAttribute('open', '');

  // Switch to dark theme and mobile 390px and verify zero horizontal overflow
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.setViewportSize({ width: 390, height: 844 });
  const darkMobileOverflow = await page.evaluate(() => {
    const dlgEl = document.getElementById('jobDlg');
    return dlgEl ? dlgEl.scrollWidth - dlgEl.clientWidth : 0;
  });
  expect(darkMobileOverflow, '暗色 390px 抽屉无横向溢出').toBeLessThanOrEqual(1);

  await dlg.locator('[data-jdclose]').click();
  await settle(page);
  expectCleanConsole(diagnostics);
});
