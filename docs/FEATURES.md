# 功能对照：旧站页面 / 模块 → 新前端实现

> 用途：新前端不复制旧站 React，但要知道「旧站有这个功能、它长什么样、边界在哪」。
> 这张表就是索引。补功能前先在这里找到对应行，再去读旧站对应文件确认行为。
>
> - **已接** = 界面在、数据来自真实接口、错误态有兜底。
> - **部分接** = 界面在，但只走通主干，或只读了数据没有写回。
> - **未接** = 新前端没有入口，或只是空态占位。
>
> 新前端文件位置：`index.html`（视图骨架，访问 `/app`）、`app.js`（渲染与交互，
> 按段落注释分块）、`bridge.js`（数据层，`window.LXR`）。旧站路径相对旧仓库
> `src/app/`、`src/lib/`。
>
> 逐功能的改造方向与验收口径见 [`FEATURE-UPGRADE-PLAN.md`](./FEATURE-UPGRADE-PLAN.md)，
> 竞品 UX 依据见 [`COMPETITOR-UX-REVIEW.md`](./COMPETITOR-UX-REVIEW.md)。

## 1. 主导航（8 个视图）

| 视图 | `index.html` | 渲染代码 | 说明 |
| --- | --- | --- | --- |
| 岗位搜索 | `#v-jobs` | `app.js` 的 `renderFilterBody()` / `dimSectionHTML()` / `serverParams()` / `parseJobsHash()` | 默认视图；维度定义集中在文件顶部 `DIMS` 一张表 |
| AI 选岗 | `#v-match` | §AI 选岗（约 2948） | 服务端评分 + SSE |
| ATS 优化 | `#v-ats` | §ATS（约 1750 / 1751） | 生成 → 左右对比 |
| 模拟面试 | `#v-mock` | §真实 AI 面试（约 2206） | SSE 流式、文字作答 |
| 积分流水 | `#v-pts` | 积分段（约 82 起的状态 + 渲染） | `GET /api/credits` |
| 个人信息 | `#v-me` | §个人信息（约 3654） | 来自主简历 |
| 简历管理 | `#v-resume` | §简历管理：文件夹（约 2699）、§简历解析（约 3659） | 上传 / 归档 / 删除 |
| 设置 | `#v-set` | 仅保留真实项 | 「仅收录签证友好岗位」、登录邮箱、退出登录（已移除 `#nbMsg` 假徽标、空消息页与 `disabled` 假开关） |

## 2. 旧站页面 → 新前端

| 旧站页面 / 模块 | 旧站文件 | 新前端对应 | 状态 |
| --- | --- | --- | --- |
| 岗位列表 + 筛选 + 排序 + 分页 | `jobs/page.tsx`、`components/job-card*`、`api/jobs/route.ts`、`api/jobs/filters`、`api/jobs/facets`、`api/configs` | `#v-jobs` + `bridge.js` `queryJobs/loadMore/jobVocab` + `app.js` `renderFilterBody()` / `serverParams()` | **已接**：搜索、地区（洲 6 / 国家 165）、用工类型 6、职能 13、方向 11、工作方式、经验、Sponsor、发布时间、技能（仅已加载范围）、排序、加载更多；选项与计数**只来自服务端词表**（`LXR.vocab()`，见 API-CONTRACT §2.1a–2.1c），前端不再自行推断国家/方向/类型。已知：非用工类型维度的计数是后端预计算值，会有几个百分点偏差（契约文档 §2.1b 有实测表） |
| 岗位详情 | `jobs/[id]/page.tsx` | 详情抽屉（`#jobDlg`，`app.js` §岗位详情抽屉）+ `bridge.js` `jobDetail()` | **已接**：六段正文、截止日期、经验、薪资基准、公司档案、链接复检、相似岗位、收藏、投递跳转 |
| 岗位详情里的「AI 匹配分」 | `jobs/[id]/page.tsx`、`api/ai/match/route.ts` (GET) | 抽屉内评分 + `app.js:955` | **已接**：只读已存分数；未确认画像时不请求 |
| AI 选岗 | `ai-match/page.tsx`、`api/ai/match/route.ts` (POST/SSE) | `#v-match` + `bridge.js` `matchJobs()` | **已接**：筛选默认值由画像推导、stage/ranked/explanation/done/error 全接、402/429/409/504 分支、取消不残留加载态 |
| AI 选岗「补解释」 | `api/ai/match/explain/route.ts` | `app.js` `explainMatchPending()` | **已接**：一次最多 8 条，只补解释不重算分 |
| ATS 简历优化 | `optimize/page.tsx`（旧站黑盒单页）、`optimize/diagnose|score|export` | `#v-ats` + `js/ats*.js` + `bridge.js` `diagnoseAts/optimizeResume/saveOptimization/scoreOptimization/exportOptimization/optimizeHistory` | **已接**：双栏诊断工作台、生成、左右逐条对照采纳、保存（PATCH）、保存后同口径引擎重评、DOCX / PDF / MD 导出、历史回看 |
| 优化历史 / 版本回看 | `api/ai/optimize` (GET，旧站也只有接口没有独立页面) | `js/ats-workspace.js` 历史面板 + `bridge.js` `optimizeHistory()` | **已接**：整页 20 条 + 「加载更多」（GET `limit` / `offset` / `hasMore`），点击恢复左右对照与评分快照 |
| 模拟面试 | `mock-interview/page.tsx`、`api/interview/chat|summary/route.ts` | `#v-mock` + `bridge.js` `interviewChat/interviewSummary` | **部分接**：真实 SSE 对话 + 结束出报告；语音（ASR/TTS）、多轮 gauntlet、真实度反馈未接 |
| 面试真实度反馈 | `api/interview/feedback/route.ts` | — | **未接** |
| 简历管理（上传/解析/分层确认） | `resume/page.tsx`、`api/resume/route.ts`、`lib/resume-processing.ts`、`components/segmentation-card.tsx` | `#v-resume` + `#v-me` + `bridge.js` `uploadResume/waitForResume/deleteResume`、`app.js` §简历解析 | **部分接**：上传（PDF/DOCX/TXT）、轮询解析、文件夹归档、删除；**分层修正/确认（PATCH `/api/resume/[id]`）未接**，只展示 `segmentation` 推导结果 |
| 个人信息 / 账号资料 | `account/page.tsx`、`api/account/profile/route.ts` | `#v-me` + `bridge.js` `loadProfile()` | **部分接**：只读展示（姓名/邮箱/学校/专业/届别/签证/意向）；PATCH 保存未接 |
| 积分账户与流水 | `account/credits/page.tsx`、`api/credits/route.ts` | `#v-pts` + `bridge.js` `loadCredits()` | **已接**：余额、赠送/消耗、按页流水 |
| 定价 / 支付 / 订单 | `pricing/`、`pay/`、`api/billing/*`、`api/payments/*` | — | **未接**：积分页只有「去积分」，没有购买链路 |
| 网申台账（applications） | `applications/page.tsx`、`api/applications/route.ts` | — | **未接**：ATS/Mock 的「队列」是本地状态，不写服务端 |
| 自动网申 / 浏览器扩展 | `auto-apply/`、`extension/`、`agent/`、`api/apply/*` | — | **未接** |
| 求职方向测评 | `personality/page.tsx`、`api/personality/assessment/route.ts` | — | **未接** |
| 职业路径 / Networking | `api/networking/recommend|progress` | — | **未接** |
| 首页（营销 + 功能墙） | `page.tsx`、`home/page.tsx` | —（本仓库根路径就是工作台） | **未接**：新前端不做营销首页 |
| 登录 / 注册 / 验证 / 重置 | `login/page.tsx`、`api/auth/*` | 由旧站提供，经 `server.mjs` 反代 | **已接（不实现）**：401 → `/login?next=` |
| 提交岗位 | `submit-job/page.tsx`、`api/jobs/submit` | — | **未接** |
| 运营后台 | `admin/**` | — | 不属于本仓库 |
| 演示 / 预览页 | `demo/`、`preview/`、`showcase/` | — | 不迁移 |

## 3. 新前端独有（旧站没有对应页面）

| 能力 | 位置 | 说明 |
| --- | --- | --- |
| 相似岗位块 | `app.js` `loadJobSimilar()` + `GET /api/jobs/{id}/similar` | 抽屉内推荐 6 条，失败静默隐藏 |
| 链接失效提示 | `app.js` `scheduleJobVerify()` + `POST /api/jobs/{id}/verify?dryRun=1` | 只提示，不阻断投递 |
| 上线前预检 | `scripts/preflight.mjs` | 8 项只读检查，FAIL 即 exit 1 |
| 单进程反代部署 | `server.mjs` + `deploy/` | 静态 + `/api` + `/login` + `/_next` 同源 |

## 4. 参考老功能时的检查清单

1. **先看接口，不看 JSX。** 旧站页面的数据形状在 `src/app/api/**`，行为边界在
   `src/lib/**`；抄 TSX 的结构只会把 React 依赖带进来。
2. **状态要一起搬：** 空态、加载态、403/409（画像未确认）、429（积分/节流）、
   504（超时）、部分失败（例如解释 pending）。
3. **不要搬演示数据。** 旧站有些页面历史上用过硬编码卡片；新前端只渲染接口结果
   （见 `AGENTS.md` 硬规则 2）。
4. **写回类功能先确认契约**（`docs/API-CONTRACT.md` §3 里的未用接口），不要在前端
   拼请求体猜字段。
5. **改完在 `README.md` 的「已解决 / 仍遗留」里记一笔**，别让下一个接手的人重新踩。
