import { test, expect } from '../helpers/diagnostics';
import { VIEWS } from '../helpers/views';

/**
 * real project：打到已经在跑的 5300（它再反代 5200）。
 * 只验证「真实链路仍然可用」，不对业务数据量做硬断言——线上库会变。
 */
test('真实链路：5300 → 5200 冒烟', async ({ page, request, baseURL, diagnostics }) => {
  const response = await page.goto(`${baseURL}/app`);
  expect(response?.status(), 'GET /app 状态码').toBe(200);
  // 导航项与 VIEWS 同源，避免视图增减后这里再写死一个数字。
  await expect(page.locator('#snav .nv'), '导航项总数').toHaveCount(VIEWS.length);

  await page.waitForFunction(
    () => {
      const lxr = (window as any).LXR;
      return Boolean(lxr && (lxr.jobsReady || lxr.jobsError));
    },
    undefined,
    { timeout: 45000 }
  );

  const apiResponse = await request.get(`${baseURL}/api/jobs?page=1&limit=1`);
  expect(apiResponse.status(), 'GET /api/jobs 状态码').toBe(200);
  const apiBody = await apiResponse.json();
  expect(Array.isArray(apiBody.jobs), '/api/jobs 返回数组').toBe(true);

  const cards = await page.locator('#rows .job').count();
  const errorShown = await page.locator('#jerror').isVisible();
  expect(cards > 0 || errorShown, '岗位列表或明确错误态').toBe(true);

  expect(diagnostics.pageErrors, '未捕获页面异常').toEqual([]);
  const appErrors = diagnostics.consoleErrors.filter((text) => !/^Failed to load resource/i.test(text));
  expect(appErrors, '前台 console.error').toEqual([]);
});
