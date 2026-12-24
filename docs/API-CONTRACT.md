# 新前端 ↔ 后端 API 契约

> 适用仓库：`liorvix-web`（本仓库）。
> 后端实现在旧仓库 `D:\UserFiles\Desktop\rising path项目`（Next.js App Router）。
> **核对方式**：2026-12-08 按本仓库 `bridge.js` / `app.js` 的调用点逐个对到旧仓库
> `src/app/api/**/route.ts` 的实现，只登记**本仓库真的调用**的接口与字段。
> 文档里没写的接口 = 本仓库没用到；需要新增接口请走 [`RUNBOOK.md`](./RUNBOOK.md) §4。

## 1. 通用约定

### 1.1 网络形态

同源。浏览器只访问 `http://127.0.0.1:5300`（生产是工作台域名），`server.mjs` 将以下路径反代到 `API_ORIGIN`（默认 `http://127.0.0.1:5200`，即后端 Next.js + 自定义 WS 服务）：

| 路径 | 转发目标 | 说明 |
| --- | --- | --- |
| `/api/*` | 后端服务 | 全部数据接口（SSE 需禁用缓冲、`accept-encoding: identity`） |
| `/auth/callback`、`/auth/callback/*` | 后端服务 | OAuth / 邮件链接的回跳页（登录态写回本 origin 的 localStorage） |
| `/admin`、`/admin/*` | 后端服务 | 运营后台（Stage 6 接入，透传 `Cookie` / `Set-Cookie`，独立管理员会话） |
| `/_next/*` | 后端服务 | 上述页面（`/admin/*`、`/auth/callback`）的 JS/CSS；只允许 `GET`/`HEAD` |
| `/ws/interview/asr`、`/ws/interview/tts` | 后端自定义 WS 服务 | 全真语音面试 WebSocket 双向代理（`upgrade` 握手，Stage 5 接入；仅带一次性 ticket，不传长期 token） |
| `/vad/*` | 后端静态资源 | Silero v5 ONNX 模型与 WASM 文件（Stage 5 接入） |

`/login` 由本仓库的 `login.html` 直接提供，不再反代。

`config.js` 的 `window.WORKSPACE_CONFIG` 可覆盖：`apiBase` 拼在所有接口路径前、
`loginBase` 拼在 401 跳转的 `/login?next=` 前。默认空串（同源 + 反代），不要动。

### 1.2 鉴权

> 完整四级角色权限矩阵、缓存隔离与全量接口审计见根仓 [docs/full-stack-architecture-spec.md](../../docs/full-stack-architecture-spec.md) §1。

- token 存在 `localStorage['liorvix.auth.session.v1']`，由工作台弹窗 `#authMask`（邮箱 OTP / OAuth）、`login.html`（密码登录 / 注册 / OTP / 重置）或 `/auth/callback` 写入，格式 `{ access_token, ... }`。
- **单一真相源与 Bearer 策略**：`bridge.js` 以 `GET /api/auth/me` 返回的 `authenticated` 为唯一登录态真相源，**所有环境（含 `localhost` / `127.0.0.1`）均按有效 session 发送 `Authorization: Bearer <access_token>`**；若 `/api/auth/me` 返回 `authenticated: false`，前端必须立即清除过期的本地会话与用户缓存（`lrx_app_*` 按 `userId` 隔离）。
- **401 处理**：工作台内遇到未登录拦截或 `401 AUTH_REQUIRED`，优先清空本地失效态并打开 `#authMask`（保存 `pendingAction`，登录后自动续跑）；独立登录页 `/login?next=<本页>` 只接受站内相对路径回跳（`/login` 自身会被忽略），登录成功 `location.replace(next)`。
- **过期会话**：`login.html` 与 `bridge.js` 均以服务端 `/api/auth/me` 及 `expires_at` 校验会话有效性，过期即丢弃，避免「401 → /login?next= → 又跳回上一页」的死循环。
- 服务端允许登录的来源白名单由**后端进程**的环境变量 `WORKSPACE_ALLOWED_ORIGINS` 控制（逗号分隔；默认含 `http://127.0.0.1:5300` / `http://localhost:5300`）。新前端改域名后必须同步这个变量，否则登录回跳会被拒。

### 1.3 错误信封

绝大多数接口返回 `{ "error": "<中文/英文文案>", "code"?: "<机器码>" }`，用 HTTP 状态码区分类型。
两个例外：

- 401 固定为 `{ "error": "Sign in required", "code": "AUTH_REQUIRED" }`；
- `/api/credits`、`/api/account/profile` 用 `{ "data": ..., "error": ... }` 包裹。

`app.js` 对所有非 2xx 的处理：`error.status` 保留状态码，`error.code` 保留机器码，
429 时读 `Retry-After` 做倒计时。**不要自己编造错误码**，只按下面列出的判断。

### 1.4 岗位数据的访问门槛

`/api/jobs`、`/api/jobs/{id}`、`/similar`、`/verify` 走 `requireJobAccess()`：默认
**登录后权益**，匿名返回 401。若旧站打开公开开关（`PUBLIC_JOB_DETAIL` 一类部署变量），
匿名只读会按 IP 限流（10 次/分钟）放行。本仓库不假设匿名可读：拿不到数据就按错误态渲染。

---

## 2. 本仓库实际调用的接口

调用点列到 `文件:行`，改接口时先改这里再改代码。

### 2.1 `GET /api/jobs` — 岗位列表

- 调用点：`bridge.js` 的 `queryJobs()`（首次加载/筛选，对外 `LXR.filterJobs`）、`loadMore()`（翻页）。
  行号会随改动漂移，按函数名找。
- Query：

| 参数 | 本仓库取值 | 说明 |
| --- | --- | --- |
| `page` | `1` | 1-based；与 `offset` 同时给时 **`offset` 优先** |
| `offset` | 已加载条数 | 加载更多用 |
| `limit` | `100` | 服务端夹到 1..200，缺省 100 |
| `summary` | `1` | 只要卡片字段（轻投影）；本仓库始终带 |
| `search` | 关键词 | 自由文本 |
| `continent` | 可重复 | 洲（`north_america` / `europe` / `asia` / `oceania` / `south_america` / `africa`） |
| `country` | 可重复 | ISO-3166 alpha-2 国家码（`US` / `GB` …） |
| `state` | 可重复 | 州/省：`<ISO2>:<token>`，例如 `CA:alberta`、`US:california`；token 取 2.1a `subdivisions` 原值（小写全名）。服务端按 `region` 文本 ILIKE 匹配，未显式给 `country` 时自动收窄到州所属国家 |
| `kind` | 可重复 | 用工类型：`实习` / `校招` / `社招` / `兼职` / `合同` / `unknown`（中文原值） |
| `mode` | 可重复 | 工作方式：`remote` / `hybrid` / `onsite` / `unknown` |
| `band` | 可重复 | 经验段：`0-1` / `2` / `3-4` / `5-7` / `8+` |
| `function` | 可重复 | 职能：`engineering` / `data` / `product_design` / `marketing` / `sales` / `operations` / `finance` / `healthcare` / `education` / `legal` / `hr` / `trades` / `admin` |
| `direction` | 可重复 | 方向：以 `/api/configs` 的 `direction` 词表为准（`SDE` / `ML/AI` / `Data` / `PM` / `Quant` / `Finance` …） |
| `sponsorship` | `yes` / `no` / `unknown` | 赞助筛选（单选） |
| `posted` | `24h` / `3d` / `7d` / `30d` | 发布时间（单选，基于 `effective_posted_at`） |
| `salary_min` | 非负整数（年薪） | 最低公开年薪（如 `100000`）；`0` 或空表示不限；非法值 400 |
| `salary_max` | 非负整数（年薪） | 最高公开年薪（如 `250000`）；`0` 或空表示不限；大于 `salary_min` |
| `job_type` | 可重复 | **旧参数**，`kind` 的别名；两者 total 已逐值相等（T1 单源化后） |
| `sort` | 可选 | `relevance`（默认）/ `new` / `latest` / `posted` / `salary`；非法值 400 |

多值维度用**同名重复参数**（`&kind=实习&kind=校招`），服务端是 OR；不同维度之间是 AND。
参数取值必须来自词表接口，前端不做任何翻译或猜测（见 2.1a–2.1c）。
早期版本用的 `region=` 已不再使用：它是自由文本，与 `country` 的受控码不是一回事。

- 200：

```json
{
  "jobs": [ { "id": 1, "title": "…", "company": "…", "card_v2": { }, "pagination 之外同旧站字段": "…" } ],
  "pagination": { "offset": 0, "limit": 100, "returned": 100, "total": 12345,
                  "total_is_estimate": true, "total_is_unknown": false, "has_more": true }
}
```

  带 `state=` 筛选时 `total_is_unknown=true`（region 文本匹配无可用统计）。前端把
  `total` 当作下限，显示「已展示 N / 共 M+ 条」，翻页只看 `pagination.has_more`。

  卡片字段（`bridge.js` 的 `mapJob()` 读的就是这些）：`id`、`title`、`company`、
  `direction`、`region`、`posted_at`、`first_seen_at`、`salary_range`、
  `experience_min_years` / `experience_max_years`、`card_v2`（或旧的 `card`）里的
  `company.name` / `company.industry` / `company.fundingStage`、`salary{min,max,interval,currency}`、
  `location{label,workModel}`、`level`、`sponsorship.kind`（`explicit` / `likely`）、
  `skills[].name`、`detailHref`。

  结构字段（T1 起）：`employment_kind`（canonical 用工类型，可能为 `unknown`）、
  `direction`（方向原值）。**注意两个已知缺口**：

  - `country_code` 在**默认列表路径**上是空的（实测 100 行填充率 0/100；默认查
    `jobs_listing_v3`，该视图没有这一列）。只有带 `kind=` / `function=` 等筛选、路由到
    `jobs_search_v1` 时才有值。因此卡片上的地区**不能**用国家码，用
    `card_v2.location.label`（实测 99/100 有值）。
  - `select=` 不是本接口的参数，传了会被忽略（别用它探测列是否存在）。

- 响应头：`X-Jobs-Cache: hit|miss|stale`、`Cache-Control: private, max-age=5`；
  stale 时还有 `X-Jobs-Cache-Age`。本仓库不消费这些头（只用于线上排障）。
- 错误：`400 INVALID_PAGE` / `400 INVALID_SORT`、`401 AUTH_REQUIRED`、
  `500 {"error":"获取岗位列表失败"}`。
- 前端兜底：有筛选但 0 条是正常结果；**无筛选**却 0 条会抛「接口未返回岗位」进错误态。

### 2.1a `GET /api/jobs/filters` — 地区词表与在招数

- 调用点：`bridge.js` 的 `jobVocab()`（对外是 `LXR.vocab()`），与 2.1b、2.1c 一起每次刷新
  只发 3 个请求（内存缓存 5 分钟），替代早期「每个筛选项一个计数请求」的并发风暴。
- Query：无。
- 200：

```json
{
  "continents": [ { "value": "north_america", "label": "北美", "jobs": 308752, "countries": 17 } ],
  "countries":  [ { "code": "US", "name": "United States", "continent": "north_america", "jobs": 287759 } ],
  "subdivisions": [
    { "country": "CA", "token": "alberta", "name": "Alberta" },
    { "country": "US", "token": "california", "name": "California" }
  ],
  "unplaced": 0,
  "total": 524201,
  "generated_at": "2026-12-08T08:31:44.000Z"
}
```

  实测规模：6 个洲、165 个国家；`subdivisions` 来自 `job_country_taxonomy`
  `kind='state'` 的全名行（US 56 / CA 13 / AU 8，2026-12-09 实测 77 条）。
  `subdivisions` 只影响筛选器选项，不带岗位计数（州级没有预计算表）。
- 失败降级：结构未就绪时返回 `{ "unavailable": true }`。此时前端不画地区维度，也不自己编
  国家清单（`country_code` 是受控 ISO 码，猜不出来）。
- 前端兜底：只保留「能查到词表才显示」的语义；本地只留 `COUNTRY_ZH` 做中文名美化。
- 注意：`continent` 行里已经有中文 `label`，前端优先用它；缺了才查本地表。

### 2.1b `GET /api/jobs/facets` — 各维度计数

- 调用点：同上（`LXR.vocab()`）。
- Query：无。
- 200：

```json
{
  "dimensions": {
    "employment_kind":  [ { "value": "实习", "jobs": 13674 } ],
    "workplace_mode":   [ { "value": "remote", "jobs": 80865 } ],
    "experience_band":  [ { "value": "0-1", "jobs": 18965 } ],
    "job_function":     [ { "value": "engineering", "jobs": 122352 } ],
    "sponsorship":      [ { "value": "yes", "jobs": 4870 } ],
    "country":          [ { "value": "US", "jobs": 285735 } ],
    "has_salary":       [ { "value": "true", "jobs": 73315 } ]
  },
  "total": 524201,
  "generated_at": "2026-12-08T08:31:46.000Z"
}
```

- **新鲜度（重要）**：除 `employment_kind` 是 T1 起实时计算外，其余维度读
  `job_facet_counts` 预计算表，而刷新钩子 **2026-12-04 之后已停更**。2026-12-08 实测偏差：

  | 维度 | 面板计数 | 同条件列表 total | 偏差 |
  | --- | --- | --- | --- |
  | `employment_kind=实习` | 13,675 | 13,675 | 0%（实时） |
  | `workplace_mode=remote` | 80,865 | 77,430 | +4.44% |
  | `experience_band=0-1` | 18,965 | 21,201 | −10.55% |
  | `job_function=engineering` | 122,352 | 118,234 | +3.48% |
  | `sponsorship=yes` | 4,870 | 4,828 | +0.87% |

  前端可以展示这些数字（是唯一现成口径），但**不得标注「实时」或「全库精确」**；
  也不要在前端重算来「对齐」——修刷新钩子属后端 P1（诊断文档 §5.1 已挂账）。
- 失败降级：`{ "unavailable": true }` → 前端只画维度、不画数字。

### 2.1c `GET /api/configs` — 方向词表

- 调用点：同上（`LXR.vocab()` 的 `dir`）。
- Query：无。
- 200：

```json
{
  "configs": {
    "region": [],
    "direction": [ { "id": -101, "config_type": "direction", "config_value": "SDE", "sort_order": 1, "is_active": true } ]
  },
  "list": []
}
```

- 实测 11 个 `direction` 值（`SDE` / `ML/AI` / `Data` / `PM` / `Quant` / `Finance` /
  `IBD/S&T` / `Consulting` / `Risk` / `MKT` / `Legal`）。这些就是 `direction=` 参数与
  `job.direction` 的合法取值，前端只做中文文案映射，不做归类。
- 失败降级：拿不到就 `dir` 为空，方向维度不画。

### 2.1d `GET /api/jobs/stats` — 全库今日新增（工作台顶栏）

- 调用点：`bridge.js` 的 `loadJobStats()`（启动时、登录完成重载、跨日/回到页面时重试）。
  只传 `optionalAuth: true` 与 `cache: 'no-store'`，**不传任何搜索/筛选参数**；结果保存在
  `window.LXR.jobStats`（`{ today, date, timeZone }`），不写入岗位列表 SWR 缓存。
- 200：

```json
{ "today": 27, "date": "2026-12-08", "timeZone": "Asia/Shanghai",
  "todayExact": true, "estimated": true, "thisWeek": 38, "thisMonth": 70, "total": 10 }
```

  `today` 是**全库** `is_active=true` 且 `created_at ∈ [当日 00:00, 次日 00:00)`（`Asia/Shanghai`）
  的精确计数，使用 `count: 'exact', head: true` 和 `jobs_v3_active_created_idx`。
  `todayExact=true` 只承诺 `today`；旧字段 `thisWeek / thisMonth / total` 仍是 planner
  估算（`estimated=true`），不作为顶栏数字的来源。响应不随当前列表筛选、分页或加载量变化。
- 失败（如 401/503）：前端顶栏显示 `—`，保留已有真实值时只在同一业务日展示；不根据当前
  已加载列表回退计数，也不因统计请求失败清空岗位列表。

### 2.1e `GET /api/jobs/trend` — 每日新增岗位趋势（首页波浪图）

- 调用点：`home.html` 的 `loadAll()`，默认 `GET /api/jobs/trend?days=14`（后端夹到 7..30）。
  访客放行策略与 `/api/jobs/filters` 一致（受 `isGuestJobBrowseEnabled()` 与 IP 限流保护）。
- 200：

```json
{
  "days": 14,
  "date": "2026-12-21",
  "timeZone": "Asia/Shanghai",
  "today": 538,
  "totalAdded": 83585,
  "avgDaily": 5970,
  "peak": { "date": "2026-12-17", "label": "12/17", "count": 8810 },
  "series": [
    { "date": "2026-12-08", "label": "12/08", "count": 8392, "isToday": false }
  ],
  "generated_at": "2026-12-21T05:00:00.000Z"
}
```

  `series` 每日计数均基于 `jobs_v3_active_created_idx` 做 `Asia/Shanghai` 自然日精确 `count=exact`。
  历史日内存缓存 15 分钟，完整响应缓存 60 秒（跨自然日自动失效）。
- 失败：首页不编造曲线，保留占位态且不阻塞岗位列表渲染。

### 2.2 `GET /api/jobs/{id}` — 岗位详情

- 调用点：`bridge.js:377` `jobDetail()`；只在打开详情抽屉时调用，30s 内存缓存，
  关闭抽屉用 `AbortController` 取消。
- Path：`id` 必须全数字，否则前端直接本地报错不发请求。
- 200：`{ "job": { … }, "linkCheck": { … } | null }`
  `job` 里本仓库展示/使用的字段：`id,title,company,region,direction,description,
  requirements,overview,responsibilities,nice_to_have,requirements_structured,
  salary_range,valid_through,sponsorship,posted_at,experience_text,
  experience_min_years,experience_max_years,employment_type,workplace_type,job_url,
  logo_url,logo_fallback_url,company_profile{profile_status,…},
  salary_benchmark{p50,currency,sampleSize,…},field_evidence`。
  `company_profile.profile_status === 'missing'` 时前端当没有公司档案。
- 错误：`400 {"error":"岗位 ID 无效"}`、`401`、`404 {"error":"岗位不存在"}`、
  `410 {"error":"该岗位已下架或官网链接已失效","stale":true}`（仅在旧站把
  `JOBS_DETAIL_VERIFY_ON_GET=1` 打开时才会出现，属于回退开关）、`500`。
- 注意：详情是聚合接口（库 + logo + 公司档案 + 参考薪资），单条约 20KB、1–4s，
  所以只在抽屉打开时取，不要预取全列表详情。

### 2.3 `GET /api/jobs/{id}/similar?limit=N` — 相似岗位

- 调用点：`app.js:659` `loadJobSimilar()`；`limit` 由 `JD_SIMILAR_LIMIT` 传入，
  服务端夹到 1..12、缺省 6。
- 200：`{ "jobs": [ { id, title, company, location, salary, skills, reason } ] }`
  `reason` 是推荐原因码（前端用 `JD_SIMILAR_REASON` 映射成中文），未知码就不显示理由。
- 错误：`400`、`401`、`404 {"error":"岗位不存在"}`、`500`。
- 前端语义：相似岗位是**附加信息**，失败/空结果都静默隐藏整块，不影响详情主体。

### 2.4 `POST /api/jobs/{id}/verify?dryRun=1` — 官网链接复检

- 调用点：`app.js:700` `scheduleJobVerify()`；抽屉打开后延迟一次，每个 id 只做一次；
  `dryRun=1` 保证「浏览详情」永远不会把岗位写进下架流程。
- Body：可为空；也可传 `{ dryRun: true, force: true }`（query 同名参数同样生效）。
- 200：`{ "verify": { "closed"?: bool, "wouldClose"?: bool, "jobClosed"?: bool,
  "availability"?: "closed"|…, … } }`
- `410` 已下架或官网链接失效；`422` 该岗位没有可用官网链接；
  `502` 已判定关闭但岗位还在架上/写入失败；`400/401/404/500` 同常规。
- 前端语义：任一 `closed` / `wouldClose` / `jobClosed` / `availability === 'closed'`
  → 抽屉顶部提示「链接可能失效」，**不关闭抽屉、不隐藏投递入口**；`410`/`502` 同样提示。

### 2.5 `GET /api/jobs/{id}/open` — 投递跳转

- 调用点：`app.js:4681`，点「去官网投递」时 `window.open(..., '_blank')`。
- 302 重定向到雇主的 `https:` 链接（`Cache-Control: no-store`）。
- 错误：`400`、`404 该岗位没有可用官网链接`、`410 该岗位已确认下架，已阻止打开失效链接`、
  `422 岗位官网链接格式无效`、`500`。
- 注意：这个路由本身**不校验登录**（直接读库），登录门槛靠前面的列表/详情接口。

### 2.6 `/api/favorites` — 收藏

- 调用点：`bridge.js:812`（列表）、`bridge.js:838`（增删）。
- `GET` → 200 `{ "favorites": [ { "id": 1, "job_id": 42, "created_at": "…", "updated_at": "…" } ] }`
- `POST` body `{ "job_id": 42 }`（数字；也接受 `jobId`）→
  201 `{ "favorite": {…} }`；已收藏时 200 `{ "favorite": {…}, "already_exists": true }`。
- `DELETE` body `{ "job_id": 42 }` → 200 `{ "success": true, "job_id": 42 }`。
- 错误：`400 岗位 ID 无效`、`404 岗位不存在或已下架`（POST）、`401`、`500`。
- 前端：本地维护 `LXR.favoriteIds`（Set<string>），失败不乐观更新。

### 2.7 `/api/resume` 与 `/api/resume/{id}` — 简历

- 调用点：`bridge.js:789` `loadResumes()`、`bridge.js:542` `uploadResume()`、
  `bridge.js:726` `waitForResume()`（轮询）、`bridge.js:585` `deleteResume()`。
- `GET /api/resume` → 200 `{ "resumes": [ … ] }`（按创建时间倒序，已脱敏）。
  本仓库读：`id`、`file_name`、`is_primary`、`created_at`、`updated_at`、
  `processing_status`（`uploaded` / `ready` / `needs_confirmation` / `failed`）、
  `processing_error`、`segmentation{regions,careerStage,…}`、`segmentation_confirmed`、
  `profile{intention{visaStatus,roles,locations},education[]…}`。
  管理员账号拿这个接口是 403（旧站要求走 `/api/admin/resumes`）。
- `POST /api/resume`：`multipart/form-data`，字段名 `file`；支持 PDF / DOCX / TXT，
  ≤ 10MB；文件头签名必须和声明格式一致。成功 200 `{ "resume": { … } }`
  （`processing_status: 'uploaded'`，解析在后台异步跑，前端轮询 GET 直到 `ready` /
  `needs_confirmation` / `failed`）。
  错误：`400`（未提供文件/为空/格式不支持/签名不匹配）、`413 简历文件不能超过 10MB`、
  `401`、`429`（积分不足，`code: CREDITS_*` + `remaining`，功能受积分开关控制）、
  `500 上传简历失败`。
- `DELETE /api/resume/{id}` → 200 `{ "success": true, "resume_id"?: … }`；
  `404 简历不存在或无权访问`；`401`；`500`。服务端会连带清理 `ai_matches`、
  `applications` 和对象存储里的原文件。

### 2.8 `GET /api/credits` — 积分账户与流水（v2 不可变账本）

- 调用点：`bridge.js` `loadCredits()`（启动时与 `LXR.refreshCredits()`）。支持分页参数 `?page=1&pageSize=50`（上限 100）。
- 200：

```json
{ "data": { "balance": 180, "frozenBalance": 0, "lifetimeGranted": 300, "lifetimeSpent": 120,
            "lifetimeRefunded": 0, "totalSpendCount": 3, "totalSpentCredits": 120,
            "updatedAt": "…",
            "prices": [ { "metric": "interview_minute", "display_name": "AI 模拟面试", "unit_name": "分钟", "creditCost": 10, … } ],
            "ledger": [ { "id": 1, "ledger_version": 2, "entry_type": "consume", "delta": -40, "balance_after": 240,
                          "metric": "interview_minute", "biz_type": "interview_session", "biz_id": "123", "units": 4,
                          "reason": "AI 模拟面试 · Northwind Labs（4 分钟）", "metadata": { }, "created_at": "…" } ],
            "pagination": { "page": 1, "pageSize": 50, "total": 4, "hasMore": false } },
  "error": null }
```

- `entry_type`（v2 正交枚举）：`signup_grant` / `admin_grant` / `purchase` / `purchase_refund` / `consume` / `consume_refund` / `admin_adjust`（兼容读取历史 v1 行；服务端默认过滤历史 v1 的 `0` 变动噪音与成对抵消预扣退回）。
- 错误：`401`、`500 { "data": null, "error": { "code": "CREDIT_QUERY_FAILED", … } }`
  （这个接口是**嵌套信封**，不是 `{error:"…"}`，前端按 `payload.data` 取）。
- 响应头 `Cache-Control: private, no-store`。首次访问会补发注册赠送积分。

### 2.9 `GET /api/account/profile` — 账号资料

- 调用点：`bridge.js:771` `loadProfile()`。
- 200 `{ "data": { "id": "uuid", "email": "…", "displayName": "…", "avatarUrl": null,
  "preferredRegion": null, "updatedAt": "…" }, "error": null }`
- 错误：`401`、`500 { "data": null, "error": { "code": "PROFILE_QUERY_FAILED", … } }`。
- `PATCH` 存在（`displayName` / `avatarUrl` / `preferredRegion`），**本仓库未调用**。

### 2.10 `/api/ai/optimize` — ATS 简历优化

- 调用点：`bridge.js` 的 `optimizeResume()`（生成）、`saveOptimization()`（保存）、
  `optimizeHistory()`（历史，签名 `(resumeId, jobId, { limit, offset }?)`，返回
  `{ optimizations, hasMore }`）；ATS 诊断工作台入口在 `js/ats-dashboard.js` / `js/ats.js`。
- `POST` body：`{ resumeId, jobId?, targetCompany?, targetPosition?, targetRegion?,
  suggestions?, jdContent?, focusKeywords? }`。要求简历 `processing_status === 'ready'` 且
  `segmentation_confirmed === true`。
  200 在原字段上**只增不删**：`{ "optimized_content": { … }, "resume_data": { … },
  "change_items": [ … ], "optimization_id": 88, "diagnosis": { "before": {…}, "after": {…} },
  "verification": { "flaggedCount": 1, "flagged": [ … ], "engineVersion": "1.0" },
  "engine": { "name": "Liorvix ATS", "version": "1.0" } }`。
  `change_items[]` 带 `evidence` / `jd_keywords`；`verification.flagged` 命中的条目前端默认不勾选。
  `focusKeywords` 是用户在诊断里点选的「优先覆盖关键词」，会作为硬约束写进提示词。
  错误：`400 目标岗位 ID 无效`、`401`、`404 简历不存在或无权访问` / `目标岗位不存在或已下架`、
  `409 请先完成简历解析并确认求职画像`（画像未确认/版本不完整）、
  `429`（积分不足，`CreditBalanceError`，带 `remaining`）、`502 AI 返回格式无效`、`500`。
- **流式模式**：`POST` body 在原 payload 上额外带 `stream: true`，请求头
  `Accept: text/event-stream`（`bridge.js` 的 `optimizeResume(payload, { signal, onEvent })`
  默认走流式；不带 `stream` 时后端返回与旧版完全相同的 JSON，旧后端/回退响应仍按 JSON 解析）。
  响应 `Content-Type: text/event-stream; charset=utf-8`，每个事件为 `data: {json}\n\n`：
  - `{"type":"stage","stage":"precheck"}` → `diagnose` → `generate`（带
    `expectedChars`）→ `verify` → `score` → `save`，顺序固定；前端据此高亮阶段并推进进度条。
  - `{"type":"progress","stage":"generate","chars":<int>}`：生成期间约每 200ms 一次，
    `chars` 是真实累计字数；前端按 `chars / expectedChars` 只在 generate 阶段内推进，
    未收到 result 前不会到 100%。
  - 成功：`{"type":"result","data":<与旧 JSON 响应体完全相同的对象>}`。
  - 失败（HTTP 仍是 200）：`{"type":"error","error":"人话消息","status":<int>,"code":<可选>}`；
    前端将其转成带 `.serverMessage` / `.status` / `.code` 的 Error 走现有失败处理。
  - 鉴权/校验类失败（`400/401/404/409/429` 等）仍是开流前的普通 HTTP JSON 错误；
    流在既无 result 也无 error 的情况下结束，前端按明确错误处理。
  - 取消：`AbortController` 的 `signal` 传入 fetch，取消时 rejection 的 `name` 为
    `AbortError`；前端显示「已取消本次 ATS 优化」。
  - mock（`tests/mock/server.mjs`）在 `stream: true` 或 Accept 含 `text/event-stream` 时
    返回同样的 SSE 序列；测试用 `x-mock-ats-delay`（毫秒）控制帧间隔、`x-mock-ats-error`
    注入流内 error 事件。
- `GET ?resumeId=&jobId=&limit=&offset=` → 200 `{ "optimizations": [ … ], "hasMore": false }`。
  `limit` 默认 20、最大值 20，`offset` ≥ 0；服务端多取一条只用于判定 `hasMore`（不返回）。
  含 `score_comparison` / `original_data` 等。`400` 参数非法（含 `limit > 20`）、`401`、`500`。
  前端 `js/ats-workspace.js` 每页请求 20 条并整页渲染，`hasMore` 为真时显示「加载更多」，
  追加下一页时按 `id` 去重；兼容旧版直接返回数组的 mock。
- `PATCH` body `{ optimizationId, resumeData, changeItems }` → 200 `{ "optimization": {…} }`；
  `400`、`500`。调用点：`bridge.js` 的 `saveOptimization()` → `js/ats.js` 的
  `saveRealOpt()`（左右对照里点「保存这次优化」，`changeItems[].status` 取 `accepted | skipped`）。
- `POST /api/ai/optimize/diagnose`（A5-1，诊断）：**字段口径以
  [`ats-diagnose-contract.md`](./ats-diagnose-contract.md) §1 为准**（该文同时是 mock fixture
  与前端渲染的唯一来源）。零 LLM、零积分、可复现；调用点 `bridge.js` 的 `diagnoseAts()`
  → `js/ats-diagnose-state.js`。错误：`400`（`resumeId` 非法 / 既无 `jobId` 又无 `targetPosition`）、
  `401`、`404`、`409`（画像未确认）、`500`。
- `POST /api/ai/optimize/score`（A5-2，同口径重评）：body `{ optimizationId }`。记录里带
  诊断快照时走引擎重评（零积分、毫秒级，返回 `engine.mode = "engine"`），旧记录回退 LLM
  评分（`engine.mode = "llm"`）；`comparison` 形状不变。调用点：`window.LXR.scoreOptimization()`
  → `js/ats.js` 的 `runAtsScore()`。该接口读服务端保存的 `reviewed_content`，所以前端
  **只在保存当前采纳版后调用**（保存成功自动调用一次）；未保存时不给评分按钮，避免用
  服务端全量生成版冒充用户当前勾选版。
- `POST /api/ai/optimize/export`（A5-3，导出）：body `{ optimizationId?, format, resumeData?, fileName? }`，
  `format` 取 `docx | md | txt`；`docx` 返回真 OOXML，其余返回文本，都带
  `Content-Disposition: attachment; filename*=UTF-8''<encoded>`。前端用 `exportOptimization()`
  **直接拿 Blob**（`bridge.js` 内用 `fetch` 复制 `api()` 的鉴权与 401 刷新逻辑，不走 `response.json()`）。
  当前页面用该接口导出 `docx`；`md` / `txt` 页面本地生成，接口本身也支持 `md` / `txt`
  （留给后续入口与 Agent 调用）。明细见同一份契约文档 §4。PDF 不走服务端：
  前端用单栏打印视图 + `window.print()`。

### 2.11 `GET /api/jobs/recommendation-context` — 相关岗位预填上下文（R-2a）

- 调用点：`bridge.js` `recommendationContext(resumeId)` → `js/jobs-prefill.js`。
- Query：可选 `resumeId`（缺省取当前主简历）。
- 200 返回：
  - `status`：`ready | no_resume | parsing | empty_mapping`
  - `resumeId`、`profileVersion`、`segmentationConfirmed`、`markets[]`
  - `filters`：`{ country[], kind[], band[], function[], direction[] }`（只回可靠映射；D3 下 `direction` 默认为空数组）
  - `unmapped[]`：未映射维度及原因，前端不猜测、不误筛。
- 前端约束：同 `(resumeId, profileVersion)` 只自动预填一次；用户修改/清空筛选后刷新不再覆盖，直至 `profileVersion` 变更。

### 2.12 `GET /api/jobs/recommendations` — 为你推荐 Top30（R-2b，免费、无 LLM）

- 调用点：`bridge.js` `jobRecommendations(resumeId, { refresh })` → `js/jobs-recommend.js`。
- Query：可选 `resumeId`、`refresh=1`（跳过 6h 缓存重算）。
- 200 返回：
  - `status`：`ready | disabled | no_resume | parsing | needs_confirmation | market_unavailable | no_candidates`
  - `items[]`：岗位卡片（同 `/api/jobs` 的 `card_v2` 形态）+ `recommendation: { rank, display_score, tier, reasons[], gap }`；`display_score`（0–100 或 `null`）与列表顺序严格单调一致，最多 2 条理由、1 条缺口。
  - `meta`：`{ runId, resumeId, profileVersion, markets, scoreVersion, showScore, disclaimer, scopeNote, cached, cachedAt, latencyMs }`。
- 性能与缓存：6h 缓存复用 `ai_match_runs`（`kind='recommendations'`），缓存命中后仍回表校验 `is_active` 剔除下架岗位；免费、无积分扣费、支持 `JOBS_RECOMMENDATIONS_ENABLED` 与市场白名单。
- 历史接口下线（R-4）：`POST /api/ai/match` 与 `POST /api/ai/match/explain` 已返回 `410 Gone`。

### 2.13 `GET /api/ai/match?jobId=&resumeId=` — 单岗位确定性推荐分（R-4b）

- 调用点：`js/detail.js` `loadJobMatch()`，详情抽屉里展示「该岗位与当前简历」的统一 v2 推荐分。
- 200：`match`（`match_score`、`eligibility: 'eligible' | 'blocked'`、`gate_code`、`match_reason`、`evidence[]`、`key_gaps[]`、`scoring_mode: 'deterministic_v2'`、`disclaimer`），与 `GET /api/jobs/recommendations` 评分口径 1:1 一致；免费、零 LLM。
- 错误：`400 简历 ID 必须有效`、`401`、`404`（简历无权访问）、`409`（画像未确认）、`410`（未传 `jobId` 的旧批量历史请求已下线）。
  `500 读取岗位评分失败`。

### 2.14 `POST /api/interview/chat` — 模拟面试（SSE）

- 调用点：`bridge.js:701` `interviewChat()` → `app.js:2379`。
- Body（严格 schema，多余字段会 400；常用字段）：

```json
{ "sessionId": null, "clientRequestId": "<幂等键>", "revision": 0,
  "inputSource": "system", "jobId": 42, "resumeId": 12,
  "answer": "…", "language": "zh", "mode": "single", "totalRounds": 1,
  "targetCompany": "…", "timeout": false, "endInterview": false,
  "practiceMode": "fresh", "evaluationMode": "dual", "switchNext": false }
```

  `inputSource` 取值 `asr` / `asr_fallback` / `typed` / `system`：本仓库开场用
  `system`，文字作答用 `typed`。新会话 `sessionId=null` 且不带 `answer`（开场由系统
  发起）；继续会话必须带 `sessionId` + `clientRequestId`（8–80 位
  `[A-Za-z0-9._:-]`）+ `revision`；超时推进用 `timeout:true`；换下一位面试官用
  `switchNext:true`。
- SSE 事件（`data: {type,…}`）：`session.ready`、`turn.started`、`interviewer.delta`
  （流式正文）、`turn.completed`、`round.ended`、`session.completed`（`endedReason`）、
  `error`。`revision` 随帧下发，前端保存后用于下一轮幂等。
- HTTP 错误：`400`（JSON 无效/参数无效/缺少幂等键/开场只能由系统发起/回答缺失/
  `JOB_REQUIRED`）、`401`、`404 面试会话不存在`、`409`（画像未确认、
  `REVISION_CONFLICT`、`REQUEST_IN_FLIGHT`、`ROUND_NOT_EXPIRED`、`JOB_NOT_AVAILABLE`、
  画像版本缺失）、`429`（节流，带 `Retry-After`）、`500`。
- 前端语义：断流/失败保留已出的对话，不重发同一条回答（幂等键由前端生成）。

### 2.15 `POST /api/interview/summary` — 面试报告（SSE）

- 调用点：`bridge.js:705` `interviewSummary()` → `app.js:2532`。
- Body `{ "sessionId": 123, "language": "zh" }`（`en` 也支持）。
- SSE：`data: { "done": true, "report": { … } }` 为成功终帧；中间帧可能带进度字段。
- 错误：`400 总结参数无效` / `面试内容太少`、`401`、`404 面试会话不存在`、
  `409 请先正常结束面试` / `REPORT_GENERATING`（报告正在生成，稍后重试）、`500`。

### 2.16 鉴权相关（`/login` 页面）

调用点全部在 `login.html`。所有 POST 都是 JSON，错误信封见 §1.3；限流命中返回 429。

| 接口 | 请求 | 成功响应 | 说明 |
| --- | --- | --- | --- |
| `GET /api/auth/config` | — | `{ url, anonKey, captchaEnabled, devAuth }` | 页面启动时拿 Supabase 公共配置；`captchaEnabled` 决定是否显示 ALTCHA |
| `GET /api/auth/captcha` | —（ALTCHA widget 发起） | ALTCHA challenge | 自托管人机验证，仅注册 / 验证码 / 重置需要 |
| `POST /api/auth/login` | `{ email, password }` | `{ user, session }` | 密码登录；失败 401 |
| `POST /api/auth/register` | `{ email, password, username, captchaToken }` | `{ success, requiresEmailConfirmation, verificationMethod }` | 注册后等 6 位邮箱验证码；密码策略 12 位 + 大小写 + 数字 + 符号、无空格 |
| `POST /api/auth/otp` | `{ email, captchaToken }` | `{ success }` | 发送验证码登录邮件（只对已注册邮箱） |
| `POST /api/auth/otp/verify` | `{ email, token }` | `{ session, user }` | 验证码登录换会话 |
| `POST /api/auth/signup/verify` | `{ email, token }` | `{ session, user }` | 注册邮箱验证换会话 |
| `POST /api/auth/reset` | `{ email, captchaToken }` | `{ success }` | 发密码重置邮件 |
| `POST /api/auth/resend` | `{ email, captchaToken }` | `{ success }` | 重发注册验证码邮件（只发 6 位码，不含确认链接；GoTrue 60 秒发信冷却内返回 429 与「请等 N 秒后再试」） |

页面另外直连 Supabase（不经本仓库）：`GET <url>/auth/v1/authorize?provider=google|github&redirect_to=…`
负责 OAuth；`PUT <url>/auth/v1/user`（`apikey` + `Authorization: Bearer <access_token>`）负责
改密码。OAuth 回跳固定为当前 origin 的 `/auth/callback?next=…`，由 `server.mjs` 反代到旧站页面。

### 2.17 `GET /api/health` — 健康检查（仅 preflight）

- 200 `{ "status": "ok" }`（Supabase 连通）；503 `{ "status": "degraded" }`。
- 经 5300 反代时，上游不可达会变成本仓库自己返回的
  `502 { "error": "api_unavailable", "message": "…", "origin": "…" }`。

---

## 3. 明确**没有**用到的接口

下面这些旧站接口真实存在，但本仓库没有调用，接新功能前先确认是否真需要、再补文档：
`/api/applications`、`/api/personality/assessment`、`/api/networking/*`、
`/api/apply/*`、`/api/application-profile/*`、`/api/company-dna`、`/api/billing/*`、
`/api/payments/*`、`/api/dashboard/*`、`/api/admin/**`、`/api/upload/*`、
`/api/interview/asr|tts|turn-plan|feedback|favorites|jobs`、`/api/ai/optimize/score`、
`/api/ai/translate-resume*`。

## 4. 契约变更流程

1. 需要新字段/新接口 → 到旧仓库按 `docs/MASTER-PLAN.md` 的规矩提任务（验收 + 回滚），
   不要在本仓库里改 `src/`。
2. 旧站合并上线后，先本地 `curl` 确认响应，再更新本文件的对应小节（含错误码）。
3. 再改 `bridge.js`（数据层）→ `app.js`（视图），最后跑 `node scripts/preflight.mjs`。
4. 任何「前端先假定字段存在」的写法都算违约：字段缺了要能退化成空态，不能白屏。
