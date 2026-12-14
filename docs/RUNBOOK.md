# RUNBOOK — 本地启动、端口关系、预检、找后端提需求

本仓库是**纯前端**（静态文件 + 零依赖 Node 服务器 + 反向代理）。所有数据来自旧仓库
的 Next 站。两份代码分别是两个 git 仓库，别在同一个终端里混着改。

| 角色 | 路径 | 端口 | 技术栈 |
| --- | --- | --- | --- |
| 新前端（本仓库） | `D:\UserFiles\Desktop\rising path项目\liorvix-web` | **5300** | 原生 HTML/CSS/JS + `server.mjs` |
| 旧站 / 后端 API | `D:\UserFiles\Desktop\rising path项目` | **5200**（本地约定）；`src/server.ts` 默认 5000；生产以 systemd 为准 | Next.js 16 + Supabase |

浏览器**只访问 5300**。5300 上 `/api/*`、`/auth/callback`、`/_next/*` 由 `server.mjs`
反代到 `API_ORIGIN`（默认 `http://127.0.0.1:5200`）；`/login` 由本仓库 `login.html` 直接返回。

---

## 1. 本地启动

### 1.1 先起旧站（API 来源）

```powershell
cd 'D:\UserFiles\Desktop\rising path项目'
$env:PORT = '5200'          # 新前端默认就指 5200；不设的话旧站会用 5000
pnpm dev                    # = prepare:vad-assets + tsx src/server.ts
```

等日志出现 `> Server listening at http://localhost:5200`。首次启动要编译，几十秒到几分钟。
只验证接口连通性时可以只跑：

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" http://127.0.0.1:5200/api/auth/config
```

（`/api/auth/config` 不需要登录；`/api/jobs` 默认要求登录，匿名会是 401，属正常。）

### 1.2 再起本仓库

```powershell
cd 'D:\UserFiles\Desktop\rising path项目\liorvix-web'
$env:PORT = '5300'
$env:HOST = '127.0.0.1'
$env:API_ORIGIN = 'http://127.0.0.1:5200'
node server.mjs
```

打开 <http://127.0.0.1:5300/>（首页），工作台在
<http://127.0.0.1:5300/app>；关于我们已经并进首页滚动，直接打开
<http://127.0.0.1:5300/#about-us> 或点导航「关于我们」平滑滑过去
（旧地址 `/about` 会 302 到 `/#about-us`）。
零依赖，**不需要 `pnpm install`**，Node >= 20。没有构建步骤：改完首页（含关于区块）、
`about.css` / `about.js`、或工作台的 `app.js` / `style.css`，刷新页面即可（静态层 `no-store`）。

### 1.3 环境变量

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `PORT` | `5300` | 本仓库监听端口 |
| `HOST` | `127.0.0.1` | 监听地址；局域网访问设 `0.0.0.0` |
| `API_ORIGIN` | `http://127.0.0.1:5200` | `/api/*`、`/auth/callback`、`/_next/*` 的转发目标（`/login` 不走它） |

部署期还可以用 `config.js` 里的 `window.WORKSPACE_CONFIG = { apiBase, loginBase }`
覆盖接口前缀与登录前缀（默认空串 = 同源反代，不要动）。

### 1.4 端口冲突排查

```powershell
Get-NetTCPConnection -State Listen -LocalPort 5300,5200 | Select-Object LocalPort,OwningProcess
# 找到进程后
Get-Process -Id <OwningProcess>
```

5300 被占时 `server.mjs` 会直接抛 `EADDRINUSE` 退出。换端口只能改 `PORT`，
**不要**为了绕开冲突去改 `config.js` 的 `apiBase`。

---

## 2. 上线前预检（preflight）

```powershell
cd 'D:\UserFiles\Desktop\rising path项目\liorvix-web'
node scripts/preflight.mjs            # 人读
node scripts/preflight.mjs --json     # 给 CI / 部署脚本；有 FAIL 同样 exit 1
```

零依赖、只发只读 `GET`、不需要登录态。默认打 `http://127.0.0.1:5300`。8 项检查：

| 项 | 通过条件 | FAIL 时先看 |
| --- | --- | --- |
| 首页 HTML | `GET /` 200 且 `text/html` | 5300 是否在跑、反代是否指错 |
| 健康检查 | `GET /api/health` 200 | `API_ORIGIN`、旧站是否在 5200（502 = 上游不可达） |
| 鉴权配置 | `GET /api/auth/config` 200 且含 `url` | 旧站 env（Supabase URL / anon key） |
| 安全响应头 | 首页带齐 5 个安全头 | 是否绕过 5300 直接由 nginx 出了静态文件 |
| 旧路径 `/workspace` | 返回 404 | 旧站 `next.config.ts` 是否又把 rewrite 挂回去 |
| 匿名读接口 | 生产期望 401；200 在生产只报 WARN | 是否真要收紧鉴权（岗位默认是登录后权益） |
| 同源 / 反代 | `API_ORIGIN` 同源，或是内网上游且 `/api/health` 探测通过 | `config.js` 的 `apiBase`、nginx `/api/` 段 |
| 登录白名单 | 生产配置里包含本站 origin | 旧站进程的 `WORKSPACE_ALLOWED_ORIGINS` |

查生产要换环境变量：

```powershell
$env:WORKSPACE_URL = 'https://app.liorvix.com'
$env:API_ORIGIN = 'http://127.0.0.1:5000'
$env:NODE_ENV = 'production'
$env:WORKSPACE_ALLOWED_ORIGINS = 'https://app.liorvix.com'
node scripts/preflight.mjs
```

读法：`FAIL` 必须修（exit 1）；`WARN` 只提示，确认符合预期即可上线。两个常见坑：

- **登录白名单读的是跑 preflight 这个进程的 env**，真正消费它的是**旧站进程**；
  生产要在旧站的 systemd 环境里也配上。
- preflight 检查的是**浏览器实际访问的 origin**。用 `127.0.0.1:5300` 跑 = 测直连形态；
  要验域名/证书/nginx 分流，就把 `WORKSPACE_URL` 写成线上域名。

---

## 3. 日常开发约定

- 数据层只动 `bridge.js`（`window.LXR`），视图只动 `app.js`；不要在视图里直接 `fetch`。
- 新入口文件要同时加进 `server.mjs` 的 `PUBLIC_FILES`，否则线上 404。
- 流式接口（interview/chat、interview/summary、ai/match stream）不能被缓冲：
  改代理时保留 `accept-encoding: identity` 与双向 `pipe`。
- 新增字段先看 [`API-CONTRACT.md`](./API-CONTRACT.md)；接口没给的字段不猜、不伪造。
- 提交前：`node scripts/preflight.mjs`（两边都起着时最有意义）。

---

## 4. 怎么向旧仓库提 API 需求

后端不在本仓库，**不要在这里改 `src/`、不要加数据库脚本**。流程：

1. **先确认真的缺。** 对照 [`API-CONTRACT.md`](./API-CONTRACT.md) §2/§3：可能接口已经有、
   只是没接；也可能旧站别的接口返回了你要的字段。
2. **在旧仓库按规矩登记。** 旧仓库的 `docs/MASTER-PLAN.md` 是唯一计划入口：新计划先在
   §4 登记归属工作流；任务卡必须写清「验收」与「回滚」，否则不开工。
3. **需求单写这五项**（写进任务卡或 `docs/` 下的一份小文档）：
   - 前端调用点（本仓库文件:行，例如 `bridge.js:872`）；
   - 期望的 method / path / 请求参数；
   - 响应字段与类型（能贴现有响应更好）；
   - 错误码语义（哪个状态码前端要区别对待）；
   - 兼容性：老字段是否保留、是否需要灰度开关。
4. **旧站合并并上线后**，先本地 `curl` 验一遍真实响应，再：
   - 更新 [`API-CONTRACT.md`](./API-CONTRACT.md) 对应小节（含错误码）；
   - 改 `bridge.js` → 改 `app.js`；
   - 跑 preflight。
5. **紧急性**：线上阻断类问题先在旧站修（回滚优先），本仓库只做兼容展示，
   不要为了绕过后端 bug 在前端造假数据。

---

## 5. 部署

- 生产部署形态、nginx / systemd / SSE / 缓存 / 回滚 / 验收清单：
  [`deploy/README.md`](../deploy/README.md)。
- 上线逐项勾选（配置 / 发布 / 验收 / 回滚 / 已知风险）：[`deploy/CHECKLIST.md`](../deploy/CHECKLIST.md)。
- 两个仓库两条线：后端在 `/opt/liorvix`（`liorvix.service`，生产 `:5000`，用
  `liorvix-deploy` / `liorvix-rollback`）；本仓库在 `/opt/liorvix-web`（nginx 直出或
  `liorvix-workspace.service` 跑 `:5300`），发布 = `git pull --ff-only`，零构建。
- 推荐**同域**部署：nginx 把 `/` 给 5300 或静态目录，`/api/`、`/auth/callback`、`/_next/`、
  `/admin/`、`/logo.svg`、`/favicon.ico` 给后端；
  `/login` 由 5300（或 nginx 静态）直接给 `login.html`，不要再反代旧站。
  `/api/` 段必须 `proxy_buffering off` + 足够长的 `proxy_read_timeout`（面试 SSE）。
- 旧仓库与新仓库的边界及总纲说明：旧仓库 `docs/MASTER-PLAN.md` §0.1。

## 6. 常见故障

| 现象 | 多半是 | 处理 |
| --- | --- | --- |
| 页面能开，列表区报「工作台数据加载失败」 | 5200 没起 / `API_ORIGIN` 写错 | `curl http://127.0.0.1:5200/api/auth/config`；502 看 `server.mjs` 日志 |
| `/api/*` 返回 `502 api_unavailable` | 上游连不上 | 起旧站；核对 `API_ORIGIN`；检查防火墙 |
| `/_next/*` 返回 `502 next_assets_unavailable` 或 `405` | OAuth / 邮件回跳页资源代理失败，或用了非 GET | 旧站是否在跑；`/_next` 只允许 GET/HEAD，10s 超时 |
| 回跳页样式全丢 | `/_next/*` 没代理成功 | 见上；旧站 dev 的 HMR WebSocket 本来就不代理，不影响页面 |
| `/login` 打开是旧站页面 | nginx 仍把 `/login` 反代给旧站 | 改成直出 `login.html`（见 `deploy/nginx.conf`） |
| 一直跳登录 | token 不在本 origin / 白名单没配 | 生产必须同域；`WORKSPACE_ALLOWED_ORIGINS` 要含本站 origin |
| 面试/匹配的「打字机」一次性蹦完 | 反代开了压缩或缓冲 | `/api/` 段 `proxy_buffering off`；确认 `accept-encoding: identity` |
| 页面 404 | 文件不在静态白名单 | 加进 `server.mjs` 的 `PUBLIC_FILES` 或放 `assets/` |
| `EADDRINUSE` | 5300/5200 被占 | 见 §1.4 |

已知遗留：邮件里的验证 / 重置链接由旧站 `AUTH_SITE_URL` 决定 origin；若它仍指向
`https://liorvix.com`，点链接会在旧域完成并停在旧登录页（六位验证码流程不受影响）。
OAuth 回跳已改回当前 origin 的 `/auth/callback`。CSP 未启用。细节见 `README.md`「已解决 / 仍遗留」。
