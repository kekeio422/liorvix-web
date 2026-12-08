import { test as base, expect } from '@playwright/test';
import type { ConsoleMessage, Page } from '@playwright/test';

export type FailedRequest = { url: string; failure: string };

export type Diagnostics = {
  /** type === 'error' 的 console 消息（页面自己打的错误） */
  consoleErrors: string[];
  /** 未捕获异常 / unhandled rejection */
  pageErrors: string[];
  /** 请求层失败（断网、被 abort、DNS 失败等） */
  failedRequests: FailedRequest[];
};

/**
 * 每个测试自动收集浏览器侧诊断。测试结束前用 expectCleanConsole() 断言。
 * 失败时这些信息会随 trace / 截图一起留在 tests/.artifacts。
 */
export const test = base.extend<{ diagnostics: Diagnostics }>({
  diagnostics: async ({ page }, use) => {
    const state: Diagnostics = {
      consoleErrors: [],
      pageErrors: [],
      failedRequests: [],
    };

    page.on('console', (message: ConsoleMessage) => {
      if (message.type() !== 'error') return;
      state.consoleErrors.push(`[${message.type()}] ${message.text()}`);
    });

    page.on('pageerror', (error: Error) => {
      state.pageErrors.push(error.message);
    });

    page.on('requestfailed', (request) => {
      state.failedRequests.push({
        url: request.url(),
        failure: request.failure()?.errorText || 'unknown',
      });
    });

    await use(state);
  },
});

function describeList(label: string, items: string[]): string {
  if (!items.length) return '';
  return `\n${label}:\n${items.map((item) => `  - ${item}`).join('\n')}`;
}

/**
 * mock 链路要求 console / pageerror / 请求失败全为 0；
 * real 链路（ignoreResourceErrors=true）只忽略资源加载失败。
 */
export function expectCleanConsole(diagnostics: Diagnostics): void {
  expect(
    diagnostics.pageErrors,
    `页面抛出未捕获异常：${describeList('pageerror', diagnostics.pageErrors)}`
  ).toEqual([]);
  expect(
    diagnostics.consoleErrors,
    `控制台出现 error：${describeList('console.error', diagnostics.consoleErrors)}`
  ).toEqual([]);
  expect(
    diagnostics.failedRequests,
    `存在失败请求：${describeList('requestfailed', diagnostics.failedRequests.map((item) => `${item.url} — ${item.failure}`))}`
  ).toEqual([]);
}

/** 导出给测试文件按需拆解，避免重复实现。 */
export { expect };

export async function settle(page: Page, timeout = 1000): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout }).catch(() => {
    /* SSE 或长连接会阻止 networkidle，兜底即可 */
  });
  await page.waitForTimeout(150);
}
