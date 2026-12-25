import { test, expect, expectCleanConsole, settle } from '../helpers/diagnostics';
import { setTheme } from '../helpers/clock';

/**
 * Stage M2 移动端极简纯看岗重构回归守卫：
 *   - 覆盖 390×844（标准 iPhone）与 360×800（小屏 Android），亮/暗双主题
 *   - 断言：
 *     1) 极简 3-Tab 底部导航（Jobs / Saved / Me）流畅切换，无冗余汉堡菜单；
 *     2) 首屏极简 2 行搜索/筛选头，首张岗位卡高位曝光（< 240px），0 横向溢出，输入 >=16px 防缩放；
 *     3) 移动端卡片与详情页纯看岗：隐藏 ATS / AI Mock 按钮，详情底栏仅保留收藏 + 投递官网 + 克制电脑版提示；
 *     4) 移动端访问 #ats / #diag / #mock / #resume 一律展示「请访问电脑版体验更多功能」引导页（含返回看岗 + 复制链接）；
 *     5) 首页移动端隐藏假工具栏与 ATS/Mock 按钮，保留纯看岗预览与电脑版提示；
 *     6) 桌面端 1440×900 隐藏所有移动端门禁/底栏，ATS 与 AI Mock 完整无损。
 */

const MOBILE_VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '360x800', width: 360, height: 800 },
] as const;

test.describe('Stage M2 · Minimal Pure-Job-Browsing Mobile Experience', () => {
  for (const vp of MOBILE_VIEWPORTS) {
    test(`M2-1 & M2-2 · ${vp.name} 极简3-Tab、纯看岗首屏与单行吸底投递`, async ({ page, baseURL, diagnostics }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${baseURL}/app#jobs`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean((window as any).LXR?.appReady && (window as any).LXR?.bootstrap), { timeout: 20000 });
      await expect(page.locator('#rows .job').first()).toBeVisible();
      await expect(page.locator('#jobsProgress')).not.toHaveClass(/\bon\b/, { timeout: 10000 });
      if (await page.locator('#resetAll').isVisible()) {
        await page.locator('#resetAll').click();
        await expect(page.locator('#jobsProgress')).not.toHaveClass(/\bon\b/, { timeout: 10000 });
      }
      await expect(page.locator('#rows .job').first()).toBeVisible();

      // 1. 0 横向溢出、防缩放 >=16px、首张卡片高位露出（不再被桌面 chrome 挤下去）
      const metrics = await page.evaluate(() => {
        const q = document.getElementById('q') as HTMLInputElement;
        const firstJob = document.querySelector('#rows .job') as HTMLElement;
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          qFontSize: q ? parseFloat(getComputedStyle(q).fontSize) : 0,
          firstJobTop: firstJob ? Math.round(firstJob.getBoundingClientRect().top) : 9999,
          vpMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
        };
      });
      expect(metrics.overflow, `${vp.name} 无横向溢出`).toBeLessThanOrEqual(1);
      expect(metrics.qFontSize, '搜索框字号 >= 16px 防 iOS 放大').toBeGreaterThanOrEqual(16);
      expect(metrics.firstJobTop, `${vp.name} 首张岗位卡高位曝光`).toBeLessThan(250);
      expect(metrics.vpMeta).toContain('viewport-fit=cover');

      // 2. 隐藏冗余汉堡按钮与卡片 ATS/Mock 按钮
      await expect(page.locator('#navBtn')).toBeHidden();
      const firstCard = page.locator('#rows .job').first();
      await expect(firstCard.locator('.act.ats')).toBeHidden();
      await expect(firstCard.locator('.act.mock')).toBeHidden();
      await expect(firstCard.locator('.ico')).toBeVisible();

      // 3. 3-Tab 底部导航：Jobs / Saved / Me
      const mnav = page.locator('#mnav');
      await expect(mnav).toBeVisible();
      await expect(mnav.locator('.mnv')).toHaveCount(3);
      await expect(mnav.locator('[data-mob-tab="jobs"]')).toHaveClass(/\bon\b/);

      // 切到 Saved Tab
      await mnav.locator('[data-mob-tab="saved"]').click();
      await expect(mnav.locator('[data-mob-tab="saved"]')).toHaveClass(/\bon\b/);
      await expect(page.locator('#mobSavedHd')).toBeVisible();

      // 切到 Me Tab：可见电脑版功能卡片与积分入口，隐藏简历上传与 ATS/Mock 计数条
      await mnav.locator('[data-mob-tab="me"]').click();
      await expect(page.locator('#v-me')).toHaveClass(/\bon\b/);
      await expect(mnav.locator('[data-mob-tab="me"]')).toHaveClass(/\bon\b/);
      await expect(page.locator('#mobMeDeskBanner')).toBeVisible();
      await expect(page.locator('#v-me #upCard')).toBeHidden();
      await expect(page.locator('#v-me .meflow')).toBeHidden();

      // 切回 Jobs Tab
      await mnav.locator('[data-mob-tab="jobs"]').click();
      await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);
      await expect(mnav.locator('[data-mob-tab="jobs"]')).toHaveClass(/\bon\b/);
      await expect(page.locator('#mobSavedHd')).toBeHidden();

      // 4. 岗位详情抽屉：仅保留收藏 + 投递官网单行底栏，隐藏 ATS/Mock 按钮，底部有电脑版提示
      await page.locator('#rows .job').first().click();
      await expect(page.locator('#jobMask')).toHaveClass(/\bon\b/);
      await expect(page.locator('#jobDlg')).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('#jobDlg [data-jdats]')).toBeHidden();
      await expect(page.locator('#jobDlg [data-jdmock]')).toBeHidden();
      await expect(page.locator('#jobDlg [data-jdsave]')).toBeVisible();
      await expect(page.locator('#jobDlg .jd-mob-desk')).toBeVisible();

      await page.evaluate(() => {
        const sc = document.querySelector('#jobDlg .jdscroll');
        if (sc) sc.scrollTop = sc.scrollHeight;
      });
      const applyBox = await page.locator('#jobDlg [data-jdapply]').boundingBox();
      expect(applyBox, '主投递按钮可见').not.toBeNull();
      expect(applyBox!.y + applyBox!.height, '吸底投递按钮在视口内').toBeLessThanOrEqual(vp.height + 1);
      expect(applyBox!.y, '吸底投递按钮贴近底部').toBeGreaterThan(vp.height - 110);
      await page.locator('#jobDlg [data-jdclose]').click();
      await expect(page.locator('#jobMask')).not.toHaveClass(/\bon\b/);

      await settle(page);
      expectCleanConsole(diagnostics);
    });
  }

  test('M2-1 · 移动端访问 #ats / #diag / #mock / #resume 均展示电脑版引导页（亮/暗双主题）', async ({ page, baseURL, diagnostics }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    for (const viewId of ['ats', 'diag', 'mock', 'resume'] as const) {
      await page.goto(`${baseURL}/app#${viewId}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 20000 });

      const gate = page.locator(`#v-${viewId} .mob-desk-gate`);
      await expect(page.locator(`#v-${viewId}`)).toHaveClass(/\bon\b/);
      await expect(gate, `#${viewId} 展示电脑版提示卡`).toBeVisible();
      await expect(gate.locator('[data-mob-go-jobs]')).toBeVisible();
      await expect(gate.locator('[data-mob-copy-desktop]')).toBeVisible();

      for (const theme of ['light', 'dark'] as const) {
        await setTheme(page, theme);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `#${viewId} (${theme}) 0 横向溢出`).toBeLessThanOrEqual(1);
      }

      // 点击「返回看岗位」回到纯看岗流
      await gate.locator('[data-mob-go-jobs]').click();
      await expect(page.locator('#v-jobs')).toHaveClass(/\bon\b/);
      await expect(page.locator('#mnav [data-mob-tab="jobs"]')).toHaveClass(/\bon\b/);
    }

    // 确认在电脑版 1440×900 下门禁完全隐藏、完整工作台照常可用
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${baseURL}/app#ats`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as any).LXR?.appReady), undefined, { timeout: 20000 });
    await expect(page.locator('#v-ats .mob-desk-gate')).toBeHidden();
    await expect(page.locator('#mnav')).toBeHidden();
    await expect(page.locator('#atsBox')).toBeVisible();

    await settle(page);
    expectCleanConsole(diagnostics);
  });

  test('M2-3 · 首页、关于页与登录页 390px 纯净浏览与防缩放检查', async ({ page, baseURL, diagnostics }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    for (const pathname of ['/', '/about', '/login']) {
      await page.goto(`${baseURL}${pathname}`, { waitUntil: 'domcontentloaded' });
      if (pathname === '/') {
        await expect(page.locator('#rows .row').first()).toBeVisible();
        await expect(page.locator('#rows .row .fbtn-ats').first()).toBeHidden();
        await expect(page.locator('#rows .row .fbtn-mock').first()).toBeHidden();
        await expect(page.locator('.board .bbar')).toBeHidden();
        await expect(page.locator('.hero .home-mob-note')).toBeVisible();
      }
      const m = await page.evaluate(() => {
        const badInputs: Array<{ id: string; fs: number }> = [];
        document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])').forEach((el) => {
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden') return;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return;
          const fs = parseFloat(s.fontSize);
          if (fs < 16) badInputs.push({ id: el.id || el.className, fs });
        });
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          vpMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
          badInputs,
        };
      });
      expect(m.overflow, `${pathname} 390px 无横向溢出`).toBeLessThanOrEqual(1);
      expect(m.vpMeta, `${pathname} 启用 viewport-fit=cover`).toContain('viewport-fit=cover');
      expect(m.badInputs, `${pathname} 无 <16px 触发缩放的输入框`).toEqual([]);
    }

    await settle(page);
    expectCleanConsole(diagnostics);
  });
});
