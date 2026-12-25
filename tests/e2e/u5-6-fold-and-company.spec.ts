import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * Stage U5-6 E2E Verification:
 *   1. Cross-location same-title folding: "+N locations" pill, inline expand,
 *      clicking sibling opens exact sibling job ID, detail drawer location switcher.
 *   2. Company Careers Hub (#company=<name>): entry from card company link + detail drawer +
 *      direct hash, official visa sponsorship strip, in-company filters, back to jobs.
 *   3. 1440x900 & 390x844 Light & Dark themes: zero horizontal overflow & clean console.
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

test('跨地同名岗位折叠：列表聚合展开、点击切换地点详情与抽屉内多地切换（1440/390 亮暗双主题）', async ({ page, diagnostics }) => {
  // Inject a realistic server location_group on the first job so both server-folded
  // rendering and sibling switching are verified end-to-end.
  await page.route('**/api/jobs?*', async (route) => {
    const resp = await route.fetch();
    const json = await resp.json();
    if (json && Array.isArray(json.jobs) && json.jobs.length >= 2) {
      const first = json.jobs[0];
      const second = json.jobs[1];
      first.location_group = {
        count: 3,
        distinct_locations: 3,
        locations: [
          {
            id: Number(first.id),
            label: 'San Francisco, US',
            country_code: 'US',
            city: 'San Francisco',
            workplace_type: 'hybrid',
            salary_range: '$180K - $240K',
            posted_at: '2026-12-24T00:00:00Z',
          },
          {
            id: Number(second.id),
            label: 'London, GB',
            country_code: 'GB',
            city: 'London',
            workplace_type: 'hybrid',
            salary_range: '£95K - £125K',
            posted_at: '2026-12-23T00:00:00Z',
          },
          {
            id: Number(first.id) + 50000,
            label: 'Singapore, SG',
            country_code: 'SG',
            city: 'Singapore',
            workplace_type: 'onsite',
            salary_range: null,
            posted_at: '2026-12-22T00:00:00Z',
          },
        ],
      };
    }
    await route.fulfill({ response: resp, json });
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));

  const firstCard = page.locator('#rows .job').first();
  const pill = firstCard.locator('[data-locfold]');
  await expect(pill, '多地折叠胶囊可见').toBeVisible();
  await expect(pill).toContainText('+2 locations');
  await expect(pill).toHaveAttribute('aria-expanded', 'false');

  // Expand inline location list (must NOT open detail drawer)
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#jobMask')).not.toHaveClass(/\bon\b/);
  const panel = firstCard.locator('.jloc-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-open-loc]')).toHaveCount(3);
  await expect(panel).toContainText('London, GB');
  await expect(panel).toContainText('Singapore, SG');

  // Clicking the second location opens that exact sibling job in the detail drawer
  await panel.locator('[data-open-loc]').nth(1).click();
  const dlg = page.locator('#jobDlg');
  await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
  await expect(dlg).toHaveAttribute('aria-busy', 'false');

  // Detail drawer displays the 1-click location switcher strip
  const switcher = dlg.locator('.jd-locswitch');
  await expect(switcher).toBeVisible();
  await expect(switcher.locator('.jd-locpill')).toHaveCount(3);
  await expect(switcher.locator('.jd-locpill.on')).toContainText('London, GB');

  // Switch back to San Francisco inside the drawer
  await switcher.locator('.jd-locpill').first().click();
  await expect(dlg).toHaveAttribute('aria-busy', 'false');
  await expect(dlg.locator('.jd-locpill.on')).toContainText('San Francisco, US');
  await dlg.locator('[data-jdclose]').click();

  // Check 390px mobile + dark theme zero overflow on expanded fold panel
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.setViewportSize({ width: 390, height: 844 });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(ov, '390px 暗色展开跨地列表无横向溢出').toBeLessThanOrEqual(1);

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('公司在招主页（#company=）：卡内公司名直达、官方签证持牌、公司内筛选与双主题双端零溢出', async ({ page, diagnostics }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));

  // Search Northwind Labs & click company name button on the job card
  await page.locator('#q').fill('Northwind Labs');
  const coLink = page.locator('#rows .job [data-open-company="Northwind Labs"]').first();
  await expect(coLink).toBeVisible();
  await coLink.click();

  // Transitions cleanly into #v-company & updates hash
  await expect(page.locator('#v-company')).toHaveClass(/\bon\b/);
  await expect(page).toHaveURL(/#company=Northwind%20Labs/);
  await expect(page.locator('#v-company .co-hero h1')).toHaveText('Northwind Labs');
  await expect(page.locator('#v-company .co-visa .co-vcard')).toHaveCount(2);
  await expect(page.locator('#v-company .co-visa')).toContainText('184 filings');
  await expect(page.locator('#v-company .co-visa')).toContainText('A-rating');
  await expect(page.locator('#coRows .job').first()).toContainText('Northwind Labs');

  // Filter within company by search keyword (Northwind Labs has Frontend Engineer in bulk dataset)
  await page.locator('#coSearch').fill('Frontend');
  await page.waitForTimeout(450);
  await expect(page.locator('#coRows .job')).toHaveCount(1);
  await expect(page.locator('#coRows .job').first()).toContainText('Frontend Engineer');

  // Toggle Remote quick filter pill and verify clear resets filters
  await page.locator('#coSearch').fill('');
  await page.waitForTimeout(450);
  await page.locator('[data-co-mode="remote"]').click();
  await expect(page.locator('[data-co-mode="remote"]')).toHaveClass(/\bon\b/);
  await expect(page.locator('[data-co-clear]')).toBeVisible();
  await page.locator('[data-co-clear]').click();
  await expect(page.locator('#coRows .job').first()).toBeVisible();

  // Check desktop dark theme & 390px mobile light/dark zero horizontal overflow
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  let ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(ov, '1440px 暗色公司主页无溢出').toBeLessThanOrEqual(1);

  await page.setViewportSize({ width: 390, height: 844 });
  ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(ov, '390px 暗色公司主页无溢出').toBeLessThanOrEqual(1);

  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(ov, '390px 亮色公司主页无溢出').toBeLessThanOrEqual(1);

  // Back button returns cleanly to #v-jobs
  await page.locator('[data-co-back]').click();
  await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);

  // Direct hash deep-link works on cold navigation
  await page.goto(`http://127.0.0.1:${webPort}/app#company=Vertex%20Robotics`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-company')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-company .co-hero h1')).toHaveText('Vertex Robotics');

  await settle(page);
  expectCleanConsole(diagnostics);
});
