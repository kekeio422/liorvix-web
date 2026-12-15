/**
 * Playwright 配置：mock / real 两套 project，浏览器走系统 Chrome（channel），
 * 失败时保留 trace 与截图。
 *
 * 默认值（可用环境变量覆盖）：
 *   BASE_URL         real project 的前端地址     默认 http://127.0.0.1:5300
 *   MOCK_BASE_URL    mock project 的前端地址     默认 http://127.0.0.1:5310
 *   MOCK_API_ORIGIN  mock 后端地址               默认 http://127.0.0.1:5410
 *
 * mock 链路（全部由下面的 webServer 启动，不改产品文件）：
 *   tests/mock/server.mjs  :5410
 *          ↑ /api/*
 *   node server.mjs        :5310  (PORT=5310 API_ORIGIN=http://127.0.0.1:5410)
 *
 * real 链路复用已经在跑的 5300（reuseExistingServer），它再反代到 5200。
 *
 * 该文件同时被 `playwright test` 和 docs/RUNBOOK 里的手工命令使用。
 */

const DEFAULT_BASE_URL = 'http://127.0.0.1:5300';
const DEFAULT_MOCK_BASE_URL = 'http://127.0.0.1:5310';
const DEFAULT_MOCK_API_ORIGIN = 'http://127.0.0.1:5410';

const BASE_URL = process.env.BASE_URL || DEFAULT_BASE_URL;
const MOCK_BASE_URL = process.env.MOCK_BASE_URL || DEFAULT_MOCK_BASE_URL;
const MOCK_API_ORIGIN = process.env.MOCK_API_ORIGIN || DEFAULT_MOCK_API_ORIGIN;
const REAL_API_ORIGIN = process.env.API_ORIGIN || 'http://127.0.0.1:5200';
/* ats-real：由根仓 scripts/test-env/run-ats-browser-e2e.mjs 编排（起测试栈后端 + 一次性用户，
   并把 ATS_E2E=1 传进来）。此时不让 Playwright 再拉起 mock / 5300 的 webServer。 */
const ATS_E2E = process.env.ATS_E2E === '1';
const ATS_E2E_BASE_URL = process.env.ATS_E2E_BASE_URL || 'http://127.0.0.1:5301';

function portOf(value, fallback) {
  try {
    const parsed = new URL(value);
    return parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  } catch (error) {
    return fallback;
  }
}

function isLocalOrigin(value) {
  try {
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(value).hostname);
  } catch (error) {
    return false;
  }
}

const mockServers = [
  {
    command: 'node tests/mock/server.mjs',
    url: `${MOCK_API_ORIGIN}/__mock/health`,
    reuseExistingServer: false,
    timeout: 20000,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: portOf(MOCK_API_ORIGIN, '5410'),
    },
  },
  {
    command: 'node server.mjs',
    url: `${MOCK_BASE_URL}/`,
    reuseExistingServer: false,
    timeout: 20000,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: portOf(MOCK_BASE_URL, '5310'),
      API_ORIGIN: MOCK_API_ORIGIN,
    },
  },
];

// real project 只服务同源地址；远端地址（例如 staging）不本地拉起。
const realServers = isLocalOrigin(BASE_URL)
  ? [
      {
        command: 'node server.mjs',
        url: `${BASE_URL}/`,
        reuseExistingServer: true,
        timeout: 30000,
        env: {
          ...process.env,
          HOST: '127.0.0.1',
          PORT: portOf(BASE_URL, '5300'),
          API_ORIGIN: REAL_API_ORIGIN,
        },
      },
    ]
  : [];

/** @type {import('@playwright/test').PlaywrightTestConfig} */
const config = {
  testDir: './tests/e2e',
  outputDir: './tests/.artifacts',
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: {
    headless: true,
    // 系统 Chrome：不下载 Playwright 自带浏览器。
    channel: 'chrome',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10000,
    navigationTimeout: 20000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    baseURL: BASE_URL,
    extraHTTPHeaders: {
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
    },
  },
  projects: [
    {
      name: 'mock',
      use: { baseURL: MOCK_BASE_URL },
    },
    {
      name: 'real',
      // 真实链路依赖外部 5200，偶发抖动时给一次重试，避免把上游抖动当成前端回归。
      retries: 1,
      use: { baseURL: BASE_URL },
    },
    {
      name: 'ats-real',
      testDir: './tests/real-session',
      use: { baseURL: ATS_E2E_BASE_URL },
    },
  ],
  webServer: ATS_E2E ? [] : [...mockServers, ...realServers],
  metadata: {
    mockApiOrigin: MOCK_API_ORIGIN,
    mockBaseURL: MOCK_BASE_URL,
    realBaseURL: BASE_URL,
    screenshotDir: 'tests/screenshots/baseline',
  },
};

export default config;
