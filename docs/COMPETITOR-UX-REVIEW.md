# 竞品岗位页 / AI 功能 UX 调研

> 调研时间：2026-12-08（Asia/Shanghai）
> 范围：岗位列表（重点）、岗位详情、AI 选岗、ATS、模拟面试
> 对象：LinkedIn Jobs、Indeed、Handshake、Simplify、Jobright.ai、Wellfound、Glassdoor、ZipRecruiter（可选）
> 方法：公开页面 + 官方帮助中心/博客。能直接读到内容的标 **✅**；只看到页面结构、或站点对抓取返回 403/登录墙的标 **○ 未验证**。本文不写没有来源的具体数字。

**结论先行**

1. 能直接观察到列表形态的 LinkedIn / Wellfound / Simplify，都是 **20–60 条首屏 + 加载/单卡翻页**，没有「一次 100 条 + 页码」；Indeed 未验证。这支持把默认首屏降到 20–30 条。
2. **公司重复可以用「限流 2 条」解决**：LinkedIn 的公开结果实测就是每家公司最多 2 条（60 张卡 / 47 家公司，13 家各 2 条，没有 3 条；不排除是这次查询的排序结果）。但它没有合并完全重复的同名岗位（Humana 的「Software Engineer」出现两条不同 ID）——所以「限流」和「合并重复」要一起做。
3. 信息层级上，Wellfound / Simplify 等把 **薪资、地点/办公方式、发布时间/截止、要求对照** 提到卡片或详情首屏；技能是辅助信息。我们当前把薪资埋在第 3 行、Sponsor 完全缺失、截止日期只在详情里。
4. 筛选形态没有统一答案：桌面常驻左栏、移动端「chips + 抽屉」都成立；关键是 **高频条件常驻、低频条件收进抽屉、结果计数跟随条件变化**。
5. 对留学生场景，最值得抄的是 **Handshake 的 visa 筛选、Jobright 的 H1B 入口、Simplify 的「要求对照 + 关键词缺口」**；最不该抄的是 **Simplify Autopilot 式批量投递** 和 **黑盒匹配分**。

---

## 0. 先对齐我们的现状

代码位置以当前工作区为准（`D:\UserFiles\Desktop\liorvix-web`）。

| 用户感知的问题 | 代码里的现状 | 结论 |
| --- | --- | --- |
| 一次 100 条太多 | `bridge.js:13` `PAGE_SIZE = 100`，首次请求 `limit=100`；`app.js:235` `PER = 10` 只是本地每页 10 条；`app.js:1336` 「加载更多」再取 100 条 | 请求粒度过大，展示粒度又过小，两个数字互相打架 |
| 公司扎堆 | `app.js:405` `jobFiltered()` 只做过滤和排序，没有任何公司限流/折叠；`app.js:291` `key = 公司 + 标题` 是收藏/ATS 的身份键，不能直接拿来做展示去重 | 需要在 `jobFiltered()` 之后、分页切片之前加一层公司折叠 |
| 信息层级不合理 | `app.js:676` `jobHTML()` 固定 4 行：标题 → 公司·时间 → 地点·模式·薪资 → 技能；`style.css:2273` 收口层又把标题锁成单行省略、页脚隐藏时间 | 薪资/Sponsor/截止被埋；标题被截断；「今日新上线」与相对时间重复 |
| 筛选要来回点 | `index.html:168` 只有已选条件的 chips；`app.js:597` 全量筛选在右侧抽屉 | 高频条件（签证友好/应届/远程/今日新增）应常驻 |
| 计数看不明白 | `index.html:210` 显示服务端 `total`；`app.js` 里 title 写「当前展示前 N 条」，但视觉上和「共 N 个」混在一起 | 总数、已加载、折叠数要分三个位置说 |
| 排序名不副实 | `app.js:46` 菜单有「匹配度优先」但被禁用；默认「最新发布」；`jobFiltered()` 最后又无条件追加 `softRank`/下线状态排序 | 多层 sort 叠加，语义容易漂移；需要收敛成一个 comparator |

> 备注：`style.css` 有两处 `.job` 定义（`445` 和 `2273`），后一处是「收口层」，实际生效的是后者。改卡片前先确认覆盖关系，避免改错层。

---

## 1. 竞品对照表

> 「未验证」= 站点在 2026-12-08 对本机返回 403/登录墙，或该信息不在公开页里；不拿记忆中的数字冒充事实。

| 产品 | 列表密度 | 分页方式 | 公司重复处理 | 排序 | 关键筛选 | 卡片信息 | 信任信号 | 来源 URL |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **LinkedIn Jobs** | 单列；未登录页一次渲染 60 张卡（实测 HTML） | 「See more jobs」追加，无页码；底部出现「You've viewed all jobs」 | **每公司最多 2 条**（实测：60 张 / 47 家，13 家各 2 条，无 3 条）；**不合并同名重复**（Humana「Software Engineer」两条不同 ID） | 访客页无排序控件；登录后有相关度/最新（○ 未验证） | 发布时间（24h/周/月）、公司 chips、Easy Apply、Under 10 applicants；官方提示部分筛选因 AI 搜索暂时下线 | 标题、公司、地点、Actively Hiring / Be an early applicant、相对时间；访客卡 HTML 里没有薪资字段 | Actively Hiring、early applicant、公司主页、Job alert | [jobs search](https://www.linkedin.com/jobs/search?keywords=Software%20Engineer&location=United%20States)、[帮助：搜索岗位](https://www.linkedin.com/help/linkedin/answer/a511260)、[最佳实践](https://www.linkedin.com/help/linkedin/answer/a509392) |
| **Indeed** | ○ 未验证（403） | ○ 未验证；公开界面长期为页码式 | ○ 未验证 | 相关度/日期/薪资（○ 未验证） | 地点、薪资、远程、公司、Easy apply（○ 未验证） | 标题、公司、地点、薪资估算、Easily apply、Urgently hiring（○ 未验证） | 公司评分、薪资估算、Indeed Apply（○ 未验证） | [indeed.com/jobs](https://www.indeed.com/jobs?q=software+engineer)（403） |
| **Handshake** | ○ 未验证（登录墙） | 个性化推荐流；是否分页 ○ 未验证 | 以雇主/公司页聚合（○ 未验证） | 个性化推荐（✅ 官方页） | **visa status restrictions**（✅ 官方页用户证言）、职位类型/地点（○ 未验证） | ○ 未验证 | 雇主/学校网络（页面定位）、visa 筛选、进度记录（○ 未验证） | [joinhandshake.com/students](https://joinhandshake.com/students/) |
| **Simplify** | 单卡 feed（Previous/Next），每日 Matches 列表 | Matches 页无传统页码（观察）；「每日 shortlist + 已看过不重复」（✅） | **Hide all jobs from this company**（✅）；同公司不自动折叠 | For You 按 fit；New Jobs 最新优先；Autopilot 只显示可投 | 地点、职位类型、经验、类别；Match Preferences 含 **work authorization**（✅） | 标题、公司 tagline、类别、发布时间、浏览量、Full-time/地点/薪资/Hybrid 标签、内推人、Save/Apply（✅） | 要求对照、关键词缺口计数、内推关系、历史 posting（✅） | [AI job search](https://simplify.jobs/ai-job-search)、[Matches 博文](https://simplify.jobs/blog/ai-job-matching)、[AI interviewer](https://simplify.jobs/ai-interviewer) |
| **Jobright.ai** | ○ 未验证 | ○ 未验证 | ○ 未验证 | 按经验匹配（✅ 页面文案）；排序控件未验证 | 经验级别、公司、地点、办公模式、**披露薪资**；Entry-level / New-grad 集合（✅） | ○ 未验证 | H1B Jobs 入口（✅ 页面存在）、match score（○ 未验证）、ATS checker（✅ 页面存在） | [Software Engineer jobs](https://jobright.ai/software-engineer-jobs)、[H1B jobs](https://jobright.ai/h1b-jobs)、[AI match](https://jobright.ai/ai-job-match) |
| **Wellfound** | 单列；公司页首屏列出 45 条（观察） | 公司页首屏未见分页（是否懒加载未验证）；主站按 role 分区 | **按公司页聚合**；公司页用 team/location/type 筛选并给计数（✅） | 默认排序 ○ 未验证 | team、location、remote、type；筛选带计数（✅） | 标题、公司、地点（可多地）、**薪资区间、equity**、发布时间、Save/Apply（✅） | 薪资/equity 公开、funding、headcount、investors（✅） | [wellfound.com/jobs](https://wellfound.com/jobs)、[公司岗位页](https://wellfound.com/company/juniper-square/jobs) |
| **Glassdoor** | ○ 未验证（403） | ○ 未验证 | ○ 未验证 | 相关度/日期（○ 未验证） | 评分、薪资、远程（○ 未验证） | 标题、公司、地点、薪资估算、公司评分（○ 未验证） | 公司评分/评论 | [glassdoor.com/Job](https://www.glassdoor.com/Job/index.htm)（403） |
| **ZipRecruiter**（可选） | ○ 未验证（403） | ○ 未验证 | ○ 未验证 | 匹配度（○ 未验证） | ○ 未验证 | 标题、公司、地点、薪资、match、1-Click Apply（○ 未验证） | match score、1-Click Apply | [ziprecruiter.com/jobs](https://www.ziprecruiter.com/jobs)（403） |

**表里最值得注意的两行**

- **LinkedIn 的对策是限流，不是合并。** 实测每公司最多 2 条，但不合并同名重复（Humana 两条）；这给了一个可执行的默认上限，同时提醒我们补「合并重复」。
- **Wellfound 是「公司聚合」路线的正面样本。** 它没有在主列表里硬折叠，而是让公司页承担「同一家公司所有岗位」的浏览任务；主列表保持岗位粒度。这给了一个不用改主列表结构的折中方案。

---

## 2. 逐个产品：可借鉴与不适用

### 2.1 LinkedIn Jobs

**可借鉴（5）**

1. **结果总数放在标题里**：`11,000+ Software Engineer Jobs in United States`，用户一眼知道池子多大，而不是只看到「共 100 个」。
2. **明确的终点文案**：加载到底显示「You've viewed all jobs for this search」，比无限转圈诚实。
3. **时间快捷筛选**：Past 24 hours / Past week / Past month，比日期选择器快。
4. **公司 chips 直接进筛选条**：把「公司」当成一等筛选，而不是埋在高级筛选里。
5. **每公司最多 2 条（实测）**：60 张公开结果里 13 家公司各 2 条、没有 3 条；这个上限可以直接作为我们的默认值。

**不适用（1）**

- **60 张卡 + 不合并同名重复 + 无页码**：即使已经限流 2 条，一次铺 60 条仍难回看；Humana 的「Software Engineer」还出现两条不同 ID，用户得自己判断是不是同一个岗。我们应限流 + 合并 + 加载更多。

### 2.2 Indeed

**可借鉴（4，均为结构性判断，未验证）**

1. 桌面端左侧常驻筛选栏，移动端收成抽屉/底部面板——同一套条件两种承载。
2. 卡片上的「Easily apply」把投递成本前置，减少点进详情才发现要跳转。
3. 薪资估算与公司评分作为辅助决策信息，但不替代岗位事实。
4. 页码式分页对「我要回到第 3 页」的检索型用户仍然有效。

**不适用（1）**

- **Sponsored/重复帖子 + 薪资估算**：对留学生，估算薪资不能用来判断「这个岗位值不值得投」，Sponsor 明确与否才是硬条件；广告位还会挤占真实结果。我们不做竞价排名，也不把估算当事实。

### 2.3 Handshake

**可借鉴（4）**

1. **visa status restrictions 筛选**：官方页用户证言直接点名「帮国际学生省掉不可能拿到的岗位」（✅）。
2. **个性化推荐**：官方页称 personalized job recs（✅ 功能存在）；推荐输入（学校/专业/经历）未在公开页说明，○ 未验证。
3. **进度/经历展示**：官方页用户证言提到「track my progress、showcase my experiences」，但这是否等于申请进度跟踪，未验证（✅ 证言原话 / ○ 功能定义）。
4. **雇主/学校网络作为信任层**：岗位来自合作雇主与学校网络（页面定位；具体审核机制未验证）。

**不适用（1）**

- **校园网络门槛**：岗位量依赖合作雇主与学校；已毕业、OPT 阶段、非合作学校的用户覆盖会掉。我们不能把「学校认证」当主路径。

### 2.4 Simplify

**可借鉴（5）**

1. **每日 shortlist + 明确 feed 语义**：For You（按 fit）/ New Jobs（最新）/ Autopilot（可投），同一批数据三种排序目的（✅）。
2. **已看过的不再出现**：减少重复浏览（✅）。
3. **Hide this job / Hide all jobs from this company**：把「公司级去重」做成用户可控的动作，而不是系统猜测（✅）。
4. **要求对照 + 关键词缺口**：详情页直接说「12 个 required keyword 里你的简历有 7 个」，比一个黑盒分数有用（✅）。
5. **work authorization 进入匹配偏好**：把 Sponsor 约束前置到匹配层，而不是投递时才发现（✅）。

**不适用（1）**

- **Autopilot 批量投递**：对需要 Sponsor 的留学生，批量投递会放大「岗位不 sponsor」的错配，浪费机会且伤账号信誉；我们可以抄「筛选 + 解释」，不抄「代投」。

### 2.5 Jobright.ai

**可借鉴（4）**

1. **H1B Jobs 独立入口**：把 sponsorship 做成一级导航，而不是筛选里的一个 checkbox（✅ 页面存在）。
2. **Entry-level / New-grad 集合**：按求职阶段组织岗位，降低新 grad 的筛选成本（✅ 页面文案）。
3. **按经验匹配**：「Match jobs to my experience」把匹配解释成经验/技能对照（✅ 页面文案）。
4. **ATS checker 与面试资源并置**：投递前中后在同一产品闭环（✅ 站点结构）。

**不适用（1）**

- **H1B 历史 = 未来会 sponsor**：LCA/历史数据是回溯性的，同一公司不同岗位、不同年份政策都可能变；把「曾经 sponsor」当「这个岗位会 sponsor」会误导。我们只能展示「有证据的字段」，并标注来源与时间。

### 2.6 Wellfound

**可借鉴（4）**

1. **薪资 + equity 前置**：卡片直接给区间，减少点开才知道「不值得」的次数（✅）。
2. **公司页聚合 + 按 team/location/type 筛选 + 计数**：把「同一家公司很多岗位」变成可浏览的结构，而不是在主列表里重复（✅）。
3. **公司信任信息**：funding、headcount、investors、hiring status（✅）。
4. **Save / Apply now 轻量并排**：不强制进详情才能操作（✅）。

**不适用（1）**

- **startup-only + equity 为主**：早期公司很多不能 sponsor，equity 对需要稳定身份的留学生也不是可兑现的短期收益；new-grad 覆盖相对有限（未量化）。

### 2.7 Glassdoor

**可借鉴（3，未验证）**

1. 公司评分/评论作为「这家公司值不值得投」的信任层。
2. 薪资估算作为谈薪参考（必须标注估算）。
3. 列表与公司页互通，方便从岗位跳到公司评价。

**不适用（1）**

- **评论样本偏差 + 估算薪资**：评论是自选择样本，估算不是岗位事实；对 Sponsor 判断没有帮助。适合做详情页的辅助信息，不适合做岗位发现主入口。

### 2.8 ZipRecruiter（可选）

**可借鉴（3，未验证）**

1. match score 让用户快速排序。
2. 1-Click Apply 降低重复填表成本（与 Simplify Copilot 同类）。
3. 薪资/匹配度与投递按钮放在同一视线高度，减少「看完还要找按钮」的来回扫视。

**不适用（1）**

- **match score + 一键投递的组合**：容易把求职变成海投；对 Sponsor 敏感的用户，速度不是优势，命中率才是。

---

## 3. 五块功能的横向结论

### 3.1 岗位列表（重点）

| 维度 | 业界做法 | 我们的建议 |
| --- | --- | --- |
| 默认密度 | 20–60 条首屏；单列；卡片 2–4 行 | 首屏请求 30，展示 20；移动端 15 |
| 分页 | 加载更多（LinkedIn/Simplify）或页码（Indeed，未验证） | 岗位列表用「加载更多 + 已显示/总数」，页码只留给积分流水等日志型列表 |
| 公司重复 | LinkedIn 限流 2 条但不合并重复（实测）；Indeed 未验证；Simplify 可隐藏公司；Wellfound 公司页聚合 | 同公司首屏最多 2 条 + 「更多来自 X」就地展开；同名岗位合并、显示地点数 |
| 排序 | 相关度/最新/薪资；feed 语义分开（Simplify） | 默认「最新发布」；「相关度」只在服务端给 rank 时出现；不本地算匹配分 |
| 筛选 | 高频常驻 + 低频抽屉；chips 显示已选 | 4 个常驻快捷条件 + 「全部筛选」抽屉；已选 chips 可单个移除 |
| 结果计数 | 标题给总数；底部给已加载；空结果给建议 | 三处分开：总数、已显示、已折叠 |
| 卡片字段 | 标题/公司/地点/薪资/时间/信任标签 | P0 标题、公司、地点、薪资、Sponsor；P1 时间/截止/级别；P2 技能 |
| 移动端 | 筛选底部面板；卡片纵向；大点击区 | 保持 logo、标题最多 2 行、操作 44px、筛选吸顶 |

### 3.2 岗位详情

- **首屏先给决策事实**：薪资、地点/远程、Sponsor、截止、发布时间、公司规模；正文往后放。竞品里 Wellfound（薪资/equity）和 Simplify（要求对照）做得最直接。
- **CTA 要分主次**：主 CTA「去官网投递」；次 CTA「收藏」「ATS 优化」「模拟面试」。LinkedIn 把 Easy Apply / 外链两种路径标清楚，减少「点了没反应」。
- **信任信号必须有出处**：链接复检（我们的 `linkCheck`）、公司档案、薪资基准都要标「参考/已验证」，不能伪装成岗位事实。
- **相似岗位按公司限流**：当前 `JD_SIMILAR_LIMIT = 6`（`app.js:285`），建议同一公司最多 1 条，避免详情页也扎堆。

### 3.3 AI 选岗

- **入口**：列表页给一个「不知道投哪个？让 AI 选 10 个」的次级入口，把「发现」和「决策」分开；不要在每个列表卡上塞分数。
- **可解释**：Simplify 的「要求对照 + 关键词缺口 + 内推关系」比单一分数更能让用户行动（✅）。
- **可纠偏**：Yes/No 反馈、隐藏公司、已看过不重复（Simplify ✅）。
- **边界**：分数只能来自 `POST /api/ai/match` 或 `GET /api/ai/match?jobId=`（仓库硬规则），前端不缓存跨简历版本分数、不算分。
- **不要做**：列表卡上的「AI 匹配度」排序。当前 `app.js:1467` 已禁用并给出提示，这是对的；保留「去 AI 选岗看真实分数」的引导即可。

### 3.4 ATS

- **状态可见**：每张卡显示「待优化 / 优化中 / 已优化」，详情里给最近一次分数与时间；没有分数就显示「未检测」，不编造。
- **缺口可执行**：只展示服务端返回的关键词缺口；提供「去优化」而不是自动改简历。
- **入口不抢戏**：ATS 是列表卡的次操作，不是主 CTA；当前三按钮并排（收藏/ATS/Mock）已经偏多，建议把 ATS/Mock 收进「更多」或详情页。

### 3.5 模拟面试

- **按岗位出题**：Simplify 的角色/公司定制题（✅）比通用题库更可信。
- **一次一题 + 即时反馈**：反馈聚焦结构（STAR）、 impact 是否具体，而不是打一个「真实度 87 分」。
- **沉淀到档案**：面试记录反哺匹配偏好；我们至少要把 transcript 存下来，别刷新即丢。
- **边界**：不伪造面试官、不承诺「押题命中」；语音/数字人不在本期范围。

---

## 4. 给新前端的建议（可直接落任务卡）

### 4.1 默认条数与分页

**建议**

- `PAGE_SIZE`（服务端请求）：100 → **30**。理由：30 条足够在「每公司最多 2 条」后填满 20 条首屏；单次 payload 和首屏时间大约降到 1/3；请求每次 30，展示层每次加 20，缓冲用尽再请求。
- `PER`（本地每页）：10 → **20**（桌面），**15**（≤720px，用 `matchMedia` 判断，不要靠 CSS 藏）。理由：10 条一页会让翻页次数翻倍；20 条是常见首屏量级。
- 岗位列表**移除页码**，统一「加载更多（已显示 20 / 共 1,234）」。现状是页码（`renderPager`）和「加载更多」（`renderMore`）两套并存，先砍掉一套。注意：`renderPager()`（`app.js:1239`）只服务岗位列表，积分流水用的是 `renderPlgPager()`（`app.js:1267`），所以停用岗位页码不影响日志列表。
- **用 `S.shown` 替代 `S.page`**：初始 `S.shown = PER`；点「加载更多」先 `S.shown += PER`，当 `S.shown >= JOBS.length` 且 `JOBS.length < total` 时再调 `LXR.loadMore()`；渲染 `l.slice(0, S.shown)`。筛选/搜索变化时 `S.shown = PER`。否则请求 30 条只显示 20 条，剩下 10 条会「加载了但永远看不到」。
- 加载更多按钮文案带进度，加载中禁用并显示「加载中…」，失败保留按钮并提示重试。

**落点**

- `bridge.js:13` `PAGE_SIZE`
- `app.js:235` `PER`
- `app.js:1336` `renderMore()`
- `app.js:1406` `renderJobs()` 里的 `renderPager(total, S.page)` 调用
- `index.html:210` 底部计数、`index.html:213` `#pager`

### 4.2 公司去重 / 折叠算法

**目标**：不改变全局排序，只让首屏不被单一公司占满；同公司多岗位可展开；同名岗位合并（多地）。

**规则（按优先级）**

1. **同名合并**：`companyKey + normalizedTitle` 相同 → 只保留排序最靠前的一条，城市去重后显示为「N 个地点」。标题里的级别词（Senior/II/Intern）不剥离，避免把不同级别的岗位合并。
2. **同公司限流**：在排序后的完整列表上，每家公司最多保留 **2** 条进入 `visible`，其余进入 `folded[company]`。
3. **折叠入口**：在页面上该公司最后一条可见卡片后插入一行「Amazon 还有 5 个岗位 · 展开」；展开只影响当前会话，筛选条件变化后重置。
4. **不做公司别名合并**：`Amazon` 与 `Amazon Web Services (AWS)` 在数据里是不同字符串，v1 不做 alias 表，避免误合并；只做大小写/标点/`Inc/LLC/Ltd` 后缀归一。
5. **不要改 `key`**：`app.js:291` 的 `key = 公司 + 标题` 是收藏/ATS/Mock 的身份键，改它会丢历史记录；新增独立的 `dedupeKey()`，不要复用 `key`。

**伪代码（可直接照着写）**

```js
function companyKey(j){
  return String(j.c || '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\b(inc|llc|ltd|corp|corporation|co)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function titleKey(j){
  return String(j.title || '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function dedupeKey(j){
  return companyKey(j) + '|' + titleKey(j);
}

/* 先统计每个「公司+标题」组出现过哪些城市，再合并 */
function foldByCompany(list, cap){
  var cityMap = {};
  list.forEach(function(j){
    var dk = dedupeKey(j);
    (cityMap[dk] = cityMap[dk] || {})[String(j.city || '')] = 1;
  });
  var seen = {}, out = [], folded = {}, dup = {};
  list.forEach(function(j){
    var dk = dedupeKey(j);
    if (dup[dk]) { return; }            // 同名多地：只留第一条，地点数在下面补
    dup[dk] = 1;
    var cityCount = Object.keys(cityMap[dk]).filter(Boolean).length;
    var row = Object.assign({}, j, { cityCount: cityCount });
    var ck = companyKey(j);
    seen[ck] = (seen[ck] || 0) + 1;
    if (seen[ck] <= cap) out.push(row);
    else (folded[ck] = folded[ck] || []).push(row);
  });
  return { list: out, folded: folded };
}
```

**渲染**

- `jobFiltered()` 末尾返回 `foldByCompany(sorted, 2)` 的结果；`renderJobs()` 对 `list` 切片。
- 每渲染完一页，对每家在本页出现的公司，找到其**最后一条可见卡片**，在其后插入一次折叠行（`button.jfold`），不要每条后面都插。
- 折叠行点击：把该公司 `folded` 里的岗位按原排序插到「该公司最后一条可见卡」之后，重渲染；其他公司的相对位置不变。`S.expandedCompanies` 用 `Set` 存内存即可。
- 计数：`已折叠 N 个同公司岗位` 放在底部计数旁，给用户「我没有丢数据」的信号。

**为什么不按页内限流**

按页限流会出现「第 1 页 Amazon 2 条、第 2 页又 2 条」；按完整列表限流才能保证同一家公司不会在连续翻页里反复出现。代价是被折叠的岗位不会出现在后续页，所以必须有折叠入口。

**风险**

- 限制 2 条可能藏掉用户真正想要的那条（比如第 3 条才是匹配的）。缓解：折叠行显示数量、可就地展开；详情页相似岗位也做同公司限流。
- 过度合并：只做后缀归一，不做别名；同名不同团队可能被合成一条，靠标题里的级别词和「N 个地点」提示，必要时用户可展开公司看全部。
- 过滤条件变化后 `expandedCompanies` 要清空，否则展开状态会串到新结果。

**落点**

- `app.js:405` `jobFiltered()`
- `app.js:676` `jobHTML()` 加折叠行 / 地点数
- `app.js:1406` `renderJobs()`
- `style.css:2273` 收口层加 `.jfold`
- `app.js:291` 旁边新增 `dedupeKey()`（不要改原 `key`）

### 4.3 排序默认值

**建议**

- 默认 **最新发布**（`new`）：岗位时效性强，留学生最怕「挂了两周才看到」。
- 菜单保留：最新发布 / 今日新增 / 薪资从高到低；**移除或禁用「匹配度优先」**（当前已禁用，保留提示即可，不要让它看起来可点）。
- 如果服务端以后返回相关度 rank，再加「相关度」并放在默认位；前端不本地算分。
- 修 `jobFiltered()` 的多次 `sort`：合成一个 comparator，明确「主排序 + 同分规则（发布时间倒序）」，避免多层 sort 叠加后语义漂移（当前 `softRank` 在常规条件下恒 0，但以后加规则很容易盖掉「最新」）。
- 薪资排序把「面议」放最后（当前 `(b.pay || -1)` 已做到，保留）。

**落点**

- `app.js:46` `SORTS`
- `app.js:405` `jobFiltered()`
- `index.html:149` 排序按钮 / `#sortPop`
- `app.js:1406` 里对 `#sortLabel` 的更新

### 4.4 筛选形态

**建议（B 方案）**

- `#fbar` 常驻 4 个快捷条件：**签证友好 / 应届或 New Grad / 远程 / 今日新增**；后面跟「全部筛选（N）」。
- 已选条件仍用 chips 展示，但每个 chip 带 `×` 可单独移除（当前只有「清空」）。
- 低频条件（薪资区间、发布时间、技能、方向、地区）留在右侧抽屉；移动端 ≤560px 已是全宽底部面板，保持。
- 桌面 ≥1280px 可选左栏常驻（C 方案），但先量一下列表宽度：当前卡片是 48px logo + 内容，左栏 240px 会把标题压得更短，收益不一定为正。
- 筛选计数只在本地数据完整时显示；服务端筛选下不要显示假的 facet 计数（当前 `countFor()` 在 `serverActive` 时返回 `null`，这个处理是对的，保留）。

**落点**

- `index.html:163` `#frow` / `index.html:168` `#fchips`
- `app.js:454` `renderFilterBar()`
- `app.js:534` `renderFilterBody()`
- `app.js:597` `openFilters()`
- `style.css:331` `.fbar`、`style.css:412/417` 窄屏

### 4.5 结果计数

**建议分三层**

| 位置 | 文案 | 数据来源 |
| --- | --- | --- |
| 列表标题/顶部 | `找到 1,234 个岗位` | 服务端 `pagination.total` |
| 底部 | `已显示 20 / 共 1,234 · 已折叠 7 个同公司岗位` | 本地 `list.length` / `JOBS.length` / `folded` 计数 |
| 空结果 | `没有符合条件的岗位 · 当前 3 个筛选条件` + 一键清空 | 本地 `activeFilters()` |

- 服务端 `total` 是估算时（`total_is_estimate`）加 `约`，不要写成精确值。
- 分段 tab 的计数：推荐用服务端 total（或本地列表长度，二者取一致口径）；收藏用本地 saved 数；不要一个用服务端一个用本地还并排显示。
- `#cTot` 的 `title` 提示保留，但不要作为唯一解释。

**落点**

- `index.html:210`
- `app.js:1406` 里 `#cTot` / `#seg` 计数
- `bridge.js:897/938` `LXR.total`

### 4.6 卡片字段优先级

**保持 4 行定高**（这是现有收口层的刻意设计，避免卡片参差），但重排内容：

| 行 | 现在 | 建议 |
| --- | --- | --- |
| ① 标题 | 标题（单行省略） | 标题（单行省略，加 `title` 属性）+ **薪资右对齐**（有披露时） |
| ② 公司·时间 | 公司 · 相对时间 | **公司 · 地点 · 办公方式**（时间挪到第③行） |
| ③ 地点·模式·薪资 | 地点 · 模式 · 薪资 | **Sponsor 状态 · 发布时间 · 级别**（截止日期放详情首屏；卡片数据里没有就不硬塞） |
| ④ 技能 + 操作 | 技能 ≤4 + 收藏/ATS/Mock | 技能 ≤3 + 「+N」；ATS/Mock 收进详情或「更多」，列表只留收藏 + 主 CTA |

**字段优先级**

- **P0（必须有）**：标题、公司、地点/远程、薪资（有则显示，无则「面议」不占视觉重量）、Sponsor（有证据才显示）。
- **P1（决定要不要点）**：截止日期（详情首屏，`valid_through`）、发布时间、级别/届别、办公方式。
- **P2（辅助）**：技能 ≤3、公司规模/行业、相似岗位理由。
- **不要显示**：无来源的「正在招聘」「急招」「高匹配」；`posted_at` 与「今日新上线」重复时只留一个。

**视觉**

- 薪资用等宽数字 + 深墨（现有 `.jpay` 已做），但位置从第③行提到第①行右侧。
- Sponsor 用低饱和绿/灰 chip，文案「Sponsor 明确 / 未提及 / 不赞助」，**必须有字段证据**；没有就显示「未提及」，不要猜。
- 标题单行省略时加 `title` 全文；移动端允许 2 行（`-webkit-line-clamp:2`），因为窄屏单行几乎必然截断。

**落点**

- `app.js:676` `jobHTML()`
- `style.css:2273` 起的收口层（`.job .jt`、`.jsub`、`.jline`、`.jsk`、`.jfoot`）
- `bridge.js:268` `mapJob()`：目前只映射 `visa` 布尔，没保留 `card.sponsorship.kind` 的三态，也没有 `valid_through`。三态可以在本地从 `card.sponsorship.kind` 拆（无需后端）；卡片上的截止日期需要列表接口返回，先只在详情用，不要为了卡片去猜。

### 4.7 移动端

- **保留 logo**：当前 `@media (max-width:520px)` 把 `.job .tile` 设为 `display:none`，公司识别度直接消失；改成 36–40px 保留。
- **标题 2 行**，其余 1 行；卡片高度允许最多 2 行差异，列表 gap 固定。
- **操作区 44px**：现有 `style.css:2163` 已把 `.jfoot .ico/.act` 提到 40px，继续用 44px 最小触控。
- **筛选吸顶**：滚动时 `#fbar` 或一个「筛选」浮钮固定在顶部；底部面板打开时锁定背景滚动。
- **加载更多代替页码**：移动端页码按钮太密，统一大按钮。
- **不要横向滚动整卡**：技能 chips 可以横向滚动，但卡片本身保持纵向。

**落点**

- `style.css:412/417`（窄屏）、`style.css:1423`（≤520px）、`style.css:2163`（触控尺寸）
- `index.html:163` 筛选条
- `app.js:1336` 加载更多

### 4.8 保存 / 收藏

- **一键 + 乐观更新**：点击心形立即变实心，失败再回滚并提示；不要等接口回来才变色。当前 `toggleSaved()`（`app.js:1576`）是接口成功后才调 `applySaveLocal()`（`app.js:1555`），建议反过来：先本地更新，失败再回滚。
- **两处状态同源**：列表卡和详情抽屉的心形必须共用 `isSaved()`（`app.js:1515`），不能各存一份。
- **收藏 ≠ 不感兴趣**：收藏表示「我要投」，AI 反馈表示「别给我看」。两者混用会污染推荐；「隐藏公司」应是第三个动作。
- **401 的处理**：保存需要登录时按仓库规则跳登录并带 `next` 回本页；不要在列表页弹一个假成功的 toast。
- **空收藏态**：给「去推荐看看」的按钮，并显示已下线但仍收藏的岗位（当前 `offJobs` 逻辑已保留这类岗位，别在收藏 tab 里清掉）。
- **计数**：收藏 tab 的数字用本地 saved 数，不要用服务端 total。

**落点**

- `app.js:184` `saved`、`app.js:1515` `isSaved()`、`app.js:1555` `applySaveLocal()`、`app.js:1576` `toggleSaved()`、`app.js:4815` 点击处理
- `index.html` 的 `#seg` 收藏 tab
- `style.css` 的 `.ico.on`

### 4.9 空结果 / 加载 / 错误

- 空结果：保留现有「清空筛选/清空搜索」按钮，增加「当前 3 个条件」摘要（`app.js:1406` 已有一段文案逻辑，扩展即可）。
- 加载：首屏骨架延迟已有（`JOB_SKELETON_DELAY = 600ms`，`app.js:283`），保留；加载更多不要整页 skeleton，只按钮 loading。
- 错误：继续不用演示数据兜底（仓库硬规则）；错误文案里给「重试」和「检查登录」两个动作。
- 下线岗位：当前 `offJobs` 过滤 + 「已下线」标签是对的；不要为了凑数把下线岗位塞回推荐。

---

## 5. 抄什么 / 不抄什么

### 抄

| # | 抄什么 | 来自 | 落到哪里 |
| --- | --- | --- | --- |
| 1 | 结果总数 + 已显示数分开 | LinkedIn / Simplify | `#cTot` + 底部计数 |
| 2 | 同公司限流 + 「更多来自 X」 | LinkedIn（限流 2 条）+ 自建折叠 | `jobFiltered()` + `jobHTML()` |
| 3 | 完全重复岗位合并、多地展示 | Wellfound 的多地点卡片 | `dedupeKey()` |
| 4 | 公司页/公司筛选作为「看全部」出口 | Wellfound / LinkedIn | 折叠行「查看该公司全部」 |
| 5 | feed 语义分开（最新 / 推荐 / 可投） | Simplify | 排序菜单 + AI 选岗入口 |
| 6 | Hide all jobs from this company | Simplify | 卡片「更多」菜单（本地记忆） |
| 7 | 要求对照 + 关键词缺口 | Simplify | 详情抽屉 / ATS 入口 |
| 8 | visa / Sponsor 作为一级筛选 | Handshake / Jobright | `#fbar` 常驻「签证友好」 |
| 9 | 薪资/equity 前置 | Wellfound | 卡片第①行右侧 + 详情首屏 |
| 10 | 空结果给「放宽哪个条件」 | 现有实现已不错 | 保留 + 加条件摘要 |

### 不抄

| # | 不抄什么 | 为什么 |
| --- | --- | --- |
| 1 | 60 张卡一次渲染 + 无页码 | 记忆负担大，回不到刚才那家；留学生要逐条核对 Sponsor/截止 |
| 2 | 无限滚动 + 无终点文案 | 用户不知道还有多少；用「加载更多 + 已显示/总数」替代 |
| 3 | Sponsored / 竞价排名混排 | 我们不能卖排名，也不该让广告挤占真实岗位 |
| 4 | 「正在招聘 / 急招 / 高匹配」无来源标签 | 违反仓库「不造假数据」硬规则 |
| 5 | 单一黑盒匹配分 | 与「匹配分只来自 `/api/ai/match`」冲突；分数必须可解释 |
| 6 | Autopilot 式批量投递 | Sponsor 错配会被放大，浪费机会、伤信誉 |
| 7 | 薪资估算当岗位薪资 | 估算只能标「参考」，不能进卡片主位 |
| 8 | 强制登录才能看列表 | 我们已经有 401 跳登录的边界；列表空态要能解释，不要用登录墙换数据 |
| 9 | 纯自然语言搜索替代筛选 | 对非英语母语用户不友好，也不可访问；筛选和搜索并存 |

---

## 6. 三个可选设计方案

### A. 保守（1–2 天，低风险）

**做什么**

- `PAGE_SIZE` 100 → 30，`PER` 10 → 20。
- `jobFiltered()` 后加公司限流 2 条 + 折叠行；完全重复岗位合并。
- 卡片第③行改成「Sponsor · 发布时间 · 级别」，薪资提到第①行右侧；移除重复的「今日新上线」。截止日期不在卡片硬塞，留在详情。
- 底部计数改成「已显示 20 / 共 1,234 · 已折叠 7 个」。
- 排序菜单保留「最新发布 / 今日新增 / 薪资」；「匹配度优先」继续禁用或移出菜单，避免占位。

**取舍**

- 优点：改动集中，不动布局，不改后端，能最快验证「100 条」和「扎堆」两个抱怨。
- 缺点：筛选形态不变，信息层级只修一半；折叠行是新增元素，需要设计样式。

**验收**

- 首屏请求 `limit=30`；首屏最多 20 条；同一公司首屏 ≤2 条；折叠行可展开/收起；`已显示/总数` 正确。

### B. 均衡（3–5 天，推荐）

**做什么**

- A 全部。
- `#fbar` 常驻 4 个快捷条件 + 「全部筛选（N）」；chips 支持单个移除。
- 岗位列表用「加载更多」替代页码；移动端筛选吸顶。
- 详情抽屉首屏加「薪资 / Sponsor / 截止 / 链接复检」四件套；相似岗位同公司限流 1 条。
- 列表顶部加「AI 选岗」次级入口（不显示分数）。
- 卡片 ATS/Mock 收进「更多」，列表主操作只留收藏 + 投递。

**取舍**

- 优点：用户能感知到「列表变轻、决策信息变清楚」；不改接口，风险可控。
- 缺点：`#fbar` 常驻会占一行高度；快捷条件需要和抽屉状态同步，测试面变大。

**验收**

- 1440 / 1024 / 390 三档截图；筛选条件增减时计数与 chips 同步；折叠状态在筛选变化后重置；无横向溢出。

### C. 激进（1–2 周，依赖后端）

**做什么**

- B 全部。
- ≥1280px 左侧常驻筛选栏（带 facet 计数）；≤1279px 抽屉。
- 服务端分页/排序：`sort` 真正传给 `/api/jobs`，公司折叠下沉到服务端或至少用 cursor 分页。
- URL 同步筛选/排序/页码，可分享、可前进后退。
- 列表卡显示服务端批量匹配分（需要新接口）；「隐藏公司」持久化。
- 公司页（点击公司名进入该公司全部岗位）。

**取舍**

- 优点：最接近成熟竞品的体验；可分享、可回退、可审计。
- 缺点：**跨仓库依赖**——`sort`、cursor、批量 match、公司聚合都可能要改旧站 API；本仓库不能单独完成。UI 复杂度上升，空态/错误态翻倍。

**验收**

- 需要先有后端任务卡与接口契约更新（`docs/API-CONTRACT.md`），否则不做。

### 选型建议

**先做 A，紧接着 B；C 只做「URL 同步 + 公司页」这两块不依赖后端的部分。** 理由：A 能在一个迭代内验证核心假设（条数、折叠、层级），B 补齐筛选和详情；C 的后端依赖会把战线拉长，收益最大的是「公司页」而不是「左栏」。

---

## 7. 任务卡拆分（文件级）

| # | 任务卡 | 文件:行 | 改动 | 验收 | 依赖 |
| --- | --- | --- | --- | --- | --- |
| 1 | 列表请求/展示条数 | `bridge.js:13`、`app.js:235`、`app.js:1336`、`app.js:1406` | `PAGE_SIZE=30`、`PER=20`、`S.shown` 替代 `S.page`；加载更多文案带进度 | 首屏请求 30；首屏 20 条；加载更多每次多显示 20 条，缓冲用尽再请求 30 | 无 |
| 2 | 公司折叠 | `app.js:405`、`app.js:676`、`app.js:1406`、`style.css:2273` | `companyKey/dedupeKey/foldByCompany`；折叠行 `.jfold`；展开状态 | 同公司首屏 ≤2；折叠行可展开；筛选变化后重置 | 1 |
| 3 | 计数口径 | `index.html:210`、`app.js:1406`、`bridge.js:897` | 总数/已显示/折叠数三层；估算加「约」 | 三处数字一致；筛选后同步 | 1,2 |
| 4 | 卡片层级 | `app.js:676`、`style.css:2273`、`bridge.js:268` | 薪资上提；Sponsor/发布时间/级别进第③行；去掉重复标签 | 1440/390 截图；无高度跳动 | 2 |
| 5 | 排序收敛 | `app.js:46`、`app.js:405`、`index.html:149` | 单一 comparator；默认最新；保留「今日新增」、移出匹配度入口 | 菜单文案与结果一致；面议排最后 | 1 |
| 6 | 快捷筛选常驻 | `index.html:163`、`app.js:454`、`app.js:597`、`style.css:331` | 4 个快捷 chip + 全部筛选；chip 单个移除 | 状态与抽屉同步；390 不溢出 | 1 |
| 7 | 详情首屏信任块 | `app.js:963`、`app.js:1148` | 薪资/Sponsor/截止/链接复检四件套；相似岗位同公司限流 | 首屏可见四件套；无数据不占位 | 4 |
| 8 | AI 选岗入口 | `index.html:220`、`app.js:3284`、`app.js:3520` | 列表顶部次级入口；不显示分数；反馈按钮 | 点击进 `#v-match`；分数只来自接口 | 无 |
| 9 | ATS/Mock 收口 | `app.js:676`、`app.js:1982` | 列表只留收藏+投递；ATS/Mock 进详情或「更多」 | 主操作 ≤2；状态仍可见 | 4 |
| 10 | 移动端 | `style.css:1423`、`style.css:2163`、`index.html:163` | 保留 logo、标题 2 行、44px、筛选吸顶 | 390 宽度无横向滚动；触控 ≥44px | 4,6 |
| 11 | 收藏一致性 | `app.js:184`、`app.js:1515`、`app.js:1555`、`app.js:1576`、`app.js:4815`、`index.html:140` | 乐观更新 + 失败回滚；收藏/不感兴趣/隐藏公司三动作分开；401 回跳 | 列表与详情同步；收藏 tab 计数正确 | 无 |

> 所有任务都只改本仓库前端；第 2 条的「公司页」、第 5 条的「服务端排序」如果要完整实现，按 `docs/RUNBOOK.md` §4 去旧仓库提接口需求，不在本仓库改后端。

---

## 8. 来源与未验证清单

### 已直接读到内容（✅）

- LinkedIn：[搜索岗位](https://www.linkedin.com/help/linkedin/answer/a511260)、[求职最佳实践](https://www.linkedin.com/help/linkedin/answer/a509392)
- LinkedIn 未登录搜索结果（2026-12-08 抓取 HTML）：[jobs/search](https://www.linkedin.com/jobs/search?keywords=Software%20Engineer&location=United%20States)
- Handshake：[面向求职者首页](https://joinhandshake.com/students/)
- Simplify：[AI job search](https://simplify.jobs/ai-job-search)、[Matches 说明](https://simplify.jobs/blog/ai-job-matching)、[AI interviewer](https://simplify.jobs/ai-interviewer)、[岗位搜索](https://simplify.jobs/jobs)、[Job Matches 帮助](https://help.simplify.jobs/en/articles/2166608-use-your-job-matches)
- Jobright：[Software Engineer jobs](https://jobright.ai/software-engineer-jobs)、[H1B jobs](https://jobright.ai/h1b-jobs)、[AI job match](https://jobright.ai/ai-job-match)
- Wellfound：[岗位首页](https://wellfound.com/jobs)、[公司岗位页](https://wellfound.com/company/juniper-square/jobs)

### 未验证（○）

以下站点在 2026-12-08 对本机返回 403 或登录墙，本文只保留结构性判断，**没有使用具体条数/字段数字**：

- Indeed：[indeed.com/jobs](https://www.indeed.com/jobs?q=software+engineer)（403 Security Check）
- Glassdoor：[glassdoor.com/Job](https://www.glassdoor.com/Job/index.htm)（403）
- ZipRecruiter：[ziprecruiter.com/jobs](https://www.ziprecruiter.com/jobs)（403）
- Handshake 的卡片字段、每页条数、公司聚合细节：登录墙，未验证
- LinkedIn 登录后的排序控件、薪资字段：访客页不可见，未验证
- Jobright 的卡片字段、分页方式：页面为前端渲染，公开 HTML 未包含列表数据，未验证

### 本次调研的假设

1. 竞品页面可能做 A/B 实验，具体条数会变；本文只把「可直接读到」的数字当事实。
2. 「留学生求职场景」按需要 CPT/OPT/H1B Sponsor、以 New Grad/Entry Level 为主、英文非母语来定义。
3. 本仓库不改后端；涉及 `sort`、cursor、批量 match、公司聚合的改动都标为后端依赖。
