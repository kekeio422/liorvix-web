import { test, expect, type Page } from '@playwright/test';

/**
 * 登录 / 注册页（login.html）的行为契约：
 *   - 整页铺满视口（不是居中卡片），左右两栏都贴边；
 *   - Google / GitHub 两个 OAuth 入口都走 Supabase authorize；
 *   - 注册密码先按后端的 12 位复杂度规则校验，再进入 6 位验证码步骤。
 */

const AUTH_CONFIG = {
  url: 'https://supabase.test',
  anonKey: 'anon-test',
  captchaEnabled: false,
  devAuth: true,
};

async function stubApi(page: Page) {
  await page.route('**/api/auth/config', (route) => route.fulfill({ json: AUTH_CONFIG }));
  await page.route('**/api/jobs**', (route) =>
    route.fulfill({ json: { jobs: [], pagination: { total: 0, returned: 0, has_more: false } } })
  );
}

test('登录页铺满视口，两栏都贴边', async ({ page }) => {
  await stubApi(page);
  await page.goto('/login');
  await expect(page.locator('#githubBtn')).toBeVisible();
  await expect(page.locator('#googleBtn')).toBeVisible();

  const viewport = page.viewportSize();
  const shell = await page.locator('.shell').boundingBox();
  expect(shell, '.shell 存在').not.toBeNull();
  expect(Math.round(shell!.x), '左边缘贴边').toBe(0);
  expect(Math.round(shell!.y), '上边缘贴边').toBe(0);
  expect(Math.round(shell!.width), '宽度等于视口').toBe(viewport!.width);
  expect(Math.round(shell!.height), '高度等于视口').toBe(viewport!.height);

  const form = await page.locator('.pane-form').boundingBox();
  const visual = await page.locator('.pane-vis').boundingBox();
  expect(Math.round(form!.x), '表单栏从 0 开始').toBe(0);
  expect(Math.round(visual!.x + visual!.width), '预览栏到视口右边缘').toBe(viewport!.width);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, '没有横向滚动').toBeLessThanOrEqual(0);
});

test('GitHub 按钮跳 Supabase authorize（provider=github）', async ({ page }) => {
  await stubApi(page);
  await page.route('https://supabase.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>oauth</title>' })
  );

  await page.goto('/login');
  const authorize = page.waitForRequest('https://supabase.test/auth/v1/authorize**');
  await page.click('#githubBtn');
  const request = await authorize;
  const url = new URL(request.url());

  expect(url.searchParams.get('provider')).toBe('github');
  expect(url.searchParams.get('redirect_to')).toContain('/auth/callback');
  expect(url.searchParams.get('redirect_to')).toContain('next=%2Fapp');
});

test('注册先校验 12 位密码，再进入 6 位验证码步骤', async ({ page }) => {
  await stubApi(page);
  await page.route('**/api/auth/register', (route) =>
    route.fulfill({ json: { success: true, requiresEmailConfirmation: true, verificationMethod: 'code' } })
  );

  await page.goto('/login?mode=signup');
  await expect(page.locator('#authTitle')).toHaveText('Create account');

  await page.fill('#username', '小林');
  await page.fill('#email', 'lin@university.edu');
  await page.fill('#pwd', 'short');
  await page.click('#submitBtn');
  await expect(page.locator('#pwdHint')).toHaveText('Password must be at least 12 characters');
  await expect(page.locator('#pwdWrap')).toHaveClass(/\berr\b/);

  await page.fill('#pwd', 'GoodPassw0rd!!');
  await page.click('#submitBtn');
  await expect(page.locator('#authTitle')).toHaveText('Enter verification code');
  await expect(page.locator('#email')).toHaveValue('lin@university.edu');
  await expect(page.locator('#code')).toHaveAttribute('maxlength', '6');
  await expect(page.locator('#codeSent')).toContainText('lin@university.edu');
});
