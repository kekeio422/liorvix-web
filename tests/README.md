# E2E 与视觉基线（Phase 0 · P0-02 / P0-03）

本目录只放测试代码与基线，**不改任何产品文件**（app.js / bridge.js / config.js /
index.html / style.css / server.mjs 均未改动）。

## 依赖

- `@playwright/test` 1.65.2 + `playwright-core` 1.65.2（`pnpm add -D`，本机安装；
  `pnpm-lock.yaml` 没有生成/没有提交）。
- 浏览器：系统 Chrome（`channel: 'chrome'`），不下载 Playwright 浏览器。
- mock 后端零依赖，`node` 直接跑。

```powershell
# pnpm 不在 PATH 时用本机 shim（本仓库验证用的就是它）
& "$env:LOCALAPPDATA\pnpm\.tools\pnpm\9.0.0\bin\pnpm.CMD" install
```

## 命令

```powershell
pnpm run test:e2e:mock   # mock 后端：6 个用例、60+ 条断言
pnpm run test:visual      # mock 后端：9 视图 × 1440/390 × 亮/暗 = 36 张基线
pnpm run test:e2e:real    # 真实链路：5300（反代 5200）冒烟
pnpm run test:e2e         # mock 下全部用例（冒烟 + 视觉）
```

本仓库最近一次验证（2026-12-08）：

| 命令 | 结果 |
| --- | --- |
| `test:e2e:mock` | exit 0，6 passed（6.9s） |
| `test:visual` | exit 0，10 passed，36 张 PNG；连续两次运行 36/36 哈希一致 |
| `test:e2e:real` | exit 0，1 passed（5300 → 5200） |

默认端口（都可用环境变量覆盖）：

| 用途 | 地址 | 环境变量 |
| --- | --- | --- |
| mock project 前端 | `http://127.0.0.1:5310` | `MOCK_BASE_URL` |
| mock 后端 | `http://127.0.0.1:5410` | `MOCK_API_ORIGIN` |
| real project 前端 | `http://127.0.0.1:5300` | `BASE_URL` |
| real 反代目标 | `http://127.0.0.1:5200` | `API_ORIGIN` |

`playwright.config.ts` 里的 `webServer` 会按顺序拉起：

```text
tests/mock/server.mjs :5410   ← /api/* 全部由它响应
node server.mjs      :5310    PORT=5310 API_ORIGIN=http://127.0.0.1:5410
```

也就是说，**mock 走的是和线上一样的「静态服务器 + 反代」路径**：前端仍然是
`window.WORKSPACE_CONFIG = { apiBase: '', loginBase: '' }`（同源），不需要改
config.js / app.js / index.html。real project 的 `webServer` 设置
`reuseExistingServer: true`，5300 已经在跑就直接复用，不会重启它。

## 真实登录会话 E2E（ats-real）

`tests/real-session/ats-real-session.spec.ts` 不打 mock：真实 `/login` 邮箱密码登录 +
测试栈后端 + 真实 `diagnose`。由根仓脚本一键编排（起 5201 / 5301、建一次性用户与已确认
简历，结束时清理）：

```powershell
# 在根仓执行；要求 test-env.mjs up 已起栈，且 5201 / 5301 空闲
pnpm test:ats-browser-e2e
```

Playwright 项目名 `ats-real`，脚本会注入 `ATS_E2E=1`、`ATS_E2E_BASE_URL`、
`ATS_E2E_EMAIL`、`ATS_E2E_PASSWORD`；单独运行 `playwright test --project=ats-real`
而缺这些变量时用例会自动 skip。它不在默认 `--project=mock` 里。

## 另一条接法：注入 WORKSPACE_CONFIG

如果以后要把前端指向一个**跨源** mock（例如静态托管 + 独立 mock），不必改
`config.js`，在测试里把 `/config.js` 的响应换掉即可：

```ts
await page.route('**/config.js', (route) =>
  route.fulfill({
    status: 200,
    contentType: 'text/javascript; charset=utf-8',
    body: `window.WORKSPACE_CONFIG = ${JSON.stringify({ apiBase: 'http://127.0.0.1:5410', loginBase: '' })};`,
  })
);
```

mock 后端已经带 CORS（`Access-Control-Allow-Origin` 回显 Origin + OPTIONS 204）。
注意：`/config.js` 是同步脚本，必须在页面脚本执行前完成拦截。

## mock 数据覆盖的边界

`tests/mock/fixtures.mjs` 共 10 条岗位，故意包含：

- **缺薪资**：岗位 1002（列表显示「面议」，详情不显示价格）；
- **缺截止日期**：岗位 1002（详情显示「未标注截止」）；
- **同公司重复**：Northwind Labs 的 1001 / 1004（不能被按公司去重）；
- 时薪 / 月薪 / 年薪、Remote / Hybrid / Onsite、sponsor 三种状态、多地区；
- `/api/jobs?page&limit&offset&search&region&direction&sponsorship` 分页与筛选；
- `/api/jobs/:id`、`/similar`、`/verify`、`/favorites`、`/credits`、`/resume`、
  `/api/account/profile`；
- `/api/ai/match`、`/api/interview/chat` 的最小 SSE（`data:` 帧，以 `done` 结束）。

所有数据都是虚构的，时间戳固定在 `2026-12-08T03:00:00Z` 附近，配合
`tests/helpers/clock.ts` 冻结浏览器 `Date`，视觉基线不会随运行日期漂移。

## 视觉基线

- 输出目录：`tests/screenshots/baseline/`
- 命名：`<view>-<width>-<theme>.png`，如 `jobs-1440-dark.png`
- 附带 `manifest.json`（逐张记录宽高），并在测试里用 PNG IHDR 校验：
  1440×900 / 390×844，各 18 张，共 36 张。
- 每次 `test:visual` 会清空并重建该目录——这是**生成基线**的语义，不是比对。
  以后做回归时，可以复用这批 PNG 做像素 diff，或改写成 Playwright
  `toHaveScreenshot` + `--update-snapshots=missing`。

## 失败时保留的产物

`playwright.config.ts` 设置了：

- `trace: 'retain-on-failure'`
- `screenshot: 'only-on-failure'`
- `outputDir: tests/.artifacts`（本目录下的 `.artifacts/` 与 `.tmp/` 已在
  `tests/.gitignore` 中忽略）

失败用例的 trace 可以直接 `pnpm exec playwright show-trace <zip>` 打开。

## 已知限制

- 需要本机有 Chrome；`channel: 'chrome'` 不会下载浏览器。
- 固定端口 5310 / 5410；被占用时 Playwright 会直接报错，先释放端口。
- `test:e2e:real` 不自动拉起 5200（旧站后端），只会在 5300 不可用时尝试启动
  5300 静态服务器；5200 没起时真实接口会 502，用例会失败。
- 视觉基线目前只生成、不比對；像素级回归阈值留给后续任务。
- 测试产物 `tests/.artifacts/`、`tests/.tmp/`、`tests/_probe*` 不属于交付物。
