import { test, expect, expectCleanConsole } from '../helpers/diagnostics';

test.describe('U8-11 authoritative bilingual work model & employment type labels', () => {
  test('separates Work Model and Employment Type cleanly across zh-CN, zh-TW, and EN with zero slang or dirty leaks', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    let scenario: 'stryker_intern' | 'onsite_fulltime' | 'hybrid_newgrad' | 'dirty_html' = 'stryker_intern';

    await page.route('**/api/jobs/1002*', async (route) => {
      const upstream = await route.fetch();
      const json = await upstream.json();
      const job = json.job || json;

      if (scenario === 'stryker_intern') {
        job.title = 'Stryker Singapore Internship Program 2027';
        job.company = 'Stryker';
        job.region = 'Singapore';
        job.workplace_type = null;
        job.employment_type = 'Full-time';
        job.employment_kind = '实习';
      } else if (scenario === 'onsite_fulltime') {
        job.workplace_type = 'on site';
        job.employment_type = 'FULL_TIME';
        job.employment_kind = '社招';
      } else if (scenario === 'hybrid_newgrad') {
        job.workplace_type = 'Hybrid';
        job.employment_type = 'Full time';
        job.employment_kind = '校招';
      } else if (scenario === 'dirty_html') {
        job.workplace_type = '</span></strong><span data-contrast="auto"> On the';
        job.employment_type = '40.0';
        job.employment_kind = 'unknown';
      }

      await route.fulfill({ response: upstream, json });
    });

    // Also verify list cards suppress direction='unknown'
    await page.route('**/api/jobs?*', async (route) => {
      const upstream = await route.fetch();
      const json = await upstream.json();
      if (Array.isArray(json.jobs)) {
        json.jobs = json.jobs.map((j: Record<string, unknown>) =>
          String(j.id) === '1002'
            ? {
                ...j,
                direction: 'unknown',
                workplace_type: null,
                employment_kind: '实习',
                card_v2: j.card_v2
                  ? {
                      ...(j.card_v2 as Record<string, unknown>),
                      location: {
                        ...(((j.card_v2 as Record<string, unknown>).location || {}) as Record<string, unknown>),
                        workModel: null,
                      },
                    }
                  : j.card_v2,
              }
            : j,
        );
      }
      await route.fulfill({ response: upstream, json });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem('lrx_lang', 'zh-CN');
    });

    const reopenDetail = async (first = false) => {
      if (first) {
        await page.goto(`${baseURL}/app#jobs`);
      } else {
        await page.reload();
      }
      await page.waitForSelector('#rows .job[data-open="1002"]');
      await page.locator('#rows .job[data-open="1002"]').click();
      await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    };

    // 1. Stryker Internship (workplace=null, kind=实习, employment_type=Full-time) in zh-CN
    await reopenDetail(true);
    // List card must NOT render raw "unknown" direction
    await expect(page.locator('#rows .job[data-open="1002"]')).not.toContainText('unknown');

    const headSub = page.locator('#jobDlg .jdsub');
    const facts = page.locator('#jobDlgBody .jdfacts-detail');
    await expect(headSub).toContainText('实习');
    await expect(headSub).not.toContainText('Full-time');
    await expect(facts).toContainText('雇佣类型');
    await expect(facts).toContainText('实习');
    await expect(facts).toContainText('全职实习 · Full-time');
    await expect(facts).not.toContainText('工作方式');
    await expect(facts).not.toContainText('办公模式');
    await expect(facts).not.toContainText('坐班');

    // Switch same Stryker role to zh-TW and EN
    await page.evaluate(() => {
      window.LXR_I18N?.setLocale('zh-TW');
    });
    await page.locator('#jobDlg [data-jdclose]').click();
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(facts).toContainText('僱傭類型');
    await expect(facts).toContainText('實習');
    await expect(facts).toContainText('全職實習 · Full-time');

    await page.evaluate(() => {
      window.LXR_I18N?.setLocale('en');
    });
    await page.locator('#jobDlg [data-jdclose]').click();
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    await expect(facts).toContainText('Employment Type');
    await expect(facts).toContainText('Internship');
    await expect(facts).toContainText('Full-time');

    // 2. On-site + Full-time (variant spellings) in zh-CN: never "坐班" or "FULL_TIME"
    scenario = 'onsite_fulltime';
    await page.evaluate(() => {
      window.LXR_I18N?.setLocale('zh-CN');
    });
    await reopenDetail();
    await expect(headSub).toContainText('现场办公');
    await expect(headSub).toContainText('全职');
    await expect(headSub).not.toContainText('坐班');
    await expect(headSub).not.toContainText('FULL_TIME');
    await expect(facts).toContainText('办公模式');
    await expect(facts).toContainText('现场办公');
    await expect(facts).toContainText('On-site');
    await expect(facts).toContainText('雇佣类型');
    await expect(facts).toContainText('全职');
    await expect(facts).toContainText('Full-time');
    await expect(facts).not.toContainText('坐班');
    await expect(facts).not.toContainText('线下办公');

    // 3. Hybrid + New Grad in zh-CN
    scenario = 'hybrid_newgrad';
    await reopenDetail();
    await expect(facts).toContainText('办公模式');
    await expect(facts).toContainText('混合办公');
    await expect(facts).toContainText('Hybrid');
    await expect(facts).toContainText('雇佣类型');
    await expect(facts).toContainText('应届校招');
    await expect(facts).toContainText('全职 · Full-time');

    // 4. Dirty HTML & numeric garbage must be silently suppressed (zero leaks)
    scenario = 'dirty_html';
    await page.route('**/api/jobs?*', async (route) => {
      const upstream = await route.fetch();
      const json = await upstream.json();
      if (Array.isArray(json.jobs)) {
        json.jobs = json.jobs.map((j: Record<string, unknown>) =>
          String(j.id) === '1002'
            ? {
                ...j,
                employment_kind: 'unknown',
                workplace_type: null,
                card_v2: j.card_v2
                  ? {
                      ...(j.card_v2 as Record<string, unknown>),
                      employment: null,
                      location: {
                        ...(((j.card_v2 as Record<string, unknown>).location || {}) as Record<string, unknown>),
                        workModel: null,
                      },
                    }
                  : j.card_v2,
              }
            : j,
        );
      }
      await route.fulfill({ response: upstream, json });
    });
    await reopenDetail();
    await expect(headSub).not.toContainText('span');
    await expect(headSub).not.toContainText('40.0');
    await expect(facts).not.toContainText('span');
    await expect(facts).not.toContainText('40.0');
    await expect(facts).not.toContainText('办公模式');
    await expect(facts).not.toContainText('雇佣类型');

    expectCleanConsole(diagnostics);
  });

  test('filter drawer and mobile 390px dark theme show unified 办公模式 with zero overflow', async ({
    page,
    baseURL,
    diagnostics,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('lrx_lang', 'zh-CN');
      localStorage.setItem('lrx_theme', 'dark');
    });
    await page.goto(`${baseURL}/app#jobs`);
    await page.waitForSelector('#rows .job[data-open="1002"]');

    // Filter drawer Work Model section uses unified 办公模式 / 现场办公 (never 坐班 or 工作形式)
    await page.locator('#fEdit').click();
    await expect(page.locator('#fBody')).toContainText('办公模式');
    await expect(page.locator('#fBody')).toContainText('现场办公 (On-site)');
    await expect(page.locator('#fBody')).toContainText('混合办公 (Hybrid)');
    await expect(page.locator('#fBody')).toContainText('远程办公 (Remote)');
    await expect(page.locator('#fBody')).not.toContainText('坐班');
    await expect(page.locator('#fBody')).not.toContainText('线下办公');
    await expect(page.locator('#fBody')).not.toContainText('工作形式');
    await page.locator('#fDone').click();

    // Detail drawer on 390px dark mode has zero horizontal overflow
    await page.locator('#rows .job[data-open="1002"]').click();
    await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
    const overflow = await page.evaluate(() => {
      const scroll = document.querySelector('#jobDlg .jdscroll');
      return scroll ? scroll.scrollWidth - scroll.clientWidth : 0;
    });
    expect(overflow, 'mobile detail scroll overflow').toBeLessThanOrEqual(1);

    expectCleanConsole(diagnostics);
  });
});
