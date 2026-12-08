import type { Page } from '@playwright/test';

/**
 * 冻结时间：fixture 的 postedAt / valid_through 都是围绕这个时刻写的。
 * 只替换 Date，不动 setTimeout/定时器，避免打乱 app 自己的骨架/轮询逻辑。
 */
export const FIXED_NOW = Date.parse('2026-12-08T03:00:00Z');

export async function freezeClock(page: Page): Promise<void> {
  await page.addInitScript({
    content: `(() => {
      var RealDate = Date;
      var fixed = ${FIXED_NOW};
      function FakeDate() {
        if (!(this instanceof FakeDate)) return new RealDate(fixed).toString();
        if (arguments.length === 0) return new RealDate(fixed);
        return Reflect.construct(RealDate, arguments);
      }
      FakeDate.prototype = RealDate.prototype;
      FakeDate.now = function () { return fixed; };
      FakeDate.parse = RealDate.parse;
      FakeDate.UTC = RealDate.UTC;
      window.Date = FakeDate;
    })();`,
  });
}

export async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((value) => {
    try {
      localStorage.setItem('lrx_theme', value);
    } catch {
      /* file:// 等场景禁写 localStorage，忽略 */
    }
  }, theme);
}
