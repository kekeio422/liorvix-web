import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';

/**
 * Global i18n E2E suite (I1-1):
 *   1. Default language is English (`en`) even when browser locale / Accept-Language is `zh-CN`.
 *   2. Language switcher order is strictly: English (en) -> 繁體中文 (zh-TW) -> 简体中文 (zh-CN).
 *   3. Live switching across /, /about, /login, and /app updates DOM, <html lang>,
 *      <altcha-widget language>, and X-Liorvix-Locale headers without reload.
 *   4. Selected language persists across routes, reloads, localStorage (lrx_lang & locale),
 *      and cookies (lrx_lang); ?lang= query param overrides cleanly.
 *   5. Zero unintended CJK leaks in visible EN UI, zero horizontal overflow (1440 / 390, light / dark),
 *      and zero console/page errors across all 3 locales.
 */

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;

async function visibleTextWithoutLangSwitch(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('script, style, template, [hidden], .lrx-lang, [data-lang-switch]').forEach((el) => el.remove());
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  });
}

async function visibleUiChromeInApp(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(() => {
    const parts: string[] = [];
    for (const sel of ['#snav', '.side-top', '.suser', '#v-jobs .bar', '#v-jobs .head', '#v-jobs .tabs', '#fchips', '#mePrefsCard']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.lrx-lang, [data-lang-switch], .av, .nm').forEach((n) => n.remove());
      parts.push(clone.textContent || '');
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  });
}

test.describe('Global i18n (English default -> 繁體中文 -> 简体中文)', () => {
  test('Fresh visitor defaults to English on /, /about, /login, /app even under zh-CN browser locale', async ({ page, baseURL, diagnostics }) => {
    // 1) Home (/)
    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await page.evaluate(() => (window as any).LXR_I18N?.getLocale())).toBe('en');
    const homeText = await visibleTextWithoutLangSwitch(page);
    expect(homeText, 'Home EN UI must contain zero CJK characters').not.toMatch(CJK_RE);

    // 2) About (/about)
    await page.goto(`${baseURL}/about`);
    await expect(page.locator('#about .about-head h1')).toContainText('all on one page');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const aboutText = await visibleTextWithoutLangSwitch(page);
    expect(aboutText, 'About EN UI must contain zero CJK characters').not.toMatch(CJK_RE);

    // 3) Login (/login)
    await page.route('**/api/auth/config', (route) =>
      route.fulfill({ json: { url: 'https://supabase.test', anonKey: 'anon-test', captchaEnabled: true, devAuth: true } })
    );
    await page.route('**/api/auth/captcha', (route) =>
      route.fulfill({ json: { algorithm: 'SHA-256', challenge: '0'.repeat(64), maxnumber: 1000, salt: 'test', signature: '0'.repeat(64) } })
    );
    await page.goto(`${baseURL}/login`);
    await expect(page.locator('#authTitle')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('altcha-widget')).toHaveAttribute('language', 'en');
    const loginText = await visibleTextWithoutLangSwitch(page);
    expect(loginText, 'Login EN UI must contain zero CJK characters').not.toMatch(CJK_RE);

    // 4) Workspace (/app#jobs)
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#rows .job').first()).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Liorvix · Workspace');
    const appChrome = await visibleUiChromeInApp(page);
    expect(appChrome, 'Workspace EN chrome must contain zero CJK characters').not.toMatch(CJK_RE);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('Switcher order is strictly English -> 繁體中文 -> 简体中文 across site, login, sidebar & settings', async ({ page, baseURL, diagnostics }) => {
    const expectedCodes = ['en', 'zh-TW', 'zh-CN'];
    const expectedLabels = ['English', '繁體中文', '简体中文'];

    for (const routePath of ['/', '/about', '/login']) {
      await page.goto(`${baseURL}${routePath}`);
      const firstSwitcher = page.locator('[data-lang-switch]').first();
      await expect(firstSwitcher).toBeVisible();
      const codes = await firstSwitcher.locator('[data-lang-choice]').evaluateAll((els) =>
        els.map((el) => el.getAttribute('data-lang-choice'))
      );
      const labels = await firstSwitcher.locator('[data-lang-choice]').evaluateAll((els) =>
        els.map((el) => (el.textContent || '').trim())
      );
      expect(codes, `${routePath} switcher code order`).toEqual(expectedCodes);
      expect(labels, `${routePath} switcher label order`).toEqual(expectedLabels);
    }

    await page.goto(`${baseURL}/app#set`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#v-me')).toHaveClass(/\bon\b/);

    const sideSwitcher = page.locator('.side-prefs [data-lang-switch="side"]');
    await expect(sideSwitcher).toBeVisible();
    expect(
      await sideSwitcher.locator('[data-lang-choice]').evaluateAll((els) => els.map((el) => el.getAttribute('data-lang-choice'))),
      'Sidebar switcher code order'
    ).toEqual(expectedCodes);
    expect(
      await sideSwitcher.locator('[data-lang-choice]').evaluateAll((els) => els.map((el) => (el.textContent || '').trim())),
      'Sidebar switcher label order'
    ).toEqual(expectedLabels);

    const setSwitcher = page.locator('#mePrefsCard [data-lang-switch="segmented"]');
    await expect(setSwitcher).toBeVisible();
    expect(
      await setSwitcher.locator('[data-lang-choice]').evaluateAll((els) => els.map((el) => el.getAttribute('data-lang-choice'))),
      'Account preferences segmented switcher code order'
    ).toEqual(expectedCodes);
    expect(
      await setSwitcher.locator('[data-lang-choice]').evaluateAll((els) => (els.map((el) => (el.textContent || '').trim()))),
      'Account preferences segmented switcher label order'
    ).toEqual(expectedLabels);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('Live switching en -> zh-TW -> zh-CN -> en updates UI, ALTCHA, and X-Liorvix-Locale header without reload', async ({ page, baseURL, diagnostics }) => {
    // 1) Home live switch via globe icon menu
    await page.goto(`${baseURL}/`);
    await expect(page.locator('#rows .row').first()).toBeVisible();

    const navBtn = page.locator('nav [data-lang-switch] .lrx-lang-btn').first();
    await navBtn.click();
    await page.locator('nav [data-lang-switch] [data-lang-choice="zh-TW"]').first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await expect(page.locator('#gTitle')).toContainText('每日新增');
    await expect(page.locator('nav .nav-about')).toContainText('關於我們');

    await navBtn.click();
    await page.locator('nav [data-lang-switch] [data-lang-choice="zh-CN"]').first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('nav .nav-about')).toContainText('关于我们');

    // 2) Cross-page persistence: /about and /login inherit zh-CN from storage/cookie
    await page.goto(`${baseURL}/about`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#about .about-head h1')).toContainText('都在这一页');

    await page.goto(`${baseURL}/login`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('altcha-widget')).toHaveAttribute('language', 'zh-cn');

    // Live switch on /login -> zh-TW -> en
    await page.locator('[data-lang-switch] .lrx-lang-btn').first().click();
    await page.locator('[data-lang-switch] [data-lang-choice="zh-TW"]').first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await expect(page.locator('altcha-widget')).toHaveAttribute('language', 'zh-tw');

    // 3) Workspace inherits zh-TW, propagates X-Liorvix-Locale, and live-switches via Sidebar & Settings
    const seenRecLocales: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/jobs/recommendations')) {
        seenRecLocales.push(String(req.headers()['x-liorvix-locale'] || ''));
      }
    });

    await page.addInitScript(() => {
      localStorage.setItem(
        'liorvix.auth.session.v1',
        JSON.stringify({
          access_token: 'i18n-tok-1',
          refresh_token: 'i18n-ref-1',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: 'u-i18n', email: 'i18n@example.com' },
        })
      );
    });

    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await expect(page.locator('#tabAll')).toHaveText('全部職位');

    // Open For You recommendations under zh-TW -> verify X-Liorvix-Locale: zh-TW & Traditional response
    await page.locator('#btnForYou').click();
    await expect(page.locator('#recPanel .rec-card').first()).toBeVisible();
    await expect(page.locator('#recPanel')).toContainText('依履歷全市場估算');
    expect(seenRecLocales).toContain('zh-TW');

    // Live switch via sidebar utility dock -> en -> recommendations refetch with X-Liorvix-Locale: en
    await page.locator('.side-prefs [data-lang-switch="side"] .lrx-lang-btn').click();
    await page.locator('.side-prefs [data-lang-switch="side"] [data-lang-choice="en"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#tabAll')).toHaveText('All Jobs');
    await expect(page.locator('#recPanel')).toContainText('Estimated Top 30 across all markets');
    await expect.poll(() => seenRecLocales.includes('en')).toBe(true);

    // Storage + cookie sync check
    const persisted = await page.evaluate(() => ({
      lrx: localStorage.getItem('lrx_lang'),
      legacy: localStorage.getItem('locale'),
      cookie: document.cookie,
    }));
    expect(persisted.lrx).toBe('en');
    expect(persisted.legacy).toBe('en');
    expect(persisted.cookie).toContain('lrx_lang=en');

    // Query parameter override (?lang=zh-TW) works cleanly and #set redirects to #me
    await page.goto(`${baseURL}/app?lang=zh-TW#set`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#v-me')).toHaveClass(/\bon\b/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');

    // Switch back to en in Account preferences segmented control
    await page.locator('#mePrefsCard [data-lang-switch="segmented"] [data-lang-choice="en"]').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#mePrefsCard [data-lang-switch="segmented"] [data-lang-choice="en"]')).toHaveClass(/\bon\b/);

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('1440px desktop and 390px mobile have zero horizontal overflow across en / zh-TW / zh-CN and light / dark', async ({ page, baseURL, diagnostics }) => {
    for (const loc of ['en', 'zh-TW', 'zh-CN'] as const) {
      await page.goto(`${baseURL}/?lang=${loc}`);
      await expect(page.locator('#rows .row').first()).toBeVisible();

      for (const vp of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(vp);
        const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(homeOverflow, `Home overflow (${loc}, ${vp.width}px)`).toBeLessThanOrEqual(1);
      }

      await page.goto(`${baseURL}/app?lang=${loc}#jobs`);
      await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
      await expect(page.locator('#rows .job').first()).toBeVisible();

      for (const vp of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(vp);
        for (const theme of ['light', 'dark'] as const) {
          await page.evaluate((th) => { document.documentElement.setAttribute('data-theme', th); }, theme);
          const appOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(appOverflow, `App overflow (${loc}, ${vp.width}px, ${theme})`).toBeLessThanOrEqual(1);
        }
      }
    }

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('Credits & History (#pts) displays badges without clipping and localizes historical ledger reasons across en / zh-TW / zh-CN', async ({ page, baseURL, diagnostics }) => {
    await page.route('**/api/credits', (route) =>
      route.fulfill({
        json: {
          data: {
            balance: 851,
            frozenBalance: 50,
            lifetimeGranted: 1500,
            lifetimeSpent: 639.15,
            lifetimeRefunded: 0,
            totalSpendCount: 136,
            totalSpentCredits: 639.15,
            prices: [
              { metric: 'interview_minute', display_name: 'AI 模拟面试', unit_name: '分钟', creditCost: 10 },
              { metric: 'resume_optimize', display_name: 'ATS 简历优化', unit_name: '次', creditCost: 15 },
              { metric: 'resume_parse', display_name: '简历解析与画像', unit_name: '份', creditCost: 20 },
            ],
            ledger: [
              { id: 10, ledger_version: 2, entry_type: 'admin_adjust', category: 'system_rounding', category_label: 'Rounding adjustment', delta: 0.15, balance_after: 901, metric: null, reason: '积分账户取整补齐', created_at: '2026-12-22T05:36:00Z' },
              { id: 9, ledger_version: 1, entry_type: 'reserve', category: 'consume', category_label: 'ATS Resume Optimization', delta: -15, balance_after: 900.85, metric: 'resume_optimize', reason: '预扣积分', created_at: '2026-12-22T02:37:00Z' },
              { id: 8, ledger_version: 1, entry_type: 'consume', category: 'consume', category_label: 'Speech Synthesis', delta: -0.22, balance_after: 915.24, metric: 'tts_minutes', reason: '语音合成 3.3 秒，按实际时长结算', created_at: '2026-12-21T04:44:00Z' },
              { id: 7, ledger_version: 1, entry_type: 'consume', category: 'consume', category_label: 'Speech Recognition', delta: -0.39, balance_after: 915.85, metric: 'asr_minutes', reason: '语音识别 20.9 秒，按实际时长结算', created_at: '2026-12-21T04:44:00Z' },
              { id: 6, ledger_version: 2, entry_type: 'consume', category: 'consume', category_label: 'AI Mock Interview', delta: -40, balance_after: 916.24, metric: 'interview_minute', reason: 'AI 模拟面试 · Northwind Labs（4 分钟）', created_at: '2026-12-20T04:44:00Z' },
            ],
          },
          error: null,
        },
      })
    );

    await page.goto(`${baseURL}/app#pts`);
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady));
    await expect(page.locator('#ptsLog .pitem')).toHaveCount(5);

    // 1) English default: zero CJK in entire #v-pts and zero badge text clipping
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const enPtsText = await page.locator('#v-pts').innerText();
    expect(enPtsText, '#v-pts EN must contain zero CJK characters').not.toMatch(CJK_RE);
    expect(enPtsText).toContain('ATS Resume Optimization');
    expect(enPtsText).toContain('Credit balance rounding adjustment');
    expect(enPtsText).toContain('Speech synthesis · 3.3s (settled by actual duration)');
    expect(enPtsText).toContain('Speech recognition · 20.9s (settled by actual duration)');

    for (const loc of ['en', 'zh-TW', 'zh-CN'] as const) {
      if (loc !== 'en') {
        await page.locator('.side-prefs [data-lang-switch="side"] .lrx-lang-btn').click();
        await page.locator(`.side-prefs [data-lang-switch="side"] [data-lang-choice="${loc}"]`).click();
      }
      const clipReport = await page.evaluate(() => {
        const bad: string[] = [];
        document.querySelectorAll('#ptsLog .pk').forEach((el) => {
          const tEl = el.querySelector('.pk-t') as HTMLElement | null;
          if (el.scrollWidth > el.clientWidth + 1) bad.push(`pk:${el.textContent}:${el.scrollWidth}>${el.clientWidth}`);
          if (tEl && tEl.scrollWidth > tEl.clientWidth + 1) bad.push(`pkt:${tEl.textContent}:${tEl.scrollWidth}>${tEl.clientWidth}`);
        });
        return bad;
      });
      expect(clipReport, `No badge clipping in #pts (${loc})`).toEqual([]);
    }

    // Verify Traditional Chinese and Simplified Chinese translations rendered live
    await page.locator('.side-prefs [data-lang-switch="side"] .lrx-lang-btn').click();
    await page.locator('.side-prefs [data-lang-switch="side"] [data-lang-choice="zh-TW"]').click();
    const twText = await page.locator('#ptsLog').innerText();
    expect(twText).toContain('ATS 履歷優化');
    expect(twText).toContain('積分帳戶取整補足');
    expect(twText).toContain('語音合成 3.3 秒，依實際時長結算');
    expect(twText).toContain('語音辨識 20.9 秒，依實際時長結算');

    await page.locator('.side-prefs [data-lang-switch="side"] .lrx-lang-btn').click();
    await page.locator('.side-prefs [data-lang-switch="side"] [data-lang-choice="zh-CN"]').click();
    const cnText = await page.locator('#ptsLog').innerText();
    expect(cnText).toContain('ATS 简历优化');
    expect(cnText).toContain('积分账户取整补齐');
    expect(cnText).toContain('语音合成 3.3 秒，按实际时长结算');
    expect(cnText).toContain('语音识别 20.9 秒，按实际时长结算');

    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
