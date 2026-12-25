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

test('Stage U7-2: Track, Cohort, Server-side Skills (preset + custom), Perks & Working Language filters + Similar skill badges', async ({ page, diagnostics }) => {
  const apiRequests: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/jobs?')) apiRequests.push(req.url());
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  await page.locator('#fEdit').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);

  // 1) Career Track (11 calibrated tracks)
  await expect(page.locator('#fBody [data-fdim="dir"]')).toHaveCount(11);
  await page.locator('#fBody [data-fdim="dir"][data-fv="SDE"]').click();
  await expect(page.locator('#fBody [data-fdim="dir"][data-fv="SDE"]')).toHaveClass(/\bon\b/);

  // 2) Cohort
  await page.locator('#fBody [data-fdim="cohort"][data-fv="summer_2027"]').click();
  await expect(page.locator('#fBody [data-fdim="cohort"][data-fv="summer_2027"]')).toHaveClass(/\bon\b/);

  // 3) Full-DB Server-side Skills (preset click + custom skill via Enter)
  await page.locator('#fBody [data-fdim="skills"][data-fv="Python"]').click();
  await expect(page.locator('#fBody [data-fdim="skills"][data-fv="Python"]')).toHaveClass(/\bon\b/);
  const skillInput = page.locator('#fBody [data-fdq="skill"]');
  await skillInput.fill('Rust');
  await expect(page.locator('#fBody [data-add-skill="Rust"]')).toBeVisible();
  await skillInput.press('Enter');
  await expect(page.locator('#fBody [data-fdim="skills"][data-fv="Rust"]')).toHaveClass(/\bon\b/);

  // 4) Perks
  await page.locator('#fBody [data-fdim="perks"][data-fv="equity"]').click();
  await expect(page.locator('#fBody [data-fdim="perks"][data-fv="equity"]')).toHaveClass(/\bon\b/);

  // 5) Working Language (English Only highlight + Mandarin)
  await page.locator('#fBody [data-fdim="langs"][data-fv="english_only"]').click();
  await expect(page.locator('#fBody [data-fdim="langs"][data-fv="english_only"]')).toHaveClass(/\bon\b/);

  await page.locator('#fDone').click();
  await expect(page.locator('#fdrawer')).not.toHaveClass(/\bon\b/);
  await page.waitForTimeout(260);

  // Verify ALL 5 U7-2 parameters were dispatched to the server /api/jobs endpoint
  const lastReq = apiRequests[apiRequests.length - 1] || '';
  expect(lastReq).toContain('direction=SDE');
  expect(lastReq).toContain('cohort=summer_2027');
  expect(lastReq).toContain('skill=Python');
  expect(lastReq).toContain('skill=Rust');
  expect(lastReq).toContain('perk=equity');
  expect(lastReq).toContain('lang=english_only');

  // Verify chips + URL hash persistence
  const hash = await page.evaluate(() => location.hash);
  expect(hash).toContain('direction=SDE');
  expect(hash).toContain('cohort=summer_2027');
  expect(hash).toContain('skill=Python');
  expect(hash).toContain('perk=equity');
  expect(hash).toContain('lang=english_only');

  // Clear filters and inspect upgraded Similar Roles skill badge inside Job Detail
  await page.locator('#resetAll').click();
  await page.waitForTimeout(260);
  await expect(page.locator('#rows .job').first()).toBeVisible();
  await page.locator('#rows .job').first().click();
  await expect(page.locator('#jobDlg')).toBeVisible();
  await expect(page.locator('.jd-col-rail #jdSimilar')).toBeVisible();
  await expect(page.locator('#jdSimilar .jdsimWhy.is-skill').first()).toBeVisible();

  await settle(page);
  expectCleanConsole(diagnostics);
});
