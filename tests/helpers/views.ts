import type { Page } from '@playwright/test';

export type ViewId =
  | 'jobs'
  | 'ats'
  | 'mock'
  | 'pts'
  | 'me'
  | 'resume';

/**
 * 工作台 6 个核心视图（外加独立诊断台 diag），与 index.html 的 #v-* / #snav data-go 一一对应。
 * 原独立设置页（#v-set）已合并至个人中心（#v-me）。
 */
export const VIEWS: ReadonlyArray<{ id: ViewId; label: string }> = [
  { id: 'jobs', label: '岗位搜索' },
  { id: 'ats', label: 'ATS 优化' },
  { id: 'mock', label: 'AI Mock' },
  { id: 'pts', label: '积分流水' },
  { id: 'me', label: '个人中心' },
  { id: 'resume', label: '简历管理' },
];

export async function waitForWorkspaceReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => Boolean((window as unknown as { LXR?: { appReady?: boolean } }).LXR?.appReady),
    undefined,
    { timeout: 20000 }
  );
  await page.waitForFunction(
    () => Boolean((window as unknown as { LXR?: { bootstrap?: unknown } }).LXR?.bootstrap),
    undefined,
    { timeout: 20000 }
  );
}

export async function gotoView(page: Page, baseURL: string, view: ViewId): Promise<void> {
  // 站点根 / 是 home.html；工作台在 /app（index.html）。
  await page.goto(`${baseURL}/app#${view}`, { waitUntil: 'domcontentloaded' });
  await waitForWorkspaceReady(page);
  await page.locator(`#v-${view}.on`).waitFor({ state: 'visible' });
}
