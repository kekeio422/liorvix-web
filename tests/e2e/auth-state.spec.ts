import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { getFreePort, startMockApi, startWorkspace, stopProcess, waitForHttp } from '../helpers/stack';

/**
 * 登录注册与状态记录专项 E2E 验收：
 *   1. /login：顶部「登录 / 注册」Tab 切换、实时 4 条密码规则清单、验证码 60s 重发冷却
 *   2. 127.0.0.1 本地环境不再丢弃 Bearer Token，正确携带 Authorization 头
 *   3. 过期/401 会话自动用 refresh_token 刷新并重试，不直接踢回 /login
 *   4. 切换账号时自动清理上一位用户的收藏/个人资料缓存（保留主题偏好 lrx_theme）
 *   5. 游客条 #guestLogin 跳转到 /login?next=...，设置页按游客/登录态动态切换「去登录 / 退出登录」并在退出后清理用户私有状态
 */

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

test('登录页：Tab 切换、实时密码规则清单、验证码 60s 冷却', async ({ page }) => {
  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ json: { url: 'https://supabase.test', anonKey: 'anon-test', captchaEnabled: false, devAuth: true } })
  );
  await page.route('**/api/jobs**', (route) =>
    route.fulfill({ json: { jobs: [], pagination: { total: 0, returned: 0, has_more: false } } })
  );
  await page.route('**/api/auth/register', (route) =>
    route.fulfill({ json: { success: true, requiresEmailConfirmation: true } })
  );

  await page.goto(`http://127.0.0.1:${webPort}/login`);
  await expect(page.locator('#authTabs [data-tab-mode="login"]')).toHaveAttribute('aria-selected', 'true');

  // 点击顶部注册 Tab
  await page.locator('#authTabs [data-tab-mode="signup"]').click();
  await expect(page.locator('#authTitle')).toHaveText('Create account');
  await expect(page.locator('#pwdRules')).toBeVisible();

  // 逐步输入密码：规则清单实时点亮
  await page.fill('#pwd', 'Ab1');
  await expect(page.locator('#pwdRules [data-rule="case"]')).toHaveClass(/\bok\b/);
  await expect(page.locator('#pwdRules [data-rule="num"]')).toHaveClass(/\bok\b/);
  await expect(page.locator('#pwdRules [data-rule="len"]')).not.toHaveClass(/\bok\b/);
  await expect(page.locator('#pwdRules [data-rule="sym"]')).not.toHaveClass(/\bok\b/);

  await page.fill('#pwd', 'GoodPassw0rd!!');
  await expect(page.locator('#pwdRules [data-rule="len"]')).toHaveClass(/\bok\b/);
  await expect(page.locator('#pwdRules [data-rule="sym"]')).toHaveClass(/\bok\b/);

  // 注册提交进入验证码页，立即进入 60s 冷却
  await page.fill('#username', '小李');
  await page.fill('#email', 'li@university.edu');
  await page.click('#submitBtn');
  await expect(page.locator('#authTitle')).toHaveText('Enter verification code');
  await expect(page.locator('#resend')).toHaveClass(/\bis-cool\b/);
  await expect(page.locator('#resend')).toContainText(/Resend in \d+s/);
});

test('127.0.0.1 发送 Bearer、401 自动 refresh_token 刷新与切号隔离', async ({ page, diagnostics }) => {
  let seenAuthHeader = '';
  let profileHits = 0;

  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ json: { url: 'https://supabase.test', anonKey: 'anon-test', captchaEnabled: false } })
  );
  await page.route('https://supabase.test/auth/v1/token**', (route) =>
    route.fulfill({
      json: {
        access_token: 'fresh-token-2',
        refresh_token: 'refresh-2',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'user-b', email: 'userb@example.com' },
      },
    })
  );
  await page.route('**/api/account/profile', async (route) => {
    profileHits += 1;
    seenAuthHeader = route.request().headers()['authorization'] || '';
    if (seenAuthHeader === 'Bearer old-token-1') {
      await route.fulfill({ status: 401, json: { error: 'expired' } });
      return;
    }
    await route.fulfill({ json: { data: { id: 'user-b', email: 'userb@example.com', credits: 120 } } });
  });

  // 模拟本地此前存有 user-a 的私有缓存与主题偏好，现在切为 user-b 的待刷新会话（只在首跳注入一次，退出跳 /login 时不重放）
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__auth_seeded')) return;
    sessionStorage.setItem('__auth_seeded', '1');
    localStorage.setItem('lrx_theme', 'dark');
    localStorage.setItem('liorvix.auth.owner.v1', 'user-a');
    localStorage.setItem('lrx_app_saved', JSON.stringify(['OldCo|OldJob']));
    localStorage.setItem('lrx_app_me', JSON.stringify({ name: '用户A', mail: 'usera@example.com' }));
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'old-token-1',
      refresh_token: 'refresh-1',
      expires_at: Math.floor(Date.now() / 1000) + 600,
      user: { id: 'user-b', email: 'userb@example.com' },
    }));
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForFunction(() => Boolean((window as any).LXR?.profile));

  // 1) 确认 401 刷新后重试并带上新 token，未跳走
  expect(profileHits).toBeGreaterThanOrEqual(2);
  expect(seenAuthHeader).toBe('Bearer fresh-token-2');
  expect(page.url()).toContain('/app#jobs');

  // 2) 确认切换账号后清掉了 user-a 的私有状态，但保留了主题 lrx_theme
  const stored = await page.evaluate(() => ({
    theme: localStorage.getItem('lrx_theme'),
    owner: localStorage.getItem('liorvix.auth.owner.v1'),
    saved: localStorage.getItem('lrx_app_saved'),
    me: localStorage.getItem('lrx_app_me'),
  }));
  expect(stored.theme).toBe('dark');
  expect(stored.owner).toBe('user-b');
  // 新账号自己的收藏可能在断言前已返回并写入；但旧账号的缓存键必须已消失。
  const savedKeys = stored.saved ? JSON.parse(stored.saved) : [];
  expect(savedKeys).not.toContain('OldCo|OldJob');
  // 同理，新账号的简历画像可能已先到；旧账号的缓存必须已消失。
  expect(stored.me || '').not.toContain('usera@example.com');

  // 3) 已登录态下设置页显示「退出登录」和当前邮箱，点击退出清空私有状态并跳 /login
  await page.locator('.nv[data-go="set"]').click();
  await expect(page.locator('#btnLogout')).toHaveText('Sign out');
  await expect(page.locator('#setMail')).toHaveText('userb@example.com');
  await page.route('https://supabase.test/auth/v1/logout', (route) => route.fulfill({ status: 204, body: '' }));
  await page.locator('#btnLogout').click();
  await page.waitForURL('**/login');

  const afterLogout = await page.evaluate(() => ({
    session: localStorage.getItem('liorvix.auth.session.v1'),
    owner: localStorage.getItem('liorvix.auth.owner.v1'),
    theme: localStorage.getItem('lrx_theme'),
  }));
  expect(afterLogout.session).toBeNull();
  expect(afterLogout.owner).toBeNull();
  expect(afterLogout.theme).toBe('dark');

  await settle(page);
  expect(diagnostics.pageErrors).toEqual([]);
  expect(diagnostics.failedRequests).toEqual([]);
  const unexpectedConsole = diagnostics.consoleErrors.filter(
    (msg) => !/responded with a status of 401/i.test(msg),
  );
  expect(unexpectedConsole).toEqual([]);
});

test('游客模式：设置页显示去登录，游客横幅按钮跳 /login?next=...', async ({ page }) => {
  // 模拟真实无登录态后端返回（optionalAuth 不应踢走游客）
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { authenticated: false, user: null, hasResume: false, onboardingCompleted: false } })
  );
  await page.route('**/api/favorites', (route) => route.fulfill({ status: 401, json: { error: 'unauth' } }));
  await page.route('**/api/account/profile', (route) => route.fulfill({ status: 401, json: { error: 'unauth' } }));
  await page.route('**/api/credits', (route) => route.fulfill({ status: 401, json: { error: 'unauth' } }));
  await page.route('**/api/resume', (route) => route.fulfill({ status: 401, json: { error: 'unauth' } }));

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#rows .job').first()).toBeVisible();

  // 停留在 /app#jobs 且显示游客提示栏
  await expect(page.locator('#guestBar')).toBeVisible();
  await expect(page.locator('.suser .nm')).toHaveText('Not signed in');

  // 设置页显示「去登录」
  await page.locator('.nv[data-go="set"]').click();
  await expect(page.locator('#setMail')).toHaveText('Guest mode');
  await expect(page.locator('#btnLogout')).toHaveText('Sign in');

  // 回到岗位页点击游客提示「登录 / 上传简历」应弹出就地登录框（带完整登录页跳转链接）
  await page.locator('.nv[data-go="jobs"]').click();
  await page.locator('#guestLogin').click();
  await expect(page.locator('#authMask')).toHaveClass(/\bon\b/);
  await page.locator('#amFullLogin').click();
  await page.waitForURL('**/login?next=*');
});

test('就地登录弹窗：游客点收藏触发弹窗，验证码登录/自动建号后留在当前页并自动完成收藏', async ({ page }) => {
  let authed = false;
  let postFavCalls = 0;

  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ json: { url: 'https://supabase.test', anonKey: 'anon-test', captchaEnabled: false } })
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: authed
        ? {
            authenticated: true,
            user: { id: 'u-otp', email: 'otp@university.edu', displayName: 'OTP同学', avatarUrl: null, preferredRegion: 'US' },
            hasResume: true,
            onboardingCompleted: true,
          }
        : { authenticated: false, user: null, hasResume: false, onboardingCompleted: false },
    })
  );
  await page.route('**/api/auth/otp', (route) => route.fulfill({ json: { success: true } }));
  await page.route('**/api/auth/otp/verify', (route) => {
    authed = true;
    return route.fulfill({
      json: {
        session: {
          access_token: 'otp-tok-1',
          refresh_token: 'otp-ref-1',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-otp', email: 'otp@university.edu', user_metadata: { username: 'otp' } },
        },
      },
    });
  });
  await page.route('**/api/favorites', async (route) => {
    if (route.request().method() === 'POST') {
      postFavCalls += 1;
      await route.fulfill({ json: { ok: true } });
      return;
    }
    await route.fulfill({ json: { favorites: [] } });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#guestBar')).toBeVisible();

  // 1) 游客点击第一个岗位的收藏按钮 -> 弹出 #authMask（不跳转离开当前页）
  const firstSave = page.locator('#rows .job [data-save]').first();
  const targetKey = await firstSave.getAttribute('data-save');
  expect(targetKey).toBeTruthy();
  await firstSave.click();
  await expect(page.locator('#authMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#amSub')).toContainText(/bookmark/i);

  // 2) 在弹窗里直接用邮箱验证码登录
  await page.fill('#amEmail', 'otp@university.edu');
  await page.click('#amSendOtp');
  await expect(page.locator('#amCode')).toBeVisible();
  await page.fill('#amCode', '123456');
  await page.click('#amVerify');

  // 3) 弹窗关闭、停留在 #jobs、游客条消失，并且刚才点击的收藏自动续跑完成！
  await expect(page.locator('#authMask')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#guestBar')).toBeHidden();
  await expect(page.locator(`#rows .job [data-save="${targetKey}"]`)).toHaveClass(/\bon\b/);
  expect(postFavCalls).toBe(1);
});

test('新用户 2 步冷启动引导：选地区/方向同步筛选，结束后不再重复弹出', async ({ page }) => {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-fresh', email: 'fresh@university.edu', displayName: 'Fresh', avatarUrl: null, preferredRegion: null },
        hasResume: false,
        onboardingCompleted: false,
      },
    })
  );
  await page.route('**/api/resume', (route) => route.fulfill({ json: { resumes: [] } }));
  await page.route('**/api/account/profile', (route) =>
    route.fulfill({ json: { data: { id: 'u-fresh', email: 'fresh@university.edu' } } })
  );

  await page.addInitScript(() => {
    if (sessionStorage.getItem('__onb_seeded')) return;
    sessionStorage.setItem('__onb_seeded', '1');
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'fresh-tok',
      refresh_token: 'fresh-ref',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-fresh', email: 'fresh@university.edu' },
    }));
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#onboardMask')).toHaveClass(/\bon\b/);

  // Step 1: 选美国 + 校招 + 软件工程 -> 下一步
  await page.locator('[data-ob-cc="US"]').click();
  await page.locator('[data-ob-kind="校招"]').click();
  await page.locator('[data-ob-func="engineering"]').click();
  await page.click('#obNext');

  await expect(page.locator('#obStep2')).toBeVisible();
  await expect(page.locator('#fchips')).toContainText('United States');
  await expect(page.locator('#fchips')).toContainText('New Grad');

  // Step 2: 稍后再传 -> 关闭并记住已完成标记
  await page.click('#obFinish');
  await expect(page.locator('#onboardMask')).not.toHaveClass(/\bon\b/);
  const doneFlag = await page.evaluate(() => localStorage.getItem('liorvix.onboard.done.u-fresh'));
  expect(doneFlag).toBe('1');
});

test('本地 dev 回退（local-dev@localhost）与退出登录后不再自动恢复登录态', async ({ page, diagnostics }) => {
  // 模拟无登录态时的 /api/auth/me，以及旧版后端在无 Bearer 时回落到 local-dev@localhost
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { authenticated: false, user: null, hasResume: false, onboardingCompleted: false } })
  );
  await page.route('**/api/account/profile', (route) =>
    route.fulfill({ json: { data: { id: 'dev-1', email: 'local-dev@localhost', displayName: 'Local Dev' } } })
  );
  await page.route('**/api/favorites', (route) =>
    route.fulfill({ json: { favorites: [{ job_id: 1001 }] } })
  );

  // 1) 无 session 时，绝不把 local-dev@localhost 当作已登录：#guestBar、左下角、设置页三处完全一致显示游客态
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForSelector('#rows .job');

  await expect(page.locator('#guestBar')).toBeVisible();
  await expect(page.locator('.suser .nm')).toHaveText('Not signed in');
  await page.locator('.nv[data-go="set"]').click();
  await expect(page.locator('#setMail')).toHaveText('Guest mode');
  await expect(page.locator('#btnLogout')).toHaveText('Sign in');

  // 2) 模拟曾经退出过登录（logged_out = '1'）：返回 /app 不会再拉取私密接口，三处继续保持未登录
  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.logged_out.v1', '1');
  });
  let profileCalledAfterLogout = false;
  await page.route('**/api/account/profile', (route) => {
    profileCalledAfterLogout = true;
    return route.fulfill({ json: { data: { id: 'dev-1', email: 'local-dev@localhost' } } });
  });

  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await page.waitForSelector('#rows .job');

  expect(profileCalledAfterLogout, '退出登录后不应再请求 /api/account/profile').toBe(false);
  await expect(page.locator('#guestBar')).toBeVisible();
  await expect(page.locator('.suser .nm')).toHaveText('Not signed in');

  await settle(page);
  expectCleanConsole(diagnostics);
});

test('路由守卫：游客直达受保护视图自动回落并弹窗，登录后自动续跑目标视图', async ({ page }) => {
  let authed = false;

  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ json: { url: 'https://supabase.test', anonKey: 'anon-test', captchaEnabled: false } })
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: authed
        ? {
            authenticated: true,
            user: { id: 'u-guard', email: 'guard@university.edu', displayName: 'Guard', avatarUrl: null, preferredRegion: 'US' },
            hasResume: true,
            onboardingCompleted: true,
          }
        : { authenticated: false, user: null, hasResume: false, onboardingCompleted: false },
    })
  );
  await page.route('**/api/auth/otp', (route) => route.fulfill({ json: { success: true } }));
  await page.route('**/api/auth/otp/verify', (route) => {
    authed = true;
    return route.fulfill({
      json: {
        session: {
          access_token: 'guard-tok-1',
          refresh_token: 'guard-ref-1',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-guard', email: 'guard@university.edu', user_metadata: { username: 'guard' } },
        },
      },
    });
  });

  // 1) 游客直接访问受保护 hash #ats -> 自动回落到 #jobs 并弹出就地登录框
  await page.goto(`http://127.0.0.1:${webPort}/app#ats`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-ats')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#authMask')).toHaveClass(/\bon\b/);

  // 2) 关闭弹窗后，点侧边栏「简历管理」同样被守卫拦截并打开弹窗
  await page.locator('#authMask [data-amclose]').first().click();
  await expect(page.locator('#authMask')).not.toHaveClass(/\bon\b/);
  await page.locator('.nv[data-go="resume"]').click();
  await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);
  await expect(page.locator('#v-resume')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#authMask')).toHaveClass(/\bon\b/);

  // 3) 弹窗内完成 OTP 登录 -> 自动续跑进入「简历管理」
  await page.fill('#amEmail', 'guard@university.edu');
  await page.click('#amSendOtp');
  await page.fill('#amCode', '654321');
  await page.click('#amVerify');

  await expect(page.locator('#authMask')).not.toHaveClass(/\bon\b/);
  await expect(page.locator('#v-resume')).toHaveClass(/\bon\b/);
});

test('访客 20 条硬边界：底部显示登录解锁卡（1440/390 无溢出），点击解锁弹出登录框', async ({ page }) => {
  const twentyJobs = Array.from({ length: 20 }, (_, i) => ({
    id: 9001 + i,
    title: `Software Engineer ${i + 1}`,
    company: `GuestCo-${i + 1}`,
    region: 'San Francisco, CA, US',
    country_code: 'US',
    employment_kind: '校招',
    posted_at: new Date(Date.now() - i * 3600_000).toISOString(),
    card_v2: {
      company: { name: `GuestCo-${i + 1}`, industry: 'Software' },
      location: { label: 'San Francisco, US', workModel: 'onsite' },
      employment: '校招',
      sponsorship: { kind: 'unknown' },
      skills: [{ name: 'TypeScript' }],
    },
  }));

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { authenticated: false, user: null, hasResume: false, onboardingCompleted: false } })
  );
  await page.route('**/api/jobs?**', (route) =>
    route.fulfill({
      json: {
        jobs: twentyJobs,
        pagination: { offset: 0, limit: 20, returned: 20, total: 500, total_is_estimate: true, total_is_unknown: false, has_more: false },
      },
    })
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${webPort}/app#jobs`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await expect(page.locator('#rows .job')).toHaveCount(20);
  await expect(page.locator('#guestUnlockCard')).toBeVisible();
  await expect(page.locator('#lxrMore [data-more]')).toHaveCount(0);

  const overflowDesktop = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowDesktop).toBe(false);

  // 390 移动端同样无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#guestUnlockCard')).toBeVisible();
  const overflowMobile = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowMobile).toBe(false);

  await page.locator('[data-guest-unlock]').click();
  await expect(page.locator('#authMask')).toHaveClass(/\bon\b/);
  await expect(page.locator('#amSub')).toContainText(/browse all open roles|unlock/i);
});

test('刷新容错：/api/auth/me 瞬时 503 不会清空本地登录态或踢出登录', async ({ page }) => {
  let meCalls = 0;
  await page.addInitScript(() => {
    localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
      access_token: 'still-valid-token',
      refresh_token: 'still-valid-refresh',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-stable', email: 'stable@university.edu', user_metadata: { username: 'StableUser' } },
    }));
  });
  await page.route('**/api/auth/me', (route) => {
    meCalls += 1;
    if (meCalls === 1) {
      return route.fulfill({ status: 503, json: { error: 'AUTH_CHECK_UNAVAILABLE', retryable: true } });
    }
    return route.fulfill({
      json: {
        authenticated: true,
        user: { id: 'u-stable', email: 'stable@university.edu', displayName: 'StableUser', avatarUrl: null, preferredRegion: 'us' },
        hasResume: true,
        onboardingCompleted: true,
      },
    });
  });

  // 首次加载 /app#diag 时 /api/auth/me 遇瞬时 503：绝不能清空 session 或跳出登录框
  await page.goto(`http://127.0.0.1:${webPort}/app#diag`);
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);

  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('#authMask')).not.toHaveClass(/\bon\b/);
  const savedAfter503 = await page.evaluate(() => localStorage.getItem('liorvix.auth.session.v1'));
  expect(savedAfter503).toContain('still-valid-token');

  // 再次刷新页面：/api/auth/me 恢复 200，会话无缝衔接
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
  await settle(page);
  await expect(page.locator('#v-diag')).toHaveClass(/\bon\b/);
  await expect(page.locator('#authMask')).not.toHaveClass(/\bon\b/);
});
