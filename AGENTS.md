# liorvix-web — Liorvix 新前端（独立仓库）

这是 Liorvix 求职工作台的**新前端独立仓库**（路径：`D:\UserFiles\Desktop\rising path项目\liorvix-web`，嵌套在后端工作区内的独立 git 仓库）。仓库根目录就是站点根目录：
`/` → `home.html`（首页 + 「关于我们」整段内容），`/app` → `index.html`（工作台），
`/about` → **302 到** `/#about-us`（关于页已并入首页滚动，`about.html` 只留跳转壳）；
`/login` → `login.html`（自建登录 / 注册页，真实走 `/api/auth/*`，不再反代旧站）；
`/about.css`、`/about.js`、`/app.js`、`/bridge.js`、`/config.js`、
`/style.css`、`/assets/**` 仍按绝对路径从站点根加载。

> **跨仓唯一开发总纲**：[`../docs/MASTER-PLAN.md`](../docs/MASTER-PLAN.md)。本仓库的所有排期、优先级与范围冻结以该总纲为准；与之冲突时，一律以 `MASTER-PLAN.md` 为准。

## 边界（先看这段）

- **后端 API 不在这个仓库。** 后端（Next.js 旧站 + 全部 `/api/*`）在
  `D:\UserFiles\Desktop\rising path项目`，本地默认监听 **5200**。本仓库的
  `server.mjs` 只把 `/api/*`、`/auth/callback`、`/_next/*` 反代过去，自己没有任何数据库、
  没有服务端业务逻辑。
- **不要在这里改后端。** 需要新字段、新接口、新状态码，去旧仓库提需求（流程见
  [`docs/RUNBOOK.md`](./docs/RUNBOOK.md) §4），拿到接口后再回本仓库接。
- **接口契约见 [`docs/API-CONTRACT.md`](./docs/API-CONTRACT.md)。** 那份文档按代码
  逐个核对了本仓库真正调用到的接口（method / 参数 / 响应要点 / 错误码）。不要凭记忆
  猜字段；文档里没写的接口就是本仓库没用到的。
- **老功能只做「参考」，不复制 React。** 旧站每个页面/模块与本仓库文件的对应关系、
  接线状态见 [`docs/FEATURES.md`](./docs/FEATURES.md)。补功能时对照旧站的行为与边界，
  在本仓库用原生 JS 重写，不搬运 `src/app/**` 的 TSX。
- **所有新界面只在本仓库做。** 旧仓库的 `workspace-app/` 目录已经删除（git 历史仍保留），
  旧站也不再托管 `/workspace`。新增视图、改样式、改交互都落在这里。

## 运行

零依赖，不需要 `pnpm install`，Node >= 20：

```powershell
$env:API_ORIGIN = 'http://127.0.0.1:5200'
node server.mjs          # 默认 http://127.0.0.1:5300/
```

旧站（API 来源）要另起一个进程；5300 / 5200 的关系、环境变量、preflight、
部署与排障都在 [`docs/RUNBOOK.md`](./docs/RUNBOOK.md)。

## 硬规则（都来自现有代码，不是建议）

1. **静态层是白名单**：只有 `index.html`、`home.html`、`login.html`、`about.html`（跳转壳）、
   `about.css`、`about.js`、`app.js`、`bridge.js`、`config.js`、`style.css` 和
   `assets/**`（含 `assets/vendor/altcha.*`）会被服务；`server.mjs`、`package.json`、`.env`、`docs/**` 一律 404。
   新增入口文件必须同时改 `server.mjs` 的 `PUBLIC_FILES`；干净 URL 在 `PAGE_ROUTES`
   里登记，纯跳转的旧地址写进 `REDIRECTS`。
2. **不造假数据**：岗位、积分、简历、面试一律只显示接口返回的内容。接口挂了就显示
   错误/引导态，不用演示数据兜底（历史提交 `cea2173` 已清过一轮假数据）。
3. **匹配分只有一个来源**：`POST /api/ai/match`（或 `GET /api/ai/match?jobId=...`）。
   前端不算分、不缓存跨简历版本的分数。
4. **401 一律跳登录**：`bridge.js` 的 `api()` / `ssePost()` 在 401 时跳到
   `loginBase + '/login?next=<本页>`；token 从 `localStorage['liorvix.auth.session.v1']`
   取，除 `localhost` / `127.0.0.1` 外才发送 Bearer。
5. **流式接口不能被缓冲**：`/api/interview/chat`、`/api/interview/summary`、
   `/api/ai/match`（`stream:true`）走 SSE，反代时 `accept-encoding: identity`、
   不压缩、不聚合。改 `server.mjs` 的代理要保住这一条。
6. **文档不对外**：`docs/**` 是写给人看的，不在静态白名单里，不要为了「能打开」把它加进去。

## 目录

```text
home.html           `/` 首页（fructus 设计稿，CSS/JS 内联）；岗位板之后就是「关于我们」
                    整段：章节舞台 .seam + 纸张 .about-sheet（关于正文全部在这个文件里）
about.css           关于我们区块的样式，选择器统一带 #about 前缀（不影响首页其余部分）
about.js            关于我们区块的交互：FAQ 手风琴、数字累计、滚动入场、使用演示播放器
about.html          `/about` 跳转壳：302 在 server.mjs 里，这个文件只给不认跳转的托管兜底
login.html          `/login` 登录 / 注册页：邮箱密码、6 位验证码、重置密码、Google / GitHub
                    （人机验证是自托管的 ALTCHA，见 assets/vendor/）
index.html          `/app` 工作台骨架与 9 个视图（v-jobs / v-match / v-ats / v-mock
                    / v-pts / v-me / v-resume / v-msg / v-set）
app.js              视图渲染与交互（~5.3k 行，按段落注释分块）
bridge.js           唯一数据层：鉴权、/api/* 调用、SSE 解析、window.LXR 状态
config.js           部署期注入的 window.WORKSPACE_CONFIG（apiBase / loginBase）
style.css           全站样式
server.mjs          零依赖静态服务器 + 反向代理
assets/             图片与自托管字体；assets/vendor/ 是第三方前端件（ALTCHA）
scripts/preflight.mjs  上线前 8 项只读预检
deploy/             nginx / systemd / 生产 env 模板
docs/               RUNBOOK、API-CONTRACT、FEATURES（不对外服务）
```

## 提交

- 一个提交只做一件事；描述用 `feat(workspace):` / `fix(workspace):` / `docs:` 前缀，
  与历史一致。
- 提交前至少跑一次 `node scripts/preflight.mjs`（5300 起着、5200 也起着时最有意义）。
- 这是独立仓库，**默认不 push、不加 remote**；要推远程由人显式配置。
