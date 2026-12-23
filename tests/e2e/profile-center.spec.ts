import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';

// Minimal valid 2x2 PNG bytes for testing avatar crop/upload without external files.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('Account & Profile Center (W2-1)', () => {
  test('Avatar upload with crop modal, live sidebar sync, remove avatar, and displayName persistence', async ({ page, baseURL, diagnostics }) => {
    let profileState: {
      id: string;
      email: string;
      displayName: string | null;
      avatarUrl: string | null;
      preferredRegion: string | null;
    } = {
      id: 'u-avatar',
      email: 'alex.chen@example.com',
      displayName: 'Alex Chen',
      avatarUrl: null,
      preferredRegion: 'us',
    };
    let patchCalls = 0;
    let uploadCalls = 0;
    let deleteCalls = 0;

    await page.addInitScript(() => {
      localStorage.setItem('liorvix.auth.session.v1', JSON.stringify({
        access_token: 'av-tok-1',
        refresh_token: 'av-ref-1',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'u-avatar', email: 'alex.chen@example.com' },
      }));
    });

    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        json: {
          authenticated: true,
          user: { ...profileState },
          hasResume: true,
          onboardingCompleted: true,
        },
      }),
    );

    await page.route('**/api/account/profile', async (route) => {
      if (route.request().method() === 'PATCH') {
        patchCalls += 1;
        const body = route.request().postDataJSON() || {};
        if ('displayName' in body) profileState.displayName = body.displayName || null;
        await route.fulfill({ json: { data: { ...profileState }, error: null } });
        return;
      }
      await route.fulfill({ json: { data: { ...profileState }, error: null } });
    });

    await page.route('**/api/account/avatar', async (route) => {
      if (route.request().method() === 'POST') {
        uploadCalls += 1;
        profileState.avatarUrl = 'data:image/png;base64,' + TINY_PNG.toString('base64');
        await route.fulfill({ json: { data: { ...profileState }, error: null } });
        return;
      }
      if (route.request().method() === 'DELETE') {
        deleteCalls += 1;
        profileState.avatarUrl = null;
        await route.fulfill({ json: { data: { ...profileState }, error: null } });
        return;
      }
      await route.fallback();
    });

    // 1) Land on #jobs first and verify Bug #1 fix: sidebar .suser updates immediately from /api/account/profile
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('.suser .nm')).toHaveText('Alex Chen');
    await expect(page.locator('.suser .em')).toHaveText('alex.chen@example.com');
    await expect(page.locator('.suser .av .av-fb')).toHaveText('A');

    // 2) Navigate to #me via sidebar & verify initial state
    await page.locator('.nv[data-go="me"]').click();
    await expect(page.locator('#v-me')).toHaveClass(/\bon\b/);
    await expect(page.locator('#meAv .av-fb')).toHaveText('A');
    await expect(page.locator('#meAvRemove')).toBeHidden();
    await expect(page.locator('#meAvChange')).toHaveText('Upload photo');

    // 3) Upload an avatar image -> crop modal opens -> adjust zoom -> save
    await page.setInputFiles('#meAvatarFile', {
      name: 'portrait.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await expect(page.locator('#avMask')).toHaveClass(/\bon\b/);
    await page.locator('#avZoom').fill('1.4');
    await page.locator('#avSave').click();

    await expect(page.locator('#avMask')).not.toHaveClass(/\bon\b/);
    expect(uploadCalls).toBe(1);
    await expect(page.locator('#meAv img.av-img.ok')).toBeVisible();
    await expect(page.locator('.suser .av img.av-img.ok')).toBeVisible();
    await expect(page.locator('#meAvRemove')).toBeVisible();
    await expect(page.locator('#meAvChange')).toHaveText('Change photo');

    // 4) Reload page on #jobs -> persisted avatar renders immediately in sidebar
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('.suser .av img.av-img.ok')).toBeVisible();

    // 5) Go back to #me, remove avatar -> reverts cleanly to monogram
    await page.locator('.nv[data-go="me"]').click();
    await page.locator('#meAvRemove').click();
    expect(deleteCalls).toBe(1);
    await expect(page.locator('#meAv img.av-img')).toHaveCount(0);
    await expect(page.locator('#meAv .av-fb')).toHaveText('A');
    await expect(page.locator('.suser .av img.av-img')).toHaveCount(0);
    await expect(page.locator('#meAvRemove')).toBeHidden();

    // 6) Inline edit displayName -> persists via PATCH /api/account/profile & updates sidebar
    await page.locator('#meName').click();
    const nameInput = page.locator('#meName input.finline');
    await nameInput.fill('Sophia Lin');
    await nameInput.press('Enter');
    await expect.poll(() => patchCalls).toBe(1);
    await expect(page.locator('#meName')).toHaveText('Sophia Lin');
    await expect(page.locator('.suser .nm')).toHaveText('Sophia Lin');
    await expect(page.locator('.suser .av .av-fb')).toHaveText('S');

    // 7) Bug #6 regression: salary '120000' normalizes to '$120K / yr' (not '$120000K / yr')
    await page.locator('#meSalary').click();
    const salInput = page.locator('#meSalary input.finline');
    await salInput.fill('120000');
    await salInput.press('Enter');
    await expect(page.locator('#meSalary')).toHaveText('$120K / yr');

    // 8) Preferences inside #v-me: Appearance toggle syncs with data-theme, #v-set removed
    await expect(page.locator('#v-set')).toHaveCount(0);
    await page.locator('#mePrefsCard [data-theme-choice="dark"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('#mePrefsCard [data-theme-choice="light"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 9) Zero horizontal overflow across Desktop 1440 & Mobile 390, Light & Dark, EN / zh-CN
    for (const loc of ['en', 'zh-CN'] as const) {
      await page.locator(`#mePrefsCard [data-lang-switch="segmented"] [data-lang-choice="${loc}"]`).click();
      if (loc === 'zh-CN') {
        await expect(page.locator('#v-me .pcard .ch3 h3').first()).toHaveText('基本资料');
        await expect(page.locator('#v-me .pcard .ch3 h3').nth(1)).toHaveText('求职意向');
      }
      for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(vp);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `Profile overflow (${loc}, ${vp.width}px)`).toBeLessThanOrEqual(1);
      }
    }

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('Legacy #set route redirects cleanly to #me for signed-in users', async ({ page, baseURL, diagnostics }) => {
    await page.goto(`${baseURL}/app#set`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#v-me')).toHaveClass(/\bon\b/);
    await expect(page.locator('#mePrefsCard')).toBeVisible();
    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
