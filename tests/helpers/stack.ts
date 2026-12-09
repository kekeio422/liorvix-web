import { spawn, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

import type { Page } from '@playwright/test';

/**
 * 测试助手：在没有 Playwright webServer 的场景下（单测、脚本、调试），
 * 自己起停 mock 后端。
 *
 * 正常跑 `pnpm run test:e2e:mock` 时由 playwright.config.ts 的 webServer
 * 统一管理生命周期；这里保留同一套逻辑，供需要独立进程的用例使用。
 */
export function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export async function waitForHttp(url: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const reason = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`等待 ${url} 超时：${reason}`);
}

export function startMockApi(port: number, extraEnv: Record<string, string> = {}): ChildProcess {
  const script = path.join(process.cwd(), 'tests', 'mock', 'server.mjs');
  return spawn(process.execPath, [script], {
    cwd: process.cwd(),
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/**
 * 起一个「静态服务器 + 反代」进程（node server.mjs），和线上同一条路径。
 * 给需要独立数据集（MOCK_DATASET=bulk）的用例用，不依赖 playwright.config 的 webServer。
 */
export function startWorkspace(port: number, apiOrigin: string, extraEnv: Record<string, string> = {}): ChildProcess {
  const script = path.join(process.cwd(), 'server.mjs');
  return spawn(process.execPath, [script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      API_ORIGIN: apiOrigin,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export async function stopProcess(child: ChildProcess, timeoutMs = 5000): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([
    new Promise<void>((resolve) => child.once('exit', () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
  }
}

/**
 * 不改产品文件，把 /config.js 的响应替换成指定 WORKSPACE_CONFIG。
 * 必须在页面脚本执行前完成（page.goto 之前调用）。
 */
export async function injectWorkspaceConfig(
  page: Page,
  config: { apiBase?: string; loginBase?: string }
): Promise<void> {
  await page.route('**/config.js', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript; charset=utf-8',
      body: `window.WORKSPACE_CONFIG = ${JSON.stringify(config)};\n`,
    })
  );
}
