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

test('Stage U7-2: Clean 8-section filter drawer (ignores stale hidden filter cache) + Similar Roles skill badges', async ({ page, diagnostics }) => {
  // Simulate a returning browser with stale hidden filters in localStorage
  await page.addInitScript(() => {
    localStorage.setItem('lrx_app_filters', JSON.stringify({
      dir: ['ML/AI'],
      func: ['engineering'],
      perks: ['equity'],
      langs: ['english_only'],
      cohort: ['summer_2027'],
    }));
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.jobsReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  // Stale hidden filters must not leak into active filter chips
  await expect(page.locator('#fchips')).toContainText('No filters applied');

  // Filter drawer keeps strictly the clean 8 core sections
  await page.locator('#fEdit').click();
  await expect(page.locator('#fdrawer')).toHaveClass(/\bon\b/);
  await expect(page.locator('#fBody .fsec')).toHaveCount(8);
  await expect(page.locator('#fBody [data-fdim="dir"]')).toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="skills"]')).toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="perks"]')).toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="langs"]')).toHaveCount(0);
  await expect(page.locator('#fBody [data-fdim="cohort"]')).toHaveCount(0);
  await page.locator('#fDone').click();

  // Detail drawer keeps upgraded Similar Roles skill badges in right rail
  await page.locator('#rows .job').first().click();
  await expect(page.locator('#jobDlg')).toBeVisible();
  await expect(page.locator('.jd-col-rail #jdSimilar')).toBeVisible();
  await expect(page.locator('#jdSimilar .jdsimWhy.is-skill').first()).toBeVisible();

  await settle(page);
  expectCleanConsole(diagnostics);
});
